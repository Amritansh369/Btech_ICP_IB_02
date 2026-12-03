import http from 'http';
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Game, Report, User } from '../src/models/index.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../src/index.js');

let server;
let baseUrl;
let riya;
let kabir;
let outsider;
let game;
let reports;
let riyaToken;

beforeEach(async () => {
  riya = new User({ name: 'Riya', email: 'riya@example.com', passwordHash: 'hash' });
  kabir = new User({ name: 'Kabir', email: 'kabir@example.com', passwordHash: 'hash' });
  outsider = new User({ name: 'Outsider', email: 'out@example.com', passwordHash: 'hash' });
  game = new Game({
    white: riya._id,
    black: kabir._id,
    timeControl: '3+2',
    category: 'blitz',
    clocks: { w: 180000, b: 180000 },
  });
  reports = [];
  riyaToken = jwt.sign({ sub: String(riya._id), role: 'player' }, process.env.JWT_SECRET);

  mock.method(User, 'findById', async (id) => {
    for (const u of [riya, kabir, outsider]) {
      if (String(u._id) === String(id)) return u;
    }
    return null;
  });
  mock.method(Game, 'findById', async (id) => (String(id) === String(game._id) ? game : null));
  mock.method(Report, 'findOne', async ({ reporter, game: gid }) =>
    reports.find((r) => String(r.reporter) === String(reporter) && String(r.game) === String(gid)) ?? null
  );
  mock.method(Report, 'create', async (doc) => {
    const rep = new Report(doc);
    reports.push(rep);
    return rep;
  });

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

afterEach(async () => {
  mock.restoreAll();
  await new Promise((r) => server.close(r));
});

async function postReport(body, token = riyaToken) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}/reports`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('POST /api/v1/reports requires auth and zod-validates payload', async () => {
  const unauth = await postReport(
    { gameId: String(game._id), reportedId: String(kabir._id), reason: 'Cheating' },
    null
  );
  assert.equal(unauth.status, 401);

  const bad = await postReport({
    gameId: 'bad-id',
    reportedId: String(kabir._id),
    reason: 'hi',
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'VALIDATION_ERROR');
});

test('POST /api/v1/reports rejects self-report and non-participant', async () => {
  const self = await postReport({
    gameId: String(game._id),
    reportedId: String(riya._id),
    reason: 'Testing self report',
  });
  assert.equal(self.status, 400);
  assert.equal(self.body.error.code, 'CANNOT_REPORT_SELF');

  const nonParticipant = await postReport({
    gameId: String(game._id),
    reportedId: String(outsider._id),
    reason: 'Not in this game',
  });
  assert.equal(nonParticipant.status, 400);
  assert.equal(nonParticipant.body.error.code, 'INVALID_REPORT');

  const missingGame = await postReport({
    gameId: String(new mongoose.Types.ObjectId()),
    reportedId: String(kabir._id),
    reason: 'Missing game',
  });
  assert.equal(missingGame.status, 404);
});

test('POST /api/v1/reports creates OPEN report and prevents duplicates', async () => {
  const ok = await postReport({
    gameId: String(game._id),
    reportedId: String(kabir._id),
    reason: 'Suspected engine assistance',
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.success, true);
  assert.equal(ok.body.data.report.status, 'OPEN');
  assert.equal(ok.body.data.report.reporter, String(riya._id));
  assert.equal(ok.body.data.report.reported, String(kabir._id));
  assert.equal(ok.body.data.report.game, String(game._id));

  const dup = await postReport({
    gameId: String(game._id),
    reportedId: String(kabir._id),
    reason: 'Duplicate report',
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'REPORT_EXISTS');
});
