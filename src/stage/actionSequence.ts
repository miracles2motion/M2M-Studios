import * as THREE from 'three';
import type { ActionClip, ActionStep, StageLayer } from '../types/motionDoc';
import { evaluateLayerEasingCurve } from './physics';
import { authoredActorOffsetAt } from './three/worldPlacement3d';

/**
 * v0.17 PR4 (Pillar 4): pure, scrub-exact action sequencer.
 *
 * `evaluateActionSequence(actions, clips, beatTimeSec, ctx)` is a pure
 * function of its inputs — no simulation state, no accumulation — so random
 * and backward seeks land nib-for-nib on the same actor matrices as forward
 * playback (Stage ≡ Storyboard ≡ MP4 ≡ CLI). It computes:
 *  - `moveTo`: cumulative waypoint offsets (chained, persist after arrival),
 *    parabolic `arcHeightM` hop lift (applied by hosts ABOVE the resolved
 *    groundSnap/collision sole so hops never flatten mid-air), path heading.
 *  - `playClip`: pivot-track poses with cosine cross-fades between clips
 *    (`blendSec`), SLERP for rotations, per-channel keyframe easing.
 *  - `lookAt`: clamped yaw/pitch toward a pure-resolved target point.
 *  - `attachTo`/`detach`: latest attachment wins; the pure `attachPointM`
 *    uses the context resolver, hosts refine with live part matrices
 *    (`applyAttachPose`) so Pivot3D/explodeProgress/parent moveTo ride along.
 *
 * Attachment cycles are guarded twice: the rest-point resolver breaks
 * recursion (seen-set), and `validateActionGraph` reports them structurally.
 */
export interface EvaluatedPivotPose {
  pos?: [number, number, number];
  rotDeg?: [number, number, number];
  scale?: [number, number, number];
  /** Authority 0..1 — hosts blend authored/kinematic pose → clip pose by this. */
  weight: number;
}

export interface ResolvedAttach {
  targetId: string;
  partId?: string;
  socketId?: string;
  offsetM: [number, number, number];
}

export interface ActionState {
  /** Additive world-aligned offset (meters / fgScene units), excluding arc lift. */
  offsetM: [number, number, number];
  /** Parabolic hop height to add ABOVE the snapped sole height (moveTo only). */
  arcLiftM: number;
  /** Absolute facing yaw (rad) from orientToPath, or null. */
  yawRad: number | null;
  pivotPose: ReadonlyMap<string, EvaluatedPivotPose>;
  surfaceVariant: string | null;
  clipId: string | null;
  attach: ResolvedAttach | null;
  /** Pure-resolved attachment point (target point + offset), or null. */
  attachPointM: [number, number, number] | null;
}

export interface ActionEvalContext {
  /** Actor rest anchor (world), for lookAt pivot fallback. */
  anchorM?: readonly [number, number, number];
  resolveTargetPointM?: (targetId: string, partId?: string, socketId?: string) => [number, number, number] | null;
  resolvePivotPointM?: (pivotId: string) => [number, number, number] | null;
}

type Vec3 = [number, number, number];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const cosineRamp = (t: number, startSec: number, blendSec: number): number => {
  if (blendSec <= 0) return 1;
  const u = clamp01((t - startSec) / blendSec);
  return 0.5 - 0.5 * Math.cos(Math.PI * u);
};
const lerp3 = (a: Vec3, b: Vec3, w: number): Vec3 => [
  a[0] + (b[0] - a[0]) * w,
  a[1] + (b[1] - a[1]) * w,
  a[2] + (b[2] - a[2]) * w,
];

function slerpDeg(a: Vec3, b: Vec3, w: number): Vec3 {
  if (w <= 0) return [...a] as Vec3;
  if (w >= 1) return [...b] as Vec3;
  const qa = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(a[0]), THREE.MathUtils.degToRad(a[1]), THREE.MathUtils.degToRad(a[2]), 'XYZ',
  ));
  const qb = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(b[0]), THREE.MathUtils.degToRad(b[1]), THREE.MathUtils.degToRad(b[2]), 'XYZ',
  ));
  qa.slerp(qb, w);
  const e = new THREE.Euler().setFromQuaternion(qa, 'XYZ');
  return [THREE.MathUtils.radToDeg(e.x), THREE.MathUtils.radToDeg(e.y), THREE.MathUtils.radToDeg(e.z)];
}

interface PoseChannels {
  pos?: Vec3;
  rotDeg?: Vec3;
  scale?: Vec3;
}

function mixChannels(a: PoseChannels, b: PoseChannels, w: number): PoseChannels {
  const out: PoseChannels = {};
  if (a.pos && b.pos) out.pos = lerp3(a.pos, b.pos, w);
  else if (b.pos) out.pos = b.pos;
  else if (a.pos) out.pos = a.pos;
  if (a.scale && b.scale) out.scale = lerp3(a.scale, b.scale, w);
  else if (b.scale) out.scale = b.scale;
  else if (a.scale) out.scale = a.scale;
  if (a.rotDeg && b.rotDeg) out.rotDeg = slerpDeg(a.rotDeg, b.rotDeg, w);
  else if (b.rotDeg) out.rotDeg = b.rotDeg;
  else if (a.rotDeg) out.rotDeg = a.rotDeg;
  return out;
}

/** Evaluate one clip's pivot tracks at an absolute clip-local time (seconds). */
function clipPoseAt(clip: ActionClip, localTimeSec: number): Map<string, PoseChannels> {
  const out = new Map<string, PoseChannels>();
  const dur = Math.max(0.05, clip.durationSec);
  const t = clip.loop
    ? ((localTimeSec % dur) + dur) % dur
    : Math.min(Math.max(localTimeSec, 0), dur);
  const u = clamp01(t / dur);
  for (const [pivotId, keys] of Object.entries(clip.pivotTracks)) {
    if (!keys.length) continue;
    const sorted = [...keys].sort((x, y) => x.atPct - y.atPct);
    let lo = sorted[0];
    let hi = sorted[sorted.length - 1];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (u >= sorted[i].atPct && u <= sorted[i + 1].atPct) {
        lo = sorted[i];
        hi = sorted[i + 1];
        break;
      }
    }
    const span = Math.max(1e-9, hi.atPct - lo.atPct);
    const rawU = clamp01((u - lo.atPct) / span);
    const eased = hi === lo ? 0 : evaluateLayerEasingCurve(lo.easing ?? 'linear', rawU * span * dur, span * dur);
    const entry: PoseChannels = {};
    const mixCh = (get: (k: (typeof sorted)[number]) => Vec3 | undefined, set: (v: Vec3) => void) => {
      const av = get(lo);
      const bv = get(hi);
      if (av && bv) set(lerp3(av, bv, eased));
      else if (bv) set(bv);
      else if (av) set(av);
    };
    mixCh((k) => k.pos, (v) => { entry.pos = v; });
    mixCh((k) => k.scale, (v) => { entry.scale = v; });
    // Rotation: slerp when both ends authored, else take the authored end.
    if (lo.rotDeg && hi.rotDeg) entry.rotDeg = slerpDeg(lo.rotDeg, hi.rotDeg, eased);
    else if (hi.rotDeg) entry.rotDeg = [...hi.rotDeg] as Vec3;
    else if (lo.rotDeg) entry.rotDeg = [...lo.rotDeg] as Vec3;
    out.set(pivotId, entry);
  }
  return out;
}

/** Arc-length parameterised polyline interpolation over waypoints. */
function interpWaypoints(points: readonly Vec3[], u: number): { pos: Vec3; dir: Vec3 } {
  if (points.length === 1) return { pos: [...points[0]] as Vec3, dir: [0, 0, 1] };
  const segs: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const d = Math.hypot(
      points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1], points[i + 1][2] - points[i][2],
    );
    segs.push(d);
    total += d;
  }
  if (total <= 1e-12) return { pos: [...points[0]] as Vec3, dir: [0, 0, 1] };
  let d = clamp01(u) * total;
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i] || i === segs.length - 1) {
      const segLen = Math.max(1e-12, segs[i]);
      const su = Math.min(1, Math.max(0, d / segLen));
      const a = points[i];
      const b = points[i + 1];
      return {
        pos: lerp3(a, b, su),
        dir: [(b[0] - a[0]) / segLen, (b[1] - a[1]) / segLen, (b[2] - a[2]) / segLen],
      };
    }
    d -= segs[i];
  }
  const last = points[points.length - 1];
  return { pos: [...last] as Vec3, dir: [0, 0, 1] };
}

interface ClipActivation {
  clip: ActionClip;
  localTimeSec: number;
  startSec: number;
  blendSec: number;
  stepSurfaceVariant?: string;
}

export function evaluateActionSequence(
  actions: readonly ActionStep[] | undefined,
  clips: readonly ActionClip[] | undefined,
  beatTimeSec: number,
  ctx: ActionEvalContext = {},
): ActionState {
  const t = Math.max(0, beatTimeSec);
  const state: ActionState = {
    offsetM: [0, 0, 0],
    arcLiftM: 0,
    yawRad: null,
    pivotPose: new Map(),
    surfaceVariant: null,
    clipId: null,
    attach: null,
    attachPointM: null,
  };
  if (!actions?.length) return state;
  const clipsById = new Map((clips ?? []).map((c) => [c.id, c]));
  const ordered = [...actions].sort((a, b) => a.startSec - b.startSec);

  // ---- moveTo: cumulative chained offsets + arc lift + clips synced to travel
  const activations: ClipActivation[] = [];
  let completed: Vec3 = [0, 0, 0];
  let moveInFlight = false;
  for (const step of ordered) {
    if (step.kind !== 'moveTo' || !step.waypoints?.length) continue;
    const end = step.startSec + step.durationSec;
    const w0 = step.waypoints[0];
    const wN = step.waypoints[step.waypoints.length - 1];
    if (t >= end) {
      completed = [completed[0] + (wN[0] - w0[0]), completed[1] + (wN[1] - w0[1]), completed[2] + (wN[2] - w0[2])];
      continue;
    }
    if (t < step.startSec) break;
    moveInFlight = true;
    const uRaw = clamp01((t - step.startSec) / Math.max(0.05, step.durationSec));
    const u = evaluateLayerEasingCurve(step.easing ?? 'linear', uRaw * step.durationSec, step.durationSec);
    const { pos, dir } = interpWaypoints(step.waypoints, u);
    state.offsetM = [completed[0] + (pos[0] - w0[0]), completed[1] + (pos[1] - w0[1]), completed[2] + (pos[2] - w0[2])];
    state.arcLiftM = (step.arcHeightM ?? 0) * 4 * uRaw * (1 - uRaw);
    if (step.orientToPath && (Math.abs(dir[0]) > 1e-9 || Math.abs(dir[2]) > 1e-9)) {
      state.yawRad = Math.atan2(dir[0], dir[2]);
    }
    if (step.clipId) {
      const clip = clipsById.get(step.clipId);
      if (clip) {
        activations.push({
          clip,
          localTimeSec: uRaw * clip.durationSec,
          startSec: step.startSec,
          blendSec: 0.15,
          stepSurfaceVariant: clip.surfaceVariant,
        });
      }
    }
    break; // only the first in-flight moveTo drives position (later ones start after)
  }
  if (!moveInFlight) {
    // No moveTo in flight: completed travel persists (actors stay where they arrived).
    state.offsetM = [...completed] as Vec3;
  }

  // ---- playClip activations (chain includes ended clips as blend-out sources)
  for (const step of ordered) {
    if (step.kind !== 'playClip' || t < step.startSec) continue;
    const clip = clipsById.get(step.clipId);
    if (!clip) continue;
    const local = (t - step.startSec) * (step.speed ?? 1);
    activations.push({
      clip,
      localTimeSec: local,
      startSec: step.startSec,
      blendSec: step.blendSec ?? 0.15,
      stepSurfaceVariant: step.surfaceVariant ?? clip.surfaceVariant,
    });
  }
  activations.sort((a, b) => a.startSec - b.startSec);

  let weight = 1;
  if (activations.length > 0) {
    let folded: Map<string, PoseChannels> | null = null;
    let first = true;
    for (const act of activations) {
      const posed = clipPoseAt(act.clip, act.localTimeSec);
      const ramp = cosineRamp(t, act.startSec, act.blendSec);
      if (first) {
        folded = posed;
        weight = ramp;
        first = false;
      } else if (folded) {
        const next: Map<string, PoseChannels> = new Map<string, PoseChannels>(folded);
        for (const [pivotId, channels] of posed) {
          const prev = folded.get(pivotId);
          next.set(pivotId, prev ? mixChannels(prev, channels, ramp) : channels);
        }
        folded = next;
      }
      state.clipId = act.clip.id;
      if (act.stepSurfaceVariant) state.surfaceVariant = act.stepSurfaceVariant;
    }
    if (folded) {
      const map = new Map<string, EvaluatedPivotPose>();
      for (const [pivotId, ch] of folded) map.set(pivotId, { ...ch, weight });
      state.pivotPose = map;
    }
  }

  // ---- lookAt (latest active step wins; clamped to authored rest facing +Z)
  let look: Extract<ActionStep, { kind: 'lookAt' }> | null = null;
  for (const step of ordered) {
    if (step.kind === 'lookAt' && t >= step.startSec && t < step.startSec + step.durationSec) look = step;
  }
  if (look) {
    const target =
      look.worldPoint ??
      (ctx.resolveTargetPointM ? ctx.resolveTargetPointM(look.targetId ?? '', look.targetPartId) : null);
    if (target) {
      const anchor = ctx.anchorM ?? [0, 0, 0];
      const pivotBase = ctx.resolvePivotPointM?.(look.pivotId) ?? anchor;
      const pivotPoint: Vec3 = [pivotBase[0] + state.offsetM[0], pivotBase[1] + state.offsetM[1], pivotBase[2] + state.offsetM[2]];
      const dx = target[0] - pivotPoint[0];
      const dy = target[1] - pivotPoint[1];
      const dz = target[2] - pivotPoint[2];
      const maxRad = THREE.MathUtils.degToRad(look.maxAngleDeg ?? 75);
      let yaw = Math.atan2(dx, dz);
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      yaw = Math.min(maxRad, Math.max(-maxRad, yaw));
      const pitch = Math.min(maxRad, Math.max(-maxRad, Math.atan2(dy, Math.hypot(dx, dz))));
      const lookRot: Vec3 = [-THREE.MathUtils.radToDeg(pitch), THREE.MathUtils.radToDeg(yaw), 0];
      const ramp = cosineRamp(t, look.startSec, look.blendSec ?? 0.15);
      const map = new Map(state.pivotPose);
      const existing = map.get(look.pivotId);
      const rotDeg = existing?.rotDeg ? slerpDeg(existing.rotDeg, lookRot, ramp) : lookRot;
      map.set(look.pivotId, {
        pos: existing?.pos,
        scale: existing?.scale,
        rotDeg,
        weight: Math.max(existing?.weight ?? 0, ramp),
      });
      state.pivotPose = map;
    }
  }

  // ---- attachTo / detach (latest event at or before t)
  let attach: ResolvedAttach | null = null;
  for (const step of ordered) {
    if (step.startSec > t) break;
    if (step.kind === 'attachTo') {
      attach = {
        targetId: step.targetId,
        partId: step.partId,
        socketId: step.socketId,
        offsetM: [...(step.offsetM ?? [0, 0, 0])] as Vec3,
      };
    } else if (step.kind === 'detach') {
      attach = null;
    }
  }
  state.attach = attach;
  if (attach && ctx.resolveTargetPointM) {
    const base = ctx.resolveTargetPointM(attach.targetId, attach.partId, attach.socketId);
    if (base) {
      state.attachPointM = [base[0] + attach.offsetM[0], base[1] + attach.offsetM[1], base[2] + attach.offsetM[2]];
    }
  }
  return state;
}

/* ---------------- rest world-point resolution (pure) ---------------- */

function partRestOffsetM(layer: StageLayer, partId: string): Vec3 {
  const parts = layer.parts3d ?? [];
  const byId = new Map(parts.map((p) => [p.id, p]));
  const out: Vec3 = [0, 0, 0];
  const seen = new Set<string>();
  // v0.17 PR5: Pack attachSockets materialize as `socket:<id>` parts — accept
  // both the bare socket id and the materialized part id.
  let cur = byId.get(partId) ?? byId.get(`socket:${partId}`);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const pos = cur.position ?? [0, 0, 0];
    const piv = cur.pivot ?? [0, 0, 0];
    out[0] += pos[0] + piv[0];
    out[1] += pos[1] + piv[1];
    out[2] += pos[2] + piv[2];
    cur = cur.parentPartId ? byId.get(cur.parentPartId) : undefined;
  }
  return out;
}

/**
 * Pure rest-pose world-point resolver over resolved beat layers: authored
 * anchor (worldPosition or normalized approximation) + spline offset at
 * `timeSec` + the target's own evaluated action offset (recursively, with a
 * seen-set cycle break) + part rest chain. Used for lookAt targets and the
 * pure attach point; hosts refine attachTo with live part matrices.
 */
export function createRestPointResolver(args: {
  layers: readonly StageLayer[];
  timeSec: number;
  doc?: unknown;
}): (targetId: string, partId?: string, socketId?: string) => Vec3 | null {
  const byId = new Map(args.layers.map((l) => [l.id, l]));
  const inProgress = new Set<string>();
  const cache = new Map<string, Vec3 | null>();

  const resolve = (targetId: string, partId?: string, socketId?: string): Vec3 | null => {
    const layer = byId.get(targetId);
    if (!layer) return null;
    const cacheKey = `${targetId}`;
    if (cache.has(cacheKey) && !partId && !socketId) return cache.get(cacheKey) ?? null;

    let base: Vec3;
    if (layer.worldPosition) {
      base = [...layer.worldPosition] as Vec3;
    } else {
      // Stage-normalized approximation (documented): percent space → units.
      base = [((layer.x ?? 50) - 50) / 50, (50 - (layer.y ?? 50)) / 50, (layer.z ?? 0) * 0.01];
    }
    const spline = authoredActorOffsetAt(layer, 1, args.timeSec, true).offsetWorld;
    base = [base[0] + spline[0], base[1] + spline[1], base[2] + spline[2]];

    const partKey = partId ?? socketId;
    if (partKey) {
      const off = partRestOffsetM(layer, partKey);
      const yaw = THREE.MathUtils.degToRad(layer.rot3dY ?? 0);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      base = [
        base[0] + off[0] * cosY + off[2] * sinY,
        base[1] + off[1],
        base[2] - off[0] * sinY + off[2] * cosY,
      ];
    }

    if (!inProgress.has(targetId) && layer.actionSequence?.length) {
      inProgress.add(targetId);
      const sub = evaluateActionSequence(layer.actionSequence, layer.actionClips ?? [], args.timeSec, {
        resolveTargetPointM: resolve,
      });
      inProgress.delete(targetId);
      base = [base[0] + sub.offsetM[0], base[1] + sub.offsetM[1], base[2] + sub.offsetM[2]];
    }

    const result: Vec3 = [base[0], base[1], base[2]];
    if (!partId && !socketId) cache.set(cacheKey, result);
    return result;
  };
  return resolve;
}

/**
 * Host-side live attach: place `group` at the target object's CURRENT world
 * matrix composed with the attach offset (translation only — the actor's
 * authored scale is preserved). Matrices include Pivot3D chains,
 * explodeProgress and parent moveTo because hosts call this after the
 * per-frame group updates (same freshness contract as pinTo3d).
 */
const attachScratch = {
  m: new THREE.Matrix4(),
  t: new THREE.Matrix4(),
  p: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  s: new THREE.Vector3(),
};
export function applyAttachPose(group: THREE.Object3D, target: THREE.Object3D, offsetM: Vec3): void {
  target.updateWorldMatrix(true, false);
  const { m, t: tm, p, q, s } = attachScratch;
  tm.makeTranslation(offsetM[0], offsetM[1], offsetM[2]);
  m.copy(target.matrixWorld).multiply(tm);
  m.decompose(p, q, s);
  group.position.copy(p);
  group.quaternion.copy(q);
}

/* ---------------- structural validation ---------------- */

export interface ActionGraphIssue {
  code: 'attach_cycle' | 'unknown_clip' | 'unknown_target' | 'unknown_pivot' | 'lookat_no_target';
  layerId: string;
  detail: string;
}

/** Structural checks over resolved beat layers: attachment cycles (DFS),
 *  dangling clip/target/pivot references. Pure; used by pre-flight + gates. */
export function validateActionGraph(layers: readonly StageLayer[]): ActionGraphIssue[] {
  const issues: ActionGraphIssue[] = [];
  const byId = new Map(layers.map((l) => [l.id, l]));
  const edges = new Map<string, string[]>();

  for (const layer of layers) {
    const clipIds = new Set((layer.actionClips ?? []).map((c) => c.id));
    const partIds = new Set((layer.parts3d ?? []).map((p) => p.id));
    for (const clip of layer.actionClips ?? []) {
      for (const pivotId of Object.keys(clip.pivotTracks)) {
        if (partIds.size > 0 && !partIds.has(pivotId)) {
          issues.push({ code: 'unknown_pivot', layerId: layer.id, detail: `clip ${clip.id} tracks unknown pivot ${pivotId}` });
        }
      }
    }
    const targets: string[] = [];
    for (const step of layer.actionSequence ?? []) {
      if (step.kind === 'moveTo' && step.clipId && !clipIds.has(step.clipId)) {
        issues.push({ code: 'unknown_clip', layerId: layer.id, detail: `moveTo references missing clip ${step.clipId}` });
      }
      if (step.kind === 'playClip' && !clipIds.has(step.clipId)) {
        issues.push({ code: 'unknown_clip', layerId: layer.id, detail: `playClip references missing clip ${step.clipId}` });
      }
      if (step.kind === 'attachTo') {
        targets.push(step.targetId);
        if (!byId.has(step.targetId)) {
          issues.push({ code: 'unknown_target', layerId: layer.id, detail: `attachTo target ${step.targetId} not on stage` });
        }
      }
      if (step.kind === 'lookAt') {
        if (!step.worldPoint && !step.targetId) {
          issues.push({ code: 'lookat_no_target', layerId: layer.id, detail: `lookAt pivot ${step.pivotId} has no target` });
        }
        if (step.targetId && !byId.has(step.targetId)) {
          issues.push({ code: 'unknown_target', layerId: layer.id, detail: `lookAt target ${step.targetId} not on stage` });
        }
        if (partIds.size > 0 && !partIds.has(step.pivotId) && !partIds.has(`socket:${step.pivotId}`)) {
          issues.push({ code: 'unknown_pivot', layerId: layer.id, detail: `lookAt pivot ${step.pivotId} not a part` });
        }
      }
    }
    if (targets.length) edges.set(layer.id, targets);
  }

  // Attachment cycle detection (iterative DFS with colors).
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (id: string, trail: string[]): void => {
    color.set(id, 1);
    for (const next of edges.get(id) ?? []) {
      if (!byId.has(next)) continue;
      const c = color.get(next) ?? 0;
      if (c === 1) {
        issues.push({ code: 'attach_cycle', layerId: id, detail: `attachTo cycle: ${[...trail, id, next].join(' -> ')}` });
      } else if (c === 0) {
        visit(next, [...trail, id]);
      }
    }
    color.set(id, 2);
  };
  for (const id of edges.keys()) if ((color.get(id) ?? 0) === 0) visit(id, []);
  return issues;
}
