import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eloDelta } from '../src/services/rating.service.js';

test('PS example: Riya 1200 beats Kabir 1260 with K=32', () => {
  assert.equal(eloDelta(1200, 1260, 1, 32), 19);
  assert.equal(eloDelta(1260, 1200, 0, 32), -19);
});
