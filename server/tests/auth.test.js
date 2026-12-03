import http from 'http';
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { User } from '../src/models/index.js';
import { requireAdmin } from '../src/middlewares/auth.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../src/index.js');

let server;
let baseUrl;
let users;

function installFakeUsers() {
  users = new Map();

  mock.method(User, 'findOne', (query) => {
    const email = query?.email?.toLowerCase();
    const match = [...users.values()].find((u) => u.email === email) ?? null;
    const result = (includeHash) => {
      if (!match) return null;
      if (includeHash) return match;
      const copy = new User(match.toObject());
      copy.passwordHash = undefined;
      return copy;
    };
    return {
      select(fields) {
        return Promise.resolve(result(String(fields).includes('+passwordHash')));
      },
      then(resolve, reject) {
        return Promise.resolve(result(false)).then(resolve, reject);
      },
    };
  });

  mock.method(User, 'create', async (doc) => {
    const user = new User(doc);
    users.set(String(user._id), user);
    return user;
  });

  mock.method(User, 'findById', async (id) => {
    const match = users.get(String(id)) ?? null;
    if (!match) return null;
    const copy = new User(match.toObject());
    copy.passwordHash = undefined;
    return copy;
  });
}

beforeEach(async () => {
  installFakeUsers();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}/api/v1`;
});

afterEach(async () => {
  mock.restoreAll();
  await new Promise((resolve) => server.close(resolve));
});

async function api(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
  });
  return { status: res.status, body: await res.json() };
}

test('GET /api/v1/health returns ok', async () => {
  const { status, body } = await api('/health');
  assert.equal(status, 200);
  assert.deepEqual(body, { success: true, data: { status: 'ok' } });
});

test('POST /api/v1/auth/register hashes password (cost 10), returns JWT + safe user', async () => {
  const { status, body } = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Akhil Garg',
      email: 'AKHIL@example.com',
      password: 'Password123',
      role: 'admin',
    }),
  });

  assert.equal(status, 201);
  assert.equal(body.success, true);
  assert.equal(body.data.user.email, 'akhil@example.com');
  assert.equal(body.data.user.role, 'player');
  assert.equal('passwordHash' in body.data.user, false);

  const decoded = jwt.verify(body.data.token, process.env.JWT_SECRET);
  assert.equal(decoded.sub, body.data.user.id);
  assert.equal(decoded.role, 'player');

  const stored = users.get(body.data.user.id);
  assert.ok(stored.passwordHash.startsWith('$2b$10$'));
  assert.equal(await bcrypt.compare('Password123', stored.passwordHash), true);
});

test('POST /api/v1/auth/register rejects validation errors and duplicate emails', async () => {
  const bad = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'A', email: 'not-an-email', password: '123' }),
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.success, false);
  assert.equal(bad.body.error.code, 'VALIDATION_ERROR');

  await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Akhil', email: 'akhil@example.com', password: 'Password123' }),
  });

  const dup = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Akhil 2', email: 'akhil@example.com', password: 'Password123' }),
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.success, false);
  assert.equal(dup.body.error.code, 'EMAIL_EXISTS');
});

test('POST /api/v1/auth/login validates credentials and banned status', async () => {
  await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Riya', email: 'riya@example.com', password: 'Password123' }),
  });

  const ok = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'riya@example.com', password: 'Password123' }),
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.success, true);
  assert.ok(ok.body.data.token);
  assert.equal('passwordHash' in ok.body.data.user, false);

  const wrong = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'riya@example.com', password: 'WrongPassword' }),
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');

  const stored = users.get(ok.body.data.user.id);
  stored.isBanned = true;
  const banned = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'riya@example.com', password: 'Password123' }),
  });
  assert.equal(banned.status, 403);
  assert.equal(banned.body.error.code, 'ACCOUNT_BANNED');
});

test('GET /api/v1/auth/me requires valid JWT and never returns passwordHash', async () => {
  const unauth = await api('/auth/me');
  assert.equal(unauth.status, 401);
  assert.equal(unauth.body.error.code, 'UNAUTHENTICATED');

  const reg = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Kabir', email: 'kabir@example.com', password: 'Password123' }),
  });

  const me = await api('/auth/me', {
    headers: { authorization: `Bearer ${reg.body.data.token}` },
  });
  assert.equal(me.status, 200);
  assert.equal(me.body.success, true);
  assert.equal(me.body.data.user.email, 'kabir@example.com');
  assert.equal('passwordHash' in me.body.data.user, false);
});

test('requireAdmin enforces admin role', () => {
  let errPlayer = null;
  requireAdmin({ user: { role: 'player' } }, {}, (err) => {
    errPlayer = err;
  });
  assert.equal(errPlayer.status, 403);
  assert.equal(errPlayer.code, 'FORBIDDEN');

  let errAdmin = 'not-called';
  requireAdmin({ user: { role: 'admin' } }, {}, (err) => {
    errAdmin = err;
  });
  assert.equal(errAdmin, undefined);
});
