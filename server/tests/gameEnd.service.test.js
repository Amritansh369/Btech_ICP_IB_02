import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { checkGameEnd } from '../src/services/gameEnd.service.js';
import { applyMove } from '../src/services/game.service.js';
import { stopClock } from '../src/services/clock.service.js';
import { installFakeDb, ids } from './helpers/fakeDb.js';

let db;
beforeEach(() => {
  db = installFakeDb();
});
afterEach(() => {
  db.restore();
  stopClock();
});

test('checkGameEnd returns null for an ongoing position', () => {
  const chess = new Chess();
  assert.equal(checkGameEnd(chess, {}), null);
});

test('checkGameEnd detects CHECKMATE for both sides', () => {
  const blackWins = new Chess();
  for (const m of ['f3', 'e5', 'g4', 'Qh4']) blackWins.move(m);
  assert.deepEqual(checkGameEnd(blackWins, {}), { result: '0-1', reason: 'CHECKMATE' });

  const whiteWins = new Chess();
  for (const m of ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7']) whiteWins.move(m);
  assert.deepEqual(checkGameEnd(whiteWins, {}), { result: '1-0', reason: 'CHECKMATE' });
});

test('applyMove + checkGameEnd detects STALEMATE', async () => {
  const fen = '7k/5Q2/8/6K1/8/8/8/8 w - - 0 1';
  const pgn = `[SetUp "1"]\n[FEN "${fen}"]\n\n*`;
  const g = ids(db.createGame({ fen, pgn, turn: 'w' }));

  const { moved, over } = await applyMove(
    { gameId: g.id, userId: g.w, uci: 'g5g6', moveNo: 1 },
    1000
  );
  assert.equal(moved.san, 'Kg6');
  assert.deepEqual(
    { result: over.result, reason: over.reason },
    { result: '1/2-1/2', reason: 'STALEMATE' }
  );
});

test('applyMove + checkGameEnd detects THREEFOLD repetition', async () => {
  const g = ids(db.createGame());
  const moves = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
  let res;
  for (let i = 0; i < moves.length; i += 1) {
    res = await applyMove(
      { gameId: g.id, userId: i % 2 === 0 ? g.w : g.b, uci: moves[i], moveNo: i + 1 },
      1000 + i * 10
    );
  }
  assert.deepEqual(
    { result: res.over.result, reason: res.over.reason },
    { result: '1/2-1/2', reason: 'THREEFOLD' }
  );
});

test('applyMove + checkGameEnd detects FIFTY_MOVE rule', async () => {
  const fen = '4k3/8/8/8/8/8/R6r/4K3 w - - 99 50';
  const pgn = `[SetUp "1"]\n[FEN "${fen}"]\n\n*`;
  const g = ids(db.createGame({ fen, pgn, turn: 'w' }));

  const { over } = await applyMove({ gameId: g.id, userId: g.w, uci: 'a2a3', moveNo: 1 }, 1000);
  assert.deepEqual(
    { result: over.result, reason: over.reason },
    { result: '1/2-1/2', reason: 'FIFTY_MOVE' }
  );
});

test('applyMove + checkGameEnd detects INSUFFICIENT material', async () => {
  const fen = '4k3/5B2/8/8/8/8/8/4K3 b - - 0 1';
  const pgn = `[SetUp "1"]\n[FEN "${fen}"]\n\n*`;
  const g = ids(db.createGame({ fen, pgn, turn: 'b' }));

  const { over } = await applyMove({ gameId: g.id, userId: g.b, uci: 'e8f7', moveNo: 1 }, 1000);
  assert.deepEqual(
    { result: over.result, reason: over.reason },
    { result: '1/2-1/2', reason: 'INSUFFICIENT' }
  );
});
