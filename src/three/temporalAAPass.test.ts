import assert from 'node:assert/strict';
import test from 'node:test';
import { getTaaJitter } from './temporalAAPass';

test('TAA jitter uses a bounded subpixel sequence', () => {
  const samples = Array.from({ length: 16 }, (_, index) => getTaaJitter(index));

  assert.ok(samples.every(({ x, y }) => x >= -0.5 && x < 0.5 && y >= -0.5 && y < 0.5));
  assert.equal(new Set(samples.map(({ x, y }) => `${x},${y}`)).size, samples.length);
});
