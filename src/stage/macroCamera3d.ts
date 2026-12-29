/**
 * Macro 3D camera core (v0.13.5): timed spline stops, adaptive near/far planes,
 * and the focus-distance mapping that feeds the plane-approximated DOF.
 *
 * Everything here is a pure function of authored data + progress, so Stage,
 * Storyboard PNG and MP4 export sample the identical pose (determinism law).
 * The centripetal Catmull-Rom sampler is hand-rolled (alpha 0.5, Barry-Goldman
 * non-uniform form) so segment re-parameterization by `atPct` + per-stop easing
 * is explicit and unit-testable without a scene graph.
 */
import * as THREE from 'three';
import type { CameraStop } from '../types/motionDoc';
import { evaluateLayerEasingCurve } from './physics';
import { arcLengthLocalParam } from './cameraRigV2';

/** Legacy fg camera rig numbers (three.PerspectiveCamera near/far) when planes are absent. */
export const LEGACY_CAMERA_NEAR = 0.1;
export const LEGACY_CAMERA_FAR = 60;
/** Macro auto-tighten: near snaps down to this when macro tracking is active. */
export const MACRO_AUTO_NEAR = 0.005;
/** Far auto-tighten ratio: far = near * MACRO_FAR_RATIO when near < 0.05 and far is absent. */
export const MACRO_FAR_RATIO = 8000;
/** World distance that maps to focusDistance 1.0 (2 × ORBIT_RADIUS, the rig's scene depth). */
export const FOCUS_WORLD_SPAN = 17;

type Vec3 = [number, number, number];

/** A stop with its target refs already resolved to world space by the caller (scene cache or data resolver). */
export interface ResolvedCameraStop extends CameraStop {
  /** World-space look-at from `lookAtTarget` (wins over authored `lookAt`). */
  lookAtWorld?: Vec3;
  /** World-space focus point from `focusTarget`. */
  focusWorld?: Vec3;
}

export interface SampledStopPose {
  position: Vec3;
  lookAt?: Vec3;
  focusWorld?: Vec3;
  focalMm: number;
  rollDeg: number;
  aperture: number;
  dof: number;
  focusDistance: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Centripetal Catmull-Rom through the stop positions. THREE's curve evaluates
 * EXACTLY to control point i at global param i/(n-1), so every atPct boundary
 * lands on its authored stop; the eased segment parameter re-maps progress
 * inside each segment (the proposal's per-stop easing re-parameterization).
 */
function buildStopCurve(points: readonly Vec3[]): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    false,
    'centripetal',
  );
}

function stopEase(stops: readonly ResolvedCameraStop[], index: number, u: number): number {
  const stop = stops[index];
  const easing = stop.easing ?? 'easeInOut';
  const bezier = stop.bezier;
  const segmentSec = 1;
  if (bezier) {
    // Author bezier mirrors sampleMotionChannel: solve y for x = u.
    return solveBezierY(bezier, u);
  }
  return evaluateLayerEasingCurve(easing, u * segmentSec, segmentSec, false);
}

/** Cubic-bezier easing solve (Newton + bisection fallback), matching motionEvaluator's author path. */
function solveBezierY(bezier: readonly [number, number, number, number], x: number): number {
  const [x1, y1, x2, y2] = bezier;
  const cx = (t: number): number => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const cy = (t: number): number => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = cx(t) - x;
    if (Math.abs(err) < 1e-5) break;
    const d = 3 * (1 - t) * (1 - t) * x1 + 6 * (1 - t) * t * (x2 - x1) + 3 * t * t * (1 - x2);
    if (Math.abs(d) < 1e-6) break;
    t -= err / d;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  // Bisection safety for flat segments.
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 24 && Math.abs(cx(t) - x) > 1e-5; i++) {
    if (cx(t) < x) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return cy(t);
}

/**
 * Fill forward missing scalar fields so sampling can plain-lerp:
 * focalMm/rollDeg/aperture/dof/focusDistance fall back to the previous stop,
 * then to the provided defaults (beat camera values).
 */
export function withStopDefaults(
  stops: readonly ResolvedCameraStop[],
  defaults: { focalMm: number; rollDeg: number; aperture: number; dof: number; focusDistance: number },
): ResolvedCameraStop[] {
  let focal = defaults.focalMm;
  let roll = defaults.rollDeg;
  let aperture = defaults.aperture;
  let dof = defaults.dof;
  let focus = defaults.focusDistance;
  return stops.map((stop) => {
    focal = stop.focalLengthMm ?? focal;
    roll = stop.rollDeg ?? roll;
    aperture = stop.aperture ?? aperture;
    dof = stop.dof ?? dof;
    focus = stop.focusDistance ?? focus;
    return { ...stop, focalLengthMm: focal, rollDeg: roll, aperture, dof, focusDistance: focus };
  });
}

/**
 * Samples the stop list at `progress` (0..1 over the beat for beat stops, or
 * film progress for camera3dPath stops). Returns null for lists with < 2 stops.
 * Position rides the centripetal Catmull-Rom through stop positions, with each
 * segment re-parameterized by atPct + the destination stop's easing/bezier.
 * Scalars lerp linearly along the same eased segment parameter; `lookAtWorld`
 * (resolved target refs) wins over authored `lookAt` xyz.
 */
export function sampleCameraStops(
  stops: readonly ResolvedCameraStop[],
  progress: number,
  /**
   * Wave 3C §Body (W3-G4): `arcLength` re-parameterizes each segment by arc
   * length so a multi-stop flythrough glides at constant speed instead of
   * braking at every interior waypoint. `perSegment` is the legacy mapping
   * (index-space parameter) and stays the default for direct callers so
   * existing unit expectations are unchanged.
   */
  timing: 'arcLength' | 'perSegment' = 'perSegment',
): SampledStopPose | null {
  if (stops.length < 2) return null;
  const p = clamp01(progress);
  let seg = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    if (p >= stops[i].atPct) seg = i;
  }
  const a = stops[seg];
  const b = stops[Math.min(seg + 1, stops.length - 1)];
  const span = Math.max(1e-6, b.atPct - a.atPct);
  const rawU = clamp01((p - a.atPct) / span);
  const u = seg >= stops.length - 1 ? 1 : stopEase(stops, seg, rawU);

  const points: Vec3[] = stops.map((s) => [s.position.x, s.position.y, s.position.z]);
  const curve = buildStopCurve(points);
  const local = timing === 'arcLength' ? arcLengthLocalParam(points, seg, u) : u;
  const param = Math.min(1, Math.max(0, (seg + local) / (stops.length - 1)));
  const sampled = curve.getPoint(param);
  const position: Vec3 = [sampled.x, sampled.y, sampled.z];

  const lerp = (x: number, y: number): number => x + (y - x) * u;
  const lookAtWorld = a.lookAtWorld && b.lookAtWorld
    ? [lerp(a.lookAtWorld[0], b.lookAtWorld[0]), lerp(a.lookAtWorld[1], b.lookAtWorld[1]), lerp(a.lookAtWorld[2], b.lookAtWorld[2])] as Vec3
    : undefined;
  const lookAtAuthored = a.lookAt && b.lookAt
    ? [lerp(a.lookAt.x, b.lookAt.x), lerp(a.lookAt.y, b.lookAt.y), lerp(a.lookAt.z, b.lookAt.z)] as Vec3
    : a.lookAt && !b.lookAt ? [a.lookAt.x, a.lookAt.y, a.lookAt.z] as Vec3
    : b.lookAt && !a.lookAt ? [b.lookAt.x, b.lookAt.y, b.lookAt.z] as Vec3
    : undefined;
  const focusWorld = a.focusWorld && b.focusWorld
    ? [lerp(a.focusWorld[0], b.focusWorld[0]), lerp(a.focusWorld[1], b.focusWorld[1]), lerp(a.focusWorld[2], b.focusWorld[2])] as Vec3
    : undefined;

  return {
    position,
    lookAt: lookAtWorld ?? lookAtAuthored,
    focusWorld,
    focalMm: lerp(a.focalLengthMm ?? 35, b.focalLengthMm ?? 35),
    rollDeg: lerp(a.rollDeg ?? 0, b.rollDeg ?? 0),
    aperture: lerp(a.aperture ?? 8, b.aperture ?? a.aperture ?? 8),
    dof: lerp(a.dof ?? 0.2, b.dof ?? 0.2),
    focusDistance: lerp(a.focusDistance ?? 0.5, b.focusDistance ?? 0.5),
  };
}

/**
 * Resolves the effective near/far planes. Absent = the legacy rig (0.1 / 60)
 * so existing MotionDocs render bit-identically. Macro tracking (live target
 * refs, stops carrying targets, or an authored near < 0.05) auto-tightens:
 * near snaps to 0.005 (when absent) and far follows near × 8000 (clamped
 * 5..500) so the depth ratio stays sharp without clipping the ±12 stage.
 */
export function resolveCameraPlanes(
  camera: { nearPlane?: number; farPlane?: number } | undefined,
  macroActive: boolean,
  // v0.15.02: any worldMeters beat widens the default far plane so 40 m
  // temples/cliffs never clip at the legacy 60 m.
  worldActive = false,
): { near: number; far: number } {
  const authoredNear = camera?.nearPlane;
  const near = authoredNear !== undefined
    ? Math.min(1, Math.max(0.002, authoredNear))
    : macroActive ? MACRO_AUTO_NEAR : LEGACY_CAMERA_NEAR;
  let far: number;
  if (camera?.farPlane !== undefined) {
    far = Math.min(2000, Math.max(5, camera.farPlane));
  } else if (worldActive) {
    far = 2000;
  } else if (near < 0.05) {
    far = Math.min(2000, Math.max(5, near * MACRO_FAR_RATIO));
  } else {
    far = LEGACY_CAMERA_FAR;
  }
  if (far <= near) far = Math.min(2000, Math.max(5, near * MACRO_FAR_RATIO));
  return { near, far };
}

/** True when the camera carries live macro tracking (targets or a sub-0.05 near clip). */
export function cameraWantsMacroFrustum(camera: {
  nearPlane?: number;
  farPlane?: number;
  lookAtTarget?: unknown;
  focusTarget?: unknown;
  splineStops?: readonly { lookAtTarget?: unknown; focusTarget?: unknown }[];
} | undefined): boolean {
  if (!camera) return false;
  if (camera.lookAtTarget || camera.focusTarget) return true;
  if (camera.splineStops?.some((stop) => stop.lookAtTarget || stop.focusTarget)) return true;
  if (camera.nearPlane !== undefined && camera.nearPlane < 0.05) return true;
  return false;
}

/** Maps a live camera→target world distance into the 0..1 focusDistance space (0 near .. 1 far). */
export function focusDistanceFromWorldDistance(distance: number): number {
  if (!Number.isFinite(distance) || distance <= 0) return 0.5;
  return clamp01(distance / FOCUS_WORLD_SPAN);
}
