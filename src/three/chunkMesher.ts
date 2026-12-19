import * as THREE from 'three';
import type { BlockId } from '../game/types';
import { ATLAS_COLS, ATLAS_ROWS, TILE } from './proceduralTextures';
import {
  type BiomeId,
  CHUNK_SIZE,
  WATER_LEVEL,
  WORLD_HEIGHT,
  getBiomeFamily,
  getBiomeAt,
  getTerrainHeight,
  getSurfaceDecoration,
  getBiomeStructureBlocksInBounds,
  getTreeCanopyRadius,
  getTreeHeight,
  hash2D,
  isTreeRootAt,
} from '../world/terrain';
import {
  BIOME_DETAILS,
  getBiomeVisualProfile,
  type BiomeDetailStyle,
} from '../world/biomeVisuals';

function tileUv(tileIndex: number): [number, number, number, number] {
  const col = tileIndex % ATLAS_COLS;
  const row = Math.floor(tileIndex / ATLAS_COLS);
  const pad = 0.002;
  const u0 = col / ATLAS_COLS + pad;
  const u1 = (col + 1) / ATLAS_COLS - pad;
  const v1 = 1 - row / ATLAS_ROWS - pad;
  const v0 = 1 - (row + 1) / ATLAS_ROWS + pad;
  return [u0, v0, u1, v1];
}

function getBlockFaceTile(id: BlockId, face: 'top' | 'bottom' | 'side'): number {
  switch (id) {
    case 1:
      return face === 'top' ? TILE.GRASS_TOP : face === 'bottom' ? TILE.DIRT : TILE.GRASS_SIDE;
    case 2:
      return TILE.DIRT;
    case 3:
      return TILE.STONE;
    case 4:
      return TILE.SAND;
    case 5:
      return TILE.WATER;
    case 6:
      return face === 'top' || face === 'bottom' ? TILE.LOG_TOP : TILE.LOG_SIDE;
    case 7:
      return TILE.LEAVES;
    case 8:
      return TILE.COBBLE;
    case 9:
      return face === 'top' ? TILE.ALTAR_TOP : TILE.ALTAR_SIDE;
    case 10:
      return TILE.TALL_GRASS;
    case 11:
      return TILE.APRICORN_BLOSSOM;
    default:
      return TILE.STONE;
  }
}

export function isOpaqueForCulling(id: BlockId): boolean {
  return id !== 0 && id !== 5 && id !== 7 && id !== 10 && id !== 11;
}

const AO_CURVE = [0.5, 0.67, 0.84, 1.0] as const;

/**
 * Computes classic voxel per-vertex ambient occlusion level (0..3 -> 0.5..1.0)
 */
export function computeVertexAo(side1: boolean, side2: boolean, corner: boolean): number {
  const occ = side1 && side2 ? 3 : (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  return AO_CURVE[3 - occ];
}

function blockMicroJitter(wx: number, wy: number, wz: number): number {
  const h = Math.sin(wx * 12.9898 + wy * 78.233 + wz * 37.719) * 43758.5453;
  const f = h - Math.floor(h);
  return 0.95 + f * 0.09; // 0.95..1.04 subtle organic block variation
}

const PAD = 1;
const GRID_DIM = CHUNK_SIZE + PAD * 2; // 18
const GRID_STRIDE_Z = WORLD_HEIGHT; // 48
const GRID_STRIDE_X = GRID_DIM * WORLD_HEIGHT; // 18 * 48
const COL_PAD = PAD + 2; // 1-block mesh pad + 2-block tree canopy overhang margin
const COL_DIM = CHUNK_SIZE + COL_PAD * 2; // 22

const BASE_VOXEL_CACHE_LIMIT = 256;
const baseVoxelCache = new Map<string, Uint8Array>();

export function clearBaseVoxelCache() {
  baseVoxelCache.clear();
}

function voxelIndex(px: number, wy: number, pz: number): number {
  return px * GRID_STRIDE_X + pz * GRID_STRIDE_Z + wy;
}

/**
 * O(1) cached voxel lookup using the 256-chunk LRU base voxel cache (avoids per-frame fbm noise recomputation).
 */
export function getFastBaseBlockAt(wx: number, wy: number, wz: number, seed: number): BlockId {
  if (wy < 0 || wy >= WORLD_HEIGHT) return 0;
  const cx = Math.floor(wx / CHUNK_SIZE);
  const cz = Math.floor(wz / CHUNK_SIZE);
  const vox = getCachedBaseVoxels(cx, cz, seed);
  const px = wx - cx * CHUNK_SIZE + PAD;
  const pz = wz - cz * CHUNK_SIZE + PAD;
  return vox[px * GRID_STRIDE_X + pz * GRID_STRIDE_Z + wy] as BlockId;
}

/**
 * Generates and caches a padded 18x48x18 chunk base voxel grid (100x faster than per-voxel noise lookups).
 */
export function getCachedBaseVoxels(cx: number, cz: number, seed: number): Uint8Array {
  const cacheKey = `${seed}:${cx},${cz}`;
  const cached = baseVoxelCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order
    baseVoxelCache.delete(cacheKey);
    baseVoxelCache.set(cacheKey, cached);
    return cached;
  }

  const vox = new Uint8Array(GRID_DIM * GRID_DIM * WORLD_HEIGHT);
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;

  const colHeights = new Int16Array(COL_DIM * COL_DIM);
  const colBiomes: BiomeId[] = new Array(COL_DIM * COL_DIM);
  const treeRoots: Array<{
    wx: number;
    wz: number;
    th: number;
    height: number;
    style: ReturnType<typeof getBiomeVisualProfile>['tree']['style'];
  }> = [];

  for (let gx = 0; gx < COL_DIM; gx++) {
    const wx = x0 - COL_PAD + gx;
    for (let gz = 0; gz < COL_DIM; gz++) {
      const wz = z0 - COL_PAD + gz;
      const idx = gx * COL_DIM + gz;
      const h = getTerrainHeight(wx, wz, seed);
      const biome = getBiomeAt(wx, wz, seed);
      colHeights[idx] = h;
      colBiomes[idx] = biome;
      if (isTreeRootAt(wx, wz, seed)) {
        const family = getBiomeFamily(biome);
        treeRoots.push({
          wx,
          wz,
          th: h,
          height: getTreeHeight(wx, wz, seed),
          style: getBiomeVisualProfile(family).tree.style,
        });
      }
    }
  }

  // 1. Fill terrain columns inside padded 18x18 region
  for (let px = 0; px < GRID_DIM; px++) {
    const wx = x0 - PAD + px;
    const gx = px + (COL_PAD - PAD);
    for (let pz = 0; pz < GRID_DIM; pz++) {
      const wz = z0 - PAD + pz;
      const gz = pz + (COL_PAD - PAD);
      const cIdx = gx * COL_DIM + gz;
      const h = colHeights[cIdx];
      const biome = colBiomes[cIdx];
      const family = getBiomeFamily(biome);
      const baseOffset = px * GRID_STRIDE_X + pz * GRID_STRIDE_Z;

      vox[baseOffset] = 3; // y=0 bedrock
      const stoneTop = ['highlands', 'badlands', 'volcanic'].includes(family) ? h : Math.max(1, h - 3);
      for (let wy = 1; wy < stoneTop; wy++) {
        vox[baseOffset + wy] = 3;
      }
      const sandy = family === 'beach' || family === 'desert';
      const subBlock: BlockId = h <= WATER_LEVEL + 1 || sandy ? 4 : 2;
      for (let wy = Math.max(1, stoneTop); wy < h; wy++) {
        vox[baseOffset + wy] = subBlock;
      }

      if (h < WATER_LEVEL || h <= WATER_LEVEL + 1 || sandy) {
        vox[baseOffset + h] = 4;
      } else if (h >= 21) {
        vox[baseOffset + h] = 3;
      } else {
        vox[baseOffset + h] = 1;
      }

      for (let wy = h + 1; wy <= WATER_LEVEL; wy++) {
        vox[baseOffset + wy] = 5;
      }

      if (h + 1 < WORLD_HEIGHT) vox[baseOffset + h + 1] = getSurfaceDecoration(wx, wz, h, seed);
    }
  }

  // 2. Stamp only the actual trees affecting this padded region (1-4 trees instead of 224k checks)
  for (const t of treeRoots) {
    for (let dx = -2; dx <= 2; dx++) {
      const wx = t.wx - dx;
      const px = wx - (x0 - PAD);
      if (px < 0 || px >= GRID_DIM) continue;
      for (let dz = -2; dz <= 2; dz++) {
        const wz = t.wz - dz;
        const pz = wz - (z0 - PAD);
        if (pz < 0 || pz >= GRID_DIM) continue;

        const baseOffset = px * GRID_STRIDE_X + pz * GRID_STRIDE_Z;
        const h = colHeights[(px + (COL_PAD - PAD)) * COL_DIM + (pz + (COL_PAD - PAD))];

        if (dx === 0 && dz === 0) {
          const yStart = Math.max(h + 1, WATER_LEVEL + 1);
          const yEnd = Math.min(WORLD_HEIGHT - 1, t.th + t.height);
          for (let wy = yStart; wy <= yEnd; wy++) {
            const cur = vox[baseOffset + wy];
            if (cur === 0 || cur >= 10) vox[baseOffset + wy] = 6;
          }
        }

        for (let layer = -1; layer <= 2; layer++) {
          const wy = t.th + t.height + layer;
          if (wy <= h || wy <= WATER_LEVEL || wy >= WORLD_HEIGHT) continue;
          const rad = getTreeCanopyRadius(t.style, layer);
          if (
            Math.abs(dx) <= rad &&
            Math.abs(dz) <= rad &&
            !(Math.abs(dx) === rad && Math.abs(dz) === rad && layer >= 1) &&
            !(dx === 0 && dz === 0 && wy <= t.th + t.height)
          ) {
            const cur = vox[baseOffset + wy];
            if (cur === 0 || cur >= 10) vox[baseOffset + wy] = 7;
          }
        }
      }
    }
  }

  // 3. Stamp generated landmarks after trees so their blocks remain intact.
  for (const block of getBiomeStructureBlocksInBounds(
    x0 - PAD,
    x0 + CHUNK_SIZE,
    z0 - PAD,
    z0 + CHUNK_SIZE,
    seed,
  )) {
    if (block.y < 0 || block.y >= WORLD_HEIGHT) continue;
    const px = block.x - (x0 - PAD);
    const pz = block.z - (z0 - PAD);
    if (px < 0 || px >= GRID_DIM || pz < 0 || pz >= GRID_DIM) continue;
    const heightIndex = (px + COL_PAD - PAD) * COL_DIM + pz + COL_PAD - PAD;
    if (block.y <= colHeights[heightIndex]) continue;
    vox[voxelIndex(px, block.y, pz)] = block.block;
  }

  // 4. Apply Starter Healing Altar Shrine if chunk overlaps (-2..2, -10..-6)
  if (x0 + GRID_DIM - 1 >= -2 && x0 - PAD <= 2 && z0 + GRID_DIM - 1 >= -10 && z0 - PAD <= -6) {
    for (let px = 0; px < GRID_DIM; px++) {
      const wx = x0 - PAD + px;
      if (Math.abs(wx) > 2) continue;
      for (let pz = 0; pz < GRID_DIM; pz++) {
        const wz = z0 - PAD + pz;
        if (Math.abs(wz + 8) > 2) continue;
        const baseOffset = px * GRID_STRIDE_X + pz * GRID_STRIDE_Z;
        vox[baseOffset + 12] = 8;
        for (let wy = 13; wy < WORLD_HEIGHT; wy++) {
          vox[baseOffset + wy] = 0;
        }
        if (wx === 0 && wz === -8) vox[baseOffset + 13] = 9;
        else if (Math.abs(wx) === 2 && Math.abs(wz + 8) === 2) vox[baseOffset + 13] = 8;
      }
    }
  }

  if (baseVoxelCache.size >= BASE_VOXEL_CACHE_LIMIT) {
    const oldestKey = baseVoxelCache.keys().next().value;
    if (oldestKey !== undefined) baseVoxelCache.delete(oldestKey);
  }
  baseVoxelCache.set(cacheKey, vox);
  return vox;
}

interface MeshBuffers {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

function createBuffers(): MeshBuffers {
  return { pos: [], norm: [], uv: [], col: [], idx: [] };
}

function pushQuadTinted(
  buf: MeshBuffers,
  verts: [number, number, number][],
  normal: [number, number, number],
  tileIndex: number,
  shades: [number, number, number, number],
  tint: [number, number, number] = [1, 1, 1],
  aoLevels?: [number, number, number, number],
) {
  const base = buf.pos.length / 3;
  for (let i = 0; i < 4; i++) {
    const [x, y, z] = verts[i];
    const s = shades[i];
    buf.pos.push(x, y, z);
    buf.norm.push(normal[0], normal[1], normal[2]);
    buf.col.push(s * tint[0], s * tint[1], s * tint[2]);
  }
  const [u0, v0, u1, v1] = tileUv(tileIndex);
  buf.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);

  // Flip quad diagonal to fix voxel AO interpolation anisotropy
  if (aoLevels && aoLevels[0] + aoLevels[2] < aoLevels[1] + aoLevels[3]) {
    buf.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  } else {
    buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function pushPlantBox(
  buf: MeshBuffers,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  tile: number,
  tint: [number, number, number],
) {
  const shades: [number, number, number, number] = [0.76, 0.76, 0.76, 0.76];
  pushQuadTinted(buf, [[minX, maxY, maxZ], [maxX, maxY, maxZ], [maxX, maxY, minZ], [minX, maxY, minZ]], [0, 1, 0], tile, [1, 1, 1, 1], tint);
  pushQuadTinted(buf, [[minX, minY, minZ], [maxX, minY, minZ], [maxX, minY, maxZ], [minX, minY, maxZ]], [0, -1, 0], tile, shades, tint);
  pushQuadTinted(buf, [[minX, minY, maxZ], [maxX, minY, maxZ], [maxX, maxY, maxZ], [minX, maxY, maxZ]], [0, 0, 1], tile, shades, tint);
  pushQuadTinted(buf, [[maxX, minY, minZ], [minX, minY, minZ], [minX, maxY, minZ], [maxX, maxY, minZ]], [0, 0, -1], tile, shades, tint);
  pushQuadTinted(buf, [[maxX, minY, maxZ], [maxX, minY, minZ], [maxX, maxY, minZ], [maxX, maxY, maxZ]], [1, 0, 0], tile, shades, tint);
  pushQuadTinted(buf, [[minX, minY, minZ], [minX, minY, maxZ], [minX, maxY, maxZ], [minX, maxY, minZ]], [-1, 0, 0], tile, shades, tint);
}

function pushCrossPlant(
  buf: MeshBuffers,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  tile: number,
  tint: [number, number, number],
  lean: number,
) {
  const low = 0.5 - width / 2;
  const high = 0.5 + width / 2;
  const topLow = 0.5 - width * 0.38 + lean;
  const topHigh = 0.5 + width * 0.38 + lean;
  const top = y + height;
  const shades: [number, number, number, number] = [0.74, 0.74, 1.05, 1.05];
  pushQuadTinted(
    buf,
    [
      [x + low, y, z + low],
      [x + high, y, z + high],
      [x + topHigh, top, z + topHigh],
      [x + topLow, top, z + topLow],
    ],
    [0.7, 0.25, -0.7],
    tile,
    shades,
    tint,
  );
  pushQuadTinted(
    buf,
    [
      [x + high, y, z + low],
      [x + low, y, z + high],
      [x + topLow, top, z + topHigh],
      [x + topHigh, top, z + topLow],
    ],
    [-0.7, 0.25, -0.7],
    tile,
    shades,
    tint,
  );
}

function pushBiomeDetail(
  opaque: MeshBuffers,
  cutout: MeshBuffers,
  style: BiomeDetailStyle,
  x: number,
  y: number,
  z: number,
  tint: [number, number, number],
  variation: number,
) {
  const lean = (variation - 0.5) * 0.18;
  switch (style) {
    case 'fern':
      for (let frond = 0; frond < 5; frond++) {
        const offset = (frond % 2) * 0.34;
        pushCrossPlant(cutout, x + offset, y + frond * 0.08, z + (frond % 3) * 0.18, 0.42, 0.58 + (frond % 2) * 0.16, TILE.LEAVES, tint, lean);
      }
      break;
    case 'shrub':
      for (let cluster = 0; cluster < 4; cluster++) {
        pushCrossPlant(cutout, x + (cluster % 2) * 0.32, y, z + Math.floor(cluster / 2) * 0.32, 0.58, 0.5 + variation * 0.34, TILE.LEAVES, tint, lean);
      }
      break;
    case 'lily':
      pushPlantBox(opaque, x + 0.12, y, z + 0.12, x + 0.88, y + 0.08, z + 0.88, TILE.LEAVES, tint);
      pushPlantBox(opaque, x + 0.42, y + 0.08, z + 0.42, x + 0.58, y + 0.2, z + 0.58, TILE.TALL_GRASS, tint);
      break;
    case 'coral': {
      const coralTint: [number, number, number] = variation < 0.5
        ? [1.22, 0.56, 0.68]
        : [0.62, 1.08, 1.18];
      pushPlantBox(opaque, x + 0.4, y, z + 0.4, x + 0.6, y + 0.72, z + 0.6, TILE.STONE, coralTint);
      pushPlantBox(opaque, x + 0.12, y + 0.34, z + 0.42, x + 0.88, y + 0.5, z + 0.58, TILE.STONE, coralTint);
      pushPlantBox(opaque, x + 0.42, y + 0.56, z + 0.12, x + 0.58, y + 0.72, z + 0.88, TILE.STONE, coralTint);
      break;
    }
    case 'mushroom':
      pushCrossPlant(cutout, x + 0.08, y, z + 0.08, 0.22, 0.48, TILE.TALL_GRASS, tint, 0);
      pushPlantBox(opaque, x + 0.02, y + 0.42, z + 0.02, x + 0.48, y + 0.58, z + 0.48, TILE.APRICORN_BLOSSOM, [1.12, 0.58, 1.18]);
      pushCrossPlant(cutout, x + 0.52, y, z + 0.5, 0.18, 0.36, TILE.TALL_GRASS, tint, 0);
      pushPlantBox(opaque, x + 0.48, y + 0.31, z + 0.46, x + 0.88, y + 0.45, z + 0.86, TILE.APRICORN_BLOSSOM, [1.12, 0.58, 1.18]);
      break;
    case 'boulder':
      pushPlantBox(opaque, x + 0.08, y, z + 0.14, x + 0.74, y + 0.48, z + 0.82, TILE.STONE, [0.78, 0.82, 0.84]);
      pushPlantBox(opaque, x + 0.36, y + 0.35, z + 0.24, x + 0.94, y + 0.72, z + 0.78, TILE.COBBLE, [0.92, 0.94, 0.96]);
      break;
    case 'crystal':
      pushPlantBox(opaque, x + 0.39, y, z + 0.39, x + 0.61, y + 0.94, z + 0.61, TILE.STONE, [0.58, 0.82, 1.28]);
      pushPlantBox(opaque, x + 0.12, y, z + 0.2, x + 0.34, y + 0.58 + variation * 0.22, z + 0.42, TILE.STONE, [0.8, 0.58, 1.24]);
      pushPlantBox(opaque, x + 0.68, y, z + 0.58, x + 0.88, y + 0.48 + variation * 0.2, z + 0.8, TILE.STONE, [0.5, 1.1, 1.2]);
      break;
    case 'deadwood':
      pushPlantBox(opaque, x + 0.12, y + 0.28, z + 0.42, x + 0.88, y + 0.42, z + 0.58, TILE.LOG_SIDE, [0.68, 0.48, 0.3]);
      pushPlantBox(opaque, x + 0.34, y, z + 0.44, x + 0.5, y + 0.72, z + 0.6, TILE.LOG_SIDE, [0.72, 0.5, 0.32]);
      break;
    case 'flowers':
      for (let flower = 0; flower < 3; flower++) {
        pushCrossPlant(cutout, x + flower * 0.22, y, z + (flower % 2) * 0.25, 0.42, 0.48 + variation * 0.34, TILE.APRICORN_BLOSSOM, [1.08, 0.84, 1.12], lean);
      }
      break;
    case 'reed':
      for (let stem = 0; stem < 4; stem++) {
        pushCrossPlant(cutout, x + (stem % 2) * 0.34, y, z + Math.floor(stem / 2) * 0.3, 0.18, 0.72 + variation * 0.42, TILE.TALL_GRASS, tint, lean);
      }
      break;
  }
}

function toGeometry(buf: MeshBuffers): THREE.BufferGeometry | null {
  if (buf.pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setIndex(buf.idx);
  geo.computeBoundingSphere();
  return geo;
}

export interface ChunkMeshResult {
  opaqueGeo: THREE.BufferGeometry | null;
  cutoutGeo: THREE.BufferGeometry | null;
  waterGeo: THREE.BufferGeometry | null;
}

export function buildChunkGeometry(
  cx: number,
  cz: number,
  overrides: Map<string, BlockId>,
  seed: number,
): ChunkMeshResult {
  const opaque = createBuffers();
  const cutout = createBuffers();
  const water = createBuffers();

  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;

  const baseVoxels = getCachedBaseVoxels(cx, cz, seed);
  let vox = baseVoxels;

  // Apply only overrides that fall inside this padded 18x48x18 chunk region
  if (overrides.size > 0) {
    let copied = false;
    const minX = x0 - PAD;
    const maxX = x0 + CHUNK_SIZE;
    const minZ = z0 - PAD;
    const maxZ = z0 + CHUNK_SIZE;
    for (const [key, block] of overrides.entries()) {
      const c1 = key.indexOf(',');
      const c2 = key.indexOf(',', c1 + 1);
      const ox = Number(key.slice(0, c1));
      if (ox < minX || ox > maxX) continue;
      const oz = Number(key.slice(c2 + 1));
      if (oz < minZ || oz > maxZ) continue;
      const oy = Number(key.slice(c1 + 1, c2));
      if (oy < 0 || oy >= WORLD_HEIGHT) continue;
      if (!copied) {
        vox = new Uint8Array(baseVoxels);
        copied = true;
      }
      vox[voxelIndex(ox - minX, oy, oz - minZ)] = block;
    }
  }

  const getLocal = (px: number, wy: number, pz: number): BlockId => {
    if (wy < 0 || wy >= WORLD_HEIGHT) return 0;
    return vox[voxelIndex(px, wy, pz)] as BlockId;
  };

  const isOcc = (px: number, wy: number, pz: number): boolean => isOpaqueForCulling(getLocal(px, wy, pz));

  for (let lx = 0; lx < CHUNK_SIZE; lx++) {
    const px = lx + PAD;
    const wx = x0 + lx;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const pz = lz + PAD;
      const wz = z0 + lz;
      const biome = getBiomeAt(wx, wz, seed);
      const family = getBiomeFamily(biome);
      const profile = getBiomeVisualProfile(family);
      const colBase = px * GRID_STRIDE_X + pz * GRID_STRIDE_Z;

      for (let wy = 1; wy < WORLD_HEIGHT; wy++) {
        const id = vox[colBase + wy] as BlockId;
        if (id === 0) continue;

        const jitter = blockMicroJitter(wx, wy, wz);

        // Family-specific ground plants share deterministic placement but use distinct forms.
        if (id === 10 || id === 11) {
          const plantHash = hash2D(wx, wz, seed + 731);
          const { style } = profile.plants;
          const isFlower = id === 11;
          const tint: [number, number, number] = isFlower
            ? [jitter, jitter, jitter]
            : [
              profile.foliageTint[0] * jitter * 0.42,
              profile.foliageTint[1] * jitter * 0.42,
              profile.foliageTint[2] * jitter * 0.42,
              ];

          if (style === 'cactus' || style === 'deadwood') {
            const tile = style === 'cactus' ? TILE.STONE : TILE.LOG_SIDE;
            const plantTint = style === 'cactus'
              ? [0.55 * jitter, 1.06 * jitter, 0.5 * jitter] as [number, number, number]
              : [0.68 * jitter, 0.49 * jitter, 0.29 * jitter] as [number, number, number];
            const stemHeight = isFlower ? 0.52 : 0.8 + plantHash * 0.45;
            const stemWidth = style === 'cactus' ? 0.27 : 0.12;
            pushPlantBox(
              opaque,
              wx + 0.5 - stemWidth / 2,
              wy,
              wz + 0.5 - stemWidth / 2,
              wx + 0.5 + stemWidth / 2,
              wy + stemHeight,
              wz + 0.5 + stemWidth / 2,
              tile,
              plantTint,
            );
            if (style === 'cactus' && !isFlower) {
              const armY = wy + 0.35 + plantHash * 0.2;
              pushPlantBox(opaque, wx + 0.2, armY, wz + 0.39, wx + 0.39, armY + 0.14, wz + 0.61, tile, plantTint);
              pushPlantBox(opaque, wx + 0.2, armY, wz + 0.39, wx + 0.34, armY + 0.42, wz + 0.61, tile, plantTint);
            } else if (style === 'deadwood' && !isFlower) {
              pushPlantBox(
                opaque,
                wx + 0.2,
                wy + 0.45,
                wz + 0.43,
                wx + 0.8,
                wy + 0.55,
                wz + 0.57,
                tile,
                plantTint,
              );
            }
            continue;
          }

          const plantHeight = isFlower
            ? 0.58 + plantHash * (style === 'mushroom' ? 0.28 : 0.55)
            : 0.34 + plantHash * (style === 'reed' ? 0.92 : 0.58);
          const plantTile = isFlower || style === 'mushroom'
            ? TILE.APRICORN_BLOSSOM
            : getBlockFaceTile(id, 'side');

          if (style === 'crystal') {
            const crystalTint = isFlower
              ? [0.8, 0.72, 1.2] as [number, number, number]
              : [0.55, 0.92, 1.25] as [number, number, number];
            pushPlantBox(
              opaque,
              wx + 0.35,
              wy,
              wz + 0.35,
              wx + 0.65,
              wy + plantHeight,
              wz + 0.65,
              TILE.STONE,
              crystalTint,
            );
          } else if (style === 'mushroom' && isFlower) {
            pushCrossPlant(cutout, wx, wy, wz, 0.18, plantHeight * 0.55, TILE.TALL_GRASS, tint, 0);
            pushCrossPlant(cutout, wx, wy + plantHeight * 0.48, wz, 0.72, plantHeight * 0.52, plantTile, tint, 0);
          } else if (style === 'reed') {
            const stemCount = isFlower ? 1 : 3;
            for (let stem = 0; stem < stemCount; stem++) {
              const stemX = stemCount === 1 ? 0 : (stem - 1) * 0.25;
              const stemHeight = plantHeight * (0.62 + plantHash * 0.38 + stem * 0.08);
              pushCrossPlant(
                cutout,
                wx + stemX,
                wy,
                wz + (stemCount === 1 ? 0 : (stem % 2) * 0.18),
                isFlower ? 0.5 : 0.2,
                stemHeight,
                plantTile,
                tint,
                (plantHash - 0.5) * 0.12,
              );
            }
          } else {
            pushCrossPlant(
              cutout,
              wx,
              wy,
              wz,
              style === 'flower' && !isFlower ? 0.58 : 0.74,
              plantHeight,
              plantTile,
              tint,
              (plantHash - 0.5) * 0.12,
            );
          }
          continue;
        }

        const targetBuf = id === 5 ? water : id === 7 ? cutout : opaque;
        const topY = id === 5 ? wy + 0.88 : wy + 1;
        const neutralTint: [number, number, number] = [jitter, jitter, jitter];
        const foliageTint: [number, number, number] = [
          profile.foliageTint[0] * jitter * 0.4,
          profile.foliageTint[1] * jitter * 0.4,
          profile.foliageTint[2] * jitter * 0.4,
        ];
        const surfaceTint: [number, number, number] = [
          profile.surfaceTint[0] * jitter * 0.24,
          profile.surfaceTint[1] * jitter * 0.24,
          profile.surfaceTint[2] * jitter * 0.24,
        ];
        const leafTint: [number, number, number] =
          id === 1 || id === 7
            ? foliageTint
            : neutralTint;
        const leafSideTint: [number, number, number] = id === 7 ? leafTint : neutralTint;

        const shouldDrawFace = (npx: number, ny: number, npz: number): boolean => {
          const nb = getLocal(npx, ny, npz);
          if (id === 5) return nb === 0;
          if (id === 7) return nb !== 7 && !isOpaqueForCulling(nb);
          return !isOpaqueForCulling(nb);
        };

        // +Y Top
        if (shouldDrawFace(px, wy + 1, pz)) {
          const ao: [number, number, number, number] =
            id === 5
              ? [1, 1, 1, 1]
              : [
                  computeVertexAo(isOcc(px - 1, wy + 1, pz), isOcc(px, wy + 1, pz + 1), isOcc(px - 1, wy + 1, pz + 1)),
                  computeVertexAo(isOcc(px + 1, wy + 1, pz), isOcc(px, wy + 1, pz + 1), isOcc(px + 1, wy + 1, pz + 1)),
                  computeVertexAo(isOcc(px + 1, wy + 1, pz), isOcc(px, wy + 1, pz - 1), isOcc(px + 1, wy + 1, pz - 1)),
                  computeVertexAo(isOcc(px - 1, wy + 1, pz), isOcc(px, wy + 1, pz - 1), isOcc(px - 1, wy + 1, pz - 1)),
                ];
          pushQuadTinted(
            targetBuf,
            [
              [wx, topY, wz + 1],
              [wx + 1, topY, wz + 1],
              [wx + 1, topY, wz],
              [wx, topY, wz],
            ],
            [0, 1, 0],
            getBlockFaceTile(id, 'top'),
            ao,
            id === 1 || id === 3 || id === 4 || id === 5 ? surfaceTint : neutralTint,
            ao,
          );
        }

        // -Y Bottom
        if (wy > 1 && shouldDrawFace(px, wy - 1, pz)) {
          pushQuadTinted(
            targetBuf,
            [
              [wx, wy, wz],
              [wx + 1, wy, wz],
              [wx + 1, wy, wz + 1],
              [wx, wy, wz + 1],
            ],
            [0, -1, 0],
            getBlockFaceTile(id, 'bottom'),
            [0.56, 0.56, 0.56, 0.56],
            leafSideTint,
          );
        }

        // +Z South
        if (shouldDrawFace(px, wy, pz + 1)) {
          const ao: [number, number, number, number] =
            id === 5
              ? [0.9, 0.9, 0.9, 0.9]
              : [
                  computeVertexAo(isOcc(px - 1, wy, pz + 1), isOcc(px, wy - 1, pz + 1), isOcc(px - 1, wy - 1, pz + 1)),
                  computeVertexAo(isOcc(px + 1, wy, pz + 1), isOcc(px, wy - 1, pz + 1), isOcc(px + 1, wy - 1, pz + 1)),
                  computeVertexAo(isOcc(px + 1, wy, pz + 1), isOcc(px, wy + 1, pz + 1), isOcc(px + 1, wy + 1, pz + 1)),
                  computeVertexAo(isOcc(px - 1, wy, pz + 1), isOcc(px, wy + 1, pz + 1), isOcc(px - 1, wy + 1, pz + 1)),
                ];
          pushQuadTinted(
            targetBuf,
            [
              [wx, wy, wz + 1],
              [wx + 1, wy, wz + 1],
              [wx + 1, topY, wz + 1],
              [wx, topY, wz + 1],
            ],
            [0, 0, 1],
            getBlockFaceTile(id, 'side'),
            [ao[0] * 0.92, ao[1] * 0.92, ao[2] * 0.92, ao[3] * 0.92],
            leafSideTint,
            ao,
          );
        }

        // -Z North
        if (shouldDrawFace(px, wy, pz - 1)) {
          const ao: [number, number, number, number] =
            id === 5
              ? [0.88, 0.88, 0.88, 0.88]
              : [
                  computeVertexAo(isOcc(px + 1, wy, pz - 1), isOcc(px, wy - 1, pz - 1), isOcc(px + 1, wy - 1, pz - 1)),
                  computeVertexAo(isOcc(px - 1, wy, pz - 1), isOcc(px, wy - 1, pz - 1), isOcc(px - 1, wy - 1, pz - 1)),
                  computeVertexAo(isOcc(px - 1, wy, pz - 1), isOcc(px, wy + 1, pz - 1), isOcc(px - 1, wy + 1, pz - 1)),
                  computeVertexAo(isOcc(px + 1, wy, pz - 1), isOcc(px, wy + 1, pz - 1), isOcc(px + 1, wy + 1, pz - 1)),
                ];
          pushQuadTinted(
            targetBuf,
            [
              [wx + 1, wy, wz],
              [wx, wy, wz],
              [wx, topY, wz],
              [wx + 1, topY, wz],
            ],
            [0, 0, -1],
            getBlockFaceTile(id, 'side'),
            [ao[0] * 0.84, ao[1] * 0.84, ao[2] * 0.84, ao[3] * 0.84],
            leafSideTint,
            ao,
          );
        }

        // +X East
        if (shouldDrawFace(px + 1, wy, pz)) {
          const ao: [number, number, number, number] =
            id === 5
              ? [0.84, 0.84, 0.84, 0.84]
              : [
                  computeVertexAo(isOcc(px + 1, wy, pz + 1), isOcc(px + 1, wy - 1, pz), isOcc(px + 1, wy - 1, pz + 1)),
                  computeVertexAo(isOcc(px + 1, wy, pz - 1), isOcc(px + 1, wy - 1, pz), isOcc(px + 1, wy - 1, pz - 1)),
                  computeVertexAo(isOcc(px + 1, wy, pz - 1), isOcc(px + 1, wy + 1, pz), isOcc(px + 1, wy + 1, pz - 1)),
                  computeVertexAo(isOcc(px + 1, wy, pz + 1), isOcc(px + 1, wy + 1, pz), isOcc(px + 1, wy + 1, pz + 1)),
                ];
          pushQuadTinted(
            targetBuf,
            [
              [wx + 1, wy, wz + 1],
              [wx + 1, wy, wz],
              [wx + 1, topY, wz],
              [wx + 1, topY, wz + 1],
            ],
            [1, 0, 0],
            getBlockFaceTile(id, 'side'),
            [ao[0] * 0.78, ao[1] * 0.78, ao[2] * 0.78, ao[3] * 0.78],
            leafSideTint,
            ao,
          );
        }

        // -X West
        if (shouldDrawFace(px - 1, wy, pz)) {
          const ao: [number, number, number, number] =
            id === 5
              ? [0.82, 0.82, 0.82, 0.82]
              : [
                  computeVertexAo(isOcc(px - 1, wy, pz - 1), isOcc(px - 1, wy - 1, pz), isOcc(px - 1, wy - 1, pz - 1)),
                  computeVertexAo(isOcc(px - 1, wy, pz + 1), isOcc(px - 1, wy - 1, pz), isOcc(px - 1, wy - 1, pz + 1)),
                  computeVertexAo(isOcc(px - 1, wy, pz + 1), isOcc(px - 1, wy + 1, pz), isOcc(px - 1, wy + 1, pz + 1)),
                  computeVertexAo(isOcc(px - 1, wy, pz - 1), isOcc(px - 1, wy + 1, pz), isOcc(px - 1, wy + 1, pz - 1)),
                ];
          pushQuadTinted(
            targetBuf,
            [
              [wx, wy, wz],
              [wx, wy, wz + 1],
              [wx, topY, wz + 1],
              [wx, topY, wz],
            ],
            [-1, 0, 0],
            getBlockFaceTile(id, 'side'),
            [ao[0] * 0.7, ao[1] * 0.7, ao[2] * 0.7, ao[3] * 0.7],
            leafSideTint,
            ao,
          );
        }
      }

      const detail = BIOME_DETAILS[family];
      const detailHash = hash2D(wx, wz, seed + 8707);
      if (detailHash < detail.density && Math.hypot(wx, wz) > 80) {
        const height = getTerrainHeight(wx, wz, seed);
        let detailY = height + 1;
        if (detail.style === 'lily') {
          if ((family !== 'river' && family !== 'swamp') || height > WATER_LEVEL) continue;
          detailY = WATER_LEVEL + 0.88;
        } else if (detail.style === 'coral') {
          if (family !== 'ocean' || height >= WATER_LEVEL - 1) continue;
        } else if (height <= WATER_LEVEL + 1 || height >= WORLD_HEIGHT - 2) {
          continue;
        }
        pushBiomeDetail(
          opaque,
          cutout,
          detail.style,
          wx,
          detailY,
          wz,
          [
            profile.foliageTint[0] * 0.72,
            profile.foliageTint[1] * 0.72,
            profile.foliageTint[2] * 0.72,
          ],
          detailHash,
        );
      }
    }
  }

  return {
    opaqueGeo: toGeometry(opaque),
    cutoutGeo: toGeometry(cutout),
    waterGeo: toGeometry(water),
  };
}
