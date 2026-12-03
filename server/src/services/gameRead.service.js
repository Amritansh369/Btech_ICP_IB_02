import { Chess } from 'chess.js';
import { Game } from '../models/index.js';
import { AppError } from '../utils/appError.js';

function formatPgnDate(dateValue) {
  const d = dateValue ? new Date(dateValue) : new Date();
  if (Number.isNaN(d.getTime())) return '????.??.??';
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

function formatPlayerLabel(player, aiLevel, mode) {
  if (player && typeof player === 'object' && player.name) return player.name;
  if (!player && mode === 'AI') return `Gambit AI (Level ${aiLevel ?? '?'})`;
  return 'Anonymous';
}

export function buildGamePgn(game) {
  const chess = new Chess();
  if (game.pgn) {
    chess.loadPgn(game.pgn);
  } else if (Array.isArray(game.moves)) {
    for (const m of game.moves) chess.move(m.san);
  }

  const eventName =
    game.mode === 'AI'
      ? `Gambit Arena vs AI (Level ${game.aiLevel ?? '?'})`
      : `Gambit Arena ${game.rated ? 'Rated' : 'Casual'} ${game.category} game`;

  chess.setHeader('Event', eventName);
  chess.setHeader('Site', 'Gambit Arena');
  chess.setHeader('Date', formatPgnDate(game.endedAt || game.createdAt));
  chess.setHeader('Round', '-');
  chess.setHeader('White', formatPlayerLabel(game.white, game.aiLevel, game.mode));
  chess.setHeader('Black', formatPlayerLabel(game.black, game.aiLevel, game.mode));
  chess.setHeader('Result', game.result || '*');
  chess.setHeader('TimeControl', game.timeControl);
  if (game.reason) chess.setHeader('Termination', game.reason);

  return chess.pgn();
}

export async function getGameById(gameId) {
  const game = await Game.findById(gameId)
    .populate('white', 'name ratings')
    .populate('black', 'name ratings')
    .lean();
  if (!game) throw new AppError(404, 'GAME_NOT_FOUND', 'Game not found');
  return game;
}

export async function getGamePgn(gameId) {
  const game = await getGameById(gameId);
  return buildGamePgn(game);
}
