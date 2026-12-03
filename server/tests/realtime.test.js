// End-to-end over real Socket.io (in-memory game store, no MongoDB).
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { io as connect } from 'socket.io-client';
import { installFakeDb, ids } from './helpers/fakeDb.js';
import { initRealtime } from '../src/realtime/index.js';
import { resetPresence } from '../src/realtime/presence.js';
import { stopClock } from '../src/services/clock.service.js';

process.env.JWT_SECRET = 'test-secret';

let server;
let url;
let db;
const sockets = [];

before(async () => {
  server = http.createServer();
  initRealtime(server);
  await new Promise((r) => server.listen(0, r));
  url = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
});

beforeEach(() => {
  db = installFakeDb();
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
  db.restore();
  stopClock();
  resetPresence();
});

function client(userId) {
  const s = connect(url, {
    auth: { token: jwt.sign({ sub: userId }, 'test-secret') },
    forceNew: true,
    transports: ['websocket'],
  });
  sockets.push(s);
  return s;
}

const once = (s, event) => new Promise((r) => s.once(event, r));
const emit = (s, event, payload) => new Promise((r) => s.emit(event, payload, r));

async function join(s, gameId) {
  const state = once(s, 'game:state');
  const ack = await emit(s, 'game:join', { gameId });
  assert.equal(ack.ok, true);
  return state;
}

test('rejects a socket without a valid token', async () => {
  const s = connect(url, { auth: { token: 'nope' }, forceNew: true, transports: ['websocket'] });
  sockets.push(s);
  const err = await once(s, 'connect_error');
  assert.equal(err.message, 'UNAUTHENTICATED');
});

test('moves are broadcast to players and spectators; spectators cannot move', async () => {
  const g = ids(db.createGame());
  const white = client(g.w);
  const black = client(g.b);
  const spec = client(String(new mongoose.Types.ObjectId()));

  assert.equal((await join(white, g.id)).you, 'w');
  assert.equal((await join(black, g.id)).you, 'b');
  const specState = await join(spec, g.id);
  assert.equal(specState.you, 'spectator');
  assert.equal(specState.spectators, 1);

  const seen = Promise.all([
    once(white, 'game:moved'),
    once(black, 'game:moved'),
    once(spec, 'game:moved'),
  ]);
  assert.equal((await emit(white, 'game:move', { gameId: g.id, uci: 'e2e4', moveNo: 1 })).ok, true);
  for (const m of await seen) assert.equal(m.san, 'e4');

  const err = once(spec, 'game:error');
  const ack = await emit(spec, 'game:move', { gameId: g.id, uci: 'e7e5', moveNo: 2 });
  assert.deepEqual(ack, { ok: false, code: 'NOT_A_PLAYER' });
  assert.equal((await err).code, 'NOT_A_PLAYER');
});

test('bad payloads are rejected with BAD_REQUEST', async () => {
  const g = ids(db.createGame());
  const white = client(g.w);
  await join(white, g.id);
  const ack = await emit(white, 'game:move', { gameId: g.id, uci: 'e2e4', moveNo: 'one' });
  assert.deepEqual(ack, { ok: false, code: 'BAD_REQUEST' });
});

test('reconnect mid-game restores identical state and reports opponent status', async () => {
  const g = ids(db.createGame());
  const white = client(g.w);
  const black = client(g.b);
  await join(white, g.id);
  await join(black, g.id);
  await emit(white, 'game:move', { gameId: g.id, uci: 'e2e4', moveNo: 1 });
  await emit(black, 'game:move', { gameId: g.id, uci: 'c7c5', moveNo: 2 });
  await emit(white, 'game:draw-offer', { gameId: g.id });
  const before = await join(client(g.w), g.id); // a second tab, to compare against

  const offline = once(black, 'opponent:status');
  white.disconnect();
  // still connected through the second tab, so no offline event yet
  const raced = await Promise.race([
    offline.then(() => 'event'),
    new Promise((r) => setTimeout(() => r('none'), 150)),
  ]);
  assert.equal(raced, 'none');

  const fresh = client(g.w);
  const after = await join(fresh, g.id);
  for (const key of [
    'fen',
    'pgn',
    'moves',
    'moveNo',
    'turn',
    'status',
    'drawOfferBy',
    'white',
    'black',
  ]) {
    assert.deepEqual(after[key], before[key], key);
  }
  assert.equal(after.clocks.b, before.clocks.b); // not on move: frozen
  const ran = before.clocks.w - after.clocks.w; // on move: kept running while away
  assert.ok(ran > 0 && ran < 1000, `white clock ran ${ran} ms`);
  assert.equal(after.presence.w.connected, true);

  // last white socket leaves -> black is told
  for (const s of sockets) if (s !== black && s.connected) s.disconnect();
  const status = await offline;
  assert.deepEqual(
    { colour: status.colour, connected: status.connected },
    { colour: 'w', connected: false }
  );

  const back = once(black, 'opponent:status');
  await join(client(g.w), g.id);
  assert.equal((await back).connected, true);
});

test('draw: the offerer cannot accept, the opponent can', async () => {
  const g = ids(db.createGame());
  const white = client(g.w);
  const black = client(g.b);
  await join(white, g.id);
  await join(black, g.id);
  await emit(white, 'game:move', { gameId: g.id, uci: 'e2e4', moveNo: 1 });
  await emit(black, 'game:move', { gameId: g.id, uci: 'e7e5', moveNo: 2 });

  const offered = once(black, 'game:draw-offered');
  await emit(white, 'game:draw-offer', { gameId: g.id });
  assert.equal((await offered).by, 'w');

  assert.deepEqual(await emit(white, 'game:draw-accept', { gameId: g.id }), {
    ok: false,
    code: 'NO_DRAW_OFFER',
  });

  const over = Promise.all([once(white, 'game:over'), once(black, 'game:over')]);
  assert.equal((await emit(black, 'game:draw-accept', { gameId: g.id })).ok, true);
  for (const o of await over)
    assert.deepEqual(
      { result: o.result, reason: o.reason },
      { result: '1/2-1/2', reason: 'AGREEMENT' }
    );
});

test('resign ends the game for everyone in the room', async () => {
  const g = ids(db.createGame());
  const white = client(g.w);
  const black = client(g.b);
  await join(white, g.id);
  await join(black, g.id);
  await emit(white, 'game:move', { gameId: g.id, uci: 'd2d4', moveNo: 1 });
  const over = once(white, 'game:over');
  await emit(black, 'game:resign', { gameId: g.id });
  assert.deepEqual(await over, {
    gameId: g.id,
    result: '1-0',
    reason: 'RESIGN',
    ratingDelta: { w: 0, b: 0 },
  });
});

test('chat: players only, saved, broadcast, rate-limited', async () => {
  const g = ids(db.createGame());
  const white = client(g.w);
  const black = client(g.b);
  const spec = client(String(new mongoose.Types.ObjectId()));
  await join(white, g.id);
  await join(black, g.id);
  await join(spec, g.id);

  const got = once(black, 'chat:message');
  assert.equal((await emit(white, 'chat:message', { gameId: g.id, text: '  gl hf ' })).ok, true);
  const msg = await got;
  assert.deepEqual({ text: msg.text, colour: msg.colour }, { text: 'gl hf', colour: 'w' });
  assert.equal(db.chats.length, 1);

  assert.equal(
    (await emit(spec, 'chat:message', { gameId: g.id, text: 'hi' })).code,
    'NOT_A_PLAYER'
  );
  assert.equal(
    (await emit(white, 'chat:message', { gameId: g.id, text: 'x'.repeat(201) })).code,
    'BAD_REQUEST'
  );

  for (let i = 0; i < 4; i++) await emit(white, 'chat:message', { gameId: g.id, text: `m${i}` });
  assert.equal(
    (await emit(white, 'chat:message', { gameId: g.id, text: 'spam' })).code,
    'RATE_LIMITED'
  );

  // history comes back on (re)join
  const state = await join(client(g.b), g.id);
  assert.equal(state.chat.length, 5);
});
