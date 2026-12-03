// The referee. applyMove() is the only code path that changes a game's position or clocks.
// Every function that changes a game runs inside withLock(gameId).

import mongoose from 'mongoose';
import { Chess } from 'chess.js';
import { Game } from '../models/index.js';
import { withLock } from '../utils/lock.js';
import { GameError, GAME_ERRORS as E } from '../utils/gameError.js';
import { onMove, clocksAt, trackGame } from './clock.service.js';
import { checkGameEnd, endGame, timeoutOutcome } from './gameEnd.service.js';

const UCI = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;
const isLive = (g) => g.status === 'WAITING' || g.status === 'ACTIVE';
const idOf = (ref) => (ref && ref._id ? ref._id : ref);

export function colourOf(game, userId) {
  if (userId == null) return null;
  if (game.white && String(idOf(game.white)) === String(userId)) return 'w';
  if (game.black && String(idOf(game.black)) === String(userId)) return 'b';
  return null;
}

function loadChess(game) {
  const chess = new Chess();
  if (game.pgn) chess.loadPgn(game.pgn);
  return chess;
}

async function loadGame(gameId) {
  if (!mongoose.isValidObjectId(gameId)) throw new GameError(E.GAME_NOT_FOUND);
  const game = await Game.findById(gameId);
  if (!game) throw new GameError(E.GAME_NOT_FOUND);
  return game;
}

/**
 * Validate and apply one move.
 * moveNo is the 1-based ply number the client believes it is playing (moves.length + 1).
 * Returns { moved, over } — `moved` is the game:moved payload, `over` the game:over payload or null.
 */
export function applyMove({ gameId, userId, uci, promotion, moveNo }, now = Date.now()) {
  return withLock(gameId, async () => {
    const game = await loadGame(gameId);
    if (!isLive(game)) throw new GameError(E.GAME_OVER);

    const colour = colourOf(game, userId);
    if (!colour) throw new GameError(E.NOT_A_PLAYER);
    if (game.turn !== colour) throw new GameError(E.NOT_YOUR_TURN);
    if (moveNo !== game.moves.length + 1) throw new GameError(E.STALE_MOVE);

    const m = UCI.exec(String(uci));
    if (!m) throw new GameError(E.ILLEGAL_MOVE);
    const chess = loadChess(game);
    let move;
    try {
      move = chess.move({ from: m[1], to: m[2], promotion: promotion || m[3] || undefined });
    } catch {
      throw new GameError(E.ILLEGAL_MOVE);
    }

    // Clock is checked only for legal moves; nothing is mutated before this point.
    const { timedOut } = onMove(game, now);
    if (timedOut) {
      const over = await endGame(game, timeoutOutcome(game.fen, colour), now);
      trackGame(game);
      return { moved: null, over };
    }

    const ply = game.moves.length + 1;
    game.moves.push({
      san: move.san,
      uci: move.lan,
      fen: chess.fen(),
      moveNo: ply,
      ts: new Date(now),
    });
    game.fen = chess.fen();
    game.pgn = chess.pgn();
    game.turn = chess.turn();
    game.drawOfferBy = null; // any move clears a pending draw offer
    if (game.status === 'WAITING' && colour === 'w') game.status = 'ACTIVE';

    const ended = checkGameEnd(chess, game);
    let over = null;
    if (ended) over = await endGame(game, ended, now);
    else await game.save();
    trackGame(game);

    return {
      moved: {
        gameId: String(game._id),
        san: move.san,
        uci: move.lan,
        fen: game.fen,
        clocks: { w: game.clocks.w, b: game.clocks.b },
        turn: game.turn,
        moveNo: ply,
        serverTs: now,
      },
      over,
    };
  });
}

function playerView(ref, colour, game) {
  if (!ref)
    return game.aiLevel != null && colour === 'b' ? { ai: true, level: game.aiLevel } : null;
  const populated = ref && ref._id && ref.name !== undefined;
  return {
    id: String(idOf(ref)),
    name: populated ? ref.name : null,
    rating: populated ? (ref.ratings?.[game.category] ?? null) : null,
  };
}

// Everything a client needs to render (or re-render after reconnecting) a game.
export function buildState(game, now = Date.now()) {
  return {
    gameId: String(game._id),
    white: playerView(game.white, 'w', game),
    black: playerView(game.black, 'b', game),
    timeControl: game.timeControl,
    category: game.category,
    rated: game.rated,
    status: game.status,
    fen: game.fen,
    pgn: game.pgn,
    moves: game.moves.map(({ san, uci, fen, moveNo }) => ({ san, uci, fen, moveNo })),
    moveNo: game.moves.length,
    clocks: clocksAt(game, now),
    incMs: game.incMs,
    turn: game.turn,
    drawOfferBy: game.drawOfferBy,
    result: game.result,
    reason: game.reason,
    ratingDelta: { w: game.ratingDelta?.w ?? 0, b: game.ratingDelta?.b ?? 0 },
    serverTs: now,
  };
}

export async function getGameState(gameId, now = Date.now()) {
  const game = await loadGame(gameId);
  if (mongoose.models.User)
    await game.populate([
      { path: 'white', select: 'name ratings' },
      { path: 'black', select: 'name ratings' },
    ]);
  return buildState(game, now);
}

export async function getPlayers(gameId) {
  const game = await loadGame(gameId);
  return {
    w: game.white ? String(idOf(game.white)) : null,
    b: game.black ? String(idOf(game.black)) : null,
  };
}

// ---- player actions (phase 3) ------------------------------------------

async function withPlayerGame(gameId, userId, fn) {
  return withLock(gameId, async () => {
    const game = await loadGame(gameId);
    if (!isLive(game)) throw new GameError(E.GAME_OVER);
    const colour = colourOf(game, userId);
    if (!colour) throw new GameError(E.NOT_A_PLAYER);
    return fn(game, colour);
  });
}

const winFor = (c) => (c === 'w' ? '1-0' : '0-1');
const other = (c) => (c === 'w' ? 'b' : 'w');

export function resign({ gameId, userId }, now = Date.now()) {
  return withPlayerGame(gameId, userId, async (game, colour) => {
    if (game.status !== 'ACTIVE') throw new GameError(E.GAME_NOT_STARTED);
    const over = await endGame(game, { result: winFor(other(colour)), reason: 'RESIGN' }, now);
    trackGame(game);
    return { over };
  });
}

// Abort is allowed only before both sides have moved.
export function abort({ gameId, userId }, now = Date.now()) {
  return withPlayerGame(gameId, userId, async (game) => {
    if (game.moves.length >= 2) throw new GameError(E.CANNOT_ABORT);
    const over = await endGame(game, { result: null, reason: 'ABORT' }, now);
    trackGame(game);
    return { over };
  });
}

// Offering when the opponent already offered counts as accepting.
export function offerDraw({ gameId, userId }, now = Date.now()) {
  return withPlayerGame(gameId, userId, async (game, colour) => {
    if (game.status !== 'ACTIVE') throw new GameError(E.GAME_NOT_STARTED);
    if (game.drawOfferBy === other(colour)) {
      const over = await endGame(game, { result: '1/2-1/2', reason: 'AGREEMENT' }, now);
      trackGame(game);
      return { over, offeredBy: null };
    }
    if (game.drawOfferBy !== colour) {
      game.drawOfferBy = colour;
      await game.save();
    }
    return { over: null, offeredBy: colour };
  });
}

export function acceptDraw({ gameId, userId }, now = Date.now()) {
  return withPlayerGame(gameId, userId, async (game, colour) => {
    if (game.drawOfferBy !== other(colour)) throw new GameError(E.NO_DRAW_OFFER);
    const over = await endGame(game, { result: '1/2-1/2', reason: 'AGREEMENT' }, now);
    trackGame(game);
    return { over };
  });
}

export function declineDraw({ gameId, userId }) {
  return withPlayerGame(gameId, userId, async (game, colour) => {
    if (game.drawOfferBy !== other(colour)) throw new GameError(E.NO_DRAW_OFFER);
    game.drawOfferBy = null;
    await game.save();
    return { declinedBy: colour };
  });
}
