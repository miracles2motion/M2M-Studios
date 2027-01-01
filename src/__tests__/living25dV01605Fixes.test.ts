import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeshGradientSpec, MotionDoc, StageLayer } from '../types/motionDoc';
import { rig2dStageCanvasTopOffset, rig2dStageCssBox } from '../stage/rig2d/Rig2dStageLayerView';
import {
  STAGE25D_RECENT_WINDOW_MS,
  peekStage25dFrameStats,
  peekStage25dSnapshot,
  recordStage25dLightingPass,
  recordStage25dRigPaint,
  resetStage25dTelemetry,
} from '../export/compositor25dTelemetry';
import {
  evaluateLayer25dCameraTransform,
  layerDofExemptFor,
  type Camera25dState,
  type CameraDof2dSettings,
} from '../stage/camera2dParallax';
import {
  goboFieldLitFactor,
  goboLitFactor,
  goboSignedDistance,
  prepareGoboFieldParams,
  type ResolvedGobo,
} from '../stage/lighting2d/lighting2dEval';
import { NEXT_GEN_SHOWCASE_TEMPLATES } from '../data/nextGenShowcaseTemplates';
import { getMeshGradientTile } from '../vector/meshGradientEval';
import { vectorRenderPath } from '../vector/vectorScene';
import { collectBeatSurfaceWarmTasks, scheduleBeatSurfacePrewarm } from '../stage/beatSurfacePrewarm';
import { triangulatePartBounds } from '../rig2d/triangulate2d';
import { rig2dPartContentHash } from '../rig2d/partPaint';
import { Rig2dWebGLRenderer } from '../stage/rig2d/Rig2dWebGLRenderer';
import { destroyCompositor25dPool, getCompositor25dPool } from '../stage/compositor25d/Compositor25dPool';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Rig2dPart } from '../types/motionDoc';

/**
 * v0.16.05 mobile defect-fix gates (Android Chrome field report on
 * v0.16.04; headless logic contracts — live GPU/visual proof is
 * device-only):
 *  P0 rig2d invisible on Live Stage: collapsed leaf-layer frame (0px
 *     height) must still yield a paintable CSS box via viewBox aspect.
 *  P1 lighting2d ~10× frame stall + frozen telemetry: hoisted gobo field
 *     math bit-identical to the reference; Stage span stats windowed so
 *     `frame25dMs` decays to 0 when passes stop instead of freezing.
 *  P2 dof2d blurred Title/Footer: text/metric layers are dof-exempt by
 *     default (explicit `dofExempt:false` still blurs); the built-in
 *     showcase focuses its heroes (z15 / z12).
 *  P2 beat-cut hitch: next-beat surface caches (mesh tiles, boil paths,
 *     brush grain, rig textures) are collectible warm tasks driven by a
 *     time-sliced runner.
 */

const STATE: Camera25dState = { panXPct: 0, panYPct: 0, zoom: 1, rotXDeg: 0, rotYDeg: 0 };
const DOF: CameraDof2dSettings = { focusZ: 20, aperture: 2.8, maxBlurPx: 12, nearBlurScale: 1, farBlurScale: 1 };

afterEach(() => {
  resetStage25dTelemetry();
  vi.restoreAllMocks();
});

describe('P0 rig Stage box (collapsed leaf frame)', () => {
  it('derives height from the viewBox aspect when the parent collapsed to 0', () => {
    expect(rig2dStageCssBox(520, 0, [100, 100])).toEqual({ w: 520, h: 520, collapsed: true });
    expect(rig2dStageCssBox(400, 0, [200, 100])).toEqual({ w: 400, h: 200, collapsed: true });
    expect(rig2dStageCssBox(300, 0, [100, 200])).toEqual({ w: 300, h: 600, collapsed: true });
  });

  it('measured parent height wins (sized parents unchanged)', () => {
    expect(rig2dStageCssBox(520, 293, [100, 100])).toEqual({ w: 520, h: 293, collapsed: false });
  });

  it('stays zero pre-layout and ignores invalid sizes', () => {
    expect(rig2dStageCssBox(0, 0, [100, 100])).toEqual({ w: 0, h: 0, collapsed: true });
    expect(rig2dStageCssBox(0, 240, [100, 100])).toEqual({ w: 0, h: 240, collapsed: false });
    expect(rig2dStageCssBox(200, 0, [0, 0])).toEqual({ w: 200, h: 200, collapsed: true });
  });

  it('v0.16.06: derived height includes heightScale (Export parity)', () => {
    // Export: rigDrawH = bw * (rvh/rvw) * heightScale.
    expect(rig2dStageCssBox(520, 0, [100, 100], 0.5).h).toBe(260);
    expect(rig2dStageCssBox(520, 0, [200, 100], 1.6).h).toBe(416);
    expect(rig2dStageCssBox(520, 0, [100, 100], 0).h).toBe(520); // invalid → 1
    // A sized parent ignores heightScale (studio fill behaviour).
    expect(rig2dStageCssBox(520, 293, [100, 100], 0.5)).toEqual({ w: 520, h: 293, collapsed: false });
  });

  it('v0.16.06: anchor-Y compensation centres the box on the anchor in collapsed frames', () => {
    const collapsed = rig2dStageCssBox(135, 0, [100, 100]);
    expect(rig2dStageCanvasTopOffset(collapsed, 0.65)).toBeCloseTo(-87.75, 6);
    expect(rig2dStageCanvasTopOffset(collapsed, 0.5)).toBe(-67.5);
    // Sized parents: no compensation (frame transform handles it).
    expect(rig2dStageCanvasTopOffset(rig2dStageCssBox(135, 200, [100, 100]), 0.65)).toBe(0);
    // Template rig geometry: y46 anchorY0.65 → box centre lands on the anchor.
    const box = rig2dStageCssBox(135.2, 0, [100, 100], 1);
    expect(46 * 293 / 100 + rig2dStageCanvasTopOffset(box, 0.65) + box.h * 0.65).toBeCloseTo(46 * 293 / 100, 6);
  });
});

describe('P1 Stage telemetry recency window', () => {
  it('decays frame25dMs to 0 after paints stop instead of freezing stale', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    recordStage25dLightingPass(120);
    const live = peekStage25dSnapshot(0, 1);
    expect(live?.frame25dMs).toBe(120);
    expect(live?.lighting2dPasses).toBe(1);
    expect(peekStage25dFrameStats()?.meanMs).toBe(120);

    // Lighting toggled off: no new spans. Past the window the cost must
    // read 0 (not the frozen historical 120ms mean).
    now += STAGE25D_RECENT_WINDOW_MS + 1;
    const decayed = peekStage25dSnapshot(0, 0);
    expect(decayed?.lighting2dPasses).toBe(0);
    expect(decayed?.frame25dMs).toBe(0);
    expect(peekStage25dFrameStats()).toBeUndefined();

    // A fresh rig-only span reclaims the window at its own cost.
    recordStage25dRigPaint(13, 3);
    const rigOnly = peekStage25dSnapshot(0, 0);
    expect(rigOnly?.frame25dMs).toBe(3);
    expect(rigOnly?.rig2dParts).toBe(13);
  });

  it('snapshot is undefined before any span and after reset', () => {
    expect(peekStage25dSnapshot(0, 0)).toBeUndefined();
    recordStage25dRigPaint(4, 2);
    expect(peekStage25dSnapshot(0, 0)).toBeDefined();
    resetStage25dTelemetry();
    expect(peekStage25dSnapshot(0, 0)).toBeUndefined();
  });
});

describe('P1 hoisted gobo field math matches the reference exactly', () => {
  const base: ResolvedGobo = {
    angleDeg: 24, posXPct: 30, posYPct: 40, widthPct: 55, featherPx: 36,
    intensity: 0.8, color: '#FFD9A0', shadowPunch: 0.5, blendMode: 'screen',
    kind: 'windowBeam', parallaxDepth: 0.4,
  };

  it.each(['windowBeam', 'spotCone', 'directionalHalfPlane'] as const)('%s: identical lit factors across the stage', (kind) => {
    const resolved: ResolvedGobo = { ...base, kind };
    const params = prepareGoboFieldParams(resolved);
    const W = 800;
    const H = 450;
    for (let y = 0; y <= H; y += 37) {
      for (let x = 0; x <= W; x += 41) {
        const expected = goboLitFactor(goboSignedDistance(resolved, {} as never, x, y, W, H, []), resolved.featherPx);
        const actual = goboFieldLitFactor(params, x, y, W, H);
        expect(actual).toBe(expected);
      }
    }
  });
});

describe('P2 dof default exemption for readable layers', () => {
  const evalBlur = (layer: Parameters<typeof evaluateLayer25dCameraTransform>[0]) =>
    evaluateLayer25dCameraTransform(layer, STATE, null, DOF);

  it('text and metric layers stay sharp by default at text depth z35', () => {
    expect(evalBlur({ kind: 'text', z: 35, blurPx: 0 }).dofBlurPx).toBe(0);
    expect(evalBlur({ kind: 'metric', z: 35, blurPx: 0 }).dofBlurPx).toBe(0);
    expect(layerDofExemptFor({ kind: 'text' })).toBe(true);
    expect(layerDofExemptFor({ kind: 'metric' })).toBe(true);
  });

  it('explicit dofExempt:false still blurs authored text', () => {
    const out = evalBlur({ kind: 'text', z: 35, dofExempt: false, blurPx: 0 });
    expect(out.dofBlurPx).toBeGreaterThan(0);
    expect(out.dofBlurPx).toBeCloseTo((15 * 0.42) / 2.8, 6);
  });

  it('non-text layers keep legacy DOF behaviour', () => {
    expect(evalBlur({ kind: 'vector', z: 35, blurPx: 0 }).dofBlurPx).toBeGreaterThan(0);
    expect(evalBlur({ kind: 'rig2d', z: 35, blurPx: 0 }).dofBlurPx).toBeGreaterThan(0);
    // Legacy synthetic inputs without kind: not exempt (unchanged).
    expect(evalBlur({ z: 35, blurPx: 0 }).dofBlurPx).toBeGreaterThan(0);
  });

  it('authored blurPx still applies to exempt text', () => {
    expect(evalBlur({ kind: 'text', z: 35, blurPx: 4 }).finalBlurPx).toBe(4);
  });
});

describe('P2 showcase template focuses its heroes', () => {
  it('living-b1 dof focuses the z15 sitter; living-b2 the z12 pear', () => {
    const tpl = NEXT_GEN_SHOWCASE_TEMPLATES.find((t) => t.id === 'living-25d-showcase-16x9');
    expect(tpl).toBeDefined();
    const b1 = tpl!.doc.beats.find((b) => b.id === 'living-b1')!;
    const b2 = tpl!.doc.beats.find((b) => b.id === 'living-b2')!;
    expect(b1.camera?.dof2d?.focusZ).toBe(b1.layers.find((l) => l.id === 'baroque-sitter')!.z);
    expect(b2.camera?.dof2d?.focusZ).toBe(b2.layers.find((l) => l.id === 'pear-body')!.z);
  });
});

describe('P2 beat-surface prewarm collector + runner', () => {
  const meshSpec = (): MeshGradientSpec => ({
    cols: 2, rows: 2, colorSpace: 'srgb', interpolation: 'bilinear',
    nodes: [
      { u: 0, v: 0, color: '#102040', opacity: 1 },
      { u: 1, v: 0, color: '#204060', opacity: 1 },
      { u: 0, v: 1, color: '#403020', opacity: 1 },
      { u: 1, v: 1, color: '#604020', opacity: 1 },
    ],
  });

  const makeDoc = (): MotionDoc => {
    const rigLayer = {
      id: 'r', kind: 'rig2d',
      meshRig2d: { viewBox: [100, 100], params: [], parts: [{ id: 'p1' }, { id: 'p2' }] },
    } as unknown as StageLayer;
    const meshLayer = {
      id: 'm', kind: 'vector',
      vectorFill: { kind: 'meshGradient', meshGradient: meshSpec() },
    } as unknown as StageLayer;
    const boilLayer = {
      id: 'v', kind: 'vector', vectorPrimitive: 'path',
      vectorPathData: 'M10 10 L50 60 L90 10 Z', vectorViewBox: '0 0 100 100',
      vectorModifiers: [{ id: 'boil', kind: 'sketchBoil', enabled: true, boilFps: 8, amount: 3, seed: 7 }],
      vectorBrush: { kind: 'dryCharcoal', grainAmount: 0.5, grainScale: 1, grainSeed: 3, boilFps: 8 },
    } as unknown as StageLayer;
    return {
      beats: [{ id: 'b2', durationSec: 4, layers: [rigLayer, meshLayer, boilLayer] }],
    } as unknown as MotionDoc;
  };

  it('collects mesh, boil, brush and rig warm tasks for the beat', () => {
    const tasks = collectBeatSurfaceWarmTasks(makeDoc(), 'b2');
    const kinds = tasks.map((t) => t.kind);
    expect(kinds).toContain('meshTile');
    expect(kinds).toContain('boilPath');
    expect(kinds).toContain('brushGrain');
    expect(kinds.filter((k) => k === 'rigTexture')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'boilPath')).toHaveLength(5);
    expect(collectBeatSurfaceWarmTasks(makeDoc(), 'nope')).toEqual([]);
  });

  it('warm tasks fill the same caches the render path reads', () => {
    const doc = makeDoc();
    const tasks = collectBeatSurfaceWarmTasks(doc, 'b2');
    for (const task of tasks) {
      if (task.kind === 'rigTexture') continue; // canvas bake is a no-op headless
      expect(() => task.run()).not.toThrow();
    }
    // Mesh tile warmed → the render-path call returns the cached entry.
    const spec = (doc.beats[0]!.layers[1] as unknown as { vectorFill: { meshGradient: MeshGradientSpec } }).vectorFill.meshGradient;
    const warmed = getMeshGradientTile(spec, 256);
    expect(getMeshGradientTile(spec, 256)).toBe(warmed);
    // Boil path warmed → render returns a displaced (non-base) string.
    const boilLayer = doc.beats[0]!.layers[2]!;
    const rendered = vectorRenderPath(boilLayer, 0);
    expect(rendered).not.toBe((boilLayer as unknown as { vectorPathData: string }).vectorPathData);
  });

  it('runner executes slices synchronously-first and cancels cleanly', () => {
    const doc = makeDoc();
    const cancel = scheduleBeatSurfacePrewarm(doc, 'b2', { budgetMs: 50 });
    expect(typeof cancel).toBe('function');
    expect(() => cancel()).not.toThrow();
    expect(() => cancel()).not.toThrow();
    // Unknown beat schedules nothing.
    expect(() => scheduleBeatSurfacePrewarm(doc, 'nope')()).not.toThrow();
  });
});

/**
 * v0.16.07 (on-device retest of v0.16.05/v0.16.06): the Stage WebGL rig
 * path flipped every part texture vertically (UV `1 - uv.y` against
 * canvas-style UVs + non-flipped upload), double-premultiplied at the
 * readPixels→putImageData blit, and paid per-frame hash/triangulation
 * recomputation. Storyboard (Canvas2D reference painter) was always
 * correct. Pins: source-level orientation/blit contract (no GL in
 * jsdom — the same tripwire style as the shader-safety gates), mesh
 * topology cache identity, part-hash memoization contract.
 */
describe('v0.16.07 WebGL rig orientation + blit contract', () => {
  const rendererSrc = readFileSync(join(process.cwd(), 'src/stage/rig2d/Rig2dWebGLRenderer.ts'), 'utf8');

  it('samples part UVs unflipped (canvas-style v, FLIP_Y off)', () => {
    expect(rendererSrc).not.toContain('1 - mesh.uvs');
    expect(rendererSrc).toContain('interleaved[i * 4 + 3] = mesh.uvs[i * 2 + 1];');
    // Upload stays premultiplied (shader + FBO chain is premult throughout).
    expect(rendererSrc).toContain('UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1');
  });

  it('blits via the pooled canvas final pass — no readPixels readback', () => {
    expect(rendererSrc).not.toContain('gl.readPixels(');
    expect(rendererSrc).toContain('blitViaPoolCanvas');
    expect(rendererSrc).toContain('prepareCanvas(destW, destH)');
    // usedWebGL must reflect blit success (no stale scratch presented).
    expect(rendererSrc).toContain('info.usedWebGL = this.blitViaPoolCanvas(target, destW, destH);');
  });

  it('pool prepareCanvas is null-safe headless and fresh renderer reports 0 MB', () => {
    const pool = getCompositor25dPool();
    expect(pool.prepareCanvas(64, 64)).toBeNull();
    destroyCompositor25dPool();
    const renderer = new Rig2dWebGLRenderer();
    expect(renderer.textureMemoryMB()).toBe(0);
    expect(() => renderer.dispose()).not.toThrow();
  });
});

describe('v0.16.07 per-frame CPU caches', () => {
  it('triangulatePartBounds returns the cached topology for identical input', () => {
    const a = triangulatePartBounds([10, 20, 100, 50], 4);
    const b = triangulatePartBounds([10, 20, 100, 50], 4);
    expect(b).toBe(a);
    expect(triangulatePartBounds([10, 20, 100, 51], 4)).not.toBe(a);
    expect(triangulatePartBounds([10, 20, 100, 50], 5)).not.toBe(a);
    // UVs stay canvas-style: v=0 at bounds top (y=by), v=1 at bottom.
    expect(a.uvs[1]).toBe(0);
    expect(a.positions[1]).toBe(20);
  });

  it('part content hash is stable per object and content-sensitive', () => {
    const part = { id: 'p', bounds: [0, 0, 10, 10], textureSizePx: 256, vectorLayers: [] } as unknown as Rig2dPart;
    const h1 = rig2dPartContentHash(part);
    expect(rig2dPartContentHash(part)).toBe(h1);
    const moved = { ...part, bounds: [0, 0, 10, 11] } as unknown as Rig2dPart;
    expect(rig2dPartContentHash(moved)).not.toBe(h1);
  });
});
