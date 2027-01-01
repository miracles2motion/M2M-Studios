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
import { recordParametricResult } from './scriptDiagnostics';
import type { MotionDoc, PbrOverrides, StageLayer } from '../types/motionDoc';
import {
  LOW_TRANSMISSION_MAX,
  applyLowTransmissionGem,
  applyPbrOverridesAndDarkCalibration,
  applyTransmissionRouting,
  disableAnisotropyWithoutUv,
} from '../stage/three/materials3d';
import {
  PROCEDURAL_PBR_PRESETS,
  applyProceduralPreset,
  applyZeroUvProceduralPbr,
  updateProceduralPbrBounds,
} from '../stage/three/proceduralPbr3d';
import { primeGlbRestCache } from '../stage/three/glbNodes';
import {
  applyShadingToMaterial,
  buildCelMaterial,
  edgeNeedsHull,
  hasMaterialKeyframes,
  resolveShadingCascade,
  shadingNeedsMaterial,
  shadingSlotKey,
  type ResolvedShading,
  type ShadingCascadeInputs,
} from '../stage/three/shading3d';
import { cutawayTargetsPart } from '../stage/three/cutaway3d';
import { shade } from './mesh';
import {
  MIN_BATCH_PARTS,
  MICRO_PART_RATIO,
  createParametricBatch,
  createParametricInstances,
  isShareableMaterial,
  materialSignature,
  planPartBatches,
} from '../stage/three/partBatching';

/** Wave 3A §1.4: default crease-smoothing angle when a script omits `smooth()`. */
export const SMOOTH_ANGLE_DEFAULT_DEG = 35;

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
    // v0.14.12 (Workstream 2): mirror the result into the three-free registry
    // so `export/projectJson` and `ops/lintMotionDoc` can report script errors
    // and pre-flight issues without importing this module (it pulls in three).
    recordParametricResult(script, {
      ok: compiled.ok,
      errors: compiled.errors,
      issues: compiled.issues,
      triangles: compiled.parts.reduce((n, p) => n + p.faces, 0),
    });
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

/**
 * Wave 3 / Part 0.2 — STRICT material precedence on ParametricScript3D:
 *   glbNodeOverrides[].pbr  >  script mat(...)  >  layer-level pbr
 * The layer `pbr` is only a FALLBACK for parts that carry neither a script
 * `mat(...)` nor a matching `glbNodeOverrides[].pbr` (it used to clobber
 * per-part brass/copper/gold/chrome with one flat `brushed_steel`).
 */
/**
 * v0.14.9 (Fix 4b) — the ONE authority on ParametricScript3D material
 * precedence. Strict, documented order:
 *
 *   glbNodeOverrides[].pbr  >  script mat(...)  >  layer-level pbr  >  default
 *
 * Extracted so the regression test asserts the rule directly instead of
 * re-reading the shader/material plumbing.
 */
export function resolvePartMaterialSource(input: {
  hasNodePbr: boolean;
  hasScriptMat: boolean;
  hasLayerPbr: boolean;
}): 'node' | 'script' | 'layer' | 'default' {
  if (input.hasNodePbr) return 'node';
  if (input.hasScriptMat) return 'script';
  if (input.hasLayerPbr) return 'layer';
  return 'default';
}

function partMaterial(p: EvalResult['parts'][number], layer?: StageLayer, resolved?: ResolvedShading): THREE.Material {
  const m = p.material;
  const color = m?.color;
  const opacity = layer?.opacity ?? 1;
  // Any script `mat(...)` call — by name, colour or explicit knobs — outranks
  // the layer block, whether or not the name resolves to a known preset.
  const hasScriptMat = m != null;
  const hasNodePbr = Boolean(
    layer?.glbNodeOverrides?.some((o) => o.nodeName === p.name && o.pbr)
  );
  const materialSource = resolvePartMaterialSource({
    hasNodePbr,
    hasScriptMat,
    hasLayerPbr: Boolean(layer?.pbr),
  });
  // The layer `pbr` block is only a FALLBACK: it must never clobber a script
  // `mat(...)` or a per-node override.
  const applyLayerPbrFallback = materialSource === 'layer';
  // v0.14.6: MeshPhysicalMaterial so the SHARED proceduralPbr3d pipeline
  // applies here exactly as it does for every other assembly.
  // v0.14.9 (Fix 4b): strict order is node pbr > script mat() > layer pbr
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
  // The 21-name table lives in proceduralPbr3d (steel/gold/wood/…); the old
  // guard asked engine3d's 7 TEXTURE presets, so `mat("gold")` never applied.
  if (m?.name) applyProceduralPreset(mat, m.name);
  // v0.14.13: `applyProceduralPreset` alone never reached
  // `attachProceduralPbr`, so a preset-only `mat("brushed_steel")` kept a dead
  // `uPbrBrush` and rendered as a flat conductor with no satin grain at all.
  // Anisotropic satin presets (only brushed_steel today) opt into the
  // procedural program here, BEFORE the script's own colour/roughness knobs so
  // those knobs still win over the preset defaults.
  const scriptPreset = m?.name ? PROCEDURAL_PBR_PRESETS[m.name] : undefined;
  if (scriptPreset?.anisotropy !== undefined && m?.name) {
    applyZeroUvProceduralPbr(mat, {
      preset: m.name as NonNullable<PbrOverrides['preset']>,
      ...(m.roughness !== undefined ? { roughness: m.roughness } : {}),
      ...(m.metallic !== undefined ? { metalness: m.metallic } : {}),
    });
  }
  // Script-explicit knobs (mat(..., roughness = 0.28)) win over preset defaults.
  if (m?.color && m.color.length >= 3) mat.color.setRGB(m.color[0], m.color[1], m.color[2]);
  if (m?.metallic !== undefined) mat.metalness = m.metallic;
  if (m?.roughness !== undefined) mat.roughness = m.roughness;
  if (applyLayerPbrFallback && layer?.pbr) {
    applyPbrOverridesAndDarkCalibration(mat, mat.color, layer.pbr);
  }
  // v0.14.12 (Addendum 2): `mat("glass")` set `transmission = 1` but nothing
  // ever routed it, and `glbNodeOverrides[].pbr.transmission` did not survive
  // the schema at all — both read as completely opaque. Route through the
  // shared <= 0.25 gem fast-path / > 0.25 refractive hero-glass split.
  if (mat.transmission > 0) {
    applyTransmissionRouting(mat, mat.transmission, opacity);
  } else if (mat.transparent && mat.opacity >= 0.999) {
    // A translucent script material that never opted into transmission still
    // needs `transparent` to be honoured (opacity < 1 from the layer block).
    mat.transparent = opacity < 0.999;
  }
  // v0.17 PR2: Pillar-2 shading swap (cel/matte/technical + crease). The slot
  // key is stamped so the shared glbNodes pass never re-swaps, and the
  // material is marked private for sharing/batch rules below.
  if (resolved && shadingNeedsMaterial(resolved)) {
    const colorHex = `#${mat.color.getHexString()}`;
    const applied = applyShadingToMaterial(mat, resolved, (mode) =>
      buildCelMaterial(mode, {
        colorHex,
        opacity: mat.opacity,
        cel: resolved.cel,
        rimStrength: resolved.rimStrength,
        shadowTintHex: resolved.shadowTintHex,
        doubleSided: mat.side === THREE.DoubleSide,
      }),
    );
    if (applied.base !== mat) mat.dispose();
    const effective = applied.base;
    const eud = effective.userData as Record<string, unknown>;
    eud.m2mShadingKey = shadingSlotKey(resolved);
    eud.m2mShadingIsolated = true;
    return effective;
  }
  return mat;
}

/**
 * Build the named-node group for a compiled script. The whole group is
 * uniformly fitted to a unit max-extent (Stage convention) WITHOUT breaking
 * relative part placement; mesh.name = part name for glbNodeOverrides.
 */
export interface ParametricBuildOpts {
  coordinateSpace?: 'stageNormalized' | 'worldMeters';
  /** v0.17 PR2: beat / Skill shading cascade rungs. */
  beatShading?: ShadingCascadeInputs['beat'];
  skillShading?: ShadingCascadeInputs['skill'];
}

export function buildParametricGroup(compiled: CompiledParametric, layer?: StageLayer, opts?: ParametricBuildOpts): THREE.Group {
  const group = new THREE.Group();
  group.name = 'parametric-script3d';
  if (!compiled.ok || compiled.parts.length === 0) {
    group.userData.parametricError =
      compiled.errors[0]?.message ?? 'parametric script produced no parts';
    return group;
  }

  interface BuiltPart {
    part: (typeof compiled.parts)[number];
    geo: THREE.BufferGeometry;
    material: THREE.Material;
    /** v0.17 PR2: effective resolved shading for this slot. */
    shading?: ResolvedShading;
    /** v0.17 PR2: material keyframes in effect (override > layer). */
    keyframed: boolean;
    /** World-space max extent BEFORE the unit fit (for the micro-part rule). */
    rawExtent: number;
    instances?: Float32Array;
    micro: boolean;
  }

  const overrideByName = new Map((layer?.glbNodeOverrides ?? []).map((o) => [o.nodeName, o]));
  const built: BuiltPart[] = [];
  for (const p of compiled.parts) {
    const smoothDeg = p.smoothDeg ?? SMOOTH_ANGLE_DEFAULT_DEG;
    const source = p.instanceBase ?? p.mesh;
    const shaded = shade(source, smoothDeg);
    const sp = shaded.positions;
    const sn = shaded.normals;
    const posOut = new Float32Array(sp.length);
    const nrmOut = new Float32Array(sn.length);
    for (let i = 0; i < sp.length; i += 3) {
      // Part 0.1 (W3-G0): bake the Z-up -> Y-up rotation (-90 deg X,
      // det +1 so winding is preserved) BEFORE the uniform max-extent fit.
      posOut[i] = sp[i];
      posOut[i + 1] = sp[i + 2];
      posOut[i + 2] = -sp[i + 1];
      // Same rotation on the normals (orthonormal => already unit length).
      nrmOut[i] = sn[i];
      nrmOut[i + 1] = sn[i + 2];
      nrmOut[i + 2] = -sn[i + 1];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrmOut, 3));
    geo.setIndex(new THREE.BufferAttribute(shaded.indices, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const partOverride = overrideByName.get(p.name);
    const resolved = resolveShadingCascade({
      part: partOverride ?? null,
      layer: layer ?? null,
      beat: opts?.beatShading ?? null,
      skill: opts?.skillShading ?? null,
    });
    const material = partMaterial(p, layer, resolved);
    built.push({
      part: p,
      geo,
      material,
      shading: resolved,
      keyframed: hasMaterialKeyframes(partOverride?.materialKeyframes ?? layer?.materialKeyframes),
      rawExtent: geo.boundingBox ? geo.boundingBox.getSize(new THREE.Vector3()).length() : 0,
      instances: p.instanceMatrices,
      micro: false,
    });
  }

  // ---- Wave 3B §2: micro-part rule (shadow skip + no transmission pass) ----
  // The unit fit normalises the whole assembly's largest extent to 1, so a part
  // under 2.5% of that is a micro-part: it cannot cast a readable shadow and a
  // transmission re-render for it costs a whole extra pass for nothing.
  const maxRaw = built.reduce((acc, b) => Math.max(acc, b.rawExtent), 1e-9);
  for (const b of built) {
    b.micro = b.rawExtent / maxRaw < MICRO_PART_RATIO;
    const bPhys = b.material as THREE.MeshPhysicalMaterial;
    if (b.micro && bPhys.isMeshPhysicalMaterial && bPhys.transmission > 0) {
      // v0.14.12 (Addendum 2): the old rule assigned `transmission = 0`, which
      // kept the Wave 3B perf win (no second scene pass) but rendered every
      // micro glass/ruby part as opaque plastic. The gem fast-path keeps the
      // no-pass cost AND stays translucent.
      applyLowTransmissionGem(bPhys, Math.min(bPhys.transmission, LOW_TRANSMISSION_MAX), bPhys.opacity);
    }
  }

  // ---- Wave 3B §2: share identical materials (one state change per group) ----
  const bySignature = new Map<string, THREE.Material>();
  for (const b of built) {
    // Procedural-PBR materials carry a PER-GEOMETRY bbox uniform, so they can
    // never be shared across parts with different boxes. v0.17 PR2: shaded,
    // keyframed, and cutaway-targeted slots likewise stay private — the
    // shared glbNodes pass writes per-slot state onto them.
    if (!isShareableMaterial(b.material as THREE.MeshPhysicalMaterial)) continue;
    if ((b.material.userData as Record<string, unknown>).m2mShadingKey !== undefined) continue;
    if (b.keyframed) continue;
    if (cutawayTargetsPart(layer?.cutaway3d, b.part.name)) continue;
    const sig = materialSignature(b.material);
    const shared = bySignature.get(sig);
    if (shared) b.material = shared;
    else bySignature.set(sig, b.material);
  }

  // ---- Wave 3B §2: same-material rigid parts collapse into ONE BatchedMesh ----
  const overrideNames = new Set((layer?.glbNodeOverrides ?? []).map((o) => o.nodeName));
  // v0.14.12 (Addendum 3): parts that belong to a glbNodeOverrides-targeted
  // `group(...)` must stay individual meshes — a BatchedMesh would swallow
  // them into a node the override can never address.
  const authoredGroupPaths = new Set(
    (compiled.scene?.groups ?? []).map((g) => g.path).filter((path) => typeof path === 'string' && path.length > 0)
  );
  const overriddenGroupMembers = new Set<string>();
  for (const spec of compiled.scene?.groups ?? []) {
    if (!authoredGroupPaths.has(spec.path) || !overrideNames.has(spec.path)) continue;
    for (const member of spec.parts) overriddenGroupMembers.add(member);
  }
  const batchable = built.filter(
    (b) =>
      !b.instances &&
      !overrideNames.has(b.part.name) &&
      !overriddenGroupMembers.has(b.part.name) &&
      !b.keyframed &&
      !cutawayTargetsPart(layer?.cutaway3d, b.part.name) &&
      !(b.shading && edgeNeedsHull(b.shading.edge)) &&
      isShareableMaterial(b.material as THREE.MeshPhysicalMaterial)
  );
  const batches = planPartBatches(batchable.map((b) => materialSignature(b.material)));
  const batchedSet = new Set<BuiltPart>();
  for (const indices of batches) {
    if (indices.length < MIN_BATCH_PARTS) continue;
    const members = indices.map((i) => batchable[i]);
    const batch = createParametricBatch(
      members.map((m) => ({
        name: m.part.name,
        geo: m.geo,
        material: m.material,
        castShadow: !m.micro && (layer?.castShadow3d ?? true),
        receiveShadow: layer?.castShadow3d ?? true,
      }))
    );
    if (!batch) continue;
    for (const m of members) batchedSet.add(m);
    group.add(batch);
  }

  for (const b of built) {
    if (batchedSet.has(b)) continue;
    let mesh: THREE.Mesh;
    if (b.instances) {
      // Wave 3B §2: `array` / `radial` draw the base solid N times as one
      // InstancedMesh instead of N merged triangles in a single draw.
      mesh = createParametricInstances(b.geo, b.material, b.instances);
    } else {
      mesh = new THREE.Mesh(b.geo, b.material);
    }
    mesh.name = b.part.name; // G5: glbNodeOverrides explode/spin target
    const micro = b.micro;
    mesh.castShadow = micro ? false : layer?.castShadow3d ?? true;
    mesh.receiveShadow = layer?.castShadow3d ?? true;
    mesh.userData.partMaterial = b.part.material?.name ?? null;
    mesh.userData.smoothDeg = b.part.smoothDeg;
    mesh.userData.microPart = micro;
    // spec 2.4 q-space bounds for zero-UV procedural PBR (no-op without pbr).
    updateProceduralPbrBounds(b.material as THREE.MeshPhysicalMaterial, b.geo);
    // v0.14.13: parametric geometry has no `uv`, so three cannot build a
    // tangent frame for `anisotropy` — the degenerate frame made
    // `D_GGX_Anisotropic` divide by zero and painted every brushed part with
    // 1-bit black/white static. The procedural brush supplies the satin now.
    disableAnisotropyWithoutUv(b.material as THREE.MeshPhysicalMaterial, b.geo);
    group.add(mesh);
  }

  // ---- v0.14.12 (Addendum 3): `group(path, members, pivot)` containers ----
  // The script records these on `scene.groups`, but the builder flattened every
  // part straight onto the root, so `getObjectByName(path)` never found the
  // assembly and `glbNodeOverrides` naming a group was a silent no-op —
  // `explodeProgress` froze the whole group at rest pose. Build the real
  // THREE.Group containers now that every part mesh exists and is named.
  const authoredGroups = (compiled.scene?.groups ?? []).filter(
    (spec) => typeof spec.path === 'string' && spec.path.length > 0
  );
  if (authoredGroups.length > 0) {
    const topLevelByName = new Map<string, THREE.Object3D>();
    for (const child of [...group.children]) {
      if (child.name) topLevelByName.set(child.name, child);
    }
    for (const spec of authoredGroups) {
      const container = new THREE.Group();
      container.name = spec.path;
      if (Array.isArray(spec.pivot) && spec.pivot.length >= 3) {
        // Script space is Z-up; the bake above is (x, y, z) -> (x, z, -y).
        // Store the BAKED pivot so rest-pose spin/explode turn about the
        // authored point instead of the assembly origin.
        container.userData.parametricGroupPivot = [spec.pivot[0], spec.pivot[2], -spec.pivot[1]];
      }
      for (const member of spec.parts) {
        const node = topLevelByName.get(member);
        // Identity local transforms, so reparenting cannot move the part.
        if (node) container.add(node);
      }
      if (container.children.length > 0) group.add(container);
    }
  }

  // uniform fit: max extent -> 1, centred on the origin (unit-box convention).
  // v0.15.02: in a `worldMeters` beat the script's coordinates ARE metres —
  // skip the fit entirely (no scale, no re-centring, no m2mUnitFitScale tag,
  // so glbNodeOverrides apply at authored-metre scale). The placement solver
  // still owns any uniform worldScaleMeters scale.
  const worldMeters = opts?.coordinateSpace === 'worldMeters';
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const maxExtent = Math.max(size.x, size.y, size.z, 1e-9);
  const s = worldMeters ? 1 : 1 / maxExtent;
  const center = box.getCenter(new THREE.Vector3());
  if (!worldMeters) {
    group.scale.setScalar(s);
    // v0.14.14: the fit above is what makes the model read as a 1-unit box, but
    // it also multiplies every authored translation under this root by `s`.
    // Record it so `applyGlbNodeOverrides` can divide frame-local part deltas
    // (explode offsets, `pos*` keyframes) back out — see glbNodes.ts.
    group.userData.m2mUnitFitScale = s;
    group.position.set(-center.x * s, -center.y * s, -center.z * s);
  } else {
    group.userData.m2mWorldMeters = true;
  }
  group.userData.parametricParts = [
    ...compiled.parts.map((p) => p.name),
    ...authoredGroups.map((spec) => spec.path),
  ];
  group.userData.parametricWarnings = compiled.warnings;
  group.userData.parametricIssues = compiled.issues;
  // ---- v0.14.13: node-override lookup + one-shot rest-pose capture ----
  // `glbNodeOverrides` must resolve BOTH the named part meshes and the
  // `group(path, …)` containers under their exact authored path. An explicit
  // index beats `getObjectByName` (first traversal match) and makes the
  // container registration verifiable.
  const nodeIndex = new Map<string, THREE.Object3D>();
  group.traverse((obj) => {
    if (obj !== group && obj.name) nodeIndex.set(obj.name, obj);
  });
  group.userData.m2mNodeIndex = nodeIndex;
  // Rest pose is cached ONCE, after the Z-up -> Y-up bake and the uniform
  // max-extent-1 fit above. Capturing lazily on the first frame instead meant
  // that mounting the Stage on a frame where `explodeProgress` was already 1
  // (a seek to t = 16.5s, or an export range that starts mid-timeline) froze
  // the EXPLODED pose as "rest" and every later frame looked sealed.
  primeGlbRestCache(group);
  return group;
}

/**
 * Sync Stage entry: cache hit -> built group; miss -> kick the lazy compile
 * and return a pending (empty) group. The signature flip on completion
 * triggers the rebuild.
 */
export function buildParametricGroupFromLayer(layer: StageLayer, opts?: ParametricBuildOpts): THREE.Group {
  const script = layer.parametricScript3d ?? '';
  const hit = peekParametric(script);
  if (hit) return buildParametricGroup(hit, layer, opts);
  void compileParametric(script);
  const pending = new THREE.Group();
  pending.name = 'parametric-script3d-pending';
  pending.userData.parametricPending = true;
  return pending;
}
