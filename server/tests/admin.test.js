import http from 'http';
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Game, RatingHistory, Report, User } from '../src/models/index.js';
import { voidGame } from '../src/services/admin.service.js';
import { clearQueues, enqueue, queueSize } from '../src/services/matchmaking.service.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../src/index.js');

let server;
let baseUrl;
let adminUser;
let riya;
let kabir;
let adminToken;
let playerToken;
let fakeUsers;
let fakeGames;
let fakeHistory;
let fakeReports;

function makeChain(rows) {
  let result = [...rows];
  const chain = {
    sort() {
      return chain;
    },
    skip(n) {
      result = result.slice(n);
      return chain;
    },
    limit(n) {
      result = result.slice(0, n);
      return chain;
    },
    populate() {
      return chain;
    },
    async lean() {
      return result;
    },
  };
  return chain;
}

function makeUser(name, role, blitz = 1200) {
  const u = new User({
    name,
    email: `${name.toLowerCase()}@example.com`,
    passwordHash: 'secret-hash',
    role,
    ratings: { bullet: 1200, blitz, rapid: 1200 },
  });
  u.save = async function save() {
    return this;
  };
  return u;
}

beforeEach(async () => {
  clearQueues();
  adminUser = makeUser('Admin', 'admin');
  riya = makeUser('Riya', 'player', 1219);
  riya.gamesPlayed.blitz = 1;
  riya.stats.blitz.wins = 1;

  kabir = makeUser('Kabir', 'player', 1241);
  kabir.gamesPlayed.blitz = 1;
  kabir.stats.blitz.losses = 1;

  fakeUsers = new Map([
    [String(adminUser._id), adminUser],
    [String(riya._id), riya],
    [String(kabir._id), kabir],
  ]);

  const g = new Game({
    white: riya._id,
    black: kabir._id,
    timeControl: '3+2',
    category: 'blitz',
    rated: true,
    status: 'FINISHED',
    clocks: { w: 180000, b: 180000 },
    result: '1-0',
    reason: 'RESIGN',
    ratingBefore: { w: 1200, b: 1260 },
    ratingDelta: { w: 19, b: -19 },
    endedAt: new Date(),
  });
  g.save = async function save() {
    return this;
  };
  fakeGames = new Map([[String(g._id), g]]);

  fakeHistory = [
    { _id: new mongoose.Types.ObjectId(), user: riya._id, game: g._id, rating: 1219, delta: 19 },
    { _id: new mongoose.Types.ObjectId(), user: kabir._id, game: g._id, rating: 1241, delta: -19 },
  ];

  const rep = new Report({
    reporter: kabir._id,
    reported: riya._id,
    game: g._id,
    reason: 'Suspicious engine moves',
  });
  rep.save = async function save() {
    return this;
  };
  fakeReports = [rep];

  adminToken = jwt.sign({ sub: String(adminUser._id), role: 'admin' }, process.env.JWT_SECRET);
  playerToken = jwt.sign({ sub: String(riya._id), role: 'player' }, process.env.JWT_SECRET);

  mock.method(User, 'findById', async (id) => fakeUsers.get(String(id)) ?? null);
  mock.method(User, 'find', (filter) => {
    const all = [...fakeUsers.values()].filter((u) => {
      if (!filter.$or) return true;
      return filter.$or.some((cond) =>
        cond.name ? cond.name.test(u.name) : cond.email.test(u.email)
      );
    });
    return makeChain(all);
  });
  mock.method(User, 'countDocuments', async () => fakeUsers.size);

  mock.method(Game, 'findById', async (id) => fakeGames.get(String(id)) ?? null);
  mock.method(RatingHistory, 'deleteMany', async (filter) => {
    const before = fakeHistory.length;
    fakeHistory = fakeHistory.filter((h) => String(h.game) !== String(filter.game));
    return { deletedCount: before - fakeHistory.length };
  });

  mock.method(Report, 'find', (filter) => {
    const rows = fakeReports.filter((r) => !filter.status || r.status === filter.status);
    return makeChain(rows);
  });
  mock.method(Report, 'countDocuments', async () => fakeReports.length);
  mock.method(
    Report,
    'findById',
    async (id) => fakeReports.find((r) => String(r._id) === String(id)) ?? null
  );

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

afterEach(async () => {
  clearQueues();
  mock.restoreAll();
  await new Promise((r) => server.close(r));
});

async function adminApi(path, options = {}, token = adminToken) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  return { status: res.status, body: await res.json() };
}

test('admin routes reject unauthenticated and non-admin callers', async () => {
  const unauth = await adminApi('/admin/users', {}, null);
  assert.equal(unauth.status, 401);

  const player = await adminApi('/admin/users', {}, playerToken);
  assert.equal(player.status, 403);
  assert.equal(player.body.error.code, 'FORBIDDEN');
});

test('admin can list users, ban/unban (removing queued user), and list/update reports', async () => {
  const list = await adminApi('/admin/users?search=riya');
  assert.equal(list.status, 200);
  assert.equal(list.body.data.items.length, 1);
  assert.equal(list.body.data.items[0].name, 'Riya');
  assert.equal('passwordHash' in list.body.data.items[0], false);

  enqueue({ timeControl: '3+2', userId: String(riya._id), socketId: 's1', rating: 1219, rated: true });
  assert.equal(queueSize('3+2'), 1);

  const banned = await adminApi(`/admin/users/${riya._id}/ban`, {
    method: 'PATCH',
    body: JSON.stringify({ isBanned: true }),
  });
  assert.equal(banned.status, 200);
  assert.equal(banned.body.data.user.isBanned, true);
  assert.equal(queueSize('3+2'), 0);

  const reports = await adminApi('/admin/reports?status=OPEN');
  assert.equal(reports.status, 200);
  assert.equal(reports.body.data.items.length, 1);

  const repId = reports.body.data.items[0]._id;
  const resolved = await adminApi(`/admin/reports/${repId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'REVIEWED' }),
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.data.report.status, 'REVIEWED');
});

test('voidGame reverts both ratingDelta values and removes RatingHistory in a transaction', async () => {
  let txRuns = 0;
  mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(fn) {
      txRuns += 1;
      return fn();
    },
    async endSession() {},
  }));

  const [game] = fakeGames.values();
  const voided = await voidGame(String(game._id), { useTransaction: true });

  assert.equal(txRuns, 1);
  assert.equal(voided.status, 'VOIDED');
  assert.equal(riya.ratings.blitz, 1200);
  assert.equal(kabir.ratings.blitz, 1260);
  assert.equal(riya.gamesPlayed.blitz, 0);
  assert.equal(kabir.gamesPlayed.blitz, 0);
  assert.equal(riya.stats.blitz.wins, 0);
  assert.equal(kabir.stats.blitz.losses, 0);
  assert.equal(fakeHistory.length, 0);

  // Calling void again fails with 409 INVALID_GAME_STATE (cannot double-revert)
  await assert.rejects(voidGame(String(game._id), { useTransaction: true }), {
    status: 409,
    code: 'INVALID_GAME_STATE',
  });
});

test('POST /api/v1/admin/games/:id/void voids game over HTTP and rejects second void', async () => {
  const [game] = fakeGames.values();
  const res = await adminApi(`/admin/games/${game._id}/void`, { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.game.status, 'VOIDED');
  assert.equal(riya.ratings.blitz, 1200);
  assert.equal(kabir.ratings.blitz, 1260);
  assert.equal(fakeHistory.length, 0);

  const second = await adminApi(`/admin/games/${game._id}/void`, { method: 'POST' });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'INVALID_GAME_STATE');
});
