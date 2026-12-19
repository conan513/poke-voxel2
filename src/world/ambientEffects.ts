import type { SeasonId } from '../game/types';
import {
  WORLD_SEED,
  WATER_LEVEL,
  getBiomeFamily,
  getBiomeAt,
  getTerrainHeight,
  hash2D,
  isTreeRootAt,
  getTreeHeight,
} from './terrain';
import type { BiomeFamily } from '../data/cobblemonBiomes';
import { getBiomeVisualProfile } from './biomeVisuals';

export interface FireflyPoint {
  x: number;
  y: number;
  z: number;
  phase: number;
  scale: number;
}

export interface FallingLeafPoint {
  x: number;
  y: number;
  z: number;
  groundY: number;
  treeRootX: number;
  treeRootZ: number;
  phase: number;
  speed: number;
}

export interface BeachDustPoint {
  x: number;
  y: number;
  z: number;
  phase: number;
  scale: number;
}

export interface BiomeParticlePoint {
  x: number;
  y: number;
  z: number;
  phase: number;
  scale: number;
  speed: number;
  lift: number;
  drift: number;
  color: number;
  family: BiomeFamily;
  style: ReturnType<typeof getBiomeVisualProfile>['particles']['style'];
}

export interface AmbientEffectPoints {
  fireflies: FireflyPoint[];
  leaves: FallingLeafPoint[];
  beachDust: BeachDustPoint[];
  biomeParticles: BiomeParticlePoint[];
}

const CELL_SIZE = 4;
const CELL_RADIUS = 9;
let cachedKey = '';
let cachedPoints: AmbientEffectPoints | null = null;

export function getAmbientEffectPoints(
  centerX: number,
  centerZ: number,
  season: SeasonId,
  seed = WORLD_SEED,
): AmbientEffectPoints {
  const centerCellX = Math.floor(centerX / CELL_SIZE);
  const centerCellZ = Math.floor(centerZ / CELL_SIZE);
  const cacheKey = `${seed}:${centerCellX}:${centerCellZ}:${season}`;
  if (cacheKey === cachedKey && cachedPoints) return cachedPoints;

  const fireflies: FireflyPoint[] = [];
  const leaves: FallingLeafPoint[] = [];
  const beachDust: BeachDustPoint[] = [];
  const biomeParticles: BiomeParticlePoint[] = [];

  for (let gx = centerCellX - CELL_RADIUS; gx <= centerCellX + CELL_RADIUS; gx++) {
    for (let gz = centerCellZ - CELL_RADIUS; gz <= centerCellZ + CELL_RADIUS; gz++) {
      const xRoll = hash2D(gx, gz, seed + 451);
      const zRoll = hash2D(gx, gz, seed + 452);
      const x = gx * CELL_SIZE + 0.25 + xRoll * (CELL_SIZE - 0.5);
      const z = gz * CELL_SIZE + 0.25 + zRoll * (CELL_SIZE - 0.5);
      const wx = Math.floor(x);
      const wz = Math.floor(z);
      const biome = getBiomeAt(wx, wz, seed);
      const family = getBiomeFamily(biome);
      const profile = getBiomeVisualProfile(family);
      const groundY = getTerrainHeight(wx, wz, seed);

      if (family === 'meadow' && hash2D(gx, gz, seed + 453) < 0.68) {
        fireflies.push({
          x,
          y: groundY + 0.35 + hash2D(gx, gz, seed + 454) * 1.6,
          z,
          phase: hash2D(gx, gz, seed + 455) * Math.PI * 2,
          scale: 0.75 + hash2D(gx, gz, seed + 456) * 0.55,
        });
      }

      if (hash2D(gx, gz, seed + 463) < profile.particles.density) {
        const particleGround = family === 'ocean' ? WATER_LEVEL + 0.1 : groundY;
        biomeParticles.push({
          x,
          y: particleGround + 0.3 + hash2D(gx, gz, seed + 464) * profile.particles.lift,
          z,
          phase: hash2D(gx, gz, seed + 465) * Math.PI * 2,
          scale: profile.particles.scale * (0.72 + hash2D(gx, gz, seed + 466) * 0.62),
          speed: profile.particles.speed * (0.72 + hash2D(gx, gz, seed + 467) * 0.56),
          lift: profile.particles.lift,
          drift: profile.particles.drift,
          color: profile.particles.color,
          family,
          style: profile.particles.style,
        });
      }

      if (family === 'beach' && groundY >= WATER_LEVEL - 1 && hash2D(gx, gz, seed + 457) < 0.42) {
        for (let puff = 0; puff < 2; puff++) {
          const dustX = gx * CELL_SIZE + 0.5 + hash2D(gx, gz + puff * 17, seed + 458) * (CELL_SIZE - 1);
          const dustZ = gz * CELL_SIZE + 0.5 + hash2D(gx + puff * 19, gz, seed + 459) * (CELL_SIZE - 1);
          const dustWx = Math.floor(dustX);
          const dustWz = Math.floor(dustZ);
          if (getBiomeFamily(getBiomeAt(dustWx, dustWz, seed)) !== 'beach') continue;
          const dustGroundY = getTerrainHeight(dustWx, dustWz, seed);
          if (dustGroundY < WATER_LEVEL - 1) continue;
          beachDust.push({
            x: dustX,
            y: Math.max(dustGroundY, WATER_LEVEL) + 0.12,
            z: dustZ,
            phase: hash2D(gx, gz, seed + 460 + puff) * Math.PI * 2,
            scale: 0.65 + hash2D(gx, gz, seed + 462 + puff) * 0.65,
          });
        }
      }

      if (season !== 'autumn') continue;

      const rootX = gx * CELL_SIZE + Math.floor(hash2D(gx, gz, seed + 77) * 3);
      const rootZ = gz * CELL_SIZE + Math.floor(hash2D(gx, gz, seed + 88) * 3);
      if (!isTreeRootAt(rootX, rootZ, seed)) continue;
      const treeGroundY = getTerrainHeight(rootX, rootZ, seed);
      const canopyHeight = getTreeHeight(rootX, rootZ, seed);

      for (let leaf = 0; leaf < 3; leaf++) {
        const salt = 470 + leaf * 3;
        leaves.push({
          x: rootX + hash2D(gx, gz, seed + salt) * 2 - 1,
          y: treeGroundY + canopyHeight - 0.4 + hash2D(gx, gz, seed + salt + 1) * 1.7,
          z: rootZ + hash2D(gx, gz, seed + salt + 2) * 2 - 1,
          groundY: treeGroundY,
          treeRootX: rootX,
          treeRootZ: rootZ,
          phase: hash2D(gx, gz, seed + salt + 3) * 6.2,
          speed: 0.55 + hash2D(gx, gz, seed + salt + 4) * 0.45,
        });
      }
    }
  }

  cachedKey = cacheKey;
  cachedPoints = { fireflies, leaves, beachDust, biomeParticles };
  return cachedPoints;
}
