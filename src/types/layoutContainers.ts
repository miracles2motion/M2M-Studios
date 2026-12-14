/**
 * Blueprint Pillar 2 / R1 — auto-layout containers.
 *
 * Pure geometry. Its only imports are type-only or the pure `layerBoxModel` module, so the schema module can
 * call it during normalization without a runtime import cycle. All units are stage percent (0–100). `x`/`y` are layer centres, as everywhere else in
 * the engine; a box spans `x ± widthPct/2` and `y ± heightPct/2`.
 *
 * Supports both `'fixed'` (children shrink proportionally if they overflow) and `'hug'`
 * (container expands up to 96% stage bounds to wrap children cleanly).
 */

import type { StageLayer } from './motionDoc';
import { unscaledLayerBoxPx, type TextBoxTypography } from './layerBoxModel';

export type LayoutMode = 'row' | 'column' | 'stack' | 'grid';
export type LayoutJustify = 'start' | 'center' | 'end' | 'between';
export type LayoutAlign = 'start' | 'center' | 'end';
/** Milestone B (Phase 5 item 10): per-axis container sizing. */
export type LayoutAxisMode = 'fixed' | 'hug' | 'fill';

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
  /** Optional sizing mode: 'fixed' (default) keeps container bounds; 'hug' expands to wrap children. */
  sizing?: 'fixed' | 'hug';
  /** Per-axis sizing override. Absent (either axis) = legacy `sizing` behavior for that axis. */
  widthMode?: LayoutAxisMode;
  heightMode?: LayoutAxisMode;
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
  /** Hug-content computed container dimensions when `sizing === 'hug'`. */
  computedBox?: { widthPct: number; heightPct: number };
}

const EPS = 1e-9;

/** Places children inside a container box. Deterministic: the same inputs always give the same output. */
export function layoutItemsInBox(container: LayoutBox, options: LayoutOptions, items: LayoutItem[]): LayoutResult {
  const placements: Record<string, LayoutPlacement> = {};
  if (items.length === 0) {
    const pad0 = Math.max(0, options.paddingPct);
    const hugW0 = options.widthMode === 'hug' || (options.widthMode === undefined && options.sizing === 'hug');
    const hugH0 = options.heightMode === 'hug' || (options.heightMode === undefined && options.sizing === 'hug');
    return {
      placements,
      shrunk: false,
      computedBox: hugW0 || hugH0
        ? {
            widthPct: hugW0 ? Math.min(96, 2 * pad0) : container.widthPct,
            heightPct: hugH0 ? Math.min(96, 2 * pad0) : container.heightPct,
          }
        : undefined,
    };
  }

  const pad = Math.max(0, options.paddingPct);
  const gap = Math.max(0, options.gapPct);
  const n = items.length;
  // Working copies: sizes may change (fill or shrink); the input is never mutated.
  const sized = items.map((item) => ({ id: item.id, w: Math.max(0, item.widthPct), h: Math.max(0, item.heightPct) }));
  let shrunk = false;

  let containerW = container.widthPct;
  let containerH = container.heightPct;
  /* Milestone B (Phase 5 item 10): per-axis hug. `widthMode`/`heightMode`
     override the legacy `sizing` flag for their own axis only; when neither
     is set the legacy branch below runs unchanged. */
  const hugW = options.widthMode === 'hug' || (options.widthMode === undefined && options.sizing === 'hug');
  const hugH = options.heightMode === 'hug' || (options.heightMode === undefined && options.sizing === 'hug');
  const fillW = options.widthMode === 'fill';
  const fillH = options.heightMode === 'fill';
  if (hugW || hugH || fillW || fillH) {
    let hugBoxW = containerW;
    let hugBoxH = containerH;
    if (options.mode === 'row') {
      hugBoxW = Math.min(96, sized.reduce((s, item) => s + item.w, 0) + gap * (n - 1) + 2 * pad);
      hugBoxH = Math.min(96, Math.max(...sized.map((item) => item.h), 0) + 2 * pad);
    } else if (options.mode === 'column') {
      hugBoxW = Math.min(96, Math.max(...sized.map((item) => item.w), 0) + 2 * pad);
      hugBoxH = Math.min(96, sized.reduce((s, item) => s + item.h, 0) + gap * (n - 1) + 2 * pad);
    } else if (options.mode === 'stack') {
      hugBoxW = Math.min(96, Math.max(...sized.map((item) => item.w), 0) + 2 * pad);
      hugBoxH = Math.min(96, Math.max(...sized.map((item) => item.h), 0) + 2 * pad);
    } else {
      const cols = Math.min(6, Math.max(1, Math.round(options.columns)));
      const rows = Math.ceil(n / cols);
      const maxW = Math.max(...sized.map((item) => item.w), 0);
      const maxH = Math.max(...sized.map((item) => item.h), 0);
      hugBoxW = Math.min(96, cols * maxW + Math.max(0, cols - 1) * gap + 2 * pad);
      hugBoxH = Math.min(96, rows * maxH + Math.max(0, rows - 1) * gap + 2 * pad);
    }
    if (hugW) containerW = hugBoxW;
    else if (fillW) containerW = 96;
    if (hugH) containerH = hugBoxH;
    else if (fillH) containerH = 96;
  } else if (options.sizing === 'hug') {
    if (options.mode === 'row') {
      containerW = Math.min(96, sized.reduce((s, item) => s + item.w, 0) + gap * (n - 1) + 2 * pad);
      containerH = Math.min(96, Math.max(...sized.map((item) => item.h), 0) + 2 * pad);
    } else if (options.mode === 'column') {
      containerW = Math.min(96, Math.max(...sized.map((item) => item.w), 0) + 2 * pad);
      containerH = Math.min(96, sized.reduce((s, item) => s + item.h, 0) + gap * (n - 1) + 2 * pad);
    } else if (options.mode === 'stack') {
      containerW = Math.min(96, Math.max(...sized.map((item) => item.w), 0) + 2 * pad);
      containerH = Math.min(96, Math.max(...sized.map((item) => item.h), 0) + 2 * pad);
    } else {
      const cols = Math.min(6, Math.max(1, Math.round(options.columns)));
      const rows = Math.ceil(n / cols);
      const maxW = Math.max(...sized.map((item) => item.w), 0);
      const maxH = Math.max(...sized.map((item) => item.h), 0);
      containerW = Math.min(96, cols * maxW + Math.max(0, cols - 1) * gap + 2 * pad);
      containerH = Math.min(96, rows * maxH + Math.max(0, rows - 1) * gap + 2 * pad);
    }
  }
  const hugActive = hugW || hugH || fillW || fillH || options.sizing === 'hug';
  const computedBox = hugActive ? { widthPct: containerW, heightPct: containerH } : undefined;

  const innerW = Math.max(0, containerW - 2 * pad);
  const innerH = Math.max(0, containerH - 2 * pad);
  const left = container.x - containerW / 2 + pad;
  const top = container.y - containerH / 2 + pad;

  const crossOffset = (align: LayoutAlign, space: number, size: number): number =>
    align === 'start' ? size / 2 : align === 'end' ? space - size / 2 : space / 2;

  if (options.mode === 'row' || options.mode === 'column') {
    const isRow = options.mode === 'row';
    const mainSpace = isRow ? innerW : innerH;
    const crossSpace = isRow ? innerH : innerW;
    const sumMain = sized.reduce((s, item) => s + (isRow ? item.w : item.h), 0);
    const gapTotal = gap * (n - 1);
    const available = Math.max(0, mainSpace - gapTotal);

    // Scale only the main axis. Scaling the cross axis too (the old code) made a short column shrink its
    // widths below the 0.5% schema minimum, which broke the document on the next bounds fit.
    const scaleMain = (scale: number) => { for (const item of sized) { if (isRow) item.w *= scale; else item.h *= scale; } };
    if (options.fillWidth && isRow && sumMain > EPS) {
      scaleMain(available / sumMain);
    } else if (sumMain > available + EPS && sumMain > EPS) {
      shrunk = true;
      scaleMain(available / sumMain);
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
    return { placements, shrunk, computedBox };
  }

  if (options.mode === 'stack') {
    for (const item of sized) {
      const cx = left + crossOffset(options.align, innerW, item.w);
      const cy = top + crossOffset(options.justify === 'end' ? 'end' : options.justify === 'start' ? 'start' : 'center', innerH, item.h);
      placements[item.id] = { x: cx, y: cy, widthPct: item.w, heightPct: item.h };
    }
    return { placements, shrunk, computedBox };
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
  return { placements, shrunk, computedBox };
}

/**
 * Height estimate in stage percent for a child or container. It uses the same unscaled box model as the
 * bounds module (`layerBoxModel.ts`), so a container's size matches what the bounds check measures.
 * Vector children fall back to the generic box here, because their ink path needs the paper module. The
 * bounds check still measures them from the real path.
 */
export function estimateLayoutHeightPct(
  layer: Pick<StageLayer, 'kind'> & Partial<StageLayer>,
  aspect: { width: number; height: number },
  typography?: TextBoxTypography
): number {
  const { heightPx } = unscaledLayerBoxPx(layer as StageLayer, aspect.width, aspect.height, typography);
  return (heightPx / aspect.height) * 100;
}
