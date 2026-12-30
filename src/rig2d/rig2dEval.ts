import type { MeshRig2d, Rig2dParamDef, Rig2dPart, StageLayer } from '../types/motionDoc';
import type { Camera25dState } from '../stage/camera2dParallax';
import { evaluateLayerEasingCurve } from '../stage/physics';
import { applyFaceRig2d } from './faceRigBridge2d';
import {
  applyEvaluatedDeformer,
  deformerChainFor,
  evaluateRotationDeformer,
  evaluateWarpDeformer,
  rig2dPartVisibilityFactor,
  type EvaluatedDeformer,
} from './deformerEval';
import { evaluatePhysics2dChain, valueNoise1d, type Rig2dDriveAt } from './physics2dSolver';
import { triangulatePartBounds, type PartMesh } from './triangulate2d';

/**
 * v0.16.1 (Living 2.5D Phase 2): the single rig2d evaluation pipeline.
 * `evaluateRig2dParams` resolves every parameter at (layer, timeSec) from
 * defaults -> authored values -> keyframe tracks (incl. `step`) ->
 * modifiers -> faceRig bridge -> physics2d pendulum outputs. Stage, the
 * showcase player, MP4 export and CLI all call this one function, so a
 * rig's pose is identical everywhere. `evaluateRig2dState` adds deformed
 * triangle meshes per part (visibility-gated, draw-order resolved).
 */

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function rig2dParamDefs(rig: MeshRig2d): Map<string, Rig2dParamDef> {
  return new Map(rig.params.map((p) => [p.id, p]));
}

function clampToDef(def: Rig2dParamDef | undefined, value: number): number {
  if (!def || !Number.isFinite(value)) return value;
  return Math.min(def.max, Math.max(def.min, value));
}

/** Keyframe track value for one param at tSec (step easings snap cleanly). */
function keyframeValueAt(layer: StageLayer, paramId: string, tSec: number, fallback: number): number {
  const keys = (layer.rig2dParamKeyframes ?? [])
    .filter((k) => k.paramId === paramId)
    .sort((a, b) => a.timeSec - b.timeSec);
  if (keys.length === 0) return fallback;
  if (tSec <= keys[0].timeSec) return keys[0].value;
  const last = keys[keys.length - 1];
  if (tSec >= last.timeSec) return last.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (tSec >= a.timeSec && tSec <= b.timeSec) {
      const dur = Math.max(1e-6, b.timeSec - a.timeSec);
      const eased = evaluateLayerEasingCurve(a.easing, tSec - a.timeSec, dur, false);
      return a.value + (b.value - a.value) * eased;
    }
  }
  return fallback;
}

function modifierDeltaAt(layer: StageLayer, paramId: string, tSec: number): number {
  let delta = 0;
  for (const mod of layer.rig2dParamModifiers ?? []) {
    if (mod.paramId !== paramId || mod.amplitude === 0) continue;
    const phaseRad = (mod.phaseDeg * Math.PI) / 180;
    if (mod.kind === 'oscillate') {
      delta += mod.amplitude * Math.sin(2 * Math.PI * mod.frequencyHz * tSec + phaseRad);
    } else if (mod.kind === 'pulse') {
      const phase = mod.frequencyHz * tSec + mod.phaseDeg / 360;
      const bump = Math.sin(Math.PI * (phase - Math.floor(phase)));
      delta += mod.amplitude * bump * bump;
    } else {
      delta += mod.amplitude * (valueNoise1d(mod.seed, tSec * Math.max(0.01, mod.frequencyHz) * 2) - 0.5) * 2;
    }
  }
  return delta;
}

/**
 * Base param curve (defaults + authored values + keyframes + modifiers) at
 * an arbitrary time. This is the deterministic drive the physics solver
 * integrates against — faceRig/physics feedback never enters the drive, so
 * checkpoint resume stays bit-exact.
 */
export function rig2dBaseParamValueAt(layer: StageLayer, paramId: string, tSec: number): number {
  const rig = layer.meshRig2d;
  if (!rig) return 0;
  const def = rig.params.find((p) => p.id === paramId);
  const authored = layer.rig2dParamValues?.[paramId];
  const start = authored !== undefined ? authored : (def?.defaultValue ?? 0);
  const keyed = keyframeValueAt(layer, paramId, tSec, start);
  return clampToDef(def, keyed + modifierDeltaAt(layer, paramId, tSec));
}

/**
 * Resolve the full parameter map for a rig2d layer at timeSec.
 * Returns an empty map when the layer carries no meshRig2d.
 */
export function evaluateRig2dParams(layer: StageLayer, timeSec: number, audioLevel = 0): Map<string, number> {
  const rig = layer.meshRig2d;
  const params = new Map<string, number>();
  if (!rig) return params;
  const defs = rig2dParamDefs(rig);
  for (const def of rig.params) {
    params.set(def.id, rig2dBaseParamValueAt(layer, def.id, timeSec));
  }
  applyFaceRig2d(params, rig, layer.faceRig, timeSec, audioLevel, (id) => defs.has(id));

  const chains = rig.physics2d ?? [];
  if (chains.length > 0) {
    const driveAt: Rig2dDriveAt = (paramId, t) => rig2dBaseParamValueAt(layer, paramId, t);
    for (const chain of chains) {
      const cacheKey = fnv1a(
        [layer.id, JSON.stringify(chain), JSON.stringify(layer.rig2dParamKeyframes ?? []), JSON.stringify(layer.rig2dParamModifiers ?? []), JSON.stringify(layer.rig2dParamValues ?? {})].join('|'),
      );
      const deltas = evaluatePhysics2dChain(chain, driveAt, timeSec, cacheKey);
      for (const [paramId, delta] of deltas) {
        params.set(paramId, (params.get(paramId) ?? 0) + delta);
      }
    }
  }
  for (const def of rig.params) {
    const v = params.get(def.id);
    if (v !== undefined) params.set(def.id, clampToDef(def, v));
  }
  return params;
}

export interface Rig2dPartFrame {
  part: Rig2dPart;
  /** Effective opacity: authored * visibility gate * warp opacityMul. */
  opacity: number;
  /** Resolved draw order: part.drawOrder + warp drawOrderOffset sum. */
  drawOrder: number;
  mesh: PartMesh;
  /** Deformed vertex positions (viewBox units), parallel to mesh.positions. */
  deformed: Float32Array;
}

export interface Rig2dEvalState {
  params: Map<string, number>;
  frames: Rig2dPartFrame[];
  viewBox: readonly [number, number];
}

export interface Rig2dEvalOptions {
  audioLevel?: number;
  /** Studio preview overrides — applied last, win over every other source. */
  paramOverrides?: Readonly<Record<string, number>>;
  /** 2.5D camera state for zOffset micro-parallax shifts. */
  cameraState?: Camera25dState;
  /** Optional image source for imageUrl parts (export preload registry). */
  imageResolver?: (url: string) => HTMLCanvasElement | HTMLImageElement | null;
}

/**
 * Full rig evaluation: params + per-part deformed meshes. Frames keep
 * authored order (including opacity-0 gated parts, whose opacity is
 * exactly 0); renderers sort by drawOrder and skip invisible frames.
 */
export function evaluateRig2dState(layer: StageLayer, timeSec: number, opts: Rig2dEvalOptions = {}): Rig2dEvalState {
  const rig = layer.meshRig2d;
  const params = evaluateRig2dParams(layer, timeSec, opts.audioLevel ?? 0);
  const viewBox: readonly [number, number] = rig?.viewBox ?? [100, 100];
  if (!rig) return { params, frames: [], viewBox };

  if (opts.paramOverrides) {
    const defs = rig2dParamDefs(rig);
    for (const [id, v] of Object.entries(opts.paramOverrides)) {
      if (defs.has(id) && Number.isFinite(v)) params.set(id, clampToDef(defs.get(id), v));
    }
  }

  const defs = rig2dParamDefs(rig);
  const read = (id: string) => params.get(id) ?? defs.get(id)?.defaultValue ?? 0;
  const evaluated = new Map<string, EvaluatedDeformer>();
  for (const def of rig.warpDeformers ?? []) evaluated.set(def.id, evaluateWarpDeformer(def, read, defs));
  for (const def of rig.rotationDeformers ?? []) evaluated.set(def.id, evaluateRotationDeformer(def, read, defs));

  const panX = opts.cameraState?.panXPct ?? 0;
  const frames: Rig2dPartFrame[] = rig.parts.map((part) => {
    const chain = deformerChainFor(rig, part.deformerId);
    let opacityMul = 1;
    let drawOrder = part.drawOrder;
    for (const entry of chain) {
      const ev = evaluated.get(entry.def.id);
      if (!ev) continue;
      opacityMul *= ev.opacityMul;
      drawOrder += ev.drawOrderOffset;
    }
    const visibility = rig2dPartVisibilityFactor(part.visibilityRanges, read);
    const mesh = triangulatePartBounds(part.bounds, part.meshSubdivision);
    const deformed = new Float32Array(mesh.positions.length);
    const microShiftX = part.zOffset !== 0 && opts.cameraState
      ? (part.zOffset / 40) * (panX / 100) * viewBox[0] * 0.08
      : 0;
    for (let i = 0; i < mesh.positions.length; i += 2) {
      let x = mesh.positions[i];
      let y = mesh.positions[i + 1];
      for (const entry of chain) {
        const ev = evaluated.get(entry.def.id);
        if (!ev) continue;
        const p = applyEvaluatedDeformer(x, y, entry, ev);
        x = p.x;
        y = p.y;
      }
      deformed[i] = x + microShiftX;
      deformed[i + 1] = y;
    }
    return {
      part,
      opacity: part.opacity * visibility * opacityMul,
      drawOrder,
      mesh,
      deformed,
    };
  });
  return { params, frames, viewBox };
}
