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
/**
 * v0.15.02 — the ONE canonical table of Primitive3D part base dimensions.
 *
 * `proceduralForeground3d.getPrimitiveGeometry` lives on the render side
 * (its `torusKnotGeometry` helper is defined beside it) and imports this
 * table; the collider extractor imports the same table. Part of the
 * parity the hotfix guarantees: rendered surfaces and collision AABBs are
 * the same geometry, so they agree to sub-millimetre precision.
 */
export const PRIMITIVE_PART_BASE_DIMS: Readonly<Record<string, readonly [number, number, number]>> = {
  roundedCube: [1.68, 1.68, 1.68],
  sphere: [1.68, 1.68, 1.68],
  // PlaneGeometry is flat; 0.015 is the decal lift the builder has always
  // used, kept so face decals sit exactly where they did.
  plane: [1.65, 1.65, 0.015],
  // CylinderGeometry(0.78, 0.78, 1.46) — radius-derived, not the old decal dims.
  cylinder: [1.56, 1.46, 1.56],
  coin: [1.72, 1.72, 0.22],
  // TorusGeometry(0.61, 0.17): outer diameter 1.56, tube depth 0.34.
  torus: [1.56, 1.56, 0.34],
  torusKnot: [1.68, 1.68, 1.68],
  // CapsuleGeometry(0.52, 0.78): width 1.04, total height 0.78 + 2·0.52 = 1.82.
  capsule: [1.04, 1.82, 1.04],
  phone: [0.96, 1.76, 0.16],
};

/** Base [w,h,d] for one part shape tag; new tags fall back to the roundedCube. */
export function primitivePartBaseDims(
  shape: string | null | undefined,
): readonly [number, number, number] {
  return PRIMITIVE_PART_BASE_DIMS[shape ?? ''] ?? PRIMITIVE_PART_BASE_DIMS.roundedCube;
}

/** Half-extents of a part whose authoring shape is `shape` at `scale`. */
export function primitivePartHalfExtents(
  shape: string | null | undefined,
  scale: number,
): Vec3Tuple {
  const [w, h, d] = primitivePartBaseDims(shape);
  return [(w * scale) / 2, (h * scale) / 2, (d * scale) / 2];
}

/**
 * Rotate a vector by Euler angles (degrees) in THREE's default 'XYZ' order
 * (q = qx·qy·qz, so Z applies first). Single-axis cases are unambiguous;
 * multi-axis authored parts match `Box3.setFromObject` on the built mesh.
 */
export function rotateVec3Euler(
  v: readonly [number, number, number],
  rxDeg = 0,
  ryDeg = 0,
  rzDeg = 0,
): Vec3Tuple {
  let [x, y, z] = v;
  if (rzDeg) {
    const a = (rzDeg * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const nx = x * c - y * sn;
    const ny = x * sn + y * c;
    x = nx;
    y = ny;
  }
  if (ryDeg) {
    const a = (ryDeg * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const nx = x * c + z * sn;
    const nz = -x * sn + z * c;
    x = nx;
    z = nz;
  }
  if (rxDeg) {
    const a = (rxDeg * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const ny = y * c - z * sn;
    const nz = y * sn + z * c;
    y = ny;
    z = nz;
  }
  return [x, y, z];
}

/** AABB of `box` after rotating all 8 corners about `center` (Euler XYZ). */
export function rotateAabbAroundCenter(
  box: WorldAabb,
  center: Vec3Tuple,
  rxDeg = 0,
  ryDeg = 0,
  rzDeg = 0,
): WorldAabb {
  if (!rxDeg && !ryDeg && !rzDeg) return box;
  const min: Vec3Tuple = [Infinity, Infinity, Infinity];
  const max: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
  for (const cx of [box.min[0], box.max[0]])
    for (const cy of [box.min[1], box.max[1]])
      for (const cz of [box.min[2], box.max[2]]) {
        const r = rotateVec3Euler(
          [cx - center[0], cy - center[1], cz - center[2]],
          rxDeg,
          ryDeg,
          rzDeg,
        );
        for (let i = 0; i < 3; i++) {
          const v = center[i] + r[i];
          if (v < min[i]) min[i] = v;
          if (v > max[i]) max[i] = v;
        }
      }
  return { min, max };
}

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
