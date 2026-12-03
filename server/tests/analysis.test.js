import http from 'http';
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Analysis, Game, User } from '../src/models/index.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../src/index.js');

let server;
let baseUrl;
let whiteUser;
let blackUser;
let outsider;
let adminUser;
let gameDoc;
let cachedAnalysis;

const samplePayload = {
  depth: 12,
  plies: [
    {
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      played: 'e2e4',
      best: 'e2e4',
      pv: ['e2e4', 'e7e5'],
      evalBefore: { cp: 20, mate: null },
      evalAfter: { cp: 25, mate: null },
      classification: 'Best',
    },
  ],
  accuracy: { w: 98.5, b: 92.0 },
};

function signFor(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET);
}

beforeEach(async () => {
  cachedAnalysis = null;
  whiteUser = new User({ name: 'White', email: 'w@test.com', passwordHash: 'h', role: 'player' });
  blackUser = new User({ name: 'Black', email: 'b@test.com', passwordHash: 'h', role: 'player' });
  outsider = new User({ name: 'Other', email: 'o@test.com', passwordHash: 'h', role: 'player' });
  adminUser = new User({ name: 'Admin', email: 'a@test.com', passwordHash: 'h', role: 'admin' });

  gameDoc = new Game({
    white: whiteUser._id,
    black: blackUser._id,
    timeControl: '3+2',
    category: 'blitz',
    status: 'FINISHED',
    clocks: { w: 180_000, b: 180_000 },
    result: '1-0',
    reason: 'RESIGN',
  });

  const usersById = new Map(
    [whiteUser, blackUser, outsider, adminUser].map((u) => [String(u._id), u])
  );

  mock.method(User, 'findById', async (id) => usersById.get(String(id)) ?? null);
  mock.method(Game, 'findById', async (id) =>
    String(id) === String(gameDoc._id) ? gameDoc : null
  );
  mock.method(Analysis, 'findOne', async ({ game }) =>
    cachedAnalysis && String(cachedAnalysis.game) === String(game) ? cachedAnalysis : null
  );
  mock.method(Analysis, 'create', async (doc) => {
    cachedAnalysis = new Analysis(doc);
    return cachedAnalysis;
  });

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

afterEach(async () => {
  mock.restoreAll();
  await new Promise((r) => server.close(r));
});

test('GET /api/v1/games/:id/analysis returns 404 when not cached, and 200 when cached', async () => {
  const miss = await fetch(`${baseUrl}/games/${gameDoc._id}/analysis`);
  assert.equal(miss.status, 404);
  const missBody = await miss.json();
  assert.equal(missBody.error.code, 'ANALYSIS_NOT_FOUND');

  cachedAnalysis = new Analysis({ game: gameDoc._id, ...samplePayload });
  const hit = await fetch(`${baseUrl}/games/${gameDoc._id}/analysis`);
  assert.equal(hit.status, 200);
  const hitBody = await hit.json();
  assert.equal(hitBody.success, true);
  assert.equal(hitBody.data.analysis.depth, 12);
});

test('POST /api/v1/games/:id/analysis enforces auth and player/admin access', async () => {
  const unauth = await fetch(`${baseUrl}/games/${gameDoc._id}/analysis`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(samplePayload),
  });
  assert.equal(unauth.status, 401);

  const forbidden = await fetch(`${baseUrl}/games/${gameDoc._id}/analysis`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${signFor(outsider)}`,
    },
    body: JSON.stringify(samplePayload),
  });
  assert.equal(forbidden.status, 403);

  const byPlayer = await fetch(`${baseUrl}/games/${gameDoc._id}/analysis`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${signFor(whiteUser)}`,
    },
    body: JSON.stringify(samplePayload),
  });
  assert.equal(byPlayer.status, 201);
  const createdBody = await byPlayer.json();
  assert.equal(createdBody.data.analysis.plies.length, 1);

  // Subsequent POST returns existing cached analysis without recreating
  const secondPost = await fetch(`${baseUrl}/games/${gameDoc._id}/analysis`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${signFor(adminUser)}`,
    },
    body: JSON.stringify({ ...samplePayload, depth: 14 }),
  });
  assert.equal(secondPost.status, 200);
  const secondBody = await secondPost.json();
  assert.equal(secondBody.data.analysis.depth, 12);
});

test('GET /api/v1/games/:id/analysis returns 404 for unknown game id', async () => {
  const unknownId = new mongoose.Types.ObjectId();
  const res = await fetch(`${baseUrl}/games/${unknownId}/analysis`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, 'GAME_NOT_FOUND');
});
