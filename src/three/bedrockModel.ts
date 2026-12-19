import * as THREE from 'three';
import {
  type BattleActionKind,
  computeProceduralBattleMotion,
  selectClipForBattleAction,
} from './battleChoreography';
import {
  type BedrockAnimationFile,
  type BoneAccum,
  type CompiledClip,
  type MolangContext,
  evaluateClipIntoMap,
  getCompiledAnimations,
  selectAnimationClips,
} from './bedrockAnimation';

export interface BedrockCube {
  origin: [number, number, number];
  size: [number, number, number];
  uv?: [number, number];
  inflate?: number;
  mirror?: boolean;
  pivot?: [number, number, number];
  rotation?: [number, number, number];
}

export interface BedrockBone {
  name: string;
  parent?: string;
  pivot?: [number, number, number];
  rotation?: [number, number, number];
  mirror?: boolean;
  cubes?: BedrockCube[];
}

export interface BedrockGeoFile {
  format_version: string;
  'minecraft:geometry': Array<{
    description: {
      identifier: string;
      texture_width: number;
      texture_height: number;
    };
    bones: BedrockBone[];
  }>;
}

export interface BoneRestEntry {
  group: THREE.Group;
  restPos: THREE.Vector3;
  restRot: [number, number, number];
  isBlinkEyelid: boolean;
}

export interface AnimatedRig {
  slug: string;
  root: THREE.Group;
  modelRoot: THREE.Group;
  material: THREE.MeshStandardMaterial;
  bones: Map<string, BoneRestEntry>;
  clips: ReturnType<typeof selectAnimationClips> | null;
  actionClip: CompiledClip | null;
  actionKind: BattleActionKind | null;
  actionTime: number;
  actionDuration: number;
  actionHold: boolean;
  hitFlashTimer: number;
  hitFlashColor: THREE.Color;
  captureScale: number;
  baseScale: number;
  walkPhase: number;
  movementBlend: number;
  groundedY: number;
  airborne: boolean;
  lastAnimationPosition: THREE.Vector3 | null;
  lastAnimationYaw: number | null;
  legs: THREE.Object3D[];
  swimming: boolean;
  height: number;
}

const DEG2RAD = Math.PI / 180;

function getStablePhase(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  }
  return ((hash >>> 0) / 4294967296) * Math.PI * 2;
}

/**
 * Applies Minecraft Bedrock Euler rotation ([rx, ry, rz] degrees, ZYX order).
 * Since we mirror Bedrock X -> -X in Three.js while keeping +Y Up and -Z Forward,
 * the exact conjugated ZYX Euler signs in Three.js are (-rx, -ry, +rz).
 */
function applyBedrockRotation(obj: THREE.Object3D, rot?: [number, number, number]) {
  if (!rot) return;
  obj.rotation.order = 'ZYX';
  obj.rotation.set(-rot[0] * DEG2RAD, -rot[1] * DEG2RAD, rot[2] * DEG2RAD);
}

function shouldHideBoneByDefault(boneName: string): boolean {
  const n = boneName.toLowerCase();
  if (/^(vine|vines|tongue|beam|coolhat|glasses|acting_teeth|microphone)/i.test(n)) return true;
  if (n.includes('ditto')) return true;
  if (/^wings?_open/.test(n)) return true;
  if (/eyelid/.test(n)) return true;
  if (/^(mouth_open|mouth_half_open|mouth_full_open|mouth_tongue|mouth_pout|mouth_closed_happy|mouth_closed_sad)/.test(n)) {
    return true;
  }
  if (/^eyeshine_.*2$/.test(n)) return true;
  if (/^eye_expression_/.test(n)) return true;
  if (/^eye_wide/.test(n)) return true;
  if (/^(eye_happy_|eye_sad_)/.test(n)) return true;
  if (/(^|_)(happy|sad|angry|pout|blush|tear|hurt|recoil)(_|$|\d)/.test(n)) return true;
  if (/^(right_angry_eye|left_angry_eye|right_pupil_closed|left_pupil_closed|pupil_closed|pupil_happy)/.test(n)) {
    return true;
  }
  return false;
}

function buildBoxUvGeometry(
  cube: BedrockCube,
  bonePivot: [number, number, number],
  boneMirror: boolean,
  texW: number,
  texH: number,
): THREE.BufferGeometry | null {
  const [ox, oy, oz] = cube.origin;
  const [sx, sy, sz] = cube.size;
  const inf = cube.inflate ?? 0;
  const mirror = cube.mirror ?? boneMirror;
  const xEnd = ox + sx;
  const yEnd = oy + sy;
  const zEnd = oz + sz;

  // Map Bedrock X -> -X so character's right/left matches Three.js right-handed space.
  // Viewer looking at Front (-Z) sees +X_three (xMax = -ox) on LEFT and -X_three (xMin = -(ox+sx)) on RIGHT.
  const xMin = (-Math.max(ox, xEnd) - inf) / 16;
  const xMax = (-Math.min(ox, xEnd) + inf) / 16;
  const yMin = (Math.min(oy, yEnd) - inf) / 16;
  const yMax = (Math.max(oy, yEnd) + inf) / 16;
  const zMin = (Math.min(oz, zEnd) - inf) / 16;
  const zMax = (Math.max(oz, zEnd) + inf) / 16;

  const [u, v] = cube.uv ?? [0, 0];
  const w = sx;
  const h = Math.abs(sy);
  const d = Math.abs(sz);
  const signedDepth = sz;

  const uvRect = (px: number, py: number, pw: number, ph: number, flipX = false): [number, number, number, number] => {
    const uMin = Math.min(px, px + pw) / texW;
    const uMax = Math.max(px, px + pw) / texW;
    const vBottom = 1 - (py + ph) / texH;
    const vTop = 1 - py / texH;
    return flipX !== (pw < 0) ? [uMax, vBottom, uMin, vTop] : [uMin, vBottom, uMax, vTop];
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushFace = (
    verts: [number, number, number][],
    normal: [number, number, number],
    rect: [number, number, number, number],
  ) => {
    const base = positions.length / 3;
    for (const [vx, vy, vz] of verts) {
      positions.push(vx, vy, vz);
      normals.push(normal[0], normal[1], normal[2]);
    }
    const [u0, v0, u1, v1] = rect;
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Handle degenerate 0-thickness planes (eyes, pupils, brows, ears, fins, flames)
  // Respect cube.inflate along the plane's outward axis so pupils/brows/shines layer cleanly ahead of eyes/head.
  if (sx === 0) {
    const sideSign = ox < 0 ? 1 : ox > 0 ? -1 : 0;
    const x = (-ox + sideSign * inf) / 16;
    const uvWidth = Math.sign(signedDepth || 1) * Math.max(1, d);
    const r = uvRect(u, v + d, uvWidth, Math.max(1, h), mirror);
    pushFace(
      [
        [x, yMin, zMax],
        [x, yMin, zMin],
        [x, yMax, zMin],
        [x, yMax, zMax],
      ],
      [sideSign < 0 ? -1 : 1, 0, 0],
      r,
    );
  } else if (sz === 0) {
    const frontSign = oz <= 0 ? -1 : 1;
    const z = (oz + frontSign * inf) / 16;
    const uvWidth = Math.sign(w || 1) * Math.max(1, Math.abs(w));
    const r = uvRect(u, v, uvWidth, Math.max(1, h), mirror);
    pushFace(
      [
        [xMax, yMin, z],
        [xMin, yMin, z],
        [xMin, yMax, z],
        [xMax, yMax, z],
      ],
      [0, 0, frontSign],
      r,
    );
  } else if (sy === 0) {
    const upSign = oy < 0 ? -1 : 1;
    const y = (oy + upSign * inf) / 16;
    const uvWidth = Math.sign(w || 1) * Math.max(1, Math.abs(w));
    const r = uvRect(u + signedDepth, v, uvWidth, Math.max(1, d), mirror);
    pushFace(
      [
        [xMax, y, zMin],
        [xMin, y, zMin],
        [xMin, y, zMax],
        [xMax, y, zMax],
      ],
      [0, upSign, 0],
      r,
    );
  } else {
    // 6-sided box with Minecraft Bedrock box-UV unwrap mapped cleanly to Three.js (-X_bedrock -> +X_three)
    // Front (-Z, North): viewer's left is xMax (-X_bedrock), right is xMin (+X_bedrock)
    const frontUv = uvRect(u + signedDepth, v + d, w, h, mirror);
    const backUv = uvRect(u + signedDepth + w + signedDepth, v + d, w, h, mirror);
    const positiveXUv = mirror
      ? uvRect(u + d + w, v + d, signedDepth, h, true)
      : uvRect(u, v + d, signedDepth, h, false);
    const negativeXUv = mirror
      ? uvRect(u, v + d, signedDepth, h, true)
      : uvRect(u + d + w, v + d, signedDepth, h, false);
    const topUv = uvRect(u + signedDepth, v, w, d, mirror);
    const bottomUv = uvRect(u + signedDepth + w, v, w, d, mirror);
    pushFace(
      [
        [xMax, yMin, zMin],
        [xMin, yMin, zMin],
        [xMin, yMax, zMin],
        [xMax, yMax, zMin],
      ],
      [0, 0, -1],
      sz < 0 ? backUv : frontUv,
    );
    // Back (+Z, South): viewer's left is xMin (+X_bedrock), right is xMax (-X_bedrock)
    pushFace(
      [
        [xMin, yMin, zMax],
        [xMax, yMin, zMax],
        [xMax, yMax, zMax],
        [xMin, yMax, zMax],
      ],
      [0, 0, 1],
      sz < 0 ? frontUv : backUv,
    );
    // +X_three (Bedrock Right / -X_bedrock): viewer's left is zMax, right is zMin (seamless to Front's xMax edge)
    pushFace(
      [
        [xMax, yMin, zMax],
        [xMax, yMin, zMin],
        [xMax, yMax, zMin],
        [xMax, yMax, zMax],
      ],
      [1, 0, 0],
      sx < 0 ? negativeXUv : positiveXUv,
    );
    // -X_three (Bedrock Left / +X_bedrock): viewer's left is zMin, right is zMax (seamless to Front's xMin edge)
    pushFace(
      [
        [xMin, yMin, zMin],
        [xMin, yMin, zMax],
        [xMin, yMax, zMax],
        [xMin, yMax, zMin],
      ],
      [-1, 0, 0],
      sx < 0 ? positiveXUv : negativeXUv,
    );
    // Top (+Y): bottom edge (v0 = v+d) meets Front's top edge at zMin
    pushFace(
      [
        [xMax, yMax, zMin],
        [xMin, yMax, zMin],
        [xMin, yMax, zMax],
        [xMax, yMax, zMax],
      ],
      [0, 1, 0],
      sy < 0 ? bottomUv : topUv,
    );
    // Bottom (-Y): top edge (v1 = v) meets Front's bottom edge at zMin
    pushFace(
      [
        [xMax, yMin, zMax],
        [xMin, yMin, zMax],
        [xMin, yMin, zMin],
        [xMax, yMin, zMin],
      ],
      [0, -1, 0],
      sy < 0 ? topUv : bottomUv,
    );
  }

  if (positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  // Translate vertices relative to cube.pivot only when cube.rotation && cube.pivot (matching mesh attachment)
  const piv = cube.rotation && cube.pivot ? cube.pivot : bonePivot;
  geo.translate(piv[0] / 16, -piv[1] / 16, -piv[2] / 16);
  return geo;
}

export function buildBedrockModel(
  geoJson: BedrockGeoFile,
  texture: THREE.Texture,
  scale = 1,
  shadowTexture?: THREE.Texture,
  animJson?: BedrockAnimationFile | null,
  slug = '',
  textureLayers: Array<{ name: string; texture: THREE.Texture; emissive: boolean }> = [],
  airborne = false,
): AnimatedRig {
  const geoDef = geoJson['minecraft:geometry'][0];
  const texW = geoDef.description.texture_width || 64;
  const texH = geoDef.description.texture_height || 64;

  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.15,
    transparent: true,
    alphaTest: 0.05,
    side: THREE.DoubleSide,
  });
  const layerMaterials = textureLayers.map((layer) => new THREE.MeshStandardMaterial({
    map: layer.texture,
    color: 0xffffff,
    emissive: layer.emissive ? 0xffffff : 0x000000,
    emissiveMap: layer.emissive ? layer.texture : null,
    emissiveIntensity: layer.emissive ? 1 : 0,
    transparent: true,
    alphaTest: 0.01,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    toneMapped: false,
    side: THREE.DoubleSide,
  }));

  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  modelRoot.scale.setScalar(scale);
  root.add(modelRoot);

  const rawBones = new Map<string, { group: THREE.Group; def: BedrockBone; pivot: [number, number, number] }>();

  for (const boneDef of geoDef.bones) {
    const group = new THREE.Group();
    group.name = boneDef.name;
    group.rotation.order = 'ZYX';
    const pivot: [number, number, number] = boneDef.pivot ?? [0, 0, 0];
    applyBedrockRotation(group, boneDef.rotation);

    if (shouldHideBoneByDefault(boneDef.name)) {
      group.visible = false;
    }

    rawBones.set(boneDef.name, { group, def: boneDef, pivot });

    for (const cube of boneDef.cubes ?? []) {
      const geo = buildBoxUvGeometry(cube, pivot, Boolean(boneDef.mirror), texW, texH);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      let cubeContainer: THREE.Object3D = group;
      if (cube.rotation && cube.pivot) {
        const pivotHolder = new THREE.Group();
        pivotHolder.position.set(
          -(cube.pivot[0] - pivot[0]) / 16,
          (cube.pivot[1] - pivot[1]) / 16,
          (cube.pivot[2] - pivot[2]) / 16,
        );
        applyBedrockRotation(pivotHolder, cube.rotation);
        cubeContainer = pivotHolder;
      } else {
        if (cube.rotation) applyBedrockRotation(mesh, cube.rotation);
      }
      cubeContainer.add(mesh);
      for (const layerMaterial of layerMaterials) {
        const layerMesh = new THREE.Mesh(geo, layerMaterial);
        if (cube.rotation && !cube.pivot) applyBedrockRotation(layerMesh, cube.rotation);
        layerMesh.renderOrder = 1;
        layerMesh.castShadow = false;
        layerMesh.receiveShadow = false;
        cubeContainer.add(layerMesh);
      }
      if (cubeContainer !== group) group.add(cubeContainer);
    }
  }

  const compiled = animJson ? getCompiledAnimations(animJson) : null;
  const clips = compiled ? selectAnimationClips(compiled) : null;
  const blinkFaceBonePattern = /^(eyelid_|(left|right)_eyelid|pupil_closed_|(left|right)_pupil_closed)/i;
  const blinkFaceBones = new Set(
    [...(clips?.blink?.bones.keys() ?? [])]
      .filter((name) => blinkFaceBonePattern.test(name))
      .map((name) => name.toLowerCase()),
  );

  // Wire parent hierarchy with local pivot offsets
  const bones = new Map<string, BoneRestEntry>();
  for (const { group, def, pivot } of rawBones.values()) {
    const parentEntry = def.parent ? rawBones.get(def.parent) : undefined;
    if (parentEntry) {
      const pPiv = parentEntry.pivot;
      group.position.set(
        -(pivot[0] - pPiv[0]) / 16,
        (pivot[1] - pPiv[1]) / 16,
        (pivot[2] - pPiv[2]) / 16,
      );
      parentEntry.group.add(group);
    } else {
      group.position.set(-pivot[0] / 16, pivot[1] / 16, pivot[2] / 16);
      modelRoot.add(group);
    }

    bones.set(def.name, {
      group,
      restPos: group.position.clone(),
      restRot: [group.rotation.x, group.rotation.y, group.rotation.z],
      isBlinkEyelid:
        /^(eyelid_(left|right)|pupil_closed_(left|right)|(left|right)_pupil_closed)$/i.test(def.name) ||
        blinkFaceBones.has(def.name.toLowerCase()),
    });
  }

  const limbRoots = new Map<string, THREE.Object3D>();
  for (const [name, entry] of bones.entries()) {
    const low = name.toLowerCase();
    if (
      !(low.includes('leg') || low.includes('thigh') || low.includes('shoulder')) ||
      low.includes('legs') ||
      low.includes('toe')
    ) continue;

    const segmentNumber = low.match(/\d+$/)?.[0];
    if (segmentNumber && segmentNumber !== '1') continue;
    const limbName = low.replace(/\d+$/, '');
    if (!limbRoots.has(limbName) || !segmentNumber) limbRoots.set(limbName, entry.group);
  }
  const legs = [...limbRoots.values()];

  const rig: AnimatedRig = {
    slug,
    root,
    modelRoot,
    material: mat,
    bones,
    clips,
    actionClip: null,
    actionKind: null,
    actionTime: 0,
    actionDuration: 0,
    actionHold: false,
    hitFlashTimer: 0,
    hitFlashColor: new THREE.Color(0xffffff),
    captureScale: 1,
    baseScale: scale,
    walkPhase: 0,
    movementBlend: 0,
    groundedY: 0,
    airborne: airborne || Boolean(clips?.airborne),
    lastAnimationPosition: null,
    lastAnimationYaw: null,
    legs,
    swimming: false,
    height: 1,
  };

  // Apply initial idle pose before measuring ground bbox so feet touch y = 0 cleanly
  if (clips?.idle) {
    const accum = new Map<string, BoneAccum>();
    evaluateClipIntoMap(clips.idle, 0, 1, accum);
    applyAccumulatedPose(rig, accum, false);
  }

  modelRoot.updateMatrixWorld(true);
  const bbox = new THREE.Box3();
  const meshBox = new THREE.Box3();
  modelRoot.traverseVisible((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      obj.geometry.computeBoundingBox();
      if (obj.geometry.boundingBox) {
        meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        bbox.union(meshBox);
      }
    }
  });
  if (isFinite(bbox.min.y)) {
    rig.groundedY = -bbox.min.y;
    modelRoot.position.y = rig.groundedY;
  }
  const height = isFinite(bbox.max.y - bbox.min.y) ? Math.max(0.5, bbox.max.y - bbox.min.y) : 1;
  rig.height = height;

  // Contact shadow disc
  if (shadowTexture && !rig.airborne) {
    const radius = Math.max(0.4, Math.min(1.4, (bbox.max.x - bbox.min.x) * 0.55));
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 16), shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.02;
    root.add(shadowMesh);
  }

  return rig;
}

export function triggerRigHitFlash(
  rig: AnimatedRig | null,
  colorHex = 0xffffff,
  durationSec = 0.2,
) {
  if (!rig) return;
  rig.hitFlashColor.setHex(colorHex);
  rig.hitFlashTimer = durationSec;
}

export function triggerRigAction(
  rig: AnimatedRig | null,
  kind: BattleActionKind | 'attack',
  options?: { durationMs?: number },
) {
  if (!rig) return;
  const resolvedKind: BattleActionKind = kind === 'attack' ? 'physical' : kind;
  const clip = rig.clips
    ? selectClipForBattleAction(rig.clips, resolvedKind, (c) => c.bones.size > 0)
    : null;

  rig.actionClip = clip;
  rig.actionKind = resolvedKind;
  rig.actionTime = 0;
  rig.actionHold = resolvedKind === 'faint';

  if (options?.durationMs && options.durationMs > 0) {
    rig.actionDuration = options.durationMs / 1000;
  } else if (resolvedKind === 'faint') {
    rig.actionDuration = clip ? Math.min(1.45, Math.max(0.95, clip.length * 0.55)) : 0.95;
  } else if (resolvedKind === 'recoil') {
    rig.actionDuration = clip ? Math.min(0.85, Math.max(0.55, clip.length * 0.7)) : 0.62;
  } else if (resolvedKind === 'cry') {
    rig.actionDuration = clip ? Math.min(1.1, Math.max(0.65, clip.length * 0.7)) : 0.75;
  } else {
    rig.actionDuration = clip ? Math.min(1.2, Math.max(0.8, clip.length * 0.6)) : 0.85;
  }
}

export function clearRigAction(rig: AnimatedRig | null) {
  if (!rig) return;
  rig.actionClip = null;
  rig.actionKind = null;
  rig.actionTime = 0;
  rig.actionDuration = 0;
  rig.actionHold = false;
  rig.hitFlashTimer = 0;
  rig.captureScale = 1;
  rig.material.emissiveIntensity = 0;
  rig.modelRoot.rotation.set(0, 0, 0);
  rig.modelRoot.scale.setScalar(rig.baseScale);
  rig.modelRoot.position.set(0, rig.groundedY, 0);
}

const _accumPool = new Map<string, BoneAccum>();

function applyAccumulatedPose(
  rig: AnimatedRig,
  accum: Map<string, BoneAccum>,
  blinking: boolean,
) {
  for (const [, bone] of rig.bones.entries()) {
    const delta = accum.get(bone.group.name);
    if (delta) {
      bone.group.rotation.set(
        bone.restRot[0] + delta.rx,
        bone.restRot[1] + delta.ry,
        bone.restRot[2] + delta.rz,
      );
      bone.group.position.set(
        bone.restPos.x + delta.px,
        bone.restPos.y + delta.py,
        bone.restPos.z + delta.pz,
      );
      bone.group.scale.set(delta.sx, delta.sy, delta.sz);
    } else {
      bone.group.rotation.set(bone.restRot[0], bone.restRot[1], bone.restRot[2]);
      bone.group.position.copy(bone.restPos);
      bone.group.scale.set(1, 1, 1);
    }

    const boneName = bone.group.name.toLowerCase();
    if (/^wings?_open(?:_|$)/.test(boneName)) {
      bone.group.visible = rig.airborne;
    } else if (/^wings?_closed(?:_|$)/.test(boneName)) {
      bone.group.visible = !rig.airborne;
    }

    if (bone.isBlinkEyelid) {
      const pulledForward = delta !== undefined && delta.pz < -0.0025;
      bone.group.visible = blinking || pulledForward;
    }
  }
}

export function animateBedrockRig(
  rig: AnimatedRig,
  time: number,
  speedNorm: number,
  lungeAmount = 0,
  inBattle = false,
  dt = 0.016,
  motionContext?: MolangContext,
) {
  const targetWalkWeight = Math.max(0, Math.min(1, speedNorm));
  const movementDamp = 1 - Math.exp(-12 * Math.max(0, dt));
  rig.movementBlend += (targetWalkWeight - rig.movementBlend) * movementDamp;
  const walkWeight = rig.movementBlend;
  const sampleScale = 0.05 / Math.max(dt, 0.001);
  const currentYaw = rig.root.rotation.y;
  let velocityY = 0;
  let velocityForward = walkWeight * 0.15;
  let velocityRight = 0;
  let yawChange = 0;
  if (rig.lastAnimationPosition) {
    const dx = (rig.root.position.x - rig.lastAnimationPosition.x) * sampleScale;
    const dy = (rig.root.position.y - rig.lastAnimationPosition.y) * sampleScale;
    const dz = (rig.root.position.z - rig.lastAnimationPosition.z) * sampleScale;
    velocityY = dy;
    velocityForward = dx * -Math.sin(currentYaw) + dz * -Math.cos(currentYaw);
    velocityRight = dx * Math.cos(currentYaw) - dz * Math.sin(currentYaw);
  }
  if (rig.lastAnimationYaw !== null) {
    const yawDelta = Math.atan2(
      Math.sin(currentYaw - rig.lastAnimationYaw),
      Math.cos(currentYaw - rig.lastAnimationYaw),
    );
    yawChange = yawDelta * 180 / Math.PI * sampleScale;
  }
  if (rig.lastAnimationPosition) rig.lastAnimationPosition.copy(rig.root.position);
  else rig.lastAnimationPosition = rig.root.position.clone();
  rig.lastAnimationYaw = currentYaw;
  const animationContext: MolangContext = {
    ...motionContext,
    velocityY: motionContext?.velocityY ?? velocityY,
    velocityUp: motionContext?.velocityUp ?? velocityY,
    velocityForward: motionContext?.velocityForward ?? velocityForward,
    velocityRight: motionContext?.velocityRight ?? velocityRight,
    yawChange: motionContext?.yawChange ?? yawChange,
    inputForward: motionContext?.inputForward ?? walkWeight,
    variables: {
      foot: walkWeight > 0.01 ? 1 : 0,
      bpm: 0,
      ...motionContext?.variables,
    },
  };
  _accumPool.clear();

  // Hit-flash emissive pulse
  if (rig.hitFlashTimer > 0) {
    rig.hitFlashTimer = Math.max(0, rig.hitFlashTimer - dt);
    rig.material.emissive.copy(rig.hitFlashColor);
    rig.material.emissiveIntensity = (rig.hitFlashTimer / 0.2) * 1.1;
  } else if (rig.material.emissiveIntensity !== 0) {
    rig.material.emissiveIntensity = 0;
  }

  const airborne = rig.airborne;
  const idleClip = rig.swimming
    ? rig.clips?.waterIdle ?? rig.clips?.idle
    : airborne
    ? inBattle
      ? rig.clips?.airBattleIdle ??
        rig.clips?.airFly ??
        rig.clips?.airGlide ??
        rig.clips?.airIdle ??
        rig.clips?.airSleep ??
        rig.clips?.airPose ??
        rig.clips?.battleIdle ??
        rig.clips?.idle
      : rig.clips?.airFly ??
        rig.clips?.airGlide ??
        rig.clips?.airIdle ??
        rig.clips?.airSleep ??
        rig.clips?.airPose ??
        rig.clips?.idle
    : inBattle
      ? rig.clips?.battleIdle ?? rig.clips?.idle
      : rig.clips?.idle;
  const walkClip = rig.swimming
    ? rig.clips?.waterSwim ?? rig.clips?.walk ?? null
    : airborne
    ? rig.clips?.airFly ??
      rig.clips?.airGlide ??
      rig.clips?.airWalk ??
      rig.clips?.airIdle ??
      rig.clips?.airSleep ??
    rig.clips?.airPose ??
    rig.clips?.walk ??
    null
    : rig.clips?.walk ?? null;

  let actionProgress = 0;
  let actionActive = false;
  let procForward = 0;
  let procHop = 0;
  let procPitch = 0;
  let procRoll = 0;
  let procScaleXZ = 1;
  let procScaleY = 1;

  if (rig.actionKind) {
    rig.actionTime += dt;
    if (!rig.actionHold && rig.actionTime >= rig.actionDuration) {
      rig.actionClip = null;
      rig.actionKind = null;
      rig.actionTime = 0;
    } else {
      actionActive = true;
      actionProgress = Math.min(1, rig.actionTime / Math.max(0.05, rig.actionDuration));
      const proc = computeProceduralBattleMotion(
        rig.actionKind,
        actionProgress,
        Boolean(rig.actionClip),
      );
      procForward = proc.forwardDist;
      procHop = proc.hopY;
      procPitch = proc.pitch;
      procRoll = proc.roll;
      procScaleXZ = proc.scaleXZ;
      procScaleY = proc.scaleY;
    }
  }

  let clipWeight = 0;
  if (actionActive && rig.actionClip) {
    clipWeight = rig.actionHold
      ? Math.min(1, actionProgress * 3.5)
      : Math.min(1, Math.sin(actionProgress * Math.PI) * 2.4);
  }

  const idleScale = rig.actionClip?.isFullPose ? Math.max(0, 1 - clipWeight) : 1;

  if (idleClip && walkClip && !actionActive) {
    if (idleClip === walkClip) {
      evaluateClipIntoMap(idleClip, time, 1, _accumPool, animationContext);
    } else {
      if (walkWeight < 0.99) {
        evaluateClipIntoMap(idleClip, time, 1 - walkWeight, _accumPool, animationContext);
      }
      if (walkWeight > 0.01) {
        rig.walkPhase += dt * (0.7 + walkWeight * 0.65);
        evaluateClipIntoMap(walkClip, rig.walkPhase, walkWeight, _accumPool, animationContext);
      }
    }
  } else if (idleClip && idleScale > 0.005) {
    evaluateClipIntoMap(idleClip, time, idleScale, _accumPool, animationContext);
  }

  if (actionActive && rig.actionClip && clipWeight > 0.005) {
    const clipTime = actionProgress * rig.actionClip.length;
    evaluateClipIntoMap(rig.actionClip, clipTime, clipWeight, _accumPool, animationContext);
  }

  // Natural eye blink every ~3.8 seconds for 160ms, or keep eyes closed when fainted
  const blinkCycle = time % 3.8;
  const faintClosed = rig.actionKind === 'faint' && actionProgress > 0.25;
  const blinking = faintClosed || (blinkCycle >= 3.55 && blinkCycle <= 3.71);
  if (blinking && rig.clips?.blink && !faintClosed) {
    evaluateClipIntoMap(rig.clips.blink, blinkCycle - 3.55, 1, _accumPool, animationContext);
  }

  applyAccumulatedPose(rig, _accumPool, blinking);

  // Use procedural gait when the species has no dedicated walk clip.
  if (!walkClip && !actionActive && walkWeight > 0.05 && rig.legs.length > 0) {
    const amp = walkWeight * 0.48;
    const isQuad = rig.legs.length >= 4;
    rig.legs.forEach((leg, i) => {
      const name = leg.name.toLowerCase();
      const diagonalSign =
        isQuad
          ? (name.includes('left') && (name.includes('front') || name.includes('shoulder'))) ||
            (name.includes('right') && (name.includes('back') || name.includes('thigh')))
            ? 1
            : -1
          : i % 2 === 0
            ? 1
            : -1;
      leg.rotation.x += Math.sin(time * 9) * amp * diagonalSign;
    });
  }

  if (rig.swimming && !walkClip && !actionActive && walkWeight > 0.05) {
    let tailIndex = 0;
    for (const [name, bone] of rig.bones) {
      const low = name.toLowerCase();
      if (/(^|_)tail(?:_|$|\d)/.test(low)) {
        const segment = Number(low.match(/(\d+)$/)?.[1] ?? tailIndex++);
        bone.group.rotation.y += Math.sin(time * 7 - segment * 0.45) * 0.22 * walkWeight;
      } else if (/(^|_)(fin|flipper|tentacle|paddle)(?:_|$|\d)/.test(low)) {
        bone.group.rotation.z += Math.sin(time * 8 + tailIndex++ * 0.7) * 0.18 * walkWeight;
      }
    }
  }

  rig.modelRoot.position.z = -(procForward + lungeAmount * 0.45);
  const flightLift = airborne ? Math.min(0.65, Math.max(0.18, rig.height * 0.12)) : 0;
  const hoverBob = airborne
    ? Math.sin(Date.now() / 1000 * 2.8 + getStablePhase(rig.slug)) *
      Math.min(0.06, rig.height * 0.02)
    : 0;
  rig.modelRoot.position.y = rig.groundedY + flightLift + hoverBob + procHop;
  rig.modelRoot.rotation.set(procPitch, 0, procRoll);
  rig.modelRoot.scale.set(
    rig.baseScale * procScaleXZ * rig.captureScale,
    rig.baseScale * procScaleY * rig.captureScale,
    rig.baseScale * procScaleXZ * rig.captureScale,
  );
}
