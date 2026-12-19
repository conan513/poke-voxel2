import * as THREE from 'three';

export interface TrainerRig {
  root: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  headGroup: THREE.Group;
}

export function buildTrainerRig(
  jacketHex = '#dc2626',
  shadowTexture?: THREE.Texture,
): TrainerRig {
  const root = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.78, metalness: 0.02, envMapIntensity: 0.18 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x291d16, roughness: 0.88, metalness: 0.04, envMapIntensity: 0.15 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: jacketHex, roughness: 0.62, metalness: 0.08, envMapIntensity: 0.2 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45, metalness: 0.1, envMapIntensity: 0.22 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.76, metalness: 0.06, envMapIntensity: 0.16 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.2 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.52, metalness: 0.12, envMapIntensity: 0.2 });
  const packMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.74, metalness: 0.08, envMapIntensity: 0.16 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.65, metalness: 0.12, envMapIntensity: 0.18 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.82, envMapIntensity: 0.9 });

  // Legs + detailed sneakers
  const legGeo = new THREE.BoxGeometry(0.21, 0.56, 0.23);
  legGeo.translate(0, -0.28, 0);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.12, 0.72, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.12, 0.72, 0);
  rightLeg.castShadow = true;

  const shoeLeft = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.14, 0.27), shoeMat);
  shoeLeft.position.set(0, -0.63, -0.02);
  const soleLeft = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.28), trimMat);
  soleLeft.position.set(0, -0.695, -0.02);
  leftLeg.add(shoeLeft, soleLeft);

  const shoeRight = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.14, 0.27), shoeMat);
  shoeRight.position.set(0, -0.63, -0.02);
  const soleRight = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.28), trimMat);
  soleRight.position.set(0, -0.695, -0.02);
  rightLeg.add(shoeRight, soleRight);

  root.add(leftLeg, rightLeg);

  // Sculpted Torso + Hoodie Collar & Waistband
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.66, 0.27), jacketMat);
  torso.position.set(0, 1.05, 0);
  torso.castShadow = true;
  const hoodCollar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.11, 0.31), trimMat);
  hoodCollar.position.set(0, 1.35, 0.02);
  const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.64, 0.285), trimMat);
  chestStripe.position.set(0, 1.05, 0);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.29), hairMat);
  belt.position.set(0, 0.74, 0);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.04), metalMat);
  buckle.position.set(0, 0.74, -0.15);
  root.add(torso, hoodCollar, chestStripe, belt, buckle);

  // Explorer Backpack + Top Bedroll + Poké-Badge + Shoulder Straps
  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.16), packMat);
  backpack.position.set(0, 1.06, 0.21);
  backpack.castShadow = true;
  const bedroll = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.14), strapMat);
  bedroll.position.set(0, 1.31, 0.21);
  const packBadge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.03), trimMat);
  packBadge.position.set(0, 1.08, 0.295);
  const packBadgeTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.035), capMat);
  packBadgeTop.position.set(0, 1.12, 0.298);
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.04), metalMat);
  clasp.position.set(0, 1.08, 0.3);
  root.add(backpack, bedroll, packBadge, packBadgeTop, clasp);

  // Arms with sleeve cuffs & hands
  const armGeo = new THREE.BoxGeometry(0.17, 0.48, 0.19);
  armGeo.translate(0, -0.22, 0);
  const leftArm = new THREE.Mesh(armGeo, jacketMat);
  leftArm.position.set(-0.34, 1.33, 0);
  leftArm.castShadow = true;
  const leftCuff = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.2), trimMat);
  leftCuff.position.set(0, -0.46, 0);
  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.16), skinMat);
  leftHand.position.set(0, -0.54, 0);
  leftArm.add(leftCuff, leftHand);

  const rightArm = new THREE.Mesh(armGeo, jacketMat);
  rightArm.position.set(0.34, 1.33, 0);
  rightArm.castShadow = true;
  const rightCuff = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.2), trimMat);
  rightCuff.position.set(0, -0.46, 0);
  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.16), skinMat);
  rightHand.position.set(0, -0.54, 0);
  rightArm.add(rightCuff, rightHand);
  root.add(leftArm, rightArm);

  // Head + Hair Locks + Detailed Trainer Cap & Emblem
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.4, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skinMat);
  head.position.set(0, 0.22, 0);
  head.castShadow = true;
  const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 0.14), hairMat);
  backHair.position.set(0, 0.22, 0.16);
  const sideHairL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.24), hairMat);
  sideHairL.position.set(-0.205, 0.24, 0.04);
  const sideHairR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.24), hairMat);
  sideHairR.position.set(0.205, 0.24, 0.04);

  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.46), capMat);
  cap.position.set(0, 0.38, 0);
  const capFrontPanel = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.03), trimMat);
  capFrontPanel.position.set(0, 0.38, -0.225);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.17), trimMat);
  brim.position.set(0, 0.325, -0.27);
  const eyeGeo = new THREE.BoxGeometry(0.06, 0.08, 0.02);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.1, 0.22, -0.215);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.1, 0.22, -0.215);
  headGroup.add(head, backHair, sideHairL, sideHairR, cap, capFrontPanel, brim, eyeL, eyeR);
  root.add(headGroup);

  if (shadowTexture) {
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.45, 14),
      new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    shadow.userData.isContactShadow = true;
    root.add(shadow);
  }

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !obj.userData.isContactShadow) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return { root, leftArm, rightArm, leftLeg, rightLeg, headGroup };
}

export function animateTrainerRig(rig: TrainerRig, time: number, speedNorm: number) {
  const swing = Math.sin(time * 9) * Math.min(1, speedNorm) * 0.65;
  rig.leftLeg.rotation.x = swing;
  rig.rightLeg.rotation.x = -swing;
  rig.leftArm.rotation.x = -swing * 0.8;
  rig.rightArm.rotation.x = swing * 0.8;
}
