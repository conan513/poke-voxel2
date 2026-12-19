import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type BiomeFamily =
  | 'badlands'
  | 'beach'
  | 'cave'
  | 'desert'
  | 'end'
  | 'forest'
  | 'highlands'
  | 'jungle'
  | 'magical'
  | 'meadow'
  | 'mushroom'
  | 'nether'
  | 'ocean'
  | 'plains'
  | 'river'
  | 'savanna'
  | 'sky'
  | 'snowy'
  | 'space'
  | 'spooky'
  | 'swamp'
  | 'taiga'
  | 'volcanic'
  | 'other';

interface BiomeDefinition {
  id: string;
  family: BiomeFamily;
  tags: string[];
}

interface BiomeTagFile {
  values: Array<string | { id: string; required?: boolean }>;
}

const VANILLA_BIOME_IDS = [
  'minecraft:badlands',
  'minecraft:bamboo_jungle',
  'minecraft:basalt_deltas',
  'minecraft:beach',
  'minecraft:birch_forest',
  'minecraft:cherry_grove',
  'minecraft:cold_ocean',
  'minecraft:crimson_forest',
  'minecraft:dark_forest',
  'minecraft:deep_cold_ocean',
  'minecraft:deep_dark',
  'minecraft:deep_frozen_ocean',
  'minecraft:deep_lukewarm_ocean',
  'minecraft:deep_ocean',
  'minecraft:desert',
  'minecraft:dripstone_caves',
  'minecraft:end_barrens',
  'minecraft:end_highlands',
  'minecraft:end_midlands',
  'minecraft:eroded_badlands',
  'minecraft:flower_forest',
  'minecraft:forest',
  'minecraft:frozen_ocean',
  'minecraft:frozen_peaks',
  'minecraft:frozen_river',
  'minecraft:grove',
  'minecraft:ice_spikes',
  'minecraft:jagged_peaks',
  'minecraft:jungle',
  'minecraft:lukewarm_ocean',
  'minecraft:lush_caves',
  'minecraft:mangrove_swamp',
  'minecraft:meadow',
  'minecraft:mushroom_fields',
  'minecraft:nether_wastes',
  'minecraft:ocean',
  'minecraft:old_growth_birch_forest',
  'minecraft:old_growth_pine_taiga',
  'minecraft:old_growth_spruce_taiga',
  'minecraft:plains',
  'minecraft:river',
  'minecraft:savanna',
  'minecraft:savanna_plateau',
  'minecraft:small_end_islands',
  'minecraft:snowy_beach',
  'minecraft:snowy_plains',
  'minecraft:snowy_slopes',
  'minecraft:snowy_taiga',
  'minecraft:soul_sand_valley',
  'minecraft:sparse_jungle',
  'minecraft:stony_peaks',
  'minecraft:stony_shore',
  'minecraft:sunflower_plains',
  'minecraft:swamp',
  'minecraft:taiga',
  'minecraft:the_end',
  'minecraft:the_void',
  'minecraft:warm_ocean',
  'minecraft:warped_forest',
  'minecraft:windswept_forest',
  'minecraft:windswept_gravelly_hills',
  'minecraft:windswept_hills',
  'minecraft:windswept_savanna',
  'minecraft:wooded_badlands',
] as const;

const projectRoot = process.cwd();
const sourceRoot = process.argv[2] ? path.resolve(process.argv[2]) : '';
const sourceTagsRoot = path.join(
  sourceRoot,
  'common/src/main/resources/data/cobblemon/tags/worldgen/biome',
);
const targetPath = path.join(projectRoot, 'src/data/cobblemonBiomes.ts');

function listJsonFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listJsonFiles(fullPath);
    return entry.isFile() && entry.name.endsWith('.json') ? [fullPath] : [];
  });
}

function readTagFile(filePath: string): BiomeTagFile {
  const raw: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
  if (typeof raw !== 'object' || raw === null || !('values' in raw) || !Array.isArray(raw.values)) {
    throw new Error(`Biome tag ${filePath} must contain a values array.`);
  }
  const values = raw.values.map((entry) => {
    if (typeof entry === 'string') return entry;
    if (
      typeof entry === 'object' &&
      entry !== null &&
      'id' in entry &&
      typeof entry.id === 'string'
    ) return entry.id;
    throw new Error(`Biome tag ${filePath} contains an invalid entry.`);
  });
  return { values };
}

function getBiomeFamily(id: string, tags: Set<string>): BiomeFamily {
  const has = (tag: string) => tags.has(`cobblemon:${tag}`);
  const namespace = id.split(':', 1)[0];
  const pathName = id.split(':').at(-1) ?? id;

  if (namespace === 'space' || namespace === 'stellaris' || has('space/is_space')) return 'space';
  if (
    tags.has('cobblemon:nether/is_overgrowth') ||
    [...tags].some((tag) => tag.startsWith('cobblemon:nether/')) ||
    ['betternether', 'incendium', 'netherdescent', 'gardens_of_the_dead'].includes(namespace)
  ) return 'nether';
  if (has('is_end') || namespace === 'endercon' || /(^|_)end($|_)/.test(pathName)) return 'end';
  if (has('is_ocean') || has('is_deep_ocean')) return 'ocean';
  if (has('is_river') || pathName.includes('river')) return 'river';
  if (has('is_beach') || has('is_coast') || pathName.includes('beach') || pathName.includes('shore')) return 'beach';
  if (has('is_swamp') || pathName.includes('swamp') || pathName.includes('marsh') || pathName.includes('bog')) return 'swamp';
  if (has('is_jungle') || pathName.includes('jungle')) return 'jungle';
  if (has('is_mushroom') || pathName.includes('mushroom') || pathName.includes('fung')) return 'mushroom';
  if (has('is_badlands') || pathName.includes('badland') || pathName.includes('mesa')) return 'badlands';
  if (has('is_desert') || has('is_arid') || has('is_sandy') || pathName.includes('desert') || pathName.includes('dune')) return 'desert';
  if (has('is_savanna') || pathName.includes('savanna')) return 'savanna';
  if (has('is_volcanic') || pathName.includes('volcan')) return 'volcanic';
  if (has('is_sky') || pathName.includes('skyroot') || pathName.startsWith('skylands')) return 'sky';
  if (
    has('is_freezing') ||
    has('is_frozen_ocean') ||
    has('is_glacial') ||
    has('is_snowy') ||
    has('is_tundra') ||
    pathName.includes('snow') ||
    pathName.includes('frozen') ||
    pathName.includes('glacial') ||
    pathName.includes('ice_')
  ) return 'snowy';
  if (has('is_taiga') || pathName.includes('taiga')) return 'taiga';
  if (
    has('is_mountain') ||
    has('is_highlands') ||
    has('is_hills') ||
    has('is_peak') ||
    has('is_plateau') ||
    pathName.includes('mountain') ||
    pathName.includes('peak') ||
    pathName.includes('highland') ||
    pathName.includes('cliff')
  ) return 'highlands';
  if (has('is_magical') || pathName.includes('mystic') || pathName.includes('magical')) return 'magical';
  if (has('is_spooky') || pathName.includes('spooky') || pathName.includes('haunted')) return 'spooky';
  if (has('is_forest') || pathName.includes('forest') || pathName.includes('woods') || pathName.includes('grove')) return 'forest';
  if (has('is_floral') || has('is_cherry_blossom') || pathName.includes('meadow') || pathName.includes('flower')) return 'meadow';
  if (has('is_plains') || has('is_grassland') || pathName.includes('plains') || pathName.includes('grassland')) return 'plains';
  if (has('is_cave') || has('is_dripstone') || has('is_lush') || pathName.includes('cave') || pathName.includes('cavern')) return 'cave';
  if (has('is_island') || has('is_tropical_island') || pathName.includes('island')) return 'beach';
  return 'other';
}

function main() {
  if (!sourceRoot || !existsSync(sourceTagsRoot)) {
    throw new Error(
      'Pass a Cobblemon source checkout containing common/src/main/resources/data/cobblemon/tags/worldgen/biome.',
    );
  }

  const tagFiles = listJsonFiles(sourceTagsRoot);
  if (tagFiles.length === 0) {
    throw new Error(`Cobblemon biome tag directory is empty: ${sourceTagsRoot}`);
  }
  const tagValues = new Map<string, string[]>();
  for (const file of tagFiles) {
    const tag = path.relative(sourceTagsRoot, file).split(path.sep).join('/').replace(/\.json$/, '');
    tagValues.set(tag, readTagFile(file).values.map((entry) => (
      typeof entry === 'string' ? entry : entry.id
    )));
  }

  const resolvedTags = new Map<string, Set<string>>();
  function resolveTag(tag: string, active = new Set<string>()): Set<string> {
    if (resolvedTags.has(tag)) return resolvedTags.get(tag)!;
    if (active.has(tag)) throw new Error(`Cobblemon biome tags contain a cycle at ${tag}.`);
    const values = tagValues.get(tag);
    if (!values) return new Set();
    const nextActive = new Set(active).add(tag);
    const resolved = new Set<string>();
    for (const value of values) {
      if (value.startsWith('#cobblemon:')) {
        const nestedTag = value.slice('#cobblemon:'.length);
        for (const id of resolveTag(nestedTag, nextActive)) resolved.add(id);
      } else if (!value.startsWith('#')) {
        resolved.add(value);
      }
    }
    resolvedTags.set(tag, resolved);
    return resolved;
  }

  const ids = new Set<string>(VANILLA_BIOME_IDS);
  const memberships = new Map<string, Set<string>>();
  for (const tag of tagValues.keys()) {
    for (const id of resolveTag(tag)) {
      ids.add(id);
      const tags = memberships.get(id) ?? new Set<string>();
      tags.add(`cobblemon:${tag}`);
      memberships.set(id, tags);
    }
  }

  const biomes: BiomeDefinition[] = [...ids]
    .sort((a, b) => a.localeCompare(b))
    .map((id) => {
      const tags = memberships.get(id) ?? new Set<string>();
      return {
        id,
        family: getBiomeFamily(id, tags),
        tags: [...tags].sort(),
      };
    });

  const sourceRevision = execFileSync('git', ['-C', sourceRoot, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  const content = `// Generated from Cobblemon biome tags and Minecraft 1.21.1 biome registry.
// Regenerate with \`bun run import:biomes <checkout>\`.
export type BiomeFamily =
  | 'badlands' | 'beach' | 'cave' | 'desert' | 'end' | 'forest' | 'highlands'
  | 'jungle' | 'magical' | 'meadow' | 'mushroom' | 'nether' | 'ocean' | 'other'
  | 'plains' | 'river' | 'savanna' | 'sky' | 'snowy' | 'space' | 'spooky'
  | 'swamp' | 'taiga' | 'volcanic';

export interface CobblemonBiomeDefinition {
  id: string;
  family: BiomeFamily;
  tags: string[];
}

export const COBBLEMON_BIOME_SOURCE_REVISION = '${sourceRevision}';
export const COBBLEMON_BIOMES = ${JSON.stringify(biomes, null, 2)} as const satisfies readonly CobblemonBiomeDefinition[];
export type BiomeId = (typeof COBBLEMON_BIOMES)[number]['id'];
`;

  mkdirSync(path.dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, content);
  console.log(`Generated ${biomes.length} biome definitions from Cobblemon ${sourceRevision}.`);
}

main();
