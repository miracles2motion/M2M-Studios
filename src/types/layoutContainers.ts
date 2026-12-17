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
export type LayoutAlign = 'start' | 'center' | 'end' | 'stretch';
export type LayoutSelfAlign = 'auto' | LayoutAlign;
export interface LayoutSpacing { top?: number; right?: number; bottom?: number; left?: number; unit?: 'pct' | 'mu' }
/** Milestone B (Phase 5 item 10): per-axis container sizing. */
export type LayoutAxisMode = 'fixed' | 'hug' | 'fill';

export interface LayoutOptions {
  mode: LayoutMode;
  /** Space between neighbouring children, in stage percent. */
  gapPct: number;
  /** Inset from the container edge on every side, in stage percent. */
  paddingPct: number;
  paddingXPct?: number;
  paddingYPct?: number;
  padding?: LayoutSpacing;
  /** Pixels per layout mu expressed as stage percent on each axis (normalizer supplies these). */
  muXPct?: number;
  muYPct?: number;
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
  layoutWeight?: number;
  alignSelf?: LayoutSelfAlign;
  margin?: LayoutSpacing;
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

export function resolveLayoutPadding(box: LayoutBox, options: LayoutOptions): { top: number; right: number; bottom: number; left: number } {
  const legacy = Math.max(0, options.paddingPct ?? 0);
  const x = options.paddingXPct === undefined ? undefined : box.widthPct * options.paddingXPct / 100;
  const y = options.paddingYPct === undefined ? undefined : box.heightPct * options.paddingYPct / 100;
  const px = (v: number) => options.padding?.unit === 'mu' ? v * (options.muXPct ?? 1) : box.widthPct * v / 100;
  const py = (v: number) => options.padding?.unit === 'mu' ? v * (options.muYPct ?? 1) : box.heightPct * v / 100;
  return { top: options.padding?.top !== undefined ? py(options.padding.top) : y ?? legacy, right: options.padding?.right !== undefined ? px(options.padding.right) : x ?? legacy, bottom: options.padding?.bottom !== undefined ? py(options.padding.bottom) : y ?? legacy, left: options.padding?.left !== undefined ? px(options.padding.left) : x ?? legacy };
}

function margins(item: LayoutItem, options: LayoutOptions, box: LayoutBox): { top: number; right: number; bottom: number; left: number } {
  const m = item.margin; const unit = m?.unit ?? 'pct';
  const x = (v = 0) => unit === 'mu' ? v * (options.muXPct ?? 1) : box.widthPct * v / 100;
  const y = (v = 0) => unit === 'mu' ? v * (options.muYPct ?? 1) : box.heightPct * v / 100;
  return { top: y(m?.top), right: x(m?.right), bottom: y(m?.bottom), left: x(m?.left) };
}

/** Places children inside a container box. Deterministic: the same inputs always give the same output. */
export function layoutItemsInBox(container: LayoutBox, options: LayoutOptions, items: LayoutItem[]): LayoutResult {
  const placements: Record<string, LayoutPlacement> = {};
  if (items.length === 0) {
    const pad0 = resolveLayoutPadding(container, options);
    const hugW0 = options.widthMode === 'hug' || (options.widthMode === undefined && options.sizing === 'hug');
    const hugH0 = options.heightMode === 'hug' || (options.heightMode === undefined && options.sizing === 'hug');
    return {
      placements,
      shrunk: false,
      computedBox: hugW0 || hugH0
        ? {
            widthPct: hugW0 ? Math.min(96, pad0.left + pad0.right) : container.widthPct,
            heightPct: hugH0 ? Math.min(96, pad0.top + pad0.bottom) : container.heightPct,
          }
        : undefined,
    };
  }

  const edges = resolveLayoutPadding(container, options);
  const padX = edges.left + edges.right, padY = edges.top + edges.bottom;
  const gap = Math.max(0, options.gapPct);
  const n = items.length;
  // Working copies: sizes may change (fill or shrink); the input is never mutated.
  const sized = items.map((item) => ({ id: item.id, w: Math.max(0, item.widthPct), h: Math.max(0, item.heightPct) }));
  const itemMargins = new Map(items.map((item) => [item.id, margins(item, options, container)]));
  const outerW = (item: typeof sized[number]) => item.w + itemMargins.get(item.id)!.left + itemMargins.get(item.id)!.right;
  const outerH = (item: typeof sized[number]) => item.h + itemMargins.get(item.id)!.top + itemMargins.get(item.id)!.bottom;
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
      hugBoxW = Math.min(96, sized.reduce((s, item) => s + outerW(item), 0) + gap * (n - 1) + padX);
      hugBoxH = Math.min(96, Math.max(...sized.map(outerH), 0) + padY);
    } else if (options.mode === 'column') {
      hugBoxW = Math.min(96, Math.max(...sized.map(outerW), 0) + padX);
      hugBoxH = Math.min(96, sized.reduce((s, item) => s + outerH(item), 0) + gap * (n - 1) + padY);
    } else if (options.mode === 'stack') {
      hugBoxW = Math.min(96, Math.max(...sized.map(outerW), 0) + padX);
      hugBoxH = Math.min(96, Math.max(...sized.map(outerH), 0) + padY);
    } else {
      const cols = Math.min(6, Math.max(1, Math.round(options.columns)));
      const rows = Math.ceil(n / cols);
      const maxW = Math.max(...sized.map(outerW), 0);
      const maxH = Math.max(...sized.map(outerH), 0);
      hugBoxW = Math.min(96, cols * maxW + Math.max(0, cols - 1) * gap + padX);
      hugBoxH = Math.min(96, rows * maxH + Math.max(0, rows - 1) * gap + padY);
    }
    if (hugW) containerW = hugBoxW;
    else if (fillW) containerW = 96;
    if (hugH) containerH = hugBoxH;
    else if (fillH) containerH = 96;
  } else if (options.sizing === 'hug') {
    if (options.mode === 'row') {
      containerW = Math.min(96, sized.reduce((s, item) => s + outerW(item), 0) + gap * (n - 1) + padX);
      containerH = Math.min(96, Math.max(...sized.map(outerH), 0) + padY);
    } else if (options.mode === 'column') {
      containerW = Math.min(96, Math.max(...sized.map(outerW), 0) + padX);
      containerH = Math.min(96, sized.reduce((s, item) => s + outerH(item), 0) + gap * (n - 1) + padY);
    } else if (options.mode === 'stack') {
      containerW = Math.min(96, Math.max(...sized.map(outerW), 0) + padX);
      containerH = Math.min(96, Math.max(...sized.map(outerH), 0) + padY);
    } else {
      const cols = Math.min(6, Math.max(1, Math.round(options.columns)));
      const rows = Math.ceil(n / cols);
      const maxW = Math.max(...sized.map(outerW), 0);
      const maxH = Math.max(...sized.map(outerH), 0);
      containerW = Math.min(96, cols * maxW + Math.max(0, cols - 1) * gap + padX);
      containerH = Math.min(96, rows * maxH + Math.max(0, rows - 1) * gap + padY);
    }
  }
  const hugActive = hugW || hugH || fillW || fillH || options.sizing === 'hug';
  const computedBox = hugActive ? { widthPct: containerW, heightPct: containerH } : undefined;

  const innerW = Math.max(0, containerW - padX);
  const innerH = Math.max(0, containerH - padY);
  const left = container.x - containerW / 2 + edges.left;
  const top = container.y - containerH / 2 + edges.top;

  const crossOffset = (align: LayoutAlign, space: number, size: number): number =>
    align === 'start' ? size / 2 : align === 'end' ? space - size / 2 : space / 2;

  if (options.mode === 'row' || options.mode === 'column') {
    const isRow = options.mode === 'row';
    const mainSpace = isRow ? innerW : innerH;
    const crossSpace = isRow ? innerH : innerW;
    const gapTotal = gap * (n - 1);
    const margin = (item: typeof sized[number]) => margins(items.find((value) => value.id === item.id)!, options, container);
    const weight = (item: typeof sized[number]) => items.find((value) => value.id === item.id)?.layoutWeight ?? 0;
    const totalWeight = sized.reduce((sum, item) => sum + weight(item), 0);
    const mainMargins = sized.reduce((sum, item) => sum + (isRow ? margin(item).left + margin(item).right : margin(item).top + margin(item).bottom), 0);
    const fixedSize = sized.reduce((sum, item) => sum + (weight(item) > 0 ? 0 : isRow ? item.w : item.h), 0);
    const fixed = mainMargins + fixedSize;
    const available = Math.max(0, mainSpace - gapTotal - fixed);
    if (totalWeight > 0) {
      if (fixed > mainSpace - gapTotal + EPS) { shrunk = true; const factor = fixedSize > EPS ? Math.max(0, mainSpace - gapTotal - mainMargins) / fixedSize : 0; for (const item of sized) if (weight(item) <= 0) { if (isRow) item.w *= factor; else item.h *= factor; } }
      for (const item of sized) if (weight(item) > 0) { if (isRow) item.w = available * weight(item) / totalWeight; else item.h = available * weight(item) / totalWeight; }
    } else if (options.fillWidth && isRow && fixedSize > EPS) {
      const factor = Math.max(0, mainSpace - gapTotal - mainMargins) / fixedSize; for (const item of sized) item.w *= factor;
    } else if (fixed > mainSpace - gapTotal + EPS && fixedSize > EPS) {
      shrunk = true; const factor = Math.max(0, mainSpace - gapTotal - mainMargins) / fixedSize; for (const item of sized) { if (isRow) item.w *= factor; else item.h *= factor; }
    }
    const usedMain = sized.reduce((sum, item) => sum + (isRow ? item.w + margin(item).left + margin(item).right : item.h + margin(item).top + margin(item).bottom), 0) + gapTotal;
    const free = Math.max(0, mainSpace - usedMain);
    let spacing = gap; let cursor = 0;
    if (!(options.fillWidth && isRow) && totalWeight <= 0) {
      if (options.justify === 'center') cursor = free / 2;
      else if (options.justify === 'end') cursor = free;
      else if (options.justify === 'between' && n > 1) spacing = gap + free / (n - 1);
    }
    for (const item of sized) {
      const m = margin(item); const align = items.find((value) => value.id === item.id)?.alignSelf ?? 'auto'; const effective = align === 'auto' ? options.align : align;
      const crossMargin = isRow ? m.top + m.bottom : m.left + m.right;
      const crossAvailable = Math.max(0, crossSpace - crossMargin);
      if (effective === 'stretch') { if (isRow) item.h = crossAvailable; else item.w = crossAvailable; }
      if (effective !== 'stretch' && (isRow ? item.h > crossAvailable : item.w > crossAvailable)) { shrunk = true; if (isRow) item.h = crossAvailable; else item.w = crossAvailable; }
      const main = isRow ? item.w : item.h; const cross = isRow ? item.h : item.w;
      const centreMain = cursor + (isRow ? m.left : m.top) + main / 2;
      const centreCross = (isRow ? m.top : m.left) + crossOffset(effective, crossAvailable, cross);
      placements[item.id] = isRow ? { x: left + centreMain, y: top + centreCross, widthPct: item.w, heightPct: item.h } : { x: left + centreCross, y: top + centreMain, widthPct: item.w, heightPct: item.h };
      cursor += main + (isRow ? m.left + m.right : m.top + m.bottom) + spacing;
    }
    return { placements, shrunk, computedBox };
  }

  if (options.mode === 'stack') {
    const maxWeight = Math.max(0, ...items.map((item) => item.layoutWeight ?? 0));
    for (const item of sized) {
      const m = margins(items.find((value) => value.id === item.id)!, options, container); const align = items.find((value) => value.id === item.id)?.alignSelf ?? 'auto'; const effective = align === 'auto' ? options.align : align; if (effective === 'stretch') { item.w = Math.max(0, innerW - m.left - m.right); item.h = Math.max(0, innerH - m.top - m.bottom); } else { const availableW = Math.max(0, innerW - m.left - m.right), availableH = Math.max(0, innerH - m.top - m.bottom); const weight = items.find((value) => value.id === item.id)?.layoutWeight ?? 0; if (weight > 0 && maxWeight > 0) { const factor = weight / maxWeight; const fit = Math.min(1, item.w > 0 ? availableW / item.w : 1, item.h > 0 ? availableH / item.h : 1); item.w *= factor * fit; item.h *= factor * fit; if (fit < 1) shrunk = true; } else if (item.w > availableW || item.h > availableH) { shrunk = true; item.w = Math.min(item.w, availableW); item.h = Math.min(item.h, availableH); } }
      const cx = left + m.left + crossOffset(effective, Math.max(0, innerW - m.left - m.right), item.w);
      const cy = top + m.top + crossOffset(options.justify === 'end' ? 'end' : options.justify === 'start' ? 'start' : 'center', Math.max(0, innerH - m.top - m.bottom), item.h);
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
