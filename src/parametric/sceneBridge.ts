/**
 * ParametricScript3D scene bridge (Wave 2 / spec §2.1, §2.5 G5).
 *
 * - Lazy compile: `compileParametric` parses + evaluates a script into a
 *   named-part scene, cached by source. In the browser the compile runs in
 *   the module Worker (`parametricWorker.ts`, spec: "compiled in the lazy
 *   parametric Worker"); environments without Worker (tests, SSR) fall back
 *   to the main thread — same evaluator, same bytes.
 * - `buildParametricGroup` turns a compiled result into a THREE.Group of
 *   NAMED meshes (node name = part name), so `glbNodeOverrides[]` explode /
 *   spin target them exactly like CustomGlb nodes (G5).
 * - `buildParametricGroupFromLayer` is the sync Stage entry: cache hit
 *   builds immediately; a miss kicks the lazy compile and returns a pending
 *   group — the Stage rebuilds when `parametricCompileState` flips to
 *   'ready' (same pattern as the Text3D font-ready signature flag).
 */
import * as THREE from 'three';
import { evalScript, type EvalResult } from './eval';
import { parseParametricScript } from './parse';
import type { StageLayer } from '../types/motionDoc';

export interface CompiledParametric {
  script: string;
  ok: boolean;
  errors: EvalResult['errors'];
  parts: EvalResult['parts'];
  scene: EvalResult['scene'];
  warnings: EvalResult['warnings'];
  issues: EvalResult['issues'];
  logs: EvalResult['logs'];
}

interface WorkerReply {
  script: string;
  ok: boolean;
  errors: EvalResult['errors'];
  parts: EvalResult['parts'];
  scene: EvalResult['scene'];
  warnings: EvalResult['warnings'];
  issues: EvalResult['issues'];
  logs: EvalResult['logs'];
}

const cache = new Map<string, CompiledParametric>();
const inflight = new Map<string, Promise<CompiledParametric>>();

/** Sync cache peek for the Stage build path. */
export function peekParametric(script: string): CompiledParametric | undefined {
  return cache.get(script);
}

/** Signature state ('pending' -> 'ready' flip forces the Stage rebuild). */
export function parametricCompileState(script: string): 'pending' | 'ready' | 'error' {
  const hit = cache.get(script);
  if (!hit) return 'pending';
  return hit.ok ? 'ready' : 'error';
}

function fromReply(reply: WorkerReply): CompiledParametric {
  return {
    script: reply.script,
    ok: reply.ok,
    errors: reply.errors,
    parts: reply.parts,
    scene: reply.scene,
    warnings: reply.warnings,
    issues: reply.issues,
    logs: reply.logs,
  };
}

async function compileOnMainThread(script: string): Promise<CompiledParametric> {
  const parsed = parseParametricScript(script);
  if (parsed.errors.length > 0) {
    return {
      script,
      ok: false,
      errors: parsed.errors,
      parts: [],
      scene: { lights: [], groups: [] },
      warnings: [],
      issues: [],
      logs: [],
    };
  }
  const r = await evalScript(parsed.stmts);
  return {
    script,
    ok: r.ok,
    errors: r.errors,
    parts: r.parts,
    scene: r.scene,
    warnings: r.warnings,
    issues: r.issues,
    logs: r.logs,
  };
}

/**
 * Compile (lazily, once per source). Uses the module Worker when the
 * environment has one; falls back to the main thread otherwise. Concurrent
 * calls for the same source share one run.
 */
export async function compileParametric(script: string): Promise<CompiledParametric> {
  const hit = cache.get(script);
  if (hit) return hit;
  const run = inflight.get(script);
  if (run) return run;
  const job = (async (): Promise<CompiledParametric> => {
    let compiled: CompiledParametric;
    if (typeof Worker !== 'undefined') {
      try {
        compiled = await compileInWorker(script);
      } catch {
        compiled = await compileOnMainThread(script);
      }
    } else {
      compiled = await compileOnMainThread(script);
    }
    cache.set(script, compiled);
    return compiled;
  })().finally(() => {
    inflight.delete(script);
  });
  inflight.set(script, job);
  return job;
}

function compileInWorker(script: string): Promise<CompiledParametric> {
  return new Promise<CompiledParametric>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./parametricWorker.ts', import.meta.url), { type: 'module' });
    } catch (err) {
      reject(err);
      return;
    }
    const cleanup = (): void => worker.terminate();
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      cleanup();
      if (e.data && e.data.script === script) resolve(fromReply(e.data));
      else reject(new Error('parametric worker reply mismatch'));
    };
    worker.onerror = (err) => {
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    worker.postMessage({ script });
  });
}

function partMaterial(p: EvalResult['parts'][number], layer?: StageLayer): THREE.MeshStandardMaterial {
  const m = p.material;
  const color = m?.color;
  const mat = new THREE.MeshStandardMaterial({
    color:
      color && color.length >= 3
        ? new THREE.Color(color[0], color[1], color[2])
        : new THREE.Color(0.72, 0.73, 0.75),
    metalness: m?.metallic ?? 0,
    roughness: m?.roughness ?? 0.6,
  });
  const opacity = layer?.opacity ?? 1;
  if (opacity < 0.999) {
    mat.transparent = true;
    mat.opacity = opacity;
  }
  mat.name = m?.name && m.name.length > 0 ? m.name : p.name;
  return mat;
}

/**
 * Build the named-node group for a compiled script. The whole group is
 * uniformly fitted to a unit max-extent (Stage convention) WITHOUT breaking
 * relative part placement; mesh.name = part name for glbNodeOverrides.
 */
export function buildParametricGroup(compiled: CompiledParametric, layer?: StageLayer): THREE.Group {
  const group = new THREE.Group();
  group.name = 'parametric-script3d';
  if (!compiled.ok || compiled.parts.length === 0) {
    group.userData.parametricError =
      compiled.errors[0]?.message ?? 'parametric script produced no parts';
    return group;
  }
  for (const p of compiled.parts) {
    const source = p.mesh;
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(source.positions, 3));
    geo.setIndex(new THREE.BufferAttribute(source.indices, 1));
    if (p.smoothDeg != null && p.smoothDeg >= 45) {
      geo.computeVertexNormals();
    } else {
      geo = geo.toNonIndexed();
      geo.computeVertexNormals(); // flat shading per triangle
    }
    const mesh = new THREE.Mesh(geo, partMaterial(p, layer));
    mesh.name = p.name; // G5: glbNodeOverrides explode/spin target
    mesh.castShadow = layer?.castShadow3d ?? true;
    mesh.receiveShadow = layer?.castShadow3d ?? true;
    mesh.userData.partMaterial = p.material?.name ?? null;
    mesh.userData.smoothDeg = p.smoothDeg;
    group.add(mesh);
  }
  // uniform fit: max extent -> 1, centred on the origin (unit-box convention)
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const maxExtent = Math.max(size.x, size.y, size.z, 1e-9);
  const s = 1 / maxExtent;
  const center = box.getCenter(new THREE.Vector3());
  group.scale.setScalar(s);
  group.position.set(-center.x * s, -center.y * s, -center.z * s);
  group.userData.parametricParts = compiled.parts.map((p) => p.name);
  group.userData.parametricWarnings = compiled.warnings;
  group.userData.parametricIssues = compiled.issues;
  return group;
}

/**
 * Sync Stage entry: cache hit -> built group; miss -> kick the lazy compile
 * and return a pending (empty) group. The signature flip on completion
 * triggers the rebuild.
 */
export function buildParametricGroupFromLayer(layer: StageLayer): THREE.Group {
  const script = layer.parametricScript3d ?? '';
  const hit = peekParametric(script);
  if (hit) return buildParametricGroup(hit, layer);
  void compileParametric(script);
  const pending = new THREE.Group();
  pending.name = 'parametric-script3d-pending';
  pending.userData.parametricPending = true;
  return pending;
}
