import assert from 'node:assert/strict';
import test from 'node:test';
import { getBattleCameraOffset, getBattleCameraYaw } from './battleCamera';

test('battle camera orbits around the field while preserving its distance and height', () => {
  const initial = getBattleCameraOffset(-0.85, 0.34, 7.8);
  const rotated = getBattleCameraOffset(-0.85 + Math.PI / 2, 0.34, 7.8);

  assert.ok(Math.abs(Math.hypot(initial.x, initial.y, initial.z) - 7.8) < 1e-8);
  assert.ok(Math.abs(Math.hypot(rotated.x, rotated.y, rotated.z) - 7.8) < 1e-8);
  assert.ok(Math.abs(rotated.y - initial.y) < 1e-8);
  assert.ok(Math.abs(rotated.x - initial.z) < 1e-8);
  assert.ok(Math.abs(rotated.z + initial.x) < 1e-8);
});

test('default battle camera frames the opponent to the right of the player', () => {
  const playerYaw = -0.85;
  const cameraYaw = getBattleCameraYaw(playerYaw);
  const forwardX = -Math.sin(playerYaw);
  const forwardZ = -Math.cos(playerYaw);
  const screenRightX = Math.cos(cameraYaw);
  const screenRightZ = -Math.sin(cameraYaw);

  assert.ok(forwardX * screenRightX + forwardZ * screenRightZ > 0.98);
});
