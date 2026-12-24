/**
 * v0.14.1 (Wave 2 / spec 2.2 + bob-pack-2 1.8/2.9): pure-TS primitive
 * builders. Metres / Z-up / centred on origin (bob-pack-2 1.8). Every
 * builder emits a watertight, outward-oriented solid (orient() by signed
 * volume). Signature defaults & clamps follow bob-pack-2 1.8 exactly:
 *   segs clamp 3..4096 (sphere min 4), rings 3..2048, rings = max(segs/2,12).
 * Concave / holed outlines (extrude2d with holes, gear plates) live in
 * manifoldOps.ts (WASM CrossSection) because they need robust triangulation.
 */

import {
  type SolidMesh,
  mergeMeshes,
  orient,
  signedVolume,
  U32,
} from './mesh';

export function clampSegs(segs: number, min = 3): number {
  if (!Number.isFinite(segs)) return 32;
  return Math.min(4096, Math.max(min, Math.round(segs)));
}

export function clampRings(rings: number): number {
  if (!Number.isFinite(rings)) return 12;
  return Math.min(2048, Math.max(3, Math.round(rings)));
}

export function defaultRings(segs: number): number {
  return Math.max(Math.floor(segs / 2), 12);
}

/** circle(r, n): CCW from +x (bob-pack-2 2.9). */
export function circle2d(r: number, n: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const segs = clampSegs(n);
  for (let i = 0; i < segs; i++) {
    const a = (2 * Math.PI * i) / segs;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return pts;
}

/** Triangulate a CONVex polygon as a centroid fan (used for caps). */
function fanCap(
  ring: number[], // vertex indices, one ring
  positions: number[],
  z: number,
  reverse: boolean
): number[] {
  // centroid vertex
  let cx = 0;
  let cy = 0;
  for (const vi of ring) {
    cx += positions[vi * 3];
    cy += positions[vi * 3 + 1];
  }
  cx /= ring.length;
  cy /= ring.length;
  const centerIdx = positions.length / 3;
  positions.push(cx, cy, z);
  const out: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (reverse) out.push(centerIdx, b, a);
    else out.push(centerIdx, a, b);
  }
  return out;
}

function ringIndices(positions: number[], z: number, pts: Array<[number, number]>): number[] {
  const out: number[] = [];
  for (const [x, y] of pts) {
    out.push(positions.length / 3);
    positions.push(x, y, z);
  }
  return out;
}

// ---------------------------------------------------------------------------
// box|cube(sx, sy=sx, sz=sy) — 8 verts by bit pattern, 6 quads (2.9)
// ---------------------------------------------------------------------------

export function makeBox(sx: number, sy = sx, sz = sy): SolidMesh {
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const positions = new Float32Array(24);
  for (let i = 0; i < 8; i++) {
    positions[i * 3] = i & 1 ? hx : -hx;
    positions[i * 3 + 1] = i & 2 ? hy : -hy;
    positions[i * 3 + 2] = i & 4 ? hz : -hz;
  }
  // 6 quads (bit pattern: x=bit0, y=bit1, z=bit2); orient() fixes winding
  const quads: number[][] = [
    [0, 2, 3, 1], // z-
    [4, 5, 7, 6], // z+
    [0, 1, 5, 4], // y-
    [2, 6, 7, 3], // y+
    [0, 4, 6, 2], // x-
    [1, 3, 7, 5], // x+
  ];
  const indices: number[] = [];
  for (const [a, b, c, d] of quads) {
    indices.push(a, b, c, a, c, d);
  }
  return orient({ positions, indices: new Uint32Array(indices) });
}

// ---------------------------------------------------------------------------
// cyl|r=(r=0.5, h=1, segs=32) — spans z -h/2..h/2, centroid caps
// ---------------------------------------------------------------------------

export function makeCyl(r: number, h: number, segs = 32): SolidMesh {
  const n = clampSegs(segs);
  const positions: number[] = [];
  const indices: number[] = [];
  const bottom = ringIndices(positions, -h / 2, circle2d(r, n));
  const top = ringIndices(positions, h / 2, circle2d(r, n));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(bottom[i], bottom[j], top[j], bottom[i], top[j], top[i]);
  }
  indices.push(...fanCap(bottom, positions, -h / 2, true));
  indices.push(...fanCap(top, positions, h / 2, false));
  return orient({ positions: new Float32Array(positions), indices: new Uint32Array(indices) });
}

// ---------------------------------------------------------------------------
// cone(r0=0.5, r1=0, h=1, segs=32) — spans z -h/2..h/2 (pole when r=0)
// ---------------------------------------------------------------------------

export function makeCone(r0: number, r1 = 0, h = 1, segs = 32): SolidMesh {
  const n = clampSegs(segs);
  const positions: number[] = [];
  const indices: number[] = [];
  const bottom = r0 > 1e-12 ? ringIndices(positions, -h / 2, circle2d(r0, n)) : null;
  const top = r1 > 1e-12 ? ringIndices(positions, h / 2, circle2d(r1, n)) : null;
  const bottomPole = bottom === null ? (positions.push(0, 0, -h / 2), positions.length / 3 - 1) : -1;
  const topPole = top === null ? (positions.push(0, 0, h / 2), positions.length / 3 - 1) : -1;
  if (bottom && top) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(bottom[i], bottom[j], top[j], bottom[i], top[j], top[i]);
    }
  } else if (bottom && topPole >= 0) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(bottom[i], bottom[j], topPole);
    }
  } else if (bottomPole >= 0 && top) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(bottomPole, top[j], top[i]);
    }
  } else {
    throw new Error('cone: both radii are zero');
  }
  if (bottom) indices.push(...fanCap(bottom, positions, -h / 2, true));
  if (top) indices.push(...fanCap(top, positions, h / 2, false));
  return orient({ positions: new Float32Array(positions), indices: new Uint32Array(indices) });
}

// ---------------------------------------------------------------------------
// revolve|lathe(profile=[(r,z)...], segs=32) — bob-pack-2 2.9 exact:
// r < 1e-12 => pole; first==last (dist<1e-7) = closed ring, no caps;
// open profile gets end caps; dedup keeps points >= 1e-9 apart; orient().
// ---------------------------------------------------------------------------

export function makeRevolve(profile: Array<[number, number]>, segs = 32): SolidMesh {
  const n = clampSegs(segs);
  // dedup (>= 1e-9 apart)
  const pts: Array<[number, number]> = [];
  for (const [r, z] of profile) {
    if (pts.length === 0) {
      pts.push([r, z]);
      continue;
    }
    const [pr, pz] = pts[pts.length - 1];
    if (Math.abs(r - pr) < 1e-9 && Math.abs(z - pz) < 1e-9) continue;
    pts.push([r, z]);
  }
  if (pts.length < 2) throw new Error('revolve: profile needs >= 2 distinct points');
  const first = pts[0];
  const last = pts[pts.length - 1];
  let closedRing =
    pts.length > 3 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-7;
  // v0.14.14: an OPEN profile whose two ends both sit off the axis already
  // describes a closed cross-section — a bezel ring, a case wall, a washer.
  // Sweeping it and then capping BOTH ends with an axis-fan filled the hole
  // (the caps close r>0 down to r=0), so `revolve([(17,…),(18.4,…)])` built a
  // solid disc: the Caliber 02 gold bezel painted an opaque plate over the
  // sapphire crystal and the skeleton dial. Close such a profile last->first
  // instead — that is the ring the author drew. Profiles that start or end on
  // the axis (cups, vases, spheres) and two-point profiles keep the historic
  // cap behaviour, which is what closes them against r=0.
  if (!closedRing && pts.length > 3 && first[0] > 1e-12 && last[0] > 1e-12) {
    pts.push([first[0], first[1]]);
    closedRing = true;
  }

  const positions: number[] = [];
  const indices: number[] = [];
  // Closed ring: the last point duplicates the first — build rings for the
  // unique points only and close the loop cyclically (shared seam verts).
  const ringPts: Array<[number, number]> = closedRing ? pts.slice(0, -1) : pts;
  const rings: number[] = [];
  for (const [r, z] of ringPts) {
    if (r < 1e-12) {
      positions.push(0, 0, z);
      rings.push(positions.length / 3 - 1);
    } else {
      const start = positions.length / 3;
      ringIndices(positions, z, circle2d(r, n));
      rings.push(start);
    }
  }
  const segCount = ringPts.length;
  for (let pi = 0; pi < segCount; pi++) {
    const nextPi = closedRing ? (pi + 1) % ringPts.length : pi + 1;
    if (!closedRing && nextPi >= ringPts.length) break;
    const r0 = ringPts[pi][0];
    const r1 = ringPts[nextPi][0];
    const a = rings[pi];
    const b = rings[nextPi];
    const poleA = r0 < 1e-12;
    const poleB = r1 < 1e-12;
    if (poleA && !poleB) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        indices.push(a, b + j, b + i);
      }
    } else if (!poleA && poleB) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        indices.push(a + i, a + j, b);
      }
    } else if (!poleA && !poleB) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        indices.push(a + i, a + j, b + j, a + i, b + j, b + i);
      }
    }
  }
  // end caps for open profiles (r > 0 ends)
  if (!closedRing) {
    const firstR = ringPts[0][0];
    const lastR = ringPts[ringPts.length - 1][0];
    if (firstR > 1e-12) {
      const ring = Array.from({ length: n }, (_, i) => rings[0] + i);
      indices.push(...fanCap(ring, positions, ringPts[0][1], true));
    }
    if (lastR > 1e-12) {
      const ring = Array.from({ length: n }, (_, i) => rings[ringPts.length - 1] + i);
      indices.push(...fanCap(ring, positions, ringPts[ringPts.length - 1][1], false));
    }
  }
  return orient({ positions: new Float32Array(positions), indices: new Uint32Array(indices) });
}

// ---------------------------------------------------------------------------
// sphere|uvsphere(r=0.5, segs=32, rings=max(segs/2,12)) — latitude -> revolve
// ---------------------------------------------------------------------------

export function makeSphere(r: number, segs = 32, rings?: number): SolidMesh {
  const nSegs = clampSegs(segs, 4);
  const nRings = clampRings(rings ?? defaultRings(nSegs));
  const profile: Array<[number, number]> = [];
  for (let i = 0; i <= nRings; i++) {
    const theta = (Math.PI * i) / nRings; // 0 = bottom pole
    profile.push([r * Math.sin(theta), -r * Math.cos(theta)]);
  }
  return makeRevolve(profile, nSegs);
}

// ---------------------------------------------------------------------------
// icosphere(r=0.5, subdiv=1) —12 verts t=(1+sqrt5)/2, 20 tris, midpoint
// cache then project to radius; subdiv clamped 6 (bob-pack-2 2.9)
// ---------------------------------------------------------------------------

export function makeIcosphere(r: number, subdiv = 1): SolidMesh {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw: number[][] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  let verts = raw.map(([x, y, z]) => {
    const len = Math.sqrt(x * x + y * y + z * z);
    return [x / len, y / len, z / len];
  });
  let faces: number[][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const levels = Math.min(6, Math.max(0, Math.round(subdiv)));
  for (let level = 0; level < levels; level++) {
    const midCache = new Map<string, number>();
    const mid = (a: number, b: number): number => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const hit = midCache.get(key);
      if (hit !== undefined) return hit;
      const va = verts[a];
      const vb = verts[b];
      const m = [(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2];
      const len = Math.sqrt(m[0] * m[0] + m[1] * m[1] + m[2] * m[2]);
      verts.push([m[0] / len, m[1] / len, m[2] / len]);
      const idx = verts.length - 1;
      midCache.set(key, idx);
      return idx;
    };
    const next: number[][] = [];
    for (const [a, b, c] of faces) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  const positions = new Float32Array(verts.length * 3);
  for (let i = 0; i < verts.length; i++) {
    positions[i * 3] = verts[i][0] * r;
    positions[i * 3 + 1] = verts[i][1] * r;
    positions[i * 3 + 2] = verts[i][2] * r;
  }
  const indices = new Uint32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i++) {
    indices[i * 3] = faces[i][0];
    indices[i * 3 + 1] = faces[i][1];
    indices[i * 3 + 2] = faces[i][2];
  }
  return orient({ positions, indices });
}

// ---------------------------------------------------------------------------
// torus(R=1, r=0.25, segs=32, rings=..) — in XY plane (bob-pack-2 1.8)
// ---------------------------------------------------------------------------

export function makeTorus(R: number, r = 0.25, segs = 32, rings?: number): SolidMesh {
  const nSegs = clampSegs(segs);
  const nRings = clampRings(rings ?? defaultRings(nSegs));
  const positions: number[] = [];
  const indices: number[] = [];
  const grid: number[][] = [];
  for (let i = 0; i < nSegs; i++) {
    const phi = (2 * Math.PI * i) / nSegs;
    const row: number[] = [];
    for (let j = 0; j < nRings; j++) {
      const theta = (2 * Math.PI * j) / nRings;
      const cx = Math.cos(phi);
      const cy = Math.sin(phi);
      const x = (R + r * Math.cos(theta)) * cx;
      const y = (R + r * Math.cos(theta)) * cy;
      const z = r * Math.sin(theta);
      row.push(positions.length / 3);
      positions.push(x, y, z);
    }
    grid.push(row);
  }
  for (let i = 0; i < nSegs; i++) {
    const i2 = (i + 1) % nSegs;
    for (let j = 0; j < nRings; j++) {
      const j2 = (j + 1) % nRings;
      const a = grid[i][j];
      const b = grid[i2][j];
      const c = grid[i2][j2];
      const d = grid[i][j2];
      indices.push(a, b, c, a, c, d);
    }
  }
  return orient({ positions: new Float32Array(positions), indices: new Uint32Array(indices) });
}

// ---------------------------------------------------------------------------
// pipe|tube_cyl(ro=0.5, ri=0.4, h=1, segs=32) — 4 verts/seg, 4 quads/seg
// (bob-pack-2 2.9 make_pipe): outer wall, inner wall, top ring, bottom ring
// ---------------------------------------------------------------------------

export function makePipe(ro: number, ri: number, h: number, segs = 32): SolidMesh {
  if (!(ri < ro)) throw new Error('pipe: ri < ro required');
  const n = clampSegs(segs);
  const positions: number[] = [];
  const indices: number[] = [];
  const outerB = ringIndices(positions, -h / 2, circle2d(ro, n));
  const outerT = ringIndices(positions, h / 2, circle2d(ro, n));
  const innerB = ringIndices(positions, -h / 2, circle2d(ri, n));
  const innerT = ringIndices(positions, h / 2, circle2d(ri, n));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // outer wall (outward)
    indices.push(outerB[i], outerB[j], outerT[j], outerB[i], outerT[j], outerT[i]);
    // inner wall (faces the bore => inward normal)
    indices.push(innerB[i], innerT[i], innerT[j], innerB[i], innerT[j], innerB[j]);
    // top ring (faces +z)
    indices.push(outerT[i], outerT[j], innerT[j], outerT[i], innerT[j], innerT[i]);
    // bottom ring (faces -z)
    indices.push(innerB[i], innerB[j], outerB[j], innerB[i], outerB[j], outerB[i]);
  }
  return orient({ positions: new Float32Array(positions), indices: new Uint32Array(indices) });
}

// ---------------------------------------------------------------------------
// polygon|ngon(n=6, r=0.5, h=1) — regular, extruded -h/2..h/2 (convex fan)
// ---------------------------------------------------------------------------

export function makePolygon(n: number, r = 0.5, h = 1): SolidMesh {
  const sides = clampSegs(n);
  const pts = circle2d(r, sides);
  const positions: number[] = [];
  const indices: number[] = [];
  const bottom = ringIndices(positions, -h / 2, pts);
  const top = ringIndices(positions, h / 2, pts);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    indices.push(bottom[i], bottom[j], top[j], bottom[i], top[j], top[i]);
  }
  indices.push(...fanCap(bottom, positions, -h / 2, true));
  indices.push(...fanCap(top, positions, h / 2, false));
  return orient({ positions: new Float32Array(positions), indices: new Uint32Array(indices) });
}

/** Merge helper re-export for ops. */
export { mergeMeshes, signedVolume, U32 };
