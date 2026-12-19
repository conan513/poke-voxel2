import assert from 'node:assert/strict';
import test from 'node:test';
import { getFallbackWildPose, getMovementAnimationWeight } from './wildPosition';

test('fallback wild movement is stable across clients and changes over time', () => {
  const first = getFallbackWildPose('wild_12', 10.5, -4.5, 1200);
  const sameSnapshot = getFallbackWildPose('wild_12', 10.5, -4.5, 1200);
  const later = getFallbackWildPose('wild_12', 10.5, -4.5, 1201);

  assert.deepEqual(sameSnapshot, first);
  assert.notDeepEqual(later, first);
  assert.ok(Number.isFinite(first.yaw));
  assert.ok(Number.isFinite(first.flightBob));
});

test('movement animation weight follows client-local displacement and clamps to a walk blend', () => {
  assert.equal(getMovementAnimationWeight(0, 1 / 60), 0);
  assert.ok(getMovementAnimationWeight(0.015, 1 / 60) > 0.5);
  assert.equal(getMovementAnimationWeight(10, 1 / 60), 1);
});
