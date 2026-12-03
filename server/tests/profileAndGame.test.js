import http from 'http';
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Game, RatingHistory, User } from '../src/models/index.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../src/index.js');

let server;
let baseUrl;
let riya;
let kabir;
let sampleGames;
let sampleHistory;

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

beforeEach(async () => {
  riya = new User({
    name: 'Riya',
    email: 'riya@example.com',
    passwordHash: 'secret-hash',
    ratings: { bullet: 1180, blitz: 1219, rapid: 1250 },
    gamesPlayed: { bullet: 2, blitz: 10, rapid: 4 },
    stats: {
      bullet: { wins: 1, losses: 1, draws: 0 },
      blitz: { wins: 6, losses: 3, draws: 1 },
      rapid: { wins: 3, losses: 1, draws: 0 },
      vsAI: { wins: 2, losses: 1, draws: 0 },
    },
  });
  kabir = new User({
    name: 'Kabir',
    email: 'kabir@example.com',
    passwordHash: 'secret-hash',
    ratings: { bullet: 1200, blitz: 1241, rapid: 1200 },
  });

  const g1 = {
    _id: new mongoose.Types.ObjectId(),
    white: { _id: riya._id, name: 'Riya', ratings: riya.ratings },
    black: { _id: kabir._id, name: 'Kabir', ratings: kabir.ratings },
    timeControl: '3+2',
    category: 'blitz',
    rated: true,
    mode: 'MATCHMAKING',
    status: 'FINISHED',
    pgn: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#',
    moves: [],
    result: '1-0',
    reason: 'CHECKMATE',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    endedAt: new Date('2026-12-01T10:05:00Z'),
  };
  const g2 = {
    _id: new mongoose.Types.ObjectId(),
    white: { _id: kabir._id, name: 'Kabir', ratings: kabir.ratings },
    black: { _id: riya._id, name: 'Riya', ratings: riya.ratings },
    timeControl: '5+0',
    category: 'blitz',
    rated: true,
    mode: 'MATCHMAKING',
    status: 'FINISHED',
    pgn: '1. d4 d5',
    moves: [],
    result: '1/2-1/2',
    reason: 'AGREEMENT',
    createdAt: new Date('2026-12-02T10:00:00Z'),
    endedAt: new Date('2026-12-02T10:04:00Z'),
  };
  const g3 = {
    _id: new mongoose.Types.ObjectId(),
    white: { _id: riya._id, name: 'Riya', ratings: riya.ratings },
    black: null,
    aiLevel: 4,
    timeControl: '10+0',
    category: 'rapid',
    rated: false,
    mode: 'AI',
    status: 'FINISHED',
    pgn: '1. e4 c5',
    moves: [],
    result: '1-0',
    reason: 'RESIGN',
    createdAt: new Date('2026-12-03T10:00:00Z'),
    endedAt: new Date('2026-12-03T10:08:00Z'),
  };
  sampleGames = [g3, g2, g1];
  sampleHistory = [
    { user: riya._id, category: 'blitz', rating: 1200, delta: 0, game: g2._id, createdAt: g2.endedAt },
    { user: riya._id, category: 'blitz', rating: 1219, delta: 19, game: g1._id, createdAt: g1.endedAt },
    { user: riya._id, category: 'rapid', rating: 1250, delta: 15, game: g3._id, createdAt: g3.endedAt },
  ];

  mock.method(User, 'findById', async (id) => {
    if (String(id) === String(riya._id)) return riya;
    if (String(id) === String(kabir._id)) return kabir;
    return null;
  });

  mock.method(Game, 'find', (filter) => {
    const filtered = sampleGames.filter(
      (g) => !filter.category || g.category === filter.category
    );
    return makeChain(filtered);
  });

  mock.method(Game, 'countDocuments', async (filter) =>
    sampleGames.filter((g) => !filter.category || g.category === filter.category).length
  );

  mock.method(Game, 'findById', (id) => {
    const found = sampleGames.find((g) => String(g._id) === String(id)) ?? null;
    const q = {
      populate() {
        return q;
      },
      async lean() {
        return found;
      },
    };
    return q;
  });

  mock.method(RatingHistory, 'find', (filter) => {
    const filtered = sampleHistory.filter(
      (r) =>
        String(r.user) === String(filter.user) &&
        (!filter.category || r.category === filter.category)
    );
    return makeChain(filtered);
  });

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

afterEach(async () => {
  mock.restoreAll();
  await new Promise((r) => server.close(r));
});

test('GET /api/v1/users/:id returns public profile with ratings, gamesPlayed, and W/D/L', async () => {
  const res = await fetch(`${baseUrl}/users/${riya._id}`);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.user.name, 'Riya');
  assert.equal('passwordHash' in body.data.user, false);
  assert.equal('email' in body.data.user, false);
  assert.deepEqual(body.data.user.ratings, { bullet: 1180, blitz: 1219, rapid: 1250 });
  assert.deepEqual(body.data.user.gamesPlayed, { bullet: 2, blitz: 10, rapid: 4 });
  assert.deepEqual(body.data.user.stats.blitz, { wins: 6, losses: 3, draws: 1 });

  const badId = await fetch(`${baseUrl}/users/not-an-id`);
  assert.equal(badId.status, 400);

  const missing = await fetch(`${baseUrl}/users/${new mongoose.Types.ObjectId()}`);
  assert.equal(missing.status, 404);
});

test('GET /api/v1/users/:id/games returns paginated and category-filtered games', async () => {
  const res = await fetch(`${baseUrl}/users/${riya._id}/games?page=1&limit=1&category=blitz`);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.page, 1);
  assert.equal(body.data.limit, 1);
  assert.equal(body.data.total, 2);
  assert.equal(body.data.totalPages, 2);
  assert.equal(body.data.items.length, 1);
  assert.equal(body.data.items[0].category, 'blitz');
});

test('GET /api/v1/users/:id/rating-history returns chart points filtered by category', async () => {
  const res = await fetch(`${baseUrl}/users/${riya._id}/rating-history?category=blitz`);
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.points.length, 2);
  assert.equal(body.data.points[1].rating, 1219);
  assert.equal(body.data.points[1].delta, 19);
});

test('GET /api/v1/games/:id and /pgn return game details and downloadable PGN with headers', async () => {
  const g1 = sampleGames[2];
  const detail = await fetch(`${baseUrl}/games/${g1._id}`);
  const detailBody = await detail.json();
  assert.equal(detail.status, 200);
  assert.equal(detailBody.data.game.reason, 'CHECKMATE');

  const pgnRes = await fetch(`${baseUrl}/games/${g1._id}/pgn`);
  const pgnText = await pgnRes.text();
  assert.equal(pgnRes.status, 200);
  assert.match(pgnRes.headers.get('content-type'), /^text\/plain/);
  assert.match(pgnRes.headers.get('content-disposition'), new RegExp(`game-${g1._id}\\.pgn`));
  assert.match(pgnText, /\[Event "Gambit Arena Rated blitz game"\]/);
  assert.match(pgnText, /\[Site "Gambit Arena"\]/);
  assert.match(pgnText, /\[Date "2026\.12\.01"\]/);
  assert.match(pgnText, /\[White "Riya"\]/);
  assert.match(pgnText, /\[Black "Kabir"\]/);
  assert.match(pgnText, /\[Result "1-0"\]/);
  assert.match(pgnText, /\[TimeControl "3\+2"\]/);
  assert.match(pgnText, /\[Termination "CHECKMATE"\]/);
  assert.match(pgnText, /Qxf7#/);

  const missing = await fetch(`${baseUrl}/games/${new mongoose.Types.ObjectId()}`);
  assert.equal(missing.status, 404);
});
