// Server-owned clocks (SPEC: Clocks). Only server timestamps are used.
//
// - onMove() charges the mover for the time since the last move and adds the increment.
// - A ticker (every 250 ms) watches in-memory deadlines of live games and ends a game
//   when the side to move runs out (TIMEOUT) or when a WAITING game passes the abort window.
// - Anyone who creates a game (matchmaking) must call trackGame(game) after saving it.

import { Game } from '../models/index.js';
import { withLock } from '../utils/lock.js';
import { endGame, emitGameOver, timeoutOutcome } from './gameEnd.service.js';

const TICK_MS = 250;
const abortWindowMs = () => Number(process.env.ABORT_WINDOW_MS) || 20000;

const ms = (d) => (d instanceof Date ? d.getTime() : Number(d));

// "3+2" → { baseMs: 180000, incMs: 2000 }
export function parseTimeControl(tc) {
  const m = /^(\d+)\+(\d+)$/.exec(String(tc));
  if (!m) throw new Error(`Bad time control: ${tc}`);
  return { baseMs: Number(m[1]) * 60_000, incMs: Number(m[2]) * 1000 };
}

// Charges the mover (game.turn) and adds the increment. Mutates `game`.
// The first move of the game is free; the clock starts running from it.
export function onMove(game, now) {
  const mover = game.turn;
  if (!game.lastMoveAt) {
    game.lastMoveAt = new Date(now);
    return { timedOut: false };
  }
  const left = game.clocks[mover] - (now - ms(game.lastMoveAt));
  if (left <= 0) {
    game.clocks[mover] = 0;
    return { timedOut: true };
  }
  game.clocks[mover] = left + game.incMs;
  game.lastMoveAt = new Date(now);
  return { timedOut: false };
}

// Clocks as they are at `now` (the side to move is charged for its running time).
export function clocksAt(game, now) {
  const clocks = { w: game.clocks.w, b: game.clocks.b };
  if (game.status === 'ACTIVE' && game.lastMoveAt) {
    clocks[game.turn] = Math.max(0, clocks[game.turn] - (now - ms(game.lastMoveAt)));
  }
  return clocks;
}

// ---- deadlines ----------------------------------------------------------

const deadlines = new Map(); // gameId -> epoch ms when the ticker must look at it

export function trackGame(game) {
  const id = String(game._id);
  if (game.status === 'WAITING') {
    deadlines.set(id, ms(game.createdAt ?? Date.now()) + abortWindowMs());
  } else if (game.status === 'ACTIVE' && game.lastMoveAt) {
    deadlines.set(id, ms(game.lastMoveAt) + game.clocks[game.turn]);
  } else {
    deadlines.delete(id);
  }
}

export const untrackGame = (gameId) => deadlines.delete(String(gameId));
export const trackedCount = () => deadlines.size;

// Re-checks one game under its lock and ends it if its time is really up.
export async function expire(gameId, now = Date.now()) {
  const payload = await withLock(gameId, async () => {
    const game = await Game.findById(gameId);
    if (!game) return null;
    if (game.status === 'WAITING' && now >= ms(game.createdAt) + abortWindowMs()) {
      return endGame(game, { result: null, reason: 'ABORT' }, now);
    }
    if (game.status === 'ACTIVE' && clocksAt(game, now)[game.turn] <= 0) {
      game.clocks[game.turn] = 0;
      return endGame(game, timeoutOutcome(game.fen, game.turn), now);
    }
    trackGame(game); // not due yet (e.g. a move landed meanwhile)
    return null;
  });
  emitGameOver(payload);
  return payload;
}

export async function tick(now = Date.now()) {
  const due = [];
  for (const [id, at] of deadlines) if (at <= now) due.push(id);
  for (const id of due) deadlines.delete(id);
  await Promise.all(
    due.map((id) =>
      expire(id, now).catch((e) => {
        console.error('clock expire failed', id, e.message);
        deadlines.set(id, now + 1000); // retry soon
      })
    )
  );
  return due.length;
}

let timer = null;

// Rebuild deadlines from Mongo (after a restart) and start the ticker.
export async function startClock() {
  const live = await Game.findLive();
  for (const g of live) trackGame(g);
  if (!timer) {
    timer = setInterval(() => {
      tick().catch((e) => console.error('clock tick failed', e.message));
    }, TICK_MS);
    timer.unref?.();
  }
  return live.length;
}

export function stopClock() {
  clearInterval(timer);
  timer = null;
  deadlines.clear();
}
