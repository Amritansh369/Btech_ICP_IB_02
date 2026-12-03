const WIN_PCT_MATE_CP = 10_000;

/**
 * Convert `{ cp, mate }` (White's POV) or numeric cp into unbounded centipawns for win%.
 */
export function evalToCpForWinPct(evalVal) {
  if (typeof evalVal === 'number' && Number.isFinite(evalVal)) return evalVal;
  if (!evalVal || typeof evalVal !== 'object') return 0;
  if (evalVal.mate !== null && evalVal.mate !== undefined && evalVal.mate !== 0) {
    return evalVal.mate > 0 ? WIN_PCT_MATE_CP : -WIN_PCT_MATE_CP;
  }
  const cp = Number(evalVal.cp ?? 0);
  return Number.isFinite(cp) ? cp : 0;
}

/**
 * Lichess-style winning chances percentage (PS section 12):
 * winPct(cp) = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)
 */
export function winPct(cp) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/**
 * Mover's winning percentage (0..100) given a White-POV evaluation and side to move.
 */
export function moverWinPct(evalVal, turn = 'w') {
  const cpWhite = evalToCpForWinPct(evalVal);
  const cpMover = turn === 'b' ? -cpWhite : cpWhite;
  return winPct(cpMover);
}

/**
 * Per-move accuracy (PS section 12), clamped to 0..100:
 * moveAcc = 103.1668 * exp(-0.04354 * (winBefore - winAfter)) - 3.1669
 */
export function moveAccuracy(winBefore, winAfter) {
  const diff = winBefore - winAfter;
  const raw = 103.1668 * Math.exp(-0.04354 * diff) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

/**
 * Compute average accuracy `{ w, b }` across analysed plies.
 * Ply index 0 is White's first move unless `ply.turn` is provided (supports FEN turn fallback).
 */
export function computeGameAccuracy(plies) {
  const buckets = { w: [], b: [] };

  for (let i = 0; i < plies.length; i += 1) {
    const ply = plies[i];
    const turn = ply.turn || ply.fen?.split(' ')[1] || (i % 2 === 0 ? 'w' : 'b');
    const winBefore = moverWinPct(ply.evalBefore, turn);
    const winAfter = moverWinPct(ply.evalAfter, turn);
    const acc =
      ply.played && ply.best && ply.played === ply.best
        ? 100
        : moveAccuracy(winBefore, winAfter);

    if (turn === 'b') buckets.b.push(acc);
    else buckets.w.push(acc);
  }

  const avg = (arr) =>
    arr.length === 0 ? 100 : round1(arr.reduce((sum, x) => sum + x, 0) / arr.length);

  return {
    w: avg(buckets.w),
    b: avg(buckets.b),
  };
}
