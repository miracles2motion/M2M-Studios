/**
 * Vector Trace Engine v2 — raster primitives.
 *
 * Pure typed-array operations shared by the pipeline stages: resampling,
 * the separable OKLab bilateral denoise (Stage 1), edge strength, connected
 * component labeling, morphology and hole filling (Stages 3–5). No DOM.
 */

import { deltaE100, rgbToOklab, type Oklab } from './color';
import type { RasterImage } from './types';

export function createRaster(width: number, height: number, fill = 0): RasterImage {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill !== 0) data.fill(fill);
  return { width, height, data };
}

export function copyRaster(src: RasterImage): RasterImage {
  return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
}

/** Bilinear resample (used by Stage 1 adaptive working resolution). */
export function resampleBilinear(src: RasterImage, width: number, height: number): RasterImage {
  if (src.width === width && src.height === height) return copyRaster(src);
  const out = createRaster(width, height);
  const sx = src.width / width;
  const sy = src.height / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(src.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(src.height - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(src.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const wx = fx - x0;
      const di = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p00 = src.data[(y0 * src.width + x0) * 4 + c];
        const p01 = src.data[(y0 * src.width + x1) * 4 + c];
        const p10 = src.data[(y1 * src.width + x0) * 4 + c];
        const p11 = src.data[(y1 * src.width + x1) * 4 + c];
        const top = p00 + (p01 - p00) * wx;
        const bottom = p10 + (p11 - p10) * wx;
        out.data[di + c] = top + (bottom - top) * wy;
      }
    }
  }
  return out;
}

/** Full image → Float32 OKLab planes [L, a, b]. */
export function toOklabPlanes(src: RasterImage): Float32Array[] {
  const n = src.width * src.height;
  const planes = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const lab = rgbToOklab(src.data[i * 4], src.data[i * 4 + 1], src.data[i * 4 + 2]);
    planes[0][i] = lab.l;
    planes[1][i] = lab.a;
    planes[2][i] = lab.b;
  }
  return planes;
}

function planesToRaster(planes: Float32Array[], width: number, height: number): RasterImage {
  const out = createRaster(width, height);
  const n = width * height;
  for (let i = 0; i < n; i++) {
    const lab: Oklab = { l: planes[0][i], a: planes[1][i], b: planes[2][i] };
    // Inline OKLab→sRGB (mirrors oklab.ts) to keep the hot loop allocation-free.
    const l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
    const m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
    const s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    const toSrgb = (c: number): number =>
      c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;
    out.data[i * 4] = toSrgb(lr) * 255;
    out.data[i * 4 + 1] = toSrgb(lg) * 255;
    out.data[i * 4 + 2] = toSrgb(lb) * 255;
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

const RANGE_LUT_D2: Float32Array = (() => {
  // w = exp(-d² / (2σ²)) with σ = 0.18 raw OKLab (= 18 on the ΔE100 scale),
  // indexed by SQUARED distance over d ∈ [0, 0.9] → 901 bins. Indexing d²
  // directly removes a Math.sqrt from every one of the ~16M hot-loop taps.
  const lut = new Float32Array(901);
  const sigma2 = 2 * 0.18 * 0.18;
  for (let i = 0; i < lut.length; i++) {
    const d2 = (i / 900) * 0.81;
    lut[i] = Math.exp(-d2 / sigma2);
  }
  return lut;
})();

function rangeWeightD2(d2: number): number {
  const idx = Math.min(900, Math.max(0, Math.round((d2 / 0.81) * 900)));
  return RANGE_LUT_D2[idx];
}

/**
 * Stage 1 — 1-pass separable bilateral filter in OKLab
 * (σ_spatial = 1.5px, σ_range = 18 ΔE100). Removes JPEG ringing while
 * keeping crisp ink edges: the range term collapses across real edges.
 */
export function bilateralDenoise(src: RasterImage, sigmaSpatial = 1.5, _sigmaRange100 = 18): RasterImage {
  const { width, height } = src;
  const n = width * height;
  const radius = Math.max(1, Math.min(4, Math.ceil(sigmaSpatial * 2)));
  const spatial = new Float32Array(radius * 2 + 1);
  for (let i = -radius; i <= radius; i++) spatial[i + radius] = Math.exp(-(i * i) / (2 * sigmaSpatial * sigmaSpatial));

  const planes = toOklabPlanes(src);
  const tmp = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];

  const pass = (from: Float32Array[], to: Float32Array[], horizontal: boolean): void => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const cL = from[0][idx];
        const ca = from[1][idx];
        const cb = from[2][idx];
        let wSum = 0;
        let sL = 0;
        let sa = 0;
        let sb = 0;
        for (let k = -radius; k <= radius; k++) {
          const nx = horizontal ? x + k : x;
          const ny = horizontal ? y : y + k;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          const dL = from[0][j] - cL;
          const da = from[1][j] - ca;
          const db = from[2][j] - cb;
          const w = spatial[k + radius] * rangeWeightD2(dL * dL + da * da + db * db);
          wSum += w;
          sL += from[0][j] * w;
          sa += from[1][j] * w;
          sb += from[2][j] * w;
        }
        const inv = wSum > 1e-9 ? 1 / wSum : 1;
        to[0][idx] = sL * inv;
        to[1][idx] = sa * inv;
        to[2][idx] = sb * inv;
      }
    }
  };

  pass(planes, tmp, true);
  pass(tmp, planes, false);
  return planesToRaster(planes, width, height);
}

/** Max ΔE100 to the 4-neighbors — a fast, hue-aware gradient magnitude. */
/**
 * Edge strength computed directly from precomputed OKLab planes — no
 * per-pixel sRGB↔OKLab conversions (the conversion pass IS the bottleneck
 * at 1024²).
 */
export function edgeStrengthFromPlanes(planes: Float32Array[], width: number, height: number): Float32Array {
  const [L, A, B] = planes;
  const out = new Float32Array(width * height);
  const dE = (i: number, j: number): number => {
    const dl = (L[i] - L[j]) * 100;
    const da = (A[i] - A[j]) * 100;
    const db = (B[i] - B[j]) * 100;
    return Math.sqrt(dl * dl + da * da + db * db);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let max = 0;
      if (x > 0) max = Math.max(max, dE(i, i - 1));
      if (x < width - 1) max = Math.max(max, dE(i, i + 1));
      if (y > 0) max = Math.max(max, dE(i, i - width));
      if (y < height - 1) max = Math.max(max, dE(i, i + width));
      out[i] = max;
    }
  }
  return out;
}

export function edgeStrengthMap(src: RasterImage): Float32Array {
  const { width, height, data } = src;
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const lab = rgbToOklab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
      let max = 0;
      if (x > 0) {
        const j = i - 1;
        max = Math.max(max, deltaE100(lab, rgbToOklab(data[j * 4], data[j * 4 + 1], data[j * 4 + 2])));
      }
      if (x < width - 1) {
        const j = i + 1;
        max = Math.max(max, deltaE100(lab, rgbToOklab(data[j * 4], data[j * 4 + 1], data[j * 4 + 2])));
      }
      if (y > 0) {
        const j = i - width;
        max = Math.max(max, deltaE100(lab, rgbToOklab(data[j * 4], data[j * 4 + 1], data[j * 4 + 2])));
      }
      if (y < height - 1) {
        const j = i + width;
        max = Math.max(max, deltaE100(lab, rgbToOklab(data[j * 4], data[j * 4 + 1], data[j * 4 + 2])));
      }
      out[i] = max;
    }
  }
  return out;
}

export interface Component {
  id: number;
  pixels: number[];
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** 4- or 8-connected component labeling over a boolean mask. */
export function labelComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  connectivity: 4 | 8 = 4
): { labels: Int32Array; components: Component[] } {
  const labels = new Int32Array(width * height).fill(-1);
  const components: Component[] = [];
  const neighbors =
    connectivity === 4
      ? [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]
      : [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start] >= 0) continue;
    const id = components.length;
    const pixels: number[] = [];
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    stack.length = 0;
    stack.push(start);
    labels[start] = id;
    while (stack.length) {
      const p = stack.pop()!;
      pixels.push(p);
      const x = p % width;
      const y = (p / width) | 0;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const q = ny * width + nx;
        if (mask[q] && labels[q] < 0) {
          labels[q] = id;
          stack.push(q);
        }
      }
    }
    components.push({ id, pixels, area: pixels.length, minX, minY, maxX, maxY });
  }
  return { labels, components };
}

/** Binary erosion by radius r (separable min filter, edge-clamped). */
export function erodeMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
  bbox?: [number, number, number, number]
): Uint8Array {
  if (radius <= 0) return Uint8Array.from(mask);
  const y0 = bbox ? Math.max(0, bbox[1] - radius) : 0;
  const y1 = bbox ? Math.min(height - 1, bbox[3] + radius) : height - 1;
  const x0 = bbox ? Math.max(0, bbox[0] - radius) : 0;
  const x1 = bbox ? Math.min(width - 1, bbox[2] + radius) : width - 1;
  const horizontal = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let keep = 1;
      for (let k = -radius; k <= radius; k++) {
        const nx = Math.min(width - 1, Math.max(0, x + k));
        if (!mask[y * width + nx]) {
          keep = 0;
          break;
        }
      }
      horizontal[y * width + x] = keep;
    }
  }
  const out = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let keep = 1;
      for (let k = -radius; k <= radius; k++) {
        const ny = Math.min(height - 1, Math.max(0, y + k));
        if (!horizontal[ny * width + x]) {
          keep = 0;
          break;
        }
      }
      out[y * width + x] = keep;
    }
  }
  return out;
}

/** Binary dilation by radius r (separable max filter, edge-clamped). */
export function dilateMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
  bbox?: [number, number, number, number]
): Uint8Array {
  if (radius <= 0) return Uint8Array.from(mask);
  const y0 = bbox ? Math.max(0, bbox[1] - radius) : 0;
  const y1 = bbox ? Math.min(height - 1, bbox[3] + radius) : height - 1;
  const x0 = bbox ? Math.max(0, bbox[0] - radius) : 0;
  const x1 = bbox ? Math.min(width - 1, bbox[2] + radius) : width - 1;
  const horizontal = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let hit = 0;
      for (let k = -radius; k <= radius; k++) {
        const nx = Math.min(width - 1, Math.max(0, x + k));
        if (mask[y * width + nx]) {
          hit = 1;
          break;
        }
      }
      horizontal[y * width + x] = hit;
    }
  }
  const out = new Uint8Array(width * height);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let hit = 0;
      for (let k = -radius; k <= radius; k++) {
        const ny = Math.min(height - 1, Math.max(0, y + k));
        if (horizontal[ny * width + x]) {
          hit = 1;
          break;
        }
      }
      out[y * width + x] = hit;
    }
  }
  return out;
}

/** Fill interior holes: flood the complement from the mask's outer border. */
export function fillHoles(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = Uint8Array.from(mask);
  const outside = new Uint8Array(width * height);
  const queue: number[] = [];
  const push = (x: number, y: number): void => {
    const i = y * width + x;
    if (!outside[i] && !out[i]) {
      outside[i] = 1;
      queue.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    push(0, y);
    push(width - 1, y);
  }
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    const x = i % width;
    const y = (i / width) | 0;
    if (x > 0) push(x - 1, y);
    if (x < width - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < height - 1) push(x, y + 1);
  }
  for (let i = 0; i < out.length; i++) if (!outside[i]) out[i] = 1;
  return out;
}

/** 1 pass of 3×3 majority-vote mode filtering (ties keep the center). */
export function modeFilterLabels(
  labels: Int32Array,
  width: number,
  height: number,
  bbox?: [number, number, number, number]
): Int32Array {
  const out = Int32Array.from(labels);
  const counts = new Map<number, number>();
  const y0 = bbox ? Math.max(0, bbox[1]) : 0;
  const y1 = bbox ? Math.min(height - 1, bbox[3]) : height - 1;
  const x0 = bbox ? Math.max(0, bbox[0]) : 0;
  const x1 = bbox ? Math.min(width - 1, bbox[2]) : width - 1;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * width + x;
      // Background far from any region can never flip (strict-majority rule
      // over a 3×3 of background is background) — skip the Map entirely.
      if (
        labels[i] === -1 &&
        (x === 0 || labels[i - 1] === -1) &&
        (x === width - 1 || labels[i + 1] === -1) &&
        (y === 0 || labels[i - width] === -1) &&
        (y === height - 1 || labels[i + width] === -1)
      ) {
        continue;
      }
      counts.clear();
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const v = labels[ny * width + nx];
          counts.set(v, (counts.get(v) ?? 0) + 1);
        }
      }
      let best = labels[i];
      let bestCount = 0;
      // Deterministic: highest count wins; ties prefer the center label.
      for (const [value, count] of counts) {
        if (count > bestCount || (count === bestCount && value === labels[i])) {
          best = value;
          bestCount = count;
        }
      }
      // Strict majority (≥6 of ≤9) — never erode legitimate thin structures.
      if (best !== labels[i] && bestCount >= 6) out[i] = best;
    }
  }
  return out;
}

/** Circularity 4π·A / P² of a pixel component (perimeter via boundary edges). */
export function componentCircularity(component: Component, width: number, height: number): number {
  const set = new Set(component.pixels);
  let perimeter = 0;
  for (const p of component.pixels) {
    const x = p % width;
    const y = (p / width) | 0;
    if (x === 0 || !set.has(p - 1)) perimeter++;
    if (x === width - 1 || !set.has(p + 1)) perimeter++;
    if (y === 0 || !set.has(p - width)) perimeter++;
    if (y === height - 1 || !set.has(p + width)) perimeter++;
  }
  if (perimeter === 0) return 0;
  return (4 * Math.PI * component.area) / (perimeter * perimeter);
}
