import * as THREE from 'three';
import type { BeatNode, MotionDoc, WorldLightClockStop } from '../../types/motionDoc';
import { getSkillById } from '../../marketplace/tasteSkillsRegistry';
import { PHYSICAL_SKY_DOME } from './materials3d';
import type { CelUniformHandle } from './shading3d';

/**
 * v0.17 PR4 (Pillar 5B): keyframed world light clock.
 *
 * `evaluateWorldLightClock(stops, progress)` is pure: each field interpolates
 * between the bracketing stops that author it (numeric lerp; colours lerped
 * in linear sRGB via THREE.Color), holds the nearest authored value outside
 * the brackets, and stays null when no stop authors the field. Hosts apply
 * the state to BOTH lighting models in lockstep:
 *  - PBR: key DirectionalLight intensity/colour/position (sun azimuth +
 *    elevation on the rig's current radius) + HemisphereLight ambient.
 *  - celQuantized: MeshToonMaterial already follows the scene key light
 *    (direction), and the clock drives the `uCelShadowTint` uniform through
 *    the handle buildCelMaterial stamps on material.userData.
 *  - physical sky dome: uClockTop/uClockHorizon ramp mix (default 0 =
 *    legacy Rayleigh output byte-identical).
 *
 * Inheritance: a beat's own clock wins; under `inheritStage: 'previous'` the
 * previous beat's clock carries over (walking back while the link holds);
 * otherwise the Skill's `worldLightClockDefaults` single stop applies.
 */
export interface WorldLightClockState {
  sunAzimuthDeg: number | null;
  sunElevationDeg: number | null;
  keyColorHex: string | null;
  keyIntensity: number | null;
  ambientIntensity: number | null;
  shadowTintHex: string | null;
  skyTopHex: string | null;
  skyHorizonHex: string | null;
}

const NUM_FIELDS = ['sunAzimuthDeg', 'sunElevationDeg', 'keyIntensity', 'ambientIntensity'] as const;
const COLOR_FIELDS = ['keyColorHex', 'shadowTintHex', 'skyTopHex', 'skyHorizonHex'] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function evaluateWorldLightClock(
  stops: readonly WorldLightClockStop[],
  progress: number,
): WorldLightClockState {
  const p = clamp01(progress);
  const sorted = [...stops].sort((a, b) => a.atPct - b.atPct);
  const state: WorldLightClockState = {
    sunAzimuthDeg: null,
    sunElevationDeg: null,
    keyColorHex: null,
    keyIntensity: null,
    ambientIntensity: null,
    shadowTintHex: null,
    skyTopHex: null,
    skyHorizonHex: null,
  };
  for (const field of NUM_FIELDS) {
    let prev: { atPct: number; v: number } | null = null;
    let next: { atPct: number; v: number } | null = null;
    for (const s of sorted) {
      const v = s[field];
      if (typeof v !== 'number') continue;
      if (s.atPct <= p) prev = { atPct: s.atPct, v };
      if (s.atPct >= p && !next) next = { atPct: s.atPct, v };
    }
    if (prev && next) {
      const span = next.atPct - prev.atPct;
      state[field] = span > 1e-9 ? prev.v + (next.v - prev.v) * clamp01((p - prev.atPct) / span) : next.v;
    } else if (prev) state[field] = prev.v;
    else if (next) state[field] = next.v;
  }
  const colA = new THREE.Color();
  const colB = new THREE.Color();
  for (const field of COLOR_FIELDS) {
    let prev: { atPct: number; v: string } | null = null;
    let next: { atPct: number; v: string } | null = null;
    for (const s of sorted) {
      const v = s[field];
      if (typeof v !== 'string') continue;
      if (s.atPct <= p) prev = { atPct: s.atPct, v };
      if (s.atPct >= p && !next) next = { atPct: s.atPct, v };
    }
    if (prev && next && prev.atPct !== next.atPct) {
      const w = clamp01((p - prev.atPct) / (next.atPct - prev.atPct));
      colA.set(prev.v);
      colB.set(next.v);
      colA.lerp(colB, w);
      state[field] = `#${colA.getHexString()}`;
    } else if (prev) state[field] = prev.v;
    else if (next) state[field] = next.v;
  }
  return state;
}

/** Previous-beat inheritance walk for the clock stops (see module doc). */
export function resolveBeatWorldLightClockStops(
  beats: readonly BeatNode[],
  beatId: string | undefined,
  ownClock: readonly WorldLightClockStop[] | undefined,
  inheritStage: string | undefined,
): readonly WorldLightClockStop[] | null {
  if (ownClock?.length) return ownClock;
  if (inheritStage !== 'previous' || !beatId) return null;
  const idx = beats.findIndex((b) => b.id === beatId);
  if (idx <= 0) return null;
  for (let i = idx - 1; i >= 0; i--) {
    const b = beats[i];
    if (b.worldLightClock?.length) return b.worldLightClock;
    if (b.inheritStage !== 'previous') break;
  }
  return null;
}

/** Skill rung: lookDev3d.worldLightClockDefaults as a single constant stop. */
export function skillWorldLightClockStop(doc: unknown): WorldLightClockStop | null {
  const id = (doc as { skillId?: unknown } | null | undefined)?.skillId;
  if (typeof id !== 'string' || !id) return null;
  const skill = getSkillById(id) as { lookDev3d?: { worldLightClockDefaults?: WorldLightClockStop } } | undefined;
  return skill?.lookDev3d?.worldLightClockDefaults ?? null;
}

/** Full resolution for a host frame: beat clock (inherited) → Skill stop. */
export function resolveWorldLightClockState(doc: MotionDoc, beat: BeatNode, progress: number): WorldLightClockState | null {
  const stops = resolveBeatWorldLightClockStops(doc.beats ?? [], beat.id, beat.worldLightClock, beat.inheritStage);
  if (stops) return evaluateWorldLightClock(stops, progress);
  const skillStop = skillWorldLightClockStop(doc);
  return skillStop ? evaluateWorldLightClock([skillStop], progress) : null;
}

/** Sun position from azimuth/elevation (az 0 = +Z, increasing toward +X). */
export function sunPositionFromAzEl(azimuthDeg: number, elevationDeg: number, radius: number): [number, number, number] {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  return [
    radius * Math.cos(el) * Math.sin(az),
    radius * Math.sin(el),
    radius * Math.cos(el) * Math.cos(az),
  ];
}

/** Apply clock state to the standard PBR rig lights (authored fields only). */
export function applyWorldLightClockToLights(
  state: WorldLightClockState,
  lights: { key: THREE.DirectionalLight; fill: THREE.HemisphereLight },
): void {
  if (state.keyIntensity !== null) lights.key.intensity = state.keyIntensity;
  if (state.keyColorHex) lights.key.color.set(state.keyColorHex);
  if (state.sunAzimuthDeg !== null && state.sunElevationDeg !== null) {
    const radius = Math.max(0.1, lights.key.position.length());
    const [x, y, z] = sunPositionFromAzEl(state.sunAzimuthDeg, state.sunElevationDeg, radius);
    lights.key.position.set(x, y, z);
  }
  if (state.ambientIntensity !== null) lights.fill.intensity = state.ambientIntensity;
}

/* ---------------- cel shadow-tint sync ---------------- */

const celTintAppliedRoots = new WeakSet<THREE.Object3D>();

function celHandleOf(mat: THREE.Material): CelUniformHandle | null {
  const h = (mat.userData as { m2mCelUniforms?: CelUniformHandle } | undefined)?.m2mCelUniforms;
  if (!h || !(h.tintColor instanceof THREE.Color) || !h.tintMix) return null;
  return h;
}

/**
 * Drive `uCelShadowTint` on every cel material under `root`. When tintHex is
 * null, authored defaults are restored — but the traversal only runs when
 * the clock previously tinted this root (WeakSet bookkeeping), so clockless
 * beats pay zero cost.
 */
export function syncWorldLightClockCelTint(root: THREE.Object3D, tintHex: string | null): void {
  const want = !!tintHex;
  if (!want && !celTintAppliedRoots.has(root)) return;
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const mat = (mesh as { material?: unknown }).material;
    const mats = Array.isArray(mat) ? (mat as THREE.Material[]) : mat ? [mat as THREE.Material] : [];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      const handle = celHandleOf(m);
      if (!handle) continue;
      if (tintHex) {
        handle.tintColor.set(tintHex);
        handle.tintMix.value = 1;
      } else {
        handle.tintColor.set(handle.defaultTintHex);
        handle.tintMix.value = handle.defaultTintMix;
      }
    }
  });
  if (want) celTintAppliedRoots.add(root);
  else celTintAppliedRoots.delete(root);
}

/* ---------------- physical-sky ramp sync ---------------- */

/** Apply the sky ramp to the physical-sky dome (no-op without a dome). */
export function syncWorldLightClockSky(bgHost: THREE.Object3D | null, state: WorldLightClockState | null): void {
  if (!bgHost) return;
  const dome = bgHost.getObjectByName(PHYSICAL_SKY_DOME) as THREE.Mesh | undefined;
  const mat = dome?.material as THREE.ShaderMaterial | undefined;
  const u = mat?.uniforms;
  if (!u?.uClockMix || !u.uClockTop || !u.uClockHorizon) return;
  if (state?.skyTopHex) (u.uClockTop.value as THREE.Color).set(state.skyTopHex);
  if (state?.skyHorizonHex) (u.uClockHorizon.value as THREE.Color).set(state.skyHorizonHex);
  const has = !!(state?.skyTopHex || state?.skyHorizonHex);
  u.uClockMix.value = has ? 1 : 0;
}
