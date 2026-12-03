// Elo rating calculation, rating updates, and rating history service.
// See SPEC.md section "Ratings" (flat K=32, default 1200, bullet/blitz/rapid).

import mongoose from 'mongoose';
import { idOf, isAiGame, resultToScores } from '../utils/chess.utils.js';

export const DEFAULT_RATING = 1200;
export const DEFAULT_K_FACTOR = 32;

export function getKFactor(k) {
  if (typeof k === 'number' && Number.isFinite(k) && k > 0) return k;
  const envK = Number(process.env.ELO_K);
  return Number.isFinite(envK) && envK > 0 ? envK : DEFAULT_K_FACTOR;
}

/**
 * Expected score for player A (`ra`) against opponent B (`rb`).
 */
export const expected = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));

/**
 * Rounded Elo rating change for a single player.
 */
export function eloDelta(ra, rb, score, k = getKFactor()) {
  return Math.round(k * (score - expected(ra, rb)));
}

/**
 * Computes the updated Elo rating breakdown for one player.
 */
export function calculateNewRating(oldRating, opponentRating, actualScore, k = getKFactor()) {
  if (actualScore !== 0 && actualScore !== 0.5 && actualScore !== 1) {
    throw new Error(`Invalid actual score: ${actualScore}`);
  }
  const base = Number.isFinite(oldRating) ? oldRating : DEFAULT_RATING;
  const opp = Number.isFinite(opponentRating) ? opponentRating : DEFAULT_RATING;
  const exp = expected(base, opp);
  const delta = Math.round(k * (actualScore - exp));
  return {
    oldRating: base,
    newRating: base + delta,
    delta,
    expectedScore: exp,
    actualScore,
  };
}

/**
 * Computes Elo updates for both White and Black given a completed game result.
 */
export function calculateMatchRatings(whiteRating, blackRating, result, k = getKFactor()) {
  const scores = resultToScores(result);
  if (!scores) {
    throw new Error(`Cannot calculate match ratings for result: ${result}`);
  }
  return {
    white: calculateNewRating(whiteRating, blackRating, scores.w, k),
    black: calculateNewRating(blackRating, whiteRating, scores.b, k),
  };
}

/**
 * Checks whether a game is eligible for rating updates.
 * Only finished, rated, two-player human games with a valid result affect ratings.
 */
export function isEligibleForRating(game) {
  if (!game) return false;
  if (game.status !== 'FINISHED') return false;
  if (game.rated !== true) return false;
  if (isAiGame(game)) return false;
  if (!game.white || !game.black) return false;
  if (idOf(game.white) === idOf(game.black)) return false;
  if (!resultToScores(game.result)) return false;
  return Boolean(game.category);
}

function withSession(queryOrPromise, session) {
  return session && queryOrPromise && typeof queryOrPromise.session === 'function'
    ? queryOrPromise.session(session)
    : queryOrPromise;
}

function recordWdlStat(user, category, score) {
  if (!user.stats) user.stats = {};
  if (!user.stats[category]) user.stats[category] = { wins: 0, losses: 0, draws: 0 };
  if (score === 1) user.stats[category].wins += 1;
  else if (score === 0) user.stats[category].losses += 1;
  else user.stats[category].draws += 1;
}

/**
 * Builds RatingHistory records matching Member 2's RatingHistory schema.
 */
export function buildRatingHistoryEntries({
  game,
  whiteUserId,
  blackUserId,
  whiteNewRating,
  blackNewRating,
  deltaW,
  deltaB,
  createdAt = new Date(),
}) {
  return [
    {
      user: whiteUserId,
      category: game.category,
      rating: whiteNewRating,
      delta: deltaW,
      game: game._id,
      createdAt,
    },
    {
      user: blackUserId,
      category: game.category,
      rating: blackNewRating,
      delta: deltaB,
      game: game._id,
      createdAt,
    },
  ];
}

async function hasRatingsAlreadyApplied(game, { session, RatingHistoryModel } = {}) {
  if (game.ratingsUpdated === true) return true;
  if (game.ratingBefore?.w != null || game.ratingBefore?.b != null) return true;

  if (
    RatingHistoryModel &&
    typeof RatingHistoryModel.exists === 'function' &&
    (RatingHistoryModel._isCustomMock || mongoose.connection.readyState === 1)
  ) {
    const existing = await withSession(RatingHistoryModel.exists({ game: game._id }), session);
    if (existing) return true;
  }

  return false;
}

/**
 * Persists rating history entries via the RatingHistory model.
 */
export async function recordRatingHistory(entries, { session = null, RatingHistoryModel } = {}) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const Model = RatingHistoryModel || mongoose.models.RatingHistory;
  if (!Model) {
    throw new Error('RatingHistory model is not registered');
  }
  return Model.insertMany(entries, session ? { session } : undefined);
}

/**
 * Applies Elo rating updates and writes RatingHistory entries for a finished game.
 * Guards against AI games, unrated games, unfinished games, and duplicate updates.
 */
export async function applyGameRatings(game, options = {}) {
  const {
    session = null,
    UserModel = mongoose.models.User,
    RatingHistoryModel = mongoose.models.RatingHistory,
    k = getKFactor(),
    now = Date.now(),
    saveGame = false,
  } = options;

  if (!isEligibleForRating(game)) {
    return {
      updated: false,
      reason: 'INELIGIBLE',
      ratingDelta: { w: 0, b: 0 },
      history: [],
    };
  }

  const alreadyApplied = await hasRatingsAlreadyApplied(game, {
    session,
    RatingHistoryModel: options.RatingHistoryModel
      ? Object.assign(options.RatingHistoryModel, { _isCustomMock: true })
      : RatingHistoryModel,
  });
  if (alreadyApplied) {
    return {
      updated: false,
      reason: 'ALREADY_APPLIED',
      ratingDelta: { w: game.ratingDelta?.w ?? 0, b: game.ratingDelta?.b ?? 0 },
      history: [],
    };
  }

  if (!UserModel || !RatingHistoryModel) {
    throw new Error('User and RatingHistory models are required to apply game ratings');
  }

  const [whiteUser, blackUser] = await Promise.all([
    withSession(UserModel.findById(idOf(game.white)), session),
    withSession(UserModel.findById(idOf(game.black)), session),
  ]);

  if (!whiteUser || !blackUser) {
    return {
      updated: false,
      reason: 'PLAYERS_NOT_FOUND',
      ratingDelta: { w: 0, b: 0 },
      history: [],
    };
  }

  const cat = game.category;
  const oldW = whiteUser.ratings?.[cat] ?? DEFAULT_RATING;
  const oldB = blackUser.ratings?.[cat] ?? DEFAULT_RATING;
  const { white, black } = calculateMatchRatings(oldW, oldB, game.result, k);

  if (!whiteUser.ratings) whiteUser.ratings = {};
  if (!blackUser.ratings) blackUser.ratings = {};
  if (!whiteUser.gamesPlayed) whiteUser.gamesPlayed = {};
  if (!blackUser.gamesPlayed) blackUser.gamesPlayed = {};

  whiteUser.ratings[cat] = white.newRating;
  whiteUser.gamesPlayed[cat] = (whiteUser.gamesPlayed[cat] ?? 0) + 1;
  recordWdlStat(whiteUser, cat, white.actualScore);

  blackUser.ratings[cat] = black.newRating;
  blackUser.gamesPlayed[cat] = (blackUser.gamesPlayed[cat] ?? 0) + 1;
  recordWdlStat(blackUser, cat, black.actualScore);

  game.ratingBefore = { w: oldW, b: oldB };
  game.ratingDelta = { w: white.delta, b: black.delta };
  game.ratingsUpdated = true;

  const createdAt = game.endedAt || new Date(now);
  const historyEntries = buildRatingHistoryEntries({
    game,
    whiteUserId: whiteUser._id ?? idOf(game.white),
    blackUserId: blackUser._id ?? idOf(game.black),
    whiteNewRating: white.newRating,
    blackNewRating: black.newRating,
    deltaW: white.delta,
    deltaB: black.delta,
    createdAt,
  });

  const saves = [
    whiteUser.save(session ? { session } : undefined),
    blackUser.save(session ? { session } : undefined),
    recordRatingHistory(historyEntries, { session, RatingHistoryModel }),
  ];
  if (saveGame && typeof game.save === 'function') {
    saves.push(game.save(session ? { session } : undefined));
  }
  await Promise.all(saves);

  return {
    updated: true,
    ratingBefore: { w: oldW, b: oldB },
    ratingDelta: { w: white.delta, b: black.delta },
    ratings: { w: white.newRating, b: black.newRating },
    history: historyEntries,
  };
}

/**
 * Fetches a player's rating history with derived previousRating and newRating fields.
 */
export async function getRatingHistory(
  userId,
  { category, limit, RatingHistoryModel = mongoose.models.RatingHistory } = {}
) {
  if (!RatingHistoryModel) {
    throw new Error('RatingHistory model is not registered');
  }
  const filter = { user: userId };
  if (category) filter.category = category;

  let query = RatingHistoryModel.find(filter).sort({ createdAt: 1 });
  if (typeof limit === 'number' && limit > 0) {
    query = query.limit(limit);
  }
  const rows = await query.lean();

  return rows.map((row) => ({
    user: row.user,
    game: row.game,
    category: row.category,
    previousRating: row.rating - row.delta,
    newRating: row.rating,
    rating: row.rating,
    delta: row.delta,
    createdAt: row.createdAt,
  }));
}
