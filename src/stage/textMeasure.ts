import type { StageLayer } from '../types/motionDoc';
import { splitStyledTextLines, stripStyledTextMarkup } from '../text/styledTextMarkup';

export interface MeasureTextBoxInput {
  text: string;
  fontSizePx: number;
  fontWeight?: number;
  fontFamily?: string;
  fontStyle?: string;
  fontStretch?: string;
  textCase?: StageLayer['textCaseOverride'];
  letterSpacing?: string;
  lineHeight?: number;
  /** Internal: layerBoxModel passes the pre-existing computed leading for legacy documents. */
  legacyLeading?: boolean;
  maxWidthPx: number;
  paddingXMu?: number;
  paddingYMu?: number;
  mu?: number;
  hugContent?: boolean;
}

export interface MeasuredTextBox {
  widthPx: number;
  heightPx: number;
  contentWidthPx: number;
  contentHeightPx: number;
  lineCount: number;
  lines: string[];
  innerWidthPx: number;
  widestWord: string;
  widestWordPx: number;
  midWordBreak: boolean;
}

/** Explicit leading is an exact em multiplier; absent leading retains the legacy Stage/Canvas safety floor. */
export function resolveTextLineHeight(layer: Partial<Pick<StageLayer, 'lineHeight' | 'lineHeightOverride' | 'heightScale'>>, archetypeLeading: number): number {
  if (typeof layer.lineHeight === 'number' && Number.isFinite(layer.lineHeight)) return Math.max(0.7, Math.min(2.4, layer.lineHeight));
  const scale = Math.max(0.75, Math.min(1.65, layer.heightScale ?? 1));
  return Math.max(1.25, Number(layer.lineHeightOverride ?? archetypeLeading) * scale);
}

const CHAR_WIDTH_NARROW = new Set(['i', 'l', 'I', '!', '|', '.', ',', ':', ';', "'", '`', 't', 'f', 'j', 'r']);
const CHAR_WIDTH_WIDE = new Set(['W', 'M', 'm', 'w', 'O', 'Q', 'G', 'D', 'H', 'N', 'U', '@', '%']);

function estimateWordWidthPx(word: string, fontSizePx: number, weight: number, letterSpacingEm: number): number {
  const weightMul = weight >= 800 ? 1.06 : weight >= 700 ? 1.03 : weight <= 400 ? 0.97 : 1.0;
  let units = 0;
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (ch === ' ') units += 0.28;
    else if (CHAR_WIDTH_NARROW.has(ch)) units += 0.34;
    else if (CHAR_WIDTH_WIDE.has(ch)) units += 0.78;
    else if (ch >= 'A' && ch <= 'Z') units += 0.64;
    else if (ch >= '0' && ch <= '9') units += 0.56;
    else units += 0.52;
  }
  const tracking = Math.max(0, word.length - 1) * letterSpacingEm * fontSizePx;
  return units * fontSizePx * weightMul + tracking;
}

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  if (typeof document === 'undefined') {
    cachedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    cachedMeasureCtx = canvas.getContext('2d');
  } catch {
    cachedMeasureCtx = null;
  }
  return cachedMeasureCtx;
}

function parseLetterSpacingEm(letterSpacing?: string): number {
  if (!letterSpacing) return 0;
  const match = letterSpacing.match(/^(-?[\d.]+)em$/);
  return match ? Number(match[1]) : 0;
}

/** Greedy grapheme-safe overflow for explicit leading; ordinary words remain indivisible when they fit. */
export function splitTextWordToWidth(word: string, maxWidth: number, measure: (part: string) => number): string[] {
  if (measure(word) <= maxWidth) return [word];
  const segments = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word), (part) => part.segment)
    : Array.from(word);
  const chunks: string[] = [];
  let current = '';
  for (const segment of segments) {
    if (current && measure(current + segment) > maxWidth) { chunks.push(current); current = ''; }
    current += segment;
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [word];
}

/**
 * Shared intrinsic text measurement engine used by layerBoxModel, autoLayout, layerBounds,
 * StageViewport, and videoExportEngine. Uses Canvas2D glyph metrics in browser/jsdom and
 * calibrated per-glyph fallback in pure Node CLI checks.
 */
export function measureTextBox(input: MeasureTextBoxInput): MeasuredTextBox {
  const explicit = input.lineHeight !== undefined && !input.legacyLeading;
  const fontSizePx = Math.max(explicit ? 1 : 8, input.fontSizePx);
  const weight = input.fontWeight ?? 700;
  const lineHeight = input.lineHeight === undefined ? 1.2 : Math.max(0.7, Math.min(2.4, input.lineHeight));
  const maxWidthPx = Math.max(explicit ? 1 : 32, input.maxWidthPx);
  const letterSpacingEm = parseLetterSpacingEm(input.letterSpacing);
  const mu = input.mu ?? fontSizePx / 4.8;
  const padX = (input.paddingXMu ?? 0) * mu;
  const padY = (input.paddingYMu ?? 0) * mu;
  const innerMaxW = Math.max(explicit ? 1 : 16, maxWidthPx - padX * 2);

  const ctx = getMeasureCtx();
  let useCanvas = false;
  if (ctx) {
    try {
      const family = input.fontFamily || 'Inter, system-ui, sans-serif';
      ctx.font = `${weight} ${Math.round(fontSizePx)}px ${family}`;
      if (explicit && input.fontStyle) ctx.font = `${input.fontStyle} ${weight} ${Math.round(fontSizePx)}px ${family}`;
      if ('fontStretch' in ctx) (ctx as unknown as { fontStretch: string }).fontStretch = explicit && input.fontStretch ? input.fontStretch : 'normal';
      // jsdom without node-canvas returns 0 for measureText unless mocked/canvas-backed
      useCanvas = ctx.measureText('M').width > 0;
    } catch {
      useCanvas = false;
    }
  }

  const measure = (text: string): number => {
    if (useCanvas && ctx) {
      return ctx.measureText(text).width + Math.max(0, text.length - 1) * letterSpacingEm * fontSizePx;
    }
    const fallback = estimateWordWidthPx(text, fontSizePx, weight, letterSpacingEm);
    const stretch = explicit && input.fontStretch?.endsWith('%') ? Number.parseFloat(input.fontStretch) / 100 : 1;
    return fallback * (Number.isFinite(stretch) ? stretch : 1);
  };

  let rawClean = input.text || 'Text';
  if (explicit && input.textCase === 'uppercase') rawClean = rawClean.toUpperCase();
  else if (explicit && input.textCase === 'lowercase') rawClean = rawClean.toLowerCase();
  else if (explicit && input.textCase === 'capitalize') rawClean = rawClean.replace(/\S+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1));
  const paragraphs = splitStyledTextLines(rawClean)
    .map((s: string) => stripStyledTextMarkup(s).trim())
    .filter((s: string, _idx: number, arr: string[]) => explicit || s.length > 0 || arr.length === 1);

  const lines: string[] = [];
  let maxLineW = 0;
  let widestWord = '', widestWordPx = 0;

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/).filter(Boolean);
    let current = '';
    for (const word of words) {
      const wordWidth = measure(word);
      if (wordWidth > widestWordPx) { widestWord = word; widestWordPx = wordWidth; }
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= innerMaxW || !current) {
        current = candidate;
      } else {
        lines.push(current);
        maxLineW = Math.max(maxLineW, measure(current));
        current = word;
      }
    }
    if (current) {
      lines.push(current);
      maxLineW = Math.max(maxLineW, measure(current));
    }
  }

  if (lines.length === 0) {
    lines.push('Text');
    maxLineW = measure('Text');
  }

  const contentHeightPx = lines.length * fontSizePx * lineHeight;
  const contentWidthPx = Math.min(innerMaxW, Math.max(fontSizePx * 0.6, maxLineW));
  const widthPx = input.hugContent ? contentWidthPx + padX * 2 : maxWidthPx;
  // Phase B (Bug 2): guarantee >=0.25em total ascender/descender headroom even when
  // lineHeight is squeezed - previously only 0.6mu flat (~0.12em at 5mu) when no padding.
  const headroomPx = Math.max(padY === 0 ? mu * 0.6 : 0, fontSizePx * 0.25); // once per box, not per line
  const heightPx = contentHeightPx + padY * 2 + headroomPx;

  return {
    widthPx,
    heightPx,
    contentWidthPx,
    contentHeightPx,
    lineCount: lines.length,
    lines,
    innerWidthPx: innerMaxW,
    widestWord, widestWordPx,
    midWordBreak: widestWordPx > innerMaxW + 0.5,
  };
}

/** CSS rounds oversized radii to half the box height; Canvas must use the same clamp. */
export function clampTextBoxRadius(radius: number | undefined, boxHeight: number): number { return Math.max(0, Math.min(radius ?? 12, boxHeight / 2)); }

/** Shared DOM/Canvas metric anchors: value and wrapped label are one measured stack. */
export function metricTextGeometry(fontPx: number, labelLines: number, mu: number): { totalPx: number; valueY: number; labelY: number; labelLinePx: number; gapPx: number } {
  const valueH = fontPx * 0.98, labelLinePx = mu * 3.1 * 1.2, gapPx = labelLines ? mu * 1.1 : 0;
  const totalPx = valueH + gapPx + labelLines * labelLinePx;
  return { totalPx, valueY: -totalPx / 2 + valueH / 2, labelY: -totalPx / 2 + valueH + gapPx + labelLinePx / 2, labelLinePx, gapPx };
}
