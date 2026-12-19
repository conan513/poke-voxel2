# Poke Voxel

A browser-based voxel Pokémon prototype built with React, Three.js, and TypeScript.

## Cobblemon content

The imported roster and assets are generated from the Cobblemon source checkout. The current import includes the 905 species marked `implemented: true` in its source data, with their models, textures, animations, resolver-selected shiny variants, and texture layers. Each species' assets are stored in one compressed pack and loaded on demand. Bounsweet and Pyukumuku do not have source animation files; 120 other species in that source revision are not marked implemented and have no complete model/texture set.

The import preserves the source license. Source revision and import counts are recorded in [the source manifest](./src/assets/cobblemon/source/source-manifest.json).

To regenerate the data and assets from a Cobblemon checkout:

```sh
bun run import:cobblemon /path/to/cobblemon
bun run import:biomes /path/to/cobblemon
```

Species, asset, and biome catalogs are generated in `src/data/`; compressed per-species packs are stored under `src/assets/cobblemon/packs/` and loaded on demand by the game. The biome catalog includes vanilla Minecraft 1.21.1 biomes and optional modded biome IDs present in Cobblemon's biome tags. A production build copies these assets into the output.

Biome families now use distinct terrain silhouettes, ground and foliage palettes, tree shapes, and family-specific vegetation. Additional ferns, coral, lilies, crystal growths, boulders, flower patches, and other details vary by biome. Seeded landmarks and solid, biome-themed structures such as cottages, temples, watchtowers, ruins, treehouses, and reefs are generated consistently across chunk boundaries. Biome regions are substantially larger, with ambient particle fields extending across the surrounding landscape; fireflies, petals, spores, dust, mist, embers, bubbles, and other effects vary by biome. Rain and snow remain separate weather effects.

Minecraft world-block textures and hotbar block icons are sourced from the locally provided Bare Bones 1.21.11 pack under `resources/`. Cobblemon species and Poké Ball assets remain sourced from Cobblemon because Bare Bones does not include them.

## Development

```sh
bun install
bun run dev
```

Run `bun run lint`, `bun test`, and `bun run build` to validate the project.

## Local setup and launch

On Linux or macOS, install [Bun](https://bun.sh), then run:

```sh
./setup.sh
./start.sh
```

The setup script installs locked dependencies and builds the production app. The launch script starts the production server; it listens on port `3000` by default. To use another port, set `PORT`, for example `PORT=8080 ./start.sh`. For development with hot reload, use `bun run dev`.

The server loads the saved world from `worlds/default.json` on startup. If no save exists, it creates a world with a cryptographically random seed and saves it there. Blocks, wild Pokémon, chat history, and environment state are persisted automatically and on graceful shutdown. Set `WORLD_SAVE_PATH` to use another save file; relative paths are resolved from the project directory. Invalid save files stop startup rather than being overwritten.
