// Game-end detection and finishing.
//
// OWNER: Member 2 (phase 2). This is a minimal working version so the realtime
// layer runs end to end. Member 2 replaces the body of endGame() with the Elo
// MongoDB transaction (ratings, gamesPlayed, RatingHistory). Keep the
// signatures: applyMove() and the clock ticker call them inside the per-game
// lock, so endGame() must NOT take the lock itself.

import { Chess } from 'chess.js';
import { withLock } from '../utils/lock.js';
import { emitToGame } from '../realtime/io.js';
import { Game } from '../models/index.js';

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

// Ends a loaded game document. Caller must hold the game's lock.
// Returns the game:over payload, or null if the game had already ended (idempotent).
export async function endGame(game, { result, reason }, now = Date.now()) {
  if (!isLive(game)) return null;
  game.status = reason === 'ABORT' ? 'ABORTED' : 'FINISHED';
  game.result = reason === 'ABORT' ? null : result;
  game.reason = reason;
  game.endedAt = new Date(now);
  game.drawOfferBy = null;
  // TODO(Member 2): Elo update in a transaction when game.rated && status === 'FINISHED'.
  game.ratingDelta = { w: 0, b: 0 };
  await game.save();
  return {
    gameId: String(game._id),
    result: game.result,
    reason: game.reason,
    ratingDelta: { w: game.ratingDelta.w, b: game.ratingDelta.b },
  };
}

export function emitGameOver(payload) {
  if (payload) emitToGame(payload.gameId, 'game:over', payload);
}

// Public entry for code that does not already hold the lock (admin tools, etc).
export async function finishGame(gameId, outcome, now = Date.now()) {
  const payload = await withLock(gameId, async () => {
    const game = await Game.findById(gameId);
    return game ? endGame(game, outcome, now) : null;
  });
  emitGameOver(payload);
  return payload;
}
