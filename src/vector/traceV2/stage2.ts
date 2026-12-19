/**
 * Stage 2 — Gradient-Aware Background Isolation.
 *
 * 1. Alpha-first bypass when the border already carries transparency.
 * 2. 2D linear OKLab plane fit over a 2px border ring with outlier rejection
 *    (subject touching an edge must not poison the model). RMSE < 8 ΔE100
 *    classifies the border as a gradient backdrop and records
 *    `{ angleDeg, stops }` for the keepAsLayer background layer.
 * 3. Edge-barrier geodesic flood-fill from the border: a pixel joins the
 *    background only when it agrees with the plane (ΔE < T_bg) AND carries
 *    low local gradient (|∇I| < T_edge), so smooth gradient backdrops are
 *    fully consumed while subject outlines stop the flood dead.
 */

import { deltaE100, evalRgbPlane, fitRgbPlane, medianRgbPlane, planeAngleDeg, rgbToHex, rgbToOklab, type RgbPlane } from './color';
import type { RasterImage, TraceBackgroundField, TraceBackgroundMode, TraceGradientStop } from './types';

export const T_BG = 14; // ΔE100 vs the background plane
export const T_EDGE = 18; // ΔE100 local gradient gate
export const PLANE_RMSE_LIMIT = 8; // ΔE100 border-fit residual for a gradient backdrop

export interface BackgroundIsolation {
  /** 1 = background, 0 = foreground. */
  backgroundMask: Uint8Array;
  /** Foreground = !background (alpha already honored). */
  foregroundMask: Uint8Array;
  /** Plane used by the geodesic gate (gradient or border-median flat). */
  plane: RgbPlane | null;
  /** Gradient backdrop field when the border fit qualified. */
  background?: TraceBackgroundField;
  /** Alpha-only bypass was used (transparent borders). */
  alphaBypass: boolean;
}

function borderRingSamples(src: RasterImage): Array<{ x: number; y: number; rgb: [number, number, number] }> {
  const { width, height, data } = src;
  const samples: Array<{ x: number; y: number; rgb: [number, number, number] }> = [];
  const ring = 2;
  const add = (x: number, y: number): void => {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 16) return;
    samples.push({ x, y, rgb: [data[i], data[i + 1], data[i + 2]] as [number, number, number] });
  };
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < ring; y++) {
      add(x, y);
      add(x, height - 1 - y);
    }
  }
  for (let y = ring; y < height - ring; y++) {
    for (let x = 0; x < ring; x++) {
      add(x, y);
      add(width - 1 - x, y);
    }
  }
  return samples;
}

/** Reject border samples that disagree with the ring median (subject leaks). */
function rejectOutliers(
  samples: Array<{ x: number; y: number; rgb: [number, number, number] }>
): Array<{ x: number; y: number; rgb: [number, number, number] }> {
  if (samples.length < 12) return samples;
  const median = medianRgbPlane(samples);
  const medianLab = rgbToOklab(median.c0[0], median.c0[1], median.c0[2]);
  const keep = samples.filter((s) => deltaE100(rgbToOklab(...s.rgb), medianLab) < 40);
  // Subject touching an edge removes outliers but never the whole ring.
  return keep.length >= Math.max(6, Math.floor(samples.length * 0.2)) ? keep : samples;
}

export function gradientStopsFromPlane(plane: RgbPlane, width: number, height: number, angleDeg: number): TraceGradientStop[] {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  // Project the image extent onto the gradient axis.
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: 0, y: height },
    { x: width, y: height },
  ];
  let min = Infinity;
  let max = -Infinity;
  for (const c of corners) {
    const t = c.x * dx + c.y * dy;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  const center = { x: width / 2, y: height / 2 };
  const span = Math.max(1, max - min);
  const stops: TraceGradientStop[] = [];
  for (const offset of [0, 0.5, 1]) {
    const t = min + span * offset;
    const projection = t - (center.x * dx + center.y * dy);
    const rgb = evalRgbPlane(plane, center.x + dx * projection, center.y + dy * projection);
    stops.push({ offset, color: rgbToHex(rgb[0], rgb[1], rgb[2]), opacity: 1 });
  }
  return stops;
}

/**
 * Run Stage 2. `mode` follows the resolved backgroundMode option.
 */
export function isolateBackground(
  src: RasterImage,
  mode: TraceBackgroundMode,
  planes?: Float32Array[]
): BackgroundIsolation {
  const { width, height, data } = src;
  const n = width * height;

  // 1. Alpha-first bypass.
  if (mode === 'alpha') {
    const backgroundMask = new Uint8Array(n);
    let transparent = 0;
    for (let i = 0; i < n; i++) {
      if (data[i * 4 + 3] < 16) {
        backgroundMask[i] = 1;
        transparent++;
      }
    }
    if (transparent > 0) {
      return {
        backgroundMask,
        foregroundMask: backgroundMask.map((v) => (v ? 0 : 1)) as Uint8Array,
        plane: null,
        alphaBypass: true,
      };
    }
    // No transparency → nothing to isolate.
    return { backgroundMask, foregroundMask: new Uint8Array(n).fill(1), plane: null, alphaBypass: true };
  }

  if (mode === 'none') {
    return { backgroundMask: new Uint8Array(n), foregroundMask: new Uint8Array(n).fill(1), plane: null, alphaBypass: false };
  }

  // 2. Border plane fit with outlier rejection.
  const ring = rejectOutliers(borderRingSamples(src));
  let plane = fitRgbPlane(ring);
  const gradientQualified = plane !== null && plane.rmse100 < PLANE_RMSE_LIMIT;
  if (!gradientQualified) plane = medianRgbPlane(ring);
  const background: TraceBackgroundField | undefined =
    gradientQualified && plane
      ? { angleDeg: planeAngleDeg(plane), stops: gradientStopsFromPlane(plane, width, height, planeAngleDeg(plane)) }
      : undefined;

  // 3. Edge-barrier geodesic flood-fill from every border pixel.
  const backgroundMask = new Uint8Array(n);
  if (plane) {
    const queue: number[] = [];
    // Squared-ΔE gate: no sqrt, no object allocation — this runs once per
    // background pixel (700k+ at 1024²), so the hot path must be lean.
    const T_BG2 = T_BG * T_BG;
    const T_EDGE2 = T_EDGE * T_EDGE;
    const gate = planes
      ? (i: number): boolean => {
          const x = i % width;
          const y = (i / width) | 0;
          const PL = planes[0];
          const PA = planes[1];
          const PB = planes[2];
          // Predicted color from the code-space plane → OKLab (inline).
          const pr = Math.min(255, Math.max(0, plane.c0[0] + plane.ax[0] * x + plane.ay[0] * y)) / 255;
          const pg = Math.min(255, Math.max(0, plane.c0[1] + plane.ax[1] * x + plane.ay[1] * y)) / 255;
          const pb = Math.min(255, Math.max(0, plane.c0[2] + plane.ax[2] * x + plane.ay[2] * y)) / 255;
          const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
          const lr = lin(pr);
          const lg = lin(pg);
          const lb = lin(pb);
          // linear sRGB → LMS → cbrt → OKLab (mirrors oklab.ts exactly).
          const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
          const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
          const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;
          const l_ = Math.cbrt(Math.max(0, l));
          const m_ = Math.cbrt(Math.max(0, m));
          const s_ = Math.cbrt(Math.max(0, s));
          const prl = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
          const pra = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
          const prb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
          const dl = (PL[i] - prl) * 100;
          const da = (PA[i] - pra) * 100;
          const db = (PB[i] - prb) * 100;
          if (dl * dl + da * da + db * db >= T_BG2) return false;
          // Local gradient: max squared ΔE to 4-neighbors (same metric).
          let max = 0;
          const nb = (j: number): void => {
            const ddl = (PL[i] - PL[j]) * 100;
            const dda = (PA[i] - PA[j]) * 100;
            const ddb = (PB[i] - PB[j]) * 100;
            const d2 = ddl * ddl + dda * dda + ddb * ddb;
            if (d2 > max) max = d2;
          };
          if (x > 0) nb(i - 1);
          if (x < width - 1) nb(i + 1);
          if (y > 0) nb(i - width);
          if (y < height - 1) nb(i + width);
          return max < T_EDGE2;
        }
      : (i: number): boolean => {
          const x = i % width;
          const y = (i / width) | 0;
          const lab = rgbToOklab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
          const predicted = evalRgbPlane(plane, x, y);
          if (deltaE100(lab, rgbToOklab(predicted[0], predicted[1], predicted[2])) >= T_BG) return false;
          let max = 0;
          const nb = (j: number): void => {
            const other = rgbToOklab(data[j * 4], data[j * 4 + 1], data[j * 4 + 2]);
            max = Math.max(max, deltaE100(lab, other));
          };
          if (x > 0) nb(i - 1);
          if (x < width - 1) nb(i + 1);
          if (y > 0) nb(i - width);
          if (y < height - 1) nb(i + width);
          return max < T_EDGE;
        };
    const seed = (i: number): void => {
      if (!backgroundMask[i] && gate(i)) {
        backgroundMask[i] = 1;
        queue.push(i);
      }
    };
    for (let x = 0; x < width; x++) {
      seed(x);
      seed((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
      seed(y * width);
      seed(y * width + width - 1);
    }
    let head = 0;
    while (head < queue.length) {
      const i = queue[head++];
      const x = i % width;
      const y = (i / width) | 0;
      if (x > 0) seed(i - 1);
      if (x < width - 1) seed(i + 1);
      if (y > 0) seed(i - width);
      if (y < height - 1) seed(i + width);
    }
  }

  // Fully-transparent border pixels still isolate via alpha even in auto mode.
  let transparentBorder = 0;
  for (let x = 0; x < width; x++) {
    if (data[x * 4 + 3] < 16) transparentBorder++;
    if (data[((height - 1) * width + x) * 4 + 3] < 16) transparentBorder++;
  }
  const alphaBypass = transparentBorder > Math.max(4, (width + height) / 8);
  if (alphaBypass) {
    for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 16) backgroundMask[i] = 1;
  }

  const foregroundMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) foregroundMask[i] = backgroundMask[i] ? 0 : 1;

  return { backgroundMask, foregroundMask, plane, background, alphaBypass };
}
