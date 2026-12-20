/**
 * GLB part kinematics (Phase C / R5.8).
 *
 * A hinge, a slide and an explode, expressed as pure functions of beat
 * progress. Stage and export both call these, so a part cannot move one way in
 * the preview and another way in the render.
 *
 * Every function returns the identity when its channel is unset, so a part
 * authored before this shipped keeps its exact position.
 */

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Smoothstep, matching the easing the rest of the studio uses for progress-driven motion. */
function ease(t: number): number {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

/** Progress of a windowed channel: 0 before `start`, 1 after `end`, eased between. */
export function windowProgress(progress: number, start = 0, end = 1): number {
  const span = end - start;
  if (span <= 0) return progress >= start ? 1 : 0;
  return ease(clamp01((progress - start) / span));
}

export interface HingeSpec {
  axis: 'x' | 'y' | 'z';
  angleDeg: number;
  startProgress?: number;
  endProgress?: number;
}

export interface TranslateSpec {
  axis: 'x' | 'y' | 'z';
  distance: number;
  startProgress?: number;
  endProgress?: number;
}

export interface ExplodeSpec {
  distance: number;
  startProgress?: number;
  endProgress?: number;
}

/** Hinge angle in radians at this beat progress. */
export function hingeAngleRad(hinge: HingeSpec | undefined, progress: number): number {
  if (!hinge) return 0;
  const t = windowProgress(progress, hinge.startProgress ?? 0, hinge.endProgress ?? 1);
  return (hinge.angleDeg * Math.PI * t) / 180;
}

/** Translation offset at this beat progress, as an [x, y, z] delta. */
export function translateOffset(
  translate: TranslateSpec | undefined,
  progress: number
): [number, number, number] {
  if (!translate) return [0, 0, 0];
  const t = windowProgress(progress, translate.startProgress ?? 0, translate.endProgress ?? 1);
  const d = translate.distance * t;
  return [
    translate.axis === 'x' ? d : 0,
    translate.axis === 'y' ? d : 0,
    translate.axis === 'z' ? d : 0,
  ];
}

/**
 * Explode offset for one part at this beat progress.
 *
 * Each part slides outward along its own direction from the group centre, so a
 * part already far from the centre travels further — the shape opens up rather
 * than every part moving the same distance.
 */
export function explodeOffset(
  explode: ExplodeSpec | undefined,
  progress: number,
  partPosition: [number, number, number]
): [number, number, number] {
  if (!explode) return [0, 0, 0];
  const t = windowProgress(progress, explode.startProgress ?? 0, explode.endProgress ?? 1);
  const [x, y, z] = partPosition;
  const length = Math.hypot(x, y, z);
  // A part sitting exactly on the centre has no direction; push it up so it
  // still moves instead of staying pinned.
  if (length < 1e-4) return [0, explode.distance * t, 0];
  // Every part travels the same distance along its own direction, so the group
  // opens up evenly instead of the outer parts flying off.
  const k = (explode.distance * t) / length;
  return [x * k, y * k, z * k];
}

/** True when any part channel is set, so callers can skip the per-frame work. */
export function hasPartKinematics(part: { hinge?: unknown; translate?: unknown }): boolean {
  return Boolean(part.hinge || part.translate);
}

/* ==========================================================================
   Macro 3D (v0.13.5): exploded-assembly transforms, part keyframes and gear
   coupling. Pure functions of authored data + the layer's explodeProgress and
   beat-local time, so Stage, Storyboard and MP4 export agree frame-for-frame.
   ========================================================================== */

import { evaluateLayerEasingCurve } from '../physics';
import type { PartExplodeConfig, PartMotionChannel, PartMotionKeyframe } from '../../types/motionDoc';

const clamp01b = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const degToRad = (d: number): number => (d * Math.PI) / 180;

function easingBezierY(bezier: readonly [number, number, number, number], x: number): number {
  const [x1, y1, x2, y2] = bezier;
  const cx = (t: number): number => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const cy = (t: number): number => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 24 && Math.abs(cx(t) - x) > 1e-5; i++) {
    if (cx(t) < x) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return cy(t);
}

function easedValue(u: number, easing: string | undefined, bezier: readonly [number, number, number, number] | undefined): number {
  if (bezier) return easingBezierY(bezier, u);
  return evaluateLayerEasingCurve(
    (easing ?? 'expoInOut') as 'expoInOut',
    u,
    1,
    false,
  );
}

/**
 * Explode gate: p = clamp((explodeProgress - startPct) / (endPct - startPct), 0, 1),
 * then eased (default expoInOut). 0 outside the window, 1 after endPct —
 * explodeProgress 0 → identity, 1 → full offset (exact recouple at 0).
 */
export function partExplodeFactor(
  cfg: Pick<PartExplodeConfig, 'startPct' | 'endPct' | 'easing' | 'bezier'> | undefined,
  explodeProgress: number,
): number {
  if (!cfg) return 0;
  const start = cfg.startPct ?? 0;
  const end = cfg.endPct ?? 1;
  const span = end - start;
  const raw = span <= 1e-6 ? (explodeProgress >= end ? 1 : 0) : (explodeProgress - start) / span;
  const u = clamp01b(raw);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return clamp01b(easedValue(u, cfg.easing, cfg.bezier));
}

export interface PartExplodePose {
  /** Local-space translation delta at this progress. */
  offset: [number, number, number];
  /** Rotation axis (unit, radial through the offset direction; Y fallback). */
  rotAxis: [number, number, number];
  /** Rotation about `rotAxis` in radians. */
  rotRad: number;
  /** Scale multiplier (1 when idle). */
  scale: number;
}

const IDENTITY_EXPLODE: PartExplodePose = { offset: [0, 0, 0], rotAxis: [0, 1, 0], rotRad: 0, scale: 1 };

/**
 * Exploded-assembly transform for one part at the layer's explodeProgress.
 * Translation is authored in assembly-local space; rotation happens about the
 * flight axis (radial offset direction), so parts tumble as they separate.
 */
export function partExplodePose(cfg: PartExplodeConfig | undefined, explodeProgress: number): PartExplodePose {
  if (!cfg) return IDENTITY_EXPLODE;
  const p = partExplodeFactor(cfg, explodeProgress);
  if (p <= 0) return IDENTITY_EXPLODE;
  const offset: [number, number, number] = [cfg.offset[0] * p, cfg.offset[1] * p, cfg.offset[2] * p];
  const len = Math.hypot(cfg.offset[0], cfg.offset[1], cfg.offset[2]);
  const rotAxis: [number, number, number] = len > 1e-6
    ? [cfg.offset[0] / len, cfg.offset[1] / len, cfg.offset[2] / len]
    : [0, 1, 0];
  return {
    offset,
    rotAxis,
    rotRad: degToRad((cfg.rotDeg ?? 0) * p),
    scale: 1 + ((cfg.scaleMul ?? 1) - 1) * p,
  };
}

/** Samples one part-keyframe track (absolute values, ends hold). */
function samplePartTrack(
  keys: readonly PartMotionKeyframe[] | undefined,
  channel: PartMotionChannel,
  localSec: number,
): number | undefined {
  if (!keys || keys.length === 0) return undefined;
  const track = keys.filter((k) => k.channel === channel).sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
  if (track.length === 0) return undefined;
  if (localSec <= track[0].timeSec) return track[0].value;
  const last = track[track.length - 1];
  if (localSec >= last.timeSec) return last.value;
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (localSec >= a.timeSec && localSec <= b.timeSec) {
      const span = Math.max(1e-6, b.timeSec - a.timeSec);
      const u = (localSec - a.timeSec) / span;
      const eased = easedValue(u, a.easing, a.bezier);
      return a.value + (b.value - a.value) * eased;
    }
  }
  return last.value;
}

/** All part-keyframe channel values at a beat-local time (undefined channels stay unset). */
export function samplePartKeyframes(
  keys: readonly PartMotionKeyframe[] | undefined,
  localSec: number,
): Partial<Record<PartMotionChannel, number>> | undefined {
  if (!keys || keys.length === 0) return undefined;
  const out: Partial<Record<PartMotionChannel, number>> = {};
  const channels = new Set(keys.map((k) => k.channel));
  for (const channel of channels) {
    const value = samplePartTrack(keys, channel, localSec);
    if (value !== undefined) out[channel] = value;
  }
  return out;
}

export interface CouplingSpec {
  motionKeyframes?: readonly PartMotionKeyframe[];
  gearRatio: number;
  couplingAxis: 'x' | 'y' | 'z';
}

/**
 * Gear coupling: extra rotation (radians) for a child part from its parent's
 * motionKeyframes.rot* × gearRatio about couplingAxis. Parent keyframes are
 * absolute, so when they return to their start value the child recouples exactly.
 */
export function coupledRotationRad(
  spec: CouplingSpec | undefined,
  localSec: number,
): [number, number, number] {
  if (!spec) return [0, 0, 0];
  const parentKf = samplePartKeyframes(spec.motionKeyframes, localSec);
  if (!parentKf) return [0, 0, 0];
  const gear = spec.gearRatio;
  const rx = spec.couplingAxis === 'x' ? degToRad(parentKf.rotX ?? 0) * gear : 0;
  const ry = spec.couplingAxis === 'y' ? degToRad(parentKf.rotY ?? 0) * gear : 0;
  const rz = spec.couplingAxis === 'z' ? degToRad(parentKf.rotZ ?? 0) * gear : 0;
  return [rx, ry, rz];
}
