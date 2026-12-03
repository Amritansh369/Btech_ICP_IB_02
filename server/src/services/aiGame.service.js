import { Chess } from 'chess.js';
import { Game } from '../models/index.js';
import { AppError } from '../utils/appError.js';
import { parseTimeControl } from './clock.service.js';
import { checkGameEnd } from './gameEnd.service.js';
import { categoryOf } from './matchmaking.service.js';

const MANUAL_REASONS = new Set(['RESIGN', 'TIMEOUT', 'AGREEMENT']);

function normalizeColour(colour) {
  return colour === 'white' || colour === 'w' ? 'w' : 'b';
}

function replayAndValidatePgn(pgn, now) {
  const parsed = new Chess();
  try {
    parsed.loadPgn(pgn);
  } catch {
    throw new AppError(400, 'INVALID_PGN', 'Invalid PGN');
  }

  const history = parsed.history({ verbose: true });
  if (history.length === 0) {
    throw new AppError(400, 'INVALID_PGN', 'PGN must contain at least one move');
  }

  const startFen = parsed.getHeaders().FEN;
  const replay = startFen ? new Chess(startFen) : new Chess();
  const moves = [];

  for (let i = 0; i < history.length; i += 1) {
    const h = history[i];
    let move;
    try {
      move = replay.move({ from: h.from, to: h.to, promotion: h.promotion });
    } catch {
      throw new AppError(400, 'INVALID_PGN', `Illegal move at ply ${i + 1}`);
    }
    moves.push({
      san: move.san,
      uci: move.lan,
      fen: replay.fen(),
      moveNo: i + 1,
      ts: new Date(now),
    });
  }

  return { replay, moves };
}

function updateVsAiStats(user, playerColour, result) {
  if (!user.stats) user.stats = {};
  if (!user.stats.vsAI) user.stats.vsAI = { wins: 0, losses: 0, draws: 0 };

  if (result === '1/2-1/2') {
    user.stats.vsAI.draws += 1;
  } else if (
    (playerColour === 'w' && result === '1-0') ||
    (playerColour === 'b' && result === '0-1')
  ) {
    user.stats.vsAI.wins += 1;
  } else {
    user.stats.vsAI.losses += 1;
  }
}

export async function saveAiGame(user, { pgn, aiLevel, colour, result, reason, timeControl }) {
  const now = Date.now();
  const { replay, moves } = replayAndValidatePgn(pgn, now);

  const boardEnd = checkGameEnd(replay);
  if (boardEnd) {
    if (boardEnd.result !== result || boardEnd.reason !== reason) {
      throw new AppError(
        400,
        'INVALID_RESULT',
        `PGN ends with ${boardEnd.result} (${boardEnd.reason})`
      );
    }
  } else if (!MANUAL_REASONS.has(reason)) {
    throw new AppError(
      400,
      'INVALID_RESULT',
      `Position is not ended by ${reason}`
    );
  }

  const playerColour = normalizeColour(colour);
  const { baseMs, incMs } = parseTimeControl(timeControl);
  const category = categoryOf(timeControl);

  const game = await Game.create({
    white: playerColour === 'w' ? user._id : null,
    black: playerColour === 'b' ? user._id : null,
    aiLevel,
    timeControl,
    category,
    rated: false,
    mode: 'AI',
    status: 'FINISHED',
    fen: replay.fen(),
    pgn: replay.pgn(),
    moves,
    clocks: { w: baseMs, b: baseMs },
    incMs,
    turn: replay.turn(),
    result,
    reason,
    ratingDelta: { w: 0, b: 0 },
    endedAt: new Date(now),
  });

  updateVsAiStats(user, playerColour, result);
  await user.save();

  return game;
}
