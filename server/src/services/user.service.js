import { Game, RatingHistory, User } from '../models/index.js';
import { AppError } from '../utils/appError.js';

const DEFAULT_WDL = { wins: 0, losses: 0, draws: 0 };

function normalizeWdl(entry) {
  return {
    wins: entry?.wins ?? 0,
    losses: entry?.losses ?? 0,
    draws: entry?.draws ?? 0,
  };
}

export function formatPublicProfile(user) {
  return {
    id: String(user._id),
    _id: user._id,
    name: user.name,
    role: user.role,
    ratings: {
      bullet: user.ratings?.bullet ?? 1200,
      blitz: user.ratings?.blitz ?? 1200,
      rapid: user.ratings?.rapid ?? 1200,
    },
    gamesPlayed: {
      bullet: user.gamesPlayed?.bullet ?? 0,
      blitz: user.gamesPlayed?.blitz ?? 0,
      rapid: user.gamesPlayed?.rapid ?? 0,
    },
    stats: {
      bullet: normalizeWdl(user.stats?.bullet ?? DEFAULT_WDL),
      blitz: normalizeWdl(user.stats?.blitz ?? DEFAULT_WDL),
      rapid: normalizeWdl(user.stats?.rapid ?? DEFAULT_WDL),
      vsAI: normalizeWdl(user.stats?.vsAI ?? DEFAULT_WDL),
    },
    isBanned: Boolean(user.isBanned),
    createdAt: user.createdAt,
  };
}

async function ensureUserExists(userId) {
  const user = await User.findById(userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  return user;
}

export async function getUserProfile(userId) {
  const user = await ensureUserExists(userId);
  return formatPublicProfile(user);
}

export async function getUserGames(userId, { page = 1, limit = 20, category }) {
  await ensureUserExists(userId);

  const filter = {
    $or: [{ white: userId }, { black: userId }],
    status: { $in: ['FINISHED', 'ABORTED', 'VOIDED'] },
  };
  if (category) filter.category = category;

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Game.find(filter)
      .sort({ endedAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('white', 'name ratings')
      .populate('black', 'name ratings')
      .lean(),
    Game.countDocuments(filter),
  ]);

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getUserRatingHistory(userId, { category }) {
  await ensureUserExists(userId);

  const filter = { user: userId };
  if (category) filter.category = category;

  const rows = await RatingHistory.find(filter).sort({ createdAt: 1 }).lean();
  const points = rows.map((r) => ({
    rating: r.rating,
    delta: r.delta,
    category: r.category,
    game: r.game,
    createdAt: r.createdAt,
  }));

  return { points };
}
