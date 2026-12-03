import { getIO, userRoom } from '../realtime/io.js';

export const TIME_CONTROLS = Object.freeze({
  '1+0': 'bullet',
  '3+2': 'blitz',
  '5+0': 'blitz',
  '10+0': 'rapid',
});

export const BASE_BAND = 100;
export const BAND_STEP = 50;
export const STEP_MS = 10_000;
export const MAX_BAND = 400;
export const TIMEOUT_MS = 60_000;

const queues = new Map(); // timeControl -> Array<{ userId, socketId, rating, rated, joinedAt }>

export function categoryOf(timeControl) {
  const category = TIME_CONTROLS[timeControl];
  if (!category) throw new Error(`Unsupported time control: ${timeControl}`);
  return category;
}

export function currentBand(joinedAt, now = Date.now()) {
  const elapsed = Math.max(0, now - joinedAt);
  const steps = Math.floor(elapsed / STEP_MS);
  return Math.min(MAX_BAND, BASE_BAND + steps * BAND_STEP);
}

export function canMatch(a, b, now = Date.now()) {
  if (String(a.userId) === String(b.userId)) return false;
  if (Boolean(a.rated) !== Boolean(b.rated)) return false;
  const diff = Math.abs(a.rating - b.rating);
  return diff <= currentBand(a.joinedAt, now) && diff <= currentBand(b.joinedAt, now);
}

export function removeUser(userId) {
  const uid = String(userId);
  let removed = null;
  for (const [tc, queue] of queues.entries()) {
    const idx = queue.findIndex((e) => e.userId === uid);
    if (idx !== -1) {
      const [entry] = queue.splice(idx, 1);
      if (queue.length === 0) queues.delete(tc);
      removed = { timeControl: tc, entry };
    }
  }
  return removed;
}

export const leave = removeUser;

export function removeBySocket(socketId) {
  for (const [tc, queue] of queues.entries()) {
    const idx = queue.findIndex((e) => e.socketId === socketId);
    if (idx !== -1) {
      const [entry] = queue.splice(idx, 1);
      if (queue.length === 0) queues.delete(tc);
      return { timeControl: tc, entry };
    }
  }
  return null;
}

export function enqueue({ timeControl, userId, socketId, rating, rated }, now = Date.now()) {
  categoryOf(timeControl);
  // A user can only be in one queue at a time and never match with themselves.
  removeUser(userId);

  const entry = {
    userId: String(userId),
    socketId,
    rating: Number(rating),
    rated: Boolean(rated),
    joinedAt: now,
  };

  let queue = queues.get(timeControl);
  if (!queue) {
    queue = [];
    queues.set(timeControl, queue);
  }

  const matchIdx = queue.findIndex((candidate) => canMatch(entry, candidate, now));
  if (matchIdx !== -1) {
    const [opponent] = queue.splice(matchIdx, 1);
    if (queue.length === 0) queues.delete(timeControl);
    return { matched: [opponent, entry], timeControl, entry: null };
  }

  queue.push(entry);
  return { matched: null, timeControl, entry };
}

export function sweep(now = Date.now()) {
  const matches = [];
  const timeouts = [];

  for (const [tc, queue] of [...queues.entries()]) {
    // 1. Match pairs whose bands mutually contain each other's rating.
    for (let i = 0; i < queue.length; i += 1) {
      let partnerIdx = -1;
      for (let j = i + 1; j < queue.length; j += 1) {
        if (canMatch(queue[i], queue[j], now)) {
          partnerIdx = j;
          break;
        }
      }
      if (partnerIdx !== -1) {
        const b = queue.splice(partnerIdx, 1)[0];
        const a = queue.splice(i, 1)[0];
        matches.push({ timeControl: tc, players: [a, b] });
        i -= 1;
      }
    }

    // 2. Expire entries waiting >= 60 s so the client can offer "Play AI".
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (now - queue[i].joinedAt >= TIMEOUT_MS) {
        const entry = queue.splice(i, 1)[0];
        timeouts.push({ timeControl: tc, entry });
      }
    }

    if (queue.length === 0) queues.delete(tc);
  }

  return { matches, timeouts };
}

export function getQueueEntry(userId) {
  const uid = String(userId);
  for (const [tc, queue] of queues.entries()) {
    const entry = queue.find((e) => e.userId === uid);
    if (entry) return { timeControl: tc, entry };
  }
  return null;
}

export function queueSize(timeControl) {
  if (timeControl) return queues.get(timeControl)?.length ?? 0;
  let total = 0;
  for (const queue of queues.values()) total += queue.length;
  return total;
}

export function clearQueues() {
  queues.clear();
}

const defaultOnTimeout = ({ timeControl, entry }) => {
  getIO()?.to(userRoom(entry.userId)).emit('queue:timeout', { timeControl });
};

let timer = null;

export function startMatchmaker({ onMatch, onTimeout = defaultOnTimeout, intervalMs = 1000 } = {}) {
  if (timer) return;
  timer = setInterval(async () => {
    const { matches, timeouts } = sweep(Date.now());
    for (const m of matches) {
      if (onMatch) {
        await Promise.resolve(onMatch(m)).catch((e) =>
          console.error('matchmaking onMatch failed', e.message)
        );
      }
    }
    for (const t of timeouts) {
      if (onTimeout) {
        await Promise.resolve(onTimeout(t)).catch((e) =>
          console.error('matchmaking onTimeout failed', e.message)
        );
      }
    }
  }, intervalMs);
  timer.unref?.();
}

export function stopMatchmaker() {
  clearInterval(timer);
  timer = null;
}
