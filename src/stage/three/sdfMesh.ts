import * as THREE from 'three';

export type SdfSculpturePreset = 'hardwarePod' | 'metaballSculpture' | 'monolithDevice';

export type SdfFn = (x: number, y: number, z: number) => number;

/** Polynomial smooth minimum (C1 continuous fillet union) */
export function smin(a: number, b: number, k = 0.22): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Smooth boolean subtraction / pocket cut (`a` minus `b` with smooth chamfer `k`) */
export function smaxSubtract(a: number, b: number, k = 0.08): number {
  const nb = -b;
  const h = Math.max(k - Math.abs(a - nb), 0) / k;
  return Math.max(a, nb) + h * h * k * 0.25;
}

export function sdSphere(x: number, y: number, z: number, r: number): number {
  return Math.hypot(x, y, z) - r;
}

export function sdRoundBox(
  x: number,
  y: number,
  z: number,
  bx: number,
  by: number,
  bz: number,
  r: number
): number {
  const qx = Math.abs(x) - bx + r;
  const qy = Math.abs(y) - by + r;
  const qz = Math.abs(z) - bz + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
  const inside = Math.min(Math.max(qx, qy, qz), 0);
  return out + inside - r;
}

export function sdCapsuleY(x: number, y: number, z: number, halfH: number, r: number): number {
  const cy = y - Math.max(-halfH, Math.min(halfH, y));
  return Math.hypot(x, cy, z) - r;
}

export function sdTorusXY(x: number, y: number, z: number, majorR: number, minorR: number): number {
  const q = Math.hypot(x, y) - majorR;
  return Math.hypot(q, z) - minorR;
}

export function getPresetSdf(preset: SdfSculpturePreset): SdfFn {
  switch (preset) {
    case 'hardwarePod':
      return (x, y, z) => {
        const body = sdRoundBox(x, y, z, 0.72, 0.84, 0.5, 0.28);
        const frontPocket = sdSphere(x, y + 0.08, z - 0.54, 0.34);
        return smaxSubtract(body, frontPocket, 0.06);
      };

    case 'metaballSculpture':
      return (x, y, z) => {
        const c0 = sdSphere(x, y, z, 0.5);
        const c1 = sdSphere(x - 0.52, y - 0.32, z + 0.14, 0.34);
        const c2 = sdSphere(x + 0.52, y + 0.3, z - 0.12, 0.36);
        const c3 = sdTorusXY(x, y, z, 0.66, 0.13);
        return smin(smin(smin(c0, c1, 0.3), c2, 0.3), c3, 0.2);
      };

    case 'monolithDevice':
      return (x, y, z) => {
        const slab = sdRoundBox(x, y, z, 0.62, 0.96, 0.18, 0.11);
        const screenPocket = sdRoundBox(x, y - 0.03, z - 0.17, 0.5, 0.8, 0.07, 0.04);
        return smaxSubtract(slab, screenPocket, 0.03);
      };
  }
}

/**
 * Dual-Grid Surface-Nets Iso-Surface Extractor with Tangent-Plane SDF Projection
 * so extracted organic meshes are ultra-smooth with zero voxel staircasing!
 */
export function extractSurfaceNetsGeometry(
  sdf: SdfFn,
  resolution = 38,
  bound = 1.25
): THREE.BufferGeometry {
  const n = Math.max(12, Math.min(52, resolution));
  const step = (bound * 2) / (n - 1);
  const origin = -bound;

  const grid = new Float32Array(n * n * n);
  const idx3 = (ix: number, iy: number, iz: number) => ix + n * (iy + n * iz);

  for (let iz = 0; iz < n; iz++) {
    const z = origin + iz * step;
    for (let iy = 0; iy < n; iy++) {
      const y = origin + iy * step;
      for (let ix = 0; ix < n; ix++) {
        const x = origin + ix * step;
        grid[idx3(ix, iy, iz)] = sdf(x, y, z);
      }
    }
  }

  const cellCount = (n - 1) * (n - 1) * (n - 1);
  const cellVertIndex = new Int32Array(cellCount).fill(-1);
  const cellIdx = (cx: number, cy: number, cz: number) => cx + (n - 1) * (cy + (n - 1) * cz);

  const positions: number[] = [];
  const normals: number[] = [];

  const edges12: Array<[number, number, number, number, number, number]> = [
    [0, 0, 0, 1, 0, 0],
    [0, 1, 0, 1, 1, 0],
    [0, 0, 1, 1, 0, 1],
    [0, 1, 1, 1, 1, 1],
    [0, 0, 0, 0, 1, 0],
    [1, 0, 0, 1, 1, 0],
    [0, 0, 1, 0, 1, 1],
    [1, 0, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 1],
    [1, 0, 0, 1, 0, 1],
    [0, 1, 0, 0, 1, 1],
    [1, 1, 0, 1, 1, 1],
  ];

  const eps = step * 0.3;

  for (let cz = 0; cz < n - 1; cz++) {
    for (let cy = 0; cy < n - 1; cy++) {
      for (let cx = 0; cx < n - 1; cx++) {
        let mask = 0;
        for (let kz = 0; kz < 2; kz++) {
          for (let ky = 0; ky < 2; ky++) {
            for (let kx = 0; kx < 2; kx++) {
              const v = grid[idx3(cx + kx, cy + ky, cz + kz)];
              if (v < 0) mask |= 1 << (kx + 2 * ky + 4 * kz);
            }
          }
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let crossings = 0;

        for (const [ax, ay, az, bx, by, bz] of edges12) {
          const va = grid[idx3(cx + ax, cy + ay, cz + az)];
          const vb = grid[idx3(cx + bx, cy + by, cz + bz)];
          if ((va < 0) !== (vb < 0)) {
            const denom = va - vb;
            const t = Math.abs(denom) > 1e-7 ? va / denom : 0.5;
            sx += origin + (cx + ax + (bx - ax) * t) * step;
            sy += origin + (cy + ay + (by - ay) * t) * step;
            sz += origin + (cz + az + (bz - az) * t) * step;
            crossings++;
          }
        }

        if (crossings === 0) continue;
        let px = sx / crossings;
        let py = sy / crossings;
        let pz = sz / crossings;

        // Newton projection step onto the exact f(p) = 0 iso-surface removes grid bumpiness!
        for (let iter = 0; iter < 2; iter++) {
          const val = sdf(px, py, pz);
          const gx = (sdf(px + eps, py, pz) - sdf(px - eps, py, pz)) / (2 * eps);
          const gy = (sdf(px, py + eps, pz) - sdf(px, py - eps, pz)) / (2 * eps);
          const gz = (sdf(px, py, pz + eps) - sdf(px, py, pz - eps)) / (2 * eps);
          const g2 = gx * gx + gy * gy + gz * gz;
          if (g2 > 1e-6) {
            px -= (val * gx) / g2;
            py -= (val * gy) / g2;
            pz -= (val * gz) / g2;
          }
        }

        const nx = sdf(px + eps, py, pz) - sdf(px - eps, py, pz);
        const ny = sdf(px, py + eps, pz) - sdf(px, py - eps, pz);
        const nz = sdf(px, py, pz + eps) - sdf(px, py, pz - eps);
        const len = Math.hypot(nx, ny, nz) || 1;

        const vIndex = positions.length / 3;
        cellVertIndex[cellIdx(cx, cy, cz)] = vIndex;
        positions.push(px, py, pz);
        normals.push(nx / len, ny / len, nz / len);
      }
    }
  }

  const indices: number[] = [];
  const emitQuad = (i0: number, i1: number, i2: number, i3: number, flip: boolean) => {
    if (i0 < 0 || i1 < 0 || i2 < 0 || i3 < 0) return;
    if (flip) {
      indices.push(i0, i2, i1, i0, i3, i2);
    } else {
      indices.push(i0, i1, i2, i0, i2, i3);
    }
  };

  for (let iz = 1; iz < n - 1; iz++) {
    for (let iy = 1; iy < n - 1; iy++) {
      for (let ix = 1; ix < n - 1; ix++) {
        const v0 = grid[idx3(ix, iy, iz)];
        const vx = grid[idx3(ix + 1, iy, iz)];
        if ((v0 < 0) !== (vx < 0)) {
          emitQuad(
            cellVertIndex[cellIdx(ix, iy - 1, iz - 1)],
            cellVertIndex[cellIdx(ix, iy, iz - 1)],
            cellVertIndex[cellIdx(ix, iy, iz)],
            cellVertIndex[cellIdx(ix, iy - 1, iz)],
            v0 > vx
          );
        }
        const vy = grid[idx3(ix, iy + 1, iz)];
        if ((v0 < 0) !== (vy < 0)) {
          emitQuad(
            cellVertIndex[cellIdx(ix - 1, iy, iz - 1)],
            cellVertIndex[cellIdx(ix - 1, iy, iz)],
            cellVertIndex[cellIdx(ix, iy, iz)],
            cellVertIndex[cellIdx(ix, iy, iz - 1)],
            v0 > vy
          );
        }
        const vz = grid[idx3(ix, iy, iz + 1)];
        if ((v0 < 0) !== (vz < 0)) {
          emitQuad(
            cellVertIndex[cellIdx(ix - 1, iy - 1, iz)],
            cellVertIndex[cellIdx(ix, iy - 1, iz)],
            cellVertIndex[cellIdx(ix, iy, iz)],
            cellVertIndex[cellIdx(ix - 1, iy, iz)],
            v0 > vz
          );
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

const sdfGeometryCache = new Map<SdfSculpturePreset, THREE.BufferGeometry>();

export function getCachedSdfGeometry(preset: SdfSculpturePreset): THREE.BufferGeometry {
  const existing = sdfGeometryCache.get(preset);
  if (existing) return existing;
  const built = extractSurfaceNetsGeometry(getPresetSdf(preset), 40, 1.24);
  sdfGeometryCache.set(preset, built);
  return built;
}
