export const CLASSIFICATIONS = [
  'Best',
  'Excellent',
  'Good',
  'Inaccuracy',
  'Mistake',
  'Blunder',
];

const MATE_CLAMP_CP = 1000;

/**
 * Convert an engine evaluation (White's POV) into centipawns clamped to [-1000, 1000].
 * Accepts `{ cp, mate }` objects or a raw centipawn number.
 */
export function evalToClampedCp(evalVal) {
  if (typeof evalVal === 'number' && Number.isFinite(evalVal)) {
    return Math.max(-MATE_CLAMP_CP, Math.min(MATE_CLAMP_CP, evalVal));
  }
  if (!evalVal || typeof evalVal !== 'object') return 0;

  if (evalVal.mate !== null && evalVal.mate !== undefined && evalVal.mate !== 0) {
    return evalVal.mate > 0 ? MATE_CLAMP_CP : -MATE_CLAMP_CP;
  }

  const cp = Number(evalVal.cp ?? 0);
  if (!Number.isFinite(cp)) return 0;
  return Math.max(-MATE_CLAMP_CP, Math.min(MATE_CLAMP_CP, cp));
}

/**
 * Compute eval loss in pawns from the mover's perspective (>= 0).
 * Both `evalBefore` and `evalAfter` must be normalised to White's POV.
 */
export function computeEvalLossPawns(evalBefore, evalAfter, turn = 'w') {
  const sign = turn === 'b' ? -1 : 1;
  const beforeMoverCp = evalToClampedCp(evalBefore) * sign;
  const afterMoverCp = evalToClampedCp(evalAfter) * sign;
  const lossCp = Math.max(0, beforeMoverCp - afterMoverCp);
  return lossCp / 100;
}

/**
 * Classify a move by eval loss in pawns (SPEC.md / PS section 12):
 * Best <= 0.05 | Excellent <= 0.2 | Good <= 0.5 | Inaccuracy <= 1.0 | Mistake <= 2.0 | Blunder > 2.0
 */
export function classifyLoss(lossPawns) {
  if (lossPawns <= 0.05) return 'Best';
  if (lossPawns <= 0.2) return 'Excellent';
  if (lossPawns <= 0.5) return 'Good';
  if (lossPawns <= 1.0) return 'Inaccuracy';
  if (lossPawns <= 2.0) return 'Mistake';
  return 'Blunder';
}

export function classifyMove({ evalBefore, evalAfter, turn = 'w', played, best }) {
  if (played && best && played === best) return 'Best';
  const loss = computeEvalLossPawns(evalBefore, evalAfter, turn);
  return classifyLoss(loss);
}
