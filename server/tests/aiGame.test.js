import http from 'http';
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { Game, User } from '../src/models/index.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../src/index.js');

let server;
let baseUrl;
let player;
let token;
let savedGames;

beforeEach(async () => {
  savedGames = [];
  player = new User({
    name: 'Riya',
    email: 'riya@example.com',
    passwordHash: 'hash',
  });
  player.save = async function save() {
    return this;
  };
  token = jwt.sign({ sub: String(player._id), role: 'player' }, process.env.JWT_SECRET);

  mock.method(User, 'findById', async (id) => (String(id) === String(player._id) ? player : null));
  mock.method(Game, 'create', async (doc) => {
    const g = new Game(doc);
    savedGames.push(g);
    return g;
  });

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

afterEach(async () => {
  mock.restoreAll();
  await new Promise((r) => server.close(r));
});

async function postAi(body, authToken = token) {
  const headers = { 'content-type': 'application/json' };
  if (authToken) headers.authorization = `Bearer ${authToken}`;
  const res = await fetch(`${baseUrl}/games/ai`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('POST /api/v1/games/ai requires authentication', async () => {
  const { status, body } = await postAi(
    {
      pgn: '1. e4 e5',
      aiLevel: 4,
      colour: 'w',
      result: '1-0',
      reason: 'RESIGN',
    },
    null
  );
  assert.equal(status, 401);
  assert.equal(body.error.code, 'UNAUTHENTICATED');
});

test('POST /api/v1/games/ai re-validates PGN, saves unrated AI game, and updates vsAI stats', async () => {
  const scholarsMate = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#';
  const { status, body } = await postAi({
    pgn: scholarsMate,
    aiLevel: 4,
    colour: 'w',
    result: '1-0',
    reason: 'CHECKMATE',
    timeControl: '5+0',
  });

  assert.equal(status, 201);
  assert.equal(body.success, true);
  const g = body.data.game;
  assert.equal(g.mode, 'AI');
  assert.equal(g.rated, false);
  assert.equal(g.status, 'FINISHED');
  assert.equal(g.aiLevel, 4);
  assert.equal(g.white, String(player._id));
  assert.equal(g.black, null);
  assert.equal(g.moves.length, 7);
  assert.deepEqual(g.ratingDelta, { w: 0, b: 0 });
  assert.equal(player.stats.vsAI.wins, 1);
  assert.equal(player.ratings.blitz, 1200);
});

test('POST /api/v1/games/ai supports playing as Black and resigning', async () => {
  const { status, body } = await postAi({
    pgn: '1. e4 e5 2. Nf3 Nc6',
    aiLevel: 6,
    colour: 'b',
    result: '1-0',
    reason: 'RESIGN',
  });

  assert.equal(status, 201);
  assert.equal(body.data.game.white, null);
  assert.equal(body.data.game.black, String(player._id));
  assert.equal(player.stats.vsAI.losses, 1);
});

test('POST /api/v1/games/ai rejects illegal PGNs and forged results/reasons', async () => {
  const badPgn = await postAi({
    pgn: '1. e4 e5 2. Qh5 Ke7 3. Qxe9#',
    aiLevel: 2,
    colour: 'w',
    result: '1-0',
    reason: 'CHECKMATE',
  });
  assert.equal(badPgn.status, 400);
  assert.equal(badPgn.body.error.code, 'INVALID_PGN');

  // Fool's mate where Black won, but caller claims 1-0
  const forgedWinner = await postAi({
    pgn: '1. f3 e5 2. g4 Qh4#',
    aiLevel: 4,
    colour: 'w',
    result: '1-0',
    reason: 'CHECKMATE',
  });
  assert.equal(forgedWinner.status, 400);
  assert.equal(forgedWinner.body.error.code, 'INVALID_RESULT');

  // Ongoing position claiming CHECKMATE
  const fakeMate = await postAi({
    pgn: '1. e4 e5',
    aiLevel: 4,
    colour: 'w',
    result: '1-0',
    reason: 'CHECKMATE',
  });
  assert.equal(fakeMate.status, 400);
  assert.equal(fakeMate.body.error.code, 'INVALID_RESULT');
  assert.equal(savedGames.length, 0);
});
