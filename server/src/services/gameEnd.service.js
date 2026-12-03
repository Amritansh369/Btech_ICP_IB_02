// Game-end detection and finishing.
//
// OWNER: Member 2 (phase 2).
// Signatures: applyMove() and the clock ticker call endGame() inside the per-game
// lock, so endGame() must NOT take the lock itself.

import mongoose from 'mongoose';
import { Chess } from 'chess.js';
import { withLock } from '../utils/lock.js';
import { emitToGame } from '../realtime/io.js';
import { Game, RatingHistory, User } from '../models/index.js';
import { eloDelta } from './rating.service.js';

const other = (c) => (c === 'w' ? 'b' : 'w');
const winFor = (c) => (c === 'w' ? '1-0' : '0-1');

// Called after every move. Returns { result, reason } or null.
export function checkGameEnd(chess, _game) {
  if (chess.isCheckmate()) return { result: winFor(other(chess.turn())), reason: 'CHECKMATE' };
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'STALEMATE' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'THREEFOLD' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'FIFTY_MOVE' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'INSUFFICIENT' };
  return null;
}

// Can `colour` still deliver mate with its own pieces? A lone king or a king
// with a single minor piece cannot.
export function hasMatingMaterial(fen, colour) {
  const board = new Chess(fen).board();
  let minors = 0;
  for (const row of board) {
    for (const sq of row) {
      if (!sq || sq.color !== colour || sq.type === 'k') continue;
      if (sq.type === 'p' || sq.type === 'r' || sq.type === 'q') return true;
      minors += 1;
    }
  }
  return minors >= 2;
}

// `loser` ran out of time. Draw if the opponent cannot mate (SPEC: Clocks).
export function timeoutOutcome(fen, loser) {
  const winner = other(loser);
  return hasMatingMaterial(fen, winner)
    ? { result: winFor(winner), reason: 'TIMEOUT' }
    : { result: '1/2-1/2', reason: 'TIMEOUT' };
}

const isLive = (game) => game.status === 'WAITING' || game.status === 'ACTIVE';

function withSession(queryOrPromise, session) {
  return session && queryOrPromise && typeof queryOrPromise.session === 'function'
    ? queryOrPromise.session(session)
    : queryOrPromise;
}

function scoresFor(result) {
  if (result === '1-0') return { w: 1, b: 0 };
  if (result === '0-1') return { w: 0, b: 1 };
  return { w: 0.5, b: 0.5 };
}

function recordOutcome(user, category, score) {
  if (!user.stats) user.stats = {};
  if (!user.stats[category]) user.stats[category] = { wins: 0, losses: 0, draws: 0 };
  if (score === 1) user.stats[category].wins += 1;
  else if (score === 0) user.stats[category].losses += 1;
  else user.stats[category].draws += 1;
}

async function runInTransaction(useTransaction, work) {
  if (!useTransaction) return work(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

// Ends a loaded game document. Caller must hold the game's lock.
// Returns the game:over payload, or null if the game had already ended (idempotent).
export async function endGame(game, { result, reason }, now = Date.now(), options = {}) {
  if (!isLive(game)) return null;

  const useTransaction = options.useTransaction ?? mongoose.connection.readyState === 1;
  const nextStatus = reason === 'ABORT' ? 'ABORTED' : 'FINISHED';
  const nextResult = reason === 'ABORT' ? null : result;
  const endedAt = new Date(now);

  const payload = await runInTransaction(useTransaction, async (session) => {
    if (session) {
      const dbGame = await withSession(Game.findById(game._id), session);
      if (dbGame && !isLive(dbGame)) return null;
    }

    game.status = nextStatus;
    game.result = nextResult;
    game.reason = reason;
    game.endedAt = endedAt;
    game.drawOfferBy = null;
    game.ratingDelta = { w: 0, b: 0 };

    if (useTransaction && game.rated && nextStatus === 'FINISHED' && game.white && game.black) {
      const [whiteUser, blackUser] = await Promise.all([
        withSession(User.findById(game.white), session),
        withSession(User.findById(game.black), session),
      ]);

      if (whiteUser && blackUser) {
        const cat = game.category;
        const ra = whiteUser.ratings?.[cat] ?? 1200;
        const rb = blackUser.ratings?.[cat] ?? 1200;
        const score = scoresFor(nextResult);
        const deltaW = eloDelta(ra, rb, score.w);
        const deltaB = eloDelta(rb, ra, score.b);

        game.ratingBefore = { w: ra, b: rb };
        game.ratingDelta = { w: deltaW, b: deltaB };

        whiteUser.ratings[cat] = ra + deltaW;
        whiteUser.gamesPlayed[cat] = (whiteUser.gamesPlayed[cat] ?? 0) + 1;
        recordOutcome(whiteUser, cat, score.w);

        blackUser.ratings[cat] = rb + deltaB;
        blackUser.gamesPlayed[cat] = (blackUser.gamesPlayed[cat] ?? 0) + 1;
        recordOutcome(blackUser, cat, score.b);

        await Promise.all([
          whiteUser.save({ session }),
          blackUser.save({ session }),
          RatingHistory.insertMany(
            [
              {
                user: whiteUser._id,
                category: cat,
                rating: whiteUser.ratings[cat],
                delta: deltaW,
                game: game._id,
                createdAt: endedAt,
              },
              {
                user: blackUser._id,
                category: cat,
                rating: blackUser.ratings[cat],
                delta: deltaB,
                game: game._id,
                createdAt: endedAt,
              },
            ],
            { session }
          ),
        ]);
      }
    }

    await game.save(session ? { session } : undefined);

    return {
      gameId: String(game._id),
      result: game.result,
      reason: game.reason,
      ratingDelta: { w: game.ratingDelta.w, b: game.ratingDelta.b },
    };
  });

  return payload;
}

export function emitGameOver(payload) {
  if (payload) emitToGame(payload.gameId, 'game:over', payload);
}

// Public entry for code that does not already hold the lock (admin tools, etc).
export async function finishGame(gameId, outcome, now = Date.now(), options = {}) {
  const payload = await withLock(gameId, async () => {
    const game = await Game.findById(gameId);
    return game ? endGame(game, outcome, now, options) : null;
  });
  emitGameOver(payload);
  return payload;
}
