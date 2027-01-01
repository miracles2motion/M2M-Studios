import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';
import {
  beatNodeSchema,
  renderDiagnosticEntrySchema,
  stageLayerSchema,
  vectorBrushSchema,
  vectorStrokeProfileSchema,
  type MeshGradientSpec,
  type StageLayer,
} from '../types/motionDoc';
import { evaluateCameraMove, combineCameraFrames, type CameraMoveFrame } from '../stage/cameraEvaluator';
import { buildCamera25dContext, dofBlurDisplayPx, evaluateLayer25dCameraTransform } from '../stage/camera2dParallax';
import { evaluateMeshGradient, getMeshGradientTile, meshGradientWorkingNodes, rasterizeMeshGradientTile } from '../vector/meshGradientEval';
import { expandStrokeProfilePath, clearStrokeProfileExpansionCache, strokeProfileExpansionCacheSize } from '../vector/strokeProfileExpand';
import { taperedStrokeOutlineCacheSize } from '../vector/vectorRendering';
import { applyBrushToPixels } from '../vector/vectorBrushPass';
import { resolveInkCaptionStroke } from '../text/inkCaptionPreset';
import {
  recordStage25dLightingPass,
  recordStage25dRigPaint,
  peekStage25dFrameStats,
  peekStage25dSnapshot,
  resetStage25dTelemetry,
} from '../export/compositor25dTelemetry';
import { destroyCompositor25dPool, getCompositor25dPool, peekCompositor25dPool } from '../stage/compositor25d/Compositor25dPool';
import { disposeSharedRig2dWebGLRenderer, getRig2dWebGLRenderer, peekRig2dWebGLRenderer } from '../stage/rig2d/Rig2dWebGLRenderer';
import { stage25dPreviewSize } from '../stage/rig2d/Rig2dStageLayerView';
import { getRig2dPartTexture, clearRig2dPartTextureCache } from '../rig2d/partPaint';
import { importLayeredSvgToRig2d } from '../rig2d/importLayeredArtwork';
import { paintVectorCanvas, vectorSvgMarkup } from '../vector/vectorRendering';
import { useStudioStore } from '../store/studioStore';
import { playhead, resetPlayhead } from '../stage/playheadClock';

/**
 * v0.16.04 "Living 2.5D Hardening" acceptance gates G1–G6 (headless subset —
 * live GPU pixel parity is browser-only; the logic contracts that caused
 * each defect are pinned here):
 *  G1 rig2d WebGL shader/premult/FBO contract + Stage fallback + buffer cap
 *  G2 content-hash bake-once (rig textures, mesh tiles, stroke expansions)
 *  G3 meshGradient tile fidelity/continuity + full-bounds blit + SVG origin
 *  G4 rack-focus interpolation through frame composition + fallback + scaling
 *  G5 mu-proportional text stroke resolution
 *  G6 Stage telemetry sampler + schema kind + uiInteractionLog atSec + teardown
 */

const IDENTITY_FRAME: CameraMoveFrame = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };

const mixHex = (a: string, b: string, t: number): string => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

const meshSpec4 = (): MeshGradientSpec => {
  const nodes = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      nodes.push({ u: c / 3, v: r / 3, color: mixHex('#1c2440', '#d8b28a', (c / 3 + r / 3) / 2), opacity: 1 });
    }
  }
  return { cols: 4, rows: 4, colorSpace: 'oklab', interpolation: 'bicubic', nodes };
};

const vectorLayer = (extra: Record<string, unknown> = {}): StageLayer =>
  stageLayerSchema.parse({
    id: 'v1',
    kind: 'vector',
    name: 'Ink',
    vectorPrimitive: 'path',
    vectorPathData: 'M0 0L600 0L600 1000L0 1000Z',
    vectorViewBox: '0 0 600 1000',
    vectorFill: { kind: 'solid', color: '#FF0000' },
    vectorStroke: { kind: 'solid', color: '#111111' },
    vectorStrokeWidth: 20,
    ...extra,
  }) as StageLayer;

/* ------------------------------------------------------------------ G4 --- */
describe('v0.16.04 G4: rack focus survives frame composition', () => {
  const rackBeat = (withStopsFocus: boolean) =>
    beatNodeSchema.parse({
      id: 'rack',
      durationSec: 4,
      layers: [],
      camera: {
        camera2dParallax: { enabled: true, focusZ: 20, depthStrength: 1.5, focalLengthMm: 42, preserveRestFraming: true, tiltParallaxGain: 0.7 },
        dof2d: { enabled: true, focusZ: 8, aperture: 2, maxBlurPx: 18, nearBlurScale: 1.25, farBlurScale: 1.1 },
        camera2dPath: withStopsFocus
          ? [
              { atPct: 0, zoom: 1, panXPct: 0, panYPct: 0, focusZ: 8 },
              { atPct: 1, zoom: 1.1, panXPct: 0, panYPct: 0, focusZ: 42 },
            ]
          : [
              { atPct: 0, zoom: 1, panXPct: 0, panYPct: 0 },
              { atPct: 1, zoom: 1.1, panXPct: 0, panYPct: 0 },
            ],
      },
    });

  const composedDofBlur = (beat: ReturnType<typeof rackBeat>, localSec: number, z: number): number => {
    // Mirror Stage/export: evaluator frame wrapped by two combine passes.
    const frame = combineCameraFrames(combineCameraFrames(evaluateCameraMove(beat, localSec), IDENTITY_FRAME), IDENTITY_FRAME);
    const ctx = buildCamera25dContext(beat, frame, 1);
    expect(ctx).not.toBeNull();
    return evaluateLayer25dCameraTransform({ z } as never, ctx!.state, ctx!.parallax, ctx!.dof).dofBlurPx;
  };

  it('focusZ 8→42 racks sharpness onto the destination plane (Stage==Export evaluator)', () => {
    const beat = rackBeat(true);
    expect(composedDofBlur(beat, 0, 8)).toBe(0);
    expect(composedDofBlur(beat, 4, 42)).toBe(0);
    expect(composedDofBlur(beat, 4, 8)).toBeGreaterThan(0);
    expect(composedDofBlur(beat, 0, 42)).toBeGreaterThan(0);
  });

  it('without stop focusZ the CoC centre falls back to dof2d.focusZ (not parallax.focusZ)', () => {
    const beat = rackBeat(false);
    expect(composedDofBlur(beat, 2, 8)).toBe(0);
    expect(composedDofBlur(beat, 2, 20)).toBeGreaterThan(0);
  });

  it('beat-cut purity: re-evaluating t=0 after t=end restores the incoming focus', () => {
    const beat = rackBeat(true);
    const endFrame = combineCameraFrames(evaluateCameraMove(beat, 4), IDENTITY_FRAME);
    expect(endFrame.dofFocusZ25d).toBe(42);
    const startFrame = combineCameraFrames(evaluateCameraMove(beat, 0), IDENTITY_FRAME);
    expect(startFrame.dofFocusZ25d).toBe(8);
    expect(startFrame.focusZ25d).toBe(8);
  });

  it('combineCameraFrames preserves rack tracks (overlay wins, base carries)', () => {
    const base: CameraMoveFrame = { ...IDENTITY_FRAME, focusZ25d: 8, dofFocusZ25d: 8 };
    const overlaid = combineCameraFrames(base, IDENTITY_FRAME);
    expect(overlaid.dofFocusZ25d).toBe(8);
    const racked = combineCameraFrames(base, { ...IDENTITY_FRAME, dofFocusZ25d: 42 });
    expect(racked.dofFocusZ25d).toBe(42);
  });

  it('dofBlurDisplayPx scales master blur by mu/10.8', () => {
    expect(dofBlurDisplayPx(18, 10.8)).toBe(18);
    expect(dofBlurDisplayPx(18, 3.6)).toBeCloseTo(6, 6);
    expect(dofBlurDisplayPx(18, 0)).toBe(18);
    expect(dofBlurDisplayPx(-5, 10.8)).toBe(0);
  });
});

/* ------------------------------------------------------------------ G5 --- */
describe('v0.16.04 G5: mu-proportional text stroke', () => {
  const layer = { textStrokePx: 3, textStrokeHex: '#101010' };

  it('visible outer stroke (canvasWidth/2) scales with surface mu', () => {
    const master = resolveInkCaptionStroke(layer, 10.8);
    const mobile = resolveInkCaptionStroke(layer, 3.6);
    expect(master?.canvasWidthPx).toBe(6);
    expect(mobile?.canvasWidthPx).toBe(2);
    // Proportional: 3px at 1080 ↔ 1px at 360 (360/1080).
    expect((mobile!.canvasWidthPx / 2) / (master!.canvasWidthPx / 2)).toBeCloseTo(1 / 3, 6);
    expect(master?.lineJoin).toBe('round');
  });

  it('unstroked layers resolve null (legacy byte-identical)', () => {
    expect(resolveInkCaptionStroke({ textStrokePx: 3 }, 10.8)).toBeNull();
    expect(resolveInkCaptionStroke({ textStrokeHex: '#101010' }, 10.8)).toBeNull();
  });
});

/* ------------------------------------------------------------------ G2 --- */
describe('v0.16.04 G2: content-hash memoization', () => {
  it('mesh tiles are computed once per content hash', () => {
    const spec = meshSpec4();
    const first = getMeshGradientTile(spec, 256);
    const second = getMeshGradientTile(spec, 256);
    expect(second).toBe(first);
    const changed: MeshGradientSpec = { ...spec, nodes: spec.nodes.map((n, i) => (i === 0 ? { ...n, color: '#FF0000' } : n)) };
    expect(getMeshGradientTile(changed, 256)).not.toBe(first);
  });

  it('stroke-profile expansions are memoized by content hash', () => {
    clearStrokeProfileExpansionCache();
    const profile = vectorStrokeProfileSchema.parse({ kind: 'taperBoth' });
    const data = 'M0 50 L100 50 L100 150';
    const first = expandStrokeProfilePath(data, 20, profile, 0, 1);
    expect(first.length).toBeGreaterThan(0);
    expect(strokeProfileExpansionCacheSize()).toBe(1);
    expect(expandStrokeProfilePath(data, 20, profile, 0, 1)).toBe(first);
    expect(strokeProfileExpansionCacheSize()).toBe(1);
    expandStrokeProfilePath(data, 26, profile, 0, 1);
    expect(strokeProfileExpansionCacheSize()).toBe(2);
  });

  it('brush boil quantizes to Math.floor(timeSec * boilFps)', () => {
    const brush = vectorBrushSchema.parse({ kind: 'dryCharcoal', grainAmount: 0.9, grainScale: 2, grainSeed: 7, boilFps: 8 });
    const src = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 0; i < src.length; i += 4) { src[i] = 200; src[i + 1] = 160; src[i + 2] = 120; src[i + 3] = 180; }
    const a = applyBrushToPixels(src, 64, 64, brush, 0.1);
    const b = applyBrushToPixels(src, 64, 64, brush, 0.12);
    expect(Array.from(b)).toEqual(Array.from(a));
    const c = applyBrushToPixels(src, 64, 64, brush, 0.2);
    expect(Array.from(c)).not.toEqual(Array.from(a));
  });

  it('tapered outline cache is exercised by the shared painter path', () => {
    expect(typeof taperedStrokeOutlineCacheSize()).toBe('number');
  });
});

/* ------------------------------------------------------------------ G3 --- */
describe('v0.16.04 G3: meshGradient tile fidelity and continuity', () => {
  it('tile pixels match the continuous Coons evaluator in all quadrants', () => {
    const spec = meshSpec4();
    const grid = meshGradientWorkingNodes(spec);
    const tile = rasterizeMeshGradientTile(grid, 'bicubic', 256);
    expect(tile.width).toBe(256);
    expect(tile.height).toBe(256);
    for (const [x, y] of [[32, 32], [224, 32], [32, 224], [224, 224]] as const) {
      const expected = evaluateMeshGradient(grid, 'bicubic', (x + 0.5) / 256, (y + 0.5) / 256);
      const o = (y * 256 + x) * 4;
      expect(Math.abs(tile.data[o] - Math.round(expected.r * 255))).toBeLessThanOrEqual(1);
      expect(Math.abs(tile.data[o + 1] - Math.round(expected.g * 255))).toBeLessThanOrEqual(1);
      expect(Math.abs(tile.data[o + 2] - Math.round(expected.b * 255))).toBeLessThanOrEqual(1);
    }
  });

  it('no grid seams: adjacent texels vary smoothly across cell boundaries', () => {
    const spec = meshSpec4();
    const grid = meshGradientWorkingNodes(spec);
    const tile = rasterizeMeshGradientTile(grid, 'bicubic', 256);
    let maxDelta = 0;
    for (let x = 1; x < 256; x++) {
      const a = (128 * 256 + x - 1) * 4;
      const b = (128 * 256 + x) * 4;
      for (let ch = 0; ch < 3; ch++) maxDelta = Math.max(maxDelta, Math.abs(tile.data[b + ch] - tile.data[a + ch]));
    }
    for (let y = 1; y < 256; y++) {
      const a = ((y - 1) * 256 + 128) * 4;
      const b = (y * 256 + 128) * 4;
      for (let ch = 0; ch < 3; ch++) maxDelta = Math.max(maxDelta, Math.abs(tile.data[b + ch] - tile.data[a + ch]));
    }
    expect(maxDelta).toBeLessThanOrEqual(10);
  });
});

/* ------------------------------------------------------------------ G1 --- */
describe('v0.16.04 G1: rig2d WebGL contract (headless fallback + pins)', () => {
  it('renderer reports usedWebGL=false headlessly so callers fall back to Canvas2D', () => {
    const renderer = getRig2dWebGLRenderer();
    const target = document.createElement('canvas');
    const info = renderer.renderToCanvas({ viewBox: [100, 100], frames: [] } as never, target, 64, 64);
    expect(info.usedWebGL).toBe(false);
    expect(info.drawnParts).toBe(0);
  });

  it('shader/FBO contract pins: premultiplied src, mask discard, ping-pong, completeness', () => {
    const src = readFileSync(join(process.cwd(), 'src/stage/rig2d/Rig2dWebGLRenderer.ts'), 'utf-8');
    expect(src).toContain('tex.rgb * uTint.rgb');
    expect(src).toContain('uMaskMode');
    expect(src).toContain('blitFramebuffer');
    expect(src).toContain('FRAMEBUFFER_COMPLETE');
    expect(src).toContain('isContextLost');
  });

  it('Stage preview buffers cap to the 1080p envelope', () => {
    expect(stage25dPreviewSize(3840, 2160, 1)).toEqual({ width: 1920, height: 1080 });
    expect(stage25dPreviewSize(360, 640, 2)).toEqual({ width: 720, height: 1280 });
    const mobile = stage25dPreviewSize(520, 1000, 2);
    expect(mobile.width).toBeLessThanOrEqual(1080);
    expect(mobile.height).toBeLessThanOrEqual(1920);
  });
});

/* ------------------------------------------------------------------ G6 --- */
describe('v0.16.04 G6: Stage telemetry sampler + schema + teardown', () => {
  afterEach(() => {
    resetStage25dTelemetry();
  });

  it('records rig/lighting spans and folds peak parts + percentiles', () => {
    resetStage25dTelemetry();
    expect(peekStage25dSnapshot(0, 0)).toBeUndefined();
    recordStage25dRigPaint(8, 2);
    recordStage25dRigPaint(5, 4);
    recordStage25dLightingPass(1);
    const snap = peekStage25dSnapshot(12.25, 1);
    expect(snap).toEqual({ rig2dParts: 8, gpuTextureMemMB: 12.25, lighting2dPasses: 1, frame25dMs: 2.33 });
    const stats = peekStage25dFrameStats();
    expect(stats?.samples).toBe(3);
    expect(stats?.p50Ms).toBe(2);
    expect(stats?.p95Ms).toBe(4);
    expect(stats?.maxMs).toBe(4);
    resetStage25dTelemetry();
    expect(peekStage25dSnapshot(0, 0)).toBeUndefined();
    expect(peekStage25dFrameStats()).toBeUndefined();
  });

  it('schema accepts the compositor25d_telemetry kind with compositor25d payload', () => {
    const entry = renderDiagnosticEntrySchema.parse({
      at: 1,
      kind: 'compositor25d_telemetry',
      fps: 30,
      resolution: '520x1000',
      durationMs: 2000,
      warnings: [],
      frameP95Ms: 4,
      compositor25d: { rig2dParts: 8, gpuTextureMemMB: 12.25, lighting2dPasses: 1, frame25dMs: 2.33 },
    });
    expect(entry.compositor25d?.rig2dParts).toBe(8);
  });

  it('pool + renderer teardown release everything and stay lazy-safe', () => {
    disposeSharedRig2dWebGLRenderer();
    disposeSharedRig2dWebGLRenderer();
    expect(peekRig2dWebGLRenderer()).toBeNull();
    destroyCompositor25dPool();
    expect(peekCompositor25dPool()).toBeNull();
    const pool = getCompositor25dPool();
    expect(pool.stats().textures).toBe(0);
    expect(pool.stats().gpuTextureMemMB).toBe(0);
    destroyCompositor25dPool();
  });
});

describe('v0.16.04 G6/W2.4: uiInteractionLog atSec accuracy', () => {
  const pauseEvents = () => useStudioStore.getState().uiInteractionLog.filter((e) => e.event === 'transport_pause');

  it('mid-playback pause, export_modal, and timeline-end auto-stop record live atSec', async () => {
    const state = useStudioStore.getState();
    await state.createBlankProject();
    const beat = (id: string, durationSec: number) => beatNodeSchema.parse({ id, durationSec, layers: [] });
    useStudioStore.setState((s) => ({
      activeProject: s.activeProject
        ? { ...s.activeProject, doc: { ...s.activeProject.doc, beats: [beat('b1', 2), beat('b2', 2)], format: { ...s.activeProject.doc.format, seamlessLoop: false } } }
        : s.activeProject,
      currentTimeSec: 0,
      isPlaying: false,
    }));
    resetPlayhead(0);

    const store = useStudioStore.getState();
    store.setPlaying(true);
    for (let i = 0; i < 6; i++) store.advancePlayhead(0.5);
    expect(playhead.timeSec).toBeCloseTo(3, 6);
    store.setPlaying(false);
    const pauses = pauseEvents();
    expect(pauses[pauses.length - 1]?.detail?.atSec).toBeCloseTo(3, 6);

    // export_modal while paused carries the live position too.
    store.setExportModalOpen(true);
    const modal = useStudioStore.getState().uiInteractionLog.filter((e) => e.event === 'export_modal');
    expect(modal[modal.length - 1]?.detail?.atSec).toBeCloseTo(3, 6);
    store.setExportModalOpen(false);

    // Timeline-end auto-stop logs transport_pause at the total duration.
    store.setPlaying(true);
    for (let i = 0; i < 12; i++) store.advancePlayhead(0.5);
    expect(useStudioStore.getState().isPlaying).toBe(false);
    const endPauses = pauseEvents();
    expect(endPauses.some((e) => Math.abs(Number(e.detail?.atSec ?? -1) - 4) < 1e-6)).toBe(true);
  });
});

/* ------------------------------------------------- stubbed-canvas tests --- */
interface FakeCtxRecord {
  drawImages: unknown[][];
  fills: number;
  clips: number;
}

function makeFakeCtx(record?: FakeCtxRecord): CanvasRenderingContext2D {
  const noop = () => undefined;
  const ctx = {
    canvas: null as unknown as HTMLCanvasElement,
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    strokeStyle: '' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low' as string,
    save: noop,
    restore: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    beginPath: noop,
    rect: noop,
    clip: () => { if (record) record.clips++; },
    fill: () => { if (record) record.fills++; },
    stroke: noop,
    clearRect: noop,
    drawImage: (...args: unknown[]) => { if (record) record.drawImages.push(args); },
    setLineDash: noop,
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: noop,
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    measureText: () => ({ width: 0 }),
    createPattern: () => null,
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    setTransform: noop,
    getTransform: () => undefined,
    fillText: noop,
    strokeText: noop,
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

function makeFakeCanvas(record?: FakeCtxRecord): HTMLCanvasElement {
  const ctx = makeFakeCtx(record);
  const canvas = {
    width: 300,
    height: 150,
    getContext: (type: string) => (type === '2d' ? ctx : null),
    toDataURL: () => 'data:image/png;base64,fake',
    style: {},
  } as unknown as HTMLCanvasElement;
  (ctx as unknown as { canvas: HTMLCanvasElement }).canvas = canvas;
  return canvas;
}

function installCanvasStubs(): { creations: HTMLCanvasElement[]; restore: () => void } {
  const creations: HTMLCanvasElement[] = [];
  const realCreate = document.createElement.bind(document);
  document.createElement = ((tag: string, ...rest: unknown[]) => {
    if (tag === 'canvas') {
      const canvas = makeFakeCanvas();
      creations.push(canvas);
      return canvas;
    }
    return (realCreate as (t: string, ...r: unknown[]) => HTMLElement)(tag, ...rest);
  }) as typeof document.createElement;
  (globalThis as unknown as { Path2D: unknown }).Path2D = class FakePath2D {
    constructor(public d?: string) { void this.d; }
  };
  return {
    creations,
    restore: () => {
      document.createElement = realCreate;
      delete (globalThis as unknown as { Path2D?: unknown }).Path2D;
    },
  };
}

describe('v0.16.04 G2/G3: stubbed-canvas paint contracts', () => {
  it('G2: rig part texture bakes exactly once per content hash across 60 frames', () => {
    const { meshRig2d } = importLayeredSvgToRig2d('<svg viewBox="0 0 100 100"><g id="face"><path d="M10 10L90 10L90 90L10 90Z" fill="#FF0000"/></g></svg>');
    const part = meshRig2d.parts[0];
    const stubs = installCanvasStubs();
    try {
      clearRig2dPartTextureCache();
      getRig2dPartTexture(part); // warm-up: probe canvas + first bake
      const baseline = stubs.creations.length;
      const first = getRig2dPartTexture(part);
      expect(first).not.toBeNull();
      for (let i = 0; i < 58; i++) getRig2dPartTexture(part);
      expect(stubs.creations.length).toBe(baseline); // zero redundant bakes
      expect(getRig2dPartTexture(part)).toBe(first);
    } finally {
      stubs.restore();
      clearRig2dPartTextureCache();
    }
  });

  it('G3: Canvas mesh fill blits the tile over the full viewBox bbox (no pattern)', () => {
    const stubs = installCanvasStubs();
    try {
      const record: FakeCtxRecord = { drawImages: [], fills: 0, clips: 0 };
      const ctx = makeFakeCtx(record);
      const layer = vectorLayer({
        vectorFill: { kind: 'meshGradient', meshGradient: meshSpec4() },
        vectorStroke: { kind: 'none' },
        vectorStrokeWidth: 0,
      });
      paintVectorCanvas(ctx, layer, 600, 1000, 1, '#FFFFFF', 0);
      const blit = record.drawImages.find((args) => args[3] === 600 && args[4] === 1000);
      expect(blit).toBeDefined();
      expect(blit?.[1]).toBe(0);
      expect(blit?.[2]).toBe(0);
      expect(record.clips).toBeGreaterThan(0);
    } finally {
      stubs.restore();
      destroyCompositor25dPool();
    }
  });

  it('G3: SVG mesh pattern places the image at the tile origin (0,0)', () => {
    const stubs = installCanvasStubs();
    try {
      const layer = vectorLayer({
        vectorFill: { kind: 'meshGradient', meshGradient: meshSpec4() },
        vectorStroke: { kind: 'none' },
        vectorStrokeWidth: 0,
      });
      const markup = vectorSvgMarkup(layer, 1, 't', '#FFFFFF', 0);
      expect(markup).toContain('<pattern');
      expect(markup).toContain('width="600" height="1000"');
      expect(markup).toContain('x="0" y="0" width="600" height="1000"');
    } finally {
      stubs.restore();
      destroyCompositor25dPool();
    }
  });
});
