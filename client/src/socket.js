// Socket.io client: one shared connection, authenticated with the JWT in the handshake.
import { io } from 'socket.io-client';

const URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';
let socket = null;
let currentToken = null;

export function connectSocket(token) {
  if (!token) return null;
  if (socket && currentToken === token) {
    if (!socket.connected) socket.connect();
    return socket;
  }
  disconnectSocket();
  currentToken = token;
  socket = io(URL, {
    auth: { token },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
  return socket;
}

export const getSocket = () => socket;

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
  currentToken = null;
}

// emit with an ack, resolved as { ok, code? }; times out so the UI never hangs.
export function emitAck(event, payload, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!socket) return resolve({ ok: false, code: 'NOT_CONNECTED' });
    socket.timeout(timeoutMs).emit(event, payload, (err, res) => {
      resolve(err ? { ok: false, code: 'TIMEOUT' } : (res ?? { ok: true }));
    });
  });
}
