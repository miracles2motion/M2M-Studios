import { describe, expect, it } from 'vitest';
import { parseParametricScript } from '../parametric/parse';
import { evalScript, type EvalResult } from '../parametric/eval';

/**
 * Wave 2 generator phase: gear (§1.13), thread/helix (§1.14) and deform
 * (§1.17) — the bench fixtures 102_gear, 107_thread and 100_deform_curve
 * from bob-pack-1, plus their validation rules.
 */

async function run(src: string): Promise<EvalResult> {
  const parsed = parseParametricScript(src);
  expect(parsed.errors, `parse errors in:\n${src}`).toEqual([]);
  return evalScript(parsed.stmts);
}

function partByName(r: EvalResult, name: string) {
  const p = r.parts.find((x) => x.name === name);
  expect(p, `part '${name}' missing (got ${r.parts.map((x) => x.name).join(', ')})`).toBeDefined();
  return p!;
}

function expectAllWatertight(r: EvalResult, names: string[]): void {
  expect(r.ok, r.errors[0]?.message).toBe(true);
  for (const n of names) {
    expect(partByName(r, n).watertight, `${n} watertight`).toBe(true);
  }
}

describe('Wave 2 generators — gear (§1.13)', () => {
  it('102_gear: watertight involute gears with Sculta kwarg aliases', async () => {
    const r = await run(`
G = gear(20)
NB = gear(40, module=2, h=8)
B = gear(40, module=2, h=8, bore=5)
T = gear(4, m=2.0, h=5.0, pa=45)
L = gear(200, module=0.1, h=0.5)
K = gear(teeth=24, m=2.0, height=10.0, pa=20, bore=6.0)
P = gear(12, module=0.5, h=0.5, pressure_angle=30, z0=0)
_a = gear(20, bore=2)
A = gear(20, bore=2)
_b = gear(10, rot=(0, 0, 18)) | move(15, 0, 0)
U = _a | add(_b)
D = _a | cut(cyl(1, 2, segs=24, at=(7, 0, 0)))
`);
    expectAllWatertight(r, ['G', 'NB', 'B', 'T', 'L', 'K', 'P', 'U', 'D']);

    // gear(20, m=1): addendum tip at ra = 11 (tip truncation pulls the
    // involute tip in slightly for small tooth counts) — sanity band.
    const g = partByName(r, 'G');
    expect(g.bboxMax[0]).toBeGreaterThan(9.3);
    expect(g.bboxMax[0]).toBeLessThan(11.1);
    // extruded -h/2..h/2 (centred on z=0)
    expect(g.bboxMin[2]).toBeCloseTo(-0.5, 5);
    expect(g.bboxMax[2]).toBeCloseTo(0.5, 5);
    // z0= placement lifts bbox min to the plate (applied after rot)
    expect(partByName(r, 'P').bboxMin[2]).toBeCloseTo(0, 5);
    // a bore removes material
    expect(partByName(r, 'B').volume).toBeLessThan(partByName(r, 'NB').volume);
    // meshing pair: centre distance m(z1+z2)/2 = 15, second gear turned
    // 180/z2 = 18 degrees (fixture does this by hand) — union adds _b
    expect(partByName(r, 'U').volume).toBeGreaterThan(partByName(r, 'A').volume);
  });

  it('102_gear: validation errors', async () => {
    const bad = [
      ['G = gear(3)', /teeth/],
      ['G = gear(4.5)', /teeth/],
      ['G = gear(20, module=0)', /module/],
      ['G = gear(20, pa=50)', /pressure_angle/],
      ['G = gear(20, bore=999)', /bore/],
    ] as const;
    for (const [src, re] of bad) {
      const r = await run(src);
      expect(r.ok, src).toBe(false);
      expect(r.errors[0].message, src).toMatch(re);
    }
  });
});

describe('Wave 2 generators — thread/helix (§1.14)', () => {
  it('107_thread: watertight threads, clamps, aliases, placement', async () => {
    const r = await run(`
T = thread(0.32, 0.42, 0.16, 6)
D = thread(1)
K = thread(r_min=2.4, r_out=3.0, p=1.0, n=10, segments=48)
A = helix(r=1, r1=1.5, pitch=0.4, turns=2.5, segs=5)
F = thread(0.5, 0.6, 0.2, 0.3, segs=200)
R = thread(1, 1.2, 0.3, 3, z0=-1, rot=(90, 0, 30))
_h = cyl(0.7, 0.4, segs=6, z0=0)
B = _h | add(thread(0.32, 0.42, 0.16, 6) | align_z0(0.38))
C = thread(2.4, 3.0, 1.0, 4) | cut(box(2, 2, 2, at=(3, 0, 2)))
`);
    expectAllWatertight(r, ['T', 'D', 'K', 'A', 'F', 'R', 'B', 'C']);

    // thread starts at z=0, not centred: height = pitch * turns
    const d = partByName(r, 'D'); // defaults: pitch 0.3, turns 4
    expect(d.bboxMin[2]).toBeCloseTo(0, 5);
    expect(d.bboxMax[2]).toBeCloseTo(1.2, 5);
    const f = partByName(r, 'F'); // segs 200 clamps to 96; h = 0.2 * 0.3
    expect(f.bboxMax[2]).toBeCloseTo(0.06, 6);
    // placement order rot -> z0 -> at: after rot the part is lifted to z0
    expect(partByName(r, 'R').bboxMin[2]).toBeCloseTo(-1, 5);
  });

  it('107_thread: validation errors', async () => {
    const bad = [
      ['T = thread(0.5, 0.4, 0.2, 4)', /r_major/],
      ['T = thread(1, 1.2, 0.3, 0.1)', /turns/],
      ['T = thread(1, 1.2, 0, 4)', /pitch/],
      ['T = thread(0, 1.2, 0.3, 4)', /r_minor/],
    ] as const;
    for (const [src, re] of bad) {
      const r = await run(src);
      expect(r.ok, src).toBe(false);
      expect(r.errors[0].message, src).toMatch(re);
    }
  });
});

describe('Wave 2 generators — deform (§1.17)', () => {
  it('100_deform_curve: box bent along a 3D polyline stays a closed solid', async () => {
    const r = await run(`
C = box(0.4, 0.4, 2.0, z0=0) | deform("curve", path=[(0, 0, 0), (0, 0, 1), (0.6, 0, 2)], axis=z, subdivs=12)
`);
    expect(r.ok, r.errors[0]?.message).toBe(true);
    const c = partByName(r, 'C');
    expect(c.watertight).toBe(true);
    // §1.17 maps the axis extent onto the total arc length: this path is
    // 1 + sqrt(1.36) ~= 2.17 long vs the 2.0 bar, so volume scales with the
    // stretch (by design) — sanity band around it.
    const v0 = 0.4 * 0.4 * 2.0;
    expect(Math.abs(c.volume / v0 - 1)).toBeLessThan(0.1);
    // follows the path: rises to z ~ 2 and leans out to +x
    expect(c.bboxMax[2]).toBeGreaterThan(1.5);
    expect(c.bboxMax[0]).toBeGreaterThan(0.3);
  });

  it('deform bend/twist/taper keep the solid closed and move geometry', async () => {
    const r = await run(`
B = box(0.4, 0.4, 2.0, z0=0) | deform("bend", angle=90)
W = box(0.4, 0.4, 2.0, z0=0) | deform("twist", angle=180)
T = box(0.4, 0.4, 2.0, z0=0) | deform("taper", factor=0.5)
`);
    expectAllWatertight(r, ['B', 'W', 'T']);
    // 90-degree bend: the bar curls into the +x quadrant — shorter in z,
    // much longer in x
    const b = partByName(r, 'B');
    expect(b.bboxMax[2]).toBeLessThan(1.6);
    // 90 degrees: the far side reaches x = rad = span/g = 2/(pi/2) = 1.273
    expect(b.bboxMax[0]).toBeGreaterThan(1.2);
    // twist: corners sweep outward
    expect(partByName(r, 'W').bboxMax[0]).toBeGreaterThan(0.21);
    // taper k=0.5: the top ring scales to 1.5x
    expect(partByName(r, 'T').bboxMax[0]).toBeGreaterThan(0.25);
  });

  it('deform rejects unknown modes and missing paths', async () => {
    const r1 = await run('B = box(1) | deform("nope")');
    expect(r1.ok).toBe(false);
    expect(r1.errors[0].message).toMatch(/unknown mode/);
    const r2 = await run('B = box(1) | deform("curve", path=[(0, 0, 0)])');
    expect(r2.ok).toBe(false);
    expect(r2.errors[0].message).toMatch(/path/);
  });
});
