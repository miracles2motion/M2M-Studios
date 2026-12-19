/**
 * Stage 4 — Morphological De-Speckling, Mode Smoothing &
 * High-Contrast Small-Feature Protection.
 *
 * - Drop isolated connected components smaller than
 *   max(12px², 0.0004 × foregroundArea) scaled by the `despeckle` slider,
 *   EXCEPT high-contrast focal dots/pupils inside a contrasting parent
 *   region (circularity > 0.72 and ΔE > 25 from the parent).
 * - Removed pixels rejoin their majority 4-neighbor (region color, ink plate
 *   or background) so no hole is ever punched through the artwork.
 * - One pass of 3×3 majority-vote mode filtering kills 1px staircase
 *   jaggies before marching squares (ink labels are never rewritten).
 */

import { deltaE100, rgbToOklab } from './color';
import {
  componentCircularity,
  labelComponents,
  modeFilterLabels,
} from './rasterOps';
import { BG_LABEL, INK_LABEL, type Segmentation, type TraceRegion } from './stage3';
import type { RasterImage, ResolvedTraceOptions } from './types';

export interface DespeckleResult {
  speckDropped: number;
  regions: TraceRegion[];
}

/** Majority 4-neighbor label among non-background pixels (or BG). */
/**
 * Relabel a dropped speck from its surrounding context: the most common
 * 4-neighbor label DIFFERENT from the speck's own (background counts), so an
 * isolated island collapses to background instead of voting for itself.
 */
function relabelOutsideOwn(
  labels: Int32Array,
  width: number,
  height: number,
  index: number,
  own: number
): number {
  const x = index % width;
  const y = (index / width) | 0;
  const counts = new Map<number, number>();
  const push = (i: number): void => {
    const v = labels[i];
    if (v !== own) counts.set(v, (counts.get(v) ?? 0) + 1);
  };
  if (x > 0) push(index - 1);
  if (x < width - 1) push(index + 1);
  if (y > 0) push(index - width);
  if (y < height - 1) push(index + width);
  let best = BG_LABEL;
  let bestCount = 0;
  for (const [label, count] of counts) {
    if (count > bestCount) {
      best = label;
      bestCount = count;
    }
  }
  return best;
}


/**
 * Run Stage 4 over the segmentation. Mutates `segmentation.labels` and its
 * region list in place (deterministic order), returning the drop count.
 */
export function despeckleSegmentation(
  src: RasterImage,
  segmentation: Segmentation,
  options: ResolvedTraceOptions
): DespeckleResult {
  const { width, height, data } = src;
  const n = width * height;
  const labels = segmentation.labels;
  const fgArea = segmentation.fg.reduce((sum, v) => sum + v, 0);
  const strength = 0.25 + (options.despeckle / 100) * 1.5; // 0 → 0.25×, 50 → 1×, 100 → 1.75×
  const minArea = Math.max(12, 0.0004 * fgArea) * strength;

  let speckDropped = 0;

  // Region-level pruning (detail ink components are features, never specks).
  const regionById = new Map<number, TraceRegion>();
  for (const region of segmentation.regions) regionById.set(region.id, region);
  const survivingIds = new Set<number>();

  // Gather candidate components per region id (regions may be non-contiguous
  // after earlier passes, so relabel per id).
  const ids = [...regionById.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const region = regionById.get(id)!;
    if (region.kind === 'detail') {
      survivingIds.add(id);
      continue;
    }
    const mask = new Uint8Array(n);
    const bx0 = Math.max(0, region.minX);
    const by0 = Math.max(0, region.minY);
    const bx1 = Math.min(width - 1, region.maxX);
    const by1 = Math.min(height - 1, region.maxY);
    for (let y = by0; y <= by1; y++) {
      const row = y * width;
      for (let x = bx0; x <= bx1; x++) if (labels[row + x] === id) mask[row + x] = 1;
    }
    const { components } = labelComponents(mask, width, height, 4);
    if (components.length <= 1) {
      // Single component: check against the global speck floor too.
      if (components.length === 1 && components[0].area < minArea) {
        dropComponent(components[0].pixels);
        continue;
      }
      survivingIds.add(id);
      continue;
    }
    let keptAny = false;
    for (const component of components.sort((a, b) => b.area - a.area)) {
      if (component.area >= minArea) {
        keptAny = true;
        continue;
      }
      // High-contrast focal protection: circular dots inside a contrasting
      // parent survive (pupils, accent dots) when ΔE > 25 from the parent.
      const circularity = componentCircularity(component, width, height);
      const parentColor = parentRegionColor(segmentation, labels, width, height, component.pixels[0]);
      const ownLab = rgbToOklab(
        data[component.pixels[0] * 4],
        data[component.pixels[0] * 4 + 1],
        data[component.pixels[0] * 4 + 2]
      );
      const parentLab = rgbToOklab(parentColor[0], parentColor[1], parentColor[2]);
      if (circularity > 0.72 && deltaE100(ownLab, parentLab) > 25 && component.area >= 9) {
        keptAny = true;
        continue;
      }
      dropComponent(component.pixels);
    }
    if (keptAny) survivingIds.add(id);
  }

  function dropComponent(pixels: number[]): void {
    speckDropped++;
    const own = labels[pixels[0]];
    for (const p of pixels) {
      labels[p] = relabelOutsideOwn(labels, width, height, p, own);
    }
  }

  function parentRegionColor(
    seg: Segmentation,
    labelMap: Int32Array,
    w: number,
    h: number,
    seed: number
  ): [number, number, number] {
    const x = seed % w;
    const y = (seed / w) | 0;
    for (let radius = 1; radius <= 3; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          const label = labelMap[j];
          if (label < 0) continue;
          if (label === INK_LABEL) return [26, 26, 26];
          const region = seg.regions.find((r) => r.id === label);
          if (region) {
            const raw = region.color.replace(/^#/, '');
            return [
              parseInt(raw.slice(0, 2), 16),
              parseInt(raw.slice(2, 4), 16),
              parseInt(raw.slice(4, 6), 16),
            ];
          }
        }
      }
    }
    return [128, 128, 128];
  }

  // Remove regions whose pixels all left (dropped or relabeled away).
  const bboxOf = (region: TraceRegion): [number, number, number, number] => [
    Math.max(0, region.minX),
    Math.max(0, region.minY),
    Math.min(width - 1, region.maxX),
    Math.min(height - 1, region.maxY),
  ];
  const remaining = segmentation.regions.filter((region) => {
    if (region.kind === 'detail') return true;
    const [x0, y0, x1, y1] = bboxOf(region);
    for (let y = y0; y <= y1; y++) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) {
        if (labels[row + x] === region.id) return true;
      }
    }
    return false;
  });
  // Re-derive area for survivors (pixels may have partially left).
  for (const region of remaining) {
    if (region.kind === 'detail') continue;
    const [x0, y0, x1, y1] = bboxOf(region);
    let area = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = y0; y <= y1; y++) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) {
        if (labels[row + x] !== region.id) continue;
        area++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (area > 0) {
      region.area = area;
      region.minX = minX;
      region.minY = minY;
      region.maxX = maxX;
      region.maxY = maxY;
    }
  }
  void survivingIds;

  // Label smoothing: 1 pass of 3×3 majority voting. Ink (INK_LABEL) is
  // protected in both directions so thin linework never thins further.
  const before = Int32Array.from(labels);
  // Region labels only ever live inside their own bboxes — restrict the
  // 3×3 mode filter to their union (+1px) instead of the full image.
  let ux0 = width;
  let uy0 = height;
  let ux1 = -1;
  let uy1 = -1;
  for (const region of segmentation.regions) {
    if (region.kind === 'detail') continue;
    if (region.minX < ux0) ux0 = region.minX;
    if (region.minY < uy0) uy0 = region.minY;
    if (region.maxX > ux1) ux1 = region.maxX;
    if (region.maxY > uy1) uy1 = region.maxY;
  }
  const unionBbox: [number, number, number, number] | undefined =
    ux1 >= 0 ? [ux0 - 1, uy0 - 1, ux1 + 1, uy1 + 1] : undefined;
  const smoothed = modeFilterLabels(labels, width, height, unionBbox);
  for (let i = 0; i < n; i++) {
    if (before[i] === INK_LABEL || smoothed[i] === INK_LABEL) smoothed[i] = before[i];
    labels[i] = smoothed[i];
  }

  // Keep region metadata in sync with post-smoothing reality.
  for (const region of remaining) {
    if (region.kind === 'detail') continue;
    const [x0, y0, x1, y1] = bboxOf(region);
    let area = 0;
    for (let y = y0; y <= y1; y++) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) if (labels[row + x] === region.id) area++;
    }
    region.area = area;
  }
  const finalRegions = remaining.filter((region) => region.kind === 'detail' || region.area > 0);

  segmentation.regions = finalRegions;
  segmentation.speckDropped = speckDropped;

  // Rebuild fg/bg from the final label map so QA sees the true coverage:
  // anything that is still ink or a region stays foreground (the celArt
  // plate covers ink), background pixels stay background.
  for (let i = 0; i < n; i++) {
    const keep = labels[i] !== BG_LABEL;
    segmentation.fg[i] = keep ? 1 : 0;
    segmentation.bg[i] = keep ? 0 : 1;
  }

  return { speckDropped, regions: segmentation.regions };
}
