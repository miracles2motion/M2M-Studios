import type { BeatNode, StageLayer } from '../types/motionDoc';
import type { CameraMoveFrame } from './cameraEvaluator';

/**
 * v0.16.0 (Living 2.5D Phase 1): Z-coupled multi-plane 2.5D camera parallax
 * + automatic thin-lens DOF. One pure evaluator shared by the Stage DOM
 * plane, the showcase player and the Canvas2D export engines, so a layer's
 * effective pan/zoom/blur is identical everywhere (Stage === Export === CLI).
 *
 * Legacy contract: with `camera2dParallax`/`dof2d` absent or disabled the
 * evaluator returns the identity result (`active: false`, state values
 * passed through), and consumers must leave their transforms untouched.
 */

export interface Camera2dParallaxSettings {
  focusZ: number;
  depthStrength: number;
  focalLengthMm: number;
  preserveRestFraming: boolean;
  tiltParallaxGain: number;
}

export interface CameraDof2dSettings {
  focusZ: number;
  aperture: number;
  maxBlurPx: number;
  nearBlurScale: number;
  farBlurScale: number;
}

export interface Camera25dState {
  panXPct: number;
  panYPct: number;
  zoom: number;
  rotXDeg: number;
  rotYDeg: number;
  /** Interpolated stop focusZ (cameraEvaluator), when authored. */
  focusZ?: number;
}

export interface Layer25dCameraResult {
  /** True when parallax and/or DOF settings are enabled for this beat. */
  active: boolean;
  /** Resolved parallax weight (1 = uniform camera behaviour). */
  weight: number;
  effectivePanXPct: number;
  effectivePanYPct: number;
  effectiveZoom: number;
  dofBlurPx: number;
  finalBlurPx: number;
}

export function resolveParallaxSettings(beat: BeatNode): Camera2dParallaxSettings | null {
  const raw = beat.camera?.camera2dParallax;
  if (!raw?.enabled) return null;
  return {
    focusZ: raw.focusZ,
    depthStrength: raw.depthStrength,
    focalLengthMm: raw.focalLengthMm,
    preserveRestFraming: raw.preserveRestFraming,
    tiltParallaxGain: raw.tiltParallaxGain,
  };
}

export function resolveDofSettings(beat: BeatNode): CameraDof2dSettings | null {
  const raw = beat.camera?.dof2d;
  if (!raw?.enabled) return null;
  return {
    focusZ: raw.focusZ,
    aperture: raw.aperture,
    maxBlurPx: raw.maxBlurPx,
    nearBlurScale: raw.nearBlurScale,
    farBlurScale: raw.farBlurScale,
  };
}

/** Build the spec camera state from an evaluated CameraMoveFrame + beat zoom. */
export interface Camera25dContext {
  state: Camera25dState;
  parallax: Camera2dParallaxSettings | null;
  dof: CameraDof2dSettings | null;
}

/**
 * One shared builder for Stage, the showcase player and MP4 export, so all
 * three surfaces resolve identical parallax/DOF settings from the same
 * camera frame. Null when neither pass is enabled on the beat (legacy path).
 */
export function buildCamera25dContext(beat: BeatNode, frame: CameraMoveFrame, zoom: number): Camera25dContext | null {
  const parallax = resolveParallaxSettings(beat);
  const dof = resolveDofSettings(beat);
  if (!parallax && !dof) return null;
  return { state: camera25dStateFromFrame(frame, zoom), parallax, dof };
}

export function camera25dStateFromFrame(
  frame: CameraMoveFrame,
  zoom: number,
): Camera25dState {
  return {
    panXPct: frame.txPct + (frame.followXpct ?? 0),
    panYPct: frame.tyPct + (frame.followYpct ?? 0),
    zoom,
    rotXDeg: frame.rotXAddDeg ?? 0,
    rotYDeg: frame.rotYAddDeg,
    focusZ: frame.focusZ25d,
  };
}

type Layer25dInput = Pick<StageLayer, 'z' | 'parallaxWeight' | 'dofExempt' | 'blurPx'>;

/**
 * Exact closed-form 2.5D transform for one layer (spec A.4):
 * depth weight around focusZ, tilt-coupled pan, rest-framing-preserving
 * zoom, and thin-lens circle-of-confusion blur. `layer.z` is the stacking
 * depth (positive = closer to camera than the focus plane).
 */
export function evaluateLayer25dCameraTransform(
  layer: Layer25dInput,
  state: Camera25dState,
  parallax: Camera2dParallaxSettings | null,
  dof: CameraDof2dSettings | null,
): Layer25dCameraResult {
  const baseBlur = Math.min(60, Math.max(0, layer.blurPx ?? 0));
  if (!parallax && !dof) {
    return {
      active: false,
      weight: 1,
      effectivePanXPct: state.panXPct,
      effectivePanYPct: state.panYPct,
      effectiveZoom: state.zoom,
      dofBlurPx: 0,
      finalBlurPx: baseBlur,
    };
  }
  const z = layer.z ?? 0;
  const focusZ = parallax?.focusZ ?? dof?.focusZ ?? 20;
  const dz = (z - focusZ) / 100;
  const depthFactor = parallax
    ? Math.max(0.15, 1 + dz * parallax.depthStrength * (50 / Math.max(1, parallax.focalLengthMm)))
    : 1;
  const weight = layer.parallaxWeight ?? depthFactor;

  let effectivePanXPct = state.panXPct;
  let effectivePanYPct = state.panYPct;
  let effectiveZoom = state.zoom;
  if (parallax) {
    const tiltY = Math.sin((state.rotYDeg * Math.PI) / 180) * dz * 24 * parallax.tiltParallaxGain;
    const tiltX = Math.sin((state.rotXDeg * Math.PI) / 180) * dz * 24 * parallax.tiltParallaxGain;
    effectivePanXPct = state.panXPct * weight + tiltY;
    effectivePanYPct = state.panYPct * weight - tiltX;
    effectiveZoom = parallax.preserveRestFraming
      ? 1 + (state.zoom - 1) * weight
      : state.zoom * depthFactor;
  }

  let dofBlurPx = 0;
  if (dof && !layer.dofExempt) {
    const activeFocusZ = state.focusZ ?? dof.focusZ;
    const distFromFocus = Math.abs(z - activeFocusZ);
    const sideScale = z > activeFocusZ ? dof.nearBlurScale : dof.farBlurScale;
    const rawCoc = (distFromFocus * 0.42 * sideScale) / Math.max(1.2, dof.aperture);
    dofBlurPx = Math.min(dof.maxBlurPx, rawCoc);
  }

  return {
    active: true,
    weight,
    effectivePanXPct,
    effectivePanYPct,
    effectiveZoom,
    dofBlurPx,
    finalBlurPx: Math.min(60, baseBlur + dofBlurPx),
  };
}
