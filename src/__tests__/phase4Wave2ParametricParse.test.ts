import { describe, expect, it } from 'vitest';
import { parseParametricScript } from '../parametric/parse';

/**
 * v0.14.1 Wave 2 (spec 2.1): ParametricScript3D pipe-DSL parser.
 * Fixtures are verbatim Bob scripts from bob-pack-1 (examples + bench cases)
 * — the same family of assemblies the G5 gate compiles.
 */

const PLATE = `plate = box(4.0, 2.0, 0.4)
  | bevel(vertical, 0.3, segs=6)
  | cut(cyl(0.5, 0.6, segs=64))
  | cut(cyl(0.25, 0.6, segs=48), at=[(1.4,0.5,0),(-1.4,0.5,0),(1.4,-0.5,0),(-1.4,-0.5,0)])
  | mat("steel", metallic=1, roughness=0.3)
light("area", at=(-3,-4,5), look=(0,0,0), power=900, size=3)
camera((4.2,-5.0,3.4), (0,0,0), fov=34)
render(size=(1280,720), spp=64)`;

const GEAR_TRAIN = `# Gear train: three meshing spur gears with true involute teeth, written as a reusable def.
_pa = radians(20)
_n = 6
def inv(t) = tan(t) - t
def flank(rb, ra, i, side, c) = [(rb * sqrt(1 + u * u) * cos(c + side * (u - atan(u))), rb * sqrt(1 + u * u) * sin(c + side * (u - atan(u)))) for u in [sqrt((ra / rb) ** 2 - 1) * j / _n for j in (range(_n + 1) if side > 0 else range(_n, -1, -1))]]
def tooth(z, m, k) = flank(m * z / 2 * cos(_pa), m * z / 2 + m, k, 1, 2 * pi * k / z - pi / (2 * z) - inv(_pa)) + flank(m * z / 2 * cos(_pa), m * z / 2 + m, k, -1, 2 * pi * k / z + pi / (2 * z) + inv(_pa)) + [((m * z / 2 - 1.25 * m) * cos(2 * pi * (k + 0.5) / z), (m * z / 2 - 1.25 * m) * sin(2 * pi * (k + 0.5) / z))]
def gear_pts(z, m) = [p for k in range(z) for p in tooth(z, m, k)]
def gear(z, m, h, bore) = extrude2d(gear_pts(z, m), 0, h) | cut(cyl(bore, 3 * h, segs=48, z0=-h)) | smooth(30)
_m = 0.004
big = gear(40, _m, 0.012, 0.008)
  | cut(cyl(0.022, 0.1, segs=48, z0=-0.05, at=[(0.045 * cos(radians(a)), 0.045 * sin(radians(a)), 0) for a in range(0, 360, 60)]))
  | mat("brass")
mid = gear(20, _m, 0.012, 0.006) | rot(0, 0, 9) | move(_m * 30, 0, 0) | mat("steel")
small = gear(12, _m, 0.012, 0.004) | move(_m * 30, _m * 16, 0) | mat("copper")`;

const THREEJS_SCENE = `smooth(35)
plinth = box(2.4, 2.4, 0.2, z0=0) | bevel(top_rim, 0.04, segs=2) | mat("marble", scale=2)
vase = revolve([(0.0, 0.2), (0.22, 0.2), (0.3, 0.45), (0.2, 0.85), (0.12, 1.0), (0.15, 1.1), (0.0, 1.1)], segs=64) | move(-0.5, 0.3, 0) | mat("ceramic", color=(0.424, 0.584, 0.767))
orb = sphere(0.25, segs=48, rings=24, at=(0.5, -0.4, 0.57)) | mat("glass")
ring = torus(0.3, 0.04) | rot(90, 0, 0) | move(0.55, 0.45, 0.54) | mat("gold", roughness=0.15)
cushion = box(0.6, 0.6, 0.12, z0=0.2) | bevel(all, 0.05, segs=2) | move(0.5, -0.4, 0) | mat("fabric", color=(0.798, 0.381, 0.424))
glow = sphere(0.08, segs=24, rings=12, at=(-0.9, -0.8, 0.28)) | mat("neon", color=(0.584, 0.906, 1), emission=8)`;

const STUDIO_PRODUCT = `smooth(35)
_body = cyl(0.9, 0.7, segs=96, z0=0) | cut(radial(box(0.3, 0.14, 0.5, at=(0.92, 0, 0), z0=0.3), 18))
knob = _body | bevel(top_rim, 0.04, segs=2) | mat("aluminum", color=(0.936, 0.941, 0.955), roughness=0.28)
grip = torus(0.86, 0.07) | move(0, 0, 0.16) | mat("rubber")
cap = cyl(0.62, 0.12, segs=96, z0=0.7) | bevel(top_rim, 0.05, segs=3) | mat("chrome")
dot = sphere(0.06, at=(0.42, 0, 0.83)) | mat(color=(1, 0.626, 0.248), emissive=(1, 0.626, 0.248), emission=6)
shaft = cyl(0.12, 0.25, segs=32, z0=-0.25) | mat("steel")`;

const SHADER_SHOWCASE = `smooth(40)
_s = sphere(0.42, segs=64, rings=32)
checker  = _s | move(-1.1,  1.1, 0.42) | mat(color=(0.955, 0.955, 0.945), color2=(0.349, 0.381, 0.584), shader="checker", scale=5, roughness=0.4)
noise    = _s | move( 0.0,  1.1, 0.42) | mat(color=(0.931, 0.767, 0.485), color2=(0.537, 0.349, 0.248), shader="noise", scale=6, bump=0.5, roughness=0.6)
marble   = _s | move( 1.1,  1.1, 0.42) | mat("marble", scale=2.5)
wood     = _s | move(-1.1,  0.0, 0.42) | mat("walnut")
gradient = _s | move( 0.0,  0.0, 0.42) | mat(color=(0.349, 0.584, 0.955), color2=(1, 0.701, 0.349), shader="gradient", scale=2.2, roughness=0.3)
brick    = _s | move( 1.1,  0.0, 0.42) | mat(color=(0.931, 0.916, 0.896), color2=(0.798, 0.485, 0.381), shader="brick", scale=9, bump=0.6, roughness=0.8)
voronoi  = _s | move(-1.1, -1.1, 0.42) | mat(color=(0.248, 0.584, 0.537), color2=(0.798, 0.978, 0.906), shader="voronoi", scale=7, bump=0.4, roughness=0.35)
wave     = _s | move( 0.0, -1.1, 0.42) | mat(color=(0.978, 0.931, 0.584), color2=(0.798, 0.349, 0.626), shader="wave", scale=9, roughness=0.4)
stripes  = _s | move( 1.1, -1.1, 0.42) | mat(color=(0.978, 0.978, 0.978), color2=(0.906, 0.248, 0.248), shader="stripes", scale=10, roughness=0.3, clearcoat=0.5)`;

const ANIMATION = `smooth(30)
render(frames=48, fps=24)
swing = 35 * cos(radians(180 * t))
stand = box(0.12, 0.12, 2.2, at=(-0.9, 0, 0), z0=0) + box(0.12, 0.12, 2.2, at=(0.9, 0, 0), z0=0) + box(1.92, 0.12, 0.12, at=(0, 0, 2.2)) | mat("steel")
pendulum = sphere(0.22, segs=48, rings=24, at=(0, 0, 0.6)) + cyl(0.015, 1.6, segs=12, at=(0, 0, 0.6), z0=0) | rot(swing, 0, 0, origin=(0, 0, 2.2)) | mat("gold", roughness=0.25)
base = box(2.4, 0.9, 0.08, z0=-0.08) | mat("plastic", color=(0.381, 0.396, 0.424))
a = 360 * frame / frames
camera((5 * sin(radians(a)), -5 * cos(radians(a)), lerp(1.6, 2.4, ease(t / 2))), (0, 0, 1.0), fov=38)`;

const GEAR_CASE = `G = gear(20)
B = gear(40, module=2, h=8, bore=5)
T = gear(4, m=2.0, h=5.0, pa=45)
L = gear(200, module=0.1, h=0.5)
K = gear(teeth=24, m=2.0, height=10.0, pa=20, bore=6.0)
P = gear(12, module=0.5, h=0.5, pressure_angle=30, z0=0)
_a = gear(20, bore=2)
_b = gear(10, rot=(0, 0, 18)) | move(15, 0, 0)
U = _a | add(_b)
D = _a | cut(cyl(1, 2, segs=24, at=(7, 0, 0)))`;

const THREAD_CASE = `T = thread(0.32, 0.42, 0.16, 6)
D = thread(1)
K = thread(r_min=2.4, r_out=3.0, p=1.0, n=10, segments=48)
A = helix(r=1, r1=1.5, pitch=0.4, turns=2.5, segs=5)
F = thread(0.5, 0.6, 0.2, 0.3, segs=200)
R = thread(1, 1.2, 0.3, 3, z0=-1, rot=(90, 0, 30))
_h = cyl(0.7, 0.4, segs=6, z0=0)
B = _h | add(thread(0.32, 0.42, 0.16, 6) | align_z0(0.38))
C = thread(2.4, 3.0, 1.0, 4) | cut(box(2, 2, 2, at=(3, 0, 2)))`;

const INST_CASE = `_box = box(1, 2, 3, at=(1, 0, 0))
inst(_box, at=[(4 * i, i, -i) for i in range(4)], rot=[(20 * i, 30, 40) for i in range(4)], scale=[(1, 2, 3), (1, 1, 1), (2, 2, 2), (0.5, 1, 2)], name="b")
_peg = cyl(0.5, 2, segs=12) | cut(cyl(0.2, 3, segs=8))
inst(_peg, at=[(0, 0, 1.5), (2, 0, 1.5)], rot=(0, 90, 0), scale=2)
A = _peg
B = box(1, 1, 1, at=(0.4, 0, 0.5))
U = A | add(B)
I = A | intersect(B)
D = A | cut(B)`;

const GROUP_NESTED = `door = box(1, 0.1, 2, z0=0) | move(3, 0, 0)
frame = box(1.4, 0.2, 0.2, z0=2) | move(3, 0, 0)
lamp = sphere(0.1, at=(0, 0, 3))
group("house/door", ["door"], pivot=(2.5, 0, 0))
group("house", ["frame"], pivot=(3, 0, 0))
light("point", at=(-2, -2, 3), power=50)
camera((6, -6, 4), (3, 0, 1))`;

const NEAR_MISS = `units("mm")
cup = cyl(40, 90, segs=48) | shell(3)
handle = torus(25, 5, segs=24, rings=12, rot=(90, 0, 0), at=(70.5, 0, 0))`;

const DEFORM_CASE = `C = box(0.4, 0.4, 2.0, z0=0) | deform("curve", path=[(0, 0, 0), (0, 0, 1), (0.6, 0, 2)], axis=z, subdivs=12)`;

const ALL_FIXTURES: Array<[string, string]> = [
  ['plate', PLATE],
  ['gear_train', GEAR_TRAIN],
  ['threejs_scene', THREEJS_SCENE],
  ['studio_product', STUDIO_PRODUCT],
  ['shader_showcase', SHADER_SHOWCASE],
  ['animation', ANIMATION],
  ['gear_case', GEAR_CASE],
  ['thread_case', THREAD_CASE],
  ['inst_case', INST_CASE],
  ['group_nested', GROUP_NESTED],
  ['near_miss', NEAR_MISS],
  ['deform_case', DEFORM_CASE],
];

describe('ParametricScript3D pipe-DSL parser (spec 2.1)', () => {
  it('parses all 12 Bob fixture scripts with zero errors', () => {
    for (const [name, src] of ALL_FIXTURES) {
      const res = parseParametricScript(src);
      if (!res.ok) {
        throw new Error(`${name}: ${JSON.stringify(res.errors)}`);
      }
      expect(res.ok, name).toBe(true);
      expect(res.stmts.length, name).toBeGreaterThan(0);
    }
  });

  it('folds multi-line | pipelines into a single assignment', () => {
    const res = parseParametricScript(GEAR_TRAIN);
    const big = res.stmts.find((s) => s.kind === 'assign' && s.name === 'big');
    expect(big).toBeDefined();
    if (big?.kind !== 'assign') throw new Error('unreachable');
    // outermost stage is the LAST pipe: mat("brass")( ... gear(40, ...) )
    expect(big.value.kind).toBe('call');
    if (big.value.kind !== 'call') throw new Error('unreachable');
    expect(big.value.callee).toBe('mat');
    // first (piped) arg is the previous stage
    expect(big.value.args[0].name).toBeNull();
    expect(big.value.args[0].value.kind).toBe('call');
  });

  it('keeps defs, privates and comprehension flattening (gear_pts has 2 fors)', () => {
    const res = parseParametricScript(GEAR_TRAIN);
    const defs = res.stmts.filter((s) => s.kind === 'def').map((s) => (s.kind === 'def' ? s.name : ''));
    expect(defs).toEqual(expect.arrayContaining(['inv', 'flank', 'tooth', 'gear_pts', 'gear']));
    const privates = res.stmts.filter((s) => s.kind === 'assign' && s.private).map((s) => (s.kind === 'assign' ? s.name : ''));
    expect(privates).toEqual(expect.arrayContaining(['pa', 'n', 'm']));
    const gearPts = res.stmts.find((s) => s.kind === 'def' && s.name === 'gear_pts');
    if (gearPts?.kind !== 'def') throw new Error('missing gear_pts');
    expect(gearPts.body.kind).toBe('comprehension');
    if (gearPts.body.kind !== 'comprehension') throw new Error('unreachable');
    expect(gearPts.body.bindings.map((b) => b.varName)).toEqual(['k', 'p']);
  });

  it('handles units(), inst side-effects, group pivots and kwarg aliases', () => {
    const units = parseParametricScript(NEAR_MISS);
    expect(units.ok).toBe(true);
    const cup = units.stmts.find((s) => s.kind === 'assign' && s.name === 'cup');
    expect(cup).toBeDefined();

    const inst = parseParametricScript(INST_CASE);
    const instCalls = inst.stmts.filter((s) => s.kind === 'expr' && s.value.kind === 'call' && s.value.callee === 'inst');
    expect(instCalls).toHaveLength(2);

    const grp = parseParametricScript(GROUP_NESTED);
    const groupCalls = grp.stmts.filter((s) => s.kind === 'expr' && s.value.kind === 'call' && s.value.callee === 'group');
    expect(groupCalls).toHaveLength(2);

    const gear = parseParametricScript(GEAR_CASE);
    expect(gear.ok).toBe(true);
    const k = gear.stmts.find((s) => s.kind === 'assign' && s.name === 'K');
    if (k?.kind !== 'assign' || k.value.kind !== 'call') throw new Error('missing K');
    const kwNames = k.value.args.filter((a) => a.name !== null).map((a) => a.name);
    expect(kwNames).toEqual(expect.arrayContaining(['teeth', 'm', 'height', 'pa', 'bore']));
  });

  it('reports errors with line and column', () => {
    const bad = parseParametricScript('ok = box(1)\nbroken = box(1,\nnope = = 1');
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    for (const e of bad.errors) {
      expect(e.line).toBeGreaterThanOrEqual(1);
      expect(e.col).toBeGreaterThanOrEqual(1);
      expect(e.message.length).toBeGreaterThan(0);
    }
    // the good statement before the error still parses
    expect(bad.stmts.some((s) => s.kind === 'assign' && s.name === 'ok')).toBe(true);
    // empty script fails fast
    const empty = parseParametricScript('   \n  ');
    expect(empty.ok).toBe(false);
    expect(empty.errors[0].message).toContain('empty');
  });

  it('parses the whole fixture corpus fast (sub-ms per script)', () => {
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) {
      for (const [, src] of ALL_FIXTURES) parseParametricScript(src);
    }
    const perPass = (performance.now() - t0) / 10;
    expect(perPass).toBeLessThan(15); // G5 gives the whole compile 15 ms; parse is a slice
  });
});
