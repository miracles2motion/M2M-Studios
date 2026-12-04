import * as THREE from 'three';

/**
 * Surface nets mesher (organic spec section 2.4). Pure and deterministic: the same field gives the same vertices.
 * Vertices sit one per sign-change cell. Normals come from the field gradient, so they point outward.
 */

export interface NetsResult { positions: Float32Array; normals: Float32Array; indices: Uint32Array; cells: number }

export interface ActiveBox {
  min: [number, number, number];
  max: [number, number, number];
}

export function surfaceNets(field: (x: number, y: number, z: number) => number, res: number, bound = 1.6, activeBox?: ActiveBox): NetsResult {
  const n = res + 1;
  const n2 = n * n;
  const r2 = res * res;
  const step = (bound * 2) / res;
  const values = new Float32Array(n * n2);
  if (activeBox) values.fill(1);
  const kStart = activeBox ? Math.max(0, Math.floor((activeBox.min[2] + bound) / step)) : 0;
  const kEnd = activeBox ? Math.min(n - 1, Math.ceil((activeBox.max[2] + bound) / step)) : n - 1;
  const jStart = activeBox ? Math.max(0, Math.floor((activeBox.min[1] + bound) / step)) : 0;
  const jEnd = activeBox ? Math.min(n - 1, Math.ceil((activeBox.max[1] + bound) / step)) : n - 1;
  const iStart = activeBox ? Math.max(0, Math.floor((activeBox.min[0] + bound) / step)) : 0;
  const iEnd = activeBox ? Math.min(n - 1, Math.ceil((activeBox.max[0] + bound) / step)) : n - 1;
  for (let k = kStart; k <= kEnd; k++) {
    const zk = -bound + k * step;
    const kOff = n2 * k;
    for (let j = jStart; j <= jEnd; j++) {
      const yj = -bound + j * step;
      const jkOff = kOff + n * j;
      for (let i = iStart; i <= iEnd; i++) {
        values[jkOff + i] = field(-bound + i * step, yj, zk);
      }
    }
  }
  const cellVertex = new Int32Array(res * r2).fill(-1);
  let posCap = Math.max(4096, res * res * 12);
  let posBuf = new Float32Array(posCap * 3);
  let posCount = 0;
  // Corner offsets and edge pairs, flattened so the hot loop does not allocate.
  const CX = [0, 1, 0, 1, 0, 1, 0, 1], CY = [0, 0, 1, 1, 0, 0, 1, 1], CZ = [0, 0, 0, 0, 1, 1, 1, 1];
  const EA = [0, 2, 4, 6, 0, 1, 4, 5, 0, 1, 2, 3], EB = [1, 3, 5, 7, 2, 3, 6, 7, 4, 5, 6, 7];

  const ck0 = Math.max(0, kStart);
  const ck1 = Math.min(res - 1, kEnd);
  const cj0 = Math.max(0, jStart);
  const cj1 = Math.min(res - 1, jEnd);
  const ci0 = Math.max(0, iStart);
  const ci1 = Math.min(res - 1, iEnd);

  for (let k = ck0; k <= ck1; k++) {
    const kBase = n2 * k;
    const ckBase = r2 * k;
    for (let j = cj0; j <= cj1; j++) {
      const jkBase = kBase + n * j;
      const cjkBase = ckBase + res * j;
      for (let i = ci0; i <= ci1; i++) {
        const base = jkBase + i;
        const v0 = values[base];
        const v1 = values[base + 1];
        const v2 = values[base + n];
        const v3 = values[base + n + 1];
        const b1 = base + n2;
        const v4 = values[b1];
        const v5 = values[b1 + 1];
        const v6 = values[b1 + n];
        const v7 = values[b1 + n + 1];
        let mask = 0;
        if (v0 < 0) mask |= 1;
        if (v1 < 0) mask |= 2;
        if (v2 < 0) mask |= 4;
        if (v3 < 0) mask |= 8;
        if (v4 < 0) mask |= 16;
        if (v5 < 0) mask |= 32;
        if (v6 < 0) mask |= 64;
        if (v7 < 0) mask |= 128;
        if (mask === 0 || mask === 255) continue;
        const cv0 = v0, cv1 = v1, cv2 = v2, cv3 = v3, cv4 = v4, cv5 = v5, cv6 = v6, cv7 = v7;
        let sx = 0, sy = 0, sz = 0, cnt = 0;
        for (let e = 0; e < 12; e++) {
          const a = EA[e], b = EB[e];
          const va = a === 0 ? cv0 : a === 1 ? cv1 : a === 2 ? cv2 : a === 3 ? cv3 : a === 4 ? cv4 : a === 5 ? cv5 : a === 6 ? cv6 : cv7;
          const vb = b === 0 ? cv0 : b === 1 ? cv1 : b === 2 ? cv2 : b === 3 ? cv3 : b === 4 ? cv4 : b === 5 ? cv5 : b === 6 ? cv6 : cv7;
          if ((va < 0) === (vb < 0)) continue;
          const t = va / (va - vb);
          sx += CX[a] + t * (CX[b] - CX[a]);
          sy += CY[a] + t * (CY[b] - CY[a]);
          sz += CZ[a] + t * (CZ[b] - CZ[a]);
          cnt++;
        }
        if (posCount >= posCap) {
          posCap *= 2;
          const next = new Float32Array(posCap * 3);
          next.set(posBuf);
          posBuf = next;
        }
        cellVertex[cjkBase + i] = posCount;
        const pOff = posCount * 3;
        posBuf[pOff] = -bound + (i + sx / cnt) * step;
        posBuf[pOff + 1] = -bound + (j + sy / cnt) * step;
        posBuf[pOff + 2] = -bound + (k + sz / cnt) * step;
        posCount++;
      }
    }
  }

  let idxCap = Math.max(8192, posCount * 6);
  let idxBuf = new Uint32Array(idxCap);
  let idxCount = 0;
  // Each quad is wound so its normal points along the outward axis direction of its grid edge.
  const quad = (a: number, b: number, c: number, d: number, axis: 0 | 1 | 2, outwardSign: number) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (idxCount + 6 > idxCap) {
      idxCap *= 2;
      const next = new Uint32Array(idxCap);
      next.set(idxBuf);
      idxBuf = next;
    }
    const ia = a * 3, ib = b * 3, ic = c * 3;
    const ax = posBuf[ia], ay = posBuf[ia + 1], az = posBuf[ia + 2];
    const ux = posBuf[ib] - ax, uy = posBuf[ib + 1] - ay, uz = posBuf[ib + 2] - az;
    const wx = posBuf[ic] - ax, wy = posBuf[ic + 1] - ay, wz = posBuf[ic + 2] - az;
    const nAxis = axis === 0 ? (uy * wz - uz * wy) : axis === 1 ? (uz * wx - ux * wz) : (ux * wy - uy * wx);
    if (nAxis * outwardSign >= 0) {
      idxBuf[idxCount] = a; idxBuf[idxCount + 1] = b; idxBuf[idxCount + 2] = c;
      idxBuf[idxCount + 3] = a; idxBuf[idxCount + 4] = c; idxBuf[idxCount + 5] = d;
    } else {
      idxBuf[idxCount] = a; idxBuf[idxCount + 1] = c; idxBuf[idxCount + 2] = b;
      idxBuf[idxCount + 3] = a; idxBuf[idxCount + 4] = d; idxBuf[idxCount + 5] = c;
    }
    idxCount += 6;
  };
  const ek0 = Math.max(1, kStart);
  const ek1 = Math.min(res - 1, kEnd);
  const ej0 = Math.max(1, jStart);
  const ej1 = Math.min(res - 1, jEnd);
  const ei0 = Math.max(1, iStart);
  const ei1 = Math.min(res - 1, iEnd);

  for (let k = ek0; k <= ek1; k++) {
    const vkBase = n2 * k;
    const ckBase = r2 * k;
    for (let j = ej0; j <= ej1; j++) {
      const vjkBase = vkBase + n * j;
      const cjkBase = ckBase + res * j;
      for (let i = ei0; i <= ei1; i++) {
        const vOff = vjkBase + i;
        const cOff = cjkBase + i;
        const inside = values[vOff] < 0;
        const s = inside ? 1 : -1;
        if (inside !== (values[vOff + 1] < 0)) quad(cellVertex[cOff - res - r2], cellVertex[cOff - r2], cellVertex[cOff], cellVertex[cOff - res], 0, s);
        if (inside !== (values[vOff + n] < 0)) quad(cellVertex[cOff - 1 - r2], cellVertex[cOff - 1], cellVertex[cOff], cellVertex[cOff - r2], 1, s);
        if (inside !== (values[vOff + n2] < 0)) quad(cellVertex[cOff - 1 - res], cellVertex[cOff - res], cellVertex[cOff], cellVertex[cOff - 1], 2, s);
      }
    }
  }

  const positions = posBuf.slice(0, posCount * 3);
  const normals = new Float32Array(positions.length);
  const e = 1e-3;
  for (let v = 0; v < posCount; v++) {
    const pOff = v * 3;
    const x = positions[pOff], y = positions[pOff + 1], z = positions[pOff + 2];
    const gx = field(x + e, y, z) - field(x - e, y, z);
    const gy = field(x, y + e, z) - field(x, y - e, z);
    const gz = field(x, y, z + e) - field(x, y, z - e);
    const len = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    normals[pOff] = gx / len; normals[pOff + 1] = gy / len; normals[pOff + 2] = gz / len;
  }
  const indices = idxBuf.slice(0, idxCount);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const wx = positions[c] - positions[a], wy = positions[c + 1] - positions[a + 1], wz = positions[c + 2] - positions[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const gx = normals[a] + normals[b] + normals[c], gy = normals[a + 1] + normals[b + 1] + normals[c + 1], gz = normals[a + 2] + normals[b + 2] + normals[c + 2];
    if (nx * gx + ny * gy + nz * gz < 0) { const tmp = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = tmp; }
  }
  return { positions, normals, indices, cells: posCount };
}

export function netsToGeometry(r: NetsResult): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(r.normals, 3));
  g.setIndex(new THREE.BufferAttribute(r.indices, 1));
  return g;
}
