import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { animateBedrockRig, buildBedrockModel } from './bedrockModel';

test('Bedrock cube UVs preserve fractional model dimensions', () => {
  const texture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:model', texture_width: 16, texture_height: 16 },
        bones: [{
          name: 'body',
          cubes: [{ origin: [0, 0, 0], size: [2.5, 2.5, 1.5], uv: [0, 0] }],
        }],
      }],
    },
    texture,
  );
  let geometry: THREE.BufferGeometry | undefined;
  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) geometry = object.geometry;
  });

  assert.ok(geometry);
  const uv = geometry.getAttribute('uv');
  assert.ok(Math.abs((uv.getX(1) - uv.getX(0)) - 2.5 / 16) < 1e-6);
  geometry.dispose();
  rig.material.dispose();
  texture.dispose();
});

test('transparent Pokemon textures use alpha blending and low emissive cutoff', () => {
  const texture = new THREE.Texture();
  const emissiveTexture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.12.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:gengar', texture_width: 128, texture_height: 128 },
        bones: [{
          name: 'eyes',
          cubes: [
            { origin: [-9, 18.5, -9], size: [7, 7, 1], uv: [103, 86] },
            { origin: [-5, 20.5, -9], size: [1, 2, 0], uv: [112, 100] },
          ],
        }],
      }],
    },
    texture,
    1,
    undefined,
    undefined,
    'gengar',
    [{ name: 'emissive', texture: emissiveTexture, emissive: true }],
  );

  assert.equal(rig.material.transparent, true);
  assert.equal(rig.material.alphaTest, 0.05);
  rig.root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (object.material === rig.material) return;
    assert.ok(Array.isArray(object.material) === false);
    const material = object.material as THREE.MeshStandardMaterial;
    assert.equal(material.transparent, true);
    assert.equal(material.alphaTest, 0.01);
    assert.equal(material.toneMapped, false);
  });

  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  rig.material.dispose();
  texture.dispose();
  emissiveTexture.dispose();
});

test('negative Bedrock cube sizes keep UVs in bounds and faces outward', () => {
  const texture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:model', texture_width: 64, texture_height: 64 },
        bones: [{
          name: 'head',
          cubes: [
            { origin: [3, 13.5, 3], size: [-6, -5, -6], inflate: -0.2, uv: [24, 52] },
            { origin: [1.5, 11.6, -3.25], size: [-3, -3, -3], inflate: -0.2, uv: [58, 3] },
          ],
        }],
      }],
    },
    texture,
  );
  const geometries: THREE.BufferGeometry[] = [];
  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) geometries.push(object.geometry);
  });

  assert.equal(geometries.length, 2);
  geometries[0].computeBoundingBox();
  assert.ok(Math.abs(geometries[0].boundingBox!.min.x + 2.8 / 16) < 1e-6);
  assert.ok(Math.abs(geometries[0].boundingBox!.max.x - 2.8 / 16) < 1e-6);

  for (const geometry of geometries) {
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1);
      assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1);
    }
    for (let face = 0; face < 6; face++) {
      const start = face * 4;
      const a = new THREE.Vector3().fromBufferAttribute(position, start);
      const b = new THREE.Vector3().fromBufferAttribute(position, start + 1);
      const c = new THREE.Vector3().fromBufferAttribute(position, start + 2);
      const faceNormal = new THREE.Vector3()
        .subVectors(b, a)
        .cross(new THREE.Vector3().subVectors(c, a));
      const expectedNormal = new THREE.Vector3().fromBufferAttribute(normal, start);
      assert.ok(faceNormal.dot(expectedNormal) > 0);
    }
  }

  for (const geometry of geometries) geometry.dispose();
  rig.material.dispose();
  texture.dispose();
});

test('procedural quadruped gait selects limb roots rather than leg groups or segments', () => {
  const cases = [
    {
      names: [
        'front_legs',
        'back_legs',
        'front_leg_left',
        'front_leg_right',
        'backleg_left',
        'backleg_right',
      ],
      expected: ['front_leg_left', 'front_leg_right', 'backleg_left', 'backleg_right'],
    },
    {
      names: [
        'legs',
        'legs_front',
        'legs_back',
        'leg_front_left',
        'leg_front_left2',
        'leg_front_right',
        'leg_front_right2',
        'leg_back_left',
        'leg_back_left2',
        'leg_back_right',
        'leg_back_right2',
      ],
      expected: ['leg_front_left', 'leg_front_right', 'leg_back_left', 'leg_back_right'],
    },
    {
      names: [
        'legs_front',
        'legs_back',
        'leg_front_left',
        'leg_front_left2',
        'leg_front_right',
        'leg_front_right2',
        'leg_back_left',
        'leg_back_left2',
        'leg_back_left3',
        'leg_back_right',
        'leg_back_right2',
        'leg_back_right3',
      ],
      expected: ['leg_front_left', 'leg_front_right', 'leg_back_left', 'leg_back_right'],
    },
    {
      names: [
        'leg_front_left1',
        'leg_front_left2',
        'leg_front_left3',
        'leg_front_right1',
        'leg_front_right2',
        'leg_front_right3',
        'leg_back_left1',
        'leg_back_left2',
        'leg_back_left3',
        'leg_back_right1',
        'leg_back_right2',
        'leg_back_right3',
      ],
      expected: ['leg_front_left1', 'leg_front_right1', 'leg_back_left1', 'leg_back_right1'],
    },
  ];

  for (const { names, expected } of cases) {
    const texture = new THREE.Texture();
    const rig = buildBedrockModel(
      {
        format_version: '1.8.0',
        'minecraft:geometry': [{
          description: { identifier: 'test:quadruped', texture_width: 16, texture_height: 16 },
          bones: [
            {
              name: 'body',
              cubes: [{ origin: [0, 0, 0], size: [1, 1, 1], uv: [0, 0] }],
            },
            ...names.map((name) => ({ name, parent: 'body' })),
          ],
        }],
      },
      texture,
    );

    assert.deepEqual(rig.legs.map((leg) => leg.name), expected);
    rig.root.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    rig.material.dispose();
    texture.dispose();
  }
});

test('procedural gait animates Persian-style numbered leg roots', () => {
  const texture = new THREE.Texture();
  const legNames = [
    'leg_front_left1',
    'leg_front_left2',
    'leg_front_left3',
    'leg_front_right1',
    'leg_front_right2',
    'leg_front_right3',
    'leg_back_left1',
    'leg_back_left2',
    'leg_back_left3',
    'leg_back_right1',
    'leg_back_right2',
    'leg_back_right3',
  ];
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:persian', texture_width: 16, texture_height: 16 },
        bones: [
          { name: 'body', cubes: [{ origin: [0, 0, 0], size: [1, 1, 1], uv: [0, 0] }] },
          ...legNames.map((name) => ({ name, parent: 'body' })),
        ],
      }],
    },
    texture,
  );

  animateBedrockRig(rig, 0.25, 1, 0, false, 0.1);
  assert.ok(rig.legs.some((leg) => Math.abs(leg.rotation.x) > 0.01));

  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  rig.material.dispose();
  texture.dispose();
});

test('swimming rigs blend into their water swim clip', () => {
  const texture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:swimmer', texture_width: 16, texture_height: 16 },
        bones: [
          { name: 'body', cubes: [{ origin: [0, 0, 0], size: [1, 1, 1], uv: [0, 0] }] },
          { name: 'tail', parent: 'body' },
        ],
      }],
    },
    texture,
    1,
    undefined,
    {
      animations: {
        'animation.test.ground_idle': {
          loop: true,
          bones: { body: { rotation: [0, 0, 0] }, tail: { rotation: [0, 0, 0] } },
        },
        'animation.test.water_idle': {
          loop: true,
          bones: { body: { rotation: [0, 0, 0] }, tail: { rotation: [0, 0, 0] } },
        },
        'animation.test.water_swim': {
          loop: true,
          bones: { tail: { rotation: [0, 90, 0] } },
        },
      },
    },
  );
  rig.swimming = true;

  animateBedrockRig(rig, 0.25, 1, 0, false, 0.1);
  assert.ok((rig.bones.get('tail')?.group.rotation.y ?? 0) < -0.5);

  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  rig.material.dispose();
  texture.dispose();
});

test('airborne rigs do not create floating circular contact shadows', () => {
  const texture = new THREE.Texture();
  const shadowTexture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:flying', texture_width: 16, texture_height: 16 },
        bones: [{
          name: 'body',
          cubes: [{ origin: [0, 0, 0], size: [1, 1, 1], uv: [0, 0] }],
        }],
      }],
    },
    texture,
    1,
    shadowTexture,
    undefined,
    '',
    [],
    true,
  );
  let circularShadows = 0;
  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh && object.geometry.type === 'CircleGeometry') {
      circularShadows++;
    }
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });

  assert.equal(circularShadows, 0);
  rig.material.dispose();
  texture.dispose();
  shadowTexture.dispose();
});

test('locomotion animation blends smoothly when movement speed changes', () => {
  const texture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:model', texture_width: 16, texture_height: 16 },
        bones: [{
          name: 'body',
          cubes: [{ origin: [0, 0, 0], size: [1, 1, 1], uv: [0, 0] }],
        }],
      }],
    },
    texture,
    1,
    undefined,
    {
      animations: {
        'animation.test.ground_idle': {
          loop: true,
          bones: { body: { rotation: [0, 0, 0] } },
        },
        'animation.test.ground_walk': {
          loop: true,
          bones: { body: { rotation: [0, 0, 90] } },
        },
      },
    },
  );

  animateBedrockRig(rig, 0, 1, 0, false, 1 / 60);
  const firstFrameRotation = rig.bones.get('body')?.group.rotation.z ?? 0;
  assert.ok(firstFrameRotation > 0);
  assert.ok(firstFrameRotation < Math.PI / 2);

  for (let frame = 1; frame < 60; frame++) {
    animateBedrockRig(rig, frame / 60, 1, 0, false, 1 / 60);
  }
  assert.ok(Math.abs((rig.bones.get('body')?.group.rotation.z ?? 0) - Math.PI / 2) < 0.01);

  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  rig.material.dispose();
  texture.dispose();
});

test('blink animation reveals only eyelid pieces animated by the blink clip', () => {
  const texture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:model', texture_width: 16, texture_height: 16 },
        bones: [
          { name: 'eyelid_left2', cubes: [{ origin: [0, 0, 0], size: [1, 1, 1], uv: [0, 0] }] },
          { name: 'eyelid_happy_left', cubes: [{ origin: [1, 0, 0], size: [1, 1, 1], uv: [0, 0] }] },
          { name: 'left_eyelid', cubes: [{ origin: [2, 0, 0], size: [1, 1, 1], uv: [0, 0] }] },
          { name: 'right_eyelid', cubes: [{ origin: [3, 0, 0], size: [1, 1, 1], uv: [0, 0] }] },
        ],
      }],
    },
    texture,
    1,
    undefined,
    {
      animations: {
        'animation.test.blink': {
          animation_length: 0.1667,
          bones: {
            eyelid_left2: { position: [0, 0, 0] },
            left_eyelid: { position: [0, 0, 0] },
          },
        },
      },
    },
  );

  animateBedrockRig(rig, 3.6, 0);

  assert.equal(rig.bones.get('eyelid_left2')?.group.visible, true);
  assert.equal(rig.bones.get('eyelid_happy_left')?.group.visible, false);
  assert.equal(rig.bones.get('left_eyelid')?.group.visible, true);
  assert.equal(rig.bones.get('right_eyelid')?.group.visible, false);
  animateBedrockRig(rig, 4, 0);
  assert.equal(rig.bones.get('left_eyelid')?.group.visible, false);
  assert.equal(rig.bones.get('right_eyelid')?.group.visible, false);
  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  rig.material.dispose();
  texture.dispose();
});

test('airborne rigs show open wings and flap while hovering in place', () => {
  const texture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:model', texture_width: 16, texture_height: 16 },
        bones: [
          {
            name: 'body',
            cubes: [{ origin: [0, 0, 0], size: [1, 1, 1], uv: [0, 0] }],
          },
          { name: 'wings_open', parent: 'body' },
          {
            name: 'wing_open_left',
            parent: 'wings_open',
            cubes: [{ origin: [1, 0, 0], size: [1, 1, 1], uv: [0, 0] }],
          },
          { name: 'wings_closed', parent: 'body' },
          {
            name: 'wing_closed_left',
            parent: 'wings_closed',
            cubes: [{ origin: [-1, 0, 0], size: [1, 1, 1], uv: [0, 0] }],
          },
        ],
      }],
    },
    texture,
    1,
    undefined,
    {
      animations: {
        'animation.test.air_idle': {
          loop: true,
          bones: { body: { rotation: [0, 0, 0] } },
        },
        'animation.test.air_fly': {
          loop: true,
          animation_length: 2,
          bones: {
            wing_open_left: {
              rotation: [0, 0, '30*math.sin(q.anim_time*90)'],
            },
          },
        },
      },
    },
  );

  animateBedrockRig(rig, 0, 0);
  assert.equal(rig.bones.get('wings_open')?.group.visible, true);
  assert.equal(rig.bones.get('wing_open_left')?.group.visible, true);
  assert.equal(rig.bones.get('wings_closed')?.group.visible, false);
  const wingRotationAtRest = rig.bones.get('wing_open_left')?.group.rotation.z ?? 0;
  assert.ok(rig.modelRoot.position.y > rig.groundedY + 0.1);

  animateBedrockRig(rig, 1, 0);
  const wingRotationDuringFlap = rig.bones.get('wing_open_left')?.group.rotation.z ?? 0;
  assert.ok(Math.abs(wingRotationDuringFlap - wingRotationAtRest) > 0.1);
  assert.ok(rig.modelRoot.position.y > rig.groundedY + 0.1);

  rig.root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
  rig.material.dispose();
  texture.dispose();
});

test('hover poser metadata lifts species without dedicated flight clips', () => {
  const texture = new THREE.Texture();
  const rig = buildBedrockModel(
    {
      format_version: '1.8.0',
      'minecraft:geometry': [{
        description: { identifier: 'test:model', texture_width: 16, texture_height: 16 },
        bones: [],
      }],
    },
    texture,
    1,
    undefined,
    null,
    '',
    [],
    true,
  );

  animateBedrockRig(rig, 0, 0);

  assert.ok(rig.modelRoot.position.y > rig.groundedY + 0.1);
  rig.material.dispose();
  texture.dispose();
});
