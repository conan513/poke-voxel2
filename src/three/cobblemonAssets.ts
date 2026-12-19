import * as THREE from 'three';
import { SPECIES_ASSETS, type ResolvedVariant } from '../data/speciesAssets';
import type { BallType } from '../game/types';
import type { BedrockAnimationFile } from './bedrockAnimation';
import type { BedrockGeoFile } from './bedrockModel';

const ballItemUrls = import.meta.glob('/src/assets/cobblemon/balls/*_item.png', {
  eager: true,
  import: 'default',
}) as Record<string, string>;

const ballModelUrls = import.meta.glob('/src/assets/cobblemon/balls/*.png', {
  eager: true,
  import: 'default',
}) as Record<string, string>;

const geometryCache = new Map<string, Promise<BedrockGeoFile>>();
const animationCache = new Map<string, Promise<BedrockAnimationFile>>();
const textureCache = new Map<string, Promise<THREE.Texture>>();
const animatedTextureCache = new Map<string, Promise<THREE.Texture>>();
const speciesPackCache = new Map<string, Promise<SpeciesAssetPack>>();
const ballTextureCache = new Map<BallType, THREE.Texture>();
const animatedTextureStates = new Set<{
  texture: THREE.Texture;
  frames: HTMLImageElement[];
  frameDuration: number;
  elapsed: number;
  frameIndex: number;
}>();
const loader = new THREE.TextureLoader();
const imageLoader = new THREE.ImageLoader();

interface PackedAssetEntry {
  offset: number;
  size: number;
  contentType: string;
}

interface SpeciesAssetPack {
  bytes: Uint8Array;
  payloadOffset: number;
  assets: Record<string, PackedAssetEntry>;
}

export interface SpeciesTextureLayer {
  name: string;
  texture: THREE.Texture;
  emissive: boolean;
}

function getSpeciesVariant(slug: string, shiny: boolean): ResolvedVariant {
  const speciesAssets = SPECIES_ASSETS[slug];
  if (!speciesAssets) {
    throw new Error(`No imported Cobblemon assets are registered for "${slug}".`);
  }
  return shiny ? speciesAssets.shiny : speciesAssets.normal;
}

export function getSpeciesAirborne(slug: string): boolean {
  const speciesAssets = SPECIES_ASSETS[slug];
  if (!speciesAssets) {
    throw new Error(`No imported Cobblemon assets are registered for "${slug}".`);
  }
  return speciesAssets.airborne;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isBedrockGeoFile(value: unknown): value is BedrockGeoFile {
  if (!isRecord(value) || !Array.isArray(value['minecraft:geometry'])) return false;
  return value['minecraft:geometry'].every((geometry) => (
    isRecord(geometry) &&
    isRecord(geometry.description) &&
    Array.isArray(geometry.bones)
  ));
}

function isBedrockAnimationFile(value: unknown): value is BedrockAnimationFile {
  return isRecord(value) && isRecord(value.animations);
}

function isPackedAssetPack(value: unknown): value is {
  version: number;
  assets: Record<string, PackedAssetEntry>;
} {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.assets)) return false;
  return Object.values(value.assets).every((entry) => {
    if (!isRecord(entry)) return false;
    return typeof entry.offset === 'number' &&
      Number.isSafeInteger(entry.offset) &&
      entry.offset >= 0 &&
      typeof entry.size === 'number' &&
      Number.isSafeInteger(entry.size) &&
      entry.size >= 0 &&
      typeof entry.contentType === 'string';
  });
}

async function loadSpeciesPack(slug: string): Promise<SpeciesAssetPack> {
  const cached = speciesPackCache.get(slug);
  if (cached) return cached;

  const pending = (async () => {
    const url = `/src/assets/cobblemon/packs/${encodeURIComponent(slug)}.pack.gz`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Could not load Cobblemon asset pack (${response.status}): ${url}`);
    }

    let bytes: Uint8Array;
    try {
      const compressed = await response.arrayBuffer();
      const decompressed = await new Response(
        new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')),
      ).arrayBuffer();
      bytes = new Uint8Array(decompressed);
    } catch (error) {
      throw new Error(`Could not decompress Cobblemon asset pack: ${url} (${String(error)})`);
    }

    if (bytes.length < 8 || new TextDecoder().decode(bytes.subarray(0, 4)) !== 'PVPK') {
      throw new Error(`Invalid Cobblemon asset pack header: ${url}`);
    }
    const headerLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      .getUint32(4, false);
    const payloadOffset = 8 + headerLength;
    if (payloadOffset > bytes.length) {
      throw new Error(`Truncated Cobblemon asset pack header: ${url}`);
    }

    let header: unknown;
    try {
      header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, payloadOffset)));
    } catch (error) {
      throw new Error(`Invalid Cobblemon asset pack index: ${url} (${String(error)})`);
    }
    if (!isPackedAssetPack(header)) {
      throw new Error(`Unsupported Cobblemon asset pack index: ${url}`);
    }
    return { bytes, payloadOffset, assets: header.assets };
  })().catch((error: unknown) => {
    speciesPackCache.delete(slug);
    throw error;
  });
  speciesPackCache.set(slug, pending);
  return pending;
}

async function loadPackedAsset(
  slug: string,
  url: string,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const pack = await loadSpeciesPack(slug);
  const entry = pack.assets[url];
  if (!entry) {
    throw new Error(`Cobblemon asset pack for ${slug} does not contain ${url}.`);
  }
  const start = pack.payloadOffset + entry.offset;
  const end = start + entry.size;
  if (end > pack.bytes.length) {
    throw new Error(`Cobblemon asset pack contains an invalid range for ${url}.`);
  }
  return {
    bytes: pack.bytes.subarray(start, end),
    contentType: entry.contentType,
  };
}

function makeAssetBlob(asset: { bytes: Uint8Array; contentType: string }): Blob {
  const buffer = new ArrayBuffer(asset.bytes.byteLength);
  new Uint8Array(buffer).set(asset.bytes);
  return new Blob([buffer], { type: asset.contentType });
}

async function loadPackedImage(slug: string, url: string): Promise<HTMLImageElement> {
  const asset = await loadPackedAsset(slug, url);
  const objectUrl = URL.createObjectURL(makeAssetBlob(asset));
  try {
    return await imageLoader.loadAsync(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function loadAssetJson<T>(
  slug: string,
  url: string,
  cache: Map<string, Promise<T>>,
  validate: (value: unknown) => value is T,
  description: string,
): Promise<T> {
  const cached = cache.get(url);
  if (cached) return cached;

  const pending = (async () => {
    const asset = await loadPackedAsset(slug, url);
    const value: unknown = JSON.parse(new TextDecoder().decode(asset.bytes));
    if (!validate(value)) {
      throw new Error(`Invalid ${description} JSON: ${url}`);
    }
    return value;
  })().catch((error: unknown) => {
    cache.delete(url);
    throw error;
  });
  cache.set(url, pending);
  return pending;
}

async function loadSpeciesTexture(slug: string, url: string): Promise<THREE.Texture> {
  const cached = textureCache.get(url);
  if (cached) return cached;

  const pending = (async () => {
    const asset = await loadPackedAsset(slug, url);
    const objectUrl = URL.createObjectURL(makeAssetBlob(asset));
    try {
      return configureSpeciesTexture(await loader.loadAsync(objectUrl));
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  })().catch((error: unknown) => {
    textureCache.delete(url);
    throw new Error(`Could not load Cobblemon texture: ${url} (${String(error)})`);
  });
  textureCache.set(url, pending);
  return pending;
}

function configureSpeciesTexture(texture: THREE.Texture): THREE.Texture {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

async function loadAnimatedSpeciesTexture(
  slug: string,
  frames: string[],
  frameDuration: number,
): Promise<THREE.Texture> {
  const key = `${frameDuration}:${frames.join('|')}`;
  const cached = animatedTextureCache.get(key);
  if (cached) return cached;

  const pending = Promise.all(frames.map((url) => loadPackedImage(slug, url)))
    .then((images) => {
      const texture = configureSpeciesTexture(new THREE.Texture(images[0]));
      texture.needsUpdate = true;
      animatedTextureStates.add({
        texture,
        frames: images,
        frameDuration: Math.max(1, frameDuration) / 20,
        elapsed: 0,
        frameIndex: 0,
      });
      return texture;
    })
    .catch((error: unknown) => {
      animatedTextureCache.delete(key);
      throw new Error(`Could not load animated Cobblemon texture: ${key} (${String(error)})`);
    });
  animatedTextureCache.set(key, pending);
  return pending;
}

export function updateSpeciesTextureAnimations(deltaSeconds: number) {
  for (const animation of animatedTextureStates) {
    animation.elapsed += deltaSeconds;
    if (animation.elapsed < animation.frameDuration) continue;

    const advances = Math.floor(animation.elapsed / animation.frameDuration);
    animation.elapsed %= animation.frameDuration;
    animation.frameIndex = (animation.frameIndex + advances) % animation.frames.length;
    animation.texture.image = animation.frames[animation.frameIndex];
    animation.texture.needsUpdate = true;
  }
}

export async function getSpeciesGeo(slug: string, shiny = false): Promise<BedrockGeoFile> {
  const variant = getSpeciesVariant(slug, shiny);
  return loadAssetJson(slug, variant.model, geometryCache, isBedrockGeoFile, `model for ${slug}`);
}

export async function getSpeciesAnimations(
  slug: string,
  shiny = false,
): Promise<BedrockAnimationFile | null> {
  const variant = getSpeciesVariant(slug, shiny);
  if (!variant.animation) return null;
  return loadAssetJson(
    slug,
    variant.animation,
    animationCache,
    isBedrockAnimationFile,
    `animation for ${slug}`,
  );
}

export async function getSpeciesThreeTexture(slug: string, shiny = false): Promise<THREE.Texture> {
  const variant = getSpeciesVariant(slug, shiny);
  if (variant.textureFrames.length > 1) {
    return loadAnimatedSpeciesTexture(slug, variant.textureFrames, variant.textureFrameDuration);
  }
  return loadSpeciesTexture(slug, variant.texture);
}

export async function getSpeciesTextureLayers(
  slug: string,
  shiny = false,
): Promise<SpeciesTextureLayer[]> {
  const variant = getSpeciesVariant(slug, shiny);
  return Promise.all(variant.layers.map(async (layer) => ({
    name: layer.name,
    texture: layer.textureFrames.length > 1
      ? await loadAnimatedSpeciesTexture(slug, layer.textureFrames, layer.textureFrameDuration)
      : await loadSpeciesTexture(slug, layer.texture),
    emissive: layer.emissive,
  })));
}

export function releaseSpeciesAssetPack(slug: string) {
  speciesPackCache.delete(slug);
}

export function getBallItemIconUrl(ball: BallType): string {
  return ballItemUrls[`/src/assets/cobblemon/balls/${ball}_item.png`] ?? '';
}

export function getBallThreeTexture(ball: BallType): THREE.Texture {
  const cached = ballTextureCache.get(ball);
  if (cached) return cached;
  const url = ballModelUrls[`/src/assets/cobblemon/balls/${ball}.png`] ?? '';
  const texture = loader.load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  ballTextureCache.set(ball, texture);
  return texture;
}
