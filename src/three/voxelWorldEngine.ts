import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { SPECIES_MAP } from '../data/speciesRegistry';
import { soundEngine } from '../audio/soundEngine';
import type {
  BallType,
  BlockId,
  MoveCategory,
  PokemonType,
  PokemonWorldPose,
  RemotePlayerState,
  SeasonId,
  TimeOfDayPhase,
  WeatherId,
  WildSpawnEntity,
  WildWorldPosition,
  WorldEnvironmentState,
} from '../game/types';
import {
  DEFAULT_ENVIRONMENT,
  SEASON_LABELS_HU,
  TIME_PHASE_LABELS_HU,
  WEATHER_LABELS_HU,
  advanceEnvironmentState,
  computeAtmosphereProfile,
  formatClockMinutes,
  getTimePhase,
} from '../world/environment';
import {
  CHUNK_SIZE,
  WORLD_HEIGHT,
  WORLD_SEED,
  blockKey,
  getBiomeLabelHu,
  getBiomeAt,
  getBlockAt,
  getSpawnPoint,
  getTerrainHeight,
  isSolidBlock,
} from '../world/terrain';
import { type MoveVfxPattern, getMoveVisualStyle } from './battleChoreography';
import {
  type AnimatedRig,
  animateBedrockRig,
  buildBedrockModel,
  clearRigAction,
  triggerRigAction,
  triggerRigHitFlash,
} from './bedrockModel';
import { buildChunkGeometry, clearBaseVoxelCache, getFastBaseBlockAt } from './chunkMesher';
import {
  getSpeciesAirborne,
  getSpeciesAnimations,
  getSpeciesGeo,
  getSpeciesThreeTexture,
  getSpeciesTextureLayers,
  releaseSpeciesAssetPack,
  updateSpeciesTextureAnimations,
} from './cobblemonAssets';
import { getCompanionOffset } from './companionPosition';
import { advanceFlightAltitude, getFlightClearance } from './flightMotion';
import { getBattleCameraOffset, getBattleCameraYaw } from './battleCamera';
import { getFallbackWildPose, getMovementAnimationWeight } from './wildPosition';
import { MotionAwareTAARenderPass } from './temporalAAPass';
import { createContactShadowTexture, createVoxelAtlasTexture, getPokeballSphereTexture } from './proceduralTextures';
import { type TrainerRig, animateTrainerRig, buildTrainerRig } from './trainerModel';
import {
  type WorldAtmosphereRig,
  createWorldAtmosphere,
  enhanceFoliageMaterial,
  enhanceOpaqueTerrainMaterial,
  enhanceWaterMaterial,
} from './worldAtmosphere';

export interface HudSnapshot {
  x: number;
  y: number;
  z: number;
  biomeLabel: string;
  nearAltar: boolean;
  targetWild: WildSpawnEntity | null;
  targetPlayer: RemotePlayerState | null;
  thirdPerson: boolean;
  pointerLocked: boolean;
  clockLabel: string;
  timePhase: TimeOfDayPhase;
  timePhaseLabel: string;
  season: SeasonId;
  seasonLabel: string;
  weather: WeatherId;
  weatherLabel: string;
  dayCount: number;
  autoCycle: boolean;
}

export type AntiAliasingMode = 'fxaa' | 'taa';

export interface EngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onBlockBroken: (block: BlockId) => void;
  onBlockPlaceRequest: () => BlockId | null;
  onWildInteract: (wild: WildSpawnEntity) => void;
  onPlayerInteract: (player: RemotePlayerState) => void;
  onHealAltar: () => void;
  onBallThrowRequest: () => BallType | null;
  onPlayerMoveNet: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    companion: PokemonWorldPose,
  ) => void;
  onSetBlockNet: (x: number, y: number, z: number, block: BlockId) => void;
  onPauseRequest: () => void;
  onEnvironmentSync?: (env: WorldEnvironmentState) => void;
  onAssetError: (message: string) => void;
}

interface ChunkGroup {
  cx: number;
  cz: number;
  group: THREE.Group;
  opaque?: THREE.Mesh;
  cutout?: THREE.Mesh;
  water?: THREE.Mesh;
}

interface WildVisual {
  entity: WildSpawnEntity;
  rig: AnimatedRig;
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetPos: THREE.Vector3;
  targetYaw: number;
}

interface RemotePlayerVisual {
  state: RemotePlayerState;
  rig: TrainerRig;
  partnerRig: AnimatedRig | null;
  partnerSpecies: string;
  partnerShiny: boolean;
  targetPos: THREE.Vector3;
  targetYaw: number;
  targetCompanionPos: THREE.Vector3;
  targetCompanionYaw: number;
}

interface ProjectileBall {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  ballType: BallType;
  life: number;
}

const RENDER_RADIUS = 3;
const CHUNK_MESH_CACHE_LIMIT = 160;
const SUN_OFFSET = new THREE.Vector3(24, 18, -11);
const _vec3 = new THREE.Vector3();
const _vec3b = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

function getRemoteCompanionPose(
  player: RemotePlayerState,
  rig?: AnimatedRig | null,
): PokemonWorldPose {
  const pose = player.companion;
  if (
    pose &&
    Number.isFinite(pose.x) &&
    Number.isFinite(pose.y) &&
    Number.isFinite(pose.z) &&
    Number.isFinite(pose.yaw)
  ) {
    return pose;
  }
  const offset = getCompanionOffset(player.yaw);
  return {
    x: player.x + offset.x,
    y: player.y + (rig?.airborne ? getFlightClearance(rig.height) : 0),
    z: player.z + offset.z,
    yaw: player.yaw,
  };
}

export class VoxelWorldEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimFillLight!: THREE.DirectionalLight;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private fxaaPass: ShaderPass | null = null;
  private taaPass: MotionAwareTAARenderPass | null = null;
  private outputPass: OutputPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private antiAliasingMode: AntiAliasingMode = 'fxaa';
  private atmosphere!: WorldAtmosphereRig;
  private envState: WorldEnvironmentState = { ...DEFAULT_ENVIRONMENT };
  private currentSunVec = SUN_OFFSET.clone().normalize();
  private lightningTimer = 6.5;
  private lightningFlash = 0;
  private envSyncTimer = 0;
  private isSoftwareGl = false;
  private frameId = 0;
  private disposed = false;

  private seed = WORLD_SEED;
  private overrides = new Map<string, BlockId>();
  private chunks = new Map<string, ChunkGroup>();
  private cachedChunks = new Map<string, ChunkGroup>();
  private dirtyChunks = new Set<string>();

  private opaqueMat!: THREE.MeshStandardMaterial;
  private cutoutMat!: THREE.MeshStandardMaterial;
  private waterMat!: THREE.MeshStandardMaterial;
  private shadowTex!: THREE.Texture;

  private playerPos = new THREE.Vector3();
  private playerVel = new THREE.Vector3();
  private yaw = 0;
  private pitch = -0.15;
  private onGround = false;
  private coyoteTimer = 0;
  private thirdPerson = true;
  private localTrainerRig!: TrainerRig;
  private partnerRig: AnimatedRig | null = null;
  private partnerPos = new THREE.Vector3();
  private partnerSpecies = 'bulbasaur';
  private partnerShiny = false;
  private partnerRigRequest = 0;

  private titleShowcaseRigs: Array<{ rig: AnimatedRig; basePos: THREE.Vector3; phase: number }> = [];
  private wildVisuals = new Map<string, WildVisual>();
  private wildSpawnStates = new Map<string, WildSpawnEntity>();
  private pendingWildRigs = new Set<string>();
  private lastWildPositionAt = 0;
  private remoteVisuals = new Map<string, RemotePlayerVisual>();
  private remotePartnerRequests = new Map<string, number>();
  private nextRemotePartnerRequest = 0;
  private projectiles: ProjectileBall[] = [];
  private selectionBox!: THREE.LineSegments;
  private particleInstanced!: THREE.InstancedMesh;
  private particles: Array<{ pos: THREE.Vector3; vel: THREE.Vector3; life: number; maxLife: number; color: THREE.Color }> = [];
  private particleIdx = 0;
  private dummyObj = new THREE.Object3D();

  // Battle stage
  private inBattle = false;
  private battleStageRequest = 0;
  private battlePlayerRigRequest = 0;
  private battlePlayerRig: AnimatedRig | null = null;
  private battleEnemyRig: AnimatedRig | null = null;
  private battleAnchor = new THREE.Vector3();
  private battleForwardXZ = new THREE.Vector2(0, -1);
  private battleLookOffset = new THREE.Vector3();
  private battlePlayerPos = new THREE.Vector3();
  private battleEnemyPos = new THREE.Vector3();
  private battleCameraYaw = 0;
  private battleCameraPitch = 0.4;
  private readonly battleCameraDistance = 9;
  private battlePlayerLunge = 0;
  private battleEnemyLunge = 0;
  private battleShakeTrauma = 0;
  private battleHitstopTimer = 0;
  private battleCamBias = 0; // -1 player focus, +1 enemy focus
  private battleFxGroup = new THREE.Group();
  private battleMoveFx: Array<{
    mesh: THREE.Object3D;
    pattern: MoveVfxPattern;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    elapsed: number;
    impactTime: number;
    duration: number;
    impactFired: boolean;
    primaryHex: number;
    accentHex: number;
    targetSide: 'player' | 'enemy';
    category: MoveCategory;
    missed: boolean;
    isBigHit: boolean;
    statTargetSelf: boolean;
    faintedSide?: 'player' | 'enemy';
    faintTriggered: boolean;
  }> = [];
  private battleCaptureFx: {
    ballMesh: THREE.Mesh;
    ringMesh: THREE.Mesh;
    startPos: THREE.Vector3;
    enemyPos: THREE.Vector3;
    elapsed: number;
    shakes: number;
    caught: boolean;
    absorbed: boolean;
    lastShakeIndex: number;
    resolved: boolean;
  } | null = null;

  // Game mode
  private gameState: 'title' | 'playing' | 'paused' | 'gameover' = 'title';
  private keys = new Set<string>();
  private mouseDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;
  private stepTimer = 0;
  private netSyncTimer = 0;
  private hudSyncTimer = 0;
  private lastFrameTime = performance.now();
  private elapsed = 0;

  private targetedBlock: { x: number; y: number; z: number; nx: number; ny: number; nz: number } | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.initScene();
    this.bindInputs();
    this.spawnTitleShowcase();
    this.syncChunksImmediate(0, 0, 2);
    this.startLoop();
  }

  private detectSoftwareGl(): boolean {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  }

  private initScene() {
    this.isSoftwareGl = this.detectSoftwareGl();
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xbce2ff);
    this.scene.fog = new THREE.FogExp2(0xbce2ff, 0.0048);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(65, w / h, 0.1, 145);

    // Crisp outdoor sun-to-fill contrast so colors stay saturated and cast shadows pop clearly
    const hemi = new THREE.HemisphereLight(0x6fb2ff, 0x182619, 0.24);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const sunDir = SUN_OFFSET.clone().normalize();
    const rimFill = new THREE.DirectionalLight(0x60a5fa, 0.10);
    rimFill.position.set(-sunDir.x * 24, 16, -sunDir.z * 24);
    this.rimFillLight = rimFill;
    this.scene.add(rimFill);

    this.sunLight = new THREE.DirectionalLight(0xfff2d2, 3.0);
    this.sunLight.position.copy(SUN_OFFSET);
    this.sunLight.castShadow = true;
    const shadowRes = this.isSoftwareGl ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.radius = this.isSoftwareGl ? 1.2 : 1.8;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 96;
    const d = 26;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.atmosphere = createWorldAtmosphere(sunDir);
    this.scene.add(this.atmosphere.skyMesh);
    this.scene.add(this.atmosphere.cloudGroup);
    this.scene.add(this.atmosphere.altarRig);
    this.scene.add(this.atmosphere.firefliesMesh);
    this.scene.add(this.atmosphere.fallingLeavesMesh);
    this.scene.add(this.atmosphere.beachDustMesh);
    this.scene.add(this.atmosphere.biomeParticlesMesh);
    this.scene.add(this.atmosphere.rainMesh);
    this.scene.add(this.atmosphere.seasonalFlakeMesh);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const { colorTexture, ready: textureReady } = createVoxelAtlasTexture(maxAniso);
    void textureReady.catch((error: unknown) => {
      this.callbacks.onAssetError(
        `Bare Bones world textures failed to load: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    this.shadowTex = createContactShadowTexture();

    this.opaqueMat = new THREE.MeshStandardMaterial({
      map: colorTexture,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.05,
      shadowSide: THREE.DoubleSide,
      color: 0xffffff,
    });
    enhanceOpaqueTerrainMaterial(this.opaqueMat);

    this.cutoutMat = new THREE.MeshStandardMaterial({
      map: colorTexture,
      vertexColors: true,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.85,
      metalness: 0.01,
      envMapIntensity: 0.05,
      color: 0xffffff,
    });
    enhanceFoliageMaterial(this.cutoutMat);

    this.waterMat = new THREE.MeshStandardMaterial({
      map: colorTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      roughness: 0.14,
      metalness: 0.18,
      envMapIntensity: 0.55,
      color: 0xffffff,
    });
    enhanceWaterMaterial(this.waterMat, sunDir);

    const spawn = getSpawnPoint(this.seed);
    this.playerPos.set(spawn.x, spawn.y, spawn.z);
    const companionOffset = getCompanionOffset(0);
    this.partnerPos.set(spawn.x + companionOffset.x, spawn.y, spawn.z + companionOffset.z);

    this.localTrainerRig = buildTrainerRig('#e11d48', this.shadowTex);
    this.scene.add(this.localTrainerRig.root);
    this.rebuildPartnerRig();

    // Subtle crisp selection highlight outline
    const boxEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.008, 1.008, 1.008));
    this.selectionBox = new THREE.LineSegments(
      boxEdges,
      new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 }),
    );
    this.selectionBox.visible = false;
    this.scene.add(this.selectionBox);

    // Pooled particle ring buffer (InstancedMesh)
    const pGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const pMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.1 });
    this.particleInstanced = new THREE.InstancedMesh(pGeo, pMat, 96);
    this.particleInstanced.frustumCulled = false;
    for (let i = 0; i < 96; i++) {
      this.particles.push({
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        color: new THREE.Color(0xffffff),
      });
      this.dummyObj.position.set(0, -100, 0);
      this.dummyObj.scale.setScalar(0.001);
      this.dummyObj.updateMatrix();
      this.particleInstanced.setMatrixAt(i, this.dummyObj.matrix);
      this.particleInstanced.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.particleInstanced.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleInstanced);
    this.scene.add(this.battleFxGroup);

    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.composer.addPass(this.renderPass);
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.035, 0.22, 1.45);
      this.composer.addPass(this.bloomPass);
      this.fxaaPass = new ShaderPass(FXAAShader);
      this.composer.addPass(this.fxaaPass);
      this.outputPass = new OutputPass();
      this.composer.addPass(this.outputPass);
      this.updateFxaaResolution(w, h);
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private spawnTitleShowcase() {
    const spots: Array<{ slug: string; x: number; z: number; yaw: number }> = [
      { slug: 'bulbasaur', x: -0.6, z: -3.0, yaw: Math.PI + 0.25 },
      { slug: 'charmander', x: 2.9, z: -3.2, yaw: Math.PI - 0.3 },
      { slug: 'squirtle', x: 0.6, z: -5.2, yaw: Math.PI + 0.1 },
      { slug: 'pikachu', x: 2.2, z: -5.0, yaw: Math.PI - 0.2 },
    ];
    for (const s of spots) {
      void this.createCreatureRig(s.slug, false)
        .then((rig) => {
          if (this.disposed) return;
          const gy = this.getGroundSurfaceY(s.x, s.z);
          rig.root.position.set(s.x, gy, s.z);
          rig.root.rotation.y = s.yaw;
          this.scene.add(rig.root);
          this.titleShowcaseRigs.push({
            rig,
            basePos: new THREE.Vector3(s.x, gy, s.z),
            phase: Math.random() * Math.PI * 2,
          });
        })
        .catch((error: unknown) => this.reportAssetError(s.slug, error));
    }
  }

  private reportAssetError(slug: string, error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    this.callbacks.onAssetError(`Pokémon asset betöltési hiba (${slug}): ${detail}`);
  }

  public async createCreatureRig(slug: string, shiny: boolean): Promise<AnimatedRig> {
    const sp = SPECIES_MAP[slug];
    if (!sp) throw new Error(`Unknown species "${slug}".`);
    try {
      const [geo, tex, anim, layers] = await Promise.all([
        getSpeciesGeo(slug, shiny),
        getSpeciesThreeTexture(slug, shiny),
        getSpeciesAnimations(slug, shiny),
        getSpeciesTextureLayers(slug, shiny),
      ]);
      const scale = (sp?.baseScale ?? 0.8) * 1.15;
      return buildBedrockModel(
        geo,
        tex,
        scale,
        this.shadowTex,
        anim,
        slug,
        layers,
        getSpeciesAirborne(slug),
      );
    } finally {
      releaseSpeciesAssetPack(slug);
    }
  }

  public setPartner(slug: string, shiny: boolean) {
    if (this.partnerSpecies === slug && this.partnerShiny === shiny && this.partnerRig) return;
    this.partnerSpecies = slug;
    this.partnerShiny = shiny;
    this.rebuildPartnerRig();
  }

  private rebuildPartnerRig() {
    const request = ++this.partnerRigRequest;
    const slug = this.partnerSpecies;
    const shiny = this.partnerShiny;
    if (this.partnerRig) {
      this.scene.remove(this.partnerRig.root);
      this.partnerRig = null;
    }
    void this.createCreatureRig(slug, shiny)
      .then((rig) => {
        if (
          this.disposed ||
          request !== this.partnerRigRequest ||
          slug !== this.partnerSpecies ||
          shiny !== this.partnerShiny
        ) return;
        rig.root.position.copy(this.partnerPos);
        this.scene.add(rig.root);
        this.partnerRig = rig;
      })
      .catch((error: unknown) => this.reportAssetError(slug, error));
  }

  public setGameState(state: 'title' | 'playing' | 'paused' | 'gameover') {
    this.gameState = state;
    if (state !== 'playing') {
      this.keys.clear();
      this.mouseDragging = false;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    for (const item of this.titleShowcaseRigs) {
      item.rig.root.visible = state === 'title';
    }
    if (state === 'playing' && !this.inBattle) {
      this.localTrainerRig.root.visible = this.thirdPerson;
      if (this.partnerRig) this.partnerRig.root.visible = true;
    }
  }

  public setAntiAliasingMode(mode: AntiAliasingMode) {
    if (mode === this.antiAliasingMode) return;
    if (!this.composer || !this.renderPass) {
      this.antiAliasingMode = mode;
      return;
    }

    if (mode === 'taa') {
      this.composer.removePass(this.renderPass);
      this.taaPass = new MotionAwareTAARenderPass(this.scene, this.camera);
      this.composer.insertPass(this.taaPass, 0);
    } else if (this.taaPass) {
      this.composer.removePass(this.taaPass);
      this.taaPass.dispose();
      this.taaPass = null;
      this.composer.insertPass(this.renderPass, 0);
    }
    this.antiAliasingMode = mode;
  }

  public getAntiAliasingMode(): AntiAliasingMode {
    return this.antiAliasingMode;
  }

  public supportsPostProcessing(): boolean {
    return this.composer !== null;
  }

  private updateFxaaResolution(width: number, height: number) {
    if (!this.fxaaPass) return;
    const pixelRatio = this.renderer.getPixelRatio();
    this.fxaaPass.uniforms.resolution.value.set(
      1 / (width * pixelRatio),
      1 / (height * pixelRatio),
    );
  }

  public setEnvironment(partial: Partial<WorldEnvironmentState>) {
    this.envState = {
      ...this.envState,
      ...partial,
      timeMinutes:
        partial.timeMinutes !== undefined
          ? ((partial.timeMinutes % 1440) + 1440) % 1440
          : this.envState.timeMinutes,
    };
    if (partial.weather === 'storm') {
      this.lightningTimer = 1.6;
    }
    this.hudSyncTimer = 0;
  }

  public getEnvironment(): WorldEnvironmentState {
    return { ...this.envState };
  }

  public applyWorldInit(seed: number, blocks: Array<{ x: number; y: number; z: number; block: BlockId }>) {
    this.seed = seed;
    clearBaseVoxelCache();
    this.overrides.clear();
    for (const b of blocks) {
      this.overrides.set(blockKey(b.x, b.y, b.z), b.block);
    }
    for (const ch of this.cachedChunks.values()) {
      this.disposeChunk(ch);
    }
    this.cachedChunks.clear();
    for (const chunk of this.chunks.values()) {
      this.dirtyChunks.add(`${chunk.cx},${chunk.cz}`);
    }
  }

  public applyRemoteBlock(x: number, y: number, z: number, block: BlockId) {
    this.overrides.set(blockKey(x, y, z), block);
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    this.markChunkAndNeighborsDirty(cx, cz, x - cx * CHUNK_SIZE, z - cz * CHUNK_SIZE);
  }

  public syncWildSpawns(spawns: WildSpawnEntity[]) {
    const incomingIds = new Set(spawns.map((s) => s.id));
    this.wildSpawnStates = new Map(spawns.map((spawn) => [spawn.id, spawn]));
    for (const [id, vis] of this.wildVisuals.entries()) {
      if (!incomingIds.has(id)) {
        this.scene.remove(vis.rig.root);
        this.wildVisuals.delete(id);
      }
    }
    for (const sp of spawns) {
      let existing = this.wildVisuals.get(sp.id);
      if (existing && (existing.entity.speciesSlug !== sp.speciesSlug || existing.entity.shiny !== sp.shiny)) {
        this.scene.remove(existing.rig.root);
        this.wildVisuals.delete(sp.id);
        existing = undefined;
      }
      if (existing) {
        existing.entity = sp;
        existing.targetPos.set(sp.x, sp.y, sp.z);
        existing.targetYaw = sp.yaw;
        existing.rig.root.visible = !this.inBattle && !sp.inBattleWith;
      } else {
        this.ensureWildRig(sp.id);
      }
    }
  }

  private ensureWildRig(id: string) {
    if (this.disposed || this.pendingWildRigs.has(id) || this.wildVisuals.has(id)) return;
    this.pendingWildRigs.add(id);
    void (async () => {
      try {
        while (!this.disposed) {
          const spawn = this.wildSpawnStates.get(id);
          if (!spawn) return;
          const slug = spawn.speciesSlug;
          const shiny = spawn.shiny;
          const rig = await this.createCreatureRig(slug, shiny);
          if (this.disposed) return;
          const latest = this.wildSpawnStates.get(id);
          if (!latest) return;
          if (latest.speciesSlug !== slug || latest.shiny !== shiny) continue;

          const groundY = this.getGroundSurfaceY(latest.x, latest.z);
          const flightBaseY = groundY + (rig.airborne ? getFlightClearance(rig.height) : 0);
          const initialY = rig.airborne ? Math.max(groundY + 0.3, flightBaseY - 0.75) : groundY;
          rig.root.position.set(latest.x, initialY, latest.z);
          rig.root.rotation.y = latest.yaw;
          rig.root.visible = !this.inBattle && !latest.inBattleWith;
          this.scene.add(rig.root);
          this.wildVisuals.set(id, {
            entity: latest,
            rig,
            x: latest.x,
            y: initialY,
            z: latest.z,
            yaw: latest.yaw,
            targetPos: new THREE.Vector3(latest.x, latest.y, latest.z),
            targetYaw: latest.yaw,
          });
          return;
        }
      } catch (error: unknown) {
        this.reportAssetError(`wild:${id}`, error);
      } finally {
        this.pendingWildRigs.delete(id);
      }
    })();
  }

  public syncWildPositions(positions: WildWorldPosition[]) {
    this.lastWildPositionAt = Date.now();
    for (const position of positions) {
      const state = this.wildSpawnStates.get(position.id);
      if (!state) continue;

      const updatedState = {
        ...state,
        x: position.x,
        y: position.y,
        z: position.z,
        yaw: position.yaw,
      };
      this.wildSpawnStates.set(position.id, updatedState);

      const visual = this.wildVisuals.get(position.id);
      if (!visual) continue;
      visual.entity = updatedState;
      visual.targetPos.set(position.x, position.y, position.z);
      visual.targetYaw = position.yaw;
    }
  }

  private loadRemotePartner(id: string, visual: RemotePlayerVisual) {
    const request = ++this.nextRemotePartnerRequest;
    const slug = visual.partnerSpecies;
    const shiny = visual.partnerShiny;
    this.remotePartnerRequests.set(id, request);
    void this.createCreatureRig(slug, shiny)
      .then((rig) => {
        if (
          this.disposed ||
          this.remotePartnerRequests.get(id) !== request ||
          this.remoteVisuals.get(id) !== visual ||
          visual.partnerSpecies !== slug ||
          visual.partnerShiny !== shiny
        ) return;
        const pose = getRemoteCompanionPose(visual.state, rig);
        visual.targetCompanionPos.set(pose.x, pose.y, pose.z);
        visual.targetCompanionYaw = pose.yaw;
        rig.root.position.copy(visual.targetCompanionPos);
        rig.root.rotation.y = visual.targetCompanionYaw;
        this.scene.add(rig.root);
        visual.partnerRig = rig;
      })
      .catch((error: unknown) => this.reportAssetError(slug, error));
  }

  public syncRemotePlayers(players: RemotePlayerState[], selfId: string | null) {
    const ids = new Set<string>();
    for (const p of players) {
      if (p.id === selfId) continue;
      ids.add(p.id);
      const existing = this.remoteVisuals.get(p.id);
      if (existing) {
        existing.state = p;
        existing.targetPos.set(p.x, p.y, p.z);
        existing.targetYaw = p.yaw;
        const companionPose = getRemoteCompanionPose(p, existing.partnerRig);
        existing.targetCompanionPos.set(
          companionPose.x,
          companionPose.y,
          companionPose.z,
        );
        existing.targetCompanionYaw = companionPose.yaw;
        if (existing.partnerSpecies !== p.activeSpecies || existing.partnerShiny !== p.activeShiny) {
          if (existing.partnerRig) this.scene.remove(existing.partnerRig.root);
          existing.partnerRig = null;
          existing.partnerSpecies = p.activeSpecies;
          existing.partnerShiny = p.activeShiny;
          this.loadRemotePartner(p.id, existing);
        }
      } else {
        const rig = buildTrainerRig(p.color || '#2563eb', this.shadowTex);
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw;
        this.scene.add(rig.root);
        const companionPose = getRemoteCompanionPose(p);

        const visual: RemotePlayerVisual = {
          state: p,
          rig,
          partnerRig: null,
          partnerSpecies: p.activeSpecies,
          partnerShiny: p.activeShiny,
          targetPos: new THREE.Vector3(p.x, p.y, p.z),
          targetYaw: p.yaw,
          targetCompanionPos: new THREE.Vector3(
            companionPose.x,
            companionPose.y,
            companionPose.z,
          ),
          targetCompanionYaw: companionPose.yaw,
        };
        this.remoteVisuals.set(p.id, visual);
        this.loadRemotePartner(p.id, visual);
      }
    }
    for (const [id, vis] of this.remoteVisuals.entries()) {
      if (!ids.has(id)) {
        this.scene.remove(vis.rig.root);
        if (vis.partnerRig) this.scene.remove(vis.partnerRig.root);
        this.remoteVisuals.delete(id);
        this.remotePartnerRequests.delete(id);
      }
    }
  }

  public enterBattleStage(playerSlug: string, playerShiny: boolean, enemySlug: string, enemyShiny: boolean) {
    const stageRequest = ++this.battleStageRequest;
    const playerRequest = ++this.battlePlayerRigRequest;
    this.inBattle = true;
    this.keys.clear();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.localTrainerRig.root.visible = false;
    if (this.partnerRig) this.partnerRig.root.visible = false;
    for (const w of this.wildVisuals.values()) w.rig.root.visible = false;

    this.exitBattleCleanupOnly();
    this.battleAnchor.copy(this.playerPos);
    const groundY = this.getGroundSurfaceY(this.battleAnchor.x, this.battleAnchor.z);
    this.battleAnchor.y = groundY;

    const formationDx = 3.1;
    const formationDz = -2.75;
    const formationLength = Math.hypot(formationDx, formationDz);
    const forwardX = formationDx / formationLength;
    const forwardZ = formationDz / formationLength;
    const sideX = -forwardZ;
    const sideZ = forwardX;
    this.battleForwardXZ.set(forwardX, forwardZ);
    this.battleLookOffset.set(-forwardX * 0.75, 0, -forwardZ * 0.75);
    this.battlePlayerPos.set(
      this.battleAnchor.x - forwardX * 3.6 + sideX * 1.5,
      groundY,
      this.battleAnchor.z - forwardZ * 3.6 + sideZ * 1.5,
    );
    this.battleEnemyPos.set(
      this.battleAnchor.x + forwardX * 3.6 - sideX * 1.5,
      groundY,
      this.battleAnchor.z + forwardZ * 3.6 - sideZ * 1.5,
    );

    const dxPE = this.battleEnemyPos.x - this.battlePlayerPos.x;
    const dzPE = this.battleEnemyPos.z - this.battlePlayerPos.z;
    const playerYaw = Math.atan2(-dxPE, -dzPE);
    const enemyYaw = Math.atan2(dxPE, dzPE);
    this.battleCameraYaw = getBattleCameraYaw(playerYaw);
    this.battleCameraPitch = 0.4;
    this.mouseDragging = false;

    void Promise.all([
      this.createCreatureRig(playerSlug, playerShiny),
      this.createCreatureRig(enemySlug, enemyShiny),
    ])
      .then(([pRig, eRig]) => {
        if (this.disposed || !this.inBattle || stageRequest !== this.battleStageRequest) return;
        if (playerRequest === this.battlePlayerRigRequest) {
          this.battlePlayerPos.y =
            this.battleAnchor.y + (pRig.airborne ? getFlightClearance(pRig.height) : 0);
          pRig.root.position.copy(this.battlePlayerPos);
          pRig.root.rotation.y = playerYaw;
          this.scene.add(pRig.root);
          this.battlePlayerRig = pRig;
          triggerRigAction(pRig, 'cry');
        }
        this.battleEnemyPos.y =
          this.battleAnchor.y + (eRig.airborne ? getFlightClearance(eRig.height) : 0);
        eRig.root.position.copy(this.battleEnemyPos);
        eRig.root.rotation.y = enemyYaw;
        this.scene.add(eRig.root);
        this.battleEnemyRig = eRig;
        triggerRigAction(eRig, 'cry');
      })
      .catch((error: unknown) => this.reportAssetError(`${playerSlug}/${enemySlug}`, error));
    const battleLookX = this.battleAnchor.x + this.battleLookOffset.x;
    const battleLookY = this.battleAnchor.y + 0.35;
    const battleLookZ = this.battleAnchor.z + this.battleLookOffset.z;
    const battleCameraOffset = getBattleCameraOffset(
      this.battleCameraYaw,
      this.battleCameraPitch,
      this.battleCameraDistance,
    );
    this.camera.position.set(
      battleLookX + battleCameraOffset.x,
      battleLookY + battleCameraOffset.y,
      battleLookZ + battleCameraOffset.z,
    );
    this.camera.lookAt(battleLookX, battleLookY, battleLookZ);
    this.spawnBurst(this.battleEnemyPos.x, groundY + 0.8, this.battleEnemyPos.z, 0xfef08a, 18);
  }

  public hasActiveBattleFx(): boolean {
    return (
      this.battleMoveFx.length > 0 ||
      (this.battleCaptureFx !== null && !this.battleCaptureFx.resolved)
    );
  }

  public updateBattlePlayerPokemon(slug: string, shiny: boolean) {
    if (!this.inBattle) return;
    const stageRequest = this.battleStageRequest;
    const playerRequest = ++this.battlePlayerRigRequest;
    if (this.battlePlayerRig) {
      this.scene.remove(this.battlePlayerRig.root);
      this.battlePlayerRig = null;
    }
    const dxPE = this.battleEnemyPos.x - this.battlePlayerPos.x;
    const dzPE = this.battleEnemyPos.z - this.battlePlayerPos.z;
    void this.createCreatureRig(slug, shiny)
      .then((pRig) => {
        if (
          this.disposed ||
          !this.inBattle ||
          stageRequest !== this.battleStageRequest ||
          playerRequest !== this.battlePlayerRigRequest
        ) return;
        this.battlePlayerPos.y =
          this.battleAnchor.y + (pRig.airborne ? getFlightClearance(pRig.height) : 0);
        pRig.root.position.copy(this.battlePlayerPos);
        pRig.root.rotation.y = Math.atan2(-dxPE, -dzPE);
        this.scene.add(pRig.root);
        this.battlePlayerRig = pRig;
        triggerRigAction(pRig, 'cry');
        this.spawnBurst(this.battlePlayerPos.x, this.battleAnchor.y + 0.7, this.battlePlayerPos.z, 0x38bdf8, 16);
      })
      .catch((error: unknown) => this.reportAssetError(slug, error));
  }

  public playBattleMoveSequence(params: {
    actor: 'player' | 'enemy';
    moveType: PokemonType;
    category: MoveCategory;
    statTargetSelf?: boolean;
    missed?: boolean;
    effectiveness?: number;
    isCrit?: boolean;
    faintedSide?: 'player' | 'enemy';
  }) {
    if (!this.inBattle) return;
    const { actor, moveType, category, statTargetSelf = false, missed = false, effectiveness = 1, isCrit = false, faintedSide } = params;
    const attackerRig = actor === 'player' ? this.battlePlayerRig : this.battleEnemyRig;
    const defenderSide: 'player' | 'enemy' = actor === 'player' ? 'enemy' : 'player';
    const targetSide: 'player' | 'enemy' = statTargetSelf ? actor : defenderSide;
    const attackerBase = actor === 'player' ? this.battlePlayerPos : this.battleEnemyPos;
    const targetBase = targetSide === 'player' ? this.battlePlayerPos : this.battleEnemyPos;
    const targetRig = targetSide === 'player' ? this.battlePlayerRig : this.battleEnemyRig;

    const style = getMoveVisualStyle(moveType, category);
    const startPos = attackerBase.clone().add(new THREE.Vector3(0, (attackerRig?.height ?? 1) * 0.55, 0));
    const endPos = targetBase.clone().add(new THREE.Vector3(0, (targetRig?.height ?? 1) * 0.5, 0));

    triggerRigAction(attackerRig, category, { durationMs: style.durationMs });
    this.battleCamBias = actor === 'player' ? -0.35 : 0.35;

    const fxGroup = this.buildMoveVfxGroup(style.pattern, style.primaryHex, style.accentHex);
    fxGroup.position.copy(startPos);
    fxGroup.lookAt(endPos);
    this.battleFxGroup.add(fxGroup);

    this.battleMoveFx.push({
      mesh: fxGroup,
      pattern: style.pattern,
      startPos,
      endPos,
      elapsed: 0,
      impactTime: style.impactTimeMs / 1000,
      duration: style.durationMs / 1000,
      impactFired: false,
      primaryHex: style.primaryHex,
      accentHex: style.accentHex,
      targetSide,
      category,
      missed,
      isBigHit: effectiveness >= 2 || isCrit,
      statTargetSelf,
      faintedSide,
      faintTriggered: false,
    });
  }

  public triggerBattleFaint(side: 'player' | 'enemy') {
    if (!this.inBattle) return;
    const rig = side === 'player' ? this.battlePlayerRig : this.battleEnemyRig;
    const pos = side === 'player' ? this.battlePlayerPos : this.battleEnemyPos;
    if (!rig) return;
    triggerRigAction(rig, 'faint');
    triggerRigHitFlash(rig, 0x94a3b8, 0.25);
    this.spawnBurst(pos.x, pos.y + 0.45, pos.z, 0xcbd5e1, 16);
  }

  public playBattleCaptureSequence(ballType: BallType, shakes: number, caught: boolean) {
    if (!this.inBattle) return;
    this.clearCaptureFx();

    const tex = getPokeballSphereTexture(ballType);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.25, metalness: 0.2, color: 0xffffff });
    const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), mat);
    const startPos = this.battlePlayerPos.clone().add(new THREE.Vector3(-0.35, 1.15, 0.25));
    ballMesh.position.copy(startPos);

    const ringGeo = new THREE.RingGeometry(0.28, 0.42, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(this.battleEnemyPos.x, this.battleEnemyPos.y + 0.05, this.battleEnemyPos.z);

    this.battleFxGroup.add(ballMesh);
    this.battleFxGroup.add(ringMesh);

    if (this.battleEnemyRig) {
      clearRigAction(this.battleEnemyRig);
      this.battleEnemyRig.root.visible = true;
    }

    this.battleCamBias = 0.65;
    this.battleCaptureFx = {
      ballMesh,
      ringMesh,
      startPos,
      enemyPos: this.battleEnemyPos.clone(),
      elapsed: 0,
      shakes,
      caught,
      absorbed: false,
      lastShakeIndex: -1,
      resolved: false,
    };
  }

  public triggerBattleVfx(side: 'player' | 'enemy' | 'capture', colorHex = 0xfef08a) {
    if (!this.inBattle) return;
    if (side === 'player') {
      this.playBattleMoveSequence({ actor: 'player', moveType: 'normal', category: 'physical' });
    } else if (side === 'enemy') {
      this.playBattleMoveSequence({ actor: 'enemy', moveType: 'normal', category: 'physical' });
    } else {
      triggerRigAction(this.battleEnemyRig, 'recoil');
      this.spawnBurst(this.battleEnemyPos.x, this.battleAnchor.y + 0.9, this.battleEnemyPos.z, colorHex, 24);
    }
  }

  private buildMoveVfxGroup(pattern: MoveVfxPattern, primaryHex: number, accentHex: number): THREE.Group {
    const g = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.95 });
    const outerMat = new THREE.MeshBasicMaterial({ color: primaryHex, transparent: true, opacity: 0.85, wireframe: false });

    if (pattern === 'orb') {
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), coreMat);
      const aura = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), outerMat.clone());
      (aura.material as THREE.MeshBasicMaterial).opacity = 0.45;
      g.add(core, aura);
    } else if (pattern === 'bubble') {
      for (let i = 0; i < 5; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.11 + (i % 2) * 0.06, 10, 8), i % 2 === 0 ? outerMat : coreMat);
        b.position.set(Math.cos(i * 1.4) * 0.22, Math.sin(i * 1.7) * 0.18, (i - 2) * 0.14);
        g.add(b);
      }
    } else if (pattern === 'leaf') {
      for (let i = 0; i < 4; i++) {
        const shard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.14), i % 2 === 0 ? outerMat : coreMat);
        shard.position.set(Math.cos((i * Math.PI) / 2) * 0.26, Math.sin((i * Math.PI) / 2) * 0.2, (i - 1.5) * 0.1);
        shard.rotation.y = i * 0.5;
        g.add(shard);
      }
    } else if (pattern === 'rock') {
      for (let i = 0; i < 3; i++) {
        const rock = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.28), i === 0 ? outerMat : coreMat);
        rock.position.set((i - 1) * 0.22, (i % 2) * 0.16, (i - 1) * 0.14);
        rock.rotation.set(i * 0.6, i * 0.8, 0.3);
        g.add(rock);
      }
    } else if (pattern === 'bolt') {
      for (let i = 0; i < 5; i++) {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.12), i % 2 === 0 ? coreMat : outerMat);
        seg.position.set((i % 2 === 0 ? 1 : -1) * 0.15, (2 - i) * 0.38, 0);
        seg.rotation.z = i % 2 === 0 ? 0.38 : -0.38;
        g.add(seg);
      }
    } else if (pattern === 'beam') {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.0, 10), outerMat);
      tube.rotation.x = Math.PI / 2;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.0, 8), coreMat);
      core.rotation.x = Math.PI / 2;
      g.add(tube, core);
    } else if (pattern === 'slash') {
      const s1 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.1), coreMat);
      s1.rotation.z = 0.72;
      const s2 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.1), outerMat);
      s2.rotation.z = -0.72;
      g.add(s1, s2);
    } else if (pattern === 'ring') {
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55 + i * 0.18, 0.045, 8, 20), i % 2 === 0 ? outerMat : coreMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = i * 0.22;
        g.add(ring);
      }
    } else {
      // 'impact' shockwave ring + burst core
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.07, 8, 20), outerMat);
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), coreMat);
      g.add(ring, star);
    }
    return g;
  }

  private clearCaptureFx() {
    if (!this.battleCaptureFx) return;
    this.battleFxGroup.remove(this.battleCaptureFx.ballMesh);
    this.battleFxGroup.remove(this.battleCaptureFx.ringMesh);
    this.battleCaptureFx.ballMesh.geometry.dispose();
    (this.battleCaptureFx.ballMesh.material as THREE.Material).dispose();
    this.battleCaptureFx.ringMesh.geometry.dispose();
    (this.battleCaptureFx.ringMesh.material as THREE.Material).dispose();
    this.battleCaptureFx = null;
  }

  private disposeFxObject(obj: THREE.Object3D) {
    this.battleFxGroup.remove(obj);
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }

  public exitBattleStage() {
    this.battleStageRequest += 1;
    this.battlePlayerRigRequest += 1;
    this.inBattle = false;
    this.exitBattleCleanupOnly();
    this.localTrainerRig.root.visible = this.thirdPerson;
    if (this.partnerRig) this.partnerRig.root.visible = true;
    for (const w of this.wildVisuals.values()) {
      w.rig.root.visible = !w.entity.inBattleWith;
    }
  }

  private exitBattleCleanupOnly() {
    for (const fx of this.battleMoveFx) {
      this.disposeFxObject(fx.mesh);
    }
    this.battleMoveFx = [];
    this.clearCaptureFx();
    this.battleHitstopTimer = 0;
    this.battleShakeTrauma = 0;
    this.battleCamBias = 0;
    if (this.battlePlayerRig) {
      this.scene.remove(this.battlePlayerRig.root);
      this.battlePlayerRig = null;
    }
    if (this.battleEnemyRig) {
      this.scene.remove(this.battleEnemyRig.root);
      this.battleEnemyRig = null;
    }
  }

  public teleportToSpawn() {
    const sp = getSpawnPoint(this.seed);
    this.playerPos.set(sp.x, sp.y, sp.z);
    this.playerVel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = -0.12;
  }

  public toggleCameraView() {
    this.thirdPerson = !this.thirdPerson;
    this.localTrainerRig.root.visible = !this.inBattle && this.thirdPerson;
  }

  public throwPokeballInWorld(ballType: BallType) {
    if (this.gameState !== 'playing' || this.inBattle) return;
    const tex = getPokeballSphereTexture(ballType);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, metalness: 0.2, color: 0xffffff });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), mat);
    const forward = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)).normalize();
    mesh.position.set(this.playerPos.x, this.playerPos.y + 1.4, this.playerPos.z).addScaledVector(forward, 0.7);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      vel: forward.multiplyScalar(15).add(new THREE.Vector3(0, 3.8, 0)),
      ballType,
      life: 2.5,
    });
    soundEngine.playBallThrow();
  }

  private spawnBurst(x: number, y: number, z: number, colorHex: number, count: number) {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleIdx];
      this.particleIdx = (this.particleIdx + 1) % this.particles.length;
      p.pos.set(x, y, z);
      p.vel.set((Math.random() - 0.5) * 5, 1.5 + Math.random() * 4, (Math.random() - 0.5) * 5);
      p.maxLife = 0.45 + Math.random() * 0.35;
      p.life = p.maxLife;
      p.color.setHex(colorHex);
    }
  }

  private bindInputs() {
    const onKeyDown = (e: KeyboardEvent) => {
      if (this.gameState !== 'playing') return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!this.inBattle) this.callbacks.onPauseRequest();
        return;
      }

      if (this.inBattle) return;

      if (e.code === 'KeyV' && !e.repeat) {
        this.toggleCameraView();
      } else if (e.code === 'KeyE' && !e.repeat) {
        this.handleInteract();
      } else if (e.code === 'KeyF' && !e.repeat) {
        this.breakTargetedBlock();
      } else if (e.code === 'KeyB' && !e.repeat) {
        this.placeBlockAtTarget();
      } else if (e.code === 'KeyQ' && !e.repeat) {
        const ball = this.callbacks.onBallThrowRequest();
        if (ball) this.throwPokeballInWorld(ball);
      }
      this.keys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    const onBlur = () => {
      this.keys.clear();
      this.mouseDragging = false;
    };

    const onMouseDown = (e: MouseEvent) => {
      if (this.gameState !== 'playing') return;
      if (e.target !== this.renderer.domElement) return;
      if (this.inBattle) {
        if (e.button === 0) {
          this.mouseDragging = true;
          this.lastPointerX = e.clientX;
          this.lastPointerY = e.clientY;
          e.preventDefault();
        }
        return;
      }
      if (e.button === 0) {
        this.mouseDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        if (this.pointerLocked) {
          this.breakTargetedBlock();
        }
      } else if (e.button === 2) {
        const ball = this.callbacks.onBallThrowRequest();
        if (ball) {
          this.throwPokeballInWorld(ball);
        } else {
          this.placeBlockAtTarget();
        }
      }
    };

    const onMouseUp = () => {
      this.mouseDragging = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (this.gameState !== 'playing') return;
      if (this.inBattle) {
        if (this.mouseDragging) {
          const dx = e.clientX - this.lastPointerX;
          const dy = e.clientY - this.lastPointerY;
          this.lastPointerX = e.clientX;
          this.lastPointerY = e.clientY;
          this.battleCameraYaw -= dx * 0.0045;
          this.battleCameraPitch = Math.max(
            0.08,
            Math.min(0.9, this.battleCameraPitch - dy * 0.0045),
          );
        }
        return;
      }
      if (this.pointerLocked) {
        this.yaw -= e.movementX * 0.0024;
        this.pitch = Math.max(-1.25, Math.min(1.15, this.pitch - e.movementY * 0.0024));
      } else if (this.mouseDragging) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.yaw -= dx * 0.0045;
        this.pitch = Math.max(-1.25, Math.min(1.15, this.pitch - dy * 0.0045));
      }
    };

    const onDblClick = (e: MouseEvent) => {
      if (this.gameState === 'playing' && !this.inBattle && e.target === this.renderer.domElement) {
        this.renderer.domElement.requestPointerLock?.();
      }
    };

    const onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    };

    const onContextMenu = (e: MouseEvent) => {
      if (e.target === this.renderer.domElement) e.preventDefault();
    };

    const onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer?.setSize(w, h);
      this.bloomPass?.resolution.set(w, h);
      this.updateFxaaResolution(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('resize', onResize);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    this.renderer.domElement.addEventListener('mousedown', onMouseDown);
    this.renderer.domElement.addEventListener('dblclick', onDblClick);
    this.renderer.domElement.addEventListener('contextmenu', onContextMenu);
    this.renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    this.cleanupListeners = () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      this.renderer.domElement.removeEventListener('mousedown', onMouseDown);
      this.renderer.domElement.removeEventListener('dblclick', onDblClick);
      this.renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      this.renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    };
  }

  private cleanupListeners: () => void = () => {};

  private handleInteract() {
    const nearestWild = this.findNearestWild(5.5);
    if (nearestWild) {
      this.callbacks.onWildInteract(nearestWild);
      return;
    }
    const nearestPlayer = this.findNearestRemotePlayer(5.5);
    if (nearestPlayer) {
      this.callbacks.onPlayerInteract(nearestPlayer);
      return;
    }
    if (this.isNearAltar()) {
      soundEngine.playHeal();
      this.spawnBurst(0.5, 14.2, -7.5, 0x38bdf8, 22);
      this.callbacks.onHealAltar();
    }
  }

  private breakTargetedBlock() {
    if (!this.targetedBlock) return;
    const { x, y, z } = this.targetedBlock;
    if (y <= 1) return;
    const cur = getBlockAt(x, y, z, this.overrides, this.seed);
    if (cur === 0 || cur === 9) return;
    this.overrides.set(blockKey(x, y, z), 0);
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    this.markChunkAndNeighborsDirty(cx, cz, x - cx * CHUNK_SIZE, z - cz * CHUNK_SIZE);
    this.callbacks.onSetBlockNet(x, y, z, 0);
    this.callbacks.onBlockBroken(cur);
    this.spawnBurst(x + 0.5, y + 0.5, z + 0.5, 0x84cc16, 10);
    soundEngine.playBlockBreak();
  }

  private placeBlockAtTarget() {
    if (!this.targetedBlock) return;
    const placeId = this.callbacks.onBlockPlaceRequest();
    if (!placeId) return;
    const tx = this.targetedBlock.x + this.targetedBlock.nx;
    const ty = this.targetedBlock.y + this.targetedBlock.ny;
    const tz = this.targetedBlock.z + this.targetedBlock.nz;
    if (ty <= 1 || ty >= WORLD_HEIGHT - 1) return;
    // Prevent burying self
    if (
      Math.abs(tx + 0.5 - this.playerPos.x) < 0.75 &&
      Math.abs(tz + 0.5 - this.playerPos.z) < 0.75 &&
      ty >= Math.floor(this.playerPos.y) &&
      ty <= Math.floor(this.playerPos.y + 1.7)
    ) {
      return;
    }
    this.overrides.set(blockKey(tx, ty, tz), placeId);
    const cx = Math.floor(tx / CHUNK_SIZE);
    const cz = Math.floor(tz / CHUNK_SIZE);
    this.markChunkAndNeighborsDirty(cx, cz, tx - cx * CHUNK_SIZE, tz - cz * CHUNK_SIZE);
    this.callbacks.onSetBlockNet(tx, ty, tz, placeId);
    soundEngine.playBlockPlace();
  }

  private invalidateChunkKey(key: string) {
    this.dirtyChunks.add(key);
    const cached = this.cachedChunks.get(key);
    if (cached) {
      this.disposeChunk(cached);
      this.cachedChunks.delete(key);
    }
  }

  private markChunkAndNeighborsDirty(cx: number, cz: number, lx: number, lz: number) {
    this.invalidateChunkKey(`${cx},${cz}`);
    if (lx === 0) this.invalidateChunkKey(`${cx - 1},${cz}`);
    if (lx === CHUNK_SIZE - 1) this.invalidateChunkKey(`${cx + 1},${cz}`);
    if (lz === 0) this.invalidateChunkKey(`${cx},${cz - 1}`);
    if (lz === CHUNK_SIZE - 1) this.invalidateChunkKey(`${cx},${cz + 1}`);
  }

  private fastBlockAt(wx: number, wy: number, wz: number): BlockId {
    if (this.overrides.size > 0) {
      const ov = this.overrides.get(blockKey(wx, wy, wz));
      if (ov !== undefined) return ov;
    }
    return getFastBaseBlockAt(wx, wy, wz, this.seed);
  }

  private getGroundSurfaceY(x: number, z: number): number {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    for (let y = WORLD_HEIGHT - 2; y >= 1; y--) {
      if (isSolidBlock(this.fastBlockAt(bx, y, bz))) {
        return y + 1;
      }
    }
    return getTerrainHeight(bx, bz, this.seed) + 1;
  }

  private isPokemonInWater(rig: AnimatedRig, x: number, y: number, z: number): boolean {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const bodyY = Math.floor(y + Math.max(0.12, Math.min(0.7, rig.height * 0.45)));
    return this.fastBlockAt(bx, Math.floor(y + 0.1), bz) === 5 ||
      this.fastBlockAt(bx, bodyY, bz) === 5;
  }

  private syncChunksImmediate(centerCx: number, centerCz: number, radius: number) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        this.buildOrRebuildChunk(centerCx + dx, centerCz + dz);
      }
    }
  }

  private streamChunks() {
    const centerCx = Math.floor(this.playerPos.x / CHUNK_SIZE);
    const centerCz = Math.floor(this.playerPos.z / CHUNK_SIZE);

    // Move distant chunks into the GPU mesh LRU cache instead of disposing them
    for (const [key, ch] of this.chunks.entries()) {
      if (Math.abs(ch.cx - centerCx) > RENDER_RADIUS + 1 || Math.abs(ch.cz - centerCz) > RENDER_RADIUS + 1) {
        this.scene.remove(ch.group);
        this.chunks.delete(key);
        if (this.cachedChunks.size >= CHUNK_MESH_CACHE_LIMIT) {
          const oldestKey = this.cachedChunks.keys().next().value;
          if (oldestKey !== undefined) {
            const oldest = this.cachedChunks.get(oldestKey);
            if (oldest) this.disposeChunk(oldest);
            this.cachedChunks.delete(oldestKey);
          }
        }
        this.cachedChunks.set(key, ch);
      }
    }

    const startTime = performance.now();

    // 1. Rebuild dirty chunks first (block place/break edits)
    for (const key of Array.from(this.dirtyChunks)) {
      this.dirtyChunks.delete(key);
      const [cx, cz] = key.split(',').map(Number);
      this.buildOrRebuildChunk(cx, cz);
      if (performance.now() - startTime >= 4) return;
    }

    // 2. Stream missing chunks spiraling outward:
    //    - Previously visited cached chunks re-attach in <0.05ms (up to 4/frame)
    //    - Brand-new uncached chunks build at most 1/frame within a 4ms frame budget
    let restoredThisFrame = 0;
    let builtNewThisFrame = 0;
    for (let r = 0; r <= RENDER_RADIUS; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const cx = centerCx + dx;
          const cz = centerCz + dz;
          const key = `${cx},${cz}`;
          if (this.chunks.has(key)) continue;

          const cached = this.cachedChunks.get(key);
          if (cached) {
            this.cachedChunks.delete(key);
            this.scene.add(cached.group);
            this.chunks.set(key, cached);
            restoredThisFrame++;
            if (restoredThisFrame >= 4 && builtNewThisFrame > 0) return;
            continue;
          }

          if (builtNewThisFrame >= 1) continue;
          this.buildOrRebuildChunk(cx, cz);
          builtNewThisFrame++;
          if (performance.now() - startTime >= 4) return;
        }
      }
    }
  }

  private buildOrRebuildChunk(cx: number, cz: number) {
    const key = `${cx},${cz}`;
    const existing = this.chunks.get(key);
    if (existing) {
      this.disposeChunk(existing);
    }
    const staleCached = this.cachedChunks.get(key);
    if (staleCached) {
      this.disposeChunk(staleCached);
      this.cachedChunks.delete(key);
    }

    const { opaqueGeo, cutoutGeo, waterGeo } = buildChunkGeometry(cx, cz, this.overrides, this.seed);
    const group = new THREE.Group();
    const entry: ChunkGroup = { cx, cz, group };

    if (opaqueGeo) {
      const m = new THREE.Mesh(opaqueGeo, this.opaqueMat);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      entry.opaque = m;
    }
    if (cutoutGeo) {
      const m = new THREE.Mesh(cutoutGeo, this.cutoutMat);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      entry.cutout = m;
    }
    if (waterGeo) {
      const m = new THREE.Mesh(waterGeo, this.waterMat);
      m.receiveShadow = true;
      group.add(m);
      entry.water = m;
    }

    this.scene.add(group);
    this.chunks.set(key, entry);
  }

  private disposeChunk(ch: ChunkGroup) {
    this.scene.remove(ch.group);
    ch.opaque?.geometry.dispose();
    ch.cutout?.geometry.dispose();
    ch.water?.geometry.dispose();
  }

  private isNearAltar(): boolean {
    return Math.hypot(this.playerPos.x - 0.5, this.playerPos.z + 7.5) <= 4.5 && Math.abs(this.playerPos.y - 13) <= 3;
  }

  private findNearestWild(maxDist: number): WildSpawnEntity | null {
    let best: WildSpawnEntity | null = null;
    let bestD = maxDist;
    for (const vis of this.wildVisuals.values()) {
      if (vis.entity.inBattleWith) continue;
      const d = Math.hypot(vis.x - this.playerPos.x, vis.z - this.playerPos.z);
      if (d < bestD && Math.abs(vis.y - this.playerPos.y) < 4) {
        bestD = d;
        best = vis.entity;
      }
    }
    return best;
  }

  private findNearestRemotePlayer(maxDist: number): RemotePlayerState | null {
    let best: RemotePlayerState | null = null;
    let bestD = maxDist;
    for (const vis of this.remoteVisuals.values()) {
      if (vis.state.inBattle) continue;
      const d = vis.rig.root.position.distanceTo(this.playerPos);
      if (d < bestD) {
        bestD = d;
        best = vis.state;
      }
    }
    return best;
  }

  private updateRaycastTarget() {
    if (this.gameState !== 'playing' || this.inBattle) {
      this.selectionBox.visible = false;
      this.targetedBlock = null;
      return;
    }

    _rayDir.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)).normalize();
    const startX = this.playerPos.x;
    const startY = this.playerPos.y + 1.52;
    const startZ = this.playerPos.z;

    let prevBx = Math.floor(startX);
    let prevBy = Math.floor(startY);
    let prevBz = Math.floor(startZ);

    this.targetedBlock = null;
    this.selectionBox.visible = false;

    for (let t = 0.25; t <= 5.5; t += 0.12) {
      const px = startX + _rayDir.x * t;
      const py = startY + _rayDir.y * t;
      const pz = startZ + _rayDir.z * t;
      const bx = Math.floor(px);
      const by = Math.floor(py);
      const bz = Math.floor(pz);

      if (bx !== prevBx || by !== prevBy || bz !== prevBz) {
        const block = this.fastBlockAt(bx, by, bz);
        if (block !== 0 && block !== 5) {
          this.targetedBlock = {
            x: bx,
            y: by,
            z: bz,
            nx: Math.sign(prevBx - bx),
            ny: Math.sign(prevBy - by),
            nz: Math.sign(prevBz - bz),
          };
          this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 0.5);
          this.selectionBox.visible = true;
          return;
        }
        prevBx = bx;
        prevBy = by;
        prevBz = bz;
      }
    }
  }

  private updatePlayerPhysics(dt: number) {
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let moveF = 0;
    let moveR = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveF += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveF -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveR += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveR -= 1;

    const len = Math.hypot(moveF, moveR);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.45 : 1;
    const speed = 5.6 * sprint;

    if (len > 0) {
      const nx = (forwardX * moveF + rightX * moveR) / len;
      const nz = (forwardZ * moveF + rightZ * moveR) / len;
      this.playerVel.x = nx * speed;
      this.playerVel.z = nz * speed;
    } else {
      const damp = 1 - Math.exp(-16 * dt);
      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, 0, damp);
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, 0, damp);
    }

    if (this.onGround) this.coyoteTimer = 0.1;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    if (this.keys.has('Space') && this.coyoteTimer > 0) {
      this.playerVel.y = 7.4;
      this.onGround = false;
      this.coyoteTimer = 0;
      soundEngine.playJump();
    }

    this.playerVel.y -= 20 * dt;

    // Safety rescue if feet ever overlap a solid voxel
    if (this.collidesAt(this.playerPos.x, this.playerPos.y, this.playerPos.z)) {
      this.playerPos.y = this.getGroundSurfaceY(this.playerPos.x, this.playerPos.z);
      this.playerVel.y = 0;
      this.onGround = true;
    }

    // Collide X, Z, Y separately with auto step-up for 1-block slopes
    const nextX = this.playerPos.x + this.playerVel.x * dt;
    if (!this.collidesAt(nextX, this.playerPos.y, this.playerPos.z)) {
      this.playerPos.x = nextX;
    } else if (this.onGround && !this.collidesAt(nextX, this.playerPos.y + 1.05, this.playerPos.z)) {
      this.playerPos.x = nextX;
      this.playerPos.y += 1.02;
    }

    const nextZ = this.playerPos.z + this.playerVel.z * dt;
    if (!this.collidesAt(this.playerPos.x, this.playerPos.y, nextZ)) {
      this.playerPos.z = nextZ;
    } else if (this.onGround && !this.collidesAt(this.playerPos.x, this.playerPos.y + 1.05, nextZ)) {
      this.playerPos.z = nextZ;
      this.playerPos.y += 1.02;
    }

    const nextY = this.playerPos.y + this.playerVel.y * dt;
    if (!this.collidesAt(this.playerPos.x, nextY, this.playerPos.z)) {
      this.playerPos.y = nextY;
      this.onGround = false;
    } else {
      if (this.playerVel.y < 0) {
        this.playerPos.y = Math.floor(nextY + 0.002) + 1;
        this.onGround = true;
      }
      this.playerVel.y = 0;
    }

    if (this.playerPos.y < 1) {
      this.teleportToSpawn();
    }

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (this.onGround && horizSpeed > 1.2) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        soundEngine.playStep();
        this.stepTimer = 0.34;
      }
    }

    // Update local trainer rig & partner companion
    this.localTrainerRig.root.position.copy(this.playerPos);
    this.localTrainerRig.root.rotation.y = this.yaw;
    animateTrainerRig(this.localTrainerRig, this.elapsed, horizSpeed / 5.6);

    if (this.partnerRig) {
      const offset = getCompanionOffset(this.yaw);
      const targetPX = this.playerPos.x + offset.x;
      const targetPZ = this.playerPos.z + offset.z;
      const targetGroundY = this.getGroundSurfaceY(targetPX, targetPZ);
      const targetPY = targetGroundY +
        (this.partnerRig.airborne
          ? getFlightClearance(this.partnerRig.height) +
            Math.sin(this.elapsed * 0.8 + this.partnerRig.root.id) * 0.35
          : 0);
      const followDamp = 1 - Math.exp(-5 * dt);
      const previousX = this.partnerPos.x;
      const previousZ = this.partnerPos.z;
      const dx = targetPX - this.partnerPos.x;
      const dz = targetPZ - this.partnerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 14) {
        this.partnerPos.set(targetPX, targetPY, targetPZ);
      } else if (dist > 0.25) {
        this.partnerPos.x += dx * followDamp;
        this.partnerPos.z += dz * followDamp;
        this.partnerRig.root.rotation.y = Math.atan2(-dx, -dz);
      }
      this.partnerPos.y = this.partnerRig.airborne
        ? advanceFlightAltitude(this.partnerPos.y, targetPY, targetGroundY, dt)
        : THREE.MathUtils.lerp(this.partnerPos.y, targetPY, followDamp * 1.5);
      this.partnerRig.root.position.copy(this.partnerPos);
      const moved = Math.hypot(this.partnerPos.x - previousX, this.partnerPos.z - previousZ);
      this.partnerRig.swimming = this.isPokemonInWater(
        this.partnerRig,
        this.partnerPos.x,
        this.partnerPos.y,
        this.partnerPos.z,
      );
      animateBedrockRig(this.partnerRig, this.elapsed, getMovementAnimationWeight(moved, dt), 0, false, dt);
    }
  }

  private collidesAt(x: number, y: number, z: number): boolean {
    const r = 0.28;
    const minX = Math.floor(x - r);
    const maxX = Math.floor(x + r);
    const minY = Math.floor(y + 0.002);
    const maxY = Math.floor(y + 1.65);
    const minZ = Math.floor(z - r);
    const maxZ = Math.floor(z + r);
    for (let bx = minX; bx <= maxX; bx++) {
      for (let by = minY; by <= maxY; by++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (isSolidBlock(this.fastBlockAt(bx, by, bz))) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vel.y -= 14 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 10;
      p.mesh.rotation.y += dt * 7;

      // Check wild Cobblemon collision
      let hitWild: WildSpawnEntity | null = null;
      for (const w of this.wildVisuals.values()) {
        if (w.entity.inBattleWith) continue;
        if (Math.hypot(p.mesh.position.x - w.x, p.mesh.position.z - w.z) < 1.15 && Math.abs(p.mesh.position.y - (w.y + 0.7)) < 1.2) {
          hitWild = w.entity;
          break;
        }
      }
      if (hitWild) {
        this.spawnBurst(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, 0xf43f5e, 16);
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.projectiles.splice(i, 1);
        this.callbacks.onWildInteract(hitWild);
        continue;
      }

      const bx = Math.floor(p.mesh.position.x);
      const by = Math.floor(p.mesh.position.y);
      const bz = Math.floor(p.mesh.position.z);
      if (p.life <= 0 || isSolidBlock(this.fastBlockAt(bx, by, bz))) {
        this.spawnBurst(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, 0xf8fafc, 8);
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateParticles(dt: number) {
    let any = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.life > 0) {
        any = true;
        p.life -= dt;
        p.vel.y -= 10 * dt;
        p.pos.addScaledVector(p.vel, dt);
        const s = Math.max(0.001, p.life / p.maxLife);
        this.dummyObj.position.copy(p.pos);
        this.dummyObj.scale.setScalar(s);
        this.dummyObj.updateMatrix();
        this.particleInstanced.setMatrixAt(i, this.dummyObj.matrix);
        this.particleInstanced.setColorAt(i, p.color);
      } else if (p.pos.y > -50) {
        p.pos.y = -100;
        this.dummyObj.position.set(0, -100, 0);
        this.dummyObj.scale.setScalar(0.001);
        this.dummyObj.updateMatrix();
        this.particleInstanced.setMatrixAt(i, this.dummyObj.matrix);
        any = true;
      }
    }
    if (any) {
      this.particleInstanced.instanceMatrix.needsUpdate = true;
      if (this.particleInstanced.instanceColor) this.particleInstanced.instanceColor.needsUpdate = true;
    }
  }

  private updateBattleMoveEffects(dt: number) {
    for (let i = this.battleMoveFx.length - 1; i >= 0; i--) {
      const fx = this.battleMoveFx[i];
      fx.elapsed += dt;

      if (!fx.impactFired && fx.elapsed >= fx.impactTime) {
        fx.impactFired = true;
        if (!fx.missed) {
          const targetRig = fx.targetSide === 'player' ? this.battlePlayerRig : this.battleEnemyRig;
          if (fx.category !== 'status' && !fx.statTargetSelf) {
            triggerRigAction(targetRig, 'recoil');
            triggerRigHitFlash(targetRig, 0xffffff, fx.isBigHit ? 0.24 : 0.16);
            this.battleHitstopTimer = fx.isBigHit ? 0.055 : 0.032;
            this.battleShakeTrauma = fx.isBigHit ? 0.52 : 0.3;
          } else {
            triggerRigHitFlash(targetRig, fx.primaryHex, 0.22);
          }
          this.spawnBurst(fx.endPos.x, fx.endPos.y, fx.endPos.z, fx.primaryHex, fx.isBigHit ? 28 : 18);
          this.spawnBurst(fx.endPos.x, fx.endPos.y + 0.18, fx.endPos.z, fx.accentHex, 8);
        } else {
          this.spawnBurst(fx.endPos.x + 0.5, fx.endPos.y + 0.25, fx.endPos.z - 0.5, 0x94a3b8, 8);
        }
      }

      if (fx.faintedSide && !fx.faintTriggered && fx.elapsed >= fx.impactTime + 0.28) {
        fx.faintTriggered = true;
        this.triggerBattleFaint(fx.faintedSide);
      }

      const windupEnd = fx.impactTime * 0.42;
      if (fx.pattern === 'orb' || fx.pattern === 'bubble' || fx.pattern === 'leaf' || fx.pattern === 'rock') {
        if (fx.elapsed < windupEnd) {
          const u = fx.elapsed / Math.max(0.01, windupEnd);
          fx.mesh.position.copy(fx.startPos).lerp(fx.endPos, 0.12);
          fx.mesh.scale.setScalar(0.25 + u * 0.7);
        } else if (fx.elapsed < fx.impactTime) {
          const u = (fx.elapsed - windupEnd) / Math.max(0.01, fx.impactTime - windupEnd);
          fx.mesh.position.lerpVectors(fx.startPos, fx.endPos, u);
          fx.mesh.position.y += Math.sin(u * Math.PI) * (fx.pattern === 'rock' ? 0.85 : 0.25);
          fx.mesh.rotation.z += dt * 11;
          fx.mesh.rotation.y += dt * 7;
          fx.mesh.scale.setScalar(1.0);
        } else {
          const u = Math.min(1, (fx.elapsed - fx.impactTime) / Math.max(0.01, fx.duration - fx.impactTime));
          fx.mesh.position.copy(fx.endPos);
          fx.mesh.scale.setScalar(1.0 + u * 1.15);
          fx.mesh.traverse((child) => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
              child.material.opacity = Math.max(0, (1 - u) * 0.9);
            }
          });
        }
      } else if (fx.pattern === 'beam') {
        const dist = fx.startPos.distanceTo(fx.endPos);
        if (fx.elapsed < windupEnd) {
          const u = fx.elapsed / Math.max(0.01, windupEnd);
          fx.mesh.position.copy(fx.startPos);
          fx.mesh.scale.set(0.35 + u * 0.5, 0.35 + u * 0.5, 0.2);
        } else if (fx.elapsed < fx.impactTime + 0.18) {
          const u = Math.min(1, (fx.elapsed - windupEnd) / Math.max(0.01, fx.impactTime - windupEnd));
          fx.mesh.position.lerpVectors(fx.startPos, fx.endPos, u * 0.5);
          fx.mesh.lookAt(fx.endPos);
          const pulse = 1 + Math.sin(fx.elapsed * 32) * 0.22;
          fx.mesh.scale.set(pulse, pulse, Math.max(0.2, dist * u));
        } else {
          const u = Math.min(1, (fx.elapsed - fx.impactTime - 0.18) / Math.max(0.01, fx.duration - fx.impactTime - 0.18));
          fx.mesh.scale.set(Math.max(0.05, 1 - u), Math.max(0.05, 1 - u), dist);
        }
      } else if (fx.pattern === 'bolt') {
        if (fx.elapsed < fx.impactTime * 0.65) {
          fx.mesh.visible = false;
        } else {
          fx.mesh.visible = true;
          const u = Math.min(1, (fx.elapsed - fx.impactTime * 0.65) / Math.max(0.01, fx.duration - fx.impactTime * 0.65));
          fx.mesh.position.set(fx.endPos.x, fx.endPos.y + 0.95 * (1 - Math.min(1, u * 2.2)), fx.endPos.z);
          fx.mesh.rotation.y += dt * 18;
          const pulse = 1.15 - u * 0.7;
          fx.mesh.scale.setScalar(Math.max(0.05, pulse));
        }
      } else if (fx.pattern === 'ring') {
        const u = Math.min(1, fx.elapsed / Math.max(0.01, fx.impactTime));
        fx.mesh.position.lerpVectors(fx.startPos, fx.endPos, fx.statTargetSelf ? 0 : u);
        fx.mesh.position.y -= 0.35;
        fx.mesh.position.y += (fx.elapsed / fx.duration) * 0.65;
        fx.mesh.rotation.y += dt * 6;
        const fade = fx.elapsed > fx.impactTime ? 1 - (fx.elapsed - fx.impactTime) / Math.max(0.01, fx.duration - fx.impactTime) : 1;
        fx.mesh.scale.setScalar(0.8 + (fx.elapsed / fx.duration) * 0.45);
        fx.mesh.traverse((child) => {
          if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
            child.material.opacity = Math.max(0, fade * 0.9);
          }
        });
      } else {
        // 'slash' or 'impact'
        if (fx.elapsed < fx.impactTime * 0.8) {
          fx.mesh.visible = false;
        } else {
          fx.mesh.visible = true;
          const u = Math.min(1, (fx.elapsed - fx.impactTime * 0.8) / Math.max(0.01, fx.duration - fx.impactTime * 0.8));
          fx.mesh.position.copy(fx.endPos);
          fx.mesh.lookAt(this.camera.position);
          fx.mesh.scale.setScalar(0.45 + u * 1.35);
          fx.mesh.traverse((child) => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
              child.material.opacity = Math.max(0, (1 - u) * 0.95);
            }
          });
        }
      }

      if (fx.elapsed >= fx.duration) {
        this.disposeFxObject(fx.mesh);
        this.battleMoveFx.splice(i, 1);
      }
    }
  }

  private updateBattleCaptureEffect(dt: number) {
    const c = this.battleCaptureFx;
    if (!c) return;
    c.elapsed += dt;
    const t = c.elapsed;

    if (t < 0.44) {
      const u = t / 0.44;
      c.ballMesh.position.lerpVectors(
        c.startPos,
        new THREE.Vector3(c.enemyPos.x, c.enemyPos.y + 0.85, c.enemyPos.z),
        u,
      );
      c.ballMesh.position.y += Math.sin(u * Math.PI) * 1.1;
      c.ballMesh.rotation.x += dt * 14;
      c.ballMesh.rotation.y += dt * 6;
      return;
    }

    if (!c.absorbed) {
      c.absorbed = true;
      triggerRigHitFlash(this.battleEnemyRig, 0x38bdf8, 0.25);
      this.spawnBurst(c.enemyPos.x, c.enemyPos.y + 0.7, c.enemyPos.z, 0x38bdf8, 22);
    }

    if (t < 0.72) {
      const u = Math.min(1, (t - 0.44) / 0.24);
      if (this.battleEnemyRig) {
        this.battleEnemyRig.captureScale = Math.max(0.02, 1 - u);
        if (u >= 0.92) this.battleEnemyRig.root.visible = false;
      }
      c.ballMesh.position.set(
        c.enemyPos.x,
        THREE.MathUtils.lerp(c.enemyPos.y + 0.85, c.enemyPos.y + 0.24, u),
        c.enemyPos.z,
      );
      c.ballMesh.lookAt(this.camera.position.x, c.ballMesh.position.y, this.camera.position.z);
      (c.ringMesh.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.85;
      c.ringMesh.scale.setScalar(0.8 + u * 1.2);
      return;
    }

    if (this.battleEnemyRig && !c.resolved) {
      this.battleEnemyRig.root.visible = false;
    }

    const shakeDuration = 0.52;
    const totalShakeWindow = Math.max(1, c.shakes) * shakeDuration;
    const shakeElapsed = t - 0.72;

    if (shakeElapsed < totalShakeWindow) {
      const idx = Math.floor(shakeElapsed / shakeDuration);
      if (idx < c.shakes) {
        if (idx > c.lastShakeIndex) {
          c.lastShakeIndex = idx;
          soundEngine.playBallShake();
          this.spawnBurst(c.enemyPos.x, c.enemyPos.y + 0.35, c.enemyPos.z, 0xfef08a, 7);
        }
        const localU = (shakeElapsed % shakeDuration) / shakeDuration;
        const wobble = localU < 0.65 ? Math.sin((localU / 0.65) * Math.PI * 2) * 0.52 : 0;
        c.ballMesh.position.y = c.enemyPos.y + 0.24 + Math.abs(Math.sin((localU / 0.65) * Math.PI)) * 0.08;
        c.ballMesh.lookAt(this.camera.position.x, c.ballMesh.position.y, this.camera.position.z);
        c.ballMesh.rotateZ(wobble);
      } else {
        c.ballMesh.position.y = c.enemyPos.y + 0.24;
        c.ballMesh.lookAt(this.camera.position.x, c.ballMesh.position.y, this.camera.position.z);
      }
      return;
    }

    if (!c.resolved) {
      c.resolved = true;
      c.ballMesh.lookAt(this.camera.position.x, c.ballMesh.position.y, this.camera.position.z);
      if (c.caught) {
        (c.ringMesh.material as THREE.MeshBasicMaterial).color.setHex(0xfacc15);
        (c.ringMesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
        c.ringMesh.scale.setScalar(1.3);
        this.spawnBurst(c.enemyPos.x, c.enemyPos.y + 0.65, c.enemyPos.z, 0xfacc15, 28);
        this.spawnBurst(c.enemyPos.x, c.enemyPos.y + 0.75, c.enemyPos.z, 0x38bdf8, 12);
      } else {
        this.spawnBurst(c.enemyPos.x, c.enemyPos.y + 0.65, c.enemyPos.z, 0xf87171, 20);
        if (this.battleEnemyRig) {
          this.battleEnemyRig.root.visible = true;
          this.battleEnemyRig.captureScale = 1;
          triggerRigAction(this.battleEnemyRig, 'cry');
        }
        this.clearCaptureFx();
      }
    }
  }

  private updateActorsAndCamera(dt: number) {
    if (this.gameState === 'title') {
      const angle = this.elapsed * 0.18;
      const targetCamX = 1.0 + Math.sin(angle) * 8.4;
      const targetCamZ = -4.0 + Math.cos(angle) * 8.4;
      this.camera.position.set(targetCamX, 15.6 + Math.sin(this.elapsed * 0.5) * 0.35, targetCamZ);
      this.camera.lookAt(-0.4, 13.7, -4.1);
      for (const item of this.titleShowcaseRigs) {
        animateBedrockRig(item.rig, this.elapsed + item.phase, 0, 0, false, dt);
      }
      this.sunLight.position.set(
        this.currentSunVec.x * 32,
        13 + this.currentSunVec.y * 32,
        -4 + this.currentSunVec.z * 32,
      );
      this.sunLight.target.position.set(0, 13, -4);
      return;
    }

    if (this.inBattle) {
      const hitstopPaused = this.battleHitstopTimer > 0;
      if (hitstopPaused) {
        this.battleHitstopTimer = Math.max(0, this.battleHitstopTimer - dt);
      }
      const simDt = hitstopPaused ? 0 : dt;

      this.battlePlayerLunge = Math.max(0, this.battlePlayerLunge - dt * 4);
      this.battleEnemyLunge = Math.max(0, this.battleEnemyLunge - dt * 4);
      this.battleShakeTrauma = Math.max(0, this.battleShakeTrauma - dt * 1.65);
      this.battleCamBias = THREE.MathUtils.lerp(this.battleCamBias, 0, 1 - Math.exp(-2.5 * dt));

      this.updateBattleMoveEffects(simDt);
      this.updateBattleCaptureEffect(dt);

      if (this.battlePlayerRig) {
        animateBedrockRig(this.battlePlayerRig, this.elapsed, 0, Math.sin(this.battlePlayerLunge * Math.PI), true, simDt);
      }
      if (this.battleEnemyRig) {
        animateBedrockRig(this.battleEnemyRig, this.elapsed + 1.5, 0, Math.sin(this.battleEnemyLunge * Math.PI), true, simDt);
      }

      const camDamp = 1 - Math.exp(-7 * dt);
      const battleLookX =
        this.battleAnchor.x +
        this.battleLookOffset.x +
        this.battleForwardXZ.x * this.battleCamBias * 0.75;
      const battleLookY = this.battleAnchor.y + 0.35;
      const battleLookZ =
        this.battleAnchor.z +
        this.battleLookOffset.z +
        this.battleForwardXZ.y * this.battleCamBias * 0.75;
      const battleCameraOffset = getBattleCameraOffset(
        this.battleCameraYaw,
        this.battleCameraPitch,
        this.battleCameraDistance,
      );
      _vec3.set(
        battleLookX + battleCameraOffset.x,
        battleLookY + battleCameraOffset.y,
        battleLookZ + battleCameraOffset.z,
      );
      if (this.battleShakeTrauma > 0) {
        const s = this.battleShakeTrauma * this.battleShakeTrauma * 0.45;
        _vec3.x += (Math.random() - 0.5) * s;
        _vec3.y += (Math.random() - 0.5) * s;
      }
      this.camera.position.lerp(_vec3, camDamp);
      _vec3b.set(battleLookX, battleLookY, battleLookZ);
      this.camera.lookAt(_vec3b);
      this.sunLight.position.copy(this.battleAnchor).addScaledVector(this.currentSunVec, 32);
      this.sunLight.target.position.copy(this.battleAnchor);
      return;
    }

    const netDamp = 1 - Math.exp(-10 * dt);
    for (const vis of this.wildVisuals.values()) {
      if (vis.entity.inBattleWith) continue;
      const previousX = vis.x;
      const previousZ = vis.z;
      if (Date.now() - this.lastWildPositionAt < 500) {
        const dx = vis.targetPos.x - vis.x;
        const dy = vis.targetPos.y - vis.y;
        const dz = vis.targetPos.z - vis.z;
        vis.x += dx * netDamp;
        vis.y += dy * netDamp;
        vis.z += dz * netDamp;
        const yawDelta = Math.atan2(
          Math.sin(vis.targetYaw - vis.yaw),
          Math.cos(vis.targetYaw - vis.yaw),
        );
        vis.yaw += yawDelta * netDamp;
      } else {
        const pose = getFallbackWildPose(
          vis.entity.id,
          vis.entity.x,
          vis.entity.z,
          Date.now() / 1000,
        );
        const dx = pose.x - vis.x;
        const dz = pose.z - vis.z;
        vis.x += dx * netDamp;
        vis.z += dz * netDamp;
        const groundY = this.getGroundSurfaceY(pose.x, pose.z);
        const targetY = vis.rig.airborne
          ? groundY + getFlightClearance(vis.rig.height) + pose.flightBob
          : groundY;
        vis.y += (targetY - vis.y) * netDamp;
        const yawDelta = Math.atan2(
          Math.sin(pose.yaw - vis.yaw),
          Math.cos(pose.yaw - vis.yaw),
        );
        vis.yaw += yawDelta * netDamp;
      }
      vis.rig.root.position.set(vis.x, vis.y, vis.z);
      vis.rig.root.rotation.y = vis.yaw;
      const moved = Math.hypot(vis.x - previousX, vis.z - previousZ);
      const moving = getMovementAnimationWeight(moved, dt);
      vis.rig.swimming = this.isPokemonInWater(vis.rig, vis.x, vis.y, vis.z);
      animateBedrockRig(vis.rig, this.elapsed, moving, 0, false, dt);
    }

    // Interpolate remote multiplayer players
    for (const vis of this.remoteVisuals.values()) {
      const dist = vis.rig.root.position.distanceTo(vis.targetPos);
      vis.rig.root.position.lerp(vis.targetPos, netDamp);
      vis.rig.root.rotation.y = vis.targetYaw;
      animateTrainerRig(vis.rig, this.elapsed, Math.min(1, dist * 2));
      if (vis.partnerRig) {
        const previousX = vis.partnerRig.root.position.x;
        const previousZ = vis.partnerRig.root.position.z;
        vis.partnerRig.root.position.lerp(vis.targetCompanionPos, netDamp);
        const moved = Math.hypot(
          vis.partnerRig.root.position.x - previousX,
          vis.partnerRig.root.position.z - previousZ,
        );
        const companionYawDelta = Math.atan2(
          Math.sin(vis.targetCompanionYaw - vis.partnerRig.root.rotation.y),
          Math.cos(vis.targetCompanionYaw - vis.partnerRig.root.rotation.y),
        );
        vis.partnerRig.root.rotation.y += companionYawDelta * netDamp;
        vis.partnerRig.swimming = this.isPokemonInWater(
          vis.partnerRig,
          vis.partnerRig.root.position.x,
          vis.partnerRig.root.position.y,
          vis.partnerRig.root.position.z,
        );
        animateBedrockRig(
          vis.partnerRig,
          this.elapsed,
          getMovementAnimationWeight(moved, dt),
          0,
          false,
          dt,
        );
      }
    }

    // Camera positioning (First-Person or Third-Person chase cam)
    const eyeY = this.playerPos.y + 1.55;
    if (this.thirdPerson) {
      const backDist = 4.2;
      const desiredX = this.playerPos.x + Math.sin(this.yaw) * Math.cos(this.pitch) * backDist;
      const desiredY = eyeY - Math.sin(this.pitch) * backDist + 0.65;
      const desiredZ = this.playerPos.z + Math.cos(this.yaw) * Math.cos(this.pitch) * backDist;
      // Pull in if solid block behind player
      let safeX = desiredX;
      let safeY = Math.max(this.playerPos.y + 0.6, desiredY);
      let safeZ = desiredZ;
      for (let t = 0.2; t <= 1; t += 0.2) {
        const cx = THREE.MathUtils.lerp(this.playerPos.x, desiredX, t);
        const cy = THREE.MathUtils.lerp(eyeY, safeY, t);
        const cz = THREE.MathUtils.lerp(this.playerPos.z, desiredZ, t);
        if (isSolidBlock(this.fastBlockAt(Math.floor(cx), Math.floor(cy), Math.floor(cz)))) {
          const prevT = Math.max(0.15, t - 0.2);
          safeX = THREE.MathUtils.lerp(this.playerPos.x, desiredX, prevT);
          safeY = THREE.MathUtils.lerp(eyeY, safeY, prevT);
          safeZ = THREE.MathUtils.lerp(this.playerPos.z, desiredZ, prevT);
          break;
        }
      }
      this.camera.position.set(safeX, safeY, safeZ);
      this.camera.lookAt(
        this.playerPos.x - Math.sin(this.yaw) * 4,
        eyeY + Math.sin(this.pitch) * 4,
        this.playerPos.z - Math.cos(this.yaw) * 4,
      );
    } else {
      this.camera.position.set(this.playerPos.x, eyeY, this.playerPos.z);
      this.camera.lookAt(
        this.playerPos.x - Math.sin(this.yaw) * Math.cos(this.pitch),
        eyeY + Math.sin(this.pitch),
        this.playerPos.z - Math.cos(this.yaw) * Math.cos(this.pitch),
      );
    }

    this.sunLight.position.copy(this.playerPos).addScaledVector(this.currentSunVec, 32);
    this.sunLight.target.position.copy(this.playerPos);
  }

  private applyDynamicEnvironment(dt: number, centerPos: THREE.Vector3) {
    if (this.gameState === 'playing' && this.envState.autoCycle) {
      const step = advanceEnvironmentState(this.envState, dt);
      this.envState = step.next;
      this.envSyncTimer -= dt;
      if (step.dayWrapped || step.seasonChanged || this.envSyncTimer <= 0) {
        this.envSyncTimer = 1.5;
        this.callbacks.onEnvironmentSync?.({ ...this.envState });
      }
    }

    if (this.envState.weather === 'storm' && this.gameState === 'playing') {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 7 + Math.random() * 10;
        this.lightningFlash = 1.0;
        soundEngine.playThunder();
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.4);

    const profile = computeAtmosphereProfile(
      this.envState.timeMinutes,
      this.envState.season,
      this.envState.weather,
    );

    this.currentSunVec.set(profile.sunDir[0], profile.sunDir[1], profile.sunDir[2]).normalize();
    this.sunLight.color.setRGB(profile.sunColor[0], profile.sunColor[1], profile.sunColor[2]);
    this.sunLight.intensity = profile.sunIntensity + this.lightningFlash * 2.2;

    this.hemiLight.color.setRGB(profile.hemiSky[0], profile.hemiSky[1], profile.hemiSky[2]);
    this.hemiLight.groundColor.setRGB(
      profile.hemiGround[0],
      profile.hemiGround[1],
      profile.hemiGround[2],
    );
    this.hemiLight.intensity = profile.hemiIntensity + this.lightningFlash * 0.45;

    this.rimFillLight.intensity = profile.rimIntensity;
    this.rimFillLight.position.set(
      -this.currentSunVec.x * 24,
      16,
      -this.currentSunVec.z * 24,
    );

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setRGB(
        profile.fogColor[0],
        profile.fogColor[1],
        profile.fogColor[2],
      );
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setRGB(profile.fogColor[0], profile.fogColor[1], profile.fogColor[2]);
      this.scene.fog.density = profile.fogDensity;
    }

    this.renderer.toneMappingExposure = profile.exposure;
    this.scene.environmentIntensity = profile.isNightKeyLight ? 0.06 : 1.0;

    if (this.opaqueMat.userData.uFoliageMix) {
      this.opaqueMat.userData.uFoliageMix.value = profile.foliageMix;
      this.opaqueMat.userData.uFoliageRemap.value.set(
        profile.foliageRemap[0],
        profile.foliageRemap[1],
        profile.foliageRemap[2],
      );
      this.opaqueMat.userData.uAutumnBlend.value = profile.autumnBlend;
      this.opaqueMat.userData.uSnowCover.value = profile.snowCover;
      this.opaqueMat.userData.uWetness.value = profile.wetness;
    }

    if (this.cutoutMat.userData.uTime) {
      this.cutoutMat.userData.uTime.value = this.elapsed;
      this.cutoutMat.userData.uWindStrength.value = profile.windStrength;
      this.cutoutMat.userData.uFoliageMix.value = profile.foliageMix;
      this.cutoutMat.userData.uFoliageRemap.value.set(
        profile.foliageRemap[0],
        profile.foliageRemap[1],
        profile.foliageRemap[2],
      );
      this.cutoutMat.userData.uAutumnBlend.value = profile.autumnBlend;
      this.cutoutMat.userData.uSnowCover.value = profile.snowCover;
    }

    if (this.waterMat.userData.uTime) {
      this.waterMat.userData.uTime.value = this.elapsed;
      this.waterMat.userData.uSunDir.value.copy(this.currentSunVec);
      this.waterMat.userData.uWindStrength.value = profile.windStrength;
      this.waterMat.userData.uOvercast.value = profile.overcast;
    }

    this.atmosphere.update(
      this.elapsed,
      dt,
      centerPos,
      profile,
      this.envState.season,
      this.envState.weather,
      this.lightningFlash,
      this.seed,
    );
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = Math.max(0, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      const dt = Math.min(rawDt, 0.05);
      updateSpeciesTextureAnimations(dt);
      const simStepDt = this.inBattle ? Math.min(rawDt, 0.18) : dt;
      this.elapsed += simStepDt;

      if (this.gameState === 'playing' && !this.inBattle) {
        this.updatePlayerPhysics(dt);
        this.updateRaycastTarget();
        this.updateProjectiles(dt);
        this.streamChunks();

        this.netSyncTimer -= dt;
        if (this.netSyncTimer <= 0) {
          this.netSyncTimer = 0.1;
          this.callbacks.onPlayerMoveNet(
            this.playerPos.x,
            this.playerPos.y,
            this.playerPos.z,
            this.yaw,
            {
              x: this.partnerPos.x,
              y: this.partnerPos.y,
              z: this.partnerPos.z,
              yaw: this.partnerRig?.root.rotation.y ?? 0,
            },
          );
        }

        this.hudSyncTimer -= dt;
        if (this.hudSyncTimer <= 0) {
          this.hudSyncTimer = 0.125;
          const biome = getBiomeAt(Math.floor(this.playerPos.x), Math.floor(this.playerPos.z), this.seed);
          const phase = getTimePhase(this.envState.timeMinutes);
          this.callbacks.onHudUpdate({
            x: Math.round(this.playerPos.x),
            y: Math.round(this.playerPos.y),
            z: Math.round(this.playerPos.z),
            biomeLabel: getBiomeLabelHu(biome),
            nearAltar: this.isNearAltar(),
            targetWild: this.findNearestWild(5.5),
            targetPlayer: this.findNearestRemotePlayer(5.5),
            thirdPerson: this.thirdPerson,
            pointerLocked: this.pointerLocked,
            clockLabel: formatClockMinutes(this.envState.timeMinutes),
            timePhase: phase,
            timePhaseLabel: TIME_PHASE_LABELS_HU[phase],
            season: this.envState.season,
            seasonLabel: SEASON_LABELS_HU[this.envState.season],
            weather: this.envState.weather,
            weatherLabel: WEATHER_LABELS_HU[this.envState.weather],
            dayCount: this.envState.dayCount,
            autoCycle: this.envState.autoCycle,
          });
        }
      }

      this.updateParticles(simStepDt);
      this.applyDynamicEnvironment(
        simStepDt,
        this.gameState === 'title' ? _vec3.set(0, 13, -4) : this.playerPos,
      );
      this.updateActorsAndCamera(simStepDt);

      if (this.composer && !this.isSoftwareGl) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.cleanupListeners();
    this.atmosphere?.dispose();
    this.taaPass?.dispose();
    this.fxaaPass?.dispose();
    this.bloomPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    for (const ch of this.chunks.values()) {
      this.disposeChunk(ch);
    }
    this.chunks.clear();
    for (const ch of this.cachedChunks.values()) {
      this.disposeChunk(ch);
    }
    this.cachedChunks.clear();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
