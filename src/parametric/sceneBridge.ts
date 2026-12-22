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
import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { applyPbrOverridesAndDarkCalibration } from '../stage/three/materials3d';
import { applyProceduralPreset, updateProceduralPbrBounds } from '../stage/three/proceduralPbr3d';
import { isProceduralPbrPreset } from '../engine3d/proceduralMaterials';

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
    compileEpoch += 1;
    for (const listener of listeners) listener();
    // v0.14.6: a failed script must never leave a silently blank stage — log it
    // loudly here; the Props Inspector surfaces the same error + pre-flight.
    if (!compiled.ok) {
      console.error(
        '[M2M ParametricScript3D] compile failed:',
        compiled.errors.map((e) => `line ${e.line}: ${e.message}`).join('; ') || 'unknown error'
      );
    } else if (compiled.issues.length > 0) {
      console.warn(
        '[M2M ParametricScript3D] pre-flight:',
        compiled.issues.map((i) => `${i.kind} @ line ${i.line}: ${i.message}`).join('; ')
      );
    }
    return compiled;
  })().finally(() => {
    inflight.delete(script);
  });
  inflight.set(script, job);
  return job;
}

// ---------------------------------------------------------------------------
// v0.14.6: compile-settle subscription (Stage placeholder chip + Props
// Inspector re-render when the Worker answers) and the export preflight.
// ---------------------------------------------------------------------------
const listeners = new Set<() => void>();
let compileEpoch = 0;

/** Subscribe to compile completions (any script). Returns an unsubscribe fn. */
export function subscribeParametricCompile(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Monotonic snapshot source for useSyncExternalStore (bumps per settle). */
export function parametricCompileEpoch(): number {
  return compileEpoch;
}

/**
 * Export/storyboard preflight: settle every ParametricScript3D compile in the
 * doc BEFORE Frame 0 so MP4 / WebM / GIF / Storyboard PNG never render a
 * pending (blank) group. Concurrent compiles share one run per source.
 */
export async function preloadParametricScripts(doc: Pick<MotionDoc, 'beats'>): Promise<void> {
  const scripts = new Set<string>();
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.assembly3d === 'ParametricScript3D' && layer.parametricScript3d) {
        scripts.add(layer.parametricScript3d);
      }
    }
  }
  if (scripts.size === 0) return;
  await Promise.all([...scripts].map((script) => compileParametric(script)));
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

function partMaterial(p: EvalResult['parts'][number], layer?: StageLayer): THREE.Material {
  const m = p.material;
  const color = m?.color;
  const opacity = layer?.opacity ?? 1;
  // v0.14.6: MeshPhysicalMaterial so the SHARED proceduralPbr3d pipeline
  // applies here exactly as it does for every other assembly:
  //   script mat(...) preset  ->  layer-level pbr  ->  per-node glbNodeOverrides pbr
  // (node pbr lands later via applyGlbNodeOverrides' rest-cache collect).
  const mat = new THREE.MeshPhysicalMaterial({
    color:
      color && color.length >= 3
        ? new THREE.Color(color[0], color[1], color[2])
        : new THREE.Color(0.72, 0.73, 0.75),
    metalness: 0,
    roughness: 0.6,
    transparent: opacity < 0.999,
    opacity,
  });
  mat.name = m?.name && m.name.length > 0 ? m.name : p.name;
  if (m?.name && isProceduralPbrPreset(m.name)) applyProceduralPreset(mat, m.name);
  // Script-explicit knobs (mat(..., roughness = 0.28)) win over preset defaults.
  if (m?.color && m.color.length >= 3) mat.color.setRGB(m.color[0], m.color[1], m.color[2]);
  if (m?.metallic !== undefined) mat.metalness = m.metallic;
  if (m?.roughness !== undefined) mat.roughness = m.roughness;
  if (layer?.pbr) applyPbrOverridesAndDarkCalibration(mat, mat.color, layer.pbr);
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
    const material = partMaterial(p, layer);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = p.name; // G5: glbNodeOverrides explode/spin target
    mesh.castShadow = layer?.castShadow3d ?? true;
    mesh.receiveShadow = layer?.castShadow3d ?? true;
    mesh.userData.partMaterial = p.material?.name ?? null;
    mesh.userData.smoothDeg = p.smoothDeg;
    // spec 2.4 q-space bounds for zero-UV procedural PBR (no-op without pbr).
    updateProceduralPbrBounds(material as THREE.MeshPhysicalMaterial, geo);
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
