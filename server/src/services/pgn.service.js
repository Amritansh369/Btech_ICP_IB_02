// PGN export service built on chess.js.
// Handles completed games, AI games, custom FEN setups, move-list fallbacks, and unfinished games.

import { Chess } from 'chess.js';
import {
  DEFAULT_FEN,
  formatPgnDate,
  isAiGame,
  parseUciMove,
  resolvePlayerElo,
  resolvePlayerLabel,
} from '../utils/chess.utils.js';

function replayMovesIntoChess(chess, game) {
  if (game.pgn) {
    chess.loadPgn(game.pgn);
    return;
  }

  if (game.initialFen && game.initialFen !== DEFAULT_FEN) {
    chess.load(game.initialFen);
  }

  if (Array.isArray(game.moves) && game.moves.length > 0) {
    for (const move of game.moves) {
      if (move.san) {
        chess.move(move.san);
      } else if (move.uci) {
        const parsed = parseUciMove(move.uci);
        if (!parsed) throw new Error(`Invalid UCI move in game history: ${move.uci}`);
        chess.move(parsed);
      }
    }
    return;
  }

  if (game.fen && game.fen !== DEFAULT_FEN) {
    chess.load(game.fen);
  }
}

/**
 * Exports a Game document (populated or unpopulated) to a valid PGN string with metadata headers.
 * Unfinished or aborted games are exported with Result "*".
 */
export function exportGamePgn(game, options = {}) {
  if (!game) {
    throw new Error('Game is required for PGN export');
  }

  const chess = new Chess();
  replayMovesIntoChess(chess, game);

  const eventName =
    options.event ||
    (isAiGame(game)
      ? `Gambit Arena vs AI (Level ${game.aiLevel ?? '?'})`
      : `Gambit Arena ${game.rated ? 'Rated' : 'Casual'} ${game.category ?? 'chess'} game`);

  const resultHeader = game.status === 'FINISHED' && game.result ? game.result : '*';
  const whiteElo = resolvePlayerElo(game.white, 'w', game);
  const blackElo = resolvePlayerElo(game.black, 'b', game);

  chess.setHeader('Event', eventName);
  chess.setHeader('Site', options.site || 'Gambit Arena');
  chess.setHeader('Date', formatPgnDate(game.endedAt || game.createdAt));
  chess.setHeader('Round', options.round || '-');
  chess.setHeader('White', resolvePlayerLabel(game.white, 'w', game));
  chess.setHeader('Black', resolvePlayerLabel(game.black, 'b', game));
  chess.setHeader('Result', resultHeader);

  if (game.timeControl) chess.setHeader('TimeControl', game.timeControl);
  if (whiteElo != null) chess.setHeader('WhiteElo', String(whiteElo));
  if (blackElo != null) chess.setHeader('BlackElo', String(blackElo));
  if (game.reason) chess.setHeader('Termination', game.reason);
  else if (game.status && game.status !== 'FINISHED') {
    chess.setHeader('Termination', 'UNTERMINATED');
  }

  return chess.pgn();
}

/**
 * Validates that a PGN string can be parsed cleanly by chess.js.
 */
export function isValidPgn(pgn) {
  if (typeof pgn !== 'string' || !pgn.trim()) return false;
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    return true;
  } catch {
    return false;
  }
}

/**
 * Generates a safe `.pgn` download filename for a game.
 */
export function buildPgnFilename(game) {
  const id = game?._id ? String(game._id) : 'export';
  return `game-${id}.pgn`;
}
