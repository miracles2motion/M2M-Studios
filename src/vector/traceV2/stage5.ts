/**
 * Stage 5 — Topological Containment DAG & Painter's-Order Z-Stacking.
 *
 * 1. Every region is tested for strict containment (bbox prefilter + exact
 *    hole-flood test) inside larger regions or the base silhouette plate to
 *    build a bottom-to-top DAG; depth drives the painter's order.
 * 2. Regions are emitted sorted by (depth asc, area desc) with distinct
 *    ascending z values.
 * 3. Under-trap bleed (0.75px ≈ 1px at working resolution): touching
 *    siblings without an ink barrier are expanded beneath their upper
 *    neighbor so Stage and Canvas Export never show hairline background
 *    seams. `stackingMode: "cutout"` opts out.
 * 4. keepAsLayer prepends the background as layerRole "background".
 */

import { dilateMask, fillHoles } from './rasterOps';
import { BG_LABEL, INK_LABEL, type Segmentation, type TraceRegion } from './stage3';
import type { RasterImage, ResolvedTraceOptions } from './types';

export interface StackedItem {
  region: TraceRegion;
  /** Final mask (post-bleed) used by Stage 6 contour extraction. */
  mask: Uint8Array;
}

export interface StackResult {
  items: StackedItem[];
  /** celArt base plate (also present in items). */
  plateMask?: Uint8Array;
}

function buildRegionMask(segmentation: Segmentation, region: TraceRegion, width: number, height: number): Uint8Array {
  const n = width * height;
  const mask = new Uint8Array(n);
  if (region.kind === 'detail' && region.pixels) {
    for (const p of region.pixels) mask[p] = 1;
    return mask;
  }
  const labels = segmentation.labels;
  const x0 = Math.max(0, region.minX);
  const y0 = Math.max(0, region.minY);
  const x1 = Math.min(width - 1, region.maxX);
  const y1 = Math.min(height - 1, region.maxY);
  for (let y = y0; y <= y1; y++) {
    const row = y * width;
    for (let x = x0; x <= x1; x++) if (labels[row + x] === region.id) mask[row + x] = 1;
  }
  return mask;
}

/** Does every pixel of `inner` lie inside fill(outer)? (exact hole test) */
function strictlyInside(inner: TraceRegion, innerMask: Uint8Array, outer: TraceRegion, outerMask: Uint8Array, width: number, height: number): boolean {
  if (inner.id === outer.id) return false;
  // bbox prefilter (1px slack for AA bleed)
  if (inner.minX < outer.minX - 1 || inner.minY < outer.minY - 1 || inner.maxX > outer.maxX + 1 || inner.maxY > outer.maxY + 1) {
    return false;
  }
  if (inner.area > outer.area) return false;
  // Flood the complement of outer from the image border; inner must not
  // reach it (i.e., inner sits in a hole of outer, or outer ⊇ inner).
  const n = width * height;
  const outside = new Uint8Array(n);
  const queue: number[] = [];
  const push = (i: number): void => {
    if (!outside[i] && !outerMask[i]) {
      outside[i] = 1;
      queue.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    const x = i % width;
    const y = (i / width) | 0;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (y > 0) push(i - width);
    if (y < height - 1) push(i + width);
  }
  for (let i = 0; i < n; i++) {
    if (innerMask[i] && !outerMask[i] && outside[i]) return false;
  }
  return true;
}

function touchesDilated(
  dilA: Uint8Array,
  b: Uint8Array,
  bboxB: [number, number, number, number],
  width: number
): boolean {
  // dilA is dilate(a, 1) — precomputed once per entry instead of per pair.
  // Scan only b's (slackened) bounding box: a full-image scan per pair was
  // O(pairs × W·H).
  const [mx0, my0, mx1, my1] = bboxB;
  for (let y = my0; y <= my1; y++) {
    const row = y * width;
    for (let x = mx0; x <= mx1; x++) {
      const i = row + x;
      if (dilA[i] && b[i]) return true;
    }
  }
  return false;
}

/** Expand `lower` 1px beneath `upper` (and across shared AA gaps). */
function underTrapBleed(
  lower: Uint8Array,
  dilLower: Uint8Array,
  upper: Uint8Array,
  dilUpper: Uint8Array,
  bg: Uint8Array
): Uint8Array {
  const out = new Uint8Array(lower.length);
  for (let i = 0; i < lower.length; i++) {
    if (!dilLower[i]) continue;
    const gapNearUpper = dilUpper[i] && bg[i];
    if (lower[i] || upper[i] || gapNearUpper) out[i] = 1;
  }
  return out;
}

/**
 * Run Stage 5: build masks, containment depths, painter order and bleed.
 */
export function stackRegions(
  _src: RasterImage,
  segmentation: Segmentation,
  backgroundMask: Uint8Array,
  options: ResolvedTraceOptions
): StackResult {
  const width = _src.width;
  const height = _src.height;
  const n = width * height;
  const useBleed = options.stackingMode === 'paintersOverlap';

  interface Entry {
    region: TraceRegion;
    mask: Uint8Array;
  }
  const entries: Entry[] = [];

  // celArt: the unified base silhouette plate is the bottom-most layer.
  let plateMask: Uint8Array | undefined;
  if (segmentation.resolvedMode === 'celArt') {
    const fgMask = segmentation.fg;
    plateMask = fillHoles(fgMask, width, height);
    const plate: TraceRegion = {
      id: -1,
      color: segmentation.inkHex ?? '#1A1A1A',
      area: 0,
      minX: width,
      minY: height,
      maxX: -1,
      maxY: -1,
      kind: 'silhouette',
      depth: 0,
      z: 0,
    };
    for (let i = 0; i < n; i++) {
      if (plateMask[i]) {
        plate.area++;
        const x = i % width;
        const y = (i / width) | 0;
        if (x < plate.minX) plate.minX = x;
        if (y < plate.minY) plate.minY = y;
        if (x > plate.maxX) plate.maxX = x;
        if (y > plate.maxY) plate.maxY = y;
      }
    }
    if (plate.area > 0) entries.push({ region: plate, mask: plateMask });
  }

  for (const region of segmentation.regions) {
    if (region.area <= 0) continue;
    entries.push({ region, mask: buildRegionMask(segmentation, region, width, height) });
  }

  // keepAsLayer: the background becomes an editable backdrop layer (bottom).
  if (options.backgroundMode === 'keepAsLayer') {
    const bgMask = new Uint8Array(backgroundMask);
    let area = 0;
    for (let i = 0; i < n; i++) area += bgMask[i];
    if (area > 16) {
      const backgroundRegion: TraceRegion = {
        id: -2,
        color: '#808080',
        area,
        minX: 0,
        minY: 0,
        maxX: width - 1,
        maxY: height - 1,
        kind: 'background',
        depth: -1,
        z: 0,
      };
      entries.unshift({ region: backgroundRegion, mask: bgMask });
    }
  }

  // Containment DAG: depth(i) = 1 + max(depth of containers), else 0.
  // Larger areas are processed first (a container always has ≥ the area).
  const byArea = [...entries].sort((a, b) => b.region.area - a.region.area || a.region.id - b.region.id);
  for (const entry of byArea) entry.region.depth = 0;
  for (let i = 0; i < byArea.length; i++) {
    const inner = byArea[i];
    let depth = 0;
    for (let j = 0; j < i; j++) {
      const outer = byArea[j];
      if (outer.region.kind === 'background') continue; // background contains nothing
      if (strictlyInside(inner.region, inner.mask, outer.region, outer.mask, width, height)) {
        depth = Math.max(depth, outer.region.depth + 1);
      }
    }
    // The base plate always underlies celArt regions/details (not the
    // background backdrop, which stays at the very bottom).
    if (
      segmentation.resolvedMode === 'celArt' &&
      inner.region.kind !== 'silhouette' &&
      inner.region.kind !== 'background' &&
      depth === 0
    ) {
      depth = 1;
    }
    inner.region.depth = inner.region.kind === 'background' ? -1 : depth;
  }

  // Painter's order: depth asc, area desc → distinct ascending z.
  entries.sort(
    (a, b) =>
      a.region.depth - b.region.depth ||
      b.region.area - a.region.area ||
      a.region.id - b.region.id
  );
  entries.forEach((entry, index) => {
    entry.region.z = index;
  });

  // Under-trap bleed for touching pairs where the lower z sits beneath.
  // Dilations are precomputed per entry (O(items)) — recomputing them inside
  // the O(pairs²) loop was the single hottest spot of the pipeline.
  if (useBleed) {
    const entryBBox = (entry: Entry): [number, number, number, number] => {
      const r = entry.region;
      return [
        Math.max(0, Math.min(r.minX, width) - 4),
        Math.max(0, Math.min(r.minY, height) - 4),
        Math.min(width - 1, r.maxX + 4),
        Math.min(height - 1, r.maxY + 4),
      ];
    };
    const dilated = entries.map((entry) => dilateMask(entry.mask, width, height, 1, entryBBox(entry)));
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const lower = entries[i];
        const upper = entries[j];
        if (lower.region.kind === 'background' || upper.region.kind === 'background') continue;
        // Slack: bleed may have grown an entry by a couple of pixels.
        const ub = upper.region;
        const upperBbox: [number, number, number, number] = [
          Math.max(0, ub.minX - 4),
          Math.max(0, ub.minY - 4),
          Math.min(width - 1, ub.maxX + 4),
          Math.min(height - 1, ub.maxY + 4),
        ];
        if (!touchesDilated(dilated[i], upper.mask, upperBbox, width)) continue;
        lower.mask = underTrapBleed(lower.mask, dilated[i], upper.mask, dilated[j], segmentation.bg);
        // lower changed — refresh its dilation for subsequent pairs.
        dilated[i] = dilateMask(lower.mask, width, height, 1, entryBBox(lower));
      }
    }
  }

  // Keep only surviving pixels for QA (bleed may have expanded masks).
  for (const entry of entries) {
    const r = entry.region;
    // +4 slack: bleed grows masks by ≤2px (dilate 1 + gap term).
    const x0 = Math.max(0, r.minX - 4);
    const y0 = Math.max(0, r.minY - 4);
    const x1 = Math.min(width - 1, r.maxX + 4);
    const y1 = Math.min(height - 1, r.maxY + 4);
    let area = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = y0; y <= y1; y++) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) {
        if (!entry.mask[row + x]) continue;
        area++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    r.area = area;
    if (maxX >= 0) {
      r.minX = minX;
      r.minY = minY;
      r.maxX = maxX;
      r.maxY = maxY;
    }
  }

  void BG_LABEL;
  void INK_LABEL;
  return { items: entries, plateMask };
}
