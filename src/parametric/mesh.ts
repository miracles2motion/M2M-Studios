/**
 * v0.14.1 (Wave 2 / spec 2.2–2.3): canonical triangle-soup core for the
 * parametric kernel. Geometry is METRES / Z-UP (Bob conventions); the Y-up
 * conversion `(x, z, -y)` happens only at the Three.js / GLB boundary.
 *
 * Contracts ported verbatim from bob-pack-2-engine-internals.txt:
 *  - 2.4 is_closed: pack(a,b) = a*2^32 + b (directed u64 edge), sort,
 *    no duplicate directed edge, flip(e) present for every key, no self edge.
 *  - 2.5 weld: eps = 1e-7 * bbox_diag (RELATIVE — no absolute floor),
 *    spatial hash, 3x3x3 probe, first vertex of a close group wins.
 *  - 2.8 shade: per-vertex union-find over incident triangles joined when
 *    they share an edge AND dot(n1,n2) >= cos(smoothDeg) (either area
 *    <= 1e-300 => treated flat / not joined); per group accumulate
 *    face_normal * (face_area * angle_at_vertex), angle = atan2(|e1 x e2|,
 *    e1.e2); smooth <= 0 => flat face normals.
 */

export interface SolidMesh {
  /** xyz triples, metres, Z-up. */
  positions: Float32Array;
  /** Triangle corner indices. */
  indices: Uint32Array;
}

export interface ShadedMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export const U32 = 4294967296;
/** Float64 u64 packing is exact while vertex indices stay below 2^21. */
const EXACT_PACK_MAX_VERTS = 1 << 21;

export function vertexCount(m: SolidMesh): number {
  return m.positions.length / 3;
}

export function triangleCount(m: SolidMesh): number {
  return m.indices.length / 3;
}

// ---------------------------------------------------------------------------
// 2.4 is_closed (u64 directed-edge contract)
// ---------------------------------------------------------------------------

/**
 * Exact Bob is_closed: every corner in range, no directed edge twice,
 * every edge paired with its reverse, no self edges.
 */
export function isClosed(m: SolidMesh): boolean {
  const nv = vertexCount(m);
  const idx = m.indices;
  if (idx.length === 0 || idx.length % 3 !== 0) return false;
  const exact = nv < EXACT_PACK_MAX_VERTS;
  const keys = new Array<number | bigint>(idx.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t];
    const b = idx[t + 1];
    const c = idx[t + 2];
    if (a >= nv || b >= nv || c >= nv) return false;
    if (exact) {
      keys[t] = a * U32 + b;
      keys[t + 1] = b * U32 + c;
      keys[t + 2] = c * U32 + a;
    } else {
      keys[t] = (BigInt(a) << 32n) | BigInt(b);
      keys[t + 1] = (BigInt(b) << 32n) | BigInt(c);
      keys[t + 2] = (BigInt(c) << 32n) | BigInt(a);
    }
  }
  // numeric sort (default Array.sort is lexicographic — breaks binary search)
  keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (let i = 1; i < keys.length; i++) {
    if (keys[i] === keys[i - 1]) return false; // directed edge twice
  }
  // every key's flip must be present (binary search), no self edges
  if (exact) {
    const arr = keys as number[];
    for (let i = 0; i < arr.length; i++) {
      const en = arr[i];
      const flip = (en % U32) * U32 + Math.floor(en / U32);
      if (flip === en) return false; // self edge (a === b)
      let lo = 0;
      let hi = arr.length - 1;
      let found = false;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const v = arr[mid];
        if (v === flip) {
          found = true;
          break;
        }
        if (v < flip) lo = mid + 1;
        else hi = mid - 1;
      }
      if (!found) return false;
    }
  } else {
    const arr = keys as bigint[];
    for (let i = 0; i < arr.length; i++) {
      const en = arr[i];
      const flip = ((en & 0xffffffffn) << 32n) | (en >> 32n);
      if (flip === en) return false;
      let lo = 0n;
      let hi = BigInt(arr.length - 1);
      let found = false;
      while (lo <= hi) {
        const midNum = Number((lo + hi) >> 1n);
        const v = arr[midNum];
        if (v === flip) {
          found = true;
          break;
        }
        if (v < flip) lo = (lo + hi >> 1n) + 1n;
        else hi = (lo + hi >> 1n) - 1n;
      }
      if (!found) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// 2.5 weld (eps = 1e-7 * bbox_diag, spatial hash, first-wins)
// ---------------------------------------------------------------------------

export function bboxOf(m: SolidMesh): { min: [number, number, number]; max: [number, number, number] } {
  const p = m.positions;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = p[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  if (p.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

export function bboxDiag(m: SolidMesh): number {
  const { min, max } = bboxOf(m);
  const dx = max[0] - min[0];
  const dy = max[1] - min[1];
  const dz = max[2] - min[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function weld(m: SolidMesh, eps?: number): SolidMesh {
  const nv = vertexCount(m);
  if (nv === 0) return m;
  const e = eps ?? 1e-7 * bboxDiag(m);
  const cell = Math.max(e * 4, 1e-12);
  const inv = 1 / cell;
  const grid = new Map<string, number[]>();
  const keyOf = (x: number, y: number, z: number): string =>
    `${Math.floor(x * inv)},${Math.floor(y * inv)},${Math.floor(z * inv)}`;
  const remap = new Int32Array(nv);
  const kept: number[] = []; // original indices of kept vertices
  const p = m.positions;
  const eps2 = e * e;
  for (let i = 0; i < nv; i++) {
    const x = p[i * 3];
    const y = p[i * 3 + 1];
    const z = p[i * 3 + 2];
    const cx = Math.floor(x * inv);
    const cy = Math.floor(y * inv);
    const cz = Math.floor(z * inv);
    let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++) {
      for (let dy = -1; dy <= 1 && found < 0; dy++) {
        for (let dz = -1; dz <= 1 && found < 0; dz++) {
          const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!bucket) continue;
          for (const j of bucket) {
            const jx = p[j * 3];
            const jy = p[j * 3 + 1];
            const jz = p[j * 3 + 2];
            const ddx = jx - x;
            const ddy = jy - y;
            const ddz = jz - z;
            if (ddx * ddx + ddy * ddy + ddz * ddz <= eps2) {
              found = j;
              break;
            }
          }
        }
      }
    }
    if (found >= 0) {
      remap[i] = remap[found];
    } else {
      const newIdx = kept.length;
      kept.push(i);
      remap[i] = newIdx;
      const k = keyOf(x, y, z);
      const bucket = grid.get(k);
      if (bucket) bucket.push(i);
      else grid.set(k, [i]);
    }
  }
  // rebuild positions for kept vertices
  const outPos = new Float32Array(kept.length * 3);
  for (let n = 0; n < kept.length; n++) {
    const src = kept[n] * 3;
    outPos[n * 3] = p[src];
    outPos[n * 3 + 1] = p[src + 1];
    outPos[n * 3 + 2] = p[src + 2];
  }
  // remap faces, drop degenerates (consecutive + wrap duplicates)
  const outIdx: number[] = [];
  const idx = m.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const a = remap[idx[t]];
    const b = remap[idx[t + 1]];
    const c = remap[idx[t + 2]];
    if (a === b || b === c || c === a) continue;
    outIdx.push(a, b, c);
  }
  return { positions: outPos, indices: new Uint32Array(outIdx) };
}

// ---------------------------------------------------------------------------
// 2.8 shade (crease-aware area x angle weighted smooth normals)
// ---------------------------------------------------------------------------

const DEGENERATE_AREA = 1e-300;

function triNormalAndArea(
  p: Float32Array,
  a: number,
  b: number,
  c: number
): { nx: number; ny: number; nz: number; area: number } {
  const ax = p[a * 3];
  const ay = p[a * 3 + 1];
  const az = p[a * 3 + 2];
  const bx = p[b * 3];
  const by = p[b * 3 + 1];
  const bz = p[b * 3 + 2];
  const cx = p[c * 3];
  const cy = p[c * 3 + 1];
  const cz = p[c * 3 + 2];
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
  const area = len * 0.5;
  if (len === 0) return { nx: 0, ny: 0, nz: 0, area: 0 };
  return { nx: nx / len, ny: ny / len, nz: nz / len, area };
}

/**
 * Crease-aware smooth normals. Returns a split-vertex indexed mesh: vertices
 * are duplicated per smoothing group so creases stay hard. `smoothDeg <= 0`
 * yields flat per-face normals (fully split).
 */
export function shade(m: SolidMesh, smoothDeg: number): ShadedMesh {
  const p = m.positions;
  const idx = m.indices;
  const triCount = idx.length / 3;
  const cosThreshold = Math.cos((Math.max(smoothDeg, 0) * Math.PI) / 180);
  const faceData = new Array<{ nx: number; ny: number; nz: number; area: number }>(triCount);
  for (let t = 0; t < triCount; t++) {
    faceData[t] = triNormalAndArea(p, idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
  }

  // incident triangles per vertex
  const incident = new Map<number, number[]>();
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      const list = incident.get(v);
      if (list) list.push(t);
      else incident.set(v, [t]);
    }
  }

  // per-vertex: resolved normal for EVERY incident triangle (v -> t -> n)
  const resolved = new Map<number, Map<number, [number, number, number]>>();

  for (const [v, tris] of incident) {
    // union-find over incident triangles; only PAIRS THAT SHARE AN EDGE at v
    // are candidates (edge-owner map => O(tris), not O(tris^2)).
    const parent = new Map<number, number>();
    const find = (x: number): number => {
      let r = x;
      while (parent.get(r) !== r) r = parent.get(r)!;
      let cur = x;
      while (parent.get(cur) !== cur) {
        const next = parent.get(cur)!;
        parent.set(cur, r);
        cur = next;
      }
      return r;
    };
    for (const t of tris) parent.set(t, t);

    if (smoothDeg > 0) {
      // undirected edge (min*2^32+max) -> owner triangles
      const owners = new Map<number, number[]>();
      for (const t of tris) {
        for (let k = 0; k < 3; k++) {
          const a = idx[t * 3 + k];
          if (a !== v) continue;
          const b = idx[t * 3 + ((k + 1) % 3)];
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          const key = lo * U32 + hi; // exact for verts < 2^21 (guard below)
          const list = owners.get(key);
          if (list) list.push(t);
          else owners.set(key, [t]);
        }
      }
      for (const pair of owners.values()) {
        if (pair.length < 2) continue;
        const t1 = pair[0];
        for (let j = 1; j < pair.length; j++) {
          const t2 = pair[j];
          const f1 = faceData[t1];
          const f2 = faceData[t2];
          if (f1.area <= DEGENERATE_AREA || f2.area <= DEGENERATE_AREA) continue;
          const dot = f1.nx * f2.nx + f1.ny * f2.ny + f1.nz * f2.nz;
          if (dot >= cosThreshold) {
            const r1 = find(t1);
            const r2 = find(t2);
            if (r1 !== r2) parent.set(r1, r2);
          }
        }
      }
    }

    // accumulate face_normal * (face_area * angle_at_vertex) per group
    const acc = new Map<number, [number, number, number]>();
    for (const t of tris) {
      const root = find(t);
      const f = faceData[t];
      const c0 = idx[t * 3];
      const c1 = idx[t * 3 + 1];
      const c2 = idx[t * 3 + 2];
      const o0 = c0 === v ? (c1 === v ? c2 : c1) : c0 === v ? c2 : c0; // unused guard
      void o0;
      const others: number[] = [];
      if (c0 !== v) others.push(c0);
      if (c1 !== v) others.push(c1);
      if (c2 !== v) others.push(c2);
      if (others.length !== 2) continue;
      const e1x = p[others[0] * 3] - p[v * 3];
      const e1y = p[others[0] * 3 + 1] - p[v * 3 + 1];
      const e1z = p[others[0] * 3 + 2] - p[v * 3 + 2];
      const e2x = p[others[1] * 3] - p[v * 3];
      const e2y = p[others[1] * 3 + 1] - p[v * 3 + 1];
      const e2z = p[others[1] * 3 + 2] - p[v * 3 + 2];
      const cx = e1y * e2z - e1z * e2y;
      const cy = e1z * e2x - e1x * e2z;
      const cz = e1x * e2y - e1y * e2x;
      const crossLen = Math.sqrt(cx * cx + cy * cy + cz * cz);
      const dotE = e1x * e2x + e1y * e2y + e1z * e2z;
      const angle = Math.atan2(crossLen, dotE);
      const w = f.area * angle;
      const a = acc.get(root) ?? [0, 0, 0];
      a[0] += f.nx * w;
      a[1] += f.ny * w;
      a[2] += f.nz * w;
      acc.set(root, a);
    }

    const byTri = new Map<number, [number, number, number]>();
    for (const t of tris) {
      const root = find(t);
      const a = acc.get(root) ?? [faceData[t].nx, faceData[t].ny, faceData[t].nz];
      const len = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
      byTri.set(t, len > 0 ? [a[0] / len, a[1] / len, a[2] / len] : [0, 0, 1]);
    }
    resolved.set(v, byTri);
  }

  // emit fully split corners (crease-safe for GLB / three.js)
  const posOut = new Float32Array(triCount * 9);
  const normalsOut = new Float32Array(triCount * 9);
  const idxOut = new Uint32Array(triCount * 3);
  let next = 0;
  for (let t = 0; t < triCount; t++) {
    const f = faceData[t];
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      const n = (smoothDeg > 0 ? resolved.get(v)?.get(t) : undefined) ?? [f.nx, f.ny, f.nz];
      posOut[next * 3] = p[v * 3];
      posOut[next * 3 + 1] = p[v * 3 + 1];
      posOut[next * 3 + 2] = p[v * 3 + 2];
      normalsOut[next * 3] = n[0];
      normalsOut[next * 3 + 1] = n[1];
      normalsOut[next * 3 + 2] = n[2];
      idxOut[next] = next;
      next++;
    }
  }
  return { positions: posOut, normals: normalsOut, indices: idxOut };
}

// ---------------------------------------------------------------------------
// volume / orient / transform
// ---------------------------------------------------------------------------

/** Signed volume via divergence theorem (positive => outward winding). */
export function signedVolume(m: SolidMesh): number {
  const p = m.positions;
  const idx = m.indices;
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3;
    const b = idx[t + 1] * 3;
    const c = idx[t + 2] * 3;
    const ax = p[a];
    const ay = p[a + 1];
    const az = p[a + 2];
    const bx = p[b];
    const by = p[b + 1];
    const bz = p[b + 2];
    const cx = p[c];
    const cy = p[c + 1];
    const cz = p[c + 2];
    vol += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return vol / 6;
}

/** Flip all faces when the signed volume is negative (Bob orient()). */
export function orient(m: SolidMesh): SolidMesh {
  if (signedVolume(m) >= 0) return m;
  const flipped = new Uint32Array(m.indices.length);
  for (let t = 0; t < m.indices.length; t += 3) {
    flipped[t] = m.indices[t];
    flipped[t + 1] = m.indices[t + 2];
    flipped[t + 2] = m.indices[t + 1];
  }
  return { positions: m.positions, indices: flipped };
}

/** Column-major 4x4 (three.js convention). */
export type Mat4 = Float64Array;

export function identityMat4(): Mat4 {
  const out = new Float64Array(16);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

export function translationMat4(x: number, y: number, z: number): Mat4 {
  const out = identityMat4();
  out[12] = x;
  out[13] = y;
  out[14] = z;
  return out;
}

/** Euler DEGREES, extrinsic XYZ (X applied first, then Y, then Z). */
export function rotationMat4(rx: number, ry: number, rz: number): Mat4 {
  const deg = Math.PI / 180;
  const cx = Math.cos(rx * deg);
  const sx = Math.sin(rx * deg);
  const cy = Math.cos(ry * deg);
  const sy = Math.sin(ry * deg);
  const cz = Math.cos(rz * deg);
  const sz = Math.sin(rz * deg);
  // R = Rz * Ry * Rx (column-vector: v' = R v)
  const m = new Float64Array(16);
  m[0] = cz * cy;
  m[1] = sz * cy;
  m[2] = -sy;
  m[3] = 0;
  m[4] = cz * sy * sx - sz * cx;
  m[5] = sz * sy * sx + cz * cx;
  m[6] = cy * sx;
  m[7] = 0;
  m[8] = cz * sy * cx + sz * sx;
  m[9] = sz * sy * cx - cz * sx;
  m[10] = cy * cx;
  m[11] = 0;
  m[12] = 0;
  m[13] = 0;
  m[14] = 0;
  m[15] = 1;
  return m;
}

export function scaleMat4(sx: number, sy: number, sz: number): Mat4 {
  const out = new Float64Array(16);
  out[0] = sx;
  out[5] = sy;
  out[10] = sz;
  out[15] = 1;
  return out;
}

export function multiplyMat4(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

export function applyMat4(m: SolidMesh, mat: Mat4): SolidMesh {
  const p = m.positions;
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i];
    const y = p[i + 1];
    const z = p[i + 2];
    out[i] = mat[0] * x + mat[4] * y + mat[8] * z + mat[12];
    out[i + 1] = mat[1] * x + mat[5] * y + mat[9] * z + mat[13];
    out[i + 2] = mat[2] * x + mat[6] * y + mat[10] * z + mat[14];
  }
  return { positions: out, indices: m.indices };
}

/** Concatenate meshes (join / inst base geometry); indices offset per part. */
export function mergeMeshes(parts: SolidMesh[]): SolidMesh {
  let vertTotal = 0;
  let idxTotal = 0;
  for (const part of parts) {
    vertTotal += part.positions.length;
    idxTotal += part.indices.length;
  }
  const positions = new Float32Array(vertTotal);
  const indices = new Uint32Array(idxTotal);
  let vOff = 0;
  let iOff = 0;
  let base = 0;
  for (const part of parts) {
    positions.set(part.positions, vOff);
    for (let i = 0; i < part.indices.length; i++) indices[iOff + i] = part.indices[i] + base;
    base += part.positions.length / 3;
    vOff += part.positions.length;
    iOff += part.indices.length;
  }
  return { positions, indices };
}

/** Axis: 0=x, 1=y, 2=z. Bob orient_axis: x => rot_y(90), y => rot_x(-90). */
export function orientAxisMesh(m: SolidMesh, axis: 'x' | 'y' | 'z'): SolidMesh {
  if (axis === 'z') return m;
  if (axis === 'x') return applyMat4(m, rotationMat4(0, 90, 0));
  return applyMat4(m, rotationMat4(-90, 0, 0));
}
