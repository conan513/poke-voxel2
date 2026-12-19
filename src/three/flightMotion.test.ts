import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceFlightAltitude, getFlightClearance, sampleFlightTarget } from './flightMotion';

test('flight clearance scales with model size within safe limits', () => {
  assert.equal(getFlightClearance(0.5), 1.1);
  assert.equal(getFlightClearance(4), 1.2);
  assert.equal(getFlightClearance(10), 2.2);
});

test('flight altitude varies independently of terrain and eases toward its target', () => {
  assert.equal(sampleFlightTarget(3, 0, 0.5), 3);
  assert.equal(sampleFlightTarget(3, 0, 1), 3.8);

  const nextY = advanceFlightAltitude(2, 4, 0, 0.1);
  assert.ok(nextY > 2 && nextY < 4);
  assert.equal(advanceFlightAltitude(2, 1, 2, 0.1), 2.6);
});
