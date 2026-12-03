import * as THREE from 'three';

/**
 * Surface nets mesher (organic spec section 2.4). Pure and deterministic: the same field gives the same vertices.
 * Vertices sit one per sign-change cell. Normals come from the field gradient, so they point outward.
 */

export interface NetsResult { positions: Float32Array; normals: Float32Array; indices: Uint32Array; cells: number }

export function surfaceNets(field: (x: number, y: number, z: number) => number, res: number, bound = 1.6): NetsResult {
  const n = res + 1;
  const step = (bound * 2) / res;
  const values = new Float32Array(n * n * n);
  const at = (i: number, j: number, k: number) => i + n * (j + n * k);
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    values[at(i, j, k)] = field(-bound + i * step, -bound + j * step, -bound + k * step);
  }
  const cellVertex = new Int32Array(res * res * res).fill(-1);
  const cIdx = (i: number, j: number, k: number) => i + res * (j + res * k);
  const pos: number[] = [];
  // Corner offsets and edge pairs, flattened so the hot loop does not allocate.
  const CX = [0, 1, 0, 1, 0, 1, 0, 1], CY = [0, 0, 1, 1, 0, 0, 1, 1], CZ = [0, 0, 0, 0, 1, 1, 1, 1];
  const EA = [0, 2, 4, 6, 0, 1, 4, 5, 0, 1, 2, 3], EB = [1, 3, 5, 7, 2, 3, 6, 7, 4, 5, 6, 7];
  const cv = new Float64Array(8);

  for (let k = 0; k < res; k++) for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      cv[c] = values[at(i + CX[c], j + CY[c], k + CZ[c])];
      if (cv[c] < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (let e = 0; e < 12; e++) {
      const a = EA[e], b = EB[e];
      if ((cv[a] < 0) === (cv[b] < 0)) continue;
      const t = cv[a] / (cv[a] - cv[b]);
      sx += CX[a] + t * (CX[b] - CX[a]);
      sy += CY[a] + t * (CY[b] - CY[a]);
      sz += CZ[a] + t * (CZ[b] - CZ[a]);
      cnt++;
    }
    cellVertex[cIdx(i, j, k)] = pos.length / 3;
    pos.push(-bound + (i + sx / cnt) * step, -bound + (j + sy / cnt) * step, -bound + (k + sz / cnt) * step);
  }

  const idx: number[] = [];
  // Each quad is wound so its normal points along the outward axis direction of its grid edge. That direction is
  // +axis when the grid point at the start of the edge is inside (field < 0), and -axis otherwise.
  const quad = (a: number, b: number, c: number, d: number, axis: 0 | 1 | 2, outwardSign: number) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const P = (v: number) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    const A = P(a), B = P(b), C = P(c);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const dir = n[axis] * outwardSign;
    if (dir >= 0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
  };
  // One quad per sign-changing grid edge. The four cells that share the edge form the quad.
  for (let k = 1; k < res; k++) for (let j = 1; j < res; j++) for (let i = 1; i < res; i++) {
    const inside = values[at(i, j, k)] < 0;
    const s = inside ? 1 : -1;
    if (inside !== (values[at(i + 1, j, k)] < 0)) quad(cellVertex[cIdx(i, j - 1, k - 1)], cellVertex[cIdx(i, j, k - 1)], cellVertex[cIdx(i, j, k)], cellVertex[cIdx(i, j - 1, k)], 0, s);
    if (inside !== (values[at(i, j + 1, k)] < 0)) quad(cellVertex[cIdx(i - 1, j, k - 1)], cellVertex[cIdx(i - 1, j, k)], cellVertex[cIdx(i, j, k)], cellVertex[cIdx(i, j, k - 1)], 1, s);
    if (inside !== (values[at(i, j, k + 1)] < 0)) quad(cellVertex[cIdx(i - 1, j - 1, k)], cellVertex[cIdx(i, j - 1, k)], cellVertex[cIdx(i, j, k)], cellVertex[cIdx(i - 1, j, k)], 2, s);
  }

  const positions = Float32Array.from(pos);
  const normals = new Float32Array(positions.length);
  const e = 1e-3;
  for (let v = 0; v < positions.length / 3; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    const gx = field(x + e, y, z) - field(x - e, y, z);
    const gy = field(x, y + e, z) - field(x, y - e, z);
    const gz = field(x, y, z + e) - field(x, y, z - e);
    const len = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    normals[v * 3] = gx / len; normals[v * 3 + 1] = gy / len; normals[v * 3 + 2] = gz / len;
  }
  // Final winding pass. The per-quad rule holds on smooth shapes but can fold on sharp, non-planar quads. The field
  // gradient is the ground truth for outward, so any triangle whose face normal opposes the mean vertex normal is flipped.
  const indices = Uint32Array.from(idx);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const wx = positions[c] - positions[a], wy = positions[c + 1] - positions[a + 1], wz = positions[c + 2] - positions[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const gx = normals[a] + normals[b] + normals[c], gy = normals[a + 1] + normals[b + 1] + normals[c + 1], gz = normals[a + 2] + normals[b + 2] + normals[c + 2];
    if (nx * gx + ny * gy + nz * gz < 0) { const tmp = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = tmp; }
  }
  return { positions, normals, indices, cells: pos.length / 3 };
}

export function netsToGeometry(r: NetsResult): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(r.normals, 3));
  g.setIndex(new THREE.BufferAttribute(r.indices, 1));
  return g;
}
