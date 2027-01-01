/**
 * v0.16.1 (Living 2.5D Phase 2): deterministic grid triangulation for rig2d
 * parts. An S x S quad grid over the part bounds rect (2 * S^2 triangles),
 * with UVs spanning [0, 1]^2 so the rendered part texture maps 1:1 onto the
 * rest-pose bounds. Pure function — identical input, identical mesh.
 */

export interface PartMesh {
  /** Rest-pose vertex positions in rig viewBox coordinates (x, y pairs). */
  positions: Float32Array;
  /** Per-vertex UV in [0, 1]^2 (u across bounds width, v across height). */
  uvs: Float32Array;
  /** Triangle indices (3 per triangle). */
  indices: Uint16Array;
}

// v0.16.07: topology cache. The rest-pose mesh (positions/uvs/indices)
// is a pure function of bounds+subdivision and time-invariant — Stage
// evaluation previously reallocated these arrays for every part on every
// frame. Callers treat PartMesh as read-only (deformation writes into a
// separate array), so sharing the cached instance is safe.
const meshTopologyCache = new Map<string, PartMesh>();
const MESH_TOPOLOGY_CACHE_MAX = 128;

export function triangulatePartBounds(
  bounds: readonly [number, number, number, number],
  subdivision: number,
): PartMesh {
  const [bx, by, bw, bh] = bounds;
  const s = Math.max(1, Math.min(16, Math.round(subdivision) || 1));
  const cacheKey = `${bx},${by},${bw},${bh}|${s}`;
  const hit = meshTopologyCache.get(cacheKey);
  if (hit) {
    // Refresh LRU order on hit.
    meshTopologyCache.delete(cacheKey);
    meshTopologyCache.set(cacheKey, hit);
    return hit;
  }
  const cols = s + 1;
  const positions = new Float32Array(cols * cols * 2);
  const uvs = new Float32Array(cols * cols * 2);
  for (let r = 0; r <= s; r++) {
    for (let c = 0; c <= s; c++) {
      const i = r * cols + c;
      const u = c / s;
      const v = r / s;
      positions[i * 2] = bx + u * bw;
      positions[i * 2 + 1] = by + v * bh;
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
  }
  const indices = new Uint16Array(s * s * 6);
  let k = 0;
  for (let r = 0; r < s; r++) {
    for (let c = 0; c < s; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices[k++] = a;
      indices[k++] = d;
      indices[k++] = b;
      indices[k++] = b;
      indices[k++] = d;
      indices[k++] = e;
    }
  }
  const mesh: PartMesh = { positions, uvs, indices };
  meshTopologyCache.set(cacheKey, mesh);
  if (meshTopologyCache.size > MESH_TOPOLOGY_CACHE_MAX) {
    const oldest = meshTopologyCache.keys().next().value;
    if (oldest) meshTopologyCache.delete(oldest);
  }
  return mesh;
}
