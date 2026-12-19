import type { BiomeFamily } from '../data/cobblemonBiomes';

export type BiomePlantStyle =
  | 'grass'
  | 'flower'
  | 'reed'
  | 'cactus'
  | 'mushroom'
  | 'crystal'
  | 'deadwood';

export type BiomeTreeStyle = 'broadleaf' | 'conifer' | 'willow' | 'acacia' | 'umbrella' | 'deadwood';

export type BiomeParticleStyle =
  | 'pollen'
  | 'dust'
  | 'spores'
  | 'embers'
  | 'mist'
  | 'void'
  | 'petals'
  | 'spirits'
  | 'bubbles'
  | 'snow'
  | 'sparks';

export type BiomeDetailStyle =
  | 'fern'
  | 'shrub'
  | 'lily'
  | 'coral'
  | 'mushroom'
  | 'boulder'
  | 'crystal'
  | 'deadwood'
  | 'flowers'
  | 'reed';

export interface BiomeVisualProfile {
  terrain: {
    base: number;
    amplitude: number;
    detail: number;
    ridge: number;
    frequency: number;
  };
  surfaceTint: [number, number, number];
  foliageTint: [number, number, number];
  tree: {
    density: number;
    height: number;
    style: BiomeTreeStyle;
  };
  plants: {
    grass: number;
    flowers: number;
    style: BiomePlantStyle;
  };
  particles: {
    density: number;
    color: number;
    speed: number;
    lift: number;
    drift: number;
    scale: number;
    style: BiomeParticleStyle;
  };
}

export const BIOME_DETAILS: Record<BiomeFamily, { style: BiomeDetailStyle; density: number }> = {
  badlands: { style: 'shrub', density: 0.035 },
  beach: { style: 'deadwood', density: 0.025 },
  cave: { style: 'crystal', density: 0.075 },
  desert: { style: 'shrub', density: 0.035 },
  end: { style: 'crystal', density: 0.06 },
  forest: { style: 'fern', density: 0.075 },
  highlands: { style: 'boulder', density: 0.06 },
  jungle: { style: 'fern', density: 0.085 },
  magical: { style: 'crystal', density: 0.075 },
  meadow: { style: 'flowers', density: 0.085 },
  mushroom: { style: 'mushroom', density: 0.08 },
  nether: { style: 'deadwood', density: 0.055 },
  ocean: { style: 'coral', density: 0.13 },
  other: { style: 'boulder', density: 0.045 },
  plains: { style: 'flowers', density: 0.045 },
  river: { style: 'lily', density: 0.13 },
  savanna: { style: 'shrub', density: 0.04 },
  sky: { style: 'flowers', density: 0.065 },
  snowy: { style: 'boulder', density: 0.055 },
  space: { style: 'crystal', density: 0.075 },
  spooky: { style: 'deadwood', density: 0.06 },
  swamp: { style: 'lily', density: 0.17 },
  taiga: { style: 'fern', density: 0.065 },
  volcanic: { style: 'boulder', density: 0.07 },
};

export const BIOME_VISUALS: Record<BiomeFamily, BiomeVisualProfile> = {
  badlands: {
    terrain: { base: 9, amplitude: 13, detail: 4, ridge: 8, frequency: 0.015 },
    surfaceTint: [1.26, 0.67, 0.38],
    foliageTint: [0.84, 0.76, 0.35],
    tree: { density: 0.025, height: 5, style: 'deadwood' },
    plants: { grass: 0.035, flowers: 0.008, style: 'deadwood' },
    particles: { density: 0.48, color: 0xe7a75e, speed: 0.24, lift: 0.34, drift: 0.72, scale: 0.44, style: 'dust' },
  },
  beach: {
    terrain: { base: 7, amplitude: 2, detail: 1, ridge: 0, frequency: 0.012 },
    surfaceTint: [1.08, 0.98, 0.74],
    foliageTint: [0.72, 0.94, 0.42],
    tree: { density: 0.015, height: 6, style: 'umbrella' },
    plants: { grass: 0.025, flowers: 0.012, style: 'grass' },
    particles: { density: 0.14, color: 0xe8d6a5, speed: 0.26, lift: 0.13, drift: 0.52, scale: 0.32, style: 'dust' },
  },
  cave: {
    terrain: { base: 8, amplitude: 12, detail: 5, ridge: 6, frequency: 0.018 },
    surfaceTint: [0.63, 0.69, 0.82],
    foliageTint: [0.56, 0.72, 0.62],
    tree: { density: 0.01, height: 5, style: 'conifer' },
    plants: { grass: 0.04, flowers: 0.07, style: 'crystal' },
    particles: { density: 0.64, color: 0x9de8d4, speed: 0.16, lift: 0.62, drift: 0.17, scale: 0.38, style: 'spores' },
  },
  desert: {
    terrain: { base: 8, amplitude: 6, detail: 2, ridge: 1, frequency: 0.012 },
    surfaceTint: [1.12, 0.97, 0.68],
    foliageTint: [0.86, 0.9, 0.44],
    tree: { density: 0.018, height: 5, style: 'umbrella' },
    plants: { grass: 0.045, flowers: 0.008, style: 'cactus' },
    particles: { density: 0.42, color: 0xffd17c, speed: 0.3, lift: 0.26, drift: 0.66, scale: 0.37, style: 'dust' },
  },
  end: {
    terrain: { base: 11, amplitude: 10, detail: 4, ridge: 5, frequency: 0.014 },
    surfaceTint: [0.86, 0.61, 1.18],
    foliageTint: [0.76, 0.52, 1.12],
    tree: { density: 0.025, height: 7, style: 'conifer' },
    plants: { grass: 0.025, flowers: 0.035, style: 'crystal' },
    particles: { density: 0.62, color: 0xd5a9ff, speed: 0.17, lift: 0.46, drift: 0.2, scale: 0.39, style: 'void' },
  },
  forest: {
    terrain: { base: 10, amplitude: 10, detail: 4, ridge: 3, frequency: 0.017 },
    surfaceTint: [0.82, 1.02, 0.7],
    foliageTint: [0.48, 0.92, 0.42],
    tree: { density: 0.74, height: 7, style: 'broadleaf' },
    plants: { grass: 0.42, flowers: 0.08, style: 'grass' },
    particles: { density: 0.35, color: 0xf3cb72, speed: 0.2, lift: 0.42, drift: 0.18, scale: 0.32, style: 'pollen' },
  },
  highlands: {
    terrain: { base: 9, amplitude: 21, detail: 6, ridge: 19, frequency: 0.019 },
    surfaceTint: [0.8, 0.84, 0.88],
    foliageTint: [0.55, 0.84, 0.54],
    tree: { density: 0.16, height: 7, style: 'conifer' },
    plants: { grass: 0.22, flowers: 0.05, style: 'grass' },
    particles: { density: 0.28, color: 0xc3e6ee, speed: 0.44, lift: 0.24, drift: 0.72, scale: 0.31, style: 'mist' },
  },
  jungle: {
    terrain: { base: 10, amplitude: 15, detail: 5, ridge: 6, frequency: 0.016 },
    surfaceTint: [0.65, 1.06, 0.58],
    foliageTint: [0.36, 0.91, 0.32],
    tree: { density: 0.9, height: 9, style: 'broadleaf' },
    plants: { grass: 0.38, flowers: 0.14, style: 'reed' },
    particles: { density: 0.46, color: 0xffd85e, speed: 0.23, lift: 0.54, drift: 0.28, scale: 0.36, style: 'pollen' },
  },
  magical: {
    terrain: { base: 11, amplitude: 11, detail: 3, ridge: 4, frequency: 0.014 },
    surfaceTint: [0.68, 0.94, 1.16],
    foliageTint: [0.55, 0.92, 1.22],
    tree: { density: 0.32, height: 7, style: 'broadleaf' },
    plants: { grass: 0.28, flowers: 0.3, style: 'flower' },
    particles: { density: 0.75, color: 0x9eeaff, speed: 0.2, lift: 0.68, drift: 0.32, scale: 0.46, style: 'sparks' },
  },
  meadow: {
    terrain: { base: 10, amplitude: 8, detail: 3, ridge: 1, frequency: 0.014 },
    surfaceTint: [0.82, 1.08, 0.62],
    foliageTint: [0.59, 1.08, 0.38],
    tree: { density: 0.12, height: 6, style: 'broadleaf' },
    plants: { grass: 0.28, flowers: 0.3, style: 'flower' },
    particles: { density: 0.62, color: 0xe6ff80, speed: 0.3, lift: 0.48, drift: 0.38, scale: 0.36, style: 'pollen' },
  },
  mushroom: {
    terrain: { base: 9, amplitude: 9, detail: 3, ridge: 2, frequency: 0.014 },
    surfaceTint: [1.06, 0.73, 1.1],
    foliageTint: [0.82, 0.58, 0.94],
    tree: { density: 0.22, height: 6, style: 'umbrella' },
    plants: { grass: 0.16, flowers: 0.3, style: 'mushroom' },
    particles: { density: 0.68, color: 0xeaa9ff, speed: 0.14, lift: 0.58, drift: 0.14, scale: 0.44, style: 'spores' },
  },
  nether: {
    terrain: { base: 9, amplitude: 16, detail: 6, ridge: 12, frequency: 0.018 },
    surfaceTint: [1.12, 0.45, 0.36],
    foliageTint: [1.02, 0.42, 0.31],
    tree: { density: 0.28, height: 7, style: 'umbrella' },
    plants: { grass: 0.16, flowers: 0.12, style: 'mushroom' },
    particles: { density: 0.56, color: 0xff6548, speed: 0.25, lift: 0.64, drift: 0.44, scale: 0.39, style: 'embers' },
  },
  ocean: {
    terrain: { base: 4, amplitude: 2, detail: 1, ridge: 0, frequency: 0.012 },
    surfaceTint: [0.52, 0.78, 0.94],
    foliageTint: [0.48, 0.9, 0.84],
    tree: { density: 0, height: 5, style: 'broadleaf' },
    plants: { grass: 0, flowers: 0, style: 'reed' },
    particles: { density: 0.32, color: 0x9ce8ff, speed: 0.18, lift: 0.6, drift: 0.22, scale: 0.38, style: 'bubbles' },
  },
  other: {
    terrain: { base: 10, amplitude: 12, detail: 4, ridge: 5, frequency: 0.016 },
    surfaceTint: [0.9, 0.92, 0.78],
    foliageTint: [0.82, 0.92, 0.65],
    tree: { density: 0.24, height: 6, style: 'broadleaf' },
    plants: { grass: 0.26, flowers: 0.16, style: 'flower' },
    particles: { density: 0.38, color: 0xfff0a8, speed: 0.23, lift: 0.46, drift: 0.3, scale: 0.36, style: 'sparks' },
  },
  plains: {
    terrain: { base: 9, amplitude: 5, detail: 2, ridge: 0, frequency: 0.012 },
    surfaceTint: [0.9, 1.06, 0.73],
    foliageTint: [0.68, 1.02, 0.42],
    tree: { density: 0.07, height: 5, style: 'broadleaf' },
    plants: { grass: 0.34, flowers: 0.07, style: 'grass' },
    particles: { density: 0.24, color: 0xe8ef9b, speed: 0.24, lift: 0.35, drift: 0.24, scale: 0.31, style: 'pollen' },
  },
  river: {
    terrain: { base: 6, amplitude: 2, detail: 1, ridge: 0, frequency: 0.013 },
    surfaceTint: [0.7, 0.98, 0.84],
    foliageTint: [0.52, 0.96, 0.68],
    tree: { density: 0.12, height: 6, style: 'willow' },
    plants: { grass: 0.42, flowers: 0.1, style: 'reed' },
    particles: { density: 0.4, color: 0xc9f5e8, speed: 0.16, lift: 0.24, drift: 0.24, scale: 0.42, style: 'mist' },
  },
  savanna: {
    terrain: { base: 8, amplitude: 9, detail: 3, ridge: 2, frequency: 0.014 },
    surfaceTint: [1.12, 0.99, 0.58],
    foliageTint: [1.03, 0.92, 0.43],
    tree: { density: 0.16, height: 6, style: 'acacia' },
    plants: { grass: 0.24, flowers: 0.035, style: 'deadwood' },
    particles: { density: 0.3, color: 0xffd981, speed: 0.29, lift: 0.3, drift: 0.62, scale: 0.35, style: 'dust' },
  },
  sky: {
    terrain: { base: 22, amplitude: 12, detail: 4, ridge: 4, frequency: 0.014 },
    surfaceTint: [0.77, 0.94, 1.16],
    foliageTint: [0.68, 0.95, 1.22],
    tree: { density: 0.18, height: 6, style: 'umbrella' },
    plants: { grass: 0.24, flowers: 0.14, style: 'flower' },
    particles: { density: 0.42, color: 0xd7f4ff, speed: 0.36, lift: 0.72, drift: 0.46, scale: 0.39, style: 'sparks' },
  },
  snowy: {
    terrain: { base: 10, amplitude: 16, detail: 5, ridge: 10, frequency: 0.016 },
    surfaceTint: [0.82, 0.94, 1.18],
    foliageTint: [0.68, 0.9, 1.14],
    tree: { density: 0.48, height: 8, style: 'conifer' },
    plants: { grass: 0.1, flowers: 0.02, style: 'grass' },
    particles: { density: 0.22, color: 0xdaf2ff, speed: 0.35, lift: 0.22, drift: 0.56, scale: 0.34, style: 'snow' },
  },
  space: {
    terrain: { base: 12, amplitude: 10, detail: 3, ridge: 5, frequency: 0.013 },
    surfaceTint: [0.66, 0.72, 1.2],
    foliageTint: [0.68, 0.7, 1.18],
    tree: { density: 0.04, height: 7, style: 'conifer' },
    plants: { grass: 0.025, flowers: 0.05, style: 'crystal' },
    particles: { density: 0.68, color: 0x9ba9ff, speed: 0.12, lift: 0.54, drift: 0.18, scale: 0.38, style: 'void' },
  },
  spooky: {
    terrain: { base: 9, amplitude: 12, detail: 5, ridge: 6, frequency: 0.015 },
    surfaceTint: [0.78, 0.82, 0.72],
    foliageTint: [0.56, 0.78, 0.54],
    tree: { density: 0.44, height: 8, style: 'willow' },
    plants: { grass: 0.2, flowers: 0.12, style: 'deadwood' },
    particles: { density: 0.5, color: 0xb9a0ff, speed: 0.18, lift: 0.6, drift: 0.22, scale: 0.4, style: 'spirits' },
  },
  swamp: {
    terrain: { base: 8.8, amplitude: 3.5, detail: 1.5, ridge: 0, frequency: 0.012 },
    surfaceTint: [0.74, 0.9, 0.52],
    foliageTint: [0.5, 0.86, 0.46],
    tree: { density: 0.52, height: 6, style: 'willow' },
    plants: { grass: 0.35, flowers: 0.12, style: 'reed' },
    particles: { density: 0.56, color: 0xc1db70, speed: 0.15, lift: 0.38, drift: 0.14, scale: 0.32, style: 'spores' },
  },
  taiga: {
    terrain: { base: 10, amplitude: 13, detail: 4, ridge: 7, frequency: 0.016 },
    surfaceTint: [0.75, 0.92, 0.72],
    foliageTint: [0.48, 0.86, 0.62],
    tree: { density: 0.66, height: 8, style: 'conifer' },
    plants: { grass: 0.22, flowers: 0.04, style: 'grass' },
    particles: { density: 0.32, color: 0xd3e8cd, speed: 0.24, lift: 0.3, drift: 0.38, scale: 0.31, style: 'petals' },
  },
  volcanic: {
    terrain: { base: 9, amplitude: 17, detail: 7, ridge: 18, frequency: 0.02 },
    surfaceTint: [0.72, 0.55, 0.49],
    foliageTint: [0.92, 0.56, 0.28],
    tree: { density: 0.035, height: 5, style: 'deadwood' },
    plants: { grass: 0.025, flowers: 0.006, style: 'deadwood' },
    particles: { density: 0.62, color: 0xff7141, speed: 0.31, lift: 0.82, drift: 0.36, scale: 0.42, style: 'embers' },
  },
};

export function getBiomeVisualProfile(family: BiomeFamily): BiomeVisualProfile {
  return BIOME_VISUALS[family];
}
