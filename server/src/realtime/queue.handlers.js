// OWNER: Member 2 (phase 2) — queue:join / queue:leave and match:found.
// When a match creates a Game, call trackGame(game) from services/clock.service.js
// after saving it so the abort window and clocks are enforced.

import { Game, User } from '../models/index.js';
import { parseTimeControl, trackGame } from '../services/clock.service.js';
import {
  categoryOf,
  enqueue,
  leave,
  removeBySocket,
} from '../services/matchmaking.service.js';
import { queueJoinSchema, queueLeaveSchema } from '../validators/queue.validators.js';
import { userRoom } from './io.js';

export async function createMatchedGame(io, { timeControl, players }, rng = Math.random) {
  const [a, b] = players;
  const flip = rng() < 0.5;
  const whiteEntry = flip ? a : b;
  const blackEntry = flip ? b : a;

  const { baseMs, incMs } = parseTimeControl(timeControl);
  const category = categoryOf(timeControl);

  const [whiteUser, blackUser, game] = await Promise.all([
    User.findById(whiteEntry.userId),
    User.findById(blackEntry.userId),
    Game.create({
      white: whiteEntry.userId,
      black: blackEntry.userId,
      timeControl,
      category,
      rated: Boolean(whiteEntry.rated),
      mode: 'MATCHMAKING',
      status: 'WAITING',
      clocks: { w: baseMs, b: baseMs },
      incMs,
    }),
  ]);

  trackGame(game);

  const gameId = String(game._id);

  io.to(userRoom(whiteEntry.userId)).emit('match:found', {
    gameId,
    colour: 'w',
    opponent: {
      id: blackEntry.userId,
      name: blackUser?.name ?? 'Opponent',
      username: blackUser?.name ?? 'Opponent',
      rating: blackEntry.rating,
    },
  });

  io.to(userRoom(blackEntry.userId)).emit('match:found', {
    gameId,
    colour: 'b',
    opponent: {
      id: whiteEntry.userId,
      name: whiteUser?.name ?? 'Opponent',
      username: whiteUser?.name ?? 'Opponent',
      rating: whiteEntry.rating,
    },
  });

  return game;
}

export function registerQueueHandlers(io, socket) {
  const userId = socket.userId;

  function fail(code, message, ack) {
    socket.emit('queue:error', { code, message });
    if (typeof ack === 'function') ack({ ok: false, code });
  }

  socket.on('queue:join', async (raw, ack) => {
    const parsed = queueJoinSchema.safeParse(raw);
    if (!parsed.success) return fail('BAD_REQUEST', 'Invalid queue payload', ack);

    try {
      const user = await User.findById(userId);
      if (!user) return fail('UNAUTHENTICATED', 'User not found', ack);
      if (user.isBanned) {
        fail('ACCOUNT_BANNED', 'Your account has been banned', ack);
        socket.disconnect(true);
        return;
      }

      const { timeControl, rated } = parsed.data;
      const category = categoryOf(timeControl);
      const rating = user.ratings?.[category] ?? 1200;

      const { matched } = enqueue({
        timeControl,
        userId,
        socketId: socket.id,
        rating,
        rated,
      });

      if (typeof ack === 'function') ack({ ok: true });
      if (matched) {
        await createMatchedGame(io, { timeControl, players: matched });
      }
    } catch (e) {
      console.error('queue:join failed', e);
      fail('SERVER_ERROR', 'Failed to join queue', ack);
    }
  });

  socket.on('queue:leave', (raw, ack) => {
    const parsed = queueLeaveSchema.safeParse(raw);
    if (!parsed.success) return fail('BAD_REQUEST', 'Invalid queue payload', ack);
    leave(userId);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('disconnect', () => {
    removeBySocket(socket.id);
  });
}
