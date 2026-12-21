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
import {
  type SolidMesh,
  applyMat4,
  translationMat4,
} from './mesh';

export type BooleanOp = 'add' | 'cut' | 'intersect';

let topoPromise: Promise<ManifoldToplevel> | null = null;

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
export async function extrude2d(
  pts: ReadonlyArray<readonly [number, number]>,
  z0: number,
  z1: number,
  holes: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = []
): Promise<SolidMesh> {
  if (!(Math.abs(z1 - z0) > 0)) throw new Error('extrude2d: z0 != z1 required');
  if (pts.length < 3) throw new Error('extrude2d: outline needs >= 3 points');
  const topo = await initManifold();
  const contours = [oriented(pts, true), ...holes.map((h) => oriented(h, false))];
  const cs = new topo.CrossSection(contours);
  const man = cs.extrude(z1 - z0);
  cs.delete();
  const solid = manifoldToSolid(man);
  man.delete();
  return applyMat4(solid, translationMat4(0, 0, z0));
}

/**
 * Exact manifold boolean. `add` uses the kernel's balanced union of all
 * inputs at once (spec 2.2: bounding-box short-circuits + union_all live
 * inside manifold); `cut`/`intersect` fold left over tools.
 */
export async function booleanOp(
  op: BooleanOp,
  base: SolidMesh,
  tools: readonly SolidMesh[]
): Promise<SolidMesh> {
  if (tools.length === 0) return base;
  const topo = await initManifold();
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

/** Kernel round-trip used by tests: solid -> manifold -> solid. */
export async function kernelRoundTrip(m: SolidMesh): Promise<SolidMesh> {
  const topo = await initManifold();
  const man = solidToManifold(topo, m);
  const out = manifoldToSolid(man);
  man.delete();
  return out;
}
