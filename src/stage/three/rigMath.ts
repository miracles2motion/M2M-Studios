/**
 * Pure deterministic character kinematics (Layer 2, v0.14.19).
 *
 * Zero Three.js dependencies and zero wall-clock / random inputs: every
 * function is a closed-form function of `(spec, t)`, so Stage, export and
 * `scripts/render.mjs` pose identical rigs from identical documents, and a
 * seek to any `t` lands on the exact same pose (scrub-exact).
 *
 * Walk cycle: the Richard Williams 8-keyframe table (left leg at phase `p`,
 * right leg at `p + 0.5`), interpolated with a cyclic Catmull-Rom. Angles
 * follow the canonical sign rule (§4.1): CCW `+θ` about `+Z` swings a
 * downward bone forward toward `+X` — `+thigh`/`+upperArm` forward, `-knee`
 * bends backward, `+elbow` bends forward/up. Pelvis height comes from the
 * exact ground-contact drop so a planted foot never penetrates `y = 0`.
 */
import type { ActorLocomotion } from '../../types/motionDoc';

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;

/** One row of the Williams walk table. Angles in degrees; `pelvisBob` in metres. */
export interface WalkKey {
  p: number;
  thighDeg: number;
  kneeDeg: number;
  footWorldDeg: number;
  upperArmDeg: number;
  elbowDeg: number;
  pelvisBob: number;
  spineTiltDeg: number;
}

/** The 8-keyframe cycle at `p = k/8` (left leg; right leg = same table at `p + 0.5`). */
export const WALK_KEYS: readonly WalkKey[] = [
  { p: 0.0, thighDeg: 24, kneeDeg: -2, footWorldDeg: 12, upperArmDeg: -22, elbowDeg: 18, pelvisBob: -0.025, spineTiltDeg: 4 },
  { p: 0.125, thighDeg: 8, kneeDeg: -46, footWorldDeg: 0, upperArmDeg: -10, elbowDeg: 28, pelvisBob: -0.034, spineTiltDeg: 7 },
  { p: 0.25, thighDeg: 2, kneeDeg: -6, footWorldDeg: 0, upperArmDeg: 4, elbowDeg: 22, pelvisBob: 0.0, spineTiltDeg: 3 },
  { p: 0.375, thighDeg: -10, kneeDeg: 0, footWorldDeg: -14, upperArmDeg: 20, elbowDeg: 32, pelvisBob: 0.008, spineTiltDeg: 5 },
  { p: 0.5, thighDeg: -20, kneeDeg: -14, footWorldDeg: -16, upperArmDeg: 24, elbowDeg: 36, pelvisBob: -0.025, spineTiltDeg: 4 },
  { p: 0.625, thighDeg: -12, kneeDeg: -42, footWorldDeg: -10, upperArmDeg: 12, elbowDeg: 26, pelvisBob: -0.034, spineTiltDeg: 7 },
  { p: 0.75, thighDeg: 6, kneeDeg: -52, footWorldDeg: -6, upperArmDeg: -2, elbowDeg: 16, pelvisBob: 0.0, spineTiltDeg: 3 },
  { p: 0.875, thighDeg: 22, kneeDeg: -18, footWorldDeg: 6, upperArmDeg: -18, elbowDeg: 12, pelvisBob: 0.008, spineTiltDeg: 5 },
];

/** Keyframe channels sampled for one leg/arm pair. All angles in degrees. */
export interface WalkChannels {
  thighDeg: number;
  kneeDeg: number;
  footWorldDeg: number;
  upperArmDeg: number;
  elbowDeg: number;
}

/** Full body pose at one cycle phase (left at `p`, right at `p + 0.5`). */
export interface WalkPose {
  left: WalkChannels;
  right: WalkChannels;
  /** Table bob at `p` (metres, unscaled accent — pelvis height uses the drop). */
  pelvisBob: number;
  spineTiltDeg: number;
}

const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Wraps a cycle phase into `[0, 1)`; negative phases wrap forward. */
export function wrapWalkPhase(p: number): number {
  const v = finite(p, 0) % 1;
  return v < 0 ? v + 1 : v;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
}

function sampleTableAt(p: number): WalkKey {
  const phase = wrapWalkPhase(p);
  const keys = WALK_KEYS;
  const n = keys.length;
  const x = phase * n;
  const i = Math.floor(x) % n;
  const u = x - Math.floor(x);
  const at = (k: number): WalkKey => keys[((k % n) + n) % n];
  const cr = (pick: (k: WalkKey) => number): number =>
    u === 0 ? pick(at(i)) : catmullRom(pick(at(i - 1)), pick(at(i)), pick(at(i + 1)), pick(at(i + 2)), u);
  return {
    p: phase,
    thighDeg: cr((k) => k.thighDeg),
    kneeDeg: cr((k) => k.kneeDeg),
    footWorldDeg: cr((k) => k.footWorldDeg),
    upperArmDeg: cr((k) => k.upperArmDeg),
    elbowDeg: cr((k) => k.elbowDeg),
    pelvisBob: cr((k) => k.pelvisBob),
    spineTiltDeg: cr((k) => k.spineTiltDeg),
  };
}

const channelsOf = (k: WalkKey): WalkChannels => ({
  thighDeg: k.thighDeg,
  kneeDeg: k.kneeDeg,
  footWorldDeg: k.footWorldDeg,
  upperArmDeg: k.upperArmDeg,
  elbowDeg: k.elbowDeg,
});

/** Samples the full walk pose: left leg at `p`, right leg at `(p + 0.5) % 1`. */
export function sampleWalkCycle(p: number): WalkPose {
  const leftKey = sampleTableAt(p);
  const rightKey = sampleTableAt(wrapWalkPhase(finite(p, 0) + 0.5));
  return { left: channelsOf(leftKey), right: channelsOf(rightKey), pelvisBob: leftKey.pelvisBob, spineTiltDeg: leftKey.spineTiltDeg };
}

/** Ankle compensation: the ankle angle that keeps the foot at its world angle. */
export function ankleFromFootWorld(thighDeg: number, kneeDeg: number, footWorldDeg: number): number {
  return finite(footWorldDeg, 0) - finite(thighDeg, 0) - finite(kneeDeg, 0);
}

/** Link lengths + sole offset the pelvis-drop maths needs. */
export interface LegDims {
  thighLen: number;
  shinLen: number;
  /** Ground offset of the ankle joint (sole thickness); typically ~0.03–0.06 m. */
  footSole: number;
  /** Character height in metres (scales the foot-lift term). */
  height: number;
}

const sanitizeDims = (dims: LegDims): LegDims => ({
  thighLen: Math.max(0, finite(dims.thighLen, 0)),
  shinLen: Math.max(0, finite(dims.shinLen, 0)),
  footSole: Math.max(0, finite(dims.footSole, 0)),
  height: Math.max(0.05, finite(dims.height, 1.75)),
});

/**
 * Vertical drop from pelvis to ground contact for one leg pose:
 * `thighLen·cos(T) + shinLen·cos(T+K) + footSole + 0.035·H·|sin(footWorld)|`.
 * The last term lifts the pelvis while the foot rolls through its arc.
 */
export function computeLegDrop(thighDeg: number, kneeDeg: number, footWorldDeg: number, dims: LegDims): number {
  const d = sanitizeDims(dims);
  const t = finite(thighDeg, 0) * DEG;
  const k = finite(kneeDeg, 0) * DEG;
  const f = finite(footWorldDeg, 0) * DEG;
  return d.thighLen * Math.cos(t) + d.shinLen * Math.cos(t + k) + d.footSole + 0.035 * d.height * Math.abs(Math.sin(f));
}

/** Exact ground-contact pelvis height at phase `p`: `max(drop(L), drop(R))`. */
export function computeGroundPelvisY(p: number, dims: LegDims): number {
  const pose = sampleWalkCycle(p);
  const d = sanitizeDims(dims);
  const dropL = computeLegDrop(pose.left.thighDeg, pose.left.kneeDeg, pose.left.footWorldDeg, d);
  const dropR = computeLegDrop(pose.right.thighDeg, pose.right.kneeDeg, pose.right.footWorldDeg, d);
  return Math.max(dropL, dropR);
}

/** Distance-locked stride: `walkPhase = distance / (2 · strideLengthRatio · H)`. */
export function walkPhaseAt(distanceM: number, strideLengthRatio: number, height: number): number {
  const ratio = Math.max(0.05, finite(strideLengthRatio, 0.58));
  const h = Math.max(0.05, finite(height, 1.75));
  const dist = Math.max(0, finite(distanceM, 0));
  return dist / (2 * ratio * h);
}

export const smoothstep01 = (x: number): number => {
  const t = clamp01(finite(x, 0));
  return t * t * (3 - 2 * t);
};

/** Trailing-speed window (seconds) the settle weight looks back over. */
export const MOVE_WEIGHT_WINDOWS: readonly number[] = [0, 0.07, 0.15, 0.24];

/**
 * Seek-stable stop settle: trailing velocity over `(0, 0.07, 0.15, 0.24 s)`
 * mapped through `smoothstep(0, 1, speed / 0.35)`. Pure function of the
 * distance curve, so scrubbing backwards settles exactly like playing.
 */
export function moveWeightAt(distanceAt: (t: number) => number, t: number): number {
  const time = Math.max(0, finite(t, 0));
  const samples = MOVE_WEIGHT_WINDOWS.map((back) => {
    const d = distanceAt(Math.max(0, time - back));
    return Math.max(0, finite(d, 0));
  });
  const span = MOVE_WEIGHT_WINDOWS[MOVE_WEIGHT_WINDOWS.length - 1];
  const meanSpeed = span > 0 ? Math.abs(samples[0] - samples[samples.length - 1]) / span : 0;
  return smoothstep01(meanSpeed / 0.35);
}

/** Volume-preserving squash: `scaleY = 1 + 0.030·sin(4πp − π/2)`, `scaleX = 1/scaleY`. */
export function squashAt(p: number): { scaleY: number; scaleX: number } {
  const scaleY = 1 + 0.03 * Math.sin(4 * Math.PI * finite(p, 0) - Math.PI / 2);
  return { scaleY, scaleX: 1 / scaleY };
}

/** Idle breathing spine offset: `0.006 · sin(1.6t)` metres at the default rate. */
export function idleSpineYAt(t: number, breathHz = 1.6 / TWO_PI): number {
  return 0.006 * Math.sin(TWO_PI * Math.max(0, finite(breathHz, 0.25)) * Math.max(0, finite(t, 0)));
}

/** Yaw (rotation about `+Y`) that faces `+X` toward the authored facing vector. */
export function yawFromFacing(facing: readonly [number, number, number]): number {
  const fx = finite(facing[0], 1);
  const fz = finite(facing[2], 0);
  if (Math.hypot(fx, fz) < 1e-8) return 0;
  return Math.atan2(-fz, fx);
}

/** Full locomotion pose — the single source Stage/Export/CLI pose from. */
export interface LocomotionPose {
  /** World position of the rig root (ground plane, `y` carries any authored lift). */
  position: [number, number, number];
  /** Root yaw in radians (0 = facing `+X`). */
  yawRad: number;
  /** Distance-locked walk-cycle phase in cycles. */
  phase: number;
  /** 0 = standing idle, 1 = full walk blend. */
  moveWeight: number;
  /** Distance travelled along the path so far, metres. */
  traveledM: number;
  /** Pelvis height above ground (drop-exact while walking). */
  pelvisY: number;
  left: WalkChannels & { ankleDeg: number };
  right: WalkChannels & { ankleDeg: number };
  spineTiltDeg: number;
  /** Idle-breath vertical spine offset (metres). */
  spineY: number;
  scaleY: number;
  scaleX: number;
  /** Head/hat lag amplitude (radians) scaled by `moveWeight` — phase choice is the rig's. */
  headLagRad: number;
}

const blendChannels = (walk: WalkChannels, w: number): WalkChannels & { ankleDeg: number } => ({
  thighDeg: walk.thighDeg * w,
  kneeDeg: walk.kneeDeg * w,
  footWorldDeg: walk.footWorldDeg * w,
  upperArmDeg: walk.upperArmDeg * w,
  elbowDeg: walk.elbowDeg * w,
  ankleDeg: ankleFromFootWorld(walk.thighDeg, walk.kneeDeg, walk.footWorldDeg) * w,
});

/**
 * Poses an actor from its locomotion spec at beat-local time `t` (seconds).
 * Distance-locked (phase derives from travelled metres, never integrated),
 * capped by `walkUntilSec`, and blended to idle by the trailing-velocity
 * `moveWeight` so stops settle without a pop at any seek position.
 */
export function locomotionPoseAt(loc: ActorLocomotion, t: number, dims: LegDims): LocomotionPose {
  const time = Math.max(0, finite(t, 0));
  const d = sanitizeDims(dims);
  const start = loc.startPos;
  const end = loc.endPos;
  const totalDist = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
  const speed = Math.max(0, finite(loc.speedMps, 0.7));
  const walkUntil = loc.walkUntilSec !== undefined && Number.isFinite(loc.walkUntilSec) ? Math.max(0, loc.walkUntilSec) : Infinity;
  const distanceAt = (u: number): number => Math.min(totalDist, speed * Math.min(Math.max(0, finite(u, 0)), walkUntil));
  const traveled = distanceAt(time);
  const k = totalDist > 1e-9 ? traveled / totalDist : 0;
  const position: [number, number, number] = [
    start[0] + (end[0] - start[0]) * k,
    start[1] + (end[1] - start[1]) * k,
    start[2] + (end[2] - start[2]) * k,
  ];
  const phase = walkPhaseAt(traveled, loc.strideLengthRatio, d.height);
  const w = moveWeightAt(distanceAt, time);
  const cycle = sampleWalkCycle(phase);
  const walkPelvisY = computeGroundPelvisY(phase, d);
  const standPelvisY = computeLegDrop(0, 0, 0, d);
  const pelvisY = standPelvisY + (walkPelvisY - standPelvisY) * w;
  const squash = squashAt(phase);
  return {
    position,
    yawRad: yawFromFacing(loc.facing),
    phase,
    moveWeight: w,
    traveledM: traveled,
    pelvisY,
    left: blendChannels(cycle.left, w),
    right: blendChannels(cycle.right, w),
    spineTiltDeg: cycle.spineTiltDeg * w,
    spineY: idleSpineYAt(time, finite(loc.idleBreathHz, 0.25)),
    scaleY: 1 + (squash.scaleY - 1) * w,
    scaleX: 1 + (squash.scaleX - 1) * w,
    headLagRad: finite(loc.headLagRad, -0.55) * w,
  };
}
