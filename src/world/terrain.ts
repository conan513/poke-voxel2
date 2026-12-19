import type { BlockId } from '../game/types';
import { SPECIES_LIST } from '../data/speciesRegistry';
import {
  COBBLEMON_BIOMES,
  type BiomeFamily,
  type BiomeId,
} from '../data/cobblemonBiomes';
import { getBiomeVisualProfile } from './biomeVisuals';
import {
  BIOME_LANDMARKS,
  LANDMARK_CELL_SIZE,
  createBiomeLandmark,
  type BiomeLandmark,
  type BiomeStructureBlock,
} from './biomeStructures';

export const CHUNK_SIZE = 16;
export const WORLD_HEIGHT = 48;
export const WATER_LEVEL = 9;
export const WORLD_SEED = 42069;
export const BIOME_REGION_SIZE = 1024;
export const BIOME_VARIANT_SIZE = 512;
const STARTER_BIOME_RADIUS = 64;
const STARTER_FLAT_RADIUS = 20;
const STARTER_BLEND_RADIUS = 192;

export type { BiomeFamily, BiomeId } from '../data/cobblemonBiomes';

export const BIOME_FAMILY_LABELS_HU: Record<BiomeFamily, string> = {
  badlands: 'Fennsík',
  beach: 'Partvidék',
  cave: 'Barlang',
  desert: 'Sivatag',
  end: 'End',
  forest: 'Erdő',
  highlands: 'Hegyvidék',
  jungle: 'Dzsungel',
  magical: 'Mágikus vidék',
  meadow: 'Virágos rét',
  mushroom: 'Gombavidék',
  nether: 'Nether',
  ocean: 'Óceán',
  other: 'Különleges vidék',
  plains: 'Síkság',
  river: 'Folyópart',
  savanna: 'Szavanna',
  sky: 'Égi vidék',
  snowy: 'Havas vidék',
  space: 'Űrvidék',
  spooky: 'Kísértetjárta vidék',
  swamp: 'Mocsár',
  taiga: 'Tajga',
  volcanic: 'Vulkáni vidék',
};

const BIOMES_BY_FAMILY = new Map<BiomeFamily, BiomeId[]>();
const BIOME_FAMILY_BY_ID = new Map<string, BiomeFamily>();
for (const biome of COBBLEMON_BIOMES) {
  const entries = BIOMES_BY_FAMILY.get(biome.family) ?? [];
  entries.push(biome.id);
  BIOMES_BY_FAMILY.set(biome.family, entries);
  BIOME_FAMILY_BY_ID.set(biome.id, biome.family);
}

const BIOME_FAMILY_SEEDS: Record<BiomeFamily, number> = {
  badlands: 1103,
  beach: 1201,
  cave: 1301,
  desert: 1409,
  end: 1511,
  forest: 1601,
  highlands: 1709,
  jungle: 1801,
  magical: 1901,
  meadow: 2003,
  mushroom: 2111,
  nether: 2203,
  ocean: 2309,
  other: 2411,
  plains: 2503,
  river: 2609,
  savanna: 2711,
  sky: 2801,
  snowy: 2903,
  space: 3001,
  spooky: 3109,
  swamp: 3203,
  taiga: 3301,
  volcanic: 3407,
};

function getBiomeVariant(family: BiomeFamily, wx: number, wz: number, seed: number): BiomeId {
  const variants = BIOMES_BY_FAMILY.get(family);
  if (!variants || variants.length === 0) {
    throw new Error(`Biome catalog has no entries for the ${family} family.`);
  }
  const regionX = Math.floor(wx / BIOME_VARIANT_SIZE);
  const regionZ = Math.floor(wz / BIOME_VARIANT_SIZE);
  const variant = Math.floor(hash2D(regionX, regionZ, seed + BIOME_FAMILY_SEEDS[family]) * variants.length);
  return variants[variant];
}

export function getBiomeFamily(biome: BiomeId): BiomeFamily {
  const family = BIOME_FAMILY_BY_ID.get(biome);
  if (!family) throw new Error(`Biome ${biome} is missing from the Cobblemon biome catalog.`);
  return family;
}

export function getBiomeLabelHu(biome: BiomeId): string {
  const [namespace, biomePath] = biome.split(':');
  const displayName = (biomePath ?? biome).split('/').at(-1)?.replaceAll('_', ' ') ?? biome;
  const title = displayName.replace(/\b\w/g, (letter) => letter.toLocaleUpperCase('hu-HU'));
  const familyLabel = BIOME_FAMILY_LABELS_HU[getBiomeFamily(biome)];
  return namespace === 'minecraft' ? `${familyLabel} · ${title}` : `${familyLabel} · ${title} (${namespace})`;
}

export function hash2D(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const v00 = hash2D(ix, iz, seed);
  const v10 = hash2D(ix + 1, iz, seed);
  const v01 = hash2D(ix, iz + 1, seed);
  const v11 = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fz);
}

export function fbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

export function getBiomeAt(wx: number, wz: number, seed = WORLD_SEED): BiomeId {
  const distFromOrigin = Math.hypot(wx, wz);
  if (distFromOrigin <= STARTER_BIOME_RADIUS) return 'minecraft:plains';

  const temp = fbm2D(wx * 0.00065, wz * 0.00065, seed + 500, 2);
  const moist = fbm2D(wx * 0.00072, wz * 0.00072, seed + 900, 2);
  const elev = fbm2D(wx * 0.0008, wz * 0.0008, seed + 1300, 2);
  const regionX = Math.floor(wx / BIOME_REGION_SIZE);
  const regionZ = Math.floor(wz / BIOME_REGION_SIZE);
  const specialRoll = hash2D(regionX, regionZ, seed + 1700);

  if (specialRoll < 0.035) {
    const specialFamilies: BiomeFamily[] = ['cave', 'nether', 'end', 'space', 'sky', 'magical', 'spooky', 'other'];
    const availableFamilies = specialFamilies.filter((family) => (BIOMES_BY_FAMILY.get(family)?.length ?? 0) > 0);
    const index = Math.floor(hash2D(regionX, regionZ, seed + 1801) * availableFamilies.length);
    return getBiomeVariant(availableFamilies[index], wx, wz, seed);
  }

  const familyRoll = hash2D(regionX, regionZ, seed + 1901);
  let family: BiomeFamily;
  if (elev < 0.24) family = 'ocean';
  else if (elev < 0.32) family = familyRoll < 0.68 ? 'beach' : 'river';
  else if (elev > 0.76) family = familyRoll < 0.18 ? 'volcanic' : 'highlands';
  else if (temp < 0.24) family = moist > 0.52 ? 'taiga' : 'snowy';
  else if (temp > 0.72 && moist < 0.36) family = familyRoll < 0.36 ? 'badlands' : 'desert';
  else if (temp > 0.72 && moist > 0.68) family = familyRoll < 0.28 ? 'swamp' : 'jungle';
  else if (temp > 0.72) family = 'savanna';
  else if (moist > 0.78) family = familyRoll < 0.16 ? 'mushroom' : 'swamp';
  else if (moist > 0.58) family = familyRoll < 0.18 ? 'taiga' : 'forest';
  else if (temp > 0.58) family = familyRoll < 0.18 ? 'savanna' : 'meadow';
  else family = familyRoll < 0.18 ? 'meadow' : 'plains';

  return getBiomeVariant(family, wx, wz, seed);
}

export function getTerrainHeight(wx: number, wz: number, seed = WORLD_SEED): number {
  const distFromOrigin = Math.hypot(wx, wz);
  const family = getBiomeFamily(getBiomeAt(wx, wz, seed));
  const profile = getBiomeVisualProfile(family);
  const { terrain } = profile;
  const baseNoise = fbm2D(wx * terrain.frequency, wz * terrain.frequency, seed + 313, 4);
  const detail = fbm2D(wx * terrain.frequency * 3.4, wz * terrain.frequency * 3.4, seed + 617, 3);

  let rawHeight =
    terrain.base +
    baseNoise * terrain.amplitude +
    (detail - 0.5) * terrain.detail +
    Math.max(0, baseNoise - 0.62) * terrain.ridge;
  if (family === 'ocean') rawHeight = 3 + baseNoise * 3;
  else if (family === 'river') rawHeight = 5 + baseNoise * 2;
  else if (family === 'beach') rawHeight = Math.min(rawHeight, WATER_LEVEL + 2);
  else if (family === 'badlands') rawHeight = Math.floor(rawHeight / 3) * 3 + (detail - 0.5) * 0.6;

  if (distFromOrigin < STARTER_BLEND_RADIUS) {
    const blend = Math.max(
      0,
      Math.min(1, (distFromOrigin - STARTER_FLAT_RADIUS) / (STARTER_BLEND_RADIUS - STARTER_FLAT_RADIUS)),
    );
    const smoothBlend = smoothstep(blend);
    rawHeight = lerp(12, rawHeight, smoothBlend);
  }

  return Math.max(3, Math.min(WORLD_HEIGHT - 8, Math.round(rawHeight)));
}

export function blockKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function isTreeRootAt(wx: number, wz: number, seed = WORLD_SEED): boolean {
  if (Math.hypot(wx, wz) < STARTER_FLAT_RADIUS + 4) return false;
  const family = getBiomeFamily(getBiomeAt(wx, wz, seed));
  const profile = getBiomeVisualProfile(family);
  if (profile.tree.density <= 0) return false;
  // Grid jitter check so trees never spawn right next to each other
  const gx = Math.floor(wx / 4);
  const gz = Math.floor(wz / 4);
  const tx = gx * 4 + Math.floor(hash2D(gx, gz, seed + 77) * 3);
  const tz = gz * 4 + Math.floor(hash2D(gx, gz, seed + 88) * 3);
  if (wx !== tx || wz !== tz) return false;
  const h = getTerrainHeight(wx, wz, seed);
  if (h <= WATER_LEVEL + 1 && family !== 'swamp') return false;
  return hash2D(wx, wz, seed + 99) < profile.tree.density;
}

export function getTreeHeight(wx: number, wz: number, seed = WORLD_SEED): number {
  const family = getBiomeFamily(getBiomeAt(wx, wz, seed));
  const baseHeight = getBiomeVisualProfile(family).tree.height;
  return baseHeight + Math.floor(hash2D(wx, wz, seed + 341) * 3);
}

export function getTreeCanopyRadius(
  style: ReturnType<typeof getBiomeVisualProfile>['tree']['style'],
  layer: number,
): number {
  switch (style) {
    case 'conifer':
      return layer === 2 ? 1 : layer === 0 || layer === 1 ? 1 : 2;
    case 'willow':
      return layer <= 0 ? 2 : 1;
    case 'umbrella':
      return layer === -1 || layer === 2 ? 1 : 2;
    case 'deadwood':
      return layer <= 0 ? 1 : 2;
    case 'acacia':
      return layer === 2 ? 1 : 2;
    case 'broadleaf':
      return layer === -1 || layer === 2 ? 1 : 2;
  }
}

export function getSurfaceDecoration(wx: number, wz: number, h: number, seed = WORLD_SEED): BlockId {
  if (h <= WATER_LEVEL + 1 || h >= 21 || Math.hypot(wx, wz) <= 6) return 0;
  const family = getBiomeFamily(getBiomeAt(wx, wz, seed));
  const { grass, flowers } = getBiomeVisualProfile(family).plants;
  const roll = hash2D(wx, wz, seed + 444);
  if (roll < flowers) return 11;
  if (roll < flowers + grass) return 10;
  return 0;
}

const LANDMARK_CACHE_LIMIT = 2048;
const landmarkCache = new Map<string, BiomeLandmark | null>();

function getBiomeLandmarkForCell(cellX: number, cellZ: number, seed: number): BiomeLandmark | null {
  const key = `${seed}:${cellX},${cellZ}`;
  if (landmarkCache.has(key)) {
    const cached = landmarkCache.get(key) ?? null;
    landmarkCache.delete(key);
    landmarkCache.set(key, cached);
    return cached;
  }

  const offsetRange = LANDMARK_CELL_SIZE - 24;
  const x = cellX * LANDMARK_CELL_SIZE + 12 + Math.floor(hash2D(cellX, cellZ, seed + 5101) * offsetRange);
  const z = cellZ * LANDMARK_CELL_SIZE + 12 + Math.floor(hash2D(cellZ, cellX, seed + 5209) * offsetRange);
  let landmark: BiomeLandmark | null = null;
  if (Math.hypot(x, z) >= 160) {
    const family = getBiomeFamily(getBiomeAt(x, z, seed));
    const profile = BIOME_LANDMARKS[family];
    if (hash2D(cellX, cellZ, seed + 5303) < profile.density) {
      const height = getTerrainHeight(x, z, seed);
      const locationFits = profile.style === 'reef'
        ? height < WATER_LEVEL - 1
        : profile.style === 'pier'
          ? height >= WATER_LEVEL - 3 && height <= WATER_LEVEL + 3
          : height > WATER_LEVEL + 1;
      if (locationFits) {
        let minHeight = height;
        let maxHeight = height;
        for (let dx = -4; dx <= 4; dx += 4) {
          for (let dz = -4; dz <= 4; dz += 4) {
            const sample = getTerrainHeight(x + dx, z + dz, seed);
            minHeight = Math.min(minHeight, sample);
            maxHeight = Math.max(maxHeight, sample);
          }
        }
        const allowedVariation = family === 'highlands' || family === 'volcanic' ? 8 : 5;
        if (maxHeight - minHeight <= allowedVariation) {
          const baseY = profile.style === 'pier' ? Math.max(height + 1, WATER_LEVEL + 1) : height + 1;
          landmark = createBiomeLandmark(x, z, baseY, family);
        }
      }
    }
  }

  if (landmarkCache.size >= LANDMARK_CACHE_LIMIT) {
    const oldestKey = landmarkCache.keys().next().value;
    if (oldestKey !== undefined) landmarkCache.delete(oldestKey);
  }
  landmarkCache.set(key, landmark);
  return landmark;
}

export function getBiomeLandmarksInBounds(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  seed = WORLD_SEED,
): BiomeLandmark[] {
  const margin = 6;
  const minCellX = Math.floor((minX - margin) / LANDMARK_CELL_SIZE);
  const maxCellX = Math.floor((maxX + margin) / LANDMARK_CELL_SIZE);
  const minCellZ = Math.floor((minZ - margin) / LANDMARK_CELL_SIZE);
  const maxCellZ = Math.floor((maxZ + margin) / LANDMARK_CELL_SIZE);
  const landmarks: BiomeLandmark[] = [];

  for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
      const landmark = getBiomeLandmarkForCell(cellX, cellZ, seed);
      if (
        landmark &&
        landmark.x >= minX - margin &&
        landmark.x <= maxX + margin &&
        landmark.z >= minZ - margin &&
        landmark.z <= maxZ + margin
      ) {
        landmarks.push(landmark);
      }
    }
  }
  return landmarks;
}

export function getBiomeStructureBlocksInBounds(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  seed = WORLD_SEED,
): BiomeStructureBlock[] {
  const blocks: BiomeStructureBlock[] = [];
  for (const landmark of getBiomeLandmarksInBounds(minX, maxX, minZ, maxZ, seed)) {
    for (const block of landmark.blocks) {
      if (block.x >= minX && block.x <= maxX && block.z >= minZ && block.z <= maxZ) {
        blocks.push(block);
      }
    }
  }
  return blocks;
}

export function getBiomeStructureBlockAt(
  wx: number,
  wy: number,
  wz: number,
  seed = WORLD_SEED,
): BlockId | null {
  const cellX = Math.floor(wx / LANDMARK_CELL_SIZE);
  const cellZ = Math.floor(wz / LANDMARK_CELL_SIZE);
  const landmark = getBiomeLandmarkForCell(cellX, cellZ, seed);
  if (!landmark) return null;
  for (const block of landmark.blocks) {
    if (block.x === wx && block.y === wy && block.z === wz) return block.block;
  }
  return null;
}

export function getBaseBlockAt(wx: number, wy: number, wz: number, seed = WORLD_SEED): BlockId {
  if (wy < 0 || wy >= WORLD_HEIGHT) return 0;
  if (wy === 0) return 3; // bedrock-level stone

  // Starter Healing Altar Shrine at (0, 13..14, -8) with cobblestone platform
  if (Math.abs(wx) <= 2 && Math.abs(wz + 8) <= 2) {
    if (wy === 12) return 8; // cobblestone base
    if (wx === 0 && wz === -8 && wy === 13) return 9; // Healing Altar block
    if (Math.abs(wx) === 2 && Math.abs(wz + 8) === 2 && wy === 13) return 8; // corner pillars
    if (wy > 12) return 0;
  }

  const structureBlock = getBiomeStructureBlockAt(wx, wy, wz, seed);
  if (structureBlock !== null && wy > getTerrainHeight(wx, wz, seed)) return structureBlock;

  const h = getTerrainHeight(wx, wz, seed);
  const family = getBiomeFamily(getBiomeAt(wx, wz, seed));

  if (wy < h) {
    if (wy < h - 3 || family === 'highlands' || family === 'badlands' || family === 'volcanic') return 3; // stone
    if (h <= WATER_LEVEL + 1 || family === 'beach' || family === 'desert') return 4; // sand
    return 2; // dirt
  }

  if (wy === h) {
    if (h < WATER_LEVEL) return 4; // underwater sand
    if (h <= WATER_LEVEL + 1 || family === 'beach' || family === 'desert') return 4; // beach sand
    if (h >= 21) return 3; // stone peak
    return 1; // grass
  }

  if (wy <= WATER_LEVEL) {
    return 5; // water
  }

  // Trees (check neighboring columns in 2-block radius)
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const tx = wx + dx;
      const tz = wz + dz;
      if (isTreeRootAt(tx, tz, seed)) {
        const th = getTerrainHeight(tx, tz, seed);
        const height = getTreeHeight(tx, tz, seed);
        const treeProfile = getBiomeVisualProfile(getBiomeFamily(getBiomeAt(tx, tz, seed))).tree;
        if (dx === 0 && dz === 0 && wy >= th + 1 && wy <= th + height) {
          return 6; // oak log
        }
        const layer = wy - (th + height);
        if (layer >= -1 && layer <= 2) {
          const rad = getTreeCanopyRadius(treeProfile.style, layer);
          if (Math.abs(dx) <= rad && Math.abs(dz) <= rad && !(Math.abs(dx) === rad && Math.abs(dz) === rad && layer >= 1)) {
            if (!(dx === 0 && dz === 0 && wy <= th + height)) {
              return 7; // oak leaves
            }
          }
        }
      }
    }
  }

  if (wy === h + 1) return getSurfaceDecoration(wx, wz, h, seed);

  return 0;
}

export function getBlockAt(
  wx: number,
  wy: number,
  wz: number,
  overrides: Map<string, BlockId>,
  seed = WORLD_SEED,
): BlockId {
  const key = blockKey(wx, wy, wz);
  const ov = overrides.get(key);
  if (ov !== undefined) return ov;
  return getBaseBlockAt(wx, wy, wz, seed);
}

export function isSolidBlock(id: BlockId): boolean {
  return id !== 0 && id !== 5 && id !== 10 && id !== 11;
}

export function getSpawnPoint(seed = WORLD_SEED): { x: number; y: number; z: number } {
  const x = 0;
  const z = 2;
  const h = getTerrainHeight(x, z, seed);
  return { x: x + 0.5, y: h + 1.01, z: z + 0.5 };
}

export function getWildPoolForBiome(biome: BiomeId): Array<{ slug: string; minLv: number; maxLv: number; weight: number }> {
  const family = getBiomeFamily(biome);
  const levelRanges: Record<BiomeFamily, { minLv: number; maxLv: number }> = {
    badlands: { minLv: 7, maxLv: 22 },
    beach: { minLv: 3, maxLv: 15 },
    cave: { minLv: 7, maxLv: 22 },
    desert: { minLv: 4, maxLv: 18 },
    end: { minLv: 12, maxLv: 28 },
    forest: { minLv: 3, maxLv: 15 },
    highlands: { minLv: 7, maxLv: 22 },
    jungle: { minLv: 4, maxLv: 18 },
    magical: { minLv: 4, maxLv: 18 },
    meadow: { minLv: 4, maxLv: 18 },
    mushroom: { minLv: 4, maxLv: 18 },
    nether: { minLv: 10, maxLv: 26 },
    ocean: { minLv: 4, maxLv: 18 },
    other: { minLv: 4, maxLv: 18 },
    plains: { minLv: 2, maxLv: 12 },
    river: { minLv: 3, maxLv: 15 },
    savanna: { minLv: 4, maxLv: 18 },
    sky: { minLv: 8, maxLv: 24 },
    snowy: { minLv: 5, maxLv: 20 },
    space: { minLv: 12, maxLv: 28 },
    spooky: { minLv: 6, maxLv: 22 },
    swamp: { minLv: 4, maxLv: 18 },
    taiga: { minLv: 4, maxLv: 18 },
    volcanic: { minLv: 8, maxLv: 24 },
  };
  const fallbackFamilies: Record<string, BiomeFamily[]> = {
    normal: ['plains', 'taiga', 'savanna'],
    flying: ['plains', 'meadow', 'sky', 'savanna'],
    fighting: ['plains', 'highlands', 'savanna'],
    steel: ['highlands', 'cave', 'nether'],
    grass: ['forest', 'meadow', 'jungle', 'swamp', 'taiga', 'mushroom'],
    bug: ['forest', 'meadow', 'jungle', 'taiga', 'mushroom'],
    poison: ['forest', 'highlands', 'swamp', 'mushroom'],
    dark: ['forest', 'highlands', 'spooky', 'nether', 'taiga'],
    water: ['beach', 'ocean', 'river', 'swamp'],
    ice: ['beach', 'highlands', 'snowy', 'ocean', 'taiga'],
    fire: ['highlands', 'volcanic', 'desert', 'nether', 'savanna'],
    rock: ['highlands', 'badlands', 'cave', 'savanna'],
    ground: ['highlands', 'plains', 'desert', 'badlands', 'savanna'],
    dragon: ['highlands', 'jungle', 'volcanic'],
    fairy: ['meadow', 'magical', 'mushroom'],
    electric: ['meadow', 'plains', 'space', 'savanna'],
    psychic: ['meadow', 'plains', 'magical', 'space', 'mushroom'],
    ghost: ['meadow', 'forest', 'spooky', 'end', 'mushroom'],
  };
  const habitatFamily = family === 'other' ? 'plains' : family;
  const range = levelRanges[family];

  return SPECIES_LIST.flatMap((species) => {
    const types = [species.primaryType, species.secondaryType].filter(
      (type): type is string => Boolean(type),
    );
    const habitats = new Set(types.flatMap((type) => fallbackFamilies[type] ?? []));
    if (habitats.size === 0) habitats.add('plains');
    if (!habitats.has(habitatFamily)) return [];

    const rare = species.catchRate <= 3 ||
      species.labels.some((label) => /legendary|mythical|ultra_beast/i.test(label));
    return [{
      slug: species.slug,
      minLv: range.minLv,
      maxLv: range.maxLv,
      weight: rare ? 0.08 : 1,
    }];
  });
}
