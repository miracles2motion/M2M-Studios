/**
 * Phase 1 (v0.13) — Semantic Layout Compiler.
 *
 * Compiles a declarative SceneTree into native MotionDoc layers for the
 * active orientation. Deterministic: same tree + same doc + same aspect →
 * byte-identical layers (Gate 1).
 *
 * Pipeline: safe chrome insets → flex layout axis (measured text heights,
 * optical fitter binary search) → emit layers → (Camera-Safe Framing Lock
 * runs afterwards via `enforceCameraSafe`).
 */
import {
  resolvePixelDimensions,
  type AspectRatio,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import { estimateLayoutHeightPct } from '../types/layoutContainers';
import { measureTextBox, type MeasuredTextBox } from '../stage/textMeasure';
import { parseVectorViewBox } from '../vector/viewBox';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import {
  isHeroishSceneNode,
  isLandscapeOrientation,
  isPortraitOrientation,
  orientationAspect,
  parseSceneTree,
  type SceneAlign,
  type SceneGap,
  type SceneNode,
  type SceneStageRoot,
  type SceneTextNode,
  type TypeScaleLabel,
} from './sceneTree';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Gap sizes in stage-percent (main-axis spacing between siblings). */
const SPACING_PCT: Record<SceneGap, number> = { none: 0, tight: 1.5, normal: 2.5, relaxed: 4, airy: 6 };

/** Padding sizes in stage-percent (inset inside a box). */
const PADDING_PCT: Record<SceneGap, number> = { none: 0, tight: 1.5, normal: 2.5, relaxed: 4, airy: 6 };

/** Smallest flex slot the compiler will emit (%). */
const MIN_SLOT = 6;

/** Default mu scale: [body, subtitle, headline, display]. */
const DEFAULT_TYPE_SCALE = [3.4, 4.4, 7.2, 10.5] as const;

const MU_FLOOR = 1.4;
const MU_CEIL = 18;

export interface CompileContext {
  aspectRatio: string;
  doc: MotionDoc;
  beatId: string;
  /** 1-based beat number for global-chrome beatRange clearance. */
  beatNumber?: number;
  skill?: TasteSkillSpec;
  /** Stage pixel width for text measuring (defaults per orientation, 1080p). */
  stageWidthPx?: number;
}

export interface FitTextResult {
  fontSizeMu: number;
  widthPct: number;
  lineCount: number;
  lines: string[];
  /** Hit the1.4mu floor without fitting the longest word. */
  floorHit: boolean;
  /** Would break mid-word at the emitted size. */
  midWordBreak: boolean;
}

export interface CompileResult {
  layers: StageLayer[];
  diagnostics: string[];
  fits: Record<string, FitTextResult>;
}

interface Emitter {
  layers: StageLayer[];
  diagnostics: string[];
  fits: Record<string, FitTextResult>;
  z: number;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Slot {
  node: SceneNode;
  rect: Rect;
}

type MainAxis = 'row' | 'column';

/* ------------------------------------------------------------------ */
/* Type scale + optical fitter                                         */
/* ------------------------------------------------------------------ */

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** typeScale → fontSizeMu (skill scale wins; portrait display sizes step down). */
export function resolveTypeScaleMu(
  typeScale: TypeScaleLabel,
  orientation: string,
  skillScale?: readonly number[],
): number {
  const scale = skillScale && skillScale.length >= 4 ? skillScale : DEFAULT_TYPE_SCALE;
  const base: Record<TypeScaleLabel, number> = {
    display: scale[3],
    headline: scale[2],
    title: round1(scale[2] * 0.75),
    subtitle: scale[1],
    body: scale[0],
    mono: scale[0],
    caption: round1(scale[0] * 0.65),
  };
  const portrait = isPortraitOrientation(orientation);
  const portraitFactor: Partial<Record<TypeScaleLabel, number>> = portrait
    ? { display: 0.88, headline: 0.9, title: 0.92 }
    : {};
  const value = base[typeScale] * (portraitFactor[typeScale] ?? 1);
  return clamp(round1(value), MU_FLOOR, MU_CEIL);
}

export interface FitTextInput {
  text: string;
  fontSizeMu: number;
  widthPct: number;
  orientation: string;
  maxLines?: number;
  hugContent?: boolean;
  stageWidthPx?: number;
}

/**
 * Optical Typography Fitter: binary-search the largest fontSizeMu ≤ target
 * whose measured box fits `widthPct` in ≤ maxLines lines WITHOUT a mid-word
 * break. Height is measured (never stretched) — zero height distortion.
 */
export function fitText(input: FitTextInput): FitTextResult {
  const maxLines = input.maxLines ?? 5;
  const stageWidthPx = input.stageWidthPx ?? stagePixelSize(input.orientation).width;
  const maxWidthPx = Math.max(24, (clamp(input.widthPct, 1, 96) / 100) * stageWidthPx);
  const unit = stagePixelSize(input.orientation).unit;
  const text = input.text ?? '';

  const measure = (mu: number): MeasuredTextBox =>
    measureTextBox({
      text: text || ' ',
      fontSizePx: mu * unit,
      lineHeight: 1.12,
      maxWidthPx,
      mu: unit,
      hugContent: input.hugContent === true,
    });

  const target = clamp(input.fontSizeMu, MU_FLOOR, MU_CEIL);
  let lo = MU_FLOOR;
  let hi = target;
  let best = measure(MU_FLOOR);
  let bestMu = MU_FLOOR;
  for (let i = 0; i < 12; i += 1) {
    const mid = (lo + hi) / 2;
    const m = measure(mid);
    const fits = m.lineCount <= maxLines && !m.midWordBreak;
    if (fits) {
      best = m;
      bestMu = mid;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  // If even the target fits (rare: first probe path), keep the target result.
  const targetMeasure = measure(target);
  if (targetMeasure.lineCount <= maxLines && !targetMeasure.midWordBreak) {
    best = targetMeasure;
    bestMu = target;
  }

  const floorMeasure = measure(MU_FLOOR);
  const floorHit = bestMu <= MU_FLOOR + 0.001 && (floorMeasure.lineCount > maxLines || floorMeasure.midWordBreak);
  const finalMu = clamp(round2(bestMu), MU_FLOOR, MU_CEIL);
  const finalMeasure = floorHit ? floorMeasure : best;
  const widthPct = input.hugContent
    ? clamp(round2(((finalMeasure.widthPx + 2) / stageWidthPx) * 100), input.widthPct, 96)
    : input.widthPct;

  return {
    fontSizeMu: finalMu,
    widthPct,
    lineCount: finalMeasure.lineCount,
    lines: finalMeasure.lines,
    floorHit,
    midWordBreak: floorHit ? finalMeasure.midWordBreak : false,
  };
}

const KNOWN_ASPECTS = new Set(['16:9', '9:16', '1:1', '4:5', '5:4', '4:3']);

function stagePixelSize(orientation: string): { width: number; height: number; unit: number } {
  const ar = KNOWN_ASPECTS.has(String(orientation)) ? (String(orientation) as AspectRatio) : '16:9';
  const dims = resolvePixelDimensions(ar, '1080p');
  const unit = Math.min(dims.width, dims.height) / 100;
  return { width: dims.width, height: dims.height, unit };
}

/* ------------------------------------------------------------------ */
/* Chrome insets                                                       */
/* ------------------------------------------------------------------ */

/**
 * Content rect: skill grid bands + active global chrome clearance +
 * watermark corner reservation. Falls back to safe defaults so compiled
 * text never lands under folio/telemetry/registration marks.
 */
export function safeChromeInsets(ctx: CompileContext): Rect {
  const ar = String(ctx.aspectRatio);
  const grid = ctx.skill?.grid;
  const byAr = grid?.byAspectRatio?.[ar as keyof NonNullable<typeof grid.byAspectRatio>];
  const margin = Math.max(4, Number(byAr?.marginPct ?? grid?.marginPct ?? 6));
  const bands = byAr?.bands ?? grid?.bands;
  let top = Math.max(6, bands?.headerY?.[0] ?? 8);
  let bottom = Math.min(94, bands?.footerY?.[1] ?? 92);
  let left = margin;
  let right = 100 - margin;

  const beatNo = ctx.beatNumber ?? 1;
  const chromeAspect = orientationAspect(ar);
  for (const layer of ctx.doc.globalLayers ?? []) {
    const range = layer.beatRange;
    if (range && (beatNo < range[0] || beatNo > range[1])) continue;
    const est = estimateLayoutHeightPct(layer, { width: chromeAspect * 100, height: 100 });
    const half = Math.max(2, est / 2);
    if (layer.y <= 25) {
      top = Math.max(top, layer.y + half + 1);
    } else if (layer.y >= 75) {
      bottom = Math.min(bottom, layer.y - half - 1);
    } else {
      // Side rails (middle band only) — footer/header layers clear vertically.
      if (layer.x <= 20) left = Math.max(left, layer.x + (layer.widthPct ?? 20) / 2 + 1);
      else if (layer.x >= 80) right = Math.min(right, layer.x - (layer.widthPct ?? 20) / 2 - 1);
    }
  }

  const wm = ctx.doc.watermark;
  if (wm?.enabled !== false) {
    left = Math.max(left, 7);
    right = Math.min(right, 93);
    bottom = Math.min(bottom, 90);
  }

  if (right - left < 30) left = Math.max(4, 50 - 15);
  if (right - left < 30) right = Math.min(96, left + 30);
  if (bottom - top < 30) top = Math.max(4, 50 - 15);
  if (bottom - top < 30) bottom = Math.min(96, top + 30);
  return { x0: round2(left), y0: round2(top), x1: round2(right), y1: round2(bottom) };
}

/* ------------------------------------------------------------------ */
/* Layout axis                                                         */
/* ------------------------------------------------------------------ */

function rectCenter(rect: Rect): { x: number; y: number; w: number; h: number } {
  return {
    x: round2((rect.x0 + rect.x1) / 2),
    y: round2((rect.y0 + rect.y1) / 2),
    w: round2(rect.x1 - rect.x0),
    h: round2(rect.y1 - rect.y0),
  };
}

function insetRect(rect: Rect, gap: SceneGap | undefined): Rect {
  const pad = PADDING_PCT[gap ?? 'none'];
  if (!pad) return rect;
  return { x0: rect.x0 + pad, y0: rect.y0 + pad, x1: rect.x1 - pad, y1: rect.y1 - pad };
}

/** Estimated text height in stage-% at the given slot width (min 4%). */
function estimateTextHeightPct(node: SceneTextNode, fitted: FitTextResult, widthPct: number, ctx: CompileContext): number {
  const aspect = orientationAspect(ctx.aspectRatio);
  const probe: StageLayer = {
    id: `${node.id ?? 'text'}-probe`,
    kind: 'text',
    name: 'probe',
    x: 50,
    y: 50,
    widthPct,
    heightScale: 1,
    text: node.text,
    fontSizeMu: fitted.fontSizeMu,
    lineHeight: 1.12,
    z: 0,
  } as StageLayer;
  const est = estimateLayoutHeightPct(probe, { width: aspect * 100, height: 100 });
  return Math.max(4, est);
}

/** Desired main-axis size for a child (>0 = fixed intrinsic, 0 = flex). */
function desiredMainSize(node: SceneNode, crossSpan: number, ctx: CompileContext, em: Emitter, axis: MainAxis): number {
  if (node.node === 'Text') {
    const fitted = fitNode(node, axis === 'row' ? crossSpan : crossSpan, ctx, em);
    return estimateTextHeightPct(node, fitted, crossSpan, ctx);
  }
  if (node.node === 'Metric') return 12; // metric block intrinsic height
  if (node.node === 'HeroCanvas') return clamp(Number(node.minHeightPct ?? 0), 0, 100) || 0;
  if (node.node === 'Widget') return clamp(Number(node.minHeightPct ?? 0), 0, 100) || 0;
  if (node.node === 'SkillComponent') return clamp(Number(node.minHeightPct ?? 0), 0, 100) || 0;
  return 0; // boxes flex
}

function flexOf(node: SceneNode): number {
  if (node.node === 'Text' || node.node === 'Metric') return 0;
  return 1;
}

function fitNode(node: SceneTextNode, widthPct: number, ctx: CompileContext, em: Emitter): FitTextResult {
  const existing = em.fits[node.id ?? ''];
  if (existing && Math.abs(existing.widthPct - widthPct) < 0.01) return existing;
  const mu = resolveTypeScaleMu(node.typeScale ?? 'body', ctx.aspectRatio, ctx.skill?.rules?.fontSizeMuScale);
  const fitted = fitText({
    text: node.text,
    fontSizeMu: mu,
    widthPct,
    orientation: ctx.aspectRatio,
    maxLines: node.maxLines ?? (node.typeScale === 'display' || node.typeScale === 'headline' ? 3 : 5),
    hugContent: node.boxStyle?.hugContent === true,
    stageWidthPx: ctx.stageWidthPx,
  });
  if (fitted.floorHit) em.diagnostics.push(`Text "${node.id ?? node.text.slice(0, 12)}" cannot fit its longest word even at ${MU_FLOOR}mu — widen the slot or shorten the copy.`);
  if (fitted.midWordBreak) em.diagnostics.push(`Text "${node.id ?? node.text.slice(0, 12)}" still risks a mid-word break at ${fitted.fontSizeMu}mu.`);
  if (node.id) em.fits[node.id] = fitted;
  return fitted;
}

function applyCrossAlign(rect: Rect, align: SceneAlign | undefined, crossStart: number, crossEnd: number, size: number, horizontal: boolean): void {
  if (!align || align === undefined) return;
  const span = crossEnd - crossStart;
  const clamped = Math.min(size, span);
  let offset = 0;
  if (align === 'center') offset = (span - clamped) / 2;
  else if (align === 'right') offset = span - clamped;
  if (horizontal) {
    rect.y0 = crossStart + offset;
    rect.y1 = rect.y0 + clamped;
  } else {
    rect.x0 = crossStart + offset;
    rect.x1 = rect.x0 + clamped;
  }
}

/**
 * Allocate `children` inside `parent` on one main axis. Measured children
 * (Text/Metric) take their intrinsic size; everything else shares the
 * remainder by `flex`. Two-stage shrink: flex slots first, then proportional
 * across all slots so nothing ever spills past the content box.
 */
function layoutAxis(
  parent: Rect,
  children: SceneNode[],
  axis: MainAxis,
  ctx: CompileContext,
  em: Emitter,
  opts: { gap: number; align?: string; justify?: string },
): Slot[] {
  if (!children.length) return [];
  const horizontal = axis === 'row';
  const mainStart = horizontal ? parent.x0 : parent.y0;
  const mainEnd = horizontal ? parent.x1 : parent.y1;
  const crossStart = horizontal ? parent.y0 : parent.x0;
  const crossEnd = horizontal ? parent.y1 : parent.x1;
  const mainSpan = Math.max(1, mainEnd - mainStart);
  const crossSpan = Math.max(1, crossEnd - crossStart);
  const gapTotal = opts.gap * Math.max(0, children.length - 1);
  const avail = Math.max(MIN_SLOT * children.length, mainSpan - gapTotal);

  const desired = children.map((node) => ({
    node,
    flex: flexOf(node),
    desired: desiredMainSize(node, crossSpan, ctx, em, axis),
  }));

  const fixedSum = desired.reduce((sum, item) => sum + (item.desired > 0 ? item.desired : 0), 0);
  const flexSum = desired.reduce((sum, item) => sum + (item.desired > 0 ? 0 : item.flex), 0);
  const remainder = Math.max(0, avail - fixedSum);
  const sizes = desired.map((item) => {
    if (item.desired > 0) return Math.min(item.desired, avail * 0.75);
    const share = flexSum > 0 ? (remainder * item.flex) / flexSum : avail / children.length;
    return Math.max(MIN_SLOT, share);
  });

  // Stage 1: shrink flex slots proportionally.
  let used = sizes.reduce((a, b) => a + b, 0) + gapTotal;
  if (used > mainSpan + 0.01) {
    const flexTotal = sizes.reduce((a, b, i) => (desired[i].flex > 0 && desired[i].desired <= 0 ? a + b : a), 0);
    const need = used - mainSpan;
    const k = flexTotal > 0 ? Math.max(0, 1 - need / flexTotal) : 1;
    for (let i = 0; i < sizes.length; i += 1) {
      if (desired[i].flex > 0 && desired[i].desired <= 0) sizes[i] = Math.max(MIN_SLOT * 0.6, sizes[i] * k);
    }
  }
  // Stage 2: fixed slots alone can still overflow — scale everything so
  // nothing spills past the content box (spills collide with chrome/camera).
  used = sizes.reduce((a, b) => a + b, 0) + gapTotal;
  if (used > mainSpan + 0.01) {
    const slotSum = sizes.reduce((a, b) => a + b, 0);
    if (slotSum > 0) {
      const scale = Math.max(0.2, (mainSpan - gapTotal) / slotSum);
      for (let i = 0; i < sizes.length; i += 1) sizes[i] = Math.max(MIN_SLOT * 0.6, sizes[i] * scale);
    }
    em.diagnostics.push(`Column content overflow on ${ctx.beatId} — fixed slots compressed to fit.`);
  }

  // justify
  const sizeSum = sizes.reduce((a, b) => a + b, 0);
  const free = Math.max(0, mainSpan - sizeSum - gapTotal);
  let cursor = mainStart;
  const justify = opts.justify ?? 'start';
  if (justify === 'center') cursor += free / 2;
  else if (justify === 'end') cursor += free;
  const gap = justify === 'between' && children.length > 1 ? opts.gap + free / (children.length - 1) : opts.gap;

  const slots: Slot[] = [];
  for (let i = 0; i < children.length; i += 1) {
    const size = sizes[i];
    const rect: Rect = horizontal
      ? { x0: cursor, x1: cursor + size, y0: crossStart, y1: crossEnd }
      : { x0: crossStart, x1: crossEnd, y0: cursor, y1: cursor + size };
    slots.push({ node: children[i], rect });
    cursor += size + gap;
  }

  // Cross-axis hugging: text height depends on its allocated width (row),
  // text width hugs its fitted measure (column with align ≠ stretch).
  if (horizontal) {
    for (const slot of slots) {
      if (slot.node.node === 'Text') {
        const w = slot.rect.x1 - slot.rect.x0;
        const fitted = fitNode(slot.node, w, ctx, em);
        const h = estimateTextHeightPct(slot.node, fitted, w, ctx);
        if (opts.align && opts.align !== 'stretch') applyCrossAlign(slot.rect, opts.align as SceneAlign, crossStart, crossEnd, h, true);
      } else if (opts.align && opts.align !== 'stretch' && opts.align !== 'center') {
        // non-text, non-stretch: hug measured height when available
      }
    }
  } else if (opts.align && opts.align !== 'stretch') {
    for (const slot of slots) {
      if (slot.node.node === 'Text') {
        const fitted = em.fits[slot.node.id ?? ''];
        if (fitted) applyCrossAlign(slot.rect, opts.align as SceneAlign, crossStart, crossEnd, fitted.widthPct, false);
      }
    }
  }
  return slots;
}

/* ------------------------------------------------------------------ */
/* Emitters                                                            */
/* ------------------------------------------------------------------ */

function resolveColor(value: string | undefined, ctx: CompileContext, em: Emitter): string | undefined {
  if (!value) return undefined;
  const match = value.match(/^\{\{\s*palette\.(\w+)\s*\}\}$/i);
  if (!match) return value;
  const key = match[1].toLowerCase();
  const skillPalette = ctx.skill?.palette as Record<string, unknown> | undefined;
  const brand = ctx.doc.brandKit as Record<string, unknown> | undefined;
  const fromSkill = skillPalette?.[key];
  const fromBrand = brand?.[key];
  const candidate = typeof fromSkill === 'string' ? fromSkill : typeof fromBrand === 'string' ? fromBrand : undefined;
  if (candidate) return candidate;
  em.diagnostics.push(`Unresolved palette token "${value}" kept verbatim on ${ctx.beatId}.`);
  return value;
}

function stageAspectOf(ctx: CompileContext): number {
  return orientationAspect(ctx.aspectRatio);
}

function emitText(node: SceneTextNode, rect: Rect, ctx: CompileContext, em: Emitter): void {
  const center = rectCenter(rect);
  const fitted = em.fits[node.id ?? ''] ?? fitNode(node, center.w, ctx, em);
  const widthPct = node.boxStyle?.hugContent ? Math.max(center.w, fitted.widthPct) : center.w;
  const color = resolveColor(node.color, ctx, em);
  const layer: StageLayer = {
    id: node.id ?? `text-${em.layers.length}`,
    kind: 'text',
    name: node.id ?? 'text',
    text: node.text,
    x: center.x,
    y: center.y,
    widthPct: round2(Math.min(96, widthPct)),
    fontSizeMu: fitted.fontSizeMu,
    lineHeight: 1.12,
    align: node.align ?? 'left',
    z: em.z++,
    groupId: `scene:${ctx.beatId}`,
    ...(color ? { customColor: color, colorTone: 'custom' as const } : {}),
    ...(node.boxStyle?.fill || node.boxStyle?.borderColor
      ? {
          boxStyle: {
            ...(node.boxStyle.fill ? { fill: resolveColor(node.boxStyle.fill, ctx, em) } : {}),
            ...(node.boxStyle.borderColor ? { borderColor: resolveColor(node.boxStyle.borderColor, ctx, em) } : {}),
            ...(node.boxStyle.radiusPx !== undefined ? { radiusPx: node.boxStyle.radiusPx } : {}),
            ...(node.boxStyle.hugContent !== undefined ? { hugContent: node.boxStyle.hugContent } : {}),
          },
        }
      : {}),
    ...(node.entrance ? { entrance: node.entrance } : {}),
    ...(node.inSec !== undefined ? { inSec: node.inSec } : {}),
    ...(node.morphId ? { morphId: node.morphId } : {}),
  } as StageLayer;
  em.layers.push(layer);
}

function emitMetric(node: Extract<SceneNode, { node: 'Metric' }>, rect: Rect, ctx: CompileContext, em: Emitter): void {
  const center = rectCenter(rect);
  const color = resolveColor(node.color, ctx, em);
  const layer: StageLayer = {
    id: node.id ?? `metric-${em.layers.length}`,
    kind: 'metric',
    name: node.id ?? 'metric',
    x: center.x,
    y: center.y,
    widthPct: round2(Math.min(96, center.w)),
    fontSizeMu: resolveTypeScaleMu(node.typeScale ?? 'headline', ctx.aspectRatio, ctx.skill?.rules?.fontSizeMuScale),
    align: node.align ?? 'center',
    metricValue: node.value,
    metricLabel: node.label ?? '',
    z: em.z++,
    groupId: `scene:${ctx.beatId}`,
    ...(color ? { customColor: color, colorTone: 'custom' as const } : {}),
  } as StageLayer;
  em.layers.push(layer);
}

function emitWidget(node: Extract<SceneNode, { node: 'Widget' }>, rect: Rect, ctx: CompileContext, em: Emitter): void {
  const center = rectCenter(rect);
  const id = node.id ?? `widget-${em.layers.length}`;
  const groupId = `hero:${ctx.beatId}:${id}`;
  const stageAspect = stageAspectOf(ctx);
  const heightScale = clamp(round2(center.h / Math.max(1, center.w * stageAspect)), 0.1, 3);
  // Backing plate (container — never an "empty box").
  em.layers.push({
    id: `${id}-plate`,
    kind: 'shape',
    name: `${id} plate`,
    shapeKind: 'highlightBlock',
    x: center.x,
    y: center.y,
    widthPct: round2(center.w),
    heightScale,
    z: em.z++,
    groupId,
    layerRole: 'decoration',
  } as StageLayer);
  em.layers.push({
    id,
    kind: 'widget',
    name: id,
    widgetKind: node.widgetKind,
    ...(node.widgetTitle ? { widgetTitle: node.widgetTitle } : {}),
    ...(node.widgetData ? { widgetData: node.widgetData } : {}),
    x: center.x,
    y: center.y,
    widthPct: round2(center.w),
    z: em.z++,
    groupId,
  } as StageLayer);
}

function emitSkillComponent(node: Extract<SceneNode, { node: 'SkillComponent' }>, rect: Rect, ctx: CompileContext, em: Emitter): void {
  const center = rectCenter(rect);
  const id = node.id ?? `comp-${em.layers.length}`;
  const groupId = `hero:${ctx.beatId}:${id}`;
  const valid = (ctx.skill?.components ?? []).map((component) => component.id);
  const resolved = valid.includes(node.componentRef)
    ? node.componentRef
    : valid.find((candidate) => candidate.toLowerCase().includes(node.componentRef.toLowerCase()) || node.componentRef.toLowerCase().includes(candidate.toLowerCase()));
  if (!resolved) {
    em.diagnostics.push(
      valid.length
        ? `error: unknown componentRef "${node.componentRef}" on ${ctx.beatId}. Valid IDs: ${valid.join(', ')}.`
        : `error: unknown componentRef "${node.componentRef}" on ${ctx.beatId} — the active Skill has no components.`,
    );
  }
  const stageAspect = stageAspectOf(ctx);
  em.layers.push({
    id,
    kind: 'shape',
    name: id,
    shapeKind: 'frameBox',
    x: center.x,
    y: center.y,
    widthPct: round2(center.w),
    heightScale: clamp(round2(center.h / Math.max(1, center.w * stageAspect)), 0.1, 3),
    z: em.z++,
    groupId,
    ...(resolved ? { componentRef: resolved } : {}),
    ...(node.slots ? { componentSlots: node.slots } : {}),
  } as StageLayer);
}

/**
 * View space of a HeroCanvas board — art layers are authored TOP-LEFT
 * `(x, y, width, height)` inside `0..viewW × 0..viewH`.
 *
 *  - `viewW/viewH` comes from the board's shared `vectorViewBox`, else from
 *    `HeroCanvas.aspectRatio`, else a square 1000×1000.
 *  - Coordinates authored in a 0..100 box are auto-scaled ×10.
 */
function heroViewSpace(node: Extract<SceneNode, { node: 'HeroCanvas' }>): { viewW: number; viewH: number; coordScale: number } {
  const arts = node.artLayers ?? [];
  const maxCoord = arts.reduce((max, art) => Math.max(max, art.x + (art.width ?? 0), art.y + (art.height ?? art.width ?? 0)), 0);
  const allZeroToHundred = arts.length > 0 && maxCoord > 0 && maxCoord <= 100;
  // 1) The board's declared shape wins: `HeroCanvas.aspectRatio` → a 1000-wide
  //    authoring space, so the mapping onto the aspect-correct box is uniform.
  let viewW = 1000;
  let viewH = 1000;
  if (node.aspectRatio && node.aspectRatio > 0) {
    viewH = clamp(Math.round(1000 / node.aspectRatio), 1, 10000);
  } else {
    // 2) Fallback: the board-scale `vectorViewBox the art shares (a path's own
    //    small local box — 200×200, 280×80 — is NOT a board space).
    const counts = new Map<string, number>();
    for (const art of arts) {
      const raw = typeof art.vectorViewBox === 'string' ? art.vectorViewBox.trim() : '';
      if (raw) counts.set(raw, (counts.get(raw) ?? 0) + 1);
    }
    let modal = '';
    let modalCount = 0;
    for (const [raw, count] of counts) if (count > modalCount) { modal = raw; modalCount = count; }
    const parsed = modal ? parseVectorViewBox(modal) : undefined;
    if (parsed && parsed.width >= 400 && parsed.height >= 400) { viewW = parsed.width; viewH = parsed.height; }
  }
  let coordScale = 1;
  if (allZeroToHundred) {
    coordScale = 10;
    if (viewW <= 100 && viewH <= 100) { viewW *= 10; viewH *= 10; }
  }
  return { viewW: Math.max(1, viewW), viewH: Math.max(1, viewH), coordScale };
}

function emitHeroCanvas(node: Extract<SceneNode, { node: 'HeroCanvas' }>, rect: Rect, ctx: CompileContext, em: Emitter): void {
  const center = rectCenter(rect);
  const canvasId = node.id ?? 'hero';
  const groupId = `hero:${ctx.beatId}:${canvasId}`;
  const stageAspect = stageAspectOf(ctx);
  const { viewW, viewH, coordScale } = heroViewSpace(node);

  // 3B: the HeroCanvas is an INVISIBLE bounds box — no stroked `frameBox`
  // layer is emitted. The `hero:<beatId>:<canvasId>` group still carries the
  // grouping id every art layer hangs off.
  //
  // 3C: contain-fit an aspect-correct board (px aspect = viewW:viewH) inside
  // the allocated slot so BOTH positions and shapes stay affine on 9:16 / 4:5 /
  // 1:1 / 16:9 — stage aspect cancels inside the projection.
  const artAspect = viewW / viewH;
  const slotPxAspect = (center.w * stageAspect) / Math.max(0.0001, center.h);
  const boxW = slotPxAspect >= artAspect ? (center.h * artAspect) / stageAspect : center.w;
  const boxH = slotPxAspect >= artAspect ? center.h : (center.w * stageAspect) / artAspect;
  const boxLeft = center.x - boxW / 2;
  const boxTop = center.y - boxH / 2;

  node.artLayers.forEach((art, index) => {
    const x0 = art.x * coordScale;
    const y0 = art.y * coordScale;
    const wA = Math.max(1, clamp(art.width, 0, 100000) * coordScale);
    const hA = Math.max(1, clamp(art.height ?? art.width, 0, 100000) * coordScale);
    // Top-left (x, y, width, height) in 0..viewW × 0..viewH → stage percents.
    const wPct = Math.max(0.5, (wA / viewW) * boxW);
    const hPct = Math.max(0.5, (hA / viewH) * boxH);
    const sx = round2(boxLeft + ((x0 + wA / 2) / viewW) * boxW);
    const sy = round2(boxTop + ((y0 + hA / 2) / viewH) * boxH);
    // True aspect-preserving heightScale: the renderer sizes a vector as
    // `width × (vbH/vbW) × heightScale`, so this is the ONLY formulation that
    // keeps a 40×40 dot circular and a 300×320 card taller-than-wide on every
    // stage aspect (the stage-aspect term already lives in boxH above).
    const ownBox = typeof art.vectorViewBox === 'string' && art.vectorViewBox.trim() ? parseVectorViewBox(art.vectorViewBox) : undefined;
    const vbRatio = ownBox && ownBox.width > 0 && ownBox.height > 0 ? ownBox.height / ownBox.width : 1;
    const heightScale = art.kind === 'vector'
      ? clamp(round2((hA / wA) / Math.max(0.0001, vbRatio)), 0.1, 3)
      : clamp(round2(hPct / Math.max(0.1, wPct * stageAspect)), 0.1, 3);
    const layer = {
      id: art.id ?? `${canvasId}-art-${index}`,
      kind: art.kind,
      name: art.name ?? `${canvasId} art`,
      x: sx,
      y: sy,
      widthPct: round2(wPct),
      heightScale,
      z: art.z ?? em.z++,
      groupId,
      ...(art.opacity !== undefined ? { opacity: art.opacity } : {}),
      ...(art.rotationDeg !== undefined ? { rotationDeg: art.rotationDeg } : {}),
      ...(art.vectorPrimitive ? { vectorPrimitive: art.vectorPrimitive } : {}),
      ...(art.vectorPathData ? { vectorPathData: art.vectorPathData } : {}),
      ...(art.vectorViewBox ? { vectorViewBox: art.vectorViewBox } : {}),
      ...(art.vectorFill ? { vectorFill: art.vectorFill } : {}),
      ...(art.vectorStroke ? { vectorStroke: art.vectorStroke } : {}),
      ...(art.vectorStrokeWidth !== undefined ? { vectorStrokeWidth: art.vectorStrokeWidth } : {}),
      ...(art.shapeKind ? { shapeKind: art.shapeKind } : {}),
      ...(art.modelId ? { modelId: art.modelId } : {}),
      ...(art.mediaSrc ? { mediaSrc: art.mediaSrc } : {}),
      ...(art.mediaKind ? { mediaKind: art.mediaKind } : {}),
    } as unknown as StageLayer;
    em.layers.push(layer);
  });
}

function emitNode(node: SceneNode, rect: Rect, ctx: CompileContext, em: Emitter): void {
  switch (node.node) {
    case 'StageRoot':
      emitStageRoot(node, rect, ctx, em);
      return;
    case 'Column':
    case 'Row':
    case 'Grid':
    case 'Stack':
      emitBoxChildren(node, rect, ctx, em);
      return;
    case 'Text':
      emitText(node, rect, ctx, em);
      return;
    case 'Metric':
      emitMetric(node, rect, ctx, em);
      return;
    case 'Widget':
      emitWidget(node, rect, ctx, em);
      return;
    case 'SkillComponent':
      emitSkillComponent(node, rect, ctx, em);
      return;
    case 'HeroCanvas':
      emitHeroCanvas(node, rect, ctx, em);
      return;
    default: {
      const exhaustive: never = node;
      void exhaustive;
    }
  }
}

function emitBoxChildren(node: Extract<SceneNode, { node: 'Column' | 'Row' | 'Grid' | 'Stack' }>, rect: Rect, ctx: CompileContext, em: Emitter): void {
  const inner = insetRect(rect, node.padding);
  const gap = SPACING_PCT[node.gap ?? 'normal'];
  const children = node.children ?? [];
  if (!children.length) return;

  if (node.node === 'Stack') {
    for (const child of children) emitNode(child, inner, ctx, em);
    return;
  }
  if (node.node === 'Grid') {
    const portrait = isPortraitOrientation(ctx.aspectRatio);
    const columns = Math.max(1, Math.min(node.columns ?? 2, portrait ? 2 : 3)); // 9:16 density guard
    const rows = Math.ceil(children.length / columns);
    const cellW = (inner.x1 - inner.x0 - gap * (columns - 1)) / columns;
    const cellH = (inner.y1 - inner.y0 - gap * (rows - 1)) / rows;
    children.forEach((child, index) => {
      const col = index % columns;
      const row = Math.floor(index / columns);
      const cell: Rect = {
        x0: inner.x0 + col * (cellW + gap),
        y0: inner.y0 + row * (cellH + gap),
        x1: inner.x0 + col * (cellW + gap) + cellW,
        y1: inner.y0 + row * (cellH + gap) + cellH,
      };
      emitNode(child, cell, ctx, em);
    });
    return;
  }
  const axis: MainAxis = node.node === 'Row' ? 'row' : 'column';
  const slots = layoutAxis(inner, children, axis, ctx, em, { gap, align: node.align, justify: node.justify });
  for (const slot of slots) emitNode(slot.node, slot.rect, ctx, em);
}

function emitStageRoot(node: SceneStageRoot, content: Rect, ctx: CompileContext, em: Emitter): void {
  const gap = SPACING_PCT[node.gap ?? 'normal'];
  const children = node.children ?? [];
  if (!children.length) return;
  const safe = node.safeChromeMargin !== false;

  switch (node.flow ?? 'autoSplitToStack') {
    case 'autoSplitToStack': {
      if (isLandscapeOrientation(ctx.aspectRatio)) {
        // 2-column Row: text/header column left, hero/body column right.
        const textKids = children.filter((child) => !isHeroishSceneNode(child));
        const heroKids = children.filter(isHeroishSceneNode);
        if (heroKids.length && textKids.length) {
          const left: Extract<SceneNode, { node: 'Column' }> = { node: 'Column', gap: node.gap ?? 'normal', children: textKids };
          const right: Extract<SceneNode, { node: 'Column' }> = { node: 'Column', gap: node.gap ?? 'normal', children: heroKids };
          const slots = layoutAxis(content, [left, right], 'row', ctx, em, { gap, align: 'stretch' });
          for (const slot of slots) emitNode(slot.node, slot.rect, ctx, em);
        } else {
          const slots = layoutAxis(content, children, 'column', ctx, em, { gap });
          for (const slot of slots) emitNode(slot.node, slot.rect, ctx, em);
        }
      } else {
        // Portrait & compact square: vertical Header → Body → Footer stack.
        const slots = layoutAxis(content, children, 'column', ctx, em, { gap });
        for (const slot of slots) emitNode(slot.node, slot.rect, ctx, em);
      }
      break;
    }
    case 'row': {
      const slots = layoutAxis(content, children, 'row', ctx, em, { gap, align: 'stretch' });
      for (const slot of slots) emitNode(slot.node, slot.rect, ctx, em);
      break;
    }
    case 'heroBackdrop': {
      const [hero, ...overlays] = children;
      if (hero) emitNode(hero, content, ctx, em);
      for (const overlay of overlays) emitNode(overlay, content, ctx, em);
      break;
    }
    case 'centeredStatement': {
      const slots = layoutAxis(content, children, 'column', ctx, em, { gap, align: 'center', justify: 'center' });
      for (const slot of slots) emitNode(slot.node, slot.rect, ctx, em);
      break;
    }
    case 'column':
    default: {
      const slots = layoutAxis(content, children, 'column', ctx, em, { gap });
      for (const slot of slots) emitNode(slot.node, slot.rect, ctx, em);
      break;
    }
  }
  if (!safe) em.diagnostics.push(`StageRoot "${ctx.beatId}" requested safeChromeMargin:false — chrome clearance skipped.`);
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Compile a declarative SceneTree into native MotionDoc layers for the
 * active orientation. Deterministic: same tree + same doc → same layers.
 *
 * @param tree Parsed SceneTree (or raw — parsed via `parseSceneTree`).
 */
export function compileSceneTree(
  tree: SceneStageRoot | unknown,
  ctx: CompileContext,
): CompileResult {
  const parsed: SceneStageRoot = tree && typeof tree === 'object' && (tree as SceneStageRoot).node === 'StageRoot'
    ? (tree as SceneStageRoot)
    : parseSceneTree(tree);

  const em: Emitter = { layers: [], diagnostics: [], fits: {}, z: 0 };
  const content: Rect =
    parsed.safeChromeMargin === false ? { x0: 4, y0: 4, x1: 96, y1: 96 } : safeChromeInsets(ctx);
  emitStageRoot(parsed, content, ctx, em);

  return { layers: em.layers, diagnostics: em.diagnostics, fits: em.fits };
}

export { isHeroishSceneNode, orientationAspect, parseSceneTree };
