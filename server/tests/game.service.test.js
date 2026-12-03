import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDb, ids } from './helpers/fakeDb.js';
import {
  applyMove,
  getGameState,
  resign,
  abort,
  offerDraw,
  acceptDraw,
} from '../src/services/game.service.js';
import { withLock } from '../src/utils/lock.js';
import { stopClock } from '../src/services/clock.service.js';

let db;
beforeEach(() => {
  db = installFakeDb();
});
afterEach(() => {
  db.restore();
  stopClock();
});

const code = (c) => (e) => e.code === c;

test('legal first move: WAITING → ACTIVE and returns the game:moved payload', async () => {
  const g = ids(db.createGame());
  const { moved, over } = await applyMove(
    { gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 },
    1000
  );
  assert.equal(over, null);
  assert.equal(moved.san, 'e4');
  assert.equal(moved.moveNo, 1);
  assert.equal(moved.turn, 'b');
  assert.equal(moved.serverTs, 1000);
  const game = db.games.get(g.id);
  assert.equal(game.status, 'ACTIVE');
  assert.equal(game.moves.length, 1);
});

test('illegal move is rejected and changes nothing', async () => {
  const g = ids(db.createGame());
  await assert.rejects(
    applyMove({ gameId: g.id, userId: g.w, uci: 'e2e5', moveNo: 1 }),
    code('ILLEGAL_MOVE')
  );
  const game = db.games.get(g.id);
  assert.equal(game.moves.length, 0);
  assert.equal(game.status, 'WAITING');
  assert.equal(game.saves, 0);
});

test('wrong turn is rejected', async () => {
  const g = ids(db.createGame());
  await assert.rejects(
    applyMove({ gameId: g.id, userId: g.b, uci: 'e7e5', moveNo: 1 }),
    code('NOT_YOUR_TURN')
  );
});

test('stale moveNo is rejected', async () => {
  const g = ids(db.createGame());
  await assert.rejects(
    applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 2 }),
    code('STALE_MOVE')
  );
});

test('a non-player cannot move', async () => {
  const g = ids(db.createGame());
  await assert.rejects(
    applyMove({ gameId: g.id, userId: 'aaaaaaaaaaaaaaaaaaaaaaaa', uci: 'e2e4', moveNo: 1 }),
    code('NOT_A_PLAYER')
  );
});

test('two concurrent moves on one game: exactly one succeeds', async () => {
  const g = ids(db.createGame());
  const results = await Promise.allSettled([
    applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }),
    applyMove({ gameId: g.id, userId: g.w, uci: 'd2d4', moveNo: 1 }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(db.games.get(g.id).moves.length, 1);
});

test('checkmate ends the game and later moves get GAME_OVER', async () => {
  const g = ids(db.createGame());
  const line = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  let last;
  for (let i = 0; i < line.length; i++) {
    last = await applyMove(
      { gameId: g.id, userId: i % 2 ? g.b : g.w, uci: line[i], moveNo: i + 1 },
      1000 + i
    );
  }
  assert.deepEqual(
    { result: last.over.result, reason: last.over.reason },
    { result: '0-1', reason: 'CHECKMATE' }
  );
  assert.equal(db.games.get(g.id).status, 'FINISHED');
  await assert.rejects(
    applyMove({ gameId: g.id, userId: g.w, uci: 'a2a3', moveNo: 5 }),
    code('GAME_OVER')
  );
});

test('promotion is applied', async () => {
  const pgn = '[SetUp "1"]\n[FEN "8/P6k/8/8/8/8/8/K7 w - - 0 1"]\n\n*';
  const g = ids(db.createGame({ pgn, fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1' }));
  const { moved } = await applyMove({
    gameId: g.id,
    userId: g.w,
    uci: 'a7a8',
    promotion: 'q',
    moveNo: 1,
  });
  assert.equal(moved.san, 'a8=Q');
});

test('getGameState reports clocks running for the side to move', async () => {
  const g = ids(db.createGame());
  await applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }, 0);
  const s = await getGameState(g.id, 4000);
  assert.equal(s.clocks.w, 180_000);
  assert.equal(s.clocks.b, 176_000);
  assert.equal(s.moveNo, 1);
  assert.equal(s.white.id, g.w);
});

test('resign, abort and draw rules', async () => {
  const g = ids(db.createGame());
  await assert.rejects(resign({ gameId: g.id, userId: g.w }), code('GAME_NOT_STARTED'));
  await applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }, 0);
  await applyMove({ gameId: g.id, userId: g.b, uci: 'e7e5', moveNo: 2 }, 1);
  await assert.rejects(abort({ gameId: g.id, userId: g.w }), code('CANNOT_ABORT'));

  await offerDraw({ gameId: g.id, userId: g.w });
  await assert.rejects(acceptDraw({ gameId: g.id, userId: g.w }), code('NO_DRAW_OFFER'));
  // a move clears the pending offer
  await applyMove({ gameId: g.id, userId: g.w, uci: 'g1f3', moveNo: 3 }, 2);
  await assert.rejects(acceptDraw({ gameId: g.id, userId: g.b }), code('NO_DRAW_OFFER'));

  const { over } = await resign({ gameId: g.id, userId: g.b });
  assert.deepEqual(
    { result: over.result, reason: over.reason },
    { result: '1-0', reason: 'RESIGN' }
  );
});

test('abort before both sides moved', async () => {
  const g = ids(db.createGame());
  await applyMove({ gameId: g.id, userId: g.w, uci: 'e2e4', moveNo: 1 }, 0);
  const { over } = await abort({ gameId: g.id, userId: g.b });
  assert.equal(over.reason, 'ABORT');
  assert.equal(db.games.get(g.id).status, 'ABORTED');
});

test('withLock runs tasks for one key strictly in order', async () => {
  const log = [];
  const slow = (tag, ms) => () => new Promise((r) => setTimeout(() => (log.push(tag), r()), ms));
  await Promise.all([
    withLock('k', slow('a', 20)),
    withLock('k', slow('b', 0)),
    withLock('k', slow('c', 5)),
  ]);
  assert.deepEqual(log, ['a', 'b', 'c']);
});
