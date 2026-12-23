/**
 * Wave 2 part-op geometry + inspector primitives (spec §1.9, §1.15–1.18,
 * §2.3, §3.7–3.9):
 *
 *  - bevel/fillet: §1.18 selectors, §3.7 per-edge cutter profiles
 *    (segs=1 gives the chamfer straight edge automatically), Sculta width
 *    limiting, convex cuts + concave fills.
 *  - shell/solidify/offset: §3.8 convex erode (half-space clip) + general
 *    least-squares vertex offset with fold check.
 *  - loft/sheet (§1.15), sweep/tube (§1.16), spline/bezier/resample.
 *  - subsurf Catmull-Clark (§3.9).
 *  - inspector: u64 directed-edge watertightness, per-part stats
 *    (faces/components/genus/boundary/non-manifold/open_at) and the
 *    near-miss gap detector (§1.10) — the G6 pre-flight gate.
 */
import { bboxOf, orient, weld, mergeMeshes, type SolidMesh } from './mesh';

type V3 = [number, number, number];

const COS_SHARP = Math.cos((30 * Math.PI) / 180) - 1e-9;

// ------------------------------------------------------------ edge analysis

export interface SharpEdge {
  /** min/max vertex indices (a < b). */
  a: number;
  b: number;
  pa: V3;
  pb: V3;
  dir: V3; // unit, pa -> pb
  n1: V3; // normal of the face running a -> b
  n2: V3;
  convex: boolean;
  sharp: boolean;
  len: number;
  mid: V3;
}

export interface EdgeTable {
  edges: SharpEdge[];
  sharp: SharpEdge[];
  byVertex: Map<number, SharpEdge[]>;
  min: V3;
  max: V3;
  diag: number;
  tol: number;
}

function sub(a: number[], b: number[]): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a: number[], b: number[]): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a: number[], b: number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function norm(a: number[]): V3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-15 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
}

/** Build the manifold edge table: per-edge adjacent face normals, sharp and
 * convex classification per §1.18 (works on triangulated meshes: coplanar
 * triangle diagonals are not sharp). */
export function buildEdgeTable(m: SolidMesh): EdgeTable {
  const p = m.positions;
  const bb = bboxOf(m);
  const diag = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
  // directed edge -> face normal
  const run = new Map<number, { next: number; n: V3 }>();
  const faceNorm = (t: number): V3 => {
    const ia = m.indices[t] * 3;
    const ib = m.indices[t + 1] * 3;
    const ic = m.indices[t + 2] * 3;
    const u: V3 = [p[ib] - p[ia], p[ib + 1] - p[ia + 1], p[ib + 2] - p[ia + 2]];
    const v: V3 = [p[ic] - p[ia], p[ic + 1] - p[ia + 1], p[ic + 2] - p[ia + 2]];
    return norm(cross(u, v));
  };
  for (let t = 0; t < m.indices.length; t += 3) {
    const n = faceNorm(t);
    for (let e = 0; e < 3; e++) {
      const i = m.indices[t + e];
      const j = m.indices[t + ((e + 1) % 3)];
      run.set(i * 4294967296 + j, { next: j, n });
    }
  }
  const seen = new Set<number>();
  const edges: SharpEdge[] = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const i = m.indices[t + e];
      const j = m.indices[t + ((e + 1) % 3)];
      const key = i < j ? i * 4294967296 + j : j * 4294967296 + i;
      if (seen.has(key)) continue;
      seen.add(key);
      const f1 = run.get(i * 4294967296 + j); // face running a->b with a=min
      const a = Math.min(i, j);
      const b = Math.max(i, j);
      const f1m = run.get(a * 4294967296 + b);
      const f2m = run.get(b * 4294967296 + a);
      if (!f1m || !f2m) continue; // boundary/non-manifold: skip
      void f1;
      const n1 = f1m.n;
      const n2 = f2m.n;
      const pa: V3 = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]];
      const pb: V3 = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]];
      const d = sub(pb, pa);
      const len = Math.hypot(d[0], d[1], d[2]);
      if (len < 1e-15) continue;
      const dir: V3 = [d[0] / len, d[1] / len, d[2] / len];
      const cr = cross(n1, n2);
      const convex = dot(cr, d) > 0;
      const sharp = dot(n1, n2) < COS_SHARP;
      edges.push({
        a,
        b,
        pa,
        pb,
        dir,
        n1,
        n2,
        convex,
        sharp,
        len,
        mid: [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2],
      });
    }
  }
  const byVertex = new Map<number, SharpEdge[]>();
  for (const e of edges) {
    if (!e.sharp) continue;
    (byVertex.get(e.a) ?? byVertex.set(e.a, []).get(e.a)!).push(e);
    (byVertex.get(e.b) ?? byVertex.set(e.b, []).get(e.b)!).push(e);
  }
  return {
    edges,
    sharp: edges.filter((e) => e.sharp),
    byVertex,
    min: [bb.min[0], bb.min[1], bb.min[2]],
    max: [bb.max[0], bb.max[1], bb.max[2]],
    diag,
    tol: 1e-5 * Math.max(diag, 1),
  };
}

/** §1.18 selector semantics. */
export function selectEdges(t: EdgeTable, selector: string): SharpEdge[] {
  const near = (v: number, c: number): boolean => Math.abs(v - c) <= t.tol;
  const isTop = (e: SharpEdge): boolean => near(e.pa[2], t.max[2]) && near(e.pb[2], t.max[2]);
  const isBottom = (e: SharpEdge): boolean => near(e.pa[2], t.min[2]) && near(e.pb[2], t.min[2]);
  const sel = selector.toLowerCase();
  return t.sharp.filter((e) => {
    switch (sel) {
      case 'vertical':
        return e.convex && Math.abs(e.dir[2]) >= 0.7 - 1e-9;
      case 'horizontal':
        return e.convex && Math.abs(e.dir[2]) <= 0.2;
      case 'top':
      case 'top_rim':
        return e.convex && isTop(e);
      case 'bottom':
      case 'bottom_rim':
        return e.convex && isBottom(e);
      case 'outer_rim':
      case 'rims':
        return e.convex && (isTop(e) || isBottom(e));
      case 'rim':
        return (
          Math.abs(e.dir[2]) < 1e-3 && (Math.abs(e.n1[2]) > 0.99 || Math.abs(e.n2[2]) > 0.99)
        );
      case 'convex':
        return e.convex;
      case 'concave':
        return !e.convex;
      case 'sharp':
      case 'all':
        return true;
      default:
        return true;
    }
  });
}

// ------------------------------------------------------------------ §3.7 bevel

/** Right-handed (e1, e2) basis perpendicular to d: e1 x e2 = d. */
function basisPerp(d: V3): { e1: V3; e2: V3 } {
  const aux: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = norm(cross(d, aux));
  const e2 = cross(d, e1); // e1 x (d x e1) = d
  return { e1, e2 };
}

/** Build the per-edge bevel cutter/filler profile (§3.7 step 5, arc approx
 * with `segs` chords — segs=1 collapses to the chamfer straight edge). */
function edgeProfile(
  e: SharpEdge,
  w: number,
  segs: number
): Array<[number, number]> {
  const sigma = e.convex ? 1 : -1;
  const c = 1 + dot(e.n1, e.n2);
  const k = w / Math.max(1e-9, c);
  // centre: -sigma * k * (n1 + n2)
  const center: V3 = [
    -sigma * k * (e.n1[0] + e.n2[0]),
    -sigma * k * (e.n1[1] + e.n2[1]),
    -sigma * k * (e.n1[2] + e.n2[2]),
  ];
  const t1: V3 = [
    center[0] + sigma * w * e.n1[0],
    center[1] + sigma * w * e.n1[1],
    center[2] + sigma * w * e.n1[2],
  ];
  const t2: V3 = [
    center[0] + sigma * w * e.n2[0],
    center[1] + sigma * w * e.n2[1],
    center[2] + sigma * w * e.n2[2],
  ];
  const { e1, e2 } = basisPerp(e.dir);
  const to2 = (v: V3): [number, number] => [dot(v, e1), dot(v, e2)];
  const O: [number, number] = [0, 0];
  const q1 = to2(t1);
  const q2 = to2(t2);
  const qc = to2(center);
  // minor arc q2 -> q1 around qc (bulges toward O)
  const a2 = Math.atan2(q2[1] - qc[1], q2[0] - qc[0]);
  const a1 = Math.atan2(q1[1] - qc[1], q1[0] - qc[0]);
  let sweep = a1 - a2;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  while (sweep < -Math.PI) sweep += 2 * Math.PI;
  const pts: Array<[number, number]> = [O, q2];
  for (let i = 1; i < segs; i++) {
    const a = a2 + (sweep * i) / segs;
    pts.push([qc[0] + Math.hypot(q2[0] - qc[0], q2[1] - qc[1]) * Math.cos(a), qc[1] + Math.hypot(q2[0] - qc[0], q2[1] - qc[1]) * Math.sin(a)]);
  }
  pts.push(q1);
  return pts;
}

/** Prism from a 2D profile extruded along `dir` through [s0, s1]. */
function profilePrism(
  profile: Array<[number, number]>,
  origin: V3,
  dir: V3,
  s0: number,
  s1: number
): SolidMesh {
  const { e1, e2 } = basisPerp(dir);
  const n = profile.length;
  const positions = new Float32Array(n * 2 * 3);
  for (let s = 0; s < 2; s++) {
    const t = s === 0 ? s0 : s1;
    for (let i = 0; i < n; i++) {
      const [u, v] = profile[i];
      const o = (s * n + i) * 3;
      positions[o] = origin[0] + dir[0] * t + e1[0] * u + e2[0] * v;
      positions[o + 1] = origin[1] + dir[1] * t + e1[1] * u + e2[1] * v;
      positions[o + 2] = origin[2] + dir[2] * t + e1[2] * u + e2[2] * v;
    }
  }
  const tris: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // side quad (i, j) bottom -> top
    tris.push(i, j, n + j, i, n + j, n + i);
  }
  // caps: fan from vertex 0 (profiles are star-shaped from O)
  for (let i = 1; i < n - 1; i++) {
    tris.push(0, i + 1, i); // bottom (s0)
    tris.push(n, n + i, n + i + 1); // top (s1)
  }
  return orient({ positions, indices: new Uint32Array(tris) });
}

export interface BevelResult {
  mesh: SolidMesh;
  /** Edges actually beveled (0 = selector matched nothing). */
  count: number;
}

/** §3.7/§1.9 bevel|chamfer|fillet — convex edges are cut with the arc
 * profile, concave edges are filled (union), batched into one boolean each. */
export function bevelMesh(
  m: SolidMesh,
  selector: string,
  w: number,
  segs: number
): BevelResult {
  const table = buildEdgeTable(m);
  const selected = selectEdges(table, selector);
  if (selected.length === 0 || !(w > 0)) return { mesh: m, count: 0 };

  // §3.7 step 2 width limiting: never wider than half of any other sharp
  // edge leaving the ends (per-face narrowing via |q| * 0.5 * sin(angle)).
  const height = table.max[2] - table.min[2];
  const bothRims = ['top', 'bottom', 'outer_rim', 'rims', 'rim', 'all', 'sharp'].includes(
    selector.toLowerCase()
  );
  const cuts: SolidMesh[] = [];
  const fills: SolidMesh[] = [];
  const eps = 1e-6 * Math.max(table.diag, 1);
  let count = 0;
  for (const e of selected) {
    let wi = w;
    for (const v of [e.a, e.b]) {
      for (const q of table.byVertex.get(v) ?? []) {
        if (q === e) continue;
        const s = Math.abs(dot(q.dir, e.dir)); // |q_hat x e_hat| = sin
        const lim = q.len * 0.5 * Math.sqrt(Math.max(0, 1 - s * s));
        if (lim < wi) wi = lim;
      }
    }
    // z-prism rim cap (§3.7 step 2)
    const onTop = Math.abs(e.pa[2] - table.max[2]) <= table.tol && Math.abs(e.pb[2] - table.max[2]) <= table.tol;
    const onBottom = Math.abs(e.pa[2] - table.min[2]) <= table.tol && Math.abs(e.pb[2] - table.min[2]) <= table.tol;
    if ((onTop || onBottom) && height > 0) {
      wi = Math.min(wi, height * (bothRims ? 0.45 : 0.9));
    }
    if (!(wi > 1e-12)) continue;
    const profile = edgeProfile(e, wi, Math.max(1, Math.min(64, Math.round(segs))));
    const prism = profilePrism(profile, e.pa, e.dir, -eps, e.len + eps);
    (e.convex ? cuts : fills).push(prism);
    count++;
  }
  if (count === 0) return { mesh: m, count: 0 };
  // Part 0.4 (W3-G0): a degenerate boolean must never swallow the specimen.
  // `bevel("all", …)` on `box()` once returned an empty/degenerate mesh in the
  // live audit, so the whole part vanished while its siblings rendered. Keep
  // the un-beveled solid whenever the kernel answer is not a usable solid.
  const usable = (mesh: SolidMesh): SolidMesh | null => {
    if (!mesh || mesh.indices.length < 3 || mesh.positions.length < 9) return null;
    for (let i = 0; i < mesh.indices.length; i++) {
      if (mesh.indices[i] * 3 + 2 >= mesh.positions.length) return null;
    }
    for (let i = 0; i < mesh.positions.length; i++) {
      if (!Number.isFinite(mesh.positions[i])) return null;
    }
    return mesh;
  };
  let out = m;
  if (fills.length > 0) {
    // concave fills first (§3.7 step 6)
    const filled = usable(unionSync(out, fills));
    if (filled) out = filled;
  }
  if (cuts.length > 0) {
    const cut = usable(subtractSync(out, mergeMeshes(cuts)));
    if (cut) out = cut;
  }
  return { mesh: out, count };
}

// Boolean hooks — wired by eval.ts (kernel) to avoid a circular import.
type BinOp = (a: SolidMesh, b: SolidMesh) => SolidMesh;
let subtractImpl: BinOp = () => {
  throw new Error('boolean backend not installed');
};
let unionImpl: (a: SolidMesh, rest: SolidMesh[]) => SolidMesh = () => {
  throw new Error('boolean backend not installed');
};
export function installBooleans(
  cut: BinOp,
  union: (a: SolidMesh, rest: SolidMesh[]) => SolidMesh
): void {
  subtractImpl = cut;
  unionImpl = union;
}
function subtractSync(a: SolidMesh, b: SolidMesh): SolidMesh {
  return subtractImpl(a, b);
}
function unionSync(a: SolidMesh, rest: SolidMesh[]): SolidMesh {
  return unionImpl(a, rest);
}

// ----------------------------------------------------------------- §3.8 shell

function isConvexSolid(m: SolidMesh): boolean {
  const t = buildEdgeTable(m);
  const p = m.positions;
  const tol = 1e-7 * Math.max(t.diag, 1);
  // every vertex behind every face plane (tri normals)
  for (let f = 0; f < m.indices.length; f += 3) {
    const ia = m.indices[f] * 3;
    const ib = m.indices[f + 1] * 3;
    const ic = m.indices[f + 2] * 3;
    const u: V3 = [p[ib] - p[ia], p[ib + 1] - p[ia + 1], p[ib + 2] - p[ia + 2]];
    const v: V3 = [p[ic] - p[ia], p[ic + 1] - p[ia + 1], p[ic + 2] - p[ia + 2]];
    const n = norm(cross(u, v));
    const d = dot(n, [p[ia], p[ia + 1], p[ia + 2]]);
    for (let vi = 0; vi < p.length; vi += 3) {
      if (dot(n, [p[vi], p[vi + 1], p[vi + 2]]) - d > tol) return false;
    }
  }
  return true;
}

/** Sutherland–Hodgman clip of a convex polyhedron (vertex list + face loops)
 * by the half-space n·x <= d. */
function clipConvex(
  _verts: V3[],
  faces: V3[][],
  n: V3,
  d: number
): { verts: V3[]; faces: V3[][] } | null {
  const dist = (v: V3): number => dot(n, v) - d;
  const newFaces: V3[][] = [];
  const newVerts: V3[] = [];
  const pushV = (v: V3): V3 => {
    newVerts.push(v);
    return v;
  };
  const capPts: V3[] = [];
  for (const face of faces) {
    const out: V3[] = [];
    for (let i = 0; i < face.length; i++) {
      const cur = face[i];
      const nxt = face[(i + 1) % face.length];
      const dc = dist(cur);
      const dn = dist(nxt);
      if (dc <= 1e-12) out.push(pushV(cur));
      if ((dc < 0 && dn > 0) || (dc > 0 && dn < 0)) {
        const t = dc / (dc - dn);
        const ip: V3 = [
          cur[0] + (nxt[0] - cur[0]) * t,
          cur[1] + (nxt[1] - cur[1]) * t,
          cur[2] + (nxt[2] - cur[2]) * t,
        ];
        out.push(pushV(ip));
        capPts.push(ip);
      }
    }
    if (out.length >= 3) newFaces.push(out);
  }
  if (newFaces.length === 0) return null;
  // cap face: unique points on the plane, ordered around the centroid
  const uniq: V3[] = [];
  for (const p of capPts) {
    if (!uniq.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-9)) uniq.push(p);
  }
  if (uniq.length >= 3) {
    const c: V3 = [
      uniq.reduce((s, q) => s + q[0], 0) / uniq.length,
      uniq.reduce((s, q) => s + q[1], 0) / uniq.length,
      uniq.reduce((s, q) => s + q[2], 0) / uniq.length,
    ];
    const { e1, e2 } = basisPerp(norm(n));
    uniq.sort((a, b) => {
      const aa = Math.atan2(dot(sub(a, c), e2), dot(sub(a, c), e1));
      const bb = Math.atan2(dot(sub(b, c), e2), dot(sub(b, c), e1));
      return aa - bb;
    });
    newFaces.push(uniq);
  }
  // re-index
  const index = new Map<string, number>();
  const outVerts: V3[] = [];
  const remap = (v: V3): number => {
    const key = `${v[0].toFixed(9)},${v[1].toFixed(9)},${v[2].toFixed(9)}`;
    let i = index.get(key);
    if (i === undefined) {
      i = outVerts.length;
      index.set(key, i);
      outVerts.push(v);
    }
    return i;
  };
  const idxFaces = newFaces.map((f) => f.map(remap));
  void newVerts;
  return { verts: outVerts, faces: idxFaces.map((f) => f.map((i) => outVerts[i])) };
}

/** Fan-triangulate a convex polyhedron's face loops with per-face winding
 * normalised outward (clip loops can come back with mixed orientation). */
function polyToMesh(verts: V3[], faces: V3[][]): SolidMesh | null {
  if (verts.length < 4 || faces.length < 4) return null;
  // interior reference: centroid (convex polyhedron)
  const ic: V3 = [
    verts.reduce((s, q) => s + q[0], 0) / verts.length,
    verts.reduce((s, q) => s + q[1], 0) / verts.length,
    verts.reduce((s, q) => s + q[2], 0) / verts.length,
  ];
  const index = new Map<string, number>();
  const out: number[] = [];
  const pos: number[] = [];
  const remap = (v: V3): number => {
    const key = `${v[0].toFixed(9)},${v[1].toFixed(9)},${v[2].toFixed(9)}`;
    let i = index.get(key);
    if (i === undefined) {
      i = pos.length / 3;
      index.set(key, i);
      pos.push(v[0], v[1], v[2]);
    }
    return i;
  };
  for (let face of faces) {
    if (face.length < 3) continue;
    // Newell normal vs centroid direction -> outward
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let fc: V3 = [0, 0, 0];
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
      fc = [fc[0] + a[0], fc[1] + a[1], fc[2] + a[2]];
    }
    fc = [fc[0] / face.length, fc[1] / face.length, fc[2] / face.length];
    if (nx * (fc[0] - ic[0]) + ny * (fc[1] - ic[1]) + nz * (fc[2] - ic[2]) < 0) {
      face = face.slice().reverse();
    }
    const ids = face.map(remap);
    for (let i = 1; i < ids.length - 1; i++) out.push(ids[0], ids[i], ids[i + 1]);
  }
  if (out.length === 0) return null;
  return orient({ positions: new Float32Array(pos), indices: new Uint32Array(out) });
}

export interface ShellResult {
  mesh: SolidMesh;
  /** true when the thickness folded through itself — part left solid. */
  folded: boolean;
}

/** §3.8 shell(t, open_top): convex -> half-space erode; general -> least
 * squares vertex offset; then subtract the inner solid. */
export function shellMesh(m: SolidMesh, t: number, openTop: boolean): ShellResult {
  if (!(t > 0)) return { mesh: m, folded: false };
  const bb = bboxOf(m);
  const diag = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
  const tol = 1e-6 * Math.max(diag, 1);
  let inner: SolidMesh | null = null;

  if (isConvexSolid(m)) {
    // erode_convex: big cube clipped by every face plane moved inward by t
    // (top plane skipped when open_top -> the cup stays open).
    const c: V3 = [
      (bb.min[0] + bb.max[0]) / 2,
      (bb.min[1] + bb.max[1]) / 2,
      (bb.min[2] + bb.max[2]) / 2,
    ];
    const R = diag * 2 + t;
    let verts: V3[] = [];
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) verts.push([c[0] + sx * R, c[1] + sy * R, c[2] + sz * R]);
    const V = verts;
    let faces: V3[][] = [
      [V[0], V[2], V[3], V[1]].filter(() => true),
      [V[4], V[5], V[7], V[6]],
      [V[0], V[1], V[5], V[4]],
      [V[2], V[6], V[7], V[3]],
      [V[0], V[4], V[6], V[2]],
      [V[1], V[3], V[7], V[5]],
    ];
    // face planes of the input
    const p = m.positions;
    const seen = new Set<string>();
    let empty = false;
    for (let f = 0; f < m.indices.length && !empty; f += 3) {
      const ia = m.indices[f] * 3;
      const ib = m.indices[f + 1] * 3;
      const ic = m.indices[f + 2] * 3;
      const u: V3 = [p[ib] - p[ia], p[ib + 1] - p[ia + 1], p[ib + 2] - p[ia + 2]];
      const v: V3 = [p[ic] - p[ia], p[ic + 1] - p[ia + 1], p[ic + 2] - p[ia + 2]];
      const n = norm(cross(u, v));
      const key = n.map((x) => x.toFixed(4)).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      const w0 = dot(n, [p[ia], p[ia + 1], p[ia + 2]]);
      if (openTop && n[2] > 0.999 && Math.abs(w0 - bb.max[2]) <= tol) continue; // open top
      const clipped = clipConvex(verts, faces, n, w0 - t);
      if (!clipped) {
        empty = true;
        break;
      }
      verts = clipped.verts;
      faces = clipped.faces;
    }
    if (!empty) inner = polyToMesh(verts, faces);
    if (!inner) return { mesh: m, folded: false }; // t too large -> original
  } else {
    // General path: least-squares normal offset (§3.8), fold-checked.
    const res = offsetRaw(m, t, bb.max[2], openTop, tol);
    if (!res) return { mesh: m, folded: true };
    inner = weld(res, 1e-6 * Math.max(diag, 1));
  }
  const out = subtractSync(m, inner);
  return { mesh: out, folded: false };
}

/** Per-vertex least-squares inward offset with top/edge handling (§3.8). */
function offsetRaw(
  m: SolidMesh,
  t: number,
  hiZ: number,
  openTop: boolean,
  tol: number
): SolidMesh | null {
  const p = m.positions;
  const nv = p.length / 3;
  // vertex -> adjacent face normals (dedup dot > 0.9999)
  const normals: V3[][] = Array.from({ length: nv }, () => []);
  for (let f = 0; f < m.indices.length; f += 3) {
    const ids = [m.indices[f], m.indices[f + 1], m.indices[f + 2]];
    const ia = ids[0] * 3;
    const ib = ids[1] * 3;
    const ic = ids[2] * 3;
    const u: V3 = [p[ib] - p[ia], p[ib + 1] - p[ia + 1], p[ib + 2] - p[ia + 2]];
    const v: V3 = [p[ic] - p[ia], p[ic + 1] - p[ia + 1], p[ic + 2] - p[ia + 2]];
    const n = norm(cross(u, v));
    for (const id of ids) {
      const list = normals[id];
      if (!list.some((q) => dot(q, n) > 0.9999)) list.push(n);
    }
  }
  const out = new Float32Array(p.length);
  const area: number[] = [];
  const tol2 = tol * tol;
  for (let vi = 0; vi < nv; vi++) {
    const ns = normals[vi];
    const px: V3 = [p[vi * 3], p[vi * 3 + 1], p[vi * 3 + 2]];
    let target: V3;
    if (ns.length === 0) {
      target = px;
    } else {
      // solve sum n n^T x = sum n (n.p - t), regularised toward p - avg*t
      let a00 = 1e-10,
        a01 = 0,
        a02 = 0,
        a11 = 1e-10,
        a12 = 0,
        a22 = 1e-10;
      let b0 = 0,
        b1 = 0,
        b2 = 0;
      let avg: V3 = [0, 0, 0];
      for (const n of ns) {
        a00 += n[0] * n[0];
        a01 += n[0] * n[1];
        a02 += n[0] * n[2];
        a11 += n[1] * n[1];
        a12 += n[1] * n[2];
        a22 += n[2] * n[2];
        const rhs = dot(n, px) - t;
        b0 += n[0] * rhs;
        b1 += n[1] * rhs;
        b2 += n[2] * rhs;
        avg = [avg[0] + n[0], avg[1] + n[1], avg[2] + n[2]];
      }
      const al = avg[0] / ns.length,
        bt = avg[1] / ns.length,
        gm = avg[2] / ns.length;
      const guess: V3 = [px[0] - al * t, px[1] - bt * t, px[2] - gm * t];
      // Cramer
      const det =
        a00 * (a11 * a22 - a12 * a12) - a01 * (a01 * a22 - a12 * a02) + a02 * (a01 * a12 - a11 * a02);
      if (Math.abs(det) < 1e-18) {
        target = guess;
      } else {
        const x =
          (b0 * (a11 * a22 - a12 * a12) - a01 * (b1 * a22 - a12 * b2) + a02 * (b1 * a12 - a11 * b2)) /
          det;
        const y =
          (a00 * (b1 * a22 - a12 * b2) - b0 * (a01 * a22 - a12 * a02) + a02 * (a01 * b2 - b1 * a02)) /
          det;
        const z =
          (a00 * (a11 * b2 - b1 * a12) - a01 * (a01 * b2 - b1 * a02) + b0 * (a01 * a12 - a11 * a02)) /
          det;
        target = [x, y, z];
        // flat-top vertices with open_top move UP by t instead
        if (openTop && px[2] >= hiZ - tol && ns.some((n) => n[2] > 0.999)) {
          target = [px[0], px[1], px[2] + t];
        }
      }
    }
    out[vi * 3] = target[0];
    out[vi * 3 + 1] = target[1];
    out[vi * 3 + 2] = target[2];
  }
  // fold check: every original face's signed area along its normal
  for (let f = 0; f < m.indices.length; f += 3) {
    const i0 = m.indices[f] * 3;
    const i1 = m.indices[f + 1] * 3;
    const i2 = m.indices[f + 2] * 3;
    const u: V3 = [out[i1] - out[i0], out[i1 + 1] - out[i0 + 1], out[i1 + 2] - out[i0 + 2]];
    const v: V3 = [out[i2] - out[i0], out[i2 + 1] - out[i0 + 1], out[i2 + 2] - out[i0 + 2]];
    const cr = cross(u, v);
    const ia = m.indices[f] * 3;
    const ub: V3 = [p[i1] - p[i0], p[i1 + 1] - p[i0 + 1], p[i1 + 2] - p[i0 + 2]];
    const vb: V3 = [p[i2] - p[i0], p[i2 + 1] - p[i0 + 1], p[i2 + 2] - p[i0 + 2]];
    const orig = norm(cross(ub, vb));
    void ia;
    const s = dot(cr, orig);
    if (s < -tol2) return null; // folds through itself
    area.push(s);
  }
  void area;
  return { positions: out, indices: m.indices };
}

/** Uniform normal offset of a solid (dilate t>0 / erode t<0). Convex uses
 * exact plane shifts; general uses the vertex normal offset + weld. */
export function offsetMesh(m: SolidMesh, t: number): SolidMesh {
  if (Math.abs(t) < 1e-15) return m;
  if (t < 0) {
    const r = shellMesh(m, -t, false);
    return r.mesh;
  }
  // dilate: build the outer hull by offsetting planes outward (convex) or
  // vertex-normal offset (general) then union with the original.
  if (isConvexSolid(m)) {
    const bb = bboxOf(m);
    const diag = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
    const c: V3 = [
      (bb.min[0] + bb.max[0]) / 2,
      (bb.min[1] + bb.max[1]) / 2,
      (bb.min[2] + bb.max[2]) / 2,
    ];
    const R = diag * 2 + t;
    let verts: V3[] = [];
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) verts.push([c[0] + sx * R, c[1] + sy * R, c[2] + sz * R]);
    const V = verts;
    let faces: V3[][] = [
      [V[0], V[2], V[3], V[1]],
      [V[4], V[5], V[7], V[6]],
      [V[0], V[1], V[5], V[4]],
      [V[2], V[6], V[7], V[3]],
      [V[0], V[4], V[6], V[2]],
      [V[1], V[3], V[7], V[5]],
    ];
    const p = m.positions;
    const seen = new Set<string>();
    for (let f = 0; f < m.indices.length; f += 3) {
      const ia = m.indices[f] * 3;
      const ib = m.indices[f + 1] * 3;
      const ic = m.indices[f + 2] * 3;
      const u: V3 = [p[ib] - p[ia], p[ib + 1] - p[ia + 1], p[ib + 2] - p[ia + 2]];
      const v: V3 = [p[ic] - p[ia], p[ic + 1] - p[ia + 1], p[ic + 2] - p[ia + 2]];
      const n = norm(cross(u, v));
      const key = n.map((x) => x.toFixed(4)).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      const w0 = dot(n, [p[ia], p[ia + 1], p[ia + 2]]);
      const clipped = clipConvex(verts, faces, n, w0 + t); // outward
      if (!clipped) return m;
      verts = clipped.verts;
      faces = clipped.faces;
    }
    const outer = polyToMesh(verts, faces);
    if (outer) return orient(mergeMeshes([m, outer]));
  }
  // general dilate: vertex offset along area-weighted normals + weld
  const nv = m.positions.length / 3;
  const acc = new Float32Array(nv * 3);
  const p = m.positions;
  for (let f = 0; f < m.indices.length; f += 3) {
    const ids = [m.indices[f], m.indices[f + 1], m.indices[f + 2]];
    const ia = ids[0] * 3;
    const ib = ids[1] * 3;
    const ic = ids[2] * 3;
    const u: V3 = [p[ib] - p[ia], p[ib + 1] - p[ia + 1], p[ib + 2] - p[ia + 2]];
    const v: V3 = [p[ic] - p[ia], p[ic + 1] - p[ia + 1], p[ic + 2] - p[ia + 2]];
    const n = cross(u, v);
    for (const id of ids) {
      acc[id * 3] += n[0];
      acc[id * 3 + 1] += n[1];
      acc[id * 3 + 2] += n[2];
    }
  }
  const out = new Float32Array(p.length);
  for (let vi = 0; vi < nv; vi++) {
    const n = norm([acc[vi * 3], acc[vi * 3 + 1], acc[vi * 3 + 2]]);
    out[vi * 3] = p[vi * 3] + n[0] * t;
    out[vi * 3 + 1] = p[vi * 3 + 1] + n[1] * t;
    out[vi * 3 + 2] = p[vi * 3 + 2] + n[2] * t;
  }
  const grown = weld({ positions: out, indices: m.indices }, 1e-9);
  return orient(mergeMeshes([m, grown]));
}

// ----------------------------------------------------------------- §1.15 loft

type P2 = [number, number];
type P3 = [number, number, number];

function isPointList(v: unknown): v is P3[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((q) => Array.isArray(q) && (q.length === 2 || q.length === 3))
  );
}

/**
 * v0.14.12 (Workstream 1): `>= 2` equal-length rings of `(x, y[, z])` tuples.
 *
 * The old guard called `isPointList(sections)` — i.e. it asked whether the
 * ARRAY OF RINGS was itself a list of points. That is only accidentally true
 * for rings of exactly 2 or 3 points, so every normal ring (>= 4 points)
 * fell through to `loft sections must be (z, profile) pairs or 3D rings`
 * even though §3.2b documents `loft(sections, ...)` accepting 3D rings.
 *
 * Rings are accepted regardless of the axis they progress along (Z, Y or X);
 * `skinLoft` connects ring r to r+1 by index, and `orient()` normalises the
 * winding afterwards so Y-up / X-up progressions are not rendered inside-out.
 */
function isSectionRingList(v: unknown): v is P3[][] {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    v.every((ring) => isPointList(ring)) &&
    (v as P3[][]).every((ring) => Array.isArray(ring[0]) && (ring[0] as unknown[]).length >= 2)
  );
}

/** Add points along the current LONGEST edge until the ring has n points
 * (corners preserved — [loft_ring]). */
function equalizeRing(ring: P2[], n: number): P2[] {
  const out = ring.slice();
  while (out.length < n) {
    let bi = 0;
    let bl = -1;
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const b = out[(i + 1) % out.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > bl) {
        bl = l;
        bi = i;
      }
    }
    const a = out[bi];
    const b = out[(bi + 1) % out.length];
    out.splice(bi + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  }
  return out;
}

/** Cyclic shift of `ring` minimising Σ|p_i − below_i|² (threshold 1e-12). */
function alignRing(ring: P2[], below: P2[]): P2[] {
  const n = ring.length;
  if (n !== below.length || n === 0) return ring;
  const cost = (shift: number): number => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const a = ring[i];
      const b = below[(i + shift) % n];
      s += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
    }
    return s;
  };
  let best = 0;
  let bestC = cost(0);
  for (let s = 1; s < n; s++) {
    const c = cost(s);
    if (c < bestC - 1e-12) {
      bestC = c;
      best = s;
    }
  }
  if (best === 0) return ring;
  return ring.slice(best).concat(ring.slice(0, best));
}

function skinLoft(rings: V3[][], closedEnds: boolean): SolidMesh {
  const nR = rings.length;
  const n = rings[0].length;
  const positions = new Float32Array(nR * n * 3);
  for (let r = 0; r < nR; r++)
    for (let i = 0; i < n; i++) {
      const o = (r * n + i) * 3;
      positions[o] = rings[r][i][0];
      positions[o + 1] = rings[r][i][1];
      positions[o + 2] = rings[r][i][2];
    }
  const tris: number[] = [];
  for (let r = 0; r + 1 < nR; r++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = r * n + i;
      const b = r * n + j;
      const c = (r + 1) * n + j;
      const d = (r + 1) * n + i;
      tris.push(a, b, c, a, c, d);
    }
  }
  if (closedEnds) {
    // flat caps: fan from each ring's centroid
    const addCap = (r: number, flip: boolean): void => {
      const base = r * n;
      const cx = rings[r].reduce((s, q) => s + q[0], 0) / n;
      const cy = rings[r].reduce((s, q) => s + q[1], 0) / n;
      const cz = rings[r].reduce((s, q) => s + q[2], 0) / n;
      const ci = positions.length / 3;
      // append centroid
      const pos2 = new Float32Array(positions.length + 3);
      pos2.set(positions);
      pos2[ci * 3] = cx;
      pos2[ci * 3 + 1] = cy;
      pos2[ci * 3 + 2] = cz;
      positions.set(pos2);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (flip) tris.push(ci, base + j, base + i);
        else tris.push(ci, base + i, base + j);
      }
    };
    // NOTE: positions is captured — rebuild below instead
    void addCap;
  }
  let mesh: SolidMesh = { positions, indices: new Uint32Array(tris) };
  if (closedEnds) mesh = closeCaps(mesh, rings);
  return orient(mesh);
}

function closeCaps(m: SolidMesh, rings: V3[][]): SolidMesh {
  const n = rings[0].length;
  const nR = rings.length;
  const pos = Array.from(m.positions);
  const tris = Array.from(m.indices);
  const addCap = (r: number, flip: boolean): void => {
    const base = r * n;
    const cx = rings[r].reduce((s, q) => s + q[0], 0) / n;
    const cy = rings[r].reduce((s, q) => s + q[1], 0) / n;
    const cz = rings[r].reduce((s, q) => s + q[2], 0) / n;
    const ci = pos.length / 3;
    pos.push(cx, cy, cz);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (flip) tris.push(ci, base + j, base + i);
      else tris.push(ci, base + i, base + j);
    }
  };
  addCap(0, true);
  addCap(nR - 1, false);
  return { positions: new Float32Array(pos), indices: new Uint32Array(tris) };
}

/** §1.15 loft: sections as (z, profile) pairs or as pre-placed 3D rings;
 * t > 0 builds an open wall of thickness t instead of a skinned solid. */
export function loftSections(
  sections: unknown,
  segs: number,
  t: number,
  align: boolean
): SolidMesh {
  if (!Array.isArray(sections) || sections.length < 2) {
    throw new Error('loft needs at least 2 sections');
  }
  void segs;
  // parse form
  let rings3: V3[][];
  const s0 = sections[0] as unknown;
  if (Array.isArray(s0) && s0.length === 2 && typeof s0[0] === 'number' && isPointList(s0[1])) {
    // (z, profile2d) pairs
    const pairs = sections as Array<[number, P2[]]>;
    const sorted = pairs.slice().sort((a, b) => a[0] - b[0]);
    const n = Math.max(...sorted.map(([, ring]) => ring.length));
    let below: P2[] | null = null;
    rings3 = sorted.map(([z, ring]) => {
      let eq = equalizeRing(ring, n);
      if (align && below) eq = alignRing(eq, below);
      below = eq;
      return eq.map(([x, y]) => [x, y, z] as V3);
    });
  } else if (isSectionRingList(sections)) {
    const list = sections;
    const n = list[0].length;
    if (!list.every((r) => r.length === n)) throw new Error('loft sections need equal point counts');
    // 2D rings are legal too — they sit at z = 0 rather than producing NaN.
    rings3 = list.map((r) => r.map((q) => [q[0], q[1], q[2] ?? 0] as V3));
  } else {
    throw new Error('loft sections must be (z, profile) pairs or 3D rings');
  }
  if (t > 1e-9) {
    // open wall: skin without caps, thicken by t along vertex normals
    return orient(thicken(skinLoft(rings3, false), t));
  }
  // v0.14.12 (Workstream 1): `orient` is a no-op for the classic Z-up
  // (z, profile) loft (already positive volume) but flips Y-up / X-up ring
  // progressions that would otherwise skin inside-out.
  return orient(skinLoft(rings3, true));
}

/** Thicken an open surface into a closed shell of thickness t (front offset
 * +t along vertex normals, rims joined). */
export function thicken(m: SolidMesh, t: number): SolidMesh {
  const p = m.positions;
  const nv = p.length / 3;
  const acc = new Float32Array(nv * 3);
  for (let f = 0; f < m.indices.length; f += 3) {
    const ids = [m.indices[f], m.indices[f + 1], m.indices[f + 2]];
    const ia = ids[0] * 3;
    const ib = ids[1] * 3;
    const ic = ids[2] * 3;
    const u: V3 = [p[ib] - p[ia], p[ib + 1] - p[ia + 1], p[ib + 2] - p[ia + 2]];
    const v: V3 = [p[ic] - p[ia], p[ic + 1] - p[ia + 1], p[ic + 2] - p[ia + 2]];
    const n = cross(u, v);
    for (const id of ids) {
      acc[id * 3] += n[0];
      acc[id * 3 + 1] += n[1];
      acc[id * 3 + 2] += n[2];
    }
  }
  const front = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const n = norm([acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]]);
    front[i * 3] = p[i * 3] + n[0] * t;
    front[i * 3 + 1] = p[i * 3 + 1] + n[1] * t;
    front[i * 3 + 2] = p[i * 3 + 2] + n[2] * t;
  }
  const pos = new Float32Array(nv * 6);
  pos.set(p, 0);
  pos.set(front, nv * 3);
  const idx: number[] = [];
  const nt = m.indices.length;
  for (let f = 0; f < nt; f += 3) {
    const a = m.indices[f];
    const b = m.indices[f + 1];
    const c = m.indices[f + 2];
    idx.push(a, c, b); // back (reversed)
    idx.push(a + nv, b + nv, c + nv); // front
  }
  // rims: boundary edges of the open surface (edges used once)
  const count = new Map<number, number>();
  const dirs = new Map<string, number>();
  for (let f = 0; f < nt; f += 3) {
    for (let e = 0; e < 3; e++) {
      const i = m.indices[f + e];
      const j = m.indices[f + ((e + 1) % 3)];
      const k = i < j ? `${i}_${j}` : `${j}_${i}`;
      dirs.set(k, (dirs.get(k) ?? 0) + 1);
      count.set(i, (count.get(i) ?? 0) + 1);
      void j;
    }
  }
  for (let f = 0; f < nt; f += 3) {
    for (let e = 0; e < 3; e++) {
      const i = m.indices[f + e];
      const j = m.indices[f + ((e + 1) % 3)];
      const k = i < j ? `${i}_${j}` : `${j}_${i}`;
      if (dirs.get(k) === 1) idx.push(i, j, j + nv, i, j + nv, i + nv);
    }
  }
  void count;
  return orient({ positions: pos, indices: new Uint32Array(idx) });
}

// ---------------------------------------------------------------- §1.15 sheet

/** §1.15 sheet(rows, t, wrap_u): point grid -> thickened closed surface. */
export function sheetGrid(rows: unknown, t: number, wrapU: boolean): SolidMesh {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('sheet needs at least 2 rows');
  const grid = rows as P3[][];
  const h = grid.length;
  const w = grid[0].length;
  if (w < 2 || !grid.every((r) => r.length === w)) {
    throw new Error('sheet rows need equal point counts (>= 2)');
  }
  const at = (i: number, j: number): V3 => {
    const jj = wrapU ? ((j % w) + w) % w : Math.min(w - 1, Math.max(0, j));
    const q = grid[i][jj];
    return [q[0], q[1], q[2]];
  };
  // vertex normals = sum of adjacent quad normals
  const nv = h * w;
  const acc = new Float32Array(nv * 3);
  const quadN = (i: number, j: number): V3 => {
    const p00 = at(i, j);
    const p01 = at(i, j + 1);
    const p10 = at(i + 1, j);
    const u: V3 = [p01[0] - p00[0], p01[1] - p00[1], p01[2] - p00[2]];
    const v: V3 = [p10[0] - p00[0], p10[1] - p00[1], p10[2] - p00[2]];
    return cross(u, v);
  };
  for (let i = 0; i + 1 < h; i++) {
    const cols = wrapU ? w : w - 1;
    for (let j = 0; j < cols; j++) {
      const n = quadN(i, j);
      for (const [di, dj] of [
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
      ]) {
        const vi = (i + di) * w + ((j + dj) % w);
        acc[vi * 3] += n[0];
        acc[vi * 3 + 1] += n[1];
        acc[vi * 3 + 2] += n[2];
      }
    }
  }
  const front = new Float32Array(nv * 3);
  const pos = new Float32Array(nv * 6);
  for (let i = 0; i < h; i++)
    for (let j = 0; j < w; j++) {
      const vi = i * w + j;
      const q = grid[i][j];
      pos[vi * 3] = q[0];
      pos[vi * 3 + 1] = q[1];
      pos[vi * 3 + 2] = q[2];
      const n = norm([acc[vi * 3], acc[vi * 3 + 1], acc[vi * 3 + 2]]);
      front[vi * 3] = q[0] + n[0] * t;
      front[vi * 3 + 1] = q[1] + n[1] * t;
      front[vi * 3 + 2] = q[2] + n[2] * t;
    }
  pos.set(front, nv * 3);
  const idx: number[] = [];
  const quad = (i: number, j: number): void => {
    const j1 = wrapU ? (j + 1) % w : j + 1;
    const a = i * w + j;
    const b = i * w + j1;
    const c = (i + 1) * w + j1;
    const d = (i + 1) * w + j;
    idx.push(a, c, b, a, d, c); // back (reversed)
    idx.push(a + nv, b + nv, c + nv, a + nv, c + nv, d + nv); // front
  };
  for (let i = 0; i + 1 < h; i++) {
    const cols = wrapU ? w : w - 1;
    for (let j = 0; j < cols; j++) quad(i, j);
  }
  // rims (open edges)
  const edgeCount = new Map<string, number>();
  const edgeDir: Array<[number, number]> = [];
  for (let i = 0; i + 1 < h; i++) {
    const cols = wrapU ? w : w - 1;
    for (let j = 0; j < cols; j++) {
      const a = i * w + (j % w);
      const b = i * w + ((j + 1) % w);
      const c = (i + 1) * w + ((j + 1) % w);
      const d = (i + 1) * w + (j % w);
      for (const [x, y] of [
        [a, b],
        [b, c],
        [c, d],
        [d, a],
      ]) {
        const k = x < y ? `${x}_${y}` : `${y}_${x}`;
        edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
        edgeDir.push([x, y]);
      }
    }
  }
  const emitted = new Set<string>();
  for (const [x, y] of edgeDir) {
    const k = x < y ? `${x}_${y}` : `${y}_${x}`;
    if (edgeCount.get(k) !== 1 || emitted.has(k)) continue;
    emitted.add(k);
    idx.push(x, y, y + nv, x, y + nv, x + nv);
  }
  return orient({ positions: pos, indices: new Uint32Array(idx) });
}

// ------------------------------------------------------ §1.16 sweep / tube

function dedupePath(path: V3[], tol: number): V3[] {
  const out: V3[] = [];
  for (const p of path) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) <= tol) continue;
    out.push(p);
  }
  return out;
}

export interface SweepOpts {
  scale?: number[] | number | null; // uniform, [s0,s1], or per-path-point
  twist?: number; // degrees total
  closed?: boolean;
  up?: boolean;
}

/** §1.16 sweep: parallel-transport frames, mitred bends (ring in the
 * bisector plane), linear scale spread and twist. */
export function sweepMesh(pathRaw: V3[], profile: P2[], o: SweepOpts): SolidMesh {
  const maxR = Math.max(1, ...profile.map(([x, y]) => Math.hypot(x, y)));
  const path = dedupePath(pathRaw, 1e-12 * Math.max(1, maxR));
  const closed = o.closed === true;
  if (!closed && path.length < 2) throw new Error('sweep needs at least 2 path points');
  if (closed && path.length < 3) throw new Error('closed sweep needs at least 3 path points');
  if (profile.length < 3) throw new Error('sweep profile needs at least 3 points');

  // tangents
  const nP = path.length;
  const tangents: V3[] = [];
  if (closed) {
    for (let i = 0; i < nP; i++) {
      const prev = path[(i - 1 + nP) % nP];
      const next = path[(i + 1) % nP];
      tangents.push(norm(sub(next, prev)));
    }
  } else {
    tangents.push(norm(sub(path[1], path[0])));
    for (let i = 1; i < nP - 1; i++) tangents.push(norm(sub(path[i + 1], path[i - 1])));
    tangents.push(norm(sub(path[nP - 1], path[nP - 2])));
  }
  // start frame (§1.16): u = d x Z (or d x X when |d.z| >= 0.9), v = d x u
  const d0 = tangents[0];
  const ref: V3 = Math.abs(d0[2]) >= 0.9 ? [1, 0, 0] : [0, 0, 1];
  let u = norm(cross(d0, ref));
  if (u[0] === 0 && u[1] === 0 && u[2] === 0) u = norm(cross(d0, [0, 1, 0]));
  const framesU: V3[] = [u];
  for (let i = 1; i < nP; i++) {
    const t = tangents[i];
    const prevU = framesU[i - 1];
    const proj = [prevU[0] - t[0] * dot(prevU, t), prevU[1] - t[1] * dot(prevU, t), prevU[2] - t[2] * dot(prevU, t)];
    let nu = norm(proj);
    if (nu[0] === 0 && nu[1] === 0 && nu[2] === 0) nu = norm(cross(t, [0, 1, 0]));
    framesU.push(nu);
  }
  const framesV: V3[] = framesU.map((uu, i) => cross(tangents[i], uu));

  // scale spread
  const scaleAt = (f: number): number => {
    const s = o.scale;
    if (s === null || s === undefined) return 1;
    if (typeof s === 'number') return s;
    if (s.length === 2) return s[0] + (s[1] - s[0]) * f;
    if (s.length === nP) {
      const i = Math.min(nP - 2, Math.floor(f * (nP - 1)));
      const ff = f * (nP - 1) - i;
      return s[i] + (s[i + 1] - s[i]) * ff;
    }
    return s[0] ?? 1;
  };

  const nProf = profile.length;
  const nRings = closed ? nP + 1 : nP;
  const positions = new Float32Array(nRings * nProf * 3);
  const twistTotal = ((o.twist ?? 0) * Math.PI) / 180;
  for (let r = 0; r < nRings; r++) {
    const i = r % nP;
    // closed paths wrap scale/twist so ring nP is bit-identical to ring 0
    const f = closed ? (r % nP) / Math.max(1, nP) : nP === 1 ? 0 : r / (nP - 1);
    const t = tangents[i];
    const uu = framesU[i];
    const vv = framesV[i];
    // mitred bend: interior rings lie in the bisector plane of the
    // adjacent tangents (open ends stay perpendicular to their tangent)
    let b: V3 = t;
    const interior = closed || (r > 0 && r + 1 < nRings);
    if (interior) {
      const prevT = tangents[(i - 1 + nP) % nP];
      const nextT = tangents[(i + 1) % nP];
      const sum = [prevT[0] + nextT[0], prevT[1] + nextT[1], prevT[2] + nextT[2]];
      const nb = norm(sum);
      if (nb[0] !== 0 || nb[1] !== 0 || nb[2] !== 0) b = nb;
    }
    const sc = scaleAt(f);
    const tw = twistTotal * f;
    const cos = Math.cos(tw);
    const sin = Math.sin(tw);
    for (let j = 0; j < nProf; j++) {
      let px = profile[j][0] * sc;
      let py = profile[j][1] * sc;
      const rx = px * cos - py * sin;
      const ry = px * sin + py * cos;
      px = rx;
      py = ry;
      let off: V3 = [uu[0] * px + vv[0] * py, uu[1] * px + vv[1] * py, uu[2] * px + vv[2] * py];
      // project onto the bisector plane (mitre)
      const comp = dot(off, b);
      off = [off[0] - b[0] * comp, off[1] - b[1] * comp, off[2] - b[2] * comp];
      const o3 = (r * nProf + j) * 3;
      positions[o3] = path[i][0] + off[0];
      positions[o3 + 1] = path[i][1] + off[1];
      positions[o3 + 2] = path[i][2] + off[2];
    }
  }
  const tris: number[] = [];
  for (let r = 0; r + 1 < nRings; r++) {
    for (let j = 0; j < nProf; j++) {
      const k = (j + 1) % nProf;
      const a = r * nProf + j;
      const bb = r * nProf + k;
      const c = (r + 1) * nProf + k;
      const d = (r + 1) * nProf + j;
      tris.push(a, bb, c, a, c, d);
    }
  }
  let mesh: SolidMesh = { positions, indices: new Uint32Array(tris) };
  if (!closed) mesh = closeSweepCaps(mesh, nProf, nRings);
  return orient(mesh);
}

function closeSweepCaps(m: SolidMesh, nProf: number, nRings: number): SolidMesh {
  const pos = Array.from(m.positions);
  const tris = Array.from(m.indices);
  const cap = (r: number, flip: boolean): void => {
    const base = r * nProf;
    let cx = 0,
      cy = 0,
      cz = 0;
    for (let j = 0; j < nProf; j++) {
      cx += pos[(base + j) * 3];
      cy += pos[(base + j) * 3 + 1];
      cz += pos[(base + j) * 3 + 2];
    }
    const ci = pos.length / 3;
    pos.push(cx / nProf, cy / nProf, cz / nProf);
    for (let j = 0; j < nProf; j++) {
      const k = (j + 1) % nProf;
      if (flip) tris.push(ci, base + k, base + j);
      else tris.push(ci, base + j, base + k);
    }
  };
  cap(0, true);
  cap(nRings - 1, false);
  return { positions: new Float32Array(pos), indices: new Uint32Array(tris) };
}

/** §1.16 tube(path, r, segs, closed) = sweep(circle). r may be a number or
 * [r0, r1] (linear radius spread). */
export function tubeMesh(
  path: V3[],
  r: number | [number, number],
  segs: number,
  closed: boolean
): SolidMesh {
  const n = Math.max(3, Math.min(4096, Math.round(segs)));
  const circle: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    circle.push([Math.cos(a), Math.sin(a)]);
  }
  const scale = typeof r === 'number' ? r : r;
  return sweepMesh(path, circle, { scale, closed, up: false });
}

// ------------------------------------------------------------ §1.16 curves

function dist3(a: P3, b: P3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** §1.16 spline: centripetal Catmull-Rom (Barry-Goldman), n points per
 * span, open ends mirror the neighbour. */
export function splinePts(ptsRaw: P3[], n: number, closed: boolean): P3[] {
  const pts = ptsRaw.slice();
  if (pts.length < 2) throw new Error('spline needs at least 2 points');
  const N = pts.length;
  const ctrl = (i: number): P3 => {
    if (closed) return pts[((i % N) + N) % N];
    if (i < 0) {
      const p0 = pts[0];
      const p1 = pts[1];
      return [2 * p0[0] - p1[0], 2 * p0[1] - p1[1], 2 * p0[2] - p1[2]];
    }
    if (i >= N) {
      const pN = pts[N - 1];
      const pM = pts[N - 2];
      return [2 * pN[0] - pM[0], 2 * pN[1] - pM[1], 2 * pN[2] - pM[2]];
    }
    return pts[i];
  };
  const spans = closed ? N : N - 1;
  const out: P3[] = [];
  const per = Math.max(2, Math.round(n));
  for (let s = 0; s < spans; s++) {
    const p0 = ctrl(s - 1);
    const p1 = ctrl(s);
    const p2 = ctrl(s + 1);
    const p3 = ctrl(s + 2);
    // centripetal knots: t1 = sqrt(|p1-p0|) ...
    const d01 = Math.sqrt(dist3(p0, p1));
    const d12 = Math.sqrt(dist3(p1, p2));
    const d23 = Math.sqrt(dist3(p2, p3));
    const t0 = 0;
    const t1 = t0 + d01;
    const t2 = t1 + d12;
    const t3 = t2 + d23;
    for (let j = 0; j < per; j++) {
      if (s > 0 && j === 0) continue; // shared joints once
      const u = j / per;
      const t = t1 + (t2 - t1) * u;
      // Barry-Goldman pyramid on (p0..p3) with knots (t0..t3)
      const lerp = (a: P3, b: P3, ta: number, tb: number): P3 => {
        if (tb - ta < 1e-15) return a;
        const f = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      };
      const a1 = lerp(p0, p1, t0, t1);
      const a2 = lerp(p1, p2, t1, t2);
      const a3 = lerp(p2, p3, t2, t3);
      const b1 = lerp(a1, a2, t0, t2);
      const b2 = lerp(a2, a3, t1, t3);
      const c = lerp(b1, b2, t1, t2);
      out.push([c[0], c[1], c[2]]);
    }
  }
  if (!closed) out.push(pts[N - 1]);
  else out.push(out[0]);
  return out;
}

/** §1.16 bezier: de Casteljau, segs clamped 4..128. */
export function bezierPts(pts: P3[], segs: number): P3[] {
  if (pts.length < 2) throw new Error('bezier needs at least 2 points');
  const n = Math.max(4, Math.min(128, Math.round(segs)));
  const out: P3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let cur = pts.map((p) => [p[0], p[1], p[2]] as P3);
    while (cur.length > 1) {
      const next: P3[] = [];
      for (let k = 0; k + 1 < cur.length; k++) {
        next.push([
          cur[k][0] + (cur[k + 1][0] - cur[k][0]) * t,
          cur[k][1] + (cur[k + 1][1] - cur[k][1]) * t,
          cur[k][2] + (cur[k + 1][2] - cur[k][2]) * t,
        ]);
      }
      cur = next;
    }
    out.push(cur[0]);
  }
  return out;
}

/** §1.16 resample(pts, segs, cubic, smooth): fixed-interval arc-length
 * sampling; smooth>0 relaxes first (q = .48p + .26prev + .26next). */
export function resamplePts(pts: P3[], segs: number, cubic: boolean, smooth: number): P3[] {
  if (pts.length < 2) throw new Error('resample needs at least 2 points');
  let src = pts.slice();
  if (smooth > 0) {
    const rel = src.slice();
    for (let i = 1; i + 1 < src.length; i++) {
      const p = src[i];
      const a = src[i - 1];
      const b = src[i + 1];
      const q: P3 = [
        0.48 * p[0] + 0.26 * a[0] + 0.26 * b[0],
        0.48 * p[1] + 0.26 * a[1] + 0.26 * b[1],
        0.48 * p[2] + 0.26 * a[2] + 0.26 * b[2],
      ];
      rel[i] = [
        p[0] + (q[0] - p[0]) * smooth,
        p[1] + (q[1] - p[1]) * smooth,
        p[2] + (q[2] - p[2]) * smooth,
      ];
    }
    src = rel;
  }
  const curve = cubic ? splinePts(src, 8, false) : src;
  // arc-length uniform sampling into `segs` intervals
  const cum: number[] = [0];
  for (let i = 1; i < curve.length; i++) cum.push(cum[i - 1] + dist3(curve[i - 1], curve[i]));
  const total = cum[cum.length - 1];
  const n = Math.max(1, Math.round(segs));
  const out: P3[] = [];
  let seg = 0;
  for (let i = 0; i <= n; i++) {
    const target = (total * i) / n;
    while (seg + 1 < curve.length - 1 && cum[seg + 1] < target) seg++;
    const span = Math.max(1e-15, cum[seg + 1] - cum[seg]);
    const f = Math.min(1, Math.max(0, (target - cum[seg]) / span));
    const a = curve[seg];
    const b = curve[seg + 1];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
  }
  return out;
}

// --------------------------------------------------------------- §3.9 subsurf

/** §3.9 Catmull-Clark subdivision (triangles in, quads split to tris out),
 * crease = face-normal angle threshold in degrees (0 = no creases). */
export function subsurfMesh(m: SolidMesh, levels: number, creaseDeg: number): SolidMesh {
  const lv = Math.max(0, Math.min(4, Math.round(levels)));
  if (lv === 0) return m;
  const cosCrease = creaseDeg > 0 ? Math.cos((creaseDeg * Math.PI) / 180) : -2;
  let verts = Array.from({ length: m.positions.length / 3 }, (_, i): V3 => [
    m.positions[i * 3],
    m.positions[i * 3 + 1],
    m.positions[i * 3 + 2],
  ]);
  let faces: number[][] = [];
  for (let t = 0; t < m.indices.length; t += 3) faces.push([m.indices[t], m.indices[t + 1], m.indices[t + 2]]);

  for (let l = 0; l < lv; l++) {
    const nf = faces.length;
    // face points
    const facePt: V3[] = faces.map((f) => {
      let x = 0,
        y = 0,
        z = 0;
      for (const i of f) {
        x += verts[i][0];
        y += verts[i][1];
        z += verts[i][2];
      }
      return [x / f.length, y / f.length, z / f.length];
    });
    const faceN: V3[] = faces.map((f) => {
      const a = verts[f[0]];
      const b = verts[f[1]];
      const c = verts[f[2]];
      return norm(cross(sub(b, a), sub(c, a)));
    });
    // edges: key -> {faces, mid}
    const edgeMap = new Map<string, { ids: number[]; a: number; b: number }>();
    faces.forEach((f, fi) => {
      for (let e = 0; e < f.length; e++) {
        const i = f[e];
        const j = f[(e + 1) % f.length];
        const k = i < j ? `${i}_${j}` : `${j}_${i}`;
        const rec = edgeMap.get(k) ?? { ids: [], a: Math.min(i, j), b: Math.max(i, j) };
        rec.ids.push(fi);
        edgeMap.set(k, rec);
      }
    });
    // edge points
    const edgeIdx = new Map<string, number>();
    const newVerts: V3[] = [];
    const push = (v: V3): number => {
      newVerts.push(v);
      return newVerts.length - 1;
    };
    for (const [k, rec] of edgeMap) {
      const mid: V3 = [
        (verts[rec.a][0] + verts[rec.b][0]) / 2,
        (verts[rec.a][1] + verts[rec.b][1]) / 2,
        (verts[rec.a][2] + verts[rec.b][2]) / 2,
      ];
      let pt = mid;
      if (rec.ids.length === 2) {
        const [f0, f1] = rec.ids;
        const creased = dot(faceN[f0], faceN[f1]) < cosCrease;
        if (creased) pt = mid;
        else {
          const c0 = facePt[f0];
          const c1 = facePt[f1];
          pt = [
            (verts[rec.a][0] + verts[rec.b][0] + c0[0] + c1[0]) / 4,
            (verts[rec.a][1] + verts[rec.b][1] + c0[1] + c1[1]) / 4,
            (verts[rec.a][2] + verts[rec.b][2] + c0[2] + c1[2]) / 4,
          ];
        }
      } // boundary edge (1 face): midpoint (boundary rule)
      edgeIdx.set(k, push(pt));
    }
    // vertex points
    const vertAdj = new Map<number, { edges: string[]; faces: number[] }>();
    faces.forEach((f, fi) => {
      for (const i of f) {
        const rec = vertAdj.get(i) ?? { edges: [], faces: [] };
        rec.faces.push(fi);
        vertAdj.set(i, rec);
      }
    });
    for (const [k, rec] of edgeMap) {
      for (const vi of [rec.a, rec.b]) {
        const rec2 = vertAdj.get(vi)!;
        if (!rec2.edges.includes(k)) rec2.edges.push(k);
      }
    }
    const vertexIdx = new Map<number, number>();
    for (const [vi, rec] of vertAdj) {
      const P = verts[vi];
      const k = rec.edges.length;
      if (k === 0) {
        vertexIdx.set(vi, push(P));
        continue;
      }
      if (k <= 2) {
        // boundary: k==2 -> 0.25*bs + 0.5*p ; k==1 -> 0.5*(bs+p)
        const bs: V3 = [0, 0, 0];
        for (const ek of rec.edges) {
          const er = edgeMap.get(ek)!;
          const other = er.a === vi ? er.b : er.a;
          bs[0] += verts[other][0];
          bs[1] += verts[other][1];
          bs[2] += verts[other][2];
        }
        const nE = rec.edges.length;
        if (nE === 2)
          vertexIdx.set(
            vi,
            push([
              0.25 * bs[0] + 0.5 * P[0],
              0.25 * bs[1] + 0.5 * P[1],
              0.25 * bs[2] + 0.5 * P[2],
            ])
          );
        else
          vertexIdx.set(
            vi,
            push([0.5 * (bs[0] / nE) + 0.5 * P[0], 0.5 * (bs[1] / nE) + 0.5 * P[1], 0.5 * (bs[2] / nE) + 0.5 * P[2]])
          );
        continue;
      }
      // interior: (F + 2R + (n-3)P)/n ; crease>0 with creased edges -> unchanged
      let creased = false;
      if (creaseDeg > 0) {
        for (const ek of rec.edges) {
          const er = edgeMap.get(ek)!;
          if (er.ids.length === 2 && dot(faceN[er.ids[0]], faceN[er.ids[1]]) < cosCrease) creased = true;
        }
      }
      if (creased || (k > 0 && creaseDeg <= 0 && false)) {
        vertexIdx.set(vi, push(P));
        continue;
      }
      let F: V3 = [0, 0, 0];
      for (const fi of rec.faces) {
        F = [F[0] + facePt[fi][0], F[1] + facePt[fi][1], F[2] + facePt[fi][2]];
      }
      F = [F[0] / rec.faces.length, F[1] / rec.faces.length, F[2] / rec.faces.length];
      let R: V3 = [0, 0, 0];
      for (const ek of rec.edges) {
        const er = edgeMap.get(ek)!;
        R = [
          R[0] + (verts[er.a][0] + verts[er.b][0]) / 2,
          R[1] + (verts[er.a][1] + verts[er.b][1]) / 2,
          R[2] + (verts[er.a][2] + verts[er.b][2]) / 2,
        ];
      }
      R = [R[0] / k, R[1] / k, R[2] / k];
      const n = rec.faces.length;
      vertexIdx.set(
        vi,
        push([
          (F[0] + 2 * R[0] + (n - 3) * P[0]) / n,
          (F[1] + 2 * R[1] + (n - 3) * P[1]) / n,
          (F[2] + 2 * R[2] + (n - 3) * P[2]) / n,
        ])
      );
    }
    // push face points, then rebuild quads (cur, e_next, face, e_prev)
    const outFaces: number[][] = [];
    const faceIdx = facePt.map((c) => push(c));
    for (let fi = 0; fi < nf; fi++) {
      const f = faces[fi];
      const nF = f.length;
      for (let e = 0; e < nF; e++) {
        const cur = f[e];
        const prev = f[(e - 1 + nF) % nF];
        const next = f[(e + 1) % nF];
        const eNext = edgeIdx.get(edgeKey(cur, next))!;
        const ePrev = edgeIdx.get(edgeKey(prev, cur))!;
        const vc = vertexIdx.get(cur)!;
        outFaces.push([vc, eNext, faceIdx[fi], ePrev]);
      }
    }
    verts = newVerts;
    faces = outFaces;
  }
  // quads -> tris (consistent diagonal)
  const pos = new Float32Array(verts.length * 3);
  verts.forEach((v, i) => {
    pos[i * 3] = v[0];
    pos[i * 3 + 1] = v[1];
    pos[i * 3 + 2] = v[2];
  });
  const tris: number[] = [];
  for (const f of faces) {
    for (let i = 1; i + 1 < f.length; i++) tris.push(f[0], f[i], f[i + 1]);
  }
  return orient({ positions: pos, indices: new Uint32Array(tris) });
}

function edgeKey(i: number, j: number): string {
  return i < j ? `${i}_${j}` : `${j}_${i}`;
}

// --------------------------------------------------------- §2.3 inspector

export interface PartStats {
  faces: number;
  watertight: boolean;
  volume: number;
  bboxMin: V3;
  bboxMax: V3;
  components: number;
  genus: number;
  boundaryEdges: number;
  nonManifoldEdges: number;
  openAt: V3 | null;
}

/** §2.3 exact is_closed: pack every directed edge (a,b) into u64
 * ((a<<32)|b), sort, verify zero duplicate directed edges and a reversed
 * partner for every edge. */
export function isClosedU64(m: SolidMesh): {
  closed: boolean;
  boundary: number;
  nonManifold: number;
  openAt: V3 | null;
} {
  const n = m.indices.length;
  // u64 key (a<<32)|b as an EXACT JS number: vertex indices below 2^21
  // (every part we ship) keep the packed value under 2^53, so the double
  // representation is the integer itself — same key, number-speed sorts.
  const directed = new Float64Array(n);
  const count = new Map<number, number>();
  for (let t = 0; t < n; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = m.indices[t + e];
      const b = m.indices[t + ((e + 1) % 3)];
      const key = a * 4294967296 + b;
      directed[t + e] = key;
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  const sorted = Array.from(directed);
  sorted.sort((a, b) => a - b);
  let duplicateDirected = false;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1]) {
      duplicateDirected = true;
      break;
    }
  }
  let boundary = 0;
  let nonManifold = 0;
  let openAt: V3 | null = null;
  const p = m.positions;
  for (let i = 0; i < sorted.length; i++) {
    const key = sorted[i];
    const a = Math.floor(key / 4294967296);
    const b = key - a * 4294967296;
    const flip = b * 4294967296 + a;
    // binary search flip
    let lo = 0;
    let hi = sorted.length - 1;
    let found = false;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] === flip) {
        found = true;
        break;
      }
      if (sorted[mid] < flip) lo = mid + 1;
      else hi = mid - 1;
    }
    const c = count.get(key) ?? 0;
    if (c > 1) nonManifold++;
    if (!found) {
      boundary++;
      if (!openAt) {
        openAt = [
          (p[a * 3] + p[b * 3]) / 2,
          (p[a * 3 + 1] + p[b * 3 + 1]) / 2,
          (p[a * 3 + 2] + p[b * 3 + 2]) / 2,
        ];
      }
    }
  }
  return { closed: boundary === 0 && !duplicateDirected, boundary, nonManifold, openAt };
}

/** Full per-part stats for the pre-flight report (§2.3). */
/** Full per-part stats for the pre-flight report (§2.3) — one triangle
 * pass for volume/edges/components, then the u64 closedness sweep. */
export function partStats(m: SolidMesh): PartStats {
  const closed = isClosedU64(m);
  const bb = bboxOf(m);
  const p = m.positions;
  const faces = m.indices.length / 3;
  const parent = new Uint32Array(m.positions.length / 3);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    while (parent[x] !== x) {
      const nx = parent[x];
      parent[x] = r;
      x = nx;
    }
    return r;
  };
  const used = new Set<number>();
  const edges = new Set<number>();
  let volume = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = m.indices[t];
    const b = m.indices[t + 1];
    const c = m.indices[t + 2];
    // union-find (face corners)
    let ra = find(a);
    let rb = find(b);
    if (ra !== rb) parent[ra] = rb;
    ra = find(b);
    rb = find(c);
    if (ra !== rb) parent[ra] = rb;
    used.add(a);
    used.add(b);
    used.add(c);
    // undirected edge keys
    edges.add(a < b ? a * 4294967296 + b : b * 4294967296 + a);
    edges.add(b < c ? b * 4294967296 + c : c * 4294967296 + b);
    edges.add(c < a ? c * 4294967296 + a : a * 4294967296 + c);
    // signed volume
    const ia = a * 3;
    const ib = b * 3;
    const ic = c * 3;
    volume +=
      (p[ia] * (p[ib + 1] * p[ic + 2] - p[ib + 2] * p[ic + 1]) -
        p[ia + 1] * (p[ib] * p[ic + 2] - p[ib + 2] * p[ic]) +
        p[ia + 2] * (p[ib] * p[ic + 1] - p[ib + 1] * p[ic])) /
      6;
  }
  const roots = new Set<number>();
  for (const v of used) roots.add(find(v));
  const components = Math.max(1, roots.size);
  const chi = used.size - edges.size + faces;
  const genus = Math.round((2 * components - chi) / 2);
  return {
    faces,
    watertight: closed.closed,
    volume,
    bboxMin: [bb.min[0], bb.min[1], bb.min[2]],
    bboxMax: [bb.max[0], bb.max[1], bb.max[2]],
    components,
    genus,
    boundaryEdges: closed.boundary,
    nonManifoldEdges: closed.nonManifold,
    openAt: closed.openAt,
  };
}

// ------------------------------------------------------- §1.10 near-miss

function pointTriangleDist(p: V3, a: V3, b: V3, c: V3): number {
  // Ericson, Real-Time Collision Detection
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return Math.hypot(ap[0], ap[1], ap[2]);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return Math.hypot(bp[0], bp[1], bp[2]);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const q: V3 = [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v];
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return Math.hypot(cp[0], cp[1], cp[2]);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const q: V3 = [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w];
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const q: V3 = [
      b[0] + (c[0] - b[0]) * w,
      b[1] + (c[1] - b[1]) * w,
      b[2] + (c[2] - b[2]) * w,
    ];
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  }
  const den = 1 / (va + vb + vc);
  const v = vb * den;
  const w = vc * den;
  const q: V3 = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Ray-parity point-in-mesh test, 3 fixed directions, votes >= 2 means
 * inside (§1.10). */
export function anyInside(mesh: SolidMesh, p: V3): boolean {
  const dirs: V3[] = [
    [0.5773502, 0.5773503, 0.5773504],
    [-0.31, 0.83, -0.46],
    [0.71, -0.29, 0.64],
  ];
  const pos = mesh.positions;
  let votes = 0;
  for (const d of dirs) {
    let hits = 0;
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const ia = mesh.indices[t] * 3;
      const ib = mesh.indices[t + 1] * 3;
      const ic = mesh.indices[t + 2] * 3;
      const v0: V3 = [pos[ia], pos[ia + 1], pos[ia + 2]];
      const v1: V3 = [pos[ib], pos[ib + 1], pos[ib + 2]];
      const v2: V3 = [pos[ic], pos[ic + 1], pos[ic + 2]];
      // Möller–Trumbore
      const e1 = sub(v1, v0);
      const e2 = sub(v2, v0);
      const pv = cross(d, e2);
      const det = dot(e1, pv);
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const tv = sub(p, v0);
      const u = dot(tv, pv) * inv;
      if (u < 0 || u > 1) continue;
      const qv = cross(tv, e1);
      const v = dot(d, qv) * inv;
      if (v < 0 || u + v > 1) continue;
      const tt = dot(e2, qv) * inv;
      if (tt > 1e-9) hits++;
    }
    if (hits % 2 === 1) votes++;
  }
  return votes >= 2;
}

/** Minimum surface distance between two disjoint meshes (bidirectional
 * vertex-to-triangle). */
export function minGap(a: SolidMesh, b: SolidMesh): number {
  const pa = a.positions;
  const pb = b.positions;
  let best = Infinity;
  const scan = (verts: Float32Array, other: SolidMesh): void => {
    const op = other.positions;
    for (let vi = 0; vi < verts.length; vi += 3) {
      const p: V3 = [verts[vi], verts[vi + 1], verts[vi + 2]];
      for (let t = 0; t < other.indices.length; t += 3) {
        const ia = other.indices[t] * 3;
        const ib = other.indices[t + 1] * 3;
        const ic = other.indices[t + 2] * 3;
        const d = pointTriangleDist(
          p,
          [op[ia], op[ia + 1], op[ia + 2]],
          [op[ib], op[ib + 1], op[ib + 2]],
          [op[ic], op[ic + 1], op[ic + 2]]
        );
        if (d < best) best = d;
        if (best <= 0) return;
      }
    }
  };
  scan(pa, b);
  if (best > 0) scan(pb, a);
  return best;
}

export interface NearMiss {
  a: string;
  b: string;
  gap: number;
}

/** §1.10 near-miss: parts that come within the threshold gap but do not
 * touch or contain each other. Threshold t = 0.02 * bbox diagonal (the
 * larger diagonal of the pair — the fixture cup+handle case), evaluated
 * only when <= 8 shown parts and vertsA*vertsB < 1e6. */
export function nearMissCheck(
  parts: Array<{ name: string; mesh: SolidMesh }>
): NearMiss[] {
  const out: NearMiss[] = [];
  if (parts.length > 8) return out;
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const A = parts[i];
      const B = parts[j];
      const va = A.mesh.positions.length / 3;
      const vb = B.mesh.positions.length / 3;
      if (va * vb >= 1_000_000) continue;
      const diag = (m: SolidMesh): number => {
        const bb = bboxOf(m);
        return Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
      };
      const t = 0.02 * Math.max(diag(A.mesh), diag(B.mesh));
      const d = minGap(A.mesh, B.mesh);
      if (!(t * 1e-4 < d && d < t)) continue;
      if (anyInside(A.mesh, [0, 0, 0]) && false) continue; // placeholder
      // no vertex of either part inside the other
      const sampleInside = (src: SolidMesh, dst: SolidMesh): boolean => {
        const sp = src.positions;
        const step = Math.max(1, Math.floor(sp.length / 3 / 64));
        for (let vi = 0; vi < sp.length / 3; vi += step) {
          if (anyInside(dst, [sp[vi * 3], sp[vi * 3 + 1], sp[vi * 3 + 2]])) return true;
        }
        return false;
      };
      if (sampleInside(A.mesh, B.mesh) || sampleInside(B.mesh, A.mesh)) continue;
      out.push({ a: A.name, b: B.name, gap: d });
    }
  }
  return out;
}


// -------------------------------------------------- section slice / lattice

/** Horizontal cross-section at z: triangle-plane segments chained into
 * loops, area by shoelace (§1.9 section). */
export function sliceArea(m: SolidMesh, z: number): { area: number; loops: number } {
  const p = m.positions;
  const segs: Array<[[number, number], [number, number]]> = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    const ids = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    const zs = ids.map((i) => p[i * 3 + 2] - z);
    const pts: Array<[number, number]> = [];
    for (let e = 0; e < 3; e++) {
      const a = ids[e];
      const b = ids[(e + 1) % 3];
      const za = zs[e];
      const zb = zs[(e + 1) % 3];
      if ((za <= 0 && zb > 0) || (za > 0 && zb <= 0)) {
        const f = za / (za - zb);
        pts.push([
          p[a * 3] + (p[b * 3] - p[a * 3]) * f,
          p[a * 3 + 1] + (p[b * 3 + 1] - p[a * 3 + 1]) * f,
        ]);
      } else if (Math.abs(za) <= 1e-12) {
        pts.push([p[a * 3], p[a * 3 + 1]]);
      }
    }
    if (pts.length >= 2) segs.push([pts[0], pts[1]]);
  }
  if (segs.length === 0) return { area: 0, loops: 0 };
  // chain segments (endpoint quantisation 1e-7)
  const key = (q: [number, number]): string =>
    `${Math.round(q[0] * 1e7)},${Math.round(q[1] * 1e7)}`;
  const adj = new Map<string, Array<[number, number]>>();
  for (const [a, b] of segs) {
    (adj.get(key(a)) ?? adj.set(key(a), []).get(key(a))!).push(b);
    (adj.get(key(b)) ?? adj.set(key(b), []).get(key(b))!).push(a);
  }
  const used = new Set<string>();
  let loops = 0;
  let area = 0;
  for (const [a0] of segs) {
    const k0 = key(a0);
    if (used.has(k0)) continue;
    // walk a loop
    const loop: Array<[number, number]> = [a0];
    used.add(k0);
    let cur = a0;
    for (;;) {
      const nexts = adj.get(key(cur)) ?? [];
      let nxt: [number, number] | null = null;
      for (const q of nexts) {
        if (!used.has(key(q))) {
          nxt = q;
          break;
        }
      }
      if (!nxt) break;
      loop.push(nxt);
      used.add(key(nxt));
      cur = nxt;
      if (key(cur) === k0) break;
    }
    if (loop.length >= 3) {
      loops++;
      let s = 0;
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i];
        const b = loop[(i + 1) % loop.length];
        s += a[0] * b[1] - b[0] * a[1];
      }
      area += Math.abs(s) / 2;
    }
  }
  return { area, loops };
}

/** §1.17 lattice deform: trilinear blend of the 8 corner points; corner
 * index = bit0(x) + 2·bit1(y) + 4·bit2(z). */
export function latticeMap(
  m: SolidMesh,
  corners: Array<[number, number, number]>
): SolidMesh {
  if (corners.length !== 8) throw new Error('deform lattice needs 8 corners');
  const bb = bboxOf(m);
  const size: V3 = [
    bb.max[0] - bb.min[0],
    bb.max[1] - bb.min[1],
    bb.max[2] - bb.min[2],
  ];
  const c: V3 = [
    (bb.min[0] + bb.max[0]) / 2,
    (bb.min[1] + bb.max[1]) / 2,
    (bb.min[2] + bb.max[2]) / 2,
  ];
  const u01 = (r: number, sz: number): number =>
    sz < 1e-15 ? 0.5 : Math.min(1, Math.max(0, r / sz + 0.5));
  const out = new Float32Array(m.positions.length);
  for (let i = 0; i < m.positions.length; i += 3) {
    const px = m.positions[i];
    const py = m.positions[i + 1];
    const pz = m.positions[i + 2];
    const ux = u01(px - c[0], size[0]);
    const uy = u01(py - c[1], size[1]);
    const uz = u01(pz - c[2], size[2]);
    const corner = (bx: number, by: number, bz: number): V3 => corners[bx + 2 * by + 4 * bz];
    // lerp along x, then y, then z (§1.17 e(a) order)
    const lerp = (a: V3, b: V3, t: number): V3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const c00 = lerp(corner(0, 0, 0), corner(1, 0, 0), ux);
    const c10 = lerp(corner(0, 1, 0), corner(1, 1, 0), ux);
    const c01 = lerp(corner(0, 0, 1), corner(1, 0, 1), ux);
    const c11 = lerp(corner(0, 1, 1), corner(1, 1, 1), ux);
    const c0 = lerp(c00, c10, uy);
    const c1 = lerp(c01, c11, uy);
    const q = lerp(c0, c1, uz);
    out[i] = q[0];
    out[i + 1] = q[1];
    out[i + 2] = q[2];
  }
  return { positions: out, indices: m.indices };
}
