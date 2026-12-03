import mongoose from 'mongoose';
import { Game, RatingHistory, Report, User } from '../models/index.js';
import { AppError } from '../utils/appError.js';
import { removeUser } from './matchmaking.service.js';
import { sanitizeUser } from './auth.service.js';

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withSession(queryOrPromise, session) {
  return session && queryOrPromise && typeof queryOrPromise.session === 'function'
    ? queryOrPromise.session(session)
    : queryOrPromise;
}

async function runInTransaction(useTransaction, work) {
  if (!useTransaction) return work(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

function revertWdl(user, category, result, side) {
  const bucket = user.stats?.[category];
  if (!bucket) return;
  if (result === '1/2-1/2') {
    bucket.draws = Math.max(0, (bucket.draws ?? 0) - 1);
  } else if ((side === 'w' && result === '1-0') || (side === 'b' && result === '0-1')) {
    bucket.wins = Math.max(0, (bucket.wins ?? 0) - 1);
  } else {
    bucket.losses = Math.max(0, (bucket.losses ?? 0) - 1);
  }
}

export async function listUsers({ page = 1, limit = 20, search = '' }) {
  const filter = {};
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  return {
    items: rows.map((u) => sanitizeUser(u)),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function setUserBan(targetUserId, adminUserId, isBanned) {
  if (String(targetUserId) === String(adminUserId)) {
    throw new AppError(400, 'CANNOT_BAN_SELF', 'Admins cannot ban their own account');
  }

  const user = await User.findById(targetUserId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');

  const nextBanned = typeof isBanned === 'boolean' ? isBanned : !user.isBanned;
  user.isBanned = nextBanned;
  await user.save();

  if (nextBanned) {
    removeUser(user._id);
  }

  return sanitizeUser(user);
}

export async function listReports({ page = 1, limit = 20, status }) {
  const filter = {};
  if (status) filter.status = status;

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Report.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('reporter', 'name email')
      .populate('reported', 'name email isBanned')
      .populate('game', 'status result reason timeControl category')
      .populate('reviewedBy', 'name')
      .lean(),
    Report.countDocuments(filter),
  ]);

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function updateReportStatus(reportId, adminUserId, status) {
  const report = await Report.findById(reportId);
  if (!report) throw new AppError(404, 'REPORT_NOT_FOUND', 'Report not found');

  report.status = status;
  report.reviewedBy = adminUserId;
  await report.save();
  return report;
}

export async function voidGame(gameId, options = {}) {
  const useTransaction = options.useTransaction ?? mongoose.connection.readyState === 1;

  return runInTransaction(useTransaction, async (session) => {
    const game = await withSession(Game.findById(gameId), session);
    if (!game) throw new AppError(404, 'GAME_NOT_FOUND', 'Game not found');
    if (game.status !== 'FINISHED') {
      throw new AppError(409, 'INVALID_GAME_STATE', 'Only FINISHED games can be voided');
    }

    game.status = 'VOIDED';

    if (game.rated && game.white && game.black) {
      const [whiteUser, blackUser] = await Promise.all([
        withSession(User.findById(game.white), session),
        withSession(User.findById(game.black), session),
      ]);

      const cat = game.category;
      const deltaW = game.ratingDelta?.w ?? 0;
      const deltaB = game.ratingDelta?.b ?? 0;

      const saves = [];
      if (whiteUser) {
        whiteUser.ratings[cat] = (whiteUser.ratings?.[cat] ?? 1200) - deltaW;
        whiteUser.gamesPlayed[cat] = Math.max(0, (whiteUser.gamesPlayed?.[cat] ?? 0) - 1);
        revertWdl(whiteUser, cat, game.result, 'w');
        saves.push(whiteUser.save(session ? { session } : undefined));
      }
      if (blackUser) {
        blackUser.ratings[cat] = (blackUser.ratings?.[cat] ?? 1200) - deltaB;
        blackUser.gamesPlayed[cat] = Math.max(0, (blackUser.gamesPlayed?.[cat] ?? 0) - 1);
        revertWdl(blackUser, cat, game.result, 'b');
        saves.push(blackUser.save(session ? { session } : undefined));
      }

      await Promise.all([
        ...saves,
        withSession(RatingHistory.deleteMany({ game: game._id }), session),
      ]);
    }

    await game.save(session ? { session } : undefined);
    return game;
  });
}
