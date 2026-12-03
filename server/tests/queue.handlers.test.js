import { test, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { io as connect } from 'socket.io-client';
import { Game, User } from '../src/models/index.js';
import { initRealtime } from '../src/realtime/index.js';
import { stopClock, trackedCount } from '../src/services/clock.service.js';
import { clearQueues, queueSize, stopMatchmaker } from '../src/services/matchmaking.service.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

let server;
let url;
const sockets = [];
let fakeUsers;
let fakeGames;

function installFakeStores() {
  fakeUsers = new Map();
  fakeGames = new Map();

  mock.method(User, 'findById', async (id) => fakeUsers.get(String(id)) ?? null);
  mock.method(Game, 'create', async (doc) => {
    const game = new Game(doc);
    fakeGames.set(String(game._id), game);
    return game;
  });
}

function addUser(name, blitz = 1200, isBanned = false) {
  const user = new User({
    name,
    email: `${name.toLowerCase()}@example.com`,
    passwordHash: 'hash',
    ratings: { bullet: 1200, blitz, rapid: 1200 },
    isBanned,
  });
  fakeUsers.set(String(user._id), user);
  return user;
}

function client(userId) {
  const s = connect(url, {
    auth: { token: jwt.sign({ sub: String(userId) }, process.env.JWT_SECRET) },
    forceNew: true,
    transports: ['websocket'],
  });
  sockets.push(s);
  return s;
}

const once = (s, event) => new Promise((r) => s.once(event, r));
const emit = (s, event, payload) => new Promise((r) => s.emit(event, payload, r));

before(async () => {
  server = http.createServer();
  initRealtime(server);
  await new Promise((r) => server.listen(0, r));
  url = `http://localhost:${server.address().port}`;
});

after(async () => {
  stopMatchmaker();
  stopClock();
  await new Promise((r) => server.close(r));
});

beforeEach(() => {
  clearQueues();
  installFakeStores();
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
  mock.restoreAll();
  stopClock();
  clearQueues();
});

test('queue:join and queue:leave reject invalid payloads with BAD_REQUEST', async () => {
  const u = addUser('Riya', 1200);
  const s = client(u._id);

  const errJoin = once(s, 'queue:error');
  const ackJoin = await emit(s, 'queue:join', { timeControl: '99+0', rated: true });
  assert.deepEqual(ackJoin, { ok: false, code: 'BAD_REQUEST' });
  assert.equal((await errJoin).code, 'BAD_REQUEST');

  const ackLeave = await emit(s, 'queue:leave', { timeControl: 123 });
  assert.deepEqual(ackLeave, { ok: false, code: 'BAD_REQUEST' });
});

test('banned user cannot join queue and socket is disconnected', async () => {
  const u = addUser('BannedUser', 1200, true);
  const s = client(u._id);
  const disconnected = once(s, 'disconnect');
  const err = once(s, 'queue:error');

  const ack = await emit(s, 'queue:join', { timeControl: '3+2', rated: true });
  assert.deepEqual(ack, { ok: false, code: 'ACCOUNT_BANNED' });
  assert.equal((await err).code, 'ACCOUNT_BANNED');
  await disconnected;
});

test('two matching players create a WAITING game, track clocks, and receive match:found', async () => {
  const riya = addUser('Riya', 1200);
  const kabir = addUser('Kabir', 1260);
  const s1 = client(riya._id);
  const s2 = client(kabir._id);

  const m1P = once(s1, 'match:found');
  const m2P = once(s2, 'match:found');

  assert.equal((await emit(s1, 'queue:join', { timeControl: '3+2', rated: true })).ok, true);
  assert.equal(queueSize('3+2'), 1);

  assert.equal((await emit(s2, 'queue:join', { timeControl: '3+2', rated: true })).ok, true);
  const [m1, m2] = await Promise.all([m1P, m2P]);

  assert.equal(m1.gameId, m2.gameId);
  assert.deepEqual(new Set([m1.colour, m2.colour]), new Set(['w', 'b']));
  assert.equal(m1.opponent.name, 'Kabir');
  assert.equal(m1.opponent.rating, 1260);
  assert.equal(m2.opponent.name, 'Riya');
  assert.equal(m2.opponent.rating, 1200);

  const game = fakeGames.get(m1.gameId);
  assert.equal(game.status, 'WAITING');
  assert.equal(game.timeControl, '3+2');
  assert.equal(game.category, 'blitz');
  assert.deepEqual(game.clocks.toObject(), { w: 180_000, b: 180_000 });
  assert.equal(game.incMs, 2000);
  assert.equal(trackedCount(), 1);
  assert.equal(queueSize(), 0);
});

test('queue:leave and disconnect remove player from queue', async () => {
  const u1 = addUser('Alice', 1200);
  const u2 = addUser('Bob', 1200);
  const s1 = client(u1._id);
  const s2 = client(u2._id);

  await emit(s1, 'queue:join', { timeControl: '5+0', rated: true });
  assert.equal(queueSize('5+0'), 1);
  assert.equal((await emit(s1, 'queue:leave', {})).ok, true);
  assert.equal(queueSize('5+0'), 0);

  await emit(s2, 'queue:join', { timeControl: '5+0', rated: true });
  assert.equal(queueSize('5+0'), 1);
  s2.disconnect();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(queueSize('5+0'), 0);
});
