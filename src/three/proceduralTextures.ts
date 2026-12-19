import * as THREE from 'three';
import { BARE_BONES_TEXTURES } from '../assets/bareBonesTextures';

export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 4;
const TILE_RES = 32;
const ATLAS_SIZE = ATLAS_COLS * TILE_RES;

export const TILE = {
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  STONE: 3,
  SAND: 4,
  WATER: 5,
  LOG_SIDE: 6,
  LOG_TOP: 7,
  LEAVES: 8,
  COBBLE: 9,
  ALTAR_SIDE: 10,
  ALTAR_TOP: 11,
  TALL_GRASS: 12,
  APRICORN_BLOSSOM: 13,
} as const;

const atlasTiles = [
  { index: TILE.GRASS_TOP, name: 'grass_block_top', url: BARE_BONES_TEXTURES.grassTop },
  { index: TILE.GRASS_SIDE, name: 'grass_block_side', url: BARE_BONES_TEXTURES.grassSide },
  { index: TILE.DIRT, name: 'dirt', url: BARE_BONES_TEXTURES.dirt },
  { index: TILE.STONE, name: 'stone', url: BARE_BONES_TEXTURES.stone },
  { index: TILE.SAND, name: 'sand', url: BARE_BONES_TEXTURES.sand },
  { index: TILE.WATER, name: 'water_still', url: BARE_BONES_TEXTURES.water },
  { index: TILE.LOG_SIDE, name: 'oak_log', url: BARE_BONES_TEXTURES.logSide },
  { index: TILE.LOG_TOP, name: 'oak_log_top', url: BARE_BONES_TEXTURES.logTop },
  { index: TILE.LEAVES, name: 'oak_leaves', url: BARE_BONES_TEXTURES.leaves },
  { index: TILE.COBBLE, name: 'cobblestone', url: BARE_BONES_TEXTURES.cobblestone },
  { index: TILE.ALTAR_SIDE, name: 'amethyst_block', url: BARE_BONES_TEXTURES.altarSide },
  { index: TILE.ALTAR_TOP, name: 'budding_amethyst', url: BARE_BONES_TEXTURES.altarTop },
  { index: TILE.TALL_GRASS, name: 'short_grass', url: BARE_BONES_TEXTURES.tallGrass },
  { index: TILE.APRICORN_BLOSSOM, name: 'allium', url: BARE_BONES_TEXTURES.flower },
] as const;

function loadPackImage(name: string, url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image), { once: true });
    image.addEventListener(
      'error',
      () => reject(new Error(`Could not load Bare Bones texture "${name}".`)),
      { once: true },
    );
    image.src = url;
  });
}

export function createVoxelAtlasTexture(maxAnisotropy = 4): {
  colorTexture: THREE.CanvasTexture;
  ready: Promise<void>;
} {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create the Bare Bones texture atlas canvas.');
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  ctx.imageSmoothingEnabled = false;

  const colorTexture = new THREE.CanvasTexture(canvas);
  colorTexture.colorSpace = THREE.SRGBColorSpace;
  colorTexture.magFilter = THREE.NearestFilter;
  colorTexture.minFilter = THREE.NearestFilter;
  colorTexture.generateMipmaps = false;
  colorTexture.anisotropy = maxAnisotropy;
  colorTexture.needsUpdate = true;

  const ready = Promise.all(
    atlasTiles.map(async ({ index, name, url }) => {
      const image = await loadPackImage(name, url);
      const x = (index % ATLAS_COLS) * TILE_RES;
      const y = Math.floor(index / ATLAS_COLS) * TILE_RES;
      ctx.drawImage(image, x, y, TILE_RES, TILE_RES);
    }),
  ).then(() => {
    colorTexture.needsUpdate = true;
  });

  return { colorTexture, ready };
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.58)');
  grad.addColorStop(0.58, 'rgba(15, 23, 42, 0.24)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const pokeballSphereCache = new Map<string, THREE.CanvasTexture>();

export function getPokeballSphereTexture(
  ballType: 'poke_ball' | 'great_ball' | 'ultra_ball' | 'master_ball' | 'heal_ball',
): THREE.CanvasTexture {
  const cached = pokeballSphereCache.get(ballType);
  if (cached) return cached;

  const w = 64;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const palette: Record<typeof ballType, { top: string; topShade: string; accent: string }> = {
    poke_ball: { top: '#ef4444', topShade: '#dc2626', accent: '#ffffff' },
    great_ball: { top: '#2563eb', topShade: '#1d4ed8', accent: '#ef4444' },
    ultra_ball: { top: '#1e293b', topShade: '#0f172a', accent: '#facc15' },
    master_ball: { top: '#7e22ce', topShade: '#6b21a8', accent: '#f472b6' },
    heal_ball: { top: '#f472b6', topShade: '#ec4899', accent: '#fef08a' },
  };
  const pal = palette[ballType];

  ctx.fillStyle = pal.top;
  ctx.fillRect(0, 0, w, 14);
  ctx.fillStyle = pal.topShade;
  ctx.fillRect(0, 11, w, 3);

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(8, 3, 18, 4);

  if (ballType === 'great_ball') {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(6, 5, 6, 6);
    ctx.fillRect(22, 5, 6, 6);
  } else if (ballType === 'ultra_ball') {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, 5, w, 3);
    ctx.fillRect(10, 5, 4, 8);
    ctx.fillRect(20, 5, 4, 8);
  } else if (ballType === 'master_ball') {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(5, 5, 5, 5);
    ctx.fillRect(24, 5, 5, 5);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(13, 6, 1, 5);
    ctx.fillRect(14, 7, 1, 2);
    ctx.fillRect(15, 8, 2, 2);
    ctx.fillRect(17, 7, 1, 2);
    ctx.fillRect(18, 6, 1, 5);
  } else if (ballType === 'heal_ball') {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(6, 6, 5, 4);
    ctx.fillRect(23, 6, 5, 4);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(0, 18, w, 3);
  }

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 14, w, 4);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 18, w, 10);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 28, w, 4);

  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(16, 16, 5.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(16, 16, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = ballType === 'master_ball' ? '#f472b6' : '#e2e8f0';
  ctx.beginPath();
  ctx.arc(16, 16, 1.5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  pokeballSphereCache.set(ballType, tex);
  return tex;
}
