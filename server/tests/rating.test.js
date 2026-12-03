import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  DEFAULT_K_FACTOR,
  DEFAULT_RATING,
  applyGameRatings,
  calculateMatchRatings,
  calculateNewRating,
  eloDelta,
  expected,
  getRatingHistory,
  isEligibleForRating,
} from '../src/services/rating.service.js';
import { RatingHistory, User } from '../src/models/index.js';

function makeUser(name, ratings = {}) {
  const user = new User({
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '')}@example.com`,
    passwordHash: 'hash',
    ratings: { bullet: DEFAULT_RATING, blitz: DEFAULT_RATING, rapid: DEFAULT_RATING, ...ratings },
  });
  user.saves = 0;
  user.save = async function save() {
    this.saves += 1;
    return this;
  };
  return user;
}

function makeModelMocks(usersMap, historyRows) {
  const UserModel = {
    async findById(id) {
      return usersMap.get(String(id)) ?? null;
    },
  };
  const RatingHistoryModel = {
    async exists(filter) {
      return historyRows.some((row) => String(row.game) === String(filter.game))
        ? { _id: 'exists' }
        : null;
    },
    async insertMany(docs) {
      historyRows.push(...docs);
      return docs;
    },
  };
  return { UserModel, RatingHistoryModel };
}

function makeGame(overrides = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    white: new mongoose.Types.ObjectId(),
    black: new mongoose.Types.ObjectId(),
    category: 'blitz',
    mode: 'MATCHMAKING',
    rated: true,
    status: 'FINISHED',
    result: '1-0',
    ratingBefore: { w: null, b: null },
    ratingDelta: { w: 0, b: 0 },
    endedAt: new Date('2026-12-03T12:00:00Z'),
    ...overrides,
  };
}

describe('Elo calculations', () => {
  test('PS example: Riya 1200 beats Kabir 1260 with K=32', () => {
    assert.equal(eloDelta(1200, 1260, 1, 32), 19);
    assert.equal(eloDelta(1260, 1200, 0, 32), -19);
  });

  test('equal ratings with a win give +16 / -16 at K=32', () => {
    assert.equal(expected(1200, 1200), 0.5);
    const res = calculateMatchRatings(1200, 1200, '1-0', DEFAULT_K_FACTOR);
    assert.equal(res.white.oldRating, 1200);
    assert.equal(res.white.newRating, 1216);
    assert.equal(res.white.delta, 16);
    assert.equal(res.black.oldRating, 1200);
    assert.equal(res.black.newRating, 1184);
    assert.equal(res.black.delta, -16);
  });

  test('equal ratings with a draw give 0 / 0 change', () => {
    const res = calculateMatchRatings(1200, 1200, '1/2-1/2', 32);
    assert.equal(res.white.delta, 0);
    assert.equal(res.white.newRating, 1200);
    assert.equal(res.black.delta, 0);
    assert.equal(res.black.newRating, 1200);
  });

  test('higher-rated player wins: smaller gain and smaller loss', () => {
    const res = calculateMatchRatings(1400, 1200, '1-0', 32);
    assert.ok(res.white.delta > 0 && res.white.delta < 16);
    assert.equal(res.white.delta, 8);
    assert.equal(res.black.delta, -8);
    assert.equal(res.white.newRating, 1408);
    assert.equal(res.black.newRating, 1192);
  });

  test('lower-rated player wins: larger gain and larger loss', () => {
    const res = calculateMatchRatings(1200, 1400, '1-0', 32);
    assert.ok(res.white.delta > 16);
    assert.equal(res.white.delta, 24);
    assert.equal(res.black.delta, -24);
    assert.equal(res.white.newRating, 1224);
    assert.equal(res.black.newRating, 1376);
  });

  test('draw between unequal ratings raises lower-rated and lowers higher-rated', () => {
    const res = calculateMatchRatings(1400, 1200, '1/2-1/2', 32);
    assert.equal(res.white.delta, -8);
    assert.equal(res.black.delta, 8);
    assert.equal(res.white.newRating, 1392);
    assert.equal(res.black.newRating, 1208);
  });

  test('calculateNewRating rejects invalid actual score', () => {
    assert.throws(() => calculateNewRating(1200, 1200, 2), /Invalid actual score/);
  });
});

describe('applyGameRatings & RatingHistory', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  test('updates both players, game fields, stats, and RatingHistory on rated human win', async () => {
    const riya = makeUser('Riya', { blitz: 1200 });
    const kabir = makeUser('Kabir', { blitz: 1260 });
    const users = new Map([
      [String(riya._id), riya],
      [String(kabir._id), kabir],
    ]);
    const historyRows = [];
    const { UserModel, RatingHistoryModel } = makeModelMocks(users, historyRows);

    const game = makeGame({
      white: riya._id,
      black: kabir._id,
      category: 'blitz',
      result: '1-0',
    });

    const outcome = await applyGameRatings(game, { UserModel, RatingHistoryModel });

    assert.equal(outcome.updated, true);
    assert.deepEqual(outcome.ratingDelta, { w: 19, b: -19 });
    assert.deepEqual(game.ratingBefore, { w: 1200, b: 1260 });
    assert.deepEqual(game.ratingDelta, { w: 19, b: -19 });

    assert.equal(riya.ratings.blitz, 1219);
    assert.equal(kabir.ratings.blitz, 1241);
    assert.equal(riya.gamesPlayed.blitz, 1);
    assert.equal(kabir.gamesPlayed.blitz, 1);
    assert.equal(riya.stats.blitz.wins, 1);
    assert.equal(kabir.stats.blitz.losses, 1);

    assert.equal(historyRows.length, 2);
    assert.deepEqual(historyRows[0], {
      user: riya._id,
      category: 'blitz',
      rating: 1219,
      delta: 19,
      game: game._id,
      createdAt: game.endedAt,
    });
    assert.deepEqual(historyRows[1], {
      user: kabir._id,
      category: 'blitz',
      rating: 1241,
      delta: -19,
      game: game._id,
      createdAt: game.endedAt,
    });
  });

  test('draw updates both unequal players and records draw stats', async () => {
    const alice = makeUser('Alice', { rapid: 1400 });
    const bob = makeUser('Bob', { rapid: 1200 });
    const users = new Map([
      [String(alice._id), alice],
      [String(bob._id), bob],
    ]);
    const historyRows = [];
    const { UserModel, RatingHistoryModel } = makeModelMocks(users, historyRows);

    const game = makeGame({
      white: alice._id,
      black: bob._id,
      category: 'rapid',
      result: '1/2-1/2',
    });

    const outcome = await applyGameRatings(game, { UserModel, RatingHistoryModel });

    assert.equal(outcome.updated, true);
    assert.equal(alice.ratings.rapid, 1392);
    assert.equal(bob.ratings.rapid, 1208);
    assert.equal(alice.stats.rapid.draws, 1);
    assert.equal(bob.stats.rapid.draws, 1);
    assert.equal(historyRows.length, 2);
  });

  test('AI game does not change ratings', async () => {
    const riya = makeUser('Riya', { blitz: 1200 });
    const users = new Map([[String(riya._id), riya]]);
    const historyRows = [];
    const { UserModel, RatingHistoryModel } = makeModelMocks(users, historyRows);

    const aiGameByMode = makeGame({
      white: riya._id,
      black: null,
      mode: 'AI',
      aiLevel: 4,
      rated: true,
      result: '1-0',
    });
    const aiGameByFlag = makeGame({
      white: riya._id,
      black: new mongoose.Types.ObjectId(),
      mode: 'MATCHMAKING',
      aiLevel: 2,
      rated: true,
      result: '1-0',
    });

    assert.equal(isEligibleForRating(aiGameByMode), false);
    assert.equal(isEligibleForRating(aiGameByFlag), false);

    const res1 = await applyGameRatings(aiGameByMode, { UserModel, RatingHistoryModel });
    const res2 = await applyGameRatings(aiGameByFlag, { UserModel, RatingHistoryModel });

    assert.equal(res1.updated, false);
    assert.equal(res2.updated, false);
    assert.equal(riya.ratings.blitz, 1200);
    assert.equal(historyRows.length, 0);
  });

  test('unrated and non-finished games do not change ratings', async () => {
    const riya = makeUser('Riya', { bullet: 1200 });
    const kabir = makeUser('Kabir', { bullet: 1200 });
    const users = new Map([
      [String(riya._id), riya],
      [String(kabir._id), kabir],
    ]);
    const historyRows = [];
    const { UserModel, RatingHistoryModel } = makeModelMocks(users, historyRows);

    const unrated = makeGame({
      white: riya._id,
      black: kabir._id,
      category: 'bullet',
      rated: false,
      status: 'FINISHED',
      result: '1-0',
    });
    const aborted = makeGame({
      white: riya._id,
      black: kabir._id,
      category: 'bullet',
      rated: true,
      status: 'ABORTED',
      result: null,
    });
    const active = makeGame({
      white: riya._id,
      black: kabir._id,
      category: 'bullet',
      rated: true,
      status: 'ACTIVE',
      result: null,
    });

    for (const g of [unrated, aborted, active]) {
      const res = await applyGameRatings(g, { UserModel, RatingHistoryModel });
      assert.equal(res.updated, false);
      assert.equal(res.reason, 'INELIGIBLE');
    }

    assert.equal(riya.ratings.bullet, 1200);
    assert.equal(kabir.ratings.bullet, 1200);
    assert.equal(historyRows.length, 0);
  });

  test('duplicate game result does not update ratings twice', async () => {
    const riya = makeUser('Riya', { blitz: 1200 });
    const kabir = makeUser('Kabir', { blitz: 1200 });
    const users = new Map([
      [String(riya._id), riya],
      [String(kabir._id), kabir],
    ]);
    const historyRows = [];
    const { UserModel, RatingHistoryModel } = makeModelMocks(users, historyRows);

    const game = makeGame({
      white: riya._id,
      black: kabir._id,
      category: 'blitz',
      result: '1-0',
    });

    const first = await applyGameRatings(game, { UserModel, RatingHistoryModel });
    const second = await applyGameRatings(game, { UserModel, RatingHistoryModel });

    assert.equal(first.updated, true);
    assert.equal(second.updated, false);
    assert.equal(second.reason, 'ALREADY_APPLIED');
    assert.equal(riya.ratings.blitz, 1216);
    assert.equal(kabir.ratings.blitz, 1184);
    assert.equal(riya.gamesPlayed.blitz, 1);
    assert.equal(historyRows.length, 2);

    // Even a fresh object for the same game ID is blocked by RatingHistory.exists
    const freshCopy = makeGame({
      _id: game._id,
      white: riya._id,
      black: kabir._id,
      category: 'blitz',
      result: '1-0',
    });
    const third = await applyGameRatings(freshCopy, { UserModel, RatingHistoryModel });
    assert.equal(third.updated, false);
    assert.equal(third.reason, 'ALREADY_APPLIED');
    assert.equal(riya.ratings.blitz, 1216);
    assert.equal(historyRows.length, 2);
  });

  test('getRatingHistory computes previousRating, newRating, delta, and timestamp', async () => {
    const userId = new mongoose.Types.ObjectId();
    const g1 = new mongoose.Types.ObjectId();
    const g2 = new mongoose.Types.ObjectId();
    const rows = [
      {
        user: userId,
        game: g1,
        category: 'blitz',
        rating: 1216,
        delta: 16,
        createdAt: new Date('2026-12-01T10:00:00Z'),
      },
      {
        user: userId,
        game: g2,
        category: 'blitz',
        rating: 1204,
        delta: -12,
        createdAt: new Date('2026-12-02T10:00:00Z'),
      },
    ];

    mock.method(RatingHistory, 'find', () => ({
      sort() {
        return this;
      },
      limit() {
        return this;
      },
      async lean() {
        return rows;
      },
    }));

    const history = await getRatingHistory(userId, {
      category: 'blitz',
      RatingHistoryModel: RatingHistory,
    });

    assert.equal(history.length, 2);
    assert.deepEqual(history[0], {
      user: userId,
      game: g1,
      category: 'blitz',
      previousRating: 1200,
      newRating: 1216,
      rating: 1216,
      delta: 16,
      createdAt: new Date('2026-12-01T10:00:00Z'),
    });
    assert.deepEqual(history[1], {
      user: userId,
      game: g2,
      category: 'blitz',
      previousRating: 1216,
      newRating: 1204,
      rating: 1204,
      delta: -12,
      createdAt: new Date('2026-12-02T10:00:00Z'),
    });
  });
});
