import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compileMolang,
  evaluateClipIntoMap,
  getCompiledAnimations,
  selectAnimationClips,
  type BedrockAnimationFile,
  type BoneAccum,
} from './bedrockAnimation';

test('Molang math functions and runtime motion queries evaluate correctly', () => {
  assert.equal(compileMolang('math.pow(3, 2) + math.exp(0)')(0), 10);
  assert.equal(
    compileMolang('q.r.velocity_forward(0) + q.r.yaw_change + v.foot + variable.bpm')(0, {
      velocityForward: 0.2,
      yawChange: 0.5,
      variables: { foot: 1, bpm: 2 },
    }),
    3.7,
  );

  const random = compileMolang('math.random(-4, 4)');
  const sample = random(0.75);
  assert.ok(sample >= -4 && sample <= 4);
  assert.equal(random(0.75), sample);
});

test('hold_on_last_frame animations clamp instead of looping', () => {
  const file: BedrockAnimationFile = {
    animations: {
      'animation.test.idle': {
        loop: 'hold_on_last_frame',
        animation_length: 2,
        bones: {
          body: {
            rotation: {
              '0': [0, 0, 0],
              '1': [0, 90, 0],
            },
          },
        },
      },
    },
  };
  const clip = getCompiledAnimations(file).get('idle');
  assert.ok(clip);
  assert.equal(clip.loop, false);

  const accumulated = new Map<string, BoneAccum>();
  evaluateClipIntoMap(clip, 2.5, 1, accumulated);
  assert.ok(Math.abs((accumulated.get('body')?.ry ?? 0) + Math.PI / 2) < 1e-6);
});

test('placeholder idle and walk clips are used when regular clips are absent', () => {
  const file: BedrockAnimationFile = {
    animations: {
      'animation.test.ground_idle_placeholder': {
        loop: true,
        bones: { body: { rotation: [0, 0, 0] } },
      },
      'animation.test.ground_walk_placeholder': {
        loop: true,
        bones: { body: { rotation: [0, 0, 10] } },
      },
    },
  };
  const clips = selectAnimationClips(getCompiledAnimations(file));
  assert.equal(clips.idle?.name, 'ground_idle_placeholder');
  assert.equal(clips.walk?.name, 'ground_walk_placeholder');
});

test('airborne clips are exposed for flight and hovering species', () => {
  const file: BedrockAnimationFile = {
    animations: {
      'animation.test.air_idle': { loop: true, bones: { body: { rotation: [0, 0, 0] } } },
      'animation.test.air_fly': { loop: true, bones: { wing: { rotation: [0, 0, 20] } } },
      'animation.test.air_battle_idle': { loop: true, bones: { body: { rotation: [0, 0, 5] } } },
    },
  };
  const clips = selectAnimationClips(getCompiledAnimations(file));

  assert.equal(clips.airborne, true);
  assert.equal(clips.airIdle?.name, 'air_idle');
  assert.equal(clips.airFly?.name, 'air_fly');
  assert.equal(clips.airBattleIdle?.name, 'air_battle_idle');

  const flyOnly = selectAnimationClips(getCompiledAnimations({
    animations: {
      'animation.test.air_fly': { loop: true, bones: { body: { rotation: [0, 0, 20] } } },
    },
  }));
  assert.equal(flyOnly.airborne, true);

  const airWalkOnly = selectAnimationClips(getCompiledAnimations({
    animations: {
      'animation.test.air_walk': { loop: true, bones: { body: { rotation: [0, 0, 20] } } },
    },
  }));
  assert.equal(airWalkOnly.airborne, true);
});

test('water idle and swim animation aliases are exposed', () => {
  const clips = selectAnimationClips(getCompiledAnimations({
    animations: {
      'animation.test.surfacewater_idle': {
        loop: true,
        bones: { body: { rotation: [0, 0, 0] } },
      },
      'animation.test.surfacewater_swim': {
        loop: true,
        bones: { tail: { rotation: [0, 20, 0] } },
      },
    },
  }));

  assert.equal(clips.waterIdle?.name, 'surfacewater_idle');
  assert.equal(clips.waterSwim?.name, 'surfacewater_swim');
});
