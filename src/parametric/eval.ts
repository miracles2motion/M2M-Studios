/**
 * v0.14.1 (Wave 2 / spec 2.1): ParametricScript3D evaluator.
 *
 * Executes a parsed script against the bob-pack-2 contracts:
 *  - §1.7 argument binding (positional/keyword, count clamps, copies 1..=256,
 *    shared placement kwargs applied in order rot -> z0 -> at);
 *  - §1.8 primitive table (centred solids, orient_axis, default rings);
 *  - §1.9 pipeline operators (part ops take the piped part as arg 0);
 *  - §1.10 booleans over the exact WASM kernel.
 *
 * Units: explicit suffixes are folded at parse time (absolute). Bare numbers
 * are scaled by the active default length unit ONLY in length-typed argument
 * positions (`units("mm"); cyl(40, 90)` -> 40 mm); variables carry absolute
 * values, counts/angles/colors are never scaled.
 *
 * The script runs fully synchronously after one `await initManifold()` so a
 * whole assembly compiles inside G5's <15 ms budget.
 */

import type { CallArg, Expr, ParamDef, Pos, Stmt } from './ast';
import {
  applyMat4,
  bboxOf,
  mergeMeshes,
  multiplyMat4,
  orient,
  rotationMat4,
  scaleMat4,
  signedVolume,
  translationMat4,
  type Mat4,
  type SolidMesh,
} from './mesh';
import * as P from './primitives';
import { deformMesh, gearOutline, makeThread } from './generators';
import {
  bevelMesh,
  installBooleans,
  latticeMap,
  loftSections,
  nearMissCheck,
  offsetMesh,
  partStats,
  resamplePts,
  bezierPts,
  sheetGrid,
  shellMesh,
  sliceArea,
  splinePts,
  subsurfMesh,
  sweepMesh,
  tubeMesh,
} from './ops';
import { minGap } from './ops';
import {
  booleanOpSync,
  extrude2dKernel,
  fromKernel,
  initManifold,
  kernelBoolean,
  kernelBounds,
  kernelTransform,
  kernelVolume,
  nativeBox,
  nativeCone,
  nativeCylinder,
  toKernel,
  type KernelHandle,
} from './manifoldOps';

// JS-mesh boolean backend for the part ops (exact wasm booleans).
installBooleans(
  (a, b) => booleanOpSync('cut', a, [b]),
  (a, rest) => booleanOpSync('add', a, rest)
);

// ------------------------------------------------------------------ values

export type Value = number | string | boolean | null | Value[] | PartValue | DefValue;

export interface MaterialState {
  name?: string;
  color?: number[];
  metallic?: number;
  roughness?: number;
  shader?: string;
  extra?: Record<string, Value>;
}

export interface PartValue {
  type: 'part';
  /** TS-built solid (primitives) — null while the part is kernel-backed. */
  mesh: SolidMesh | null;
  /** Kernel-backed solid (booleans/extrude) — lazy, materialized once (G5). */
  kernel: KernelHandle | null;
  material: MaterialState | null;
  /** smooth(angle=35) / flat() hint consumed by the mesh stage. */
  smoothDeg: number | null;
  /**
   * Wave 3B (W3-G3): when `array` / `radial` produced this part, the union
   * mesh above is kept for booleans + stats but the renderer draws the BASE
   * solid N times through these rigid transforms as ONE `InstancedMesh`.
   * Any later geometry edit (`keepPart`) drops the set.
   */
  instanceBase?: SolidMesh;
  /** Row-major 4x4 Z-up transforms, 16 floats per instance. */
  instanceMatrices?: Float32Array;
}

interface DefValue {
  type: 'def';
  params: ParamDef[];
  body: Expr;
  closure: Env;
}

export class EvalError extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly col: number
  ) {
    super(message);
  }
}

function fail(message: string, pos?: Pos): never {
  throw new EvalError(message, pos?.line ?? 0, pos?.col ?? 0);
}

function isPart(v: Value): v is PartValue {
  return typeof v === 'object' && v !== null && (v as PartValue).type === 'part';
}
function isDef(v: Value): v is DefValue {
  return typeof v === 'object' && v !== null && (v as DefValue).type === 'def';
}

// -------------------------------------------------------------------- env

class Env {
  private readonly vars = new Map<string, Value>();
  constructor(private readonly parent: Env | null = null) {}

  lookup(name: string): Value | undefined {
    let e: Env | null = this;
    while (e) {
      const v = e.vars.get(name);
      if (v !== undefined) return v;
      e = e.parent;
    }
    return undefined;
  }

  define(name: string, v: Value): void {
    this.vars.set(name, v);
  }

  snapshot(): Map<string, Value> {
    return new Map(this.vars);
  }
}

/** Bare-name symbols the DSL treats as string literals (bob §1.7 axis symbols,
 * §1.9 bevel selectors, align edges) plus math constants. */
const SYMBOLS: Record<string, string | number> = {
  x: 'x',
  y: 'y',
  z: 'z',
  min: 'min',
  center: 'center',
  max: 'max',
  vertical: 'vertical',
  horizontal: 'horizontal',
  top_rim: 'top_rim',
  top: 'top',
  bottom_rim: 'bottom_rim',
  bottom: 'bottom',
  outer_rim: 'outer_rim',
  rims: 'rims',
  rim: 'rim',
  sharp: 'sharp',
  all: 'all',
  convex: 'convex',
  concave: 'concave',
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
};

// ------------------------------------------------------------------ types

/** Argument kinds (bob-pack-2 §1.7): only 'len' applies the active default
 * length unit to bare literals, recursively through tuples/lists/arith. */
type Kind = 'num' | 'len' | 'str' | 'bool' | 'part' | 'any';

interface ParamSpec {
  name: string;
  /** Alternative keyword spellings (Sculta names: module|m, r_minor|r_min...). */
  alias?: string[];
  kind: Kind;
  /** Default evaluated against already-bound params (may reference them). */
  default?: (bound: Record<string, Value>) => Value;
  /** Whole-number clamp [lo, hi] for count_of params (Sculta behaviour). */
  clamp?: [number, number];
}

interface Builtin {
  params: ParamSpec[];
  /** Prebuilt name -> spec index (populated by def(); avoids per-call Map). */
  index?: Map<string, ParamSpec>;
  /** Accepts shared placement kwargs rot=/z0=/at= (§1.7). */
  placement?: boolean;
  /** Collects unknown keywords into run()'s `extra` (mat/shader/render...). */
  openKwargs?: boolean;
  /** Extra positional args after params land in bound.__rest. */
  variadic?: boolean;
  /** Rewrites positional args before binding (scale arity, inst name). */
  prebind?: (args: CallArg[]) => CallArg[];
  run: (bound: Record<string, Value>, extra: Record<string, Value>, ctx: Ctx) => Value;
}

interface Ctx {
  /** Active default length unit multiplier (metres per bare unit). */
  lenUnit: number;
  /** Default shade angle set by a standalone `smooth(35)` statement (§1.9). */
  defaultSmooth: number;
  scene: EvalScene;
  parts: Map<string, PartValue>;
  /** Every kernel handle this script created — released after materialization. */
  kernels: Set<KernelHandle>;
  /** Line of the statement currently executing (pre-flight attribution). */
  line: number;
  /** Statement line where each part binding was created. */
  partLines: Map<string, number>;
  warnings: string[];
  issues: PreFlightIssue[];
  logs: string[];
}

/** §2.3 structured pre-flight issue. */
export interface PreFlightIssue {
  kind: 'near_miss' | 'missed_cut' | 'open_at' | 'loose_piece' | 'material_loss';
  message: string;
  line: number;
}

export interface EvalScene {
  camera?: { pos: number[]; target: number[]; fov: number };
  world?: Record<string, Value>;
  render?: Record<string, Value>;
  lights: Array<Record<string, Value>>;
  groups: Array<{ path: string; parts: string[]; pivot: number[] | null }>;
}

export interface EvalPartReport {
  name: string;
  mesh: SolidMesh;
  material: MaterialState | null;
  smoothDeg: number | null;
  /** Wave 3B: rigid instance set from `array` / `radial` (see PartValue). */
  instanceBase?: SolidMesh;
  instanceMatrices?: Float32Array;
  watertight: boolean;
  volume: number;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  /** G6 pre-flight stats (§2.3). */
  faces: number;
  components: number;
  genus: number;
  boundaryEdges: number;
  nonManifoldEdges: number;
  openAt: [number, number, number] | null;
}

export interface EvalResult {
  ok: boolean;
  errors: Array<{ message: string; line: number; col: number }>;
  parts: EvalPartReport[];
  scene: EvalScene;
  warnings: string[];
  /** Top-level scalar/list bindings (parts and defs excluded) — knobs for tests/MCP. */
  vars: Record<string, Value>;
  /** Shade angle from a standalone `smooth(N)` statement (parts default35). */
  defaultSmooth: number;
  /** Structured pre-flight issues (G6): near_miss / missed_cut / open_at / … */
  issues: PreFlightIssue[];
  /** `print`/`log`/`section`/`clearance` output (§1.9). */
  logs: string[];
  ms: number;
}

// --------------------------------------------------------- coercion helpers

function num(v: Value, what: string, pos?: Pos): number {
  if (typeof v !== 'number' || Number.isNaN(v)) fail(`${what} must be a number`, pos);
  return v;
}

function str(v: Value, what: string, pos?: Pos): string {
  if (typeof v !== 'string') fail(`${what} must be a string`, pos);
  return v;
}

function vec3(v: Value, what: string, pos?: Pos): number[] {
  if (!Array.isArray(v) || v.length !== 3 || v.some((c) => typeof c !== 'number')) {
    fail(`${what} must be a 3-component vector`, pos);
  }
  return v as number[];
}

function part(v: Value, what: string, pos?: Pos): PartValue {
  if (!isPart(v)) fail(`${what} must be a solid part`, pos);
  return v;
}

function truthy(v: Value): boolean {
  if (v === null || v === false) return false;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

function deepEqual(a: Value, b: Value): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  return a === b;
}

// ------------------------------------------------------------- placement §1.7

function placeMesh(mesh: SolidMesh, bound: Record<string, Value>): SolidMesh {
  let m = mesh;
  const rot = bound.rot;
  if (rot !== undefined) {
    const [rx, ry, rz] = rot as number[];
    m = applyMat4(m, rotationMat4(rx, ry, rz));
  }
  const z0 = bound.z0;
  if (z0 !== undefined) {
    const b = bboxOf(m);
    m = applyMat4(m, translationMat4(0, 0, (z0 as number) - b.min[2]));
  }
  const at = bound.at;
  if (Array.isArray(at)) {
    const pts = Array.isArray(at[0]) ? (at as number[][]) : [at as number[]];
    if (pts.length === 1) {
      const p = pts[0];
      m = applyMat4(m, translationMat4(p[0], p[1], p[2]));
    } else {
      const copies = pts.map((p) => applyMat4(m, translationMat4(p[0], p[1], p[2])));
      m = booleanOpSync('add', copies[0], copies.slice(1));
    }
  }
  return m;
}

// --------------------------------------------------------------- builtins

const LENGTH_UNITS: Record<string, number> = { mm: 0.001, cm: 0.01, dm: 0.1, m: 1 };

/** Materialize a kernel-backed part exactly once (report/export boundary). */
function ensureSolid(p: PartValue, _ctx: Ctx): SolidMesh {
  if (p.mesh) return p.mesh;
  if (!p.kernel) fail('part has no geometry');
  const m = fromKernel(p.kernel);
  // cache: the handle stays owned by ctx.kernels (released at report), the
  // part itself flips to mesh-only so later ops never re-export it.
  p.mesh = m;
  p.kernel = null;
  return m;
}

function ensureKernel(p: PartValue, ctx: Ctx): KernelHandle {
  if (p.kernel) return p.kernel;
  if (!p.mesh) fail('part has no geometry');
  const h = toKernel(p.mesh);
  ctx.kernels.add(h);
  return h;
}

/** §1.7 placement (rot -> z0 -> at) on either representation. */
function placePart(p: PartValue, bound: Record<string, Value>, ctx: Ctx): PartValue {
  const hasPlace =
    bound.rot !== undefined || bound.z0 !== undefined || bound.at !== undefined;
  if (!hasPlace) return p;
  if (!p.mesh && !p.kernel) fail('part has no geometry');
  if (p.kernel) {
    let h = p.kernel;
    if (bound.rot !== undefined) {
      const [rx, ry, rz] = bound.rot as number[];
      const nh = kernelTransform(h, rotationMat4(rx, ry, rz));
      ctx.kernels.add(nh);
      h = nh;
    }
    if (bound.z0 !== undefined) {
      const bb = kernelBounds(h);
      const nh = kernelTransform(h, translationMat4(0, 0, (bound.z0 as number) - bb.min[2]));
      ctx.kernels.add(nh);
      h = nh;
    }
    if (bound.at !== undefined) {
      const at = bound.at;
      if (!Array.isArray(at)) fail('at must be a point or list of points');
      const pts = Array.isArray(at[0]) ? (at as number[][]) : [at as number[]];
      if (pts.length === 1) {
        const p0 = pts[0];
        const nh = kernelTransform(h, translationMat4(p0[0], p0[1], p0[2]));
        ctx.kernels.add(nh);
        h = nh;
      } else {
        const copies = pts.map((pt) => {
          const nh = kernelTransform(h, translationMat4(pt[0], pt[1], pt[2]));
          ctx.kernels.add(nh);
          return nh;
        });
        const nh = kernelBoolean('add', copies[0], copies.slice(1));
        ctx.kernels.add(nh);
        h = nh;
      }
    }
    return { ...p, kernel: h };
  }
  return { ...p, mesh: placeMesh(p.mesh as SolidMesh, bound) };
}

function mkPart(mesh: SolidMesh, bound: Record<string, Value>): PartValue {
  return {
    type: 'part',
    mesh: placeMesh(mesh, bound),
    kernel: null,
    material: null,
    smoothDeg: null,
  };
}

/** Kernel-backed primitive: register + place (rot -> z0 -> at) without ever
 * materializing — G5's fast path (native wasm builds are ~16x faster than
 * converting a JS mesh through toKernel). */
function mkKPart(h: KernelHandle, bound: Record<string, Value>, ctx: Ctx): PartValue {
  ctx.kernels.add(h);
  return placePart(
    { type: 'part', mesh: null, kernel: h, material: null, smoothDeg: null },
    bound,
    ctx
  );
}

const BUILTINS: Record<string, Builtin> = Object.create(null);
const PLACEMENT_KW: readonly string[] = ['rot', 'z0', 'at'];

/** Single/two-argument math fast path — skips bindArgs entirely (the gear
 * fixture calls trig thousands of times; G5's <15 ms budget lives here). */
const FAST_MATH: Record<string, { arity: number; fn: (...n: number[]) => number }> = {
  sin: { arity: 1, fn: Math.sin },
  cos: { arity: 1, fn: Math.cos },
  tan: { arity: 1, fn: Math.tan },
  asin: { arity: 1, fn: Math.asin },
  acos: { arity: 1, fn: Math.acos },
  atan: { arity: 1, fn: Math.atan },
  atan2: { arity: 2, fn: Math.atan2 },
  sqrt: { arity: 1, fn: Math.sqrt },
  cbrt: { arity: 1, fn: Math.cbrt },
  exp: { arity: 1, fn: Math.exp },
  log: { arity: 1, fn: Math.log },
  log10: { arity: 1, fn: Math.log10 },
  log2: { arity: 1, fn: Math.log2 },
  abs: { arity: 1, fn: Math.abs },
  floor: { arity: 1, fn: Math.floor },
  ceil: { arity: 1, fn: Math.ceil },
  round: { arity: 1, fn: Math.round },
  trunc: { arity: 1, fn: Math.trunc },
  sign: { arity: 1, fn: Math.sign },
  pow: { arity: 2, fn: Math.pow },
  hypot: { arity: 2, fn: Math.hypot },
  radians: { arity: 1, fn: (d) => (d * Math.PI) / 180 },
  degrees: { arity: 1, fn: (r) => (r * 180) / Math.PI },
};

function def(name: string, b: Builtin): void {
  b.index = new Map();
  for (const p of b.params) {
    b.index.set(p.name, p);
    for (const a of p.alias ?? []) b.index.set(a, p);
  }
  BUILTINS[name] = b;
}
function alias(names: string[], b: Builtin): void {
  for (const n of names) BUILTINS[n] = b;
}

// ---- §1.8 primitives ------------------------------------------------------

const boxB: Builtin = {
  params: [
    { name: 'sx', kind: 'len' },
    { name: 'sy', kind: 'len', default: (b) => b.sx },
    { name: 'sz', kind: 'len', default: (b) => b.sy },
  ],
  placement: true,
  run: (b, _x, ctx) => {
    const sx = num(b.sx, 'sx');
    const sy = num(b.sy, 'sy');
    const sz = num(b.sz, 'sz');
    if (!(sx > 0 && sy > 0 && sz > 0)) fail('box sizes must be > 0');
    return mkKPart(nativeBox(sx, sy, sz), b, ctx);
  },
};
def('box', boxB);
def('cube', boxB);

def('cyl', {
  params: [
    { name: 'r', kind: 'len', default: () => 0.5 },
    { name: 'h', kind: 'len', default: () => 1 },
    { name: 'segs', kind: 'num', default: () => 32, clamp: [3, 4096] },
    { name: 'axis', kind: 'str', default: () => 'z' },
  ],
  placement: true,
  run: (b, _x, ctx) => {
    const r = num(b.r, 'r');
    const h = num(b.h, 'h');
    if (!(r > 0 && h > 0)) fail('cyl r, h must be > 0');
    const axis = str(b.axis, 'axis');
    if (axis !== 'x' && axis !== 'y' && axis !== 'z') fail("axis must be 'x', 'y' or 'z'");
    return mkKPart(nativeCylinder(r, h, b.segs as number, axis), b, ctx);
  },
});

def('cone', {
  params: [
    { name: 'r0', kind: 'len', default: () => 0.5 },
    { name: 'r1', kind: 'len', default: () => 0 },
    { name: 'h', kind: 'len', default: () => 1 },
    { name: 'segs', kind: 'num', default: () => 32, clamp: [3, 4096] },
  ],
  placement: true,
  run: (b, _x, ctx) => {
    const r0 = num(b.r0, 'r0');
    const r1 = num(b.r1, 'r1');
    const h = num(b.h, 'h');
    if (!(r0 > 0 && r1 >= 0 && h > 0)) fail('cone r0, h must be > 0 and r1 >= 0');
    return mkKPart(nativeCone(r0, r1, h, b.segs as number, 'z'), b, ctx);
  },
});

const sphereB: Builtin = {
  params: [
    { name: 'r', kind: 'len', default: () => 0.5 },
    { name: 'segs', kind: 'num', default: () => 32, clamp: [4, 4096] },
    { name: 'rings', kind: 'num', default: (b) => P.defaultRings(b.segs as number), clamp: [3, 2048] },
  ],
  placement: true,
  run: (b) => {
    const r = num(b.r, 'r');
    if (!(r > 0)) fail('sphere r must be > 0');
    return mkPart(P.makeSphere(r, b.segs as number, b.rings as number), b);
  },
};
def('sphere', sphereB);
alias(['uvsphere'], sphereB);

def('icosphere', {
  params: [
    { name: 'r', kind: 'len', default: () => 0.5 },
    { name: 'subdiv', kind: 'num', default: () => 1, clamp: [0, 6] },
  ],
  placement: true,
  run: (b) => {
    const r = num(b.r, 'r');
    if (!(r > 0)) fail('icosphere r must be > 0');
    return mkPart(P.makeIcosphere(r, b.subdiv as number), b);
  },
});

def('torus', {
  params: [
    { name: 'R', kind: 'len', default: () => 1 },
    { name: 'r', kind: 'len', default: () => 0.25 },
    { name: 'segs', kind: 'num', default: () => 32, clamp: [3, 4096] },
    { name: 'rings', kind: 'num', default: (b) => P.defaultRings(b.segs as number), clamp: [3, 2048] },
  ],
  placement: true,
  run: (b) => {
    const R = num(b.R, 'R');
    const r = num(b.r, 'r');
    if (!(R > 0 && r > 0)) fail('torus R, r must be > 0');
    return mkPart(P.makeTorus(R, r, b.segs as number, b.rings as number), b);
  },
});

const pipeB: Builtin = {
  params: [
    { name: 'ro', kind: 'len', default: () => 0.5 },
    { name: 'ri', kind: 'len', default: () => 0.4 },
    { name: 'h', kind: 'len', default: () => 1 },
    { name: 'segs', kind: 'num', default: () => 32, clamp: [3, 4096] },
  ],
  placement: true,
  run: (b) => {
    const ro = num(b.ro, 'ro');
    const ri = num(b.ri, 'ri');
    const h = num(b.h, 'h');
    if (!(ro > 0 && ri >= 0 && h > 0)) fail('pipe ro, h must be > 0 and ri >= 0');
    if (!(ri < ro)) fail('pipe requires ri < ro');
    return mkPart(P.makePipe(ro, ri, h, b.segs as number), b);
  },
};
def('pipe', pipeB);
def('tube_cyl', pipeB);

def('revolve', {
  params: [
    { name: 'profile', kind: 'any' },
    // Wave 3A §1.4: >= 64 radial segments so a Lathe crease never facets
    { name: 'segs', kind: 'num', default: () => 64, clamp: [3, 4096] },
  ],
  placement: true,
  run: (b) => {
    const profile = toPoints2(b.profile, 'profile');
    if (profile.length < 2) fail('revolve profile needs >= 2 points');
    return mkPart(P.makeRevolve(profile, b.segs as number), b);
  },
});
alias(['lathe'], BUILTINS.revolve);

def('extrude2d', {
  params: [
    { name: 'pts', kind: 'any' },
    { name: 'z0', kind: 'len', default: () => 0 },
    { name: 'z1', kind: 'len', default: () => 1 },
    { name: 'holes', kind: 'any', default: () => [] },
  ],
  placement: true,
  run: (b, _extra, ctx) => {
    const pts = toPoints2(b.pts, 'pts');
    const z0 = num(b.z0, 'z0');
    const z1 = num(b.z1, 'z1');
    const holes = Array.isArray(b.holes)
      ? b.holes.map((h, i) => toPoints2(h, `holes[${i}]`))
      : [];
    const h = extrude2dKernel(pts, z0, z1, holes);
    ctx.kernels.add(h);
    return placePart(
      { type: 'part', mesh: null, kernel: h, material: null, smoothDeg: null },
      b,
      ctx
    );
  },
});
alias(['prism'], BUILTINS.extrude2d);

def('polygon', {
  params: [
    { name: 'n', kind: 'num', default: () => 6, clamp: [3, 4096] },
    { name: 'r', kind: 'len', default: () => 0.5 },
    { name: 'h', kind: 'len', default: () => 1 },
  ],
  placement: true,
  run: (b) => {
    const r = num(b.r, 'r');
    const h = num(b.h, 'h');
    if (!(r > 0 && h > 0)) fail('polygon r, h must be > 0');
    return mkPart(P.makePolygon(b.n as number, r, h), b);
  },
});
alias(['ngon'], BUILTINS.polygon);

def('plane', {
  params: [
    { name: 'sx', kind: 'len', default: () => 1 },
    { name: 'sy', kind: 'len', default: (b) => b.sx },
    { name: 't', kind: 'len', default: () => 0.001 },
  ],
  placement: true,
  run: (b, _x, ctx) => {
    const sx = num(b.sx, 'sx');
    const sy = num(b.sy, 'sy');
    const t = num(b.t, 't');
    if (!(sx > 0 && sy > 0 && t > 0)) fail('plane sizes must be > 0');
    return mkKPart(nativeBox(sx, sy, t), b, ctx);
  },
});

// ---- §1.13/1.14 generators (Wave 2) ---------------------------------------

def('gear', {
  params: [
    { name: 'teeth', kind: 'num' },
    { name: 'module', kind: 'len', default: () => 1, alias: ['m'] },
    { name: 'h', kind: 'len', default: () => 1, alias: ['height'] },
    { name: 'pressure_angle', kind: 'num', default: () => 20, alias: ['pa'] },
    { name: 'bore', kind: 'len', default: () => 0 },
  ],
  placement: true,
  run: (b, _x, ctx) => {
    const z = num(b.teeth, 'teeth');
    const m = num(b.module, 'module');
    const h = num(b.h, 'h');
    const pa = num(b.pressure_angle, 'pressure_angle');
    const bore = num(b.bore, 'bore');
    if (!Number.isInteger(z) || z < 4 || z > 200) {
      fail('gear: teeth must be a whole number in 4..200');
    }
    if (!Number.isFinite(m) || !(m > 0)) fail('gear: module must be > 0');
    if (!Number.isFinite(h) || !(h > 0)) fail('gear: h must be > 0');
    if (!Number.isFinite(pa) || !(pa >= 5 && pa <= 45)) {
      fail('gear: pressure_angle must be in 5..45 degrees');
    }
    const rf = (m * z) / 2 - 1.25 * m;
    if (!Number.isFinite(bore) || bore < 0 || !(bore < rf)) {
      fail('gear: bore must be >= 0 and < root radius');
    }
    const kc = extrude2dKernel(gearOutline(z, m, pa), -h / 2, h / 2);
    ctx.kernels.add(kc);
    let part: PartValue = { type: 'part', mesh: null, kernel: kc, material: null, smoothDeg: null };
    if (bore > 0) {
      const tool = nativeCylinder(bore, 3 * h, 32, 'z');
      ctx.kernels.add(tool);
      const cut = kernelBoolean('cut', kc, [tool]);
      ctx.kernels.add(cut);
      part = { ...part, kernel: cut };
    }
    return placePart(part, b, ctx);
  },
});

def('thread', {
  params: [
    { name: 'r_minor', kind: 'len', alias: ['r_min', 'r'] },
    { name: 'r_major', kind: 'len', default: (bd) => 1.15 * num(bd.r_minor, 'r_minor'), alias: ['r_out', 'r1'] },
    { name: 'pitch', kind: 'len', default: (bd) => 0.3 * num(bd.r_minor, 'r_minor'), alias: ['p'] },
    { name: 'turns', kind: 'num', default: () => 4, alias: ['n'] },
    { name: 'segs', kind: 'num', default: () => 28, alias: ['segments'] },
  ],
  placement: true,
  run: (b) => {
    const r0 = num(b.r_minor, 'r_minor');
    const r1 = num(b.r_major, 'r_major');
    const pitch = num(b.pitch, 'pitch');
    const turns = num(b.turns, 'turns');
    const segsRaw = num(b.segs, 'segs');
    if (![r0, r1, pitch, turns, segsRaw].every(Number.isFinite)) fail('thread: arguments must be finite');
    if (!Number.isInteger(segsRaw) || segsRaw < 0) fail('thread: segs must be a whole number >= 0');
    if (!(r0 > 1e-5)) fail('thread: r_minor must be > 0');
    if (!(r1 > r0 + 1e-5)) fail('thread: r_major must be > r_minor');
    if (!(pitch > 1e-5)) fail('thread: pitch must be > 1e-5');
    if (!(turns > 0.25)) fail('thread: turns must be > 0.25');
    if (pitch * turns > 1e9 || r1 > 1e9) fail('thread: too big');
    return mkPart(makeThread(r0, r1, pitch, turns, segsRaw), b);
  },
});
alias(['helix'], BUILTINS.thread);

def('deform', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'mode', kind: 'str' },
    { name: 'path', kind: 'any', default: () => [] },
    { name: 'axis', kind: 'str', default: () => 'z' },
    { name: 'angle', kind: 'num', default: () => 45 },
    { name: 'factor', kind: 'num', default: () => 0.5 },
    { name: 'subdivs', kind: 'num', default: () => null },
    { name: 'steps', kind: 'num', default: () => null },
    { name: 'corners', kind: 'any', default: () => null },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'deform target');
    const mode = str(b.mode, 'mode');
    if (
      mode !== 'curve' &&
      mode !== 'bend' &&
      mode !== 'twist' &&
      mode !== 'taper' &&
      mode !== 'lattice'
    ) {
      fail(`deform: unknown mode '${mode}'`);
    }
    if (mode === 'lattice') {
      if (!Array.isArray(b.corners) || b.corners.length !== 8) {
        fail('deform lattice needs 8 corners');
      }
      const corners = (b.corners as Value[]).map(
        (c, i) => vec3(c, `corners[${i}]`) as [number, number, number]
      );
      return keepPart(self, latticeMap(ensureSolid(self, ctx), corners));
    }
    const axisStr = str(b.axis, 'axis');
    let axis: 0 | 1 | 2;
    if (axisStr === 'x') axis = 0;
    else if (axisStr === 'y') axis = 1;
    else if (axisStr === 'z') axis = 2;
    else fail("deform: axis must be 'x', 'y' or 'z'");
    let path: Array<[number, number, number]> = [];
    if (Array.isArray(b.path)) {
      path = (b.path as Value[]).map((pt, i) => vec3(pt, `path[${i}]`) as [number, number, number]);
    } else if (b.path !== null && b.path !== undefined) {
      fail('deform: path must be a list of points');
    }
    if (mode === 'curve') {
      if (path.length < 2) fail('deform: path needs at least 2 points');
      let total = 0;
      for (let i = 1; i < path.length; i++) {
        total += Math.hypot(
          path[i][0] - path[i - 1][0],
          path[i][1] - path[i - 1][1],
          path[i][2] - path[i - 1][2]
        );
      }
      if (!(total > 1e-6)) fail('deform: path is too short');
    }
    const mapped = deformMesh(ensureSolid(self, ctx), {
      mode,
      axis,
      path,
      angle: num(b.angle, 'angle'),
      factor: num(b.factor, 'factor'),
      subdivs: b.subdivs === null || b.subdivs === undefined ? null : num(b.subdivs, 'subdivs'),
      steps: b.steps === null || b.steps === undefined ? null : num(b.steps, 'steps'),
    });
    return {
      type: 'part' as const,
      mesh: mapped,
      kernel: null,
      material: self.material,
      smoothDeg: self.smoothDeg,
    };
  },
});


// ---- §1.9/§1.15–1.16/§3.7–3.9 Wave 2 part ops + curve math --------------

function keepPart(self: PartValue, mesh: SolidMesh): PartValue {
  return { type: 'part', mesh, kernel: null, material: self.material, smoothDeg: self.smoothDeg };
}

function freshPart(mesh: SolidMesh): PartValue {
  return { type: 'part', mesh, kernel: null, material: null, smoothDeg: null };
}

const BEVEL_SELECTORS = new Set([
  'sharp',
  'all',
  'convex',
  'concave',
  'vertical',
  'horizontal',
  'top',
  'top_rim',
  'bottom',
  'bottom_rim',
  'outer_rim',
  'rims',
  'rim',
]);

function toPath3(v: Value, what: string): Array<[number, number, number]> {
  if (!Array.isArray(v) || v.length < 2) fail(`${what} needs at least 2 points`);
  return (v as Value[]).map((pt, i) => {
    const p = vec3(pt, `${what}[${i}]`);
    return [p[0], p[1], p[2]] as [number, number, number];
  });
}

function toProfile2(v: Value, what: string): Array<[number, number]> {
  if (!Array.isArray(v) || v.length < 3) fail(`${what} needs at least 3 points`);
  return (v as Value[]).map((pt, i) => {
    if (!Array.isArray(pt) || pt.length < 2 || typeof pt[0] !== 'number' || typeof pt[1] !== 'number') {
      fail(`${what}[${i}] must be an (x, y) point`);
    }
    return [pt[0] as number, pt[1] as number] as [number, number];
  });
}

function fmtLog(v: Value): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(fmtLog).join(' ');
  if (typeof v === 'object' && (v as PartValue).type === 'part') return '<part>';
  return String(v);
}

function runBevel(): Builtin['run'] {
  return (b, _x, ctx) => {
    const self = part(b.self, 'bevel target');
    const selector = str(b.selector, 'selector').toLowerCase();
    if (!BEVEL_SELECTORS.has(selector)) fail(`bevel: unknown selector '${selector}'`);
    const w = num(b.w, 'w');
    if (!(w > 0)) fail('bevel: width must be > 0');
    const segs = Math.max(1, Math.min(64, Math.round(num(b.segs, 'segs'))));
    const r = bevelMesh(ensureSolid(self, ctx), selector, w, segs);
    if (r.count === 0) {
      ctx.warnings.push(`line ${ctx.line}: bevel matched no '${selector}' edges`);
    }
    return keepPart(self, r.mesh);
  };
}

function bevelParams(defSegs: number) {
  return [
    { name: 'self', kind: 'part' as const },
    { name: 'selector', kind: 'str' as const, default: () => 'all' },
    { name: 'w', kind: 'len' as const, default: () => 0.1 },
    { name: 'segs', kind: 'num' as const, default: () => defSegs },
  ];
}

// Wave 3A §1.4: bevelSegments >= 3 by default (chamfer keeps its straight 1).
def('bevel', { params: bevelParams(3), run: runBevel() });
def('chamfer', { params: bevelParams(1), run: runBevel() });
def('fillet', { params: bevelParams(4), run: runBevel() });

def('shell', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 't', kind: 'len', default: () => 0.1 },
    { name: 'open_top', kind: 'bool', default: () => true },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'shell target');
    const t = num(b.t, 't');
    const r = shellMesh(ensureSolid(self, ctx), t, b.open_top === true);
    if (r.folded) {
      ctx.warnings.push(`line ${ctx.line}: shell: thickness folds through itself — left solid`);
    }
    return keepPart(self, r.mesh);
  },
});

def('solidify', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 't', kind: 'len', default: () => 0.1 },
    { name: 'offset', kind: 'num', default: () => -1 },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'solidify target');
    const t = num(b.t, 't');
    const off = num(b.offset, 'offset');
    const mesh = ensureSolid(self, ctx);
    if (off >= 0) {
      // outward wall: grow the outer skin by t (union with the original)
      return keepPart(self, offsetMesh(mesh, t));
    }
    const r = shellMesh(mesh, t, false);
    if (r.folded) ctx.warnings.push(`line ${ctx.line}: hollow: thickness folds through itself — left solid`);
    return keepPart(self, r.mesh);
  },
});
def('hollow', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 't', kind: 'len', default: () => 0.1 },
    { name: 'offset', kind: 'num', default: () => -1 },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'hollow target');
    const t = num(b.t, 't');
    const off = num(b.offset, 'offset');
    const mesh = ensureSolid(self, ctx);
    if (off >= 0) return keepPart(self, offsetMesh(mesh, t));
    const r = shellMesh(mesh, t, false);
    if (r.folded) ctx.warnings.push(`line ${ctx.line}: hollow: thickness folds through itself — left solid`);
    return keepPart(self, r.mesh);
  },
});

def('offset', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 't', kind: 'len' },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'offset target');
    return keepPart(self, offsetMesh(ensureSolid(self, ctx), num(b.t, 't')));
  },
});

def('loft', {
  params: [
    { name: 'sections', kind: 'any' },
    { name: 'segs', kind: 'num', default: () => 24 },
    { name: 't', kind: 'len', default: () => 0 },
    { name: 'align', kind: 'bool', default: () => true },
  ],
  run: (b) => {
    const m = loftSections(b.sections, num(b.segs, 'segs'), num(b.t, 't'), b.align !== false);
    return freshPart(m);
  },
});

def('sheet', {
  params: [
    { name: 'rows', kind: 'any' },
    { name: 't', kind: 'len', default: () => 0.02 },
    { name: 'wrap_u', kind: 'bool', default: () => false },
  ],
  run: (b) => {
    const m = sheetGrid(b.rows, num(b.t, 't'), b.wrap_u === true);
    return freshPart(m);
  },
});

def('sweep', {
  params: [
    { name: 'path', kind: 'any' },
    { name: 'profile', kind: 'any' },
    { name: 'scale', kind: 'any', default: () => null },
    { name: 'twist', kind: 'num', default: () => 0 },
    { name: 'closed', kind: 'bool', default: () => false },
    { name: 'up', kind: 'bool', default: () => true },
  ],
  run: (b) => {
    const path = toPath3(b.path, 'path');
    const profile = toProfile2(b.profile, 'profile');
    let scale: number[] | number | null = null;
    if (b.scale !== null && b.scale !== undefined) {
      if (typeof b.scale === 'number') scale = b.scale;
      else if (Array.isArray(b.scale) && b.scale.every((x) => typeof x === 'number')) {
        scale = b.scale as number[];
      } else fail('sweep: scale must be a number or list of numbers');
    }
    return freshPart(
      sweepMesh(path, profile, {
        scale,
        twist: num(b.twist, 'twist'),
        closed: b.closed === true,
        up: b.up !== false,
      })
    );
  },
});

def('tube', {
  params: [
    { name: 'path', kind: 'any' },
    { name: 'r', kind: 'any' },
    // Wave 3A §1.4: >= 64 radial segments around the swept profile.
    { name: 'segs', kind: 'num', default: () => 64 },
    { name: 'closed', kind: 'bool', default: () => false },
  ],
  run: (b) => {
    const path = toPath3(b.path, 'path');
    let r: number | [number, number];
    if (typeof b.r === 'number') r = b.r;
    else if (
      Array.isArray(b.r) &&
      b.r.length === 2 &&
      b.r.every((x) => typeof x === 'number')
    ) {
      r = [b.r[0] as number, b.r[1] as number];
    } else fail('tube: r must be a number or [r0, r1]');
    if (typeof r === 'number' && !(r > 0)) fail('tube: r must be > 0');
    return freshPart(
      tubeMesh(path, r, Math.max(3, Math.round(num(b.segs, 'segs'))), b.closed === true)
    );
  },
});

def('spline', {
  params: [
    { name: 'pts', kind: 'any' },
    { name: 'n', kind: 'num' },
    { name: 'closed', kind: 'bool', default: () => false },
  ],
  run: (b) => splinePts(toPath3(b.pts, 'pts'), Math.max(2, Math.round(num(b.n, 'n'))), b.closed === true),
});

def('bezier', {
  params: [
    { name: 'pts', kind: 'any' },
    { name: 'segs', kind: 'num', default: () => 24 },
  ],
  run: (b) => bezierPts(toPath3(b.pts, 'pts'), num(b.segs, 'segs')),
});

def('resample', {
  params: [
    { name: 'pts', kind: 'any' },
    { name: 'segs', kind: 'num', default: () => 24 },
    { name: 'cubic', kind: 'bool', default: () => true },
    { name: 'smooth', kind: 'num', default: () => 0 },
  ],
  run: (b) =>
    resamplePts(
      toPath3(b.pts, 'pts'),
      num(b.segs, 'segs'),
      b.cubic !== false,
      num(b.smooth, 'smooth')
    ),
});

def('subsurf', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'levels', kind: 'num', default: () => 1 },
    { name: 'crease', kind: 'num', default: () => 0 },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'subsurf target');
    const levels = Math.max(0, Math.min(4, Math.round(num(b.levels, 'levels'))));
    const crease = num(b.crease, 'crease');
    return keepPart(self, subsurfMesh(ensureSolid(self, ctx), levels, crease));
  },
});

def('section', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'z', kind: 'len', default: () => 0 },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'section target');
    const z = num(b.z, 'z');
    const s = sliceArea(ensureSolid(self, ctx), z);
    ctx.logs.push(`section z=${z}: area=${Number(s.area.toPrecision(6))} loops=${s.loops}`);
    return self;
  },
});

def('clearance', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'other', kind: 'part' },
  ],
  run: (b, _x, ctx) => {
    const self = part(b.self, 'clearance self');
    const other = part(b.other, 'clearance other');
    const d = minGap(ensureSolid(self, ctx), ensureSolid(other, ctx));
    ctx.logs.push(`clearance: ${Number(d.toPrecision(6))}`);
    return self;
  },
});

def('print', {
  params: [{ name: 'msg', kind: 'any' }],
  run: (b, _x, ctx) => {
    ctx.logs.push(fmtLog(b.msg));
    return null;
  },
});
def('log', {
  params: [{ name: 'msg', kind: 'any' }],
  run: (b, _x, ctx) => {
    ctx.logs.push(fmtLog(b.msg));
    return null;
  },
});

// ---- §1.9 part ops --------------------------------------------------------

def('move', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'x', kind: 'len', default: () => 0 },
    { name: 'y', kind: 'len', default: () => 0 },
    { name: 'z', kind: 'len', default: () => 0 },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'move target');
    let x: number;
    let y: number;
    let z: number;
    if (Array.isArray(b.x)) {
      const v = vec3(b.x, 'move vector');
      [x, y, z] = v;
    } else {
      [x, y, z] = [num(b.x, 'x'), num(b.y, 'y'), num(b.z, 'z')];
    }
    if (self.kernel) {
      const h = kernelTransform(self.kernel, translationMat4(x, y, z));
      ctx.kernels.add(h);
      return { ...self, kernel: h };
    }
    return { ...self, mesh: applyMat4(self.mesh as SolidMesh, translationMat4(x, y, z)) };
  },
});
alias(['translate'], BUILTINS.move);

def('rot', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'rx', kind: 'num', default: () => 0 },
    { name: 'ry', kind: 'num', default: () => 0 },
    { name: 'rz', kind: 'num', default: () => 0 },
    { name: 'origin', kind: 'len', default: () => null },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'rot target');
    let mat = rotationMat4(num(b.rx, 'rx'), num(b.ry, 'ry'), num(b.rz, 'rz'));
    if (b.origin !== null && b.origin !== undefined) {
      const o = vec3(b.origin, 'origin');
      mat = multiplyMat4(
        multiplyMat4(translationMat4(o[0], o[1], o[2]), mat),
        translationMat4(-o[0], -o[1], -o[2])
      );
    }
    if (self.kernel) {
      const h = kernelTransform(self.kernel, mat);
      ctx.kernels.add(h);
      return { ...self, kernel: h };
    }
    return { ...self, mesh: applyMat4(self.mesh as SolidMesh, mat) };
  },
});
alias(['rotate'], BUILTINS.rot);

def('scale', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 's', kind: 'num', default: () => 1 },
    { name: 'sx', kind: 'num', default: (b) => b.s },
    { name: 'sy', kind: 'num', default: (b) => b.s },
    { name: 'sz', kind: 'num', default: (b) => b.s },
  ],
  prebind: (args) => {
    // scale(self, sx, sy, sz): 4 positionals rename to sx/sy/sz (§1.9:
    // `scale(s | sx,sy,sz)` — 3 numeric args are the non-uniform form).
    const positional = args.filter((a) => a.name === null);
    if (positional.length === 4) {
      let i = 0;
      const names = ['self', 'sx', 'sy', 'sz'];
      return args.map((a) => (a.name === null ? { ...a, name: names[i++] } : a));
    }
    return args;
  },
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'scale target');
    const sx = num(b.sx, 'sx');
    const sy = num(b.sy, 'sy');
    const sz = num(b.sz, 'sz');
    if (!(sx > 1e-9 && sy > 1e-9 && sz > 1e-9)) {
      fail('scale components must be > 1e-9');
    }
    if (self.kernel) {
      const h = kernelTransform(self.kernel, scaleMat4(sx, sy, sz));
      ctx.kernels.add(h);
      return { ...self, kernel: h };
    }
    return { ...self, mesh: applyMat4(self.mesh as SolidMesh, scaleMat4(sx, sy, sz)) };
  },
});

def('mirror', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'axis', kind: 'str' },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'mirror target');
    const axis = str(b.axis, 'axis');
    const s: [number, number, number] =
      axis === 'x' ? [-1, 1, 1] : axis === 'y' ? [1, -1, 1] : axis === 'z' ? [1, 1, -1] : [0, 0, 0];
    if (s[0] === 0) fail("mirror axis must be 'x', 'y' or 'z'");
    // negative scale flips winding — orient() restores outward normals before union
    const solid = ensureSolid(self, ctx);
    const mirrored = orient(applyMat4(solid, scaleMat4(s[0], s[1], s[2])));
    return { ...self, mesh: booleanOpSync('add', solid, [mirrored]), kernel: null };
  },
});

def('array', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'n', kind: 'num' },
    { name: 'step', kind: 'len' },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'array target');
    const n = Math.round(num(b.n, 'n'));
    if (n < 1) fail('count must be at least 1');
    if (n > 256) fail('count must be at most 256');
    const step = vec3(b.step, 'step');
    if (self.kernel) {
      const copies: KernelHandle[] = [];
      for (let i = 0; i < n; i++) {
        const nh = kernelTransform(
          self.kernel,
          translationMat4(step[0] * i, step[1] * i, step[2] * i)
        );
        ctx.kernels.add(nh);
        copies.push(nh);
      }
      const h = kernelBoolean('add', copies[0], copies.slice(1));
      ctx.kernels.add(h);
      // Wave 3B (W3-G3): kernel-backed primitives take this branch for every
      // authored `box`/`cyl`, so the instance set MUST be published here too —
      // materialize the base solid without mutating `self` (its mesh stays
      // unset so the report still exports the UNION for booleans + stats).
      const base = fromKernel(self.kernel);
      const mats = new Float32Array(n * 16);
      for (let i = 0; i < n; i++) mats.set(translationMat4(step[0] * i, step[1] * i, step[2] * i), i * 16);
      return { ...self, kernel: h, instanceBase: base, instanceMatrices: mats };
    }
    const src = self.mesh as SolidMesh;
    const copies: SolidMesh[] = [];
    // Wave 3B (W3-G3): keep the union for booleans/stats, but hand the mesh
    // stage the rigid instance set so it can draw N copies as ONE InstancedMesh.
    const mats = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) {
      const m = translationMat4(step[0] * i, step[1] * i, step[2] * i);
      copies.push(applyMat4(src, m));
      mats.set(m, i * 16);
    }
    return { ...self, mesh: booleanOpSync('add', copies[0], copies.slice(1)), instanceBase: src, instanceMatrices: mats };
  },
});

def('radial', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'n', kind: 'num' },
    { name: 'r', kind: 'len' },
    { name: 'axis', kind: 'str', default: () => 'z' },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'radial target');
    const n = Math.round(num(b.n, 'n'));
    if (n < 1) fail('count must be at least 1');
    if (n > 256) fail('count must be at most 256');
    const r = num(b.r, 'r');
    const axis = str(b.axis, 'axis');
    if (axis !== 'x' && axis !== 'y' && axis !== 'z') fail("axis must be 'x', 'y' or 'z'");
    // perp = +y for axis x, +x otherwise (never along the axis)
    const perp: [number, number, number] = axis === 'x' ? [0, 1, 0] : [1, 0, 0];
    const placeMat = (i: number): Mat4 => {
      const deg = (360 * i) / n;
      const rot =
        axis === 'x'
          ? rotationMat4(deg, 0, 0)
          : axis === 'y'
            ? rotationMat4(0, deg, 0)
            : rotationMat4(0, 0, deg);
      return multiplyMat4(rot, translationMat4(perp[0] * r, perp[1] * r, perp[2] * r));
    };
    if (self.kernel) {
      const copies: KernelHandle[] = [];
      for (let i = 0; i < n; i++) {
        const nh = kernelTransform(self.kernel, placeMat(i));
        ctx.kernels.add(nh);
        copies.push(nh);
      }
      const h = kernelBoolean('add', copies[0], copies.slice(1));
      ctx.kernels.add(h);
      // Wave 3B (W3-G3): same instance-set publication as `array` (see above).
      const base = fromKernel(self.kernel);
      const mats = new Float32Array(n * 16);
      for (let i = 0; i < n; i++) mats.set(placeMat(i), i * 16);
      return { ...self, kernel: h, instanceBase: base, instanceMatrices: mats };
    }
    const src = self.mesh as SolidMesh;
    const copies: SolidMesh[] = [];
    const mats = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) {
      const m = placeMat(i);
      copies.push(applyMat4(src, m));
      mats.set(m, i * 16);
    }
    return { ...self, mesh: booleanOpSync('add', copies[0], copies.slice(1)), instanceBase: src, instanceMatrices: mats };
  },
});

def('align_z0', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'z', kind: 'len', default: () => 0 },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'align_z0 target');
    const z = num(b.z, 'z');
    if (self.kernel) {
      const bb = kernelBounds(self.kernel);
      const h = kernelTransform(self.kernel, translationMat4(0, 0, z - bb.min[2]));
      ctx.kernels.add(h);
      return { ...self, kernel: h };
    }
    const bb = bboxOf(self.mesh as SolidMesh);
    return {
      ...self,
      mesh: applyMat4(self.mesh as SolidMesh, translationMat4(0, 0, z - bb.min[2])),
    };
  },
});

def('align', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'axis', kind: 'str' },
    { name: 'edge', kind: 'str' },
    { name: 'val', kind: 'len', default: () => 0 },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'align target');
    const axis = str(b.axis, 'axis');
    const edge = str(b.edge, 'edge');
    const val = num(b.val, 'val');
    const ai = axis === 'x' ? 0 : axis === 'y' ? 1 : axis === 'z' ? 2 : -1;
    if (ai < 0) fail("align axis must be 'x', 'y' or 'z'");
    if (edge !== 'min' && edge !== 'center' && edge !== 'max') {
      fail("align edge must be 'min', 'center' or 'max'");
    }
    const idx = ai as 0 | 1 | 2; // guarded above: axis was x/y/z
    const lo: [number, number, number] = self.kernel
      ? kernelBounds(self.kernel).min
      : bboxOf(self.mesh as SolidMesh).min;
    const hi: [number, number, number] = self.kernel
      ? kernelBounds(self.kernel).max
      : bboxOf(self.mesh as SolidMesh).max;
    const cur = edge === 'min' ? lo[idx] : edge === 'max' ? hi[idx] : (lo[idx] + hi[idx]) / 2;
    const t: [number, number, number] = [0, 0, 0];
    t[idx] = val - cur;
    const mat = translationMat4(t[0], t[1], t[2]);
    if (self.kernel) {
      const h = kernelTransform(self.kernel, mat);
      ctx.kernels.add(h);
      return { ...self, kernel: h };
    }
    return { ...self, mesh: applyMat4(self.mesh as SolidMesh, mat) };
  },
});

def('on', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'base', kind: 'part' },
  ],
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'on target');
    const base = part(b.base, 'on base');
    const a = self.kernel ? kernelBounds(self.kernel) : bboxOf(self.mesh as SolidMesh);
    const c = base.kernel ? kernelBounds(base.kernel) : bboxOf(base.mesh as SolidMesh);
    const dx = (c.min[0] + c.max[0]) / 2 - (a.min[0] + a.max[0]) / 2;
    const dy = (c.min[1] + c.max[1]) / 2 - (a.min[1] + a.max[1]) / 2;
    const dz = c.max[2] - a.min[2];
    const mat = translationMat4(dx, dy, dz);
    if (self.kernel) {
      const h = kernelTransform(self.kernel, mat);
      ctx.kernels.add(h);
      return { ...self, kernel: h };
    }
    return { ...self, mesh: applyMat4(self.mesh as SolidMesh, mat) };
  },
});

def('join', {
  params: [{ name: 'self', kind: 'any' }],
  variadic: true,
  run: (b, _extra, ctx) => {
    const collect: Value[] = [];
    const push = (v: Value): void => {
      if (Array.isArray(v)) v.forEach(push);
      else collect.push(v);
    };
    push(b.self);
    const rest = (b.__rest as Value[] | undefined) ?? [];
    rest.forEach(push);
    if (collect.length === 0) fail('join needs at least one part');
    const parts = collect.map((v) => part(v, 'join operand'));
    // join concatenates meshes without a boolean — materialize each operand
    return {
      ...parts[0],
      mesh: mergeMeshes(parts.map((p) => ensureSolid(p, ctx))),
      kernel: null,
    };
  },
});

// ---- §1.10 booleans -------------------------------------------------------

/** Part bbox without materialising (kernel bbox when kernel-backed). */
function partBBox(p: PartValue): { min: [number, number, number]; max: [number, number, number] } | null {
  if (p.mesh) return bboxOf(p.mesh);
  if (p.kernel) return kernelBounds(p.kernel);
  return null;
}
function bboxOverlap(
  a: { min: [number, number, number]; max: [number, number, number] },
  b: { min: [number, number, number]; max: [number, number, number] }
): boolean {
  return !(
    b.max[0] < a.min[0] ||
    b.min[0] > a.max[0] ||
    b.max[1] < a.min[1] ||
    b.min[1] > a.max[1] ||
    b.max[2] < a.min[2] ||
    b.min[2] > a.max[2]
  );
}

function boolBuiltin(op: 'add' | 'cut' | 'intersect'): Builtin {
  return {
    params: [
      { name: 'self', kind: 'part' },
      { name: 'tool', kind: 'part' },
    ],
    placement: true, // at= places the TOOL (§1.10)
    run: (b, _extra, ctx) => {
      const self = part(b.self, `${op} base`);
      const tool = part(b.tool, `${op} tool`);
      const placed = placePart(tool, b, ctx);
      const sb = partBBox(self);
      const tb = partBBox(placed);
      const overlap = sb && tb ? bboxOverlap(sb, tb) : true;
      if (!overlap && op !== 'add') {
        // §1.10 missed_cut: the tool does not touch the base -> skip it
        const msg = `line ${ctx.line}: ${op}: the tool does not touch the base part`;
        ctx.warnings.push(msg);
        ctx.issues.push({ kind: 'missed_cut', message: msg, line: ctx.line });
        return self;
      }
      if (op === 'add' && self.material && placed.material) {
        const a = self.material.name ?? '';
        const bname = placed.material.name ?? '';
        if (a && bname && a !== bname) {
          const msg = `line ${ctx.line}: add: material '${bname}' overwrites '${a}' on union (result keeps '${a}')`;
          ctx.warnings.push(msg);
          ctx.issues.push({ kind: 'material_loss', message: msg, line: ctx.line });
        }
      }
      const h = kernelBoolean(op, ensureKernel(self, ctx), [ensureKernel(placed, ctx)]);
      ctx.kernels.add(h);
      return { ...self, mesh: null, kernel: h };
    },
  };
}
def('add', boolBuiltin('add'));
def('cut', boolBuiltin('cut'));
def('intersect', boolBuiltin('intersect'));
alias(['union'], BUILTINS.add);
alias(['subtract', 'difference'], BUILTINS.cut);

// ---- materials / shading (state recorded for the mesh/PBR stages) ---------

def('mat', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'name', kind: 'str', default: () => '' },
  ],
  openKwargs: true,
  run: (b, extra) => {
    const self = part(b.self, 'mat target');
    const m: MaterialState = { ...(self.material ?? {}) };
    const name = b.name as string;
    if (name) m.name = name;
    for (const [k, v] of Object.entries(extra)) {
      if (k === 'color' && Array.isArray(v)) m.color = v as number[];
      else if (k === 'metallic') m.metallic = num(v, 'metallic');
      else if (k === 'roughness') m.roughness = num(v, 'roughness');
      else if (k === 'shader') m.shader = str(v, 'shader');
      else (m.extra ??= {})[k] = v;
    }
    return { ...self, material: m };
  },
});
alias(['material'], BUILTINS.mat);

def('color', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'r', kind: 'num' },
    { name: 'g', kind: 'num', default: () => 0 },
    { name: 'b', kind: 'num', default: () => 0 },
    { name: 'a', kind: 'num', default: () => 1 },
  ],
  run: (b) => {
    const self = part(b.self, 'color target');
    let rgba: number[];
    if (Array.isArray(b.r)) {
      const c = b.r as number[];
      if (c.length < 3 || c.length > 4 || c.some((x) => typeof x !== 'number')) {
        fail('color vector must have 3 or 4 components');
      }
      rgba = [...c, ...(c.length === 3 ? [1] : [])];
    } else {
      rgba = [num(b.r, 'r'), num(b.g, 'g'), num(b.b, 'b'), num(b.a, 'a')];
    }
    return { ...self, material: { ...(self.material ?? {}), color: rgba } };
  },
});

def('shader', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'name', kind: 'str' },
  ],
  openKwargs: true,
  run: (b, extra) => {
    const self = part(b.self, 'shader target');
    const m: MaterialState = { ...(self.material ?? {}), shader: str(b.name, 'shader name') };
    if (Object.keys(extra).length) {
      const store = (m.extra ??= {});
      for (const [k, v] of Object.entries(extra)) store[k] = v;
    }
    return { ...self, material: m };
  },
});

def('smooth', {
  params: [
    { name: 'self', kind: 'any', default: () => null },
    { name: 'angle', kind: 'num', default: () => 35 },
  ],
  prebind: (args) => {
    // Standalone `smooth(35)` (scene-level default) vs piped `part | smooth(30)`.
    const first = args.find((a) => a.name === null);
    if (first && first.value.kind === 'num') {
      return [{ name: 'angle', value: first.value }];
    }
    return args;
  },
  run: (b, _extra, ctx) => {
    if (b.self === null || b.self === undefined) {
      ctx.defaultSmooth = num(b.angle, 'angle');
      return null;
    }
    const self = part(b.self, 'smooth target');
    return { ...self, smoothDeg: num(b.angle, 'angle') };
  },
});

def('flat', {
  params: [{ name: 'self', kind: 'part' }],
  run: (b) => {
    const self = part(b.self, 'flat target');
    return { ...self, smoothDeg: 0 };
  },
});

// ---- measurements ---------------------------------------------------------

def('volume', {
  params: [{ name: 'p', kind: 'part' }],
  run: (b) => {
    const p = part(b.p, 'volume operand');
    return p.kernel ? kernelVolume(p.kernel) : signedVolume(p.mesh as SolidMesh);
  },
});

def('bbox', {
  params: [{ name: 'p', kind: 'part' }],
  run: (b) => {
    const p = part(b.p, 'bbox operand');
    const bb = p.kernel ? kernelBounds(p.kernel) : bboxOf(p.mesh as SolidMesh);
    return [...bb.min, ...bb.max] as Value;
  },
});

// ---- instancing / grouping ------------------------------------------------

def('inst', {
  params: [
    { name: 'self', kind: 'part' },
    { name: 'at', kind: 'len' },
    { name: 'rot', kind: 'any', default: () => null },
    { name: 'scale', kind: 'any', default: () => null },
    { name: 'name', kind: 'str', default: () => '' },
  ],
  prebind: (args) => {
    // Derive the copy prefix from the source variable when name= is absent:
    // inst(_peg, ...) -> parts peg_0..peg_n (bob: NAME_0..NAME_n-1).
    if (args.some((a) => a.name === 'name')) return args;
    const first = args.find((a) => a.name === null);
    if (first && first.value.kind === 'name') {
      const raw = first.value.name;
      const stripped = raw.startsWith('_') ? raw.slice(1) : raw;
      if (stripped) {
        return [...args, { name: 'name', value: { kind: 'str', value: stripped, pos: first.value.pos } }];
      }
    }
    return args;
  },
  run: (b, _extra, ctx) => {
    const self = part(b.self, 'inst source');
    const atRaw = b.at;
    if (!Array.isArray(atRaw)) fail('inst needs at= points');
    const pts: number[][] = Array.isArray(atRaw[0]) ? (atRaw as number[][]) : [atRaw as number[]];
    const n = pts.length;
    if (n < 1) fail('count must be at least 1');
    if (n > 256) fail('count must be at most 256');
    const rots: number[][] =
      Array.isArray(b.rot) && Array.isArray(b.rot[0])
        ? (b.rot as number[][])
        : b.rot === null
          ? []
          : [b.rot as number[]];
    for (const t of rots) {
      if (!Array.isArray(t) || t.length !== 3 || t.some((c) => typeof c !== 'number')) {
        fail('rot must be a 3-component vector or a list of them');
      }
    }
    // scale: null -> uniform 1; number -> uniform; triple -> one triple;
    // list of triples -> per copy.
    let scaleList: number[][];
    if (b.scale === null) scaleList = [];
    else if (typeof b.scale === 'number') scaleList = [[b.scale, b.scale, b.scale]];
    else if (Array.isArray(b.scale) && b.scale.every((c) => typeof c === 'number')) {
      const t = b.scale as number[];
      if (t.length !== 3) fail('scale must be a number or 3-component vector');
      scaleList = [t];
    } else if (Array.isArray(b.scale)) scaleList = b.scale as number[][];
    else fail('scale must be a number, vector or list of vectors');
    const name = (b.name as string) || 'inst';
    for (let i = 0; i < n; i++) {
      const t = translationMat4(pts[i][0], pts[i][1], pts[i][2]);
      const r = rots.length ? rots[Math.min(i, rots.length - 1)] : [0, 0, 0];
      const s = scaleList.length ? scaleList[Math.min(i, scaleList.length - 1)] : [1, 1, 1];
      if (!Array.isArray(s) || s.length !== 3 || s.some((c) => typeof c !== 'number')) {
        fail('scale components must be > 1e-9');
      }
      if (s.some((c) => !(c > 1e-9))) fail('scale components must be > 1e-9');
      const mat = multiplyMat4(
        t,
        multiplyMat4(rotationMat4(r[0], r[1], r[2]), scaleMat4(s[0], s[1], s[2]))
      );
      const p: PartValue = self.kernel
        ? { ...self, mesh: null, kernel: kernelTransform(self.kernel, mat) }
        : { ...self, mesh: applyMat4(self.mesh as SolidMesh, mat) };
      if (p.kernel) ctx.kernels.add(p.kernel);
      ctx.parts.set(`${name}_${i}`, p);
      ctx.partLines.set(`${name}_${i}`, ctx.line);
    }
    return null;
  },
});

def('group', {
  params: [
    { name: 'path', kind: 'str' },
    { name: 'members', kind: 'any' },
    { name: 'pivot', kind: 'len', default: () => null },
  ],
  run: (b, _extra, ctx) => {
    const path = str(b.path, 'group path');
    const members = Array.isArray(b.members)
      ? b.members.map((m) => str(m, 'group member'))
      : [str(b.members, 'group member')];
    const pivot = b.pivot === null || b.pivot === undefined ? null : vec3(b.pivot, 'pivot');
    ctx.scene.groups.push({ path, parts: members, pivot });
    return null;
  },
});

def('del', {
  params: [{ name: 'name', kind: 'str' }],
  run: (b, _extra, ctx) => {
    ctx.parts.delete(str(b.name, 'del name'));
    return null;
  },
});

// ---- scene level ----------------------------------------------------------

def('camera', {
  params: [
    { name: 'pos', kind: 'len' },
    { name: 'target', kind: 'len', default: () => [0, 0, 0] },
    { name: 'fov', kind: 'num', default: () => 45 },
  ],
  run: (b, _extra, ctx) => {
    ctx.scene.camera = {
      pos: vec3(b.pos, 'camera pos'),
      target: vec3(b.target, 'camera target'),
      fov: num(b.fov, 'fov'),
    };
    return null;
  },
});

def('world', {
  params: [],
  openKwargs: true,
  run: (_b, extra, ctx) => {
    ctx.scene.world = { ...extra };
    return null;
  },
});

def('render', {
  params: [
    { name: 'size', kind: 'any', default: () => [1280, 720] },
    { name: 'spp', kind: 'num', default: () => 64 },
  ],
  openKwargs: true,
  run: (b, extra, ctx) => {
    if (!Array.isArray(b.size) || b.size.length !== 2 || b.size.some((c) => typeof c !== 'number')) {
      fail('render size must be (w, h)');
    }
    ctx.scene.render = { size: b.size, spp: b.spp, ...extra };
    return null;
  },
});

def('light', {
  params: [{ name: 'kind', kind: 'str', default: () => 'point' }],
  openKwargs: true,
  run: (b, extra, ctx) => {
    ctx.scene.lights.push({ kind: b.kind, ...extra });
    return null;
  },
});
alias(['lamp'], BUILTINS.light);

def('sun', {
  params: [],
  openKwargs: true,
  run: (_b, extra, ctx) => {
    ctx.scene.lights.push({ kind: 'sun', ...extra });
    return null;
  },
});

def('ground', {
  params: [],
  openKwargs: true,
  run: (_b, extra, ctx) => {
    ctx.scene.lights.push({ kind: 'ground', ...extra });
    return null;
  },
});
alias(['floor'], BUILTINS.ground);

def('units', {
  params: [{ name: 'unit', kind: 'str' }],
  run: (b, _extra, ctx) => {
    const u = str(b.unit, 'unit');
    const m = LENGTH_UNITS[u];
    if (m === undefined) fail(`unknown unit '${u}' (expected mm, cm, dm or m)`);
    ctx.lenUnit = m;
    return null;
  },
});

// ---- math / builtins ------------------------------------------------------

type MathFn = (...args: number[]) => number;
function mathBuiltin(name: string, fn: MathFn, arity?: [number, number]): void {
  def(name, {
    params: [{ name: 'a', kind: 'num', default: () => 0 }],
    variadic: true,
    run: (b) => {
      const args = [b.a as number, ...((b.__rest as number[] | undefined) ?? [])];
      if (arity && (args.length < arity[0] || args.length > arity[1])) {
        fail(
          `${name}() takes ${arity[0] === arity[1] ? arity[0] : `${arity[0]}-${arity[1]}`} argument(s)`
        );
      }
      for (const x of args) if (typeof x !== 'number') fail(`${name}() arguments must be numbers`);
      return fn(...args);
    },
  });
}

def('radians', {
  params: [{ name: 'deg', kind: 'num' }],
  run: (b) => (num(b.deg, 'deg') * Math.PI) / 180,
});
def('degrees', {
  params: [{ name: 'rad', kind: 'num' }],
  run: (b) => (num(b.rad, 'rad') * 180) / Math.PI,
});

mathBuiltin('sin', Math.sin, [1, 1]);
mathBuiltin('cos', Math.cos, [1, 1]);
mathBuiltin('tan', Math.tan, [1, 1]);
mathBuiltin('asin', Math.asin, [1, 1]);
mathBuiltin('acos', Math.acos, [1, 1]);
mathBuiltin('atan', Math.atan, [1, 1]);
mathBuiltin('atan2', Math.atan2, [2, 2]);
mathBuiltin('sqrt', Math.sqrt, [1, 1]);
mathBuiltin('cbrt', Math.cbrt, [1, 1]);
mathBuiltin('exp', Math.exp, [1, 1]);
mathBuiltin('log', Math.log, [1, 1]);
mathBuiltin('log10', Math.log10, [1, 1]);
mathBuiltin('log2', Math.log2, [1, 1]);
mathBuiltin('abs', Math.abs, [1, 1]);
mathBuiltin('floor', Math.floor, [1, 1]);
mathBuiltin('ceil', Math.ceil, [1, 1]);
mathBuiltin('round', Math.round, [1, 1]);
mathBuiltin('trunc', Math.trunc, [1, 1]);
mathBuiltin('sign', Math.sign, [1, 1]);
mathBuiltin('pow', Math.pow, [2, 2]);
mathBuiltin('hypot', Math.hypot, [1, 8]);

def('min', {
  params: [{ name: 'a', kind: 'any' }],
  variadic: true,
  run: (b) => {
    const all = [b.a, ...((b.__rest as Value[] | undefined) ?? [])];
    if (all.length === 1 && Array.isArray(all[0])) {
      const list = all[0] as Value[];
      if (list.length === 0) fail('min() needs at least one value');
      for (const x of list) if (typeof x !== 'number') fail('min() list must contain numbers');
      return Math.min(...(list as number[]));
    }
    for (const x of all) if (typeof x !== 'number') fail('min() arguments must be numbers');
    return Math.min(...(all as number[]));
  },
});
def('max', {
  params: [{ name: 'a', kind: 'any' }],
  variadic: true,
  run: (b) => {
    const all = [b.a, ...((b.__rest as Value[] | undefined) ?? [])];
    if (all.length === 1 && Array.isArray(all[0])) {
      const list = all[0] as Value[];
      if (list.length === 0) fail('max() needs at least one value');
      for (const x of list) if (typeof x !== 'number') fail('max() list must contain numbers');
      return Math.max(...(list as number[]));
    }
    for (const x of all) if (typeof x !== 'number') fail('max() arguments must be numbers');
    return Math.max(...(all as number[]));
  },
});

def('clamp', {
  params: [
    { name: 'x', kind: 'num' },
    { name: 'lo', kind: 'num' },
    { name: 'hi', kind: 'num' },
  ],
  run: (b) => Math.min(num(b.hi, 'hi'), Math.max(num(b.lo, 'lo'), num(b.x, 'x'))),
});

def('lerp', {
  params: [
    { name: 'a', kind: 'num' },
    { name: 'b', kind: 'num' },
    { name: 't', kind: 'num' },
  ],
  run: (b) => {
    const a = num(b.a, 'a');
    const bb = num(b.b, 'b');
    const t = num(b.t, 't');
    return a + (bb - a) * t;
  },
});

def('range', {
  params: [
    { name: 'a', kind: 'num' },
    { name: 'b', kind: 'num', default: () => null },
    { name: 'step', kind: 'num', default: () => 1 },
  ],
  run: (b) => {
    const hasEnd = b.b !== null && b.b !== undefined;
    const start = hasEnd ? num(b.a, 'range start') : 0;
    const end = hasEnd ? num(b.b, 'range end') : num(b.a, 'range end');
    const step = num(b.step, 'range step');
    if (step === 0) fail('range step must not be 0');
    const out: number[] = [];
    if (step > 0) for (let i = start; i < end - 1e-12; i += step) out.push(i);
    else for (let i = start; i > end + 1e-12; i += step) out.push(i);
    if (out.length > 100000) fail('range too large');
    return out;
  },
});

def('len', {
  params: [{ name: 'x', kind: 'any' }],
  run: (b) => {
    const v = b.x;
    if (typeof v === 'string') return v.length;
    if (Array.isArray(v)) return v.length;
    fail('len() needs a string or list');
  },
});

def('sum', {
  params: [{ name: 'x', kind: 'any' }],
  run: (b) => {
    if (!Array.isArray(b.x)) fail('sum() needs a list');
    let s = 0;
    for (const v of b.x as Value[]) {
      if (typeof v !== 'number') fail('sum() list must contain numbers');
      s += v;
    }
    return s;
  },
});

def('rand', {
  params: [
    { name: 'i', kind: 'num' },
    { name: 'seed', kind: 'num', default: () => 0 },
  ],
  run: (b) => {
    // Deterministic hash — stable across runs (fixtures rely on reproducibility).
    const i = num(b.i, 'rand i');
    const seed = num(b.seed, 'rand seed');
    let h =
      Math.imul(Math.round(i * 1000) ^ 0x9e3779b9, 0x85ebca6b) ^
      Math.imul(Math.round(seed * 1000) + 1, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2545f491);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  },
});

// ---- pending (recognised, not yet implemented — Wave 2 ops/generators) ----

const PENDING = new Set(['terrain', 'text3d', 'arc_tube', 'load', 'import']);

// ------------------------------------------------------------- point coercion

function toPoints2(v: Value, what: string): Array<[number, number]> {
  if (!Array.isArray(v)) fail(`${what} must be a list of (x, y) points`);
  const out: Array<[number, number]> = [];
  for (const p of v as Value[]) {
    if (!Array.isArray(p) || p.length !== 2 || p.some((c) => typeof c !== 'number')) {
      fail(`${what} entries must be (x, y) pairs`);
    }
    out.push([p[0] as number, p[1] as number]);
  }
  return out;
}

// ------------------------------------------------------- expression evaluation

function evalExpr(e: Expr, env: Env, ctx: Ctx, kind: Kind = 'num'): Value {
  switch (e.kind) {
    case 'num': {
      // Bare literal in a length position scales by the active default unit;
      // explicit suffixes were folded to absolute metres at parse time.
      if (e.unit === null && kind === 'len') return e.value * ctx.lenUnit;
      return e.value;
    }
    case 'str':
      return e.value;
    case 'bool':
      return e.value;
    case 'name': {
      const v = env.lookup(e.name);
      if (v === undefined) fail(`unknown name '${e.name}'`, e.pos);
      return v;
    }
    case 'unary': {
      const v = evalExpr(e.operand, env, ctx, kind);
      if (e.op === '-') {
        if (typeof v !== 'number') fail('unary - needs a number', e.pos);
        return -v;
      }
      return !truthy(v);
    }
    case 'binary': {
      if (e.op === 'and') {
        const l = evalExpr(e.left, env, ctx, kind);
        return truthy(l) ? evalExpr(e.right, env, ctx, kind) : l;
      }
      if (e.op === 'or') {
        const l = evalExpr(e.left, env, ctx, kind);
        return truthy(l) ? l : evalExpr(e.right, env, ctx, kind);
      }
      const l = evalExpr(e.left, env, ctx, kind);
      const r = evalExpr(e.right, env, ctx, kind);
      return applyBinary(e.op, l, r, e.pos);
    }
    case 'ternary':
      return truthy(evalExpr(e.cond, env, ctx, 'num'))
        ? evalExpr(e.then, env, ctx, kind)
        : evalExpr(e.other, env, ctx, kind);
    case 'list':
    case 'tuple':
      return e.items.map((i) => evalExpr(i, env, ctx, kind));
    case 'comprehension': {
      const out: Value[] = [];
      const walk = (bi: number, scope: Env): void => {
        if (bi >= e.bindings.length) {
          out.push(evalExpr(e.body, scope, ctx, kind));
          return;
        }
        const b = e.bindings[bi];
        const it = evalExpr(b.iterable, scope, ctx, 'num');
        if (!Array.isArray(it) && typeof it !== 'string') {
          fail('comprehension needs a list', b.iterable.pos);
        }
        const items = Array.isArray(it) ? it : (it as string).split('');
        for (const item of items) {
          const inner = new Env(scope);
          inner.define(b.varName, item);
          if (b.filter && !truthy(evalExpr(b.filter, inner, ctx, 'num'))) continue;
          walk(bi + 1, inner);
        }
      };
      walk(0, env);
      return out;
    }
    case 'call':
      return evalCall(e.callee, e.args, env, ctx, e.pos);
  }
}

function applyBinary(op: string, l: Value, r: Value, pos?: Pos): Value {
  switch (op) {
    case '+':
      if (typeof l === 'string' && typeof r === 'string') return l + r;
      if (Array.isArray(l) || Array.isArray(r)) {
        const a = Array.isArray(l) ? l : [l];
        const b = Array.isArray(r) ? r : [r];
        return [...a, ...b];
      }
      if (typeof l === 'number' && typeof r === 'number') return l + r;
      return fail(`cannot add ${typeof l} and ${typeof r}`, pos);
    case '-':
    case '*':
    case '/':
    case '%':
    case '**': {
      if (typeof l !== 'number' || typeof r !== 'number') {
        return fail(`'${op}' needs numbers`, pos);
      }
      if (op === '-') return l - r;
      if (op === '*') return l * r;
      if (op === '/') return l / r;
      if (op === '%') return l % r;
      return l ** r;
    }
    case '<':
    case '>':
    case '<=':
    case '>=': {
      if (typeof l === 'number' && typeof r === 'number') {
        return op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r;
      }
      if (typeof l === 'string' && typeof r === 'string') {
        return op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r;
      }
      return fail(`cannot compare ${typeof l} with ${typeof r}`, pos);
    }
    case '==':
      return deepEqual(l, r);
    case '!=':
      return !deepEqual(l, r);
    default:
      return fail(`unknown operator '${op}'`, pos);
  }
}

// ------------------------------------------------------------------ call eval

function evalCall(callee: string, callArgs: CallArg[], env: Env, ctx: Ctx, pos: Pos): Value {
  const userVal = env.lookup(callee);
  if (userVal !== undefined) {
    if (!isDef(userVal)) fail(`'${callee}' is not a function`, pos);
    return callUserDef(userVal, callArgs, env, ctx, pos);
  }
  const b = BUILTINS[callee];
  if (!b) {
    if (PENDING.has(callee)) {
      fail(`${callee}(): recognised but not yet implemented in this build (Wave 2 ops phase)`, pos);
    }
    return fail(`unknown function '${callee}'`, pos);
  }
  const fast = FAST_MATH[callee];
  if (fast && callArgs.length === fast.arity && callArgs.every((a) => a.name === null)) {
    const vals: number[] = [];
    let okFast = true;
    for (const a of callArgs) {
      const v = evalExpr(a.value, env, ctx, 'num');
      if (typeof v !== 'number') {
        okFast = false;
        break;
      }
      vals.push(v);
    }
    if (okFast) return fast.fn(...vals);
  }
  const args = b.prebind ? b.prebind(callArgs) : callArgs;
  const { bound, extra } = bindArgs(b, args, env, ctx, pos, callee);
  return b.run(bound, extra, ctx);
}

function bindArgs(
  b: Builtin,
  callArgs: CallArg[],
  env: Env,
  ctx: Ctx,
  pos: Pos,
  callee: string
): { bound: Record<string, Value>; extra: Record<string, Value> } {
  const bound: Record<string, Value> = {};
  const extra: Record<string, Value> = {};
  const specByName = b.index ?? new Map(b.params.map((p) => [p.name, p]));
  const placementNames = b.placement ? PLACEMENT_KW : [];
  let idx = 0;
  const seenKw = new Set<string>();

  for (const a of callArgs) {
    if (a.name === null) {
      while (idx < b.params.length && bound[b.params[idx].name] !== undefined) idx++;
      if (idx < b.params.length) {
        const spec = b.params[idx];
        bound[spec.name] = evalArg(a.value, spec, env, ctx);
        idx++;
      } else if (b.variadic) {
        (bound.__rest as Value[] | undefined) ??= [];
        (bound.__rest as Value[]).push(evalExpr(a.value, env, ctx, 'num'));
      } else {
        return fail(`too many arguments for '${callee}'`, a.value.pos);
      }
    } else {
      if (seenKw.has(a.name)) return fail(`duplicate keyword '${a.name}'`, a.value.pos);
      seenKw.add(a.name);
      const spec = specByName.get(a.name);
      if (spec) {
        if (bound[spec.name] !== undefined) return fail(`duplicate keyword '${a.name}'`, a.value.pos);
        bound[spec.name] = evalArg(a.value, spec, env, ctx);
      } else if (placementNames.includes(a.name)) {
        bound[a.name] = evalPlacementArg(a.value, a.name, env, ctx);
      } else if (b.openKwargs) {
        extra[a.name] = evalExpr(a.value, env, ctx, 'num');
      } else {
        return fail(`unknown keyword '${a.name}' for '${callee}'`, a.value.pos);
      }
    }
  }

  // defaults + required + coercion
  for (const spec of b.params) {
    if (bound[spec.name] === undefined) {
      if (spec.default) bound[spec.name] = spec.default(bound);
      else return fail(`missing argument '${spec.name}' for '${callee}'`, pos);
    }
    bound[spec.name] = coerce(spec, bound[spec.name], pos, callee);
  }
  return { bound, extra };
}

function coerce(spec: ParamSpec, v: Value, pos: Pos, callee: string): Value {
  // null is the "absent" marker produced by defaults like origin=/rot= — it
  // passes through every kind and is validated by the run() that consumes it.
  if (v === null) return null;
  switch (spec.kind) {
    case 'num': {
      if (typeof v !== 'number') return fail(`'${spec.name}' of '${callee}' must be a number`, pos);
      if (spec.clamp) {
        const [lo, hi] = spec.clamp;
        return Math.min(hi, Math.max(lo, Math.round(v)));
      }
      return v;
    }
    case 'len': {
      if (typeof v === 'number') return v;
      if (Array.isArray(v)) return v; // vectors / point lists pass through
      return fail(`'${spec.name}' of '${callee}' must be a length or vector`, pos);
    }
    case 'str': {
      if (typeof v !== 'string') return fail(`'${spec.name}' of '${callee}' must be a string`, pos);
      return v;
    }
    case 'bool': {
      if (typeof v !== 'boolean') return fail(`'${spec.name}' of '${callee}' must be a boolean`, pos);
      return v;
    }
    case 'part': {
      if (!isPart(v)) return fail(`'${spec.name}' of '${callee}' must be a solid part`, pos);
      return v;
    }
    default:
      return v;
  }
}

function evalArg(e: Expr, spec: ParamSpec, env: Env, ctx: Ctx): Value {
  return evalExpr(e, env, ctx, spec.kind);
}

function evalPlacementArg(e: Expr, name: string, env: Env, ctx: Ctx): Value {
  const kind: Kind = name === 'rot' ? 'num' : 'len';
  const v = evalExpr(e, env, ctx, kind);
  if (name === 'z0') {
    if (typeof v !== 'number') return fail('z0 must be a length', e.pos);
    return v;
  }
  if (name === 'rot') {
    if (!Array.isArray(v) || v.length !== 3 || v.some((c) => typeof c !== 'number')) {
      return fail('rot must be (rx, ry, rz) degrees', e.pos);
    }
    return v;
  }
  // at: (x,y,z) or [(x,y,z), ...]
  if (!Array.isArray(v)) return fail('at must be a point or list of points', e.pos);
  if (v.length === 3 && v.every((c) => typeof c === 'number')) return v;
  if (v.every((p) => Array.isArray(p) && p.length === 3)) return v;
  return fail('at must be (x,y,z) or [(x,y,z), ...]', e.pos);
}

function callUserDef(defn: DefValue, callArgs: CallArg[], env: Env, ctx: Ctx, pos: Pos): Value {
  const scope = new Env(defn.closure);
  const byName = new Map(defn.params.map((p) => [p.name, p]));
  const positional: Expr[] = [];
  const keywords: Array<[string, Expr]> = [];
  for (const a of callArgs) {
    if (a.name === null) positional.push(a.value);
    else keywords.push([a.name, a.value]);
  }
  if (positional.length > defn.params.length) return fail('too many arguments', pos);
  const bound = new Set<string>();
  positional.forEach((e, i) => {
    scope.define(defn.params[i].name, evalExpr(e, env, ctx, 'num'));
    bound.add(defn.params[i].name);
  });
  for (const [k, e] of keywords) {
    if (!byName.has(k)) return fail(`unknown keyword '${k}'`, e.pos);
    if (bound.has(k)) return fail(`duplicate keyword '${k}'`, e.pos);
    scope.define(k, evalExpr(e, env, ctx, 'num'));
    bound.add(k);
  }
  for (const p of defn.params) {
    if (bound.has(p.name)) continue;
    if (p.default) scope.define(p.name, evalExpr(p.default, scope, ctx, 'num'));
    else return fail(`missing argument '${p.name}'`, pos);
  }
  return evalExpr(defn.body, scope, ctx, 'num');
}

// ------------------------------------------------------------------ statements

export function evalScriptSync(stmts: Stmt[]): EvalResult {
  const t0 = performance.now();
  const ctx: Ctx = {
    lenUnit: 1,
    defaultSmooth: 35,
    scene: { lights: [], groups: [] },
    parts: new Map(),
    kernels: new Set(),
    line: 1,
    partLines: new Map(),
    warnings: [],
    issues: [],
    logs: [],
  };
  const env = new Env();
  for (const [sym, v] of Object.entries(SYMBOLS)) env.define(sym, v);
  const errors: EvalResult['errors'] = [];
  let autoIndex = 0;

  for (const stmt of stmts) {
    ctx.line = stmt.pos.line;
    try {
      switch (stmt.kind) {
        case 'def': {
          env.define(stmt.name, { type: 'def', params: stmt.params, body: stmt.body, closure: env });
          break;
        }
        case 'assign': {
          const v = evalExpr(stmt.value, env, ctx, 'num');
          if (stmt.private) {
            // Private: bind ONLY the underscored name (references keep the
            // underscore, parser L513). Binding the stripped name too would
            // shadow builtins — `_box = box(...)` must not break `box(...)`
            // (fixture 88 relies on this).
            env.define(`_${stmt.name}`, v);
          } else {
            env.define(stmt.name, v);
            if (isPart(v)) {
              ctx.parts.set(stmt.name, v);
              ctx.partLines.set(stmt.name, ctx.line);
            }
          }
          break;
        }
        case 'expr': {
          const v = evalExpr(stmt.value, env, ctx, 'num');
          if (isPart(v)) {
            const nm = `part${++autoIndex}`;
            ctx.parts.set(nm, v);
            ctx.partLines.set(nm, ctx.line);
          }
          break;
        }
      }
    } catch (err) {
      if (err instanceof EvalError) {
        errors.push({ message: err.message, line: err.line, col: err.col });
      } else {
        errors.push({
          message: err instanceof Error ? err.message : String(err),
          line: stmt.pos.line,
          col: stmt.pos.col,
        });
      }
    }
  }

  // Materialize every exported part exactly once — the single getMesh per
  // part is the deferred cost of the kernel-backed chains (G5 boundary).
  const resolved: Array<[string, SolidMesh, PartValue]> = [];
  for (const [name, p] of ctx.parts) resolved.push([name, ensureSolid(p, ctx), p]);
  const tMaterialized = performance.now();

  const parts: EvalPartReport[] = [];
  for (const [name, mesh, p] of resolved) {
    const st = partStats(mesh);
    const line = ctx.partLines.get(name) ?? 1;
    parts.push({
      name,
      mesh,
      material: p.material,
      smoothDeg: p.smoothDeg,
      instanceBase: p.instanceBase,
      instanceMatrices: p.instanceMatrices,
      watertight: st.watertight,
      volume: st.volume,
      bboxMin: st.bboxMin,
      bboxMax: st.bboxMax,
      faces: st.faces,
      components: st.components,
      genus: st.genus,
      boundaryEdges: st.boundaryEdges,
      nonManifoldEdges: st.nonManifoldEdges,
      openAt: st.openAt,
    });
    if (st.openAt) {
      const [ox, oy, oz] = st.openAt;
      const msg = `line ${line}: part ${name} is open at (${ox.toFixed(4)}, ${oy.toFixed(4)}, ${oz.toFixed(4)})`;
      ctx.warnings.push(msg);
      ctx.issues.push({ kind: 'open_at', message: msg, line });
    }
    if (st.components > 1) {
      const msg = `line ${line}: part ${name} has ${st.components} shells (loose pieces)`;
      ctx.warnings.push(msg);
      ctx.issues.push({ kind: 'loose_piece', message: msg, line });
    }
  }
  // §1.10 near-miss sweep over the shown parts (G6)
  for (const nm of nearMissCheck(parts.map((q) => ({ name: q.name, mesh: q.mesh })))) {
    const line = Math.max(ctx.partLines.get(nm.a) ?? 1, ctx.partLines.get(nm.b) ?? 1);
    const gap = Number(nm.gap.toPrecision(6));
    const msg = `line ${line}: ${nm.a} and ${nm.b} come within ${gap} but do not touch`;
    ctx.warnings.push(msg);
    ctx.issues.push({ kind: 'near_miss', message: msg, line });
  }

  // Release kernel handles now that every part lives on as a copied SolidMesh.
  for (const h of ctx.kernels) {
    try {
      h.delete();
    } catch {
      /* handle already freed by an owning op */
    }
  }

  const vars: Record<string, Value> = {};
  for (const [k, v] of env.snapshot()) {
    if (!isPart(v) && !isDef(v)) vars[k] = v;
  }

  return {
    ok: errors.length === 0,
    errors,
    parts,
    scene: ctx.scene,
    warnings: ctx.warnings,
    issues: ctx.issues,
    logs: ctx.logs,
    vars,
    defaultSmooth: ctx.defaultSmooth,
    ms: tMaterialized - t0,
  };
}

/** Evaluate a parsed script. Awaits the WASM kernel once, then runs sync. */
export async function evalScript(stmts: Stmt[]): Promise<EvalResult> {
  await initManifold();
  return evalScriptSync(stmts);
}
