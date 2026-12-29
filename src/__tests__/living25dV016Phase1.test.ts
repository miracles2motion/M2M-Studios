/**
 * v0.16.0 "Living 2.5D" Phase 1 acceptance gates (headless subset):
 *  1 back-compat (legacy markup byte-stable, uniform profile = absent)
 *  3 custom anchors (editor transform pivot strings)
 *  4 stroke profiles (ribbon widths, trim-remap tip, finite output caps)
 *  5 mesh gradients (bilinear corners exact, tile/evaluate consistency)
 *  6 parallax/DOF closed-form (identity when inactive, weight 0 pinned,
 *    dofExempt sharp, rack-focus via state.focusZ)
 *  7 storyboard banner fit (source pin — canvas raster is browser-only)
 * plus brush determinism (scrub-exact, no Math.random) and the pooled
 * compositor's headless CPU-fallback contract.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  stageLayerSchema,
  vectorBrushSchema,
  vectorPaintSchema,
  vectorStrokeProfileSchema,
  type MeshGradientSpec,
} from '../types/motionDoc';
import { expandStrokeProfilePath, pressureCurveWidthAt } from '../vector/strokeProfileExpand';
import { evaluateMeshGradient, getMeshGradientTile, meshGradientWorkingNodes } from '../vector/meshGradientEval';
import { applyBrushToPixels } from '../vector/vectorBrushPass';
import { vectorSvgMarkup } from '../vector/vectorRendering';
import {
  evaluateLayer25dCameraTransform,
  type Camera25dState,
  type CameraDof2dSettings,
  type Camera2dParallaxSettings,
} from '../stage/camera2dParallax';
import { editorLayerTransform } from '../stage/layerProjection';
import { destroyCompositor25dPool, getCompositor25dPool, peekCompositor25dPool } from '../stage/compositor25d/Compositor25dPool';
import { srgbToHex } from '../vector/oklab';

const profile = (kind: string, extra: Record<string, unknown> = {}) =>
  vectorStrokeProfileSchema.parse({ kind, ...extra });

const ribbonPoints = (d: string) => {
  const nums = d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
  return pts;
};
const extentAt = (pts: Array<{ x: number; y: number }>, x: number, tol = 8) => {
  const ys = pts.filter((p) => Math.abs(p.x - x) <= tol).map((p) => p.y);
  return ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
};

const vectorLayer = (extra: Record<string, unknown> = {}) =>
  stageLayerSchema.parse({
    id: 'v1',
    kind: 'vector',
    name: 'Ink',
    vectorPrimitive: 'path',
    vectorPathData: 'M0 50 L100 50',
    vectorFill: { kind: 'solid', color: '#FF0000' },
    vectorStroke: { kind: 'solid', color: '#111111' },
    vectorStrokeWidth: 20,
    ...extra,
  });

/* ------------------------------------------------------------------ schema */
describe('v0.16 schema (gate: additive/back-compat)', () => {
  it('parses anchors, stroke profile, brush and mesh paint', () => {
    const layer = vectorLayer({
      anchorX: 0.25,
      anchorY: 0.05,
      parallaxWeight: 0,
      dofExempt: true,
      vectorStrokeProfile: { kind: 'taperBoth', taperPower: 1.2 },
      vectorBrush: { kind: 'dryCharcoal', grainAmount: 0.4 },
    });
    expect(layer.anchorX).toBe(0.25);
    expect(layer.vectorStrokeProfile?.kind).toBe('taperBoth');
    expect(layer.vectorStrokeProfile?.minWidthRatio).toBe(0.08);
    expect(layer.vectorBrush?.grainScale).toBe(2);
  });

  it('rejects mesh node-count mismatch with a refine diagnostic', () => {
    const bad = vectorPaintSchema.safeParse({
      kind: 'meshGradient',
      meshGradient: { cols: 3, rows: 3, nodes: [{ u: 0, v: 0, color: '#FF0000' }] },
    });
    expect(bad.success).toBe(false);
  });

  it('legacy layer leaves every new field undefined', () => {
    const layer = vectorLayer();
    expect(layer.anchorX).toBeUndefined();
    expect(layer.vectorStrokeProfile).toBeUndefined();
    expect(layer.vectorBrush).toBeUndefined();
    expect(layer.parallaxWeight).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ anchor */
describe('custom anchors (gate 3)', () => {
  const pose = { dxPx: 0, dyPx: 0, scale: 1, rotationDeg: -12 };
  it('default anchor reproduces the legacy centred transform byte-for-byte', () => {
    const layer = vectorLayer();
    expect(editorLayerTransform(layer, pose)).toBe(
      'translate(-50%, -50%) translate(0.0px, 0.0px) scale(1.000) rotate(-12.0deg)',
    );
  });
  it('anchor (0, 1) shifts the pivot translate exactly', () => {
    const layer = vectorLayer({ anchorX: 0, anchorY: 1 });
    expect(editorLayerTransform(layer, pose)).toContain('translate(0%, -100%)');
  });
  it('fractional anchor rounds to basis points of a percent', () => {
    const layer = vectorLayer({ anchorX: 0.25, anchorY: 0.333 });
    expect(editorLayerTransform(layer, pose)).toContain('translate(-25%, -33.3%)');
  });
});

/* ------------------------------------------------------------ stroke profile */
describe('stroke profiles (gate 4)', () => {
  const straight = 'M0 50 L100 50';
  it('uniform profile expands to nothing (legacy stroke)', () => {
    expect(expandStrokeProfilePath(straight, 20, profile('uniform'))).toBe('');
  });
  it('taperBoth ribbon narrows at both ends', () => {
    const d = expandStrokeProfilePath(straight, 20, profile('taperBoth'));
    expect(d).not.toBe('');
    expect(d).not.toMatch(/NaN|Infinity/);
    const pts = ribbonPoints(d);
    expect(Math.max(...pts.map((p) => p.x))).toBeLessThanOrEqual(100 + 2);
    expect(extentAt(pts, 50)).toBeGreaterThan(14);
    expect(extentAt(pts, 2)).toBeLessThan(6);
    expect(extentAt(pts, 98)).toBeLessThan(6);
  });
  it('pressureCurve width follows the monotone stops', () => {
    const stops = [
      { t: 0, widthRatio: 0.25 },
      { t: 0.5, widthRatio: 1 },
      { t: 1, widthRatio: 0.25 },
    ];
    expect(pressureCurveWidthAt(stops, 0)).toBeCloseTo(0.25, 2);
    expect(pressureCurveWidthAt(stops, 1)).toBeCloseTo(0.25, 2);
    expect(pressureCurveWidthAt(stops, 0.5)).toBeCloseTo(1, 1);
    expect(pressureCurveWidthAt(stops, 0.25)).toBeGreaterThan(0.25);
    expect(pressureCurveWidthAt(stops, 0.25)).toBeLessThan(1);
  });
  it('trim 0.35 keeps a tapered tip only when pressure remaps', () => {
    const remapped = expandStrokeProfilePath(straight, 20, profile('taperBoth'), 0.35, 1);
    const unremapped = expandStrokeProfilePath(
      straight,
      20,
      profile('taperBoth', { trimRemapPressure: false }),
      0.35,
      1,
    );
    const minX = (d: string) => Math.min(...ribbonPoints(d).map((p) => p.x));
    // remapped: t'=0 at the trim point -> min width -> cap radius ~0.8px
    expect(minX(remapped)).toBeGreaterThan(30);
    // unremapped: width at t=0.35 is near-full -> cap reaches back ~9px
    expect(minX(unremapped)).toBeLessThan(30);
  });
  it('calligraphic ribbon stays finite on a sharp corner', () => {
    const d = expandStrokeProfilePath('M10 10 L50 50 L90 14', 24, profile('calligraphic', { nibAngleDeg: 35 }));
    expect(d).not.toBe('');
    expect(d).not.toMatch(/NaN|Infinity/);
  });
});

/* -------------------------------------------------------------- mesh gradient */
describe('mesh gradients (gate 5)', () => {
  const spec: MeshGradientSpec = {
    cols: 2,
    rows: 2,
    colorSpace: 'srgb',
    interpolation: 'bilinear',
    nodes: [
      { u: 0, v: 0, color: '#FF0000', opacity: 1 },
      { u: 1, v: 0, color: '#00FF00', opacity: 1 },
      { u: 0, v: 1, color: '#0000FF', opacity: 1 },
      { u: 1, v: 1, color: '#FFFFFF', opacity: 1 },
    ],
  };
  it('bilinear corners reproduce node colours exactly (sRGB space)', () => {
    const grid = meshGradientWorkingNodes(spec);
    const c00 = evaluateMeshGradient(grid, 'bilinear', 0, 0);
    expect(Math.round(c00.r * 255)).toBe(255);
    expect(Math.round(c00.g * 255)).toBe(0);
    const c11 = evaluateMeshGradient(grid, 'bilinear', 1, 1);
    expect(Math.round(c11.b * 255)).toBe(255);
  });
  it('bilinear centre is the exact channel average', () => {
    const grid = meshGradientWorkingNodes(spec);
    const c = evaluateMeshGradient(grid, 'bilinear', 0.5, 0.5);
    // r: (1+0+0+1)/4=0.5, g: (0+1+0+1)/4=0.5, b: (0+0+1+1)/4=0.5
    expect(c.r).toBeCloseTo(0.5, 5);
    expect(c.g).toBeCloseTo(0.5, 5);
    expect(c.b).toBeCloseTo(0.5, 5);
  });
  it('tile raster matches direct evaluation pixel-for-pixel', () => {
    const grid = meshGradientWorkingNodes(spec);
    const tile = getMeshGradientTile(spec, 64).tile;
    const probe = (x: number, y: number) => {
      const u = (x + 0.5) / 64;
      const v = (y + 0.5) / 64;
      const c = evaluateMeshGradient(grid, 'bilinear', u, v);
      const o = (y * 64 + x) * 4;
      expect(tile.data[o]).toBe(Math.round(c.r * 255));
      expect(tile.data[o + 1]).toBe(Math.round(c.g * 255));
      expect(tile.data[o + 2]).toBe(Math.round(c.b * 255));
    };
    probe(0, 0);
    probe(32, 32);
    probe(63, 63);
    // cache returns the identical tile object for repeat requests
    expect(getMeshGradientTile(spec, 64).tile).toBe(tile);
  });
  it('bicubic stays in gamut and finite', () => {
    const grid = meshGradientWorkingNodes({ ...spec, interpolation: 'bicubic' });
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const c = evaluateMeshGradient(grid, 'bicubic', u, u);
      expect(Number.isFinite(c.r + c.g + c.b + c.a)).toBe(true);
    }
  });
});

/* --------------------------------------------------------------------- brush */
describe('vector brush pass (deterministic grain)', () => {
  const solid = () => {
    // Ink block with a hard boundary: dryCharcoal grain lives at ink edges
    // (interior stays solid by design), so the fixture needs an edge.
    const px = new Uint8ClampedArray(32 * 32 * 4);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const o = (y * 32 + x) * 4;
        if (x >= 8 && x < 24 && y >= 8 && y < 24) px.set([200, 40, 40, 255], o);
      }
    return px;
  };
  const brush = (extra: Record<string, unknown> = {}) =>
    vectorBrushSchema.parse({ kind: 'dryCharcoal', grainAmount: 0.5, grainSeed: 7, ...extra });

  it('cleanInk and zero amount are identity copies', () => {
    const src = solid();
    const clean = applyBrushToPixels(src, 32, 32, vectorBrushSchema.parse({ kind: 'cleanInk' }), 1.25);
    expect(clean).toEqual(src);
    const zero = applyBrushToPixels(src, 32, 32, brush({ grainAmount: 0 }), 1.25);
    expect(zero).toEqual(src);
  });
  it('grain is scrub-exact: same (seed, boilStep) -> same pixels', () => {
    const src = solid();
    const a = applyBrushToPixels(src, 32, 32, brush(), 0.5);
    const b = applyBrushToPixels(src, 32, 32, brush(), 0.5);
    expect(a).toEqual(b);
    expect(a).not.toEqual(src);
  });
  it('seed and boil step both change the field', () => {
    const src = solid();
    const base = applyBrushToPixels(src, 32, 32, brush({ boilFps: 6 }), 0);
    const reseeded = applyBrushToPixels(src, 32, 32, brush({ boilFps: 6, grainSeed: 8 }), 0);
    const boiled = applyBrushToPixels(src, 32, 32, brush({ boilFps: 6 }), 1);
    expect(reseeded).not.toEqual(base);
    expect(boiled).not.toEqual(base);
  });
});

/* --------------------------------------------------------- parallax + DOF (6) */
describe('2.5D parallax + DOF evaluator (gate 6)', () => {
  const state: Camera25dState = { panXPct: 10, panYPct: -5, zoom: 1.4, rotXDeg: 0, rotYDeg: 0 };
  const parallax: Camera2dParallaxSettings = {
    focusZ: 20,
    depthStrength: 1,
    focalLengthMm: 50,
    preserveRestFraming: true,
    tiltParallaxGain: 0.6,
  };
  const dof: CameraDof2dSettings = { focusZ: 20, aperture: 2.8, maxBlurPx: 18, nearBlurScale: 1.2, farBlurScale: 1.0 };
  const run = (
    layer: { z: number; parallaxWeight?: number; dofExempt?: boolean; blurPx?: number },
    s: Camera25dState = state,
    p: Camera2dParallaxSettings | null = parallax,
    d: CameraDof2dSettings | null = dof,
  ) => evaluateLayer25dCameraTransform({ blurPx: 0, ...layer }, s, p, d);

  it('inactive settings pass the camera state through untouched', () => {
    const r = run({ z: 120, blurPx: 70 }, state, null, null);
    expect(r.active).toBe(false);
    expect(r.effectivePanXPct).toBe(10);
    expect(r.effectiveZoom).toBe(1.4);
    expect(r.finalBlurPx).toBe(60);
  });
  it('focus-plane layer tracks the uniform camera exactly', () => {
    const r = run({ z: 20 });
    expect(r.weight).toBe(1);
    expect(r.effectivePanXPct).toBeCloseTo(10, 9);
    expect(r.effectiveZoom).toBeCloseTo(1.4, 9);
    expect(r.dofBlurPx).toBe(0);
  });
  it('near layer amplifies pan/zoom by the depth factor', () => {
    const r = run({ z: 120 });
    expect(r.weight).toBe(2);
    expect(r.effectivePanXPct).toBeCloseTo(20, 9);
    expect(r.effectiveZoom).toBeCloseTo(1.8, 9);
    // CoC: 100 * 0.42 * 1.2 / 2.8 = 18 -> capped at maxBlurPx
    expect(r.dofBlurPx).toBeCloseTo(18, 9);
  });
  it('far layer attenuates toward the 0.15 floor', () => {
    const r = run({ z: -80 });
    expect(r.weight).toBe(0.15);
    expect(r.effectivePanXPct).toBeCloseTo(1.5, 9);
    expect(r.dofBlurPx).toBeCloseTo(15, 9);
  });
  it('parallaxWeight 0 pins the layer (HUD)', () => {
    const r = run({ z: 120, parallaxWeight: 0 });
    expect(r.effectivePanXPct).toBeCloseTo(0, 9);
    expect(r.effectiveZoom).toBeCloseTo(1, 9);
  });
  it('dofExempt layers stay perfectly sharp', () => {
    const r = run({ z: 120, dofExempt: true });
    expect(r.dofBlurPx).toBe(0);
    expect(r.finalBlurPx).toBe(0);
  });
  it('rack focus: state focusZ sharpens the racked layer', () => {
    const r = run({ z: 120 }, { ...state, focusZ: 120 });
    expect(r.dofBlurPx).toBe(0);
  });
  it('camera tilt couples into pan by dz', () => {
    const r = run({ z: 120 }, { ...state, rotYDeg: 10 });
    // tiltY = sin(10°) * 1 * 24 * 0.6 ≈ 2.501; effPanX = 10*2 + tiltY
    expect(r.effectivePanXPct).toBeCloseTo(20 + Math.sin((10 * Math.PI) / 180) * 24 * 0.6, 9);
  });
});

/* ------------------------------------------------------- SVG surface parity */
describe('vector SVG surface (gates 1, 4, 5)', () => {
  it('legacy layer emits the constant-width stroke, no v0.16 artefacts', () => {
    const markup = vectorSvgMarkup(vectorLayer(), 1, 't', '#FFFFFF', 0);
    expect(markup).toContain('stroke-width="20"');
    expect(markup).not.toContain('<pattern');
    expect(markup).not.toContain('feTurbulence');
  });
  it('uniform profile markup is identical to absent profile', () => {
    const absent = vectorSvgMarkup(vectorLayer(), 1, 't', '#FFFFFF', 0);
    const uniform = vectorSvgMarkup(
      vectorLayer({ vectorStrokeProfile: { kind: 'uniform' } }),
      1,
      't',
      '#FFFFFF',
      0,
    );
    expect(uniform).toBe(absent);
  });
  it('taperBoth profile renders a filled ribbon instead of the stroke', () => {
    const markup = vectorSvgMarkup(vectorLayer({ vectorStrokeProfile: { kind: 'taperBoth' } }), 1, 't', '#FFFFFF', 0);
    expect(markup).not.toContain('stroke-width="20"');
    expect(markup).toContain('stroke="none"');
  });
  it('mesh fill never crashes headless and falls back to a tile or mid colour', () => {
    const spec: MeshGradientSpec = {
      cols: 2,
      rows: 2,
      colorSpace: 'srgb',
      interpolation: 'bilinear',
      nodes: [
        { u: 0, v: 0, color: '#FF0000', opacity: 1 },
        { u: 1, v: 0, color: '#00FF00', opacity: 1 },
        { u: 0, v: 1, color: '#0000FF', opacity: 1 },
        { u: 1, v: 1, color: '#FFFFFF', opacity: 1 },
      ],
    };
    const markup = vectorSvgMarkup(vectorLayer({ vectorFill: { kind: 'meshGradient', meshGradient: spec } }), 1, 't', '#FFFFFF', 0);
    const grid = meshGradientWorkingNodes(spec);
    const mid = srgbToHex(evaluateMeshGradient(grid, 'bilinear', 0.5, 0.5));
    expect(markup.includes('<pattern') || markup.toLowerCase().includes(mid.toLowerCase())).toBe(true);
  });
  it('brush grain rides the SVG surface as a seeded filter; cleanInk adds none', () => {
    const brushed = vectorSvgMarkup(vectorLayer({ vectorBrush: { kind: 'dryCharcoal' } }), 1, 't', '#FFFFFF', 0);
    expect(brushed).toContain('feTurbulence');
    const clean = vectorSvgMarkup(vectorLayer({ vectorBrush: { kind: 'cleanInk' } }), 1, 't', '#FFFFFF', 0);
    expect(clean).not.toContain('feTurbulence');
  });
});

/* ------------------------------------------------------------- compositor */
describe('pooled compositor headless contract (gate 2, CPU fallback)', () => {
  it('reports false (CPU fallback) instead of throwing without WebGL2', () => {
    const spec: MeshGradientSpec = {
      cols: 2,
      rows: 2,
      colorSpace: 'srgb',
      interpolation: 'bilinear',
      nodes: [
        { u: 0, v: 0, color: '#FF0000', opacity: 1 },
        { u: 1, v: 0, color: '#00FF00', opacity: 1 },
        { u: 0, v: 1, color: '#0000FF', opacity: 1 },
        { u: 1, v: 1, color: '#FFFFFF', opacity: 1 },
      ],
    };
    const grid = meshGradientWorkingNodes(spec);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const result = getCompositor25dPool().tryDrawMeshGradient(grid, 'bilinear', 64, canvas);
    expect(result).toBe(false);
    destroyCompositor25dPool();
    expect(peekCompositor25dPool()).toBeNull();
  });
});

/* ------------------------------------------------------------ storyboard (7) */
describe('storyboard banner fit (gate 7, source pin)', () => {
  it('title shrinks <=22% then wraps then ellipsizes against the sheet width', () => {
    const src = readFileSync(join(process.cwd(), 'src/export/storyboardExport.ts'), 'utf8');
    expect(src).toContain('22 * 0.78');
    expect(src).toContain('titleAvailW');
    expect(src).toContain('sheetW - outerPad * 2');
    expect(src).toContain('lines[1]');
    expect(src).toContain('…');
  });
});
