/**
 * Stage 8 — Honest Perceptual QA Scoring.
 *
 * The final rasterized vector output is compared DIRECTLY against the
 * original unquantized working raster (never against pre-quantized masks):
 *
 *   Color accuracy = 1 - mean(ΔE_OKLab) / 45   over foreground pixels
 *   Silhouette IoU = intersection / union of the foreground masks
 *   Edge F1        = Sobel-style edge match within ±1.5px
 *   Composite      = 0.45·color + 0.35·iou + 0.20·edgeF1
 */

import { rasterizeTraceLayers, type RasterizableLayer } from './rasterize';
import { edgeStrengthFromPlanes, toOklabPlanes } from './rasterOps';
import type { TraceQaScore } from './types';

/** Precomputed source analysis — reused so Stage 8 adds no conversion pass. */
export interface ScoreAnalysis {
  planes: Float32Array[];
  edge: Float32Array;
}

function edgeMaskFromPlanes(planes: Float32Array[], width: number, height: number): Uint8Array {
  const strong = edgeStrengthFromPlanes(planes, width, height);
  const edges = new Uint8Array(width * height);
  for (let i = 0; i < edges.length; i++) edges[i] = strong[i] > 25 ? 1 : 0;
  return edges;
}

function dilateOne(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!mask[i]) continue;
      out[i] = 1;
      if (x > 0) out[i - 1] = 1;
      if (x < width - 1) out[i + 1] = 1;
      if (y > 0) out[i - width] = 1;
      if (y < height - 1) out[i + width] = 1;
    }
  }
  return out;
}

/**
 * Score the rasterized trace against the source.
 *
 * @param sourceRGBA original unquantized working raster
 * @param layers     final emitted layers (background role excluded by caller)
 * @param fg         source foreground mask
 */
export function scoreTrace(
  sourceRGBA: Uint8ClampedArray,
  layers: RasterizableLayer[],
  fg: Uint8Array,
  width: number,
  height: number,
  analysis?: ScoreAnalysis
): TraceQaScore {
  const rasterized = rasterizeTraceLayers(layers, width, height);
  const covered = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) covered[i] = rasterized[i * 4 + 3] > 0 ? 1 : 0;

  // Source OKLab planes: precomputed by the engine when available.
  const srcPlanes = analysis?.planes ?? toOklabPlanes({ width, height, data: sourceRGBA });
  const rasterPlanes = toOklabPlanes({ width, height, data: rasterized });
  const labDelta = (i: number, planesA: Float32Array[], planesB: Float32Array[]): number => {
    const dl = (planesA[0][i] - planesB[0][i]) * 100;
    const da = (planesA[1][i] - planesB[1][i]) * 100;
    const db = (planesA[2][i] - planesB[2][i]) * 100;
    return Math.sqrt(dl * dl + da * da + db * db);
  };

  // 1. Color accuracy over foreground pixels (holes = full error).
  let deltaSum = 0;
  let fgCount = 0;
  for (let i = 0; i < width * height; i++) {
    if (!fg[i]) continue;
    fgCount++;
    if (!covered[i]) {
      deltaSum += 100; // an uncovered foreground pixel is a visible defect
      continue;
    }
    deltaSum += labDelta(i, srcPlanes, rasterPlanes);
  }
  const meanDelta = fgCount > 0 ? deltaSum / fgCount : 100;
  const colorAccuracy = Math.min(1, Math.max(0, 1 - meanDelta / 45));

  // 2. Silhouette IoU of the foreground masks.
  let intersection = 0;
  let union = 0;
  for (let i = 0; i < width * height; i++) {
    const a = fg[i];
    const b = covered[i];
    if (a || b) union++;
    if (a && b) intersection++;
  }
  const silhouetteIou = union > 0 ? intersection / union : 0;

  // 3. Edge alignment F1 within ±1.5px (Chebyshev-1 dilation ≈ ±1px + self).
  const sourceEdges = analysis ? edgeMaskFromPlanes(analysis.planes, width, height) : edgeMaskFromPlanes(srcPlanes, width, height);
  const rasterEdges = edgeMaskFromPlanes(rasterPlanes, width, height);
  const sourceDilated = dilateOne(sourceEdges, width, height);
  const rasterDilated = dilateOne(rasterEdges, width, height);
  let edgeHits = 0;
  let rasterEdgeCount = 0;
  let sourceEdgeCount = 0;
  for (let i = 0; i < width * height; i++) {
    if (rasterEdges[i]) {
      rasterEdgeCount++;
      if (sourceDilated[i]) edgeHits++;
    }
    if (sourceEdges[i]) sourceEdgeCount++;
  }
  const precision = rasterEdgeCount > 0 ? edgeHits / rasterEdgeCount : 0;
  let recallHits = 0;
  for (let i = 0; i < width * height; i++) {
    if (sourceEdges[i] && rasterDilated[i]) recallHits++;
  }
  const recall = sourceEdgeCount > 0 ? recallHits / sourceEdgeCount : 0;
  const edgeF1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const composite = 0.45 * colorAccuracy + 0.35 * silhouetteIou + 0.2 * edgeF1;
  return {
    colorAccuracy: round4(colorAccuracy),
    silhouetteIou: round4(silhouetteIou),
    edgeF1: round4(edgeF1),
    composite: round4(composite),
  };
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
