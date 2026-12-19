import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  BlockId,
  ChatMessage,
  ClientToServerMessage,
  PokemonInstance,
  RemotePlayerState,
  ServerToClientMessage,
  WildSpawnEntity,
  WildWorldPosition,
  WorldEnvironmentState,
} from './src/game/types.ts';
import { SPECIES_ASSETS } from './src/data/speciesAssets.ts';
import { DEFAULT_ENVIRONMENT, advanceEnvironmentState } from './src/world/environment.ts';
import {
  loadOrCreateWorld,
  saveWorld,
  WORLD_SAVE_VERSION,
  type SavedWorld,
} from './server/worldStorage.ts';
import {
  WORLD_SEED,
  blockKey,
  getBiomeAt,
  getTerrainHeight,
  getWildPoolForBiome,
} from './src/world/terrain.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';
const worldSavePath = path.resolve(
  __dirname,
  process.env.WORLD_SAVE_PATH || path.join('worlds', 'default.json'),
);

interface ClientSession {
  id: string;
  ws: WebSocket;
  player: RemotePlayerState | null;
  pvpPendingPokemon?: PokemonInstance;
}

interface WildMotionState {
  originX: number;
  originZ: number;
  targetX: number;
  targetZ: number;
  wanderTimer: number;
  flightPhase: number;
}

const clients = new Map<string, ClientSession>();
const blockOverrides = new Map<string, { x: number; y: number; z: number; block: BlockId }>();
const wildSpawns = new Map<string, WildSpawnEntity>();
const wildMotion = new Map<string, WildMotionState>();
const chatHistory: ChatMessage[] = [
  {
    id: 'sys_welcome',
    senderId: 'system',
    senderName: 'CobbleCraft',
    text: 'Üdv a végtelen Cobblemon világban! Nyomj E-t egy vad lény mellett a harchoz, vagy Q-t Pokélabda dobásához.',
    timestamp: Date.now(),
    system: true,
  },
];

let nextPlayerSeq = 1;
let nextWildSeq = 1;
let worldEnvironment: WorldEnvironmentState = { ...DEFAULT_ENVIRONMENT };
let worldSeed = WORLD_SEED;
let worldSaveQueue: Promise<void> = Promise.resolve();
let worldSaveTimer: ReturnType<typeof setTimeout> | null = null;

function createWorldSnapshot(): SavedWorld {
  return {
    version: WORLD_SAVE_VERSION,
    seed: worldSeed,
    blocks: Array.from(blockOverrides.values()),
    wildSpawns: Array.from(wildSpawns.values(), (wild) => ({ ...wild, inBattleWith: null })),
    chatHistory: [...chatHistory],
    environment: { ...worldEnvironment },
    nextWildSeq,
  };
}

function queueWorldSave(): Promise<void> {
  const snapshot = createWorldSnapshot();
  const saveAttempt = worldSaveQueue.then(() => saveWorld(worldSavePath, snapshot));
  worldSaveQueue = saveAttempt.then(() => undefined, () => undefined);
  return saveAttempt;
}

function scheduleWorldSave() {
  if (worldSaveTimer !== null) clearTimeout(worldSaveTimer);
  worldSaveTimer = setTimeout(() => {
    worldSaveTimer = null;
    void queueWorldSave().catch((error: unknown) => {
      console.error(`Failed to save world at ${worldSavePath}:`, error);
    });
  }, 500);
}

function applyWorldSave(world: SavedWorld) {
  worldSeed = world.seed;
  blockOverrides.clear();
  for (const block of world.blocks) {
    blockOverrides.set(blockKey(block.x, block.y, block.z), block);
  }
  wildSpawns.clear();
  wildMotion.clear();
  for (const wild of world.wildSpawns) {
    const restoredWild = { ...wild, inBattleWith: null };
    wildSpawns.set(restoredWild.id, restoredWild);
    trackWildMotion(restoredWild);
  }
  chatHistory.splice(0, chatHistory.length, ...world.chatHistory);
  worldEnvironment = { ...world.environment };
  nextWildSeq = world.nextWildSeq;
}

function registerShutdownHandlers(
  server: http.Server,
  wss: WebSocketServer,
  intervals: Array<ReturnType<typeof setInterval>>,
) {
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const interval of intervals) clearInterval(interval);
    if (worldSaveTimer !== null) {
      clearTimeout(worldSaveTimer);
      worldSaveTimer = null;
    }
    for (const client of clients.values()) {
      client.ws.close(1001, 'Server shutting down');
    }
    wss.close();
    server.close((error) => {
      if (error) {
        console.error(`Error closing server after ${signal}:`, error);
        process.exitCode = 1;
      }
    });
    void queueWorldSave()
      .then(() => console.log(`Saved world to ${worldSavePath} before shutdown.`))
      .catch((error: unknown) => {
        console.error(`Could not save world to ${worldSavePath} before shutdown:`, error);
        process.exitCode = 1;
      });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

function trackWildMotion(wild: WildSpawnEntity) {
  wildMotion.set(wild.id, {
    originX: wild.x,
    originZ: wild.z,
    targetX: wild.x,
    targetZ: wild.z,
    wanderTimer: Math.random() * 3,
    flightPhase: Math.random() * Math.PI * 2,
  });
}

function pickWeightedSpecies(biome: ReturnType<typeof getBiomeAt>) {
  const pool = getWildPoolForBiome(biome);
  const total = pool.reduce((acc, item) => acc + item.weight, 0);
  let r = Math.random() * total;
  for (const item of pool) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return pool[0];
}

function spawnWildNear(cx: number, cz: number, fixedSlug?: string): WildSpawnEntity {
  const angle = Math.random() * Math.PI * 2;
  const dist = 6 + Math.random() * 18;
  const x = Math.round(cx + Math.cos(angle) * dist) + 0.5;
  const z = Math.round(cz + Math.sin(angle) * dist) + 0.5;
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  const y = getTerrainHeight(bx, bz, worldSeed) + 1;
  const biome = getBiomeAt(bx, bz, worldSeed);
  const picked = pickWeightedSpecies(biome);
  const slug = fixedSlug ?? picked.slug;
  const level =
    picked.minLv + Math.floor(Math.random() * (picked.maxLv - picked.minLv + 1));

  const entity: WildSpawnEntity = {
    id: `wild_${nextWildSeq++}`,
    speciesSlug: slug,
    level,
    shiny: Math.random() < 0.04,
    x,
    y,
    z,
    yaw: Math.random() * Math.PI * 2,
    inBattleWith: null,
  };
  wildSpawns.set(entity.id, entity);
  trackWildMotion(entity);
  return entity;
}

function ensureInitialWildSpawns() {
  if (wildSpawns.size > 0) return;
  const starterMeadowSpawns: Array<{ slug: string; x: number; z: number; level: number }> = [
    { slug: 'pikachu', x: -5.5, z: -4.5, level: 4 },
    { slug: 'pidgey', x: 5.5, z: -2.5, level: 3 },
    { slug: 'eevee', x: -4.5, z: 6.5, level: 5 },
    { slug: 'rattata', x: 6.5, z: 5.5, level: 3 },
    { slug: 'bulbasaur', x: -8.5, z: -11.5, level: 5 },
    { slug: 'charmander', x: 11.5, z: -10.5, level: 5 },
    { slug: 'squirtle', x: 9.5, z: 9.5, level: 5 },
    { slug: 'jigglypuff', x: -12.5, z: 2.5, level: 4 },
  ];
  for (const s of starterMeadowSpawns) {
    const id = `wild_${nextWildSeq++}`;
    const y = getTerrainHeight(Math.floor(s.x), Math.floor(s.z), worldSeed) + 1;
    const spawn: WildSpawnEntity = {
      id,
      speciesSlug: s.slug,
      level: s.level,
      shiny: false,
      x: s.x,
      y,
      z: s.z,
      yaw: Math.random() * Math.PI * 2,
      inBattleWith: null,
    };
    wildSpawns.set(id, spawn);
    trackWildMotion(spawn);
  }
  while (wildSpawns.size < 14) {
    spawnWildNear(0, 0);
  }
}

function broadcast(msg: ServerToClientMessage, excludeId?: string) {
  const payload = JSON.stringify(msg);
  for (const [id, client] of clients.entries()) {
    if (id === excludeId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function send(client: ClientSession, msg: ServerToClientMessage) {
  if (client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify(msg));
  }
}

function maintainWildPopulation() {
  const activePlayers = Array.from(clients.values())
    .map((c) => c.player)
    .filter((p): p is RemotePlayerState => Boolean(p));

  const targetCount = Math.min(28, Math.max(14, activePlayers.length * 8 + 10));
  let changed = false;

  // Despawn wilds very far from all players (except starter clearing)
  if (activePlayers.length > 0) {
    for (const [id, w] of wildSpawns.entries()) {
      if (w.inBattleWith) continue;
      const nearOrigin = Math.hypot(w.x, w.z) < 22;
      const nearAny = activePlayers.some((p) => Math.hypot(p.x - w.x, p.z - w.z) < 55);
      if (!nearOrigin && !nearAny) {
        wildSpawns.delete(id);
        wildMotion.delete(id);
        changed = true;
      }
    }
  }

  while (wildSpawns.size < targetCount) {
    const anchor =
      activePlayers.length > 0
        ? activePlayers[Math.floor(Math.random() * activePlayers.length)]
        : { x: 0, z: 0 };
    spawnWildNear(anchor.x, anchor.z);
    changed = true;
  }

  if (changed) {
    broadcast({ type: 'wild:sync', wildSpawns: Array.from(wildSpawns.values()) });
    scheduleWorldSave();
  }
}

function updateWildPositions() {
  const positions: WildWorldPosition[] = [];
  const dt = 0.1;
  const time = Date.now() / 1000;
  for (const [id, wild] of wildSpawns) {
    const motion = wildMotion.get(id);
    if (!motion || wild.inBattleWith) {
      positions.push({ id, x: wild.x, y: wild.y, z: wild.z, yaw: wild.yaw });
      continue;
    }

    motion.wanderTimer -= dt;
    if (motion.wanderTimer <= 0) {
      motion.wanderTimer = 2.5 + Math.random() * 3.5;
      const angle = Math.random() * Math.PI * 2;
      const distance = 1.5 + Math.random() * 3.5;
      motion.targetX = motion.originX + Math.cos(angle) * distance;
      motion.targetZ = motion.originZ + Math.sin(angle) * distance;
    }

    const dx = motion.targetX - wild.x;
    const dz = motion.targetZ - wild.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0.2) {
      const step = Math.min(distance, dt * 1.45);
      wild.x += (dx / distance) * step;
      wild.z += (dz / distance) * step;
      wild.yaw = Math.atan2(-dx, -dz);
    }
    const groundY = getTerrainHeight(Math.floor(wild.x), Math.floor(wild.z), worldSeed) + 1;
    wild.y = groundY + (SPECIES_ASSETS[wild.speciesSlug]?.airborne
      ? 1.4 + Math.sin(time * 0.9 + motion.flightPhase) * 0.35
      : 0);
    positions.push({ id, x: wild.x, y: wild.y, z: wild.z, yaw: wild.yaw });
  }
  if (positions.length > 0) {
    broadcast({ type: 'wild:positions', positions });
  }
}

async function startServer() {
  const loadedWorld = await loadOrCreateWorld(worldSavePath);
  if (loadedWorld.created) {
    loadedWorld.world.chatHistory = [...chatHistory];
  }
  applyWorldSave(loadedWorld.world);
  ensureInitialWildSpawns();
  await queueWorldSave();
  console.log(
    `${loadedWorld.created ? 'Generated new' : 'Loaded existing'} world ` +
    `(seed ${worldSeed}) at ${worldSavePath}.`,
  );

  const intervals = [
    setInterval(maintainWildPopulation, 5000),
    setInterval(updateWildPositions, 100),
    setInterval(() => {
      void queueWorldSave().catch((error: unknown) => {
        console.error(`Failed to save world at ${worldSavePath}:`, error);
      });
    }, 30_000),
    setInterval(() => {
      if (!worldEnvironment.autoCycle) return;
      const step = advanceEnvironmentState(worldEnvironment, 1);
      worldEnvironment = step.next;
      if (step.dayWrapped || step.seasonChanged) {
        broadcast({ type: 'world:environmentUpdated', environment: worldEnvironment });
        scheduleWorldSave();
      }
    }, 1000),
  ];

  const app = express();
  app.use(express.json());
  const server = http.createServer(app);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      players: Array.from(clients.values()).filter((c) => c.player).length,
      wildSpawns: wildSpawns.size,
    });
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws) => {
    const playerId = `trainer_${nextPlayerSeq++}`;
    const session: ClientSession = { id: playerId, ws, player: null };
    clients.set(playerId, session);

    ws.on('message', (raw) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientToServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'player:join': {
          const cleanName = String(msg.name || 'Edző').trim().slice(0, 20) || 'Edző';
          const player: RemotePlayerState = {
            id: playerId,
            name: cleanName,
            color: msg.color || '#2563eb',
            x: msg.x,
            y: msg.y,
            z: msg.z,
            yaw: 0,
            activeSpecies: msg.activeSpecies || 'bulbasaur',
            activeShiny: Boolean(msg.activeShiny),
            inBattle: false,
            companion: msg.companion,
          };
          session.player = player;

          send(session, {
            type: 'world:init',
            playerId,
            protocolVersion: 2,
            seed: worldSeed,
            players: Array.from(clients.values())
              .map((c) => c.player)
              .filter((p): p is RemotePlayerState => Boolean(p)),
            blocks: Array.from(blockOverrides.values()),
            wildSpawns: Array.from(wildSpawns.values()),
            chatHistory: chatHistory.slice(-25),
            environment: worldEnvironment,
          });

          broadcast({ type: 'player:joined', player }, playerId);

          const sysMsg: ChatMessage = {
            id: `sys_${Date.now()}_${playerId}`,
            senderId: 'system',
            senderName: 'Rendszer',
            text: `${cleanName} csatlakozott a világhoz.`,
            timestamp: Date.now(),
            system: true,
          };
          chatHistory.push(sysMsg);
          if (chatHistory.length > 40) chatHistory.shift();
          scheduleWorldSave();
          broadcast({ type: 'chat:message', message: sysMsg });
          break;
        }

        case 'player:move': {
          if (!session.player) return;
          session.player.x = msg.x;
          session.player.y = msg.y;
          session.player.z = msg.z;
          session.player.yaw = msg.yaw;
          session.player.activeSpecies = msg.activeSpecies;
          session.player.activeShiny = msg.activeShiny;
          session.player.inBattle = msg.inBattle;
          session.player.companion = msg.companion;
          broadcast({ type: 'player:updated', player: session.player }, playerId);
          break;
        }

        case 'world:setBlock': {
          const bx = Math.floor(msg.x);
          const by = Math.floor(msg.y);
          const bz = Math.floor(msg.z);
          if (by <= 1 || by >= 47) return;
          const k = blockKey(bx, by, bz);
          blockOverrides.set(k, { x: bx, y: by, z: bz, block: msg.block });
          scheduleWorldSave();
          broadcast({ type: 'world:blockUpdated', x: bx, y: by, z: bz, block: msg.block }, playerId);
          break;
        }

        case 'world:setEnvironment': {
          if (!msg.environment) return;
          worldEnvironment = {
            timeMinutes: ((Number(msg.environment.timeMinutes) || 0) % 1440 + 1440) % 1440,
            dayCount: Math.max(1, Math.floor(Number(msg.environment.dayCount) || 1)),
            season: msg.environment.season,
            weather: msg.environment.weather,
            autoCycle: Boolean(msg.environment.autoCycle),
          };
          scheduleWorldSave();
          broadcast({ type: 'world:environmentUpdated', environment: worldEnvironment }, playerId);
          break;
        }

        case 'wild:startBattle': {
          const w = wildSpawns.get(msg.wildId);
          if (!w || w.inBattleWith) return;
          w.inBattleWith = playerId;
          broadcast({ type: 'wild:battleLocked', wildId: w.id, byPlayerId: playerId });
          break;
        }

        case 'wild:endBattle': {
          const w = wildSpawns.get(msg.wildId);
          if (!w) return;
          if (msg.capturedOrDefeated) {
            wildSpawns.delete(w.id);
            wildMotion.delete(w.id);
            scheduleWorldSave();
            broadcast({ type: 'wild:removed', wildId: w.id });
            setTimeout(maintainWildPopulation, 2500);
          } else {
            w.inBattleWith = null;
            broadcast({ type: 'wild:battleLocked', wildId: w.id, byPlayerId: null });
          }
          break;
        }

        case 'chat:send': {
          if (!session.player) return;
          const text = String(msg.text || '').trim().slice(0, 180);
          if (!text) return;
          const chatMsg: ChatMessage = {
            id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            senderId: playerId,
            senderName: session.player.name,
            text,
            timestamp: Date.now(),
          };
          chatHistory.push(chatMsg);
          if (chatHistory.length > 40) chatHistory.shift();
          scheduleWorldSave();
          broadcast({ type: 'chat:message', message: chatMsg });
          break;
        }

        case 'pvp:challenge': {
          if (!session.player) return;
          const target = clients.get(msg.targetId);
          if (!target || !target.player || target.player.inBattle) return;
          session.pvpPendingPokemon = msg.pokemon;
          send(target, {
            type: 'pvp:challenged',
            fromId: playerId,
            fromName: session.player.name,
            pokemon: msg.pokemon,
          });
          break;
        }

        case 'pvp:accept': {
          if (!session.player) return;
          const challenger = clients.get(msg.challengerId);
          if (!challenger || !challenger.player || !challenger.pvpPendingPokemon) return;
          send(challenger, {
            type: 'pvp:started',
            opponentId: playerId,
            opponentName: session.player.name,
            opponentPokemon: msg.pokemon,
          });
          send(session, {
            type: 'pvp:started',
            opponentId: challenger.id,
            opponentName: challenger.player.name,
            opponentPokemon: challenger.pvpPendingPokemon,
          });
          break;
        }

        case 'pvp:decline': {
          if (!session.player) return;
          const challenger = clients.get(msg.challengerId);
          if (challenger) {
            send(challenger, { type: 'pvp:declined', byName: session.player.name });
          }
          break;
        }

        case 'pvp:action': {
          const opponent = clients.get(msg.opponentId);
          if (opponent) {
            send(opponent, {
              type: 'pvp:opponentAction',
              moveIndex: msg.moveIndex,
              randomRoll: 0.92,
            });
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      clients.delete(playerId);
      for (const w of wildSpawns.values()) {
        if (w.inBattleWith === playerId) {
          w.inBattleWith = null;
          broadcast({ type: 'wild:battleLocked', wildId: w.id, byPlayerId: null });
        }
      }
      if (session.player) {
        broadcast({ type: 'player:left', playerId });
      }
    });
  });

  registerShutdownHandlers(server, wss, intervals);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CobbleCraft server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CobbleCraft server:', err);
  process.exit(1);
});
