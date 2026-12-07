import http from 'http';
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { User } from '../src/models/index.js';
import {
  clearCoachCache,
  explainMove,
  resolveSanContext,
  validateCoachReply,
} from '../src/services/coach.service.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../src/index.js');

let server;
let baseUrl;
let player;
let token;

const sampleInput = {
  fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
  played: 'f7f6',
  best: 'b8c6',
  pv: ['b8c6', 'f1b5', 'a7a6'],
  evalBefore: { cp: 25, mate: null },
  evalAfter: { cp: 220, mate: null },
};

beforeEach(async () => {
  clearCoachCache();
  delete process.env.AI_API_KEY;
  player = new User({ name: 'Riya', email: 'riya@coach.test', passwordHash: 'h' });
  token = jwt.sign({ sub: String(player._id), role: 'player' }, process.env.JWT_SECRET);
  mock.method(User, 'findById', async (id) => (String(id) === String(player._id) ? player : null));

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

afterEach(async () => {
  mock.restoreAll();
  await new Promise((r) => server.close(r));
});

test('validateCoachReply enforces <= 80 words and rejects moves outside PV', () => {
  const ctx = resolveSanContext(sampleInput);
  assert.equal(ctx.playedSan, 'f6');
  assert.equal(ctx.bestSan, 'Nc6');
  assert.deepEqual(ctx.pvSan, ['Nc6', 'Bb5', 'a6']);

  const good = validateCoachReply(
    'Playing f6 weakens the king side, whereas Nc6 develops naturally and meets Bb5 with a6.',
    ctx
  );
  assert.equal(good.valid, true);

  const hallucinated = validateCoachReply(
    'Playing f6 allows Nxe5 right away instead of Nc6.',
    ctx
  );
  assert.equal(hallucinated.valid, false);
  assert.match(hallucinated.reason, /Nxe5/);

  const tooLong = Array.from({ length: 85 }, () => 'word').join(' ');
  const longCheck = validateCoachReply(tooLong, ctx);
  assert.equal(longCheck.valid, false);
});

test('explainMove retries once on invalid LLM reply and caches by (fenBefore, played)', async () => {
  let calls = 0;
  const firstResult = await explainMove(sampleInput, {
    callLlm: async () => {
      calls += 1;
      if (calls === 1) {
        return 'Playing f6 lets White play Nxe5 immediately.'; // Nxe5 not in PV!
      }
      return 'Playing f6 weakens your king. Developing with Nc6 prepares a6 after Bb5.';
    },
  });

  assert.equal(calls, 2);
  assert.equal(firstResult.cached, false);
  assert.match(firstResult.explanation, /Nc6/);

  const secondResult = await explainMove(sampleInput, {
    callLlm: async () => {
      calls += 1;
      return 'Should not be called because of cache';
    },
  });
  assert.equal(calls, 2);
  assert.equal(secondResult.cached, true);
  assert.equal(secondResult.explanation, firstResult.explanation);
});

test('explainMove falls back safely if retry also fails validation', async () => {
  const result = await explainMove(sampleInput, {
    callLlm: async () => 'You missed Qh5+ and Bxf7+ in this position.',
  });
  assert.equal(result.cached, false);
  assert.ok(result.explanation.split(/\s+/).length <= 80);
  assert.doesNotMatch(result.explanation, /Qh5|Bxf7/);
});

test('POST /api/v1/coach enforces auth, strict input validation, and returns explanation', async () => {
  const unauth = await fetch(`${baseUrl}/coach`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(sampleInput),
  });
  assert.equal(unauth.status, 401);

  const extraField = await fetch(`${baseUrl}/coach`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...sampleInput, extra: 'not allowed' }),
  });
  assert.equal(extraField.status, 400);
  assert.equal((await extraField.json()).error.code, 'VALIDATION_ERROR');

  const ok = await fetch(`${baseUrl}/coach`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(sampleInput),
  });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.success, true);
  assert.ok(body.data.explanation.length > 10);
});
