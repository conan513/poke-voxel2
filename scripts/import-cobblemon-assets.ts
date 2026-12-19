import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

type JsonRecord = Record<string, unknown>;

interface SpeciesDefinition {
  slug: string;
  dexNumber: number;
  name: string;
  primaryType: string;
  secondaryType: string | null;
  baseStats: {
    hp: number;
    attack: number;
    defence: number;
    specialAttack: number;
    specialDefence: number;
    speed: number;
  };
  catchRate: number;
  baseExperienceYield: number;
  baseScale?: number;
  hitbox?: { width: number; height: number; fixed?: boolean };
  levelMoves: { level: number; move: string }[];
  abilities: string[];
  maleRatio: number | null;
  height: number;
  weight: number;
  evYield: {
    hp: number;
    attack: number;
    defence: number;
    specialAttack: number;
    specialDefence: number;
    speed: number;
  };
  experienceGroup: string;
  eggGroups: string[];
  labels: string[];
  evolutions: unknown[];
}

interface ResolvedVariant {
  model: string;
  animation: string | null;
  texture: string;
  textureFrames: string[];
  textureFrameDuration: number;
  layers: Array<{
    name: string;
    texture: string;
    textureFrames: string[];
    textureFrameDuration: number;
    emissive: boolean;
  }>;
}

interface SpeciesAssets {
  normal: ResolvedVariant;
  shiny: ResolvedVariant;
  airborne: boolean;
}

interface ImportEntry {
  sourceFile: string;
  generation: string;
  folder: string;
  species: SpeciesDefinition;
  assets: SpeciesAssets;
}

const projectRoot = process.cwd();
const sourceRoot = process.argv[2] ? path.resolve(process.argv[2]) : '';
const resourcesRoot = path.join(sourceRoot, 'common/src/main/resources');
const sourceSpeciesRoot = path.join(resourcesRoot, 'data/cobblemon/species');
const sourceAssetsRoot = path.join(resourcesRoot, 'assets/cobblemon');
const targetAssetsRoot = path.join(projectRoot, 'src/assets/cobblemon/source');
const targetSpeciesRoot = path.join(targetAssetsRoot, 'data/cobblemon/species');
const targetSourceAssetsRoot = path.join(targetAssetsRoot, 'assets/cobblemon');
const targetPackRoot = path.join(projectRoot, 'src/assets/cobblemon/packs');
const temporaryPackRoot = `${targetPackRoot}.tmp`;
const targetRegistryPath = path.join(projectRoot, 'src/data/speciesRegistry.ts');
const targetAssetsManifestPath = path.join(projectRoot, 'src/data/speciesAssets.ts');
const assetDirectories = [
  'bedrock/pokemon/models',
  'bedrock/pokemon/animations',
  'bedrock/pokemon/posers',
  'bedrock/pokemon/resolvers',
  'textures/pokemon',
];

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(filePath: string): unknown {
  return JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
}

function requireRecord(value: unknown, context: string): JsonRecord {
  if (!isRecord(value)) {
    throw new Error(`${context} must contain a JSON object.`);
  }
  return value;
}

function requireString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${context} must be a non-empty string.`);
  }
  return value;
}

function requireNumber(value: unknown, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${context} must be a finite number.`);
  }
  return value;
}

function numberOrDefault(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function sourceAssetId(resourcePath: string, context: string): string {
  const resourceName = resourcePath.split(':').at(-1)?.replace(/^\/+/, '');
  if (!resourceName) {
    throw new Error(`${context} has an invalid Cobblemon resource path.`);
  }
  const fullPath = path.resolve(sourceAssetsRoot, resourceName);
  const relativePath = path.relative(sourceAssetsRoot, fullPath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error(`${context} resolves outside the Cobblemon assets directory.`);
  }
  if (!existsSync(fullPath)) {
    throw new Error(`${context} references missing asset: ${resourcePath}`);
  }
  return `cobblemon:${relativePath.split(path.sep).join('/')}`;
}

function resolveTexture(value: unknown, context: string): {
  texture: string;
  frames: string[];
  frameDuration: number;
} {
  const rawFrames = typeof value === 'string'
    ? [value]
    : isRecord(value) && Array.isArray(value.frames)
      ? value.frames.filter((frame): frame is string => typeof frame === 'string')
      : [];
  if (rawFrames.length === 0) {
    throw new Error(`${context} has no supported texture path.`);
  }
  const frames = rawFrames.map((frame, index) => sourceAssetId(frame, `${context} frame ${index + 1}`));
  const frameDuration = isRecord(value)
    ? numberOrDefault(value.frame_duration ?? value.frameDuration, 1)
    : 1;
  return { texture: frames[0], frames, frameDuration };
}

function parseLayers(value: unknown, context: string): ResolvedVariant['layers'] {
  if (!Array.isArray(value)) return [];
  return value.map((layer, index) => {
    const record = requireRecord(layer, `${context} layer ${index + 1}`);
    const resolved = resolveTexture(record.texture, `${context} layer ${index + 1}`);
    return {
      name: typeof record.name === 'string' ? record.name : `layer-${index + 1}`,
      texture: resolved.texture,
      textureFrames: resolved.frames,
      textureFrameDuration: resolved.frameDuration,
      emissive: record.emissive === true,
    };
  });
}

function normalizeSpecies(slug: string, rawValue: unknown): SpeciesDefinition {
  const raw = requireRecord(rawValue, `Species ${slug}`);
  const rawStats = requireRecord(raw.baseStats, `Species ${slug} baseStats`);
  const rawHitbox = raw.hitbox === undefined
    ? null
    : requireRecord(raw.hitbox, `Species ${slug} hitbox`);
  const rawEvYield = isRecord(raw.evYield) ? raw.evYield : {};
  const levelMoves = stringArray(raw.moves)
    .map((move) => {
      const match = move.match(/^(\d+):(.+)$/);
      return match ? { level: Number(match[1]), move: match[2] } : null;
    })
    .filter((move): move is { level: number; move: string } => move !== null)
    .sort((a, b) => a.level - b.level);

  const maleRatio = raw.maleRatio;
  let normalizedMaleRatio: number | null;
  if (typeof maleRatio === 'number') normalizedMaleRatio = maleRatio;
  else if (maleRatio === null) normalizedMaleRatio = null;
  else throw new Error(`Species ${slug} maleRatio must be a number or null.`);

  let secondaryType: string | null;
  if (raw.secondaryType === undefined || raw.secondaryType === null) secondaryType = null;
  else if (typeof raw.secondaryType === 'string') secondaryType = raw.secondaryType;
  else throw new Error(`Species ${slug} secondaryType must be a string or null.`);
  const baseScale = raw.baseScale === undefined
    ? undefined
    : requireNumber(raw.baseScale, `Species ${slug} baseScale`);

  return {
    slug,
    dexNumber: requireNumber(raw.nationalPokedexNumber, `Species ${slug} nationalPokedexNumber`),
    name: requireString(raw.name, `Species ${slug} name`),
    primaryType: requireString(raw.primaryType, `Species ${slug} primaryType`),
    secondaryType,
    baseStats: {
      hp: requireNumber(rawStats.hp, `Species ${slug} baseStats.hp`),
      attack: requireNumber(rawStats.attack, `Species ${slug} baseStats.attack`),
      defence: requireNumber(rawStats.defence, `Species ${slug} baseStats.defence`),
      specialAttack: requireNumber(rawStats.special_attack, `Species ${slug} baseStats.special_attack`),
      specialDefence: requireNumber(rawStats.special_defence, `Species ${slug} baseStats.special_defence`),
      speed: requireNumber(rawStats.speed, `Species ${slug} baseStats.speed`),
    },
    catchRate: requireNumber(raw.catchRate, `Species ${slug} catchRate`),
    baseExperienceYield: requireNumber(raw.baseExperienceYield, `Species ${slug} baseExperienceYield`),
    ...(baseScale === undefined ? {} : { baseScale }),
    ...(rawHitbox
      ? {
          hitbox: {
            width: requireNumber(rawHitbox.width, `Species ${slug} hitbox.width`),
            height: requireNumber(rawHitbox.height, `Species ${slug} hitbox.height`),
            ...(typeof rawHitbox.fixed === 'boolean' ? { fixed: rawHitbox.fixed } : {}),
          },
        }
      : {}),
    levelMoves,
    abilities: stringArray(raw.abilities),
    maleRatio: normalizedMaleRatio,
    height: requireNumber(raw.height, `Species ${slug} height`),
    weight: requireNumber(raw.weight, `Species ${slug} weight`),
    evYield: {
      hp: numberOrDefault(rawEvYield.hp, 0),
      attack: numberOrDefault(rawEvYield.attack, 0),
      defence: numberOrDefault(rawEvYield.defence, 0),
      specialAttack: numberOrDefault(rawEvYield.special_attack, 0),
      specialDefence: numberOrDefault(rawEvYield.special_defence, 0),
      speed: numberOrDefault(rawEvYield.speed, 0),
    },
    experienceGroup: requireString(raw.experienceGroup, `Species ${slug} experienceGroup`),
    eggGroups: stringArray(raw.eggGroups),
    labels: stringArray(raw.labels),
    evolutions: Array.isArray(raw.evolutions) ? raw.evolutions : [],
  };
}

function resourcePathToModelFile(
  modelReference: string,
  folder: string,
  slug: string,
): { filePath: string; assetId: string; modelStem: string } {
  const modelName = modelReference.split(':').at(-1);
  if (!modelName) {
    throw new Error(`Species ${slug} has an invalid model reference.`);
  }
  const modelFile = modelName.endsWith('.json') ? modelName : `${modelName}.json`;
  const filePath = path.join(sourceAssetsRoot, 'bedrock/pokemon/models', folder, modelFile);
  if (!existsSync(filePath)) {
    throw new Error(`Species ${slug} references missing model: ${modelReference}`);
  }
  const modelStem = modelName.replace(/\.geo$/, '');
  return {
    filePath,
    assetId: sourceAssetId(`bedrock/pokemon/models/${folder}/${modelFile}`, `Species ${slug} model`),
    modelStem,
  };
}

function findAnimation(folder: string, slug: string, modelStem: string): string | null {
  const animationDirectory = path.join(sourceAssetsRoot, 'bedrock/pokemon/animations', folder);
  if (!existsSync(animationDirectory)) return null;
  const names = readdirSync(animationDirectory).filter((name) => name.endsWith('.animation.json')).sort();
  const preferred = [`${modelStem}.animation.json`, `${slug}.animation.json`]
    .find((name) => names.includes(name));
  const selected = preferred ?? names[0];
  if (!selected) return null;
  return sourceAssetId(
    `bedrock/pokemon/animations/${folder}/${selected}`,
    `Species ${slug} animation`,
  );
}

function getTextureData(value: unknown, context: string) {
  return resolveTexture(value, context);
}

function findResolverVariations(folder: string, slug: string) {
  const resolverDirectory = path.join(sourceAssetsRoot, 'bedrock/pokemon/resolvers', folder);
  if (!existsSync(resolverDirectory)) {
    throw new Error(`Species ${slug} has no Cobblemon resolver directory.`);
  }
  const variations: Array<{ aspects: string[]; value: JsonRecord; file: string }> = [];
  for (const name of readdirSync(resolverDirectory).filter((item) => item.endsWith('.json')).sort()) {
    const resolver = requireRecord(
      readJson(path.join(resolverDirectory, name)),
      `Species ${slug} resolver ${name}`,
    );
    if (!Array.isArray(resolver.variations)) continue;
    for (const value of resolver.variations) {
      const record = requireRecord(value, `Species ${slug} resolver variation`);
      variations.push({
        aspects: stringArray(record.aspects),
        value: record,
        file: name,
      });
    }
  }
  return variations;
}

function makeResolvedVariant(
  slug: string,
  folder: string,
  variation: JsonRecord,
  baseVariation?: JsonRecord,
): ResolvedVariant {
  const modelReference = typeof variation.model === 'string'
    ? variation.model
    : typeof baseVariation?.model === 'string'
      ? baseVariation.model
      : null;
  if (!modelReference) {
    throw new Error(`Species ${slug} has no default model reference.`);
  }
  const model = resourcePathToModelFile(modelReference, folder, slug);
  const animation = findAnimation(folder, slug, model.modelStem);
  const textureValue = variation.texture ?? baseVariation?.texture;
  const textureData = getTextureData(textureValue, `Species ${slug} texture`);
  const layerValue = variation.layers ?? baseVariation?.layers;

  return {
    model: model.assetId,
    animation,
    texture: textureData.texture,
    textureFrames: textureData.frames,
    textureFrameDuration: textureData.frameDuration,
    layers: parseLayers(layerValue, `Species ${slug}`),
  };
}

function containsPoseType(value: unknown, poseType: string): boolean {
  if (Array.isArray(value)) return value.some((entry) => containsPoseType(entry, poseType));
  if (!isRecord(value)) return false;
  if (stringArray(value.poseTypes).includes(poseType)) return true;
  return Object.values(value).some((entry) => containsPoseType(entry, poseType));
}

function resolveSpeciesAssets(slug: string, folder: string): SpeciesAssets {
  const variations = findResolverVariations(folder, slug);
  const base = variations.find((entry) => entry.aspects.length === 0 && typeof entry.value.model === 'string');
  if (!base) {
    throw new Error(`Species ${slug} has no base resolver with an explicit model.`);
  }
  const normal = makeResolvedVariant(slug, folder, base.value);
  const shinyEntry = variations.find((entry) => (
    entry.aspects.length === 1 &&
    entry.aspects[0] === 'shiny' &&
    (typeof entry.value.texture === 'string' || isRecord(entry.value.texture)) 
  ));
  const shiny = shinyEntry
    ? makeResolvedVariant(slug, folder, shinyEntry.value, base.value)
    : { ...normal, layers: [...normal.layers] };
  const poserName = typeof base.value.poser === 'string'
    ? base.value.poser.split(':').at(-1)
    : slug;
  const poserPath = poserName
    ? path.join(sourceAssetsRoot, 'bedrock/pokemon/posers', folder, `${poserName}.json`)
    : '';
  const hasHoverPose = Boolean(poserPath && existsSync(poserPath) && containsPoseType(readJson(poserPath), 'HOVER'));

  return { normal, shiny, airborne: hasHoverPose };
}

function loadEntries(): ImportEntry[] {
  if (!sourceRoot || !existsSync(sourceSpeciesRoot)) {
    throw new Error(
      'Pass the root of a Cobblemon checkout, for example: bun run import:cobblemon /path/to/cobblemon',
    );
  }
  const entries: ImportEntry[] = [];
  for (const generation of readdirSync(sourceSpeciesRoot).filter((name) => name.startsWith('generation')).sort()) {
    const generationPath = path.join(sourceSpeciesRoot, generation);
    for (const file of readdirSync(generationPath).filter((name) => name.endsWith('.json')).sort()) {
      const sourceFile = path.join(generationPath, file);
      const rawSpecies = requireRecord(readJson(sourceFile), `Species file ${file}`);
      if (rawSpecies.implemented !== true) continue;

      const slug = path.basename(file, '.json');
      const species = normalizeSpecies(slug, rawSpecies);
      const folder = `${String(species.dexNumber).padStart(4, '0')}_${slug}`;
      const modelFolder = path.join(sourceAssetsRoot, 'bedrock/pokemon/models', folder);
      const textureFolder = path.join(sourceAssetsRoot, 'textures/pokemon', folder);
      if (!existsSync(modelFolder) || !existsSync(textureFolder)) {
        throw new Error(`Species ${slug} is implemented but lacks a model or texture directory.`);
      }

      entries.push({
        sourceFile,
        generation,
        folder,
        species,
        assets: resolveSpeciesAssets(slug, folder),
      });
    }
  }
  entries.sort((a, b) => a.species.dexNumber - b.species.dexNumber || a.species.slug.localeCompare(b.species.slug));
  if (entries.length === 0) {
    throw new Error('Cobblemon source contains no implemented species entries.');
  }
  const slugs = new Set(entries.map((entry) => entry.species.slug));
  if (slugs.size !== entries.length) {
    throw new Error('Cobblemon source contains duplicate implemented species slugs.');
  }
  return entries;
}

function countSourceSpeciesDefinitions(): number {
  return readdirSync(sourceSpeciesRoot)
    .filter((name) => name.startsWith('generation'))
    .reduce((count, generation) => {
      const directory = path.join(sourceSpeciesRoot, generation);
      return count + readdirSync(directory).filter((file) => file.endsWith('.json')).length;
    }, 0);
}

function getVariantAssetIds(variant: ResolvedVariant): string[] {
  return [...new Set([
    variant.model,
    ...(variant.animation ? [variant.animation] : []),
    variant.texture,
    ...variant.textureFrames,
    ...variant.layers.flatMap((layer) => [layer.texture, ...layer.textureFrames]),
  ])];
}

function readPackedSourceAsset(assetId: string, slug: string): Buffer {
  const prefix = 'cobblemon:';
  if (!assetId.startsWith(prefix)) {
    throw new Error(`Species ${slug} asset ID is outside the Cobblemon source assets.`);
  }
  const relativePath = assetId.slice(prefix.length);
  const filePath = path.resolve(sourceAssetsRoot, relativePath);
  const resolvedRelativePath = path.relative(sourceAssetsRoot, filePath);
  if (resolvedRelativePath.startsWith('..') || path.isAbsolute(resolvedRelativePath)) {
    throw new Error(`Species ${slug} asset resolves outside the Cobblemon source assets.`);
  }
  if (!existsSync(filePath)) {
    throw new Error(`Species ${slug} references missing asset: ${assetId}`);
  }
  return readFileSync(filePath);
}

function writeSpeciesPacks(entries: ImportEntry[]) {
  rmSync(temporaryPackRoot, { recursive: true, force: true });
  mkdirSync(temporaryPackRoot, { recursive: true });

  try {
    for (const entry of entries) {
      const assetIds = [...new Set([
        ...getVariantAssetIds(entry.assets.normal),
        ...getVariantAssetIds(entry.assets.shiny),
      ])];
      const payloads = assetIds.map((assetId) => readPackedSourceAsset(assetId, entry.species.slug));
      const assets: Record<string, { offset: number; size: number; contentType: string }> = {};
      let offset = 0;
      for (let index = 0; index < assetIds.length; index += 1) {
        const assetId = assetIds[index];
        const payload = payloads[index];
        assets[assetId] = {
          offset,
          size: payload.length,
          contentType: assetId.endsWith('.png') ? 'image/png' : 'application/json',
        };
        offset += payload.length;
      }

      const header = Buffer.from(JSON.stringify({ version: 1, assets }), 'utf8');
      const prefix = Buffer.alloc(8);
      prefix.write('PVPK', 0, 'ascii');
      prefix.writeUInt32BE(header.length, 4);
      const pack = gzipSync(Buffer.concat([prefix, header, ...payloads]));
      writeFileSync(path.join(temporaryPackRoot, `${entry.species.slug}.pack.gz`), pack);
    }

    rmSync(targetPackRoot, { recursive: true, force: true });
    renameSync(temporaryPackRoot, targetPackRoot);
  } catch (error) {
    rmSync(temporaryPackRoot, { recursive: true, force: true });
    throw error;
  }
}

function writeSpeciesRegistry(entries: ImportEntry[]) {
  const list = entries.map((entry) => entry.species);
  const content = `// Generated from Cobblemon species JSONs. Regenerate with \`bun run import:cobblemon <checkout>\`.
export interface SpeciesDefinition {
  slug: string;
  dexNumber: number;
  name: string;
  primaryType: string;
  secondaryType: string | null;
  baseStats: {
    hp: number;
    attack: number;
    defence: number;
    specialAttack: number;
    specialDefence: number;
    speed: number;
  };
  catchRate: number;
  baseExperienceYield: number;
  baseScale?: number;
  hitbox?: { width: number; height: number; fixed?: boolean };
  levelMoves: { level: number; move: string }[];
  abilities: string[];
  maleRatio: number | null;
  height: number;
  weight: number;
  evYield: {
    hp: number;
    attack: number;
    defence: number;
    specialAttack: number;
    specialDefence: number;
    speed: number;
  };
  experienceGroup: string;
  eggGroups: string[];
  labels: string[];
  evolutions: unknown[];
}

export const SPECIES_LIST: SpeciesDefinition[] = ${JSON.stringify(list, null, 2)};

export const SPECIES_MAP: Record<string, SpeciesDefinition> = Object.fromEntries(
  SPECIES_LIST.map((species) => [species.slug, species]),
);
`;
  writeFileSync(targetRegistryPath, content);
}

function writeSpeciesAssets(entries: ImportEntry[]) {
  const content = `// Generated by scripts/import-cobblemon-assets.ts.
export interface ResolvedVariant {
  model: string;
  animation: string | null;
  texture: string;
  textureFrames: string[];
  textureFrameDuration: number;
  layers: Array<{
    name: string;
    texture: string;
    textureFrames: string[];
    textureFrameDuration: number;
    emissive: boolean;
  }>;
}

export interface SpeciesAssets {
  normal: ResolvedVariant;
  shiny: ResolvedVariant;
  airborne: boolean;
}

export const SPECIES_ASSETS: Record<string, SpeciesAssets> = ${JSON.stringify(
  Object.fromEntries(entries.map(({ species, assets }) => [species.slug, assets])),
  null,
  2,
)};
`;
  writeFileSync(targetAssetsManifestPath, content);
}

function main() {
  const entries = loadEntries();
  const sourceSpeciesDefinitionCount = countSourceSpeciesDefinitions();
  const sourceRevision = execFileSync('git', ['-C', sourceRoot, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  const importedFolders = new Set(entries.map((entry) => entry.folder));

  const sourceLicense = path.join(sourceRoot, 'LICENSE');
  if (existsSync(sourceLicense)) {
    mkdirSync(targetAssetsRoot, { recursive: true });
    cpSync(sourceLicense, path.join(targetAssetsRoot, 'LICENSE'));
  }
  writeSpeciesPacks(entries);
  writeSpeciesRegistry(entries);
  writeSpeciesAssets(entries);
  writeFileSync(
    path.join(targetAssetsRoot, 'source-manifest.json'),
    `${JSON.stringify({
      sourceRepository: 'https://gitlab.com/cable-mc/cobblemon',
      sourceRef: 'main',
      sourceRevision,
      importedImplementedSpecies: entries.length,
      sourceSpeciesDefinitions: sourceSpeciesDefinitionCount,
      missingSourceAnimations: entries
        .filter((entry) => entry.assets.normal.animation === null)
        .map((entry) => entry.species.slug),
      importedAssetDirectories: assetDirectories,
      sourceAssetFolders: [...importedFolders].length,
      assetPackFormat: 'gzip-pvpk-v1',
    }, null, 2)}\n`,
  );
  rmSync(targetSpeciesRoot, { recursive: true, force: true });
  rmSync(targetSourceAssetsRoot, { recursive: true, force: true });
  console.log(
    `Imported ${entries.length} implemented species from Cobblemon ${sourceRevision}; ` +
    `${entries.filter((entry) => entry.assets.normal.animation).length} have source animations.`,
  );
}

main();
