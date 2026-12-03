import * as THREE from 'three';
import { fbm, terrainHeight, type TerrainShape } from './noise';
import { mulberry32 } from './rng';

/**
 * Poisson-disc scatter with a noise clump mask (Nature spec section 3). Seeded, so Stage and Export place the same
 * instances. Returns plain points so the caller can build instance matrices.
 */
export function poissonDisc(rng: () => number, w: number, h: number, minDist: number, maxPts: number): [number, number][] {
  const cell = minDist / Math.SQRT2;
  const gw = Math.max(1, Math.ceil(w / cell)), gh = Math.max(1, Math.ceil(h / cell));
  const grid = new Int32Array(gw * gh).fill(-1);
  const pts: [number, number][] = [];
  const active: number[] = [];
  const add = (x: number, y: number) => {
    pts.push([x, y]);
    active.push(pts.length - 1);
    grid[Math.floor(y / cell) * gw + Math.floor(x / cell)] = pts.length - 1;
  };
  add(rng() * w, rng() * h);
  while (active.length && pts.length < maxPts) {
    const ai = Math.floor(rng() * active.length);
    const [px, py] = pts[active[ai]];
    let found = false;
    for (let t = 0; t < 20; t++) {
      const a = rng() * Math.PI * 2, r = minDist * (1 + rng());
      const x = px + Math.cos(a) * r, y = py + Math.sin(a) * r;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
      let ok = true;
      for (let j = Math.max(0, gy - 2); j <= Math.min(gh - 1, gy + 2) && ok; j++) {
        for (let i = Math.max(0, gx - 2); i <= Math.min(gw - 1, gx + 2); i++) {
          const n = grid[j * gw + i];
          if (n >= 0 && Math.hypot(pts[n][0] - x, pts[n][1] - y) < minDist) { ok = false; break; }
        }
      }
      if (ok) { add(x, y); found = true; break; }
    }
    if (!found) active.splice(ai, 1);
  }
  return pts;
}

export interface ScatterSpec {
  seed: number;
  count: number;
  area: number;            // square side in local units, centred on the origin
  clump: number;           // 0..1, how strongly instances gather
  terrain: TerrainShape;
  clumpSeed: number;
}

export interface ScatterPlacement { x: number; y: number; z: number; rotY: number; scale: number; tilt: number }

/** Places up to `count` instances over the square. Mask by noise, then take the first `count` that pass. */
export function scatterPlacements(spec: ScatterSpec): ScatterPlacement[] {
  const rng = mulberry32(spec.seed);
  const half = spec.area / 2;
  // Spacing sized so that about 2x the count of points exist before the clump mask.
  const minDist = Math.sqrt((spec.area * spec.area) / Math.max(1, spec.count * 2.2));
  const pts = poissonDisc(rng, spec.area, spec.area, minDist, spec.count * 4);
  // fbm sits near 0.5. A higher clump lifts the threshold, so fewer points pass and the rest gather in patches.
  const threshold = 0.5 - 0.25 * spec.clump;
  const kept: ScatterPlacement[] = [];
  const rejected: ScatterPlacement[] = [];
  for (const [px, py] of pts) {
    const x = px - half, z = py - half;
    const pl: ScatterPlacement = {
      x, y: terrainHeight(x, z, spec.terrain), z,
      rotY: rng() * Math.PI * 2,
      scale: 0.7 + rng() * 0.6,
      tilt: (rng() - 0.5) * (6 * Math.PI / 180),
    };
    const pass = spec.clump <= 0 || fbm(x * 0.9, z * 0.9, spec.clumpSeed) > threshold;
    (pass ? kept : rejected).push(pl);
  }
  // Fill from rejected points, in order, so the requested count is met even under strong clumping.
  const out = [...kept, ...rejected].slice(0, spec.count);
  return out;
}

/** Instance matrices for a placement list, in order. Used by the scene and by the determinism tests. */
export function placementMatrices(placements: ScatterPlacement[], baseScale: number): Float32Array {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const out = new Float32Array(placements.length * 16);
  placements.forEach((pl, i) => {
    e.set(pl.tilt, pl.rotY, 0, 'YXZ');
    q.setFromEuler(e);
    s.setScalar(pl.scale * baseScale);
    p.set(pl.x, pl.y, pl.z);
    m.compose(p, q, s);
    out.set(m.elements, i * 16);
  });
  return out;
}
