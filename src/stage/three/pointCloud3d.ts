/**
 * World engine V4: Deterministic Point-Cloud & Stipple 3D renderer.
 *
 * Samples surface points + interpolated normals from any procedural 3D geometry
 * (Primitive3D, Extrude3D, Lathe3D, Tube3D, CSG3D, Group3D, or earthContinents)
 * using selectable deterministic modes (`lattice`, `poisson`, `random`) and renders
 * crisp circular-SDF micro-dots via THREE.Points with object-local optical depth fade,
 * depth-coupled edge softness, and Fresnel rim weighting.
 */
import * as THREE from 'three';
import type { Primitive3DShape, SwarmColorGradient } from '../../types/motionDoc';

export type PointSamplingMode = 'auto' | 'lattice' | 'poisson' | 'random';

export interface SampledSurfaceCloud {
  positions: Float32Array;
  normals: Float32Array;
  alphaScales?: Float32Array;
}

function hashUnit(seed: number, index: number, salt: number): number {
  let x = (Math.imul(seed | 0, 374761393) + Math.imul(index | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967296;
}

interface TriRecord {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  cx: number; cy: number; cz: number;
  nax: number; nay: number; naz: number;
  nbx: number; nby: number; nbz: number;
  ncx: number; ncy: number; ncz: number;
  cumArea: number;
}

function collectTriangles(source: THREE.BufferGeometry | THREE.Object3D): { tris: TriRecord[]; totalArea: number } {
  const tris: TriRecord[] = [];
  let totalArea = 0;

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const na = new THREE.Vector3();
  const nb = new THREE.Vector3();
  const nc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  const pushGeometry = (geo: THREE.BufferGeometry, mat?: THREE.Matrix4) => {
    const pos = geo.getAttribute('position');
    if (!pos || pos.count < 3) return;
    const norm = geo.getAttribute('normal');
    if (mat) normalMat.getNormalMatrix(mat);
    const index = geo.getIndex();
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      va.fromBufferAttribute(pos, i0);
      vb.fromBufferAttribute(pos, i1);
      vc.fromBufferAttribute(pos, i2);
      if (mat) {
        va.applyMatrix4(mat);
        vb.applyMatrix4(mat);
        vc.applyMatrix4(mat);
      }
      ab.subVectors(vb, va);
      ac.subVectors(vc, va);
      cross.crossVectors(ab, ac);
      const area = 0.5 * cross.length();
      if (!(area > 1e-8)) continue;
      cross.normalize();

      if (norm && norm.count > Math.max(i0, i1, i2)) {
        na.fromBufferAttribute(norm, i0);
        nb.fromBufferAttribute(norm, i1);
        nc.fromBufferAttribute(norm, i2);
        if (mat) {
          na.applyMatrix3(normalMat).normalize();
          nb.applyMatrix3(normalMat).normalize();
          nc.applyMatrix3(normalMat).normalize();
        } else {
          na.normalize();
          nb.normalize();
          nc.normalize();
        }
      } else {
        na.copy(cross);
        nb.copy(cross);
        nc.copy(cross);
      }

      totalArea += area;
      tris.push({
        ax: va.x, ay: va.y, az: va.z,
        bx: vb.x, by: vb.y, bz: vb.z,
        cx: vc.x, cy: vc.y, cz: vc.z,
        nax: na.x, nay: na.y, naz: na.z,
        nbx: nb.x, nby: nb.y, nbz: nb.z,
        ncx: nc.x, ncy: nc.y, ncz: nc.z,
        cumArea: totalArea,
      });
    }
  };

  if (source instanceof THREE.BufferGeometry) {
    pushGeometry(source);
  } else {
    source.updateMatrixWorld(true);
    source.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        pushGeometry(obj.geometry, obj.matrixWorld);
      }
    });
  }
  return { tris, totalArea };
}

function sampleStratifiedTriangles(tris: TriRecord[], totalArea: number, count: number, seed: number): SampledSurfaceCloud {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = ((i + hashUnit(seed, i, 1)) / Math.max(1, count)) * totalArea;
    let lo = 0;
    let hi = tris.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tris[mid].cumArea < u) lo = mid + 1;
      else hi = mid;
    }
    const tri = tris[lo];
    const s1 = Math.sqrt(hashUnit(seed, i, 2));
    const r2 = hashUnit(seed, i, 3);
    const w0 = 1 - s1;
    const w1 = s1 * (1 - r2);
    const w2 = s1 * r2;
    const o = i * 3;
    positions[o] = tri.ax * w0 + tri.bx * w1 + tri.cx * w2;
    positions[o + 1] = tri.ay * w0 + tri.by * w1 + tri.cy * w2;
    positions[o + 2] = tri.az * w0 + tri.bz * w1 + tri.cz * w2;
    const nx = tri.nax * w0 + tri.nbx * w1 + tri.ncx * w2;
    const ny = tri.nay * w0 + tri.nby * w1 + tri.ncy * w2;
    const nz = tri.naz * w0 + tri.nbz * w1 + tri.ncz * w2;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    normals[o] = nx / nLen;
    normals[o + 1] = ny / nLen;
    normals[o + 2] = nz / nLen;
  }
  return { positions, normals };
}

function poissonFilterCloud(candidates: SampledSurfaceCloud, totalArea: number, count: number): SampledSurfaceCloud {
  const candCount = candidates.positions.length / 3;
  if (candCount <= count) return candidates;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const acceptedIndices: number[] = [];
  const acceptedMask = new Uint8Array(candCount);

  const runPass = (minDist: number) => {
    const cellSize = Math.max(1e-4, minDist);
    const invCell = 1 / cellSize;
    const minDistSq = minDist * minDist;
    const grid = new Map<string, number[]>();

    const cellKey = (ix: number, iy: number, iz: number) => `${ix},${iy},${iz}`;

    // Seed grid with already accepted points from earlier passes
    for (const idx of acceptedIndices) {
      const o = idx * 3;
      const ix = Math.floor(candidates.positions[o] * invCell);
      const iy = Math.floor(candidates.positions[o + 1] * invCell);
      const iz = Math.floor(candidates.positions[o + 2] * invCell);
      const k = cellKey(ix, iy, iz);
      let bucket = grid.get(k);
      if (!bucket) { bucket = []; grid.set(k, bucket); }
      bucket.push(idx);
    }

    for (let i = 0; i < candCount && acceptedIndices.length < count; i++) {
      if (acceptedMask[i]) continue;
      const o = i * 3;
      const px = candidates.positions[o];
      const py = candidates.positions[o + 1];
      const pz = candidates.positions[o + 2];
      const ix = Math.floor(px * invCell);
      const iy = Math.floor(py * invCell);
      const iz = Math.floor(pz * invCell);

      let tooClose = false;
      for (let dx = -1; dx <= 1 && !tooClose; dx++) {
        for (let dy = -1; dy <= 1 && !tooClose; dy++) {
          for (let dz = -1; dz <= 1 && !tooClose; dz++) {
            const bucket = grid.get(cellKey(ix + dx, iy + dy, iz + dz));
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b++) {
              const q = bucket[b] * 3;
              const ddx = px - candidates.positions[q];
              const ddy = py - candidates.positions[q + 1];
              const ddz = pz - candidates.positions[q + 2];
              if (ddx * ddx + ddy * ddy + ddz * ddz < minDistSq) {
                tooClose = true;
                break;
              }
            }
          }
        }
      }
      if (!tooClose) {
        acceptedMask[i] = 1;
        acceptedIndices.push(i);
        const k = cellKey(ix, iy, iz);
        let bucket = grid.get(k);
        if (!bucket) { bucket = []; grid.set(k, bucket); }
        bucket.push(i);
      }
    }
  };

  const baseDist = Math.sqrt(Math.max(1e-5, totalArea) / Math.max(1, count * 1.15)) * 0.72;
  runPass(baseDist);
  if (acceptedIndices.length < count) runPass(baseDist * 0.62);
  if (acceptedIndices.length < count) runPass(baseDist * 0.35);

  for (let i = 0; i < candCount && acceptedIndices.length < count; i++) {
    if (!acceptedMask[i]) {
      acceptedMask[i] = 1;
      acceptedIndices.push(i);
    }
  }

  for (let i = 0; i < count; i++) {
    const src = acceptedIndices[i] * 3;
    const dst = i * 3;
    positions[dst] = candidates.positions[src];
    positions[dst + 1] = candidates.positions[src + 1];
    positions[dst + 2] = candidates.positions[src + 2];
    normals[dst] = candidates.normals[src];
    normals[dst + 1] = candidates.normals[src + 1];
    normals[dst + 2] = candidates.normals[src + 2];
  }
  return { positions, normals };
}

function latticeFilterCloud(candidates: SampledSurfaceCloud, totalArea: number, count: number): SampledSurfaceCloud {
  const candCount = candidates.positions.length / 3;
  if (candCount <= count) return candidates;
  const step = Math.sqrt(Math.max(1e-5, totalArea) / Math.max(1, count * 1.02));
  const invStep = 1 / Math.max(1e-4, step);
  const cells = new Map<string, { idx: number; distSq: number }>();

  for (let i = 0; i < candCount; i++) {
    const o = i * 3;
    const px = candidates.positions[o];
    const py = candidates.positions[o + 1];
    const pz = candidates.positions[o + 2];
    const ix = Math.round(px * invStep);
    const iy = Math.round(py * invStep);
    const iz = Math.round(pz * invStep);
    const cx = ix * step;
    const cy = iy * step;
    const cz = iz * step;
    const d2 = (px - cx) ** 2 + (py - cy) ** 2 + (pz - cz) ** 2;
    const key = `${ix},${iy},${iz}`;
    const prev = cells.get(key);
    if (!prev || d2 < prev.distSq) {
      cells.set(key, { idx: i, distSq: d2 });
    }
  }

  const chosen = Array.from(cells.values()).map((v) => v.idx);
  if (chosen.length >= count) {
    // Subsample evenly across sorted cell keys
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const src = chosen[Math.floor((i * chosen.length) / count)] * 3;
      const dst = i * 3;
      positions[dst] = candidates.positions[src];
      positions[dst + 1] = candidates.positions[src + 1];
      positions[dst + 2] = candidates.positions[src + 2];
      normals[dst] = candidates.normals[src];
      normals[dst + 1] = candidates.normals[src + 1];
      normals[dst + 2] = candidates.normals[src + 2];
    }
    return { positions, normals };
  }
  return poissonFilterCloud(candidates, totalArea, count);
}

/**
 * Deterministic surface sampler across any BufferGeometry or Object3D hierarchy.
 * Supports `random` (area-weighted with interpolated vertex normals), `poisson`
 * (area-weighted + 3D spatial-hash minimum-distance relaxation), and `lattice`
 * (uniform surface grid quantization).
 */
export function sampleObjectSurface(
  source: THREE.BufferGeometry | THREE.Object3D,
  count: number,
  seed = 1,
  mode: PointSamplingMode = 'poisson',
): SampledSurfaceCloud {
  const { tris, totalArea } = collectTriangles(source);
  if (tris.length === 0 || totalArea <= 0) {
    return sampleFibonacciSphere(count, 0.85);
  }
  const resolvedMode = mode === 'auto' ? 'poisson' : mode;
  if (resolvedMode === 'random') {
    return sampleStratifiedTriangles(tris, totalArea, count, seed);
  }
  const oversample = Math.min(Math.max(count * 4, count + 256), 24000);
  const candidates = sampleStratifiedTriangles(tris, totalArea, oversample, seed);
  if (resolvedMode === 'lattice') {
    return latticeFilterCloud(candidates, totalArea, count);
  }
  return poissonFilterCloud(candidates, totalArea, count);
}

/** Structured parametric/UV surface lattice sampler for analytical primitives. */
export function sampleAnalyticalLattice(shape: Primitive3DShape, count: number, seed = 1): SampledSurfaceCloud {
  if (shape === 'sphere') {
    return sampleFibonacciSphere(count, 0.86);
  }
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);

  if (shape === 'torus') {
    const uSteps = Math.max(8, Math.round(Math.sqrt(count * 2.2)));
    const vSteps = Math.max(6, Math.ceil(count / uSteps));
    const R = 0.68;
    const r = 0.27;
    for (let i = 0; i < count; i++) {
      const iu = i % uSteps;
      const iv = Math.floor(i / uSteps) % vSteps;
      const u = (iu / uSteps) * Math.PI * 2;
      const v = (iv / vSteps) * Math.PI * 2;
      const nx = Math.cos(v) * Math.cos(u);
      const ny = Math.sin(v);
      const nz = Math.cos(v) * Math.sin(u);
      const o = i * 3;
      positions[o] = (R + r * Math.cos(v)) * Math.cos(u);
      positions[o + 1] = r * Math.sin(v);
      positions[o + 2] = (R + r * Math.cos(v)) * Math.sin(u);
      normals[o] = nx;
      normals[o + 1] = ny;
      normals[o + 2] = nz;
    }
    return { positions, normals };
  }

  if (shape === 'cylinder' || shape === 'coin' || shape === 'capsule') {
    const halfH = shape === 'coin' ? 0.14 : shape === 'capsule' ? 0.45 : 0.72;
    const rad = shape === 'coin' ? 0.86 : shape === 'capsule' ? 0.48 : 0.62;
    const rings = Math.max(4, Math.round(Math.sqrt(count * 0.6)));
    const segs = Math.max(8, Math.ceil(count / rings));
    for (let i = 0; i < count; i++) {
      const ring = Math.floor(i / segs) % rings;
      const seg = i % segs;
      const t = rings <= 1 ? 0.5 : ring / (rings - 1);
      const theta = (seg / segs) * Math.PI * 2;
      const o = i * 3;
      const y = (t * 2 - 1) * halfH;
      positions[o] = Math.cos(theta) * rad;
      positions[o + 1] = y;
      positions[o + 2] = Math.sin(theta) * rad;
      normals[o] = Math.cos(theta);
      normals[o + 1] = 0;
      normals[o + 2] = Math.sin(theta);
    }
    return { positions, normals };
  }

  if (shape === 'plane') {
    const cols = Math.max(2, Math.round(Math.sqrt(count * 1.3)));
    const rows = Math.max(2, Math.ceil(count / cols));
    for (let i = 0; i < count; i++) {
      const ix = i % cols;
      const iy = Math.floor(i / cols) % rows;
      const o = i * 3;
      positions[o] = ((ix / Math.max(1, cols - 1)) - 0.5) * 1.75;
      positions[o + 1] = ((iy / Math.max(1, rows - 1)) - 0.5) * 1.35;
      positions[o + 2] = 0;
      normals[o] = 0;
      normals[o + 1] = 0;
      normals[o + 2] = 1;
    }
    return { positions, normals };
  }

  // roundedCube / phone: regular grid across the 6 faces
  const halfX = shape === 'phone' ? 0.48 : 0.72;
  const halfY = shape === 'phone' ? 0.92 : 0.72;
  const halfZ = shape === 'phone' ? 0.08 : 0.72;
  const perFace = Math.max(1, Math.ceil(count / 6));
  const grid = Math.max(2, Math.round(Math.sqrt(perFace)));
  for (let i = 0; i < count; i++) {
    const face = Math.floor((i * 6) / count) % 6;
    const local = i % Math.max(1, grid * grid);
    const u = ((local % grid) + 0.5) / grid * 2 - 1;
    const v = (Math.floor(local / grid) + 0.5) / grid * 2 - 1;
    const o = i * 3;
    const jitter = (hashUnit(seed, i, 11) - 0.5) * 0.002;
    if (face === 0) { positions[o] = halfX; positions[o + 1] = u * halfY; positions[o + 2] = v * halfZ + jitter; normals[o] = 1; normals[o + 1] = 0; normals[o + 2] = 0; }
    else if (face === 1) { positions[o] = -halfX; positions[o + 1] = u * halfY; positions[o + 2] = v * halfZ + jitter; normals[o] = -1; normals[o + 1] = 0; normals[o + 2] = 0; }
    else if (face === 2) { positions[o] = u * halfX; positions[o + 1] = halfY; positions[o + 2] = v * halfZ + jitter; normals[o] = 0; normals[o + 1] = 1; normals[o + 2] = 0; }
    else if (face === 3) { positions[o] = u * halfX; positions[o + 1] = -halfY; positions[o + 2] = v * halfZ + jitter; normals[o] = 0; normals[o + 1] = -1; normals[o + 2] = 0; }
    else if (face === 4) { positions[o] = u * halfX; positions[o + 1] = v * halfY + jitter; positions[o + 2] = halfZ; normals[o] = 0; normals[o + 1] = 0; normals[o + 2] = 1; }
    else { positions[o] = u * halfX; positions[o + 1] = v * halfY + jitter; positions[o + 2] = -halfZ; normals[o] = 0; normals[o + 1] = 0; normals[o + 2] = -1; }
  }
  return { positions, normals };
}

function sampleFibonacciSphere(count: number, radius: number): SampledSurfaceCloud {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = count <= 1 ? 0 : 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const nx = Math.cos(theta) * r;
    const nz = Math.sin(theta) * r;
    const o = i * 3;
    positions[o] = nx * radius;
    positions[o + 1] = y * radius;
    positions[o + 2] = nz * radius;
    normals[o] = nx;
    normals[o + 1] = y;
    normals[o + 2] = nz;
  }
  return { positions, normals };
}

/** Compact deterministic continent mask in (lat, lon) degrees for stylized dotted globes. */
export function isEarthLandMask(latDeg: number, lonDeg: number): boolean {
  const blobs: Array<[number, number, number, number]> = [
    // [lat, lon, rLat, rLon]
    [48, -102, 22, 26],   // North America
    [22, -98, 11, 10],    // Central America
    [-14, -60, 22, 16],   // South America
    [72, -40, 10, 18],    // Greenland
    [51, 15, 14, 22],     // Europe
    [9, 20, 25, 22],      // Africa West/Central
    [-16, 26, 16, 12],    // Southern Africa
    [54, 78, 20, 52],     // Eurasia / Siberia
    [28, 95, 18, 28],     // East & South Asia
    [22, 46, 10, 12],     // Arabian Peninsula
    [-24, 134, 12, 18],   // Australia
    [-78, 0, 10, 180],    // Antarctica
  ];
  for (const [cLat, cLon, rLat, rLon] of blobs) {
    const dLat = (latDeg - cLat) / rLat;
    let dLon = lonDeg - cLon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    dLon /= rLon;
    const wobble = 0.14 * Math.sin(latDeg * 0.25 + lonDeg * 0.17) + 0.08 * Math.cos(lonDeg * 0.31);
    if (dLat * dLat + dLon * dLon < 1 + wobble) return true;
  }
  return false;
}

/**
 * Samples `count` points on a sphere (`r = 0.88`) filtered onto stylized Earth continents.
 * Never leaks dots into ocean regions; when `silhouetteDots` is enabled, reserves ~15%
 * of points as subtle low-alpha full-sphere silhouette dots (`alphaScales = 0.22`).
 */
export function sampleEarthContinents(
  count: number,
  seed = 1,
  opts: { silhouetteDots?: boolean } = {},
): SampledSurfaceCloud {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const alphaScales = new Float32Array(count);
  alphaScales.fill(1);
  const radius = 0.88;
  const silhouetteBudget = opts.silhouetteDots ? Math.max(0, Math.floor(count * 0.15)) : 0;
  const landTarget = Math.max(1, count - silhouetteBudget);
  const maxAttempts = Math.max(landTarget * 24, 16000);
  let filled = 0;
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let attempt = 0; attempt < maxAttempts && filled < landTarget; attempt++) {
    const t = (attempt + 0.5) / maxAttempts;
    const y = 1 - t * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * attempt + seed * 0.37;
    const nx = Math.cos(theta) * r;
    const nz = Math.sin(theta) * r;
    const latDeg = Math.asin(Math.max(-1, Math.min(1, y))) * (180 / Math.PI);
    const lonDeg = Math.atan2(nz, nx) * (180 / Math.PI);
    if (!isEarthLandMask(latDeg, lonDeg)) continue;
    const o = filled * 3;
    positions[o] = nx * radius;
    positions[o + 1] = y * radius;
    positions[o + 2] = nz * radius;
    normals[o] = nx;
    normals[o + 1] = y;
    normals[o + 2] = nz;
    filled++;
  }

  // If still short of `landTarget`, deterministically jitter around verified land hits
  // (never falling back to unfiltered ocean dots).
  let retry = 0;
  const baseLandCount = Math.max(1, filled);
  while (filled < landTarget && retry < landTarget * 8) {
    const src = (retry % baseLandCount) * 3;
    const jx = (hashUnit(seed, retry, 21) - 0.5) * 0.045;
    const jy = (hashUnit(seed, retry, 22) - 0.5) * 0.045;
    const jz = (hashUnit(seed, retry, 23) - 0.5) * 0.045;
    const nx0 = normals[src] + jx;
    const ny0 = normals[src + 1] + jy;
    const nz0 = normals[src + 2] + jz;
    const len = Math.hypot(nx0, ny0, nz0) || 1;
    const nx = nx0 / len;
    const ny = ny0 / len;
    const nz = nz0 / len;
    const latDeg = Math.asin(Math.max(-1, Math.min(1, ny))) * (180 / Math.PI);
    const lonDeg = Math.atan2(nz, nx) * (180 / Math.PI);
    retry++;
    if (!isEarthLandMask(latDeg, lonDeg) && retry < landTarget * 7) continue;
    const o = filled * 3;
    positions[o] = nx * radius;
    positions[o + 1] = ny * radius;
    positions[o + 2] = nz * radius;
    normals[o] = nx;
    normals[o + 1] = ny;
    normals[o + 2] = nz;
    filled++;
  }

  if (silhouetteBudget > 0 && filled < count) {
    const rem = count - filled;
    const sil = sampleFibonacciSphere(rem, radius);
    for (let i = 0; i < rem; i++) {
      const dst = (filled + i) * 3;
      const src = i * 3;
      positions[dst] = sil.positions[src];
      positions[dst + 1] = sil.positions[src + 1];
      positions[dst + 2] = sil.positions[src + 2];
      normals[dst] = sil.normals[src];
      normals[dst + 1] = sil.normals[src + 1];
      normals[dst + 2] = sil.normals[src + 2];
      alphaScales[filled + i] = 0.22;
    }
  }

  return { positions, normals, alphaScales };
}

/** Computes smooth per-dot RGB colors from `colorGradient` or discrete `palette`. */
export function computePointCloudColors(
  positions: Float32Array,
  normals: Float32Array,
  count: number,
  gradient?: SwarmColorGradient,
  palette: readonly string[] = ['#6366F1', '#EC4899'],
): Float32Array {
  const colors = new Float32Array(count * 3);
  if (!gradient || gradient.stops.length < 2) {
    const parsed = (palette.length ? palette : ['#6366F1']).map((hex) => new THREE.Color(hex));
    for (let i = 0; i < count; i++) {
      const c = parsed[i % parsed.length];
      const o = i * 3;
      colors[o] = c.r;
      colors[o + 1] = c.g;
      colors[o + 2] = c.b;
    }
    return colors;
  }

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const x = positions[o], y = positions[o + 1], z = positions[o + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(1e-5, maxX - minX);
  const spanY = Math.max(1e-5, maxY - minY);
  const spanZ = Math.max(1e-5, maxZ - minZ);
  const stops = gradient.stops.map((hex) => new THREE.Color(hex));
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    let t = 0.5;
    if (gradient.axis === 'x') t = (positions[o] - minX) / spanX;
    else if (gradient.axis === 'y') t = (positions[o + 1] - minY) / spanY;
    else if (gradient.axis === 'z') t = (positions[o + 2] - minZ) / spanZ;
    else if (gradient.axis === 'normal') t = 0.5 + 0.5 * normals[o + 1];
    else t = 0.45 * ((positions[o] - minX) / spanX) + 0.55 * ((positions[o + 1] - minY) / spanY);

    t = Math.max(0, Math.min(1, t));
    const scaled = t * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(scaled));
    const frac = scaled - idx;
    tmp.copy(stops[idx]).lerp(stops[idx + 1], frac);
    colors[o] = tmp.r;
    colors[o + 1] = tmp.g;
    colors[o + 2] = tmp.b;
  }
  return colors;
}

const DOT_VERTEX_SHADER = `
uniform float uPointSize;
attribute vec3 aColor;
attribute float aAlphaScale;
varying vec3 vColor;
varying float vAlphaScale;
varying float vViewZ;
varying float vViewDot;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(uPointSize / max(0.5, -mvPosition.z), 1.5, 56.0);
  vColor = aColor;
  vAlphaScale = aAlphaScale;
  vViewZ = -mvPosition.z;
  vec3 viewNormal = normalize(normalMatrix * normal);
  vec3 viewDir = normalize(-mvPosition.xyz);
  vViewDot = dot(viewNormal, viewDir);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const DOT_FRAGMENT_SHADER = `
uniform float uOpacity;
uniform float uPointOpacity;
uniform float uDepthFade;
uniform float uBackfaceOpacity;
uniform float uFresnelBoost;
uniform float uObjectViewNear;
uniform float uObjectViewFar;
varying vec3 vColor;
varying float vAlphaScale;
varying float vViewZ;
varying float vViewDot;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float tDepth = clamp((vViewZ - uObjectViewNear) / max(0.05, uObjectViewFar - uObjectViewNear), 0.0, 1.0);
  float softness = mix(0.40, 0.14, uDepthFade * tDepth);
  float circle = 1.0 - smoothstep(softness, 0.5, d);
  if (circle < 0.01) discard;
  float depthAlpha = 1.0 - uDepthFade * smoothstep(0.05, 1.0, tDepth) * 0.78;
  float backAlpha = vViewDot < 0.0 ? mix(uBackfaceOpacity, 1.0, smoothstep(-0.35, 0.0, vViewDot)) : 1.0;
  float fresnel = pow(1.0 - clamp(abs(vViewDot), 0.0, 1.0), 1.6);
  float fresnelWeight = mix(1.0 - 0.28 * clamp(uFresnelBoost, 0.0, 1.0), 1.0 + 0.55 * uFresnelBoost, fresnel);
  vec3 shadedColor = mix(vColor, vColor * (1.0 + 0.18 * uFresnelBoost), fresnel);
  float alpha = clamp(uOpacity * uPointOpacity * vAlphaScale * circle * depthAlpha * backAlpha * fresnelWeight, 0.0, 1.0);
  gl_FragColor = vec4(shadedColor, alpha);
}
`;

export function createPointCloudDotMaterial(opts: {
  particleSize: number;
  opacity: number;
  pointOpacity?: number;
  depthFade: number;
  backfaceOpacity: number;
  fresnelBoost?: number;
}): THREE.ShaderMaterial {
  const pixelRatio = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  return new THREE.ShaderMaterial({
    uniforms: {
      uPointSize: { value: opts.particleSize * 900 * pixelRatio },
      uOpacity: { value: opts.opacity },
      uPointOpacity: { value: opts.pointOpacity ?? 1 },
      uDepthFade: { value: opts.depthFade },
      uBackfaceOpacity: { value: opts.backfaceOpacity },
      uFresnelBoost: { value: opts.fresnelBoost ?? 0.35 },
      uObjectViewNear: { value: 7.4 },
      uObjectViewFar: { value: 9.6 },
    },
    vertexShader: DOT_VERTEX_SHADER,
    fragmentShader: DOT_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
}

const _tmpCenter = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();

/** Computes object-local view-space depth bounds (`uObjectViewNear`, `uObjectViewFar`) per frame. */
export function updatePointCloudObjectDepthUniforms(points: THREE.Points, camera: THREE.Camera): void {
  const mat = points.material;
  if (!(mat instanceof THREE.ShaderMaterial) || !mat.uniforms.uObjectViewNear) return;
  if (!points.geometry.boundingSphere) {
    points.geometry.computeBoundingSphere();
  }
  const sphere = points.geometry.boundingSphere;
  if (!sphere) return;
  _tmpCenter.copy(sphere.center).applyMatrix4(points.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
  points.matrixWorld.decompose(_tmpPos, _tmpQuat, _tmpScale);
  const maxScale = Math.max(Math.abs(_tmpScale.x), Math.abs(_tmpScale.y), Math.abs(_tmpScale.z), 0.01);
  const worldRadius = Math.max(0.05, sphere.radius * maxScale);
  const centerDepth = -_tmpCenter.z;
  const near = Math.max(0.1, centerDepth - worldRadius);
  const far = Math.max(near + 0.1, centerDepth + worldRadius);
  mat.uniforms.uObjectViewNear.value = near;
  mat.uniforms.uObjectViewFar.value = far;
}
