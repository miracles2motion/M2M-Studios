/**
 * Ink-Story-Shorts travelling camera presets (Phase 3).
 *
 * Every named move is a PURE compiler into the standard `CameraStop[]` list
 * that the existing unified `sampleCameraStops` pipeline already consumes —
 * there is deliberately no second camera system, so Stage, the offscreen
 * export rig and `scripts/render.mjs` all fly the same spline.
 *
 * Precedence (spec §4.3): `beat.camera.splineStops` always wins. `movePreset`
 * is only compiled when `splineStops` is absent, and an unknown name warns
 * once and yields `[]` so the caller falls back to the beat's default pose
 * instead of throwing mid-export.
 *
 * Determinism: no `Math.random()`, no `Date.now()`, no wall-clock input —
 * the same `(preset, ctx)` always produces the same stops, which is what keeps
 * `npm run render` per-frame hashes bit-identical across runs.
 */
import {
  cameraStopListIssue,
  type CameraMovePreset,
  type CameraStop,
  type LayerEasing,
} from '../types/motionDoc';
import { sampleCameraStops, withStopDefaults, type ResolvedCameraStop } from './macroCamera3d';

/** `cameraStopSchema` world bounds — compiled stops must serialize cleanly. */
const WORLD_LIMIT = 12;
const FOCAL_MIN = 16;
const FOCAL_MAX = 200;
const ROLL_LIMIT = 45;
/** Guards the atPct ladder if a context ever collapses the usable range. */
const AT_PCT_EPSILON = 1e-4;
/** A beat start is never allowed to eat the whole beat's progress range. */
const MAX_START_PCT = 0.9;

const clampWorld = (v: number): number => (Number.isFinite(v) ? Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, v)) : 0);
const clampFocal = (v: number): number => (Number.isFinite(v) ? Math.min(FOCAL_MAX, Math.max(FOCAL_MIN, v)) : 35);
const clampRoll = (v: number): number => (Number.isFinite(v) ? Math.min(ROLL_LIMIT, Math.max(-ROLL_LIMIT, v)) : 0);
const clamp01 = (v: number): number => (Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0);

/** Everything a preset needs to frame a subject generically (no object names). */
export interface InkCameraContext {
  /** World-space look-at anchor. Defaults to the stage origin. */
  target?: { x: number; y: number; z: number };
  /** Subject height in world units — drives hero + face framing. Default 1.75. */
  subjectHeight?: number;
  /** Lens stamped on every stop that does not carry its own. Default 35. */
  focalMm?: number;
  /**
   * Beat-local start in SECONDS (`beat[0].t > 0`). Stops are remapped into
   * `[t0 / durationSec, 1]` so a beat that starts mid-film still emits finite,
   * strictly increasing `atPct` values instead of NaN or a flat ladder.
   */
  t0?: number;
  /** Beat duration in seconds, paired with `t0`. Default 3.2 (schema default). */
  durationSec?: number;
  /** Base roll in degrees stamped on stops that do not carry their own. */
  rollDeg?: number;
}

interface StopSeed {
  /** Nominal progress 0..1 inside the beat; remapped around `t0`. */
  p: number;
  pos: [number, number, number];
  look: [number, number, number];
  focalMm: number;
  rollDeg?: number;
  easing?: LayerEasing;
}

/** Every preset name, in schema order — used by docs/tests, never by rendering. */
export const INK_CAMERA_PRESETS = [
  'ORBIT',
  'WHIP',
  'PUSH_INTO',
  'LOW_HERO_SYMMETRIC',
  'POINT_PULLBACK_WHIP',
  'SMEAR_WHIP_REVEAL',
  'TOPDOWN_SPIN_ROLL',
  'TOPDOWN_GRAPHIC',
  'CORRIDOR_PUSH_INTO',
  'CRANE_OVER_FOLLOW',
  'FACE_PUSH_TO_EXTREME',
] as const satisfies readonly CameraMovePreset[];

export function isCameraMovePreset(name: string): name is CameraMovePreset {
  return (INK_CAMERA_PRESETS as readonly string[]).includes(name);
}

function resolveStartPct(ctx: InkCameraContext): number {
  const dur = ctx.durationSec;
  const t0 = ctx.t0;
  if (dur === undefined || t0 === undefined) return 0;
  if (!Number.isFinite(dur) || !Number.isFinite(t0) || dur <= 0 || t0 <= 0) return 0;
  const raw = t0 / dur;
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(MAX_START_PCT, raw);
}

/** Turns nominal seeds into schema-valid, strictly increasing stops. */
function finalize(seeds: readonly StopSeed[], ctx: InkCameraContext): CameraStop[] {
  const startPct = resolveStartPct(ctx);
  const span = 1 - startPct;
  const stops: CameraStop[] = [];
  let prev = -Infinity;
  for (const seed of seeds) {
    let atPct = startPct + clamp01(seed.p) * span;
    if (!Number.isFinite(atPct)) atPct = startPct;
    if (atPct <= prev) atPct = Math.min(1, prev + AT_PCT_EPSILON);
    if (atPct < 0 || atPct > 1) continue;
    prev = atPct;
    const stop: CameraStop = {
      atPct,
      position: {
        x: clampWorld(seed.pos[0]),
        y: clampWorld(seed.pos[1]),
        z: clampWorld(seed.pos[2]),
      },
      lookAt: {
        x: clampWorld(seed.look[0]),
        y: clampWorld(seed.look[1]),
        z: clampWorld(seed.look[2]),
      },
      focalLengthMm: clampFocal(seed.focalMm ?? ctx.focalMm ?? 35),
      rollDeg: clampRoll(seed.rollDeg ?? ctx.rollDeg ?? 0),
    };
    if (seed.easing) stop.easing = seed.easing;
    stops.push(stop);
  }
  return stops;
}

/** Shared frame helpers so every preset stays generic and origin-agnostic. */
function anchors(ctx: InkCameraContext) {
  const t = ctx.target ?? { x: 0, y: 0, z: 0 };
  const h = Number.isFinite(ctx.subjectHeight) ? (ctx.subjectHeight as number) : 1.75;
  return { t, h, headY: t.y + h * 0.92, midY: t.y + h * 0.55 };
}

const SEED_BUILDERS: Record<CameraMovePreset, (ctx: InkCameraContext) => StopSeed[]> = {
  // Low, mirror-symmetric hero angle: camera sits under the subject and pushes
  // in along the view axis with no lateral drift at all (x stays 0).
  LOW_HERO_SYMMETRIC: (ctx) => {
    const { t, midY } = anchors(ctx);
    return [
      { p: 0, pos: [t.x, t.y - 1.1, t.z + 6.6], look: [t.x, midY, t.z], focalMm: 40, easing: 'easeOut' },
      { p: 0.5, pos: [t.x, t.y - 0.7, t.z + 5.5], look: [t.x, midY, t.z], focalMm: 44 },
      { p: 1, pos: [t.x, t.y - 0.35, t.z + 4.7], look: [t.x, midY, t.z], focalMm: 48 },
    ];
  },

  // Straight dolly along the view axis with a gentle lens creep.
  PUSH_INTO: (ctx) => {
    const { t, midY } = anchors(ctx);
    return [
      { p: 0, pos: [t.x, t.y + 1.05, t.z + 8.4], look: [t.x, midY, t.z], focalMm: 35, easing: 'easeInOut' },
      { p: 0.5, pos: [t.x, t.y + 0.95, t.z + 5.4], look: [t.x, midY, t.z], focalMm: 42 },
      { p: 1, pos: [t.x, t.y + 0.85, t.z + 3.2], look: [t.x, midY, t.z], focalMm: 50 },
    ];
  },

  // Horizontal 110° arc at a constant radius and height.
  ORBIT: (ctx) => {
    const { t, midY } = anchors(ctx);
    const r = 6.2;
    const h = t.y + 1.5;
    const step = (55 * Math.PI) / 180;
    return [0, 1, 2].map((i) => {
      const a = i * step;
      return {
        p: i / 2,
        pos: [t.x + Math.sin(a) * r, h, t.z + Math.cos(a) * r] as [number, number, number],
        look: [t.x, midY, t.z] as [number, number, number],
        focalMm: 38,
        easing: i === 0 ? ('easeInOut' as LayerEasing) : undefined,
      };
    });
  },

  // Hard lateral swing that decelerates into a settled framing.
  WHIP: (ctx) => {
    const { t, midY } = anchors(ctx);
    return [
      { p: 0, pos: [t.x - 7.2, t.y + 1.15, t.z + 5.6], look: [t.x, midY, t.z], focalMm: 34, easing: 'expoOut' },
      { p: 0.42, pos: [t.x - 1.6, t.y + 1.1, t.z + 5.5], look: [t.x, midY, t.z], focalMm: 36 },
      { p: 1, pos: [t.x + 1.9, t.y + 1.05, t.z + 5.4], look: [t.x, midY, t.z], focalMm: 38 },
    ];
  },

  // Starts tight on a point, whips backwards and opens the frame.
  POINT_PULLBACK_WHIP: (ctx) => {
    const { t, midY } = anchors(ctx);
    return [
      { p: 0, pos: [t.x + 0.3, t.y + 0.9, t.z + 2.1], look: [t.x, midY, t.z], focalMm: 60, easing: 'expoOut' },
      { p: 0.4, pos: [t.x + 0.7, t.y + 1.25, t.z + 5.2], look: [t.x, midY, t.z], focalMm: 45 },
      { p: 1, pos: [t.x + 1.3, t.y + 1.6, t.z + 8.2], look: [t.x, midY, t.z], focalMm: 34 },
    ];
  },

  // Whips across the subject then reveals the wider composition.
  SMEAR_WHIP_REVEAL: (ctx) => {
    const { t, midY } = anchors(ctx);
    return [
      { p: 0, pos: [t.x - 8, t.y + 1.4, t.z + 4.4], look: [t.x, midY, t.z], focalMm: 28, easing: 'expoOut' },
      { p: 0.38, pos: [t.x - 2.2, t.y + 1.5, t.z + 6.6], look: [t.x, midY, t.z], focalMm: 34 },
      { p: 1, pos: [t.x + 1.4, t.y + 1.55, t.z + 7.6], look: [t.x, midY, t.z], focalMm: 40 },
    ];
  },

  // Top-down with a symmetric roll sweep (kept off-axis so lookAt stays stable).
  TOPDOWN_SPIN_ROLL: (ctx) => {
    const { t } = anchors(ctx);
    return [
      { p: 0, pos: [t.x, t.y + 7.2, t.z + 1.05], look: [t.x, t.y, t.z], focalMm: 45, rollDeg: -34, easing: 'easeInOut' },
      { p: 0.5, pos: [t.x, t.y + 6.4, t.z + 0.95], look: [t.x, t.y, t.z], focalMm: 45, rollDeg: 0 },
      { p: 1, pos: [t.x, t.y + 5.7, t.z + 0.85], look: [t.x, t.y, t.z], focalMm: 45, rollDeg: 34 },
    ];
  },

  // Graphic top-down: elevation stays well above `overheadSwapDeg` (52°) and
  // the eye keeps a horizontal offset so the view vector is never parallel to
  // the world up axis (no degenerate lookAt basis).
  TOPDOWN_GRAPHIC: (ctx) => {
    const { t } = anchors(ctx);
    return [
      { p: 0, pos: [t.x, t.y + 7.6, t.z + 1.15], look: [t.x, t.y, t.z], focalMm: 50, easing: 'easeInOut' },
      { p: 0.5, pos: [t.x, t.y + 6.7, t.z + 1.02], look: [t.x, t.y, t.z], focalMm: 54 },
      { p: 1, pos: [t.x, t.y + 5.9, t.z + 0.92], look: [t.x, t.y, t.z], focalMm: 58 },
    ];
  },

  // Narrow-lens push down a corridor: long throw, small lateral change.
  CORRIDOR_PUSH_INTO: (ctx) => {
    const { t, midY } = anchors(ctx);
    return [
      { p: 0, pos: [t.x, t.y + 1.5, t.z + 10.2], look: [t.x, midY, t.z], focalMm: 26, easing: 'easeInOut' },
      { p: 0.5, pos: [t.x, t.y + 1.4, t.z + 6.6], look: [t.x, midY, t.z], focalMm: 33 },
      { p: 1, pos: [t.x, t.y + 1.3, t.z + 3.7], look: [t.x, midY, t.z], focalMm: 41 },
    ];
  },

  // Crane rises and crosses over the subject while tightening the lens.
  CRANE_OVER_FOLLOW: (ctx) => {
    const { t, midY } = anchors(ctx);
    const lookY = t.y + 0.7;
    return [
      { p: 0, pos: [t.x - 1.6, t.y + 0.55, t.z + 7.6], look: [t.x, lookY, t.z], focalMm: 36, easing: 'easeInOut' },
      { p: 0.5, pos: [t.x - 0.4, t.y + 2.4, t.z + 5.2], look: [t.x, lookY, t.z], focalMm: 40 },
      { p: 1, pos: [t.x + 0.9, t.y + 4.1, t.z + 3], look: [t.x, midY, t.z], focalMm: 44 },
    ];
  },

  // Push to an extreme close-up on the head, lens doing most of the work.
  FACE_PUSH_TO_EXTREME: (ctx) => {
    const { t, headY } = anchors(ctx);
    return [
      { p: 0, pos: [t.x + 0.5, headY, t.z + 4.6], look: [t.x, headY, t.z], focalMm: 52, easing: 'easeOut' },
      { p: 0.5, pos: [t.x + 0.28, headY, t.z + 2.7], look: [t.x, headY, t.z], focalMm: 70 },
      { p: 1, pos: [t.x + 0.14, headY, t.z + 1.5], look: [t.x, headY, t.z], focalMm: 86 },
    ];
  },
};

const warnedUnknown = new Set<string>();

/** Test seam: clears the once-per-name unknown-preset latch. */
export function resetInkCameraPresetWarnings(): void {
  warnedUnknown.clear();
}

/**
 * Compiles a named travelling move into standard `CameraStop[]`.
 *
 * Returns `[]` for an unknown name (warned once, never thrown) so callers can
 * treat "no stops" as "use the legacy pose". The emitted list is always
 * schema-valid: strictly increasing `atPct`, world/focal/roll bounds clamped.
 */
export function compileInkCameraPreset(preset: CameraMovePreset | string, ctx: InkCameraContext = {}): CameraStop[] {
  const build = Object.prototype.hasOwnProperty.call(SEED_BUILDERS, preset)
    ? SEED_BUILDERS[preset as CameraMovePreset]
    : undefined;
  if (!build) {
    if (!warnedUnknown.has(preset)) {
      warnedUnknown.add(preset);
      console.warn(
        `[m2m] Unknown camera.movePreset "${String(preset)}" — keeping the beat's default rig pose instead.`,
      );
    }
    return [];
  }
  const safeCtx: InkCameraContext = {
    ...ctx,
    target: ctx.target
      ? { x: clampWorld(ctx.target.x), y: clampWorld(ctx.target.y), z: clampWorld(ctx.target.z) }
      : undefined,
  };
  const stops = finalize(build(safeCtx), safeCtx);
  // Defensive: never hand a non-monotonic list to the sampler.
  return cameraStopListIssue(stops) ? stops.filter((_, i) => i === 0 || stops[i].atPct > stops[i - 1].atPct) : stops;
}

export interface LandingError {
  /** World-units distance between the sampled landing pose and the last stop. */
  posError: number;
  /** World-units look-at distance (0 when the list carries no authored lookAt). */
  lookError: number;
  /** Absolute focal-length error in mm. */
  lensError: number;
  /** Absolute roll error in degrees. */
  rollErrorDeg: number;
  /** True when every error is inside its tolerance (or there is nothing to check). */
  ok: boolean;
}

export interface LandingErrorInput {
  stops: readonly CameraStop[];
  /** Progress to sample. Defaults to 1 (the beat landing). */
  progress?: number;
  /** Beat camera scalars used to fill missing stop fields (mirrors the renderer). */
  defaults?: { focalMm: number; rollDeg: number; aperture: number; dof: number; focusDistance: number };
  tolPos?: number;
  tolLook?: number;
  tolLens?: number;
  tolRollDeg?: number;
}

const DEFAULT_STOP_DEFAULTS = { focalMm: 35, rollDeg: 0, aperture: 8, dof: 0.2, focusDistance: 0.5 };

/**
 * Measures how far `sampleCameraStops` lands from the authored final stop at
 * `progress` (default 1). Used by `scripts/render.mjs` as an opt-in QA metric:
 * a stop list that does not land on its authored pose means the spline
 * re-parameterization regressed. Fewer than two stops means there is no
 * stop-list landing to check, which reports `ok: true` with zero errors.
 */
export function evaluateBeatLandingError(input: LandingErrorInput): LandingError {
  const { stops } = input;
  const clean: LandingError = { posError: 0, lookError: 0, lensError: 0, rollErrorDeg: 0, ok: true };
  if (stops.length < 2) return clean;

  const defaults = input.defaults ?? DEFAULT_STOP_DEFAULTS;
  const resolved = withStopDefaults(stops.map((s) => ({ ...s })) as ResolvedCameraStop[], defaults);
  const pose = sampleCameraStops(resolved, clamp01(input.progress ?? 1), 'perSegment');
  if (!pose) return clean;

  const last = resolved[resolved.length - 1];
  const lastPos: [number, number, number] = [last.position.x, last.position.y, last.position.z];
  const dist = (a: readonly number[], b: readonly [number, number, number]): number =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  const posError = dist(pose.position, lastPos);
  const lookError = pose.lookAt && last.lookAt
    ? dist(pose.lookAt, [last.lookAt.x, last.lookAt.y, last.lookAt.z])
    : 0;
  const lensError = Math.abs(pose.focalMm - (last.focalLengthMm ?? defaults.focalMm));
  const rollErrorDeg = Math.abs(pose.rollDeg - (last.rollDeg ?? defaults.rollDeg));

  const tolPos = input.tolPos ?? 0.01;
  const tolLook = input.tolLook ?? 0.01;
  const tolLens = input.tolLens ?? 0.1;
  const tolRoll = input.tolRollDeg ?? 0.1;
  const finite = [posError, lookError, lensError, rollErrorDeg].every((v) => Number.isFinite(v));
  const ok = finite && posError <= tolPos && lookError <= tolLook && lensError <= tolLens && rollErrorDeg <= tolRoll;
  return { posError, lookError, lensError, rollErrorDeg, ok };
}
