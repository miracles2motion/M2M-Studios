/**
 * Stage 1 — Adaptive Working Resolution & Edge-Preserving Pre-Processing.
 *
 * - Longest edge is scaled into the 768..1024px band (never the old ~435px),
 *   so thin 1.5–3% outlines and small focal details survive quantization.
 * - One separable bilateral pass (σ_spatial 1.5, σ_range 18 ΔE100) removes
 *   JPEG ringing without blurring ink edges.
 * - Emits a clean integer viewBox matching the source aspect ratio.
 */

import { bilateralDenoise, resampleBilinear } from './rasterOps';
import type { RasterImage } from './types';

export const WORKING_MIN_EDGE = 768;
export const WORKING_MAX_EDGE = 1024;

/** Scale into the 768..1024 band and denoise. Returns the working raster. */
export function prepareWorkingRaster(src: RasterImage): RasterImage {
  const longEdge = Math.max(src.width, src.height);
  const target = longEdge > WORKING_MAX_EDGE ? WORKING_MAX_EDGE : longEdge < WORKING_MIN_EDGE ? WORKING_MIN_EDGE : longEdge;
  const scale = target / longEdge;
  const width = Math.max(8, Math.round(src.width * scale));
  const height = Math.max(8, Math.round(src.height * scale));
  const resampled = scale === 1 ? src : resampleBilinear(src, width, height);
  return bilateralDenoise(resampled, 1.5, 18);
}

/** Integer viewBox `0 0 W H` for the working raster (Stage 1 calibration). */
export function workingViewBox(raster: RasterImage): string {
  return `0 0 ${raster.width} ${raster.height}`;
}
