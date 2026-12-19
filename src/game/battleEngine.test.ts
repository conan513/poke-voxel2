import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attemptCapture,
  calcDamage,
  calcStats,
  calculateCatchProbability,
  createPokemonInstance,
  executeBattleTurn,
  executeThrowBallTurn,
  grantExperience,
} from './battleEngine';
import { getTypeEffectiveness } from './moves';
import type { BattleState, StatStages } from './types';

test('type effectiveness calculates super effective, resisted, and immune matchups', () => {
  assert.equal(getTypeEffectiveness('water', ['fire']), 2);
  assert.equal(getTypeEffectiveness('fire', ['grass', 'poison']), 2);
  assert.equal(getTypeEffectiveness('grass', ['grass', 'poison']), 0.25);
  assert.equal(getTypeEffectiveness('electric', ['ground']), 0);
  assert.equal(getTypeEffectiveness('normal', ['ghost']), 0);
});

test('calcStats scales HP and Attack accurately with level', () => {
  const zeroIvs = { hp: 0, attack: 0, defence: 0, specialAttack: 0, specialDefence: 0, speed: 0 };
  const lv5 = calcStats('bulbasaur', 5, zeroIvs);
  const lv50 = calcStats('bulbasaur', 50, zeroIvs);
  assert.equal(lv5.hp, Math.floor((2 * 45 * 5) / 100) + 5 + 10);
  assert.ok(lv50.hp > lv5.hp * 4);
  assert.ok(lv50.attack > lv5.attack * 4);
});

test('calcDamage honors STAB and type advantages deterministically', () => {
  const charmander = createPokemonInstance('charmander', 10, { rng: () => 0.5 });
  const bulbasaur = createPokemonInstance('bulbasaur', 10, { rng: () => 0.5 });
  const squirtle = createPokemonInstance('squirtle', 10, { rng: () => 0.5 });
  const neutral: StatStages = { attack: 0, defence: 0, speed: 0 };

  const emberVsBulba = calcDamage(charmander, bulbasaur, 'ember', neutral, neutral, () => 0.5);
  const emberVsSquirtle = calcDamage(charmander, squirtle, 'ember', neutral, neutral, () => 0.5);

  assert.equal(emberVsBulba.effectiveness, 2);
  assert.equal(emberVsSquirtle.effectiveness, 0.5);
  assert.ok(emberVsBulba.damage > emberVsSquirtle.damage * 2);
});

test('Cobblemon capture formula scales with ball tier, HP, and status', () => {
  const pikachu = createPokemonInstance('pikachu', 8, { rng: () => 0.5 });
  const fullHpPoke = calculateCatchProbability(pikachu, 'poke_ball');
  const fullHpUltra = calculateCatchProbability(pikachu, 'ultra_ball');
  assert.ok(fullHpUltra > fullHpPoke);

  pikachu.currentHp = 2;
  const lowHpPoke = calculateCatchProbability(pikachu, 'poke_ball');
  assert.ok(lowHpPoke > fullHpPoke);

  pikachu.status = 'sleep';
  const sleepLowHp = calculateCatchProbability(pikachu, 'poke_ball');
  assert.ok(sleepLowHp >= lowHpPoke);

  const master = attemptCapture(pikachu, 'master_ball', () => 0.99);
  assert.equal(master.caught, true);
  assert.equal(master.shakes, 3);
});

test('executeBattleTurn resolves combat, KO, and XP gain', () => {
  const charmander = createPokemonInstance('charmander', 12, { rng: () => 0.5 });
  charmander.moves = [{ moveId: 'flamethrower', pp: 15, maxPp: 15 }];
  const caterpie = createPokemonInstance('caterpie', 3, { rng: () => 0.5 });
  const state: BattleState = {
    mode: 'wild',
    turn: 1,
    phase: 'command',
    playerPartyIndex: 0,
    playerStages: { attack: 0, defence: 0, speed: 0 },
    enemyPokemon: caterpie,
    enemyStages: { attack: 0, defence: 0, speed: 0 },
    logs: [],
  };

  const { nextState, nextParty, xpSummary } = executeBattleTurn(
    state,
    [charmander],
    0,
    0,
    () => 0.5,
  );
  assert.equal(nextState.phase, 'victory');
  assert.equal(nextState.enemyPokemon.currentHp, 0);
  assert.ok((xpSummary?.gainedXp ?? 0) > 0);
  assert.ok(nextParty[0].xp > 0 || nextParty[0].level > 12);
});

test('executeThrowBallTurn catches with Master Ball and heals with Heal Ball', () => {
  const squirtle = createPokemonInstance('squirtle', 5, { rng: () => 0.5 });
  const wildEevee = createPokemonInstance('eevee', 5, { rng: () => 0.5 });
  wildEevee.currentHp = 5;

  const state: BattleState = {
    mode: 'wild',
    turn: 1,
    phase: 'command',
    playerPartyIndex: 0,
    playerStages: { attack: 0, defence: 0, speed: 0 },
    enemyPokemon: wildEevee,
    enemyStages: { attack: 0, defence: 0, speed: 0 },
    logs: [],
  };

  const res = executeThrowBallTurn(state, [squirtle], 'master_ball', () => 0.99);
  assert.equal(res.nextState.phase, 'captured');
  assert.equal(res.caughtPokemon?.speciesSlug, 'eevee');
  assert.equal(res.caughtPokemon?.caughtBall, 'master_ball');
});

test('grantExperience levels up pokemon and increases maxHp', () => {
  const mon = createPokemonInstance('pikachu', 5, { rng: () => 0.5 });
  const boss = createPokemonInstance('snorlax', 30, { rng: () => 0.5 });
  const oldMaxHp = mon.maxHp;
  const res = grantExperience(mon, boss);
  assert.equal(res.leveledUp, true);
  assert.ok(res.updated.level > 5);
  assert.ok(res.updated.maxHp > oldMaxHp);
});

test('calcDamage applies weather modifiers for rain and storm', () => {
  const squirtle = createPokemonInstance('squirtle', 10, { rng: () => 0.5 });
  const charmander = createPokemonInstance('charmander', 10, { rng: () => 0.5 });
  const eevee = createPokemonInstance('eevee', 10, { rng: () => 0.5 });
  const neutral: StatStages = { attack: 0, defence: 0, speed: 0 };

  const waterClear = calcDamage(squirtle, eevee, 'watergun', neutral, neutral, () => 0.5, 'clear');
  const waterRain = calcDamage(squirtle, eevee, 'watergun', neutral, neutral, () => 0.5, 'rain');
  assert.ok(waterRain.damage > waterClear.damage);
  assert.equal(waterRain.weatherMod, 1.3);

  const fireClear = calcDamage(charmander, eevee, 'ember', neutral, neutral, () => 0.5, 'clear');
  const fireRain = calcDamage(charmander, eevee, 'ember', neutral, neutral, () => 0.5, 'rain');
  assert.ok(fireRain.damage < fireClear.damage);
  assert.equal(fireRain.weatherMod, 0.7);
});

