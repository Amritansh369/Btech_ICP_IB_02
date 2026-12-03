import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Chess } from 'chess.js';
import { checkGameEnd, finishGame } from '../src/services/gameEnd.service.js';
import { applyMove } from '../src/services/game.service.js';
import { stopClock } from '../src/services/clock.service.js';
import { Game, RatingHistory, User } from '../src/models/index.js';
import { setIO } from '../src/realtime/io.js';
import { installFakeDb, ids } from './helpers/fakeDb.js';

let db;
beforeEach(() => {
  db = installFakeDb();
});
afterEach(() => {
  db.restore();
  setIO(null);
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

function setupTransactionMocks(fakeUsers, historyRows, emitted) {
  let txCount = 0;
  mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(fn) {
      txCount += 1;
      return fn();
    },
    async endSession() {},
  }));
  mock.method(User, 'findById', async (id) => fakeUsers.get(String(id)) ?? null);
  mock.method(RatingHistory, 'insertMany', async (docs) => {
    historyRows.push(...docs);
    return docs;
  });
  setIO({
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        },
      };
    },
  });
  return () => txCount;
}

function makeFakeUser(name, blitz) {
  const u = new User({
    name,
    email: `${name.toLowerCase()}@example.com`,
    passwordHash: 'hash',
    ratings: { bullet: 1200, blitz, rapid: 1200 },
  });
  u.save = async function save() {
    return this;
  };
  return u;
}

test('finishGame runs Elo transaction once even when called twice (sequential & concurrent)', async () => {
  const riya = makeFakeUser('Riya', 1200);
  const kabir = makeFakeUser('Kabir', 1260);
  const fakeUsers = new Map([
    [String(riya._id), riya],
    [String(kabir._id), kabir],
  ]);
  const historyRows = [];
  const emitted = [];
  const getTxCount = setupTransactionMocks(fakeUsers, historyRows, emitted);

  const game = db.createGame({
    white: riya._id,
    black: kabir._id,
    status: 'ACTIVE',
    rated: true,
    category: 'blitz',
  });
  const gameId = String(game._id);

  // Concurrent double call + sequential third call
  const [first, second] = await Promise.all([
    finishGame(gameId, { result: '1-0', reason: 'RESIGN' }, 5000, { useTransaction: true }),
    finishGame(gameId, { result: '1-0', reason: 'RESIGN' }, 5001, { useTransaction: true }),
  ]);
  const third = await finishGame(gameId, { result: '0-1', reason: 'TIMEOUT' }, 5002, {
    useTransaction: true,
  });

  assert.equal(getTxCount(), 1);
  assert.ok(first);
  assert.equal(second, null);
  assert.equal(third, null);

  assert.equal(game.status, 'FINISHED');
  assert.equal(game.result, '1-0');
  assert.equal(game.reason, 'RESIGN');
  assert.deepEqual(game.ratingBefore.toObject(), { w: 1200, b: 1260 });
  assert.deepEqual(game.ratingDelta.toObject(), { w: 19, b: -19 });
  assert.equal(riya.ratings.blitz, 1219);
  assert.equal(kabir.ratings.blitz, 1241);
  assert.equal(riya.gamesPlayed.blitz, 1);
  assert.equal(kabir.gamesPlayed.blitz, 1);
  assert.equal(riya.stats.blitz.wins, 1);
  assert.equal(kabir.stats.blitz.losses, 1);

  assert.equal(historyRows.length, 2);
  assert.equal(historyRows[0].delta, 19);
  assert.equal(historyRows[1].delta, -19);

  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].room, `game:${gameId}`);
  assert.equal(emitted[0].event, 'game:over');
  assert.deepEqual(emitted[0].payload, {
    gameId,
    result: '1-0',
    reason: 'RESIGN',
    ratingDelta: { w: 19, b: -19 },
  });
});

test('finishGame does not update Elo or RatingHistory for unrated or aborted games', async () => {
  const riya = makeFakeUser('Riya', 1200);
  const kabir = makeFakeUser('Kabir', 1260);
  const fakeUsers = new Map([
    [String(riya._id), riya],
    [String(kabir._id), kabir],
  ]);
  const historyRows = [];
  const emitted = [];
  setupTransactionMocks(fakeUsers, historyRows, emitted);

  const casual = db.createGame({
    white: riya._id,
    black: kabir._id,
    status: 'ACTIVE',
    rated: false,
    category: 'blitz',
  });
  const res = await finishGame(String(casual._id), { result: '1-0', reason: 'CHECKMATE' }, 6000, {
    useTransaction: true,
  });
  assert.deepEqual(res.ratingDelta, { w: 0, b: 0 });
  assert.equal(riya.ratings.blitz, 1200);
  assert.equal(historyRows.length, 0);

  const waiting = db.createGame({
    white: riya._id,
    black: kabir._id,
    status: 'WAITING',
    rated: true,
    category: 'blitz',
  });
  const aborted = await finishGame(String(waiting._id), { result: null, reason: 'ABORT' }, 7000, {
    useTransaction: true,
  });
  assert.equal(waiting.status, 'ABORTED');
  assert.equal(aborted.result, null);
  assert.deepEqual(aborted.ratingDelta, { w: 0, b: 0 });
  assert.equal(historyRows.length, 0);
});
