import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

export function initRealtime(httpServer) {
  const io = new Server(httpServer, { cors: { origin: process.env.CLIENT_URL } });

  // Authenticate every socket with the same JWT as REST (AUTH-1)
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = payload.sub;
      next();
    } catch {
      next(new Error('UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    // TODO: register queue.handlers.js and game.handlers.js
  });

  return io;
}
