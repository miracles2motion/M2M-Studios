/**
 * Allow-listed SDF library (organic spec section 2). Small on purpose: sphere, capsule, ellipsoid, smooth union.
 * Recipes are data. Validation caps the op count and coordinate range, so a bad recipe is clamped, never executed raw.
 */
export type V3 = [number, number, number];

export const sdSphere = (p: V3, c: V3, r: number): number =>
  Math.sqrt((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2) - r;

export function sdCapsule(p: V3, a: V3, b: V3, r: number): number {
  const pa: V3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const ba: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const baba = ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2];
  const h = baba > 0 ? Math.min(1, Math.max(0, (pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / baba)) : 0;
  return Math.sqrt((pa[0] - ba[0] * h) ** 2 + (pa[1] - ba[1] * h) ** 2 + (pa[2] - ba[2] * h) ** 2) - r;
}

/** Ellipsoid bound (iq's approximation). Exact enough for meshing, and smooth. */
export function sdEllipsoid(p: V3, c: V3, r: V3): number {
  const q: V3 = [(p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]];
  const k0 = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]);
  const k1 = Math.sqrt((q[0] / r[0]) ** 2 + (q[1] / r[1]) ** 2 + (q[2] / r[2]) ** 2);
  return k1 === 0 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}

/** Polynomial smooth minimum (union with a blend radius k). */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export type SdfOp =
  | { op: 'sphere'; c: V3; r: number; blend?: number }
  | { op: 'capsule'; a: V3; b: V3; r: number; blend?: number }
  | { op: 'ellipsoid'; c: V3; r: V3; blend?: number };

export const MAX_OPS = 64;
export const RES_MIN = 32;
export const RES_MAX = 96;

const clampN = (v: unknown, lo: number, hi: number, def: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def;
const clampV3 = (v: unknown, lo: number, hi: number, def: V3): V3 =>
  Array.isArray(v) && v.length === 3 ? [clampN(v[0], lo, hi, def[0]), clampN(v[1], lo, hi, def[1]), clampN(v[2], lo, hi, def[2])] : def;

/** Clamps a recipe into the allow-list. Unknown ops are dropped. Returns the cleaned ops and a count of changes. */
export function validateRecipe(raw: unknown): { ops: SdfOp[]; res: number; dropped: number } {
  const list = Array.isArray((raw as { sdf?: unknown })?.sdf) ? ((raw as { sdf: unknown[] }).sdf) : [];
  const ops: SdfOp[] = [];
  let dropped = 0;
  for (const item of list.slice(0, MAX_OPS)) {
    const o = item as Record<string, unknown>;
    const blend = clampN(o.blend, 0, 0.5, 0);
    if (o.op === 'sphere') ops.push({ op: 'sphere', c: clampV3(o.c, -2, 2, [0, 0, 0]), r: clampN(o.r, 0.01, 2, 0.5), blend });
    else if (o.op === 'capsule') ops.push({ op: 'capsule', a: clampV3(o.a, -2, 2, [0, 0, 0]), b: clampV3(o.b, -2, 2, [0, 1, 0]), r: clampN(o.r, 0.01, 2, 0.2), blend });
    else if (o.op === 'ellipsoid') ops.push({ op: 'ellipsoid', c: clampV3(o.c, -2, 2, [0, 0, 0]), r: clampV3(o.r, 0.01, 2, [0.3, 0.3, 0.3]), blend });
    else dropped += 1;
  }
  dropped += Math.max(0, list.length - MAX_OPS);
  return { ops, res: Math.round(clampN((raw as { res?: unknown })?.res, RES_MIN, RES_MAX, 48)), dropped };
}

/** Evaluates a recipe as a union of its ops, folded with smooth minimum. Empty recipe is far away. */
export function evalRecipe(ops: SdfOp[], p: V3): number {
  return evalRecipeAt(ops, p[0], p[1], p[2]);
}

/**
 * Allocation-free evaluation for meshing. Surface nets calls this about 300k times per part at high tier,
 * so the primitives are inlined here rather than going through the tuple helpers.
 */
export function evalRecipeAt(ops: SdfOp[], x: number, y: number, z: number): number {
  let d = Infinity;
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    let v: number;
    if (o.op === 'sphere') {
      const dx = x - o.c[0], dy = y - o.c[1], dz = z - o.c[2];
      v = Math.sqrt(dx * dx + dy * dy + dz * dz) - o.r;
    } else if (o.op === 'capsule') {
      const ax = o.a[0], ay = o.a[1], az = o.a[2];
      const bax = o.b[0] - ax, bay = o.b[1] - ay, baz = o.b[2] - az;
      const pax = x - ax, pay = y - ay, paz = z - az;
      const baba = bax * bax + bay * bay + baz * baz;
      const h = baba > 0 ? Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / baba)) : 0;
      const ex = pax - bax * h, ey = pay - bay * h, ez = paz - baz * h;
      v = Math.sqrt(ex * ex + ey * ey + ez * ez) - o.r;
    } else {
      const rx = o.r[0], ry = o.r[1], rz = o.r[2];
      const qx = (x - o.c[0]) / rx, qy = (y - o.c[1]) / ry, qz = (z - o.c[2]) / rz;
      const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
      const sx = qx / rx, sy = qy / ry, sz = qz / rz;
      const k1 = Math.sqrt(sx * sx + sy * sy + sz * sz);
      v = k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
    }
    const blend = o.blend ?? 0;
    if (d === Infinity) {
      d = v;
    } else if (blend <= 0) {
      if (v < d) d = v;
    } else {
      const h = Math.max(blend - Math.abs(d - v), 0) / blend;
      d = Math.min(d, v) - h * h * blend * 0.25;
    }
  }
  return d === Infinity ? 1e3 : d;
}
