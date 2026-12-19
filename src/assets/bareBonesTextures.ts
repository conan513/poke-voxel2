import allium from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/allium.png';
import amethystBlock from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/amethyst_block.png';
import buddingAmethyst from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/budding_amethyst.png';
import cobblestone from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/cobblestone.png';
import dirt from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/dirt.png';
import grassBlockSide from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/grass_block_side.png';
import grassBlockTop from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/grass_block_top.png';
import oakLeaves from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/oak_leaves.png';
import oakLog from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/oak_log.png';
import oakLogTop from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/oak_log_top.png';
import sand from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/sand.png';
import shortGrass from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/short_grass.png';
import stone from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/stone.png';
import waterStill from '../../resources/Bare Bones 1.21.11/assets/minecraft/textures/block/water_still.png';

export const BARE_BONES_TEXTURES = {
  grassTop: grassBlockTop,
  grassSide: grassBlockSide,
  dirt,
  stone,
  sand,
  water: waterStill,
  logSide: oakLog,
  logTop: oakLogTop,
  leaves: oakLeaves,
  cobblestone,
  altarSide: amethystBlock,
  altarTop: buddingAmethyst,
  tallGrass: shortGrass,
  flower: allium,
  hotbarGrass: grassBlockSide,
  hotbarStone: stone,
  hotbarWood: oakLog,
} as const;
