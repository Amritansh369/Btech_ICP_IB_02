import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyLoss, classifyMove, computeEvalLossPawns } from '../src/review/classify.js';
import { computeGameAccuracy, moveAccuracy, winPct } from '../src/review/accuracy.js';
import { analyseGame } from '../src/review/analyseGame.js';

test('classifyLoss matches exact pawn-loss thresholds', () => {
  assert.equal(classifyLoss(0), 'Best');
  assert.equal(classifyLoss(0.05), 'Best');
  assert.equal(classifyLoss(0.06), 'Excellent');
  assert.equal(classifyLoss(0.2), 'Excellent');
  assert.equal(classifyLoss(0.5), 'Good');
  assert.equal(classifyLoss(1.0), 'Inaccuracy');
  assert.equal(classifyLoss(2.0), 'Mistake');
  assert.equal(classifyLoss(2.01), 'Blunder');
});

test('classifyMove handles White/Black POV and mate scores sensibly', () => {
  // White drops from +1.0 to +0.2 -> 0.8 loss -> Inaccuracy
  assert.equal(
    classifyMove({
      evalBefore: { cp: 100, mate: null },
      evalAfter: { cp: 20, mate: null },
      turn: 'w',
      played: 'a2a3',
      best: 'g1f3',
    }),
    'Inaccuracy'
  );

  // Black drops from -1.5 (Black ahead 1.5) to +1.0 (White ahead 1.0) -> 2.5 loss -> Blunder
  assert.equal(
    classifyMove({
      evalBefore: { cp: -150, mate: null },
      evalAfter: { cp: 100, mate: null },
      turn: 'b',
      played: 'h7h6',
      best: 'g8f6',
    }),
    'Blunder'
  );

  // Keeping a forced mate (mate 3 -> mate 5) is not penalized as a blunder
  assert.equal(
    classifyMove({
      evalBefore: { cp: null, mate: 3 },
      evalAfter: { cp: null, mate: 5 },
      turn: 'w',
      played: 'd1h5',
      best: 'd1f3',
    }),
    'Best'
  );

  // Losing a forced mate down to +2.0 pawns is a Blunder
  assert.equal(
    classifyMove({
      evalBefore: { cp: null, mate: 2 },
      evalAfter: { cp: 200, mate: null },
      turn: 'w',
      played: 'a2a3',
      best: 'd1h5',
    }),
    'Blunder'
  );

  // Improving from +14.0 pawns to forced mate is Best
  assert.equal(
    classifyMove({
      evalBefore: { cp: 1400, mate: null },
      evalAfter: { cp: null, mate: 2 },
      turn: 'w',
      played: 'd1h5',
      best: 'd1h5',
    }),
    'Best'
  );

  // Negative eval gain clamps loss to 0
  assert.equal(computeEvalLossPawns({ cp: 0, mate: null }, { cp: 120, mate: null }, 'w'), 0);
});

test('accuracy formulas match Lichess win% and clamping', () => {
  assert.ok(Math.abs(winPct(0) - 50) < 1e-9);
  assert.ok(Math.abs(winPct(200) + winPct(-200) - 100) < 1e-9);
  assert.ok(Math.abs(winPct(200) - 67.615) < 0.01);

  // Zero win% loss -> ~99.9999; improving win% clamps at 100
  assert.ok(Math.abs(moveAccuracy(50, 50) - 100) < 1e-3);
  assert.equal(moveAccuracy(40, 60), 100);
  // Significant drop (~25% win loss) -> ~31.6
  const accDrop = moveAccuracy(75, 50);
  assert.ok(accDrop > 30 && accDrop < 33);

  const gameAcc = computeGameAccuracy([
    {
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      played: 'e2e4',
      best: 'e2e4',
      evalBefore: { cp: 20, mate: null },
      evalAfter: { cp: 20, mate: null },
    },
    {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      played: 'h7h5',
      best: 'e7e5',
      evalBefore: { cp: 20, mate: null },
      evalAfter: { cp: 180, mate: null },
    },
  ]);
  assert.equal(gameAcc.w, 100);
  assert.ok(gameAcc.b < 70 && gameAcc.b > 40);
});

test('analyseGame walks every ply, reports progress, and supports cancellation', async () => {
  const pgn = '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#';
  const progressEvents = [];
  let calls = 0;

  const result = await analyseGame({
    pgn,
    depth: 12,
    onProgress: (p) => progressEvents.push(p),
    analyse: async () => {
      calls += 1;
      return { bestmove: 'e2e4', cp: 30, mate: null, pv: ['e2e4', 'e7e5'], depth: 12 };
    },
  });

  assert.equal(result.depth, 12);
  assert.equal(result.plies.length, 7);
  // 7 plies; final ply is checkmate so engine runs 7 times instead of 14
  assert.equal(calls, 7);
  assert.equal(progressEvents[0].current, 0);
  assert.equal(progressEvents.at(-1).current, 7);
  assert.equal(progressEvents.at(-1).total, 7);
  assert.deepEqual(result.plies.at(-1).evalAfter, { cp: null, mate: 1 });

  // Cancellation stops early and triggers cancel()
  const controller = new AbortController();
  let cancelCalled = false;
  await assert.rejects(
    () =>
      analyseGame({
        pgn,
        signal: controller.signal,
        cancel: () => {
          cancelCalled = true;
        },
        analyse: async () => {
          controller.abort();
          return { bestmove: 'e2e4', cp: 20, mate: null, pv: ['e2e4'], depth: 12 };
        },
      }),
    { name: 'AbortError' }
  );
  assert.equal(cancelCalled, true);
});
