import { Analysis, Game } from '../models/index.js';
import { AppError } from '../utils/appError.js';

function isParticipant(game, userId) {
  const uid = String(userId);
  return (
    (game.white && String(game.white) === uid) ||
    (game.black && String(game.black) === uid)
  );
}

export async function getGameAnalysis(gameId) {
  const game = await Game.findById(gameId);
  if (!game) {
    throw new AppError(404, 'GAME_NOT_FOUND', 'Game not found');
  }

  const analysis = await Analysis.findOne({ game: gameId });
  if (!analysis) {
    throw new AppError(404, 'ANALYSIS_NOT_FOUND', 'Analysis not found for this game');
  }

  return analysis;
}

export async function saveGameAnalysis(gameId, user, payload) {
  const game = await Game.findById(gameId);
  if (!game) {
    throw new AppError(404, 'GAME_NOT_FOUND', 'Game not found');
  }

  if (user.role !== 'admin' && !isParticipant(game, user._id)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only players in this game or an admin can save analysis'
    );
  }

  if (game.status !== 'FINISHED' && game.status !== 'VOIDED') {
    throw new AppError(400, 'GAME_NOT_FINISHED', 'Only finished games can be analysed');
  }

  const existing = await Analysis.findOne({ game: gameId });
  if (existing) {
    return { analysis: existing, created: false };
  }

  try {
    const analysis = await Analysis.create({
      game: gameId,
      depth: payload.depth,
      plies: payload.plies,
      accuracy: payload.accuracy,
    });
    return { analysis, created: true };
  } catch (err) {
    if (err?.code === 11000) {
      const cached = await Analysis.findOne({ game: gameId });
      if (cached) return { analysis: cached, created: false };
    }
    throw err;
  }
}
