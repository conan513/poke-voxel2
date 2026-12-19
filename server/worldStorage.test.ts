import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadOrCreateWorld, saveWorld } from './worldStorage';

async function withTemporarySave(run: (savePath: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(tmpdir(), 'poke-voxel-world-'));
  try {
    await run(path.join(directory, 'world.json'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('a missing world save creates a random-seed world and reloads it on the next startup', async () => {
  await withTemporarySave(async (savePath) => {
    const first = await loadOrCreateWorld(savePath, () => 87654321);
    const second = await loadOrCreateWorld(savePath, () => 12345678);

    assert.equal(first.created, true);
    assert.equal(first.world.seed, 87654321);
    assert.equal(second.created, false);
    assert.equal(second.world.seed, 87654321);
  });
});

test('world saves preserve placed blocks, wild spawns, chat, and environment', async () => {
  await withTemporarySave(async (savePath) => {
    const { world } = await loadOrCreateWorld(savePath, () => 42);
    world.blocks.push({ x: 8, y: 12, z: -4, block: 8 });
    world.wildSpawns.push({
      id: 'wild_1',
      speciesSlug: 'pikachu',
      level: 5,
      shiny: false,
      x: 3.5,
      y: 10,
      z: -2.5,
      yaw: 1.25,
      inBattleWith: 'disconnected-player',
    });
    world.chatHistory.push({
      id: 'message_1',
      senderId: 'trainer_1',
      senderName: 'Ash',
      text: 'Hello',
      timestamp: 100,
    });
    world.environment.weather = 'rain';
    await saveWorld(savePath, world);

    const loaded = await loadOrCreateWorld(savePath);
    assert.equal(loaded.created, false);
    assert.deepEqual(loaded.world.blocks, [{ x: 8, y: 12, z: -4, block: 8 }]);
    assert.equal(loaded.world.wildSpawns[0].inBattleWith, null);
    assert.equal(loaded.world.chatHistory[0].text, 'Hello');
    assert.equal(loaded.world.environment.weather, 'rain');
  });
});

test('a corrupt world save fails explicitly instead of being replaced with a new world', async () => {
  await withTemporarySave(async (savePath) => {
    await writeFile(savePath, '{invalid', 'utf8');
    await assert.rejects(loadOrCreateWorld(savePath), /contains invalid JSON/);
    assert.equal(await readFile(savePath, 'utf8'), '{invalid');
  });
});
