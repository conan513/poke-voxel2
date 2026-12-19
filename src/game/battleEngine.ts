import { SPECIES_MAP } from '../data/speciesRegistry';
import { getWeatherMoveMultiplier } from '../world/environment';
import { getMove, getTypeEffectiveness } from './moves';
import type {
  BallType,
  BattleState,
  ComputedStats,
  MoveInstance,
  PokemonInstance,
  PokemonType,
  StatStages,
  StatusCondition,
  WeatherId,
} from './types';

export const BALL_CONFIG: Record<
  BallType,
  { labelHu: string; multiplier: number; color: string }
> = {
  poke_ball: { labelHu: 'Pokélabda', multiplier: 1.0, color: '#EF4444' },
  great_ball: { labelHu: 'Nagy Labda', multiplier: 1.5, color: '#3B82F6' },
  ultra_ball: { labelHu: 'Ultra Labda', multiplier: 2.0, color: '#F59E0B' },
  master_ball: { labelHu: 'Mester Labda', multiplier: 255.0, color: '#8B5CF6' },
  heal_ball: { labelHu: 'Gyógyító Labda', multiplier: 1.2, color: '#EC4899' },
};

export function calcStats(
  speciesSlug: string,
  level: number,
  ivs: ComputedStats,
): ComputedStats {
  const sp = SPECIES_MAP[speciesSlug] ?? SPECIES_MAP.bulbasaur;
  const b = sp.baseStats;
  const hp = Math.floor(((2 * b.hp + ivs.hp) * level) / 100) + level + 10;
  const stat = (base: number, iv: number) =>
    Math.floor(((2 * base + iv) * level) / 100) + 5;
  return {
    hp,
    attack: stat(b.attack, ivs.attack),
    defence: stat(b.defence, ivs.defence),
    specialAttack: stat(b.specialAttack, ivs.specialAttack),
    specialDefence: stat(b.specialDefence, ivs.specialDefence),
    speed: stat(b.speed, ivs.speed),
  };
}

export function xpForLevel(level: number): number {
  return Math.max(15, Math.floor(Math.pow(level, 3) * 0.8));
}

export function pickMovesForLevel(speciesSlug: string, level: number): MoveInstance[] {
  const sp = SPECIES_MAP[speciesSlug] ?? SPECIES_MAP.bulbasaur;
  const known = sp.levelMoves
    .filter((m) => m.level <= level && getMove(m.move).id === m.move)
    .map((m) => m.move);

  const unique: string[] = [];
  for (let i = known.length - 1; i >= 0; i--) {
    if (!unique.includes(known[i])) unique.push(known[i]);
    if (unique.length >= 4) break;
  }

  if (unique.length === 0) {
    unique.push('tackle');
  }
  return unique.reverse().map((moveId) => {
    const def = getMove(moveId);
    return { moveId: def.id, pp: def.maxPp, maxPp: def.maxPp };
  });
}

export function createPokemonInstance(
  speciesSlug: string,
  level: number,
  options?: { shiny?: boolean; rng?: () => number; uid?: string; caughtBall?: BallType },
): PokemonInstance {
  const rng = options?.rng ?? Math.random;
  const rollIv = () => Math.floor(rng() * 32);
  const ivs: ComputedStats = {
    hp: rollIv(),
    attack: rollIv(),
    defence: rollIv(),
    specialAttack: rollIv(),
    specialDefence: rollIv(),
    speed: rollIv(),
  };
  const stats = calcStats(speciesSlug, level, ivs);
  return {
    uid: options?.uid ?? `mon_${Date.now()}_${Math.floor(rng() * 1e6)}`,
    speciesSlug,
    level,
    xp: 0,
    nextLevelXp: xpForLevel(level + 1) - xpForLevel(level),
    currentHp: stats.hp,
    maxHp: stats.hp,
    stats,
    ivs,
    moves: pickMovesForLevel(speciesSlug, level),
    status: 'none',
    shiny: options?.shiny ?? false,
    caughtBall: options?.caughtBall ?? 'poke_ball',
  };
}

export function getStageMultiplier(stage: number): number {
  const clamped = Math.max(-6, Math.min(6, stage));
  return clamped >= 0 ? (2 + clamped) / 2 : 2 / (2 - clamped);
}

export function getSpeciesTypes(speciesSlug: string): PokemonType[] {
  const sp = SPECIES_MAP[speciesSlug] ?? SPECIES_MAP.bulbasaur;
  const types: PokemonType[] = [sp.primaryType as PokemonType];
  if (sp.secondaryType) types.push(sp.secondaryType as PokemonType);
  return types;
}

export interface DamageResult {
  damage: number;
  effectiveness: number;
  weatherMod: number;
  isCrit: boolean;
  missed: boolean;
}

export function calcDamage(
  attacker: PokemonInstance,
  defender: PokemonInstance,
  moveId: string,
  attackerStages: StatStages,
  defenderStages: StatStages,
  rng: () => number = Math.random,
  weather: WeatherId = 'clear',
): DamageResult {
  const move = getMove(moveId);
  if (rng() * 100 > move.accuracy) {
    return { damage: 0, effectiveness: 1, weatherMod: 1, isCrit: false, missed: true };
  }
  if (move.category === 'status' || move.power === 0) {
    return { damage: 0, effectiveness: 1, weatherMod: 1, isCrit: false, missed: false };
  }

  const attackerTypes = getSpeciesTypes(attacker.speciesSlug);
  const defenderTypes = getSpeciesTypes(defender.speciesSlug);
  const effectiveness = getTypeEffectiveness(move.type, defenderTypes);

  if (effectiveness === 0) {
    return { damage: 0, effectiveness: 0, weatherMod: 1, isCrit: false, missed: false };
  }

  const isPhysical = move.category === 'physical';
  const rawAtk = isPhysical
    ? attacker.stats.attack * getStageMultiplier(attackerStages.attack)
    : attacker.stats.specialAttack * getStageMultiplier(attackerStages.attack);
  const rawDef = isPhysical
    ? defender.stats.defence * getStageMultiplier(defenderStages.defence)
    : defender.stats.specialDefence * getStageMultiplier(defenderStages.defence);

  const isCrit = rng() < 0.0625;
  const baseDamage =
    Math.floor(
      (((2 * attacker.level) / 5 + 2) * move.power * (rawAtk / Math.max(1, rawDef))) / 50,
    ) + 2;

  const stab = attackerTypes.includes(move.type) ? 1.5 : 1.0;
  const burnMod = isPhysical && attacker.status === 'burn' ? 0.5 : 1.0;
  const critMod = isCrit ? 1.5 : 1.0;
  const weatherMod = getWeatherMoveMultiplier(weather, move.type);
  const randomMod = 0.85 + rng() * 0.15;

  const finalDamage = Math.max(
    1,
    Math.floor(baseDamage * stab * effectiveness * critMod * burnMod * weatherMod * randomMod),
  );

  return {
    damage: finalDamage,
    effectiveness,
    weatherMod,
    isCrit,
    missed: false,
  };
}

/**
 * Cobblemon / Gen 8 capture formula:
 * a = ((3 * maxHP - 2 * currentHP) * catchRate * ballBonus) / (3 * maxHP) * statusBonus
 */
export function calculateCatchProbability(
  target: PokemonInstance,
  ball: BallType,
): number {
  if (ball === 'master_ball') return 1;
  const sp = SPECIES_MAP[target.speciesSlug] ?? SPECIES_MAP.bulbasaur;
  const ballBonus = BALL_CONFIG[ball].multiplier;
  const statusBonus =
    target.status === 'sleep'
      ? 2.5
      : target.status !== 'none'
        ? 1.5
        : 1.0;

  const hpFactor = (3 * target.maxHp - 2 * target.currentHp) / (3 * target.maxHp);
  const modifiedCatchRate = Math.min(255, hpFactor * sp.catchRate * ballBonus * statusBonus);
  // Gen 8 shake threshold probability approximation (total capture probability across 3 shakes)
  if (modifiedCatchRate >= 255) return 1;
  const p = Math.pow(modifiedCatchRate / 255, 0.75);
  return Math.max(0.03, Math.min(0.99, p));
}

export function attemptCapture(
  target: PokemonInstance,
  ball: BallType,
  rng: () => number = Math.random,
): { caught: boolean; shakes: number; probability: number } {
  const probability = calculateCatchProbability(target, ball);
  if (ball === 'master_ball' || probability >= 1) {
    return { caught: true, shakes: 3, probability: 1 };
  }
  const perShake = Math.pow(probability, 1 / 3);
  let shakes = 0;
  for (let i = 0; i < 3; i++) {
    if (rng() <= perShake) {
      shakes++;
    } else {
      return { caught: false, shakes, probability };
    }
  }
  return { caught: true, shakes: 3, probability };
}

export function grantExperience(
  pokemon: PokemonInstance,
  defeatedEnemy: PokemonInstance,
): { updated: PokemonInstance; gainedXp: number; leveledUp: boolean; learnedMoves: string[] } {
  const sp = SPECIES_MAP[defeatedEnemy.speciesSlug] ?? SPECIES_MAP.bulbasaur;
  const gainedXp = Math.max(
    12,
    Math.floor((sp.baseExperienceYield * defeatedEnemy.level) / 5),
  );
  const next = structuredClone(pokemon);
  next.xp += gainedXp;
  let leveledUp = false;
  const learnedMoves: string[] = [];

  while (next.xp >= next.nextLevelXp && next.level < 100) {
    next.xp -= next.nextLevelXp;
    next.level += 1;
    leveledUp = true;
    next.nextLevelXp = xpForLevel(next.level + 1) - xpForLevel(next.level);
    const oldMax = next.maxHp;
    const newStats = calcStats(next.speciesSlug, next.level, next.ivs);
    const hpDiff = Math.max(1, newStats.hp - oldMax);
    next.stats = newStats;
    next.maxHp = newStats.hp;
    next.currentHp = Math.min(next.maxHp, next.currentHp + hpDiff);

    const spSelf = SPECIES_MAP[next.speciesSlug];
    if (spSelf) {
      for (const lm of spSelf.levelMoves) {
        if (lm.level === next.level) {
          const def = getMove(lm.move);
          if (def.id === lm.move && !next.moves.some((m) => m.moveId === def.id)) {
            if (next.moves.length < 4) {
              next.moves.push({ moveId: def.id, pp: def.maxPp, maxPp: def.maxPp });
            } else {
              next.moves[0] = { moveId: def.id, pp: def.maxPp, maxPp: def.maxPp };
            }
            learnedMoves.push(def.huName);
          }
        }
      }
    }
  }

  return { updated: next, gainedXp, leveledUp, learnedMoves };
}

export function statusLabelHu(status: StatusCondition): string {
  switch (status) {
    case 'burn':
      return 'ÉGÉS';
    case 'paralysis':
      return 'BÉNULT';
    case 'poison':
      return 'MÉRGEZETT';
    case 'sleep':
      return 'ALVÓ';
    default:
      return '';
  }
}

export interface BattleTurnEvent {
  kind: 'attack' | 'status_tick' | 'ball_throw' | 'xp';
  actor: 'player' | 'enemy';
  moveId?: string;
  moveName?: string;
  moveType?: PokemonType;
  category?: 'physical' | 'special' | 'status';
  statTargetSelf?: boolean;
  missed?: boolean;
  damage?: number;
  effectiveness?: number;
  isCrit?: boolean;
  playerHpAfter: number;
  enemyHpAfter: number;
  faintedSide?: 'player' | 'enemy';
  ball?: BallType;
  caught?: boolean;
  shakes?: number;
  logLines: string[];
}

interface SingleAttackOutcome {
  logs: string[];
  attemptedMove: boolean;
  moveId?: string;
  moveName?: string;
  moveType?: PokemonType;
  category?: 'physical' | 'special' | 'status';
  statTargetSelf?: boolean;
  missed: boolean;
  damage: number;
  effectiveness: number;
  isCrit: boolean;
}

function applySingleAttack(
  attacker: PokemonInstance,
  defender: PokemonInstance,
  moveIndex: number,
  attackerStages: StatStages,
  defenderStages: StatStages,
  attackerLabel: string,
  defenderLabel: string,
  rng: () => number,
  weather: WeatherId = 'clear',
): SingleAttackOutcome {
  const logs: string[] = [];
  const baseOut: SingleAttackOutcome = {
    logs,
    attemptedMove: false,
    missed: false,
    damage: 0,
    effectiveness: 1,
    isCrit: false,
  };
  if (attacker.currentHp <= 0) return baseOut;

  if (attacker.status === 'sleep') {
    if ((attacker.sleepTurns ?? 1) > 0 && rng() < 0.65) {
      attacker.sleepTurns = Math.max(0, (attacker.sleepTurns ?? 1) - 1);
      logs.push(`${attackerLabel} mélyen alszik!`);
      return baseOut;
    }
    attacker.status = 'none';
    attacker.sleepTurns = 0;
    logs.push(`${attackerLabel} felébredt!`);
  }

  if (attacker.status === 'paralysis' && rng() < 0.25) {
    logs.push(`${attackerLabel} megbénult, nem tud támadni!`);
    return baseOut;
  }

  const moveSlot = attacker.moves[moveIndex] ?? attacker.moves[0];
  if (!moveSlot) return baseOut;
  if (moveSlot.pp > 0) moveSlot.pp -= 1;

  const move = getMove(moveSlot.moveId);
  baseOut.attemptedMove = true;
  baseOut.moveId = move.id;
  baseOut.moveName = move.huName;
  baseOut.moveType = move.type;
  baseOut.category = move.category;
  baseOut.statTargetSelf =
    move.category === 'status' &&
    Boolean(move.healFraction || move.statChange?.target === 'self');

  logs.push(`${attackerLabel} bevetette: ${move.huName}!`);

  const result = calcDamage(attacker, defender, move.id, attackerStages, defenderStages, rng, weather);
  baseOut.missed = result.missed;
  baseOut.effectiveness = result.effectiveness;
  baseOut.isCrit = result.isCrit;

  if (result.missed) {
    logs.push('De a támadás célt tévesztett!');
    return baseOut;
  }

  if (move.category !== 'status') {
    if (result.effectiveness === 0) {
      logs.push(`Nem hat ${defenderLabel} ellen!`);
      return baseOut;
    }
    baseOut.damage = result.damage;
    defender.currentHp = Math.max(0, defender.currentHp - result.damage);
    if (result.weatherMod > 1.05) {
      const wLabel = weather === 'storm' ? 'A vihar' : weather === 'snow' ? 'A havazás' : 'Az eső';
      logs.push(`${wLabel} felerősítette a támadást!`);
    } else if (result.weatherMod < 0.95) {
      const wLabel = weather === 'storm' ? 'A vihar' : weather === 'snow' ? 'A havazás' : 'Az eső';
      logs.push(`${wLabel} gyengítette a támadást...`);
    }
    if (result.isCrit) logs.push('Kritikus találat!');
    if (result.effectiveness >= 2) logs.push('Szuper hatásos!');
    else if (result.effectiveness < 1) logs.push('Nem túl hatásos...');

    if (move.drainFraction && result.damage > 0) {
      const heal = Math.max(1, Math.floor(result.damage * move.drainFraction));
      attacker.currentHp = Math.min(attacker.maxHp, attacker.currentHp + heal);
      logs.push(`${attackerLabel} ${heal} HP-t visszanyert!`);
    }
  } else {
    if (move.healFraction) {
      const heal = Math.max(1, Math.floor(attacker.maxHp * move.healFraction));
      attacker.currentHp = Math.min(attacker.maxHp, attacker.currentHp + heal);
      logs.push(`${attackerLabel} gyógyult (+${heal} HP)!`);
    }
  }

  if (move.statChange && defender.currentHp > 0) {
    const targetStages = move.statChange.target === 'self' ? attackerStages : defenderStages;
    const who = move.statChange.target === 'self' ? attackerLabel : defenderLabel;
    const stat = move.statChange.stat;
    targetStages[stat] = Math.max(-6, Math.min(6, targetStages[stat] + move.statChange.stages));
    const statHu = stat === 'attack' ? 'Támadás' : stat === 'defence' ? 'Védekezés' : 'Sebesség';
    logs.push(
      `${who} ${statHu} értéke ${move.statChange.stages > 0 ? 'megnőtt' : 'csökkent'}!`,
    );
  }

  if (move.inflictStatus && defender.currentHp > 0 && defender.status === 'none') {
    if (rng() <= move.inflictStatus.chance) {
      defender.status = move.inflictStatus.condition;
      if (defender.status === 'sleep') defender.sleepTurns = 2;
      logs.push(`${defenderLabel} állapota: ${statusLabelHu(defender.status)}!`);
    }
  }

  return baseOut;
}

function applyEndOfTurnStatus(mon: PokemonInstance, label: string): { logs: string[]; damage: number } {
  const logs: string[] = [];
  if (mon.currentHp <= 0) return { logs, damage: 0 };
  if (mon.status === 'burn' || mon.status === 'poison') {
    const dmg = Math.max(1, Math.floor(mon.maxHp / 8));
    mon.currentHp = Math.max(0, mon.currentHp - dmg);
    logs.push(
      `${label} ${mon.status === 'burn' ? 'égési' : 'mérgezési'} sebzést szenvedett (-${dmg} HP).`,
    );
    return { logs, damage: dmg };
  }
  return { logs, damage: 0 };
}

export function chooseEnemyMoveIndex(
  enemy: PokemonInstance,
  player: PokemonInstance,
  rng: () => number = Math.random,
): number {
  const playerTypes = getSpeciesTypes(player.speciesSlug);
  let bestIdx = 0;
  let bestScore = -1;
  enemy.moves.forEach((m, idx) => {
    const def = getMove(m.moveId);
    const eff = def.category === 'status' ? 0.5 : getTypeEffectiveness(def.type, playerTypes);
    const score = (def.power || 20) * eff * (0.85 + rng() * 0.3);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function executeBattleTurn(
  state: BattleState,
  party: PokemonInstance[],
  playerMoveIndex: number,
  enemyMoveIndexOverride?: number,
  rng: () => number = Math.random,
  weather: WeatherId = 'clear',
): {
  nextState: BattleState;
  nextParty: PokemonInstance[];
  xpSummary?: { gainedXp: number; leveledUp: boolean; learnedMoves: string[] };
  events: BattleTurnEvent[];
} {
  const nextState: BattleState = structuredClone(state);
  const nextParty: PokemonInstance[] = structuredClone(party);
  const playerMon = nextParty[nextState.playerPartyIndex];
  const enemyMon = nextState.enemyPokemon;
  const playerName = SPECIES_MAP[playerMon.speciesSlug]?.name ?? playerMon.speciesSlug;
  const enemyName = `Vad ${SPECIES_MAP[enemyMon.speciesSlug]?.name ?? enemyMon.speciesSlug}`;

  const enemyMoveIdx =
    enemyMoveIndexOverride ?? chooseEnemyMoveIndex(enemyMon, playerMon, rng);

  const pMove = getMove(playerMon.moves[playerMoveIndex]?.moveId ?? 'tackle');
  const eMove = getMove(enemyMon.moves[enemyMoveIdx]?.moveId ?? 'tackle');

  const pPriority = pMove.priority ?? 0;
  const ePriority = eMove.priority ?? 0;
  const pSpeed =
    playerMon.stats.speed *
    getStageMultiplier(nextState.playerStages.speed) *
    (playerMon.status === 'paralysis' ? 0.5 : 1);
  const eSpeed =
    enemyMon.stats.speed *
    getStageMultiplier(nextState.enemyStages.speed) *
    (enemyMon.status === 'paralysis' ? 0.5 : 1);

  const playerFirst =
    pPriority !== ePriority ? pPriority > ePriority : pSpeed >= eSpeed;

  const turnLogs: string[] = [];
  const events: BattleTurnEvent[] = [];

  const runSide = (actor: 'player' | 'enemy') => {
    const out =
      actor === 'player'
        ? applySingleAttack(
            playerMon,
            enemyMon,
            playerMoveIndex,
            nextState.playerStages,
            nextState.enemyStages,
            playerName,
            enemyName,
            rng,
            weather,
          )
        : applySingleAttack(
            enemyMon,
            playerMon,
            enemyMoveIdx,
            nextState.enemyStages,
            nextState.playerStages,
            enemyName,
            playerName,
            rng,
            weather,
          );
    turnLogs.push(...out.logs);
    const faintedSide =
      enemyMon.currentHp <= 0 ? 'enemy' : playerMon.currentHp <= 0 ? 'player' : undefined;
    if (out.logs.length > 0) {
      events.push({
        kind: 'attack',
        actor,
        moveId: out.moveId,
        moveName: out.moveName,
        moveType: out.moveType,
        category: out.category,
        statTargetSelf: out.statTargetSelf,
        missed: out.missed,
        damage: out.damage,
        effectiveness: out.effectiveness,
        isCrit: out.isCrit,
        playerHpAfter: playerMon.currentHp,
        enemyHpAfter: enemyMon.currentHp,
        faintedSide,
        logLines: [...out.logs],
      });
    }
  };

  if (playerFirst) {
    runSide('player');
    if (enemyMon.currentHp > 0) runSide('enemy');
  } else {
    runSide('enemy');
    if (playerMon.currentHp > 0) runSide('player');
  }

  if (playerMon.currentHp > 0 && enemyMon.currentHp > 0) {
    const pTick = applyEndOfTurnStatus(playerMon, playerName);
    if (pTick.logs.length > 0) {
      turnLogs.push(...pTick.logs);
      events.push({
        kind: 'status_tick',
        actor: 'player',
        damage: pTick.damage,
        playerHpAfter: playerMon.currentHp,
        enemyHpAfter: enemyMon.currentHp,
        faintedSide: playerMon.currentHp <= 0 ? 'player' : undefined,
        logLines: pTick.logs,
      });
    }
    if (playerMon.currentHp > 0) {
      const eTick = applyEndOfTurnStatus(enemyMon, enemyName);
      if (eTick.logs.length > 0) {
        turnLogs.push(...eTick.logs);
        events.push({
          kind: 'status_tick',
          actor: 'enemy',
          damage: eTick.damage,
          playerHpAfter: playerMon.currentHp,
          enemyHpAfter: enemyMon.currentHp,
          faintedSide: enemyMon.currentHp <= 0 ? 'enemy' : undefined,
          logLines: eTick.logs,
        });
      }
    }
  }

  let xpSummary: { gainedXp: number; leveledUp: boolean; learnedMoves: string[] } | undefined;

  if (enemyMon.currentHp <= 0) {
    const koLogs: string[] = [`${enemyName} harcképtelenné vált!`];
    const xpRes = grantExperience(playerMon, enemyMon);
    nextParty[nextState.playerPartyIndex] = xpRes.updated;
    xpSummary = {
      gainedXp: xpRes.gainedXp,
      leveledUp: xpRes.leveledUp,
      learnedMoves: xpRes.learnedMoves,
    };
    koLogs.push(`${playerName} +${xpRes.gainedXp} XP-t szerzett!`);
    if (xpRes.leveledUp) {
      koLogs.push(`${playerName} szintet lépett (Lv. ${xpRes.updated.level})!`);
    }
    for (const lm of xpRes.learnedMoves) {
      koLogs.push(`Új támadást tanult: ${lm}!`);
    }
    turnLogs.push(...koLogs);
    events.push({
      kind: 'xp',
      actor: 'player',
      playerHpAfter: xpRes.updated.currentHp,
      enemyHpAfter: 0,
      logLines: koLogs,
    });
    nextState.phase = 'victory';
  } else if (playerMon.currentHp <= 0) {
    const faintLogs: string[] = [`${playerName} elájult!`];
    const aliveIdx = nextParty.findIndex((m) => m.currentHp > 0);
    if (aliveIdx === -1) {
      faintLogs.push('Minden lényed kimerült! Visszatérés a Gyógyító Oltárhoz.');
      nextState.phase = 'defeat';
    } else {
      nextState.playerPartyIndex = aliveIdx;
      nextState.playerStages = { attack: 0, defence: 0, speed: 0 };
      const subName = SPECIES_MAP[nextParty[aliveIdx].speciesSlug]?.name ?? '';
      faintLogs.push(`Hajrá, ${subName}!`);
    }
    turnLogs.push(...faintLogs);
  }

  nextState.turn += 1;
  nextState.logs = [...nextState.logs, ...turnLogs].slice(-8);

  return { nextState, nextParty, xpSummary, events };
}

export function executeThrowBallTurn(
  state: BattleState,
  party: PokemonInstance[],
  ball: BallType,
  rng: () => number = Math.random,
  weather: WeatherId = 'clear',
): {
  nextState: BattleState;
  nextParty: PokemonInstance[];
  caughtPokemon?: PokemonInstance;
  shakes: number;
  events: BattleTurnEvent[];
} {
  const nextState: BattleState = structuredClone(state);
  const nextParty: PokemonInstance[] = structuredClone(party);
  const playerMon = nextParty[nextState.playerPartyIndex];
  const enemyMon = nextState.enemyPokemon;
  const enemyName = SPECIES_MAP[enemyMon.speciesSlug]?.name ?? enemyMon.speciesSlug;
  const playerName = SPECIES_MAP[playerMon.speciesSlug]?.name ?? playerMon.speciesSlug;

  const ballLabel = BALL_CONFIG[ball].labelHu;
  const throwLogs: string[] = [`Eldobtál egy ${ballLabel}t!`];
  const res = attemptCapture(enemyMon, ball, rng);
  const events: BattleTurnEvent[] = [];

  if (res.caught) {
    throwLogs.push(`Katt! Vad ${enemyName} sikeresen befogva!`);
    const caught = structuredClone(enemyMon);
    caught.caughtBall = ball;
    if (ball === 'heal_ball') {
      caught.currentHp = caught.maxHp;
      caught.status = 'none';
    }
    nextState.phase = 'captured';
    nextState.logs = [...nextState.logs, ...throwLogs].slice(-8);
    events.push({
      kind: 'ball_throw',
      actor: 'player',
      ball,
      caught: true,
      shakes: 3,
      playerHpAfter: playerMon.currentHp,
      enemyHpAfter: enemyMon.currentHp,
      logLines: throwLogs,
    });
    return { nextState, nextParty, caughtPokemon: caught, shakes: 3, events };
  }

  throwLogs.push(
    res.shakes === 0
      ? `Ó ne! ${enemyName} azonnal kitört a labdából!`
      : `${res.shakes} rezgés után ${enemyName} kiszabadult!`,
  );
  events.push({
    kind: 'ball_throw',
    actor: 'player',
    ball,
    caught: false,
    shakes: res.shakes,
    playerHpAfter: playerMon.currentHp,
    enemyHpAfter: enemyMon.currentHp,
    logLines: throwLogs,
  });

  // Enemy takes a turn after breaking free
  const enemyMoveIdx = chooseEnemyMoveIndex(enemyMon, playerMon, rng);
  const counterOut = applySingleAttack(
    enemyMon,
    playerMon,
    enemyMoveIdx,
    nextState.enemyStages,
    nextState.playerStages,
    `Vad ${enemyName}`,
    playerName,
    rng,
    weather,
  );
  const logs = [...throwLogs, ...counterOut.logs];
  if (counterOut.logs.length > 0) {
    events.push({
      kind: 'attack',
      actor: 'enemy',
      moveId: counterOut.moveId,
      moveName: counterOut.moveName,
      moveType: counterOut.moveType,
      category: counterOut.category,
      statTargetSelf: counterOut.statTargetSelf,
      missed: counterOut.missed,
      damage: counterOut.damage,
      effectiveness: counterOut.effectiveness,
      isCrit: counterOut.isCrit,
      playerHpAfter: playerMon.currentHp,
      enemyHpAfter: enemyMon.currentHp,
      faintedSide: playerMon.currentHp <= 0 ? 'player' : undefined,
      logLines: [...counterOut.logs],
    });
  }

  if (playerMon.currentHp <= 0) {
    logs.push(`${playerName} elájult!`);
    const aliveIdx = nextParty.findIndex((m) => m.currentHp > 0);
    if (aliveIdx === -1) {
      nextState.phase = 'defeat';
    } else {
      nextState.playerPartyIndex = aliveIdx;
      nextState.playerStages = { attack: 0, defence: 0, speed: 0 };
    }
  }

  nextState.turn += 1;
  nextState.logs = [...nextState.logs, ...logs].slice(-8);
  return { nextState, nextParty, shakes: res.shakes, events };
}
