export type PokemonType =
  | 'normal'
  | 'fire'
  | 'water'
  | 'grass'
  | 'electric'
  | 'ice'
  | 'fighting'
  | 'poison'
  | 'ground'
  | 'flying'
  | 'psychic'
  | 'bug'
  | 'rock'
  | 'ghost'
  | 'dragon'
  | 'dark'
  | 'steel'
  | 'fairy';

export type MoveCategory = 'physical' | 'special' | 'status';

export type StatusCondition = 'none' | 'burn' | 'paralysis' | 'poison' | 'sleep';

export type BallType = 'poke_ball' | 'great_ball' | 'ultra_ball' | 'master_ball' | 'heal_ball';

export interface MoveDefinition {
  id: string;
  name: string;
  huName: string;
  type: PokemonType;
  category: MoveCategory;
  power: number;
  accuracy: number;
  maxPp: number;
  priority?: number;
  inflictStatus?: {
    condition: Exclude<StatusCondition, 'none'>;
    chance: number;
  };
  statChange?: {
    target: 'self' | 'opponent';
    stat: 'attack' | 'defence' | 'speed';
    stages: number;
  };
  healFraction?: number;
  drainFraction?: number;
}

export interface MoveInstance {
  moveId: string;
  pp: number;
  maxPp: number;
}

export interface ComputedStats {
  hp: number;
  attack: number;
  defence: number;
  specialAttack: number;
  specialDefence: number;
  speed: number;
}

export interface PokemonInstance {
  uid: string;
  speciesSlug: string;
  nickname?: string;
  level: number;
  xp: number;
  nextLevelXp: number;
  currentHp: number;
  maxHp: number;
  stats: ComputedStats;
  ivs: ComputedStats;
  moves: MoveInstance[];
  status: StatusCondition;
  sleepTurns?: number;
  shiny: boolean;
  caughtBall: BallType;
}

export interface BagInventory {
  poke_ball: number;
  great_ball: number;
  ultra_ball: number;
  master_ball: number;
  heal_ball: number;
  potion: number;
  super_potion: number;
  grass_block: number;
  stone_block: number;
  wood_block: number;
}

export type BlockId =
  | 0 // Air
  | 1 // Grass
  | 2 // Dirt
  | 3 // Stone
  | 4 // Sand
  | 5 // Water
  | 6 // Oak Log
  | 7 // Oak Leaves
  | 8 // Cobblestone
  | 9 // Healing Altar
  | 10 // Tall Grass (passable)
  | 11; // Apricorn Blossom (passable/harvestable)

export interface WildSpawnEntity {
  id: string;
  speciesSlug: string;
  level: number;
  shiny: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  inBattleWith?: string | null;
}

export interface PokemonWorldPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface WildWorldPosition extends PokemonWorldPose {
  id: string;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  activeSpecies: string;
  activeShiny: boolean;
  inBattle: boolean;
  companion?: PokemonWorldPose;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export type BattlePhase = 'command' | 'animating' | 'victory' | 'defeat' | 'captured' | 'fled';

export interface StatStages {
  attack: number;
  defence: number;
  speed: number;
}

export interface BattleState {
  mode: 'wild' | 'pvp';
  wildId?: string;
  pvpOpponentId?: string;
  pvpOpponentName?: string;
  turn: number;
  phase: BattlePhase;
  playerPartyIndex: number;
  playerStages: StatStages;
  enemyPokemon: PokemonInstance;
  enemyStages: StatStages;
  logs: string[];
  lastPlayerAction?: string;
  lastEnemyAction?: string;
  waitingForPvpMove?: boolean;
}

export type TimeOfDayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export type WeatherId = 'clear' | 'rain' | 'storm' | 'snow' | 'fog';

export interface WorldEnvironmentState {
  timeMinutes: number; // 0..1440 (600 = 10:00)
  dayCount: number;
  season: SeasonId;
  weather: WeatherId;
  autoCycle: boolean;
}

export type ClientToServerMessage =
  | {
      type: 'player:join';
      name: string;
      color: string;
      activeSpecies: string;
      activeShiny: boolean;
      x: number;
      y: number;
      z: number;
      companion: PokemonWorldPose;
    }
  | {
      type: 'player:move';
      x: number;
      y: number;
      z: number;
      yaw: number;
      activeSpecies: string;
      activeShiny: boolean;
      inBattle: boolean;
      companion: PokemonWorldPose;
    }
  | {
      type: 'world:setBlock';
      x: number;
      y: number;
      z: number;
      block: BlockId;
    }
  | {
      type: 'world:setEnvironment';
      environment: WorldEnvironmentState;
    }
  | {
      type: 'wild:startBattle';
      wildId: string;
    }
  | {
      type: 'wild:endBattle';
      wildId: string;
      capturedOrDefeated: boolean;
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'pvp:challenge';
      targetId: string;
      pokemon: PokemonInstance;
    }
  | {
      type: 'pvp:accept';
      challengerId: string;
      pokemon: PokemonInstance;
    }
  | {
      type: 'pvp:decline';
      challengerId: string;
    }
  | {
      type: 'pvp:action';
      opponentId: string;
      moveIndex: number;
    };

export type ServerToClientMessage =
  | {
      type: 'world:init';
      playerId: string;
      protocolVersion?: number;
      seed: number;
      players: RemotePlayerState[];
      blocks: Array<{ x: number; y: number; z: number; block: BlockId }>;
      wildSpawns: WildSpawnEntity[];
      chatHistory: ChatMessage[];
      environment?: WorldEnvironmentState;
    }
  | { type: 'world:environmentUpdated'; environment: WorldEnvironmentState }
  | { type: 'player:joined'; player: RemotePlayerState }
  | { type: 'player:updated'; player: RemotePlayerState }
  | { type: 'player:left'; playerId: string }
  | { type: 'wild:positions'; positions: WildWorldPosition[] }
  | { type: 'world:blockUpdated'; x: number; y: number; z: number; block: BlockId }
  | { type: 'wild:sync'; wildSpawns: WildSpawnEntity[] }
  | { type: 'wild:battleLocked'; wildId: string; byPlayerId: string | null }
  | { type: 'wild:removed'; wildId: string }
  | { type: 'chat:message'; message: ChatMessage }
  | { type: 'pvp:challenged'; fromId: string; fromName: string; pokemon: PokemonInstance }
  | { type: 'pvp:started'; opponentId: string; opponentName: string; opponentPokemon: PokemonInstance }
  | { type: 'pvp:declined'; byName: string }
  | { type: 'pvp:opponentAction'; moveIndex: number; randomRoll: number }
  | { type: 'pvp:ended'; reason: string };
