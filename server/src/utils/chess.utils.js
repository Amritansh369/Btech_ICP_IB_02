// Shared chess & game metadata helpers for Member 3 services.

export const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const UCI_PATTERN = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;

export function idOf(ref) {
  if (ref == null) return null;
  return ref._id ? String(ref._id) : String(ref);
}

/**
 * Maps a standard PGN game result to numeric actual scores for White and Black.
 * Returns null for ongoing or non-scored games.
 */
export function resultToScores(result) {
  if (result === '1-0') return { w: 1, b: 0 };
  if (result === '0-1') return { w: 0, b: 1 };
  if (result === '1/2-1/2') return { w: 0.5, b: 0.5 };
  return null;
}

/**
 * Formats a date as a PGN header date (`YYYY.MM.DD` in UTC) or `????.??.??`.
 */
export function formatPgnDate(dateValue) {
  if (!dateValue) return '????.??.??';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '????.??.??';
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

export function isAiGame(game) {
  return Boolean(game && (game.mode === 'AI' || game.aiLevel != null));
}

export function resolvePlayerLabel(player, colour, game) {
  if (player && typeof player === 'object' && player.name) return player.name;
  if (!player && isAiGame(game)) {
    return `Gambit AI (Level ${game.aiLevel ?? '?'})`;
  }
  return 'Anonymous';
}

export function resolvePlayerElo(player, colour, game) {
  const preGame = game?.ratingBefore?.[colour];
  if (typeof preGame === 'number' && Number.isFinite(preGame)) return preGame;
  const catRating = player && typeof player === 'object' ? player.ratings?.[game?.category] : null;
  if (typeof catRating === 'number' && Number.isFinite(catRating)) return catRating;
  return null;
}

export function parseUciMove(uci) {
  const m = UCI_PATTERN.exec(String(uci ?? ''));
  if (!m) return null;
  return {
    from: m[1],
    to: m[2],
    ...(m[3] ? { promotion: m[3] } : {}),
  };
}
