/**
 * Wave 3C — the unified Cinema Camera `CameraRig v2` (gates W3-G4 / W3-G5).
 *
 * ONE pure evaluator owns every camera decision so the Stage preview, the
 * Storyboard PNG and the MP4 export sample an identical pose (determinism
 * law). It is organised in the four layers the spec defines:
 *
 *   Body       — where the camera sits: `splineStops` re-parameterized by
 *                ARC LENGTH (`splineTiming: "arcLength"`, default) so a
 *                multi-stop flythrough glides at constant speed instead of
 *                braking at every waypoint.
 *   Aim        — what it looks at: semantic `frameTarget` auto-framing
 *                (bounding-sphere fit + Rule-of-Thirds `screenOffset`) and a
 *                fixed 12-tap causal exponential `lagSec` lookback over
 *                `[t - 3*lag, t]` — strictly causal, so it is seek-stable.
 *   Lens       — focal length / auto near-far planes / aperture-driven CoC.
 *   Extensions — deterministic seeded handheld micro-drift and the
 *                `clearance()` collision linter (`camera_collision`).
 *
 * Everything is a pure function of authored data + time: no `Math.random`,
 * no scene-graph reads outside the caller-supplied `CameraSceneSnapshot`.
 */
import * as THREE from 'three';
import type { BeatNode, FrameTarget, HandheldRig, MotionDoc } from '../types/motionDoc';

export type Vec3 = [number, number, number];

/** 24 mm full-frame sensor width — the spec's focal-length reference. */
export const SENSOR_WIDTH_MM = 24;
export const FRAME_TARGET_FILL_DEFAULT = 0.72;
export const CAUSAL_LAG_TAPS = 12;
export const CAUSAL_LAG_HORIZON = 3;
export const CAMERA_COLLISION_EPS = 1e-4;
/** `clearance()` must answer inside this budget (W3-G5). */
export const CLEARANCE_BUDGET_MS = 2;

export interface PartBounds {
  center: Vec3;
  radius: number;
}

export interface CameraSceneSnapshot {
  /** World bounds keyed by `layerId` or `layerId:partId`. */
  parts: Record<string, PartBounds>;
  /** Whole-assembly bounding radius (frame-fit fallback). */
  heroRadius: number;
}

export interface CameraClearanceIssue {
  code: 'camera_collision';
  timeSec: number;
  partId: string;
  /** Camera-to-surface distance in world units (negative = inside). */
  clearance: number;
  suggestion: string;
}

export interface CameraRigV2Pose {
  position: Vec3;
  target: Vec3;
  rollDeg: number;
  focalMm: number;
  /** Vertical FOV derived from `focalMm` on the 24 mm sensor. */
  fovDeg: number;
  near: number;
  far: number;
  /** Rule-of-Thirds composition offset in stage percent (x, y). */
  screenOffset?: [number, number];
  /** Deterministic handheld micro-drift already added to `position`. */
  handheld: Vec3;
  /** `dof` 0..1 and the aperture that drives the circle of confusion. */
  dof: number;
  aperture: number;
  clearance: CameraClearanceIssue[];
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/**
 * Builds the scene snapshot the Aim/Lens/Extensions layers read: one bounding
 * sphere per visible object (plus per-child parts for `partId` addressing) and
 * the whole-assembly radius. Cheap enough to run when a CameraRig v2 feature
 * is authored (frameTarget / collision guard), never on legacy beats.
 */
export function snapshotFromObjects(objects: readonly THREE.Object3D[]): CameraSceneSnapshot {
  const parts: Record<string, PartBounds> = {};
  const whole = new THREE.Box3().makeEmpty();
  const sphere = new THREE.Sphere();
  for (const o of objects) {
    if (!o.visible) continue;
    const box = new THREE.Box3().setFromObject(o);
    if (box.isEmpty()) continue;
    box.getBoundingSphere(sphere);
    if (o.name) {
      parts[o.name] = {
        center: [sphere.center.x, sphere.center.y, sphere.center.z],
        radius: Math.max(sphere.radius, 1e-4),
      };
    }
    whole.union(box);
    for (const c of o.children) {
      if (!c.name || !c.visible) continue;
      const cb = new THREE.Box3().setFromObject(c);
      if (cb.isEmpty()) continue;
      const cs = cb.getBoundingSphere(new THREE.Sphere());
      parts[`${o.name}:${c.name}`] = {
        center: [cs.center.x, cs.center.y, cs.center.z],
        radius: Math.max(cs.radius, 1e-4),
      };
    }
  }
  const ws = whole.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 1) : whole.getBoundingSphere(new THREE.Sphere());
  return { parts, heroRadius: Math.max(ws.radius, 0.1) };
}

// ---------------------------------------------------------------- Body: arc length

const arcLutCache = new Map<string, number[]>();
const ARC_LUT_SAMPLES = 256;

function pointsKey(points: readonly Vec3[], seg: number): string {
  return `${seg}|${points.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)},${p[2].toFixed(6)}`).join(';')}`;
}

/**
 * Cumulative arc-length LUT of one Catmull-Rom segment, normalized to 0..1.
 * `lut[i]` = fraction of the segment's length at local parameter `i/(N-1)`.
 * Cached by control points + segment index (stops change rarely).
 */
export function segmentArcLut(points: readonly Vec3[], seg: number): number[] {
  const key = pointsKey(points, seg);
  const hit = arcLutCache.get(key);
  if (hit) return hit;
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    false,
    'centripetal'
  );
  const n = points.length;
  const a = points[seg];
  const cum = new Float64Array(ARC_LUT_SAMPLES);
  let total = 0;
  let prev = new THREE.Vector3(a[0], a[1], a[2]);
  for (let i = 0; i < ARC_LUT_SAMPLES; i++) {
    const t = i / (ARC_LUT_SAMPLES - 1);
    // Local parameter inside this segment, mirroring THREE's getPoint mapping.
    const q = Math.min(1, Math.max(0, (seg + t) / Math.max(1, n - 1)));
    const p = curve.getPoint(q);
    if (i > 0) total += p.distanceTo(prev);
    cum[i] = total;
    prev = p;
  }
  const denom = total > 1e-9 ? total : 1;
  const lut = Array.from(cum, (v) => v / denom);
  if (arcLutCache.size > 64) arcLutCache.clear();
  arcLutCache.set(key, lut);
  return lut;
}

/**
 * Maps an eased segment fraction `u` (0..1) to the local curve parameter that
 * covers exactly `u` of the segment's ARC LENGTH. With linear easing the
 * camera therefore travels at constant world speed; authored easing still
 * shapes the speed profile, just in arc-length terms.
 */
export function arcLengthLocalParam(points: readonly Vec3[], seg: number, u: number): number {
  const lut = segmentArcLut(points, seg);
  const target = clamp(u, 0, 1);
  for (let i = 1; i < lut.length; i++) {
    if (lut[i] >= target) {
      const lo = lut[i - 1];
      const hi = lut[i];
      const span = hi - lo > 1e-9 ? hi - lo : 1;
      const f = (target - lo) / span;
      return clamp((i - 1 + f) / (lut.length - 1), 0, 1);
    }
  }
  return 1;
}

// ---------------------------------------------------------------- Aim: frame target

/**
 * Bounding-sphere fit for `frameTarget`: stand off so the subject fills
 * `fillPct` of the frame from `azimuthDeg`/`elevationDeg`. Returns the camera
 * position and the look-at point (part centre, optionally `partId`).
 */
export function solveFrameTarget(
  target: FrameTarget,
  snapshot: CameraSceneSnapshot,
  aspect: number,
  fovDeg: number
): { position: Vec3; lookAt: Vec3; distance: number } | null {
  const bounds = snapshot.parts[`${target.layerId}:${target.partId ?? ''}`] ?? snapshot.parts[target.layerId];
  if (!bounds) return null;
  const fill = clamp(target.fillPct ?? FRAME_TARGET_FILL_DEFAULT, 0.3, 0.95);
  const radius = Math.max(bounds.radius, 1e-4);
  // Vertical fit first, then widen for a non-square frame: the subject must
  // fit BOTH axes, so use the smaller of the two angular fits.
  const vHalf = THREE.MathUtils.degToRad(fovDeg * 0.5);
  const hHalf = Math.atan(Math.tan(vHalf) * Math.max(0.05, aspect));
  const fit = Math.min(vHalf, hHalf);
  const distance = clamp(radius / Math.sin(fit) / fill, 0.05, 400);
  const az = THREE.MathUtils.degToRad(target.azimuthDeg);
  const el = THREE.MathUtils.degToRad(clamp(target.elevationDeg, -89, 89));
  const position: Vec3 = [
    bounds.center[0] + distance * Math.cos(el) * Math.sin(az),
    bounds.center[1] + distance * Math.sin(el),
    bounds.center[2] + distance * Math.cos(el) * Math.cos(az),
  ];
  return { position, lookAt: bounds.center, distance };
}

// ---------------------------------------------------------------- Aim: causal lag

/**
 * Fixed 12-tap causal exponential lookback over `[t - 3*lag, t]`.
 * Strictly causal (never samples past `t`), so scrubbing to the same time
 * always yields the same answer — seek-stable by construction.
 */
export function causalExpLag(
  sample: (t: number) => Vec3,
  t: number,
  lagSec: number | undefined
): Vec3 {
  if (!lagSec || lagSec <= 0 || !Number.isFinite(lagSec)) return sample(t);
  const horizon = CAUSAL_LAG_HORIZON * lagSec;
  const lambda = 1 / Math.max(1e-4, lagSec);
  let wSum = 0;
  const out: Vec3 = [0, 0, 0];
  for (let i = 0; i < CAUSAL_LAG_TAPS; i++) {
    // Tap 0 sits exactly at `t`; the rest spread back over the horizon.
    const dt = (i / (CAUSAL_LAG_TAPS - 1)) * horizon;
    const w = Math.exp(-lambda * dt) * (i === 0 ? 1 : i === CAUSAL_LAG_TAPS - 1 ? 1 : 2);
    const p = sample(t - dt);
    out[0] += p[0] * w;
    out[1] += p[1] * w;
    out[2] += p[2] * w;
    wSum += w;
  }
  return [out[0] / wSum, out[1] / wSum, out[2] / wSum];
}

// ---------------------------------------------------------------- Extensions: handheld

/** Deterministic integer hash -> [0, 1). No `Math.random` anywhere. */
function hash01(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function valueNoise1d(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash01(i + seed * 7919);
  const b = hash01(i + 1 + seed * 7919);
  const u = f * f * (3 - 2 * f);
  return (a + (b - a) * u) * 2 - 1;
}

/**
 * 3-octave seeded fBm handheld micro-drift. Same `(intensity, frequency,
 * seed, t)` always yields the same offset — deterministic and seek-stable.
 */
export function handheldRigOffset(rig: HandheldRig | undefined, t: number): Vec3 {
  if (!rig || rig.intensity <= 0) return [0, 0, 0];
  const freq = rig.frequency ?? 1.6;
  const seed = rig.seed ?? 1;
  const amp = rig.intensity;
  let n = 0;
  let norm = 0;
  for (let o = 0; o < 3; o++) {
    const scale = freq * Math.pow(2, o);
    const gain = Math.pow(0.5, o);
    n += valueNoise1d(t * scale, seed + o * 131) * gain;
    norm += gain;
  }
  const v = n / Math.max(1e-6, norm);
  // Second, decorrelated axis so the rig reads as 2-axis drift, not a slide.
  const m = (valueNoise1d(t * freq * 1.37 + 17, seed + 977) + valueNoise1d(t * freq * 2.71 + 5, seed + 613) * 0.5) / 1.5;
  return [v * amp * 0.05, m * amp * 0.04, v * amp * 0.03];
}

// ---------------------------------------------------------------- Extensions: clearance

/**
 * `clearance()` — distance from the candidate camera position to the nearest
 * part surface. Pure over the snapshot, so it answers in well under 2 ms for
 * a few hundred parts (W3-G5).
 */
export function clearanceAt(
  snapshot: CameraSceneSnapshot,
  position: Vec3
): { partId: string; clearance: number } | null {
  let best: { partId: string; clearance: number } | null = null;
  for (const [partId, b] of Object.entries(snapshot.parts)) {
    const dx = position[0] - b.center[0];
    const dy = position[1] - b.center[1];
    const dz = position[2] - b.center[2];
    const clearance = Math.sqrt(dx * dx + dy * dy + dz * dz) - b.radius;
    if (!best || clearance < best.clearance) best = { partId, clearance };
  }
  return best;
}

export interface ClearanceOptions {
  timeSec: number;
  /** Surfaces closer than this are reported (world units). */
  minClearance?: number;
}

/** Emits `{code:"camera_collision", ...}` issues for every violated part. */
export function cameraClearance(
  snapshot: CameraSceneSnapshot,
  position: Vec3,
  opts: ClearanceOptions
): CameraClearanceIssue[] {
  const min = opts.minClearance ?? 0.05;
  const near = clearanceAt(snapshot, position);
  if (!near || near.clearance >= min) return [];
  const suggestion =
    near.clearance < 0
      ? 'camera is inside "' + near.partId + '" - set camera.collisionAvoidance to "pushOut" or move the stop outward'
      : 'increase clearance to "' + near.partId + '" by ' + (min - near.clearance).toFixed(3) + ' world units';
  return [
    {
      code: 'camera_collision',
      timeSec: opts.timeSec,
      partId: near.partId,
      clearance: Number(near.clearance.toFixed(6)),
      suggestion,
    },
  ];
}

/** `collisionAvoidance: "pushOut"` — slide the camera out along the nearest radial. */
export function pushOutClearance(
  snapshot: CameraSceneSnapshot,
  position: Vec3,
  minClearance = 0.05
): Vec3 {
  const near = clearanceAt(snapshot, position);
  if (!near || near.clearance >= minClearance) return position;
  const b = snapshot.parts[near.partId];
  if (!b) return position;
  const dx = position[0] - b.center[0];
  const dy = position[1] - b.center[1];
  const dz = position[2] - b.center[2];
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const target = b.radius + minClearance;
  if (len < CAMERA_COLLISION_EPS) return [b.center[0], b.center[1], b.center[2] + target];
  const k = target / len;
  return [b.center[0] + dx * k, b.center[1] + dy * k, b.center[2] + dz * k];
}

// ---------------------------------------------------------------- Lens

/** Vertical FOV (deg) for `focalMm` on the 24 mm sensor. */
export function fovFromFocalMm(focalMm: number, sensorWidthMm = SENSOR_WIDTH_MM): number {
  const f = clamp(focalMm, 14, 200);
  return THREE.MathUtils.radToDeg(2 * Math.atan(sensorWidthMm / (2 * f)));
}

/**
 * Auto near/far from the scene snapshot: `near = clamp(minSurfaceDist * 0.15,
 * 0.002, 0.1)` and `far = max(maxSceneDist * 3, 25)`. Authored planes win.
 */
export function autoCameraPlanes(
  snapshot: CameraSceneSnapshot,
  position: Vec3,
  authored?: { nearPlane?: number; farPlane?: number }
): { near: number; far: number } {
  let minSurface = Number.POSITIVE_INFINITY;
  let maxSurface = 0;
  for (const b of Object.values(snapshot.parts)) {
    const d = Math.hypot(
      position[0] - b.center[0],
      position[1] - b.center[1],
      position[2] - b.center[2]
    );
    const surface = Math.max(0, d - b.radius);
    if (surface < minSurface) minSurface = surface;
    if (d + b.radius > maxSurface) maxSurface = d + b.radius;
  }
  if (!Number.isFinite(minSurface)) minSurface = 1;
  if (maxSurface <= 0) maxSurface = 10;
  const near =
    authored?.nearPlane !== undefined
      ? clamp(authored.nearPlane, 0.002, 0.1)
      : clamp(minSurface * 0.15, 0.002, 0.1);
  const far =
    authored?.farPlane !== undefined
      ? Math.max(authored.farPlane, near + 0.01)
      : Math.max(maxSurface * 3, 25);
  return { near, far };
}

// ---------------------------------------------------------------- The one evaluator

export interface EvaluateCameraInput {
  doc: MotionDoc;
  beatIndex: number;
  /** Local time inside the beat (seconds). */
  localTimeSec: number;
  snapshot: CameraSceneSnapshot;
  /** Frame aspect (width / height). */
  aspect: number;
  /** Body pose from the existing rig resolver (position before Aim/Extensions). */
  body: { position: Vec3; rollDeg?: number; focalMm?: number; dof?: number; aperture?: number };
  /** Aim point resolved by the existing target resolver, before lag. */
  aim: Vec3;
}

/**
 * Wave 3C §"ONE pure evaluator": takes the Body + Aim the legacy rig already
 * resolved and applies the CameraRig v2 layers — frameTarget aim, causal lag,
 * screen offset, handheld drift, lens planes and the clearance linter.
 * Deterministic: identical inputs always produce an identical pose.
 */
export function evaluateCameraAt(input: EvaluateCameraInput): CameraRigV2Pose {
  const { doc, beatIndex, localTimeSec, snapshot, aspect, body, aim } = input;
  const beat: BeatNode | undefined = doc.beats[beatIndex];
  const camera = beat?.camera;
  const lagSec = camera?.lookAtTarget?.lagSec ?? camera?.focusTarget?.lagSec;

  const focalMm = clamp(body.focalMm ?? camera?.focalLengthMm ?? 35, 14, 200);
  const fovDeg = fovFromFocalMm(focalMm);

  // Aim layer: a semantic `frameTarget` re-solves BOTH the look-at and the
  // standoff distance (bounding-sphere fit); otherwise the legacy aim wins and
  // only the causal lag is applied on top of it.
  const frameTarget = camera?.frameTarget;
  const solved = frameTarget ? solveFrameTarget(frameTarget, snapshot, aspect, fovDeg) : null;
  const rawAim = solved ? solved.lookAt : aim;
  const target = lagSec && lagSec > 0 ? causalExpLag(() => rawAim, localTimeSec, lagSec) : rawAim;

  // Body layer: handheld micro-drift (deterministic, seek-stable).
  const handheld = handheldRigOffset(camera?.handheldRig, localTimeSec);
  const basePosition = solved ? solved.position : body.position;
  const position: Vec3 = [
    basePosition[0] + handheld[0],
    basePosition[1] + handheld[1],
    basePosition[2] + handheld[2],
  ];

  const planes = autoCameraPlanes(snapshot, position, camera);
  const screenOffset = camera?.screenOffset;
  const timeSec = (doc.beats.slice(0, beatIndex).reduce((sum, b) => sum + b.durationSec, 0) || 0) + localTimeSec;

  const clearance =
    camera?.collisionAvoidance === 'pushOut'
      ? []
      : cameraClearance(snapshot, position, { timeSec });

  return {
    position,
    target,
    rollDeg: body.rollDeg ?? 0,
    focalMm,
    fovDeg,
    near: planes.near,
    far: planes.far,
    screenOffset,
    handheld,
    dof: clamp(body.dof ?? camera?.dof ?? 0, 0, 1),
    aperture: clamp(body.aperture ?? camera?.aperture ?? 8, 1.2, 16),
    clearance,
  };
}
