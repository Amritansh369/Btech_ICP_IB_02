// Who is connected to which game. A user may have several tabs (sockets) open;
// a player counts as connected while at least one of their sockets has joined the game.

const players = new Map(); // gameId -> { w: Set<socketId>, b: Set<socketId> }
const status = new Map(); // gameId -> { w: {connected, since}, b: {connected, since} }
const spectators = new Map(); // gameId -> Set<socketId>

const fresh = () => ({
  w: { connected: false, since: null },
  b: { connected: false, since: null },
});

// Returns true when this socket made the player go from offline to online.
export function addPlayer(gameId, colour, socketId, now) {
  if (!players.has(gameId)) players.set(gameId, { w: new Set(), b: new Set() });
  if (!status.has(gameId)) status.set(gameId, fresh());
  const set = players.get(gameId)[colour];
  const wasOffline = set.size === 0;
  set.add(socketId);
  if (wasOffline) status.get(gameId)[colour] = { connected: true, since: now };
  return wasOffline;
}

// Returns true when this was the player's last socket in the game.
export function removePlayer(gameId, colour, socketId, now) {
  const set = players.get(gameId)?.[colour];
  if (!set || !set.delete(socketId) || set.size > 0) return false;
  status.get(gameId)[colour] = { connected: false, since: now };
  const p = players.get(gameId);
  if (p.w.size === 0 && p.b.size === 0) {
    players.delete(gameId);
    status.delete(gameId);
  }
  return true;
}

export function presenceOf(gameId) {
  const s = status.get(gameId) || fresh();
  return { w: { ...s.w }, b: { ...s.b } };
}

export function addSpectator(gameId, socketId) {
  if (!spectators.has(gameId)) spectators.set(gameId, new Set());
  spectators.get(gameId).add(socketId);
  return spectatorCount(gameId);
}

export function removeSpectator(gameId, socketId) {
  const set = spectators.get(gameId);
  if (!set) return 0;
  set.delete(socketId);
  if (set.size === 0) spectators.delete(gameId);
  return spectatorCount(gameId);
}

export const spectatorCount = (gameId) => spectators.get(gameId)?.size ?? 0;

export function resetPresence() {
  players.clear();
  status.clear();
  spectators.clear();
}
