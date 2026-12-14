import { torusKnotGeometry } from './proceduralGeometry3d';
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

interface EdgeRecord { ax: number; ay: number; az: number; bx: number; by: number; bz: number; nx: number; ny: number; nz: number; length: number; cumLength: number; }

function collectTriangles(source: THREE.BufferGeometry | THREE.Object3D, externalMatrix?: THREE.Matrix4): { tris: TriRecord[]; totalArea: number; edges: EdgeRecord[] } {
  const tris: TriRecord[] = [];
  const edgeMap = new Map<string, { edge: EdgeRecord; faces: THREE.Vector3[] }>();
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
  const edgeKey = (x: number, y: number, z: number) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
  const addEdge = (a: THREE.Vector3, b: THREE.Vector3, face: THREE.Vector3) => {
    const ka = edgeKey(a.x, a.y, a.z), kb = edgeKey(b.x, b.y, b.z);
    if (ka === kb) return;
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    let entry = edgeMap.get(key);
    if (!entry) {
      entry = { edge: { ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, nx: 0, ny: 0, nz: 0, length: a.distanceTo(b), cumLength: 0 }, faces: [] };
      edgeMap.set(key, entry);
    }
    if (entry.faces.length < 3) entry.faces.push(face.clone());
  };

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
      addEdge(va, vb, cross); addEdge(vb, vc, cross); addEdge(vc, va, cross);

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
    pushGeometry(source, externalMatrix);
  } else {
    source.updateMatrixWorld(true);
    source.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        pushGeometry(obj.geometry, obj.matrixWorld);
      }
    });
  }
  const edges: EdgeRecord[] = [];
  let edgeLength = 0;
  for (const { edge, faces } of edgeMap.values()) {
    if (faces.length === 2 && faces[0].dot(faces[1]) > 0.82) continue;
    const n = new THREE.Vector3(); for (const face of faces) n.add(face); n.normalize();
    edge.nx = n.x; edge.ny = n.y; edge.nz = n.z;
    edgeLength += edge.length; edge.cumLength = edgeLength; edges.push(edge);
  }
  return { tris, totalArea, edges };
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
function sampleEdges(edges: EdgeRecord[], count: number, seed: number, mode: PointSamplingMode): SampledSurfaceCloud {
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const total = edges.at(-1)?.cumLength ?? 0;
  if (!count || !total) return { positions, normals };
  for (let i = 0; i < count; i++) {
    const u = (mode === 'random' ? hashUnit(seed, i, 41) : (i + (mode === 'lattice' ? 0.5 : hashUnit(seed, i, 41))) / count) * total;
    let lo = 0, hi = edges.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (edges[mid].cumLength < u) lo = mid + 1; else hi = mid; }
    const e = edges[lo], prev = lo ? edges[lo - 1].cumLength : 0, t = Math.max(0, Math.min(1, (u - prev) / Math.max(1e-9, e.length)));
    const o = i * 3;
    positions[o] = e.ax + (e.bx - e.ax) * t; positions[o + 1] = e.ay + (e.by - e.ay) * t; positions[o + 2] = e.az + (e.bz - e.az) * t;
    normals[o] = e.nx; normals[o + 1] = e.ny; normals[o + 2] = e.nz;
  }
  return { positions, normals };
}

function sampleTriangles(tris: TriRecord[], totalArea: number, count: number, seed: number, mode: PointSamplingMode, edges: EdgeRecord[] = [], edgeEmphasis = 0): SampledSurfaceCloud {
  if (!count || !tris.length || totalArea <= 0) return { positions: new Float32Array(0), normals: new Float32Array(0) };
  const edgeCount = edges.length ? Math.min(count, Math.max(0, Math.round(count * Math.min(1, Math.max(0, edgeEmphasis))))) : 0;
  if (edgeCount > 0) {
    const surface = sampleTriangles(tris, totalArea, count - edgeCount, seed, mode);
    const edge = sampleEdges(edges, edgeCount, seed, mode);
    const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
    positions.set(surface.positions); positions.set(edge.positions, surface.positions.length); normals.set(surface.normals); normals.set(edge.normals, surface.normals.length);
    return { positions, normals };
  }
  if (mode === 'random') return sampleStratifiedTriangles(tris, totalArea, count, seed);
  const oversample = Math.min(Math.max(count * 4, count + 256), 24000);
  const candidates = sampleStratifiedTriangles(tris, totalArea, oversample, seed);
  if (mode === 'lattice') return latticeFilterCloud(candidates, totalArea, count);
  return poissonFilterCloud(candidates, totalArea, count);
}

export function sampleObjectSurface(
  source: THREE.BufferGeometry | THREE.Object3D,
  count: number,
  seed = 1,
  mode: PointSamplingMode = 'poisson',
  edgeEmphasis = 0,
): SampledSurfaceCloud {
  const { tris, totalArea, edges } = collectTriangles(source);
  if (tris.length === 0 || totalArea <= 0) return sampleFibonacciSphere(count, 0.85);
  const resolvedMode = mode === 'auto' ? 'poisson' : mode;
  if (source instanceof THREE.SphereGeometry && source.parameters.phiLength >= Math.PI * 2 - 1e-6 && source.parameters.thetaLength >= Math.PI - 1e-6) {
    return sampleSphericalCloud(count, seed, mode, source.parameters.radius);
  }
  return sampleTriangles(tris, totalArea, count, seed, resolvedMode, edges, edgeEmphasis);
}

/** Largest-remainder allocation: explicit floors are clamped and balanced before area-weighted remainder. */
export function allocateGroupPointCounts(areas: readonly number[], count: number, floors: readonly number[] = []): number[] {
  const n = areas.length, total = Math.max(0, Math.floor(count));
  if (!n || !total) return Array(n).fill(0);
  const active = areas.map((a, i) => a > 1e-12 ? i : -1).filter((i) => i >= 0);
  if (!active.length) return Array(n).fill(0);
  const areaSum = active.reduce((sum, i) => sum + areas[i], 0);
  const weights = active.map((i) => Math.max(0, Math.min(1, Number.isFinite(floors[i]) ? floors[i] : 0)));
  const floorSum = weights.reduce((a, b) => a + b, 0);
  const floorScale = floorSum > 1 ? 1 / floorSum : 1;
  const allocation = Array(n).fill(0) as number[];
  const quota = (a: number) => Math.max(0, a / Math.max(1e-12, areaSum));
  // One point for each represented part when possible, before optional floors.
  if (total >= active.length) for (const i of active) allocation[i] = 1;
  const desired = active.map((i, j) => Math.max(allocation[i], Math.floor(total * weights[j] * floorScale)));
  const floorTotal = desired.reduce((a, b) => a + b, 0);
  if (floorTotal > total) {
    const scale = total / floorTotal;
    for (let j = 0; j < active.length; j++) allocation[active[j]] = Math.floor(desired[j] * scale);
  } else for (let j = 0; j < active.length; j++) allocation[active[j]] = desired[j];
  const remaining = total - allocation.reduce((a, b) => a + b, 0);
  const raw = active.map((i) => remaining * quota(areas[i]));
  const extras = raw.map(Math.floor);
  for (let j = 0; j < active.length; j++) allocation[active[j]] += extras[j];
  let left = total - allocation.reduce((a, b) => a + b, 0);
  const order = active.map((i, j) => ({ i, j, remainder: raw[j] - extras[j], priority: weights[j] + quota(areas[i]) })).sort((a, b) => b.remainder - a.remainder || b.priority - a.priority || a.i - b.i);
  for (let k = 0; left > 0; k++, left--) allocation[order[k % order.length].i]++;
  return allocation;
}

/** Samples transformed Group3D meshes in their shared frame, preserving floors across radial instances. */
export function sampleGroupSurface(source: THREE.Object3D, count: number, seed: number, mode: PointSamplingMode = 'poisson', edgeEmphasis = 0): SampledSurfaceCloud {
  source.updateMatrixWorld(true);
  const parts = new Map<string, { tris: TriRecord[]; edges: EdgeRecord[]; area: number; floor: number }>();
  source.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const id = String(obj.userData.groupPartId ?? obj.uuid);
    const entry = parts.get(id) ?? { tris: [], edges: [], area: 0, floor: 0 };
    const collected = collectTriangles(obj.geometry, obj.matrixWorld);
    entry.tris.push(...collected.tris); entry.edges.push(...collected.edges); entry.area += collected.totalArea;
    entry.floor = Math.max(entry.floor, Number(obj.userData.pointWeight) || 0);
    parts.set(id, entry);
  });
  const entries = [...parts.values()].filter((part) => part.area > 1e-12);
  if (!entries.length) return sampleFibonacciSphere(count, 0.85);
  const allocation = allocateGroupPointCounts(entries.map((part) => part.area), count, entries.map((part) => part.floor));
  const positions = new Float32Array(Math.max(0, Math.floor(count)) * 3), normals = new Float32Array(positions.length);
  let offset = 0;
  for (let i = 0; i < entries.length; i++) {
    const part = entries[i], n = allocation[i];
    if (!n) continue;
    let total = 0;
    for (const tri of part.tris) {
      const a = tri.ax, b = tri.ay, c = tri.az;
      const abx = tri.bx - a, aby = tri.by - b, abz = tri.bz - c;
      const acx = tri.cx - a, acy = tri.cy - b, acz = tri.cz - c;
      total += 0.5 * Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx);
      tri.cumArea = total;
    }
    let edgeTotal = 0; for (const edge of part.edges) { edgeTotal += edge.length; edge.cumLength = edgeTotal; }
    const cloud = sampleTriangles(part.tris, total, n, (seed + Math.imul(i + 1, 0x9e3779b1)) | 0, mode === 'auto' ? 'poisson' : mode, part.edges, edgeEmphasis);
    positions.set(cloud.positions, offset * 3); normals.set(cloud.normals, offset * 3); offset += n;
  }
  return { positions, normals };
}

/** Structured parametric/UV surface lattice sampler for analytical primitives. */
export function sampleAnalyticalLattice(shape: Primitive3DShape, count: number, seed = 1, knotP = 2, knotQ = 3, tubeRadius = 0.06): SampledSurfaceCloud {
  if (shape === 'sphere') {
    return sampleFibonacciSphere(count, 0.86, seed);
  }
  if (shape === 'torusKnot') { const geometry = torusKnotGeometry(knotP, knotQ, tubeRadius); const cloud = sampleObjectSurface(geometry, count, seed, 'lattice'); geometry.dispose(); return cloud; }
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

/** Full-domain equal-area directions. Latitude is a uniform z/y coordinate, not uniform degrees. */
function sphericalDirection(i: number, domain: number, seed: number, mode: PointSamplingMode): [number, number, number] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const phase = seed === 0 ? 0 : ((seed * 0.37) % (Math.PI * 2));
  const random = mode === 'random' || mode === 'poisson';
  const y = random ? 1 - 2 * hashUnit(seed, i, 31) : 1 - 2 * ((i + 0.5) / Math.max(1, domain));
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = random ? hashUnit(seed, i, 32) * Math.PI * 2 : golden * i + phase;
  return [Math.cos(theta) * r, y, Math.sin(theta) * r];
}

/** Selects evenly from a full spherical domain, optionally applying a mask before thinning. */
export function sampleSphericalCloud(
  count: number,
  seed: number,
  mode: PointSamplingMode,
  radius: number,
  mask?: (direction: [number, number, number]) => boolean,
): SampledSurfaceCloud {
  count = Math.max(0, Math.floor(count));
  const effectiveMode = mode === 'auto' ? 'lattice' : mode;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  if (!count) return { positions, normals };
  const domain = mask ? Math.max(16384, Math.min(450000, count * 48)) : (effectiveMode === 'poisson' ? Math.max(count * 6, 2048) : count);
  const candidates: number[] = [];
  // Flatten accepted directions; for a mask sample the entire sphere before selecting, never just its first latitude bands.
  for (let i = 0; i < domain; i++) {
    const d = sphericalDirection(i, domain, seed, effectiveMode);
    if (!mask || mask(d)) candidates.push(d[0], d[1], d[2]);
  }
  const candidateCount = candidates.length / 3;
  if (!candidateCount) return { positions, normals };
  const write = (index: number, src: number) => {
    const a = index * 3, b = src * 3;
    const nx = candidates[b], ny = candidates[b + 1], nz = candidates[b + 2];
    normals[a] = nx; normals[a + 1] = ny; normals[a + 2] = nz;
    positions[a] = nx * radius; positions[a + 1] = ny * radius; positions[a + 2] = nz * radius;
  };
  if (effectiveMode === 'poisson' && candidateCount > count) {
    const cloud = { positions: new Float32Array(candidates), normals: new Float32Array(candidates) };
    // Use chord-space exclusion on unit directions; mask area is measured from the full-domain acceptance ratio.
    const area = 4 * Math.PI * (mask ? candidateCount / domain : 1);
    const chosen = poissonFilterCloud(cloud, area, count);
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      normals[o] = chosen.normals[o]; normals[o + 1] = chosen.normals[o + 1]; normals[o + 2] = chosen.normals[o + 2];
      positions[o] = normals[o] * radius; positions[o + 1] = normals[o + 1] * radius; positions[o + 2] = normals[o + 2] * radius;
    }
  } else {
    for (let i = 0; i < count; i++) {
      const src = candidateCount >= count ? Math.min(candidateCount - 1, Math.floor((i + 0.5) * candidateCount / count)) : i % candidateCount;
      write(i, src);
    }
  }
  return { positions, normals };
}

function sampleFibonacciSphere(count: number, radius: number, seed = 1): SampledSurfaceCloud {
  return sampleSphericalCloud(count, seed, 'lattice', radius);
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

/** Full-sphere, degree/radian-safe land mask used by every spherical sampling mode. */
function earthDirectionIsLand(d: [number, number, number]): boolean {
  const latDeg = THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, Math.min(1, d[1]))));
  const lonDeg = THREE.MathUtils.radToDeg(Math.atan2(d[2], d[0]));
  return isEarthLandMask(latDeg, lonDeg);
}

/** Samples land with a full-sphere area-balanced domain; optional shell has its own independent seed/domain. */
export function sampleEarthContinents(
  count: number,
  seed = 1,
  opts: { silhouetteDots?: boolean; mode?: PointSamplingMode } = {},
): SampledSurfaceCloud {
  count = Math.max(0, Math.floor(count));
  const radius = 0.88;
  const silhouetteBudget = opts.silhouetteDots ? Math.min(Math.max(0, count - 1), Math.floor(count * 0.15)) : 0;
  const landTarget = count - silhouetteBudget;
  const mode = opts.mode ?? 'auto';
  const land = sampleSphericalCloud(landTarget, seed, mode, radius, earthDirectionIsLand);
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const alphaScales = new Float32Array(count).fill(1);
  positions.set(land.positions); normals.set(land.normals);
  if (silhouetteBudget > 0) {
    const shell = sampleSphericalCloud(silhouetteBudget, (seed + 0x9e3779b1) | 0, mode, radius);
    positions.set(shell.positions, landTarget * 3); normals.set(shell.normals, landTarget * 3);
    alphaScales.fill(0.22, landTarget);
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
