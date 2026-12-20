import { audioReactiveScale } from '../audio/audioEnvelope';
import svgpath from 'svgpath';
import type { BeatNode, LayerState, MotionChannel, MotionEasing, StageLayer } from '../types/motionDoc';
import { evaluateLayerTimeRemap, evaluateMotionExpression, evaluateRovingPosition } from './motionExpressions';
import { clamp, evaluateLayerEasingCurve, evaluatePhysics2D, lerp, seededScatterPoint } from './physics';
import { connectorPoseFor, cursorPoseAt } from './primitives';

/**
 * Phase 5 deterministic motion evaluator.
 *
 * Pure function of (layer, beat-local time, sibling layers): seeking, pausing, thumbnails,
 * snapshots and export frames all evaluate the exact same pose with no frame accumulation.
 * Legacy entrance presets and `motionTarget` drift remain owned by the render surfaces;
 * this evaluator resolves only explicit Phase 5 channels: property keyframes, seeded
 * procedural modifiers, path-following motion, parent/child rigs, constraints and path morphs.
 */

export function solveCubicBezierY(x1: number, y1: number, x2: number, y2: number, xTarget: number): number {
  const x = clamp(xTarget, 0, 1);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - x;
    const d = sampleDX(t);
    if (Math.abs(err) < 1e-5) break;
    if (Math.abs(d) > 1e-5) t = clamp(t - err / d, 0, 1);
  }
  return ((ay * t + by) * t + cy) * t;
}

export function applyMotionEasing(easing: MotionEasing, u: number, segmentSec = 1): number {
  const t = clamp(u, 0, 1);
  if (easing === 'hold') return t >= 1 ? 1 : 0;
  if (easing === 'linear') return t;
  return evaluateLayerEasingCurve(easing, t * Math.max(0.1, segmentSec), Math.max(0.1, segmentSec), false);
}

/** Sample one keyframed channel at a beat-local time. Keys are absolute values; ends hold. */
export function sampleMotionChannel(layer: StageLayer, channel: MotionChannel, timeSec: number): number | undefined {
  const keys = (layer.motionKeyframes ?? []).filter((key) => key.channel === channel).sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
  if (!keys.length) return undefined;
  if (timeSec <= keys[0].timeSec) return keys[0].value;
  const last = keys[keys.length - 1];
  if (timeSec >= last.timeSec) return last.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = Math.max(1e-6, b.timeSec - a.timeSec);
      const u = (timeSec - a.timeSec) / span;
      const eased = a.spring
        ? evaluateLayerEasingCurve(a.easing, timeSec - a.timeSec, span, false, a.bezier, a.spring)
        : a.bezier
          ? solveCubicBezierY(a.bezier[0], a.bezier[1], a.bezier[2], a.bezier[3], u)
          : applyMotionEasing(a.easing, u, span);
      return lerp(a.value, b.value, eased);
    }
  }
  return last.value;
}

type Pt = { x: number; y: number };

/** Flatten SVG path data (M/L/H/V/C/S/Q/T/Z; arcs approximated by their endpoint) to polyline points. */
export function flattenPathPoints(data: string, curveSteps = 20): Pt[] {
  let segments: unknown[][];
  try {
    segments = (svgpath(data).abs() as unknown as { segments: unknown[][] }).segments;
  } catch {
    return [];
  }
  const points: Pt[] = [];
  let current: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  let prevCubicControl: Pt | null = null;
  let prevQuadControl: Pt | null = null;
  const push = (p: Pt) => { if (!points.length || Math.abs(points[points.length - 1].x - p.x) > 1e-9 || Math.abs(points[points.length - 1].y - p.y) > 1e-9) points.push(p); };
  const cubic = (p0: Pt, p1: Pt, p2: Pt, p3: Pt) => {
    for (let i = 1; i <= curveSteps; i++) {
      const t = i / curveSteps;
      const mt = 1 - t;
      push({
        x: mt ** 3 * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t ** 3 * p3.x,
        y: mt ** 3 * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t ** 3 * p3.y,
      });
    }
    current = { ...p3 };
  };
  const quad = (p0: Pt, p1: Pt, p2: Pt) => {
    for (let i = 1; i <= curveSteps; i++) {
      const t = i / curveSteps;
      const mt = 1 - t;
      push({ x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x, y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y });
    }
    current = { ...p2 };
  };
  for (const segment of segments) {
    const cmd = String(segment[0]);
    const n = (i: number) => Number(segment[i] ?? 0);
    switch (cmd) {
      case 'M': current = { x: n(1), y: n(2) }; start = { ...current }; push(current); prevCubicControl = prevQuadControl = null; break;
      case 'L': case 'T': current = { x: n(1), y: n(2) }; push(current); if (cmd === 'L') prevCubicControl = prevQuadControl = null; break;
      case 'H': current = { x: n(1), y: current.y }; push(current); break;
      case 'V': current = { x: current.x, y: n(1) }; push(current); break;
      case 'C': { const c1 = { x: n(1), y: n(2) }; const c2 = { x: n(3), y: n(4) }; cubic(current, c1, c2, { x: n(5), y: n(6) }); prevCubicControl = c2; prevQuadControl = null; break; }
      case 'S': { const c1 = prevCubicControl ? { x: 2 * current.x - prevCubicControl.x, y: 2 * current.y - prevCubicControl.y } : { ...current }; const c2 = { x: n(1), y: n(2) }; cubic(current, c1, c2, { x: n(3), y: n(4) }); prevCubicControl = c2; prevQuadControl = null; break; }
      case 'Q': { const c = { x: n(1), y: n(2) }; quad(current, c, { x: n(3), y: n(4) }); prevQuadControl = c; prevCubicControl = null; break; }
      case 'A': current = { x: n(6), y: n(7) }; push(current); prevCubicControl = prevQuadControl = null; break;
      case 'Z': push({ ...start }); current = { ...start }; prevCubicControl = prevQuadControl = null; break;
      default: break;
    }
    if (cmd === 'T') {
      const c: Pt = prevQuadControl ? { x: 2 * current.x - prevQuadControl.x, y: 2 * current.y - prevQuadControl.y } : { ...current };
      // T endpoint was already pushed above; refine by treating as quad from previous point is skipped for determinism.
      prevQuadControl = c; prevCubicControl = null;
    }
  }
  return points;
}

function cumulativeLengths(points: Pt[]): number[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return lengths;
}

/** Sample a path at a 0..1 progress by arc length. Returns point + tangent angle (degrees), or null. */
export function samplePathAtProgress(data: string, progress: number): { x: number; y: number; angleDeg: number } | null {
  const points = flattenPathPoints(data);
  if (!points.length) return null;
  if (points.length === 1) return { ...points[0], angleDeg: 0 };
  const lengths = cumulativeLengths(points);
  const total = lengths[lengths.length - 1];
  if (total <= 0) return { ...points[0], angleDeg: 0 };
  const target = clamp(progress, 0, 1) * total;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < target) i++;
  const span = Math.max(1e-9, lengths[i] - lengths[i - 1]);
  const u = clamp((target - lengths[i - 1]) / span, 0, 1);
  const a = points[i - 1];
  const b = points[i];
  return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
}

/** Phase H: arc-length-even samples WITH tangent angles, for path duplicators. */
export function samplePathEvenly(data: string, count: number): { x: number; y: number; angleDeg: number }[] {
  const n = Math.max(2, Math.min(256, Math.round(count)));
  const out: { x: number; y: number; angleDeg: number }[] = [];
  for (let k = 0; k < n; k++) {
    const s = samplePathAtProgress(data, k / (n - 1));
    if (s) out.push(s);
  }
  return out;
}

export function duplicatorPathContext(layer: StageLayer, siblings: readonly StageLayer[]): { samples: { x: number; y: number; angleDeg: number }[]; bounds: { minX: number; minY: number; w: number; h: number } } | undefined {
  if (layer.duplicatorDistribution !== 'path') return undefined;
  const pathLayer = siblings.find((candidate) => candidate.id === layer.duplicatorPathLayerId);
  if (!pathLayer?.vectorPathData) return undefined;
  const samples = samplePathEvenly(pathLayer.vectorPathData, 96);
  if (!samples.length) return undefined;
  return { samples, bounds: parseViewBox(pathLayer.vectorViewBox) };
}

/** Resample a path to exactly `count` arc-length-even points (topology normalization for morphs). */
export function resamplePathPoints(data: string, count: number): Pt[] {
  const points = flattenPathPoints(data);
  if (!points.length) return [];
  const lengths = cumulativeLengths(points);
  const total = lengths[lengths.length - 1];
  const out: Pt[] = [];
  for (let k = 0; k < count; k++) {
    if (total <= 0) { out.push({ ...points[0] }); continue; }
    const target = (k / Math.max(1, count - 1)) * total;
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < target) i++;
    const span = Math.max(1e-9, lengths[i] - lengths[i - 1]);
    const u = clamp((target - lengths[i - 1]) / span, 0, 1);
    out.push({ x: lerp(points[i - 1].x, points[i].x, u), y: lerp(points[i - 1].y, points[i].y, u) });
  }
  return out;
}

/** Interpolate two paths by resampled point correspondence. 0 = source geometry, 1 = target geometry. */
export function morphPathData(sourceData: string, targetData: string, progress: number, samplePoints = 48): string {
  const a = resamplePathPoints(sourceData, samplePoints);
  const b = resamplePathPoints(targetData, samplePoints);
  if (!a.length || !b.length || a.length !== b.length) return progress >= 0.5 ? targetData : sourceData;
  const t = clamp(progress, 0, 1);
  const pts = a.map((p, i) => `${i === 0 ? 'M' : 'L'} ${lerp(p.x, b[i].x, t).toFixed(2)} ${lerp(p.y, b[i].y, t).toFixed(2)}`);
  return `${pts.join(' ')} Z`;
}

function parseViewBox(value: string | undefined): { minX: number; minY: number; w: number; h: number } {
  const n = String(value ?? '0 0 100 100').trim().split(/[\s,]+/).map(Number);
  return { minX: n[0] || 0, minY: n[1] || 0, w: n[2] > 0 ? n[2] : 100, h: n[3] > 0 ? n[3] : 100 };
}

function applyChannel(layer: StageLayer, channel: MotionChannel, value: number): void {
  switch (channel) {
    case 'x': layer.x = clamp(value, -500, 600); break;
    case 'y': layer.y = clamp(value, -500, 600); break;
    case 'scale': layer.scale = clamp(value, 0, 3.5); break;
    case 'rotationDeg': layer.rotationDeg = clamp(value, -360, 360); break;
    case 'opacity': layer.opacity = clamp(value, 0, 1); break;
    case 'widthPct': layer.widthPct = clamp(value, 0.5, 500); break;
    case 'scrollX': layer.scrollX = clamp(value, -10000, 10000); break;
    case 'scrollY': layer.scrollY = clamp(value, -10000, 10000); break;
    case 'heightPct': layer.heightScale = clamp(value / 100, 0.1, 3); break;
    case 'cornerRadiusPx': {
      const cr = clamp(value, 0, 256);
      layer.cornerRadiusPx = cr;
      layer.glassmorphic = { ...(layer.glassmorphic ?? { enabled: false, blurPx: 16, tintOpacity: 0.18, borderOpacity: 0.35, cornerRadius: 18 }), cornerRadius: Math.min(64, cr) };
      break;
    }
    case 'blurPx': layer.blurPx = clamp(value, 0, 60); break;
    case 'vectorTrimStart': layer.vectorTrimStart = clamp(value, 0, 1); break;
    case 'vectorTrimEnd': layer.vectorTrimEnd = clamp(value, 0, 1); break;
    case 'vectorRepeaterCopies': layer.vectorRepeaterCopies = clamp(Math.round(value), 1, 128); break;
    case 'vectorStrokeWidth': layer.vectorStrokeWidth = clamp(value, 0, 24); break;
    // Milestone B (Phase 5 item 6): keyframeable extra tracking (em) for kinetic type.
    case 'letterSpacingEm': layer.letterSpacingEm = clamp(value, -0.2, 0.5); break;
    case 'morphProgress': break; // consumed by path morph below
    // Phase 9: 3D transform channels for model3d/rig layers (Stage+export parity).
    case 'rot3dX': layer.rot3dX = clamp(value, -180, 180); break;
    case 'rot3dY': layer.rot3dY = clamp(value, -180, 180); break;
    case 'rot3dZ': layer.rot3dZ = clamp(value, -180, 180); break;
    case 'zDepth': layer.zDepth = clamp(value, -240, 240); layer.z = layer.zDepth; break;
    case 'perspectivePx': layer.perspectivePx = clamp(value, 120, 4000); break;
    case 'formationProgress': layer.formationProgress = clamp(value, 0, 1); break;
    // Macro 3D (v0.13.5): exploded-assembly + GLB clip progress (keyframeable).
    case 'explodeProgress': layer.explodeProgress = clamp(value, 0, 1); break;
    case 'glbClipProgress': layer.glbClipProgress = clamp(value, 0, 1); break;
  }
}

const KEYFRAME_CHANNELS: MotionChannel[] = ['x', 'y', 'scale', 'rotationDeg', 'opacity', 'widthPct', 'blurPx', 'vectorTrimStart', 'vectorTrimEnd', 'vectorRepeaterCopies', 'vectorStrokeWidth', 'rot3dX', 'rot3dY', 'rot3dZ', 'zDepth', 'perspectivePx', 'formationProgress', 'letterSpacingEm', 'scrollX', 'scrollY', 'heightPct', 'cornerRadiusPx', 'explodeProgress', 'glbClipProgress'];

function readNumericChannel(layer: StageLayer, channel: string): number | undefined {
  switch (channel) {
    case 'x': return layer.x;
    case 'y': return layer.y;
    case 'scale': return layer.scale;
    case 'rotationDeg': return layer.rotationDeg;
    case 'opacity': return layer.opacity;
    case 'widthPct': return layer.widthPct;
    case 'blurPx': return layer.blurPx ?? 0;
    case 'vectorTrimStart': return layer.vectorTrimStart ?? 0;
    case 'vectorTrimEnd': return layer.vectorTrimEnd ?? 1;
    case 'vectorRepeaterCopies': return layer.vectorRepeaterCopies ?? 1;
    case 'vectorStrokeWidth': return layer.vectorStrokeWidth ?? 2;
    case 'rot3dX': return layer.rot3dX ?? 0;
    case 'rot3dY': return layer.rot3dY ?? 0;
    case 'z': return layer.z;
    case 'zDepth': return layer.zDepth || layer.z; // 0 is the schema default; legacy z remains the depth fallback.
    case 'scrollX': return layer.scrollX ?? 0;
    case 'scrollY': return layer.scrollY ?? 0;
    case 'heightPct': return (layer.heightScale ?? 1) * 100;
    case 'cornerRadiusPx': return layer.cornerRadiusPx ?? layer.glassmorphic?.cornerRadius ?? 0;
    case 'perspectivePx': return layer.perspectivePx ?? 960;
    case 'rot3dZ': return layer.rot3dZ ?? 0;
    case 'formationProgress': return layer.formationProgress ?? 0;
    case 'explodeProgress': return layer.explodeProgress ?? 0;
    case 'glbClipProgress': return layer.glbClipProgress ?? 0;
    case 'letterSpacingEm': return layer.letterSpacingEm ?? 0;
    default: return undefined;
  }
}

function applyNamedChannel(layer: StageLayer, channel: string, value: number): void {
  if (channel === 'z') {
    applyChannel(layer, 'zDepth', value);
    return;
  }
  if (KEYFRAME_CHANNELS.includes(channel as MotionChannel)) {
    applyChannel(layer, channel as MotionChannel, value);
  }
}

/**
 * Resolve a layer's explicit Phase 5 pose at a beat-local time.
 * Channel precedence: time remap -> base properties -> keyframes -> roving keyframes ->
 * seeded modifiers -> path motion -> parent rig transform -> deterministic expressions ->
 * constraints. Morph is resolved last from morphProgress.
 */
export function evaluateMotionLayer(layer: StageLayer, timeSec: number, siblings: StageLayer[] = [], seen: ReadonlySet<string> = new Set(), stageAspectRatio = 1, audioLevel = 0, beat?: BeatNode): StageLayer {
  if (seen.has(layer.id)) return { ...layer };
  const nextSeen = new Set(seen).add(layer.id);
  const out: StageLayer = { ...layer };
  const rawTime = Math.max(0, timeSec);
  const time = layer.timeRemap ? evaluateLayerTimeRemap(rawTime, layer.timeRemap) : rawTime;

  for (const channel of KEYFRAME_CHANNELS) {
    const value = sampleMotionChannel(layer, channel, time);
    if (value !== undefined) applyChannel(out, channel, value);
  }

  if (layer.rovingKeyframes === true && (layer.motionKeyframes?.length ?? 0) >= 3) {
    const roving = evaluateRovingPosition(layer.motionKeyframes ?? [], time);
    if (roving) {
      if (roving.x !== undefined) applyChannel(out, 'x', roving.x);
      if (roving.y !== undefined) applyChannel(out, 'y', roving.y);
    }
  }

  for (const modifier of layer.motionModifiers ?? []) {
    const phase = ((modifier.phaseDeg + modifier.seed * 137.508) * Math.PI) / 180;
    const angle = 2 * Math.PI * modifier.frequencyHz * time + phase;
    let delta = 0;
    switch (modifier.kind) {
      case 'oscillate': delta = Math.sin(angle) * modifier.amplitude; break;
      case 'pulse': delta = (0.5 - 0.5 * Math.cos(angle)) * modifier.amplitude; break;
      case 'bounce': delta = Math.abs(Math.sin(angle)) * modifier.amplitude; break;
      case 'spin': delta = ((time * modifier.frequencyHz * 360 + (phase * 180) / Math.PI) % 360) * (modifier.amplitude >= 0 ? 1 : -1); break;
      case 'drift': delta = modifier.amplitude * Math.min(1, time * modifier.frequencyHz); break;
    }
    if (modifier.channel === 'x') out.x += delta;
    else if (modifier.channel === 'y') out.y += delta;
    else if (modifier.channel === 'scale') out.scale = clamp(out.scale + delta, 0, 3.5);
    else if (modifier.channel === 'rotationDeg') out.rotationDeg = clamp(out.rotationDeg + delta, -360, 360);
    else if (modifier.channel === 'opacity') out.opacity = clamp(out.opacity + delta, 0, 1);
  }

  if (layer.pathMotion) {
    const spec = layer.pathMotion;
    const pathLayer = siblings.find((candidate) => candidate.id === spec.pathLayerId);
    if (pathLayer?.vectorPathData) {
      const rawProgress = clamp((time - spec.startSec) / spec.durationSec, 0, 1);
      const eased = applyMotionEasing(spec.easing, rawProgress, spec.durationSec);
      const progress = lerp(spec.startProgress, spec.endProgress, eased);
      const sampled = samplePathAtProgress(pathLayer.vectorPathData, progress);
      if (sampled) {
        const vb = parseViewBox(pathLayer.vectorViewBox);
        out.x = pathLayer.x + ((sampled.x - vb.minX) / vb.w - 0.5) * pathLayer.widthPct;
        out.y = pathLayer.y + ((sampled.y - vb.minY) / vb.h - 0.5) * pathLayer.widthPct * (vb.h / vb.w) * stageAspectRatio;
        if (spec.orientToPath) out.rotationDeg = clamp(sampled.angleDeg, -180, 180);
      }
    }
  }

  if (layer.states && layer.states.length > 0) {
    const sv = evaluateLayerStateValues(
      {
        scaleMul: 1,
        opacity: out.opacity,
        rotateDeg: 0,
        customColor: layer.customColor,
        text: layer.text,
        fontAxisWeight: layer.fontAxisWeight,
        fontAxisWidth: layer.fontAxisWidth,
        fontAxisSlant: layer.fontAxisSlant,
      },
      layer.states,
      time
    );
    out.scale = clamp(out.scale * sv.scaleMul, 0.25, 3.5);
    out.opacity = clamp(sv.opacity, 0, 1);
    out.rotationDeg = clamp(out.rotationDeg + sv.rotateDeg, -180, 180);
    if (sv.text !== layer.text) out.text = sv.text;
    if (sv.customColor && sv.customColor !== layer.customColor) {
      out.customColor = sv.customColor;
      out.colorTone = 'custom';
    }
    // Phase A (A1): axis channels ride the same state machine as scale/opacity.
    if (sv.fontAxisWeight !== undefined) out.fontAxisWeight = sv.fontAxisWeight;
    if (sv.fontAxisWidth !== undefined) out.fontAxisWidth = sv.fontAxisWidth;
    if (sv.fontAxisSlant !== undefined) out.fontAxisSlant = sv.fontAxisSlant;
  }

  // Blueprint Pillar 4: cursor and connector poses are derived from sibling layers (deterministic
  // in time), then the layer's own keyframes and states have already been applied above.
  if (layer.kind === 'cursor') {
    const pose = cursorPoseAt(layer, siblings, time);
    out.x = pose.x;
    out.y = pose.y;
  } else if (layer.kind === 'connector') {
    const pose = connectorPoseFor(layer, siblings, stageAspectRatio);
    if (pose) {
      out.x = pose.x;
      out.y = pose.y;
      out.widthPct = pose.widthPct;
      out.rotationDeg = pose.rotationDeg;
    } else {
      out.opacity = 0;
    }
  }

  if (layer.parentLayerId && !seen.has(layer.parentLayerId)) {
    const parentBase = siblings.find((candidate) => candidate.id === layer.parentLayerId);
    if (parentBase) {
      const parentTime = Math.max(0, time - (layer.parentFollow?.lagSec ?? 0));
      const parent = evaluateMotionLayer(parentBase, parentTime, siblings, nextSeen, stageAspectRatio, audioLevel, beat);
      const offsetX = layer.x - parentBase.x;
      const offsetY = layer.y - parentBase.y;
      const scaleRatio = layer.parentFollow?.scale === false ? 1 : parent.scale / Math.max(0.0001, parentBase.scale);
      const rotationDelta = layer.parentFollow?.rotation === false ? 0 : parent.rotationDeg - parentBase.rotationDeg;
      const radians = (rotationDelta * Math.PI) / 180;
      // x/y are normalized to different stage axes. Convert through pixel
      // space before rotating so grouped art keeps its proportions on every ratio.
      const ratio = Math.max(0.2, Math.min(5, stageAspectRatio));
      const rotatedX = offsetX * Math.cos(radians) - (offsetY / ratio) * Math.sin(radians);
      const rotatedY = offsetX * ratio * Math.sin(radians) + offsetY * Math.cos(radians);
      out.x = parent.x + rotatedX * scaleRatio + (out.x - layer.x);
      out.y = parent.y + rotatedY * scaleRatio + (out.y - layer.y);
      if (layer.parentFollow?.scale !== false) out.scale = clamp(out.scale * scaleRatio, 0, 3.5);
      if (layer.parentFollow?.rotation !== false) out.rotationDeg = clamp(out.rotationDeg + rotationDelta, -360, 360);
      // Phase 2b: full parent inheritance delta (opacity + 2.5D), container scroll, sticky pinning.
      out.opacity = clamp(out.opacity * parent.opacity, 0, 1);
      out.rot3dX = clamp((out.rot3dX ?? 0) + ((parent.rot3dX ?? 0) - (parentBase.rot3dX ?? 0)), -180, 180);
      out.rot3dY = clamp((out.rot3dY ?? 0) + ((parent.rot3dY ?? 0) - (parentBase.rot3dY ?? 0)), -180, 180);
      out.rot3dZ = clamp((out.rot3dZ ?? 0) + ((parent.rot3dZ ?? 0) - (parentBase.rot3dZ ?? 0) + rotationDelta), -180, 180);
      out.z = clamp(out.z + ((parent.z ?? 0) - (parentBase.z ?? 0)), -240, 240);
      out.zDepth = out.z;
      if (layer.stickyEdge !== 'left') out.x -= (parent.scrollX ?? 0);
      if (layer.stickyEdge !== 'top') out.y -= (parent.scrollY ?? 0);
    }
  }

  // Milestone B (Phase 4): Zero-eval deterministic motion expressions (wiggle, loopOut, inertiaOvershoot, follow, tracker)
  if (layer.expressions && layer.expressions.length > 0) {
    const resolveSiblingChannel = (
      siblingId: string,
      ch: string,
      atSec: number
    ): number | undefined => {
      if (nextSeen.has(siblingId)) return undefined;
      const sibling = siblings.find((candidate) => candidate.id === siblingId);
      if (!sibling) return undefined;
      const evaluatedSibling = evaluateMotionLayer(
        sibling,
        atSec,
        siblings,
        nextSeen,
        stageAspectRatio,
        audioLevel,
        beat
      );
      return readNumericChannel(evaluatedSibling, ch);
    };

    for (const exprSpec of layer.expressions) {
      if (exprSpec.enabled === false) continue;
      const baseValue = readNumericChannel(out, exprSpec.channel);
      if (baseValue === undefined) continue;
      const channelKeyframes = (layer.motionKeyframes ?? [])
        .filter((k) => k.channel === exprSpec.channel)
        .map((k) => ({ timeSec: k.timeSec, value: k.value }));
      const evaluated = evaluateMotionExpression(exprSpec.expression, {
        timeSec: time,
        baseValue,
        channel: exprSpec.channel,
        keyframes: channelKeyframes,
        beat,
        resolveSiblingChannel,
      });
      applyNamedChannel(out, exprSpec.channel, evaluated);
    }
  }

  // Phase 2c: deterministic 2D physics integrates from the authored (pre-physics) pose.
  if (layer.physics2d) {
    const pose = evaluatePhysics2D({ xPct: layer.x, yPct: layer.y }, layer.physics2d, time);
    out.x = pose.xPct; out.y = pose.yPct;
    out.rotationDeg = clamp(out.rotationDeg + pose.vxPctPerSec * 0.05, -180, 180);
  }

  // Phase 4: seeded generative placement (deterministic; applied before constraints/physics clamp).
  if (layer.generative) {
    const g = layer.generative;
    if (g.mode === 'grid') {
      const cols = Math.max(1, g.gridCols ?? 4);
      const col = g.instanceIndex % cols, row = Math.floor(g.instanceIndex / cols);
      out.x += (col - (cols - 1) / 2) * Math.max(1, g.spreadPct / Math.max(1, cols));
      out.y += (row - Math.floor(g.instanceIndex / cols) + (row % 1)) * 0 + row * Math.max(1, g.spreadPct / Math.max(1, cols)) * 0.75;
    } else if (g.mode === 'ring') {
      const pt = seededScatterPoint(g.seed, g.instanceIndex, g.spreadPct);
      const ang = (g.instanceIndex / 24) * Math.PI * 2;
      out.x += Math.cos(ang) * g.spreadPct; out.y += Math.sin(ang) * g.spreadPct;
      out.rotationDeg = clamp(out.rotationDeg + pt.angleDeg * 0, -180, 180);
    } else {
      const pt = seededScatterPoint(g.seed, g.instanceIndex, g.spreadPct);
      out.x += pt.xPct; out.y += pt.yPct;
      out.rotationDeg = clamp(out.rotationDeg + pt.angleDeg * 0.25, -180, 180);
      out.scale = clamp(out.scale * pt.scale, 0, 3.5);
    }
  }

  const constraints = layer.motionConstraints;
  if (constraints) {
    if (constraints.minX !== undefined) out.x = Math.max(constraints.minX, out.x);
    if (constraints.maxX !== undefined) out.x = Math.min(constraints.maxX, out.x);
    if (constraints.minY !== undefined) out.y = Math.max(constraints.minY, out.y);
    if (constraints.maxY !== undefined) out.y = Math.min(constraints.maxY, out.y);
    if (constraints.minScale !== undefined) out.scale = Math.max(constraints.minScale, out.scale);
    if (constraints.maxScale !== undefined) out.scale = Math.min(constraints.maxScale, out.scale);
  }
  out.x = clamp(out.x, -500, 600);
  out.y = clamp(out.y, -500, 600);

  if (layer.pathMorph && layer.vectorPathData) {
    const keyed = sampleMotionChannel(layer, 'morphProgress', time);
    const progress = keyed !== undefined ? keyed : layer.pathMorph.progress;
    out.vectorPathData = morphPathData(layer.vectorPathData, layer.pathMorph.targetPathData, progress, layer.pathMorph.samplePoints);
    out.vectorPrimitive = 'path';
  }
  // Blueprint Pillar 9 + Milestone 4: audio-reactive modulation across targetChannel.
  const reactiveAmount = layer.audioReactive?.amount ?? 0;
  if (reactiveAmount > 0 && audioLevel > 0) {
    const channel = layer.audioReactive?.targetChannel ?? 'scale';
    if (channel === 'y') {
      out.y = clamp(out.y - reactiveAmount * audioLevel * 12, -30, 130);
    } else if (channel === 'opacity') {
      out.opacity = clamp(out.opacity * (1 - reactiveAmount * 0.65 + reactiveAmount * 0.65 * audioLevel), 0, 1);
    } else if (channel === 'rotationDeg') {
      out.rotationDeg = clamp(out.rotationDeg + reactiveAmount * audioLevel * 28, -180, 180);
    } else if (channel === 'vectorStrokeWidth') {
      out.vectorStrokeWidth = clamp((out.vectorStrokeWidth ?? 2) * (1 + reactiveAmount * audioLevel * 1.5), 0, 24);
    } else {
      out.scale = out.scale * audioReactiveScale(audioLevel, reactiveAmount);
    }
  }
  return out;
}

/** Resolved sub-beat state values. scaleMul/opacity/rotateDeg are the layer's effective targets. */
export interface LayerStateValues {
  scaleMul: number;
  opacity: number;
  rotateDeg: number;
  customColor?: string;
  text?: string;
  /** Phase A (A1): variable font axis channels, interpolated like scale/opacity. */
  fontAxisWeight?: number;
  fontAxisWidth?: number;
  fontAxisSlant?: number;
}

const HEX6 = /^#[0-9a-fA-F]{6}$/;

function lerpHex(a: string, b: string, u: number): string {
  const channel = (hex: string, offset: number) => parseInt(hex.slice(offset, offset + 2), 16);
  const mix = (offset: number) => Math.round(clamp(lerp(channel(a, offset), channel(b, offset), u), 0, 255));
  return `#${[1, 3, 5].map((offset) => mix(offset).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Values of one state segment that starts at `state.atSec`, evaluated at beat-local time `t` (t >= atSec). */
function stateSegmentValues(from: LayerStateValues, state: LayerState, t: number): LayerStateValues {
  const dur = Math.max(0, state.durationSec ?? 0);
  const tRel = t - state.atSec;
  const e = dur <= 0 || tRel >= dur ? 1 : evaluateLayerEasingCurve(state.easing, tRel, dur, false, state.bezier, state.spring);
  const to: LayerStateValues = {
    scaleMul: state.scaleMul ?? from.scaleMul,
    opacity: state.opacity ?? from.opacity,
    rotateDeg: state.rotateDeg ?? from.rotateDeg,
    customColor: state.customColor ?? from.customColor,
    text: state.text ?? from.text,
    fontAxisWeight: state.fontAxisWeight ?? from.fontAxisWeight,
    fontAxisWidth: state.fontAxisWidth ?? from.fontAxisWidth,
    fontAxisSlant: state.fontAxisSlant ?? from.fontAxisSlant,
  };
  const bothHex = from.customColor && to.customColor && HEX6.test(from.customColor) && HEX6.test(to.customColor);
  // Axis channels interpolate only when both ends define them; otherwise the state's
  // value takes over at its start, matching how colour behaves.
  const axis = (fromV: number | undefined, toV: number | undefined) =>
    fromV !== undefined && toV !== undefined ? lerp(fromV, toV, e) : toV;
  return {
    scaleMul: lerp(from.scaleMul, to.scaleMul, e),
    opacity: lerp(from.opacity, to.opacity, e),
    rotateDeg: lerp(from.rotateDeg, to.rotateDeg, e),
    fontAxisWeight: axis(from.fontAxisWeight, to.fontAxisWeight),
    fontAxisWidth: axis(from.fontAxisWidth, to.fontAxisWidth),
    fontAxisSlant: axis(from.fontAxisSlant, to.fontAxisSlant),
    // Colour interpolates only between two hex values; otherwise it switches when the state starts.
    customColor: bothHex && from.customColor !== to.customColor ? lerpHex(from.customColor!, to.customColor!, e) : to.customColor,
    // Text is discrete: it swaps the moment the state starts.
    text: to.text,
  };
}

function stateValuesAtOrdered(base: LayerStateValues, ordered: LayerState[], count: number, t: number): LayerStateValues {
  let values = base;
  for (let i = 0; i < count; i++) {
    const state = ordered[i];
    if (state.atSec > t) break;
    const from = i === 0 ? base : stateValuesAtOrdered(base, ordered, i, state.atSec);
    values = stateSegmentValues(from, state, t);
  }
  return values;
}

/**
 * Sub-beat state machine: states are applied in `atSec` order (stable for ties), each
 * morphing from the previous state's value at its start. Pure function of time, so seeking
 * and export frames are deterministic. Base values come from the layer before states apply.
 */
export function evaluateLayerStateValues(base: LayerStateValues, states: readonly LayerState[], timeSec: number): LayerStateValues {
  const ordered = states
    .map((state, index) => ({ state, index }))
    .sort((a, b) => a.state.atSec - b.state.atSec || a.index - b.index)
    .map((entry) => entry.state);
  return stateValuesAtOrdered(base, ordered, ordered.length, Math.max(0, timeSec));
}

/** Evaluate every layer of a beat at one beat-local time (shared by preview, thumbnails and export). */
export function evaluateBeatMotion(layers: StageLayer[], timeSec: number, stageAspectRatio = 1, beat?: BeatNode): StageLayer[] {
  return layers.map((layer) => evaluateMotionLayer(layer, timeSec, layers, new Set(), stageAspectRatio, 0, beat));
}
