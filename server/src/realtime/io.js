// Holds the Socket.io server so services can emit without importing the realtime layer.
let io = null;

export const setIO = (server) => {
  io = server;
};

export const getIO = () => io;

export const gameRoom = (gameId) => `game:${gameId}`;
export const userRoom = (userId) => `user:${userId}`;

export function emitToGame(gameId, event, payload) {
  io?.to(gameRoom(gameId)).emit(event, payload);
}
