import { describe, expect, it } from 'vitest';
import { cameraFocusBlur, evaluateCameraMove, focalToPerspectivePx, focalVerticalFovDeg } from '../stage/cameraEvaluator';
import { ensureMinContrast, contrastRatio, resolveAccessibleStagePalette, resolveTextLayerColor } from '../stage/stageContrast';
import { applyMotionFloor } from '../ai/motionFloor';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { applyStudioEdits } from '../ai/studioEdits';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { buildSceneAwarenessSnapshot } from '../ai/coDirectorBrain';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const film = (): MotionDoc => motionDocSchema.parse({
  title: 'Camera film', format: { aspectRatio: '9:16' },
  beats: [0, 1, 2].map((i) => ({
    id: `b${i + 1}`, role: ['hook', 'mechanism', 'cta'][i], durationSec: 4, displayName: `Beat ${i + 1}`,
    layers: [
      { id: `b${i + 1}-title`, kind: 'text', text: `Title ${i + 1}`, x: 50, y: 20, widthPct: 76, fontSizeMu: 5 },
      { id: `b${i + 1}-art`, kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 52, widthPct: 26, vectorFill: { kind: 'solid', color: '#FF6B4A' } },
    ],
  })),
});

describe('Camera 2.0 evaluator', () => {
  it('legacy camera objects parse with pro defaults (old saved films unchanged)', () => {
    const parsed = motionDocSchema.parse({
      title: 'legacy', beats: [{ id: 'b1', role: 'hook', durationSec: 3, camera: { preset: 'frontClean', pitchX: 2, yawY: 4, rollZ: 0, zoom: 1.02, dof: 0.12 }, layers: [] }],
    });
    const cam = parsed.beats[0].camera;
    expect(cam.focalLengthMm).toBe(35);
    expect(cam.move).toBe('static');
    expect(cam.moveAmount).toBe(0.5);
    expect(cam.focusDistance).toBe(0.5);
    expect(cam.aperture).toBe(8);
  });

  it('static is identity; pushIn grows; pullOut opens wide; dollyZoom stretches the lens', () => {
    const doc = film();
    const beat = doc.beats[0];
    expect(evaluateCameraMove(beat, 2)).toEqual({ scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 });
    beat.camera = { ...beat.camera, move: 'pushIn', moveAmount: 0.8 };
    expect(evaluateCameraMove(beat, 0).scaleMul).toBeCloseTo(1, 3);
    expect(evaluateCameraMove(beat, 4).scaleMul).toBeGreaterThan(1.15);
    beat.camera = { ...beat.camera, move: 'pullOut' };
    expect(evaluateCameraMove(beat, 0).scaleMul).toBeGreaterThan(1.15);
    expect(evaluateCameraMove(beat, 4).scaleMul).toBeCloseTo(1, 3);
    beat.camera = { ...beat.camera, move: 'dollyZoom' };
    const dz = evaluateCameraMove(beat, 4);
    expect(dz.scaleMul).toBeGreaterThan(1.1);
    expect(dz.focalMul).toBeGreaterThan(1.3);
    beat.camera = { ...beat.camera, move: 'handheld' };
    const h1 = evaluateCameraMove(beat, 1.37);
    const h2 = evaluateCameraMove(beat, 1.37);
    expect(h1).toEqual(h2);
    expect(Math.abs(h1.txPct)).toBeLessThan(1.6);
  });

  it('lens math: longer focal = narrower view = larger perspective distance', () => {
    expect(focalToPerspectivePx(24, 900)).toBeLessThan(focalToPerspectivePx(85, 900));
    expect(focalVerticalFovDeg(35)).toBeGreaterThan(35);
    expect(focalVerticalFovDeg(35)).toBeLessThan(40);
    expect(focalVerticalFovDeg(135)).toBeLessThan(focalVerticalFovDeg(24));
  });

  it('depth of field: wide aperture blurs more than stopped-down; dof 0 is sharp', () => {
    const doc = film();
    const beat = doc.beats[0];
    beat.camera = { ...beat.camera, dof: 0.8, aperture: 1.4, focusDistance: 0.3 };
    const wide = cameraFocusBlur(beat);
    beat.camera = { ...beat.camera, aperture: 11 };
    const stopped = cameraFocusBlur(beat);
    expect(wide.backgroundBlurPx).toBeGreaterThan(stopped.backgroundBlurPx);
    expect(wide.backgroundBlurPx).toBeGreaterThan(3);
    beat.camera = { ...beat.camera, dof: 0 };
    expect(cameraFocusBlur(beat).backgroundBlurPx).toBe(0);
  });
});

describe('Camera floor + agent access', () => {
  it('deals a pro move per beat when every camera is static; never overrides an authored move', () => {
    const doc = film();
    const floor = applyMotionFloor(doc, draftCreativeBrief(doc, 'explain APIs simply'));
    expect(floor.cameraMovesDealt).toBe(3);
    expect(floor.doc.beats.every((beat) => beat.camera.move !== 'static')).toBe(true);

    const authored = film();
    authored.beats[1].camera = { ...authored.beats[1].camera, move: 'handheld', moveAmount: 0.7 };
    const floor2 = applyMotionFloor(authored, draftCreativeBrief(authored, 'explain APIs simply'));
    expect(floor2.cameraMovesDealt).toBe(0);
    expect(floor2.doc.beats[1].camera.move).toBe('handheld');
  });

  it('executor proof: patchBeat writes the full pro rig', () => {
    const doc = applyStudioEdits(film(), [{ operation: 'patchBeat', targetIds: ['b1'], options: { patch: {
      camera: { preset: 'isometricLeft', focalLengthMm: 85, move: 'pushIn', moveAmount: 0.7, focusDistance: 0.3, aperture: 2.8, dof: 0.7 },
    } } }]);
    const cam = doc.beats[0].camera;
    expect(cam.focalLengthMm).toBe(85);
    expect(cam.move).toBe('pushIn');
    expect(cam.aperture).toBe(2.8);
  });

  it('OpenUI compile: CameraShot carries lens + move into the beat; snapshot exposes them', () => {
    const base = motionDocSchema.parse({ title: 'Blank', beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, layers: [] }] });
    const compiled = compileOpenUILangToDoc({
      rawModelOutput: [
        'cfg = StageConfig("9:16", "2.5dSpatial", "obsidianInk", "shader", "volumetricGodRays", "geometricModern", "silent", 110, false)',
        'c1 = CameraShot("isometricLeft", 4, -8, 0, 1.05, 0.3, 85, "pushIn", 0.6, 0.4, 2.8)',
        'l1 = TextLayer("Lens test", "hero", 50, 22, 80, "center", 6, "primary", "wordBlurRise")',
        'b1 = Beat("hook", 3.5, [l1], "blurCrossfade", c1, "A lens test.")',
        'root = MotionVideo("Lens", cfg, [b1])',
      ].join('\n'),
      baseDoc: base,
      isPatch: false,
    });
    expect(compiled.ok).toBe(true);
    const cam = compiled.doc!.beats[0].camera;
    expect(cam.focalLengthMm).toBe(85);
    expect(cam.move).toBe('pushIn');
    expect(cam.aperture).toBe(2.8);
    const snapshot = buildSceneAwarenessSnapshot(compiled.doc!, null, null);
    expect(snapshot).toContain('pushIn');
    expect(snapshot).toContain('85');
  });
});

describe('Text contrast guard (the washed-out label in the owner screenshots)', () => {
  it('keeps an explicit custom text color literal instead of auto-contrasting it against the wrong surface', () => {
    const doc = film();
    const beat = doc.beats[0];
    const palette = resolveAccessibleStagePalette(doc, beat);
    expect(resolveTextLayerColor({ colorTone: 'custom', customColor: '#FFFFFF' }, palette)).toBe('#FFFFFF');
    expect(resolveTextLayerColor({ colorTone: 'custom', customColor: '#241B4D' }, palette)).toBe('#241B4D');
    expect(resolveTextLayerColor({ colorTone: 'secondary' }, palette)).toBe(palette.fgSecondary);
  });

  it('near-white custom text on an ivory stage is pulled to a legible ink; valid colors pass through', () => {
    const fixed = ensureMinContrast('#FFF8EC', '#F7F1E3', 3.1);
    expect(contrastRatio(fixed, '#F7F1E3')).toBeGreaterThanOrEqual(3.1);
    expect(ensureMinContrast('#1E2430', '#F7F1E3', 3.1)).toBe('#1E2430');
  });
});
