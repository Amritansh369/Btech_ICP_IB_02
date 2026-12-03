// Elo helpers (pure, unit-tested). See SPEC.md section "Ratings".
export const expected = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));

export function eloDelta(ra, rb, score, k = Number(process.env.ELO_K) || 32) {
  return Math.round(k * (score - expected(ra, rb)));
}
