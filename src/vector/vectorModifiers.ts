/**
 * Milestone B (Phase 5 item 10): core non-destructive `vectorModifiers[]` stack.
 *
 * Modifiers evaluate at frame time `t` from the untouched base path and never
 * mutate authored geometry (`vectorPrimitive` / `vectorPathData` stay intact).
 * Results are memoized in a small dirty-hash cache keyed by
 * path + modifier JSON + quantized time, so static frames never re-run CSG.
 * All evaluation is deterministic in `t`; twist-free where applicable (paper.js
 * normalizes winding on boolean/offset output, mirrors preserve subpath
 * order, and boil only displaces along deterministic seeded noise).
 */

import type { StageLayer, VectorModifier, VectorPaint } from '../types/motionDoc';
import {
  createVectorGeometry,
  flipVectorPath,
  compoundVectorPaths,
  pointsToCubicSvgPath,
  rotateVectorPath,
  roundVectorCorners,
  transformVectorPath,
  parseVectorViewBox,
  type VectorPoint,
} from './pathEditing';
import { booleanVectorPaths, offsetVectorPath } from './booleanGeometry';
import { roughenVectorPath } from './pathEditing';
import { mulberry32 } from '../engine3d/rng';
import { cssToOklab, mixOklab, oklabToCss } from './oklab';
import { MAX_VECTOR_NODES, MAX_VECTOR_PATH_LENGTH } from './pathValidation';

const modifierCache = new Map<string, string>();
const MODIFIER_CACHE_BUDGET = 128;

export function clearVectorModifierCache(): void {
  modifierCache.clear();
}

export function vectorModifierCacheSize(): number {
  return modifierCache.size;
}

function hashModifier(mod: VectorModifier): string {
  switch (mod.kind) {
    case 'liveBoolean':
      return `bool:${mod.operation}:${mod.operandX},${mod.operandY},${mod.operandScale}:${mod.operandPathData ?? ''}`;
    case 'mirror':
      return `mirror:${mod.axis}`;
    case 'roundCorners':
      return `round:${mod.radius}`;
    case 'offsetPath':
      return `offset:${mod.distance}`;
    case 'sketchBoil':
      return `boil:${mod.boilFps},${mod.amount},${mod.seed}`;
    case 'liveBlend':
      return `blend:${mod.steps}:${mod.targetPathData ?? ''}:${typeof mod.targetFill === 'string' ? mod.targetFill : mod.targetFill ? JSON.stringify(mod.targetFill) : ''}`;
    case 'copyToPoints':
      return `copy:${mod.stamp}:${mod.copyMode}:${mod.count}:${mod.spacing}:${mod.jitter}:${mod.seed}`;
    case 'envelopeWarp':
      return `warp:${mod.warpMode}:${mod.warpAmplitude}:${mod.warpPeriods}`;
    default:
      return `unknown:${(mod as { kind: string }).kind}`;
  }
}

function activeModifiers(layer: Pick<StageLayer, 'vectorModifiers'>): VectorModifier[] {
  return (layer.vectorModifiers ?? []).filter((mod) => mod.enabled !== false);
}

function quantizedBoilStep(layer: Pick<StageLayer, 'vectorModifiers'>, timeSec: number): number {
  const boil = activeModifiers(layer).find((mod) => mod.kind === 'sketchBoil');
  if (!boil) return 0;
  const fps = Math.min(24, Math.max(1, Math.round(boil.boilFps)));
  return Math.floor(Math.max(0, timeSec) * fps);
}

/** Dirty-hash cache key: base path + modifier hashes + viewBox + boil step. */
export function vectorModifierCacheKey(
  base: string,
  layer: Pick<StageLayer, 'vectorModifiers'>,
  viewBox: string,
  timeSec: number
): string {
  const mods = activeModifiers(layer);
  const step = quantizedBoilStep(layer, timeSec);
  return `${base}|${viewBox}|${step}|${mods.map(hashModifier).join(';')}`;
}

function placeOperand(operand: string, mod: VectorModifier, viewBox: string): string {
  const box = parseVectorViewBox(viewBox);
  const item = createVectorGeometry(operand);
  const bounds = item.bounds;
  if (!bounds || !Number.isFinite(bounds.width) || bounds.width <= 0) return operand;
  const s = Math.min(8, Math.max(0.05, mod.operandScale ?? 1));
  const cx = box.minX + (Math.min(200, Math.max(-100, mod.operandX ?? 50)) / 100) * box.width;
  const cy = box.minY + (Math.min(200, Math.max(-100, mod.operandY ?? 50)) / 100) * box.height;
  return transformVectorPath(operand, [s, 0, 0, s, cx - bounds.center.x * s, cy - bounds.center.y * s]);
}

/* ------------------------------------------------------------------ */
/* Phase 6 (C1a): liveBlend + copyToPoints shared geometry.             */
/* Both renderers (Stage SVG via vectorSvgMarkup, canvas/MP4 export via  */
/* paintVectorCanvas) call the same pure functions below, so Live Stage  */
/* and export frames agree by construction. Everything is deterministic  */
/* in its inputs: no Math.random, Date.now, or wall-clock reads.        */
/* ------------------------------------------------------------------ */

/** Ghost counts are clamped to the shared pathValidation caps. */
export const LIVE_BLEND_MIN_STEPS = 4;
export const LIVE_BLEND_MAX_STEPS = 80;
/** Resample resolution per ghost contour (Catmull-Rom points). */
export const LIVE_BLEND_SAMPLES = 16;

export interface LiveBlendResult {
  /** One path-data string per ghost, base (t=0) first, target (t=1) last. */
  ghosts: string[];
  stepsUsed: number;
  stepsRequested: number;
  /** True when the budget forced fewer ghosts than requested. */
  clamped: boolean;
}

/** Evenly resample a compound path to exactly `samples` points by arc length. */
function resampleCompound(data: string, samples: number): { pts: VectorPoint[]; closed: boolean } {
  const geom = createVectorGeometry(data);
  const children = geom.children as paper.Path[];
  const lengths = children.map((path) => (Number.isFinite(path.length) ? Math.max(0, path.length) : 0));
  const total = lengths.reduce((sum, len) => sum + len, 0);
  const pts: VectorPoint[] = [];
  if (total <= 1e-9) {
    const fallback = children[0]?.segments?.[0]?.point;
    const origin = fallback ? { x: fallback.x, y: fallback.y } : { x: 0, y: 0 };
    for (let i = 0; i < samples; i++) pts.push({ ...origin });
    return { pts, closed: true };
  }
  let childIdx = 0;
  let childStart = 0;
  for (let i = 0; i < samples; i++) {
    const dist = (i / samples) * total;
    while (childIdx < children.length - 1 && dist >= childStart + lengths[childIdx]) {
      childStart += lengths[childIdx];
      childIdx++;
    }
    const pt = children[childIdx].getPointAt(Math.min(lengths[childIdx], Math.max(0, dist - childStart)));
    if (pt) pts.push({ x: pt.x, y: pt.y });
  }
  while (pts.length < samples) pts.push({ ...pts[pts.length - 1] });
  return { pts, closed: children.length > 0 && children.every((path) => path.closed) };
}

/**
 * Smooth interpolation between the base path and a target path. Both contours
 * are resampled to `LIVE_BLEND_SAMPLES` common points and spline-smoothed
 * (Catmull-Rom → cubic), so mismatched node counts still blend cleanly.
 * The authored base path is never mutated. Ghost counts above what fits in
 * `MAX_VECTOR_PATH_LENGTH` chars / `MAX_VECTOR_NODES` segments clamp down
 * (floored at 2 ghosts so the endpoints always survive); `clamped` notes it.
 */
export function liveBlendGhosts(
  base: string,
  targetPathData: string | undefined,
  steps: number,
  viewBox: string
): LiveBlendResult {
  const stepsRequested = Math.min(LIVE_BLEND_MAX_STEPS, Math.max(LIVE_BLEND_MIN_STEPS, Math.round(steps)));
  const box = parseVectorViewBox(viewBox);
  const target =
    targetPathData?.trim() ||
    transformVectorPath(base, [1, 0, 0, 1, box.width * 0.12, box.height * 0.12]);
  const from = resampleCompound(base, LIVE_BLEND_SAMPLES);
  const to = resampleCompound(target, LIVE_BLEND_SAMPLES);
  const closed = from.closed && to.closed;
  const build = (n: number): string[] => {
    const ghosts: string[] = [];
    for (let g = 0; g < n; g++) {
      const t = n === 1 ? 1 : g / (n - 1);
      const pts = from.pts.map((p, i) => ({
        x: p.x + (to.pts[i].x - p.x) * t,
        y: p.y + (to.pts[i].y - p.y) * t,
      }));
      ghosts.push(pointsToCubicSvgPath(pts, closed));
    }
    return ghosts;
  };
  let stepsUsed = stepsRequested;
  let ghosts = build(stepsUsed);
  while (stepsUsed > 2) {
    const combined = ghosts.join(' ');
    const segments = (combined.match(/[Cc]/g) ?? []).length + stepsUsed;
    if (combined.length <= MAX_VECTOR_PATH_LENGTH && segments <= MAX_VECTOR_NODES) break;
    stepsUsed -= 1;
    ghosts = build(stepsUsed);
  }
  return { ghosts, stepsUsed, stepsRequested, clamped: stepsUsed < stepsRequested };
}

/**
 * OKLab fill ramp for blend ghosts: perceptually uniform steps from the base
 * fill to the target fill (`targetFill` unset = solid base fill on ghosts).
 */
export function liveBlendTargetColor(target: string | VectorPaint | undefined): string | undefined {
  if (typeof target === 'string') return target;
  if (!target || target.kind === 'none') return undefined;
  if (target.kind !== 'solid' && target.stops?.length) return [...target.stops].sort((a, b) => a.offset - b.offset)[0].color;
  return target.color;
}

export function liveBlendGhostFills(fromFill: string, targetFill: string | VectorPaint | undefined, stepsUsed: number): string[] {
  const from = cssToOklab(fromFill);
  const color = liveBlendTargetColor(targetFill);
  const to = color ? cssToOklab(color) : from;
  const n = Math.max(1, Math.round(stepsUsed));
  const fills: string[] = [];
  for (let g = 0; g < n; g++) fills.push(oklabToCss(mixOklab(from, to, n === 1 ? 1 : g / (n - 1))));
  return fills;
}

/* ------------------------- copyToPoints ------------------------- */

export const COPY_TO_POINTS_MAX_COUNT = 256;

export type CopyStampKind = 'tick' | 'arrow' | 'dot' | 'diamond';

export interface CopyStamp {
  /** Stamp contour in viewBox units, rotation baked in. */
  path: string;
  x: number;
  y: number;
  angleDeg: number;
}

export interface CopyToPointsResult {
  stamps: CopyStamp[];
  countUsed: number;
  countRequested: number;
  /** True when the budget forced fewer stamps than requested. */
  clamped: boolean;
}

/** Local stamp contour centred on the origin, unit = stamp radius. */
function stampContour(kind: CopyStampKind): VectorPoint[][] {
  switch (kind) {
    case 'dot': {
      // Unit circle sampled as an octagon; smoothed to cubics on placement.
      const ring: VectorPoint[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ring.push({ x: Math.cos(a), y: Math.sin(a) });
      }
      return [ring];
    }
    case 'diamond':
      return [[{ x: 0, y: -1 }, { x: 0.7, y: 0 }, { x: 0, y: 1 }, { x: -0.7, y: 0 }]];
    case 'arrow':
      return [[{ x: 1, y: 0 }, { x: -0.6, y: -0.62 }, { x: -0.28, y: 0 }, { x: -0.6, y: 0.62 }]];
    case 'tick':
    default:
      return [[{ x: -0.16, y: -1 }, { x: 0.16, y: -1 }, { x: 0.16, y: 1 }, { x: -0.16, y: 1 }]];
  }
}

function placeStamp(kind: CopyStampKind, size: number, x: number, y: number, angleDeg: number): string {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const contours = stampContour(kind).map((ring) =>
    ring.map((p) => ({
      x: x + (p.x * cos - p.y * sin) * size,
      y: y + (p.x * sin + p.y * cos) * size,
    }))
  );
  const closed = true;
  const parts = contours.map((ring) =>
    kind === 'dot'
      ? pointsToCubicSvgPath(ring, closed)
      : `M ${ring.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ')} Z`
  );
  return parts.join(' ');
}

/**
 * Scatter a stamp shape along the base curve (tangent-aligned from the path
 * derivative) or on a viewBox grid. Seeded `mulberry32` jitter only — the
 * same seed always yields identical output. Stamp counts above what fits in
 * the pathValidation caps clamp down (`clamped` notes it).
 */
export function copyToPointsStamps(
  base: string,
  viewBox: string,
  opts: { stamp?: CopyStampKind; copyMode?: 'curve' | 'grid'; count?: number; spacing?: number; jitter?: number; seed?: number }
): CopyToPointsResult {
  const box = parseVectorViewBox(viewBox);
  const kind = opts.stamp ?? 'tick';
  const mode = opts.copyMode ?? 'curve';
  const countRequested = Math.min(
    COPY_TO_POINTS_MAX_COUNT,
    Math.max(2, Math.round(opts.count ?? 12))
  );
  const size = Math.min(box.width, box.height) * 0.045 * Math.min(4, Math.max(0.25, opts.spacing ?? 1));
  const jitterAmt = Math.min(1, Math.max(0, opts.jitter ?? 0.2));
  const rand = mulberry32(Math.round(opts.seed ?? 1) || 1);
  const probe = placeStamp(kind, size, 0, 0, 0);
  const perStampChars = probe.length + 1;
  const perStampNodes = kind === 'dot' ? 8 : 4;
  const countFit = Math.max(
    2,
    Math.min(
      Math.floor(MAX_VECTOR_NODES / perStampNodes),
      Math.floor((MAX_VECTOR_PATH_LENGTH - 10) / Math.max(1, perStampChars))
    )
  );
  const countUsed = Math.min(countRequested, countFit);
  const clamped = countUsed < countRequested;
  const stamps: CopyStamp[] = [];
  if (mode === 'grid') {
    const cols = Math.max(1, Math.ceil(Math.sqrt((countUsed * box.width) / Math.max(1, box.height))));
    const rows = Math.max(1, Math.ceil(countUsed / cols));
    for (let i = 0; i < countUsed; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = box.minX + ((col + 0.5) / cols) * box.width + (rand() * 2 - 1) * jitterAmt * size;
      const cy = box.minY + ((row + 0.5) / rows) * box.height + (rand() * 2 - 1) * jitterAmt * size;
      const angleDeg = (rand() * 2 - 1) * jitterAmt * 30;
      stamps.push({ path: placeStamp(kind, size, cx, cy, angleDeg), x: cx, y: cy, angleDeg });
    }
    return { stamps, countUsed, countRequested, clamped };
  }
  const geom = createVectorGeometry(base);
  const children = geom.children as paper.Path[];
  const lengths = children.map((path) => (Number.isFinite(path.length) ? Math.max(0, path.length) : 0));
  const total = lengths.reduce((sum, len) => sum + len, 0);
  if (total <= 1e-9) {
    const origin = children[0]?.segments?.[0]?.point;
    const cx = origin?.x ?? box.minX + box.width / 2;
    const cy = origin?.y ?? box.minY + box.height / 2;
    for (let i = 0; i < countUsed; i++) {
      const angleDeg = (rand() * 2 - 1) * jitterAmt * 30;
      stamps.push({ path: placeStamp(kind, size, cx, cy, angleDeg), x: cx, y: cy, angleDeg });
    }
    return { stamps, countUsed, countRequested, clamped };
  }
  let childIdx = 0;
  let childStart = 0;
  for (let i = 0; i < countUsed; i++) {
    const u = countUsed === 1 ? 0.5 : i / (countUsed - 1);
    const dist = u * total;
    while (childIdx < children.length - 1 && dist >= childStart + lengths[childIdx]) {
      childStart += lengths[childIdx];
      childIdx++;
    }
    const child = children[childIdx];
    const local = Math.min(lengths[childIdx], Math.max(0, dist - childStart));
    const pt = child.getPointAt(local);
    const tangent = child.getTangentAt(local);
    if (!pt) continue;
    const angleDeg = tangent ? (Math.atan2(tangent.y, tangent.x) * 180) / Math.PI : 0;
    const nx = tangent ? -tangent.y : 0;
    const ny = tangent ? tangent.x : 1;
    const nl = Math.hypot(nx, ny) || 1;
    const wobble = (rand() * 2 - 1) * jitterAmt * size * 1.5;
    const cx = pt.x + (nx / nl) * wobble + (rand() * 2 - 1) * jitterAmt * size * 0.5;
    const cy = pt.y + (ny / nl) * wobble + (rand() * 2 - 1) * jitterAmt * size * 0.5;
    const rot = angleDeg + (rand() * 2 - 1) * jitterAmt * 30;
    stamps.push({ path: placeStamp(kind, size, cx, cy, rot), x: cx, y: cy, angleDeg: rot });
  }
  return { stamps, countUsed, countRequested, clamped };
}

/** Single compound path for the modifier stack (fill comes from the layer). */
export function copyToPointsPath(
  base: string,
  viewBox: string,
  mod: VectorModifier
): string {
  const { stamps } = copyToPointsStamps(base, viewBox, {
    stamp: (mod.stamp ?? 'tick') as CopyStampKind,
    copyMode: mod.copyMode ?? 'curve',
    count: mod.count ?? 12,
    spacing: mod.spacing ?? 1,
    jitter: mod.jitter ?? 0.2,
    seed: mod.seed ?? 1,
  });
  return compoundVectorPaths(stamps.map((s) => s.path));
}

/* ------------------------- envelopeWarp ------------------------- */

/**
 * Phase 6 (C1b): warp resampled path points through a deterministic envelope.
 * `arc` bows the span upward, `flag` ripples with amplitude growing toward
 * the fly end, `wave` ripples evenly, `perspectiveQuad` pinches the top edge
 * into a trapezoid. Pure math on resampled points — no randomness, so the
 * same inputs always yield the same output. Over-budget output halves its
 * sample count until it fits the pathValidation caps (else returns base).
 */
export const ENVELOPE_WARP_MAX_SAMPLES = 128;

export type EnvelopeWarpMode = 'arc' | 'flag' | 'wave' | 'perspectiveQuad';

export interface EnvelopeWarpOptions {
  warpMode?: EnvelopeWarpMode;
  warpAmplitude?: number;
  warpPeriods?: number;
}

function warpPoint(
  x: number,
  y: number,
  box: { minX: number; minY: number; width: number; height: number },
  mode: EnvelopeWarpMode,
  amp: number,
  periods: number
): VectorPoint {
  const u = (x - box.minX) / box.width;
  const v = (y - box.minY) / box.height;
  switch (mode) {
    case 'arc':
      return { x, y: y - Math.sin(Math.PI * u) * amp * box.height * 0.5 };
    case 'flag': {
      const grow = 0.25 + 0.75 * u;
      return { x, y: y + Math.sin(u * periods * 2 * Math.PI) * amp * box.height * 0.5 * grow };
    }
    case 'wave':
      return { x, y: y + Math.sin(u * periods * 2 * Math.PI) * amp * box.height * 0.35 };
    case 'perspectiveQuad': {
      const cx = box.minX + box.width / 2;
      const sx = 1 - amp * 0.5 * (1 - v) + amp * 0.15 * v;
      return { x: cx + (x - cx) * sx, y };
    }
  }
}

export function envelopeWarpPath(
  base: string,
  viewBox: string,
  opts: EnvelopeWarpOptions = {}
): string {
  if (!base.trim()) return base;
  const mode = opts.warpMode ?? 'arc';
  const amp = Math.min(1, Math.max(0, opts.warpAmplitude ?? 0.3));
  const periods = Math.min(8, Math.max(1, Math.round(opts.warpPeriods ?? 2)));
  if (amp <= 0) return base;
  try {
    const box = parseVectorViewBox(viewBox);
    if (!(box.width > 0) || !(box.height > 0)) return base;
    const geom = createVectorGeometry(base);
    const children = geom.children as paper.Path[];
    const build = (budget: number): string => {
      const parts: string[] = [];
      for (const child of children) {
        const len = Number.isFinite(child.length) ? Math.max(0, child.length) : 0;
        if (len <= 1e-9) {
          const seg = child.segments?.[0]?.point;
          const origin = seg ? { x: seg.x, y: seg.y } : { x: box.minX, y: box.minY };
          parts.push(pointsToCubicSvgPath([warpPoint(origin.x, origin.y, box, mode, amp, periods)], child.closed));
          continue;
        }
        const n = Math.max(16, Math.min(budget, Math.round(len / 2)));
        const pts: VectorPoint[] = [];
        for (let i = 0; i < n; i++) {
          const dist = child.closed ? (i / n) * len : (i / Math.max(1, n - 1)) * len;
          const pt = child.getPointAt(Math.min(len, Math.max(0, dist)));
          if (!pt) continue;
          pts.push(warpPoint(pt.x, pt.y, box, mode, amp, periods));
        }
        if (pts.length >= 1) parts.push(pointsToCubicSvgPath(pts, child.closed));
      }
      return compoundVectorPaths(parts);
    };
    let budget = ENVELOPE_WARP_MAX_SAMPLES;
    let out = build(budget);
    while (budget > 16) {
      const segments = (out.match(/[Cc]/g) ?? []).length + budget;
      if (out.length <= MAX_VECTOR_PATH_LENGTH && segments <= MAX_VECTOR_NODES) return out;
      budget = Math.floor(budget / 2);
      out = build(budget);
    }
    const segments = (out.match(/[Cc]/g) ?? []).length + budget;
    return out.length <= MAX_VECTOR_PATH_LENGTH && segments <= MAX_VECTOR_NODES ? out : base;
  } catch {
    return base;
  }
}

function applyOne(base: string, mod: VectorModifier, viewBox: string, boilSeed: number): string {
  try {
    switch (mod.kind) {
      case 'liveBoolean': {
        if (!mod.operandPathData?.trim()) return base;
        const operand = placeOperand(mod.operandPathData, mod, viewBox);
        return booleanVectorPaths(base, operand, mod.operation ?? 'union');
      }
      case 'mirror': {
        if ((mod.axis ?? 'x') === 'radial') {
          return compoundVectorPaths([base, rotateVectorPath(base, viewBox, 180)]);
        }
        return flipVectorPath(base, viewBox, (mod.axis ?? 'x') === 'y' ? 'vertical' : 'horizontal');
      }
      case 'roundCorners':
        return roundVectorCorners(base, Math.max(0, mod.radius ?? 0));
      case 'offsetPath':
        return offsetVectorPath(base, mod.distance ?? 0);
      case 'sketchBoil': {
        const box = parseVectorViewBox(viewBox);
        const roughness = Math.min(1, Math.max(0, (mod.amount ?? 0) / 10));
        if (roughness <= 0.001) return base;
        return roughenVectorPath(base, roughness, (Math.round(mod.seed ?? 1) || 1) + boilSeed * 7919, box.width);
      }
      case 'liveBlend': {
        const { ghosts } = liveBlendGhosts(
          base,
          mod.targetPathData?.trim() ? mod.targetPathData : undefined,
          mod.steps ?? 12,
          viewBox
        );
        if (ghosts.length === 0) return base;
        return compoundVectorPaths(ghosts);
      }
      case 'copyToPoints':
        return copyToPointsPath(base, viewBox, mod);
      case 'envelopeWarp':
        return envelopeWarpPath(base, viewBox, {
          warpMode: mod.warpMode ?? 'arc',
          warpAmplitude: mod.warpAmplitude ?? 0.3,
          warpPeriods: mod.warpPeriods ?? 2,
        });
      default:
        return base;
    }
  } catch {
    return base;
  }
}

/**
 * Apply the layer's enabled modifier stack to `base` (non-destructive).
 * Time only matters for `sketchBoil`, which steps deterministically at
 * `boilFps`; every other modifier is time-invariant and shares one cache entry.
 */
export function applyVectorModifiers(
  base: string,
  layer: Pick<StageLayer, 'vectorModifiers'>,
  viewBox: string,
  timeSec = 0
): string {
  if (!base.trim()) return base;
  const mods = activeModifiers(layer);
  if (mods.length === 0) return base;
  const key = vectorModifierCacheKey(base, layer, viewBox, timeSec);
  const cached = modifierCache.get(key);
  if (cached !== undefined) return cached;
  const step = quantizedBoilStep(layer, timeSec);
  let out = base;
  for (const mod of mods) out = applyOne(out, mod, viewBox, step);
  if (modifierCache.size >= MODIFIER_CACHE_BUDGET) {
    const oldest = modifierCache.keys().next().value;
    if (oldest !== undefined) modifierCache.delete(oldest);
  }
  modifierCache.set(key, out);
  return out;
}
