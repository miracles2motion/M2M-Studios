// v0.12.08 torture-test V2 bug fixes (m2m-v01207-stress-test-v2-9x16.json repro brief).
// Covers each fix with a regression test:
//   BUG1 textRangeAnimator charWave/shape:"triangle" settles every unit to
//        opacity 1 + neutral offsets after the entrance window (Stage + export
//        share evaluateUnitPoses) — full visible ink at durationSec×0.5/×0.9.
//   BUG2 shapeKind:"particleBurst" (confettiPop + particleConfig) draws its
//        particles in Canvas/Storyboard/MP4 export, honoring triggerAtPct,
//        colors, sizeScale and layerRole:"decoration".
//   BUG3 vectorNonScalingStroke: true renders constant authored width, false
//        scales proportionally with layer scale — pixel parity Stage & Canvas.
//   BUG4 camera.camera2dPath takes precedence over move:"static" and applies
//        (interpolated zoom/pan/rot) in Canvas/Storyboard/MP4 export.
//   BUG5 Sheet3D + symmetry mirror: geometry flips across the hinge (winding
//        restored), authored root edge kept, no coplanar overlap, sheets do not
//        receive shadow maps, curve tessellation >= 24, framing fills widthPct.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { evaluateUnitPoses, resolveTextRangeParams } from '../text/textRangeAnimator';
import { computeParticles2D } from '../stage/particle2dEngine';
import { paintVectorCanvas, vectorSvgMarkup } from '../vector/vectorRendering';
import {
  expandThingDefinitionParts,
  motionDocSchema,
  type MotionDoc,
  type StageLayer,
  type ThingDefinition,
} from '../types/motionDoc';
import { renderMotionDocSubframeToCtx } from '../export/videoExportEngine';
import { cameraWantsPlane2d } from '../stage/cameraEvaluator';
import { hasVolumetric3dBeat } from '../stage/three/renderPlanes3d';
import { StageLayerVisual } from '../stage/StageViewport';
import {
  PROCEDURAL_GEOMETRY_BUDGET,
  buildSheetGeometry,
} from '../stage/three/proceduralGeometry3d';
import { buildProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';

const W = 1080;
const H = 1920;

function beatDoc(durationSec: number, layers: StageLayer[], beatExtra: Record<string, unknown> = {}): MotionDoc {
  return motionDocSchema.parse({
    formatVersion: 2,
    format: { kind: 'motionDoc', aspectRatio: '9:16', baseWidth: W, baseHeight: H, unit: 'px', fps: 30, audio: { enabled: false, source: 'none', volume: 0, fadeInSec: 0, fadeOutSec: 0 }, loop: { enabled: true, fadeInSec: 0.4, fadeOutSec: 0.6, mode: 'hold' } },
    palette: { tokens: [{ id: 'ink', hex: '#E9E7DE' }] },
    typographyPresets: [], textPresets: [], backgroundLayers: [],
    beats: [{ id: 'beat-1', role: 'hook', order: 1, durationSec, layers, ...beatExtra }],
    globalLayers: [], componentInstances: [],
  });
}

// --- BUG 1 -------------------------------------------------------------------

const HERO_PARAMS = resolveTextRangeParams({
  textRangeAnimator: { preset: 'charWave', endPct: 0.4 },
} as unknown as StageLayer)!;

describe('BUG1: textRangeAnimator triangle settles to full visible ink', () => {
  const TOTAL = 14;
  const DURATION = 2.4;

  it('every unit is fully visible + neutral at durationSec×0.5 and ×0.9', () => {
    for (const frac of [0.5, 0.9]) {
      const poses = evaluateUnitPoses(TOTAL, HERO_PARAMS, frac * DURATION, DURATION);
      expect(poses).toHaveLength(TOTAL);
      for (const pose of poses) {
        expect(pose.opacity).toBe(1);
        expect(pose.dyEm).toBe(0);
        expect(pose.blurPx).toBe(0);
        expect(pose.scale).toBe(1);
        expect(pose.rotationDeg).toBe(0);
      }
    }
  });

  it('triangle stays a transient wave: hidden at t=0, in flight mid-window', () => {
    const start = evaluateUnitPoses(TOTAL, HERO_PARAMS, 0, DURATION);
    expect(start.every((p) => p.opacity === 0)).toBe(true);
    const mid = evaluateUnitPoses(TOTAL, HERO_PARAMS, 0.5, DURATION); // g ≈ 0.21
    expect(mid.some((p) => p.opacity === 1)).toBe(true); // early units settled
    expect(mid.some((p) => p.opacity > 0 && p.opacity < 1)).toBe(true); // cascade in flight
    expect(mid.some((p) => p.dyEm > 0)).toBe(true); // rise accent still waving
  });

  it('Stage renders the hero title with zero hidden spans after the window', () => {
    const doc = beatDoc(4, [
      {
        id: 'b6-hero', kind: 'text', role: 'hook',
        text: 'WINGS THAT THINK', textPreset: 'hook',
        x: 50, y: 30, widthPct: 84, heightScale: 1, rotationDeg: 0, opacity: 1,
        z: 20, entrance: 'none', entranceDurationSec: DURATION,
        fill: '#FFFFFF', textFill: '#E9E7DE', stroke: 'none', strokeWidth: 0,
        fontFamily: 'Inter', fontWeight: 400, fontSize: 15, align: 'left', lineHeight: 1.35,
        textRangeAnimator: { preset: 'charWave', endPct: 0.4 },
        motionKeyframes: [{ id: 'k-track', timeSec: 0.6, channel: 'letterSpacingEm', value: 0.06, easing: 'linear' }],
        states: [{ atSec: 0, durationSec: 0.3, fontAxisWeight: 800 }],
      } as unknown as StageLayer,
    ]);
    const layer = doc.beats[0].layers[0];
    const palette = { bg: '#000', fg: '#fff', fgSoft: '#aaa', fgAccent: '#f55', accent: '#f55', secondary: '#5de', isDarkStage: true } as never;
    const renderAt = (localTimeSec: number) =>
      renderToStaticMarkup(
        <StageLayerVisual layer={layer} doc={doc} palette={palette} mu={8} localTimeSec={localTimeSec} localProgress={localTimeSec / 4} isPlaying={true} isEditing={false} siblings={doc.beats[0].layers} />
      );
    // 0.5 × entranceDurationSec and 0.9 × entranceDurationSec: full visible ink.
    for (const t of [DURATION * 0.5, DURATION * 0.9]) {
      const markup = renderAt(t);
      expect(markup).not.toMatch(/opacity:\s*0(?![.\d])/);
      expect(markup).toMatch(/opacity:\s*1(?![.\d])/);
    }
    // Sensitivity control: inside the window some spans are still hidden.
    expect(renderAt(0.2)).toMatch(/opacity:\s*0(?![.\d])/);
  });
});

// --- BUG 2 -------------------------------------------------------------------

const CONFETTI_COLORS = ['#FF4D6D', '#FFD166', '#06D6A0'];

function confettiLayer(): StageLayer {
  return {
    id: 'b6-confetti', kind: 'shape', shapeKind: 'particleBurst',
    x: 50, y: 42, widthPct: 46, heightScale: 1, rotationDeg: 0, opacity: 1,
    z: 30, entrance: 'none', layerRole: 'decoration',
    particleConfig: {
      preset: 'confettiPop', count: 46, seed: 77, spread: 1.6,
      triggerAtPct: 0.22, gravity: 0.42, colors: CONFETTI_COLORS, sizeScale: 2.0,
    },
  } as unknown as StageLayer;
}

interface FillLog {
  texts: Array<{ text: string; fillStyle: string }>;
  rects: Array<{ x: number; y: number; w: number; h: number }>;
  fills: string[];
  scales: Array<[number, number]>;
  translates: Array<[number, number]>;
}

function newFillLog(): FillLog {
  return { texts: [], rects: [], fills: [], scales: [], translates: [] };
}

function makeLogCtx(log: FillLog): CanvasRenderingContext2D {
  const state: Record<string, unknown> = {
    fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over',
    lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic', letterSpacing: '0px',
    shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, filter: 'none',
    font: '10px sans-serif',
  };
  const stack: Array<Record<string, unknown>> = [];
  return new Proxy(state, {
    get(target, prop: string) {
      if (prop === 'canvas') return { width: W, height: H };
      if (prop === 'save') return () => { stack.push({ ...target }); };
      if (prop === 'restore') return () => { if (stack.length) Object.assign(target, stack.pop()!); };
      if (prop === 'translate') return (x: number, y: number) => { log.translates.push([x, y]); };
      if (prop === 'rotate') return () => {};
      if (prop === 'scale') return (x: number, y: number) => { log.scales.push([x, y]); };
      if (prop === 'transform' || prop === 'setTransform') return () => {};
      if (prop === 'drawImage') return () => {};
      if (prop === 'fillText') return (text: string) => { log.texts.push({ text: String(text), fillStyle: String(target.fillStyle) }); };
      if (prop === 'measureText') return (text: string) => ({ width: String(text).length * 8 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop: () => {} });
      if (prop === 'roundRect' || prop === 'rect') return (x: number, y: number, w: number, h: number) => { log.rects.push({ x, y, w, h }); };
      if (prop === 'clip') return () => {};
      if (prop === 'fill') return () => { log.fills.push(String(target.fillStyle)); };
      if (prop === 'beginPath' || prop === 'closePath' || prop === 'moveTo' || prop === 'lineTo' || prop === 'arc' || prop === 'stroke' || prop === 'clearRect' || prop === 'fillRect' || prop === 'putImageData' || prop === 'setLineDash') return () => {};
      if (prop === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
      if (prop === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop: string, value) { target[prop] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

let originalGetContext: unknown;
const pooledLogs: FillLog[] = [];

beforeAll(() => {
  originalGetContext = (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext;
  (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const log = newFillLog();
    pooledLogs.push(log);
    return makeLogCtx(log);
  };
});
afterEach(() => { pooledLogs.length = 0; });
afterAll(() => { (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext = originalGetContext; });

describe('BUG2: shapeKind particleBurst draws confetti in Canvas/Storyboard/MP4 export', () => {
  const D = 6;

  it('evaluator keeps confettiPop alive from triggerAtPct through beat end', () => {
    const layer = confettiLayer();
    const boxW = (46 / 100) * W;
    const boxH = 80;
    expect(computeParticles2D(layer, 1.0, D, boxW, boxH)).toHaveLength(0); // pre-trigger
    for (const frac of [0.48, 0.8]) {
      const parts = computeParticles2D(layer, frac * D, D, boxW, boxH);
      expect(parts.length).toBeGreaterThan(0);
      const colored = parts.filter((p) => p.color && CONFETTI_COLORS.includes(p.color));
      expect(colored.length).toBeGreaterThan(0); // authored colors honored
      expect(Math.max(...parts.map((p) => p.r))).toBeGreaterThan(2); // sizeScale honored
    }
  });

  it('export subframe draws confetti strips at Mid (48%) and Settled (80%)', async () => {
    const doc = beatDoc(D, [confettiLayer()]);
    const render = async (timeSec: number) => {
      const log = newFillLog();
      await renderMotionDocSubframeToCtx({ ctx: makeLogCtx(log), doc, timeSec, width: W, height: H, skipBackground: true });
      return log;
    };
    const before = await render(1.0); // triggerAtPct 0.22 × 6s = 1.32s
    expect(before.rects).toHaveLength(0);
    expect(before.fills).toHaveLength(0);
    for (const timeSec of [0.48 * D, 0.8 * D]) {
      const log = await render(timeSec);
      expect(log.rects.length + log.fills.length).toBeGreaterThan(0);
      expect(log.fills.some((c) => CONFETTI_COLORS.includes(c))).toBe(true);
    }
  });
});

// --- BUG 3 -------------------------------------------------------------------

function makeStrokeCtx() {
  const widths: number[] = [];
  let scale: [number, number] = [1.85, 1.85]; // outer layer scale of the repro
  const stack: Array<[number, number]> = [];
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() { stack.push([scale[0], scale[1]]); },
    restore() { const s = stack.pop(); if (s) scale = s; },
    rotate() {},
    scale(x: number, y: number) { scale = [scale[0] * x, scale[1] * y]; },
    translate() {},
    setLineDash() {},
    fill() {},
    stroke(this: { lineWidth: number }) { widths.push(this.lineWidth * scale[0]); },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, widths };
}

describe('BUG3: vectorNonScalingStroke semantics + Stage/Canvas pixel parity', () => {
  const baseLayer = (nonScaling: boolean): StageLayer =>
    motionDocSchema.parse({
      formatVersion: 2,
      format: { kind: 'motionDoc', aspectRatio: '9:16', baseWidth: W, baseHeight: H, unit: 'px', fps: 30, audio: { enabled: false, source: 'none', volume: 0, fadeInSec: 0, fadeOutSec: 0 }, loop: { enabled: true, fadeInSec: 0.4, fadeOutSec: 0.6, mode: 'hold' } },
      palette: { tokens: [{ id: 'ink', hex: '#E9E7DE' }] },
      typographyPresets: [], textPresets: [], backgroundLayers: [],
      beats: [{
        id: 'beat-1', role: 'hook', order: 1, durationSec: 2, layers: [{
          id: nonScaling ? 'b2-stroke-nonscale' : 'b2-stroke-scaled',
          kind: 'vector', vectorPrimitive: 'path', vectorPathData: 'M10 10 L90 50',
          vectorViewBox: '0 0 100 60',
          vectorFill: { kind: 'none' },
          vectorStroke: { kind: 'solid', color: '#FFFFFF', secondaryColor: '#FFFFFF', angleDeg: 0, opacity: 1 },
          vectorStrokeWidth: 3, vectorNonScalingStroke: nonScaling,
          x: 50, y: 50, widthPct: 20, heightScale: 1, scale: 1.85, rotationDeg: 0,
          z: 10, entrance: 'none',
        }],
      }],
      globalLayers: [], componentInstances: [],
    }).beats[0].layers[0];

  const authoredWidth = 3;
  const layerScale = 1.85;
  const viewBoxScale = (W * 0.2) / 100; // widthPct 20 → 216px box over a 100-wide viewBox

  it('Stage markup: true pre-divides the layer scale, false keeps authored width', () => {
    const trueMarkup = vectorSvgMarkup(baseLayer(true), 1, 'stroke-true');
    expect(trueMarkup).toContain('vector-effect="non-scaling-stroke"');
    const trueWidth = Number(/stroke-width="([\d.]+)"/.exec(trueMarkup)![1]);
    // vector-effect cancels the viewBox CTM; the CSS layer scale multiplies back —
    // final rendered px = pre-divided width × layer scale = authored width.
    expect(trueWidth * layerScale).toBeCloseTo(authoredWidth, 1);

    const falseMarkup = vectorSvgMarkup(baseLayer(false), 1, 'stroke-false');
    expect(falseMarkup).not.toContain('vector-effect="non-scaling-stroke"');
    const falseWidth = Number(/stroke-width="([\d.]+)"/.exec(falseMarkup)![1]);
    expect(falseWidth).toBe(authoredWidth); // scales with viewBox + layer scale on render
  });

  it('Canvas export: true renders constant authored px, false scales proportionally', () => {
    vi.stubGlobal('Path2D', class { constructor(public data: string) {} });
    const trueRun = makeStrokeCtx();
    paintVectorCanvas(trueRun.ctx, baseLayer(true), W * 0.2, W * 0.2 * 0.6, 1, '#FFFFFF', 0, layerScale);
    const falseRun = makeStrokeCtx();
    paintVectorCanvas(falseRun.ctx, baseLayer(false), W * 0.2, W * 0.2 * 0.6, 1, '#FFFFFF', 0, layerScale);

    expect(trueRun.widths[0]).toBeCloseTo(authoredWidth, 1); // invariant vs layer scale + viewBox
    expect(falseRun.widths[0]).toBeCloseTo(authoredWidth * viewBoxScale * layerScale, 1); // proportional
    expect(trueRun.widths[0]).toBeLessThan(falseRun.widths[0]); // true <= scaled when scale > 1
    vi.unstubAllGlobals();
  });

  it('Stage & Canvas agree on the true (non-scaling) rendered width', () => {
    const markup = vectorSvgMarkup(baseLayer(true), 1, 'stroke-parity');
    const stagePx = Number(/stroke-width="([\d.]+)"/.exec(markup)![1]) * layerScale;
    vi.stubGlobal('Path2D', class { constructor(public data: string) {} });
    const run = makeStrokeCtx();
    paintVectorCanvas(run.ctx, baseLayer(true), W * 0.2, W * 0.2 * 0.6, 1, '#FFFFFF', 0, layerScale);
    vi.unstubAllGlobals();
    expect(stagePx).toBeCloseTo(run.widths[0], 1);
    expect(stagePx).toBeCloseTo(authoredWidth, 1);
  });
});

// --- BUG 4 -------------------------------------------------------------------

describe('BUG4: camera2dPath applies in Canvas/Storyboard/MP4 export', () => {
  it('interpolates zoom 1.42 / panY 10 / rotY -4 despite move:"static"', async () => {
    const doc = beatDoc(4, [], {
      camera: {
        move: 'static', moveAmount: 0, moveEasing: 'easeInOut',
        pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, focalLengthMm: 35,
        camera2dPath: [
          { atPct: 0 },
          { atPct: 0.45, zoom: 1.42, panXPct: 0, panYPct: 10, rotYDeg: -4, easing: 'easeInOut' },
        ],
      },
    });
    const log = newFillLog();
    await renderMotionDocSubframeToCtx({ ctx: makeLogCtx(log), doc, timeSec: 0.48 * 4, width: W, height: H, skipBackground: true });
    // The camera plane gate must open on the path frame: scale ≈ zoom × cos(rotY).
    expect(log.scales.some(([sx, sy]) => Math.abs(sx - 1.42) < 0.06 && Math.abs(sy - 1.42) < 0.06)).toBe(true);
    // panYPct 10 → translate to height×(0.5 + 0.10).
    expect(log.translates.some(([, ty]) => Math.abs(ty - H * 0.6) < 1)).toBe(true);
  });

  // Pixel-diff repro (user report): Storyboard Intro/Mid/Settled frames were
  // byte-identical ([0,0,0] diff) — the headline never zoomed toward 1.42×.
  // Cause: a model3d layer without a renderable source (missing CustomGlb)
  // volumetric-ized the export gate only (export checked bare `kind ===
  // 'model3d'`, Stage checked model3dHasRenderableSource), so Stage's DOM
  // plane zoomed while the Canvas/Storyboard/MP4 path stayed transform-free.
  // Both surfaces now share hasVolumetric3dBeat + cameraWantsPlane2d.
  const CAMERA_2DPATH = {
    move: 'static', moveAmount: 0, moveEasing: 'easeInOut',
    pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, focalLengthMm: 35,
    camera2dPath: [
      { atPct: 0 },
      { atPct: 0.45, zoom: 1.42, panXPct: 0, panYPct: 10, rotYDeg: -4, easing: 'easeInOut' },
    ],
  };

  it('Storyboard stops Intro/Mid/Settled zoom despite a sourceless model3d layer', async () => {
    const doc = beatDoc(4, [
      {
        id: 'b4-missing-model', kind: 'model3d', assembly3d: 'CustomGlb',
        x: 50, y: 70, widthPct: 40, scale: 1, heightScale: 1,
        rotationDeg: 0, opacity: 1, z: 20, entrance: 'none',
      } as unknown as StageLayer,
    ], { camera: CAMERA_2DPATH });
    // Storyboard stop fractions: Intro 0.18, Mid 0.55, Settled 0.88.
    for (const p of [0.18, 0.55, 0.88]) {
      const log = newFillLog();
      await renderMotionDocSubframeToCtx({ ctx: makeLogCtx(log), doc, timeSec: 4 * p, width: W, height: H, skipBackground: true });
      const camScale = log.scales.find(([sx, sy]) => sx > 1.05 && Math.abs(sx - sy) < 0.01);
      expect(camScale, `camera plane scale missing at storyboard stop p=${p}`).toBeTruthy();
      if (p > 0.45) {
        // Past the last path stop the plane holds zoom 1.42 (× cos(rotY·0.6)).
        expect(camScale![0]).toBeGreaterThan(1.38);
        expect(camScale![0]).toBeLessThan(1.45);
      } else {
        // Intro interpolates toward 1.42 — not yet at full zoom, not identity.
        expect(camScale![0]).toBeLessThan(1.38);
      }
    }
  });

  it('shared gates: static + camera2dPath opens the plane; sourceless model3d is not volumetric', () => {
    const plain = beatDoc(1, []);
    const beat = plain.beats[0];
    const identityFrame = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };
    // Camera plane wants: non-2.5d static camera alone → no plane…
    expect(cameraWantsPlane2d({
      renderMode: '2dMinimal', camera: beat.camera, camPitch: 0, camYaw: 0, camRoll: 0, camZoom: 1, camMoveFrame: identityFrame,
    })).toBe(false);
    // …but camera2dPath's interpolated frame (static move) opens it, matching
    // evaluateCameraMove taking precedence over move:"static".
    expect(cameraWantsPlane2d({
      renderMode: '2dMinimal', camera: beat.camera, camPitch: 0, camYaw: 0, camRoll: 0, camZoom: 1,
      camMoveFrame: { scaleMul: 1.42, txPct: 0, tyPct: 10, rotYAddDeg: -4, focalMul: 1 },
    })).toBe(true);
    expect(cameraWantsPlane2d({
      renderMode: '2.5dSpatial', camera: beat.camera, camPitch: 0, camYaw: 0, camRoll: 0, camZoom: 1, camMoveFrame: identityFrame,
    })).toBe(true);

    const sourcelessModel = {
      id: 'missing-glb', kind: 'model3d', assembly3d: 'CustomGlb',
      x: 50, y: 70, widthPct: 40, scale: 1, heightScale: 1,
      rotationDeg: 0, opacity: 1, z: 20, entrance: 'none',
    } as unknown as StageLayer;
    const withMissing = beatDoc(1, [sourcelessModel]);
    expect(hasVolumetric3dBeat(withMissing, withMissing, withMissing.beats[0])).toBe(false);
    const withRenderable = beatDoc(1, [{ ...sourcelessModel, assembly3d: 'Primitive3D' } as unknown as StageLayer]);
    expect(hasVolumetric3dBeat(withRenderable, withRenderable, withRenderable.beats[0])).toBe(true);
    const silhouette = motionDocSchema.parse({
      formatVersion: 2,
      format: { kind: 'motionDoc', aspectRatio: '9:16', baseWidth: W, baseHeight: H, unit: 'px', fps: 30, audio: { enabled: false, source: 'none', volume: 0, fadeInSec: 0, fadeOutSec: 0 }, loop: { enabled: true, fadeInSec: 0.4, fadeOutSec: 0.6, mode: 'hold' } },
      palette: { tokens: [{ id: 'ink', hex: '#E9E7DE' }] },
      typographyPresets: [], textPresets: [], backgroundLayers: [],
      background: { flatSilhouetteMode: true },
      beats: [{ id: 'b1', role: 'hook', order: 1, durationSec: 1, layers: [] }],
      globalLayers: [], componentInstances: [],
    });
    expect(hasVolumetric3dBeat(silhouette, silhouette, silhouette.beats[0])).toBe(true);
  });
});

// --- BUG 5 -------------------------------------------------------------------

const WING_PATH = 'M 0 0 C 32 -44 92 -38 96 6 C 98 34 52 44 0 18 Z';
const CIRCLE_PATH = 'M 0 50 C 0 22.4 22.4 0 50 0 C 77.6 0 100 22.4 100 50 C 100 77.6 77.6 100 50 100 C 22.4 100 0 77.6 0 50 Z';

const wingThing: ThingDefinition = {
  id: 'kinetic-wing-turbine',
  name: 'Kinetic Wing Turbine',
  defaultSlots: {},
  parts: [{
    id: 'wing',
    kind: 'Sheet3D',
    pivot: [0, 0, 0],
    position: [0.05, 0.08, 0],
    scale: [1, 1, 1],
    geometryPathData: WING_PATH,
    extrudeDepth: 0,
    doubleSided: true,
    symmetry: { kind: 'mirror', axis: 'x' },
  }],
};

function wingGroupLayer(): StageLayer {
  const parts = expandThingDefinitionParts(wingThing);
  return motionDocSchema.parse({
    formatVersion: 2,
    format: { kind: 'motionDoc', aspectRatio: '9:16', baseWidth: W, baseHeight: H, unit: 'px', fps: 30, audio: { enabled: false, source: 'none', volume: 0, fadeInSec: 0, fadeOutSec: 0 }, loop: { enabled: true, fadeInSec: 0.4, fadeOutSec: 0.6, mode: 'hold' } },
    palette: { tokens: [{ id: 'ink', hex: '#E9E7DE' }] },
    typographyPresets: [], textPresets: [], backgroundLayers: [],
    beats: [{
      id: 'beat-5', role: 'mechanism', order: 5, durationSec: 3,
      layers: [{
        id: 'b5-wing-hero', kind: 'model3d', assembly3d: 'Group3D',
        parts3d: parts,
        x: 50, y: 50, widthPct: 72, scale: 1.15, heightScale: 1,
        rotationDeg: 0, opacity: 1, z: 30, entrance: 'none', castShadow3d: true,
      }],
    }],
    globalLayers: [], componentInstances: [],
  }).beats[0].layers[0];
}

describe('BUG5: Sheet3D mirror symmetry + sheet shading/tessellation', () => {
  it('expansion tags the mirror copy with mirrorAxis and negates its position', () => {
    const parts = expandThingDefinitionParts(wingThing);
    expect(parts).toHaveLength(2);
    expect(parts[0].mirrorAxis).toBeUndefined();
    expect(parts[1].mirrorAxis).toBe('x');
    expect(parts[1].position?.[0]).toBeCloseTo(-0.05, 6);
    // Survives a full schema round-trip (docs are re-parsed on import/export).
    const parsed = wingGroupLayer();
    expect((parsed as unknown as { parts3d: Array<{ mirrorAxis?: string }> }).parts3d[1].mirrorAxis).toBe('x');
  });

  it('sheet fit keeps the authored root edge (positive-side SVG coords stay positive)', () => {
    const geometry = buildSheetGeometry(WING_PATH);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.min.x).toBeGreaterThanOrEqual(-1e-3); // hinge at x=0 not re-centred
    expect(box.max.x).toBeCloseTo(PROCEDURAL_GEOMETRY_BUDGET.fitSize, 3); // still size-normalized
    geometry.dispose();
  });

  it('curve tessellation floors at 24 segments (no faceted curve edges)', () => {
    const low = buildSheetGeometry(CIRCLE_PATH, 0, 8);
    const high = buildSheetGeometry(CIRCLE_PATH, 0, 24);
    expect(low.getAttribute('position').count).toBeGreaterThan(100);
    expect(low.getAttribute('position').count).toBe(high.getAttribute('position').count);
    low.dispose();
    high.dispose();
  });

  it('mirrored wing flips across the hinge: disjoint halves, outward normals, no overlap', () => {
    const layer = wingGroupLayer();
    const group = buildProceduralForegroundGroup(layer);
    const meshes: THREE.Mesh[] = [];
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.groupPartId) meshes.push(mesh);
    });
    const orig = meshes.find((m) => m.userData.groupPartId === 'wing');
    const mirror = meshes.find((m) => m.userData.groupPartId === 'wing_mirror');
    expect(orig).toBeTruthy();
    expect(mirror).toBeTruthy();

    orig!.geometry.computeBoundingBox();
    mirror!.geometry.computeBoundingBox();
    const ob = orig!.geometry.boundingBox!;
    const mb = mirror!.geometry.boundingBox!;

    // (a) authored root edge: original keeps positive-side SVG coords.
    expect(ob.min.x).toBeGreaterThanOrEqual(-1e-3);
    // (b) mirror is a true flip: negative side, disjoint from the original —
    // no coplanar overlap (Z-fighting) and the pair spans ~2× one wing.
    expect(mb.max.x).toBeLessThanOrEqual(1e-3);
    expect(mb.min.x).toBeLessThan(-0.8); // past the half-span, not overlapping
    expect(mb.max.x).toBeLessThanOrEqual(ob.min.x + 1e-3);
    expect(ob.max.x - mb.min.x).toBeGreaterThanOrEqual(1.6 * (ob.max.x - ob.min.x));

    // (b) winding restored: mirrored normals keep the original orientation.
    const origNz = orig!.geometry.getAttribute('normal').getZ(0);
    const mirrorNz = mirror!.geometry.getAttribute('normal').getZ(0);
    expect(Math.abs(origNz)).toBeGreaterThan(0.5);
    expect(Math.sign(mirrorNz)).toBe(Math.sign(origNz));

    // (c) zero-thickness sheets cast but never receive (shadow acne guard).
    expect(orig!.receiveShadow).toBe(false);
    expect(mirror!.receiveShadow).toBe(false);
    expect(orig!.castShadow).toBe(true);
    expect(mirror!.castShadow).toBe(true);
    group.traverse((obj) => (obj as THREE.Mesh).geometry?.dispose?.());
  });

  it('single top-level Sheet3D layer also skips receiveShadow', () => {
    const doc = beatDoc(2, [{
      id: 'sheet1', kind: 'model3d', assembly3d: 'Sheet3D',
      geometryPathData: WING_PATH, extrudeDepth: 0,
      x: 50, y: 50, widthPct: 60, scale: 1, heightScale: 1,
      rotationDeg: 0, opacity: 1, z: 10, entrance: 'none', castShadow3d: true,
    } as unknown as StageLayer]);
    const group = buildProceduralForegroundGroup(doc.beats[0].layers[0]);
    const meshes: THREE.Mesh[] = [];
    group.traverse((obj) => { const m = obj as THREE.Mesh; if (m.isMesh) meshes.push(m); });
    expect(meshes.length).toBeGreaterThan(0);
    expect(meshes[0].receiveShadow).toBe(false);
    expect(meshes[0].castShadow).toBe(true);
    group.traverse((obj) => (obj as THREE.Mesh).geometry?.dispose?.());
  });
});
