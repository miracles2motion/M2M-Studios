/**
 * Wave 3B §2 — draw-call collapsing helpers (gate W3-G3).
 *
 * Three pure/structural mechanisms live here so the Stage and the MP4 export
 * share them and Vitest can exercise the planning logic without a GL context:
 *
 *  1. `MICRO_PART_RATIO` — a part smaller than 2.5% of the assembly's largest
 *     extent never casts a shadow and never keeps a transmission material
 *     (both would cost a whole extra render pass for an unreadable detail).
 *  2. `planPartBatches` — groups parts that share an identical material so
 *     they can collapse into ONE `BatchedMesh` draw.
 *  3. `createParametricInstances` / `createParametricBatch` — the three.js
 *     adapters. `array` / `radial` instance their base solid instead of
 *     baking N copies of triangles.
 */
import * as THREE from 'three';

/** Parts below this fraction of the assembly's max extent are "micro". */
export const MICRO_PART_RATIO = 0.025;
/** Minimum same-material parts before a BatchedMesh is worth building. */
export const MIN_BATCH_PARTS = 3;

/**
 * Identity of a material for sharing/batching. Only materials WITHOUT a
 * procedural-PBR pattern qualify (those carry a per-geometry bbox uniform).
 */
export function materialSignature(m: THREE.Material): string {
  const p = m as THREE.MeshPhysicalMaterial;
  const userData = Object.keys(p.userData)
    .sort()
    .map((k) => `${k}=${String(p.userData[k])}`)
    .join(',');
  return [
    m.type,
    m.name,
    p.color.getHexString(),
    p.metalness.toFixed(4),
    p.roughness.toFixed(4),
    p.clearcoat.toFixed(4),
    p.transmission.toFixed(4),
    p.emissive.getHexString(),
    p.emissiveIntensity.toFixed(4),
    p.opacity.toFixed(4),
    p.transparent ? 1 : 0,
    p.side,
    p.ior.toFixed(4),
    p.anisotropy.toFixed(4),
    userData,
  ].join('|');
}

/** True when a material may be shared across parts (no per-geometry uniforms). */
export function isShareableMaterial(m: THREE.Material): boolean {
  return !(m as THREE.MeshPhysicalMaterial).userData?.m2mProceduralPbr;
}

/**
 * Groups part indices that may collapse into one `BatchedMesh` — one group
 * per distinct material signature, each with at least `MIN_BATCH_PARTS`
 * members. Order is stable (first-appearance), so output is deterministic.
 */
export function planPartBatches(signatures: readonly string[]): number[][] {
  const bySig = new Map<string, number[]>();
  signatures.forEach((sig, index) => {
    const list = bySig.get(sig);
    if (list) list.push(index);
    else bySig.set(sig, [index]);
  });
  const out: number[][] = [];
  for (const list of bySig.values()) if (list.length >= MIN_BATCH_PARTS) out.push(list);
  return out;
}

const IDENTITY = new THREE.Matrix4();

/** Z-up -> Y-up bake (det +1), used to conjugate instance transforms. */
const Y_UP = new THREE.Matrix4().set(
  1, 0, 0, 0,
  0, 0, 1, 0,
  0, -1, 0, 0,
  0, 0, 0, 1
);
const Y_UP_INV = Y_UP.clone().transpose();

export interface ParametricPartGeometry {
  name: string;
  geo: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
}

/**
 * Draws `matrices` (row-agnostic column-major 4x4s, Z-up DSL space) of one
 * base solid as a single `InstancedMesh`. The transforms are conjugated by
 * the Y-up bake so instances land where the union mesh used to be.
 */
export function createParametricInstances(
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: Float32Array
): THREE.InstancedMesh {
  const count = Math.max(1, Math.floor(matrices.length / 16));
  const inst = new THREE.InstancedMesh(geo, material, count);
  const tmp = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    tmp.fromArray(matrices, i * 16);
    tmp.premultiply(Y_UP).multiply(Y_UP_INV);
    inst.setMatrixAt(i, tmp);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  inst.computeBoundingBox();
  return inst;
}

/**
 * Collapses same-material rigid parts into ONE `BatchedMesh`. Returns null
 * when the batch cannot be built (too few members, or a geometry without the
 * position attribute) so the caller falls back to plain meshes.
 */
export function createParametricBatch(members: readonly ParametricPartGeometry[]): THREE.BatchedMesh | null {
  if (members.length < MIN_BATCH_PARTS) return null;
  let maxVertices = 0;
  let maxIndices = 0;
  for (const m of members) {
    if (!m.geo.getAttribute('position')) return null;
    maxVertices += m.geo.getAttribute('position').count;
    maxIndices += m.geo.getIndex()?.count ?? 0;
  }
  // Non-indexed geometries are valid BatchedMesh inputs (v0.15.03).
  if (maxVertices === 0) return null;
  const batch = new THREE.BatchedMesh(members.length, maxVertices, Math.max(1, maxIndices), members[0].material);
  batch.name = 'parametric-script3d-batch';
  batch.castShadow = members[0].castShadow;
  batch.receiveShadow = members[0].receiveShadow;
  const names: string[] = [];
  for (const m of members) {
    const geometryId = batch.addGeometry(m.geo);
    const instanceId = batch.addInstance(geometryId);
    batch.setMatrixAt(instanceId, IDENTITY);
    names.push(m.name);
  }
  // Parts keep their identity for diagnostics; glbNodeOverrides parts are
  // excluded from batching so explode/spin still resolves by child name.
  batch.userData.batchedParts = names;
  batch.computeBoundingSphere();
  return batch;
}


/* ==========================================================================
   v0.14.9 (Fix 3) — native Group3D draw-call batching.
   Wave 3B taught ParametricScript3D to instance/batch; the same rules now
   apply to Group3D assemblies (watch screws, lugs, collars, radial markers).
   ========================================================================== */

export interface StaticBatchEntry {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Mesh transform relative to the batch's parent (assembly frame). */
  matrix: THREE.Matrix4;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  source: THREE.Mesh;
}

/**
 * Collapses ≥ MIN_BATCH_PARTS rigid, same-material Group3D parts into ONE
 * `BatchedMesh`. Returns null (caller keeps the plain meshes) when the batch
 * is not worth it — too few members or a mixed material set.
 */
export function batchStaticGroupParts(entries: readonly StaticBatchEntry[]): THREE.BatchedMesh | null {
  if (entries.length < MIN_BATCH_PARTS) return null;
  const material = entries[0].material;
  for (const e of entries) if (e.material !== material) return null;
  let maxVertices = 0;
  let maxIndices = 0;
  for (const e of entries) {
    const pos = e.geometry.getAttribute('position');
    if (!pos) return null;
    maxVertices += pos.count;
    maxIndices += e.geometry.getIndex()?.count ?? 0;
  }
  // v0.15.03: non-indexed geometries (RoundedBoxGeometry) are valid
  // BatchedMesh inputs — only an empty vertex set is a hard bail.
  if (maxVertices === 0) return null;
  const batch = new THREE.BatchedMesh(entries.length, maxVertices, Math.max(1, maxIndices), material);
  batch.name = 'group3d-static-batch';
  batch.castShadow = entries[0].castShadow;
  batch.receiveShadow = entries[0].receiveShadow;
  const partIds: string[] = [];
  for (const e of entries) {
    const geometryId = batch.addGeometry(e.geometry);
    const instanceId = batch.addInstance(geometryId);
    batch.setMatrixAt(instanceId, e.matrix);
    if (e.source.userData.groupPartId) partIds.push(String(e.source.userData.groupPartId));
  }
  // Fades / point weights stay addressable by original part id.
  batch.userData.batchedParts = partIds;
  batch.userData.sourceMeshes = entries.map((e) => e.source);
  batch.computeBoundingSphere();
  return batch;
}
