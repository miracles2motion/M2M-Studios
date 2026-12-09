import { describe, expect, it } from 'vitest';
import {
  motionDocSchema,
  stageLayerSchema,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import {
  combineCameraFrames,
  createCameraDampState,
  damp,
  damp3,
  evaluateCameraSplinePose,
  evaluateContinuousCameraFrame,
  evaluateCursorFollowZoom,
  sampleCameraSpline,
  sampleScalarTrack,
  updateCameraDampState,
} from '../stage/cameraEvaluator';
import { evaluateMotionLayer, sampleMotionChannel } from '../stage/motionEvaluator';
import {
  GOOGLE_FONT_ALLOWLIST,
  ensureGoogleFontLoaded,
  resolveAllowlistedGoogleFont,
} from '../fonts/fontRegistry';
import {
  TEXT_RANGE_PRESETS,
  addLetterSpacingEm,
  evaluateTextRange,
  evaluateUnitPoses,
  normalizeTextRangeUnit,
  resolveTextRangeParams,
  splitTextRangeUnits,
} from '../text/textRangeAnimator';
import { buildMotionStageSystemPrompt } from '../openui/motionStageLibrary';

const layer = (overrides: Record<string, unknown> = {}): StageLayer =>
  stageLayerSchema.parse({ id: 'l1', kind: 'text', text: 'Hello brave world', ...overrides });

const docWith = (beats: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): MotionDoc =>
  motionDocSchema.parse({
    title: 'B3 slice test',
    format: { aspectRatio: '16:9' },
    beats: beats.map((beat, i) => ({ id: `b${i + 1}`, role: 'mechanism', durationSec: 3.2, layers: [], ...beat })),
    ...extra,
  });

describe('OneTake C1 camera splines (Milestone B Slice B3)', () => {
  it('passes exactly through every control point at its knot', () => {
    const points = [
      { x: -4, y: 1, z: 6 },
      { x: -1, y: 2, z: 5 },
      { x: 2, y: 0, z: 7 },
      { x: 4, y: -1, z: 6 },
    ];
    points.forEach((p, k) => {
      const s = sampleCameraSpline(points, k / (points.length - 1));
      expect(s.x).toBeCloseTo(p.x, 9);
      expect(s.y).toBeCloseTo(p.y, 9);
      expect(s.z).toBeCloseTo(p.z, 9);
    });
  });

  it('holds the endpoints outside [0, 1] and reproduces straight lines exactly', () => {
    const points = [
      { x: 0, y: 0, z: 6 },
      { x: 4, y: 0, z: 6 },
    ];
    const before = sampleCameraSpline(points, -0.5);
    const after = sampleCameraSpline(points, 1.5);
    expect(before).toEqual({ x: 0, y: 0, z: 6 });
    expect(after).toEqual({ x: 4, y: 0, z: 6 });
    const mid = sampleCameraSpline(points, 0.5);
    expect(mid.x).toBeCloseTo(2, 9);
    expect(mid.y).toBeCloseTo(0, 9);
  });

  it('damp is deterministic and frame-rate independent (two half-steps equal one whole step)', () => {
    const whole = damp(0, 10, 3, 1);
    const half = damp(0, 10, 3, 0.5);
    const halves = damp(half, 10, 3, 0.5);
    expect(halves).toBeCloseTo(whole, 12);
    expect(damp(2, 8, 3, 1)).toBe(damp(2, 8, 3, 1));
    expect(damp(2, 8, 0, 1)).toBe(2);
    expect(damp(2, 8, 3, 0)).toBe(2);
    const v3 = damp3([0, 1, 6], [4, -1, 8], 2, 0.5);
    const v3b = damp3(damp3([0, 1, 6], [4, -1, 8], 2, 0.25), [4, -1, 8], 2, 0.25);
    expect(v3b[0]).toBeCloseTo(v3[0], 12);
    expect(v3b[1]).toBeCloseTo(v3[1], 12);
    expect(v3b[2]).toBeCloseTo(v3[2], 12);
  });

  it('damped tracker converges toward its target and snaps on creation', () => {
    const target = { position: { x: 3, y: -2, z: 5 }, lookAt: { x: 1, y: 1, z: 0 }, focalMm: 50 };
    let state = createCameraDampState({ position: { x: 0, y: 0, z: 6 }, lookAt: { x: 0, y: 0, z: 0 }, focalMm: 35 });
    expect(state.position).toEqual([0, 0, 6]);
    for (let i = 0; i < 200; i++) state = updateCameraDampState(state, target, 4, 1 / 30);
    expect(state.position[0]).toBeCloseTo(3, 3);
    expect(state.position[1]).toBeCloseTo(-2, 3);
    expect(state.focalMm).toBeCloseTo(50, 3);
  });

  it('returns the identity overlay for docs without any spline path (legacy renders unchanged)', () => {
    const doc = docWith([{ layers: [{ id: 't', kind: 'text', text: 'Hi' }] }]);
    const beat = doc.beats[0];
    expect(evaluateCameraSplinePose(beat, 1.2)).toBeNull();
    const frame = evaluateContinuousCameraFrame(doc, beat, 1.2, 1.2);
    expect(frame).toEqual({ scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 });
    const legacy = combineCameraFrames(
      { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 },
      evaluateCursorFollowZoom(beat, 1.2)
    );
    expect(combineCameraFrames(legacy, frame)).toEqual(legacy);
  });

  it('produces a bounded overlay from a per-beat spline, settled at beat start', () => {
    const doc = docWith([
      {
        layers: [{ id: 't', kind: 'text', text: 'Hi' }],
        camera: {
          splinePoints: [
            { x: -4, y: 0, z: 6 },
            { x: 0, y: 2, z: 5 },
            { x: 4, y: 0, z: 6 },
          ],
        },
      },
    ]);
    const beat = doc.beats[0];
    const atStart = evaluateContinuousCameraFrame(doc, beat, 0, 0);
    expect(atStart).toEqual({ scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 });
    const mid = evaluateContinuousCameraFrame(doc, beat, 1.6, 1.6);
    expect(Math.abs(mid.txPct)).toBeLessThanOrEqual(6);
    expect(Math.abs(mid.tyPct)).toBeLessThanOrEqual(6);
    expect(mid.scaleMul).toBeGreaterThanOrEqual(0.92);
    expect(mid.scaleMul).toBeLessThanOrEqual(1.2);
    expect(mid.txPct !== 0 || mid.tyPct !== 0 || mid.scaleMul !== 1).toBe(true);
  });

  it('prefers the film-level camera3dPath over per-beat splines', () => {
    const film = {
      points: [
        { x: -2, y: 0, z: 6 },
        { x: 2, y: 0, z: 6 },
      ],
    };
    const doc = docWith(
      [
        {
          layers: [{ id: 't', kind: 'text', text: 'Hi' }],
          camera: {
            splinePoints: [
              { x: 0, y: 4, z: 6 },
              { x: 0, y: -4, z: 6 },
            ],
          },
        },
        { layers: [{ id: 't2', kind: 'text', text: 'Yo' }] },
      ],
      { camera3dPath: film }
    );
    const beatOnly = docWith([
      {
        layers: [{ id: 't', kind: 'text', text: 'Hi' }],
        camera: {
          splinePoints: [
            { x: 0, y: 4, z: 6 },
            { x: 0, y: -4, z: 6 },
          ],
        },
      },
    ]);
    const filmFrame = evaluateContinuousCameraFrame(doc, doc.beats[0], 1.6, 1.6);
    const beatFrame = evaluateContinuousCameraFrame(beatOnly, beatOnly.beats[0], 1.6, 1.6);
    // Film path moves on x (tx), beat spline moves on y (ty): the film must win.
    expect(filmFrame.txPct).not.toBe(0);
    expect(filmFrame.tyPct).toBe(0);
    expect(beatFrame.tyPct).not.toBe(0);
  });

  it('samples scalar focal tracks piecewise-linearly', () => {
    expect(sampleScalarTrack([35], 0.7)).toBe(35);
    expect(sampleScalarTrack([24, 85], 0)).toBe(24);
    expect(sampleScalarTrack([24, 85], 1)).toBe(85);
    expect(sampleScalarTrack([24, 85], 0.5)).toBeCloseTo(54.5, 9);
  });
});

describe('Unified textRangeAnimator (Milestone B Slice B3)', () => {
  it('splits words without consuming indices for whitespace', () => {
    const tokens = splitTextRangeUnits('hello   brave  world', 'word');
    const units = tokens.filter((t) => t.unitIndex >= 0);
    expect(units.map((t) => t.text)).toEqual(['hello', 'brave', 'world']);
    expect(tokens.filter((t) => t.space).length).toBeGreaterThan(0);
    expect(tokens.every((t) => (t.space || t.lineBreak ? t.unitIndex === -1 : t.unitIndex >= 0))).toBe(true);
  });

  it('counts every char (including spaces) for character units and one unit per line', () => {
    const chars = splitTextRangeUnits('a b', 'character');
    expect(chars.filter((t) => t.unitIndex >= 0)).toHaveLength(3);
    const lines = splitTextRangeUnits('one/two/three', 'line');
    expect(lines.filter((t) => t.unitIndex >= 0)).toHaveLength(3);
    expect(lines.filter((t) => t.lineBreak)).toHaveLength(2);
  });

  it('keeps markup kinds on word and character units', () => {
    const words = splitTextRangeUnits('*hi* ==there==', 'word').filter((t) => t.unitIndex >= 0);
    expect(words[0]).toMatchObject({ text: 'hi', accent: true });
    expect(words[1]).toMatchObject({ text: 'there', highlight: true });
    const chars = splitTextRangeUnits('*ab*', 'character').filter((t) => t.unitIndex >= 0);
    expect(chars.map((c) => c.text)).toEqual(['a', 'b']);
    expect(chars.every((c) => c.accent)).toBe(true);
  });

  it('settles every unit by the window end with defaults and stays in range', () => {
    const params = resolveTextRangeParams(layer({ textRangeAnimator: {} }))!;
    const text = 'one two three four five';
    const start = evaluateTextRange(text, params, 0, 1);
    expect(start.poses.every((p) => p.weight === 0 && p.opacity === 0)).toBe(true);
    const end = evaluateTextRange(text, params, 1, 1);
    for (const p of end.poses) {
      expect(p.opacity).toBeCloseTo(1, 6);
      expect(p.dyEm).toBeCloseTo(0, 6);
      expect(p.blurPx).toBeCloseTo(0, 6);
      expect(p.scale).toBeCloseTo(1, 6);
      expect(p.rotationDeg).toBeCloseTo(0, 6);
    }
    const mid = evaluateTextRange(text, params, 0.5, 1);
    for (const p of mid.poses) {
      expect(p.opacity).toBeGreaterThanOrEqual(0);
      expect(p.opacity).toBeLessThanOrEqual(1);
      expect(p.dyEm).toBeGreaterThanOrEqual(0);
      expect(p.dyEm).toBeLessThanOrEqual(0.35);
      expect(p.blurPx).toBeGreaterThanOrEqual(0);
      expect(p.blurPx).toBeLessThanOrEqual(5);
      expect(p.scale).toBeGreaterThanOrEqual(0.9);
      expect(p.scale).toBeLessThanOrEqual(1);
      expect(Number.isFinite(p.rotationDeg)).toBe(true);
    }
  });

  it('resolves each preset to in-range poses with the documented unit', () => {
    const cases = [
      ['baselineMaskRise', 'word'],
      ['trackingPull', 'word'],
      ['wordStagger', 'word'],
      ['charWave', 'character'],
    ] as const;
    for (const [preset, unit] of cases) {
      expect(TEXT_RANGE_PRESETS[preset].unit).toBe(unit);
      const params = resolveTextRangeParams(layer({ textRangeAnimator: { preset } }))!;
      expect(params.unit).toBe(unit);
      const done = evaluateTextRange('alpha beta gamma delta', params, 0.45, 0.9);
      for (const p of done.poses) {
        expect(p.opacity).toBeGreaterThanOrEqual(0);
        expect(p.opacity).toBeLessThanOrEqual(1);
        expect(Number.isFinite(p.dyEm) && Number.isFinite(p.blurPx) && Number.isFinite(p.scale)).toBe(true);
      }
    }
  });

  it('trackingPull starts wide and settles to the base tracking', () => {
    const params = resolveTextRangeParams(layer({ textRangeAnimator: { preset: 'trackingPull' } }))!;
    const text = 'wide load';
    expect(evaluateTextRange(text, params, 0, 1).letterSpacingEm).toBeGreaterThan(0.2);
    expect(evaluateTextRange(text, params, 1, 1).letterSpacingEm).toBeCloseTo(0, 9);
  });

  it('randomSeeded origin is deterministic per seed', () => {
    const a = evaluateUnitPoses(6, { ...resolveTextRangeParams(layer({ textRangeAnimator: { origin: 'randomSeeded', seed: 7 } }))!, preset: undefined }, 0.4, 1);
    const b = evaluateUnitPoses(6, { ...resolveTextRangeParams(layer({ textRangeAnimator: { origin: 'randomSeeded', seed: 7 } }))!, preset: undefined }, 0.4, 1);
    const c = evaluateUnitPoses(6, { ...resolveTextRangeParams(layer({ textRangeAnimator: { origin: 'randomSeeded', seed: 8 } }))!, preset: undefined }, 0.4, 1);
    expect(a.map((p) => p.rank)).toEqual(b.map((p) => p.rank));
    expect(a.map((p) => p.rank)).not.toEqual(c.map((p) => p.rank));
    for (const p of a) {
      expect(p.rank).toBeGreaterThanOrEqual(0);
      expect(p.rank).toBeLessThanOrEqual(1);
    }
  });

  it('offsetPct shifts the cascade later in time', () => {
    const base = resolveTextRangeParams(layer({ textRangeAnimator: {} }))!;
    const shifted = resolveTextRangeParams(layer({ textRangeAnimator: { offsetPct: 0.5 } }))!;
    const a = evaluateTextRange('one two three', base, 0.5, 1);
    const b = evaluateTextRange('one two three', shifted, 0.5, 1);
    a.poses.forEach((p, i) => expect(b.poses[i].progress).toBeLessThanOrEqual(p.progress));
  });

  it('normalizes legacy unit aliases and resolves null without the field', () => {
    expect(normalizeTextRangeUnit('chars')).toBe('character');
    expect(normalizeTextRangeUnit('words')).toBe('word');
    expect(normalizeTextRangeUnit('lines')).toBe('line');
    expect(normalizeTextRangeUnit('character')).toBe('character');
    expect(normalizeTextRangeUnit(undefined)).toBe('word');
    expect(resolveTextRangeParams(layer({}))).toBeNull();
    expect(resolveTextRangeParams(layer({ textRangeAnimator: { preset: 'charWave' } }))!.unit).toBe('character');
  });

  it('adds tracking onto a CSS letter-spacing base', () => {
    expect(addLetterSpacingEm('-0.026em', 0.1)).toBe('0.074em');
    expect(addLetterSpacingEm('-0.026em', 0)).toBe('-0.026em');
    expect(addLetterSpacingEm('bogus', 0.2)).toBe('0.2em');
  });

  it('supports keyframeable letterSpacingEm through the motion evaluator', () => {
    const animated = layer({
      motionKeyframes: [
        { id: 'k1', timeSec: 0, channel: 'letterSpacingEm', value: 0, easing: 'linear' },
        { id: 'k2', timeSec: 2, channel: 'letterSpacingEm', value: 0.2, easing: 'linear' },
      ],
    });
    expect(sampleMotionChannel(animated, 'letterSpacingEm', 1)).toBeCloseTo(0.1, 6);
    expect(evaluateMotionLayer(animated, 1, []).letterSpacingEm).toBeCloseTo(0.1, 6);
    // No keys: the channel stays untouched so legacy spacing is identical.
    expect(sampleMotionChannel(layer({}), 'letterSpacingEm', 1)).toBeUndefined();
    expect(evaluateMotionLayer(layer({}), 1, []).letterSpacingEm).toBeUndefined();
  });

  it('old docs without the new fields parse and evaluate on the default path', () => {
    const doc = docWith([{ layers: [{ id: 't', kind: 'text', text: 'Legacy *look*', entrance: 'wordStagger' }] }]);
    const beat = doc.beats[0];
    const evaluated = evaluateMotionLayer(beat.layers[0], 0.8, beat.layers);
    expect(evaluated.text).toBe('Legacy *look*');
    expect(resolveTextRangeParams(evaluated)).toBeNull();
    expect(evaluateContinuousCameraFrame(doc, beat, 0.8, 0.8)).toEqual({
      scaleMul: 1,
      txPct: 0,
      tyPct: 0,
      rotYAddDeg: 0,
      focalMul: 1,
    });
  });
});

describe('Google Fonts allowlist loader (Milestone B Slice B3, opt-in)', () => {
  it('ships a 60–80 face allowlist with offline fallbacks', () => {
    expect(GOOGLE_FONT_ALLOWLIST.length).toBeGreaterThanOrEqual(60);
    expect(GOOGLE_FONT_ALLOWLIST.length).toBeLessThanOrEqual(80);
    const families = GOOGLE_FONT_ALLOWLIST.map((f) => f.family);
    expect(new Set(families).size).toBe(families.length);
    for (const entry of GOOGLE_FONT_ALLOWLIST) {
      expect(entry.family.length).toBeGreaterThan(0);
      expect(['precisionGrotesk', 'geometricModern', 'editorialAuthority', 'swissKinetic', 'humanistCreator', 'systemsMono']).toContain(entry.fallback);
    }
  });

  it('resolves known faces case-insensitively and rejects unknown ones without network', async () => {
    expect(resolveAllowlistedGoogleFont('Inter')).toMatchObject({ family: 'Inter', fallback: 'precisionGrotesk' });
    expect(resolveAllowlistedGoogleFont('  playfair display  ')?.fallback).toBe('editorialAuthority');
    expect(resolveAllowlistedGoogleFont('Not A Real Font')).toBeNull();
    expect(resolveAllowlistedGoogleFont('')).toBeNull();
    await expect(ensureGoogleFontLoaded('Not A Real Font')).resolves.toBe('unknown');
  });
});

describe('B3 agent surface sync', () => {
  it('exposes the new camera spline and text-range vocabulary to the in-app agent', () => {
    const prompt = buildMotionStageSystemPrompt({
      editMode: false,
      currentOpenUiProgram: 'root = MotionVideo()',
      lockedSummary: [],
    });
    for (const token of [
      'textRangeAnimator',
      'baselineMaskRise',
      'trackingPull',
      'charWave',
      'randomSeeded',
      'splineLookAt',
      'splineFocalMm',
      'camera3dPath',
      'letterSpacingEm',
      'widgetReveal',
    ]) {
      expect(prompt).toContain(token);
    }
  });
});
