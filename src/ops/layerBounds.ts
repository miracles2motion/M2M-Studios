import {
  resolvePixelDimensions,
  type AspectRatio,
  type StageLayer,
} from '../types/motionDoc';
import { unscaledLayerBoxPx, type TextBoxTypography } from '../types/layerBoxModel';
import { layerStartSec, resolveLayerTimeWindow } from '../stage/layerTiming';

/**
 * Layer bounds (Phase D: extracted from the retired safe-zone engine).
 * Pure geometry: time/opacity-aware overlap + rendered-box measurement.
 * There is intentionally NO safe-zone envelope, fit, or audit here - layers
 * may bleed full-frame by design; `isOutsideStage` is the only boundary call.
 */

function sortedOpacityKeys(layer: StageLayer): Array<{ timeSec: number; value: number }> {
  return (layer.motionKeyframes ?? [])
    .filter((k) => k.channel === 'opacity')
    .map((k) => ({ timeSec: k.timeSec, value: k.value }))
    .sort((a, b) => a.timeSec - b.timeSec);
}

function evaluateLayerOpacityAt(layer: StageLayer, timeSec: number): number {
  const keys = sortedOpacityKeys(layer);
  if (!keys.length) return layer.opacity;
  if (timeSec <= keys[0].timeSec) return keys[0].value;
  if (timeSec >= keys[keys.length - 1].timeSec) return keys[keys.length - 1].value;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = b.timeSec - a.timeSec;
      if (span <= 1e-6) return b.value;
      const u = (timeSec - a.timeSec) / span;
      return a.value + (b.value - a.value) * u;
    }
  }
  return layer.opacity;
}

function isFadingOut(layer: StageLayer, beatDurationSec: number): boolean {
  const keys = sortedOpacityKeys(layer);
  if (keys.length >= 2 && keys[0].value > 0.3 && keys[keys.length - 1].value <= 0.05) return true;
  if (layer.outSec !== undefined && layer.outSec < beatDurationSec - 0.05 && layer.exitAnimation !== 'none') return true;
  return false;
}

function isFadingIn(layer: StageLayer, other: StageLayer): boolean {
  const keys = sortedOpacityKeys(layer);
  if (keys.length >= 2 && keys[0].value <= 0.05 && keys[keys.length - 1].value > 0.3) return true;
  if (layerStartSec(layer) > layerStartSec(other) + 0.05) return true;
  return false;
}

/**
 * Time- and opacity-aware overlap check. Returns false when:
 * 1) Active `[inSec, outSec)` windows do not overlap in time,
 * 2) Two layers intentionally cross-dissolve at identical center coordinates (<= 1.5% distance), or
 * 3) Their `opacity > 0.05` keyframe envelopes are never simultaneously visible.
 */
export function layersOverlapInTime(
  a: StageLayer,
  b: StageLayer,
  beatDurationSec: number
): boolean {
  const winA = resolveLayerTimeWindow(a, beatDurationSec);
  const winB = resolveLayerTimeWindow(b, beatDurationSec);
  const overlapStart = Math.max(winA.startSec, winB.startSec);
  const overlapEnd = Math.min(winA.endSec, winB.endSec);
  if (overlapEnd <= overlapStart + 1e-4) return false;

  // Never push apart two layers intentionally cross-dissolving at the same center (<= 1.5% distance).
  const centerDist = Math.hypot(a.x - b.x, a.y - b.y);
  if (
    centerDist <= 1.5 &&
    ((isFadingOut(a, beatDurationSec) && isFadingIn(b, a)) ||
      (isFadingOut(b, beatDurationSec) && isFadingIn(a, b)))
  ) {
    return false;
  }

  // Sample opacity envelopes across the overlapping time window.
  const samples = new Set<number>();
  const steps = 24;
  for (let s = 0; s <= steps; s++) {
    samples.add(overlapStart + ((overlapEnd - overlapStart) * s) / steps);
  }
  for (const k of sortedOpacityKeys(a)) {
    if (k.timeSec >= overlapStart && k.timeSec <= overlapEnd) samples.add(k.timeSec);
  }
  for (const k of sortedOpacityKeys(b)) {
    if (k.timeSec >= overlapStart && k.timeSec <= overlapEnd) samples.add(k.timeSec);
  }

  for (const t of samples) {
    if (evaluateLayerOpacityAt(a, t) > 0.05 && evaluateLayerOpacityAt(b, t) > 0.05) {
      return true;
    }
  }
  return false;
}


export interface LayerBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  widthPct: number;
  heightPct: number;
  isOutsideStage: boolean;
}

/**
 * Computes the true rendered axis-aligned bounding box (in stage `%`) for any `StageLayer`
 * at a given `aspectRatio`, faithfully accounting for:
 *  - Pixel `mu` (`min(W, H) / 100`) vs stage height `H` (crucial on `16:9` where `H < W`!)
 *  - Multi-line text wrapping at `(layer.widthPct / 100) * W`
 *  - `layer.scale`, `layer.heightScale`, and `layer.rotationDeg`
 *  - `layer.motionTarget` keyframe drift (`dxPct`, `dyPct`, `dScale`)
 */
type VectorInkMeasure = (layer: StageLayer, aspectRatio: AspectRatio) => { left: number; right: number; top: number; bottom: number; widthPct: number; heightPct: number };
let vectorInkMeasure: VectorInkMeasure | null = null;
/** Registered by src/vector/vectorBounds.ts so this module (and the lint entry graph) stays paper-free. */
export function registerVectorInkMeasure(fn: VectorInkMeasure | null): void {
  vectorInkMeasure = fn;
}

/** Pre-registration estimate in stage-percent space: the layer box itself — good enough for dashboard QA; exact paper ink bounds arrive once the studio registers. */
function fallbackVectorInkBox(layer: StageLayer, _aspectRatio: AspectRatio): { left: number; right: number; top: number; bottom: number; widthPct: number; heightPct: number } {
  const widthPct = Math.max(1, layer.widthPct);
  const heightPct = Math.max(1, widthPct * (layer.heightScale || 1) * 0.5);
  const left = layer.x - widthPct / 2;
  const right = layer.x + widthPct / 2;
  const top = layer.y - heightPct / 2;
  const bottom = layer.y + heightPct / 2;
  return { left, right, top, bottom, widthPct, heightPct };
}

export function measureLayerBox(
  layer: StageLayer,
  aspectRatio: AspectRatio,
  typography?: TextBoxTypography
): LayerBounds {
  if (layer.kind === 'vector') {
    // v0.14.0 (G1): the paper-backed ink measurement registers from
    // src/vector/vectorBounds.ts (studio/tests load it); until then fall back to
    // a viewBox-derived box so dashboard-side QA still gets a sane estimate.
    const bounds = vectorInkMeasure ? vectorInkMeasure(layer, aspectRatio) : fallbackVectorInkBox(layer, aspectRatio);
    return { ...bounds, isOutsideStage: bounds.left < 0 || bounds.right > 100 || bounds.top < 0 || bounds.bottom > 100 };
  }
  const { width: W, height: H } = resolvePixelDimensions(aspectRatio, '1080p');

  const baseScale = Math.max(0.25, Math.min(3.5, layer.scale || 1));
  const peakDriftScale =
    layer.motionTarget && layer.motionTarget.dScale > 0
      ? 1 + layer.motionTarget.dScale
      : 1;
  const effScale = baseScale * peakDriftScale;
  // Non-vector sizing lives in layerBoxModel.ts so auto-layout (layoutContainers) measures the same box.
  const unscaled = unscaledLayerBoxPx(layer, W, H, typography);
  const unscaledWidthPx = unscaled.widthPx;
  const unscaledHeightPx = unscaled.heightPx;

  const scaledW = unscaledWidthPx * effScale;
  const scaledH = unscaledHeightPx * effScale;

  // Axis-aligned bounding expansion for rotated elements
  const rotDeg =
    Math.abs(layer.rotationDeg || 0) +
    (layer.motionTarget ? Math.abs(layer.motionTarget.dRotDeg || 0) : 0);
  const rad = (Math.min(89, rotDeg % 180) * Math.PI) / 180;
  const cosR = Math.abs(Math.cos(rad));
  const sinR = Math.abs(Math.sin(rad));
  const aabbW = rotDeg > 1 ? scaledW * cosR + scaledH * sinR : scaledW;
  const aabbH = rotDeg > 1 ? scaledW * sinR + scaledH * cosR : scaledH;

  const widthPct = Math.max(2, (aabbW / W) * 100);
  const heightPct = Math.max(2, (aabbH / H) * 100);

  const dx = layer.motionTarget?.dxPct ?? 0;
  const dy = layer.motionTarget?.dyPct ?? 0;
  const minCenterX = Math.min(layer.x, layer.x + dx);
  const maxCenterX = Math.max(layer.x, layer.x + dx);
  const minCenterY = Math.min(layer.y, layer.y + dy);
  const maxCenterY = Math.max(layer.y, layer.y + dy);

  const left = minCenterX - widthPct / 2;
  const right = maxCenterX + widthPct / 2;
  const top = minCenterY - heightPct / 2;
  const bottom = maxCenterY + heightPct / 2;

  return {
    left,
    right,
    top,
    bottom,
    widthPct,
    heightPct,
    isOutsideStage: left < 0 || right > 100 || top < 0 || bottom > 100,
  };
}
