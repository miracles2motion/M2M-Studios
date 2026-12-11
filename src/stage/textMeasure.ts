import { stripStyledTextMarkup } from '../text/styledTextMarkup';

export interface MeasureTextBoxInput {
  text: string;
  fontSizePx: number;
  fontWeight?: number;
  fontFamily?: string;
  letterSpacing?: string;
  lineHeight?: number;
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

/**
 * Shared intrinsic text measurement engine used by layerBoxModel, autoLayout, safeZoneEngine,
 * StageViewport, and videoExportEngine. Uses Canvas2D glyph metrics in browser/jsdom and
 * calibrated per-glyph fallback in pure Node CLI checks.
 */
export function measureTextBox(input: MeasureTextBoxInput): MeasuredTextBox {
  const fontSizePx = Math.max(8, input.fontSizePx);
  const weight = input.fontWeight ?? 700;
  const lineHeight = Math.max(0.85, input.lineHeight ?? 1.2);
  const maxWidthPx = Math.max(32, input.maxWidthPx);
  const letterSpacingEm = parseLetterSpacingEm(input.letterSpacing);
  const mu = input.mu ?? fontSizePx / 4.8;
  const padX = (input.paddingXMu ?? 0) * mu;
  const padY = (input.paddingYMu ?? 0) * mu;
  const innerMaxW = Math.max(16, maxWidthPx - padX * 2);

  const ctx = getMeasureCtx();
  let useCanvas = false;
  if (ctx) {
    try {
      ctx.font = `${weight} ${Math.round(fontSizePx)}px ${input.fontFamily || 'Inter, system-ui, sans-serif'}`;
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
    return estimateWordWidthPx(text, fontSizePx, weight, letterSpacingEm);
  };

  const rawClean = stripStyledTextMarkup(input.text || 'Text');
  const paragraphs = rawClean
    .split('/')
    .map((s: string) => s.trim())
    .filter((s: string, _idx: number, arr: string[]) => s.length > 0 || arr.length === 1);

  const lines: string[] = [];
  let maxLineW = 0;

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/).filter(Boolean);
    let current = '';
    for (const word of words) {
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
  };
}
