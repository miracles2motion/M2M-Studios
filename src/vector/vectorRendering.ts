import svgpath from 'svgpath';
import type { StageLayer, VectorPaint } from '../types/motionDoc';
import { compoundVectorPaths, createVectorGeometry, parseVectorViewBox, pointsToCubicSvgPath } from './pathEditing';
import type { VectorPoint } from './pathEditing';
import { MAX_VECTOR_NODES, MAX_VECTOR_PATH_LENGTH } from './pathValidation';
import { cssToOklab, mixOklab, oklabToCss, srgbToHex } from './oklab';
import { expandStrokeProfilePath } from './strokeProfileExpand';
import {
  evaluateMeshGradient,
  getMeshGradientTile,
  meshGradientCacheKey,
  meshGradientWorkingNodes,
} from './meshGradientEval';
import { applyBrushToPixels, brushBoilStep } from './vectorBrushPass';
import { getCompositor25dPool } from '../stage/compositor25d/Compositor25dPool';
import type { MeshGradientSpec } from '../types/motionDoc';
import { applyVectorModifiers, liveBlendGhostFills, liveBlendGhosts, liveBlendTargetColor } from './vectorModifiers';
import {
  applyNodeKeys,
  maskRevealRect,
  resolveAnimatedStops,
  resolveDashOffset,
  resolveNodeKeys,
} from './motionChannels';
import {
  resolveVectorColor,
  vectorGradientPoints,
  vectorGradientStops,
  vectorPath,
  vectorRenderPath,
} from './vectorScene';

/* v0.16.0: shared mesh-gradient tile canvases. The pooled WebGL2
   compositor renders the tile when a context is live; otherwise the CPU
   evaluator rasterizes the identical math. Null = no canvas available
   (headless) — callers fall back to the gradient's mid colour. */
const meshTileCanvasCache = new Map<string, HTMLCanvasElement>();

function meshGradientTileCanvas(spec: MeshGradientSpec): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = meshGradientCacheKey(spec, 256);
  const hit = meshTileCanvasCache.get(key);
  if (hit) return hit;
  try {
    const { grid, tile } = getMeshGradientTile(spec, 256);
    const canvas = document.createElement('canvas');
    let glOk = false;
    try {
      glOk = getCompositor25dPool().tryDrawMeshGradient(grid, spec.interpolation, 256, canvas);
    } catch {
      glOk = false;
    }
    if (!glOk) {
      const tctx = canvas.getContext('2d');
      if (!tctx) return null;
      canvas.width = tile.width;
      canvas.height = tile.height;
      const img = tctx.createImageData(tile.width, tile.height);
      img.data.set(tile.data);
      tctx.putImageData(img, 0, 0);
    }
    meshTileCanvasCache.set(key, canvas);
    if (meshTileCanvasCache.size > 6) {
      const oldest = meshTileCanvasCache.keys().next().value;
      if (oldest) meshTileCanvasCache.delete(oldest);
    }
    return canvas;
  } catch {
    return null;
  }
}

function meshGradientTileDataUrl(spec: MeshGradientSpec): string | null {
  const canvas = meshGradientTileCanvas(spec);
  if (!canvas) return null;
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/** Flat fallback colour (gradient centre) when no tile raster is available. */
function meshGradientMidColor(spec: MeshGradientSpec): string {
  const grid = meshGradientWorkingNodes(spec);
  const c = evaluateMeshGradient(grid, spec.interpolation, 0.5, 0.5);
  return srgbToHex({ r: c.r, g: c.g, b: c.b });
}

export const escapeSvg = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!
  );

/* ------------------------------------------------------------------ */
/* Phase 6 (C1b): conic gradients — shared sampled-segment rendering.   */
/* SVG has no native conic gradient, so both Stage SVG and canvas/MP4   */
/* export render the SAME wedge segments (pie slices from the gradient  */
/* center, colored by angular stop sampling). Strokes with a conic      */
/* paint use the deterministic first-stop fallback in both renderers.   */
/* ------------------------------------------------------------------ */

export const CONIC_SEGMENTS = 24;

export interface ConicSegment {
  /** Wedge path in viewBox units (`M cx cy L … L … Z`). */
  path: string;
  color: string;
  opacity: number;
}

/** Deterministic conic stop color: first sorted stop (stroke fallback). */
export function conicFallbackColor(paint: VectorPaint): string {
  const stops = vectorGradientStops(paint);
  return stops.length > 0 ? stops[0].color : paint.color;
}

/**
 * Sample a conic sweep (`angleDeg` = start angle, degrees clockwise from
 * +x in viewBox space) into solid wedge segments. Center defaults to the
 * paint's startX/startY (0.5 = viewBox center); radius covers the corners.
 */
export function conicGradientSegments(
  paint: VectorPaint,
  viewBox: string,
  segments = CONIC_SEGMENTS
): ConicSegment[] {
  const box = parseVectorViewBox(viewBox);
  const n = Math.min(72, Math.max(8, Math.round(segments)));
  const cx = box.minX + (paint.startX ?? 0.5) * box.width;
  const cy = box.minY + (paint.startY ?? 0.5) * box.height;
  const corners = [
    [box.minX, box.minY],
    [box.minX + box.width, box.minY],
    [box.minX, box.minY + box.height],
    [box.minX + box.width, box.minY + box.height],
  ];
  const radius = Math.max(0.001, ...corners.map(([x, y]) => Math.hypot(x - cx, y - cy)));
  const stops = vectorGradientStops(paint);
  const sorted = [...stops].sort((a, b) => a.offset - b.offset);
  const at = (f: number): { color: string; opacity: number } => {
    const u = ((f % 1) + 1) % 1;
    if (sorted.length === 0) return { color: paint.color, opacity: 1 };
    if (sorted.length === 1 || u <= sorted[0].offset) return sorted[0];
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (u <= b.offset) {
        const span = b.offset - a.offset;
        const t = span <= 1e-9 ? 0 : (u - a.offset) / span;
        return {
          color: oklabToCss(mixOklab(cssToOklab(a.color), cssToOklab(b.color), t)),
          opacity: a.opacity + (b.opacity - a.opacity) * t,
        };
      }
    }
    return sorted[sorted.length - 1];
  };
  const start = ((paint.angleDeg ?? 0) * Math.PI) / 180;
  const segs: ConicSegment[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = start + (i / n) * Math.PI * 2;
    const a1 = start + ((i + 1) / n) * Math.PI * 2;
    const mid = at((i + 0.5) / n);
    segs.push({
      path: `M ${cx.toFixed(2)} ${cy.toFixed(2)} L ${(cx + Math.cos(a0) * radius).toFixed(2)} ${(cy + Math.sin(a0) * radius).toFixed(2)} L ${(cx + Math.cos(a1) * radius).toFixed(2)} ${(cy + Math.sin(a1) * radius).toFixed(2)} Z`,
      color: mid.color,
      opacity: mid.opacity,
    });
  }
  return segs;
}

/* ------------------------------------------------------------------ */
/* Phase 6 (C1b): tapered strokes — shared stroke-to-fill geometry.      */
/* A tapered stroke renders as a filled outline (stroke-to-path) built   */
/* from the centerline with a width profile, so Stage SVG and canvas/   */
/* MP4 export agree by construction. `none` keeps the legacy constant-  */
/* width stroke; callers fall back to the plain stroke when this returns */
/* '' (degenerate input or over-budget output).                          */
/* ------------------------------------------------------------------ */

export type StrokeTaperMode = 'none' | 'taperBoth' | 'taperEnd' | 'calligraphy';

export const TAPER_MAX_SAMPLES = 96;

/** Width scale at arc position `u` in [0,1] (`angleRad` = tangent angle, calligraphy only). */
export function taperWidthAt(taper: StrokeTaperMode, u: number, angleRad = 0): number {
  const c = Math.min(1, Math.max(0, u));
  switch (taper) {
    case 'taperBoth':
      // Narrow at both ends (6% floor keeps the outline valid), full amidships.
      return 0.06 + 0.94 * Math.pow(Math.sin(Math.PI * c), 0.8);
    case 'taperEnd': {
      // Full at the start, smoothstep down to a 6% point at the end.
      const s = c * c * (3 - 2 * c);
      return 1 - 0.94 * s;
    }
    case 'calligraphy':
      // Flat-nib feel: full width across one diagonal, 30% along the other.
      return 0.3 + 0.7 * Math.abs(Math.sin(angleRad - Math.PI / 4));
    case 'none':
    default:
      return 1;
  }
}

/**
 * Build a filled outline for a tapered stroke. Returns '' when there is
 * nothing to taper (taper `none`, zero width, empty input) or the outline
 * cannot fit the pathValidation caps — callers then keep the plain stroke.
 */
function vectorDataHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

// v0.16.04 (W2.1): tapered outlines are static geometry — memoize by
// content hash instead of rebuilding per frame during playback.
const taperedOutlineCache = new Map<string, string>();
const TAPERED_OUTLINE_CACHE_MAX = 32;

export function taperedStrokeOutlineCacheSize(): number {
  return taperedOutlineCache.size;
}

export function taperedStrokeOutline(
  data: string,
  width: number,
  taper: StrokeTaperMode
): string {
  if (taper === 'none' || !(width > 0) || !data.trim()) return '';
  const key = `${vectorDataHash(data)}|${width}|${taper}`;
  const hit = taperedOutlineCache.get(key);
  if (hit !== undefined) return hit;
  const result = taperedStrokeOutlineUncached(data, width, taper);
  taperedOutlineCache.set(key, result);
  if (taperedOutlineCache.size > TAPERED_OUTLINE_CACHE_MAX) {
    const oldest = taperedOutlineCache.keys().next().value;
    if (oldest) taperedOutlineCache.delete(oldest);
  }
  return result;
}

function taperedStrokeOutlineUncached(
  data: string,
  width: number,
  taper: StrokeTaperMode
): string {
  if (taper === 'none' || !(width > 0) || !data.trim()) return '';
  try {
    const geom = createVectorGeometry(data);
    const children = geom.children as paper.Path[];
    const build = (budget: number): string => {
      const parts: string[] = [];
      for (const child of children) {
        const len = Number.isFinite(child.length) ? Math.max(0, child.length) : 0;
        if (len <= 1e-9 || !child.segments || child.segments.length === 0) continue;
        const n = Math.max(16, Math.min(budget, Math.round(len / 2)));
        const left: VectorPoint[] = [];
        const right: VectorPoint[] = [];
        for (let i = 0; i < n; i++) {
          const u = child.closed ? i / n : i / Math.max(1, n - 1);
          const dist = Math.min(len, Math.max(0, u * len));
          const pt = child.getPointAt(dist);
          const tangent = child.getTangentAt(dist);
          if (!pt) continue;
          const angle = tangent ? Math.atan2(tangent.y, tangent.x) : 0;
          const w = Math.max(0.01, width * taperWidthAt(taper, u, angle));
          const tx = tangent?.x ?? 1;
          const ty = tangent?.y ?? 0;
          const tl = Math.hypot(tx, ty) || 1;
          const nx = -ty / tl;
          const ny = tx / tl;
          left.push({ x: pt.x + (nx * w) / 2, y: pt.y + (ny * w) / 2 });
          right.push({ x: pt.x - (nx * w) / 2, y: pt.y - (ny * w) / 2 });
        }
        if (left.length >= 2) parts.push(pointsToCubicSvgPath([...left, ...right.reverse()], true));
      }
      return compoundVectorPaths(parts);
    };
    let budget = TAPER_MAX_SAMPLES;
    let out = build(budget);
    while (budget > 16) {
      if (!out) return '';
      const segments = (out.match(/[Cc]/g) ?? []).length + budget;
      if (out.length <= MAX_VECTOR_PATH_LENGTH && segments <= MAX_VECTOR_NODES) return out;
      budget = Math.floor(budget / 2);
      out = build(budget);
    }
    if (!out) return '';
    const segments = (out.match(/[Cc]/g) ?? []).length + budget;
    return out.length <= MAX_VECTOR_PATH_LENGTH && segments <= MAX_VECTOR_NODES ? out : '';
  } catch {
    return '';
  }
}

/**
 * Phase 6 (C1a): per-ghost geometry + OKLab fills for an enabled `liveBlend`
 * modifier. Runs the other modifiers first, then replays the SAME shared
 * `liveBlendGhosts` geometry for Stage SVG and canvas/MP4 export, so both
 * render identical ghost ribbons. Null when no `liveBlend` is enabled —
 * single-path rendering then behaves exactly as before.
 */
export function vectorBlendOverlay(
  layer: StageLayer,
  fallbackColor = '#FFFFFF',
  timeSec = 0
): { paths: string[]; fills: string[] } | null {
  const blend = (layer.vectorModifiers ?? []).find(
    (mod) => mod.kind === 'liveBlend' && mod.enabled !== false
  );
  if (!blend || blend.kind !== 'liveBlend') return null;
  const others = (layer.vectorModifiers ?? []).filter((mod) => mod !== blend);
  const basePrime = applyVectorModifiers(
    vectorPath(layer),
    { vectorModifiers: others },
    layer.vectorViewBox,
    timeSec
  );
  if (!basePrime.trim()) return null;
  const { ghosts } = liveBlendGhosts(
    basePrime,
    blend.targetPathData?.trim() ? blend.targetPathData : undefined,
    blend.steps ?? 12,
    layer.vectorViewBox
  );
  if (ghosts.length === 0) return null;
  const fills = liveBlendGhostFills(
    resolveVectorColor(layer.vectorFill.color, fallbackColor),
    liveBlendTargetColor(blend.targetFill) ? resolveVectorColor(liveBlendTargetColor(blend.targetFill)!, fallbackColor) : undefined,
    ghosts.length
  );
  return { paths: ghosts, fills };
}
const lengthCache = new Map<string, number>();

export function vectorPathLength(data: string): number {
  const cached = lengthCache.get(data);
  if (cached !== undefined) return cached;
  let length = 0;
  try {
    length = (createVectorGeometry(data).children as paper.Path[]).reduce(
      (sum, path) => sum + path.length,
      0
    );
  } catch {
    /* Invalid live drafts are not rendered. */
  }
  if (lengthCache.size >= 256) lengthCache.delete(lengthCache.keys().next().value!);
  lengthCache.set(data, length);
  return length;
}

export function vectorDash(
  layer: StageLayer,
  progress: number
): { array: number[]; offset: number } {
  const length = vectorPathLength(vectorPath(layer));
  const start = layer.vectorTrimStart;
  // v0.12.12 Part 2.6: when trim channels are keyframed, the evaluated
  // start/end ARE the trim animation — do not also gate them by beat progress
  // (the double-gate hid the stroke at Intro/Settled stops). The classic
  // draw-on (progress fraction of [start,end]) remains for un-keyframed trims.
  const trimKeyframed = (layer.motionKeyframes ?? []).some(
    (kf) => kf.channel === 'vectorTrimStart' || kf.channel === 'vectorTrimEnd'
  );
  const drive = layer.vectorTrimAnimated && !trimKeyframed ? Math.max(0, Math.min(1, progress)) : 1;
  const end = start + (Math.max(start, layer.vectorTrimEnd) - start) * drive;
  const explicit = layer.vectorDashArray.trim() ? layer.vectorDashArray.split(/[ ,]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0) : [];
  const trim = start > 0 || end < 1 || layer.vectorTrimAnimated;
  const visible = Math.max(0, (end - start) * length);
  let array = explicit;
  if (trim && (!explicit.length || !explicit.some((n) => n > 0))) array = [Math.max(0.00001, visible), Math.max(0.00001, length - visible)];
  else if (trim && visible < length - 1e-8 && length > 0) {
    if (visible <= 1e-8) array = [0.00001, Math.max(0.00001, length)];
    else {
      const pattern = explicit.length % 2 ? [...explicit, ...explicit] : explicit;
      const period = pattern.reduce((sum, value) => sum + value, 0);
      const repeats = Math.max(1, Math.floor(62 / pattern.length));
      const scale = Math.max(1, visible / (period * repeats));
      const out: number[] = [];
      let covered = 0;
      while (covered < visible - 1e-8 && out.length < 62) {
        const value = pattern[out.length % pattern.length] * scale;
        const part = Math.min(value, visible - covered);
        out.push(part); covered += part;
      }
      const gap = Math.max(0.00001, length - visible);
      if (out.length % 2) out.push(gap); else out[out.length - 1] += gap;
      array = out;
    }
  }
  return {
    array,
    // The trim offset moves the start; authored dash offset still marches within it.
    offset: -start * length + resolveDashOffset(layer, progress),
  };
}

export function vectorSvgMarkup(
  layer: StageLayer,
  progress = 1,
  id = 'vector',
  fallbackColor = '#FFFFFF',
  timeSec = 0
): string {
  const overlay = vectorBlendOverlay(layer, fallbackColor, timeSec);
  // Phase B (R3.5): per-node keys displace individual path nodes before any
  // modifier or paint runs, so the rest of the pipeline is unchanged.
  const basePath = overlay ? overlay.paths.join(' ') : vectorRenderPath(layer, timeSec);
  const path = applyNodeKeys(basePath, resolveNodeKeys(layer, progress));
  if (!path) return '';
  const b = parseVectorViewBox(layer.vectorViewBox);
  const gradient = (paint: VectorPaint, name: string, forcedColor?: string) => {
    /* v0.16.0: mesh gradients rasterize to a pattern tile (WebGL2 fast path
       or the deterministic CPU evaluator — same math either way). */
    if (paint.kind === 'meshGradient' && paint.meshGradient) {
      const href = meshGradientTileDataUrl(paint.meshGradient);
      if (!href) return '';
      // v0.16.04 (W3): pattern content coordinates are tile-local — the
      // <image> sits at the tile origin (0,0); pattern x/y already place
      // the tile at the viewBox bbox origin (offsetting the image again
      // double-applied minX/minY for non-zero viewBox origins).
      return `<pattern id="${id}-${name}" patternUnits="userSpaceOnUse" x="${b.minX}" y="${b.minY}" width="${b.width}" height="${b.height}"><image href="${href}" x="0" y="0" width="${b.width}" height="${b.height}" preserveAspectRatio="none"/></pattern>`;
    }
    if (!paint.kind.endsWith('Gradient') || paint.kind === 'conicGradient') return '';
    const p = vectorGradientPoints(paint, layer.vectorViewBox);
    // Phase B (R3.5): stops can sweep and fade across the beat.
    const stops = resolveAnimatedStops(paint, progress)
      .map(
        (stop) =>
          `<stop offset="${stop.offset}" stop-color="${escapeSvg(forcedColor ?? resolveVectorColor(stop.color, fallbackColor))}" stop-opacity="${stop.opacity}"/>`
      )
      .join('');
    return paint.kind === 'radialGradient'
      ? `<radialGradient id="${id}-${name}" gradientUnits="userSpaceOnUse" cx="${p.x1}" cy="${p.y1}" r="${p.radius}">${stops}</radialGradient>`
      : `<linearGradient id="${id}-${name}" gradientUnits="userSpaceOnUse" x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}">${stops}</linearGradient>`;
  };
  const paintValue = (paint: VectorPaint, name: string, forcedColor?: string) =>
    paint.kind === 'none' || paint.color === 'none'
      ? 'none'
      : paint.kind === 'meshGradient'
        ? paint.meshGradient && meshGradientTileDataUrl(paint.meshGradient)
          ? `url(#${id}-${name})`
          : escapeSvg(paint.meshGradient ? meshGradientMidColor(paint.meshGradient) : resolveVectorColor(paint.color, fallbackColor))
        : paint.kind === 'conicGradient'
          ? escapeSvg(forcedColor ?? resolveVectorColor(conicFallbackColor(paint), fallbackColor))
          : paint.kind.endsWith('Gradient')
            ? `url(#${id}-${name})`
            : escapeSvg(forcedColor ?? resolveVectorColor(paint.color, fallbackColor));
  const masked = Boolean(layer.vectorClipPathData && layer.vectorMaskMode !== 'none');
  const maskColor =
    layer.vectorMaskMode === 'luminance'
      ? undefined
      : layer.vectorMaskMode === 'inverted'
        ? '#000000'
        : '#FFFFFF';
  const padding = Math.max(b.width, b.height) * 8;
  const region = `x="${b.minX - padding}" y="${b.minY - padding}" width="${b.width + padding * 2}" height="${b.height + padding * 2}"`;
  // Phase B (R3.5): a mask reveal uncovers the clip path with a moving edge
  // instead of showing it whole. The reveal rect is intersected with the mask
  // by wrapping the mask content in a clipPath, so both mask modes keep working.
  const revealRect = maskRevealRect(layer, progress);
  const revealClip = revealRect
    ? `<clipPath id="${id}-reveal" clipPathUnits="userSpaceOnUse"><rect x="${revealRect.x}" y="${revealRect.y}" width="${Math.max(0, revealRect.width)}" height="${Math.max(0, revealRect.height)}"/></clipPath>`
    : '';
  const revealAttr = revealRect ? ` clip-path="url(#${id}-reveal)"` : '';
  const mask = !masked
    ? ''
    : layer.vectorMaskMode === 'clip'
      ? `${revealClip}<clipPath id="${id}-clip" clipPathUnits="userSpaceOnUse"${revealAttr}><path d="${escapeSvg(layer.vectorClipPathData)}" clip-rule="${layer.vectorFillRule}"/></clipPath>`
      : `${revealClip}<mask id="${id}-mask" maskUnits="userSpaceOnUse" ${region} style="mask-type:${layer.vectorMaskMode === 'alpha' ? 'alpha' : 'luminance'}">${layer.vectorMaskMode === 'inverted' ? `<rect ${region} fill="white"/>` : ''}<g${revealAttr}><path d="${escapeSvg(layer.vectorClipPathData)}" fill="${paintValue(layer.vectorMaskPaint, 'mask-paint', maskColor)}" fill-rule="${layer.vectorFillRule}" opacity="${layer.vectorMaskOpacity * layer.vectorMaskPaint.opacity}"/></g></mask>`;
  const dash = vectorDash(layer, progress);
  const nonScalingStroke = (layer.vectorNonScalingStroke ?? (Math.abs((layer.heightScale ?? 1) - 1) > 1e-4)) ? ' vector-effect="non-scaling-stroke"' : '';
  /* Bug 3 (vectorNonScalingStroke): the vector-effect cancels the SVG viewBox
     CTM, but the CSS layer transform re-applies the authored layer scale on
     Stage — pre-dividing the emitted stroke-width keeps the final rendered
     width at the authored vectorStrokeWidth (constant, never the scaled
     stroke), mirroring paintVectorCanvas's layerScale division. */
  const strokeW = nonScalingStroke
    ? Math.round((layer.vectorStrokeWidth / Math.max(0.01, layer.scale ?? 1)) * 10000) / 10000
    : layer.vectorStrokeWidth;
  /* Phase 6 (C1b): tapered strokes render the stroke as a filled outline
     (shared `taperedStrokeOutline` geometry). Empty outline = fall back to
     the legacy constant-width stroke, so degenerate input never breaks. */
  const strokeTaper = (layer.vectorStroke.strokeTaper ?? 'none') as StrokeTaperMode;
  const strokeVisible =
    layer.vectorStroke.kind !== 'none' &&
    layer.vectorStroke.color !== 'none' &&
    layer.vectorStrokeWidth > 0;
  const taperOutline =
    strokeTaper !== 'none' && strokeVisible ? taperedStrokeOutline(path, layer.vectorStrokeWidth, strokeTaper) : '';
  /* v0.16.0: a non-uniform vectorStrokeProfile wins over legacy strokeTaper.
     The ribbon bakes trim into the outline, so dash no longer applies
     (same rule as legacy tapered outlines). Empty ribbon -> legacy taper. */
  const strokeProfile =
    layer.vectorStrokeProfile && layer.vectorStrokeProfile.kind !== 'uniform' ? layer.vectorStrokeProfile : null;
  const effectiveOutline =
    (strokeProfile && strokeVisible
      ? expandStrokeProfilePath(path, layer.vectorStrokeWidth, strokeProfile, layer.vectorTrimStart, layer.vectorTrimEnd)
      : '') || taperOutline;
  /* Phase 6 (C1b): appearance stacks + live paint effects. `vectorFills[]` /
     `vectorStrokes[]` render bottom-to-top (index 0 first) with per-entry
     opacity; absent/empty arrays keep the legacy single-paint path exactly.
     liveBlend ghosts take precedence and bypass stacks (each ghost already
     carries its own OKLab fill). Taper in stacked mode applies per stroke
     entry; in legacy mode it uses `vectorStroke.strokeTaper`. */
  const fillEntries = layer.vectorFills?.length ? layer.vectorFills : null;
  const strokeEntries = layer.vectorStrokes?.length ? layer.vectorStrokes : null;
  const stacked = (fillEntries !== null || strokeEntries !== null) && !overlay;
  const fills = fillEntries ?? [layer.vectorFill];
  const strokes = strokeEntries ?? [layer.vectorStroke];
  const fillDefName = (idx: number): string => (fillEntries ? `fill-${idx}` : 'fill');
  const strokeDefName = (idx: number): string => (strokeEntries ? `stroke-${idx}` : 'stroke');
  const glowFx = layer.vectorOuterGlow;
  const innerFx = layer.vectorInnerShadow;
  const fxDef =
    !glowFx && !innerFx
      ? ''
      : `<filter id="${id}-fx" x="-40%" y="-40%" width="180%" height="180%">${
          innerFx
            ? `<feComponentTransfer in="SourceAlpha" result="c1b-inv"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer><feGaussianBlur in="c1b-inv" stdDeviation="${(innerFx.blur / 2).toFixed(2)}" result="c1b-bl"/><feOffset in="c1b-bl" dx="${innerFx.offsetX}" dy="${innerFx.offsetY}" result="c1b-off"/><feComposite in="c1b-off" in2="SourceAlpha" operator="in" result="c1b-clip"/><feFlood flood-color="${escapeSvg(resolveVectorColor(innerFx.color, fallbackColor))}" flood-opacity="${innerFx.opacity}" result="c1b-col"/><feComposite in="c1b-col" in2="c1b-clip" operator="in" result="c1b-sh"/><feMerge result="c1b-inner"><feMergeNode in="SourceGraphic"/><feMergeNode in="c1b-sh"/></feMerge>`
            : ''
        }${
          glowFx
            ? `<feDropShadow in="${innerFx ? 'c1b-inner' : 'SourceGraphic'}" dx="0" dy="0" stdDeviation="${(glowFx.blur / 2).toFixed(2)}" flood-color="${escapeSvg(resolveVectorColor(glowFx.color, fallbackColor))}" flood-opacity="${glowFx.opacity}"/>`
            : ''
        }</filter>`;
  const fxAttr = fxDef ? ` filter="url(#${id}-fx)"` : '';
  const taperDrawn = effectiveOutline !== '' && !stacked;
  /* Phase 6 (C1b): conic fills render as shared sampled wedges (no native
     SVG conic). liveBlend ghosts force solid fills and bypass conic. */
  const fillConicSegs =
    layer.vectorFill.kind === 'conicGradient' && !overlay
      ? conicGradientSegments(layer.vectorFill, layer.vectorViewBox)
      : null;
  const copies = Array.from({ length: layer.vectorRepeaterCopies }, (_, i) => {
    const tr = `translate(${b.minX + b.width / 2} ${b.minY + b.height / 2}) rotate(${layer.vectorRepeaterRotation * i}) scale(${Math.pow(layer.vectorRepeaterScale, i)}) translate(${-b.minX - b.width / 2} ${-b.minY - b.height / 2})`;
    const opacity =
      1 +
      (layer.vectorRepeaterOpacityEnd - 1) *
        (layer.vectorRepeaterCopies > 1 ? i / (layer.vectorRepeaterCopies - 1) : 0);
    const effect = masked
      ? layer.vectorMaskMode === 'clip'
        ? ` clip-path="url(#${id}-clip)"`
        : ` mask="url(#${id}-mask)"`
      : '';
    const ghostFor = (ghost: string, ghostFill?: string) => {
      const strokeAttrs = taperDrawn
        ? ' stroke="none"'
        : ` stroke="${paintValue(layer.vectorStroke, 'stroke')}" stroke-opacity="${layer.vectorStroke.opacity * opacity}" stroke-width="${strokeW}" stroke-linecap="${layer.vectorStrokeLinecap}" stroke-linejoin="${layer.vectorStrokeLinejoin}" stroke-miterlimit="${layer.vectorMiterLimit}"${dash.array.length ? ` stroke-dasharray="${dash.array.join(' ')}"` : ''} stroke-dashoffset="${dash.offset}"`;
      return `<path d="${escapeSvg(ghost)}"${effect}${nonScalingStroke}${fxAttr} fill="${fillConicSegs ? 'none' : paintValue(layer.vectorFill, 'fill', ghostFill)}" fill-opacity="${layer.vectorFill.opacity * opacity}" fill-rule="${layer.vectorFillRule}"${strokeAttrs} transform="${tr}"/>`;
    };
    /* Conic wedges share the copy transform; opacity stacks per wedge. */
    const conicSuffix = fillConicSegs
      ? fillConicSegs
          .map(
            (seg) =>
              `<path d="${escapeSvg(seg.path)}"${effect}${fxAttr} fill="${escapeSvg(resolveVectorColor(seg.color, fallbackColor))}" fill-opacity="${seg.opacity * layer.vectorFill.opacity * opacity}" stroke="none" transform="${tr}"/>`
          )
          .join('')
      : '';
    /* The taper outline is built from the combined render path, so one
       filled outline covers every ghost/copy with the same transform. */
    const taperFor = () =>
      `<path d="${escapeSvg(effectiveOutline)}"${effect}${fxAttr} fill="${paintValue(layer.vectorStroke, 'stroke')}" fill-opacity="${layer.vectorStroke.opacity * opacity}" fill-rule="${layer.vectorFillRule}" stroke="none" transform="${tr}"/>`;
    const taperSuffix = taperDrawn ? taperFor() : '';
    /* Phase 6 (C1b): stacked appearance — fills bottom-to-top, then
       strokes bottom-to-top, each entry carrying its own paint + opacity.
       Conic fill entries emit sampled wedges; tapered stroke entries emit
       filled outlines; anything degenerate falls back to its plain form. */
    if (stacked) {
      let out = '';
      fills.forEach((entry, fi) => {
        if (entry.kind === 'none' || entry.color === 'none') return;
        if (entry.kind === 'conicGradient') {
          for (const seg of conicGradientSegments(entry, layer.vectorViewBox)) {
            out += `<path d="${escapeSvg(seg.path)}"${effect}${fxAttr} fill="${escapeSvg(resolveVectorColor(seg.color, fallbackColor))}" fill-opacity="${seg.opacity * entry.opacity * opacity}" stroke="none" transform="${tr}"/>`;
          }
          return;
        }
        out += `<path d="${escapeSvg(path)}"${effect}${nonScalingStroke}${fxAttr} fill="${paintValue(entry, fillDefName(fi))}" fill-opacity="${entry.opacity * opacity}" fill-rule="${layer.vectorFillRule}" stroke="none" transform="${tr}"/>`;
      });
      strokes.forEach((entry, si) => {
        if (entry.kind === 'none' || entry.color === 'none' || layer.vectorStrokeWidth <= 0) return;
        const entryTaper = (entry.strokeTaper ?? 'none') as StrokeTaperMode;
        if (entryTaper !== 'none') {
          const outline = taperedStrokeOutline(path, layer.vectorStrokeWidth, entryTaper);
          if (outline) {
            out += `<path d="${escapeSvg(outline)}"${effect}${fxAttr} fill="${paintValue(entry, strokeDefName(si))}" fill-opacity="${entry.opacity * opacity}" fill-rule="${layer.vectorFillRule}" stroke="none" transform="${tr}"/>`;
            return;
          }
        }
        out += `<path d="${escapeSvg(path)}"${effect}${nonScalingStroke}${fxAttr} fill="none" stroke="${paintValue(entry, strokeDefName(si))}" stroke-opacity="${entry.opacity * opacity}" stroke-width="${strokeW}" stroke-linecap="${layer.vectorStrokeLinecap}" stroke-linejoin="${layer.vectorStrokeLinejoin}" stroke-miterlimit="${layer.vectorMiterLimit}"${dash.array.length ? ` stroke-dasharray="${dash.array.join(' ')}"` : ''} stroke-dashoffset="${dash.offset}" transform="${tr}"/>`;
      });
      return out;
    }
    /* Phase 6 (C1a): liveBlend ghosts render one path per step with its OKLab
       fill; without liveBlend this is exactly the legacy single path. */
    if (!overlay) return ghostFor(path) + conicSuffix + taperSuffix;
    return overlay.paths.map((ghost, g) => ghostFor(ghost, overlay.fills[g])).join('') + taperSuffix;
  }).join('');
  /* v0.16.0: deterministic brush grain on Stage via a seeded SVG filter
     (the Canvas2D/MP4 path runs the exact pixel pass in vectorBrushPass;
     this is the documented live-SVG approximation sharing seed/boil). */
  const vectorBrush =
    layer.vectorBrush && layer.vectorBrush.kind !== 'cleanInk' && layer.vectorBrush.grainAmount > 0 ? layer.vectorBrush : null;
  const brushDef = !vectorBrush
    ? ''
    : (() => {
        const boilStep = brushBoilStep(vectorBrush, timeSec);
        const seed = Math.abs((vectorBrush.grainSeed + boilStep * 7919) % 99991);
        const amt = vectorBrush.grainAmount;
        const freq = Math.max(0.001, (vectorBrush.grainScale * 0.02 * (100 / Math.max(1, b.width)))).toFixed(4);
        const turb = `<feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="${seed}" stitchTiles="stitch" result="n"/>`;
        const wrap = (inner: string) => `<filter id="${id}-brush" x="-8%" y="-8%" width="116%" height="116%">${inner}</filter>`;
        if (vectorBrush.kind === 'softAirbrush') {
          const std = Math.min(5, Math.max(0, (vectorBrush.edgeFeatherPx * b.width) / 800)).toFixed(2);
          const stipple = 1 - amt * 0.35;
          return wrap(
            `<feGaussianBlur in="SourceGraphic" stdDeviation="${std}" result="b"/>${turb}<feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${stipple.toFixed(3)} ${stipple.toFixed(3)} ${stipple.toFixed(3)} 0 -0.2" result="g"/>` +
              `<feComposite in="b" in2="g" operator="in"/>`,
          );
        }
        if (vectorBrush.kind === 'risographEdge') {
          return wrap(
            `${turb}<feDisplacementMap in="SourceGraphic" in2="n" scale="${(amt * 7).toFixed(2)}" result="d"/><feColorMatrix in="d" type="saturate" values="1.5" result="s"/><feComponentTransfer in="s"><feFuncA type="linear" slope="${(1 - amt * 0.4).toFixed(3)}" intercept="${(amt * 0.06).toFixed(3)}"/></feComponentTransfer>`,
          );
        }
        return wrap(
          `${turb}<feDisplacementMap in="SourceGraphic" in2="n" scale="${(amt * 5).toFixed(2)}" result="d"/><feComponentTransfer in="d"><feFuncA type="linear" slope="${(1 - amt * 0.45).toFixed(3)}" intercept="${(amt * 0.08).toFixed(3)}"/></feComponentTransfer>`,
        );
      })();
  return `<defs>${fills.map((entry, fi) => gradient(entry, fillDefName(fi))).join('')}${strokes.map((entry, si) => gradient(entry, strokeDefName(si))).join('')}${gradient(layer.vectorMaskPaint, 'mask-paint', maskColor)}${fxDef}${brushDef}${mask}</defs>${brushDef ? `<g filter="url(#${id}-brush)">${copies}</g>` : copies}`;
}

function colorWithAlpha(
  ctx: CanvasRenderingContext2D,
  color: string,
  opacity: number,
  fallback: string
): string {
  const previous = ctx.fillStyle;
  ctx.fillStyle = resolveVectorColor(color, fallback);
  const normalized = String(ctx.fillStyle);
  ctx.fillStyle = previous;
  if (normalized.startsWith('#')) {
    const hex = normalized.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex;
    return `rgba(${parseInt(full.slice(0, 2), 16)},${parseInt(full.slice(2, 4), 16)},${parseInt(full.slice(4, 6), 16)},${opacity * (full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1)})`;
  }
  const match = normalized.match(/^rgba?\(([^)]+)\)$/);
  if (match) {
    const n = match[1].split(',').map(Number);
    return `rgba(${n[0]},${n[1]},${n[2]},${(n[3] ?? 1) * opacity})`;
  }
  return opacity === 0 ? 'transparent' : normalized;
}

function canvasPaint(
  ctx: CanvasRenderingContext2D,
  paint: VectorPaint,
  viewBox: string,
  fallback: string,
  mask = false,
  progress = 1
): string | CanvasGradient | CanvasPattern {
  if (paint.kind === 'none' || paint.color === 'none') return 'transparent';
  const color = (value: string, opacity = 1) =>
    colorWithAlpha(ctx, mask ? '#FFFFFF' : value, opacity, fallback);
  /* Phase 6 (C1b): conic strokes use the deterministic first-stop fallback
     in both renderers (fills render sampled wedges instead). */
  if (paint.kind === 'conicGradient') return color(conicFallbackColor(paint), paint.opacity);
  if (paint.kind === 'solid') return color(paint.color);
  /* v0.16.0: mesh-gradient tile pattern clipped by the caller's path fill.
     v0.16.04 (W3): fills no longer use this pattern — the fill sites in
     paintVectorCanvasInner blit the tile directly over the full viewBox
     bbox (clip + drawImage), so pattern-transform variance across engines
     cannot truncate the gradient to a 1:1 tile or repeat it into seams.
     The pattern remains for stroke paints and as tile-unavailable fallback. */
  if (paint.kind === 'meshGradient' && paint.meshGradient) {
    const tileCanvas = meshGradientTileCanvas(paint.meshGradient);
    if (tileCanvas) {
      try {
        const pattern = ctx.createPattern(tileCanvas, 'no-repeat');
        if (pattern && typeof DOMMatrix !== 'undefined') {
          const pb = parseVectorViewBox(viewBox);
          const m = new DOMMatrix();
          m.translate(pb.minX, pb.minY);
          m.scale(pb.width / tileCanvas.width, pb.height / tileCanvas.height);
          pattern.setTransform(m);
          return pattern;
        }
      } catch {
        /* fall through to the flat mid colour */
      }
    }
    return color(meshGradientMidColor(paint.meshGradient), paint.opacity);
  }
  const p = vectorGradientPoints(paint, viewBox);
  const gradient =
    paint.kind === 'radialGradient'
      ? ctx.createRadialGradient(p.x1, p.y1, 0, p.x1, p.y1, p.radius)
      : ctx.createLinearGradient(p.x1, p.y1, p.x2, p.y2);
  for (const stop of resolveAnimatedStops(paint, progress))
    gradient.addColorStop(stop.offset, color(stop.color, stop.opacity));
  return gradient;
}

const brushScratch = { canvas: null as HTMLCanvasElement | null };

function brushScratchCanvas(widthPx: number, heightPx: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!brushScratch.canvas) brushScratch.canvas = document.createElement('canvas');
  const canvas = brushScratch.canvas;
  if (canvas.width !== widthPx) canvas.width = widthPx;
  if (canvas.height !== heightPx) canvas.height = heightPx;
  return canvas;
}

/**
 * v0.16.0: public canvas painter. With an active vectorBrush (non-cleanInk)
 * the layer rasterizes into a pooled scratch canvas, the deterministic
 * pixel grain pass runs, and the result blits back under the caller's CTM —
 * the exact Canvas2D fallback of the spec's brush evaluator. cleanInk (or
 * any failure) paints directly, byte-identical to legacy.
 */
export function paintVectorCanvas(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  width: number,
  height: number,
  progress: number,
  fallbackColor = '#FFFFFF',
  timeSec = 0,
  layerScale?: number
): void {
  const brush = layer.vectorBrush;
  if (!brush || brush.kind === 'cleanInk' || brush.grainAmount <= 0 || !(width > 0) || !(height > 0)) {
    paintVectorCanvasInner(ctx, layer, width, height, progress, fallbackColor, timeSec, layerScale);
    return;
  }
  /* v0.16.04 (W3.3): brush grain applies STRICTLY to stroke rendering —
     the fill pass paints direct (a meshGradient fill therefore stays a
     pristine Coons field), and only the stroke-only raster is grained.
     Layers without a stroke paint skip the scratch pass entirely. */
  const strokeEntries = layer.vectorStrokes ?? null;
  const hasStrokePaint =
    (strokeEntries
      ? strokeEntries.some((entry) => entry.kind !== 'none' && entry.color !== 'none')
      : layer.vectorStroke.kind !== 'none' && layer.vectorStroke.color !== 'none') &&
    layer.vectorStrokeWidth > 0;
  if (!hasStrokePaint) {
    paintVectorCanvasInner(ctx, layer, width, height, progress, fallbackColor, timeSec, layerScale);
    return;
  }
  try {
    const off = brushScratchCanvas(Math.round(width), Math.round(height));
    const octx = off?.getContext('2d');
    if (!off || !octx) {
      paintVectorCanvasInner(ctx, layer, width, height, progress, fallbackColor, timeSec, layerScale);
      return;
    }
    paintVectorCanvasInner(ctx, layer, width, height, progress, fallbackColor, timeSec, layerScale, 'fill');
    octx.clearRect(0, 0, off.width, off.height);
    octx.save();
    octx.translate(off.width / 2, off.height / 2);
    paintVectorCanvasInner(octx, layer, width, height, progress, fallbackColor, timeSec, layerScale, 'stroke');
    octx.restore();
    const img = octx.getImageData(0, 0, off.width, off.height);
    const modulated = applyBrushToPixels(img.data, img.width, img.height, brush, timeSec);
    const outImg = octx.createImageData(img.width, img.height);
    outImg.data.set(modulated);
    octx.putImageData(outImg, 0, 0);
    ctx.save();
    ctx.drawImage(off, -width / 2, -height / 2, width, height);
    ctx.restore();
  } catch {
    // Tainted canvas / headless contexts: paint unmodulated rather than fail.
    paintVectorCanvasInner(ctx, layer, width, height, progress, fallbackColor, timeSec, layerScale);
  }
}

function paintVectorCanvasInner(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  width: number,
  height: number,
  progress: number,
  fallbackColor = '#FFFFFF',
  timeSec = 0,
  /** Authored layer scale of the current frame's outer CTM (finalScale). When
   *  provided, non-scaling strokes divide it out so the rendered width stays at
   *  the authored vectorStrokeWidth — parity with Stage's pre-divided markup. */
  layerScale?: number,
  /** v0.16.04 (W3.3): 'fill'/'stroke' restrict the painter to that layer of
   *  the stack so the brush wrapper can grain strokes only. Default 'all'. */
  passMode: 'all' | 'fill' | 'stroke' = 'all'
): void {
  if (typeof Path2D === 'undefined') return;
  const overlay = vectorBlendOverlay(layer, fallbackColor, timeSec);
  // Phase B (R3.5): per-node keys, same as the SVG path, so Stage and export agree.
  const data = applyNodeKeys(
    overlay ? overlay.paths.join(' ') : vectorRenderPath(layer, timeSec),
    resolveNodeKeys(layer, progress)
  );
  if (!data) return;
  const path = new Path2D(data);
  /* Phase 6 (C1b): tapered strokes share `taperedStrokeOutline` with Stage
     SVG; the outline is filled with the stroke paint (dash does not apply
     to tapered outlines in either renderer). Null = legacy stroke. */
  const canvasTaper = (layer.vectorStroke.strokeTaper ?? 'none') as StrokeTaperMode;
  const canvasTaperData =
    canvasTaper !== 'none' &&
    layer.vectorStroke.kind !== 'none' &&
    layer.vectorStroke.color !== 'none' &&
    layer.vectorStrokeWidth > 0
      ? taperedStrokeOutline(data, layer.vectorStrokeWidth, canvasTaper)
      : '';
  /* v0.16.0: non-uniform vectorStrokeProfile ribbon beats legacy taper
     (trim baked in; dash suppressed exactly like tapered outlines). */
  const canvasStrokeProfile =
    layer.vectorStrokeProfile && layer.vectorStrokeProfile.kind !== 'uniform' ? layer.vectorStrokeProfile : null;
  const canvasProfileData =
    canvasStrokeProfile &&
    layer.vectorStroke.kind !== 'none' &&
    layer.vectorStroke.color !== 'none' &&
    layer.vectorStrokeWidth > 0
      ? expandStrokeProfilePath(data, layer.vectorStrokeWidth, canvasStrokeProfile, layer.vectorTrimStart, layer.vectorTrimEnd)
      : '';
  const canvasTaperPath = canvasProfileData
    ? new Path2D(canvasProfileData)
    : canvasTaperData
      ? new Path2D(canvasTaperData)
      : null;
  /* Phase 6 (C1b): appearance stacks + paint effects share the SVG rules —
     stacks bypassed by liveBlend ghosts; glow via shadowBlur; inner shadow
     via a clipped shadowed stroke (documented approximation). */
  const canvasFillEntries = layer.vectorFills?.length ? layer.vectorFills : null;
  const canvasStrokeEntries = layer.vectorStrokes?.length ? layer.vectorStrokes : null;
  const canvasStacked = (canvasFillEntries !== null || canvasStrokeEntries !== null) && !overlay;
  const canvasTaperEffective = canvasStacked ? null : canvasTaperPath;
  const canvasFills = canvasFillEntries ?? [layer.vectorFill];
  const canvasStrokes = canvasStrokeEntries ?? [layer.vectorStroke];  const ghostPaths = overlay ? overlay.paths.map((ghost) => new Path2D(ghost)) : null;
  const box = parseVectorViewBox(layer.vectorViewBox);
  /* v0.16.04 (W3.1/W3.2): mesh fills blit the cached 256² tile stretched
     over the FULL viewBox bbox under the path clip — never a 1:1 pattern
     tile (top-left truncation) and never repeated sub-quads (grid seams).
     The tile itself is one continuous Coons evaluation. */
  const fillMeshTile = (target: CanvasRenderingContext2D, spec: MeshGradientSpec, pathToFill: Path2D): boolean => {
    const tile = meshGradientTileCanvas(spec);
    if (!tile) return false;
    target.save();
    target.clip(pathToFill, layer.vectorFillRule);
    target.imageSmoothingEnabled = true;
    target.imageSmoothingQuality = 'high';
    target.drawImage(tile, box.minX, box.minY, box.width, box.height);
    target.restore();
    return true;
  };
  const scaleX = width / box.width;
  const scaleY = height / box.height;
  const dash = vectorDash(layer, progress);
  const nonScaling = layer.vectorNonScalingStroke ?? (Math.abs((layer.heightScale ?? 1) - 1) > 1e-4);
  const viewportPaths = new Map<string, Path2D>();
  const strokePath = (source: string, fallback: Path2D, copy: number): Path2D => {
    if (!nonScaling) return fallback;
    const angle = layer.vectorRepeaterRotation * copy * Math.PI / 180;
    const repeater = Math.pow(layer.vectorRepeaterScale, copy), cos = Math.cos(angle) * repeater, sin = Math.sin(angle) * repeater;
    const a = cos * scaleX, b = sin * scaleX, c = -sin * scaleY, d = cos * scaleY;
    const cx = box.minX + box.width / 2, cy = box.minY + box.height / 2;
    const matrix = [a, b, c, d, -a * cx - c * cy, -b * cx - d * cy] as [number, number, number, number, number, number];
    const key = `${matrix.join(',')}|${source}`;
    let path = viewportPaths.get(key);
    if (!path) { path = new Path2D(svgpath(source).matrix(matrix).abs().round(4).toString()); viewportPaths.set(key, path); }
    return path;
  };
  const stroke = (target: CanvasRenderingContext2D, copy: number, source: string, fallback: Path2D) => {
    if (nonScaling) {
      if (Math.abs(scaleX) < 1e-9 || Math.abs(scaleY) < 1e-9) return;
      // SVG vector-effect suppresses the SVG viewBox/repeater CTM, not the outer CSS layer/camera transform.
      // Flatten geometry into viewport space, then undo the inner CTM: width and dash stay constant in
      // viewport units even under nonuniform scale, while the outer Canvas CTM still scales them.
      target.translate(box.minX + box.width / 2, box.minY + box.height / 2);
      target.scale(1 / scaleX, 1 / scaleY);
      const repeater = Math.pow(layer.vectorRepeaterScale, copy);
      target.scale(1 / repeater, 1 / repeater);
      target.rotate(-layer.vectorRepeaterRotation * copy * Math.PI / 180);
      // Bug 3: also divide the authored layer scale (outer CTM) out of the
      // width so `vectorNonScalingStroke: true` renders at constant authored
      // thickness instead of the scaled stroke — Stage pre-divides its
      // stroke-width the same way, keeping both surfaces pixel-equal.
      if (layerScale !== undefined && Math.abs(layerScale - 1) > 1e-6 && target.lineWidth > 0) {
        target.lineWidth = target.lineWidth / layerScale;
      }
    }
    target.stroke(strokePath(source, fallback, copy));
  };
  const mask =
    layer.vectorClipPathData && layer.vectorMaskMode !== 'none'
      ? new Path2D(layer.vectorClipPathData)
      : null;
  const transform = (target: CanvasRenderingContext2D, copy: number) => {
    target.rotate((layer.vectorRepeaterRotation * copy * Math.PI) / 180);
    target.scale(
      Math.pow(layer.vectorRepeaterScale, copy),
      Math.pow(layer.vectorRepeaterScale, copy)
    );
    target.scale(scaleX, scaleY);
    target.translate(-box.minX - box.width / 2, -box.minY - box.height / 2);
  };
  const paint = (target: CanvasRenderingContext2D, copy: number) => {
    target.save();
    transform(target, copy);
    target.globalAlpha *=
      1 +
      (layer.vectorRepeaterOpacityEnd - 1) *
        (layer.vectorRepeaterCopies > 1 ? copy / (layer.vectorRepeaterCopies - 1) : 0);
    if (mask && layer.vectorMaskMode === 'clip') target.clip(mask, layer.vectorFillRule);
    const glowC = layer.vectorOuterGlow;
    if (glowC) {
      target.shadowColor = colorWithAlpha(target, glowC.color, glowC.opacity, fallbackColor);
      target.shadowBlur = glowC.blur * ((scaleX + scaleY) / 2);
    }
    /* Phase 6 (C1a): liveBlend ghosts share geometry with Stage SVG and fill
       each step with its OKLab color; otherwise the legacy single path. */
    const passes =
      ghostPaths && overlay
        ? ghostPaths.map((ghost, g) => ({
            path: ghost,
            data: overlay.paths[g],
            fill: { ...layer.vectorFill, kind: 'solid', color: overlay.fills[g] } as VectorPaint,
          }))
        : [{ path, data, fill: layer.vectorFill }];
    if (canvasStacked) {
      if (passMode !== 'stroke') for (const entry of canvasFills) {
        if (entry.kind === 'none' || entry.color === 'none') continue;
        if (entry.kind === 'conicGradient') {
          for (const seg of conicGradientSegments(entry, layer.vectorViewBox)) {
            target.save();
            target.globalAlpha *= entry.opacity * seg.opacity;
            target.fillStyle = colorWithAlpha(target, seg.color, 1, fallbackColor);
            target.fill(new Path2D(seg.path), layer.vectorFillRule);
            target.restore();
          }
          continue;
        }
        target.save();
        target.globalAlpha *= entry.opacity;
        if (!(entry.kind === 'meshGradient' && entry.meshGradient && fillMeshTile(target, entry.meshGradient, path))) {
          target.fillStyle = canvasPaint(target, entry, layer.vectorViewBox, fallbackColor, false, progress);
          target.fill(path, layer.vectorFillRule);
        }
        target.restore();
      }
      if (passMode !== 'fill') for (const entry of canvasStrokes) {
        if (entry.kind === 'none' || entry.color === 'none' || layer.vectorStrokeWidth <= 0) continue;
        const entryTaper = (entry.strokeTaper ?? 'none') as StrokeTaperMode;
        if (entryTaper !== 'none') {
          const outline = taperedStrokeOutline(data, layer.vectorStrokeWidth, entryTaper);
          if (outline) {
            target.save();
            target.globalAlpha *= entry.opacity;
            target.fillStyle = canvasPaint(target, entry, layer.vectorViewBox, fallbackColor, false, progress);
            target.fill(new Path2D(outline), layer.vectorFillRule);
            target.restore();
            continue;
          }
        }
        target.save();
        target.globalAlpha *= entry.opacity;
        target.strokeStyle = canvasPaint(target, entry, layer.vectorViewBox, fallbackColor, false, progress);
        target.lineWidth = layer.vectorStrokeWidth;
        target.lineCap = layer.vectorStrokeLinecap;
        target.lineJoin = layer.vectorStrokeLinejoin;
        target.miterLimit = layer.vectorMiterLimit;
        target.setLineDash(dash.array);
        target.lineDashOffset = dash.offset;
        stroke(target, copy, data, path);
        target.restore();
      }
    } else
    for (const pass of passes) {
      if (passMode !== 'stroke' && layer.vectorFill.kind !== 'none' && layer.vectorFill.color !== 'none') {
        if (pass.fill.kind === 'conicGradient') {
          /* Phase 6 (C1b): same sampled wedges as Stage SVG (parity). */
          for (const seg of conicGradientSegments(pass.fill, layer.vectorViewBox)) {
            target.save();
            target.globalAlpha *= layer.vectorFill.opacity * seg.opacity;
            target.fillStyle = colorWithAlpha(target, seg.color, 1, fallbackColor);
            target.fill(new Path2D(seg.path), layer.vectorFillRule);
            target.restore();
          }
        } else {
          target.save();
          target.globalAlpha *= layer.vectorFill.opacity;
          if (!(pass.fill.kind === 'meshGradient' && pass.fill.meshGradient && fillMeshTile(target, pass.fill.meshGradient, pass.path))) {
            target.fillStyle = canvasPaint(target, pass.fill, layer.vectorViewBox, fallbackColor, false, progress);
            target.fill(pass.path, layer.vectorFillRule);
          }
          target.restore();
        }
      }
      if (
        passMode !== 'fill' &&
        layer.vectorStroke.kind !== 'none' &&
        layer.vectorStroke.color !== 'none' &&
        layer.vectorStrokeWidth > 0 &&
        !canvasTaperEffective
      ) {
        target.save();
        target.globalAlpha *= layer.vectorStroke.opacity;
        target.strokeStyle = canvasPaint(
          target,
          layer.vectorStroke,
          layer.vectorViewBox,
          fallbackColor,
          false,
          progress
        );
        target.lineWidth = layer.vectorStrokeWidth;
        target.lineCap = layer.vectorStrokeLinecap;
        target.lineJoin = layer.vectorStrokeLinejoin;
        target.miterLimit = layer.vectorMiterLimit;
        target.setLineDash(dash.array);
        target.lineDashOffset = dash.offset;
        stroke(target, copy, pass.data, pass.path);
        target.restore();
      }
      if (passMode !== 'fill' && canvasTaperEffective) {
        target.save();
        target.globalAlpha *= layer.vectorStroke.opacity;
        target.fillStyle = canvasPaint(
          target,
          layer.vectorStroke,
          layer.vectorViewBox,
          fallbackColor,
          false,
          progress
        );
        target.fill(canvasTaperEffective, layer.vectorFillRule);
        target.restore();
      }
    }
    const innerC = layer.vectorInnerShadow;
    if (passMode !== 'stroke' && innerC) {
      const avg = (scaleX + scaleY) / 2;
      target.save();
      target.clip(path, layer.vectorFillRule);
      target.strokeStyle = colorWithAlpha(target, innerC.color, innerC.opacity, fallbackColor);
      target.lineWidth = Math.max(0.5, innerC.blur * 2);
      target.shadowColor = colorWithAlpha(target, innerC.color, innerC.opacity, fallbackColor);
      target.shadowBlur = innerC.blur * avg;
      target.shadowOffsetX = innerC.offsetX * avg;
      target.shadowOffsetY = innerC.offsetY * avg;
      target.stroke(path);
      target.restore();
    }
    target.restore();
  };
  if (!mask || layer.vectorMaskMode === 'clip') {
    for (let copy = 0; copy < layer.vectorRepeaterCopies; copy++) paint(ctx, copy);
    return;
  }
  const content = document.createElement('canvas');
  const matte = document.createElement('canvas');
  content.width = matte.width = ctx.canvas.width;
  content.height = matte.height = ctx.canvas.height;
  const colorCtx = content.getContext('2d');
  const maskCtx = matte.getContext('2d', {
    willReadFrequently: layer.vectorMaskMode === 'luminance',
  });
  if (!colorCtx || !maskCtx) throw new Error('This browser cannot composite vector masks.');
  const matrix = ctx.getTransform();
  for (let copy = 0; copy < layer.vectorRepeaterCopies; copy++) {
    colorCtx.setTransform(1, 0, 0, 1, 0, 0);
    colorCtx.clearRect(0, 0, content.width, content.height);
    colorCtx.setTransform(matrix);
    colorCtx.globalAlpha = ctx.globalAlpha;
    paint(colorCtx, copy);
    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.clearRect(0, 0, matte.width, matte.height);
    maskCtx.setTransform(matrix);
    maskCtx.save();
    transform(maskCtx, copy);
    maskCtx.globalAlpha = layer.vectorMaskOpacity * layer.vectorMaskPaint.opacity;
    maskCtx.fillStyle = canvasPaint(
      maskCtx,
      layer.vectorMaskPaint,
      layer.vectorViewBox,
      fallbackColor,
      layer.vectorMaskMode !== 'luminance',
      progress
    );
    maskCtx.fill(mask, layer.vectorFillRule);
    maskCtx.restore();
    if (layer.vectorMaskMode === 'luminance') {
      const image = maskCtx.getImageData(0, 0, matte.width, matte.height);
      for (let i = 0; i < image.data.length; i += 4)
        image.data[i + 3] *=
          (image.data[i] * 0.2126 + image.data[i + 1] * 0.7152 + image.data[i + 2] * 0.0722) / 255;
      maskCtx.putImageData(image, 0, 0);
    }
    colorCtx.setTransform(1, 0, 0, 1, 0, 0);
    colorCtx.globalAlpha = 1;
    colorCtx.globalCompositeOperation =
      layer.vectorMaskMode === 'inverted' ? 'destination-out' : 'destination-in';
    colorCtx.drawImage(matte, 0, 0);
    colorCtx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(content, 0, 0);
    ctx.restore();
  }
}
