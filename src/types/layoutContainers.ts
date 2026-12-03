/**
 * Blueprint Pillar 2 / R1 — auto-layout containers.
 *
 * Pure geometry with no imports, so the schema module can call it during normalization without an
 * import cycle. All units are stage percent (0–100). `x`/`y` are layer centres, as everywhere else in
 * the engine; a box spans `x ± widthPct/2` and `y ± heightPct/2`.
 *
 * Scope of this increment: containers are fixed-size boxes (their own `widthPct` and `heightScale`).
 * Hug-content sizing is not implemented. When children do not fit, they shrink proportionally and
 * the result says so; they are never silently clipped.
 */

export type LayoutMode = 'row' | 'column' | 'stack' | 'grid';
export type LayoutJustify = 'start' | 'center' | 'end' | 'between';
export type LayoutAlign = 'start' | 'center' | 'end';

export interface LayoutOptions {
  mode: LayoutMode;
  /** Space between neighbouring children, in stage percent. */
  gapPct: number;
  /** Inset from the container edge on every side, in stage percent. */
  paddingPct: number;
  /** Main-axis placement for row and column (ignored by stack and grid, and by fillWidth rows). */
  justify: LayoutJustify;
  /** Cross-axis placement. For a row this is vertical; for a column it is horizontal. */
  align: LayoutAlign;
  /** Grid only: number of columns. */
  columns: number;
  /** Row only: stretch children so they fill the inner width. */
  fillWidth: boolean;
}

export interface LayoutBox {
  x: number;
  y: number;
  widthPct: number;
  heightPct: number;
}

export interface LayoutItem {
  id: string;
  widthPct: number;
  heightPct: number;
}

export interface LayoutPlacement {
  x: number;
  y: number;
  widthPct: number;
  heightPct: number;
}

export interface LayoutResult {
  placements: Record<string, LayoutPlacement>;
  /** True when any child was shrunk to fit the container. */
  shrunk: boolean;
}

const EPS = 1e-9;

/** Places children inside a container box. Deterministic: the same inputs always give the same output. */
export function layoutItemsInBox(container: LayoutBox, options: LayoutOptions, items: LayoutItem[]): LayoutResult {
  const placements: Record<string, LayoutPlacement> = {};
  if (items.length === 0) return { placements, shrunk: false };

  const pad = Math.max(0, options.paddingPct);
  const innerW = Math.max(0, container.widthPct - 2 * pad);
  const innerH = Math.max(0, container.heightPct - 2 * pad);
  const left = container.x - container.widthPct / 2 + pad;
  const top = container.y - container.heightPct / 2 + pad;
  const gap = Math.max(0, options.gapPct);
  const n = items.length;
  // Working copies: sizes may change (fill or shrink); the input is never mutated.
  const sized = items.map((item) => ({ id: item.id, w: Math.max(0, item.widthPct), h: Math.max(0, item.heightPct) }));
  let shrunk = false;

  const crossOffset = (align: LayoutAlign, space: number, size: number): number =>
    align === 'start' ? size / 2 : align === 'end' ? space - size / 2 : space / 2;

  if (options.mode === 'row' || options.mode === 'column') {
    const isRow = options.mode === 'row';
    const mainSpace = isRow ? innerW : innerH;
    const crossSpace = isRow ? innerH : innerW;
    const sumMain = sized.reduce((s, item) => s + (isRow ? item.w : item.h), 0);
    const gapTotal = gap * (n - 1);
    const available = Math.max(0, mainSpace - gapTotal);

    if (options.fillWidth && isRow && sumMain > EPS) {
      const scale = available / sumMain;
      for (const item of sized) { item.w *= scale; item.h *= scale; }
    } else if (sumMain > available + EPS && sumMain > EPS) {
      const scale = available / sumMain;
      shrunk = true;
      for (const item of sized) { item.w *= scale; item.h *= scale; }
    }

    const usedMain = sized.reduce((s, item) => s + (isRow ? item.w : item.h), 0) + gapTotal;
    const free = Math.max(0, mainSpace - usedMain);
    let spacing = gap;
    let cursor = 0;
    if (!(options.fillWidth && isRow)) {
      if (options.justify === 'center') cursor = free / 2;
      else if (options.justify === 'end') cursor = free;
      else if (options.justify === 'between' && n > 1) spacing = gap + free / (n - 1);
    }
    for (const item of sized) {
      const main = isRow ? item.w : item.h;
      const cross = isRow ? item.h : item.w;
      const centreMain = cursor + main / 2;
      const centreCross = crossOffset(options.align, crossSpace, cross);
      placements[item.id] = isRow
        ? { x: left + centreMain, y: top + centreCross, widthPct: item.w, heightPct: item.h }
        : { x: left + centreCross, y: top + centreMain, widthPct: item.w, heightPct: item.h };
      cursor += main + spacing;
    }
    return { placements, shrunk };
  }

  if (options.mode === 'stack') {
    for (const item of sized) {
      const cx = left + crossOffset(options.align, innerW, item.w);
      const cy = top + crossOffset(options.justify === 'end' ? 'end' : options.justify === 'start' ? 'start' : 'center', innerH, item.h);
      placements[item.id] = { x: cx, y: cy, widthPct: item.w, heightPct: item.h };
    }
    return { placements, shrunk };
  }

  // grid
  const cols = Math.min(6, Math.max(1, Math.round(options.columns)));
  const rows = Math.ceil(n / cols);
  const cellW = Math.max(0, (innerW - gap * (cols - 1)) / cols);
  const cellH = Math.max(0, (innerH - gap * (rows - 1)) / rows);
  sized.forEach((item, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const fit = Math.min(1, item.w > EPS ? cellW / item.w : 1, item.h > EPS ? cellH / item.h : 1);
    if (fit < 1 - EPS) shrunk = true;
    const w = item.w * fit;
    const h = item.h * fit;
    const cellLeft = left + col * (cellW + gap);
    const cellTop = top + row * (cellH + gap);
    const cx = cellLeft + crossOffset(options.align, cellW, w);
    const cy = cellTop + cellH / 2;
    placements[item.id] = { x: cx, y: cy, widthPct: w, heightPct: h };
  });
  return { placements, shrunk };
}

export interface LayoutSizingInput {
  kind: string;
  text?: string;
  fontSizeMu?: number;
  textRole?: string;
  widthPct?: number;
  heightScale?: number;
}

/**
 * Height estimate in stage percent for a child or container. Text uses the same line-count model as the
 * safe-zone engine. Other kinds are sized square in pixels. This is an estimate for layout only;
 * safe-zone and lint checks still measure the real box.
 */
export function estimateLayoutHeightPct(layer: LayoutSizingInput, aspect: { width: number; height: number }): number {
  const W = aspect.width;
  const H = aspect.height;
  const mu = Math.min(W, H) / 100;
  const widthPx = (Math.max(0.5, Math.min(96, layer.widthPct || 40)) / 100) * W;
  const hs = Math.max(0.1, Math.min(3, layer.heightScale || 1));
  let heightPx: number;
  if (layer.kind === 'text') {
    const fontPx = (layer.fontSizeMu || 4.8) * mu;
    const charsPerLine = Math.max(6, Math.max(100, widthPx) / Math.max(5.5, fontPx * 0.53));
    const segments = (layer.text || 'Text').replace(/[*~]/g, '').split('/').map((s) => s.trim()).filter(Boolean);
    const lines = segments.length === 0 ? 1 : segments.reduce((sum, seg) => sum + Math.max(1, Math.ceil(seg.length / charsPerLine)), 0);
    const lineH = layer.textRole === 'subtitle' || layer.textRole === 'caption' ? 1.38 : 1.2;
    heightPx = (lines * fontPx * lineH + mu * 1.2) * hs;
  } else {
    heightPx = widthPx * hs;
  }
  return (heightPx / H) * 100;
}
