import { Game, Report, User } from '../models/index.js';
import { AppError } from '../utils/appError.js';

export async function createReport(reporterId, { gameId, reportedId, reason }) {
  if (String(reporterId) === String(reportedId)) {
    throw new AppError(400, 'CANNOT_REPORT_SELF', 'You cannot report yourself');
  }

  const [game, reportedUser] = await Promise.all([
    Game.findById(gameId),
    User.findById(reportedId),
  ]);

  if (!game) throw new AppError(404, 'GAME_NOT_FOUND', 'Game not found');
  if (!reportedUser) throw new AppError(404, 'USER_NOT_FOUND', 'Reported user not found');

  const isParticipant =
    (game.white && String(game.white) === String(reportedId)) ||
    (game.black && String(game.black) === String(reportedId));

  if (!isParticipant) {
    throw new AppError(400, 'INVALID_REPORT', 'Reported user did not play in this game');
  }

  const existing = await Report.findOne({ reporter: reporterId, game: gameId });
  if (existing) {
    throw new AppError(409, 'REPORT_EXISTS', 'You have already reported this game');
  }

  return Report.create({
    reporter: reporterId,
    reported: reportedId,
    game: gameId,
    reason,
  });
}
