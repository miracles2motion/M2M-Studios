import { describe, expect, it } from 'vitest';
import {
  cubicBezierEase,
  estimateVelocity2D,
  evaluateLayerEasingCurve,
  motionBlurAmountPx,
  motionBlurGhostOffsets,
  resolveMotionBlurSpec,
  springEval,
} from '../stage/physics';
import {
  computeBeatTransitionParams,
  easeTransitionWithSpec,
  resolveDualBeatComposition,
  resolveTransitionWindowSec,
} from '../stage/transitions';
import { sampleMotionChannel } from '../stage/motionEvaluator';
import { evaluateCameraMove } from '../stage/cameraEvaluator';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { motionDocSchema, stageLayerSchema, type MotionDoc } from '../types/motionDoc';

function doc(): MotionDoc {
  return structuredClone(STARTER_TEMPLATES.find((t) => t.id === 'flagship-stroke-and-stone')!.doc);
}

describe('Phase 2a — fluid motion', () => {
  it('cinema presets match their published cubic-bezier definitions', () => {
    const u = 0.5;
    expect(evaluateLayerEasingCurve('expoOut', u, 1)).toBeCloseTo(cubicBezierEase([0.16, 1, 0.3, 1], u), 5);
    expect(evaluateLayerEasingCurve('expoInOut', u, 1)).toBeCloseTo(cubicBezierEase([0.87, 0, 0.13, 1], u), 5);
    expect(evaluateLayerEasingCurve('quintOut', u, 1)).toBeCloseTo(cubicBezierEase([0.22, 1, 0.36, 1], u), 5);
    expect(evaluateLayerEasingCurve('quintInOut', u, 1)).toBeCloseTo(cubicBezierEase([0.83, 0, 0.17, 1], u), 5);
    // expoOut is a fast-start whip: well past halfway by mid-segment.
    expect(evaluateLayerEasingCurve('expoOut', 0.5, 1)).toBeGreaterThan(0.8);
  });

  it('analytic spring spec overrides named easing deterministically and seek-stably', () => {
    const spring = { stiffness: 180, damping: 9, mass: 1.4 };
    const a = evaluateLayerEasingCurve('linear', 0.4, 1, false, undefined, spring);
    const b = evaluateLayerEasingCurve('linear', 0.4, 1, false, undefined, spring);
    expect(a).toBe(b);
    expect(a).toBeCloseTo(springEval(0.4, spring), 10);
    // Underdamped (zeta<1) overshoots past 1 before settling back to 1.
    const peak = Math.max(...Array.from({ length: 40 }, (_, i) => springEval(i * 0.05, spring)));
    expect(peak).toBeGreaterThan(1.05);
    expect(springEval(10, spring)).toBeCloseTo(1, 3);
  });

  it('hold easing is a step function in the shared evaluator', () => {
    expect(evaluateLayerEasingCurve('hold', 0.5, 1)).toBe(0);
    expect(evaluateLayerEasingCurve('hold', 1, 1)).toBe(1);
  });

  it('schema accepts new presets, spring specs, and per-segment controls', () => {
    const d = doc();
    const layer = stageLayerSchema.parse({
      id: 'l1', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50,
      easing: 'expoOut',
      spring: { stiffness: 300, damping: 14, mass: 1 },
      motionBlur: { enabled: true, shutterAngleDeg: 270, samples: 12 },
      motionKeyframes: [
        { id: 'k1', timeSec: 0, channel: 'x', value: 10, easing: 'quintInOut', spring: { stiffness: 200, damping: 20, mass: 1 } },
        { id: 'k2', timeSec: 1, channel: 'x', value: 60, easing: 'easeOut' },
      ],
      states: [{ atSec: 0.5, durationSec: 0.4, easing: 'expoInOut', bezier: [0.16, 1, 0.3, 1], scaleMul: 1.2 }],
    });
    const parsed = motionDocSchema.parse({
      ...d,
      motionBlur: { enabled: true },
      beats: [{ ...d.beats[0], layers: [layer], transitionDurationSec: 0.9, transitionOverlapSec: 0.6, transitionEasing: 'expoOut', transitionBezier: [0.16, 1, 0.3, 1] }],
    });
    expect(parsed.beats[0].transitionDurationSec).toBe(0.9);
    expect(parsed.beats[0].layers[0].spring?.stiffness).toBe(300);
    expect(parsed.motionBlur?.enabled).toBe(true);
  });

  it('keyframe spring segment differs from named-curve segment', () => {
    const base = stageLayerSchema.parse({ id: 'k', kind: 'shape', name: 'K', x: 0, y: 0 });
    const withSpring = {
      ...base,
      motionKeyframes: [
        { id: 'a', timeSec: 0, channel: 'x', value: 0, easing: 'linear' as const, spring: { stiffness: 240, damping: 8, mass: 1 } },
        { id: 'b', timeSec: 1, channel: 'x', value: 100, easing: 'linear' as const },
      ],
    };
    const named = {
      ...base,
      motionKeyframes: [
        { id: 'a', timeSec: 0, channel: 'x', value: 0, easing: 'linear' as const },
        { id: 'b', timeSec: 1, channel: 'x', value: 100, easing: 'linear' as const },
      ],
    };
    const springMid = sampleMotionChannel(withSpring as never, 'x', 0.45);
    const linearMid = sampleMotionChannel(named as never, 'x', 0.45);
    expect(linearMid).toBeCloseTo(45, 5);
    expect(springMid).toBeGreaterThan(45); // underdamped spring races ahead
  });

  it('camera2dPath stop spring drives the segment', () => {
    const d = doc();
    const beat = {
      ...d.beats[0],
      durationSec: 4,
      camera: {
        ...d.beats[0].camera,
        camera2dPath: [
          { atPct: 0, zoom: 1, panXPct: 0, panYPct: 0, rotYDeg: 0, easing: 'linear' as const },
          { atPct: 1, zoom: 2, panXPct: 20, panYPct: 0, rotYDeg: 0, easing: 'linear' as const, spring: { stiffness: 160, damping: 7, mass: 1 } },
        ],
      },
    };
    const mid = evaluateCameraMove(beat as never, 1.2); // raw 0.3 into segment
    expect(mid.scaleMul).toBeGreaterThan(1.3); // linear would give exactly 1.3
  });

  it('transition spec: explicit duration wins, bezier/easing shape the curve', () => {
    expect(resolveTransitionWindowSec({ durationSec: 4 })).toBeCloseTo(0.42, 5); // legacy min(0.42, 24%)
    expect(resolveTransitionWindowSec({ durationSec: 4, transitionDurationSec: 0.9 })).toBe(0.9);
    expect(resolveTransitionWindowSec({ durationSec: 1, transitionDurationSec: 2 })).toBeCloseTo(0.95, 5); // clamped to beat
    const legacy = easeTransitionWithSpec(0.5);
    const expo = easeTransitionWithSpec(0.5, { easing: 'expoOut' });
    const bez = easeTransitionWithSpec(0.5, { bezier: [0.16, 1, 0.3, 1] });
    expect(expo).toBe(bez);
    expect(expo).toBeGreaterThan(legacy);
    const p = computeBeatTransitionParams('blurCrossfade', null, 0.45, 4, { windowSec: 0.9, easing: 'expoOut' });
    expect(p.opacity).toBeGreaterThan(0.5); // expo is past halfway at window midpoint+ —
    const pLegacy = computeBeatTransitionParams('blurCrossfade', null, 0.45, 4);
    expect(p.opacity).not.toBeCloseTo(pLegacy.opacity, 3);
  });

  it('dual-beat composition honors outgoing duration/easing and overlap lead-in', () => {
    const d = doc();
    d.beats = [
      { ...d.beats[0], id: 'b1', durationSec: 4, transitionOut: 'blurCrossfade', transitionDurationSec: 1.2, transitionOverlapSec: 0.8, transitionEasing: 'expoOut' },
      { ...d.beats[1], id: 'b2', durationSec: 4 },
      ...d.beats.slice(2),
    ];
    const at = (t: number) => resolveDualBeatComposition(d, t);
    // t=4.3 is 0.3s into beat 2; legacy window would be 0.42s, explicit is 1.2s.
    const mid = at(4.3);
    expect(mid.outgoingBeat?.id).toBe('b1');
    expect(mid.transitionProgress).toBeCloseTo(0.3 / 1.2, 5);
    // Overlap: outgoing sampled BEFORE its end (4 - 0.8 - 0.001 + 0.3 = 3.499)
    expect(mid.outgoingLocalSec).toBeCloseTo(3.499, 3);
    // Without overlap the same instant samples the outgoing tail.
    const d2 = structuredClone(d);
    d2.beats[0].transitionOverlapSec = 0;
    d2.beats[0].transitionDurationSec = undefined;
    expect(resolveDualBeatComposition(d2, 4.3).outgoingLocalSec).toBeCloseTo(4.299, 3); // legacy: duration-0.001+localSec
  });

  it('motion blur: zero when disabled/still, positive when fast, layer overrides doc', () => {
    const still = () => ({ xPx: 0, yPx: 0, scale: 1, rotDeg: 0 });
    expect(motionBlurGhostOffsets(still, 1, { enabled: true })).toEqual([]);
    expect(motionBlurGhostOffsets(still, 1, undefined)).toEqual([]);
    const fast = (t: number) => ({ xPx: t * 900, yPx: 0, scale: 1, rotDeg: 0 });
    const ghosts = motionBlurGhostOffsets(fast, 1, { enabled: true, shutterAngleDeg: 180, samples: 8 });
    expect(ghosts.length).toBeGreaterThanOrEqual(4);
    const v = estimateVelocity2D(fast, 1, 1 / 30);
    expect(v.dxPxPerSec).toBeCloseTo(900, 0);
    expect(motionBlurAmountPx({ enabled: true, shutterAngleDeg: 180 }, v)).toBeGreaterThan(0);
    expect(motionBlurAmountPx({ enabled: false }, v)).toBe(0);
    expect(motionBlurAmountPx({ enabled: true, shutterAngleDeg: 180 }, { dxPxPerSec: 99999, dyPxPerSec: 0, dScalePerSec: 0, dRotDegPerSec: 0 })).toBeLessThanOrEqual(9);
    expect(resolveMotionBlurSpec({ enabled: false }, { enabled: true })).toBeUndefined();
    expect(resolveMotionBlurSpec(undefined, { enabled: true, shutterAngleDeg: 90 })?.shutterAngleDeg).toBe(90);
  });
});
