/**
 * Stage 3 — Dual-Path Perceptual Segmentation.
 *
 * Path A (`celArt`): structural ink extraction (Otsu inside the foreground),
 * a unified base silhouette plate with holes filled, 4-connected enclosed
 * regions, and detached internal ink details (pupils, smiles, floating lines)
 * promoted to their own top-level layers.
 *
 * Path B (`logo`): AA-excluded OKLab K-Means++ with deterministic seeding
 * (seed = 1), high-contrast rare-color protection (area > 0.15% fg and
 * ΔE > 18 from existing centroids), merge-only-if-ΔE<6 and
 * nearest-pure-neighbor edge snapping for excluded transition pixels.
 *
 * `silhouette` collapses the foreground to a single flat region.
 */

import { oklabToCss } from '../oklab';
import { deltaE100, mulberry32, rgbToHex, rgbToOklab, type Oklab } from './color';
import { labelComponents, type Component } from './rasterOps';
import type { RasterImage, ResolvedTraceOptions, TraceMode } from './types';

export const INK_LABEL = -2;
export const BG_LABEL = -1;

export interface TraceRegion {
  id: number;
  color: string;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  kind: 'background' | 'silhouette' | 'region' | 'detail';
  /** Pixel list for detail (detached ink) regions; derived masks omit it. */
  pixels?: number[];
  /** Containment depth (Stage 5): 0 = outermost. */
  depth: number;
  /** Ascending painter z within the trace group (Stage 5). */
  z: number;
}

export interface Segmentation {
  resolvedMode: Exclude<TraceMode, 'auto'>;
  /** -1 = background, INK_LABEL = base ink, >=0 = region id. */
  labels: Int32Array;
  /** Foreground used for silhouette/QA (excluded colors removed). */
  fg: Uint8Array;
  bg: Uint8Array;
  /** Base ink plate mask (celArt only). */
  plateMask?: Uint8Array;
  regions: TraceRegion[];
  /** celArt only. */
  inkMask?: Uint8Array;
  inkHex?: string;
  /** Final foreground palette, area-descending. */
  palette: string[];
  speckDropped: number;
  /** Mean RGB per region id (diagnostics / highlight fitting). */
  regionMeanRgb: Map<number, [number, number, number]>;
}

/** Otsu threshold over an 8-bit histogram; returns the threshold (0..255). */
export function otsuThreshold(histogram: ArrayLike<number>, total: number): number {
  if (total <= 0) return 128;
  let sum = 0;
  for (let i = 0; i < histogram.length; i++) sum += i * histogram[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestVar = -1;
  for (let t = 0; t < histogram.length; t++) {
    wB += histogram[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * histogram[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) {
      bestVar = between;
      best = t;
    }
  }
  return best;
}

function luma(data: Uint8ClampedArray, i: number): number {
  return 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
}

/**
 * Shared structural-ink decision: below the Otsu split AND below 55% of the
 * bright class mean — midtone brand colors (reds, oranges) stay fills, only
 * genuinely dark linework becomes ink.
 */
function buildInkMask(
  data: Uint8ClampedArray,
  fg: Uint8Array,
  n: number
): { inkMask: Uint8Array; inkCount: number; threshold: number } {
  const histogram = new Array<number>(256).fill(0);
  let fgCount = 0;
  for (let i = 0; i < n; i++) {
    if (!fg[i]) continue;
    fgCount++;
    histogram[Math.round(luma(data, i))]++;
  }
  const threshold = otsuThreshold(histogram, fgCount);
  let brightSum = 0;
  let brightCount = 0;
  for (let i = 0; i < n; i++) {
    if (!fg[i]) continue;
    const value = luma(data, i);
    if (value >= threshold) {
      brightSum += value;
      brightCount++;
    }
  }
  const brightMean = brightCount > 0 ? brightSum / brightCount : 255;
  const ceiling = Math.min(threshold, 0.55 * brightMean);
  const inkMask = new Uint8Array(n);
  let inkCount = 0;
  for (let i = 0; i < n; i++) {
    if (fg[i] && luma(data, i) < ceiling) {
      inkMask[i] = 1;
      inkCount++;
    }
  }
  return { inkMask, inkCount, threshold };
}

/** Mean RGB of a pixel set → hex (flat regions quantize exactly). */
function meanHex(pixels: number[], data: Uint8ClampedArray): string {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const p of pixels) {
    r += data[p * 4];
    g += data[p * 4 + 1];
    b += data[p * 4 + 2];
  }
  const n = Math.max(1, pixels.length);
  return rgbToHex(r / n, g / n, b / n);
}

function meanRgbOf(pixels: number[], data: Uint8ClampedArray): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const p of pixels) {
    r += data[p * 4];
    g += data[p * 4 + 1];
    b += data[p * 4 + 2];
  }
  const n = Math.max(1, pixels.length);
  return [r / n, g / n, b / n];
}

function regionFromComponent(id: number, color: string, component: Component, kind: TraceRegion['kind']): TraceRegion {
  return {
    id,
    color,
    area: component.area,
    minX: component.minX,
    minY: component.minY,
    maxX: component.maxX,
    maxY: component.maxY,
    kind,
    depth: 0,
    z: 0,
  };
}

const componentOrder = (a: Component, b: Component): number =>
  b.area - a.area || a.minY - b.minY || a.minX - b.minX;

/**
 * Auto mode: does the foreground carry thin dark linework (cel-art) or only
 * chunky flat fills (logo)? Otsu dark coverage + the largest dark
 * component's fill ratio — thin spanning networks read cel-art, compact
 * blobs read logo.
 */
export function detectTraceMode(src: RasterImage, fg: Uint8Array): Exclude<TraceMode, 'auto'> {
  const n = src.width * src.height;
  const histogram = new Array<number>(256).fill(0);
  let fgCount = 0;
  for (let i = 0; i < n; i++) {
    if (!fg[i]) continue;
    fgCount++;
    histogram[Math.round(luma(src.data, i))]++;
  }
  if (fgCount < 64) return 'logo';
  void histogram;
  void fgCount;
  const { inkMask: dark, inkCount: darkCount } = buildInkMask(src.data, fg, n);
  const darkFrac = darkCount / fgCount;
  if (darkFrac < 0.008 || darkFrac > 0.5) return 'logo';
  const { components } = labelComponents(dark, src.width, src.height, 8);
  if (!components.length) return 'logo';
  const largest = components.reduce((a, b) => (b.area > a.area ? b : a));
  const bboxArea = Math.max(1, (largest.maxX - largest.minX + 1) * (largest.maxY - largest.minY + 1));
  const fillRatio = largest.area / bboxArea;
  const span =
    Math.max(largest.maxX - largest.minX + 1, largest.maxY - largest.minY + 1) /
    Math.max(1, Math.min(src.width, src.height));
  return fillRatio < 0.35 && span >= 0.35 ? 'celArt' : 'logo';
}

/* ------------------------------------------------------------------ */
/* Path A — celArt                                                     */
/* ------------------------------------------------------------------ */

interface CelArtResult {
  labels: Int32Array;
  regions: TraceRegion[];
  inkMask: Uint8Array;
  inkHex: string;
  regionMeanRgb: Map<number, [number, number, number]>;
}

function segmentCelArt(
  src: RasterImage,
  fg: Uint8Array,
  backgroundMask: Uint8Array
): CelArtResult {
  const { width, height, data } = src;
  const n = width * height;

  // Structural ink extraction: Otsu + bright-class guard inside the foreground.
  const { inkMask, inkCount: rawInkCount } = buildInkMask(data, fg, n);
  let inkCount = rawInkCount;
  // Guard: a wash of midtones must not become "ink".
  const fgCount = fg.reduce((sum, v) => sum + v, 0);
  if (inkCount < Math.max(16, fgCount * 0.004)) {
    inkMask.fill(0);
    inkCount = 0;
  }

  // Ink hex from the ERODED median so AA fringes never muddy the color.
  let inkHex = '#1A1A1A';
  if (inkCount > 0) {
    const eroded: number[] = [];
    const all: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!inkMask[i]) continue;
      all.push(i);
      const x = i % width;
      const y = (i / width) | 0;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) continue;
      let solid = true;
      for (let dy = -1; dy <= 1 && solid; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!inkMask[i + dy * width + dx]) {
            solid = false;
            break;
          }
        }
      }
      if (solid) eroded.push(i);
    }
    const sample = eroded.length >= 4 ? eroded : all;
    if (sample.length) {
      const rs = sample.map((p) => data[p * 4]).sort((a, b) => a - b);
      const gs = sample.map((p) => data[p * 4 + 1]).sort((a, b) => a - b);
      const bs = sample.map((p) => data[p * 4 + 2]).sort((a, b) => a - b);
      const mid = (arr: number[]): number => arr[Math.floor(arr.length / 2)];
      inkHex = rgbToHex(mid(rs), mid(gs), mid(bs));
    }
  }

  // Enclosed regions: 4-connected components of (!ink && fg).
  const interior = new Uint8Array(n);
  for (let i = 0; i < n; i++) interior[i] = fg[i] && !inkMask[i] ? 1 : 0;
  const { labels, components } = labelComponents(interior, width, height, 4);

  // Detached internal ink details: 8-connected ink components with NO pixel
  // adjacent to background (pupils, smiles, floating lines stay top-level).
  const inkComponents = inkCount > 0 ? labelComponents(inkMask, width, height, 8).components : [];
  const detached: Component[] = [];
  for (const component of inkComponents) {
    let bordersBg = false;
    for (const p of component.pixels) {
      const x = p % width;
      const y = (p / width) | 0;
      if (
        (x > 0 && backgroundMask[p - 1]) ||
        (x < width - 1 && backgroundMask[p + 1]) ||
        (y > 0 && backgroundMask[p - width]) ||
        (y < height - 1 && backgroundMask[p + width])
      ) {
        bordersBg = true;
        break;
      }
    }
    if (!bordersBg && component.area >= 4) detached.push(component);
  }

  // Deterministic region ids: area-desc, then position.
  const ordered = [...components].sort(componentOrder);
  const regions: TraceRegion[] = [];
  const regionMeanRgb = new Map<number, [number, number, number]>();
  const idByComponent = new Map<number, number>();
  let nextId = 0;
  for (const component of ordered) {
    if (component.area < 4) {
      // Micro specks merge into the ink plate rather than their own region.
      for (const p of component.pixels) labels[p] = INK_LABEL;
      continue;
    }
    const color = meanHex(component.pixels, data);
    regions.push(regionFromComponent(nextId, color, component, 'region'));
    regionMeanRgb.set(nextId, meanRgbOf(component.pixels, data));
    idByComponent.set(component.id, nextId);
    nextId++;
  }
  // Relabel interior pixels to the compact ids (dropped specks → ink).
  const interiorLabels = Int32Array.from(labels);
  for (let i = 0; i < n; i++) {
    if (interiorLabels[i] >= 0) {
      const mapped = idByComponent.get(interiorLabels[i]);
      labels[i] = mapped === undefined ? INK_LABEL : mapped;
    }
  }

  // Detached ink details: their own top-level ink layers.
  for (const component of detached) {
    const id = nextId++;
    for (const p of component.pixels) labels[p] = id;
    const region = regionFromComponent(id, inkHex, component, 'detail');
    region.pixels = component.pixels;
    regions.push(region);
  }

  // Base-plate ink pixels keep INK_LABEL.
  for (let i = 0; i < n; i++) if (inkMask[i]) labels[i] = INK_LABEL;

  return { labels, regions, inkMask, inkHex, regionMeanRgb };
}

/* ------------------------------------------------------------------ */
/* Path B — logo                                                       */
/* ------------------------------------------------------------------ */

const BIN_STEP = 16;
/** AA/edge pixels are excluded from palette discovery (proposal § 3B.1). */
export const T_AA = 20; // ΔE100 gradient gate

interface ColorBin {
  count: number;
  lab: Oklab;
}

function buildDiscoveryBins(
  src: RasterImage,
  fg: Uint8Array,
  edge: Float32Array,
  ringMask: Uint8Array
): { bins: ColorBin[]; discoveryCount: number } {
  const { width, height, data } = src;
  const n = width * height;
  const binMap = new Map<number, { r: number; g: number; b: number; count: number }>();
  let discoveryCount = 0;
  for (let i = 0; i < n; i++) {
    if (!fg[i] || edge[i] > T_AA || ringMask[i]) continue;
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const key = ((r / BIN_STEP) << 10) | ((g / BIN_STEP) << 5) | (b / BIN_STEP);
    const bin = binMap.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bin.count++;
    binMap.set(key, bin);
    discoveryCount++;
  }
  const bins: ColorBin[] = [...binMap.values()].map((bin) => {
    const r = Math.round(bin.r / bin.count);
    const g = Math.round(bin.g / bin.count);
    const b = Math.round(bin.b / bin.count);
    return { count: bin.count, lab: rgbToOklab(r, g, b) };
  });
  bins.sort(
    (a, b) =>
      b.count - a.count ||
      a.lab.l - b.lab.l ||
      a.lab.a - b.lab.a ||
      a.lab.b - b.lab.b
  );
  return { bins, discoveryCount };
}

/** Deterministic OKLab K-Means++ with rare-color protection (proposal § 3B.2). */
export function fitPalette(bins: ColorBin[], discoveryCount: number, maxColors: number): Oklab[] {
  if (!bins.length) return [];
  const rareThreshold = Math.max(4, 0.0015 * discoveryCount);
  const seeds: Oklab[] = [];
  const rand = mulberry32(1); // deterministic K-Means++ seeding
  const minDelta = (lab: Oklab, list: Oklab[]): number =>
    list.length ? Math.min(...list.map((other) => deltaE100(lab, other))) : Infinity;

  // 1. First seed = largest bin.
  seeds.push(bins[0].lab);

  // 2. Force-seed small high-contrast clusters (area > 0.15% fg, ΔE > 18).
  for (const bin of bins) {
    if (seeds.length >= maxColors) break;
    if (bin.count < rareThreshold) continue;
    if (minDelta(bin.lab, seeds) > 18) seeds.push(bin.lab);
  }

  // 3. Fill the remaining slots with D²-weighted k-means++ draws.
  while (seeds.length < maxColors) {
    const weights = bins.map((bin) => {
      const d = minDelta(bin.lab, seeds);
      return bin.count * d * d;
    });
    const total = weights.reduce((sum, w) => sum + w, 0);
    if (total <= 0) break;
    let pick = rand() * total;
    let chosenIndex = bins.length - 1;
    for (let i = 0; i < bins.length; i++) {
      pick -= weights[i];
      if (pick <= 0) {
        chosenIndex = i;
        break;
      }
    }
    const chosen = bins[chosenIndex];
    if (minDelta(chosen.lab, seeds) < 1e-6) break;
    seeds.push(chosen.lab);
  }

  // 4. Lloyd iterations over the weighted bins.
  let centroids = seeds.map((s) => ({ ...s }));
  for (let iteration = 0; iteration < 12; iteration++) {
    const sums = centroids.map(() => ({ l: 0, a: 0, b: 0, w: 0 }));
    for (const bin of bins) {
      let bestIndex = 0;
      let bestDelta = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const d = deltaE100(bin.lab, centroids[c]);
        if (d < bestDelta) {
          bestDelta = d;
          bestIndex = c;
        }
      }
      const s = sums[bestIndex];
      s.l += bin.lab.l * bin.count;
      s.a += bin.lab.a * bin.count;
      s.b += bin.lab.b * bin.count;
      s.w += bin.count;
    }
    const next = centroids.map((c, i) => {
      const s = sums[i];
      return s.w > 0 ? { l: s.l / s.w, a: s.a / s.w, b: s.b / s.w } : c;
    });
    const changed = next.some((c, i) => deltaE100(c, centroids[i]) > 0.05);
    centroids = next;
    if (!changed) break;
  }

  // 5. Merge only when centroids are nearly identical (ΔE < 6).
  let merged = true;
  while (merged && centroids.length > 1) {
    merged = false;
    for (let i = 0; i < centroids.length && !merged; i++) {
      for (let j = i + 1; j < centroids.length; j++) {
        if (deltaE100(centroids[i], centroids[j]) < 6) {
          centroids[i] = {
            l: (centroids[i].l + centroids[j].l) / 2,
            a: (centroids[i].a + centroids[j].a) / 2,
            b: (centroids[i].b + centroids[j].b) / 2,
          };
          centroids.splice(j, 1);
          merged = true;
          break;
        }
      }
    }
  }
  return centroids;
}

interface LogoResult {
  labels: Int32Array;
  regions: TraceRegion[];
  palette: string[];
  regionMeanRgb: Map<number, [number, number, number]>;
}

function segmentLogo(
  src: RasterImage,
  fg: Uint8Array,
  edge: Float32Array,
  backgroundMask: Uint8Array,
  options: ResolvedTraceOptions
): LogoResult {
  const { width, height, data } = src;
  const n = width * height;

  // Boundary ring: fg pixels adjacent to background (AA transition zone) —
  // excluded from palette discovery along with high-gradient edge pixels.
  const ringMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!fg[i]) continue;
    const x = i % width;
    const y = (i / width) | 0;
    if (
      (x > 0 && backgroundMask[i - 1]) ||
      (x < width - 1 && backgroundMask[i + 1]) ||
      (y > 0 && backgroundMask[i - width]) ||
      (y < height - 1 && backgroundMask[i + width])
    ) {
      ringMask[i] = 1;
    }
  }

  const { bins, discoveryCount } = buildDiscoveryBins(src, fg, edge, ringMask);
  const centroids = fitPalette(bins, discoveryCount, options.maxColors);
  const paletteAll = centroids.map((lab) => oklabToCss(lab));

  // Palette-chip exclusions drop their centroids entirely.
  const hexToLab = (hex: string): Oklab => {
    const raw = hex.replace(/^#/, '');
    return rgbToOklab(
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16)
    );
  };
  const dropCentroid = new Uint8Array(centroids.length);
  centroids.forEach((lab, i) => {
    if (options.excludeColors.some((hex) => deltaE100(lab, hexToLab(hex)) < 4)) dropCentroid[i] = 1;
  });

  const labels = new Int32Array(n).fill(BG_LABEL);
  const nearestOf = (i: number): number => {
    const lab = rgbToOklab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    let best = 0;
    let bestDelta = Infinity;
    for (let c = 0; c < centroids.length; c++) {
      const d = deltaE100(lab, centroids[c]);
      if (d < bestDelta) {
        bestDelta = d;
        best = c;
      }
    }
    return best;
  };
  const neighborhoodMode = (i: number, radius: number): number => {
    const x = i % width;
    const y = (i / width) | 0;
    const counts = new Map<number, number>();
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (labels[j] >= 0) counts.set(labels[j], (counts.get(labels[j]) ?? 0) + 1);
      }
    }
    let best = -1;
    let bestCount = 0;
    for (const [label, count] of counts) {
      if (count > bestCount) {
        best = label;
        bestCount = count;
      }
    }
    return best;
  };

  // Pass 1: discovery pixels → nearest centroid.
  for (let i = 0; i < n; i++) {
    if (!fg[i]) continue;
    if (edge[i] <= T_AA && !ringMask[i]) {
      const c = nearestOf(i);
      labels[i] = dropCentroid[c] ? BG_LABEL : c;
    }
  }
  // Pass 2: excluded edge/AA pixels → nearest palette color present in the
  // 3×3 (then 5×5) interior neighborhood; fallback: nearest centroid.
  for (let i = 0; i < n; i++) {
    if (!fg[i] || labels[i] >= 0) continue;
    const snapped = neighborhoodMode(i, 1) >= 0 ? neighborhoodMode(i, 1) : neighborhoodMode(i, 2);
    if (snapped >= 0) {
      labels[i] = snapped;
    } else {
      const c = nearestOf(i);
      labels[i] = dropCentroid[c] ? BG_LABEL : c;
    }
  }

  // Region labeling: 4-connected components per assigned centroid color.
  const colorMasks = new Map<number, Uint8Array>();
  for (let i = 0; i < n; i++) {
    if (labels[i] < 0) continue;
    let mask = colorMasks.get(labels[i]);
    if (!mask) {
      mask = new Uint8Array(n);
      colorMasks.set(labels[i], mask);
    }
    mask[i] = 1;
  }

  const regions: TraceRegion[] = [];
  const regionMeanRgb = new Map<number, [number, number, number]>();
  const finalLabels = new Int32Array(n).fill(BG_LABEL);
  let nextId = 0;
  for (const [colorIndex, mask] of [...colorMasks.entries()].sort((a, b) => a[0] - b[0])) {
    const { components } = labelComponents(mask, width, height, 4);
    components.sort(componentOrder);
    const color = paletteAll[colorIndex] ?? '#808080';
    for (const component of components) {
      if (component.area < 4) continue; // micro specks drop to background
      for (const p of component.pixels) finalLabels[p] = nextId;
      regions.push(regionFromComponent(nextId, color, component, 'region'));
      regionMeanRgb.set(nextId, meanRgbOf(component.pixels, data));
      nextId++;
    }
  }

  const palette = paletteAll.filter((_, i) => !dropCentroid[i]);
  return { labels: finalLabels, regions, palette, regionMeanRgb };
}

/* ------------------------------------------------------------------ */
/* Silhouette                                                          */
/* ------------------------------------------------------------------ */

function segmentSilhouette(
  src: RasterImage,
  fg: Uint8Array
): { labels: Int32Array; regions: TraceRegion[]; palette: string[]; regionMeanRgb: Map<number, [number, number, number]> } {
  const n = src.width * src.height;
  const pixels: number[] = [];
  for (let i = 0; i < n; i++) if (fg[i]) pixels.push(i);
  const labels = new Int32Array(n).fill(BG_LABEL);
  if (!pixels.length) return { labels, regions: [], palette: [], regionMeanRgb: new Map() };
  const color = meanHex(pixels, src.data);
  for (const p of pixels) labels[p] = 0;
  const region: TraceRegion = {
    id: 0,
    color,
    area: pixels.length,
    minX: 0,
    minY: 0,
    maxX: src.width - 1,
    maxY: src.height - 1,
    kind: 'region',
    depth: 0,
    z: 0,
  };
  return {
    labels,
    regions: [region],
    palette: [color],
    regionMeanRgb: new Map([[0, meanRgbOf(pixels, src.data)]]),
  };
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

/** Stage 3 entry: choose the path and build the label map + region list. */
export function segmentForeground(
  src: RasterImage,
  foregroundMask: Uint8Array,
  backgroundMask: Uint8Array,
  edge: Float32Array,
  options: ResolvedTraceOptions
): Segmentation {
  const n = src.width * src.height;
  const resolvedMode: Exclude<TraceMode, 'auto'> =
    options.mode === 'auto' ? detectTraceMode(src, foregroundMask) : options.mode;

  let base: {
    labels: Int32Array;
    regions: TraceRegion[];
    palette?: string[];
    inkMask?: Uint8Array;
    inkHex?: string;
    regionMeanRgb: Map<number, [number, number, number]>;
  };
  if (resolvedMode === 'celArt' || resolvedMode === 'semantic25d') {
    /* semantic25d (v0.16.2) reuses celArt segmentation; the semantic
       classification + mesh fit run as an engine post-pass. */
    base = segmentCelArt(src, foregroundMask, backgroundMask);
  } else if (resolvedMode === 'silhouette') {
    base = segmentSilhouette(src, foregroundMask);
  } else {
    base = segmentLogo(src, foregroundMask, edge, backgroundMask, options);
  }

  const labels = base.labels;
  const fg = new Uint8Array(n);
  const bg = new Uint8Array(n);
  if (resolvedMode === 'logo' || resolvedMode === 'silhouette') {
    // Excluded / dropped pixels leave the foreground entirely.
    for (let i = 0; i < n; i++) {
      if (labels[i] >= 0) fg[i] = 1;
      else bg[i] = 1;
    }
  } else {
    // celArt: the ink plate keeps the whole isolated foreground covered.
    for (let i = 0; i < n; i++) {
      if (foregroundMask[i]) fg[i] = 1;
      else bg[i] = 1;
    }
  }

  const palette =
    base.palette ??
    [...new Set(base.regions.filter((r) => r.kind !== 'detail').map((r) => r.color))];

  return {
    resolvedMode,
    labels,
    fg,
    bg,
    inkMask: base.inkMask,
    inkHex: base.inkHex,
    regions: base.regions,
    palette,
    speckDropped: 0,
    regionMeanRgb: base.regionMeanRgb,
  };
}
