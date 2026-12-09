import type { BeatNode } from '../types/motionDoc';
import { applyMotionEasing } from './motionEvaluator';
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
}

/** CSS perspective (px) for a 36mm-full-frame-equivalent focal length. */
export function focalToPerspectivePx(focalMm: number, stageWidthPx: number): number {
  const fovRad = 2 * Math.atan(18 / Math.max(16, focalMm));
  return Math.round((stageWidthPx / 2) / Math.tan(fovRad / 2));
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function evaluateCameraMove(beat: BeatNode, localSec: number): CameraMoveFrame {
  const camera = beat.camera;
  const frame: CameraMoveFrame = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };
  if (!camera) return frame;

  const duration = Math.max(0.1, beat.durationSec);
  const raw = clamp01(localSec / duration);

  // Multi-stop 2D/2.5D pan-zoom focus path takes precedence over single-move presets when present.
  if (camera.camera2dPath && camera.camera2dPath.length >= 2) {
    const stops = [...camera.camera2dPath].sort((a, b) => a.atPct - b.atPct);
    if (raw <= stops[0].atPct) {
      const s = stops[0];
      return { scaleMul: s.zoom, txPct: s.panXPct, tyPct: s.panYPct, rotYAddDeg: s.rotYDeg ?? 0, focalMul: 1 };
    }
    const last = stops[stops.length - 1];
    if (raw >= last.atPct) {
      return { scaleMul: last.zoom, txPct: last.panXPct, tyPct: last.panYPct, rotYAddDeg: last.rotYDeg ?? 0, focalMul: 1 };
    }
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (raw >= a.atPct && raw <= b.atPct) {
        const span = Math.max(0.0001, b.atPct - a.atPct);
        const segRaw = clamp01((raw - a.atPct) / span);
        const segEase = b.easing === 'auto' ? 'easeInOut' : b.easing;
        const t = applyMotionEasing(segEase as never, segRaw, span * duration);
        return {
          scaleMul: a.zoom + (b.zoom - a.zoom) * t,
          txPct: a.panXPct + (b.panXPct - a.panXPct) * t,
          tyPct: a.panYPct + (b.panYPct - a.panYPct) * t,
          rotYAddDeg: (a.rotYDeg ?? 0) + ((b.rotYDeg ?? 0) - (a.rotYDeg ?? 0)) * t,
          focalMul: 1,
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

/** Depth-of-field blur (px) for background/foreground planes from aperture + dof. */export function cameraFocusBlur(beat: BeatNode): { backgroundBlurPx: number; foregroundBlurPx: number } {
  const camera = beat.camera;
  if (!camera) return { backgroundBlurPx: 0, foregroundBlurPx: 0 };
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
  return {
    scaleMul: base.scaleMul * overlay.scaleMul,
    txPct: base.txPct + overlay.txPct,
    tyPct: base.tyPct + overlay.tyPct,
    rotYAddDeg: base.rotYAddDeg + overlay.rotYAddDeg,
    focalMul: base.focalMul * overlay.focalMul,
  };
}
