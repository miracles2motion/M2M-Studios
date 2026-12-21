/**
 * v0.14.1 (Wave 2 / spec 2.2): manifold-3d WASM bridge — exact watertight
 * booleans (replacing fragile pure-JS three-bvh-csg) and robust CrossSection
 * extrusion for concave / holed outlines (gear plates, prism holes).
 *
 * The module loads ONCE, lazily, only when a script actually needs it — the
 * parametric chunk stays out of the dashboard entry graph (G1 rule).
 * Node/vitest feeds the wasm bytes directly (no file:// fetch); the browser
 * resolves the Vite asset next to the bundle via locateFile.
 */

import Module from 'manifold-3d';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { rotationMat4, type Mat4, type SolidMesh } from './mesh';

/** Opaque kernel-backed solid (manifold-3d handle). Lazy: booleans and
 * transforms queue inside the WASM kernel and materialize on the first
 * getMesh()/volume() — the whole point of G5's <15 ms assembly budget. */
export type KernelHandle = Manifold;

export type BooleanOp = 'add' | 'cut' | 'intersect';

let topoPromise: Promise<ManifoldToplevel> | null = null;
let topoSync: ManifoldToplevel | null = null;

/** Sync accessor for the loaded kernel — throws when initManifold() has not
 * resolved yet (eval awaits it once up front, then runs fully synchronously
 * to stay inside G5's <15 ms compile budget). */
export function requireKernel(): ManifoldToplevel {
  if (!topoSync) throw new Error('manifold kernel not initialized — await initManifold() first');
  return topoSync;
}

export function initManifold(): Promise<ManifoldToplevel> {
  if (!topoPromise) {
    topoPromise = (async () => {
      let wasmBinary: Uint8Array | undefined;
      try {
        const proc = (globalThis as { process?: { versions?: { node?: string } } }).process;
        if (proc?.versions?.node) {
          const nodeModule = 'node:module';
          const nodeFs = 'node:fs';
          const { createRequire } = (await import(/* @vite-ignore */ nodeModule)) as {
            createRequire: (url: string) => {
              (id: string): unknown;
              resolve: (id: string) => string;
            };
          };
          const { readFileSync } = (await import(/* @vite-ignore */ nodeFs)) as {
            readFileSync: (p: string) => Uint8Array;
          };
          const requireFromHere = createRequire(import.meta.url);
          wasmBinary = readFileSync(requireFromHere.resolve('manifold-3d/manifold.wasm'));
        }
      } catch {
        wasmBinary = undefined;
      }
      const config: { wasmBinary?: Uint8Array; locateFile?: () => string } = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;
      else config.locateFile = () => new URL('manifold-3d/manifold.wasm', import.meta.url).href;
      const topo = await Module(config as unknown as { locateFile: () => string });
      topo.setup();
      topoSync = topo;
      return topo;
    })();
  }
  return topoPromise;
}

function shoelace(pts: ReadonlyArray<readonly [number, number]>): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

function oriented(pts: ReadonlyArray<readonly [number, number]>, ccw: boolean): Array<[number, number]> {
  const out = pts.map(([x, y]) => [x, y] as [number, number]);
  const area = shoelace(out);
  const isCcw = area > 0;
  if (out.length > 1 && isCcw !== ccw) out.reverse();
  return out;
}

function solidToManifold(topo: ManifoldToplevel, m: SolidMesh): Manifold {
  // No isClosed() re-check here: builders guarantee watertight output and the G6
  // inspector validates eval results — this sits on G5's <15 ms compile hot path.
  const mesh = new topo.Mesh({
    numProp: 3,
    vertProperties: m.positions,
    triVerts: m.indices,
  });
  const man = new topo.Manifold(mesh);
  (mesh as unknown as { delete?: () => void }).delete?.();
  return man;
}

function manifoldToSolid(man: Manifold): SolidMesh {
  const mesh = man.getMesh();
  const numProp = mesh.numProp;
  const vp = mesh.vertProperties;
  const tv = mesh.triVerts;
  let positions: Float32Array;
  if (numProp === 3) {
    // getMesh() may return a view into the WASM heap — copy BEFORE delete().
    positions = new Float32Array(vp);
  } else {
    positions = new Float32Array((vp.length / numProp) * 3);
    for (let v = 0; v < vp.length / numProp; v++) {
      positions[v * 3] = vp[v * numProp];
      positions[v * 3 + 1] = vp[v * numProp + 1];
      positions[v * 3 + 2] = vp[v * numProp + 2];
    }
  }
  (mesh as unknown as { delete?: () => void }).delete?.();
  return { positions, indices: new Uint32Array(tv) };
}

/**
 * extrude2d|prism(pts, z0, z1, holes) — bob-pack-2 1.8: z0 != z1; holes are
 * extruded past both caps and subtracted (CrossSection Positive fill does it
 * in one robust step). Concave outlines are repaired by the kernel.
 */
function extrude2dKernelWith(
  topo: ManifoldToplevel,
  pts: ReadonlyArray<readonly [number, number]>,
  z0: number,
  z1: number,
  holes: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = []
): Manifold {
  if (!(Math.abs(z1 - z0) > 0)) throw new Error('extrude2d: z0 != z1 required');
  if (pts.length < 3) throw new Error('extrude2d: outline needs >= 3 points');
  const contours = [oriented(pts, true), ...holes.map((h) => oriented(h, false))];
  const cs = new topo.CrossSection(contours);
  const man = cs.extrude(z1 - z0);
  cs.delete();
  if (z0 !== 0) {
    const shifted = man.transform([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, z0, 1,
    ] as unknown as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number]);
    man.delete();
    return shifted;
  }
  return man;
}

function extrude2dWith(
  topo: ManifoldToplevel,
  pts: ReadonlyArray<readonly [number, number]>,
  z0: number,
  z1: number,
  holes: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = []
): SolidMesh {
  const man = extrude2dKernelWith(topo, pts, z0, z1, holes);
  const solid = manifoldToSolid(man);
  man.delete();
  return solid;
}

export async function extrude2d(
  pts: ReadonlyArray<readonly [number, number]>,
  z0: number,
  z1: number,
  holes: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = []
): Promise<SolidMesh> {
  return extrude2dWith(await initManifold(), pts, z0, z1, holes);
}

/** Sync variant — kernel must already be initialized (evalScript awaits it). */
export function extrude2dSync(
  pts: ReadonlyArray<readonly [number, number]>,
  z0: number,
  z1: number,
  holes: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = []
): SolidMesh {
  return extrude2dWith(requireKernel(), pts, z0, z1, holes);
}

/**
 * Exact manifold boolean. `add` uses the kernel's balanced union of all
 * inputs at once (spec 2.2: bounding-box short-circuits + union_all live
 * inside manifold); `cut`/`intersect` fold left over tools.
 */
function booleanOpWith(
  topo: ManifoldToplevel,
  op: BooleanOp,
  base: SolidMesh,
  tools: readonly SolidMesh[]
): SolidMesh {
  if (tools.length === 0) return base;
  const inputs: Manifold[] = [solidToManifold(topo, base)];
  let result: Manifold;
  if (op === 'add') {
    for (const t of tools) inputs.push(solidToManifold(topo, t));
    result = topo.Manifold.union(inputs);
  } else if (op === 'cut') {
    const toolManifolds = tools.map((t) => solidToManifold(topo, t));
    result = inputs[0];
    for (const tool of toolManifolds) {
      const next = result.subtract(tool);
      if (result !== inputs[0]) result.delete();
      tool.delete();
      result = next;
    }
    inputs.pop(); // result still alive
  } else {
    const toolManifolds = tools.map((t) => solidToManifold(topo, t));
    result = inputs[0];
    for (const tool of toolManifolds) {
      const next = result.intersect(tool);
      if (result !== inputs[0]) result.delete();
      tool.delete();
      result = next;
    }
    inputs.pop();
  }
  const solid = manifoldToSolid(result);
  for (const input of inputs) input.delete();
  result.delete();
  return solid;
}

export async function booleanOp(
  op: BooleanOp,
  base: SolidMesh,
  tools: readonly SolidMesh[]
): Promise<SolidMesh> {
  return booleanOpWith(await initManifold(), op, base, tools);
}

/** Sync variant — kernel must already be initialized (evalScript awaits it). */
export function booleanOpSync(
  op: BooleanOp,
  base: SolidMesh,
  tools: readonly SolidMesh[]
): SolidMesh {
  return booleanOpWith(requireKernel(), op, base, tools);
}

/** ---- kernel-handle fast path (deferred materialization) ---------------- */

/** TS solid -> kernel handle (NO getMesh on the way in — cheap copy into wasm). */
export function toKernel(m: SolidMesh): KernelHandle {
  return solidToManifold(requireKernel(), m);
}

/** Kernel handle -> TS solid (the ONE materialization per part, G5). */
export function fromKernel(h: KernelHandle): SolidMesh {
  return manifoldToSolid(h);
}

/** Affine transform (mesh.ts column-major Mat4) — lazy inside the kernel. */
export function kernelTransform(h: KernelHandle, mat: Mat4): KernelHandle {
  const m = Array.from(mat) as [
    number, number, number, number,
    number, number, number, number,
    number, number, number, number,
    number, number, number, number,
  ];
  return h.transform(m);
}

/** Exact boolean over kernel handles — stays in wasm, no materialization. */
export function kernelBoolean(
  op: BooleanOp,
  base: KernelHandle,
  tools: readonly KernelHandle[]
): KernelHandle {
  if (tools.length === 0) return base;
  const topo = requireKernel();
  if (op === 'add') return topo.Manifold.union([base, ...tools]);
  let result = base;
  for (const t of tools) {
    const next = op === 'cut' ? result.subtract(t) : result.intersect(t);
    result = next;
  }
  return result;
}

export function kernelBounds(h: KernelHandle): {
  min: [number, number, number];
  max: [number, number, number];
} {
  const b = h.boundingBox();
  return {
    min: [b.min[0], b.min[1], b.min[2]],
    max: [b.max[0], b.max[1], b.max[2]],
  };
}

export function kernelVolume(h: KernelHandle): number {
  return h.volume();
}

/** extrude2d straight to a kernel handle (skips the solid round-trip). */
export function extrude2dKernel(
  pts: ReadonlyArray<readonly [number, number]>,
  z0: number,
  z1: number,
  holes: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = []
): KernelHandle {
  return extrude2dKernelWith(requireKernel(), pts, z0, z1, holes);
}

/** Native box in the kernel — exact makeBox geometry, ~16x faster than
 * converting a JS mesh (0.03 ms vs 0.5 ms). Centered, Z-oriented. */
export function nativeBox(sx: number, sy: number, sz: number): KernelHandle {
  return requireKernel().Manifold.cube([sx, sy, sz], true);
}

/** Native n-gon cylinder (centered) with axis rotation baked in. */
export function nativeCylinder(
  radius: number,
  height: number,
  segs: number,
  axis: 'x' | 'y' | 'z',
): KernelHandle {
  const man = requireKernel().Manifold.cylinder(height, radius, radius, segs, true);
  if (axis === 'z') return man;
  // transform() returns a NEW manifold (non-mutating) — must keep the result
  const rot = Array.from(rotationMat4(axis === 'x' ? 0 : -90, axis === 'x' ? 90 : 0, 0)) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  return man.transform(rot);
}

/** Native tapered cylinder (cone when r1 = 0), centered, Z-oriented. */
export function nativeCone(
  r0: number,
  r1: number,
  height: number,
  segs: number,
  axis: 'x' | 'y' | 'z',
): KernelHandle {
  const man = requireKernel().Manifold.cylinder(height, r0, r1, segs, true);
  if (axis === 'z') return man;
  const rot = Array.from(rotationMat4(axis === 'x' ? 0 : -90, axis === 'x' ? 90 : 0, 0)) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  return man.transform(rot);
}

/** Kernel round-trip used by tests: solid -> manifold -> solid. */
export async function kernelRoundTrip(m: SolidMesh): Promise<SolidMesh> {
  const topo = await initManifold();
  const man = solidToManifold(topo, m);
  const out = manifoldToSolid(man);
  man.delete();
  return out;
}
