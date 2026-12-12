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
