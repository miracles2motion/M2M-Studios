/**
 * v0.15.0 Phase 0 (§B.2) — deterministic, distance-locked 3D locomotion.
 *
 * The existing `splinePath3d` sampler maps normalized progress through
 * `CatmullRomCurve3.getPointAt` (arc-length parameterized), which makes
 * foot-skating inevitable: time-based sine swings never know how far the
 * actor actually travelled. This module precomputes an arc-length LUT
 * (N = 128 segments over the same centripetal Catmull-Rom the sampler
 * uses) and derives every locomotion quantity from cumulative distance
 * `s(t)` alone — pure functions of authored data, so Stage, Storyboard,
 * MP4 and CLI walks are bit-identical at any seek.
 */
import * as THREE from 'three';

export interface SplinePoint3 {
  x: number;
  y: number;
  z: number;
}

export interface ArcLut {
  /** Spaced curve samples, `segments + 1` entries, in curve units. */
  points: THREE.Vector3[];
  /** Cumulative chord distance at each sample (curve units). */
  cumulative: number[];
  /** Total curve length in curve units. */
  total: number;
}

export const SPLINE_ARC_SEGMENTS = 128;

export function buildSplineArcLut(
  points: ReadonlyArray<SplinePoint3>,
  segments: number = SPLINE_ARC_SEGMENTS,
): ArcLut {
  const spaced = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    false,
    'centripetal',
  ).getSpacedPoints(Math.max(2, Math.floor(segments)));
  const cumulative: number[] = [0];
  for (let i = 1; i < spaced.length; i++) {
    cumulative.push(cumulative[i - 1] + spaced[i].distanceTo(spaced[i - 1]));
  }
  return { points: spaced, cumulative, total: cumulative[cumulative.length - 1] ?? 0 };
}

export interface ArcSample {
  position: THREE.Vector3;
  /** Unit tangent in the forward direction of travel. */
  tangent: THREE.Vector3;
  /** Distance along the curve in curve units, clamped to [0, total]. */
  distanceLocal: number;
}

/** Sample the LUT at an arc distance (curve units); endpoints use one-sided tangents. */
export function sampleArcLut(lut: ArcLut, distanceLocal: number): ArcSample {
  const { points, cumulative, total } = lut;
  const d = Math.min(Math.max(distanceLocal, 0), total);
  let i = 1;
  while (i < cumulative.length - 1 && cumulative[i] < d) i++;
  const segLen = Math.max(1e-9, cumulative[i] - cumulative[i - 1]);
  const u = (d - cumulative[i - 1]) / segLen;
  const position = points[i - 1].clone().lerp(points[i], u);
  const tangent = points[i].clone().sub(points[i - 1]).normalize();
  if (tangent.lengthSq() === 0) tangent.set(0, 0, 1);
  return { position, tangent, distanceLocal: d };
}

function smoothstep01(u: number): number {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
}

export interface WalkKinematicsInput {
  lut: ArcLut;
  durationSec: number;
  /** Beat-local time in seconds. */
  timeSec: number;
  strideLengthM: number;
  /** Meters per curve unit (group world scale). Default 1. */
  metersPerUnit?: number;
  /** Ramp window for the move envelope at path ends. Default 0.25 s. */
  settleIdleSec?: number;
  /** Causal tangent smoothing window in meters along the path. Default 0. */
  smoothingM?: number;
}

export interface WalkKinematics {
  /** Position on the curve, in curve units (same space the pivot rides). */
  position: THREE.Vector3;
  /** Unit tangent (smoothed when smoothingM > 0). */
  tangent: THREE.Vector3;
  /** Cumulative metres travelled at t. */
  distanceM: number;
  /** Instantaneous speed in m/s (0 outside the path window). */
  speedMps: number;
  /** Distance-locked gait phase: 2π·s(t)/strideLengthM. */
  phaseRad: number;
  /** 0..1 envelope — drives swing amplitude; settles to 0 when stopped. */
  moveWeight: number;
}

/**
 * Distance-locked walk state at `timeSec`. Speed is constant along the
 * (already arc-length parameterized) spline while `0 <= t <= duration`;
 * the envelope ramps smoothly over `settleIdleSec` at both ends and is
 * exactly 0 outside the window, so a stopped actor settles to rest pose
 * with zero skating.
 */
export function evaluateWalkKinematics(input: WalkKinematicsInput): WalkKinematics {
  const duration = Math.max(0.05, input.durationSec);
  const metersPerUnit = input.metersPerUnit ?? 1;
  const settle = Math.max(0.01, input.settleIdleSec ?? 0.25);
  const progress = Math.min(1, Math.max(0, input.timeSec / duration));
  const distanceLocal = input.lut.total * progress;
  const distanceM = distanceLocal * metersPerUnit;
  const inside = input.timeSec >= 0 && input.timeSec <= duration;
  const speedMps = inside ? (input.lut.total * metersPerUnit) / duration : 0;

  let tangent: THREE.Vector3;
  const smoothingM = Math.max(0, input.smoothingM ?? 0);
  if (smoothingM > 0 && metersPerUnit > 0) {
    // Causal smoothing: average the tangent over the window behind s(t).
    const back = smoothingM / metersPerUnit;
    const start = sampleArcLut(input.lut, Math.max(0, distanceLocal - back));
    const end = sampleArcLut(input.lut, distanceLocal);
    tangent = start.tangent.clone().add(end.tangent);
    if (tangent.lengthSq() < 1e-12) tangent = end.tangent.clone();
    tangent.normalize();
  } else {
    tangent = sampleArcLut(input.lut, distanceLocal).tangent;
  }

  const rampIn = smoothstep01(input.timeSec / settle);
  const rampOut = smoothstep01((duration - input.timeSec) / settle);
  const moveWeight = inside ? Math.min(rampIn, rampOut) : 0;

  return {
    position: sampleArcLut(input.lut, distanceLocal).position,
    tangent,
    distanceM,
    speedMps,
    phaseRad: (2 * Math.PI * distanceM) / Math.max(0.05, input.strideLengthM),
    moveWeight,
  };
}

export interface TangentHeadingInput {
  tangent: THREE.Vector3;
  yawOffsetDeg?: number;
  bankGain?: number;
  /** Turn rate in rad/s, used for banking. */
  turnRateRadPerSec?: number;
}

export interface TangentHeading {
  yawRad: number;
  bankRad: number;
  pitchRad: number;
}

/**
 * Automatic tangent heading. Yaw aligns to `atan2(tx, tz) + yawOffset`
 * (matching three.js' forward convention for models authored facing +Z).
 * Bank leans into turns, clamped to ±15°. Pitch (for `tangentFull`)
 * follows the tangent elevation.
 */
export function evaluateTangentHeading(input: TangentHeadingInput): TangentHeading {
  const yawOffset = THREE.MathUtils.degToRad(input.yawOffsetDeg ?? 0);
  const yawRad = Math.atan2(input.tangent.x, input.tangent.z) + yawOffset;
  const bankGain = Math.min(1, Math.max(0, input.bankGain ?? 0));
  const turnRate = input.turnRateRadPerSec ?? 0;
  const maxBank = THREE.MathUtils.degToRad(15);
  const bankRad = Math.max(-maxBank, Math.min(maxBank, bankGain * turnRate * 0.18));
  const pitchRad = -Math.asin(Math.max(-1, Math.min(1, input.tangent.y)));
  return { yawRad, bankRad, pitchRad };
}

/** Turn rate (rad/s) of the heading at time t, from LUT tangents either side. */
export function turnRateAtTime(lut: ArcLut, durationSec: number, timeSec: number, metersPerUnit = 1): number {
  const duration = Math.max(0.05, durationSec);
  const progress = Math.min(1, Math.max(0, timeSec / duration));
  const d = lut.total * progress;
  const eps = Math.max(0.01, lut.total * 0.002);
  const a = sampleArcLut(lut, Math.max(0, d - eps));
  const b = sampleArcLut(lut, Math.min(lut.total, d + eps));
  const yawA = Math.atan2(a.tangent.x, a.tangent.z);
  const yawB = Math.atan2(b.tangent.x, b.tangent.z);
  let delta = yawB - yawA;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  const dt = (2 * eps * metersPerUnit) / Math.max(1e-6, (lut.total * metersPerUnit) / duration);
  return dt > 0 ? delta / dt : 0;
}
