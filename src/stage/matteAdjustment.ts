import type { AdjustmentParams, StageLayer, TrackMatteMode } from '../types/motionDoc';
import { splitStyledTextLines } from '../text/styledTextMarkup';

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
 * - `trackMatteCssMask` is the Stage DOM approximation for TEXT matte sources
 *   (the kinetic-typography mask case). Non-text sources have no cheap CSS
 *   equivalent, so Stage renders them unmasked (matte ignored) while export
 *   still applies the exact canvas composite. Approximation documented here
 *   and in the C2a report; export is the source of truth for final pixels.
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

/** Ids of matte sources hidden from normal rendering (still feed their matte pair). */
export function hiddenMatteSourceIdsFor(layers: readonly StageLayer[]): Set<string> {
  const ids = new Set<string>();
  for (const candidate of layers) {
    if (!candidate.trackMatte) continue;
    const src = resolveTrackMatteSource(layers, candidate);
    if (src && src.hideMatteSource && src.kind !== 'model3d') ids.add(src.id);
  }
  return ids;
}

export interface PctBox {
  left: number;
  top: number;
  widthPct: number;
  heightPct: number;
}

export interface MatteCssMask {
  maskImage: string;
  maskSize: string;
  maskPosition: string;
}

const escapeXml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const INVERT_MATRIX = '-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0';

/**
 * Stage DOM approximation of a track matte for TEXT matte sources.
 *
 * Builds an SVG data-URL mask aligned to the source layer's box relative to
 * the content layer's box (mask-size / mask-position in % of the content box,
 * no-repeat). All four modes are exact for fully-opaque glyph sources:
 * - alpha: white glyphs on transparent (luminance 1 where glyphs are).
 * - alphaInverted: black glyphs on an opaque white card.
 * - luma: source-coloured glyphs on black (true luminance mask).
 * - lumaInverted: source-coloured glyphs on black, RGB-inverted via
 *   feColorMatrix (1-L per pixel, alpha preserved).
 *
 * Approximations (documented): glyph raster uses the passed font stack at an
 * estimated size with forced line-fit (`textLength`), so wrapping/kerning may
 * differ from laid-out DOM text; source rotation/scale animation is ignored
 * (mask tracks the untransformed box); non-text sources return undefined
 * (matte ignored in Stage preview, still exact in export).
 */
export function trackMatteCssMask(
  contentBox: PctBox,
  sourceBox: PctBox,
  source: StageLayer,
  mode: TrackMatteMode,
  opts: { fontFamily: string; fontWeight: number; color: string }
): MatteCssMask | undefined {
  if (source.kind !== 'text') return undefined;
  const rawText = (source.text ?? '').trim();
  if (!rawText) return undefined;
  if (!Number.isFinite(contentBox.widthPct) || contentBox.widthPct <= 0) return undefined;
  if (!Number.isFinite(contentBox.heightPct) || contentBox.heightPct <= 0) return undefined;
  return buildTextMatteMask(contentBox, sourceBox, rawText, opts, mode);
}

function buildTextMatteMask(
  contentBox: PctBox,
  srcBox: PctBox,
  rawText: string,
  opts: { fontFamily: string; fontWeight: number; color: string },
  mode: TrackMatteMode
): MatteCssMask | undefined {
  const relW = (srcBox.widthPct / contentBox.widthPct) * 100;
  const relH = (srcBox.heightPct / contentBox.heightPct) * 100;
  if (!Number.isFinite(relW) || !Number.isFinite(relH) || relW <= 0 || relH <= 0) return undefined;
  const posX = ((srcBox.left - contentBox.left) / contentBox.widthPct) * 100;
  const posY = ((srcBox.top - contentBox.top) / contentBox.heightPct) * 100;

  const lines = splitStyledTextLines(rawText)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (!lines.length) return undefined;
  const lineCount = Math.min(8, lines.length);
  const fontSize = 200 / (lineCount * 1.25);
  const fontFamily = escapeXml(opts.fontFamily || 'sans-serif');
  const lumaColor = escapeXml(opts.color || '#FFFFFF');

  const bgRect =
    mode === 'alpha'
      ? ''
      : mode === 'alphaInverted'
        ? '<rect x="0" y="0" width="200" height="200" fill="#FFFFFF"/>'
        : mode === 'luma'
          ? '<rect x="0" y="0" width="200" height="200" fill="#000000"/>'
          : '<rect x="0" y="0" width="200" height="200" fill="#000000"/>';
  const glyphFill = mode === 'alpha' ? '#FFFFFF' : mode === 'alphaInverted' ? '#000000' : lumaColor;
  const texts = lines.slice(0, lineCount).map((line, li) => {
    const cy = (200 / lineCount) * (li + 0.5) + fontSize * 0.35;
    return `<text x="100" y="${cy.toFixed(1)}" text-anchor="middle" font-family="${fontFamily}" font-weight="${opts.fontWeight}" font-size="${fontSize.toFixed(1)}" textLength="188" lengthAdjust="spacingAndGlyphs" fill="${glyphFill}">${escapeXml(line)}</text>`;
  }).join('');
  const group = mode === 'lumaInverted'
    ? `<filter id="c2ainv"><feColorMatrix type="matrix" values="${INVERT_MATRIX}"/></filter><g filter="url(#c2ainv)">${bgRect}${texts}</g>`
    : `${bgRect}${texts}`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" preserveAspectRatio="none" width="200" height="200">${group}</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return {
    maskImage: url,
    maskSize: `${relW.toFixed(3)}% ${relH.toFixed(3)}%`,
    maskPosition: `${posX.toFixed(3)}% ${posY.toFixed(3)}%`,
  };
}
