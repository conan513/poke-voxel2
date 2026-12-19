import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blockKey,
  getBaseBlockAt,
  getBiomeAt,
  getBiomeFamily,
  getBlockAt,
  getSpawnPoint,
  getTerrainHeight,
  getWildPoolForBiome,
  isSolidBlock,
} from './terrain';
import type { BlockId } from '../game/types';
import { COBBLEMON_BIOMES } from '../data/cobblemonBiomes';
import { SPECIES_LIST } from '../data/speciesRegistry';

test('spawn point sits on open flat plains with Healing Altar visible ahead', () => {
  const spawn = getSpawnPoint();
  const h = getTerrainHeight(0, 2);
  assert.equal(Math.floor(spawn.y), h + 1);
  // Verify at least 4x4 open space around spawn
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const above = getBaseBlockAt(dx, h + 1, 2 + dz);
      const head = getBaseBlockAt(dx, h + 2, 2 + dz);
      assert.equal(isSolidBlock(above), false);
      assert.equal(isSolidBlock(head), false);
    }
  }
  // Healing Altar exists at (0, 13, -8)
  assert.equal(getBaseBlockAt(0, 13, -8), 9);
});

test('starter clearing remains flat and blends into randomly seeded surrounding biomes', () => {
  const seed = 1297261977;
  for (let angle = 0; angle < 8; angle++) {
    const radians = (angle * Math.PI) / 4;
    let previousHeight = getTerrainHeight(0, 0, seed);
    for (let radius = 8; radius <= 96; radius += 8) {
      const x = Math.round(Math.cos(radians) * radius);
      const z = Math.round(Math.sin(radians) * radius);
      const height = getTerrainHeight(x, z, seed);
      if (radius <= 64) {
        assert.equal(getBiomeFamily(getBiomeAt(x, z, seed)), 'plains');
      }
      if (radius <= 20) assert.equal(height, 12);
      assert.ok(Math.abs(height - previousHeight) <= 4, `abrupt spawn terrain step at radius ${radius}`);
      previousHeight = height;
    }
  }
});

test('terrain is deterministic across distant infinite coordinates and produces diverse biomes', () => {
  const biomes = new Set<string>();
  for (let x = -400; x <= 400; x += 40) {
    for (let z = -400; z <= 400; z += 40) {
      biomes.add(getBiomeAt(x, z));
      assert.equal(getTerrainHeight(x, z), getTerrainHeight(x, z));
    }
  }
  assert.ok(biomes.size >= 4);
});

test('major biome regions persist across hundreds of blocks and shape different terrain silhouettes', () => {
  const regions = [
    { family: 'plains', x: -30000, z: -30000 },
    { family: 'highlands', x: -30000, z: -20016 },
  ] as const;
  const heights = new Map<string, number[]>();

  for (const region of regions) {
    const regionHeights: number[] = [];
    for (let dx = -128; dx <= 128; dx += 32) {
      for (let dz = -128; dz <= 128; dz += 32) {
        const x = region.x + dx;
        const z = region.z + dz;
        assert.equal(getBiomeFamily(getBiomeAt(x, z)), region.family);
        regionHeights.push(getTerrainHeight(x, z));
      }
    }
    heights.set(region.family, regionHeights);
  }

  const plains = heights.get('plains')!;
  const highlands = heights.get('highlands')!;
  const heightRange = (samples: number[]) => Math.max(...samples) - Math.min(...samples);
  const averageHeight = (samples: number[]) => samples.reduce((sum, height) => sum + height, 0) / samples.length;
  assert.ok(heightRange(highlands) > heightRange(plains) * 2);
  assert.ok(averageHeight(highlands) > averageHeight(plains) + 5);
});

test('block overrides modify world state cleanly without mutating base generator', () => {
  const overrides = new Map<string, BlockId>();
  const base = getBaseBlockAt(10, 12, 10);
  overrides.set(blockKey(10, 12, 10), 8);
  assert.equal(getBlockAt(10, 12, 10, overrides), 8);
  assert.equal(getBaseBlockAt(10, 12, 10), base);
});

test('every biome has a valid wild Cobblemon spawn pool', () => {
  const availableSpecies = new Set<string>();
  const biomeIds = new Set(COBBLEMON_BIOMES.map(({ id }) => id));
  const representativesByFamily = new Map<string, (typeof COBBLEMON_BIOMES)[number]['id']>();
  for (const biome of COBBLEMON_BIOMES) {
    assert.equal(getBiomeFamily(biome.id), biome.family);
    if (!representativesByFamily.has(biome.family)) {
      representativesByFamily.set(biome.family, biome.id);
    }
  }
  assert.equal(biomeIds.size, COBBLEMON_BIOMES.length);
  assert.ok(biomeIds.size >= 500);
  assert.ok([...biomeIds].some((id) => id.startsWith('terralith:')));
  assert.ok([...biomeIds].some((id) => id.startsWith('wythers:')));

  for (const biome of representativesByFamily.values()) {
    const pool = getWildPoolForBiome(biome);
    assert.ok(pool.length >= 3);
    for (const entry of pool) availableSpecies.add(entry.slug);
  }
  assert.equal(SPECIES_LIST.length, 905);
  assert.equal(availableSpecies.size, SPECIES_LIST.length);
  for (const species of SPECIES_LIST) assert.ok(availableSpecies.has(species.slug));
});

test('generated world biomes always resolve to supported Cobblemon IDs and families', () => {
  const availableBiomeIds = new Set(COBBLEMON_BIOMES.map(({ id }) => id));
  const families = new Set<string>();
  const expectedFamilies = new Set(COBBLEMON_BIOMES.map(({ family }) => family));
  for (let x = -100; x <= 100; x++) {
    for (let z = -100; z <= 100; z++) {
      const biome = getBiomeAt(x * 192 + 96, z * 192 + 96);
      assert.ok(availableBiomeIds.has(biome));
      families.add(getBiomeFamily(biome));
    }
  }
  assert.deepEqual([...families].sort(), [...expectedFamilies].sort());
});
