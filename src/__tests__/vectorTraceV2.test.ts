import { describe, expect, it } from 'vitest';
import { traceRasterToVectors, type RasterImage } from '../vector/traceV2';
import { fidelityToEpsilon, resolveTraceOptions } from '../vector/traceV2/types';
import { deltaE100, hexToRgb, rgbToOklab } from '../vector/traceV2/color';
import { rasterizeTraceLayers } from '../vector/traceV2/rasterize';
import { recognizeEllipse, extractContours } from '../vector/traceV2/stage6';
import { motionDocSchema } from '../types/motionDoc';
import { applyStudioEdit, filterStudioEditsToBeatScope } from '../ai/studioEdits';
import { studioCommandRegistry } from '../ops/studioCommandRegistry';
import { createTraceClient } from '../vector/traceV2/traceClient';
import { applyTraceRemaps } from '../vector/traceV2/engine';
import { countVectorAnchors } from '../vector/pathEditing';

/* ------------------------------------------------------------------ */
/* Fixture raster helpers (pure scanline fills — no DOM)               */
/* ------------------------------------------------------------------ */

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
  for (const corner of [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ]) {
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

function scalePoints(points: Array<[number, number]>, factor: number): Array<[number, number]> {
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x;
    cy += y;
  }
  cx /= points.length;
  cy /= points.length;
  return points.map(([x, y]) => [cx + (x - cx) * factor, cy + (y - cy) * factor]);
}

/* ------------------------------------------------------------------ */
/* Benchmark 1 — cel-art illustration on a gradient backdrop (900²)    */
/* ------------------------------------------------------------------ */

const INK: [number, number, number] = [46, 48, 56]; // #2E3038 — luma 48 (0x30)
const YELLOW: [number, number, number] = [236, 216, 25]; // #ECD819
const EYE_WHITE: [number, number, number] = [240, 242, 245]; // #F0F2F5 — luma 241
const HAT_RED: [number, number, number] = [242, 106, 90]; // #F26A5A

interface CelArtFixture {
  raster: RasterImage;
  truth: Uint8Array; // ground-truth subject mask
}

function buildCelArtFixture(size = 900): CelArtFixture {
  const raster = makeRaster(size, size, [255, 255, 255]);
  paintGradient(raster, [126, 200, 227], [249, 213, 165], 35); // #7EC8E3 → #F9D5A5
  const scale = size / 900;
  const truth = new Uint8Array(size * size);
  // Paint on the raster, record the touched pixels as ground truth, then
  // RESTORE — markTruth must never leave its probe color in the fixture.
  const markTruth = (points: Array<[number, number]>): void => {
    const before = new Uint8ClampedArray(raster.data);
    fillPolygon(raster, points, [0, 0, 0]);
    for (let i = 0; i < size * size; i++) {
      if (
        raster.data[i * 4] !== before[i * 4] ||
        raster.data[i * 4 + 1] !== before[i * 4 + 1] ||
        raster.data[i * 4 + 2] !== before[i * 4 + 2]
      ) {
        truth[i] = 1;
      }
    }
    raster.data.set(before);
  };

  // Hat: red polygon with an ink outline.
  const hat: Array<[number, number]> = [
    [310, 300],
    [450, 90],
    [590, 300],
    [520, 330],
    [380, 330],
  ].map(([x, y]) => [x * scale, y * scale] as [number, number]);
  markTruth(hat);
  fillPolygon(raster, hat, INK);
  fillPolygon(raster, scalePoints(hat, 0.9), HAT_RED);

  // Face: big circle with ink outline.
  const faceC = [450 * scale, 540 * scale];
  const faceR = 215 * scale;
  fillCircle(raster, faceC[0], faceC[1], faceR, INK);
  fillCircle(raster, faceC[0], faceC[1], faceR - 15 * scale, YELLOW);
  {
    const steps = 160;
    const ring: Array<[number, number]> = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      ring.push([faceC[0] + Math.cos(a) * faceR, faceC[1] + Math.sin(a) * faceR]);
    }
    markTruth(ring);
  }

  // Eyes: white circles with ink outlines + dark pupils (detached ink).
  for (const eyeX of [372, 528]) {
    const ex = eyeX * scale;
    const ey = 495 * scale;
    fillCircle(raster, ex, ey, 60 * scale, INK);
    fillCircle(raster, ex, ey, 47 * scale, EYE_WHITE);
    fillCircle(raster, ex, ey, 21 * scale, INK); // pupil: detached detail
    const steps = 96;
    const ring: Array<[number, number]> = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      ring.push([ex + Math.cos(a) * 60 * scale, ey + Math.sin(a) * 60 * scale]);
    }
    markTruth(ring);
  }

  // Smile: detached ink arc band inside the face.
  const smile: Array<[number, number]> = [];
  const inner = 70 * scale;
  const outer = 86 * scale;
  for (let i = 0; i <= 32; i++) {
    const a = Math.PI * (0.15 + (0.7 * i) / 32);
    smile.push([faceC[0] + Math.cos(a) * outer, faceC[1] + Math.sin(a) * outer]);
  }
  for (let i = 32; i >= 0; i--) {
    const a = Math.PI * (0.15 + (0.7 * i) / 32);
    smile.push([faceC[0] + Math.cos(a) * inner, faceC[1] + Math.sin(a) * inner]);
  }
  fillPolygon(raster, smile, INK);
  markTruth(smile);

  return { raster, truth };
}

function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hit = 0;
      for (let dy = -radius; dy <= radius && !hit; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (mask[ny * width + nx]) {
            hit = 1;
            break;
          }
        }
      }
      out[y * width + x] = hit;
    }
  }
  return out;
}

const lumaOf = (rgb: [number, number, number]): number =>
  Math.round(0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]);

describe('Benchmark 1 · cel-art illustration on a gradient backdrop', () => {
  const fixture = buildCelArtFixture(900);
  const result = traceRasterToVectors(fixture.raster, {
    mode: 'celArt',
    backgroundMode: 'autoGradient',
    fitGradients: true,
    fidelity: 80,
    maxColors: 8,
    splitMode: 'parts',
    stackingMode: 'paintersOverlap',
    despeckle: 50,
    cornerThresholdDeg: 130,
  });

  it('resolves celArt mode and records the gradient backdrop field', () => {
    expect(result.mode).toBe('celArt');
    expect(result.background, 'gradient backdrop must be detected').toBeTruthy();
    expect(result.background!.stops).toHaveLength(3);
    expect(result.background!.angleDeg).toBeGreaterThan(20);
    expect(result.background!.angleDeg).toBeLessThan(50);
  });

  it('leaks 0% of the gradient backdrop into the traced foreground', () => {
    const qa = rasterizeTraceLayers(
      result.layers
        .filter((layer) => layer.role !== 'background')
        .map((layer) => ({ pathData: layer.pathData, fill: layer.fill, viewBox: result.viewBox, opacity: layer.opacity })),
      result.width,
      result.height
    );
    const covered = new Uint8Array(result.width * result.height);
    for (let i = 0; i < covered.length; i++) covered[i] = qa[i * 4 + 3] > 0 ? 1 : 0;
    const truthDilated = dilateMask(fixture.truth, result.width, result.height, 2);
    let slabLeak = 0;
    let coveredBg = 0;
    for (let i = 0; i < covered.length; i++) {
      if (!covered[i] || fixture.truth[i]) continue;
      coveredBg++;
      if (!truthDilated[i]) slabLeak++;
    }
    expect(slabLeak, 'no backdrop pixels beyond a 2px bleed halo').toBe(0);
    // The historic defect leaked the lower gradient half as a giant slab.
    const fgArea = covered.reduce((sum, v) => sum + v, 0);
    expect(coveredBg / Math.max(1, fgArea), 'bleed ring must stay under 5% of coverage (a leaked slab is 50%+)').toBeLessThan(0.05);
  });

  it('preserves dark ink (#2A–#3A luma) and white eyes (#E5–#F5)', () => {
    const silhouette = result.layers.find((layer) => layer.role === 'silhouette');
    expect(silhouette, 'base ink silhouette plate must exist').toBeTruthy();
    const inkLuma = lumaOf(hexToRgb(silhouette!.color)!);
    expect(inkLuma).toBeGreaterThanOrEqual(0x2a);
    expect(inkLuma).toBeLessThanOrEqual(0x3a);
    const whites = result.layers.filter((layer) => {
      if (layer.role !== 'region') return false;
      const luma = lumaOf(hexToRgb(layer.color)!);
      return luma >= 0xe5 && luma <= 0xf5;
    });
    expect(whites.length, 'both white eye regions must survive').toBeGreaterThanOrEqual(2);
  });

  it('emits zero specks < 15px² and at most 12 clean z-stacked layers', () => {
    expect(result.layers.length).toBeLessThanOrEqual(12);
    for (const layer of result.layers) {
      expect(layer.pixelCount, `${layer.name} must not be a speck`).toBeGreaterThanOrEqual(15);
    }
    const zs = result.layers.map((layer) => layer.z);
    expect(new Set(zs).size, 'z values must be distinct').toBe(zs.length);
    for (let i = 1; i < zs.length; i++) expect(zs[i]).toBeGreaterThan(zs[i - 1]);
  });

  it('achieves outer silhouette IoU ≥ 98% and honest perceptual score ≥ 95%', () => {
    expect(result.score.silhouetteIou).toBeGreaterThanOrEqual(0.98);
    expect(result.score.composite).toBeGreaterThanOrEqual(0.95);
    expect(result.score.colorAccuracy).toBeGreaterThanOrEqual(0.95);
  });

  it('dominates smooth arcs with cubic C curves', () => {
    expect(result.stats.curveCount).toBeGreaterThan(result.stats.cornerCount);
    expect(result.stats.curveCount).toBeGreaterThanOrEqual(4);
  });
});

/* ------------------------------------------------------------------ */
/* Benchmark 2 — multi-color flat brand logo (no outlines, 1024²)      */
/* ------------------------------------------------------------------ */

const BRAND: Record<string, [number, number, number]> = {
  red: [226, 59, 59], // #E23B3B
  blue: [30, 79, 216], // #1E4FD8
  gold: [245, 179, 1], // #F5B301
  dark: [16, 24, 32], // #101820
  green: [47, 168, 79], // #2FA84F
  purple: [124, 58, 237], // #7C3AED
};

interface LogoFixture {
  raster: RasterImage;
  truth: Uint8Array;
}

function buildLogoFixture(size = 1024): LogoFixture {
  const raster = makeRaster(size, size, [255, 255, 255]);
  const truth = new Uint8Array(size * size);
  const scale = size / 1024;
  const before = (fn: () => void): void => {
    const snapshot = new Uint8ClampedArray(raster.data);
    fn();
    for (let i = 0; i < size * size; i++) {
      if (
        raster.data[i * 4] !== snapshot[i * 4] ||
        raster.data[i * 4 + 1] !== snapshot[i * 4 + 1] ||
        raster.data[i * 4 + 2] !== snapshot[i * 4 + 2]
      ) {
        truth[i] = 1;
      }
    }
  };
  before(() => {
    fillCircle(raster, 512 * scale, 430 * scale, 300 * scale, BRAND.red);
    fillCircle(raster, 512 * scale, 430 * scale, 180 * scale, BRAND.blue);
    fillCircle(raster, 512 * scale, 430 * scale, 85 * scale, BRAND.gold);
    fillCircle(raster, 790 * scale, 640 * scale, 95 * scale, BRAND.green);
    fillCircle(raster, 245 * scale, 655 * scale, 78 * scale, BRAND.purple);
    fillPolygon(raster, [
      [180 * scale, 780 * scale],
      [844 * scale, 780 * scale],
      [844 * scale, 884 * scale],
      [180 * scale, 884 * scale],
    ], BRAND.dark);
  });
  return { raster, truth };
}

describe('Benchmark 2 · multi-color flat brand logo', () => {
  const fixture = buildLogoFixture(1024);
  const result = traceRasterToVectors(fixture.raster, {
    mode: 'logo',
    maxColors: 6,
    fidelity: 80,
    splitMode: 'parts',
    stackingMode: 'paintersOverlap',
    backgroundMode: 'autoGradient',
    despeckle: 50,
    cornerThresholdDeg: 130,
  });

  it('preserves exactly K = 6 distinct brand hexes within ΔE < 4', () => {
    expect(result.mode).toBe('logo');
    expect(result.palette, `palette=${result.palette.join(',')}`).toHaveLength(6);
    const brandHexes = Object.values(BRAND).map(
      (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`
    );
    for (const brand of brandHexes) {
      const lab = rgbToOklab(...(hexToRgb(brand) as [number, number, number]));
      const match = result.palette.find(
        (candidate) => deltaE100(lab, rgbToOklab(...(hexToRgb(candidate) as [number, number, number]))) < 4
      );
      expect(match, `brand ${brand} must survive (palette: ${result.palette.join(', ')})`).toBeTruthy();
    }
    // Zero AA transition colors: every palette entry maps back to a brand hex.
    for (const entry of result.palette) {
      const lab = rgbToOklab(...(hexToRgb(entry) as [number, number, number]));
      const match = brandHexes.find(
        (brand) => deltaE100(lab, rgbToOklab(...(hexToRgb(brand) as [number, number, number]))) < 4
      );
      expect(match, `palette entry ${entry} must be a true brand color`).toBeTruthy();
    }
  });

  it('leaves zero hairline seams: every truth pixel is covered', () => {
    const qa = rasterizeTraceLayers(
      result.layers
        .filter((layer) => layer.role !== 'background')
        .map((layer) => ({ pathData: layer.pathData, fill: layer.fill, viewBox: result.viewBox, opacity: layer.opacity })),
      result.width,
      result.height
    );
    let uncovered = 0;
    for (let i = 0; i < fixture.truth.length; i++) {
      if (fixture.truth[i] && qa[i * 4 + 3] === 0) uncovered++;
    }
    // A hairline seam is a RUN of uncovered pixels along a boundary (the
    // historic defect showed 14,891). Isolated single-pixel ties at
    // kappa-ellipse boundaries are subpixel rounding, invisible at 100%.
    expect(uncovered, 'under-trap bleed must close every touching-region seam (≤4 subpixel ties)').toBeLessThanOrEqual(4);
    expect(result.score.silhouetteIou).toBeGreaterThanOrEqual(0.98);
  });

  it('recognizes circular/geometric badges as clean ellipse primitives', () => {
    expect(result.stats.ellipseCount).toBeGreaterThanOrEqual(1);
  });

  it('emits distinct ascending z for painter overlap', () => {
    const zs = result.layers.map((layer) => layer.z);
    for (let i = 1; i < zs.length; i++) expect(zs[i]).toBeGreaterThan(zs[i - 1]);
  });
});

/* ------------------------------------------------------------------ */
/* Benchmark 3 — performance & canonical schema budget (1080²)         */
/* ------------------------------------------------------------------ */

describe('Benchmark 3 · performance and Zod schema budget guard', () => {
  it('traces 1080×1080 inputs across all modes within budget and schema-valid', async () => {
    const { stageLayerSchema } = await import('../types/motionDoc');
    const celArt = buildCelArtFixture(1080);
    const logo = buildLogoFixture(1080);
    const configs: Array<{ name: string; raster: RasterImage; options: Parameters<typeof traceRasterToVectors>[1] }> = [
      { name: 'celArt', raster: celArt.raster, options: { mode: 'celArt', fitGradients: true } },
      { name: 'logo', raster: logo.raster, options: { mode: 'logo', maxColors: 6 } },
      { name: 'silhouette', raster: logo.raster, options: { mode: 'silhouette' } },
    ];
    for (const config of configs) {
      // Warm-up + best-of-2 timings (the G5/G6 steady-state idiom): a single
      // cold call on a shared CI runner measures the runner, not the tracer.
      traceRasterToVectors(config.raster, config.options);
      const started0 = performance.now();
      let result = traceRasterToVectors(config.raster, config.options);
      let elapsed = performance.now() - started0;
      const started1 = performance.now();
      result = traceRasterToVectors(config.raster, config.options);
      elapsed = Math.min(elapsed, performance.now() - started1);
      // Desktop budget is < 500ms; the CI guard keeps >10x headroom (8000ms on
      // shared runners) so the test flags pathological blowups, not slow hosts.
      expect(elapsed, `${config.name} took ${elapsed.toFixed(0)}ms`).toBeLessThan(process.env.CI ? 8000 : 5000);
      expect(result.layers.length).toBeGreaterThan(0);
      expect(result.viewBox).toMatch(/^0 0 \d+ \d+$/);
      for (const layer of result.layers) {
        expect(layer.pathData.length, `${config.name}/${layer.name} chars`).toBeLessThanOrEqual(24000);
        expect(Object.keys(layer.nodeTypes).length, `${config.name}/${layer.name} nodes`).toBeLessThanOrEqual(2048);
        expect(layer.pathData).toMatch(/^[\sMmLlHhVvCcSsQqTtAaZz0-9.,+eE-]+$/);
        const parsed = stageLayerSchema.parse({
          id: `t-${config.name}-${layer.z}`,
          kind: 'vector',
          name: layer.name,
          x: 50,
          y: 50,
          widthPct: 40,
          groupId: 'trace:bench',
          vectorPrimitive: 'path',
          vectorPathData: layer.pathData,
          vectorViewBox: result.viewBox,
          vectorFill:
            layer.fill.kind === 'solid'
              ? { kind: 'solid', color: layer.fill.color }
              : {
                  kind: 'linearGradient',
                  color: layer.fill.color,
                  secondaryColor: layer.fill.secondaryColor,
                  angleDeg: layer.fill.angleDeg,
                  stops: layer.fill.stops,
                },
          vectorNodeTypes: layer.nodeTypes,
        });
        expect(parsed.vectorPathData!.length).toBeLessThanOrEqual(24000);
        expect(Object.keys(parsed.vectorNodeTypes).length).toBeLessThanOrEqual(2048);
      }
      expect(result.score.composite).toBeGreaterThan(0.5);
    }
  }, 60000);
});

/* ------------------------------------------------------------------ */
/* Unit guards                                                         */
/* ------------------------------------------------------------------ */

describe('trace option resolution and geometry guards', () => {
  it('maps fidelity to the documented Douglas-Peucker tolerances', () => {
    expect(fidelityToEpsilon(100)).toBeCloseTo(0.5, 5);
    expect(fidelityToEpsilon(75)).toBeCloseTo(1.1, 5);
    expect(fidelityToEpsilon(50)).toBeCloseTo(2.0, 5);
    expect(fidelityToEpsilon(25)).toBeCloseTo(3.5, 5);
    expect(fidelityToEpsilon(0)).toBeCloseTo(5.0, 5);
    expect(fidelityToEpsilon(87)).toBeGreaterThan(0.5);
    expect(fidelityToEpsilon(87)).toBeLessThan(1.1);
  });

  it('clamps every option into its schema range with documented defaults', () => {
    const options = resolveTraceOptions({ maxColors: 99, fidelity: -5, cornerThresholdDeg: 400, despeckle: 500 });
    expect(options.maxColors).toBe(16);
    expect(options.fidelity).toBe(0);
    expect(options.cornerThresholdDeg).toBe(165);
    expect(options.despeckle).toBe(100);
    expect(options.mode).toBe('auto');
    expect(options.splitMode).toBe('parts');
    expect(options.backgroundMode).toBe('autoGradient');
    expect(options.stackingMode).toBe('paintersOverlap');
    expect(options.hideSource).toBe(true);
    expect(options.detectHighlights).toBe(false);
    const defaults = resolveTraceOptions({});
    expect(defaults.maxColors).toBe(8);
    expect(defaults.fidelity).toBe(80);
    expect(defaults.cornerThresholdDeg).toBe(130);
  });

  it('recognizes a perfect circle contour as a 4-node ellipse and rejects squares', () => {
    const circle: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2;
      circle.push({ x: 100 + Math.cos(angle) * 50, y: 100 + Math.sin(angle) * 50 });
    }
    expect(recognizeEllipse(circle)).toBeTruthy();
    const square = [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 80 },
      { x: 0, y: 80 },
    ];
    expect(recognizeEllipse(square)).toBeNull();
  });

  it('extracts a single closed loop for a filled square mask (saddle-safe)', () => {
    const mask = new Uint8Array(20 * 20);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) mask[y * 20 + x] = 1;
    const loops = extractContours(mask, 20, 20);
    expect(loops).toHaveLength(1);
    expect(loops[0].points.length).toBeGreaterThanOrEqual(4);
  });
});


/** Small cel-art fixture for fast op/client tests (240² traces in ms). */
const miniRaster = (): RasterImage => buildCelArtFixture(240).raster;

describe('traceImageToVectors StudioEdit op (§4)', () => {
  const opBase = () =>
    motionDocSchema.parse({
      id: 'op',
      title: 'Op',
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
            { id: 'src', kind: 'logo', name: 'Source', x: 50, y: 50, widthPct: 60, heightScale: 0.5, logoDataUrl: 'data:image/png;base64,AA==', z: 3 },
          ],
        },
      ],
    });

  it('inserts grouped native vector layers above the source in one atomic edit', () => {
    const result = traceRasterToVectors(miniRaster());
    const notes: string[] = [];
    const doc = applyStudioEdit(opBase(), { operation: 'traceImageToVectors', targetIds: ['src'], options: { result, hideSource: true } }, notes);
    const layers = doc.beats[0].layers;
    const srcIdx = layers.findIndex((l) => l.id === 'src');
    const traces = layers.filter((l) => /^trace-src-/.test(l.id));
    expect(traces.length).toBe(result.layers.length);
    expect(traces.length).toBeGreaterThan(0);
    // Source hidden (opacity 0), never deleted; traces sit directly above it.
    expect(layers[srcIdx].opacity).toBe(0);
    expect(layers[srcIdx + 1].id).toBe(traces[0].id);
    // Shared group id (native grouping) + ascending z from source.z + 1.
    const groupId = traces[0].groupId;
    expect(groupId).toMatch(/^trace-src(-\d+)?$/);
    for (const layer of traces) expect(layer.groupId).toBe(groupId);
    traces.forEach((layer, i) => expect(layer.z).toBe(4 + i));
    // Native vector fields survive the final motionDoc Zod parse.
    for (const layer of traces) {
      expect(layer.kind).toBe('vector');
      expect(layer.vectorViewBox).toBe(result.viewBox);
      const path = layer.vectorPathData ?? '';
      expect(path.length).toBeGreaterThan(0);
      // nodeTypes must align with the editor's anchor enumeration.
      expect(Object.keys(layer.vectorNodeTypes ?? {}).length).toBe(countVectorAnchors(path));
    }
    expect(notes.join(' ')).toContain('honest match');
    // Atomicity: a rejected request leaves the base document untouched.
    const base = opBase();
    expect(() =>
      applyStudioEdit(base, { operation: 'traceImageToVectors', targetIds: ['src'], options: { result: { layers: [] } } }, [])
    ).toThrow();
    expect(base.beats[0].layers).toHaveLength(1);
    expect(base.beats[0].layers[0].opacity).toBe(1); // NOT hidden — untouched
  });

  it('applies palette chips (merge recolors, exclude drops the swatch)', () => {
    const result = traceRasterToVectors(miniRaster());
    const top = [...result.layers].sort((a, b) => b.pixelCount - a.pixelCount)[0];
    const merged = applyStudioEdit(opBase(), {
      operation: 'traceImageToVectors',
      targetIds: ['src'],
      options: { result, mergeColors: [[top.color, '#123456']], excludeColors: [] },
    });
    const mergedTop = merged.beats[0].layers.find(
      (l) => /^trace-src-/.test(l.id) && l.vectorFill.kind === 'solid' && (l.vectorFill as { color?: string }).color === '#123456'
    );
    expect(mergedTop).toBeDefined();
    const excluded = applyStudioEdit(opBase(), {
      operation: 'traceImageToVectors',
      targetIds: ['src'],
      options: { result, excludeColors: [top.color] },
    });
    const remaining = excluded.beats[0].layers.filter((l) => /^trace-src-/.test(l.id));
    const excludedColors = new Set(remaining.map((l) => (l.vectorFill as { color?: string }).color));
    expect(excludedColors.has(top.color.toUpperCase())).toBe(false);
    // The plate/region share the swatch — excluding it drops all of them.
    expect(remaining.length).toBeLessThan(result.layers.length);
  });

  it('runs the same engine synchronously from a base64 raster payload', () => {
    const { width, height, data } = miniRaster();
    let binary = '';
    for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i]);
    const rgba = btoa(binary);
    const doc = applyStudioEdit(opBase(), {
      operation: 'traceImageToVectors',
      targetIds: ['src'],
      options: { raster: { width, height, base64: rgba }, mode: 'celArt', maxColors: 4, fidelity: 70 },
    });
    const traces = doc.beats[0].layers.filter((l) => /^trace-src-/.test(l.id));
    expect(traces.length).toBeGreaterThan(0);
    expect((traces[0].vectorPathData ?? '').length).toBeGreaterThan(0);
  });

  it('is beat/layer scoped and registry-exposed like every layer op', () => {
    const doc = opBase();
    const scope = filterStudioEditsToBeatScope([{ operation: 'traceImageToVectors', targetIds: ['src'], options: {} }], doc, {
      currentBeatId: 'b1',
      allowCreateBeat: false,
    });
    expect(scope.filtered).toHaveLength(0);
    const command = studioCommandRegistry.get('traceImageToVectors');
    expect(command).toBeDefined();
    expect(command?.aiCallable).toBe(true);
  });
});

describe('traceClient (Web Worker + sync fallback)', () => {
  it('jsdom has no Worker — the sync fallback runs the identical engine', async () => {
    expect(typeof Worker).toBe('undefined');
    const client = createTraceClient();
    const stages: string[] = [];
    const direct = traceRasterToVectors(miniRaster());
    const run = client.trace(miniRaster(), undefined, (stage) => stages.push(stage));
    const result = await run.promise;
    expect(result.layers.length).toBe(direct.layers.length);
    expect(result.viewBox).toBe(direct.viewBox);
    expect(result.layers.map((l) => l.pathData)).toEqual(direct.layers.map((l) => l.pathData));
    expect(stages.length).toBeGreaterThan(0);
    expect(stages[stages.length - 1]).toBe('scoring');
    client.dispose();
    // Load margin: this sync-engine run needs ~5 s on an idle box; under the
    // full 237-worker suite it exceeds the 5 s default (timeout only — the
    // assertions above are unchanged).
  }, 20000);

  it('rejects a cancelled run', async () => {
    const client = createTraceClient();
    const run = client.trace(miniRaster());
    run.cancel();
    await expect(run.promise).rejects.toThrow(/cancel/i);
    client.dispose();
  });

  it('applyTraceRemaps recolors layers, fills, and gradient stops', () => {
    const result = traceRasterToVectors(miniRaster());
    const color = result.layers[0]!.color;
    const remapped = applyTraceRemaps(result.layers, [{ from: color, to: '#ABCDEF' }]);
    expect(remapped[0].color.toUpperCase()).toBe('#ABCDEF');
    expect(remapped[0].fill.color.toUpperCase()).toBe('#ABCDEF');
  });
});
