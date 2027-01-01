/**
 * v0.15.0 Phase 0 (§B.3) — deterministic actor-vs-environment collision.
 *
 * Actors are vertical capsules tested against world-space AABBs extracted
 * from `collider: 'solid' | 'floor'` parts/layers. Resolution is a pure
 * function of the authored path: `stop`/`slide` evaluate fixed 60 Hz
 * micro-steps from `t = 0..t` (cached per beat by the THREE glue), so
 * scrubs, Stage playback and every export path land on identical
 * coordinates with zero stateful drift. `lintBeatActorCollisions` is the
 * <2 ms pre-flight linter that feeds `diagnostics.actorCollisions[]`
 * (project-JSON export + MCP `validateMotionDoc`).
 *
 * The schema contract (`collider` / `actorCollision`) is forward-compatible
 * with delegating to Rapier's `KinematicCharacterController` in PR 2 with
 * zero JSON changes.
 */
import type { ActorCollisionMode, BeatNode, MotionDoc, StageLayer } from '../../types/motionDoc';
import { inflateAabb, primitivePartHalfExtents, rotateVec3Euler, unionAabb, worldLayerScale, type Vec3Tuple, type WorldAabb } from './worldGrounding3d';
import { resolveThingInstancesDoc } from '../../types/motionDoc';
import type { Group3DPart } from '../../types/motionDoc';
import { hydrateDocForRender } from '../../packs/hydrateDocument';
import type { PackRegistry } from '../../packs/hydrateAssetRef';
import { buildSplineArcLut, evaluateWalkKinematics } from './worldLocomotion3d';

export interface ObstacleBox extends WorldAabb {
  layerId: string;
  partId?: string;
  kind: 'solid' | 'floor';
  paddingM?: number;
}

export interface ActorCollisionEntry {
  beatId: string;
  layerId: string;
  obstacleLayerId: string;
  obstaclePartId?: string;
  timeSec: number;
  penetrationM: number;
  modeApplied: Exclude<ActorCollisionMode, 'off'>;
}

export interface CapsuleQuery {
  x: number;
  z: number;
  radiusM: number;
  minY: number;
  maxY: number;
}

export interface CapsuleHit {
  penetrationM: number;
  /** Unit-ish push direction (XZ) that exits the box with least travel. */
  pushX: number;
  pushZ: number;
}

const EPS = 1e-9;

/** Capsule-vs-AABB test in the XZ plane (vertical spans must overlap). */
export function capsuleAabbPenetration(cap: CapsuleQuery, box: WorldAabb): CapsuleHit | null {
  if (cap.maxY <= box.min[1] || cap.minY >= box.max[1]) return null;
  const closestX = Math.min(Math.max(cap.x, box.min[0]), box.max[0]);
  const closestZ = Math.min(Math.max(cap.z, box.min[2]), box.max[2]);
  const dx = cap.x - closestX;
  const dz = cap.z - closestZ;
  const distSq = dx * dx + dz * dz;
  if (distSq > EPS) {
    const dist = Math.sqrt(distSq);
    if (dist >= cap.radiusM) return null;
    return {
      penetrationM: cap.radiusM - dist,
      // Push AWAY from the box: from the closest point toward the centre.
      pushX: (cap.x - closestX) / dist,
      pushZ: (cap.z - closestZ) / dist,
    };
  }
  // Centre inside the box: exit along the shallowest face (+ radius).
  const left = cap.x - box.min[0];
  const right = box.max[0] - cap.x;
  const near = cap.z - box.min[2];
  const far = box.max[2] - cap.z;
  const minSide = Math.min(left, right, near, far);
  if (minSide === left) return { penetrationM: left + cap.radiusM, pushX: -1, pushZ: 0 };
  if (minSide === right) return { penetrationM: right + cap.radiusM, pushX: 1, pushZ: 0 };
  if (minSide === near) return { penetrationM: near + cap.radiusM, pushX: 0, pushZ: -1 };
  return { penetrationM: far + cap.radiusM, pushX: 0, pushZ: 1 };
}

export interface PathSample {
  t: number;
  x: number;
  z: number;
  /** Sole Y at this sample (grounded). */
  minY: number;
}

export interface SimulateOptions {
  beatId: string;
  layerId: string;
  mode: Exclude<ActorCollisionMode, 'off'>;
  radiusM: number;
  heightM: number;
  stepHeightM: number;
  obstacles: ReadonlyArray<ObstacleBox>;
  /** v0.15.03: soleY lift window below the previous sole (default 1.0 m). */
  stepDownM?: number;
  /** v0.15.03: added to every lifted tread top (default 0). */
  groundOffsetM?: number;
}

export interface SimulateResult {
  resolved: PathSample[];
  collisions: ActorCollisionEntry[];
}

function obstacleActive(ob: ObstacleBox, cap: CapsuleQuery, stepHeightM: number, ownLayerId: string): boolean {
  if (ob.layerId === ownLayerId) return false;
  // Low floor-marked surfaces (curbs, terrace lips) are climbable.
  if (ob.kind === 'floor' && ob.max[1] <= cap.minY + stepHeightM) return false;
  return true;
}

/**
 * Resolve an authored path (already sampled at fixed micro-steps) against
 * obstacle AABBs. Pure: identical inputs always produce identical outputs.
 */
export function simulateActorPath(samples: ReadonlyArray<PathSample>, opts: SimulateOptions): SimulateResult {
  const resolved: PathSample[] = [];
  const collisions: ActorCollisionEntry[] = [];
  const reported = new Set<string>();
  const keyOf = (ob: ObstacleBox) => `${ob.layerId}#${ob.partId ?? ''}`;
  const record = (ob: ObstacleBox, t: number, penetrationM: number) => {
    const key = keyOf(ob);
    if (reported.has(key)) return;
    reported.add(key);
    collisions.push({
      beatId: opts.beatId,
      layerId: opts.layerId,
      obstacleLayerId: ob.layerId,
      ...(ob.partId ? { obstaclePartId: ob.partId } : {}),
      timeSec: Math.round(t * 1000) / 1000,
      penetrationM: Math.round(penetrationM * 10000) / 10000,
      modeApplied: opts.mode,
    });
  };

  /** Deepest active obstacle hit for a capsule query at (x, z, soleY). */
  const deepestHit = (x: number, z: number, minY: number): { ob: ObstacleBox; res: CapsuleHit } | null => {
    const cap: CapsuleQuery = { x, z, radiusM: opts.radiusM, minY, maxY: minY + opts.heightM };
    let hit: { ob: ObstacleBox; res: CapsuleHit } | null = null;
    for (const ob of opts.obstacles) {
      if (!obstacleActive(ob, cap, opts.stepHeightM, opts.layerId)) continue;
      const box = ob.paddingM ? inflateAabb(ob, ob.paddingM) : ob;
      const res = capsuleAabbPenetration(cap, box);
      if (res && (!hit || res.penetrationM > hit.res.penetrationM)) hit = { ob, res };
    }
    return hit;
  };

  // v0.15.03 — continuous stair climb: soleY lifts tread-by-tread from the
  // PREVIOUS resolved sole, never from an authored anchor. The window is
  // [soleY - stepDownM, soleY + stepHeightM]; a floor tread inside it is
  // stepped onto (and, via obstacleActive, never blocks horizontally),
  // while a floor taller than soleY + stepHeightM stays a sheer wall.
  // With no tread in window the authored sample minY stands (ledge drops,
  // authored descents), preserving pre-hotfix behaviour everywhere else.
  const floors = opts.obstacles.filter((o) => o.kind === 'floor' && o.layerId !== opts.layerId);
  const stepDownM = opts.stepDownM ?? 1.0;
  const groundOffsetM = opts.groundOffsetM ?? 0;
  let soleY = samples[0]?.minY ?? 0;
  const liftSoleY = (x: number, z: number, fallback: number): number => {
    let best: number | null = null;
    for (const f of floors) {
      if (x < f.min[0] || x > f.max[0] || z < f.min[2] || z > f.max[2]) continue;
      const top = f.max[1];
      if (top < soleY - stepDownM || top > soleY + opts.stepHeightM) continue;
      if (best === null || top > best) best = top;
    }
    return best === null ? fallback : best + groundOffsetM;
  };

  let halted: PathSample | null = null;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (halted) {
      resolved.push({ ...halted, t: s.t });
      continue;
    }

    if (opts.mode === 'warn') {
      // The authored path is sacred: record penetration, never move the actor.
      soleY = liftSoleY(s.x, s.z, s.minY);
      const hit = deepestHit(s.x, s.z, soleY);
      if (hit) record(hit.ob, s.t, hit.res.penetrationM);
      resolved.push({ ...s, minY: soleY });
      continue;
    }

    // stop/slide step the RESOLVED actor by the authored delta, so contact
    // persists while pressed against a face and releases only when the
    // resolved actor genuinely clears it (no authored-path tunneling).
    const prev = resolved[resolved.length - 1] ?? { ...s };
    const prevAuthored = i > 0 ? samples[i - 1] : s;
    const candX = prev.x + (s.x - prevAuthored.x);
    const candZ = prev.z + (s.z - prevAuthored.z);
    // Lift BEFORE hit-testing: climbable treads raise the sole and can
    // never push the actor back as walls (pre-hotfix order tested hits at
    // the authored snap Y, sinking the actor under the staircase).
    soleY = liftSoleY(candX, candZ, s.minY);
    const hit = deepestHit(candX, candZ, soleY);
    if (!hit) {
      resolved.push({ t: s.t, x: candX, z: candZ, minY: soleY });
      continue;
    }

    if (opts.mode === 'stop') {
      record(hit.ob, s.t, hit.res.penetrationM);
      halted = { ...prev };
      resolved.push({ ...prev, t: s.t });
      continue;
    }

    // slide: keep only the tangent component of this step's motion, then
    // run the 2-pass push-out again so corners resolve without clipping.
    record(hit.ob, s.t, hit.res.penetrationM);
    const stepX = candX - prev.x;
    const stepZ = candZ - prev.z;
    // Tangent runs either way along the face — orient it WITH the step so
    // the actor glides forward instead of backwards off the corner.
    let tx = -hit.res.pushZ;
    let tz = hit.res.pushX;
    if (stepX * tx + stepZ * tz < 0) {
      tx = -tx;
      tz = -tz;
    }
    const along = stepX * tx + stepZ * tz;
    let rx = prev.x + tx * along;
    let rz = prev.z + tz * along;
    for (let pass = 0; pass < 2; pass++) {
      const again = deepestHit(rx, rz, soleY);
      if (!again) break;
      rx += again.res.pushX * again.res.penetrationM;
      rz += again.res.pushZ * again.res.penetrationM;
    }
    soleY = liftSoleY(rx, rz, soleY);
    resolved.push({ t: s.t, x: rx, z: rz, minY: soleY });
  }
  return { resolved, collisions };
}

export interface LintBeatInput {
  beatId: string;
  layerId: string;
  durationSec: number;
  mode: ActorCollisionMode;
  radiusM: number;
  heightM: number;
  stepHeightM: number;
  obstacles: ReadonlyArray<ObstacleBox>;
  /** v0.15.03: stair-climb lift window / offset (see SimulateOptions). */
  stepDownM?: number;
  groundOffsetM?: number;
  /** Authored actor centre at time t (world XZ + sole Y). */
  sampleAt: (t: number) => { x: number; z: number; minY: number };
}

/** Sample the authored path at fixed 60 Hz micro-steps and simulate. */
export function sampleAuthoredPath(input: LintBeatInput): PathSample[] {
  const steps = Math.max(1, Math.round(input.durationSec * 60));
  const samples: PathSample[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (input.durationSec * i) / steps;
    const p = input.sampleAt(t);
    samples.push({ t, ...p });
  }
  return samples;
}

export function lintBeatActorCollisions(input: LintBeatInput): ActorCollisionEntry[] {
  if (input.mode === 'off') return [];
  const samples = sampleAuthoredPath(input);
  return simulateActorPath(samples, {
    beatId: input.beatId,
    layerId: input.layerId,
    mode: input.mode as Exclude<ActorCollisionMode, 'off'>,
    radiusM: input.radiusM,
    heightM: input.heightM,
    stepHeightM: input.stepHeightM,
    obstacles: input.obstacles,
    stepDownM: input.stepDownM,
    groundOffsetM: input.groundOffsetM,
  }).collisions;
}

// ---------------------------------------------------------------------------
// Authored-data extraction (MCP / project-JSON diagnostics — no THREE scene)
// ---------------------------------------------------------------------------

/**
 * v0.15.02 — collider boxes derive from the SAME base dimensions the mesh
 * builder constructs (`primitivePartHalfExtents` over
 * `PRIMITIVE_PART_BASE_DIMS`): a part at scale `s` renders `base·s` wide,
 * so its collider is `base·s` — never the pre-hotfix unit-box assumption
 * (`c ± s/2`) that made colliders ~40 % smaller than the visible mesh.
 * `parentPartId` chains compose exactly like the builder's part-group
 * nesting (scale · rotate · translate per node, root-last), and rotations
 * use THREE's default Euler order so a tilted slab's AABB matches
 * `Box3.setFromObject` on the built group.
 */
function partTransformChain(
  part: Group3DPart,
  byId: ReadonlyMap<string, Group3DPart>,
): Group3DPart[] {
  const chain: Group3DPart[] = [];
  const seen = new Set<string>();
  let cur: Group3DPart | undefined = part;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parentPartId ? byId.get(cur.parentPartId) : undefined;
  }
  return chain;
}

function transformPointThroughChain(
  p0: readonly [number, number, number],
  chain: readonly Group3DPart[],
): Vec3Tuple {
  let [x, y, z] = p0;
  for (const node of chain) {
    const sc = node.scale ?? [1, 1, 1];
    const r = node.rotation ?? [0, 0, 0];
    [x, y, z] = rotateVec3Euler([x * sc[0], y * sc[1], z * sc[2]], r[0], r[1], r[2]);
    const pos = node.position ?? [0, 0, 0];
    x += pos[0];
    y += pos[1];
    z += pos[2];
  }
  return [x, y, z];
}

/** v0.17 PR1: parts hidden by `visible: false` on themselves or any
 *  parentPartId ancestor. Shared by the AABB table, collision obstacles,
 *  the stage anchor resolver and the Group3D builder, so a hidden part is
 *  absent everywhere identically (Stage ≡ Export). Cycle-safe. */
export function hiddenGroup3dPartIds(parts: readonly Group3DPart[]): Set<string> {
  const byId = new Map(parts.map((q) => [q.id, q]));
  const out = new Set<string>();
  for (const part of parts) {
    const seen = new Set<string>();
    let cursor: Group3DPart | undefined = part;
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      if (cursor.visible === false) {
        out.add(part.id);
        break;
      }
      cursor = cursor.parentPartId ? byId.get(cursor.parentPartId) : undefined;
    }
  }
  return out;
}

/** Assembly-local AABB per part id (parent chains + rotations applied). */
export function authoredPartLocalBoxes(layer: StageLayer): Map<string, WorldAabb> {
  const out = new Map<string, WorldAabb>();
  const parts = layer.parts3d ?? [];
  if (!parts.length) return out;
  const hidden = hiddenGroup3dPartIds(parts);
  const byId = new Map(parts.map((q) => [q.id, q]));
  for (const part of parts) {
    if (hidden.has(part.id)) continue;
    const half = primitivePartHalfExtents(part.primitiveShape, 1);
    const chain = partTransformChain(part, byId);
    const min: Vec3Tuple = [Infinity, Infinity, Infinity];
    const max: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
    for (const cx of [-half[0], half[0]])
      for (const cy of [-half[1], half[1]])
        for (const cz of [-half[2], half[2]]) {
          const pt = transformPointThroughChain([cx, cy, cz], chain);
          for (let i = 0; i < 3; i++) {
            if (pt[i] < min[i]) min[i] = pt[i];
            if (pt[i] > max[i]) max[i] = pt[i];
          }
        }
    out.set(part.id, { min, max });
  }
  return out;
}

/** Union of a layer's authored part boxes (local units), or null when partless. */
export function authoredLayerLocalBox(layer: StageLayer): WorldAabb | null {
  if (layer.parts3d?.length) {
    let box: WorldAabb | null = null;
    for (const b of authoredPartLocalBoxes(layer).values()) {
      box = box ? unionAabb(box, b) : b;
    }
    return box;
  }
  // v0.15.02: a bare Primitive3D layer renders its canonical base primitive
  // centred on the origin — its rest box is the base dims, so placement
  // scale (`worldScaleMeters` ⇒ height) and ground snap agree with the
  // visible mesh instead of falling back to solver defaults.
  if (layer.assembly3d === 'Primitive3D') {
    const half = primitivePartHalfExtents(layer.primitiveShape, 1);
    return { min: [-half[0], -half[1], -half[2]], max: [half[0], half[1], half[2]] };
  }
  return null;
}

/**
 * Local→world scale for an authored layer. `worldScaleMeters` names the
 * resting HEIGHT in meters; when omitted the authored units already ARE
 * meters (scale 1) — matching the placement solver's fallback.
 */
export function authoredLayerWorldScale(layer: StageLayer, localBox: WorldAabb): number {
  if (layer.worldScaleMeters === undefined) return 1;
  const restHeight = Math.max(1e-6, localBox.max[1] - localBox.min[1]);
  return worldLayerScale(restHeight, layer.worldScaleMeters);
}

function toWorldBox(
  local: WorldAabb,
  origin: [number, number, number],
  scale: number,
  yawRad = 0,
): WorldAabb {
  const min: Vec3Tuple = [Infinity, Infinity, Infinity];
  const max: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  for (const lx of [local.min[0], local.max[0]])
    for (const ly of [local.min[1], local.max[1]])
      for (const lz of [local.min[2], local.max[2]]) {
        const sx = lx * scale;
        const sz = lz * scale;
        const pt: Vec3Tuple = [
          origin[0] + sx * cosY + sz * sinY,
          origin[1] + ly * scale,
          origin[2] - sx * sinY + sz * cosY,
        ];
        for (let i = 0; i < 3; i++) {
          if (pt[i] < min[i]) min[i] = pt[i];
          if (pt[i] > max[i]) max[i] = pt[i];
        }
      }
  return { min, max };
}

/** Obstacle boxes for one layer from authored data (layer collider or marked parts). */
export function authoredLayerObstacles(layer: StageLayer): ObstacleBox[] {
  const origin = layer.worldPosition ?? [0, 0, 0];
  const yawRad = ((layer.rot3dY ?? 0) * Math.PI) / 180;
  const out: ObstacleBox[] = [];
  const marked = (layer.parts3d ?? []).filter((q) => q.collider === 'solid' || q.collider === 'floor');
  if (marked.length > 0) {
    const union = authoredLayerLocalBox(layer);
    const scale = union ? authoredLayerWorldScale(layer, union) : 1;
    const boxes = authoredPartLocalBoxes(layer);
    for (const part of marked) {
      const local = boxes.get(part.id);
      if (!local) continue;
      out.push({
        ...toWorldBox(local, origin, scale, yawRad),
        layerId: layer.id,
        partId: part.id,
        kind: part.collider as 'solid' | 'floor',
        paddingM: part.colliderPaddingM ?? layer.colliderPaddingM,
      });
    }
    return out;
  }
  if ((layer.collider === 'solid' || layer.collider === 'floor') && layer.parts3d?.length) {
    const union = authoredLayerLocalBox(layer);
    if (union) {
      const scale = authoredLayerWorldScale(layer, union);
      out.push({
        ...toWorldBox(union, origin, scale, yawRad),
        layerId: layer.id,
        kind: layer.collider,
        paddingM: layer.colliderPaddingM,
      });
    }
  }
  return out;
}

/**
 * Pre-flight lint over a whole document's authored data (worldMeters beats
 * only). Pure arithmetic over pre-extracted boxes — comfortably < 2 ms for
 * authored films; feeds exported `diagnostics.actorCollisions[]` and the
 * MCP `validateMotionDoc` tool.
 */
export function lintDocActorCollisions(doc: MotionDoc): ActorCollisionEntry[] {
  const entries: ActorCollisionEntry[] = [];
  for (const beat of doc.beats as BeatNode[]) {
    if (beat.coordinateSpace !== 'worldMeters') continue;
    const obstacles: ObstacleBox[] = [];
    for (const layer of beat.layers) obstacles.push(...authoredLayerObstacles(layer));
    if (obstacles.length === 0) continue;
    const worldFloorY = beat.worldFloorY ?? 0;
    for (const layer of beat.layers) {
      const actor = layer.actorCollision;
      if (!actor || actor.mode === 'off') continue;
      const local = authoredLayerLocalBox(layer);
      const scale = local ? authoredLayerWorldScale(layer, local) : 1;
      const radiusM = actor.radiusM ?? (local ? ((local.max[0] - local.min[0]) / 2) * scale : 0.3);
      const heightM = actor.heightM ?? (local ? (local.max[1] - local.min[1]) * scale : 1.7);
      const origin = layer.worldPosition ?? [0, 0, 0];
      const yawRad = ((layer.rot3dY ?? 0) * Math.PI) / 180;
      const cosY = Math.cos(yawRad);
      const sinY = Math.sin(yawRad);
      const lut = layer.splinePath3dPoints?.length
        ? buildSplineArcLut(layer.splinePath3dPoints)
        : null;
      const durationSec = layer.splinePath3dDurationSec ?? beat.durationSec ?? 4;
      const sampleAt = (t: number) => {
        if (!lut) return { x: origin[0], z: origin[2], minY: worldFloorY };
        // v0.15.03: lint only runs on worldMeters beats, where spline
        // points are unscaled world meters — arc length and offsets are
        // true meters regardless of the actor's worldScaleMeters scale.
        const kin = evaluateWalkKinematics({
          lut,
          durationSec,
          timeSec: t,
          strideLengthM: layer.walkDriver3d?.strideLengthM ?? 1,
          metersPerUnit: 1,
        });
        const lx = kin.position.x;
        const lz = kin.position.z;
        return {
          x: origin[0] + lx * cosY + lz * sinY,
          z: origin[2] - lx * sinY + lz * cosY,
          minY: worldFloorY,
        };
      };
      entries.push(
        ...lintBeatActorCollisions({
          beatId: beat.id,
          layerId: layer.id,
          durationSec: beat.durationSec ?? 4,
          mode: actor.mode,
          radiusM,
          heightM,
          stepHeightM: actor.stepHeightM ?? 0.28,
          obstacles,
          stepDownM: 1.0,
          groundOffsetM: layer.groundOffsetM ?? 0,
          sampleAt,
        }),
      );
    }
  }
  return entries;
}

/**
 * v0.15.02 — Pack-aware lint: hydrate `assetRef`s against the installed
 * registry and expand `thingInstance`s BEFORE extracting colliders, so a
 * Pack environment's `setGroup3dParts` floor/solid parts (and a Pack
 * actor's authored capsule) are always evaluated exactly as rendered.
 * Raw-Pack docs previously linted as collider-free (`diagnostics
 * .actorCollisions[]` stayed empty while the actor walked through walls).
 */
export function lintDocActorCollisionsHydrated(
  doc: MotionDoc,
  registry: PackRegistry,
): ActorCollisionEntry[] {
  const hydrated = resolveThingInstancesDoc(hydrateDocForRender(doc, registry).doc);
  return lintDocActorCollisions(hydrated);
}
