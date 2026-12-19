import { randomInt, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  BlockId,
  ChatMessage,
  WildSpawnEntity,
  WorldEnvironmentState,
} from '../src/game/types.ts';
import {
  DEFAULT_ENVIRONMENT,
  SEASONS_ORDER,
  WEATHERS_ORDER,
} from '../src/world/environment.ts';

export const WORLD_SAVE_VERSION = 1;

export interface SavedWorld {
  version: typeof WORLD_SAVE_VERSION;
  seed: number;
  blocks: Array<{ x: number; y: number; z: number; block: BlockId }>;
  wildSpawns: WildSpawnEntity[];
  chatHistory: ChatMessage[];
  environment: WorldEnvironmentState;
  nextWildSeq: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, context: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${context} must be an object.`);
  return value;
}

function requireString(value: unknown, context: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${context} must be a non-empty string.`);
  }
  return value;
}

function requireFiniteNumber(value: unknown, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${context} must be a finite number.`);
  }
  return value;
}

function requireInteger(value: unknown, context: string, minimum: number, maximum = Number.MAX_SAFE_INTEGER): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(`${context} must be an integer from ${minimum} to ${maximum}.`);
  }
  return value;
}

function requireArray(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${context} must be an array.`);
  return value;
}

function validateEnvironment(value: unknown): WorldEnvironmentState {
  const record = requireRecord(value, 'Saved world environment');
  const season = requireString(record.season, 'Saved world environment season');
  const weather = requireString(record.weather, 'Saved world environment weather');
  if (!SEASONS_ORDER.includes(season as WorldEnvironmentState['season'])) {
    throw new Error(`Saved world environment has an unknown season: ${season}`);
  }
  if (!WEATHERS_ORDER.includes(weather as WorldEnvironmentState['weather'])) {
    throw new Error(`Saved world environment has unknown weather: ${weather}`);
  }
  if (typeof record.autoCycle !== 'boolean') {
    throw new Error('Saved world environment autoCycle must be a boolean.');
  }
  return {
    timeMinutes: requireInteger(record.timeMinutes, 'Saved world timeMinutes', 0, 1439),
    dayCount: requireInteger(record.dayCount, 'Saved world dayCount', 1),
    season: season as WorldEnvironmentState['season'],
    weather: weather as WorldEnvironmentState['weather'],
    autoCycle: record.autoCycle,
  };
}

function isBlockId(value: number): value is BlockId {
  return value >= 0 && value <= 11;
}

function validateBlock(value: unknown, index: number): SavedWorld['blocks'][number] {
  const record = requireRecord(value, `Saved block ${index}`);
  const block = requireInteger(record.block, `Saved block ${index} ID`, 0, 11);
  if (!isBlockId(block)) {
    throw new Error(`Saved block ${index} has an unsupported block ID.`);
  }
  return {
    x: requireInteger(record.x, `Saved block ${index} x`, Number.MIN_SAFE_INTEGER),
    y: requireInteger(record.y, `Saved block ${index} y`, 2, 46),
    z: requireInteger(record.z, `Saved block ${index} z`, Number.MIN_SAFE_INTEGER),
    block,
  };
}

function validateWildSpawn(value: unknown, index: number): WildSpawnEntity {
  const record = requireRecord(value, `Saved wild spawn ${index}`);
  if (typeof record.shiny !== 'boolean') {
    throw new Error(`Saved wild spawn ${index} shiny must be a boolean.`);
  }
  return {
    id: requireString(record.id, `Saved wild spawn ${index} ID`),
    speciesSlug: requireString(record.speciesSlug, `Saved wild spawn ${index} species`),
    level: requireInteger(record.level, `Saved wild spawn ${index} level`, 1, 100),
    shiny: record.shiny,
    x: requireFiniteNumber(record.x, `Saved wild spawn ${index} x`),
    y: requireFiniteNumber(record.y, `Saved wild spawn ${index} y`),
    z: requireFiniteNumber(record.z, `Saved wild spawn ${index} z`),
    yaw: requireFiniteNumber(record.yaw, `Saved wild spawn ${index} yaw`),
    inBattleWith: null,
  };
}

function validateChatMessage(value: unknown, index: number): ChatMessage {
  const record = requireRecord(value, `Saved chat message ${index}`);
  if (record.system !== undefined && typeof record.system !== 'boolean') {
    throw new Error(`Saved chat message ${index} system must be a boolean.`);
  }
  return {
    id: requireString(record.id, `Saved chat message ${index} ID`),
    senderId: requireString(record.senderId, `Saved chat message ${index} sender ID`),
    senderName: requireString(record.senderName, `Saved chat message ${index} sender name`),
    text: requireString(record.text, `Saved chat message ${index} text`),
    timestamp: requireFiniteNumber(record.timestamp, `Saved chat message ${index} timestamp`),
    ...(record.system === undefined ? {} : { system: record.system }),
  };
}

function validateWorld(value: unknown): SavedWorld {
  const record = requireRecord(value, 'World save');
  if (record.version !== WORLD_SAVE_VERSION) {
    throw new Error(`Unsupported world save version: ${String(record.version)}`);
  }
  const blocks = requireArray(record.blocks, 'Saved world blocks').map(validateBlock);
  const blockKeys = new Set(blocks.map(({ x, y, z }) => `${x},${y},${z}`));
  if (blockKeys.size !== blocks.length) throw new Error('World save contains duplicate block coordinates.');

  const wildSpawns = requireArray(record.wildSpawns, 'Saved world wildSpawns').map(validateWildSpawn);
  const wildIds = new Set(wildSpawns.map(({ id }) => id));
  if (wildIds.size !== wildSpawns.length) throw new Error('World save contains duplicate wild spawn IDs.');

  const chatHistory = requireArray(record.chatHistory, 'Saved world chatHistory').map(validateChatMessage);
  if (chatHistory.length > 40) throw new Error('World save chat history exceeds 40 messages.');

  return {
    version: WORLD_SAVE_VERSION,
    seed: requireInteger(record.seed, 'Saved world seed', 1, 0x7fffffff),
    blocks,
    wildSpawns,
    chatHistory,
    environment: validateEnvironment(record.environment),
    nextWildSeq: requireInteger(record.nextWildSeq, 'Saved nextWildSeq', 1),
  };
}

function isMissingFileError(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT';
}

function createRandomSeed(): number {
  return randomInt(1, 0x7fffffff);
}

export async function saveWorld(filePath: string, world: SavedWorld): Promise<void> {
  const validatedWorld = validateWorld(world);
  await mkdir(dirname(filePath), { recursive: true });

  const temporaryPath = `${filePath}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(validatedWorld, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    });
    await rename(temporaryPath, filePath);
  } catch (error) {
    try {
      await unlink(temporaryPath);
    } catch (cleanupError) {
      if (!isMissingFileError(cleanupError)) {
        throw new AggregateError([error, cleanupError], `Could not write or clean up world save ${filePath}.`);
      }
    }
    throw error;
  }
}

export async function loadOrCreateWorld(
  filePath: string,
  seedFactory: () => number = createRandomSeed,
): Promise<{ world: SavedWorld; created: boolean }> {
  let contents: string;
  try {
    contents = await readFile(filePath, 'utf8');
  } catch (error) {
    if (!isMissingFileError(error)) {
      throw new Error(`Could not read world save ${filePath}.`, { cause: error });
    }
    const world = validateWorld({
      version: WORLD_SAVE_VERSION,
      seed: seedFactory(),
      blocks: [],
      wildSpawns: [],
      chatHistory: [],
      environment: { ...DEFAULT_ENVIRONMENT },
      nextWildSeq: 1,
    });
    await saveWorld(filePath, world);
    return { world, created: true };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contents) as unknown;
  } catch (error) {
    throw new Error(`World save ${filePath} contains invalid JSON.`, { cause: error });
  }
  return { world: validateWorld(parsed), created: false };
}
