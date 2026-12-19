import {
  Color,
  HalfFloatType,
  InstancedMesh,
  LinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Group,
  type Material,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

type TexturedMaterial = Material & {
  alphaMap?: Texture | null;
  alphaTest?: number;
  map?: Texture | null;
  opacity?: number;
};

const VELOCITY_VERTEX_SHADER = `
  uniform mat4 currentViewProjection;
  uniform mat4 previousViewProjection;
  uniform mat4 previousModelMatrix;
  uniform float previousFrameValid;
  uniform float objectHistoryValid;
  varying vec2 vUv;
  varying vec2 vVelocity;
  varying float vHistoryValid;

  void main() {
    vec4 localPosition = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      localPosition = instanceMatrix * localPosition;
    #endif

    vec4 currentWorldPosition = modelMatrix * localPosition;
    vec4 currentClipPosition = currentViewProjection * currentWorldPosition;
    vec4 previousWorldPosition = previousModelMatrix * localPosition;
    vec4 previousClipPosition = previousViewProjection * previousWorldPosition;

    vUv = uv;
    vVelocity = (currentClipPosition.xy / currentClipPosition.w -
      previousClipPosition.xy / previousClipPosition.w) * 0.5;
    vHistoryValid = previousFrameValid * objectHistoryValid;
    gl_Position = currentClipPosition;
  }
`;

const VELOCITY_FRAGMENT_SHADER = `
  uniform sampler2D map;
  uniform sampler2D alphaMap;
  uniform mat3 mapTransform;
  uniform mat3 alphaMapTransform;
  uniform float hasMap;
  uniform float hasAlphaMap;
  uniform float alphaTest;
  uniform float opacity;
  varying vec2 vUv;
  varying vec2 vVelocity;
  varying float vHistoryValid;

  void main() {
    vec2 mapUv = (mapTransform * vec3(vUv, 1.0)).xy;
    float alpha = opacity;
    if (hasMap > 0.5) alpha *= texture2D(map, mapUv).a;
    if (hasAlphaMap > 0.5) {
      vec2 alphaUv = (alphaMapTransform * vec3(vUv, 1.0)).xy;
      alpha *= texture2D(alphaMap, alphaUv).g;
    }
    if (alpha < alphaTest) discard;
    gl_FragColor = vec4(vVelocity, vHistoryValid, 1.0);
  }
`;

const RESOLVE_FRAGMENT_SHADER = `
  uniform sampler2D currentFrame;
  uniform sampler2D historyFrame;
  uniform sampler2D motionVectors;
  uniform vec2 resolution;
  uniform float historyValid;
  varying vec2 vUv;

  void main() {
    vec4 current = texture2D(currentFrame, vUv);
    if (historyValid < 0.5) {
      gl_FragColor = current;
      return;
    }
    vec4 motion = texture2D(motionVectors, vUv);
    vec2 historyUv = vUv - motion.rg;
    float insideHistory =
      step(0.0, historyUv.x) * step(historyUv.x, 1.0) *
      step(0.0, historyUv.y) * step(historyUv.y, 1.0);

    vec3 neighborhoodMin = current.rgb;
    vec3 neighborhoodMax = current.rgb;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 sampleUv = vUv + vec2(float(x), float(y)) / resolution;
        vec3 sampleColor = texture2D(currentFrame, sampleUv).rgb;
        neighborhoodMin = min(neighborhoodMin, sampleColor);
        neighborhoodMax = max(neighborhoodMax, sampleColor);
      }
    }

    vec3 history = texture2D(historyFrame, historyUv).rgb;
    vec3 clampMargin = (neighborhoodMax - neighborhoodMin) * 0.05 + vec3(0.002);
    history = clamp(history, neighborhoodMin - clampMargin, neighborhoodMax + clampMargin);
    float weight = 0.9 * historyValid * motion.b * insideHistory;
    gl_FragColor = vec4(mix(current.rgb, history, weight), current.a);
  }
`;

const COPY_FRAGMENT_SHADER = `
  uniform sampler2D tDiffuse;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(tDiffuse, vUv);
  }
`;

function halton(index: number, base: number): number {
  let result = 0;
  let fraction = 1;
  while (index > 0) {
    fraction /= base;
    result += fraction * (index % base);
    index = Math.floor(index / base);
  }
  return result;
}

export function getTaaJitter(frameIndex: number): { x: number; y: number } {
  const sampleIndex = Math.max(0, Math.floor(frameIndex)) + 1;
  return {
    x: halton(sampleIndex, 2) - 0.5,
    y: halton(sampleIndex, 3) - 0.5,
  };
}

export class MotionAwareTAARenderPass extends Pass {
  private readonly scene: Scene;
  private readonly camera: Camera;
  private readonly currentTarget = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  private readonly motionTarget = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  private readonly historyTarget = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  private readonly velocityMaterial = new ShaderMaterial({
    uniforms: {
      currentViewProjection: { value: new Matrix4() },
      previousViewProjection: { value: new Matrix4() },
      previousModelMatrix: { value: new Matrix4() },
      previousFrameValid: { value: 0 },
      objectHistoryValid: { value: 0 },
      map: { value: null },
      alphaMap: { value: null },
      mapTransform: { value: new Matrix3() },
      alphaMapTransform: { value: new Matrix3() },
      hasMap: { value: 0 },
      hasAlphaMap: { value: 0 },
      alphaTest: { value: 0 },
      opacity: { value: 1 },
    },
    vertexShader: VELOCITY_VERTEX_SHADER,
    fragmentShader: VELOCITY_FRAGMENT_SHADER,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
  });
  private readonly resolveMaterial = new ShaderMaterial({
    uniforms: {
      currentFrame: { value: null },
      historyFrame: { value: null },
      motionVectors: { value: null },
      resolution: { value: new Vector2(1, 1) },
      historyValid: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: RESOLVE_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly copyMaterial = new ShaderMaterial({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: COPY_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly resolveQuad = new FullScreenQuad(this.resolveMaterial);
  private readonly copyQuad = new FullScreenQuad(this.copyMaterial);
  private readonly previousModels = new WeakMap<object, Matrix4>();
  private readonly hookedMeshes = new WeakSet<object>();
  private readonly motionHooks = new Map<
    Mesh,
    { original: Mesh['onBeforeRender']; wrapped: Mesh['onBeforeRender'] }
  >();
  private readonly currentViewProjection = new Matrix4();
  private readonly previousViewProjection = new Matrix4();
  private historyValid = false;
  private frameIndex = 0;
  private width = 1;
  private height = 1;

  constructor(scene: Scene, camera: Camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = true;
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.currentTarget.setSize(this.width, this.height);
    this.motionTarget.setSize(this.width, this.height);
    this.historyTarget.setSize(this.width, this.height);
    this.resolveMaterial.uniforms.resolution.value.set(this.width, this.height);
    this.historyValid = false;
    this.frameIndex = 0;
  }

  render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    _readBuffer: WebGLRenderTarget,
    _deltaTime: number,
    _maskActive: boolean,
  ): void {
    const originalProjection = this.camera.projectionMatrix.clone();
    const originalProjectionInverse = this.camera.projectionMatrixInverse.clone();
    const originalOverrideMaterial = this.scene.overrideMaterial;
    const originalBackground = this.scene.background;
    const originalTarget = renderer.getRenderTarget();
    const originalAutoClear = renderer.autoClear;
    const originalClearColor = renderer.getClearColor(new Color());
    const originalClearAlpha = renderer.getClearAlpha();

    try {
      this.installMotionHooks();
      const jitter = getTaaJitter(this.frameIndex);
      this.camera.projectionMatrix.elements[8] += (jitter.x * 2) / this.width;
      this.camera.projectionMatrix.elements[9] += (jitter.y * 2) / this.height;
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
      this.scene.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);
      this.currentViewProjection.multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse,
      );

      renderer.autoClear = true;
      renderer.setRenderTarget(this.currentTarget);
      renderer.render(this.scene, this.camera);

      this.velocityMaterial.uniforms.currentViewProjection.value.copy(
        this.currentViewProjection,
      );
      this.velocityMaterial.uniforms.previousViewProjection.value.copy(
        this.previousViewProjection,
      );
      this.velocityMaterial.uniforms.previousFrameValid.value = this.historyValid ? 1 : 0;
      this.scene.overrideMaterial = this.velocityMaterial;
      this.scene.background = null;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.motionTarget);
      renderer.clear();
      renderer.render(this.scene, this.camera);

      this.resolveMaterial.uniforms.currentFrame.value = this.currentTarget.texture;
      this.resolveMaterial.uniforms.historyFrame.value = this.historyTarget.texture;
      this.resolveMaterial.uniforms.motionVectors.value = this.motionTarget.texture;
      this.resolveMaterial.uniforms.historyValid.value = this.historyValid ? 1 : 0;
      renderer.setRenderTarget(writeBuffer);
      renderer.clear();
      this.resolveQuad.render(renderer);

      this.copyMaterial.uniforms.tDiffuse.value = writeBuffer.texture;
      renderer.setRenderTarget(this.historyTarget);
      renderer.clear();
      this.copyQuad.render(renderer);

      this.recordFrameHistory();
      this.historyValid = true;
      this.frameIndex += 1;
    } finally {
      this.scene.overrideMaterial = originalOverrideMaterial;
      this.scene.background = originalBackground;
      this.camera.projectionMatrix.copy(originalProjection);
      this.camera.projectionMatrixInverse.copy(originalProjectionInverse);
      renderer.setRenderTarget(originalTarget);
      renderer.setClearColor(originalClearColor, originalClearAlpha);
      renderer.autoClear = originalAutoClear;
    }
  }

  dispose(): void {
    this.currentTarget.dispose();
    this.motionTarget.dispose();
    this.historyTarget.dispose();
    this.velocityMaterial.dispose();
    this.resolveMaterial.dispose();
    this.copyMaterial.dispose();
    this.resolveQuad.dispose();
    this.copyQuad.dispose();
    for (const [mesh, hooks] of this.motionHooks) {
      if (mesh.onBeforeRender === hooks.wrapped) mesh.onBeforeRender = hooks.original;
    }
    this.motionHooks.clear();
  }

  private installMotionHooks(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh) || this.hookedMeshes.has(object)) return;
      const mesh = object;
      const originalOnBeforeRender = mesh.onBeforeRender;
      const wrappedOnBeforeRender: Mesh['onBeforeRender'] = (
        renderer,
        scene,
        camera,
        geometry,
        _material,
        group,
      ) => {
        originalOnBeforeRender.call(mesh, renderer, scene, camera, geometry, _material, group);
        this.updateMotionMaterial(mesh, group);
      };
      mesh.onBeforeRender = wrappedOnBeforeRender;
      this.motionHooks.set(mesh, {
        original: originalOnBeforeRender,
        wrapped: wrappedOnBeforeRender,
      });
      this.hookedMeshes.add(mesh);
    });
  }

  private updateMotionMaterial(mesh: Mesh, group: Group): void {
    const materialIndex =
      group &&
      'materialIndex' in group &&
      typeof group.materialIndex === 'number'
        ? group.materialIndex
        : 0;
    const meshMaterial = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const sourceMaterial = meshMaterial[materialIndex] ?? meshMaterial[0];
    if (!sourceMaterial) return;

    const texturedMaterial = sourceMaterial as TexturedMaterial;
    const previousModelMatrix = this.previousModels.get(mesh);
    const isInstanced = mesh instanceof InstancedMesh;
    this.velocityMaterial.uniforms.previousModelMatrix.value.copy(
      previousModelMatrix ?? mesh.matrixWorld,
    );
    this.velocityMaterial.uniforms.objectHistoryValid.value =
      previousModelMatrix && !isInstanced && !sourceMaterial.transparent ? 1 : 0;

    const map = texturedMaterial.map ?? null;
    const alphaMap = texturedMaterial.alphaMap ?? null;
    if (map?.matrixAutoUpdate) map.updateMatrix();
    if (alphaMap?.matrixAutoUpdate) alphaMap.updateMatrix();
    this.velocityMaterial.uniforms.map.value = map;
    this.velocityMaterial.uniforms.alphaMap.value = alphaMap;
    const mapTransform = this.velocityMaterial.uniforms.mapTransform.value as Matrix3;
    const alphaMapTransform = this.velocityMaterial.uniforms.alphaMapTransform.value as Matrix3;
    if (map) mapTransform.copy(map.matrix);
    else mapTransform.identity();
    if (alphaMap) alphaMapTransform.copy(alphaMap.matrix);
    else alphaMapTransform.identity();
    this.velocityMaterial.uniforms.hasMap.value = map ? 1 : 0;
    this.velocityMaterial.uniforms.hasAlphaMap.value = alphaMap ? 1 : 0;
    this.velocityMaterial.uniforms.alphaTest.value = texturedMaterial.alphaTest ?? 0;
    this.velocityMaterial.uniforms.opacity.value = texturedMaterial.opacity ?? 1;
    this.velocityMaterial.side = sourceMaterial.side;
    this.velocityMaterial.depthTest = sourceMaterial.depthTest;
    this.velocityMaterial.depthWrite = sourceMaterial.depthWrite;
  }

  private recordFrameHistory(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const previousMatrix = this.previousModels.get(object);
      if (previousMatrix) {
        previousMatrix.copy(object.matrixWorld);
      } else {
        this.previousModels.set(object, object.matrixWorld.clone());
      }
    });
    this.previousViewProjection.copy(this.currentViewProjection);
  }
}
