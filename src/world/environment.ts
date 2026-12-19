import type { PokemonType, SeasonId, TimeOfDayPhase, WeatherId, WorldEnvironmentState } from '../game/types';

export const SEASONS_ORDER: SeasonId[] = ['spring', 'summer', 'autumn', 'winter'];
export const WEATHERS_ORDER: WeatherId[] = ['clear', 'rain', 'storm', 'snow', 'fog'];

export const TIME_PHASE_LABELS_HU: Record<TimeOfDayPhase, string> = {
  dawn: 'Hajnal',
  day: 'Nappal',
  dusk: 'Naplemente',
  night: 'Éjszaka',
};

export const SEASON_LABELS_HU: Record<SeasonId, string> = {
  spring: 'Tavasz',
  summer: 'Nyár',
  autumn: 'Ősz',
  winter: 'Tél',
};

export const WEATHER_LABELS_HU: Record<WeatherId, string> = {
  clear: 'Derült',
  rain: 'Eső',
  storm: 'Zivatar',
  snow: 'Havazás',
  fog: 'Köd',
};

export const DEFAULT_ENVIRONMENT: WorldEnvironmentState = {
  timeMinutes: 600, // 10:00 morning sun
  dayCount: 1,
  season: 'spring',
  weather: 'clear',
  autoCycle: true,
};

export const IN_GAME_MINUTES_PER_REAL_SECOND = 6; // 1 full day = 4 real minutes
export const DAYS_PER_SEASON = 3;

export function getTimePhase(timeMinutes: number): TimeOfDayPhase {
  const m = ((timeMinutes % 1440) + 1440) % 1440;
  if (m >= 300 && m < 450) return 'dawn';
  if (m >= 450 && m < 1050) return 'day';
  if (m >= 1050 && m < 1200) return 'dusk';
  return 'night';
}

export function formatClockMinutes(timeMinutes: number): string {
  const m = Math.floor(((timeMinutes % 1440) + 1440) % 1440);
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function pickNextWeatherForSeason(season: SeasonId, rng: () => number = Math.random): WeatherId {
  const r = rng();
  switch (season) {
    case 'spring':
      if (r < 0.56) return 'clear';
      if (r < 0.84) return 'rain';
      if (r < 0.94) return 'fog';
      return 'storm';
    case 'summer':
      if (r < 0.68) return 'clear';
      if (r < 0.84) return 'rain';
      if (r < 0.96) return 'storm';
      return 'fog';
    case 'autumn':
      if (r < 0.42) return 'clear';
      if (r < 0.72) return 'rain';
      if (r < 0.90) return 'fog';
      return 'storm';
    case 'winter':
      if (r < 0.42) return 'clear';
      if (r < 0.86) return 'snow';
      return 'fog';
  }
}

export function advanceEnvironmentState(
  state: WorldEnvironmentState,
  dtSeconds: number,
  rng: () => number = Math.random,
): { next: WorldEnvironmentState; dayWrapped: boolean; seasonChanged: boolean } {
  if (!state.autoCycle || dtSeconds <= 0) {
    return { next: state, dayWrapped: false, seasonChanged: false };
  }
  const rawMinutes = state.timeMinutes + dtSeconds * IN_GAME_MINUTES_PER_REAL_SECOND;
  const daysAdded = Math.floor(rawMinutes / 1440);
  const wrappedMinutes = ((rawMinutes % 1440) + 1440) % 1440;
  const nextDayCount = state.dayCount + daysAdded;
  let nextSeason = state.season;
  let seasonChanged = false;

  if (daysAdded > 0 && (nextDayCount - 1) % DAYS_PER_SEASON === 0) {
    const idx = SEASONS_ORDER.indexOf(state.season);
    nextSeason = SEASONS_ORDER[(idx + 1) % SEASONS_ORDER.length];
    seasonChanged = true;
  }

  let nextWeather = state.weather;
  if (seasonChanged) {
    nextWeather = nextSeason === 'winter' ? 'snow' : 'clear';
  } else if (daysAdded > 0) {
    nextWeather = pickNextWeatherForSeason(nextSeason, rng);
  }

  return {
    next: {
      ...state,
      timeMinutes: wrappedMinutes,
      dayCount: nextDayCount,
      season: nextSeason,
      weather: nextWeather,
    },
    dayWrapped: daysAdded > 0,
    seasonChanged,
  };
}

export function getWeatherMoveMultiplier(weather: WeatherId, moveType: PokemonType): number {
  if (weather === 'rain' || weather === 'storm') {
    if (moveType === 'water') return 1.3;
    if (moveType === 'electric' && weather === 'storm') return 1.25;
    if (moveType === 'fire') return 0.7;
  } else if (weather === 'snow') {
    if (moveType === 'ice') return 1.3;
    if (moveType === 'fire') return 0.8;
  }
  return 1.0;
}

export type RgbTuple = [number, number, number];

export interface AtmosphereProfile {
  phase: TimeOfDayPhase;
  sunDir: RgbTuple; // unit light direction vector pointing from target toward active sun/moon caster
  moonDir: RgbTuple;
  isNightKeyLight: boolean;
  sunColor: RgbTuple;
  sunIntensity: number;
  hemiSky: RgbTuple;
  hemiGround: RgbTuple;
  hemiIntensity: number;
  rimIntensity: number;
  zenithColor: RgbTuple;
  midSkyColor: RgbTuple;
  horizonColor: RgbTuple;
  sunGlowColor: RgbTuple;
  fogColor: RgbTuple;
  fogDensity: number;
  starOpacity: number;
  moonOpacity: number;
  overcast: number;
  cloudTint: RgbTuple;
  foliageMix: number;
  foliageRemap: RgbTuple;
  autumnBlend: number;
  snowCover: number;
  wetness: number;
  windStrength: number;
  fireflyFactor: number;
  exposure: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function sampleKeyframes<T>(
  hour: number,
  stops: Array<{ hour: number; val: T }>,
  blend: (a: T, b: T, t: number) => T,
): T {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 0; i < stops.length - 1; i++) {
    const cur = stops[i];
    const nxt = stops[i + 1];
    if (h >= cur.hour && h <= nxt.hour) {
      const span = Math.max(0.0001, nxt.hour - cur.hour);
      const t = (h - cur.hour) / span;
      return blend(cur.val, nxt.val, t * t * (3 - 2 * t));
    }
  }
  return stops[stops.length - 1].val;
}

const ZENITH_STOPS: Array<{ hour: number; val: RgbTuple }> = [
  { hour: 0, val: [0.02, 0.04, 0.12] },
  { hour: 4.5, val: [0.03, 0.06, 0.18] },
  { hour: 6, val: [0.16, 0.24, 0.56] },
  { hour: 8, val: [0.11, 0.34, 0.74] },
  { hour: 12, val: [0.10, 0.31, 0.72] },
  { hour: 16.5, val: [0.13, 0.35, 0.70] },
  { hour: 18.25, val: [0.18, 0.16, 0.44] },
  { hour: 19.75, val: [0.04, 0.06, 0.18] },
  { hour: 24, val: [0.02, 0.04, 0.12] },
];

const MID_SKY_STOPS: Array<{ hour: number; val: RgbTuple }> = [
  { hour: 0, val: [0.04, 0.07, 0.20] },
  { hour: 4.5, val: [0.06, 0.10, 0.26] },
  { hour: 6, val: [0.46, 0.44, 0.72] },
  { hour: 8, val: [0.30, 0.64, 0.95] },
  { hour: 12, val: [0.30, 0.64, 0.95] },
  { hour: 16.5, val: [0.36, 0.64, 0.90] },
  { hour: 18.25, val: [0.62, 0.34, 0.48] },
  { hour: 19.75, val: [0.08, 0.11, 0.26] },
  { hour: 24, val: [0.04, 0.07, 0.20] },
];

const HORIZON_STOPS: Array<{ hour: number; val: RgbTuple }> = [
  { hour: 0, val: [0.07, 0.11, 0.24] },
  { hour: 4.5, val: [0.12, 0.16, 0.30] },
  { hour: 6, val: [0.96, 0.64, 0.46] },
  { hour: 8, val: [0.74, 0.89, 1.0] },
  { hour: 12, val: [0.74, 0.89, 1.0] },
  { hour: 16.5, val: [0.86, 0.88, 0.92] },
  { hour: 18.25, val: [0.98, 0.52, 0.28] },
  { hour: 19.75, val: [0.16, 0.16, 0.34] },
  { hour: 24, val: [0.07, 0.11, 0.24] },
];

const SUN_COLOR_STOPS: Array<{ hour: number; val: RgbTuple }> = [
  { hour: 0, val: [0.62, 0.74, 1.0] },
  { hour: 5.2, val: [0.62, 0.74, 1.0] },
  { hour: 6, val: [1.0, 0.66, 0.45] },
  { hour: 8, val: [1.0, 0.95, 0.83] },
  { hour: 12, val: [1.0, 0.96, 0.88] },
  { hour: 16.5, val: [1.0, 0.90, 0.72] },
  { hour: 18.25, val: [1.0, 0.56, 0.30] },
  { hour: 19.5, val: [0.66, 0.76, 1.0] },
  { hour: 24, val: [0.62, 0.74, 1.0] },
];

export function computeAtmosphereProfile(
  timeMinutes: number,
  season: SeasonId,
  weather: WeatherId,
): AtmosphereProfile {
  const hour = (((timeMinutes % 1440) + 1440) % 1440) / 60;
  const phase = getTimePhase(timeMinutes);

  // Solar arc: rises at 06:00 (+X), peaks 12:00 (+Y), sets 18:00 (-X)
  // Always keep a Z tilt (-0.42) so shadows angle cleanly toward camera/terrain
  const sunAngle = ((hour - 6) / 12) * Math.PI;
  const rawSunY = Math.sin(sunAngle);
  const rawSunX = Math.cos(sunAngle);
  const sunMag = Math.hypot(rawSunX, Math.max(0.18, rawSunY), -0.42);
  const sunDayDir: RgbTuple = [rawSunX / sunMag, Math.max(0.18, rawSunY) / sunMag, -0.42 / sunMag];

  // Moon travels opposite arc above horizon at night, positioned cleanly in the upper sky clearing
  const moonAngle = sunAngle + Math.PI;
  const rawMoonY = Math.sin(moonAngle);
  const rawMoonX = Math.cos(moonAngle) - 0.46;
  const moonY = Math.max(0.24, rawMoonY * 0.34);
  const moonZ = -0.84;
  const moonMag = Math.hypot(rawMoonX, moonY, moonZ);
  const moonDir: RgbTuple = [rawMoonX / moonMag, moonY / moonMag, moonZ / moonMag];

  const daylightWeight = clamp01((rawSunY + 0.12) / 0.38);
  const isNightKeyLight = daylightWeight < 0.25;
  const sunDir = isNightKeyLight ? moonDir : sunDayDir;

  let zenithColor = sampleKeyframes(hour, ZENITH_STOPS, lerpRgb);
  let midSkyColor = sampleKeyframes(hour, MID_SKY_STOPS, lerpRgb);
  let horizonColor = sampleKeyframes(hour, HORIZON_STOPS, lerpRgb);
  let sunColor = sampleKeyframes(hour, SUN_COLOR_STOPS, lerpRgb);

  const sunIntensityBase = lerp(0.085, 3.0, daylightWeight);
  const hemiSkyBase = lerpRgb([0.08, 0.16, 0.42], [0.44, 0.70, 1.0], daylightWeight);
  const hemiGroundBase = lerpRgb([0.02, 0.04, 0.10], [0.09, 0.15, 0.10], daylightWeight);
  let hemiIntensity = lerp(0.042, 0.24, daylightWeight);
  let rimIntensity = lerp(0.032, 0.10, daylightWeight);
  let sunIntensity = sunIntensityBase;

  const twilightBoost = Math.max(
    0,
    1 - Math.min(Math.abs(hour - 6), Math.abs(hour - 18.25)) / 1.4,
  );
  const sunGlowColor: RgbTuple = lerpRgb([1.0, 0.94, 0.76], [1.0, 0.48, 0.22], twilightBoost);

  // Weather atmospheric adjustments
  const isRain = weather === 'rain';
  const isStorm = weather === 'storm';
  const isSnow = weather === 'snow';
  const isFog = weather === 'fog';
  const overcast = isStorm ? 0.90 : isRain ? 0.72 : isSnow ? 0.68 : isFog ? 0.52 : 0;

  if (overcast > 0) {
    const stormSky: RgbTuple = isSnow
      ? [0.68, 0.76, 0.85]
      : isFog
        ? [0.72, 0.78, 0.84]
        : [0.22, 0.28, 0.37];
    const nightShift = 1 - daylightWeight;
    const targetSky = lerpRgb(stormSky, [0.05, 0.07, 0.13], nightShift * 0.85);
    zenithColor = lerpRgb(zenithColor, targetSky, overcast * 0.84);
    midSkyColor = lerpRgb(midSkyColor, targetSky, overcast * 0.82);
    horizonColor = lerpRgb(horizonColor, lerpRgb(targetSky, [0.58, 0.66, 0.74], daylightWeight * 0.35), overcast * 0.82);
    sunIntensity *= 1 - overcast * 0.70;
    hemiIntensity += overcast * 0.12;
    sunColor = lerpRgb(sunColor, [0.85, 0.90, 0.96], overcast * 0.60);
  }

  // Seasonal palette adjustments
  let foliageMix = 0.0;
  let foliageRemap: RgbTuple = [0.72, 1.0, 0.42];
  let autumnBlend = 0.0;
  let snowCover = 0.0;

  if (season === 'spring') {
    foliageMix = 0.28;
    foliageRemap = [0.78, 1.48, 0.44];
  } else if (season === 'autumn') {
    foliageMix = 0.92;
    foliageRemap = [2.05, 0.90, 0.20];
    autumnBlend = 1.0;
    horizonColor = lerpRgb(horizonColor, [0.96, 0.74, 0.52], daylightWeight * 0.22);
  } else if (season === 'winter') {
    foliageMix = 0.72;
    foliageRemap = [0.58, 0.88, 0.94];
    snowCover = isSnow ? 0.95 : 0.74;
    horizonColor = lerpRgb(horizonColor, [0.82, 0.90, 0.98], daylightWeight * 0.28);
  } else if (isSnow) {
    snowCover = 0.55;
  }

  const fogColor = horizonColor;
  const fogDensity = isFog ? 0.017 : isStorm ? 0.0115 : isRain || isSnow ? 0.0086 : 0.0048;

  const starOpacity = clamp01((1 - daylightWeight * 1.4) * (1 - overcast * 0.85));
  const moonOpacity = clamp01((1 - daylightWeight * 1.25) * (1 - overcast * 0.7));

  const cloudBase: RgbTuple = lerpRgb([0.24, 0.30, 0.48], [0.98, 0.99, 1.0], daylightWeight);
  const cloudWarm = lerpRgb(cloudBase, [1.0, 0.72, 0.54], twilightBoost * 0.65);
  const cloudTint = lerpRgb(cloudWarm, lerpRgb([0.12, 0.15, 0.22], [0.46, 0.52, 0.60], daylightWeight), overcast);

  const wetness = isStorm ? 1.0 : isRain ? 0.82 : 0.0;
  const windStrength = isStorm ? 2.4 : isRain ? 1.65 : isSnow ? 1.25 : season === 'autumn' ? 1.35 : 1.0;
  const fireflyFactor = season !== 'winter' && !isRain && !isStorm ? clamp01(1 - daylightWeight * 1.6) : 0;
  const exposure = lerp(0.72, 0.90, daylightWeight) * (1 - snowCover * 0.16);

  return {
    phase,
    sunDir,
    moonDir,
    isNightKeyLight,
    sunColor,
    sunIntensity,
    hemiSky: hemiSkyBase,
    hemiGround: hemiGroundBase,
    hemiIntensity,
    rimIntensity,
    zenithColor,
    midSkyColor,
    horizonColor,
    sunGlowColor,
    fogColor,
    fogDensity,
    starOpacity,
    moonOpacity,
    overcast,
    cloudTint,
    foliageMix,
    foliageRemap,
    autumnBlend,
    snowCover,
    wetness,
    windStrength,
    fireflyFactor,
    exposure,
  };
}
