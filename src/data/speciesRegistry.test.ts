import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SPECIES_ASSETS } from './speciesAssets';
import { SPECIES_LIST } from './speciesRegistry';

function localAssetPath(url: string): string {
  assert.ok(url.startsWith('/src/'), `Expected a Vite source asset path, got ${url}`);
  return path.resolve(process.cwd(), url.slice(1));
}

test('all imported species have their source model and base texture', () => {
  assert.equal(SPECIES_LIST.length, 905);
  assert.equal(Object.keys(SPECIES_ASSETS).length, SPECIES_LIST.length);

  for (const species of SPECIES_LIST) {
    const assets = SPECIES_ASSETS[species.slug];
    assert.ok(assets, `Missing asset manifest for ${species.slug}`);
    assert.equal(typeof assets.airborne, 'boolean', `Missing airborne metadata for ${species.slug}`);
    assert.ok(existsSync(localAssetPath(assets.normal.model)), `Missing model for ${species.slug}`);
    assert.ok(existsSync(localAssetPath(assets.normal.texture)), `Missing texture for ${species.slug}`);
    assert.ok(existsSync(localAssetPath(assets.shiny.model)), `Missing shiny model for ${species.slug}`);
    assert.ok(existsSync(localAssetPath(assets.shiny.texture)), `Missing shiny texture for ${species.slug}`);
    for (const texture of [...assets.normal.textureFrames, ...assets.shiny.textureFrames]) {
      assert.ok(existsSync(localAssetPath(texture)), `Missing animated texture frame for ${species.slug}`);
    }
    for (const layer of [...assets.normal.layers, ...assets.shiny.layers]) {
      assert.ok(existsSync(localAssetPath(layer.texture)), `Missing ${layer.name} layer for ${species.slug}`);
      for (const texture of layer.textureFrames) {
        assert.ok(existsSync(localAssetPath(texture)), `Missing ${layer.name} texture frame for ${species.slug}`);
      }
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
