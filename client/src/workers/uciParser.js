/**
 * Pure UCI output parsing helpers for Stockfish WASM.
 * Normalises all centipawn and mate evaluations to White's point of view.
 */

export function parseUciInfo(line, sideToMove = 'w') {
  if (typeof line !== 'string' || !line.startsWith('info ')) return null;
  if (/\b(upperbound|lowerbound)\b/.test(line)) return null;

  const tokens = line.trim().split(/\s+/);
  let depth = null;
  let multipv = 1;
  let cp = null;
  let mate = null;
  let pv = null;

  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === 'depth' && i + 1 < tokens.length) {
      depth = Number(tokens[i + 1]);
      i += 1;
    } else if (tok === 'multipv' && i + 1 < tokens.length) {
      multipv = Number(tokens[i + 1]);
      i += 1;
    } else if (tok === 'score' && i + 2 < tokens.length) {
      const kind = tokens[i + 1];
      const raw = Number(tokens[i + 2]);
      const sign = sideToMove === 'b' ? -1 : 1;
      if (kind === 'cp' && Number.isFinite(raw)) {
        cp = raw * sign === 0 ? 0 : raw * sign;
        mate = null;
      } else if (kind === 'mate' && Number.isFinite(raw)) {
        mate = raw * sign === 0 ? 0 : raw * sign;
        cp = null;
      }
      i += 2;
    } else if (tok === 'pv') {
      pv = tokens.slice(i + 1);
      break;
    }
  }

  if (cp === null && mate === null) return null;

  return {
    depth: Number.isFinite(depth) ? depth : 0,
    multipv: Number.isFinite(multipv) ? multipv : 1,
    cp,
    mate,
    pv: pv || [],
  };
}

export function parseBestMove(line) {
  if (typeof line !== 'string' || !line.startsWith('bestmove ')) return null;
  const move = line.trim().split(/\s+/)[1];
  if (!move || move === '(none)') return null;
  return move;
}

export function sideToMoveFromFen(fen) {
  if (typeof fen !== 'string') return 'w';
  return fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
}
