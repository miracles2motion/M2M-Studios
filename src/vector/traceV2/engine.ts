/**
 * Vector Trace Engine v2 — deterministic 8-stage orchestrator.
 *
 * Source Image (RGBA)
 *   ▸ Stage 1  adaptive 768..1024 working resolution + OKLab bilateral denoise
 *   ▸ Stage 2  gradient-aware background isolation (plane fit + geodesic)
 *   ▸ Stage 3  dual-path segmentation (celArt / logo / silhouette)
 *   ▸ Stage 4  morphological de-speckling + mode smoothing
 *   ▸ Stage 5  containment DAG, painter's z-order, 0.75px under-trap bleed
 *   ▸ Stage 6  marching squares → corners → tangent-clamped cubic Beziers
 *   ▸ Stage 7  per-region linear gradient regression + optional highlights
 *   ▸ Stage 8  honest perceptual QA (ΔE + IoU + Edge F1) → vector payloads
 *
 * Pure TypeScript, zero server/WASM dependencies: identical in the Web
 * Worker, on the main thread and headlessly in tests.
 */

import { edgeStrengthFromPlanes, toOklabPlanes } from './rasterOps';
import { despeckleSegmentation } from './stage4';
import { detectHighlights, fitLayerFill } from './stage7';
import { scoreTrace } from './stage8';
import { classifySemantic25d } from './semantic25d';
import { extractContours, fitLayerPath } from './stage6';
import { isolateBackground } from './stage2';
import { BG_LABEL, segmentForeground, type TraceRegion } from './stage3';
import { prepareWorkingRaster, workingViewBox } from './stage1';
import { stackRegions, type StackedItem } from './stage5';
import { deltaE100, rgbToOklab } from './color';
import type {
  RasterImage,
  ResolvedTraceOptions,
  TraceImageToVectorsOptions,
  TraceLayerPayload,
  TraceLayerRole,
  TraceProgressFn,
  TraceStage,
  VectorTraceResult,
} from './types';
import { resolveTraceOptions } from './types';

export interface TraceGroup {
  members: StackedItem[];
  mask: Uint8Array;
  color: string;
  role: TraceLayerRole;
  z: number;
  pixelCount: number;
}

const roleLabel: Record<TraceLayerRole, string> = {
  background: 'Background Gradient',
  silhouette: 'Silhouette Ink',
  region: 'Region',
  detail: 'Detail',
  highlight: 'Accent',
};

function numberedName(role: TraceLayerRole, color: string, counters: Map<TraceLayerRole, number>): string {
  if (role === 'background') return roleLabel.background;
  if (role === 'silhouette') return roleLabel.silhouette;
  const next = (counters.get(role) ?? 0) + 1;
  counters.set(role, next);
  return `${roleLabel[role]} ${String(next).padStart(2, '0')} — ${color.toUpperCase()}`;
}

function hexMatches(hex: string, list: string[]): boolean {
  if (!list.length) return false;
  const lab = rgbToOklab(
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16)
  );
  return list.some((candidate) => {
    const other = rgbToOklab(
      parseInt(candidate.slice(1, 3), 16),
      parseInt(candidate.slice(3, 5), 16),
      parseInt(candidate.slice(5, 7), 16)
    );
    return deltaE100(lab, other) < 4;
  });
}

/** Apply palette-chip recolors (edit / merge) across every layer fill. */
export function applyTraceRemaps(
  layers: TraceLayerPayload[],
  remaps: Array<{ from: string; to: string }>
): TraceLayerPayload[] {
  if (!remaps.length) return layers;
  return layers.map((layer) => {
    const recolor = (color: string): string => {
      let next = color;
      for (const remap of remaps) {
        if (hexMatches(next, [remap.from])) next = remap.to;
      }
      return next;
    };
    const color = recolor(layer.color);
    const fill = { ...layer.fill, color: recolor(layer.fill.color), secondaryColor: recolor(layer.fill.secondaryColor) };
    if (fill.stops) fill.stops = fill.stops.map((stop) => ({ ...stop, color: recolor(stop.color) }));
    return { ...layer, color, fill };
  });
}

function groupItems(items: StackedItem[], splitMode: ResolvedTraceOptions['splitMode']): TraceGroup[] {
  const roleOf = (kind: TraceRegion['kind']): TraceLayerRole =>
    kind === 'silhouette' || kind === 'background' || kind === 'detail' ? kind : 'region';
  if (splitMode === 'parts') {
    return items.map((item) => ({
      members: [item],
      mask: item.mask,
      color: item.region.color,
      role: roleOf(item.region.kind),
      z: item.region.z,
      pixelCount: item.region.area,
    }));
  }
  // Merged by color — grouped at the SAME containment depth so the painter's
  // order stays correct when colors interleave across depths.
  const buckets = new Map<string, TraceGroup>();
  for (const item of items) {
    const role = roleOf(item.region.kind);
    const key = `${role}::${item.region.depth}::${item.region.color.toLowerCase()}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.members.push(item);
      existing.pixelCount += item.region.area;
      existing.z = Math.min(existing.z, item.region.z);
      for (let i = 0; i < item.mask.length; i++) if (item.mask[i]) existing.mask[i] = 1;
    } else {
      buckets.set(key, {
        members: [item],
        mask: Uint8Array.from(item.mask),
        color: item.region.color,
        role,
        z: item.region.z,
        pixelCount: item.region.area,
      });
    }
  }
  return [...buckets.values()].sort((a, b) => a.z - b.z);
}

/**
 * Run the full pipeline. Deterministic for a given raster + options.
 */
export function traceRasterToVectors(
  raster: RasterImage,
  options: TraceImageToVectorsOptions = {},
  onProgress?: TraceProgressFn
): VectorTraceResult {
  const started = performance.now();
  const resolved = resolveTraceOptions(options);
  const emit = (stage: TraceStage): void => onProgress?.(stage);

  // Stage 1 — adaptive working resolution + bilateral denoise.
  emit('denoising');
  const working = prepareWorkingRaster(raster);
  const viewBox = workingViewBox(working);
  // Longest working edge — scales the Stage-6 ε budget loop (maxDim / 512).
  const workingMaxDim = Math.max(working.width, working.height);

  // Stage 2 — gradient-aware background isolation.
  // Shared image analysis: OKLab planes + edge strength computed ONCE and
  // reused by Stage 2 (geodesic gate), Stage 3 (discovery) and Stage 8 (QA).
  const planes = toOklabPlanes(working);
  const edge = edgeStrengthFromPlanes(planes, working.width, working.height);
  const isolation = isolateBackground(working, resolved.backgroundMode, planes);

  // Stage 3 + 4 — segmentation, de-speckle, mode smoothing.
  emit('segmenting');
  const segmentation = segmentForeground(
    working,
    isolation.foregroundMask,
    isolation.backgroundMask,
    edge,
    resolved
  );
  despeckleSegmentation(working, segmentation, resolved);

  // Palette-chip exclusions (all modes): matching regions leave the artwork;
  // in celArt the base plate keeps its fill but the excluded pixels are
  // punched out AFTER hole-filling so the drop stays visible.
  let excludedMask: Uint8Array | undefined;
  if (resolved.excludeColors.length) {
    const excluded: TraceRegion[] = segmentation.regions.filter((region) =>
      hexMatches(region.color, resolved.excludeColors)
    );
    if (excluded.length) {
      excludedMask = new Uint8Array(working.width * working.height);
      for (const region of excluded) {
        if (region.kind === 'detail' && region.pixels) {
          for (const p of region.pixels) excludedMask[p] = 1;
        } else {
          for (let i = 0; i < segmentation.labels.length; i++) {
            if (segmentation.labels[i] === region.id) excludedMask[i] = 1;
          }
        }
      }
      const excludedIds = new Set(excluded.map((region) => region.id));
      segmentation.regions = segmentation.regions.filter((region) => !excludedIds.has(region.id));
      for (let i = 0; i < segmentation.labels.length; i++) {
        if (excludedMask[i]) {
          segmentation.labels[i] = BG_LABEL;
          segmentation.fg[i] = 0;
          segmentation.bg[i] = 1;
        }
      }
      segmentation.palette = segmentation.palette.filter((color) => !hexMatches(color, resolved.excludeColors));
    }
  }

  if (!segmentation.regions.length && !segmentation.fg.some((v) => v)) {
    throw new Error('No usable foreground was detected. Try a different mode or disable background isolation.');
  }

  // Stage 5 — containment DAG + painter order + under-trap bleed.
  emit('fittingCurves');
  const stack = stackRegions(working, segmentation, isolation.backgroundMask, resolved);
  if (excludedMask && (segmentation.resolvedMode === 'celArt' || segmentation.resolvedMode === 'semantic25d') && stack.plateMask) {
    for (let i = 0; i < excludedMask.length; i++) if (excludedMask[i]) stack.plateMask[i] = 0;
    // Keep the plate area honest after the punch-out.
    const plate = stack.items.find((item) => item.region.kind === 'silhouette');
    if (plate) {
      let area = 0;
      for (let i = 0; i < plate.mask.length; i++) if (plate.mask[i]) area++;
      plate.region.area = area;
      plate.mask = stack.plateMask;
    }
  }
  const groups = groupItems(stack.items, resolved.splitMode);
  const fitGradients = options.fitGradients ?? (segmentation.resolvedMode === 'celArt' || segmentation.resolvedMode === 'semantic25d');

  // Stage 6 + 7 — curve fitting and fill regression per layer.
  const groupBBox = (group: TraceGroup): [number, number, number, number] => {
    let x0 = working.width;
    let y0 = working.height;
    let x1 = -1;
    let y1 = -1;
    for (const member of group.members) {
      const r = member.region;
      if (r.minX < x0) x0 = r.minX;
      if (r.minY < y0) y0 = r.minY;
      if (r.maxX > x1) x1 = r.maxX;
      if (r.maxY > y1) y1 = r.maxY;
    }
    return [Math.max(0, x0 - 2), Math.max(0, y0 - 2), Math.min(working.width - 1, x1 + 2), Math.min(working.height - 1, y1 + 2)];
  };
  const counters = new Map<TraceLayerRole, number>();
  const payloads: TraceLayerPayload[] = [];
  const fittedEllipseCounts = new Map<string, number>();
  let autoSimplifiedPaths = 0;
  let prunedSubpathsTotal = 0;
  const effectiveOptions: ResolvedTraceOptions = { ...resolved, fitGradients };
  for (const group of groups) {
    const contours = extractContours(group.mask, working.width, working.height);
    if (!contours.length) continue;
    const fitted = fitLayerPath({
      contours,
      cornerThresholdDeg: resolved.cornerThresholdDeg,
      fidelity: resolved.fidelity,
      workingMaxDim,
    });
    if (!fitted.pathData.trim()) continue;
    if (fitted.autoSimplified) {
      autoSimplifiedPaths++;
      prunedSubpathsTotal += fitted.prunedSubpaths;
    }
    fittedEllipseCounts.set('total', (fittedEllipseCounts.get('total') ?? 0) + fitted.ellipseCount);
    const fill = fitLayerFill(
      working,
      {
        mask: group.mask,
        color: group.color,
        role: group.role,
        backgroundField: group.role === 'background' ? isolation.background : undefined,
        bbox: groupBBox(group),
      },
      effectiveOptions
    );
    payloads.push({
      name: numberedName(group.role, group.color, counters),
      role: group.role,
      color: group.color,
      fill,
      pathData: fitted.pathData,
      nodeTypes: fitted.nodeTypes,
      curveCount: fitted.curveCount,
      z: group.z,
      pixelCount: group.pixelCount,
      opacity: 1,
      blurPx: 0,
    });
  }

  // Optional soft highlights ride on top.
  const highlights = detectHighlights(working, segmentation, effectiveOptions);
  const baseZ = stack.items.length;
  highlights.forEach((highlight, index) => {
    const contours = extractContours(highlight.mask, working.width, working.height);
    if (!contours.length) return;
    const fitted = fitLayerPath({
      contours,
      cornerThresholdDeg: resolved.cornerThresholdDeg,
      fidelity: resolved.fidelity,
      workingMaxDim,
    });
    if (!fitted.pathData.trim()) return;
    if (fitted.autoSimplified) {
      autoSimplifiedPaths++;
      prunedSubpathsTotal += fitted.prunedSubpaths;
    }
    payloads.push({
      name: numberedName('highlight', highlight.color, counters),
      role: 'highlight',
      color: highlight.color,
      fill: {
        kind: 'solid',
        color: highlight.color,
        secondaryColor: highlight.color,
        angleDeg: 0,
        opacity: 0.45,
      },
      pathData: fitted.pathData,
      nodeTypes: fitted.nodeTypes,
      curveCount: fitted.curveCount,
      z: baseZ + index,
      pixelCount: highlight.pixelCount,
      opacity: 0.45,
      blurPx: 4,
    });
  });

  if (!payloads.length) {
    throw new Error('No usable foreground paths were detected. Try a different mode or lower the de-speckle strength.');
  }

  // Painter's order → distinct ascending z (proposal § Stage 5.2).
  payloads.sort((a, b) => a.z - b.z || a.name.localeCompare(b.name));
  payloads.forEach((payload, index) => {
    payload.z = index;
  });

  // Palette-chip recolors (edit hex / merge with adjacent).
  const recolored = applyTraceRemaps(payloads, resolved.remapColors);

  // Stage 8 — honest perceptual QA against the unquantized source.
  emit('scoring');
  const qaLayers = recolored
    .filter((payload) => payload.role !== 'background')
    .map((payload) => ({
      pathData: payload.pathData,
      fill: payload.fill,
      viewBox,
      opacity: payload.opacity,
    }));
  const score = scoreTrace(working.data, qaLayers, segmentation.fg, working.width, working.height, { planes, edge });

  const stats = {
    layerCount: recolored.length,
    nodeCount: recolored.reduce((sum, payload) => sum + Object.keys(payload.nodeTypes).length, 0),
    curveCount: 0,
    cornerCount: 0,
    ellipseCount: 0,
    speckDropped: segmentation.speckDropped,
    durationMs: Math.round((performance.now() - started) * 10) / 10,
  };
  for (const payload of recolored) {
    stats.curveCount +=
      payload.curveCount ?? (payload.pathData.match(/C /g) ?? []).length;
    stats.cornerCount += Object.values(payload.nodeTypes).filter((type) => type === 'corner').length;
  }
  stats.ellipseCount = fittedEllipseCounts.get('total') ?? 0;

  // Budget-loop diagnostics (info, never a failure): one concise note.
  const diagnostics: string[] = [];
  /* v0.16.2 (Living 2.5D Phase 3): semantic25d classification post-pass —
     backdrop/subject/ink-barrier depth bands + OKLab mesh fits on subject
     regions. Runs after QA scoring so the score stays honest. */
  let finalLayers = recolored;
  if (segmentation.resolvedMode === 'semantic25d') {
    const classified = classifySemantic25d(recolored, working);
    finalLayers = classified.layers;
    diagnostics.push(...classified.diagnostics);
  }
  if (autoSimplifiedPaths > 0) {
    diagnostics.push(
      `Auto-simplified ${autoSimplifiedPaths} complex path${autoSimplifiedPaths === 1 ? '' : 's'} to stay within the 24k SVG budget.`
    );
    if (prunedSubpathsTotal > 0) {
      diagnostics.push(
        `Pruned ${prunedSubpathsTotal} tiny subpath${prunedSubpathsTotal === 1 ? '' : 's'} (smallest-area, non-focal) to fit the schema budget.`
      );
    }
  }

  return {
    width: working.width,
    height: working.height,
    viewBox,
    mode: segmentation.resolvedMode,
    layers: finalLayers,
    palette: segmentation.palette,
    background: isolation.background,
    score,
    stats,
    diagnostics,
  };
}
