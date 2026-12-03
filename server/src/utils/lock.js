// Per-key async mutex. withLock(gameId, fn) runs fn only after every earlier
// fn for the same key has settled, so two changes to one game never interleave.
// Single-process only: running several server instances needs a shared lock.

const tails = new Map();

export function withLock(key, fn) {
  const k = String(key);
  const prev = tails.get(k) || Promise.resolve();
  const run = prev.then(() => fn());
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  tails.set(k, tail);
  tail.then(() => {
    if (tails.get(k) === tail) tails.delete(k);
  });
  return run;
}

export const lockCount = () => tails.size;
