import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  currentBand,
  enqueue,
  leave,
  removeBySocket,
  sweep,
  getQueueEntry,
  queueSize,
  clearQueues,
  startMatchmaker,
  stopMatchmaker,
} from '../src/services/matchmaking.service.js';

beforeEach(() => {
  clearQueues();
});

afterEach(() => {
  stopMatchmaker();
  clearQueues();
});

test('rating band widens by 50 every 10 s up to 400 at 60 s', () => {
  const t0 = 1_000_000;
  assert.equal(currentBand(t0, t0), 100);
  assert.equal(currentBand(t0, t0 + 9_999), 100);
  assert.equal(currentBand(t0, t0 + 10_000), 150);
  assert.equal(currentBand(t0, t0 + 20_000), 200);
  assert.equal(currentBand(t0, t0 + 50_000), 350);
  assert.equal(currentBand(t0, t0 + 60_000), 400);
  assert.equal(currentBand(t0, t0 + 90_000), 400);
});

test('immediate match within ±100; respects timeControl and rated flag', () => {
  const r1 = enqueue({ timeControl: '3+2', userId: 'u1', socketId: 's1', rating: 1200, rated: true }, 0);
  assert.equal(r1.matched, null);

  // Different timeControl does not match
  const r2 = enqueue({ timeControl: '5+0', userId: 'u2', socketId: 's2', rating: 1210, rated: true }, 100);
  assert.equal(r2.matched, null);

  // Different rated flag does not match
  const r3 = enqueue({ timeControl: '3+2', userId: 'u3', socketId: 's3', rating: 1210, rated: false }, 200);
  assert.equal(r3.matched, null);

  // Matching timeControl, rated, within ±100 matches immediately
  const r4 = enqueue({ timeControl: '3+2', userId: 'u4', socketId: 's4', rating: 1260, rated: true }, 300);
  assert.ok(r4.matched);
  assert.deepEqual(
    r4.matched.map((p) => p.userId),
    ['u1', 'u4']
  );
  assert.equal(queueSize('3+2'), 1); // u3 remains
});

test('matches only when BOTH bands contain each other’s rating', () => {
  // u1 joins at t=0 (1200); u2 joins at t=40s (1450, gap=250).
  // At t=40s, u1 band is 300 (contains 1450) but u2 band is only 100 (does not contain 1200).
  enqueue({ timeControl: '3+2', userId: 'u1', socketId: 's1', rating: 1200, rated: true }, 0);
  const res = enqueue({ timeControl: '3+2', userId: 'u2', socketId: 's2', rating: 1450, rated: true }, 40_000);
  assert.equal(res.matched, null);

  // At t=60s (u2 waited 20s -> band 200), still < 250
  assert.equal(sweep(60_000).matches.length, 0);

  // Wait: u1 timed out at 60s! Re-test with u1 joining at 20s so both survive to 70s.
  clearQueues();
  enqueue({ timeControl: '3+2', userId: 'u1', socketId: 's1', rating: 1200, rated: true }, 20_000);
  enqueue({ timeControl: '3+2', userId: 'u2', socketId: 's2', rating: 1450, rated: true }, 40_000);

  // At 60s: u1 band=300, u2 band=200 -> no match
  assert.equal(sweep(60_000).matches.length, 0);
  // At 70s: u1 band=350, u2 band=250 -> mutual match!
  const { matches } = sweep(70_000);
  assert.equal(matches.length, 1);
  assert.deepEqual(
    matches[0].players.map((p) => p.userId),
    ['u1', 'u2']
  );
});

test('never matches a user with themselves and enforces one queue per user', () => {
  enqueue({ timeControl: '1+0', userId: 'u1', socketId: 's1', rating: 1200, rated: true }, 0);
  const second = enqueue({ timeControl: '3+2', userId: 'u1', socketId: 's2', rating: 1200, rated: true }, 100);
  assert.equal(second.matched, null);
  assert.equal(queueSize(), 1);
  assert.equal(getQueueEntry('u1').timeControl, '3+2');

  // Re-enqueue in same queue also replaces, never self-matches
  const third = enqueue({ timeControl: '3+2', userId: 'u1', socketId: 's3', rating: 1200, rated: true }, 200);
  assert.equal(third.matched, null);
  assert.equal(queueSize('3+2'), 1);
});

test('leave and removeBySocket clean up queue entries on leave or disconnect', () => {
  enqueue({ timeControl: '3+2', userId: 'u1', socketId: 's1', rating: 1200, rated: true }, 0);
  enqueue({ timeControl: '5+0', userId: 'u2', socketId: 's2', rating: 1200, rated: true }, 0);

  assert.ok(removeBySocket('s1'));
  assert.equal(getQueueEntry('u1'), null);
  assert.equal(removeBySocket('s1'), null);

  assert.ok(leave('u2'));
  assert.equal(queueSize(), 0);
});

test('sweep expires entries at 60 s and startMatchmaker emits timeout callback', async (t) => {
  enqueue({ timeControl: '10+0', userId: 'u1', socketId: 's1', rating: 1200, rated: true }, 1000);
  assert.equal(sweep(60_999).timeouts.length, 0);
  const { timeouts } = sweep(61_000);
  assert.equal(timeouts.length, 1);
  assert.equal(timeouts[0].entry.userId, 'u1');
  assert.equal(queueSize(), 0);

  // Verify timer-driven startMatchmaker with fake timers
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  const timedOut = [];
  enqueue({ timeControl: '3+2', userId: 'u2', socketId: 's2', rating: 1500, rated: true }, 0);
  startMatchmaker({
    intervalMs: 10_000,
    onTimeout: (evt) => timedOut.push(evt.entry.userId),
  });
  t.mock.timers.tick(60_000);
  await Promise.resolve();
  assert.deepEqual(timedOut, ['u2']);
});
