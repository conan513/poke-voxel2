import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  CHUNK_SIZE,
  WORLD_HEIGHT,
  WORLD_SEED,
  getBaseBlockAt,
  getBiomeLandmarksInBounds,
  getTerrainHeight,
  isSolidBlock,
} from '../world/terrain';
import {
  buildChunkGeometry,
  computeVertexAo,
  getCachedBaseVoxels,
  getFastBaseBlockAt,
  isOpaqueForCulling,
} from './chunkMesher';

test('computeVertexAo darkens concave voxel corners progressively', () => {
  const open = computeVertexAo(false, false, false);
  const oneCorner = computeVertexAo(false, false, true);
  const twoSides = computeVertexAo(true, true, false);
  assert.equal(open, 1.0);
  assert.ok(oneCorner < open);
  assert.ok(twoSides < oneCorner);
  assert.equal(twoSides, 0.5);
});

test('buildChunkGeometry generates valid vertex-colored smooth-lit chunk buffers', () => {
  const res = buildChunkGeometry(0, 0, new Map(), WORLD_SEED);
  assert.ok(res.opaqueGeo !== null);
  const posAttr = res.opaqueGeo!.getAttribute('position');
  const colAttr = res.opaqueGeo!.getAttribute('color');
  assert.ok(posAttr.count > 100);
  assert.equal(colAttr.count, posAttr.count);
  assert.equal(isOpaqueForCulling(1), true);
  assert.equal(isOpaqueForCulling(5), false);
});

test('biome chunk meshes expose different terrain heights, palettes, and vegetation density', () => {
  const plains = buildChunkGeometry(-1875, -1875, new Map(), WORLD_SEED);
  const highlands = buildChunkGeometry(-1875, -1251, new Map(), WORLD_SEED);
  const plainsColors = plains.opaqueGeo!.getAttribute('color');
  const highlandsColors = highlands.opaqueGeo!.getAttribute('color');
  const plainsPositions = plains.opaqueGeo!.getAttribute('position');
  const highlandPositions = highlands.opaqueGeo!.getAttribute('position');

  const meanColor = (
    colors: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  ): [number, number, number] => {
    const total: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < colors.count; i++) {
      total[0] += colors.getX(i);
      total[1] += colors.getY(i);
      total[2] += colors.getZ(i);
    }
    return [
      total[0] / colors.count,
      total[1] / colors.count,
      total[2] / colors.count,
    ];
  };
  const maxHeight = (positions: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    let max = -Infinity;
    for (let i = 0; i < positions.count; i++) max = Math.max(max, positions.getY(i));
    return max;
  };

  const plainsPalette = meanColor(plainsColors);
  const highlandsPalette = meanColor(highlandsColors);
  const paletteDistance = Math.hypot(
    plainsPalette[0] - highlandsPalette[0],
    plainsPalette[1] - highlandsPalette[1],
    plainsPalette[2] - highlandsPalette[2],
  );
  assert.ok(paletteDistance > 0.08);
  assert.ok(maxHeight(highlandPositions) > maxHeight(plainsPositions) + 8);
  assert.ok(highlands.cutoutGeo!.getAttribute('position').count > 0);
});

test('fast cached chunk voxel grid and O(1) lookup match getBaseBlockAt across altar, trees, and biomes', () => {
  const gridDim = CHUNK_SIZE + 2;
  const strideX = gridDim * WORLD_HEIGHT;
  for (const [cx, cz] of [
    [0, 0],
    [0, -1],
    [2, 1],
    [-2, -2],
  ]) {
    const vox = getCachedBaseVoxels(cx, cz, WORLD_SEED);
    const x0 = cx * CHUNK_SIZE - 1;
    const z0 = cz * CHUNK_SIZE - 1;
    for (let px = 0; px < gridDim; px++) {
      for (let pz = 0; pz < gridDim; pz++) {
        for (let wy = 0; wy < WORLD_HEIGHT; wy++) {
          const fast = vox[px * strideX + pz * WORLD_HEIGHT + wy];
          const ref = getBaseBlockAt(x0 + px, wy, z0 + pz, WORLD_SEED);
          assert.equal(fast, ref, `mismatch at (${x0 + px}, ${wy}, ${z0 + pz})`);
        }
      }
    }
  }

  for (const [wx, wy, wz] of [
    [0, 13, -8],
    [-16, 12, -1],
    [35, 14, 17],
    [-25, 15, -31],
  ]) {
    assert.equal(
      getFastBaseBlockAt(wx, wy, wz, WORLD_SEED),
      getBaseBlockAt(wx, wy, wz, WORLD_SEED),
    );
  }
});

test('biome landmarks remain solid and consistent across chunk boundaries', () => {
  const landmarks = getBiomeLandmarksInBounds(-512, 512, -512, 512, WORLD_SEED);
  const landmark = landmarks.find((candidate) =>
    candidate.blocks.some((block) =>
      Math.floor(block.x / CHUNK_SIZE) !== Math.floor(candidate.x / CHUNK_SIZE) ||
      Math.floor(block.z / CHUNK_SIZE) !== Math.floor(candidate.z / CHUNK_SIZE),
    ),
  );
  assert.ok(landmark, 'expected a generated landmark to cross a chunk edge');

  const blocksAboveTerrain = landmark.blocks.filter(
    (block) => block.y > getTerrainHeight(block.x, block.z, WORLD_SEED),
  );
  assert.ok(blocksAboveTerrain.length > 0);
  for (const block of blocksAboveTerrain.slice(0, 20)) {
    assert.equal(getBaseBlockAt(block.x, block.y, block.z, WORLD_SEED), block.block);
    assert.equal(getFastBaseBlockAt(block.x, block.y, block.z, WORLD_SEED), block.block);
    assert.equal(isSolidBlock(block.block), true);
  }
});
