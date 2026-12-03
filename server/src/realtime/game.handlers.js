// Socket events for a game room. See SPEC.md "Socket events".
// Every handler validates its payload with zod, answers errors with game:error { gameId, code }
// to the sender only, and accepts an optional ack callback ({ ok, code? }).

import { Chat } from '../models/index.js';
import * as games from '../services/game.service.js';
import { emitGameOver } from '../services/gameEnd.service.js';
import { GameError, GAME_ERRORS as E } from '../utils/gameError.js';
import { gameRef, moveInput, chatInput } from '../validators/game.validators.js';
import { gameRoom } from './io.js';
import * as presence from './presence.js';

const CHAT_LIMIT = 5; // messages
const CHAT_WINDOW_MS = 10_000;

export function registerGameHandlers(io, socket) {
  const userId = socket.userId;
  // gameId -> 'w' | 'b' | 'spectator' for games this socket has joined
  socket.data.games = new Map();
  socket.data.chatTimes = [];

  const toRoom = (gameId, event, payload) => io.to(gameRoom(gameId)).emit(event, payload);

  function fail(gameId, code, ack) {
    socket.emit('game:error', { gameId: gameId ?? null, code });
    if (typeof ack === 'function') ack({ ok: false, code });
  }

  function on(event, schema, handler) {
    socket.on(event, async (raw, ack) => {
      const parsed = schema.safeParse(raw);
      if (!parsed.success) return fail(raw?.gameId, E.BAD_REQUEST, ack);
      try {
        await handler(parsed.data);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (e) {
        if (e instanceof GameError) return fail(parsed.data.gameId, e.code, ack);
        console.error(`${event} failed`, e);
        fail(parsed.data.gameId, 'SERVER_ERROR', ack);
      }
    });
  }

  function leave(gameId, now = Date.now()) {
    const role = socket.data.games.get(gameId);
    if (!role) return;
    socket.data.games.delete(gameId);
    socket.leave(gameRoom(gameId));
    if (role === 'spectator') {
      toRoom(gameId, 'game:spectators', {
        gameId,
        count: presence.removeSpectator(gameId, socket.id),
      });
    } else if (presence.removePlayer(gameId, role, socket.id, now)) {
      toRoom(gameId, 'opponent:status', { gameId, colour: role, connected: false, since: now });
    }
  }

  // Join as a player or spectator. Also used to reconnect: the reply is the full state.
  on('game:join', gameRef, async ({ gameId }) => {
    const now = Date.now();
    const state = await games.getGameState(gameId, now);
    const role =
      state.white?.id === String(userId)
        ? 'w'
        : state.black?.id === String(userId)
          ? 'b'
          : 'spectator';

    if (!socket.data.games.has(gameId)) {
      socket.data.games.set(gameId, role);
      socket.join(gameRoom(gameId));
      if (role === 'spectator') {
        toRoom(gameId, 'game:spectators', {
          gameId,
          count: presence.addSpectator(gameId, socket.id),
        });
      } else if (presence.addPlayer(gameId, role, socket.id, now)) {
        socket
          .to(gameRoom(gameId))
          .emit('opponent:status', { gameId, colour: role, connected: true, since: now });
      }
    }

    const chat = role === 'spectator' ? [] : await Chat.recent(gameId);
    socket.emit('game:state', {
      ...state,
      you: role,
      presence: presence.presenceOf(gameId),
      spectators: presence.spectatorCount(gameId),
      chat: chat.map((m) => ({
        userId: String(m.user),
        text: m.text,
        ts: new Date(m.createdAt).getTime(),
      })),
    });
  });

  on('game:leave', gameRef, async ({ gameId }) => leave(gameId));

  on('game:move', moveInput, async (input) => {
    const { moved, over } = await games.applyMove({ ...input, userId });
    if (moved) toRoom(input.gameId, 'game:moved', moved);
    emitGameOver(over);
  });

  on('game:resign', gameRef, async ({ gameId }) => {
    emitGameOver((await games.resign({ gameId, userId })).over);
  });

  on('game:abort', gameRef, async ({ gameId }) => {
    emitGameOver((await games.abort({ gameId, userId })).over);
  });

  on('game:draw-offer', gameRef, async ({ gameId }) => {
    const { over, offeredBy } = await games.offerDraw({ gameId, userId });
    if (over) emitGameOver(over);
    else toRoom(gameId, 'game:draw-offered', { gameId, by: offeredBy });
  });

  on('game:draw-accept', gameRef, async ({ gameId }) => {
    emitGameOver((await games.acceptDraw({ gameId, userId })).over);
  });

  on('game:draw-decline', gameRef, async ({ gameId }) => {
    const { declinedBy } = await games.declineDraw({ gameId, userId });
    toRoom(gameId, 'game:draw-declined', { gameId, by: declinedBy });
  });

  // Players only; spectators can read the room but not write to it.
  on('chat:message', chatInput, async ({ gameId, text }) => {
    const role = socket.data.games.get(gameId);
    if (role !== 'w' && role !== 'b') throw new GameError(E.NOT_A_PLAYER);
    const now = Date.now();
    socket.data.chatTimes = socket.data.chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
    if (socket.data.chatTimes.length >= CHAT_LIMIT) throw new GameError(E.RATE_LIMITED);
    socket.data.chatTimes.push(now);
    await Chat.create({ game: gameId, user: userId, text });
    toRoom(gameId, 'chat:message', { gameId, userId: String(userId), colour: role, text, ts: now });
  });

  socket.on('disconnect', () => {
    const now = Date.now();
    for (const gameId of [...socket.data.games.keys()]) leave(gameId, now);
  });
}
