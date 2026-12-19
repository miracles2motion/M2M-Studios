/**
 * Stage 7 — Per-Region Linear Gradient Regression & Optional Highlights.
 *
 * - Erode the region mask 3px inward (exclude AA edges) and fit OKLab
 *   (L, a, b) linearly against (x, y).
 * - Color span along the gradient axis ΔE < 6 → solid median hex.
 * - Otherwise sample 3 stops (0, 0.5, 1) over the viewBox and map the axis
 *   to M2M's angleDeg convention (0° = L→R, 90° = T→B).
 * - `detectHighlights`: compact high-luminance interior sub-blobs
 *   (ΔL > +15 above the local fit) become soft overlay layers
 *   (opacity 0.45, blurPx 4).
 */

import { deltaE100, evalRgbPlane, fitRgbPlane, planeAngleDeg, rgbToOklab } from './color';
import { erodeMask, labelComponents } from './rasterOps';
import { gradientStopsFromPlane } from './stage2';
import type { Segmentation } from './stage3';
import type { RasterImage, ResolvedTraceOptions, TraceLayerFill } from './types';

export interface FillInput {
  mask: Uint8Array;
  color: string;
  role: 'background' | 'silhouette' | 'region' | 'detail' | 'highlight';
  /** Known background field (keepAsLayer) — used instead of refitting. */
  backgroundField?: { angleDeg: number; stops: Array<{ offset: number; color: string; opacity: number }> };
  /** Region bbox — restricts erosion/sampling to O(bbox) instead of O(W·H). */
  bbox?: [number, number, number, number];
}

const SOLID = (color: string): TraceLayerFill => ({
  kind: 'solid',
  color,
  secondaryColor: color,
  angleDeg: 0,
  opacity: 1,
});

/** Fit one layer's fill (Stage 7.1). */
export function fitLayerFill(src: RasterImage, input: FillInput, options: ResolvedTraceOptions): TraceLayerFill {
  const { width, height } = src;
  if (input.role === 'background' && input.backgroundField) {
    return {
      kind: 'linearGradient',
      color: input.backgroundField.stops[0]?.color ?? input.color,
      secondaryColor: input.backgroundField.stops[input.backgroundField.stops.length - 1]?.color ?? input.color,
      angleDeg: input.backgroundField.angleDeg,
      opacity: 1,
      stops: input.backgroundField.stops,
      colorSpace: 'srgb',
    };
  }
  // The base ink plate is linework — always solid, never a gradient wash.
  if (input.role === 'silhouette') return SOLID(input.color);
  if (!options.fitGradients) return SOLID(input.color);

  const bb: [number, number, number, number] = input.bbox
    ? [
        Math.max(0, input.bbox[0] - 4),
        Math.max(0, input.bbox[1] - 4),
        Math.min(width - 1, input.bbox[2] + 4),
        Math.min(height - 1, input.bbox[3] + 4),
      ]
    : [0, 0, width - 1, height - 1];
  const countIn = (m: Uint8Array): number => {
    let c = 0;
    for (let y = bb[1]; y <= bb[3]; y++) {
      const row = y * width;
      for (let x = bb[0]; x <= bb[2]; x++) c += m[row + x];
    }
    return c;
  };
  const eroded = erodeMask(input.mask, width, height, 3, bb);
  let sampleMask = eroded;
  let sampleCount = countIn(eroded);
  if (sampleCount < 16) {
    sampleMask = input.mask;
    sampleCount = countIn(input.mask);
  }
  if (sampleCount < 8) return SOLID(input.color);

  // Sample only pixels that agree with the region's color — post-bleed masks
  // extend underneath neighbouring layers and would poison the regression.
  const regionLab = rgbToOklab(
    parseInt(input.color.slice(1, 3), 16),
    parseInt(input.color.slice(3, 5), 16),
    parseInt(input.color.slice(5, 7), 16)
  );
  const samples: Array<{ x: number; y: number; rgb: [number, number, number] }> = [];
  for (let y = bb[1]; y <= bb[3]; y++) {
    const row = y * width;
    for (let x = bb[0]; x <= bb[2]; x++) {
      const i = row + x;
      if (!sampleMask[i]) continue;
      const rgb: [number, number, number] = [src.data[i * 4], src.data[i * 4 + 1], src.data[i * 4 + 2]];
      if (deltaE100(rgbToOklab(...rgb), regionLab) > 12) continue;
      samples.push({ x, y, rgb });
    }
  }
  if (samples.length < 16) return SOLID(input.color);
  const plane = fitRgbPlane(samples);
  if (!plane) return SOLID(input.color);

  // Project the region extent onto the gradient axis → ΔE span.
  const angleDeg = planeAngleDeg(plane);
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  let tMin = Infinity;
  let tMax = -Infinity;
  for (const sample of samples) {
    const t = sample.x * dx + sample.y * dy;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  const labAt = (t: number): ReturnType<typeof rgbToOklab> => {
    // Move along the axis through the sample centroid.
    let cx = 0;
    let cy = 0;
    for (const sample of samples) {
      cx += sample.x;
      cy += sample.y;
    }
    cx /= samples.length;
    cy /= samples.length;
    const projection = t - (cx * dx + cy * dy);
    const rgb = evalRgbPlane(plane, cx + dx * projection, cy + dy * projection);
    return rgbToOklab(rgb[0], rgb[1], rgb[2]);
  };
  const span = deltaE100(labAt(tMin), labAt(tMax));
  if (span < 6) {
    // Solid median: mean RGB of the sample mask.
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let y = bb[1]; y <= bb[3]; y++) {
      const row = y * width;
      for (let x = bb[0]; x <= bb[2]; x++) {
      const i = row + x;
      if (!sampleMask[i]) continue;
      r += src.data[i * 4];
      g += src.data[i * 4 + 1];
      b += src.data[i * 4 + 2];
      n++;
      }
    }
    const hex = `#${[r / n, g / n, b / n].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    return SOLID(hex);
  }

  // Stops sampled over the VIEWBOX (the paint's gradient line spans it).
  const stops = gradientStopsFromPlane(plane, width, height, angleDeg);
  return {
    kind: 'linearGradient',
    color: stops[0].color,
    secondaryColor: stops[stops.length - 1].color,
    angleDeg,
    opacity: 1,
    stops,
    colorSpace: 'srgb',
  };
}

export interface HighlightPayload {
  mask: Uint8Array;
  color: string;
  pixelCount: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Stage 7.2 — compact high-luminance interior sub-blobs (ΔL > +15 above the
 * local plane) become soft overlay layers.
 */
export function detectHighlights(
  src: RasterImage,
  segmentation: Segmentation,
  options: ResolvedTraceOptions
): HighlightPayload[] {
  if (!options.detectHighlights) return [];
  const { width, height } = src;
  const n = width * height;
  const fgArea = segmentation.fg.reduce((sum, v) => sum + v, 0);
  const maxArea = Math.max(25, 0.02 * fgArea);
  const out: HighlightPayload[] = [];

  for (const region of segmentation.regions) {
    if (region.kind === 'detail' || region.kind === 'silhouette' || region.area < 64) continue;
    // Local baseline: plane fit over the region.
    const samples: Array<{ x: number; y: number; rgb: [number, number, number] }> = [];
    for (let i = 0; i < n; i++) {
      if (segmentation.labels[i] !== region.id) continue;
      samples.push({ x: i % width, y: (i / width) | 0, rgb: [src.data[i * 4], src.data[i * 4 + 1], src.data[i * 4 + 2]] });
    }
    if (samples.length < 16) continue;
    const plane = fitRgbPlane(samples);
    if (!plane) continue;
    const bright = new Uint8Array(n);
    for (const sample of samples) {
      const i = sample.y * width + sample.x;
      const predicted = evalRgbPlane(plane, sample.x, sample.y);
      const baseline = rgbToOklab(predicted[0], predicted[1], predicted[2]);
      const actual = rgbToOklab(sample.rgb[0], sample.rgb[1], sample.rgb[2]);
      if (actual.l - baseline.l > 0.15) bright[i] = 1;
    }
    const { components } = labelComponents(bright, width, height, 4);
    for (const component of components) {
      if (component.area < 25 || component.area > maxArea) continue;
      let r = 0;
      let g = 0;
      let b = 0;
      for (const p of component.pixels) {
        r += src.data[p * 4];
        g += src.data[p * 4 + 1];
        b += src.data[p * 4 + 2];
      }
      const color = `#${[r / component.area, g / component.area, b / component.area]
        .map((v) => Math.round(v).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()}`;
      out.push({
        mask: (() => {
          const m = new Uint8Array(n);
          for (const p of component.pixels) m[p] = 1;
          return m;
        })(),
        color,
        pixelCount: component.area,
        minX: component.minX,
        minY: component.minY,
        maxX: component.maxX,
        maxY: component.maxY,
      });
    }
  }
  // Deterministic order: area desc, then position.
  out.sort((a, b) => b.pixelCount - a.pixelCount || a.minY - b.minY || a.minX - b.minX);
  return out;
}
