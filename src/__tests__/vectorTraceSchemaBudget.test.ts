/**
 * Vector Trace v2 hotfix (v0.13.00) — adaptive schema-budget acceptance.
 *
 * Repro class: a noisy 1080×1080 JPEG cel-art illustration on a gradient
 * backdrop traced at Fidelity 100 (worst-case density) used to emit
 * `vectorPathData` far beyond the hard 24,000-char / 2,048-node MotionDoc
 * Zod caps, failing commit validation with a raw Zod dump in the panel.
 *
 * Spec acceptance:
 *  - trace in BOTH `celArt` and `logo` modes × BOTH `parts` and `byColor`
 *    split modes;
 *  - 0 Zod validation failures — every layer ≤ 23,000 chars and ≤ 1,900
 *    nodes, strictly passing the canonical `validateSvgPath` check;
 *  - `beats[0].layers` commits cleanly on the first click;
 *  - auto-simplification surfaces as a concise diagnostics note (never a
 *    failure), de-speckling runs before Marching Squares, compact
 *    serialization omits repeated command letters, and the Trace panel
 *    formats unexpected errors human-readably.
 */
import { describe, expect, it } from 'vitest';
import { traceRasterToVectors, type RasterImage, type VectorTraceResult } from '../vector/traceV2';
import { fitLayerPath, SCHEMA_NODE_BUDGET, SCHEMA_PATH_BUDGET } from '../vector/traceV2/stage6';
import { vectorPathError } from '../vector/pathValidation';
import { countVectorAnchors } from '../vector/pathEditing';
import { applyStudioEdit } from '../ai/studioEdits';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';
import { formatTraceV2Error } from '../inspector/traceErrorFormat';

/* ------------------------------------------------------------------ */
/* Fixture: noisy JPEG-style cel-art on a gradient backdrop (1080²)    */
/* ------------------------------------------------------------------ */

/** Deterministic LCG noise (no Math.random — reproducible across runs). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeRaster(width: number, height: number, rgb: [number, number, number]): RasterImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function paintGradient(
  raster: RasterImage,
  from: [number, number, number],
  to: [number, number, number],
  angleDeg: number
): void {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const { width, height, data } = raster;
  let min = Infinity;
  let max = -Infinity;
  for (const corner of [[0, 0], [width, 0], [0, height], [width, height]]) {
    const t = corner[0] * dx + corner[1] * dy;
    min = Math.min(min, t);
    max = Math.max(max, t);
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = (x * dx + y * dy - min) / (max - min);
      const i = (y * width + x) * 4;
      data[i] = from[0] + (to[0] - from[0]) * t;
      data[i + 1] = from[1] + (to[1] - from[1]) * t;
      data[i + 2] = from[2] + (to[2] - from[2]) * t;
      data[i + 3] = 255;
    }
  }
}

function fillPolygon(raster: RasterImage, points: Array<[number, number]>, rgb: [number, number, number]): void {
  const { width, height, data } = raster;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(height - 1, Math.ceil(maxY));
  for (let y = yStart; y <= yEnd; y++) {
    const scanY = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if (a[1] === b[1]) continue;
      if (scanY >= Math.min(a[1], b[1]) && scanY < Math.max(a[1], b[1])) {
        const t = (scanY - a[1]) / (b[1] - a[1]);
        xs.push(a[0] + (b[0] - a[0]) * t);
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xStart = Math.max(0, Math.ceil(xs[k] - 0.5));
      const xEnd = Math.min(width - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = xStart; x <= xEnd; x++) {
        const i = (y * width + x) * 4;
        data[i] = rgb[0];
        data[i + 1] = rgb[1];
        data[i + 2] = rgb[2];
        data[i + 3] = 255;
      }
    }
  }
}

function fillCircle(raster: RasterImage, cx: number, cy: number, radius: number, rgb: [number, number, number]): void {
  const points: Array<[number, number]> = [];
  const steps = Math.max(48, Math.round(radius));
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  fillPolygon(raster, points, rgb);
}

/**
 * The repro fixture: flat cel-art shapes on a gradient backdrop, then
 * deterministic JPEG-style damage — chroma grain, edge ringing and border
 * crumbs — for worst-case vertex/subpath density at Fidelity 100.
 */
function buildNoisyCelArt(size = 1080): RasterImage {
  const raster = makeRaster(size, size, [255, 255, 255]);
  paintGradient(raster, [126, 200, 227], [249, 213, 165], 35);
  const s = size / 1080;
  fillPolygon(
    raster,
    [[310 * s, 300 * s], [450 * s, 90 * s], [590 * s, 300 * s], [520 * s, 330 * s], [380 * s, 330 * s]],
    [46, 48, 56]
  );
  fillPolygon(
    raster,
    [[325 * s, 300 * s], [450 * s, 115 * s], [575 * s, 300 * s], [505 * s, 322 * s], [395 * s, 322 * s]],
    [242, 106, 90]
  );
  fillCircle(raster, 450 * s, 540 * s, 215 * s, [46, 48, 56]);
  fillCircle(raster, 450 * s, 540 * s, 200 * s, [236, 216, 25]);
  for (const eyeX of [372, 528]) {
    fillCircle(raster, eyeX * s, 495 * s, 60 * s, [46, 48, 56]);
    fillCircle(raster, eyeX * s, 495 * s, 47 * s, [240, 242, 245]);
    fillCircle(raster, eyeX * s, 495 * s, 21 * s, [46, 48, 56]);
  }
  const body: Array<[number, number]> = [];
  for (let i = 0; i <= 220; i++) {
    const t = i / 220;
    body.push([260 * s + t * 380 * s, (760 + Math.sin(t * 18) * 14 + Math.cos(t * 41) * 7) * s]);
  }
  body.push([640 * s, 1040 * s], [260 * s, 1040 * s]);
  fillPolygon(raster, body, [58, 92, 160]);

  const rand = lcg(0xc0ffee);
  const { width, height, data } = raster;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const grain = Math.round((rand() - 0.5) * 18);
      data[i] += grain;
      data[i + 1] += Math.round((rand() - 0.5) * 18);
      data[i + 2] += Math.round((rand() - 0.5) * 18);
    }
  }
  const luma = (idx: number): number => 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const l = luma(i);
      const right = luma(i + 4);
      const down = luma(i + width * 4);
      if (Math.abs(l - right) > 60 || Math.abs(l - down) > 60) {
        const ring = l > (right + down) / 2 ? -26 : 26;
        data[i] += ring;
        data[i + 1] += ring;
        data[i + 2] += ring;
      }
    }
  }
  for (let c = 0; c < 700; c++) {
    const cx = Math.floor(rand() * width);
    const cy = Math.floor(rand() < 0.5 ? rand() * 24 : height - 24 + rand() * 24);
    const r = 1 + Math.floor(rand() * 3);
    const crumb: [number, number, number] = rand() < 0.5 ? [46, 48, 56] : [240, 120, 90];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const i = (ny * width + nx) * 4;
        data[i] = crumb[0];
        data[i + 1] = crumb[1];
        data[i + 2] = crumb[2];
      }
    }
  }
  return raster;
}

/* ------------------------------------------------------------------ */
/* Shared assertions                                                   */
/* ------------------------------------------------------------------ */

function assertSchemaBudget(result: VectorTraceResult, label: string): void {
  expect(result.layers.length, `${label}: layers`).toBeGreaterThan(0);
  for (const layer of result.layers) {
    expect(layer.pathData.length, `${label}/${layer.name}: chars`).toBeLessThanOrEqual(SCHEMA_PATH_BUDGET);
    const nodes = Object.keys(layer.nodeTypes).length;
    expect(nodes, `${label}/${layer.name}: nodes`).toBeLessThanOrEqual(SCHEMA_NODE_BUDGET);
    // Strict canonical gate — the exact check the MotionDoc Zod refine runs.
    expect(vectorPathError(layer.pathData), `${label}/${layer.name}: validateSvgPath`).toBeNull();
    // Anchor parity with the editor's node enumeration (compact implicit
    // commands must still enumerate to the same anchor count).
    expect(countVectorAnchors(layer.pathData), `${label}/${layer.name}: anchors`).toBe(nodes);
  }
}

function baseDoc(): MotionDoc {
  return motionDocSchema.parse({
    id: 'budget-hotfix',
    title: 'Budget Hotfix',
    renderMode: '2dMinimal',
    format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
    typography: { archetype: 'precisionGrotesk' },
    brandKit: {},
    audio: {},
    background: {},
    beats: [
      {
        id: 'b1',
        displayName: 'Beat 1',
        role: 'premise',
        durationSec: 4,
        layers: [
          {
            id: 'src',
            kind: 'logo',
            name: 'Source',
            x: 50,
            y: 50,
            widthPct: 60,
            heightScale: 0.5,
            logoDataUrl: 'data:image/png;base64,AA==',
            z: 3,
          },
        ],
      },
    ],
  });
}

/** First-click commit: the StudioEdit op + full MotionDoc Zod parse. */
function commitTrace(result: VectorTraceResult): { doc: MotionDoc; notes: string[] } {
  const notes: string[] = [];
  const doc = applyStudioEdit(
    baseDoc(),
    { operation: 'traceImageToVectors', targetIds: ['src'], options: { result, hideSource: true } },
    notes
  );
  // 0 Zod validation failures on the committed document.
  motionDocSchema.parse(doc);
  return { doc, notes };
}

/* ------------------------------------------------------------------ */
/* Acceptance — 4 configs: {celArt, logo} × {parts, byColor} @ 100%    */
/* ------------------------------------------------------------------ */

const noisyRaster = buildNoisyCelArt(1080);
/** Shared celArt/parts result — cloned (never mutated in place) by later tests. */
let celPartsResult: VectorTraceResult | null = null;
function traceCelParts(): VectorTraceResult {
  if (!celPartsResult) {
    celPartsResult = traceRasterToVectors(noisyRaster, { mode: 'celArt', fidelity: 100, splitMode: 'parts' });
  }
  return celPartsResult;
}

describe('Hotfix · adaptive schema budget on noisy 1080² cel-art (Fidelity 100)', () => {
  const raster = noisyRaster;
  const configs: Array<{ name: string; mode: 'celArt' | 'logo'; splitMode: 'parts' | 'byColor' }> = [
    { name: 'celArt/parts', mode: 'celArt', splitMode: 'parts' },
    { name: 'celArt/byColor', mode: 'celArt', splitMode: 'byColor' },
    { name: 'logo/parts', mode: 'logo', splitMode: 'parts' },
    { name: 'logo/byColor', mode: 'logo', splitMode: 'byColor' },
  ];

  for (const config of configs) {
    it(`${config.name}: 0 Zod failures, ≤23k chars / ≤1900 nodes, first-click commit`, () => {
      const result =
        config.name === 'celArt/parts'
          ? traceCelParts()
          : traceRasterToVectors(raster, {
              mode: config.mode,
              fidelity: 100,
              splitMode: config.splitMode,
              maxColors: 8,
            });
      assertSchemaBudget(result, config.name);
      const { doc } = commitTrace(result);
      const committed = doc.beats[0].layers.filter((layer) => /^trace-src-/.test(layer.id));
      expect(committed.length, `${config.name}: committed layers`).toBe(result.layers.length);
      for (const layer of committed) {
        expect((layer.vectorPathData ?? '').length).toBeLessThanOrEqual(SCHEMA_PATH_BUDGET);
        expect(Object.keys(layer.vectorNodeTypes ?? {}).length).toBeLessThanOrEqual(SCHEMA_NODE_BUDGET);
      }
      expect(result.diagnostics, `${config.name}: diagnostics array`).toBeDefined();
    }, 300_000);
  }

  it('surfaces a concise auto-simplify note instead of failing', () => {
    // Subpath-floor fixture: hundreds of surviving ink crumbs merge into one
    // byColor plate whose minimum serialized size exceeds 23k, so the budget
    // loop MUST fire and report — never throw.
    const size = 720;
    const dense = makeRaster(size, size, [255, 255, 255]);
    paintGradient(dense, [126, 200, 227], [249, 213, 165], 35);
    fillPolygon(dense, [[120, 120], [600, 120], [600, 600], [120, 600]], [46, 48, 56]);
    fillPolygon(dense, [[140, 140], [580, 140], [580, 580], [140, 580]], [236, 216, 25]);
    const rand = lcg(0xbadc0de);
    for (let c = 0; c < 420; c++) {
      const cx = 30 + Math.floor(rand() * (size - 60));
      const cy = 30 + Math.floor(rand() * (size - 60));
      fillCircle(dense, cx, cy, 9, [46, 48, 56]);
    }
    const result = traceRasterToVectors(dense, { mode: 'celArt', fidelity: 100, splitMode: 'byColor' });
    const simplified = result.diagnostics?.find((line) =>
      /Auto-simplified \d+ complex paths? to stay within the 24k SVG budget\./.test(line)
    );
    expect(simplified, `expected auto-simplify note, got: ${JSON.stringify(result.diagnostics)}`).toBeTruthy();
    assertSchemaBudget(result, 'dense-crumb');
    const { notes } = commitTrace(result);
    expect(notes.join('\n')).toMatch(/Auto-simplified \d+ complex paths? to stay within the 24k SVG budget\./);
  }, 300_000);
});

/* ------------------------------------------------------------------ */
/* Spec 2 — de-speckle runs BEFORE Marching Squares                    */
/* ------------------------------------------------------------------ */

describe('Hotfix · pre-serialization de-speckle ordering', () => {
  it('keeps border crumbs out of the plate: crumb adds zero subpaths (A/B parity)', () => {
    // 360² gradient + ink square with a yellow fill (the plate legitimately
    // carries an outer + hole subpath) ± one tiny ink crumb hugging the top
    // frame edge. Morphological de-speckling runs BEFORE Stage 6's marching
    // squares, so adding the crumb must not change the plate's subpath count.
    const build = (withCrumb: boolean): RasterImage => {
      const raster = makeRaster(360, 360, [255, 255, 255]);
      paintGradient(raster, [126, 200, 227], [249, 213, 165], 35);
      fillPolygon(raster, [[80, 80], [280, 80], [280, 280], [80, 280]], [46, 48, 56]);
      fillPolygon(raster, [[90, 90], [270, 90], [270, 270], [90, 270]], [236, 216, 25]);
      // Droppable border crumb (below the Stage-4 speck floor) hugging the
      // top frame edge — the JPEG-ring crumb class from the hotfix repro.
      if (withCrumb) fillPolygon(raster, [[170, 2], [173, 2], [173, 5], [170, 5]], [236, 216, 25]);
      return raster;
    };
    const plateState = (result: VectorTraceResult): { subpaths: number; layers: number } => {
      const plate = result.layers.find((layer) => layer.role === 'silhouette');
      expect(plate, 'ink plate exists').toBeTruthy();
      return { subpaths: (plate!.pathData.match(/M /g) ?? []).length, layers: result.layers.length };
    };
    const clean = traceRasterToVectors(build(false), { mode: 'celArt', fidelity: 80, splitMode: 'parts' });
    const withCrumb = traceRasterToVectors(build(true), { mode: 'celArt', fidelity: 80, splitMode: 'parts' });
    // Stage 4 dropped the crumb (it never reaches Stage 6's marching squares):
    expect(withCrumb.stats.speckDropped, 'de-speckle dropped the crumb').toBeGreaterThan(clean.stats.speckDropped);
    expect(plateState(withCrumb), 'crumb must never inflate plate subpaths or layer count').toEqual(plateState(clean));
    assertSchemaBudget(withCrumb, 'crumb');
  }, 60_000);
});

/* ------------------------------------------------------------------ */
/* Spec 1 — fitLayerPath unit: budget loop + compact serialization     */
/* ------------------------------------------------------------------ */

describe('Hotfix · fitLayerPath budget loop', () => {
  const circleContour = (cx: number, cy: number, r: number, steps = 16): Array<{ x: number; y: number }> => {
    const points: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      points.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
    }
    return points;
  };

  it('fits a crumb-dense layer under the headroom budgets and passes validateSvgPath', () => {
    // One wavy focal blob + 360 tiny crumb subpaths: the ε passes alone
    // cannot converge (subpath floor), so pruning must finish the job.
    const focal: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 480; i++) {
      const angle = (i / 480) * Math.PI * 2;
      const radius = 240 + Math.sin(angle * 7) * 18 + Math.cos(angle * 13) * 9;
      focal.push({ x: 512 + Math.cos(angle) * radius, y: 512 + Math.sin(angle) * radius });
    }
    const crumbs: Array<{ x: number; y: number }>[] = [];
    for (let i = 0; i < 850; i++) {
      crumbs.push(circleContour(24 + (i % 35) * 28, 24 + Math.floor(i / 35) * 24, 5));
    }
    const fitted = fitLayerPath({
      contours: [{ points: focal }, ...crumbs.map((points) => ({ points }))],
      cornerThresholdDeg: 130,
      fidelity: 100,
      workingMaxDim: 1024,
    });
    expect(fitted.pathData.length).toBeLessThanOrEqual(SCHEMA_PATH_BUDGET);
    expect(fitted.nodeCount).toBeLessThanOrEqual(SCHEMA_NODE_BUDGET);
    expect(vectorPathError(fitted.pathData)).toBeNull();
    expect(fitted.autoSimplified, 'budget loop fired').toBe(true);
    expect(fitted.prunedSubpaths, 'smallest non-focal crumbs pruned').toBeGreaterThan(0);
    // The focal blob survives (never prune the largest subpath).
    expect(fitted.pathData.match(/M /g)?.length).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('omits redundant repeated command letters (compact serialization)', () => {
    // Gentle non-circular blob → every vertex stays smooth → all cubics;
    // only the FIRST cubic may carry an explicit `C` letter.
    const blob: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 240; i++) {
      const angle = (i / 240) * Math.PI * 2;
      const radius = 150 + Math.sin(angle * 3) * 45;
      blob.push({ x: 300 + Math.cos(angle) * radius, y: 300 + Math.sin(angle) * radius });
    }
    const fitted = fitLayerPath({
      contours: [{ points: blob }],
      cornerThresholdDeg: 130,
      fidelity: 100,
      workingMaxDim: 512,
    });
    expect(fitted.curveCount).toBeGreaterThan(4);
    const explicitC = (fitted.pathData.match(/C /g) ?? []).length;
    expect(explicitC, 'repeated C letters are omitted').toBe(1);
    expect(vectorPathError(fitted.pathData)).toBeNull();
    // Rounding: every serialized coordinate has at most 1 decimal.
    const numbers = fitted.pathData.match(/-?\d*\.?\d+/g) ?? [];
    for (const token of numbers) {
      const decimals = token.includes('.') ? token.split('.')[1].length : 0;
      expect(decimals).toBeLessThanOrEqual(1);
    }
  }, 60_000);
});

/* ------------------------------------------------------------------ */
/* Spec 3 — human-readable error handling                              */
/* ------------------------------------------------------------------ */

describe('Hotfix · trace error formatting', () => {
  it('the op describes an over-budget vectorPathData without raw Zod codes', () => {
    // Clone the shared celArt/parts result — the injected over-budget payload
    // must never mutate what other tests observe.
    const overBudget = structuredClone(traceCelParts());
    // Force the pre-hotfix failure shape: one layer beyond the hard cap.
    const victim = overBudget.layers.reduce((a, b) => (a.pathData.length >= b.pathData.length ? a : b));
    victim.pathData = `${victim.pathData}${'0 '.repeat(24_001 - victim.pathData.length)}`.slice(0, 24_001);
    let message = '';
    try {
      commitTrace(overBudget);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message, 'commit must fail for the injected over-budget payload').not.toBe('');
    expect(message).toMatch(/must be at most 24000 characters/);
    expect(message, 'never a raw Zod dump').not.toMatch(/too_big:|"code"|"issues"|invalid_type/);
  }, 300_000);

  it('formatTraceV2Error normalizes raw Zod dumps into one clean sentence', () => {
    const rawDump = JSON.stringify({
      issues: [
        { code: 'too_big', path: ['beats', 0, 'layers', 1, 'vectorPathData'], message: 'String must contain at most 24000 character(s)' },
      ],
    });
    const formatted = formatTraceV2Error(new Error(rawDump));
    expect(formatted).not.toMatch(/"code"|"issues"|too_big:/);
    expect(formatted).toMatch(/Lower Fidelity or Max Colors/);
    const nativePretty = new Error(
      'too_big: String must contain at most 24000 character(s)\n    at beats[0].layers[1].vectorPathData'
    );
    const formattedPretty = formatTraceV2Error(nativePretty);
    expect(formattedPretty).not.toMatch(/too_big:|at beats\[/);
    expect(formattedPretty).toMatch(/Lower Fidelity or Max Colors/);
    // Ordinary messages pass through (length-capped).
    expect(formatTraceV2Error(new Error('No usable foreground was detected.'))).toBe(
      'No usable foreground was detected.'
    );
    expect(formatTraceV2Error(undefined)).toMatch(/Something went wrong/);
  });
});
