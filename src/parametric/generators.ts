/**
 * Wave 2 generator phase — spec-driven geometry the v1 primitive set lacks:
 *
 *  - gear(): exact involute construction  (bob-pack-2 §1.13)
 *  - thread()/helix(): Sculta screw thread (bob-pack-2 §1.14)
 *  - deform(): bend/twist/taper/curve vertex maps with the §1.17
 *    triangulate-and-weld pre-pass (deform_grid).
 *
 * Validation lives in eval.ts (it raises EvalError with line/col); everything
 * here assumes checked inputs and returns geometry only.
 */
import { bboxOf, orient, type SolidMesh } from './mesh';

// ------------------------------------------------------------------ §1.13 gear

/**
 * Outline of an involute spur gear in the XY plane, tooth 0 centred on +x.
 * Caller validates teeth/module/pressure_angle/bore.
 */
export function gearOutline(z: number, m: number, paDeg: number): Array<[number, number]> {
  const alpha = (paDeg * Math.PI) / 180;
  const rp = (m * z) / 2; // pitch circle
  const ra = rp + m; // addendum (1 module)
  const rf = rp - 1.25 * m; // dedendum (1.25 module)
  const rb = rp * Math.cos(alpha); // base circle
  const halfPitch = Math.PI / z;
  // Each flank gives up half of the backlash: total backlash = 0.04 * module.
  const pitchHalf = halfPitch * 0.5 - (m * 0.02) / rp + (Math.tan(alpha) - alpha);
  const thin = halfPitch * 0.05;
  const wide = halfPitch * 0.9;

  // Involute flank half-angle at radius r (radial inside the base circle).
  const halfAngle = (r: number): number => {
    if (r <= rb) return pitchHalf;
    const ac = Math.acos(Math.min(1, rb / r));
    return pitchHalf - (Math.tan(ac) - ac);
  };
  const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

  // Tip truncation: if the half angle at ra is below `thin` the flanks would
  // meet below the addendum — bisect for the radius where angle == thin.
  let tip = ra;
  if (halfAngle(ra) < thin) {
    let lo = Math.max(rb, rf);
    let hi = ra;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (halfAngle(mid) < thin) hi = mid;
      else lo = mid;
    }
    tip = (lo + hi) / 2;
  }

  const low = Math.max(rb, rf);
  const nf = z <= 64 ? 4 : 3;
  const flank: Array<[number, number]> = [];
  for (let j = 0; j < nf; j++) {
    const r = low + ((tip - low) * j) / (nf - 1);
    flank.push([r, clamp(halfAngle(r), thin, wide)]);
  }
  const rootHalf = flank[0][1];
  const polar = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];

  const pts: Array<[number, number]> = [];
  for (let k = 0; k < z; k++) {
    const c = (2 * Math.PI * k) / z;
    pts.push(polar(rf, c - halfPitch)); // root, gap side
    if (rf < rb) pts.push(polar(rf, c - rootHalf)); // root step to base
    for (const [r, ang] of flank) pts.push(polar(r, c - ang)); // rising flank
    pts.push(polar(tip, c)); // tip
    for (let j = nf - 1; j >= 0; j--) pts.push(polar(flank[j][0], c + flank[j][1])); // falling flank
    if (rf < rb) pts.push(polar(rf, c + rootHalf)); // root step
  }

  // Drop consecutive duplicates (extrude2d dislikes zero-length edges).
  const out: Array<[number, number]> = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 1e-12) continue;
    out.push(p);
  }
  if (out.length > 1) {
    const a = out[0];
    const b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-12) out.pop();
  }
  return out;
}

// ----------------------------------------------------------------- §1.14 thread

/**
 * Sculta screw thread: rings+1 rings of `segs` points, radial profile
 * root/flank/crest/flank over 0.12/0.32/0.12/0.32 of the pitch, end-fade so
 * both caps become circles, quads split along the shorter diagonal.
 * `segsRaw` is clamped here (12..96); `rings` = clamp(ceil(turns*8), 8, 2048).
 */
export function makeThread(
  r0: number,
  r1: number,
  pitch: number,
  turns: number,
  segsRaw: number
): SolidMesh {
  const rings = Math.min(2048, Math.max(8, Math.ceil(turns * 8)));
  const segs = Math.min(96, Math.max(12, Math.round(segsRaw)));
  const h = pitch * turns;
  const frac = (x: number): number => x - Math.floor(x);
  const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

  const nv = (rings + 1) * segs;
  const positions = new Float32Array(nv * 3);
  for (let i = 0; i <= rings; i++) {
    const z = (i / rings) * h;
    const fade = clamp01(Math.min(z, h - z) / (0.35 * pitch));
    for (let j = 0; j < segs; j++) {
      const f = j / segs;
      const ph = frac(z / pitch - f);
      const w = clamp01(Math.min(ph - 0.12, 0.88 - ph) / 0.32);
      const r = r0 + (r1 - r0) * w * fade;
      const a = 2 * Math.PI * f;
      const o = (i * segs + j) * 3;
      positions[o] = r * Math.cos(a);
      positions[o + 1] = r * Math.sin(a);
      positions[o + 2] = z;
    }
  }

  const tris: number[] = [];
  const P = (i: number, j: number): number => i * segs + ((j % segs) + segs) % segs;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = P(i, j);
      const b = P(i, j + 1);
      const c = P(i + 1, j + 1);
      const d = P(i + 1, j);
      // Shorter diagonal first (Sculta rule; quads are not planar).
      const dx1 = positions[a * 3] - positions[c * 3];
      const dy1 = positions[a * 3 + 1] - positions[c * 3 + 1];
      const dz1 = positions[a * 3 + 2] - positions[c * 3 + 2];
      const dx2 = positions[b * 3] - positions[d * 3];
      const dy2 = positions[b * 3 + 1] - positions[d * 3 + 1];
      const dz2 = positions[b * 3 + 2] - positions[d * 3 + 2];
      if (dx1 * dx1 + dy1 * dy1 + dz1 * dz1 <= dx2 * dx2 + dy2 * dy2 + dz2 * dz2) {
        tris.push(a, b, c, a, c, d);
      } else {
        tris.push(a, b, d, b, c, d);
      }
    }
  }
  // Caps: fan from ring point 0 — bottom reversed, top forward.
  for (let j = 1; j < segs - 1; j++) {
    tris.push(0, j + 1, j); // bottom (normal -z)
    const base = rings * segs;
    tris.push(base, base + j, base + j + 1); // top (normal +z)
  }
  return orient({ positions, indices: new Uint32Array(tris) });
}

// ----------------------------------------------------------------- §1.17 deform

export type DeformMode = 'curve' | 'bend' | 'twist' | 'taper';

export interface DeformOpts {
  mode: DeformMode;
  /** 0 = x, 1 = y, 2 = z. */
  axis: 0 | 1 | 2;
  path?: ReadonlyArray<readonly [number, number, number]>;
  /** Bend/twist angle in degrees. */
  angle?: number;
  /** Taper scale factor k. */
  factor?: number;
  /** Forced grid subdivision n (1..16); null = compute from steps. */
  subdivs?: number | null;
  /** Deformation steps (axis segments); null = per-mode default. */
  steps?: number | null;
}

const AXIS_X: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0]];
const AXIS_Z: ReadonlyArray<readonly [number, number, number]> = [[0, 0, 1]];

function cross(
  a: readonly [number, number, number] | readonly number[],
  b: readonly number[]
): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function norm3(v: number[]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (l < 1e-12) return [0, 0, 0];
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Split every triangle into an n x n barycentric grid and weld shared
 * points (quantised at 1e-9 * (|lo|+|hi|+1) per §1.17 deform_grid). */
function subdivideGrid(m: SolidMesh, n: number): SolidMesh {
  if (n <= 1) return m;
  const bb = bboxOf(m);
  const q = (c: number, lo: number, hi: number): number => {
    const eps = 1e-9 * (Math.abs(lo) + Math.abs(hi) + 1);
    return Math.round(c / eps);
  };
  const key = (x: number, y: number, z: number): string =>
    `${q(x, bb.min[0], bb.max[0])},${q(y, bb.min[1], bb.max[1])},${q(z, bb.min[2], bb.max[2])}`;
  const idxByKey = new Map<string, number>();
  const pos: number[] = [];
  const getIdx = (x: number, y: number, z: number): number => {
    const k = key(x, y, z);
    let i = idxByKey.get(k);
    if (i === undefined) {
      i = pos.length / 3;
      idxByKey.set(k, i);
      pos.push(x, y, z);
    }
    return i;
  };
  const out: number[] = [];
  const p = m.positions;
  for (let t = 0; t < m.indices.length; t += 3) {
    const ia = m.indices[t] * 3;
    const ib = m.indices[t + 1] * 3;
    const ic = m.indices[t + 2] * 3;
    const ax = p[ia], ay = p[ia + 1], az = p[ia + 2];
    const bxx = p[ib] - ax, bxy = p[ib + 1] - ay, bxz = p[ib + 2] - az;
    const cx = p[ic] - ax, cy = p[ic + 1] - ay, cz = p[ic + 2] - az;
    // Grid point (i, j) = a + i/n*(b-a) + j/n*(c-a), i+j <= n.
    const gp = (i: number, j: number): number =>
      getIdx(ax + (i / n) * bxx + (j / n) * cx, ay + (i / n) * bxy + (j / n) * cy, az + (i / n) * bxz + (j / n) * cz);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j + i < n; j++) {
        out.push(gp(i, j), gp(i + 1, j), gp(i, j + 1)); // orientation preserved
        if (i + j + 1 < n) out.push(gp(i + 1, j), gp(i + 1, j + 1), gp(i, j + 1));
      }
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(out) };
}

/** Steps + grid n per §1.17 (curve uses the path point count). */
function gridN(m: SolidMesh, o: DeformOpts, steps: number, span: number): number {
  if (o.subdivs != null) return Math.min(16, Math.max(1, Math.round(o.subdivs)));
  // longest edge of the original mesh
  let longest = 0;
  const p = m.positions;
  for (let t = 0; t < m.indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = m.indices[t + e] * 3;
      const b = m.indices[t + ((e + 1) % 3)] * 3;
      const d = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
      if (d > longest) longest = d;
    }
  }
  const thresh = (1.15 * span) / Math.max(1, steps);
  let n = 1;
  while (longest / n > thresh && n < 16 && m.indices.length / 3 * n * n <= 40000) n *= 2;
  return n;
}

function stepsFor(o: DeformOpts, np: number): number {
  if (o.steps != null) return Math.max(2, Math.round(o.steps));
  if (o.mode === 'curve') return np < 8 ? 8 : np > 24 ? 24 : np;
  if (o.mode === 'taper') return 8;
  const g = Math.abs(o.angle ?? 45);
  return Math.min(24, Math.max(8, Math.ceil(g / 12)));
}

/** Apply §1.17 deform to a closed mesh (topology preserved). */
export function deformMesh(mesh: SolidMesh, o: DeformOpts): SolidMesh {
  const bb = bboxOf(mesh);
  const axis = o.axis;
  const lo = bb.min[axis];
  const hi = bb.max[axis];
  const span = Math.max(1e-12, hi - lo);
  // perpendicular bbox centres (the axis line runs through them)
  const perpA = ((axis + 1) % 3) as 0 | 1 | 2;
  const perpB = ((axis + 2) % 3) as 0 | 1 | 2;
  const cA = (bb.min[perpA] + bb.max[perpA]) / 2;
  const cB = (bb.min[perpB] + bb.max[perpB]) / 2;

  const path = o.path ?? [];
  const steps = stepsFor(o, path.length);
  const n = gridN(mesh, o, steps, span);
  const m0 = subdivideGrid(mesh, n);

  const out = new Float32Array(m0.positions.length);
  const src = m0.positions;
  const g = ((o.angle ?? 45) * Math.PI) / 180;

  if (o.mode === 'bend') {
    // Arc in the (axis, perpA) plane; formulas from §1.17 (c_axis = lo).
    if (Math.abs(g) < 1e-12) return m0;
    const rad = span / g;
    for (let i = 0; i < src.length; i += 3) {
      const a = src[i + axis];
      const rPerp = src[i + perpA] - cA;
      const theta = (a - lo) / rad;
      out[i + axis] = lo + (rad - rPerp) * Math.sin(theta);
      out[i + perpA] = cA + rad - (rad - rPerp) * Math.cos(theta);
      out[i + perpB] = src[i + perpB];
    }
  } else if (o.mode === 'twist') {
    for (let i = 0; i < src.length; i += 3) {
      const u = (src[i + axis] - lo) / span;
      const phi = g * (u - 0.5);
      const cos = Math.cos(phi);
      const sin = Math.sin(phi);
      const a = src[i + perpA] - cA;
      const b = src[i + perpB] - cB;
      out[i + perpA] = cA + a * cos - b * sin;
      out[i + perpB] = cB + a * sin + b * cos;
      out[i + axis] = src[i + axis];
    }
  } else if (o.mode === 'taper') {
    const k = Math.min(4, Math.max(-0.95, o.factor ?? 0.5));
    for (let i = 0; i < src.length; i += 3) {
      const u = (src[i + axis] - lo) / span;
      const s = Math.max(0.05, 1 + k * u);
      out[i + perpA] = cA + (src[i + perpA] - cA) * s;
      out[i + perpB] = cB + (src[i + perpB] - cB) * s;
      out[i + axis] = src[i + axis];
    }
  } else {
    // curve: parallel-transport frames along the path (§1.17 + §1.16 start frame)
    const pts: Array<[number, number, number]> = [];
    for (const q of path) {
      const last = pts[pts.length - 1];
      if (last && Math.hypot(q[0] - last[0], q[1] - last[1], q[2] - last[2]) < 1e-12) continue;
      pts.push([q[0], q[1], q[2]]);
    }
    if (pts.length < 2) return m0;
    const cum: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    }
    const total = cum[cum.length - 1];
    if (!(total > 1e-6)) return m0;

    const tangents: Array<[number, number, number]> = [];
    for (let i = 1; i < pts.length; i++) {
      tangents.push(norm3([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]]));
    }
    const framesU: Array<[number, number, number]> = [];
    const framesV: Array<[number, number, number]> = [];
    for (let i = 0; i < tangents.length; i++) {
      const t = tangents[i];
      let u: [number, number, number];
      if (i === 0) {
        const ref = Math.abs(t[2]) >= 0.9 ? AXIS_X[0] : AXIS_Z[0];
        u = norm3(cross(t, ref));
        if (u[0] === 0 && u[1] === 0 && u[2] === 0) u = norm3(cross(t, [0, 1, 0]));
      } else {
        const prev = framesU[i - 1];
        const d = prev[0] * t[0] + prev[1] * t[1] + prev[2] * t[2];
        u = norm3([prev[0] - t[0] * d, prev[1] - t[1] * d, prev[2] - t[2] * d]);
        if (u[0] === 0 && u[1] === 0 && u[2] === 0) u = norm3(cross(t, [0, 1, 0]));
      }
      framesU.push(u);
      framesV.push(norm3(cross(t, u)));
    }

    const sample = (
      s: number
    ): { pp: [number, number, number]; b1: [number, number, number]; b2: [number, number, number] } => {
      let i = 0;
      while (i < cum.length - 2 && cum[i + 1] < s) i++;
      const segLen = Math.max(1e-12, cum[i + 1] - cum[i]);
      const f = Math.min(1, Math.max(0, (s - cum[i]) / segLen));
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const pp: [number, number, number] = [
        p0[0] + (p1[0] - p0[0]) * f,
        p0[1] + (p1[1] - p0[1]) * f,
        p0[2] + (p1[2] - p0[2]) * f,
      ];
      const u0 = framesU[i];
      const u1 = framesU[i + 1] ?? framesU[i];
      const v0 = framesV[i];
      const v1 = framesV[i + 1] ?? framesV[i];
      const b1 = norm3([u0[0] + (u1[0] - u0[0]) * f, u0[1] + (u1[1] - u0[1]) * f, u0[2] + (u1[2] - u0[2]) * f]);
      const b2 = norm3([v0[0] + (v1[0] - v0[0]) * f, v0[1] + (v1[1] - v0[1]) * f, v0[2] + (v1[2] - v0[2]) * f]);
      return { pp, b1, b2 };
    };

    for (let i = 0; i < src.length; i += 3) {
      const u01 = (src[i + axis] - lo) / span;
      const { pp, b1, b2 } = sample(Math.min(total, Math.max(0, u01) * total));
      // perpendicular offset from the axis line through the bbox centre
      const rel: [number, number, number] = [0, 0, 0];
      rel[perpA] = src[i + perpA] - cA;
      rel[perpB] = src[i + perpB] - cB;
      const d1 = rel[0] * b1[0] + rel[1] * b1[1] + rel[2] * b1[2];
      const d2 = rel[0] * b2[0] + rel[1] * b2[1] + rel[2] * b2[2];
      out[i] = pp[0] + b1[0] * d1 + b2[0] * d2;
      out[i + 1] = pp[1] + b1[1] * d1 + b2[1] * d2;
      out[i + 2] = pp[2] + b1[2] * d1 + b2[2] * d2;
    }
  }
  return orient({ positions: out, indices: m0.indices });
}
