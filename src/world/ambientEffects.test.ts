import assert from 'node:assert/strict';
import test from 'node:test';
import { getAmbientEffectPoints } from './ambientEffects';
import { getBiomeAt, getBiomeFamily, isTreeRootAt } from './terrain';

test('ambient effects stay at deterministic world-space locations and match their terrain', () => {
  const first = getAmbientEffectPoints(0.5, 0.5, 'autumn');
  const sameCell = getAmbientEffectPoints(1.5, 1.5, 'autumn');
  assert.deepEqual(sameCell, first);

  let foundFireflies = false;
  let foundBeachDust = false;
  let foundFallingLeaves = false;

  for (let x = -6400; x <= 6400 && !(foundFireflies && foundBeachDust && foundFallingLeaves); x += 64) {
    for (let z = -6400; z <= 6400 && !(foundFireflies && foundBeachDust && foundFallingLeaves); z += 64) {
      const family = getBiomeFamily(getBiomeAt(x, z));
      if (
        (family !== 'meadow' || foundFireflies) &&
        (family !== 'beach' || foundBeachDust) &&
        (family !== 'forest' || foundFallingLeaves)
      ) continue;
      const points = getAmbientEffectPoints(x, z, 'autumn');
      for (const point of points.fireflies) {
        assert.equal(getBiomeFamily(getBiomeAt(Math.floor(point.x), Math.floor(point.z))), 'meadow');
        foundFireflies = true;
      }
      for (const point of points.beachDust) {
        assert.equal(getBiomeFamily(getBiomeAt(Math.floor(point.x), Math.floor(point.z))), 'beach');
        foundBeachDust = true;
      }
      for (const point of points.leaves) {
        assert.ok(isTreeRootAt(point.treeRootX, point.treeRootZ));
        foundFallingLeaves = true;
      }
    }
  }

  assert.ok(foundFireflies, 'expected fireflies in meadow cells');
  assert.ok(foundBeachDust, 'expected dust in beach cells');
  assert.ok(foundFallingLeaves, 'expected falling leaves near trees');
});

test('biome particle fields cover broad areas and follow each sampled biome', () => {
  const centers = [
    { family: 'plains', x: -30000, z: -30000 },
    { family: 'forest', x: -30000, z: -22448 },
    { family: 'desert', x: -29872, z: 29776 },
    { family: 'highlands', x: -30000, z: -20016 },
  ] as const;
  const particleStyles = new Set<string>();

  for (const center of centers) {
    const points = getAmbientEffectPoints(center.x, center.z, 'spring').biomeParticles;
    assert.ok(points.length > 10, `expected a particle field for ${center.family}`);
    assert.ok(
      points.some((point) => Math.hypot(point.x - center.x, point.z - center.z) > 30),
      `expected ${center.family} particles to span beyond the immediate player area`,
    );
    for (const point of points) {
      assert.equal(getBiomeFamily(getBiomeAt(Math.floor(point.x), Math.floor(point.z))), point.family);
      particleStyles.add(point.style);
    }
  }

  assert.ok(particleStyles.size >= 3);
});
