import type { Light2dGobo, Light2dKeyframe, SceneLighting2dPass } from '../../types/motionDoc';
import { evaluateLayerEasingCurve } from '../physics';

/**
 * v0.16.2 (Living 2.5D Phase 3): shared cel-lighting evaluation.
 * `resolveGoboAt` turns a Light2dGobo + beat time into concrete channels
 * (keyframed posX/posY/angleDeg/widthPct/intensity/featherPx with the
 * layer easing, `step` snapping cleanly). `goboLitFactor` is the CPU
 * reference of the GLSL gobo function: `I = 1 - smoothstep(-f, f, d)` where
 * d is the signed distance to the gobo edge (negative inside the light).
 * Stage, export and CLI share this math, keeping pixels identical.
 */

export interface ResolvedGobo {
  angleDeg: number;
  posXPct: number;
  posYPct: number;
  widthPct: number;
  featherPx: number;
  intensity: number;
  color: string;
  shadowPunch: number;
  blendMode: Light2dGobo['blendMode'];
  kind: Light2dGobo['kind'];
  parallaxDepth: number;
}

type GoboChannel = Light2dKeyframe['channel'];

function channelBase(gobo: Light2dGobo, channel: GoboChannel): number {
  switch (channel) {
    case 'posX': return gobo.positionPct[0];
    case 'posY': return gobo.positionPct[1];
    case 'angleDeg': return gobo.angleDeg;
    case 'widthPct': return gobo.widthPct;
    case 'intensity': return gobo.intensity;
    case 'featherPx': return gobo.featherPx;
    default: return 0;
  }
}

function channelValueAt(gobo: Light2dGobo, channel: GoboChannel, tSec: number): number {
  const base = channelBase(gobo, channel);
  const keys = (gobo.keyframes ?? [])
    .filter((k) => k.channel === channel)
    .sort((a, b) => a.timeSec - b.timeSec);
  if (keys.length === 0) return base;
  if (tSec <= keys[0].timeSec) return keys[0].value;
  const last = keys[keys.length - 1];
  if (tSec >= last.timeSec) return last.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (tSec >= a.timeSec && tSec <= b.timeSec) {
      const dur = Math.max(1e-6, b.timeSec - a.timeSec);
      const eased = evaluateLayerEasingCurve(a.easing, tSec - a.timeSec, dur, false);
      return a.value + (b.value - a.value) * eased;
    }
  }
  return base;
}

export function resolveGoboAt(gobo: Light2dGobo, tSec: number): ResolvedGobo {
  return {
    angleDeg: channelValueAt(gobo, 'angleDeg', tSec),
    posXPct: channelValueAt(gobo, 'posX', tSec),
    posYPct: channelValueAt(gobo, 'posY', tSec),
    widthPct: channelValueAt(gobo, 'widthPct', tSec),
    featherPx: Math.max(0, channelValueAt(gobo, 'featherPx', tSec)),
    intensity: channelValueAt(gobo, 'intensity', tSec),
    color: gobo.color,
    shadowPunch: gobo.shadowPunch,
    blendMode: gobo.blendMode,
    kind: gobo.kind,
    parallaxDepth: gobo.parallaxDepth,
  };
}

interface Pt { x: number; y: number }

/** Minimal M/L/H/V/C/S/Q/T/A/Z flattener (absolute + relative) for gobos. */
export function flattenPathData(pathData: string, curveSteps = 12): Pt[] {
  const tokens = pathData.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const pts: Pt[] = [];
  let i = 0;
  let cmd = 'M';
  let cur: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  let prevCtrl: Pt | null = null;
  const num = () => {
    const t = tokens[i++];
    const v = t === undefined ? 0 : Number(t);
    return Number.isFinite(v) ? v : 0;
  };
  const hasNum = () => i < tokens.length && /[-+0-9.]/.test(tokens[i]);
  const lineTo = (x: number, y: number) => {
    pts.push({ x, y });
    cur = { x, y };
  };
  const cubic = (c1: Pt, c2: Pt, end: Pt) => {
    const p0 = cur;
    for (let s = 1; s <= curveSteps; s++) {
      const t = s / curveSteps;
      const mt = 1 - t;
      const x = mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * end.x;
      const y = mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * end.y;
      pts.push({ x, y });
    }
    cur = end;
  };
  const quad = (c: Pt, end: Pt) => {
    const p0 = cur;
    for (let s = 1; s <= curveSteps; s++) {
      const t = s / curveSteps;
      const mt = 1 - t;
      pts.push({
        x: mt * mt * p0.x + 2 * mt * t * c.x + t * t * end.x,
        y: mt * mt * p0.y + 2 * mt * t * c.y + t * t * end.y,
      });
    }
    cur = end;
  };
  while (i < tokens.length) {
    const tok = tokens[i];
    if (/[A-Za-z]/.test(tok)) {
      cmd = tok;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        if (pts.length > 0) pts.push({ ...start });
        cur = { ...start };
        prevCtrl = null;
        continue;
      }
      if (!hasNum() && cmd !== 'M' && cmd !== 'm') continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'M') {
      const x = num() + (rel ? cur.x : 0);
      const y = num() + (rel ? cur.y : 0);
      lineTo(x, y);
      start = { x, y };
      cmd = rel ? 'l' : 'L';
      prevCtrl = null;
    } else if (C === 'L') {
      lineTo(num() + (rel ? cur.x : 0), num() + (rel ? cur.y : 0));
      prevCtrl = null;
    } else if (C === 'H') {
      lineTo(num() + (rel ? cur.x : 0), cur.y);
      prevCtrl = null;
    } else if (C === 'V') {
      lineTo(cur.x, num() + (rel ? cur.y : 0));
      prevCtrl = null;
    } else if (C === 'C') {
      const x1 = num() + (rel ? cur.x : 0); const y1 = num() + (rel ? cur.y : 0);
      const x2 = num() + (rel ? cur.x : 0); const y2 = num() + (rel ? cur.y : 0);
      const x3 = num() + (rel ? cur.x : 0); const y3 = num() + (rel ? cur.y : 0);
      cubic({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 });
      prevCtrl = { x: x2, y: y2 };
    } else if (C === 'S') {
      const c1 = prevCtrl ? { x: 2 * cur.x - prevCtrl.x, y: 2 * cur.y - prevCtrl.y } : { ...cur };
      const x2 = num() + (rel ? cur.x : 0); const y2 = num() + (rel ? cur.y : 0);
      const x3 = num() + (rel ? cur.x : 0); const y3 = num() + (rel ? cur.y : 0);
      cubic(c1, { x: x2, y: y2 }, { x: x3, y: y3 });
      prevCtrl = { x: x2, y: y2 };
    } else if (C === 'Q') {
      const x1 = num() + (rel ? cur.x : 0); const y1 = num() + (rel ? cur.y : 0);
      const x2 = num() + (rel ? cur.x : 0); const y2 = num() + (rel ? cur.y : 0);
      quad({ x: x1, y: y1 }, { x: x2, y: y2 });
      prevCtrl = { x: x1, y: y1 };
    } else if (C === 'T') {
      const c: Pt = prevCtrl ? { x: 2 * cur.x - prevCtrl.x, y: 2 * cur.y - prevCtrl.y } : { ...cur };
      const x2 = num() + (rel ? cur.x : 0); const y2 = num() + (rel ? cur.y : 0);
      quad(c, { x: x2, y: y2 });
      prevCtrl = c;
    } else if (C === 'A') {
      num(); num(); num(); num(); num();
      lineTo(num() + (rel ? cur.x : 0), num() + (rel ? cur.y : 0));
      prevCtrl = null;
    } else {
      break;
    }
  }
  return pts;
}

function distToSegment(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - a.x) * dx + (py - a.y) * dy) / len2 : 0;
  t = Math.min(1, Math.max(0, t));
  const cx = a.x + dx * t;
  const cy = a.y + dy * t;
  return Math.hypot(px - cx, py - cy);
}

function pointInPolygon(px: number, py: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Signed distance to a flattened polygon (negative inside). */
export function signedDistanceToPolygon(px: number, py: number, poly: readonly Pt[]): number {
  if (poly.length < 2) return Infinity;
  let min = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    min = Math.min(min, distToSegment(px, py, poly[i], poly[i + 1]));
  }
  return pointInPolygon(px, py, poly) ? -min : min;
}

const goboPolyCache = new Map<string, Pt[]>();
export function goboPolygon(gobo: Light2dGobo, cacheKey: string): Pt[] {
  const key = `${cacheKey}:${gobo.id}:${gobo.goboPathData ?? ''}`;
  const hit = goboPolyCache.get(key);
  if (hit) return hit;
  const poly = gobo.goboPathData ? flattenPathData(gobo.goboPathData) : [];
  if (goboPolyCache.size > 64) goboPolyCache.clear();
  goboPolyCache.set(key, poly);
  return poly;
}

/**
 * Signed distance (stage px, negative = lit interior) of a point to a
 * resolved gobo at stage size (W, H). Geometry lives in normalized [0,1]
 * space scaled by a SINGLE uniform unit u = min(W, H) for widths so shapes
 * stay circular under any aspect ratio; positions are % of W/H. The GLSL
 * lighting pass implements the identical formulas.
 */
export function goboSignedDistance(
  resolved: ResolvedGobo,
  _gobo: Light2dGobo,
  xPx: number,
  yPx: number,
  stageW: number,
  stageH: number,
  poly: readonly Pt[],
): number {
  const u = Math.min(stageW, stageH);
  const px = xPx / Math.max(1, stageW);
  const py = yPx / Math.max(1, stageH);
  const cx = resolved.posXPct / 100;
  const cy = resolved.posYPct / 100;
  const theta = (resolved.angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const dx = px - cx;
  const dy = py - cy;
  // Rotate point into gobo frame (beam runs along +x after rotation).
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const halfWidth = (resolved.widthPct / 100) * 0.5;
  switch (resolved.kind) {
    case 'windowBeam': {
      // Half-plane whose edge passes through the center at angle theta,
      // softened across widthPct along the beam axis.
      const along = lx;
      const dEdge = Math.abs(along) - halfWidth * 0.5;
      return ((ly > dEdge ? ly - dEdge : 0) + (Math.abs(along) > 1.5 ? Math.abs(along) - 1.5 : 0)) * u;
    }
    case 'directionalHalfPlane': {
      return ly * u;
    }
    case 'spotCone': {
      const coneHalf = Math.tan(((resolved.widthPct / 100) * Math.PI) / 4);
      const perp = Math.abs(ly) - lx * coneHalf;
      return perp * u;
    }
    case 'pathGobo': {
      const gx = (lx + 0.5) * u;
      const gy = (ly + 0.5) * u;
      return signedDistanceToPolygon(gx, gy, poly);
    }
    default:
      return Infinity;
  }
}

/** CPU reference of the GLSL lit factor: I = 1 - smoothstep(-f, f, d). */
export function goboLitFactor(distancePx: number, featherPx: number): number {
  const f = Math.max(0.01, featherPx);
  const t = Math.min(1, Math.max(0, (distancePx + f) / (2 * f)));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * v0.16.05 (P1): per-frame hoisted gobo constants for dense pixel sweeps.
 * `goboSignedDistance` recomputes cos/sin/tan and the centre on every
 * pixel; the Stage lighting preview evaluates the identical math over a
 * full field per frame, which cost 95–315ms on mobile GPUs/CPUs and
 * stretched the playback timeline. `prepareGoboFieldParams` computes the
 * frame-invariant terms once; `goboFieldLitFactor` then reproduces
 * `goboLitFactor(goboSignedDistance(...))` exactly (same operations on
 * the same inputs, merely hoisted). Export/lit reference paths keep using
 * `goboSignedDistance` directly — this is a preview-speed mirror only.
 */
export interface GoboFieldParams {
  kind: Light2dGobo['kind'];
  cx: number;
  cy: number;
  cos: number;
  sin: number;
  halfWidth: number;
  coneHalf: number;
  featherPx: number;
  shadowPunch: number;
  intensity: number;
  parallaxDepth: number;
  /** Polygon SDF source for `pathGobo` (empty otherwise). */
  poly: readonly Pt[];
}

export function prepareGoboFieldParams(resolved: ResolvedGobo, poly: readonly Pt[] = []): GoboFieldParams {
  const theta = (resolved.angleDeg * Math.PI) / 180;
  return {
    kind: resolved.kind,
    cx: resolved.posXPct / 100,
    cy: resolved.posYPct / 100,
    cos: Math.cos(theta),
    sin: Math.sin(theta),
    halfWidth: (resolved.widthPct / 100) * 0.5,
    coneHalf: Math.tan(((resolved.widthPct / 100) * Math.PI) / 4),
    featherPx: resolved.featherPx,
    shadowPunch: resolved.shadowPunch,
    intensity: resolved.intensity,
    parallaxDepth: resolved.parallaxDepth,
    poly,
  };
}

/**
 * Lit factor at a SCENE point (post-parallax-offset coordinates, same
 * contract as `goboSignedDistance`). Bit-identical to
 * `goboLitFactor(goboSignedDistance(resolved, gobo, x, y, stageW, stageH, poly), feather)`
 * for analytic kinds; `pathGobo` delegates to the polygon SDF unchanged.
 */
export function goboFieldLitFactor(
  p: GoboFieldParams,
  xPx: number,
  yPx: number,
  stageW: number,
  stageH: number,
): number {
  const u = Math.min(stageW, stageH);
  const px = xPx / Math.max(1, stageW);
  const py = yPx / Math.max(1, stageH);
  const dx = px - p.cx;
  const dy = py - p.cy;
  const lx = dx * p.cos + dy * p.sin;
  const ly = -dx * p.sin + dy * p.cos;
  let distance: number;
  switch (p.kind) {
    case 'windowBeam': {
      const dEdge = Math.abs(lx) - p.halfWidth * 0.5;
      distance = ((ly > dEdge ? ly - dEdge : 0) + (Math.abs(lx) > 1.5 ? Math.abs(lx) - 1.5 : 0)) * u;
      break;
    }
    case 'directionalHalfPlane':
      distance = ly * u;
      break;
    case 'spotCone': {
      const perp = Math.abs(ly) - lx * p.coneHalf;
      distance = perp * u;
      break;
    }
    case 'pathGobo': {
      const gx = (lx + 0.5) * u;
      const gy = (ly + 0.5) * u;
      distance = signedDistanceToPolygon(gx, gy, p.poly);
      break;
    }
    default:
      return 0;
  }
  return goboLitFactor(distance, p.featherPx);
}

/** Ambient/key punch at a SCENE point (before ink protection). */
export function lightingPunchAt(
  pass: SceneLighting2dPass,
  xPx: number,
  yPx: number,
  stageW: number,
  stageH: number,
  tSec: number,
  keyOf: (goboId: string) => string,
): number {
  let punch = 0;
  for (const gobo of pass.keyLights) {
    const resolved = resolveGoboAt(gobo, tSec);
    // Parallax: gobo origin offsets against the keyframed camera pan — the
    // caller passes scene-space coordinates already displaced by
    // parallaxDepth * (panX, panY) (see Lighting2dPass).
    const poly = gobo.kind === 'pathGobo' ? goboPolygon(gobo, keyOf(gobo.id)) : [];
    const d = goboSignedDistance(resolved, gobo, xPx, yPx, stageW, stageH, poly);
    punch = Math.max(punch, goboLitFactor(d, resolved.featherPx) * resolved.shadowPunch);
  }
  return punch;
}
