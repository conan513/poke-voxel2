import type { MoveCategory, PokemonType } from '../game/types';

export type BattleActionKind = 'physical' | 'special' | 'status' | 'recoil' | 'faint' | 'cry';

export type MoveVfxPattern =
  | 'impact'
  | 'slash'
  | 'orb'
  | 'beam'
  | 'bolt'
  | 'leaf'
  | 'bubble'
  | 'rock'
  | 'ring';

export interface MoveVisualStyle {
  primaryHex: number;
  accentHex: number;
  pattern: MoveVfxPattern;
  durationMs: number;
  impactTimeMs: number;
}

export interface ProceduralBattlePose {
  forwardDist: number;
  hopY: number;
  pitch: number;
  roll: number;
  scaleXZ: number;
  scaleY: number;
}

export interface BattleClipCandidates<T> {
  idle?: T | null;
  battleIdle?: T | null;
  walk?: T | null;
  blink?: T | null;
  cry?: T | null;
  battleCry?: T | null;
  physical?: T | null;
  special?: T | null;
  status?: T | null;
  recoil?: T | null;
  faint?: T | null;
  hurt?: T | null;
  angry?: T | null;
  attack?: T | null;
}

const TYPE_HEX: Record<PokemonType, { primary: number; accent: number }> = {
  normal: { primary: 0xf1f5f9, accent: 0xfef08a },
  fire: { primary: 0xf97316, accent: 0xfde047 },
  water: { primary: 0x38bdf8, accent: 0xe0f2fe },
  grass: { primary: 0x4ade80, accent: 0xbef264 },
  electric: { primary: 0xfacc15, accent: 0xfef9c3 },
  ice: { primary: 0x67e8f9, accent: 0xf0fdfa },
  fighting: { primary: 0xef4444, accent: 0xfdba74 },
  poison: { primary: 0xc026d3, accent: 0xf5d0fe },
  ground: { primary: 0xd97706, accent: 0xfde68a },
  flying: { primary: 0xc4b5fd, accent: 0xf5f3ff },
  psychic: { primary: 0xf43f5e, accent: 0xfbcfe8 },
  bug: { primary: 0xa3e635, accent: 0xecfccb },
  rock: { primary: 0xb45309, accent: 0xfcd34d },
  ghost: { primary: 0x8b5cf6, accent: 0xddd6fe },
  dragon: { primary: 0x6366f1, accent: 0xa5f3fc },
  dark: { primary: 0x475569, accent: 0xa855f7 },
  steel: { primary: 0xcbd5e1, accent: 0xf8fafc },
  fairy: { primary: 0xf472b6, accent: 0xfdf2f8 },
};

export function getMoveVisualStyle(
  moveType: PokemonType,
  category: MoveCategory,
): MoveVisualStyle {
  const palette = TYPE_HEX[moveType] ?? TYPE_HEX.normal;

  if (category === 'status') {
    return {
      primaryHex: palette.primary,
      accentHex: palette.accent,
      pattern: 'ring',
      durationMs: 820,
      impactTimeMs: 420,
    };
  }

  let pattern: MoveVfxPattern = category === 'physical' ? 'impact' : 'beam';
  if (moveType === 'electric') pattern = category === 'physical' ? 'slash' : 'bolt';
  else if (moveType === 'fire') pattern = 'orb';
  else if (moveType === 'water') pattern = 'bubble';
  else if (moveType === 'grass' || moveType === 'bug') pattern = 'leaf';
  else if (moveType === 'rock' || moveType === 'ground') pattern = 'rock';
  else if (moveType === 'dark' || moveType === 'dragon' || moveType === 'fighting' || moveType === 'steel') {
    pattern = category === 'physical' ? 'slash' : 'orb';
  } else if (moveType === 'ghost' || moveType === 'psychic' || moveType === 'fairy') {
    pattern = 'beam';
  }

  return {
    primaryHex: palette.primary,
    accentHex: palette.accent,
    pattern,
    durationMs: category === 'physical' ? 880 : 960,
    impactTimeMs: category === 'physical' ? 380 : 480,
  };
}

export function selectClipForBattleAction<T>(
  clips: BattleClipCandidates<T>,
  kind: BattleActionKind,
  hasBones: (clip: T) => boolean = () => true,
): T | null {
  const pick = (...candidates: Array<T | null | undefined>): T | null => {
    for (const c of candidates) {
      if (c && hasBones(c)) return c;
    }
    return null;
  };

  switch (kind) {
    case 'physical':
      return pick(clips.physical, clips.attack, clips.battleCry, clips.cry, clips.angry);
    case 'special':
      return pick(clips.special, clips.physical, clips.battleCry, clips.cry, clips.angry);
    case 'status':
      return pick(clips.status, clips.battleCry, clips.cry, clips.angry, clips.special, clips.physical);
    case 'recoil':
      return pick(clips.recoil, clips.hurt, clips.cry);
    case 'faint':
      return pick(clips.faint);
    case 'cry':
      return pick(clips.battleCry, clips.cry, clips.angry);
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure procedural battle motion curve used alongside or in place of Bedrock bone clips
 * so all 16 species exhibit clear windup -> strike -> recovery / recoil / KO body physics.
 */
export function computeProceduralBattleMotion(
  kind: BattleActionKind,
  progress01: number,
  hasDedicatedClip = false,
): ProceduralBattlePose {
  const t = clamp01(progress01);
  const blend = hasDedicatedClip ? 0.55 : 1.0;

  if (kind === 'physical') {
    if (t < 0.28) {
      const u = smoothstep(0, 0.28, t);
      return {
        forwardDist: -0.25 * u,
        hopY: 0.04 * u * blend,
        pitch: 0.16 * u * blend,
        roll: 0,
        scaleXZ: 1 + 0.08 * u * blend,
        scaleY: 1 - 0.09 * u * blend,
      };
    }
    if (t < 0.52) {
      const u = smoothstep(0.28, 0.52, t);
      return {
        forwardDist: -0.25 + 1.45 * u,
        hopY: Math.sin(u * Math.PI) * 0.34,
        pitch: (0.16 - 0.44 * u) * blend,
        roll: 0,
        scaleXZ: 1 - 0.08 * Math.sin(u * Math.PI) * blend,
        scaleY: 1 + 0.12 * Math.sin(u * Math.PI) * blend,
      };
    }
    const u = smoothstep(0.52, 1.0, t);
    return {
      forwardDist: 1.2 * (1 - u),
      hopY: Math.sin(u * Math.PI) * 0.12 * (1 - u),
      pitch: -0.28 * (1 - u) * blend,
      roll: 0,
      scaleXZ: 1,
      scaleY: 1,
    };
  }

  if (kind === 'special') {
    if (t < 0.34) {
      const u = smoothstep(0, 0.34, t);
      return {
        forwardDist: -0.14 * u,
        hopY: 0.2 * u * blend,
        pitch: 0.2 * u * blend,
        roll: 0,
        scaleXZ: 1 - 0.05 * u * blend,
        scaleY: 1 + 0.1 * u * blend,
      };
    }
    if (t < 0.62) {
      const u = smoothstep(0.34, 0.52, t);
      return {
        forwardDist: -0.14 + 0.62 * u,
        hopY: 0.2 * (1 - u * 0.6) * blend,
        pitch: (0.2 - 0.38 * u) * blend,
        roll: 0,
        scaleXZ: 1 + 0.09 * Math.sin(u * Math.PI) * blend,
        scaleY: 1 - 0.06 * Math.sin(u * Math.PI) * blend,
      };
    }
    const u = smoothstep(0.62, 1.0, t);
    return {
      forwardDist: 0.48 * (1 - u),
      hopY: 0.08 * (1 - u) * blend,
      pitch: -0.18 * (1 - u) * blend,
      roll: 0,
      scaleXZ: 1,
      scaleY: 1,
    };
  }

  if (kind === 'status') {
    const pulse = Math.sin(t * Math.PI);
    return {
      forwardDist: 0.18 * pulse,
      hopY: Math.abs(Math.sin(t * Math.PI * 2)) * 0.22 * blend,
      pitch: Math.sin(t * Math.PI * 2) * 0.12 * blend,
      roll: Math.sin(t * Math.PI * 4) * 0.14 * (1 - t * 0.4) * blend,
      scaleXZ: 1 + 0.08 * pulse * blend,
      scaleY: 1 + 0.1 * Math.sin(t * Math.PI * 2) * blend,
    };
  }

  if (kind === 'recoil') {
    if (t < 0.22) {
      const u = smoothstep(0, 0.22, t);
      return {
        forwardDist: -0.52 * u,
        hopY: 0.14 * Math.sin(u * Math.PI) * blend,
        pitch: 0.32 * u * blend,
        roll: 0.24 * u * blend,
        scaleXZ: 1 + 0.14 * u * blend,
        scaleY: 1 - 0.15 * u * blend,
      };
    }
    const u = smoothstep(0.22, 1.0, t);
    const decay = 1 - u;
    return {
      forwardDist: -0.52 * decay,
      hopY: 0,
      pitch: 0.32 * decay * Math.cos(u * Math.PI * 1.5) * blend,
      roll: 0.24 * decay * Math.cos(u * Math.PI * 2) * blend,
      scaleXZ: 1 + 0.14 * decay * blend,
      scaleY: 1 - 0.15 * decay * blend,
    };
  }

  if (kind === 'faint') {
    const fall = smoothstep(0, 0.68, t);
    const wobble = t < 0.35 ? Math.sin(t * Math.PI * 6) * 0.12 * (1 - t / 0.35) : 0;
    return {
      forwardDist: -0.22 * fall,
      hopY: -0.14 * fall * blend,
      pitch: 0.42 * fall * blend,
      roll: (1.35 * fall + wobble) * blend,
      scaleXZ: 1 - 0.08 * fall,
      scaleY: 1 - 0.16 * fall,
    };
  }

  // 'cry'
  const arch = Math.sin(t * Math.PI);
  return {
    forwardDist: 0.16 * arch,
    hopY: 0.24 * arch * blend,
    pitch: -0.18 * Math.sin(t * Math.PI * 2) * blend,
    roll: 0,
    scaleXZ: 1 - 0.04 * arch * blend,
    scaleY: 1 + 0.08 * arch * blend,
  };
}
