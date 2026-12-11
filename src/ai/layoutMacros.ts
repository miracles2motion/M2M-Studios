import { aspectRatioValue, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { getReflowFrame } from '../ops/aspectTransform';
import { measureLayerBox } from '../ops/layerBounds';
import {
  contrastRatio,
  resolveAccessibleStagePalette,
  resolveTextLayerColor,
} from '../stage/stageContrast';

export interface LayoutBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface LayoutRingOptions {
  centerX?: number;
  centerY?: number;
  radiusXPct?: number;
  radiusYPct?: number;
  startAngleDeg?: number;
  scaleByDepth?: boolean;
  rotateToTangent?: boolean;
}

export interface LayoutRingResult {
  doc: MotionDoc;
  placedCount: number;
  bounds: LayoutBounds;
}

export interface LayoutFanOptions {
  centerX?: number;
  centerY?: number;
  spreadXPct?: number;
  arcLiftPct?: number;
  maxTiltDeg?: number;
}

export interface LayoutFanResult {
  doc: MotionDoc;
  placedCount: number;
  bounds: LayoutBounds;
}

export interface LayoutBentoGridOptions {
  columns?: number;
  padXPct?: number;
  padYPct?: number;
  gapPct?: number;
  topPct?: number;
  bottomPct?: number;
}

export interface LayoutBentoGridResult {
  doc: MotionDoc;
  placedCount: number;
  columns: number;
  rows: number;
  cellWidthPct: number;
  cellHeightPct: number;
  bounds: LayoutBounds;
}

export interface BeatLayerTelemetryBox {
  id: string;
  kind: StageLayer['kind'];
  x: number;
  y: number;
  widthPct: number;
  heightPct: number;
  inSec: number;
  outSec: number;
  outsideStage: boolean;
}

export interface BeatContrastWarning {
  layerId: string;
  fgHex: string;
  bgHex: string;
  ratio: number;
}

export interface BeatTelemetryReport {
  beatId: string;
  durationSec: number;
  layerCount: number;
  backgroundHex: string;
  boxes: BeatLayerTelemetryBox[];
  overlappingPairs: Array<[string, string]>;
  contrastWarnings: BeatContrastWarning[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function normalizeDeg180(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return clamp(round2(d), -180, 180);
}

function requireBeat(doc: MotionDoc, beatId: string): BeatNode {
  const beat = doc.beats.find((b) => b.id === beatId);
  if (!beat) {
    throw new Error(`Beat "${beatId}" does not exist.`);
  }
  return beat;
}

function resolveTargetLayers(beat: BeatNode, layerIds: string[]): StageLayer[] {
  const byId = new Map(beat.layers.map((layer) => [layer.id, layer]));
  const result: StageLayer[] = [];
  const seen = new Set<string>();
  for (const id of layerIds) {
    if (seen.has(id)) continue;
    const layer = byId.get(id);
    if (layer) {
      seen.add(id);
      result.push(layer);
    }
  }
  return result;
}

function computeBounds(layers: StageLayer[], fallbackX: number, fallbackY: number): LayoutBounds {
  if (layers.length === 0) {
    return { minX: fallbackX, maxX: fallbackX, minY: fallbackY, maxY: fallbackY };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const layer of layers) {
    if (layer.x < minX) minX = layer.x;
    if (layer.x > maxX) maxX = layer.x;
    if (layer.y < minY) minY = layer.y;
    if (layer.y > maxY) maxY = layer.y;
  }
  return { minX, maxX, minY, maxY };
}

/**
 * Host-computed deterministic ellipse/circle ring placement.
 */
export function applyLayoutRing(
  doc: MotionDoc,
  beatId: string,
  layerIds: string[],
  opts: LayoutRingOptions = {}
): LayoutRingResult {
  const nextDoc = structuredClone(doc);
  const beat = requireBeat(nextDoc, beatId);
  const env = getReflowFrame(nextDoc.format.aspectRatio);
  const centerX = clamp(opts.centerX ?? 50, env.left, env.right);
  const centerY = clamp(opts.centerY ?? 50, env.top, env.bottom);
  const aspect = aspectRatioValue(nextDoc.format.aspectRatio);
  const radiusXPct = clamp(opts.radiusXPct ?? 24, 2, 46);
  const defaultRadiusY = clamp(radiusXPct * aspect, 2, 44);
  const radiusYPct = clamp(opts.radiusYPct ?? defaultRadiusY, 2, 46);
  const startAngleDeg = opts.startAngleDeg ?? -90;
  const scaleByDepth = Boolean(opts.scaleByDepth);
  const rotateToTangent = Boolean(opts.rotateToTangent);

  const targets = resolveTargetLayers(beat, layerIds);
  const n = targets.length;

  for (let i = 0; i < n; i += 1) {
    const layer = targets[i];
    const angleDeg = startAngleDeg + (360 * i) / n;
    const theta = (angleDeg * Math.PI) / 180;

    const rawX = centerX + radiusXPct * Math.cos(theta);
    const rawY = centerY + radiusYPct * Math.sin(theta);

    layer.x = round2(clamp(rawX, env.left, env.right));
    layer.y = round2(clamp(rawY, env.top, env.bottom));

    if (scaleByDepth) {
      // Bottom of ring (sin > 0) appears closer/larger; top (sin < 0) recedes.
      const depthFactor = Math.sin(theta);
      layer.scale = round2(clamp(1 + depthFactor * 0.16, 0.25, 3.5));
      layer.z = Math.round(clamp(depthFactor * 40, -240, 240));
    }

    if (rotateToTangent) {
      layer.rotationDeg = normalizeDeg180(angleDeg + 90);
    }
  }

  return {
    doc: nextDoc,
    placedCount: n,
    bounds: computeBounds(targets, centerX, centerY),
  };
}

/**
 * Host-computed deterministic symmetrical fanned card deck (e.g., ±12° arc lift).
 */
export function applyLayoutFan(
  doc: MotionDoc,
  beatId: string,
  layerIds: string[],
  opts: LayoutFanOptions = {}
): LayoutFanResult {
  const nextDoc = structuredClone(doc);
  const beat = requireBeat(nextDoc, beatId);
  const env = getReflowFrame(nextDoc.format.aspectRatio);

  const centerX = clamp(opts.centerX ?? 50, env.left, env.right);
  const centerY = clamp(opts.centerY ?? 54, env.top, env.bottom);
  const spreadXPct = clamp(opts.spreadXPct ?? 44, 4, env.widthPct);
  const arcLiftPct = clamp(opts.arcLiftPct ?? 5, 0, 25);
  const maxTiltDeg = clamp(opts.maxTiltDeg ?? 12, 0, 45);

  const targets = resolveTargetLayers(beat, layerIds);
  const n = targets.length;

  for (let i = 0; i < n; i += 1) {
    const layer = targets[i];
    const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1; // -1 .. +1 symmetrically

    const rawX = centerX + t * (spreadXPct / 2);
    // Center card rises by arcLiftPct (lower y); outer cards sit at centerY.
    const rawY = centerY - (1 - t * t) * arcLiftPct;

    layer.x = round2(clamp(rawX, env.left, env.right));
    layer.y = round2(clamp(rawY, env.top, env.bottom));
    layer.rotationDeg = round2(clamp(t * maxTiltDeg, -180, 180));
    // Center card sits highest in z-order; symmetric wings step back cleanly.
    layer.z = Math.round(clamp((1 - Math.abs(t)) * 30, -240, 240));
  }

  return {
    doc: nextDoc,
    placedCount: n,
    bounds: computeBounds(targets, centerX, centerY),
  };
}

/**
 * Host-computed non-overlapping bento tile grid inside the reflow frame.
 */
export function applyLayoutBentoGrid(
  doc: MotionDoc,
  beatId: string,
  layerIds: string[],
  opts: LayoutBentoGridOptions = {}
): LayoutBentoGridResult {
  const nextDoc = structuredClone(doc);
  const beat = requireBeat(nextDoc, beatId);
  const env = getReflowFrame(nextDoc.format.aspectRatio);

  const targets = resolveTargetLayers(beat, layerIds);
  const n = targets.length;

  const left = opts.padXPct !== undefined ? clamp(opts.padXPct, 2, 42) : env.left;
  const right = opts.padXPct !== undefined ? clamp(100 - opts.padXPct, left + 10, 98) : env.right;
  const top =
    opts.topPct !== undefined
      ? clamp(opts.topPct, 2, 85)
      : opts.padYPct !== undefined
        ? clamp(opts.padYPct, 2, 42)
        : env.top;
  const bottom =
    opts.bottomPct !== undefined
      ? clamp(opts.bottomPct, top + 10, 98)
      : opts.padYPct !== undefined
        ? clamp(100 - opts.padYPct, top + 10, 98)
        : env.bottom;

  const gapPct = clamp(opts.gapPct ?? 3, 0, 15);

  if (n === 0) {
    return {
      doc: nextDoc,
      placedCount: 0,
      columns: 1,
      rows: 0,
      cellWidthPct: 0,
      cellHeightPct: 0,
      bounds: { minX: left, maxX: right, minY: top, maxY: bottom },
    };
  }

  const autoCols = n <= 2 ? n : n <= 4 ? 2 : 3;
  const columns = clamp(Math.round(opts.columns ?? autoCols), 1, Math.min(6, n));
  const rows = Math.ceil(n / columns);

  const availW = Math.max(8, right - left);
  const availH = Math.max(8, bottom - top);

  const cellWidthPct = round2(clamp((availW - gapPct * (columns - 1)) / columns, 2, 96));
  const cellHeightPct = round2(clamp((availH - gapPct * (rows - 1)) / rows, 2, 96));

  for (let idx = 0; idx < n; idx += 1) {
    const layer = targets[idx];
    const row = Math.floor(idx / columns);
    const col = idx % columns;

    const itemsInRow = row === rows - 1 ? n - row * columns : columns;
    const rowWidth = itemsInRow * cellWidthPct + Math.max(0, itemsInRow - 1) * gapPct;
    const rowStartX = left + (availW - rowWidth) / 2;

    const x = round2(rowStartX + col * (cellWidthPct + gapPct) + cellWidthPct / 2);
    const y = round2(top + row * (cellHeightPct + gapPct) + cellHeightPct / 2);

    layer.x = clamp(x, env.left, env.right);
    layer.y = clamp(y, env.top, env.bottom);
    layer.widthPct = clamp(cellWidthPct, 0.5, 96);
    layer.rotationDeg = 0;
  }

  return {
    doc: nextDoc,
    placedCount: n,
    columns,
    rows,
    cellWidthPct,
    cellHeightPct,
    bounds: computeBounds(targets, (left + right) / 2, (top + bottom) / 2),
  };
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function extractHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : undefined;
}

function extractLayerSurfaceHex(layer: StageLayer): string | undefined {
  const boxFill = extractHex(layer.boxStyle?.fill);
  if (boxFill) return boxFill;

  if (layer.kind === 'widget') {
    const widgetBg = extractHex(layer.widgetBgColor);
    if (widgetBg) return widgetBg;
  }

  if (layer.kind === 'vector') {
    const fill = layer.vectorFill as { kind?: string; color?: string } | undefined;
    if (fill && fill.kind !== 'none') {
      const hex = extractHex(fill.color);
      if (hex) return hex;
    }
  }

  if (layer.kind === 'shape' && layer.fillMode !== 'outline') {
    const customHex = extractHex(layer.customColor);
    if (customHex) return customHex;
  }

  return undefined;
}

function boxesOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number }
): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * Pure deterministic inspection of a beat's layout bounds, the reflow frame, overlaps, and WCAG contrast.
 */
export function measureBeatTelemetry(doc: MotionDoc, beatId: string): BeatTelemetryReport {
  const beat = requireBeat(doc, beatId);
  const palette = resolveAccessibleStagePalette(doc, beat);
  const backgroundHex = palette.bgBaseHex;

  const measured = beat.layers.map((layer, index) => {
    const layerBox = measureLayerBox(layer, doc.format.aspectRatio);
    const inSec = round2(layer.inSec ?? layer.delaySec ?? 0);
    const outSec = round2(layer.outSec ?? beat.durationSec);
    return {
      index,
      layer,
      layerBox,
      inSec,
      outSec,
    };
  });

  const boxes: BeatLayerTelemetryBox[] = measured.map(({ layer, layerBox, inSec, outSec }) => ({
    id: layer.id,
    kind: layer.kind,
    x: round2(layer.x),
    y: round2(layer.y),
    widthPct: round2(layerBox.widthPct),
    heightPct: round2(layerBox.heightPct),
    inSec,
    outSec,
    outsideStage: layerBox.isOutsideStage,
  }));

  const overlappingPairs: Array<[string, string]> = [];
  for (let i = 0; i < measured.length; i += 1) {
    const a = measured[i];
    if (a.layer.layerRole === 'background') continue;
    for (let j = i + 1; j < measured.length; j += 1) {
      const b = measured[j];
      if (b.layer.layerRole === 'background') continue;
      const timeOverlaps = a.inSec < b.outSec && b.inSec < a.outSec;
      if (!timeOverlaps) continue;
      if (boxesOverlap(a.layerBox, b.layerBox)) {
        overlappingPairs.push([a.layer.id, b.layer.id]);
      }
    }
  }

  const contrastWarnings: BeatContrastWarning[] = [];
  const WCAG_MIN_CONTRAST = 4.5;

  for (const entry of measured) {
    const { layer, layerBox, inSec, outSec, index } = entry;
    if (layer.kind !== 'text' && layer.kind !== 'metric') continue;

    const fgHex = extractHex(resolveTextLayerColor(layer, palette));
    if (!fgHex) continue;

    // Determine effective local background:
    // 1) Layer's own boxStyle.fill if solid hex
    // 2) Topmost overlapping backing surface behind this layer (lower z, or equal z and earlier index)
    // 3) Beat's stage backgroundHex
    let effectiveBgHex = extractHex(layer.boxStyle?.fill);

    if (!effectiveBgHex) {
      let bestBacking: { z: number; index: number; hex: string } | undefined;
      for (const candidate of measured) {
        if (candidate.layer.id === layer.id) continue;
        if (candidate.layer.kind === 'text' || candidate.layer.kind === 'metric') continue;
        const isBehind =
          candidate.layer.z < layer.z ||
          (candidate.layer.z === layer.z && candidate.index < index);
        if (!isBehind) continue;
        const timeOverlaps = inSec < candidate.outSec && candidate.inSec < outSec;
        if (!timeOverlaps) continue;
        if (!boxesOverlap(layerBox, candidate.layerBox)) continue;

        const surfaceHex = extractLayerSurfaceHex(candidate.layer);
        if (!surfaceHex) continue;

        if (
          !bestBacking ||
          candidate.layer.z > bestBacking.z ||
          (candidate.layer.z === bestBacking.z && candidate.index > bestBacking.index)
        ) {
          bestBacking = { z: candidate.layer.z, index: candidate.index, hex: surfaceHex };
        }
      }
      effectiveBgHex = bestBacking?.hex ?? backgroundHex;
    }

    const ratio = round2(contrastRatio(fgHex, effectiveBgHex));
    if (ratio < WCAG_MIN_CONTRAST) {
      contrastWarnings.push({
        layerId: layer.id,
        fgHex,
        bgHex: effectiveBgHex,
        ratio,
      });
    }
  }

  return {
    beatId: beat.id,
    durationSec: beat.durationSec,
    layerCount: beat.layers.length,
    backgroundHex,
    boxes,
    overlappingPairs,
    contrastWarnings,
  };
}
