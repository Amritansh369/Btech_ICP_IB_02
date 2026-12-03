import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDb, ids } from './helpers/fakeDb.js';
import { applyMove } from '../src/services/game.service.js';
import {
  tick,
  trackGame,
  stopClock,
  startClock,
  parseTimeControl,
} from '../src/services/clock.service.js';
import { hasMatingMaterial } from '../src/services/gameEnd.service.js';

let db;
beforeEach(() => {
  db = installFakeDb();
});
afterEach(() => {
  db.restore();
  stopClock();
});

test('parseTimeControl', () => {
  assert.deepEqual(parseTimeControl('3+2'), { baseMs: 180_000, incMs: 2000 });
  assert.deepEqual(parseTimeControl('10+0'), { baseMs: 600_000, incMs: 0 });
});

test('elapsed time is deducted and the increment added', async () => {
  const g = ids(db.createGame());
  await applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }, 0); // first move is free
  const { moved } = await applyMove({ gameId: g.id, userId: g.b, uci: 'e7e5', moveNo: 2 }, 5000);
  assert.equal(moved.clocks.b, 180_000 - 5000 + 2000);
  assert.equal(moved.clocks.w, 180_000);
});

test('ticker flags the side to move (TIMEOUT, opponent wins)', async () => {
  const g = ids(db.createGame());
  await applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }, 0);
  assert.equal(await tick(179_999), 0);
  assert.equal(await tick(180_000), 1);
  const game = db.games.get(g.id);
  assert.equal(game.status, 'FINISHED');
  assert.equal(game.reason, 'TIMEOUT');
  assert.equal(game.result, '1-0');
  assert.equal(game.clocks.b, 0);
});

test('timeout is a draw when the winner cannot mate', async () => {
  const fen = '4k3/8/8/8/8/8/8/3QK3 w - - 0 1'; // white to move with K+Q; black has a lone king
  const game = db.createGame({ fen, status: 'ACTIVE', lastMoveAt: new Date(0), turn: 'w' });
  trackGame(game);
  await tick(180_000);
  assert.equal(game.result, '1/2-1/2');
  assert.equal(game.reason, 'TIMEOUT');
});

test('a move sent after the flag fell ends the game instead of being played', async () => {
  const g = ids(db.createGame());
  await applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }, 0);
  const r = await applyMove({ gameId: g.id, userId: g.b, uci: 'e7e5', moveNo: 2 }, 200_000);
  assert.equal(r.moved, null);
  assert.equal(r.over.reason, 'TIMEOUT');
  assert.equal(db.games.get(g.id).moves.length, 1);
});

test('WAITING game is aborted after the 20 s window', async () => {
  const game = db.createGame({ createdAt: new Date(0) });
  trackGame(game);
  assert.equal(await tick(19_999), 0);
  await tick(20_000);
  assert.equal(game.status, 'ABORTED');
  assert.equal(game.reason, 'ABORT');
  assert.equal(game.result, null);
});

test('a move that lands before the ticker runs keeps the game alive', async () => {
  const g = ids(db.createGame());
  await applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }, 19_000);
  await tick(20_000);
  assert.equal(db.games.get(g.id).status, 'ACTIVE');
});

test('startClock rebuilds deadlines from live games', async () => {
  const game = db.createGame({ createdAt: new Date(0) });
  db.createGame({ status: 'FINISHED' });
  assert.equal(await startClock(), 1);
  stopClock(); // stop the interval; re-track to test the rebuilt deadline directly
  trackGame(game);
  await tick(20_000);
  assert.equal(game.status, 'ABORTED');
});

test('hasMatingMaterial', () => {
  assert.equal(hasMatingMaterial('4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'w'), false);
  assert.equal(hasMatingMaterial('4k3/8/8/8/8/8/8/2B1K3 w - - 0 1', 'w'), false);
  assert.equal(hasMatingMaterial('4k3/8/8/8/8/8/8/1NB1K3 w - - 0 1', 'w'), true);
  assert.equal(hasMatingMaterial('4k3/8/8/8/8/8/P7/4K3 w - - 0 1', 'w'), true);
});
