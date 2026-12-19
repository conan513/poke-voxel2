import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ENVIRONMENT,
  advanceEnvironmentState,
  computeAtmosphereProfile,
  formatClockMinutes,
  getTimePhase,
  getWeatherMoveMultiplier,
  pickNextWeatherForSeason,
} from './environment';

test('getTimePhase and formatClockMinutes track dawn, day, dusk, and night accurately', () => {
  assert.equal(getTimePhase(360), 'dawn');
  assert.equal(getTimePhase(600), 'day');
  assert.equal(getTimePhase(1100), 'dusk');
  assert.equal(getTimePhase(1320), 'night');
  assert.equal(getTimePhase(120), 'night');
  assert.equal(formatClockMinutes(605), '10:05');
  assert.equal(formatClockMinutes(0), '00:00');
});

test('advanceEnvironmentState wraps days and rotates seasons cleanly', () => {
  let state = { ...DEFAULT_ENVIRONMENT, timeMinutes: 1430, dayCount: 3, season: 'spring' as const };
  const step = advanceEnvironmentState(state, 5, () => 0.1);
  assert.equal(step.dayWrapped, true);
  assert.equal(step.next.dayCount, 4);
  assert.equal(step.seasonChanged, true);
  assert.equal(step.next.season, 'summer');
});

test('computeAtmosphereProfile produces distinct sky, snow, autumn foliage, and night moonlight states', () => {
  const noonSummer = computeAtmosphereProfile(720, 'summer', 'clear');
  const noonWinter = computeAtmosphereProfile(720, 'winter', 'clear');
  const nightSpring = computeAtmosphereProfile(60, 'spring', 'clear');
  const autumnClear = computeAtmosphereProfile(720, 'autumn', 'clear');
  const winterSnow = computeAtmosphereProfile(720, 'winter', 'snow');
  const stormRain = computeAtmosphereProfile(720, 'summer', 'storm');

  assert.equal(noonSummer.isNightKeyLight, false);
  assert.equal(noonSummer.starOpacity, 0);
  assert.ok(noonWinter.exposure < noonSummer.exposure);
  assert.equal(nightSpring.isNightKeyLight, true);
  assert.ok(nightSpring.starOpacity > 0.7);
  assert.ok(nightSpring.moonOpacity > 0.7);
  assert.ok(nightSpring.fireflyFactor > 0.7);

  assert.equal(autumnClear.autumnBlend, 1);
  assert.ok(autumnClear.foliageRemap[0] > autumnClear.foliageRemap[1]);

  assert.ok(winterSnow.snowCover >= 0.9);
  assert.ok(stormRain.wetness === 1);
  assert.ok(stormRain.windStrength > noonSummer.windStrength);
  assert.ok(stormRain.fogDensity > noonSummer.fogDensity);
});

test('weather modifiers scale move power authentically and seasons produce valid weather', () => {
  assert.equal(getWeatherMoveMultiplier('rain', 'water'), 1.3);
  assert.equal(getWeatherMoveMultiplier('rain', 'fire'), 0.7);
  assert.equal(getWeatherMoveMultiplier('storm', 'electric'), 1.25);
  assert.equal(getWeatherMoveMultiplier('snow', 'ice'), 1.3);
  assert.equal(getWeatherMoveMultiplier('clear', 'fire'), 1.0);
  assert.equal(pickNextWeatherForSeason('winter', () => 0.6), 'snow');
});
