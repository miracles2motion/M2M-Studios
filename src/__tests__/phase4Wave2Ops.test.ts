import { describe, expect, it } from 'vitest';
import { parseParametricScript } from '../parametric/parse';
import { evalScript, type EvalResult } from '../parametric/eval';
import { isClosedU64, nearMissCheck, partStats } from '../parametric/ops';
import type { SolidMesh } from '../parametric/mesh';

async function run(src: string): Promise<EvalResult> {
  const parsed = parseParametricScript(src);
  expect(parsed.errors, JSON.stringify(parsed.errors)).toEqual([]);
  return evalScript(parsed.stmts);
}

function partByName(r: EvalResult, name: string) {
  const p = r.parts.find((q) => q.name === name);
  expect(p, `part '${name}' missing (got ${r.parts.map((q) => q.name).join(',')})`).toBeTruthy();
  return p!;
}

describe('Wave 2 part ops (spec 2.2)', () => {
  it('bevel rounds convex box edges and stays watertight (§3.7)', async () => {
    const r = await run(`B = box(1) | bevel(all, 0.1, segs=4)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const B = partByName(r, 'B');
    expect(B.watertight).toBe(true);
    expect(B.volume).toBeLessThan(1);
    expect(B.volume).toBeGreaterThan(0.8); // 12 shallow rounds only
    for (let i = 0; i < 3; i++) {
      expect(B.bboxMin[i]).toBeCloseTo(-0.5, 5);
      expect(B.bboxMax[i]).toBeCloseTo(0.5, 5);
    }
    expect(B.faces).toBeGreaterThan(12);
  });

  it('chamfer aliases bevel; fillet rounds with more segments (§1.9)', async () => {
    const a = await run(`A = box(1) | chamfer(all, 0.1, segs=1)`);
    const b = await run(`B = box(1) | bevel(all, 0.1, segs=1)`);
    const f = await run(`F = box(1) | fillet(all, 0.1)`);
    expect(partByName(a, 'A').volume).toBeCloseTo(partByName(b, 'B').volume, 6);
    // the4-segment arc sits inside the chamfer triangle -> removes less
    expect(partByName(f, 'F').volume).toBeGreaterThan(partByName(b, 'B').volume);
    expect(partByName(f, 'F').watertight).toBe(true);
  });

  it('plate fixture: vertical bevel + bored holes stay watertight (§1.9)', async () => {
    const r = await run(`
plate = box(4.0, 2.0, 0.4)
  | bevel(vertical, 0.3, segs=6)
  | cut(join(cyl(0.5, 0.6, segs=64), cyl(0.25, 0.6, segs=48, at=(1.4,0.5,0)), cyl(0.25, 0.6, segs=48, at=(-1.4,0.5,0)), cyl(0.25, 0.6, segs=48, at=(1.4,-0.5,0)), cyl(0.25, 0.6, segs=48, at=(-1.4,-0.5,0))))`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const p = partByName(r, 'plate');
    expect(p.watertight).toBe(true);
    expect(p.volume).toBeLessThan(4 * 2 * 0.4);
    expect(p.volume).toBeGreaterThan(2);
    expect(p.bboxMin[0]).toBeCloseTo(-2, 5);
    expect(p.bboxMax[1]).toBeCloseTo(1, 5);
    expect(r.issues).toEqual([]);
  });

  it('shell hollows a box into an open-top watertight cup (§3.8)', async () => {
    const r = await run(`C = box(1) | shell(0.1)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const C = partByName(r, 'C');
    expect(C.watertight).toBe(true);
    // outer 1 − inner 0.8×0.8 footprint rising from z=0.1 (top left open)
    expect(C.volume).toBeCloseTo(1 - 0.8 * 0.8 * 0.9, 3);
    expect(C.genus).toBe(0);
    expect(C.components).toBe(1);
    expect(r.issues).toEqual([]);
  });

  it('solidify offset=+1 grows the wall; hollow defaults inward (§1.9)', async () => {
    const g = await run(`G = box(1) | solidify(0.05, offset=1)`);
    const h = await run(`H = box(1) | hollow(0.1)`);
    expect(partByName(g, 'G').volume).toBeGreaterThan(1);
    expect(partByName(h, 'H').volume).toBeLessThan(1);
    expect(partByName(h, 'H').watertight).toBe(true);
  });

  it('loft skins (z, profile) sections into a closed solid (§1.15)', async () => {
    const r = await run(`
r1 = [(0.3 * cos(a * 6.28318 / 24), 0.3 * sin(a * 6.28318 / 24)) for a in range(24)]
r2 = [(0.6 * cos(a * 6.28318 / 24), 0.6 * sin(a * 6.28318 / 24)) for a in range(24)]
r3 = [(0.2 * cos(a * 6.28318 / 24), 0.2 * sin(a * 6.28318 / 24)) for a in range(24)]
L = loft([(-0.6, r1), (0, r2), (0.6, r3)])`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const L = partByName(r, 'L');
    expect(L.watertight).toBe(true);
    expect(L.volume).toBeGreaterThan(0);
    expect(L.bboxMin[2]).toBeCloseTo(-0.6, 5);
    expect(L.bboxMax[2]).toBeCloseTo(0.6, 5);
    expect(L.bboxMax[0]).toBeCloseTo(0.6, 2); // widest ring at z=0
  });

  it('sheet thickens a point grid into a closed surface (§1.15)', async () => {
    const r = await run(`
S = sheet([[(0.2 * x, 0.2 * y, 0.05 * sin(x + y)) for x in range(4)] for y in range(4)], t=0.04)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const S = partByName(r, 'S');
    expect(S.watertight).toBe(true);
    expect(S.volume).toBeGreaterThan(0);
    expect(S.volume).toBeLessThan(1);
  });

  it('tube follows a spline path with a tapered radius (§1.16)', async () => {
    const r = await run(`
path = spline([(0, 0, 0), (0.5, 0, 0.4), (1.2, 0.3, 0.9), (1.8, 0, 1.4)], 6)
T = tube(path, [0.22, 0.08], segs=20)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const T = partByName(r, 'T');
    expect(T.watertight).toBe(true);
    const L = 2.4; // path length upper bound sanity
    expect(T.volume).toBeGreaterThan(Math.PI * 0.08 * 0.08 * L * 0.8);
    expect(T.volume).toBeLessThan(Math.PI * 0.22 * 0.22 * L);
    // the end ring straddles the path end (1.8, 0, 1.4) in its own plane
    expect(T.bboxMax[2]).toBeGreaterThan(1.35);
    expect(T.bboxMax[2]).toBeLessThan(1.5);
  });

  it('sweep closes open paths with caps and mitred interior rings (§1.16)', async () => {
    const r = await run(`
sq = [(-0.1, -0.1), (0.1, -0.1), (0.1, 0.1), (-0.1, 0.1)]
W = sweep([(0, 0, 0), (1, 0, 0), (1, 1, 0)], sq, twist=45)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const W = partByName(r, 'W');
    expect(W.watertight).toBe(true);
    expect(W.volume).toBeGreaterThan(0);
    // exact 90° mitre: the outer corner reaches 1 + halfwidth·√2
    expect(W.bboxMax[0]).toBeCloseTo(1 + 0.1 * Math.SQRT2, 3);
  });

  it('spline/bezier/resample emit the expected sample counts (§1.16)', async () => {
    const r = await run(`
sp = spline([(0, 0, 0), (1, 0, 0), (1, 1, 0), (2, 1, 1)], 6)
bz = bezier([(0, 0, 0), (1, 1, 0), (2, 0, 1)], 12)
rs = resample([(0, 0, 0), (1, 0, 0), (1, 1, 0)], 10)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const sp = r.vars.sp as number[][];
    const bz = r.vars.bz as number[][];
    const rs = r.vars.rs as number[][];
    expect(sp.length).toBe(17); // 3 spans × 6 samples, joints shared + end
    expect(sp[0]).toEqual([0, 0, 0]);
    expect(sp[sp.length - 1]).toEqual([2, 1, 1]);
    expect(bz.length).toBe(13); // segs=12 + 1
    expect(bz[0]).toEqual([0, 0, 0]);
    expect(bz[bz.length - 1]).toEqual([2, 0, 1]);
    expect(rs.length).toBe(11); // segs=10 + 1
    expect(rs[0]).toEqual([0, 0, 0]);
    expect(rs[rs.length - 1]).toEqual([1, 1, 0]);
  });

  it('subsurf splits faces and keeps the solid watertight (§3.9)', async () => {
    const r = await run(`B = box(1) | subsurf(1)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const B = partByName(r, 'B');
    expect(B.watertight).toBe(true);
    expect(B.faces).toBeGreaterThan(12);
    expect(B.volume).toBeLessThan(1); // Catmull-Clark shrinks the cube
    expect(B.volume).toBeGreaterThan(0.4);
    expect(B.genus).toBe(0);
  });

  it('deform lattice trilinear-maps a box through 8 corners (§1.17)', async () => {
    const r = await run(`
B = box(1) | deform("lattice", corners=[(-0.5, -0.5, 0), (0.5, -0.5, 0), (-0.5, 0.5, 0), (0.5, 0.5, 0), (-0.25, -0.25, 1), (0.25, -0.25, 1), (-0.25, 0.25, 1), (0.25, 0.25, 1)])`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const B = partByName(r, 'B');
    expect(B.watertight).toBe(true);
    expect(B.volume).toBeLessThan(1); // pyramid-ish taper
    expect(B.volume).toBeGreaterThan(0.3);
    expect(B.bboxMax[2]).toBeCloseTo(1, 5);
    expect(B.bboxMin[0]).toBeCloseTo(-0.5, 5); // base keeps full width
  });

  it('section/clearance/print feed the logs channel (§1.9)', async () => {
    const r = await run(`
A = box(2, 2, 2)
B = box(1, 1, 1, at=(3, 0, 0))
section(A, 0.5)
clearance(A, B)
print("hello from the plate")`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    expect(r.logs).toContain('section z=0.5: area=4 loops=1');
    expect(r.logs).toContain('clearance: 1.5');
    expect(r.logs).toContain('hello from the plate');
  });
});

describe('G6 pre-flight inspector (spec 2.3)', () => {
  it('fixture 50: cup + handle within 0.5 mm warns exactly once (near_miss)', async () => {
    const r = await run(`
units("mm")
cup = cyl(40, 90, segs=48) | shell(3)
handle = torus(25, 5, segs=24, rings=12, rot=(90, 0, 0), at=(70.5, 0, 0))`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    expect(r.parts.map((p) => p.name).sort()).toEqual(['cup', 'handle']);
    const near = r.issues.filter((i) => i.kind === 'near_miss');
    expect(near.length).toBe(1);
    expect(near[0].message).toContain('cup');
    expect(near[0].message).toContain('handle');
    expect(near[0].message).toContain('come within');
    expect(near[0].line).toBeGreaterThan(0);
    // bob's "check: warns 1" — no other pre-flight noise
    expect(r.warnings.length).toBe(1);
    expect(r.issues.length).toBe(1);
    expect(partByName(r, 'cup').watertight).toBe(true);
    expect(partByName(r, 'handle').watertight).toBe(true);
  });

  it('missed_cut: a tool that never touches the base is skipped (§1.10)', async () => {
    const r = await run(`
A = box(1) | cut(box(0.5), at=(9, 0, 0))`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const A = partByName(r, 'A');
    expect(A.volume).toBeCloseTo(1, 6); // untouched
    const mc = r.issues.filter((i) => i.kind === 'missed_cut');
    expect(mc.length).toBe(1);
    expect(mc[0].message).toContain('does not touch');
    expect(mc[0].line).toBeGreaterThan(0);
  });

  it('material_loss warns when a union overwrites a material (§1.10)', async () => {
    const r = await run(`
A = box(1) | mat("steel")
B = box(1, 0.5, 1, at=(0.5, 0, 0)) | mat("plastic")
U = A | add(B)`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    const ml = r.issues.filter((i) => i.kind === 'material_loss');
    expect(ml.length).toBe(1);
    expect(ml[0].message).toContain('steel');
    expect(partByName(r, 'U').watertight).toBe(true);
  });

  it('per-part report carries faces/components/genus/boundary (§2.3)', async () => {
    const r = await run(`
B = box(1)
T = torus(0.6, 0.2, segs=32, rings=16)`);
    expect(r.ok).toBe(true);
    const B = partByName(r, 'B');
    expect(B.faces).toBe(12);
    expect(B.components).toBe(1);
    expect(B.genus).toBe(0);
    expect(B.boundaryEdges).toBe(0);
    expect(B.nonManifoldEdges).toBe(0);
    expect(B.openAt).toBeNull();
    const T = partByName(r, 'T');
    expect(T.genus).toBe(1); // torus topology via (2·shells − χ)/2
    expect(T.watertight).toBe(true);
  });

  it('open meshes report open_at with the boundary position', () => {
    // two triangles sharing an edge — four boundary edges
    const open: SolidMesh = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    };
    const st = partStats(open);
    expect(st.watertight).toBe(false);
    expect(st.boundaryEdges).toBe(4);
    expect(st.openAt).not.toBeNull();
    const closed = isClosedU64({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2]),
    });
    expect(closed.closed).toBe(false);
    expect(closed.boundary).toBe(3);
  });

  it('pre-flight stats compute in < 2 ms on a mid-size part (G6 budget)', async () => {
    const r = await run(`
plate = box(4.0, 2.0, 0.4)
  | bevel(vertical, 0.3, segs=6)
  | cut(join(cyl(0.5, 0.6, segs=64), cyl(0.25, 0.6, segs=48, at=(1.4,0.5,0)), cyl(0.25, 0.6, segs=48, at=(-1.4,0.5,0)), cyl(0.25, 0.6, segs=48, at=(1.4,-0.5,0)), cyl(0.25, 0.6, segs=48, at=(-1.4,-0.5,0))))`);
    const mesh = partByName(r, 'plate').mesh;
    expect(mesh.indices.length / 3).toBeGreaterThan(500);
    // warm + min-of-10 (same estimator as G5)
    partStats(mesh);
    let best = Infinity;
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      partStats(mesh);
      const dt = performance.now() - t0;
      if (dt < best) best = dt;
    }
    // CI runners are shared/slower per-core; the guard targets pathological
    // blowups, so CI gets 2x the desktop budget (local budget unchanged).
    expect(best, `partStats ${best.toFixed(3)} ms`).toBeLessThan(process.env.CI ? 4 : 2);
    // near-miss sweep over the pair is also pre-render work
    const parts = r.parts.map((p) => ({ name: p.name, mesh: p.mesh }));
    nearMissCheck(parts); // warm
    let bestNm = Infinity;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      nearMissCheck(parts);
      const dt = performance.now() - t0;
      if (dt < bestNm) bestNm = dt;
    }
    expect(bestNm, `nearMiss ${bestNm.toFixed(3)} ms`).toBeLessThan(process.env.CI ? 4 : 2);
  });
});
