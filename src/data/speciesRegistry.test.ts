import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { SPECIES_ASSETS, type ResolvedVariant } from './speciesAssets';
import { SPECIES_LIST } from './speciesRegistry';

function getVariantAssetIds(variant: ResolvedVariant): string[] {
  return [...new Set([
    variant.model,
    ...(variant.animation ? [variant.animation] : []),
    variant.texture,
    ...variant.textureFrames,
    ...variant.layers.flatMap((layer) => [layer.texture, ...layer.textureFrames]),
  ])];
}

function readSpeciesPackAssets(slug: string): Record<string, { offset: number; size: number }> {
  const packPath = path.resolve(process.cwd(), `src/assets/cobblemon/packs/${slug}.pack.gz`);
  assert.ok(existsSync(packPath), `Missing packed assets for ${slug}`);
  const pack = gunzipSync(readFileSync(packPath));
  assert.equal(pack.toString('ascii', 0, 4), 'PVPK', `Invalid pack magic for ${slug}`);
  const headerLength = pack.readUInt32BE(4);
  const payloadOffset = 8 + headerLength;
  assert.ok(payloadOffset <= pack.length, `Truncated pack index for ${slug}`);

  const header: unknown = JSON.parse(pack.toString('utf8', 8, payloadOffset));
  assert.ok(typeof header === 'object' && header !== null);
  assert.ok('version' in header && header.version === 1);
  assert.ok('assets' in header && typeof header.assets === 'object' && header.assets !== null);
  const assets = header.assets as Record<string, { offset: number; size: number }>;

  for (const [url, entry] of Object.entries(assets)) {
    assert.ok(Number.isSafeInteger(entry.offset) && entry.offset >= 0, `Invalid offset for ${url}`);
    assert.ok(Number.isSafeInteger(entry.size) && entry.size >= 0, `Invalid size for ${url}`);
    assert.ok(payloadOffset + entry.offset + entry.size <= pack.length, `Invalid range for ${url}`);
  }
  return assets;
}

test('all imported species have complete per-species asset packs', () => {
  assert.equal(SPECIES_LIST.length, 905);
  assert.equal(Object.keys(SPECIES_ASSETS).length, SPECIES_LIST.length);

  for (const species of SPECIES_LIST) {
    const assets = SPECIES_ASSETS[species.slug];
    assert.ok(assets, `Missing asset manifest for ${species.slug}`);
    assert.equal(typeof assets.airborne, 'boolean', `Missing airborne metadata for ${species.slug}`);
    const packAssets = readSpeciesPackAssets(species.slug);
    for (const assetId of [
      ...getVariantAssetIds(assets.normal),
      ...getVariantAssetIds(assets.shiny),
    ]) {
      assert.ok(packAssets[assetId], `Missing packed asset for ${species.slug}: ${assetId}`);
    }
  }
});

test('source animation omissions are limited to the two unanimated Cobblemon entries', () => {
  const missing = SPECIES_LIST
    .filter((species) => SPECIES_ASSETS[species.slug].normal.animation === null)
    .map((species) => species.slug)
    .sort();
  assert.deepEqual(missing, ['bounsweet', 'pyukumuku']);
});

test('airborne species metadata follows Cobblemon hover poses', () => {
  assert.equal(SPECIES_ASSETS.abra.airborne, true);
  assert.equal(SPECIES_ASSETS.kakuna.airborne, true);
  assert.equal(SPECIES_ASSETS.garchomp.airborne, true);
  assert.equal(SPECIES_ASSETS.raichu.airborne, false);
  assert.equal(SPECIES_ASSETS.snorlax.airborne, false);
});
