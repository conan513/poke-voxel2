import type { BlockId } from '../game/types';
import type { BiomeFamily } from '../data/cobblemonBiomes';

export const LANDMARK_CELL_SIZE = 160;

export type BiomeLandmarkStyle =
  | 'ruins'
  | 'temple'
  | 'watchtower'
  | 'cottage'
  | 'treehouse'
  | 'stoneCircle'
  | 'mushroomHouse'
  | 'basaltSpire'
  | 'pier'
  | 'reef'
  | 'graveyard'
  | 'obelisk';

export interface BiomeLandmarkProfile {
  style: BiomeLandmarkStyle;
  density: number;
}

export interface BiomeStructureBlock {
  x: number;
  y: number;
  z: number;
  block: BlockId;
}

export interface BiomeLandmark {
  x: number;
  z: number;
  baseY: number;
  family: BiomeFamily;
  style: BiomeLandmarkStyle;
  blocks: BiomeStructureBlock[];
}

export const BIOME_LANDMARKS: Record<BiomeFamily, BiomeLandmarkProfile> = {
  badlands: { style: 'ruins', density: 0.48 },
  beach: { style: 'pier', density: 0.38 },
  cave: { style: 'obelisk', density: 0.3 },
  desert: { style: 'temple', density: 0.42 },
  end: { style: 'obelisk', density: 0.38 },
  forest: { style: 'treehouse', density: 0.34 },
  highlands: { style: 'watchtower', density: 0.42 },
  jungle: { style: 'treehouse', density: 0.4 },
  magical: { style: 'stoneCircle', density: 0.44 },
  meadow: { style: 'stoneCircle', density: 0.3 },
  mushroom: { style: 'mushroomHouse', density: 0.38 },
  nether: { style: 'basaltSpire', density: 0.4 },
  ocean: { style: 'reef', density: 0.62 },
  other: { style: 'ruins', density: 0.3 },
  plains: { style: 'cottage', density: 0.28 },
  river: { style: 'pier', density: 0.42 },
  savanna: { style: 'stoneCircle', density: 0.3 },
  sky: { style: 'temple', density: 0.38 },
  snowy: { style: 'watchtower', density: 0.34 },
  space: { style: 'obelisk', density: 0.4 },
  spooky: { style: 'graveyard', density: 0.38 },
  swamp: { style: 'cottage', density: 0.34 },
  taiga: { style: 'cottage', density: 0.36 },
  volcanic: { style: 'basaltSpire', density: 0.44 },
};

export function createBiomeLandmark(
  x: number,
  z: number,
  baseY: number,
  family: BiomeFamily,
): BiomeLandmark {
  const style = BIOME_LANDMARKS[family].style;
  const blocks: BiomeStructureBlock[] = [];
  const add = (dx: number, dy: number, dz: number, block: BlockId) => {
    blocks.push({ x: x + dx, y: baseY + dy, z: z + dz, block });
  };
  const floor = (radius: number, block: BlockId) => {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) add(dx, 0, dz, block);
    }
  };

  switch (style) {
    case 'cottage': {
      floor(3, 8);
      for (let level = 1; level <= 3; level++) {
        for (let offset = -3; offset <= 3; offset++) {
          for (const edge of [-3, 3]) {
            if (edge === 3 && offset === 0 && level <= 2) continue;
            if (level === 2 && Math.abs(offset) === 1 && edge === -3) continue;
            add(offset, level, edge, Math.abs(offset) === 3 ? 6 : 8);
            add(edge, level, offset, Math.abs(offset) === 3 ? 6 : 8);
          }
        }
      }
      for (let layer = 0; layer < 3; layer++) {
        const radius = 3 - layer;
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            add(dx, 4 + layer, dz, 7);
          }
        }
      }
      for (let y = 4; y <= 6; y++) add(2, y, -2, 8);
      break;
    }
    case 'watchtower': {
      floor(2, 8);
      for (const dx of [-2, 2]) {
        for (const dz of [-2, 2]) {
          for (let y = 1; y <= 7; y++) add(dx, y, dz, y % 3 === 0 ? 8 : 6);
        }
      }
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) add(dx, 7, dz, 8);
      }
      floor(2, 8);
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) add(dx, 8, dz, 7);
      }
      break;
    }
    case 'ruins': {
      for (let dx = -4; dx <= 4; dx++) {
        for (let dz = -4; dz <= 4; dz++) {
          if (Math.abs(dx) === 4 || Math.abs(dz) === 4 || (dx + dz) % 3 !== 0) {
            add(dx, 0, dz, (dx * dz) % 4 === 0 ? 8 : 3);
          }
        }
      }
      for (const [dx, dz, height] of [
        [-4, -4, 4], [4, -4, 2], [-4, 4, 3], [4, 4, 5],
        [0, -4, 2], [4, 0, 3], [-2, 4, 2],
      ]) {
        for (let y = 1; y <= height; y++) add(dx, y, dz, 8);
      }
      add(0, 1, 0, 9);
      break;
    }
    case 'temple': {
      floor(4, 4);
      for (const dx of [-3, 3]) {
        for (const dz of [-3, 3]) {
          for (let y = 1; y <= 5; y++) add(dx, y, dz, y === 5 ? 4 : 3);
        }
      }
      for (let dx = -4; dx <= 4; dx++) {
        add(dx, 6, -4, 4);
        add(dx, 6, 4, 4);
      }
      for (let dz = -3; dz <= 3; dz++) {
        add(-4, 6, dz, 4);
        add(4, 6, dz, 4);
      }
      add(0, 1, 0, 9);
      break;
    }
    case 'treehouse': {
      for (const dx of [-3, 3]) {
        for (const dz of [-3, 3]) {
          for (let y = 0; y <= 5; y++) add(dx, y, dz, 6);
        }
      }
      for (let dx = -3; dx <= 3; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          add(dx, 4, dz, 6);
          if (Math.abs(dx) === 3 || Math.abs(dz) === 3) add(dx, 5, dz, 8);
          if (Math.abs(dx) <= 2 && Math.abs(dz) <= 2) add(dx, 7, dz, 7);
        }
      }
      add(0, 5, 0, 9);
      break;
    }
    case 'stoneCircle': {
      for (let dx = -4; dx <= 4; dx++) {
        for (let dz = -4; dz <= 4; dz++) {
          if (Math.round(Math.hypot(dx, dz)) === 3) add(dx, 0, dz, 8);
        }
      }
      for (const [dx, dz, height] of [[0, -3, 3], [3, 0, 2], [0, 3, 3], [-3, 0, 2]]) {
        for (let y = 1; y <= height; y++) add(dx, y, dz, 3);
      }
      add(0, 1, 0, 9);
      break;
    }
    case 'mushroomHouse': {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (let y = 0; y <= 5; y++) {
            if (!(dz === 1 && dx === 0 && y <= 2)) add(dx, y, dz, 6);
          }
        }
      }
      for (let dx = -4; dx <= 4; dx++) {
        for (let dz = -4; dz <= 4; dz++) {
          if (Math.abs(dx) + Math.abs(dz) <= 6) {
            add(dx, 5, dz, 7);
            if (Math.abs(dx) + Math.abs(dz) <= 4) add(dx, 6, dz, 7);
          }
        }
      }
      break;
    }
    case 'basaltSpire': {
      for (let y = 0; y <= 8; y++) {
        const radius = y < 2 ? 3 : y < 5 ? 2 : y < 7 ? 1 : 0;
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (y < 2 || Math.abs(dx) === radius || Math.abs(dz) === radius || (dx === 0 && dz === 0)) {
              add(dx, y, dz, y === 8 ? 9 : 3);
            }
          }
        }
      }
      break;
    }
    case 'pier': {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -4; dz <= 4; dz++) {
          add(dx, 1, dz, 6);
          if (Math.abs(dx) === 1 && Math.abs(dz) % 2 === 0) {
            add(dx, 0, dz, 6);
            add(dx, -1, dz, 6);
          }
        }
      }
      for (let dz = -4; dz <= 4; dz += 4) {
        add(-2, 2, dz, 6);
        add(2, 2, dz, 6);
      }
      break;
    }
    case 'reef': {
      for (const [dx, dz, height] of [
        [-3, -2, 3], [-1, 2, 5], [2, -2, 4], [3, 2, 2], [0, 0, 3],
      ]) {
        for (let y = 0; y < height; y++) {
          const block: BlockId = y % 2 === 0 ? 3 : 7;
          add(dx, y, dz, block);
          if (y > 1 && (dx + dz) % 2 === 0) add(dx + 1, y - 1, dz, 7);
        }
      }
      for (let dx = -4; dx <= 4; dx += 2) {
        for (let dz = -4; dz <= 4; dz += 2) {
          if (Math.abs(dx) + Math.abs(dz) > 5) add(dx, 0, dz, 4);
        }
      }
      break;
    }
    case 'graveyard': {
      floor(4, 3);
      for (const [dx, dz] of [[-3, -3], [0, -3], [3, -3], [-3, 0], [3, 0], [-3, 3], [0, 3], [3, 3]]) {
        add(dx, 1, dz, 8);
        add(dx, 2, dz, 8);
        add(dx, 3, dz, 3);
      }
      add(0, 1, 0, 9);
      break;
    }
    case 'obelisk': {
      for (let y = 0; y <= 8; y++) {
        const radius = y < 2 ? 2 : y < 5 ? 1 : 0;
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) add(dx, y, dz, y === 8 ? 9 : 3);
        }
      }
      break;
    }
  }

  return { x, z, baseY, family, style, blocks };
}
