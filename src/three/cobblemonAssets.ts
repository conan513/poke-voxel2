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

async function loadAssetJson<T>(
  url: string,
  cache: Map<string, Promise<T>>,
  validate: (value: unknown) => value is T,
  description: string,
): Promise<T> {
  const cached = cache.get(url);
  if (cached) return cached;

  const pending = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Could not load ${description} (${response.status}): ${url}`);
    }
    const value: unknown = await response.json();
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

async function loadSpeciesTexture(url: string): Promise<THREE.Texture> {
  const cached = textureCache.get(url);
  if (cached) return cached;

  const pending = loader.loadAsync(url).then((texture) => {
    return configureSpeciesTexture(texture);
  }).catch((error: unknown) => {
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
  frames: string[],
  frameDuration: number,
): Promise<THREE.Texture> {
  const key = `${frameDuration}:${frames.join('|')}`;
  const cached = animatedTextureCache.get(key);
  if (cached) return cached;

  const pending = Promise.all(frames.map((url) => imageLoader.loadAsync(url)))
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
  return loadAssetJson(variant.model, geometryCache, isBedrockGeoFile, `model for ${slug}`);
}

export async function getSpeciesAnimations(
  slug: string,
  shiny = false,
): Promise<BedrockAnimationFile | null> {
  const variant = getSpeciesVariant(slug, shiny);
  if (!variant.animation) return null;
  return loadAssetJson(
    variant.animation,
    animationCache,
    isBedrockAnimationFile,
    `animation for ${slug}`,
  );
}

export function getSpeciesTextureUrl(slug: string, shiny = false): string {
  return getSpeciesVariant(slug, shiny).texture;
}

export async function getSpeciesThreeTexture(slug: string, shiny = false): Promise<THREE.Texture> {
  const variant = getSpeciesVariant(slug, shiny);
  if (variant.textureFrames.length > 1) {
    return loadAnimatedSpeciesTexture(variant.textureFrames, variant.textureFrameDuration);
  }
  return loadSpeciesTexture(variant.texture);
}

export async function getSpeciesTextureLayers(
  slug: string,
  shiny = false,
): Promise<SpeciesTextureLayer[]> {
  const variant = getSpeciesVariant(slug, shiny);
  return Promise.all(variant.layers.map(async (layer) => ({
    name: layer.name,
    texture: layer.textureFrames.length > 1
      ? await loadAnimatedSpeciesTexture(layer.textureFrames, layer.textureFrameDuration)
      : await loadSpeciesTexture(layer.texture),
    emissive: layer.emissive,
  })));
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
