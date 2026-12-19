import * as THREE from 'three';
import type { SeasonId, WeatherId } from '../game/types';
import type { AtmosphereProfile } from '../world/environment';
import { getAmbientEffectPoints } from '../world/ambientEffects';
import { WORLD_SEED } from '../world/terrain';

export interface WorldAtmosphereRig {
  skyMesh: THREE.Mesh;
  cloudGroup: THREE.Group;
  cloudMat: THREE.MeshStandardMaterial;
  cloudItems: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; speed: number }>;
  altarRig: THREE.Group;
  altarCrystal: THREE.Mesh;
  altarRing: THREE.Mesh;
  altarLight: THREE.PointLight;
  firefliesMesh: THREE.InstancedMesh;
  fallingLeavesMesh: THREE.InstancedMesh;
  beachDustMesh: THREE.InstancedMesh;
  biomeParticlesMesh: THREE.InstancedMesh;
  rainMesh: THREE.InstancedMesh;
  seasonalFlakeMesh: THREE.InstancedMesh;
  update: (
    elapsed: number,
    dt: number,
    centerPos: THREE.Vector3,
    profile?: AtmosphereProfile,
    season?: SeasonId,
    weather?: WeatherId,
    lightningFlash?: number,
    seed?: number,
  ) => void;
  dispose: () => void;
}

export function createSkyDome(sunDir: THREE.Vector3): THREE.Mesh {
  const geo = new THREE.SphereGeometry(118, 28, 18);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uMoonDir: { value: sunDir.clone().negate().normalize() },
      uZenithColor: { value: new THREE.Color(0x1a4fb8) },
      uMidSkyColor: { value: new THREE.Color(0x4da4f2) },
      uHorizonColor: { value: new THREE.Color(0xbce2ff) },
      uSunGlowColor: { value: new THREE.Color(0xfff1c4) },
      uStarOpacity: { value: 0 },
      uMoonOpacity: { value: 0 },
      uOvercast: { value: 0 },
      uLightningFlash: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;
      uniform float uStarOpacity;
      uniform float uMoonOpacity;
      uniform float uOvercast;
      uniform float uLightningFlash;
      varying vec3 vWorldDir;

      float starHash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.2, 1.0);
        float horizonBlend = smoothstep(-0.08, 0.24, h);
        float zenithBlend = smoothstep(0.18, 0.85, h);
        vec3 sky = mix(uHorizonColor, uMidSkyColor, horizonBlend);
        sky = mix(sky, uZenithColor, zenithBlend);

        float sunVis = clamp(1.0 - uMoonOpacity * 1.15, 0.0, 1.0) * (1.0 - uOvercast * 0.78);
        float sunAmt = max(0.0, dot(dir, normalize(uSunDir)));
        float hazeGlow = pow(sunAmt, 6.0) * 0.34 * (1.0 - zenithBlend * 0.6);
        float corona = pow(sunAmt, 64.0) * 0.45;
        float disc = smoothstep(0.9965, 0.9988, sunAmt) * 0.85;
        sky += uSunGlowColor * (hazeGlow + corona + disc) * sunVis;

        if (uStarOpacity > 0.01 && dir.y > 0.03) {
          vec3 grid = floor(dir * 115.0);
          float hVal = starHash(grid);
          if (hVal > 0.9915) {
            float twinkle = 0.6 + 0.4 * sin(uTime * 2.2 + hVal * 420.0);
            float horizonFade = smoothstep(0.04, 0.32, dir.y);
            sky += vec3(0.88, 0.94, 1.0) * uStarOpacity * twinkle * horizonFade * 1.15;
          }
        }

        if (uMoonOpacity > 0.01) {
          float moonAmt = max(0.0, dot(dir, normalize(uMoonDir)));
          float moonHalo = pow(moonAmt, 36.0) * 0.34;
          float moonDisc = smoothstep(0.9955, 0.9978, moonAmt) * 0.98;
          sky += vec3(0.86, 0.92, 1.0) * (moonHalo + moonDisc) * uMoonOpacity;
        }

        sky += vec3(0.76, 0.86, 1.0) * uLightningFlash * 0.68;
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

export function createWorldAtmosphere(sunDir: THREE.Vector3): WorldAtmosphereRig {
  const skyMesh = createSkyDome(sunDir);

  // Stylized drifting layered clouds
  const cloudGroup = new THREE.Group();
  const cloudItems: WorldAtmosphereRig['cloudItems'] = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xf8fbff,
    emissive: 0xdbeafe,
    emissiveIntensity: 0.22,
    roughness: 0.95,
    metalness: 0,
    transparent: true,
    opacity: 0.9,
  });

  const clusterOffsets = [
    [-38, 45, -36, 12, 2.2, 8],
    [18, 47, -42, 14, 2.4, 9],
    [-22, 44, 16, 10, 2.0, 7],
    [34, 46, 20, 15, 2.5, 10],
    [-52, 48, -4, 11, 2.1, 8],
    [6, 49, -6, 13, 2.2, 7],
    [48, 45, -24, 10, 2.0, 9],
    [-12, 46, 44, 13, 2.2, 8],
  ];

  for (let i = 0; i < clusterOffsets.length; i++) {
    const [cx, cy, cz, sx, sy, sz] = clusterOffsets[i];
    const puff = new THREE.Group();
    const main = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), cloudMat);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.65, sy * 0.72, sz * 1.25), cloudMat);
    wing.position.set(sx * 0.2, sy * 0.28, sz * 0.15);
    puff.add(main, wing);
    puff.position.set(cx, cy, cz);
    cloudGroup.add(puff);
    cloudItems.push({
      mesh: main,
      baseX: cx,
      baseZ: cz,
      speed: 0.45 + (i % 3) * 0.18,
    });
  }

  // Healing Altar floating radiant crystal & cyan fill light (at world spawn altar 0.5, 13, -7.5)
  const altarRig = new THREE.Group();
  altarRig.position.set(0.5, 14.35, -7.5);
  const altarCrystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.28, 0),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.4,
      roughness: 0.15,
      metalness: 0.35,
    }),
  );
  altarCrystal.castShadow = true;
  const altarRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.032, 8, 24),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.8,
    }),
  );
  altarRing.castShadow = true;
  altarRing.rotation.x = Math.PI * 0.38;
  const altarLight = new THREE.PointLight(0x38bdf8, 1.8, 9.5, 1.8);
  altarLight.position.set(0, 0.15, 0);
  altarRig.add(altarCrystal, altarRing, altarLight);

  const fireflyCount = 96;
  const fireflyMat = new THREE.MeshBasicMaterial({
    color: 0xd9f99d,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const firefliesMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.065, 0),
    fireflyMat,
    fireflyCount,
  );
  firefliesMesh.frustumCulled = false;

  const fallingLeafCount = 256;
  const fallingLeafMat = new THREE.MeshBasicMaterial({
    color: 0xc65d0a,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const fallingLeavesMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.13, 0.025, 0.075),
    fallingLeafMat,
    fallingLeafCount,
  );
  fallingLeavesMesh.frustumCulled = false;

  const beachDustCount = 192;
  const beachDustMat = new THREE.MeshBasicMaterial({
    color: 0xd7bd88,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const beachDustMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.18, 6, 4),
    beachDustMat,
    beachDustCount,
  );
  beachDustMesh.frustumCulled = false;

  const biomeParticleCount = 384;
  const biomeParticleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    toneMapped: false,
  });
  const biomeParticlesMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.055, 0),
    biomeParticleMat,
    biomeParticleCount,
  );
  biomeParticlesMesh.frustumCulled = false;

  // Rain streaks InstancedMesh
  const rainCount = 220;
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xa5d8ff,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const rainMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.036, 0.85, 0.036),
    rainMat,
    rainCount,
  );
  rainMesh.frustumCulled = false;
  rainMesh.visible = false;
  const rainOffsets: Array<{ ox: number; oy: number; oz: number; speed: number }> = [];
  for (let i = 0; i < rainCount; i++) {
    rainOffsets.push({
      ox: ((i * 73) % 300) / 10 - 15,
      oy: ((i * 41) % 180) / 10,
      oz: ((i * 97) % 300) / 10 - 15,
      speed: 19 + (i % 6) * 2.1,
    });
  }

  // Snowfall
  const flakeCount = 140;
  const flakeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const seasonalFlakeMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.11, 0.04, 0.11),
    flakeMat,
    flakeCount,
  );
  seasonalFlakeMesh.frustumCulled = false;
  seasonalFlakeMesh.visible = false;
  const flakeOffsets: Array<{
    ox: number;
    oy: number;
    oz: number;
    phase: number;
    speed: number;
  }> = [];
  const initColor = new THREE.Color(0xffffff);
  for (let i = 0; i < flakeCount; i++) {
    flakeOffsets.push({
      ox: ((i * 61) % 280) / 10 - 14,
      oy: ((i * 31) % 160) / 10,
      oz: ((i * 89) % 280) / 10 - 14,
      phase: i * 0.67,
      speed: 2.2 + (i % 5) * 0.45,
    });
    seasonalFlakeMesh.setColorAt(i, initColor);
  }
  if (seasonalFlakeMesh.instanceColor) {
    seasonalFlakeMesh.instanceColor.needsUpdate = true;
  }

  const dummy = new THREE.Object3D();
  const snowColor = new THREE.Color(0xf1f5f9);
  const hiddenMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(0, -200, 0),
    new THREE.Quaternion(),
    new THREE.Vector3(0.001, 0.001, 0.001),
  );
  for (const mesh of [firefliesMesh, fallingLeavesMesh, beachDustMesh, biomeParticlesMesh]) {
    for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, hiddenMatrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
  let lastFlakeSeason: 'snow' | null = null;
  let lastBiomeParticlePoints: ReturnType<typeof getAmbientEffectPoints>['biomeParticles'] | null = null;

  const update = (
    elapsed: number,
    dt: number,
    centerPos: THREE.Vector3,
    profile?: AtmosphereProfile,
    season: SeasonId = 'spring',
    weather: WeatherId = 'clear',
    lightningFlash = 0,
    seed = WORLD_SEED,
  ) => {
    skyMesh.position.copy(centerPos);
    const skyUniforms = (skyMesh.material as THREE.ShaderMaterial).uniforms;
    skyUniforms.uTime.value = elapsed;
    skyUniforms.uLightningFlash.value = lightningFlash;

    if (profile) {
      skyUniforms.uSunDir.value.set(profile.sunDir[0], profile.sunDir[1], profile.sunDir[2]).normalize();
      skyUniforms.uMoonDir.value.set(profile.moonDir[0], profile.moonDir[1], profile.moonDir[2]).normalize();
      skyUniforms.uZenithColor.value.setRGB(profile.zenithColor[0], profile.zenithColor[1], profile.zenithColor[2]);
      skyUniforms.uMidSkyColor.value.setRGB(profile.midSkyColor[0], profile.midSkyColor[1], profile.midSkyColor[2]);
      skyUniforms.uHorizonColor.value.setRGB(profile.horizonColor[0], profile.horizonColor[1], profile.horizonColor[2]);
      skyUniforms.uSunGlowColor.value.setRGB(profile.sunGlowColor[0], profile.sunGlowColor[1], profile.sunGlowColor[2]);
      skyUniforms.uStarOpacity.value = profile.starOpacity;
      skyUniforms.uMoonOpacity.value = profile.moonOpacity;
      skyUniforms.uOvercast.value = profile.overcast;

      cloudMat.color.setRGB(profile.cloudTint[0], profile.cloudTint[1], profile.cloudTint[2]);
      cloudMat.emissive.setRGB(
        profile.cloudTint[0] * 0.55,
        profile.cloudTint[1] * 0.55,
        profile.cloudTint[2] * 0.62,
      );
      cloudMat.opacity = Math.min(0.98, 0.85 + profile.overcast * 0.13);
    }

    const cloudSpeedScale = profile ? profile.windStrength : 1;
    for (let i = 0; i < cloudItems.length; i++) {
      const c = cloudItems[i];
      const puff = c.mesh.parent;
      if (!puff) continue;
      const wrappedX = (((c.baseX + elapsed * c.speed * cloudSpeedScale + 65) % 130) + 130) % 130 - 65;
      puff.position.x = centerPos.x + wrappedX;
      puff.position.z = centerPos.z + c.baseZ;
    }

    altarCrystal.rotation.y = elapsed * 1.4;
    altarCrystal.position.y = Math.sin(elapsed * 2.2) * 0.14;
    altarRing.rotation.z = elapsed * 0.9;
    altarRing.rotation.y = -elapsed * 0.55;
    altarLight.intensity = (profile?.isNightKeyLight ? 2.4 : 1.6) + Math.sin(elapsed * 2.6) * 0.35;

    const ambientPoints = getAmbientEffectPoints(centerPos.x, centerPos.z, season, seed);
    const isAmbientWeather = weather !== 'rain' && weather !== 'storm';
    const fireflyAmt = profile?.fireflyFactor ?? 0;
    const activeFireflies = isAmbientWeather && fireflyAmt > 0.08
      ? ambientPoints.fireflies.slice(0, fireflyCount)
      : [];
    firefliesMesh.visible = activeFireflies.length > 0;
    fireflyMat.opacity = 0.55 + fireflyAmt * 0.38;
    for (let i = 0; i < fireflyCount; i++) {
      const point = activeFireflies[i];
      if (!point) {
        firefliesMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      const pulse = 0.65 + (Math.sin(elapsed * 2.8 + point.phase) + 1) * 0.24;
      dummy.position.set(
        point.x + Math.sin(elapsed * 0.45 + point.phase) * 0.07,
        point.y + Math.sin(elapsed * 1.2 + point.phase) * 0.12,
        point.z + Math.cos(elapsed * 0.45 + point.phase) * 0.07,
      );
      dummy.scale.setScalar(point.scale * pulse * (0.65 + fireflyAmt * 0.45));
      dummy.rotation.set(0, elapsed + point.phase, 0);
      dummy.updateMatrix();
      firefliesMesh.setMatrixAt(i, dummy.matrix);
    }
    firefliesMesh.instanceMatrix.needsUpdate = true;

    const activeLeaves = isAmbientWeather && season === 'autumn'
      ? ambientPoints.leaves.slice(0, fallingLeafCount)
      : [];
    fallingLeavesMesh.visible = activeLeaves.length > 0;
    for (let i = 0; i < fallingLeafCount; i++) {
      const point = activeLeaves[i];
      if (!point) {
        fallingLeavesMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      const fallDistance = Math.max(0.1, point.y - point.groundY - 0.15);
      const fall = (elapsed * point.speed + point.phase) % fallDistance;
      dummy.position.set(
        point.x + Math.sin(elapsed * 0.8 + point.phase) * 0.22,
        point.y - fall,
        point.z + Math.cos(elapsed * 0.65 + point.phase) * 0.22,
      );
      dummy.rotation.set(
        elapsed * 0.9 + point.phase,
        elapsed * 0.7 + point.phase,
        Math.sin(elapsed * 1.1 + point.phase) * 0.55,
      );
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fallingLeavesMesh.setMatrixAt(i, dummy.matrix);
    }
    fallingLeavesMesh.instanceMatrix.needsUpdate = true;

    const activeDust = isAmbientWeather
      ? ambientPoints.beachDust.slice(0, beachDustCount)
      : [];
    beachDustMesh.visible = activeDust.length > 0;
    for (let i = 0; i < beachDustCount; i++) {
      const point = activeDust[i];
      if (!point) {
        beachDustMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      const drift = elapsed * 0.22 + point.phase;
      const puff = 0.82 + (Math.sin(elapsed * 0.8 + point.phase) + 1) * 0.12;
      dummy.position.set(
        point.x + Math.sin(drift) * 0.18,
        point.y + Math.sin(drift * 1.5) * 0.07,
        point.z + Math.cos(drift) * 0.18,
      );
      dummy.scale.set(point.scale * puff * 1.65, point.scale * puff * 0.55, point.scale * puff * 1.25);
      dummy.rotation.set(0, drift, 0);
      dummy.updateMatrix();
      beachDustMesh.setMatrixAt(i, dummy.matrix);
    }
    beachDustMesh.instanceMatrix.needsUpdate = true;

    const activeBiomeParticles = isAmbientWeather
      ? ambientPoints.biomeParticles.slice(0, biomeParticleCount)
      : [];
    biomeParticlesMesh.visible = activeBiomeParticles.length > 0;
    if (lastBiomeParticlePoints !== ambientPoints.biomeParticles) {
      const color = new THREE.Color();
      for (let i = 0; i < biomeParticleCount; i++) {
        const point = ambientPoints.biomeParticles[i];
        biomeParticlesMesh.setColorAt(i, point ? color.setHex(point.color) : color.setHex(0xffffff));
      }
      if (biomeParticlesMesh.instanceColor) {
        biomeParticlesMesh.instanceColor.needsUpdate = true;
      }
      lastBiomeParticlePoints = ambientPoints.biomeParticles;
    }
    for (let i = 0; i < biomeParticleCount; i++) {
      const point = activeBiomeParticles[i];
      if (!point) {
        biomeParticlesMesh.setMatrixAt(i, hiddenMatrix);
        continue;
      }
      const phase = elapsed * point.speed + point.phase;
      let rise = Math.sin(phase * 1.3) * point.lift * 0.18;
      if (point.style === 'embers' || point.style === 'bubbles') {
        rise = (phase % 1) * (point.lift + 0.35);
      } else if (point.style === 'spirits' || point.style === 'void') {
        rise = Math.sin(phase) * point.lift * 0.55;
      }
      const driftScale = point.style === 'dust' || point.style === 'petals' ? 1.6 : 1;
      dummy.position.set(
        point.x + Math.sin(phase * 0.72) * point.drift * driftScale,
        point.y + rise,
        point.z + Math.cos(phase * 0.81) * point.drift * driftScale,
      );
      const pulse = point.style === 'sparks' || point.style === 'void'
        ? 0.72 + (Math.sin(phase * 2.4) + 1) * 0.2
        : 0.88 + Math.sin(phase * 1.2) * 0.12;
      dummy.scale.setScalar(point.scale * pulse);
      dummy.rotation.set(phase * 0.7, phase, phase * 0.4);
      dummy.updateMatrix();
      biomeParticlesMesh.setMatrixAt(i, dummy.matrix);
    }
    biomeParticlesMesh.instanceMatrix.needsUpdate = true;

    // Rain & storm streaks
    const isRaining = weather === 'rain' || weather === 'storm';
    rainMesh.visible = isRaining;
    if (isRaining) {
      const slant = weather === 'storm' ? 0.24 : 0.10;
      rainMat.opacity = weather === 'storm' ? 0.68 : 0.52;
      const activeRain = weather === 'storm' ? rainCount : 150;
      for (let i = 0; i < rainCount; i++) {
        if (i >= activeRain) {
          dummy.position.set(0, -200, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          rainMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const r = rainOffsets[i];
        r.oy -= r.speed * (weather === 'storm' ? 1.25 : 1.0) * dt;
        if (r.oy < -2.5) r.oy += 18.0;
        const windDrift = ((elapsed * (weather === 'storm' ? 4.5 : 1.8) + r.ox + 15) % 30) - 15;
        dummy.position.set(
          centerPos.x + windDrift,
          centerPos.y + r.oy,
          centerPos.z + r.oz,
        );
        dummy.rotation.set(0, 0, slant);
        dummy.scale.set(1, weather === 'storm' ? 1.3 : 1.0, 1);
        dummy.updateMatrix();
        rainMesh.setMatrixAt(i, dummy.matrix);
      }
      rainMesh.instanceMatrix.needsUpdate = true;
    }

    const flakeMode = weather === 'snow' ? 'snow' : null;

    seasonalFlakeMesh.visible = flakeMode !== null;
    if (flakeMode) {
      if (lastFlakeSeason !== flakeMode) {
        lastFlakeSeason = flakeMode;
        for (let i = 0; i < flakeCount; i++) {
          seasonalFlakeMesh.setColorAt(i, snowColor);
        }
        if (seasonalFlakeMesh.instanceColor) {
          seasonalFlakeMesh.instanceColor.needsUpdate = true;
        }
      }

      for (let i = 0; i < flakeCount; i++) {
        const f = flakeOffsets[i];
        f.oy -= f.speed * 1.15 * dt;
        if (f.oy < -1.5) f.oy += 16.0;
        const swayX = Math.sin(elapsed * 1.4 + f.phase) * 0.95;
        const swayZ = Math.cos(elapsed * 1.15 + f.phase) * 0.95;
        dummy.position.set(
          centerPos.x + f.ox + swayX,
          centerPos.y + f.oy,
          centerPos.z + f.oz + swayZ,
        );
        dummy.rotation.set(
          elapsed * 1.2 + f.phase,
          elapsed * 0.9 + f.phase,
          Math.sin(elapsed + f.phase) * 0.6,
        );
        dummy.scale.set(0.85, 2.2, 0.85);
        dummy.updateMatrix();
        seasonalFlakeMesh.setMatrixAt(i, dummy.matrix);
      }
      seasonalFlakeMesh.instanceMatrix.needsUpdate = true;
    }
  };

  const dispose = () => {
    skyMesh.geometry.dispose();
    (skyMesh.material as THREE.Material).dispose();
    cloudMat.dispose();
    cloudGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    altarCrystal.geometry.dispose();
    (altarCrystal.material as THREE.Material).dispose();
    altarRing.geometry.dispose();
    (altarRing.material as THREE.Material).dispose();
    firefliesMesh.geometry.dispose();
    fireflyMat.dispose();
    fallingLeavesMesh.geometry.dispose();
    fallingLeafMat.dispose();
    beachDustMesh.geometry.dispose();
    beachDustMat.dispose();
    biomeParticlesMesh.geometry.dispose();
    biomeParticleMat.dispose();
    rainMesh.geometry.dispose();
    rainMat.dispose();
    seasonalFlakeMesh.geometry.dispose();
    flakeMat.dispose();
  };

  return {
    skyMesh,
    cloudGroup,
    cloudMat,
    cloudItems,
    altarRig,
    altarCrystal,
    altarRing,
    altarLight,
    firefliesMesh,
    fallingLeavesMesh,
    beachDustMesh,
    biomeParticlesMesh,
    rainMesh,
    seasonalFlakeMesh,
    update,
    dispose,
  };
}

/**
 * Adds seasonal foliage tinting, winter snow caps, and rain wetness sheen to opaque terrain without rebuilding chunks.
 */
export function enhanceOpaqueTerrainMaterial(mat: THREE.MeshStandardMaterial) {
  mat.userData.uFoliageMix = { value: 0 };
  mat.userData.uFoliageRemap = { value: new THREE.Vector3(0.72, 1.0, 0.42) };
  mat.userData.uAutumnBlend = { value: 0 };
  mat.userData.uSnowCover = { value: 0 };
  mat.userData.uWetness = { value: 0 };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFoliageMix = mat.userData.uFoliageMix;
    shader.uniforms.uFoliageRemap = mat.userData.uFoliageRemap;
    shader.uniforms.uAutumnBlend = mat.userData.uAutumnBlend;
    shader.uniforms.uSnowCover = mat.userData.uSnowCover;
    shader.uniforms.uWetness = mat.userData.uWetness;

    shader.vertexShader =
      'varying vec3 vWorldPosTerrain;\nvarying vec3 vWorldNormTerrain;\n' +
      shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vWorldPosTerrain = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vWorldNormTerrain = normalize(mat3(modelMatrix) * normal);
      `,
    );

    shader.fragmentShader =
      `
      uniform float uFoliageMix;
      uniform vec3 uFoliageRemap;
      uniform float uAutumnBlend;
      uniform float uSnowCover;
      uniform float uWetness;
      varying vec3 vWorldPosTerrain;
      varying vec3 vWorldNormTerrain;
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      float isGreenVtx = step(1.22, vColor.g / max(0.01, vColor.r)) * step(1.32, vColor.g / max(0.01, vColor.b));
      float isGreenTex = step(1.20, diffuseColor.g / max(0.01, diffuseColor.r)) * step(1.28, diffuseColor.g / max(0.01, diffuseColor.b));
      float terrainFoliageMask = max(isGreenVtx, isGreenTex);
      if (uFoliageMix > 0.005 && terrainFoliageMask > 0.5) {
        float lumaT = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 seasonalCol = clamp(lumaT * uFoliageRemap, 0.0, 1.0);
        if (uAutumnBlend > 0.01) {
          float patchTone = 0.5 + 0.5 * sin(vWorldPosTerrain.x * 0.18 + vWorldPosTerrain.z * 0.21);
          vec3 dryGold = mix(seasonalCol, vec3(0.68, 0.52, 0.20) * (0.65 + lumaT * 0.65), patchTone * 0.45);
          seasonalCol = mix(seasonalCol, dryGold, uAutumnBlend);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, seasonalCol, uFoliageMix);
      }

      float topUp = smoothstep(0.58, 0.92, vWorldNormTerrain.y);
      float aboveWater = smoothstep(9.2, 10.2, vWorldPosTerrain.y);
      float snowNoise = 0.85 + 0.15 * sin(vWorldPosTerrain.x * 0.45) * cos(vWorldPosTerrain.z * 0.45);
      float terrainSnowAmt = clamp(uSnowCover * topUp * aboveWater * snowNoise, 0.0, 1.0);
      if (terrainSnowAmt > 0.01) {
        float lumaSnow = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 texturedSnow = vec3(0.80, 0.87, 0.96) * (0.78 + lumaSnow * 0.22);
        diffuseColor.rgb = mix(diffuseColor.rgb, texturedSnow, terrainSnowAmt * 0.90);
      }
      if (uWetness > 0.01) {
        diffuseColor.rgb *= 1.0 - 0.16 * uWetness * (1.0 - terrainSnowAmt * 0.75);
      }
      `,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      float rainTopWet = clamp(vWorldNormTerrain.y, 0.0, 1.0) * uWetness;
      roughnessFactor *= 1.0 - 0.56 * rainTopWet;
      `,
    );
  };
}

/**
 * Adds natural wind sway, seasonal foliage colors, and winter snow frosting to cutout foliage.
 */
export function enhanceFoliageMaterial(mat: THREE.MeshStandardMaterial) {
  mat.userData.uTime = { value: 0 };
  mat.userData.uWindStrength = { value: 1 };
  mat.userData.uFoliageMix = { value: 0 };
  mat.userData.uFoliageRemap = { value: new THREE.Vector3(0.72, 1.0, 0.42) };
  mat.userData.uAutumnBlend = { value: 0 };
  mat.userData.uSnowCover = { value: 0 };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = mat.userData.uTime;
    shader.uniforms.uWindStrength = mat.userData.uWindStrength;
    shader.uniforms.uFoliageMix = mat.userData.uFoliageMix;
    shader.uniforms.uFoliageRemap = mat.userData.uFoliageRemap;
    shader.uniforms.uAutumnBlend = mat.userData.uAutumnBlend;
    shader.uniforms.uSnowCover = mat.userData.uSnowCover;

    shader.vertexShader =
      `
      uniform float uTime;
      uniform float uWindStrength;
      varying vec3 vWorldPosFoliage;
      varying vec3 vWorldNormFoliage;
      ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float isPlant = step(0.15, abs(normal.x * normal.z));
      float tipFactor = smoothstep(0.08, 0.92, fract(position.y));
      float swayWave = sin(uTime * (1.8 + 0.4 * uWindStrength) + position.x * 0.65 + position.z * 0.55);
      float swayCross = cos(uTime * (1.35 + 0.3 * uWindStrength) + position.z * 0.8 - position.x * 0.35);
      transformed.x += (isPlant * tipFactor * 0.10 + (1.0 - isPlant) * 0.018) * swayWave * uWindStrength;
      transformed.z += (isPlant * tipFactor * 0.07 + (1.0 - isPlant) * 0.014) * swayCross * uWindStrength;
      vWorldPosFoliage = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vWorldNormFoliage = normalize(mat3(modelMatrix) * normal);
      `,
    );

    shader.fragmentShader =
      `
      uniform float uFoliageMix;
      uniform vec3 uFoliageRemap;
      uniform float uAutumnBlend;
      uniform float uSnowCover;
      varying vec3 vWorldPosFoliage;
      varying vec3 vWorldNormFoliage;
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      float isGreenLeaf = step(1.12, diffuseColor.g / max(0.01, diffuseColor.r)) * step(1.18, diffuseColor.g / max(0.01, diffuseColor.b));
      if (uFoliageMix > 0.005 && isGreenLeaf > 0.5) {
        float lumaF = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 leafCol = clamp(lumaF * uFoliageRemap, 0.0, 1.0);
        if (uAutumnBlend > 0.01) {
          float treeSeed = 0.5 + 0.5 * sin(floor(vWorldPosFoliage.x * 0.35) * 2.1 + floor(vWorldPosFoliage.z * 0.35) * 3.7);
          vec3 crimson = clamp(lumaF * vec3(1.85, 0.48, 0.22), 0.0, 1.0);
          vec3 gold = clamp(lumaF * vec3(2.15, 1.38, 0.25), 0.0, 1.0);
          vec3 autumnPalette = mix(gold, crimson, treeSeed);
          leafCol = mix(leafCol, autumnPalette, uAutumnBlend * 0.85);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, leafCol, uFoliageMix);
      }

      if (uSnowCover > 0.01) {
        float frostMask = smoothstep(0.35, 0.85, vWorldNormFoliage.y) * uSnowCover;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), frostMask * 0.84);
      }
      `,
    );
  };
}

/**
 * Adds stylized animated surface ripples + Fresnel sky sheen + sun glints to PBR water.
 */
export function enhanceWaterMaterial(mat: THREE.MeshStandardMaterial, sunDir: THREE.Vector3) {
  mat.userData.uTime = { value: 0 };
  mat.userData.uSunDir = { value: sunDir.clone().normalize() };
  mat.userData.uWindStrength = { value: 1 };
  mat.userData.uOvercast = { value: 0 };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = mat.userData.uTime;
    shader.uniforms.uSunDir = mat.userData.uSunDir;
    shader.uniforms.uWindStrength = mat.userData.uWindStrength;
    shader.uniforms.uOvercast = mat.userData.uOvercast;

    shader.vertexShader =
      'uniform float uTime;\nuniform float uWindStrength;\nvarying vec3 vWaterWorldPos;\n' +
      shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float wave1 = sin(position.x * 1.45 + uTime * 2.1) * cos(position.z * 1.25 + uTime * 1.6);
      float wave2 = sin((position.x + position.z) * 2.4 - uTime * 2.7);
      transformed.y += (wave1 * 0.032 + wave2 * 0.016) * uWindStrength * step(0.15, normal.y);
      vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `,
    );

    shader.fragmentShader =
      'uniform float uTime;\nuniform vec3 uSunDir;\nuniform float uOvercast;\nvarying vec3 vWaterWorldPos;\n' +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      vec3 viewDirW = normalize(cameraPosition - vWaterWorldPos);
      float fresnel = pow(1.0 - clamp(viewDirW.y, 0.0, 1.0), 3.0);
      float glintPattern = sin(vWaterWorldPos.x * 4.5 + uTime * 2.4) * sin(vWaterWorldPos.z * 4.8 - uTime * 2.1);
      float glintIntensity = max(0.15, clamp(uSunDir.y * 1.6, 0.0, 1.0)) * (1.0 - uOvercast * 0.7);
      float sunSparkle = smoothstep(0.82, 0.99, glintPattern) * 0.42 * glintIntensity;
      vec3 skySheen = mix(vec3(0.45, 0.78, 0.98), vec3(0.28, 0.36, 0.48), uOvercast);
      totalEmissiveRadiance += skySheen * (fresnel * 0.34) + vec3(1.0, 0.96, 0.84) * sunSparkle;
      `,
    );
  };
}
