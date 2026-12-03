import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  User,
  Game,
  Analysis,
  RatingHistory,
  Challenge,
  Report,
  Chat,
} from '../src/models/index.js';

const oid = () => new mongoose.Types.ObjectId();

test('models/index.js exports all 7 models', () => {
  for (const M of [User, Game, Analysis, RatingHistory, Challenge, Report, Chat]) {
    assert.equal(typeof M, 'function');
    assert.ok(M.modelName);
  }
});

test('User defaults, lowercase email, select:false passwordHash, and validation', () => {
  const user = new User({
    name: 'Akhil Garg',
    email: 'AKHIL@EXAMPLE.COM',
    passwordHash: '$2b$10$hash',
  });
  assert.equal(user.validateSync(), undefined);
  assert.equal(user.email, 'akhil@example.com');
  assert.equal(user.role, 'player');
  assert.deepEqual(user.ratings.toObject(), { bullet: 1200, blitz: 1200, rapid: 1200 });
  assert.deepEqual(user.gamesPlayed.toObject(), { bullet: 0, blitz: 0, rapid: 0 });
  assert.equal(user.isBanned, false);
  assert.equal(User.schema.path('passwordHash').options.select, false);

  const bad = new User({ name: 'A', email: 'x@y.com', passwordHash: 'h', role: 'superuser' });
  assert.ok(bad.validateSync());
});

test('Game supports AI games with black=null and has required indexes', () => {
  const game = new Game({
    white: oid(),
    black: null,
    aiLevel: 4,
    mode: 'AI',
    rated: false,
    timeControl: '5+0',
    category: 'blitz',
    clocks: { w: 300000, b: 300000 },
  });
  assert.equal(game.validateSync(), undefined);
  assert.equal(game.status, 'WAITING');
  assert.equal(game.turn, 'w');

  const indexes = Game.schema.indexes().map(([spec]) => spec);
  assert.ok(indexes.some((s) => s.white === 1 && s.endedAt === -1));
  assert.ok(indexes.some((s) => s.black === 1 && s.endedAt === -1));
});

test('Analysis enforces unique game ref, classification enum, and accuracy', () => {
  assert.equal(Analysis.schema.path('game').options.unique, true);
  const analysis = new Analysis({
    game: oid(),
    depth: 12,
    plies: [
      {
        fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        played: 'e4',
        best: 'e4',
        pv: ['e4', 'e5'],
        evalBefore: 0.2,
        evalAfter: 0.2,
        classification: 'Best',
      },
    ],
    accuracy: { w: 95.2, b: 88.4 },
  });
  assert.equal(analysis.validateSync(), undefined);

  const bad = new Analysis({
    game: oid(),
    depth: 12,
    plies: [
      {
        fen: 'start',
        played: 'e4',
        best: 'e4',
        evalBefore: 0,
        evalAfter: 0,
        classification: 'Genius',
      },
    ],
    accuracy: { w: 90, b: 90 },
  });
  assert.ok(bad.validateSync());
});

test('RatingHistory, Challenge TTL, Report, and Chat validation', () => {
  const rh = new RatingHistory({
    user: oid(),
    category: 'blitz',
    rating: 1219,
    delta: 19,
    game: oid(),
  });
  assert.equal(rh.validateSync(), undefined);
  assert.ok(rh.createdAt instanceof Date);

  const challenge = new Challenge({
    from: oid(),
    token: 'tok-123',
    timeControl: '3+2',
    category: 'blitz',
    expiresAt: new Date(Date.now() + 600_000),
  });
  assert.equal(challenge.validateSync(), undefined);
  const ttlIdx = Challenge.schema.indexes().find(([spec]) => spec.expiresAt === 1);
  assert.equal(ttlIdx?.[1]?.expireAfterSeconds, 0);

  const report = new Report({
    reporter: oid(),
    reported: oid(),
    game: oid(),
    reason: 'Suspected engine use',
  });
  assert.equal(report.validateSync(), undefined);
  assert.equal(report.status, 'OPEN');

  const chat = new Chat({ game: oid(), user: oid(), text: 'glhf' });
  assert.equal(chat.validateSync(), undefined);
  const longChat = new Chat({ game: oid(), user: oid(), text: 'a'.repeat(201) });
  assert.ok(longChat.validateSync());
});
