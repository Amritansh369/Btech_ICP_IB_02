import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBestMove,
  parseUciInfo,
  sideToMoveFromFen,
} from '../src/workers/uciParser.js';
import { AI_LEVELS, getAiLevel, getThinkDelayMs } from '../src/config/aiLevels.js';

test('parseUciInfo normalises centipawn score to White POV', () => {
  const line = 'info depth 12 seldepth 16 multipv 1 score cp 145 nodes 12000 pv e2e4 e7e5 g1f3';
  const whitePov = parseUciInfo(line, 'w');
  assert.deepEqual(whitePov, {
    depth: 12,
    multipv: 1,
    cp: 145,
    mate: null,
    pv: ['e2e4', 'e7e5', 'g1f3'],
  });

  const blackTurn = parseUciInfo(line, 'b');
  assert.equal(blackTurn.cp, -145);
  assert.equal(blackTurn.mate, null);
});

test('parseUciInfo normalises mate score to White POV', () => {
  const line = 'info depth 14 score mate 3 pv d8h4 g2g3 h4e4';
  const whiteTurn = parseUciInfo(line, 'w');
  assert.equal(whiteTurn.mate, 3);
  assert.equal(whiteTurn.cp, null);

  const blackTurn = parseUciInfo(line, 'b');
  assert.equal(blackTurn.mate, -3);
  assert.equal(blackTurn.cp, null);
});

test('parseUciInfo ignores bound-only aspirational lines', () => {
  const upper = 'info depth 10 score cp 40 upperbound nodes 500 pv e2e4';
  const lower = 'info depth 10 score cp 80 lowerbound nodes 500 pv e2e4';
  assert.equal(parseUciInfo(upper, 'w'), null);
  assert.equal(parseUciInfo(lower, 'w'), null);
});

test('parseBestMove extracts move and handles (none)', () => {
  assert.equal(parseBestMove('bestmove e2e4 ponder e7e5'), 'e2e4');
  assert.equal(parseBestMove('bestmove (none)'), null);
  assert.equal(parseBestMove('info depth 1'), null);
});

test('sideToMoveFromFen detects w or b', () => {
  assert.equal(
    sideToMoveFromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'),
    'w'
  );
  assert.equal(
    sideToMoveFromFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'),
    'b'
  );
});

test('AI_LEVELS covers levels 1..8 with monotonic skill/depth and valid delays', () => {
  assert.equal(AI_LEVELS.length, 8);
  for (let i = 0; i < AI_LEVELS.length; i += 1) {
    const cfg = AI_LEVELS[i];
    assert.equal(cfg.level, i + 1);
    assert.ok(cfg.skill >= 0 && cfg.skill <= 20);
    assert.ok(cfg.depth >= 1 && cfg.movetime > 0);
    const delay = getThinkDelayMs(cfg);
    assert.ok(delay >= cfg.delayMs[0] && delay <= cfg.delayMs[1]);
  }
  assert.equal(getAiLevel(99).level, 4);
});
