import type { AdjustmentParams, StageLayer, TrackMatteMode } from '../types/motionDoc';
import { splitStyledTextLines, stripStyledTextMarkup } from '../text/styledTextMarkup';
import { vectorSvgMarkup } from '../vector/vectorRendering';
import { resolveVectorSymbol } from '../vector/vectorScene';
import type { MotionDoc } from '../types/motionDoc';

/**
 * Phase 6 (C2a) — shared track-matte + adjustment-layer helpers.
 *
 * Single source of truth for Stage preview and MP4 export so the two surfaces
 * stay in lockstep:
 * - Pure math (`clampAdjustmentParams`, `applyTrackMattePixels`,
 *   `adjustmentCssFilter` / `adjustmentCanvasFilter`) is DOM- and canvas-free
 *   and unit-tested in `phase6MattesAdjustment.test.ts`.
 * - Canvas pooling (`getPooledCanvas` / `releasePooledCanvases`) backs the
 *   export `destination-in` matte pass: one offscreen canvas per matte pair
 *   per frame size, recreated only when the frame size changes.
 * - `trackMatteCssMask` rasterizes text and native vector/shape matte sources
 *   to an SVG mask; grouped sources include their native descendants. Media,
 *   widgets and 3D have no deterministic CSS raster equivalent. Canvas remains
 *   the source of truth for those and for animated source transforms.
 *
 * No raw hex literals; no new dependencies.
 */

export const TRACK_MATTE_MODES: readonly TrackMatteMode[] = ['alpha', 'alphaInverted', 'luma', 'lumaInverted'];

export interface ClampedAdjustment {
  blurPx: number;
  glow: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

const clampNum = (value: number | undefined, fallback: number, min: number, max: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
};

/** Clamp bounded adjustment params; out-of-range input never reaches a filter string. */
export function clampAdjustmentParams(params: AdjustmentParams | undefined): ClampedAdjustment {
  return {
    blurPx: clampNum(params?.blurPx, 0, 0, 20),
    glow: clampNum(params?.glow, 0, 0, 1),
    brightness: clampNum(params?.brightness, 1, 0, 3),
    contrast: clampNum(params?.contrast, 1, 0, 3),
    saturation: clampNum(params?.saturation, 1, 0, 3),
  };
}

/** True when the adjustment is a no-op (identity grade). */
export function isIdentityAdjustment(params: AdjustmentParams | undefined): boolean {
  const c = clampAdjustmentParams(params);
  return c.blurPx <= 0 && c.glow <= 0 && c.brightness === 1 && c.contrast === 1 && c.saturation === 1;
}

function filterParts(c: ClampedAdjustment, blurPx: number): string[] {
  const parts: string[] = [];
  if (blurPx > 0.05) parts.push(`blur(${blurPx.toFixed(2)}px)`);
  if (c.brightness !== 1) parts.push(`brightness(${c.brightness.toFixed(3)})`);
  if (c.contrast !== 1) parts.push(`contrast(${c.contrast.toFixed(3)})`);
  if (c.saturation !== 1) parts.push(`saturate(${c.saturation.toFixed(3)})`);
  return parts;
}

/** CSS `backdrop-filter` value for the Stage adjustment overlay (glow handled separately). */
export function adjustmentCssFilter(params: AdjustmentParams | undefined): string | undefined {
  const c = clampAdjustmentParams(params);
  const parts = filterParts(c, c.blurPx);
  return parts.length ? parts.join(' ') : undefined;
}

/** Canvas2D `ctx.filter` value for the export below-composite pass. Blur is in device px. */
export function adjustmentCanvasFilter(
  params: AdjustmentParams | undefined,
  effectScale = 1
): string | undefined {
  const c = clampAdjustmentParams(params);
  const parts = filterParts(c, c.blurPx * effectScale);
  return parts.length ? parts.join(' ') : undefined;
}

/** Find the same-beat matte source layer. Self-references and missing ids resolve to undefined (matte ignored). */
export function resolveTrackMatteSource(
  layers: readonly StageLayer[],
  layer: StageLayer
): StageLayer | undefined {
  const sourceId = layer.trackMatte?.sourceLayerId;
  if (!sourceId || sourceId === layer.id) return undefined;
  return layers.find((candidate) => candidate.id === sourceId);
}

/**
 * Pure per-pixel matte math. Mutates `content` alpha in place; `matte` is read-only.
 * Both arrays are non-premultiplied RGBA of equal length (as from getImageData).
 * Deterministic for identical inputs.
 */
export function applyTrackMattePixels(
  content: Uint8ClampedArray,
  matte: Uint8ClampedArray,
  mode: TrackMatteMode
): void {
  const inverted = mode === 'alphaInverted' || mode === 'lumaInverted';
  const useLuma = mode === 'luma' || mode === 'lumaInverted';
  const n = Math.min(content.length, matte.length);
  for (let i = 0; i + 3 < n + 1 && i < n; i += 4) {
    let mask: number;
    if (useLuma) {
      mask = (0.2126 * matte[i] + 0.7152 * matte[i + 1] + 0.0722 * matte[i + 2]) / 255;
    } else {
      mask = matte[i + 3] / 255;
    }
    if (inverted) mask = 1 - mask;
    content[i + 3] = Math.round(content[i + 3] * mask);
  }
}

/**
 * Build an alpha-only mask (opaque white RGB, computed alpha) from a matte
 * source's pixels, for the `destination-in` composite pass.
 */
export function buildTrackMatteMask(
  matte: Uint8ClampedArray,
  mode: TrackMatteMode
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(matte.length);
  const inverted = mode === 'alphaInverted' || mode === 'lumaInverted';
  const useLuma = mode === 'luma' || mode === 'lumaInverted';
  for (let i = 0; i + 3 < matte.length; i += 4) {
    let mask: number;
    if (useLuma) {
      mask = (0.2126 * matte[i] + 0.7152 * matte[i + 1] + 0.0722 * matte[i + 2]) / 255;
    } else {
      mask = matte[i + 3] / 255;
    }
    if (inverted) mask = 1 - mask;
    out[i] = 255;
    out[i + 1] = 255;
    out[i + 2] = 255;
    out[i + 3] = Math.round(mask * 255);
  }
  return out;
}

// Pooled offscreen canvases (browser only; lazily created, never in unit tests).
const pooledCanvases = new Map<string, HTMLCanvasElement>();

function canvasFactory(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  return document.createElement('canvas');
}

/** Pooled offscreen canvas, sized exactly; recreated only when the size changes. */
export function getPooledCanvas(tag: string, width: number, height: number): HTMLCanvasElement | null {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const existing = pooledCanvases.get(tag);
  if (existing) {
    if (existing.width !== w || existing.height !== h) {
      existing.width = w;
      existing.height = h;
    }
    return existing;
  }
  const created = canvasFactory();
  if (!created) return null;
  created.width = w;
  created.height = h;
  pooledCanvases.set(tag, created);
  return created;
}

/** Dispose pooled canvases (export teardown / size reset). */
export function releasePooledCanvases(): void {
  pooledCanvases.clear();
}

/**
 * Ids of matte sources hidden from normal rendering (still feed their matte pair).
 * v0.12.12 Part 2.7: `hideMatteSource` is honored from EITHER side — on the
 * consumer layer (next to its `trackMatte`) or on the referenced source layer —
 * matching the public spec wherever the flag is authored.
 */
export function hiddenMatteSourceIdsFor(layers: readonly StageLayer[]): Set<string> {
  const ids = new Set<string>();
  for (const candidate of layers) {
    if (!candidate.trackMatte) continue;
    const src = resolveTrackMatteSource(layers, candidate);
    if (src && (src.hideMatteSource || candidate.hideMatteSource) && src.kind !== 'model3d') ids.add(src.id);
  }
  return ids;
}

export interface PctBox {
  left: number;
  top: number;
  widthPct: number;
  heightPct: number;
}

/**
 * v0.12.13 (Bug 5): evaluated 2D transform of a layer in frame-percent space.
 * Uniform scale + translation about the box centre — the same components the
 * Stage applies through `transform: translate3d(...) scale(...)` (rotation is
 * carried separately as an SVG rotate so the pill geometry stays exact).
 */
export interface PctBoxTransform {
  /** Evaluated uniform scale (1 = authored pose). */
  scale: number;
  /** Evaluated translation, percent of frame width. */
  dxPct: number;
  /** Evaluated translation, percent of frame height. */
  dyPct: number;
}

export const IDENTITY_PCT_TRANSFORM: PctBoxTransform = { scale: 1, dxPct: 0, dyPct: 0 };

/** Scale + translate a frame-space pct box about its centre (the layer's own transform). */
export function transformPctBox(box: PctBox, tx: PctBoxTransform): PctBox {
  const scale = Number.isFinite(tx.scale) && tx.scale > 1e-6 ? tx.scale : 1;
  const cx = box.left + box.widthPct / 2;
  const cy = box.top + box.heightPct / 2;
  const dx = Number.isFinite(tx.dxPct) ? tx.dxPct : 0;
  const dy = Number.isFinite(tx.dyPct) ? tx.dyPct : 0;
  return {
    left: cx + dx + (box.left - cx) * scale,
    top: cy + dy + (box.top - cy) * scale,
    widthPct: box.widthPct * scale,
    heightPct: box.heightPct * scale,
  };
}

/**
 * Map a frame-space pct box into the content element's pre-transform local
 * space — the exact inverse of the content layer's own scale + translation
 * about its centre. The CSS mask lives inside the transformed element, so a
 * mask built from frame-space coordinates clips or leaks whenever the content
 * is not at its rest pose (and the matte source is never at its authored pose
 * while its `scale` keyframes run).
 */
export function invertPctBoxToContentLocal(box: PctBox, contentBox: PctBox, tx: PctBoxTransform): PctBox {
  const s = Number.isFinite(tx.scale) && tx.scale > 1e-6 ? tx.scale : 1;
  const dx = Number.isFinite(tx.dxPct) ? tx.dxPct : 0;
  const dy = Number.isFinite(tx.dyPct) ? tx.dyPct : 0;
  const cx = contentBox.left + contentBox.widthPct / 2;
  const cy = contentBox.top + contentBox.heightPct / 2;
  const invX = (v: number): number => (v - cx - dx) / s + cx;
  const invY = (v: number): number => (v - cy - dy) / s + cy;
  const left = invX(box.left);
  const right = invX(box.left + box.widthPct);
  const top = invY(box.top);
  const bottom = invY(box.top + box.heightPct);
  return {
    left: Math.min(left, right),
    top: Math.min(top, bottom),
    widthPct: Math.abs(right - left),
    heightPct: Math.abs(bottom - top),
  };
}

export interface MatteCssMask {
  maskImage: string;
  maskSize: string;
  maskPosition: string;
}

const escapeXml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ALPHA_MATRIX = '0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0';
const INVERT_ALPHA_MATRIX = '0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 -1 1';
const LUMA_MATRIX = '0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0.2126 0.7152 0.0722 0 0';
const INVERT_LUMA_MATRIX = '0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 -0.2126 -0.7152 -0.0722 0 1';

export interface MatteSourceOptions {
  fontFamily: string;
  fontWeight: number;
  color: string;
  frameWidthPx?: number;
  frameHeightPx?: number;
  mu?: number;
  surfaceColor?: string;
  progress?: number;
  timeSec?: number;
  doc?: MotionDoc;
  align?: 'left' | 'center' | 'right';
}
export interface MatteSourceEntry {
  layer: StageLayer;
  box: PctBox;
  options?: MatteSourceOptions;
  /** v0.12.13 (Bug 5): evaluated rotation of this source about its own box centre (degrees). */
  rotationDeg?: number;
  /** v0.12.13 (Bug 5): evaluated opacity (defaults to the authored `layer.opacity`). */
  opacity?: number;
}

const nativeShape = (layer: StageLayer): boolean => layer.kind === 'shape' && ['highlightBlock', 'frameBox', 'pillLine', 'circleOrb', 'arrowRight', 'crosshair'].includes(layer.shapeKind ?? '');

function sourceMarkup(layer: StageLayer, opts: MatteSourceOptions): { viewBox: string; markup: string } | undefined {
  if (layer.kind === 'text' || layer.kind === 'metric') {
    const rawText = (layer.kind === 'metric' ? layer.metricValue : layer.text) ?? '';
    const lines = splitStyledTextLines(rawText).map((line) => stripStyledTextMarkup(line).trim()).filter(Boolean);
    if (!lines.length) return undefined;
    const count = Math.min(8, lines.length);
    const fontSize = opts.frameHeightPx && opts.mu ? Math.min(180, layer.fontSizeMu * opts.mu / opts.frameHeightPx * 200) : 200 / (count * 1.25);
    const x = opts.align === 'left' ? 6 : opts.align === 'right' ? 194 : 100;
    const anchor = opts.align === 'left' ? 'start' : opts.align === 'right' ? 'end' : 'middle';
    const text = lines.slice(0, count).map((line, index) => {
      const cy = (200 / count) * (index + 0.5) + fontSize * 0.35;
      return `<text x="${x}" y="${cy.toFixed(1)}" text-anchor="${anchor}" font-family="${escapeXml(opts.fontFamily || 'sans-serif')}" font-weight="${opts.fontWeight}" font-size="${fontSize.toFixed(1)}"${opts.frameWidthPx ? '' : ' textLength="188" lengthAdjust="spacingAndGlyphs"'} fill="${escapeXml(opts.color || '#FFFFFF')}">${escapeXml(line)}</text>`;
    }).join('');
    return { viewBox: '0 0 200 200', markup: text };
  }
  if (layer.kind === 'vector' || layer.kind === 'rig_part') {
    const vector = opts.doc ? resolveVectorSymbol(opts.doc, layer) : layer;
    const markup = vectorSvgMarkup(vector, opts.progress ?? 1, 'm2m-matte-vector', opts.color, opts.timeSec ?? 0);
    return markup ? { viewBox: vector.vectorViewBox, markup } : undefined;
  }
  if (!nativeShape(layer)) return undefined;
  const color = escapeXml(opts.color || '#FFFFFF');
  const frameW = opts.frameWidthPx ?? 200, frameH = opts.frameHeightPx ?? 200;
  const rx = opts.mu ? opts.mu * 2.4 / frameW * 200 : 12;
  const ry = opts.mu ? opts.mu * 2.4 / frameH * 200 : 12;
  const stroke = Math.max(2, (opts.mu ?? 6) * 0.35) / Math.max(1, frameW) * 200;
  const shape = layer.shapeKind;
  if (shape === 'highlightBlock' || shape === 'frameBox') {
    const fill = layer.fillMode === 'outline' ? 'none' : layer.fillMode === 'glass' ? escapeXml(opts.surfaceColor || color) : color;
    return { viewBox: '0 0 200 200', markup: `<rect x="${stroke / 2}" y="${stroke / 2}" width="${200 - stroke}" height="${200 - stroke}" rx="${rx}" ry="${ry}" fill="${fill}" fill-opacity="${layer.fillMode === 'solid' ? 0x22 / 255 : 1}" stroke="${color}" stroke-width="${stroke}"/>` };
  }
  if (shape === 'pillLine') return { viewBox: '0 0 200 200', markup: `<rect x="0" y="0" width="200" height="200" rx="100" ry="100" fill="${color}"/>` };
  if (shape === 'circleOrb') return { viewBox: '0 0 200 200', markup: `<defs><radialGradient id="m2m-matte-orb" cx="32%" cy="28%" r="72%"><stop offset="0" stop-color="${color}" stop-opacity="0.33"/><stop offset="0.68" stop-color="${color}" stop-opacity="0.08"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs><circle cx="100" cy="100" r="98" fill="${layer.fillMode === 'outline' ? 'none' : 'url(#m2m-matte-orb)'}" stroke="${color}" stroke-opacity="0.6" stroke-width="4"/>` };
  if (shape === 'arrowRight') return { viewBox: '0 0 120 36', markup: `<path d="M 4 18 L 104 18 M 90 6 L 108 18 L 90 30" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>` };
  return { viewBox: '0 0 40 40', markup: `<circle cx="20" cy="20" r="14" fill="none" stroke="${color}" stroke-width="2"/><path d="M 20 2 V 38 M 2 20 H 38" stroke="${color}" stroke-width="2"/>` };
}

/** Stage CSS approximation for text/native geometry. The outer SVG is in content-box coordinates so percentages align exactly. */
export function trackMatteCssMask(
  contentBox: PctBox,
  sourceBox: PctBox,
  source: StageLayer,
  mode: TrackMatteMode,
  opts: MatteSourceOptions,
  entries?: readonly MatteSourceEntry[],
  contentRotationDeg = 0
): MatteCssMask | undefined {
  if (!Number.isFinite(contentBox.widthPct) || contentBox.widthPct <= 0 || !Number.isFinite(contentBox.heightPct) || contentBox.heightPct <= 0) return undefined;
  const sources = entries ?? [{ layer: source, box: sourceBox, options: opts }];
  const visuals = sources.map((entry) => {
    const layer = entry.layer;
    const visual = sourceMarkup(layer, entry.options ?? opts);
    if (!visual || !Number.isFinite(entry.box.widthPct) || !Number.isFinite(entry.box.heightPct) || entry.box.widthPct <= 0 || entry.box.heightPct <= 0) return '';
    const x = (entry.box.left - contentBox.left) / contentBox.widthPct * 200;
    const y = (entry.box.top - contentBox.top) / contentBox.heightPct * 200;
    const w = entry.box.widthPct / contentBox.widthPct * 200;
    const h = entry.box.heightPct / contentBox.heightPct * 200;
    // v0.12.13 (Bug 5): rotate the source about its own centre so a spinning /
    // keyframed matte lands exactly where the Stage draws it.
    const rot = Number.isFinite(entry.rotationDeg ?? 0) ? (entry.rotationDeg ?? 0) : 0;
    const rotateAttr = Math.abs(rot) > 0.01
      ? ` transform="rotate(${rot.toFixed(3)} ${(x + w / 2).toFixed(3)} ${(y + h / 2).toFixed(3)})"`
      : '';
    const opacity = Number.isFinite(entry.opacity ?? NaN) ? (entry.opacity as number) : layer.opacity;
    return `<svg x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${w.toFixed(3)}" height="${h.toFixed(3)}" viewBox="${escapeXml(visual.viewBox)}" preserveAspectRatio="none" overflow="visible"${rotateAttr}><g opacity="${Math.max(0, Math.min(1, opacity))}">${visual.markup}</g></svg>`;
  }).join('');
  if (!visuals) return undefined;
  const matrix = mode === 'alpha' ? ALPHA_MATRIX : mode === 'alphaInverted' ? INVERT_ALPHA_MATRIX : mode === 'luma' ? LUMA_MATRIX : INVERT_LUMA_MATRIX;
  // v0.12.13 (Bug 5): the mask lives in the content's local (pre-transform)
  // space, so the source geometry is counter-rotated by the content's own
  // evaluated rotation about the content-box centre before rasterising.
  const contentRot = Number.isFinite(contentRotationDeg) ? contentRotationDeg : 0;
  // The 200×200 mask space IS the content box, so its centre is (100, 100).
  const contentCx = 100;
  const contentCy = 100;
  const groupOpen = Math.abs(contentRot) > 0.01
    ? `<g transform="rotate(${(-contentRot).toFixed(3)} ${contentCx.toFixed(3)} ${contentCy.toFixed(3)})">`
    : '';
  const groupClose = groupOpen ? '</g>' : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" preserveAspectRatio="none" width="200" height="200" overflow="visible"><defs><filter id="m2m-matte" filterUnits="userSpaceOnUse" x="0" y="0" width="200" height="200" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${matrix}"/></filter></defs><g filter="url(#m2m-matte)"><rect width="200" height="200" fill="transparent"/>${groupOpen}${visuals}${groupClose}</g></svg>`;
  return { maskImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, maskSize: '100% 100%', maskPosition: '0% 0%' };
}
