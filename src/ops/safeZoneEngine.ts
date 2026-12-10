import {
  normalizeMotionDoc,
  resolvePixelDimensions,
  type AspectRatio,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import { measureVectorInkBox } from '../vector/vectorBounds';
import { unscaledLayerBoxPx } from '../types/layerBoxModel';
import { layerStartSec, resolveLayerTimeWindow } from '../stage/layerTiming';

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

export interface SafeZoneEnvelope {
  aspectRatio: AspectRatio;
  /** Left safe boundary in stage width % (0..100) */
  left: number;
  /** Right safe boundary in stage width % (0..100) */
  right: number;
  /** Top safe boundary in stage height % (0..100) */
  top: number;
  /** Bottom safe boundary in stage height % (0..100) */
  bottom: number;
  /** Usable safe width in % (`right - left`) */
  widthPct: number;
  /** Usable safe height in % (`bottom - top`) */
  heightPct: number;
  label: string;
  platformHint: string;
}

/**
 * Canonical platform-accurate Safe Zone envelopes for all 6 Studio orientations.
 * Used identically by:
 *  - StageViewport visual Safe Zone guide overlay & 1-click "Fit Safe" toolbar
 *  - Cross-orientation reflow (`9:16` <-> `16:9` <-> `1:1` <-> `4:5` <-> `5:4` <-> `4:3`)
 *  - Spatial Linter (`lintMotionDoc` & `lintAndHealMotionDoc`)
 *  - AI Co-Director (`SafeZoneFit` OpenUI tool + prompt telemetry)
 */
export function getSafeZoneEnvelope(aspectRatio: AspectRatio): SafeZoneEnvelope {
  switch (aspectRatio) {
    case '9:16':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 11,
        bottom: 82,
        widthPct: 86,
        heightPct: 71,
        label: 'Reels / TikTok / Shorts Safe',
        platformHint: 'Clears top status bar (11%) & bottom caption/scrubber UI (18%)',
      };
    case '4:5':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 9,
        bottom: 87,
        widthPct: 86,
        heightPct: 78,
        label: 'Portrait Social Feed Safe',
        platformHint: 'Clears feed header (9%) & lower action strip (13%)',
      };
    case '1:1':
      return {
        aspectRatio,
        left: 8,
        right: 92,
        top: 9,
        bottom: 89,
        widthPct: 84,
        heightPct: 80,
        label: 'Square Carousel Safe',
        platformHint: 'Balanced 8–11% square title-safe margin',
      };
    case '16:9':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 10,
        bottom: 88,
        widthPct: 86,
        heightPct: 78,
        label: 'Widescreen Title-Safe',
        platformHint: 'YouTube / Broadcast 16:9 title-safe & player scrubber margin',
      };
    case '5:4':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 9,
        bottom: 89,
        widthPct: 86,
        heightPct: 80,
        label: 'Editorial 5:4 Safe',
        platformHint: 'Editorial horizontal title-safe frame',
      };
    case '4:3':
      return {
        aspectRatio,
        left: 7,
        right: 93,
        top: 9,
        bottom: 89,
        widthPct: 86,
        heightPct: 80,
        label: 'Classic 4:3 Safe',
        platformHint: 'Classic 4:3 broadcast title-safe frame',
      };
  }
}

export interface LayerSafeMeasurement {
  left: number;
  right: number;
  top: number;
  bottom: number;
  widthPct: number;
  heightPct: number;
  overflowLeft: number;
  overflowRight: number;
  overflowTop: number;
  overflowBottom: number;
  maxOverflowPct: number;
  isOutsideSafeZone: boolean;
}

/**
 * Computes the true rendered axis-aligned bounding box (in stage `%`) for any `StageLayer`
 * at a given `aspectRatio`, faithfully accounting for:
 *  - Pixel `mu` (`min(W, H) / 100`) vs stage height `H` (crucial on `16:9` where `H < W`!)
 *  - Multi-line text wrapping at `(layer.widthPct / 100) * W`
 *  - `layer.scale`, `layer.heightScale`, and `layer.rotationDeg`
 *  - `layer.motionTarget` keyframe drift (`dxPct`, `dyPct`, `dScale`)
 */
export function measureLayerSafeBox(
  layer: StageLayer,
  aspectRatio: AspectRatio
): LayerSafeMeasurement {
  if (layer.kind === 'vector') {
    const bounds = measureVectorInkBox(layer, aspectRatio); const env = getSafeZoneEnvelope(aspectRatio);
    const overflowLeft = Math.max(0, env.left - bounds.left); const overflowRight = Math.max(0, bounds.right - env.right);
    const overflowTop = Math.max(0, env.top - bounds.top); const overflowBottom = Math.max(0, bounds.bottom - env.bottom);
    const maxOverflowPct = Math.max(overflowLeft, overflowRight, overflowTop, overflowBottom);
    return { ...bounds, overflowLeft, overflowRight, overflowTop, overflowBottom, maxOverflowPct, isOutsideSafeZone: maxOverflowPct > 0.45 };
  }
  const { width: W, height: H } = resolvePixelDimensions(aspectRatio, '1080p');

  const baseScale = Math.max(0.25, Math.min(3.5, layer.scale || 1));
  const peakDriftScale =
    layer.motionTarget && layer.motionTarget.dScale > 0
      ? 1 + layer.motionTarget.dScale
      : 1;
  const effScale = baseScale * peakDriftScale;
  // Non-vector sizing lives in layerBoxModel.ts so auto-layout (layoutContainers) measures the same box.
  const unscaled = unscaledLayerBoxPx(layer, W, H);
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

  const env = getSafeZoneEnvelope(aspectRatio);
  const overflowLeft = Math.max(0, env.left - left);
  const overflowRight = Math.max(0, right - env.right);
  const overflowTop = Math.max(0, env.top - top);
  const overflowBottom = Math.max(0, bottom - env.bottom);
  const maxOverflowPct = Math.max(
    overflowLeft,
    overflowRight,
    overflowTop,
    overflowBottom
  );

  // Small 0.45% optical tolerance prevents false-positive jitter on exact boundary alignments
  const isOutsideSafeZone = maxOverflowPct > 0.45;

  return {
    left,
    right,
    top,
    bottom,
    widthPct,
    heightPct,
    overflowLeft,
    overflowRight,
    overflowTop,
    overflowBottom,
    maxOverflowPct,
    isOutsideSafeZone,
  };
}

export interface LayerSafeViolation {
  beatId: string;
  beatIndex: number;
  layerId: string;
  layerName: string;
  layerKind: StageLayer['kind'];
  box: LayerSafeMeasurement;
  reasons: string[];
}

/**
 * Deliberate edge bleed: pure artwork (vector/shape scenery — floors,
 * columns, halos) whose box crosses the canvas frame edge is a design
 * choice, not a safe-zone defect. Reading content (text/metric/widget)
 * is never bleed-exempt: words leaving the frame are a real defect.
 * (Owner incident, camera-test-reel: a bleeding floor + edge columns lit
 * the amber "Fit Safe (3)" alarm, and one click scattered the scene.)
 */
const BLEED_ARTWORK_KINDS = new Set(['vector', 'shape']);
export function isDeliberateBleed(layer: StageLayer, box: LayerSafeMeasurement): boolean {
  if (!BLEED_ARTWORK_KINDS.has(layer.kind)) return false;
  return box.left < -0.05 || box.right > 100.05 || box.top < -0.05 || box.bottom > 100.05;
}

export interface SafeZoneAuditResult {
  envelope: SafeZoneEnvelope;
  violations: LayerSafeViolation[];
  violationCount: number;
  allSafe: boolean;
}

export function auditBeatSafeZone(
  beat: BeatNode,
  aspectRatio: AspectRatio,
  beatIndex = 0
): SafeZoneAuditResult {
  const envelope = getSafeZoneEnvelope(aspectRatio);
  const violations: LayerSafeViolation[] = [];

  for (const layer of beat.layers) {
    if (layer.kind === 'adjustment') continue; // grade-only layer: occupies no visual box
    if (layer.hideMatteSource && beat.layers.some((s) => s.trackMatte?.sourceLayerId === layer.id)) continue; // not rendered
    const box = measureLayerSafeBox(layer, aspectRatio);
    if (!box.isOutsideSafeZone) continue;
    if (isDeliberateBleed(layer, box)) continue; // scenery leaving the frame on purpose

    const reasons: string[] = [];
    if (box.overflowLeft > 0.45) {
      reasons.push(`left=${box.left.toFixed(1)}% < ${envelope.left}%`);
    }
    if (box.overflowRight > 0.45) {
      reasons.push(`right=${box.right.toFixed(1)}% > ${envelope.right}%`);
    }
    if (box.overflowTop > 0.45) {
      reasons.push(`top=${box.top.toFixed(1)}% < ${envelope.top}%`);
    }
    if (box.overflowBottom > 0.45) {
      reasons.push(`bottom=${box.bottom.toFixed(1)}% > ${envelope.bottom}%`);
    }

    violations.push({
      beatId: beat.id,
      beatIndex,
      layerId: layer.id,
      layerName: layer.name || layer.kind,
      layerKind: layer.kind,
      box,
      reasons,
    });
  }

  return {
    envelope,
    violations,
    violationCount: violations.length,
    allSafe: violations.length === 0,
  };
}

export function auditDocSafeZone(doc: MotionDoc): SafeZoneAuditResult {
  const envelope = getSafeZoneEnvelope(doc.format.aspectRatio);
  const violations: LayerSafeViolation[] = [];
  doc.beats.forEach((beat, idx) => {
    const res = auditBeatSafeZone(beat, doc.format.aspectRatio, idx);
    violations.push(...res.violations);
  });
  return {
    envelope,
    violations,
    violationCount: violations.length,
    allSafe: violations.length === 0,
  };
}

export interface FitSafeZoneOptions {
  /** Allow automatic resizing (fontSizeMu, widthPct, heightScale, scale) when needed to fit inside the safe zone. Default: true */
  allowResize?: boolean;
  /** Skip locked beats/layers (true during AI auto-heal; false when user clicks 1-click Fit Safe Zone). Default: false */
  respectLocks?: boolean;
  /** Separate overlapping stacked elements inside the safe envelope. Default: true */
  decollide?: boolean;
}

export interface FitSafeZoneResult {
  beat: BeatNode;
  changedLayers: number;
  resizedLayers: number;
  notes: string[];
}

function clampSingleLayerToSafeEnvelope(
  layer: StageLayer,
  env: SafeZoneEnvelope,
  allowResize: boolean
): { layer: StageLayer; changed: boolean; resized: boolean } {
  let next: StageLayer = { ...layer };
  let resized = false;

  // Deliberate edge bleed is never "fitted": dragging a floor or column
  // fully inside the margins destroys the scenery the owner composed.
  if (isDeliberateBleed(layer, measureLayerSafeBox(layer, env.aspectRatio))) {
    return { layer, changed: false, resized: false };
  }

  const maxAllowedW = env.widthPct - 0.8;
  const maxAllowedH = env.heightPct - 0.8;

  if (allowResize) {
    // 1. Fit horizontal width first (widening narrow multi-line text in 16:9 if needed, or shrinking oversized widthPct/scale)
    let box = measureLayerSafeBox(next, env.aspectRatio);

    if (box.widthPct > maxAllowedW) {
      if (next.kind !== 'model3d' && next.widthPct > maxAllowedW) {
        next = { ...next, widthPct: Number(Math.max(12, maxAllowedW).toFixed(1)) };
        resized = true;
        box = measureLayerSafeBox(next, env.aspectRatio);
      }
      if (box.widthPct > maxAllowedW) {
        const factor = Math.max(0.32, (maxAllowedW - 0.4) / box.widthPct);
        next = {
          ...next,
          scale: Number(Math.max(0.3, (next.scale || 1) * factor).toFixed(3)),
        };
        resized = true;
      }
    }

    // 2. Fit vertical height if single element exceeds safe height
    box = measureLayerSafeBox(next, env.aspectRatio);
    if (box.heightPct > maxAllowedH) {
      // If text is narrow and wrapping onto many lines, widen widthPct inside safe bounds first!
      if (next.kind === 'text' && next.widthPct < env.widthPct - 6) {
        const wider = Math.min(env.widthPct - 2, Math.max(next.widthPct, 74));
        next = { ...next, widthPct: Number(wider.toFixed(1)) };
        resized = true;
        box = measureLayerSafeBox(next, env.aspectRatio);
      }

      if (box.heightPct > maxAllowedH) {
        const ratio = (maxAllowedH - 0.6) / box.heightPct;
        if (next.kind === 'text' || next.kind === 'metric') {
          const minMu =
            next.textRole === 'subtitle' || next.textRole === 'caption' ? 2.1 : 2.8;
          const nextMu = Math.max(minMu, next.fontSizeMu * ratio);
          next = { ...next, fontSizeMu: Number(nextMu.toFixed(2)) };
          resized = true;
          box = measureLayerSafeBox(next, env.aspectRatio);
        } else if (next.kind === 'widget') {
          const nextHs = Math.max(0.1, (next.heightScale || 1) * Math.max(0.1, ratio));
          next = { ...next, heightScale: Number(nextHs.toFixed(2)) };
          resized = true;
          box = measureLayerSafeBox(next, env.aspectRatio);
        }

        if (box.heightPct > maxAllowedH) {
          const scaleRatio = (maxAllowedH - 0.6) / box.heightPct;
          next = {
            ...next,
            scale: Number(Math.max(0.3, (next.scale || 1) * scaleRatio).toFixed(3)),
          };
          resized = true;
        }
      }
    }
  }

  // 3. Clamp motionTarget drift so animation trajectory also stays inside safe zone
  let box = measureLayerSafeBox(next, env.aspectRatio);
  if (next.motionTarget) {
    let { dxPct, dyPct, dScale } = next.motionTarget;
    if (allowResize && dScale > 0 && (box.widthPct > maxAllowedW || box.heightPct > maxAllowedH)) {
      dScale = 0;
      resized = true;
    }
    const footprint = measureLayerSafeBox({ ...next, motionTarget: { ...next.motionTarget, dxPct: 0, dyPct: 0, dScale } }, env.aspectRatio);
    const maxSpanX = Math.max(0, env.widthPct - footprint.widthPct);
    const maxSpanY = Math.max(0, env.heightPct - footprint.heightPct);
    if (Math.abs(dxPct) > maxSpanX) {
      dxPct = Number((Math.sign(dxPct) * maxSpanX).toFixed(1));
    }
    if (Math.abs(dyPct) > maxSpanY) {
      dyPct = Number((Math.sign(dyPct) * maxSpanY).toFixed(1));
    }
    next = {
      ...next,
      motionTarget: { ...next.motionTarget, dxPct, dyPct, dScale },
    };
    box = measureLayerSafeBox(next, env.aspectRatio);
  }

  // 4. Clamp center (x, y) so full bounding box (including drift) stays strictly inside [left..right] x [top..bottom]
  const minX = next.x + env.left - box.left;
  const maxX = next.x + env.right - box.right;
  const minY = next.y + env.top - box.top;
  const maxY = next.y + env.bottom - box.bottom;

  const safeCenterX =
    minX <= maxX ? Math.max(minX, Math.min(maxX, next.x)) : next.x + (env.left + env.right - box.left - box.right) / 2;
  const safeCenterY =
    minY <= maxY ? Math.max(minY, Math.min(maxY, next.y)) : next.y + (env.top + env.bottom - box.top - box.bottom) / 2;

  next = {
    ...next,
    x: Number(safeCenterX.toFixed(2)),
    y: Number(safeCenterY.toFixed(2)),
  };

  const changed =
    resized ||
    Math.abs(next.x - layer.x) > 0.05 ||
    Math.abs(next.y - layer.y) > 0.05 ||
    next.widthPct !== layer.widthPct ||
    next.fontSizeMu !== layer.fontSizeMu ||
    next.scale !== layer.scale ||
    next.heightScale !== layer.heightScale;

  return { layer: next, changed, resized };
}

/**
 * Fits all layers of a single beat strictly inside `getSafeZoneEnvelope(aspectRatio)`,
 * resizing oversized or crowded elements when `allowResize !== false` and resolving
 * vertical lane collisions so clamping into the safe zone never crushes elements together.
 */
export function fitBeatToSafeZone(
  beat: BeatNode,
  aspectRatio: AspectRatio,
  opts: FitSafeZoneOptions = {}
): FitSafeZoneResult {
  const allowResize = opts.allowResize ?? true;
  const respectLocks = opts.respectLocks ?? false;
  const decollide = opts.decollide ?? true;

  if (respectLocks && beat.locked) {
    return { beat, changedLayers: 0, resizedLayers: 0, notes: [] };
  }

  const env = getSafeZoneEnvelope(aspectRatio);
  const notes: string[] = [];
  let changedLayers = 0;
  let resizedLayers = 0;

  // Pass 1: Fit each individual layer's width, height & coordinates into the safe envelope
  let layers = beat.layers.map((lyr) => {
    if (respectLocks && lyr.locked) return lyr;
    const res = clampSingleLayerToSafeEnvelope(lyr, env, allowResize);
    if (res.changed) changedLayers++;
    if (res.resized) resizedLayers++;
    return res.layer;
  });

  // Pass 2: Group-preserving, text-priority de-collision.
  // The old lane reflow scattered layers across the canvas (artwork landing on text, labels
  // torn from their shapes). This solver moves whole groups as rigid units, never moves a
  // text-only unit while artwork can move instead, uses the minimum translation that clears
  // the pair, and guarantees the result is no worse than the input (otherwise it reverts).
  if (decollide && layers.length >= 2) {
    const gap = 1.6;
    interface Unit { key: string; indices: number[]; hasText: boolean; movable: boolean }
    const unitMap = new Map<string, Unit>();
    layers.forEach((lyr, idx) => {
      if (lyr.opacity <= 0.005 || lyr.layerRole === 'background' || lyr.kind === 'model3d') return;
      if (lyr.kind === 'shape' && lyr.shapeKind === 'frameBox') return; // decorative frames never push stacks
      const key = lyr.groupId || lyr.id;
      const unit = unitMap.get(key) ?? { key, indices: [], hasText: false, movable: true };
      unit.indices.push(idx);
      if (lyr.kind === 'text' || lyr.kind === 'metric') unit.hasText = true;
      if (respectLocks && lyr.locked) unit.movable = false;
      unitMap.set(key, unit);
    });
    const units = [...unitMap.values()];
    const unitsOverlapInTime = (uA: Unit, uB: Unit): boolean =>
      uA.indices.some((idxA) =>
        uB.indices.some((idxB) => layersOverlapInTime(layers[idxA], layers[idxB], beat.durationSec))
      );
    const boxOf = (unit: Unit) => {
      const boxes = unit.indices.map((idx) => measureLayerSafeBox(layers[idx], aspectRatio));
      const left = Math.min(...boxes.map((b) => b.left)); const right = Math.max(...boxes.map((b) => b.right));
      const top = Math.min(...boxes.map((b) => b.top)); const bottom = Math.max(...boxes.map((b) => b.bottom));
      return { left, right, top, bottom, widthPct: right - left, heightPct: bottom - top };
    };
    const overlapArea = (readingOnly = false) => {
      let area = 0;
      const boxes = units.map(boxOf);
      for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
        if (readingOnly && !units[i].hasText && !units[j].hasText) continue;
        if (units[i].key === units[j].key) continue;
        if (!unitsOverlapInTime(units[i], units[j])) continue;
        const ox = Math.min(boxes[i].right, boxes[j].right) - Math.max(boxes[i].left, boxes[j].left);
        const oy = Math.min(boxes[i].bottom, boxes[j].bottom) - Math.max(boxes[i].top, boxes[j].top);
        if (ox > 0 && oy > 0) area += ox * oy;
      }
      return area;
    };
    const beforeArea = overlapArea();
    const beforeReading = overlapArea(true);
    if (beforeArea > 0) {
      const snapshot = layers;
      layers = layers.map((lyr) => ({ ...lyr }));
      const translateUnit = (unit: Unit, dx: number, dy: number) => {
        for (const idx of unit.indices) layers[idx] = { ...layers[idx], x: Number((layers[idx].x + dx).toFixed(2)), y: Number((layers[idx].y + dy).toFixed(2)) };
      };
      const clampUnit = (unit: Unit) => {
        const box = boxOf(unit);
        let dx = 0; let dy = 0;
        if (box.left < env.left + 0.3) dx = env.left + 0.3 - box.left; else if (box.right > env.right - 0.3) dx = env.right - 0.3 - box.right;
        if (box.top < env.top + 0.3) dy = env.top + 0.3 - box.top; else if (box.bottom > env.bottom - 0.3) dy = env.bottom - 0.3 - box.bottom;
        if (dx || dy) translateUnit(unit, dx, dy);
      };
      const resolvePairs = () => {
      for (let iter = 0; iter < 60; iter++) {
        const boxes = units.map(boxOf);
        let pair: [number, number] | null = null;
        outer: for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
          if (!unitsOverlapInTime(units[i], units[j])) continue;
          const ox = Math.min(boxes[i].right, boxes[j].right) - Math.max(boxes[i].left, boxes[j].left);
          const oy = Math.min(boxes[i].bottom, boxes[j].bottom) - Math.max(boxes[i].top, boxes[j].top);
          if (ox > 0.75 && oy > 0.75) { pair = [i, j]; break outer; }
        }
        if (!pair) break;
        const [ai, bi] = pair;
        const A = units[ai]; const B = units[bi];
        const mover = A.movable && B.movable
          ? (A.hasText !== B.hasText ? (A.hasText ? B : A) : ((boxes[ai].widthPct * boxes[ai].heightPct) <= (boxes[bi].widthPct * boxes[bi].heightPct) ? A : B))
          : (A.movable ? A : B.movable ? B : null);
        if (!mover) break;
        const moverIdx = units.indexOf(mover);
        const moverBox = boxes[moverIdx];
        const otherBox = mover === A ? boxes[bi] : boxes[ai];
        const shifts: Array<[number, number]> = [
          [otherBox.right + gap - moverBox.left, 0],
          [-(moverBox.right + gap - otherBox.left), 0],
          [0, otherBox.bottom + gap - moverBox.top],
          [0, -(moverBox.bottom + gap - otherBox.top)],
        ];
        // Score every escape direction: never increase reading-area (text) overlap,
        // then minimise total overlap, then travel distance.
        let best: { dx: number; dy: number; reading: number; total: number; dist: number } | null = null;
        const saved = mover.indices.map((idx) => ({ ...layers[idx] }));
        for (const [dx, dy] of shifts) {
          translateUnit(mover, dx, dy);
          clampUnit(mover);
          const reading = overlapArea(true);
          const total = overlapArea();
          const dist = Math.abs(dx) + Math.abs(dy);
          if (!best || reading < best.reading || (reading === best.reading && (total < best.total || (total === best.total && dist < best.dist)))) best = { dx, dy, reading, total, dist };
          mover.indices.forEach((idx, k) => { layers[idx] = { ...saved[k] }; });
        }
        if (!best || (best.reading >= beforeReading && best.total >= beforeArea && iter > 0)) break;
        translateUnit(mover, best.dx, best.dy);
        clampUnit(mover);
      }
      };
      resolvePairs();
      // Last resort when translation alone cannot fit the envelope: shrink ARTWORK units
      // (never text size) a little at a time and re-resolve. This replaces the old lane
      // compression without scattering positions or tearing groups apart.
      if (allowResize) {
        for (let round = 0; round < 10 && overlapArea(true) > 0.01; round++) {
          const artUnits = units.filter((unit) => !unit.hasText && unit.movable);
          if (!artUnits.length) break;
          artUnits.sort((a, b) => {
            const ba = boxOf(b); const bb = boxOf(a);
            return ba.widthPct * ba.heightPct - bb.widthPct * bb.heightPct;
          });
          const target = artUnits[0];
          for (const idx of target.indices) {
            const lyr = layers[idx];
            layers[idx] = {
              ...lyr,
              widthPct: Math.max(0.5, Number((lyr.widthPct * 0.88).toFixed(2))),
              scale: Number(Math.max(0.3, (lyr.scale || 1) * 0.94).toFixed(3)),
              heightScale: Number(Math.max(0.1, (lyr.heightScale || 1) * 0.94).toFixed(3)),
            };
          }
          resizedLayers += target.indices.length;
          resolvePairs();
        }
        if (overlapArea(true) < beforeReading) notes.push('Shrank oversized artwork so text stays readable inside the safe zone');
      }
      // Hard guarantee: fitting must never increase reading-area overlap or total overlap.
      if (overlapArea(true) > beforeReading || overlapArea() > beforeArea) layers = snapshot;
      else if (overlapArea() < beforeArea) notes.push('De-collided artwork around text without scattering groups');
    }
  }

  // Pass 3: Final strict safe-envelope guarantee pass on every unlocked layer
  layers = layers.map((lyr, idx) => {
    if (respectLocks && lyr.locked) return lyr;
    const finalPass = clampSingleLayerToSafeEnvelope(lyr, env, allowResize);
    const orig = beat.layers[idx];
    if (
      Math.abs(finalPass.layer.x - orig.x) > 0.2 ||
      Math.abs(finalPass.layer.y - orig.y) > 0.2 ||
      finalPass.layer.scale !== orig.scale ||
      finalPass.layer.fontSizeMu !== orig.fontSizeMu ||
      finalPass.layer.widthPct !== orig.widthPct
    ) {
      notes.push(
        `Fitted "${finalPass.layer.name || finalPass.layer.kind}" into ${aspectRatio} safe zone`
      );
    }
    return finalPass.layer;
  });

  // Recount accurate changed layers against original beat
  changedLayers = layers.filter((l, i) => {
    const o = beat.layers[i];
    return (
      Math.abs(l.x - o.x) > 0.05 ||
      Math.abs(l.y - o.y) > 0.05 ||
      l.widthPct !== o.widthPct ||
      l.fontSizeMu !== o.fontSizeMu ||
      l.scale !== o.scale ||
      l.heightScale !== o.heightScale
    );
  }).length;

  return {
    beat: { ...beat, layers },
    changedLayers,
    resizedLayers,
    notes,
  };
}

export function fitDocToSafeZone(
  rawDoc: MotionDoc,
  opts: FitSafeZoneOptions & { onlyBeatId?: string | null } = {}
): {
  doc: MotionDoc;
  changedBeats: number;
  changedLayers: number;
  resizedLayers: number;
  notes: string[];
} {
  // Auto-layout children carry derived x/y (their container places them). Fit the resolved layout, not the raw
  // authored values: an unresolved child at (0, 0) reads as off-stage and makes the fitter scale its container.
  const doc = normalizeMotionDoc(rawDoc);
  let changedBeats = 0;
  let changedLayers = 0;
  let resizedLayers = 0;
  const notes: string[] = [];

  const nextBeats = doc.beats.map((beat, idx) => {
    if (opts.onlyBeatId && beat.id !== opts.onlyBeatId) {
      return beat;
    }
    const res = fitBeatToSafeZone(beat, doc.format.aspectRatio, opts);
    // A persisted group is one visual object. Safe-zone fitting must apply the
    // representative member's transform to every child instead of decolliding
    // and resizing children independently.
    const groupedIds = new Map<string, StageLayer[]>();
    for (const layer of beat.layers) if (layer.groupId) groupedIds.set(layer.groupId, [...(groupedIds.get(layer.groupId) ?? []), layer]);
    let fittedBeat = res.beat;
    for (const members of groupedIds.values()) {
      if (members.length < 2) continue;
      const anchor = members[0];
      const fittedAnchor = fittedBeat.layers.find((layer) => layer.id === anchor.id);
      if (!fittedAnchor) continue;
      const widthRatio = fittedAnchor.widthPct / Math.max(0.01, anchor.widthPct);
      const scaleRatio = fittedAnchor.scale / Math.max(0.01, anchor.scale);
      const heightRatio = (fittedAnchor.heightScale ?? 1) / Math.max(0.01, anchor.heightScale ?? 1);
      const memberIds = new Set(members.map((member) => member.id));
      fittedBeat = { ...fittedBeat, layers: fittedBeat.layers.map((layer) => {
        if (!memberIds.has(layer.id)) return layer;
        const original = members.find((member) => member.id === layer.id)!;
        return {
          ...layer,
          x: Number((fittedAnchor.x + (original.x - anchor.x) * widthRatio).toFixed(1)),
          y: Number((fittedAnchor.y + (original.y - anchor.y) * heightRatio).toFixed(1)),
          widthPct: Number((original.widthPct * widthRatio).toFixed(1)),
          scale: Number((original.scale * scaleRatio).toFixed(2)),
          heightScale: Number(((original.heightScale ?? 1) * heightRatio).toFixed(2)),
        };
      }) };
    }
    // Never-worse, never-scatter gate (owner incident, camera-test-reel):
    // adopt a beat's fit only when violations do not increase AND no
    // bystander layer (one that was not violating) is dragged more than
    // 15 points. Violating layers themselves may travel as far as they
    // must to become readable. The old code applied any change blindly:
    // one click let the group-sync canonise a bleeding floor's 26.9pt
    // clamp as a whole-scene translation and left MORE violations (3 -> 5).
    const beforeAudit = auditBeatSafeZone(beat, doc.format.aspectRatio, idx);
    const afterViolations = auditBeatSafeZone(fittedBeat, doc.format.aspectRatio, idx).violationCount;
    const violatorIds = new Set(beforeAudit.violations.map((violation) => violation.layerId));
    const bystanderShift = fittedBeat.layers.reduce((max, layer, li) => {
      const orig = beat.layers[li];
      if (!orig || violatorIds.has(layer.id)) return max;
      return Math.max(max, Math.abs(layer.x - orig.x), Math.abs(layer.y - orig.y));
    }, 0);
    const adopt = res.changedLayers > 0 && afterViolations <= beforeAudit.violationCount && bystanderShift <= 15;
    if (!adopt) return beat;
    changedBeats++;
    changedLayers += res.changedLayers;
    resizedLayers += res.resizedLayers;
    notes.push(...res.notes.map((n) => `Beat ${idx + 1}: ${n}`));
    return fittedBeat;
  });

  // Fitting may move a container, so re-derive its children from the fitted container.
  return {
    doc: normalizeMotionDoc({ ...doc, beats: nextBeats }),
    changedBeats,
    changedLayers,
    resizedLayers,
    notes,
  };
}

/**
 * Maps a beat cleanly from `fromAspect` to `toAspect` (`9:16` <-> `16:9` <-> `1:1` <-> `4:5` <-> `5:4` <-> `4:3`)
 * and finishes with `fitBeatToSafeZone(reflowedBeat, toAspect)` so ZERO elements ever extend
 * outside the new aspect ratio's Safe Zone!
 */
export function transformBeatForAspectRatio(
  beat: BeatNode,
  fromAspect: AspectRatio,
  toAspect: AspectRatio,
  isFinalCta = false
): BeatNode {
  if (fromAspect === toAspect) {
    return fitBeatToSafeZone(beat, toAspect, {
      allowResize: true,
      respectLocks: false,
      decollide: true,
    }).beat;
  }

  const fromEnv = getSafeZoneEnvelope(fromAspect);
  const toEnv = getSafeZoneEnvelope(toAspect);

  const isWideTarget =
    toAspect === '16:9' || toAspect === '4:3' || toAspect === '5:4';
  const isPortraitTarget = toAspect === '9:16' || toAspect === '4:5';
  const isSquareTarget = toAspect === '1:1';

  // Helper: map normalized position within `fromEnv` into `toEnv`
  const mapSafeCoord = (x: number, y: number): { x: number; y: number } => {
    const ux = (x - fromEnv.left) / Math.max(1, fromEnv.widthPct);
    const uy = (y - fromEnv.top) / Math.max(1, fromEnv.heightPct);
    return {
      x: Number((toEnv.left + Math.max(0.05, Math.min(0.95, ux)) * toEnv.widthPct).toFixed(1)),
      y: Number((toEnv.top + Math.max(0.05, Math.min(0.95, uy)) * toEnv.heightPct).toFixed(1)),
    };
  };

  let candidateBeat: BeatNode = beat;

  if (isFinalCta || beat.layers.length <= 1) {
    candidateBeat = {
      ...beat,
      layers: beat.layers.map((l) => {
        const mapped = mapSafeCoord(l.x, l.y);
        const nextWidth = isPortraitTarget
          ? Math.min(82, Math.max(l.widthPct, l.kind === 'text' ? 76 : l.widthPct))
          : isWideTarget
          ? Math.min(72, l.widthPct)
          : Math.min(78, l.widthPct);
        return {
          ...l,
          x: Math.abs(l.x - 50) <= 4 ? 50 : mapped.x,
          y: Math.abs(l.y - 50) <= 4 ? 50 : mapped.y,
          widthPct: nextWidth,
        };
      }),
    };
  } else {
    const indexed = beat.layers.map((l, idx) => ({ l, idx }));
    const textItems = indexed
      .filter(({ l }) => l.kind === 'text')
      .sort((a, c) => a.l.y - c.l.y || a.idx - c.idx);
    const visualItems = indexed
      .filter(({ l }) => l.kind !== 'text' && l.kind !== 'shape')
      .sort((a, c) => a.l.y - c.l.y || a.l.x - c.l.x || a.idx - c.idx);
    const shapeItems = indexed.filter(({ l }) => l.kind === 'shape');

    if (isWideTarget) {
      const patchedById = new Map<string, StageLayer>();

      if (textItems.length >= 1 && textItems.length <= 2 && visualItems.length === 1) {
        if (textItems.length === 1) {
          const t0 = textItems[0].l;
          patchedById.set(t0.id, {
            ...t0,
            x: 30,
            y: 48,
            widthPct: 40,
            align: 'left',
            fontSizeMu: Math.min(t0.fontSizeMu, 6.0),
          });
        } else {
          const head = textItems[0].l;
          const sub = textItems[1].l;
          patchedById.set(head.id, {
            ...head,
            x: 28,
            y: 35,
            widthPct: 40,
            align: 'left',
            fontSizeMu: Math.min(head.fontSizeMu, 5.6),
          });
          patchedById.set(sub.id, {
            ...sub,
            x: 28,
            y: 62,
            widthPct: 40,
            align: 'left',
            fontSizeMu: Math.min(sub.fontSizeMu, 2.4),
          });
        }
        const vis = visualItems[0].l;
        patchedById.set(vis.id, {
          ...vis,
          x: 74,
          y: 49,
          widthPct: 38,
          heightScale:
            vis.kind === 'widget' ? Math.min(vis.heightScale || 1, 0.92) : vis.heightScale,
        });
        shapeItems.forEach(({ l }) =>
          patchedById.set(l.id, {
            ...l,
            x: 28,
            y: 77,
            widthPct: Math.min(32, l.widthPct),
          })
        );
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
        };
      } else if (textItems.length <= 2 && visualItems.length === 2) {
        if (textItems.length === 1) {
          const t0 = textItems[0].l;
          patchedById.set(t0.id, {
            ...t0,
            x: 50,
            y: 22,
            widthPct: 80,
            align: 'center',
            fontSizeMu: Math.min(t0.fontSizeMu, 5.0),
          });
        } else if (textItems.length === 2) {
          const head = textItems[0].l;
          const sub = textItems[1].l;
          patchedById.set(head.id, {
            ...head,
            x: 50,
            y: 20,
            widthPct: 80,
            align: 'center',
            fontSizeMu: Math.min(head.fontSizeMu, 4.7),
          });
          patchedById.set(sub.id, {
            ...sub,
            x: 50,
            y: 35,
            widthPct: 74,
            align: 'center',
            fontSizeMu: Math.min(sub.fontSizeMu, 2.2),
          });
        }
        const cardY = textItems.length === 0 ? 49 : textItems.length === 1 ? 60 : 65;
        patchedById.set(visualItems[0].l.id, {
          ...visualItems[0].l,
          x: 27,
          y: cardY,
          widthPct: 40,
          heightScale:
            visualItems[0].l.kind === 'widget'
              ? Math.min(visualItems[0].l.heightScale || 1, 0.85)
              : visualItems[0].l.heightScale,
        });
        patchedById.set(visualItems[1].l.id, {
          ...visualItems[1].l,
          x: 73,
          y: cardY,
          widthPct: 40,
          heightScale:
            visualItems[1].l.kind === 'widget'
              ? Math.min(visualItems[1].l.heightScale || 1, 0.85)
              : visualItems[1].l.heightScale,
        });
        shapeItems.forEach(({ l }) => {
          const m = mapSafeCoord(l.x, l.y);
          patchedById.set(l.id, { ...l, x: m.x, y: m.y, widthPct: Math.min(36, l.widthPct) });
        });
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
        };
      } else if (visualItems.length >= 3) {
        const hasText = textItems.length > 0;
        if (hasText) {
          const head = textItems[0].l;
          patchedById.set(head.id, {
            ...head,
            x: 50,
            y: 18,
            widthPct: 80,
            align: 'center',
            fontSizeMu: Math.min(head.fontSizeMu, 4.3),
          });
          textItems.slice(1).forEach(({ l }, ti) => {
            patchedById.set(l.id, {
              ...l,
              x: 50,
              y: 29 + ti * 8,
              widthPct: 74,
              align: 'center',
              fontSizeMu: Math.min(l.fontSizeMu, 2.1),
            });
          });
        }
        if (visualItems.length === 3) {
          const rowY = hasText ? 62 : 49;
          const xs = [21, 50, 79];
          visualItems.forEach(({ l }, vi) => {
            patchedById.set(l.id, {
              ...l,
              x: xs[vi],
              y: rowY,
              widthPct: 26,
              heightScale:
                l.kind === 'widget' ? Math.min(l.heightScale || 1, 0.82) : l.heightScale,
            });
          });
        } else {
          const topRowY = hasText ? 46 : 33;
          const botRowY = hasText ? 73 : 69;
          visualItems.forEach(({ l }, vi) => {
            const col = vi % 2;
            const row = Math.floor(vi / 2);
            patchedById.set(l.id, {
              ...l,
              x: col === 0 ? 29 : 71,
              y: row === 0 ? topRowY : botRowY,
              widthPct: 37,
              heightScale:
                l.kind === 'widget' ? Math.min(l.heightScale || 1, 0.76) : l.heightScale,
            });
          });
        }
        shapeItems.forEach(({ l }) => {
          const m = mapSafeCoord(l.x, l.y);
          patchedById.set(l.id, { ...l, x: m.x, y: m.y, widthPct: Math.min(34, l.widthPct) });
        });
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
        };
      } else {
        // Custom freeform / multi-text composition -> map proportionally into widescreen safe zone
        candidateBeat = {
          ...beat,
          layers: beat.layers.map((l) => {
            const m = mapSafeCoord(l.x, l.y);
            return {
              ...l,
              x: Math.abs(l.x - 50) <= 4 ? 50 : m.x,
              y: m.y,
              widthPct: Math.min(76, l.widthPct),
            };
          }),
        };
      }
    } else if (isSquareTarget && visualItems.length === 2 && textItems.length <= 2) {
      const patchedById = new Map<string, StageLayer>();
      if (textItems[0]) {
        patchedById.set(textItems[0].l.id, {
          ...textItems[0].l,
          x: 50,
          y: 22,
          widthPct: 80,
          align: 'center',
          fontSizeMu: Math.min(textItems[0].l.fontSizeMu, 5.2),
        });
      }
      if (textItems[1]) {
        patchedById.set(textItems[1].l.id, {
          ...textItems[1].l,
          x: 50,
          y: 37,
          widthPct: 76,
          align: 'center',
          fontSizeMu: Math.min(textItems[1].l.fontSizeMu, 2.3),
        });
      }
      const rowY = textItems.length >= 2 ? 65 : 58;
      patchedById.set(visualItems[0].l.id, {
        ...visualItems[0].l,
        x: 29,
        y: rowY,
        widthPct: 38,
      });
      patchedById.set(visualItems[1].l.id, {
        ...visualItems[1].l,
        x: 71,
        y: rowY,
        widthPct: 38,
      });
      shapeItems.forEach(({ l }) => {
        const m = mapSafeCoord(l.x, l.y);
        patchedById.set(l.id, { ...l, x: m.x, y: m.y, widthPct: Math.min(38, l.widthPct) });
      });
      candidateBeat = {
        ...beat,
        layers: beat.layers.map((l) => patchedById.get(l.id) ?? l),
      };
    } else if (isPortraitTarget) {
      // Reflowing into 9:16 or 4:5 portrait -> clean centered vertical stack inside safe envelope
      const ordered = [...textItems, ...visualItems, ...shapeItems].map(({ l }) => ({
        ...l,
        x: 50,
        widthPct:
          l.kind === 'model3d'
            ? 56
            : l.kind === 'shape'
            ? Math.min(44, l.widthPct)
            : Math.min(82, Math.max(l.widthPct, l.kind === 'text' ? 78 : 74)),
        ...(l.kind === 'text' || l.kind === 'metric' ? { align: 'center' as const } : {}),
      }));

      const step = toEnv.heightPct / Math.max(1, ordered.length);
      const byId = new Map<string, StageLayer>();
      ordered.forEach((l, k) => {
        const cy = toEnv.top + step * (k + 0.5);
        byId.set(l.id, { ...l, y: Number(cy.toFixed(1)) });
      });
      candidateBeat = {
        ...beat,
        layers: beat.layers.map((l) => byId.get(l.id) ?? l),
      };
    } else {
      candidateBeat = {
        ...beat,
        layers: beat.layers.map((l) => {
          const m = mapSafeCoord(l.x, l.y);
          return {
            ...l,
            x: Math.abs(l.x - 50) <= 4 ? 50 : m.x,
            y: m.y,
            widthPct: Math.min(toEnv.widthPct - 4, l.widthPct),
          };
        }),
      };
    }
  }

  // Priority 6: Smart autoLayout reflow across orientation flips (row <-> column)
  const fromVertical = fromAspect === '9:16' || fromAspect === '4:5';
  const toVertical = toAspect === '9:16' || toAspect === '4:5';
  if (fromVertical !== toVertical) {
    candidateBeat = {
      ...candidateBeat,
      layers: candidateBeat.layers.map((l) =>
        l.autoLayout
          ? {
              ...l,
              autoLayout: {
                ...l.autoLayout,
                mode:
                  toVertical && l.autoLayout.mode === 'row'
                    ? 'column'
                    : !toVertical && l.autoLayout.mode === 'column'
                    ? 'row'
                    : l.autoLayout.mode,
              },
            }
          : l
      ),
    };
  }

  // Final Ironclad Guarantee: fit & resize every layer inside `toAspect`'s Safe Zone Envelope!
  return fitBeatToSafeZone(candidateBeat, toAspect, {
    allowResize: true,
    respectLocks: false,
    decollide: true,
  }).beat;
}

export function transformDocAspectRatio(doc: MotionDoc, toAspect: AspectRatio): MotionDoc {
  const fromAspect = doc.format.aspectRatio;
  return {
    ...doc,
    format: { ...doc.format, aspectRatio: toAspect },
    beats: doc.beats.map((b, idx) => {
      const isFinalCta = idx === doc.beats.length - 1 && b.role === 'cta';
      return transformBeatForAspectRatio(b, fromAspect, toAspect, isFinalCta);
    }),
  };
}
