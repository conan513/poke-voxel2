import assert from 'node:assert/strict';
import test from 'node:test';
import { getCompanionOffset } from './companionPosition';

test('companion offset rotates with its trainer while keeping the same spacing', () => {
  const forward = getCompanionOffset(0);
  const turned = getCompanionOffset(Math.PI / 2);

  assert.ok(Math.abs(forward.x - 1.4) < 1e-8);
  assert.ok(Math.abs(forward.z - 0.9) < 1e-8);
  assert.ok(Math.abs(turned.x - 0.9) < 1e-8);
  assert.ok(Math.abs(turned.z + 1.4) < 1e-8);
  assert.ok(Math.abs(Math.hypot(forward.x, forward.z) - Math.hypot(turned.x, turned.z)) < 1e-8);
});
