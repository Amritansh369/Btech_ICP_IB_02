import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { setIO, getIO, userRoom } from './io.js';
import { createMatchedGame, registerQueueHandlers } from './queue.handlers.js';
import { registerGameHandlers } from './game.handlers.js';
import { startMatchmaker } from '../services/matchmaking.service.js';

export { getIO };

export function initRealtime(httpServer) {
  const io = new Server(httpServer, { cors: { origin: process.env.CLIENT_URL } });
  setIO(io);
  startMatchmaker({ onMatch: (m) => createMatchedGame(getIO(), m) });

  // Authenticate every socket with the same JWT as REST (AUTH-1)
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = String(payload.sub);
      next();
    } catch {
      next(new Error('UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    // Personal room: match:found and other per-user events reach every tab of this user.
    socket.join(userRoom(socket.userId));
    registerQueueHandlers(io, socket);
    registerGameHandlers(io, socket);
  });

  return io;
}
