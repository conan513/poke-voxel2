import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProceduralBattleMotion,
  getMoveVisualStyle,
  selectClipForBattleAction,
} from './battleChoreography';

test('selectClipForBattleAction picks category clips and skips 0-bone clips', () => {
  const emptyCry = { name: 'cry', bones: 0 };
  const validPhysical = { name: 'physical', bones: 41 };
  const validSpecial = { name: 'special', bones: 47 };
  const validRecoil = { name: 'recoil', bones: 17 };
  const validFaint = { name: 'faint', bones: 44 };

  const selectedPhys = selectClipForBattleAction(
    { physical: validPhysical, special: validSpecial, cry: emptyCry, recoil: validRecoil, faint: validFaint },
    'physical',
    (c) => c.bones > 0,
  );
  assert.equal(selectedPhys?.name, 'physical');

  const selectedSpec = selectClipForBattleAction(
    { physical: validPhysical, special: validSpecial, cry: emptyCry },
    'special',
    (c) => c.bones > 0,
  );
  assert.equal(selectedSpec?.name, 'special');

  // Species with 0-bone cry falls back safely to null instead of locking onto empty clip
  const emptyFallback = selectClipForBattleAction(
    { cry: emptyCry },
    'physical',
    (c) => c.bones > 0,
  );
  assert.equal(emptyFallback, null);

  const selectedFaint = selectClipForBattleAction(
    { faint: validFaint },
    'faint',
    (c) => c.bones > 0,
  );
  assert.equal(selectedFaint?.name, 'faint');
});

test('getMoveVisualStyle maps elemental types and status moves cleanly', () => {
  const fireSpec = getMoveVisualStyle('fire', 'special');
  assert.equal(fireSpec.pattern, 'orb');
  assert.ok(fireSpec.impactTimeMs > 0 && fireSpec.durationMs > fireSpec.impactTimeMs);

  const elecSpec = getMoveVisualStyle('electric', 'special');
  assert.equal(elecSpec.pattern, 'bolt');

  const statusMove = getMoveVisualStyle('normal', 'status');
  assert.equal(statusMove.pattern, 'ring');
});

test('computeProceduralBattleMotion creates distinct windup, strike, recoil, and faint curves', () => {
  const windup = computeProceduralBattleMotion('physical', 0.2, false);
  const strike = computeProceduralBattleMotion('physical', 0.48, false);
  const recovery = computeProceduralBattleMotion('physical', 1.0, false);

  assert.ok(windup.forwardDist < 0, 'physical windup pulls slightly back');
  assert.ok(strike.forwardDist > 0.7, 'physical strike lunges sharply forward');
  assert.ok(Math.abs(recovery.forwardDist) < 0.01, 'physical recovers to stance');

  const hit = computeProceduralBattleMotion('recoil', 0.2, false);
  assert.ok(hit.forwardDist < -0.3 && hit.scaleY < 0.9, 'recoil knocks back and squashes');

  const fainted = computeProceduralBattleMotion('faint', 1.0, false);
  assert.ok(fainted.roll > 1.0, 'faint topples onto side');
});
