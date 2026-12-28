/**
 * v0.15.0 Phase 0 (§B.1) — shared world-space grounding solver.
 *
 * Pure functions over plain `[x, y, z]` tuples (no THREE scene access), so
 * the Live Stage, the MP4/storyboard exporters and the headless CLI all
 * evaluate the exact same transform and `groundSnap` result at every `t`.
 * THREE-side glue measures rest boxes and extracts floor AABBs into this
 * vocabulary; this module never mutates its inputs.
 */

export type Vec3Tuple = [number, number, number];

export interface WorldAabb {
  min: Vec3Tuple;
  max: Vec3Tuple;
}

export function aabbFromCenterHalf(center: Vec3Tuple, half: Vec3Tuple): WorldAabb {
  return {
    min: [center[0] - half[0], center[1] - half[1], center[2] - half[2]],
    max: [center[0] + half[0], center[1] + half[1], center[2] + half[2]],
  };
}

export function inflateAabb(box: WorldAabb, padM: number): WorldAabb {
  const p = Math.max(0, padM);
  return {
    min: [box.min[0] - p, box.min[1] - p, box.min[2] - p],
    max: [box.max[0] + p, box.max[1] + p, box.max[2] + p],
  };
}

export function unionAabb(a: WorldAabb, b: WorldAabb): WorldAabb {
  return {
    min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1]), Math.min(a.min[2], b.min[2])],
    max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1]), Math.max(a.max[2], b.max[2])],
  };
}

/** Uniform scale that makes a resting local height match `worldScaleMeters`. */
export function worldLayerScale(restHeightLocal: number, worldScaleMeters: number): number {
  if (!Number.isFinite(restHeightLocal) || restHeightLocal <= 0) return 1;
  if (!Number.isFinite(worldScaleMeters) || worldScaleMeters <= 0) return 1;
  return worldScaleMeters / restHeightLocal;
}

/**
 * Deterministic vertical raycast against floor AABBs: the highest floor top
 * containing `(x, z)` whose surface lies within `[fromY - stepDownM,
 * fromY + stepUpM]`. Falls back to `fallbackY` (the beat's `worldFloorY`)
 * when no floor collider lies underneath.
 */
export function resolveFloorSurfaceY(
  floors: ReadonlyArray<WorldAabb>,
  x: number,
  z: number,
  fromY: number,
  stepUpM: number,
  stepDownM: number,
  fallbackY: number,
): number {
  let best: number | null = null;
  for (const box of floors) {
    if (x < box.min[0] || x > box.max[0] || z < box.min[2] || z > box.max[2]) continue;
    const top = box.max[1];
    if (top < fromY - stepDownM || top > fromY + stepUpM) continue;
    if (best === null || top > best) best = top;
  }
  return best ?? fallbackY;
}

export interface GroundSnapResult {
  /** Origin Y the layer group should be placed at (world meters). */
  originY: number;
  /** Floor surface Y the soles rest on. */
  surfaceY: number;
  /** False when `mode` is 'off' (originY is the authored anchor Y). */
  snapped: boolean;
}

export interface GroundSnapInput {
  mode: 'off' | 'floorPlane' | 'surfaceRaycast';
  /** Floor collider AABBs in world meters (surfaceRaycast only). */
  floors: ReadonlyArray<WorldAabb>;
  /** Actor world X/Z at evaluation time. */
  x: number;
  z: number;
  /** Authored anchor Y (worldPosition[1]) — the raycast origin reference. */
  anchorY: number;
  /** Rest-pose bbox minimum Y in the asset's local units (foot soles). */
  restMinYLocal: number;
  /** Local→world uniform scale for this layer. */
  scale: number;
  worldFloorY: number;
  groundOffsetM?: number;
  stepUpM?: number;
  stepDownM?: number;
}

/**
 * Resolve the placed origin Y for one layer.
 * - `off`: authored anchor Y, untouched.
 * - `floorPlane`: soles flush at `worldFloorY + groundOffsetM`.
 * - `surfaceRaycast`: deterministic downward ray against `collider:'floor'`
 *   boxes; soles flush at the hit surface (+ groundOffsetM), falling back
 *   to the floor plane when nothing is underneath.
 */
export function resolveGroundSnapY(input: GroundSnapInput): GroundSnapResult {
  if (input.mode === 'off') {
    return { originY: input.anchorY, surfaceY: input.anchorY + input.restMinYLocal * input.scale, snapped: false };
  }
  const offset = input.groundOffsetM ?? 0;
  if (input.mode === 'floorPlane') {
    const surfaceY = input.worldFloorY + offset;
    return { originY: surfaceY - input.restMinYLocal * input.scale, surfaceY, snapped: true };
  }
  const stepUpM = input.stepUpM ?? 0.5;
  const stepDownM = input.stepDownM ?? 1.0;
  const soleApproxY = input.anchorY + input.restMinYLocal * input.scale;
  const surfaceY =
    resolveFloorSurfaceY(input.floors, input.x, input.z, soleApproxY, stepUpM, stepDownM, input.worldFloorY) + offset;
  return { originY: surfaceY - input.restMinYLocal * input.scale, surfaceY, snapped: true };
}
