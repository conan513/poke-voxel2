import * as THREE from 'three';

export type MolangValue = number | string;
export type BedrockVec3 = [MolangValue, MolangValue, MolangValue];

export interface BedrockKeyframeObj {
  pre?: BedrockVec3 | MolangValue;
  post?: BedrockVec3 | MolangValue;
  lerp_mode?: string;
}

export type BedrockChannel =
  | MolangValue
  | BedrockVec3
  | Record<string, BedrockVec3 | MolangValue | BedrockKeyframeObj>;

export interface BedrockBoneAnim {
  rotation?: BedrockChannel;
  position?: BedrockChannel;
  scale?: BedrockChannel;
}

export interface BedrockAnimationClip {
  loop?: boolean | string;
  animation_length?: number;
  bones?: Record<string, BedrockBoneAnim>;
}

export interface BedrockAnimationFile {
  format_version?: string;
  animations: Record<string, BedrockAnimationClip>;
}

const DEG2RAD = Math.PI / 180;

export interface MolangContext {
  velocityY?: number;
  velocityUp?: number;
  velocityForward?: number;
  velocityRight?: number;
  yawChange?: number;
  pitchChange?: number;
  dive?: number;
  inputUp?: number;
  inputForward?: number;
  inputRight?: number;
  variables?: Readonly<Record<string, number>>;
}

type MolangFn = (t: number, context?: MolangContext) => number;
const compiledExprCache = new Map<string, MolangFn>();
const molangQueryContextKeys: Record<string, keyof MolangContext> = {
  'q.r.velocity_y': 'velocityY',
  'q.r.velocity_up': 'velocityUp',
  'q.r.velocity_forward': 'velocityForward',
  'q.r.velocity_right': 'velocityRight',
  'q.r.yaw_change': 'yawChange',
  'q.r.pitch_change': 'pitchChange',
  'q.r.dive': 'dive',
  'q.r.input_up': 'inputUp',
  'q.r.input_forward': 'inputForward',
  'q.r.input_right': 'inputRight',
  'query.riding_yaw_change': 'yawChange',
};

function hashMolangSource(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

function sampleMolangNoise(seed: number, time: number): number {
  const scaledTime = time * 3;
  const step = Math.floor(scaledTime);
  const blend = scaledTime - step;
  const easedBlend = blend * blend * (3 - 2 * blend);
  const sample = (index: number) => {
    const value = Math.sin(seed * 0.0001 + index * 127.1) * 43758.5453;
    return value - Math.floor(value);
  };
  const first = sample(step);
  return first + (sample(step + 1) - first) * easedBlend;
}

/**
 * Safe recursive-descent Molang numeric expression compiler (no eval / Function).
 * Supports arithmetic, animation time, common runtime queries, variables, and Cobblemon math helpers.
 */
export function compileMolang(expr: MolangValue): MolangFn {
  if (typeof expr === 'number') {
    const val = Number.isFinite(expr) ? expr : 0;
    return () => val;
  }
  const src = String(expr).trim();
  if (!src) return () => 0;
  const cached = compiledExprCache.get(src);
  if (cached) return cached;
  const randomSeed = hashMolangSource(src);

  const num = Number(src);
  if (Number.isFinite(num)) {
    const fn = () => num;
    compiledExprCache.set(src, fn);
    return fn;
  }

  let pos = 0;

  const skipWs = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  };

  const parseExpr = (): MolangFn => parseAddSub();

  const parseAddSub = (): MolangFn => {
    let left = parseMulDiv();
    while (true) {
      skipWs();
      const ch = src[pos];
      if (ch === '+') {
        pos++;
        const right = parseMulDiv();
        const prev = left;
        left = (t, context) => prev(t, context) + right(t, context);
      } else if (ch === '-') {
        pos++;
        const right = parseMulDiv();
        const prev = left;
        left = (t, context) => prev(t, context) - right(t, context);
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): MolangFn => {
    let left = parseUnary();
    while (true) {
      skipWs();
      const ch = src[pos];
      if (ch === '*') {
        pos++;
        const right = parseUnary();
        const prev = left;
        left = (t, context) => prev(t, context) * right(t, context);
      } else if (ch === '/') {
        pos++;
        const right = parseUnary();
        const prev = left;
        left = (t, context) => {
          const d = right(t, context);
          return d === 0 ? 0 : prev(t, context) / d;
        };
      } else if (ch === '%') {
        pos++;
        const right = parseUnary();
        const prev = left;
        left = (t, context) => {
          const d = right(t, context);
          return d === 0 ? 0 : prev(t, context) % d;
        };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): MolangFn => {
    skipWs();
    if (src[pos] === '-') {
      pos++;
      const inner = parseUnary();
      return (t, context) => -inner(t, context);
    }
    if (src[pos] === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): MolangFn => {
    skipWs();
    if (src[pos] === '(') {
      pos++;
      const inner = parseExpr();
      skipWs();
      if (src[pos] === ')') pos++;
      return inner;
    }

    // Number literal
    const numMatch = src.slice(pos).match(/^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/);
    if (numMatch) {
      pos += numMatch[0].length;
      const v = parseFloat(numMatch[0]);
      return () => (Number.isFinite(v) ? v : 0);
    }

    // Identifier / query / math.*
    const idMatch = src.slice(pos).match(/^[a-zA-Z_][a-zA-Z0-9_.]*/);
    if (idMatch) {
      const ident = idMatch[0].toLowerCase();
      pos += idMatch[0].length;
      skipWs();
      if (src[pos] === '(') {
        pos++;
        const args: MolangFn[] = [];
        skipWs();
        if (src[pos] !== ')') {
          while (pos < src.length) {
            args.push(parseExpr());
            skipWs();
            if (src[pos] === ',') {
              pos++;
            } else {
              break;
            }
          }
        }
        skipWs();
        if (src[pos] === ')') pos++;

        const a0 = args[0] ?? (() => 0);
        const a1 = args[1] ?? (() => 0);
        const a2 = args[2] ?? (() => 0);
        const queryContextKey = molangQueryContextKeys[ident];
        if (queryContextKey) {
          return (_t, context) => {
            const value = context?.[queryContextKey];
            return typeof value === 'number' ? value : 0;
          };
        }
        if (ident === 'math.sin') return (t, context) => Math.sin(a0(t, context) * DEG2RAD);
        if (ident === 'math.cos') return (t, context) => Math.cos(a0(t, context) * DEG2RAD);
        if (ident === 'math.abs') return (t, context) => Math.abs(a0(t, context));
        if (ident === 'math.floor') return (t, context) => Math.floor(a0(t, context));
        if (ident === 'math.ceil') return (t, context) => Math.ceil(a0(t, context));
        if (ident === 'math.round') return (t, context) => Math.round(a0(t, context));
        if (ident === 'math.sqrt') return (t, context) => Math.sqrt(Math.max(0, a0(t, context)));
        if (ident === 'math.pow') return (t, context) => Math.pow(a0(t, context), a1(t, context));
        if (ident === 'math.exp') return (t, context) => Math.exp(Math.max(-80, Math.min(80, a0(t, context))));
        if (ident === 'math.min') return (t, context) => Math.min(a0(t, context), a1(t, context));
        if (ident === 'math.max') return (t, context) => Math.max(a0(t, context), a1(t, context));
        if (ident === 'math.clamp') return (t, context) => Math.max(a1(t, context), Math.min(a2(t, context), a0(t, context)));
        if (ident === 'math.mod') {
          return (t, context) => {
            const b = a1(t, context);
            if (b === 0) return 0;
            return ((a0(t, context) % b) + b) % b;
          };
        }
        if (ident === 'math.random' || ident === 'math.random_integer') {
          return (t, context) => {
            const min = args.length > 1 ? a0(t, context) : 0;
            const max = args.length > 1 ? a1(t, context) : args.length === 1 ? a0(t, context) : 1;
            const random = sampleMolangNoise(randomSeed, t);
            if (ident === 'math.random_integer') {
              return Math.floor(random * (Math.floor(max) - Math.ceil(min) + 1)) + Math.ceil(min);
            }
            return min + (max - min) * random;
          };
        }
        return () => 0;
      }

      const queryContextKey = molangQueryContextKeys[ident];
      if (queryContextKey) {
        return (_t, context) => {
          const value = context?.[queryContextKey];
          return typeof value === 'number' ? value : 0;
        };
      }
      if (ident.startsWith('variable.') || ident.startsWith('v.')) {
        const name = ident.startsWith('variable.') ? ident.slice(9) : ident.slice(2);
        return (_t, context) => context?.variables?.[name] ?? 0;
      }

      if (
        ident === 'q.anim_time' ||
        ident === 'query.anim_time' ||
        ident === 'q.life_time' ||
        ident === 'query.life_time'
      ) {
        return (t) => t;
      }
      if (ident === 'math.pi') return () => Math.PI;
      return () => 0;
    }

    // Fallback advance to prevent infinite loop
    pos++;
    return () => 0;
  };

  let fn: MolangFn;
  try {
    fn = parseExpr();
  } catch {
    fn = () => 0;
  }
  compiledExprCache.set(src, fn);
  return fn;
}

type Vec3Evaluator = (t: number, out: [number, number, number], context?: MolangContext) => void;

function compileVec3(raw: BedrockVec3 | MolangValue, defaultScalar = 0): Vec3Evaluator {
  if (Array.isArray(raw)) {
    const fx = compileMolang(raw[0] ?? defaultScalar);
    const fy = compileMolang(raw[1] ?? defaultScalar);
    const fz = compileMolang(raw[2] ?? defaultScalar);
    return (t, out, context) => {
      out[0] = fx(t, context);
      out[1] = fy(t, context);
      out[2] = fz(t, context);
    };
  }
  const f = compileMolang(raw);
  return (t, out) => {
    const v = f(t);
    out[0] = v;
    out[1] = v;
    out[2] = v;
  };
}

interface CompiledKeyframe {
  time: number;
  pre: Vec3Evaluator;
  post: Vec3Evaluator;
  catmull: boolean;
}

export type ChannelEvaluator = (t: number, out: [number, number, number], context?: MolangContext) => void;

function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

function compileChannel(channel: BedrockChannel | undefined, defaultScalar: number): ChannelEvaluator | null {
  if (channel === undefined) return null;
  if (typeof channel === 'number' || typeof channel === 'string' || Array.isArray(channel)) {
    return compileVec3(channel, defaultScalar);
  }

  const frames: CompiledKeyframe[] = Object.entries(channel)
    .map(([ts, val]) => {
      const time = Number(ts);
      if (!Number.isFinite(time)) return null;
      if (Array.isArray(val) || typeof val === 'number' || typeof val === 'string') {
        const ev = compileVec3(val, defaultScalar);
        return { time, pre: ev, post: ev, catmull: false };
      }
      const postRaw = val.post ?? val.pre ?? [defaultScalar, defaultScalar, defaultScalar];
      const preRaw = val.pre ?? postRaw;
      return {
        time,
        pre: compileVec3(preRaw, defaultScalar),
        post: compileVec3(postRaw, defaultScalar),
        catmull: val.lerp_mode === 'catmullrom',
      };
    })
    .filter((f): f is CompiledKeyframe => Boolean(f))
    .sort((a, b) => a.time - b.time);

  if (frames.length === 0) return null;
  if (frames.length === 1) {
    const only = frames[0];
    return (t, out) => only.post(t, out);
  }

  const aBuf: [number, number, number] = [0, 0, 0];
  const bBuf: [number, number, number] = [0, 0, 0];
  const p0Buf: [number, number, number] = [0, 0, 0];
  const p3Buf: [number, number, number] = [0, 0, 0];

  return (t, out, context) => {
    if (t <= frames[0].time) {
      frames[0].post(t, out, context);
      return;
    }
    const lastIdx = frames.length - 1;
    if (t >= frames[lastIdx].time) {
      frames[lastIdx].pre(t, out, context);
      return;
    }
    let idx = 0;
    for (let i = 0; i < lastIdx; i++) {
      if (t >= frames[i].time && t <= frames[i + 1].time) {
        idx = i;
        break;
      }
    }
    const f1 = frames[idx];
    const f2 = frames[idx + 1];
    const span = f2.time - f1.time;
    const u = span > 1e-6 ? (t - f1.time) / span : 0;

    f1.post(t, aBuf, context);
    f2.pre(t, bBuf, context);

    if (f1.catmull || f2.catmull) {
      const f0 = frames[Math.max(0, idx - 1)];
      const f3 = frames[Math.min(lastIdx, idx + 2)];
      f0.post(t, p0Buf, context);
      f3.pre(t, p3Buf, context);
      out[0] = catmullRom(p0Buf[0], aBuf[0], bBuf[0], p3Buf[0], u);
      out[1] = catmullRom(p0Buf[1], aBuf[1], bBuf[1], p3Buf[1], u);
      out[2] = catmullRom(p0Buf[2], aBuf[2], bBuf[2], p3Buf[2], u);
    } else {
      out[0] = aBuf[0] + (bBuf[0] - aBuf[0]) * u;
      out[1] = aBuf[1] + (bBuf[1] - aBuf[1]) * u;
      out[2] = aBuf[2] + (bBuf[2] - aBuf[2]) * u;
    }
  };
}

export interface CompiledBoneClip {
  rotation: ChannelEvaluator | null;
  position: ChannelEvaluator | null;
  scale: ChannelEvaluator | null;
}

export interface CompiledClip {
  name: string;
  loop: boolean;
  length: number;
  isFullPose: boolean;
  bones: Map<string, CompiledBoneClip>;
}

const compiledAnimCache = new WeakMap<BedrockAnimationFile, Map<string, CompiledClip>>();

export function getCompiledAnimations(file: BedrockAnimationFile): Map<string, CompiledClip> {
  const existing = compiledAnimCache.get(file);
  if (existing) return existing;

  const map = new Map<string, CompiledClip>();
  for (const [fullName, raw] of Object.entries(file.animations ?? {})) {
    const shortName = fullName.split('.').slice(2).join('.') || fullName;
    const bones = new Map<string, CompiledBoneClip>();
    for (const [boneName, boneAnim] of Object.entries(raw.bones ?? {})) {
      bones.set(boneName, {
        rotation: compileChannel(boneAnim.rotation, 0),
        position: compileChannel(boneAnim.position, 0),
        scale: compileChannel(boneAnim.scale, 1),
      });
    }
    const isLoop = raw.loop === true || raw.loop === 'true';
    const length = raw.animation_length ?? 4;
    const clip: CompiledClip = {
      name: shortName,
      loop: Boolean(isLoop),
      length: length > 0 ? length : 4,
      isFullPose: false,
      bones,
    };
    map.set(shortName, clip);
  }

  // Classify full-pose clips (e.g. pikachu.physical, squirtle.special, bulbasaur.faint)
  // vs additive delta clips (e.g. recoil, cry, geodude.status) by comparing t=0 shared bone rotations.
  const refIdle =
    map.get('battle_idle') ??
    map.get('ground_idle') ??
    map.get('idle') ??
    map.get('ground_idle_base') ??
    map.get('water_idle') ??
    map.get('surfacewater_idle') ??
    map.get('water_surface_idle');
  if (refIdle) {
    const tmp: [number, number, number] = [0, 0, 0];
    for (const clip of map.values()) {
      if (
        clip === refIdle ||
        /^(ground_idle|battle_idle|idle|ground_walk|ground_run|water_|surfacewater_|water_surface_|surface_water_)/.test(
          clip.name,
        )
      ) {
        clip.isFullPose = true;
        continue;
      }
      let nonZeroShared = 0;
      for (const [boneName, ch] of clip.bones.entries()) {
        if (!ch.rotation || !refIdle.bones.has(boneName)) continue;
        ch.rotation(0, tmp);
        if (Math.abs(tmp[0]) + Math.abs(tmp[1]) + Math.abs(tmp[2]) > 0.5) {
          nonZeroShared++;
          if (nonZeroShared >= 2) break;
        }
      }
      clip.isFullPose = nonZeroShared >= 2;
    }
  }

  compiledAnimCache.set(file, map);
  return map;
}

export function selectAnimationClips(clips: Map<string, CompiledClip>) {
  const idle =
    clips.get('ground_idle') ??
    clips.get('idle') ??
    clips.get('ground_idle_base') ??
    clips.get('ground_idle_placeholder') ??
    null;
  const battleIdle =
    clips.get('battle_idle') ??
    clips.get('battle_idle_base') ??
    clips.get('battle_idle_placeholder') ??
    idle;
  const walk =
    clips.get('ground_walk') ??
    clips.get('ground_run') ??
    clips.get('ground_walk_placeholder') ??
    clips.get('ground_run_placeholder') ??
    null;
  const waterIdle =
    clips.get('water_idle') ??
    clips.get('surfacewater_idle') ??
    clips.get('water_surface_idle') ??
    clips.get('surface_water_idle') ??
    null;
  const waterSwim =
    clips.get('water_swim') ??
    clips.get('surfacewater_swim') ??
    clips.get('water_surface_swim') ??
    clips.get('surface_water_swim') ??
    clips.get('swim') ??
    null;
  const airIdle = clips.get('air_idle') ?? clips.get('flying_idle') ?? null;
  const airFly = clips.get('air_fly') ?? clips.get('air_fast') ?? null;
  const airGlide = clips.get('air_glide') ?? null;
  const airWalk = clips.get('air_walk') ?? null;
  const airPose = clips.get('air_pose') ?? null;
  const airBattleIdle =
    clips.get('air_battle_idle') ??
    clips.get('battle_idle_air') ??
    clips.get('battle_air_idle') ??
    null;
  const airSleep = clips.get('air_sleep') ?? null;
  const airborne = Boolean(airIdle || airFly || airGlide || airWalk || airPose || airBattleIdle || airSleep);
  const blink = clips.get('blink') ?? null;
  const cry = clips.get('cry') ?? null;
  const battleCry = clips.get('battle_cry') ?? clips.get('alolan_battle_cry') ?? null;
  const physical = clips.get('physical') ?? clips.get('volttackle') ?? null;
  const special = clips.get('special') ?? null;
  const status = clips.get('status') ?? null;
  const recoil = clips.get('recoil') ?? null;
  const faint = clips.get('faint') ?? clips.get('ground_faint') ?? null;
  const hurt = clips.get('hurt') ?? null;
  const angry = clips.get('angry') ?? null;
  const attack = physical ?? special ?? battleCry ?? cry;

  return {
    idle,
    battleIdle,
    walk,
    waterIdle,
    waterSwim,
    airIdle,
    airFly,
    airGlide,
    airWalk,
    airPose,
    airBattleIdle,
    airSleep,
    airborne,
    blink,
    cry,
    battleCry,
    physical,
    special,
    status,
    recoil,
    faint,
    hurt,
    angry,
    attack,
  };
}

const _rotBuf: [number, number, number] = [0, 0, 0];
const _posBuf: [number, number, number] = [0, 0, 0];
const _scaleBuf: [number, number, number] = [1, 1, 1];

export interface BoneAccum {
  rx: number;
  ry: number;
  rz: number;
  px: number;
  py: number;
  pz: number;
  sx: number;
  sy: number;
  sz: number;
}

export function evaluateClipIntoMap(
  clip: CompiledClip,
  time: number,
  weight: number,
  accum: Map<string, BoneAccum>,
  context?: MolangContext,
) {
  if (weight <= 0.001) return;
  const t = clip.loop && clip.length > 0 ? ((time % clip.length) + clip.length) % clip.length : Math.min(time, clip.length);

  for (const [boneName, ch] of clip.bones.entries()) {
    let entry = accum.get(boneName);
    if (!entry) {
      entry = { rx: 0, ry: 0, rz: 0, px: 0, py: 0, pz: 0, sx: 1, sy: 1, sz: 1 };
      accum.set(boneName, entry);
    }
    if (ch.rotation) {
      ch.rotation(t, _rotBuf, context);
      // Bedrock rotation -> Three.js ZYX signs: (-rx, -ry, +rz) in radians
      entry.rx += -_rotBuf[0] * DEG2RAD * weight;
      entry.ry += -_rotBuf[1] * DEG2RAD * weight;
      entry.rz += _rotBuf[2] * DEG2RAD * weight;
    }
    if (ch.position) {
      ch.position(t, _posBuf, context);
      // Bedrock position (1/16 block) -> Three.js (-px/16, +py/16, +pz/16)
      entry.px += (-_posBuf[0] / 16) * weight;
      entry.py += (_posBuf[1] / 16) * weight;
      entry.pz += (_posBuf[2] / 16) * weight;
    }
    if (ch.scale) {
      ch.scale(t, _scaleBuf, context);
      entry.sx = THREE.MathUtils.lerp(entry.sx, _scaleBuf[0], weight);
      entry.sy = THREE.MathUtils.lerp(entry.sy, _scaleBuf[1], weight);
      entry.sz = THREE.MathUtils.lerp(entry.sz, _scaleBuf[2], weight);
    }
  }
}
