import type { BeatNode, MotionDoc } from '../types/motionDoc';
import { applyMotionEasing } from './motionEvaluator';
import { evaluateLayerEasingCurve } from './physics';
import { hashSeed } from '../ai/designDealers';

/**
 * Camera 2.0 evaluator: deterministic within-beat camera moves in the
 * professional model (focal length -> perspective, aperture/focus -> blur,
 * eased moves). Pure function of (beat, local time) so Stage, thumbnails,
 * showcase and export frame renders agree exactly.
 */

export interface CameraMoveFrame {
  scaleMul: number;
  txPct: number;
  tyPct: number;
  rotYAddDeg: number;
  focalMul: number;
  /** Wave 3C (W3-G6): authored `camera2dPath.rotXDeg` (2.5D tilt). */
  rotXAddDeg?: number;
  /** Wave 3C (W3-G6): authored `camera2dPath.rotZDeg` (Dutch roll). */
  rotZAddDeg?: number;
  /** Wave 3C (W3-G6): authored `camera2dPath.followTarget` pan in stage %. */
  followXpct?: number;
  followYpct?: number;
  /** v0.16.0: rack-focus plane interpolated along camera2dPath stops
   *  (per-stop focusZ, falling back to the beat parallax/dof focusZ). */
  focusZ25d?: number;
  /** v0.16.04 (W4): rack-focus plane resolved against the dof2d fallback —
   *  stops interpolate focusZ, falling back to static `dof2d.focusZ` only
   *  when no stop specifies focusZ (the parallax track above falls back to
   *  `camera2dParallax.focusZ` first; the two tracks must not be conflated
   *  when the authored statics differ). */
  dofFocusZ25d?: number;
}

/** CSS perspective (px) for a 36mm-full-frame-equivalent focal length. */
export function focalToPerspectivePx(focalMm: number, stageWidthPx: number): number {
  const fovRad = 2 * Math.atan(18 / Math.max(16, focalMm));
  return Math.round((stageWidthPx / 2) / Math.tan(fovRad / 2));
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Linear-lerp two optional stop scalars; both absent stays absent. */
function lerpOpt(a: number | undefined, b: number | undefined, t: number): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  return (a ?? 0) + ((b ?? 0) - (a ?? 0)) * t;
}

/**
 * Wave 3C (W3-G6): `camera2dPath.followTarget` — pan the stage so the named
 * layer stays centred (its authored x/y in stage percent, offset by half a
 * stage so "centre" reads naturally). Absent ref -> identity (0, 0).
 */
export function followTargetPct(
  beat: BeatNode,
  follow: string | undefined,
  _localSec: number
): { x: number; y: number } {
  if (!follow) return { x: 0, y: 0 };
  const layer = beat.layers.find((l) => l.id === follow);
  if (!layer) return { x: 0, y: 0 };
  return { x: 50 - layer.x, y: 50 - layer.y };
}

export function evaluateCameraMove(beat: BeatNode, localSec: number): CameraMoveFrame {
  const camera = beat.camera;
  const frame: CameraMoveFrame = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };
  if (!camera) return frame;
  // v0.16.0: per-stop focusZ with beat-level fallback (20 = both schemas'
  // authored default). Only surfaces when some stop or setting defines it,
  // so legacy frames stay field-identical.
  const stopFocusZ = (stop: { focusZ?: number }): number | undefined =>
    stop.focusZ ?? camera.camera2dParallax?.focusZ ?? camera.dof2d?.focusZ;
  const stopDofFocusZ = (stop: { focusZ?: number }): number | undefined =>
    stop.focusZ ?? camera.dof2d?.focusZ ?? camera.camera2dParallax?.focusZ;
  const anyFocusZ = camera.camera2dParallax !== undefined || camera.dof2d !== undefined
    || (camera.camera2dPath?.some((stop) => stop.focusZ !== undefined) ?? false);

  const duration = Math.max(0.1, beat.durationSec);
  const raw = clamp01(localSec / duration);

  // Multi-stop 2D/2.5D pan-zoom focus path takes precedence over single-move presets when present.
  if (camera.camera2dPath && camera.camera2dPath.length >= 2) {
    const stops = [...camera.camera2dPath].sort((a, b) => a.atPct - b.atPct);
    if (raw <= stops[0].atPct) {
      const s = stops[0];
      return {
        scaleMul: s.zoom,
        txPct: s.panXPct,
        tyPct: s.panYPct,
        rotYAddDeg: s.rotYDeg ?? 0,
        focalMul: 1,
        rotXAddDeg: s.rotXDeg,
        rotZAddDeg: s.rotZDeg,
        followXpct: followTargetPct(beat, s.followTarget, 0).x,
        followYpct: followTargetPct(beat, s.followTarget, 0).y,
        focusZ25d: anyFocusZ ? stopFocusZ(s) : undefined,
        dofFocusZ25d: anyFocusZ ? stopDofFocusZ(s) : undefined,
      };
    }
    const last = stops[stops.length - 1];
    if (raw >= last.atPct) {
      return {
        scaleMul: last.zoom,
        txPct: last.panXPct,
        tyPct: last.panYPct,
        rotYAddDeg: last.rotYDeg ?? 0,
        focalMul: 1,
        rotXAddDeg: last.rotXDeg,
        rotZAddDeg: last.rotZDeg,
        followXpct: followTargetPct(beat, last.followTarget, duration).x,
        followYpct: followTargetPct(beat, last.followTarget, duration).y,
        focusZ25d: anyFocusZ ? stopFocusZ(last) : undefined,
        dofFocusZ25d: anyFocusZ ? stopDofFocusZ(last) : undefined,
      };
    }
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (raw >= a.atPct && raw <= b.atPct) {
        const span = Math.max(0.0001, b.atPct - a.atPct);
        const segRaw = clamp01((raw - a.atPct) / span);
        const segEase = b.easing === 'auto' ? 'easeInOut' : b.easing;
        // Phase 2a: per-stop bezier/spring win over the named curve.
        const t = b.spring || b.bezier
          ? evaluateLayerEasingCurve(segEase as never, segRaw * span * duration, span * duration, false, b.bezier, b.spring)
          : applyMotionEasing(segEase as never, segRaw, span * duration);
        // Wave 3C (W3-G6): tilt/roll + auto-follow pan ride the same eased
        // segment so the whole path stays continuous across stops.
        const follow = followTargetPct(beat, b.followTarget, localSec);
        return {
          scaleMul: a.zoom + (b.zoom - a.zoom) * t,
          txPct: a.panXPct + (b.panXPct - a.panXPct) * t,
          tyPct: a.panYPct + (b.panYPct - a.panYPct) * t,
          rotYAddDeg: (a.rotYDeg ?? 0) + ((b.rotYDeg ?? 0) - (a.rotYDeg ?? 0)) * t,
          focalMul: 1,
          rotXAddDeg: lerpOpt(a.rotXDeg, b.rotXDeg, t),
          rotZAddDeg: lerpOpt(a.rotZDeg, b.rotZDeg, t),
          followXpct: follow.x,
          followYpct: follow.y,
          focusZ25d: anyFocusZ ? lerpOpt(stopFocusZ(a), stopFocusZ(b), t) : undefined,
          dofFocusZ25d: anyFocusZ ? lerpOpt(stopDofFocusZ(a), stopDofFocusZ(b), t) : undefined,
        };
      }
    }
  }

  if (camera.move === 'static') return frame;
  const easing = camera.moveEasing === 'auto' ? 'easeInOut' : camera.moveEasing;
  const u = applyMotionEasing(easing as never, raw, duration);
  const a = camera.moveAmount;
  switch (camera.move) {
    case 'pushIn': frame.scaleMul = 1 + 0.28 * a * u; break;
    case 'pullOut': frame.scaleMul = 1 + 0.28 * a * (1 - u); break;
    case 'panRight': frame.scaleMul = 1.08; frame.txPct = 4.2 * a * (1 - 2 * u); break;
    case 'panLeft': frame.scaleMul = 1.08; frame.txPct = -4.2 * a * (1 - 2 * u); break;
    case 'tiltUp': frame.scaleMul = 1.08; frame.tyPct = 3.6 * a * (1 - 2 * u); break;
    case 'tiltDown': frame.scaleMul = 1.08; frame.tyPct = -3.6 * a * (1 - 2 * u); break;
    // Orbit on a flat 2D stage cannot be rotateY alone: at ±8° the frame
    // changes by under 1%, which reads as "the camera does nothing" (owner
    // export (13): orbitLeft 0.85 over 25s, invisible). A real arc also
    // travels sideways and breathes in slightly — the translation is what
    // the eye reads as the camera moving around the subject, and it is the
    // part the 2D export canvas (which cannot rotateY) can carry too.
    case 'orbitLeft': frame.scaleMul = 1.06; frame.rotYAddDeg = -16 * a * (u - 0.5); frame.txPct = 3.6 * a * (1 - 2 * u); break;
    case 'orbitRight': frame.scaleMul = 1.06; frame.rotYAddDeg = 16 * a * (u - 0.5); frame.txPct = -3.6 * a * (1 - 2 * u); break;
    case 'dollyZoom': frame.scaleMul = 1 + 0.22 * a * u; frame.focalMul = 1 + 0.7 * a * u; break;
    case 'handheld': {
      const seed = hashSeed(beat.id) % 628;
      const t = Math.max(0, localSec);
      frame.txPct = a * 0.55 * (Math.sin(t * 1.9 + seed) + 0.6 * Math.sin(t * 3.7 + seed * 2));
      frame.tyPct = a * 0.45 * (Math.cos(t * 1.6 + seed) + 0.6 * Math.sin(t * 2.9 + seed));
      frame.rotYAddDeg = a * 0.5 * Math.sin(t * 1.3 + seed * 3);
      break;
    }
    default: break;
  }
  return frame;
}

/**
 * v0.14.9 (Fix 6): optional macro context for a real Circle-of-Confusion.
 * Without it `cameraFocusBlur` keeps its legacy planar estimate (so every
 * existing caller and gate is unchanged).
 */
export interface FocusBlurContext {
  /** Authored macro near clip (m). */
  nearPlane?: number;
  /** Authored macro far clip (m). */
  farPlane?: number;
  /** Resolved world-space camera -> focus-target distance (m). */
  focusWorldDistance?: number;
  /** Render-target height in px; the CoC is projected onto it. */
  viewportHeightPx?: number;
}

/** Full-frame sensor height — CoC is expressed relative to it. */
export const COC_SENSOR_HEIGHT_MM = 24;
/** CoC cap as a fraction of the frame height (keeps macro bokeh usable). */
export const COC_CAP_FRACTION = 0.1;

/**
 * Thin-lens circle of confusion for the macro frustum, in pixels at
 * `viewportHeightPx`. Returns null when the context is incomplete so callers
 * fall back to the legacy planar estimate.
 */
export function macroCircleOfConfusionPx(
  camera: NonNullable<BeatNode['camera']>,
  ctx: FocusBlurContext
): { backgroundBlurPx: number; foregroundBlurPx: number } | null {
  const { nearPlane, farPlane, viewportHeightPx } = ctx;
  if (
    nearPlane === undefined ||
    farPlane === undefined ||
    !Number.isFinite(nearPlane) ||
    !Number.isFinite(farPlane) ||
    !(farPlane > nearPlane) ||
    !viewportHeightPx ||
    !(viewportHeightPx > 0) ||
    !camera.dof
  ) {
    return null;
  }
  const focalMm = Math.max(16, camera.focalLengthMm ?? 35);
  const aperture = Math.max(1.2, camera.aperture ?? 8);
  // The resolved focus distance: explicit world target wins, otherwise the
  // authored normalised focusDistance is mapped across the macro depth range.
  const focusMm =
    (ctx.focusWorldDistance !== undefined && Number.isFinite(ctx.focusWorldDistance)
      ? ctx.focusWorldDistance
      : nearPlane + (farPlane - nearPlane) * Math.min(1, Math.max(0, camera.focusDistance))) * 1000;
  // Focus must sit beyond the focal length or the thin-lens term diverges.
  const focus = Math.max(focusMm, focalMm * 2);
  const apertureMm = focalMm / aperture;
  const capPx = viewportHeightPx * COC_CAP_FRACTION;
  const toPx = (dMm: number) => {
    const cocMm =
      (apertureMm * focalMm * Math.abs(dMm - focus)) /
      Math.max(1e-6, dMm * Math.max(1e-6, focus - focalMm));
    return Math.min(capPx, (cocMm / COC_SENSOR_HEIGHT_MM) * viewportHeightPx);
  };
  const gain = Math.min(1, Math.max(0, camera.dof));
  const round1 = (v: number) => Math.round(v * 10) / 10;
  return {
    // Behind the focal plane: the deep plate (carbon) goes first.
    backgroundBlurPx: round1(toPx(farPlane * 1000) * gain),
    // In front of it: near screws stay readable longer, then soften.
    foregroundBlurPx: round1(toPx(nearPlane * 1000) * gain),
  };
}

/**
 * v0.14.11 (Fix D): blur for the screen-aligned 2D typography plane.
 *
 * The plane sits AT the lens, so under a macro frustum the thin-lens
 * foreground term is meaningless for it: Beat 1 of the Wave 2 showcase
 * authors `nearPlane: 0.01` / `farPlane: 80`, which resolves to
 * `0.02 × viewportHeight` — ~38 px at 1920 — and washed "13-Line Gear
 * Train" and its kicker across all three Storyboard frames (v0.14.08 was
 * razor sharp because the legacy planar estimate returned 0.19 px).
 *
 * A macro beat therefore only defocuses this plane when the author
 * explicitly racks focus onto a named layer (`focusAnchorA` + `focusAnchorB`).
 * Per-layer `blurPx` is authored and always honoured — it is not gated here.
 */
export function plane2dForegroundBlurPx(
  beat: Pick<BeatNode, 'camera'>,
  focus: { foregroundBlurPx: number }
): number {
  const camera = beat.camera;
  if (!camera) return 0;
  const macroFrustum = camera.nearPlane !== undefined && camera.farPlane !== undefined;
  const rackFocus = Boolean(camera.focusAnchorA && camera.focusAnchorB);
  if (macroFrustum && !rackFocus) return 0;
  return focus.foregroundBlurPx;
}

/** Depth-of-field blur (px) for background/foreground planes from aperture + dof. */
export function cameraFocusBlur(
  beat: BeatNode,
  ctx?: FocusBlurContext
): { backgroundBlurPx: number; foregroundBlurPx: number } {
  const camera = beat.camera;
  if (!camera) return { backgroundBlurPx: 0, foregroundBlurPx: 0 };
  const coc = ctx ? macroCircleOfConfusionPx(camera, ctx) : null;
  if (coc) return coc;
  const apertureGain = Math.min(2.3, Math.max(0.2, 2.8 / Math.max(1.2, camera.aperture)));
  const base = camera.dof * 9 * apertureGain;
  return { backgroundBlurPx: Math.round(base * (1 - camera.focusDistance * 0.5) * 10) / 10, foregroundBlurPx: Math.round(base * camera.focusDistance * 0.6 * 10) / 10 };
}

/**
 * Camera 2.1 rack focus (Phase 9): when both focus anchors are set, the
 * effective focusDistance travels from anchor A's depth to anchor B's depth
 * across focusRackSec (default: the full beat). Layer z (-240..240) maps to
 * focus space (0 near .. 1 far). Per-layer blur remains plane-approximated;
 * this moves the focal plane honestly, it does not fake per-object DOF.
 */
export function evaluateFocusDistance(beat: BeatNode, localSec: number): number {
  const camera = beat.camera;
  if (!camera) return 0.5;
  const a = camera.focusAnchorA ? beat.layers.find((l) => l.id === camera.focusAnchorA) : undefined;
  const b = camera.focusAnchorB ? beat.layers.find((l) => l.id === camera.focusAnchorB) : undefined;
  if (!a || !b) return camera.focusDistance;
  const toFocus = (z: number) => Math.min(1, Math.max(0, (z + 240) / 480));
  const rackSec = Math.max(0.1, camera.focusRackSec ?? beat.durationSec);
  const u = applyMotionEasing('easeInOut', clamp01(localSec / rackSec), rackSec);
  return Math.round((toFocus(a.z) + (toFocus(b.z) - toFocus(a.z)) * u) * 1000) / 1000;
}

/** Vertical field of view (deg) for a 24mm-tall full-frame sensor. */
export function focalVerticalFovDeg(focalMm: number): number {
  return (2 * Math.atan(12 / Math.max(16, focalMm)) * 180) / Math.PI;
}

/**
 * Milestone B (Phase 5 item 4): cursor follow-zoom. Returns an additive
 * camera frame that eases toward each zoom-enabled click point with a
 * bounded sin^2 bump (off by default, subtle, deterministic). Zoom switches
 * resolve per-waypoint `zoom` -> choreography `autoZoom` -> beat
 * `cursorFollowZoom.enabled`. Shared by Stage preview and MP4 export.
 */
export const CURSOR_ZOOM_WINDOW_SEC = 0.9;
const CURSOR_ZOOM_PAN_GAIN = 0.05;
const CURSOR_ZOOM_SCALE_CAP = 0.35;

export function evaluateCursorFollowZoom(beat: BeatNode, localSec: number): CameraMoveFrame {
  const frame: CameraMoveFrame = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };
  const camera = beat.camera;
  if (!camera) return frame;
  const amount = Math.min(0.6, Math.max(0, camera.cursorFollowZoom?.amount ?? 0.18));
  if (amount <= 0) return frame;
  const t = Math.max(0, localSec);
  let scaleAdd = 0;
  let tx = 0;
  let ty = 0;
  for (const layer of beat.layers) {
    const choreo = layer.cursorChoreography;
    if (layer.kind !== 'cursor' || !choreo || choreo.waypoints.length === 0) continue;
    for (const wp of choreo.waypoints) {
      if (!wp.click) continue;
      const zoomOn = wp.zoom ?? choreo.autoZoom ?? camera.cursorFollowZoom?.enabled ?? false;
      if (!zoomOn) continue;
      const u = (t - wp.tSec) / CURSOR_ZOOM_WINDOW_SEC;
      if (u < 0 || u > 1) continue;
      const bump = Math.sin(Math.PI * u) ** 2;
      scaleAdd += amount * bump;
      tx += (50 - wp.xPct) * CURSOR_ZOOM_PAN_GAIN * bump;
      ty += (50 - wp.yPct) * CURSOR_ZOOM_PAN_GAIN * bump;
    }
  }
  frame.scaleMul = 1 + Math.min(CURSOR_ZOOM_SCALE_CAP, scaleAdd);
  frame.txPct = Math.max(-4, Math.min(4, tx));
  frame.tyPct = Math.max(-4, Math.min(4, ty));
  return frame;
}

/** Layer a follow-zoom frame over a base camera move frame (Stage + export). */
export function combineCameraFrames(base: CameraMoveFrame, overlay: CameraMoveFrame): CameraMoveFrame {
  const rotXAddDeg = addOpt(base.rotXAddDeg, overlay.rotXAddDeg);
  const rotZAddDeg = addOpt(base.rotZAddDeg, overlay.rotZAddDeg);
  const followXpct = addOpt(base.followXpct, overlay.followXpct);
  const followYpct = addOpt(base.followYpct, overlay.followYpct);
  // v0.16.04 (W4 root cause): the rack-focus tracks must survive frame
  // composition — Stage/export always wrap evaluateCameraMove in
  // combineCameraFrames (cursor-follow + continuous-spline overlays), and
  // dropping focusZ25d pinned dof2d to its static focusZ on those surfaces.
  // Overlay wins when it authors a track; otherwise the base track carries.
  const focusZ25d = overlay.focusZ25d ?? base.focusZ25d;
  const dofFocusZ25d = overlay.dofFocusZ25d ?? base.dofFocusZ25d;
  return {
    scaleMul: base.scaleMul * overlay.scaleMul,
    txPct: base.txPct + overlay.txPct,
    tyPct: base.tyPct + overlay.tyPct,
    rotYAddDeg: base.rotYAddDeg + overlay.rotYAddDeg,
    focalMul: base.focalMul * overlay.focalMul,
    ...(rotXAddDeg !== undefined ? { rotXAddDeg } : {}),
    ...(rotZAddDeg !== undefined ? { rotZAddDeg } : {}),
    ...(followXpct !== undefined ? { followXpct } : {}),
    ...(followYpct !== undefined ? { followYpct } : {}),
    ...(focusZ25d !== undefined ? { focusZ25d } : {}),
    ...(dofFocusZ25d !== undefined ? { dofFocusZ25d } : {}),
  };
}

/** Sum two optional additive camera components (absent + absent = absent). */
function addOpt(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  return (a ?? 0) + (b ?? 0);
}

/** True when a camera move frame contributes no pan/zoom/rot (exact authored identity). */
export function isIdentityCameraMoveFrame(frame: CameraMoveFrame): boolean {
  return (
    frame.scaleMul === 1 &&
    Math.abs(frame.txPct) <= 1e-4 &&
    Math.abs(frame.tyPct) <= 1e-4 &&
    Math.abs(frame.rotYAddDeg) <= 1e-4 &&
    frame.focalMul === 1 &&
    Math.abs(frame.rotXAddDeg ?? 0) <= 1e-4 &&
    Math.abs(frame.rotZAddDeg ?? 0) <= 1e-4 &&
    Math.abs(frame.followXpct ?? 0) <= 1e-4 &&
    Math.abs(frame.followYpct ?? 0) <= 1e-4 &&
    frame.focusZ25d === undefined &&
    frame.dofFocusZ25d === undefined
  );
}

/**
 * Shared 2D camera-plane gate: the Stage DOM layer plane and the Canvas
 * (Storyboard/MP4) export transform must agree, so both surfaces call this.
 *
 * v0.12.12 Part 1.2 — opens whenever a non-identity camera pathway is authored,
 * even on pure-2D beats inside `hybridCinema` documents:
 *  - `camera.camera2dPath` with >= 2 stops where at least one stop moves
 *    (path overrides `move`, matching camera3dPath precedence in 3D);
 *  - `camera.move !== 'static'` presets (pushIn/pullOut/... moveAmount > 0);
 *  - `camera.cursorFollowZoom.enabled` or an active cursor waypoint zoom
 *    (the active zoom also lands in `camMoveFrame` via evaluateCursorFollowZoom);
 *  - non-identity static lens framing (`zoom !== 1`, pitchX/yawY/rollZ).
 */
export function cameraWantsPlane2d(input: {
  renderMode: MotionDoc['renderMode'];
  camera: BeatNode['camera'];
  camPitch: number;
  camYaw: number;
  camRoll: number;
  camZoom: number;
  camMoveFrame: CameraMoveFrame;
}): boolean {
  const path = input.camera.camera2dPath;
  const pathAuthored =
    Array.isArray(path) &&
    path.length >= 2 &&
    path.some(
      (stop) =>
        stop.zoom !== 1 ||
        (stop.panXPct ?? 0) !== 0 ||
        (stop.panYPct ?? 0) !== 0 ||
        (stop.rotYDeg ?? 0) !== 0 ||
        (stop.rotXDeg ?? 0) !== 0 ||
        (stop.rotZDeg ?? 0) !== 0 ||
        Boolean(stop.followTarget)
    );
  const cursorFollowZoomArmed = Boolean(input.camera.cursorFollowZoom?.enabled);
  return (
    input.renderMode === '2.5dSpatial' ||
    input.camera.move !== 'static' ||
    Math.abs(input.camera.focalLengthMm - 35) > 0.5 ||
    Math.abs(input.camPitch) > 0.5 ||
    Math.abs(input.camYaw) > 0.5 ||
    Math.abs(input.camRoll) > 0.2 ||
    Math.abs(input.camZoom - 1) > 0.005 ||
    pathAuthored ||
    cursorFollowZoomArmed ||
    !isIdentityCameraMoveFrame(input.camMoveFrame)
  );
}

/* ==========================================================================
   Milestone B (Phase 5 item 5): OneTake C1 continuous camera splines.
   Pure, deterministic math shared by StageViewport preview and MP4 export:
   - `sampleCameraSpline` is a centripetal-style Catmull-Rom spline through
     camera path points. It is C1-continuous by construction and passes exactly
     through every control point, so beat-boundary waypoints shared between
     adjacent paths join without velocity kinks.
   - `damp` / `damp3` are frame-rate-independent exponential smoothing helpers
     (lambda + dt form, no per-frame magic factors): splitting a timestep into
     two halves yields exactly the same result as one whole step.
   No Date.now / Math.random anywhere on these paths.
   ========================================================================== */

export interface CameraSplinePoint {
  x: number;
  y: number;
  z: number;
}

export type CameraSplinePose = {
  position: CameraSplinePoint;
  lookAt: CameraSplinePoint;
  focalMm: number;
};

function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Sample a Catmull-Rom spline through `points` at normalized `progress`.
 * Endpoints are clamped (duplicate-end convention). Exactly hits every control
 * point at its knot (k / (n - 1)); holds ends outside [0, 1].
 */
export function sampleCameraSpline(
  points: ReadonlyArray<{ x: number; y: number; z: number }>,
  progress: number
): CameraSplinePoint {
  const n = points.length;
  if (n === 0) return { x: 0, y: 0, z: 6 };
  if (n === 1) return { x: points[0].x, y: points[0].y, z: points[0].z };
  const t = clamp01(progress);
  const segs = n - 1;
  const scaled = t * segs;
  const i = Math.min(segs - 1, Math.floor(scaled));
  const u = scaled - i;
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(n - 1, i + 2)];
  return {
    x: catmullRom1D(p0.x, p1.x, p2.x, p3.x, u),
    y: catmullRom1D(p0.y, p1.y, p2.y, p3.y, u),
    z: catmullRom1D(p0.z, p1.z, p2.z, p3.z, u),
  };
}

/** Piecewise-linear sample of a scalar track (focal ramps) at 0..1 progress. */
export function sampleScalarTrack(values: ReadonlyArray<number>, progress: number): number {
  const n = values.length;
  if (n === 0) return 0;
  if (n === 1) return values[0];
  const t = clamp01(progress);
  const scaled = t * (n - 1);
  const i = Math.min(n - 2, Math.floor(scaled));
  const u = scaled - i;
  return values[i] + (values[i + 1] - values[i]) * u;
}

/**
 * Frame-rate-independent exponential smoothing: move `current` toward `target`
 * with rate `smoothing` (1/sec) over `dtSec` seconds. Pure and deterministic.
 */
export function damp(current: number, target: number, smoothing: number, dtSec: number): number {
  const lambda = Math.max(0, smoothing);
  const dt = Math.max(0, dtSec);
  if (!(lambda > 0) || !(dt > 0)) return current;
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

/** Vector form of `damp` for xyz triples (positions, lookAt targets). */
export function damp3(
  current: readonly [number, number, number],
  target: readonly [number, number, number],
  smoothing: number,
  dtSec: number
): [number, number, number] {
  return [
    damp(current[0], target[0], smoothing, dtSec),
    damp(current[1], target[1], smoothing, dtSec),
    damp(current[2], target[2], smoothing, dtSec),
  ];
}

export interface CameraDampState {
  position: [number, number, number];
  lookAt: [number, number, number];
  focalMm: number;
}

/** Initial damped-follow state snapped to a pose (no initial kick). */
export function createCameraDampState(pose: CameraSplinePose): CameraDampState {
  return {
    position: [pose.position.x, pose.position.y, pose.position.z],
    lookAt: [pose.lookAt.x, pose.lookAt.y, pose.lookAt.z],
    focalMm: pose.focalMm,
  };
}

/**
 * Advance a damped camera-follow state toward `target`. Deterministic for a
 * given (state, target, smoothing, dt) sequence; zero allocation surprises for
 * per-frame Stage use. Returns a new state object.
 */
export function updateCameraDampState(
  state: CameraDampState,
  target: CameraSplinePose,
  smoothing: number,
  dtSec: number
): CameraDampState {
  return {
    position: damp3(state.position, [target.position.x, target.position.y, target.position.z], smoothing, dtSec),
    lookAt: damp3(state.lookAt, [target.lookAt.x, target.lookAt.y, target.lookAt.z], smoothing, dtSec),
    focalMm: damp(state.focalMm, target.focalMm, smoothing, dtSec),
  };
}

/**
 * Per-beat spline pose (position + lookAt + focal over the beat). Returns null
 * when the beat carries no spline path, so legacy docs take the untouched
 * orbit/move path.
 */
export function evaluateCameraSplinePose(beat: BeatNode, localSec: number): CameraSplinePose | null {
  const points = beat.camera.splinePoints;
  if (!points || points.length < 2) return null;
  const duration = Math.max(0.1, beat.durationSec);
  const u = clamp01(localSec / duration);
  const lookTrack = beat.camera.splineLookAt;
  const focalTrack = beat.camera.splineFocalMm;
  return {
    position: sampleCameraSpline(points, u),
    lookAt:
      lookTrack && lookTrack.length >= 2
        ? sampleCameraSpline(lookTrack, u)
        : { ...(beat.camera.lookAt ?? { x: 0, y: 0, z: 0 }) },
    focalMm:
      focalTrack && focalTrack.length >= 2
        ? sampleScalarTrack(focalTrack, u)
        : beat.camera.focalLengthMm,
  };
}

const SPLINE_PAN_GAIN = 1.1;
const SPLINE_LOOK_GAIN = 0.5;
const SPLINE_DOLLY_GAIN = 0.05;
const SPLINE_PAN_CLAMP = 6;

function splineFrameFromPose(pose: CameraSplinePose, start: CameraSplinePose): CameraMoveFrame {
  const txPct = Math.max(
    -SPLINE_PAN_CLAMP,
    Math.min(
      SPLINE_PAN_CLAMP,
      (start.position.x - pose.position.x) * SPLINE_PAN_GAIN +
        (start.lookAt.x - pose.lookAt.x) * SPLINE_LOOK_GAIN
    )
  );
  const tyPct = Math.max(
    -SPLINE_PAN_CLAMP,
    Math.min(
      SPLINE_PAN_CLAMP,
      (pose.position.y - start.position.y) * SPLINE_PAN_GAIN +
        (pose.lookAt.y - start.lookAt.y) * SPLINE_LOOK_GAIN
    )
  );
  return {
    scaleMul: Math.max(0.92, Math.min(1.2, 1 + (start.position.z - pose.position.z) * SPLINE_DOLLY_GAIN)),
    txPct: Math.round(txPct * 1000) / 1000,
    tyPct: Math.round(tyPct * 1000) / 1000,
    rotYAddDeg: 0,
    focalMul: Math.max(0.85, Math.min(1.3, pose.focalMm / Math.max(16, start.focalMm))),
  };
}

function poseFromPath(
  points: ReadonlyArray<{ x: number; y: number; z: number }>,
  lookAt: ReadonlyArray<{ x: number; y: number; z: number }> | undefined,
  focalMm: ReadonlyArray<number> | undefined,
  fallbackFocalMm: number,
  progress: number
): CameraSplinePose {
  return {
    position: sampleCameraSpline(points, progress),
    lookAt:
      lookAt && lookAt.length >= 2
        ? sampleCameraSpline(lookAt, progress)
        : { x: 0, y: 0, z: 0 },
    focalMm:
      focalMm && focalMm.length >= 2 ? sampleScalarTrack(focalMm, progress) : fallbackFocalMm,
  };
}

/**
 * OneTake continuous-camera overlay frame for the 2D/2.5D plane. The doc-level
 * `camera3dPath` (film time) takes priority over the per-beat spline, mirroring
 * the 3D rig. Returns the identity frame when no spline path is authored, so
 * legacy docs render bit-identically. Bounded and subtle; combined with
 * `combineCameraFrames` exactly like the B2 cursor follow-zoom frame.
 */
export function evaluateContinuousCameraFrame(
  doc: { beats: BeatNode[]; camera3dPath?: { points?: Array<{ x: number; y: number; z: number }>; lookAt?: Array<{ x: number; y: number; z: number }>; focalMm?: number[] } },
  beat: BeatNode,
  localSec: number,
  filmTimeSec: number
): CameraMoveFrame {
  const identity: CameraMoveFrame = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };
  const film = doc.camera3dPath;
  if (film?.points && film.points.length >= 2) {
    const total = doc.beats.reduce((sum, b) => sum + Math.max(0.1, b.durationSec), 0);
    const u = total > 0 ? clamp01(filmTimeSec / total) : 0;
    const fallbackFocal = beat.camera.focalLengthMm;
    const pose = poseFromPath(film.points, film.lookAt, film.focalMm, fallbackFocal, u);
    const start = poseFromPath(film.points, film.lookAt, film.focalMm, fallbackFocal, 0);
    return splineFrameFromPose(pose, start);
  }
  const pose = evaluateCameraSplinePose(beat, localSec);
  if (!pose) return identity;
  const start = evaluateCameraSplinePose(beat, 0) ?? pose;
  return splineFrameFromPose(pose, start);
}
