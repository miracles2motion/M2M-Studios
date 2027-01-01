/**
 * Macro 3D Phase 2 (v0.13.6) — declarative named sub-mesh control for
 * uploaded `CustomGlb` models (proposal Pillar 5.2).
 *
 * Determinism law: every overridden node's transform is recomputed each frame
 * from its CACHED REST pose (captured once, before any mixer influence) plus
 * pure deltas — `rest + oscillate + explode + keyframes`, rotation composed
 * as absolute Euler (rest + deltas) then post-multiplied by the explode tumble
 * and gear-coupling quaternions. Nothing is accumulated across frames, so
 * scrubs, loops, Storyboard PNG and MP4 export are seek-identical.
 *
 * The wrapper's normalization scale/center is computed at load from the rest
 * pose only (see uploadedGlb.ts), so exploding sub-meshes never rescales or
 * shifts the whole model.
 */
import * as THREE from 'three';
import type {
  CelShadingConfig,
  Cutaway3d,
  EdgeStyle,
  GlbNodeOverride,
  MaterialKeyframe,
  PbrOverrides,
  ShadingMode,
} from '../../types/motionDoc';
import {
  applyMaterialKeyframeState,
  attachCreaseEdgePatch,
  buildCelMaterial,
  createEdgeHullMesh,
  edgeNeedsHull,
  evaluateMaterialKeyframes,
  layerHasShadingSurface,
  resolveShadingCascade,
  shadingNeedsMaterial,
  shadingSlotKey,
  type ShadingCascadeInputs,
} from './shading3d';
import { attachCutawayToMaterial, cutawayEnabled, cutawayTargetsPart, type CutawayBinding } from './cutaway3d';
import { coupledRotationRad, partExplodePose, samplePartKeyframes } from './partKinematics';
import { evaluateOscillateWave } from './proceduralForeground3d';
import {
  LOW_TRANSMISSION_MAX,
  applyPbrOverridesAndDarkCalibration,
  disableAnisotropyWithoutUv,
} from './materials3d';

export interface GlbOverrideControls {
  /** Layer-level exploded-assembly driver (0..1); each override's `explode` config is gated by it. */
  explodeProgress?: number;
  glbNodeOverrides?: readonly GlbNodeOverride[];
  /** v0.17 PR2: layer-level shading rung (node fields override per-field). */
  shadingMode?: ShadingMode;
  celConfig?: CelShadingConfig;
  edgeStyle?: EdgeStyle;
  materialKeyframes?: readonly MaterialKeyframe[];
  cutaway3d?: Cutaway3d;
  /** v0.17 PR2: beat / Skill cascade rungs threaded by the hosts. */
  beatShading?: ShadingCascadeInputs['beat'];
  skillShading?: ShadingCascadeInputs['skill'];
}

interface RestMaterial {
  mat: THREE.Material;
  /** v0.17 PR2: owning mesh + slot index (material arrays) for shading swaps. */
  mesh: THREE.Mesh;
  index: number;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
}

interface RestNode {
  node: THREE.Object3D;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  euler: THREE.Euler;
  scale: THREE.Vector3;
  visible: boolean;
  materials: RestMaterial[];
  /**
   * v0.14.9 (Fix 4): rest-pose bounding-box centre in the node's OWN local
   * frame. Bob's kernel bakes `at=(...)` into the vertices (mesh origin stays
   * at 0,0,0), so rotating the node directly orbits the part around the
   * assembly origin instead of spinning it in place. `null` when the node has
   * no geometry (nothing to pivot around).
   */
  spinPivot: THREE.Vector3 | null;
  /**
   * v0.14.13: the `pbr` block the materials were collected with. Rest POSE is
   * captured once (at build time, after the Z-up -> Y-up bake and the uniform
   * unit fit), but materials are (re)collected whenever the node override's
   * `pbr` differs — priming the cache must not freeze a pbr-less snapshot.
   */
  pbr?: PbrOverrides;
  /** v0.14.13: false while `materials` is still an unprimed empty list. */
  materialsCollected?: boolean;
  /** v0.14.13: authored `Object3D.renderOrder`, restored after a blend. */
  baseRenderOrder: number;
}

const rotScratch = new THREE.Euler();
const quatScratch = new THREE.Quaternion();
const axisScratch = new THREE.Vector3();
const fallbackColor = new THREE.Color(1, 1, 1);
const pivotScratch = new THREE.Vector3();
const scaledPivotScratch = new THREE.Vector3();
const pivotBox = new THREE.Box3();
const pivotMatrix = new THREE.Matrix4();
const pivotInv = new THREE.Matrix4();

/**
 * Rest-pose bounding-box centre of `node` expressed in `node`'s local frame
 * (geometry offsets baked into vertices included). Computed once and cached
 * with the rest pose, so scrubbing never re-measures the subtree.
 */
function localBoundsCenter(node: THREE.Object3D): THREE.Vector3 | null {
  // v0.14.12 (Addendum 3): `group(path, members, pivot=(x, y, z))` authors the
  // spin/explode centre explicitly (already Z-up -> Y-up baked by the
  // parametric builder). It wins over the measured bounds centre.
  const authored = node.userData?.parametricGroupPivot as number[] | undefined;
  if (Array.isArray(authored) && authored.length >= 3 && authored.every((v) => Number.isFinite(v))) {
    return new THREE.Vector3(authored[0], authored[1], authored[2]);
  }
  node.updateWorldMatrix(true, false);
  pivotInv.copy(node.matrixWorld).invert();
  pivotBox.makeEmpty();
  let found = false;
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    if (!bb || bb.isEmpty()) return;
    child.updateWorldMatrix(true, false);
    pivotMatrix.multiplyMatrices(pivotInv, child.matrixWorld);
    pivotBox.union(bb.clone().applyMatrix4(pivotMatrix));
    found = true;
  });
  if (!found || pivotBox.isEmpty()) return null;
  const center = pivotBox.getCenter(new THREE.Vector3());
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y) || !Number.isFinite(center.z)) return null;
  return center;
}

function collectMaterials(node: THREE.Object3D, pbr?: PbrOverrides): RestMaterial[] {
  const out: RestMaterial[] = [];
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of list) {
      // Proposal 5.2: node `pbr` reuses the Phase 1 advanced PbrOverride set.
      // Applied exactly once at rest-cache time (authored values are static).
      if (pbr && (mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
        const physical = mat as THREE.MeshPhysicalMaterial;
        applyPbrOverridesAndDarkCalibration(physical, physical.color ?? fallbackColor, pbr);
      }
      // v0.14.13: a brushed/anisotropic material on UV-less geometry blows up
      // in `D_GGX_Anisotropic` (see materials3d.disableAnisotropyWithoutUv).
      if ((mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
        disableAnisotropyWithoutUv(mat as THREE.MeshPhysicalMaterial, (child as THREE.Mesh).geometry);
      }
      out.push({
        mat,
        mesh: child as THREE.Mesh,
        index: list.indexOf(mat),
        baseOpacity: mat.opacity,
        baseTransparent: mat.transparent,
        baseDepthWrite: mat.depthWrite,
      });
    }
  });
  return out;
}

/** v0.14.13: true when `obj` is still attached under `root`. */
function reachableFrom(root: THREE.Object3D, obj: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur === root) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * v0.14.13: exact-name lookup for `glbNodeOverrides`. `buildParametricGroup`
 * registers EVERY named node — the part meshes AND the `group(path, …)`
 * containers — in `userData.m2mNodeIndex`, so group assemblies resolve under
 * their authored path just like mesh leaves. Reachability is re-checked so a
 * rebuilt subtree can never hand back a detached object.
 */
function resolveOverrideNode(model: THREE.Object3D, name: string): THREE.Object3D | undefined {
  const index = model.userData.m2mNodeIndex as Map<string, THREE.Object3D> | undefined;
  const hit = index?.get(name);
  if (hit && reachableFrom(model, hit)) return hit;
  return model.getObjectByName(name);
}

/** Rest-pose snapshot (transform + bounds pivot); materials are filled later. */
function restEntryFor(node: THREE.Object3D): RestNode {
  return {
    node,
    position: node.position.clone(),
    quaternion: node.quaternion.clone(),
    euler: new THREE.Euler().setFromQuaternion(node.quaternion, node.rotation.order),
    scale: node.scale.clone(),
    visible: node.visible,
    materials: [],
    spinPivot: localBoundsCenter(node),
    materialsCollected: false,
    baseRenderOrder: node.renderOrder,
  };
}

function cacheRestNodes(
  model: THREE.Object3D,
  overrides: readonly GlbNodeOverride[],
  cache: Map<string, RestNode | null> = new Map<string, RestNode | null>(),
): Map<string, RestNode | null> {
  for (const override of overrides) {
    const cached = cache.get(override.nodeName);
    if (cached === null) continue; // known missing name
    const node =
      cached && reachableFrom(model, cached.node) ? cached.node : resolveOverrideNode(model, override.nodeName);
    // Node names come from the uploaded binary / the script; a missing name is
    // a no-op (exact-name lookup — documented in the spec).
    if (!node) {
      cache.set(override.nodeName, null);
      continue;
    }
    const entry = cached ?? restEntryFor(node);
    // Materials are keyed by the `pbr` block that produced them: a cache that
    // was primed at build time (no pbr known yet) must not freeze a pbr-less
    // snapshot, and an authored pbr edit must re-apply.
    if (!entry.materialsCollected || entry.pbr !== override.pbr) {
      entry.materials = collectMaterials(node, override.pbr);
      entry.pbr = override.pbr;
      entry.materialsCollected = true;
    }
    if (!cached) cache.set(override.nodeName, entry);
  }
  model.userData.glbRestCache = cache;
  return cache;
}

/**
 * v0.14.13: capture the rest pose for EVERY named node in the tree — part
 * meshes and `group(path, …)` containers alike — at build time, i.e. after the
 * Z-up -> Y-up bake and the uniform max-extent-1 fit. Capturing lazily on the
 * first frame instead meant that mounting the Stage on a frame where
 * `explodeProgress` was already 1 (a seek to t = 16.5s, or an export range
 * starting mid-timeline) froze the EXPLODED pose as "rest", so every later
 * frame recomputed `rest + delta` from a wrong baseline and the assembly read
 * as sealed for the whole timeline. Materials stay uncollected here: they are
 * filled on the first `applyGlbNodeOverrides`, the first moment the node's
 * `pbr` block is known.
 */
export function primeGlbRestCache(model: THREE.Object3D): void {
  const cache =
    (model.userData.glbRestCache as Map<string, RestNode | null> | undefined) ??
    new Map<string, RestNode | null>();
  model.traverse((obj) => {
    if (obj === model || !obj.name || cache.has(obj.name)) return;
    cache.set(obj.name, restEntryFor(obj));
  });
  model.userData.glbRestCache = cache;
}

/**
 * v0.14.14 — accumulated parametric unit-fit between `model` (the layer group)
 * and `node`.
 *
 * `buildParametricGroup` normalises a script to a 1-unit box by scaling its
 * root (`scale = 1 / maxExtent`, tagged `m2mUnitFitScale`). Anything authored
 * against that unit-box — an `explode.offset`, a `pos*` keyframe — has to be
 * divided by that factor before it is written into `node.position`, or the fit
 * shrinks it (a Caliber 02 `crystal_assy = +0.88` landed as 1.6 % of the model
 * and the watch never opened). Only the tagged fit counts, so CustomGlb
 * wrappers (which scale their own group to a fixed 1.85 units) and Group3D
 * keep their shipped behaviour.
 */
function unitFitScale(model: THREE.Object3D, node: THREE.Object3D): number {
  let fit = 1;
  let cur: THREE.Object3D | null = node.parent;
  while (cur && cur !== model) {
    const tagged = cur.userData?.m2mUnitFitScale;
    if (typeof tagged === 'number' && Number.isFinite(tagged) && tagged > 0) fit *= tagged;
    cur = cur.parent;
  }
  return fit;
}

interface MeshShadingFrame {
  keyframes?: readonly MaterialKeyframe[];
  cutaway: Cutaway3d | null;
  progress01: number;
  nodeName: string;
}

/**
 * v0.17 PR2: one-time shading touch for a mesh's material slot(s) — clone for
 * isolation, cel-class swap once per slot key, crease patch once, hull once.
 * Shared materials (sceneBridge sharing, GLB clone cache) are never mutated
 * in place; skinned meshes skip the hull (a rigid shell cannot follow bones).
 */
function touchMeshShading(mesh: THREE.Mesh, resolved: ReturnType<typeof resolveShadingCascade>): void {
  // Default PBR + no edge: nothing to touch — never clone or disturb the
  // collected rest materials (authored shading changes rebuild via signature).
  if (!shadingNeedsMaterial(resolved)) return;
  const isArray = Array.isArray(mesh.material);
  const slots: THREE.Material[] = isArray ? [...(mesh.material as THREE.Material[])] : [mesh.material as THREE.Material];
  if (slots.some((m) => !m)) return;
  const key = shadingSlotKey(resolved);
  let changed = false;
  const out = slots.map((slot) => {
    let mat = slot;
    if ((mat.userData as Record<string, unknown>).m2mShadingKey !== key) {
      const isolated = mat.clone();
      const baseColor = (isolated as THREE.MeshStandardMaterial).color;
      const colorHex = baseColor && typeof baseColor.getHexString === 'function' ? `#${baseColor.getHexString()}` : '#ffffff';
      let effective: THREE.Material = isolated;
      const mode = resolved.mode;
      if (mode === 'celQuantized' || mode === 'matteClay' || mode === 'technicalFlat') {
        effective = buildCelMaterial(mode, {
          colorHex,
          opacity: isolated.opacity,
          cel: resolved.cel,
          rimStrength: resolved.rimStrength,
          shadowTintHex: resolved.shadowTintHex,
          doubleSided: isolated.side === THREE.DoubleSide,
        });
        const srcStd = isolated as THREE.MeshStandardMaterial;
        const effStd = effective as THREE.MeshStandardMaterial;
        if ('emissive' in effStd && effStd.emissive && 'emissive' in srcStd && srcStd.emissive) {
          effStd.emissive.copy(srcStd.emissive);
          effStd.emissiveIntensity = srcStd.emissiveIntensity;
        }
        isolated.dispose();
      }
      const eud = effective.userData as Record<string, unknown>;
      eud.m2mShadingKey = key;
      eud.m2mShadingIsolated = true;
      mat = effective;
      changed = true;
    }
    const edge = resolved.edge;
    if (
      (edge.mode === 'crease' || edge.mode === 'creaseAndHull') &&
      !(mat.userData as Record<string, unknown>).m2mCreasePatched
    ) {
      attachCreaseEdgePatch(mat as THREE.MeshStandardMaterial, edge);
      (mat.userData as Record<string, unknown>).m2mCreasePatched = true;
    }
    return mat;
  });
  if (changed || isArray) mesh.material = isArray ? out : out[0];
  if (
    edgeNeedsHull(resolved.edge) &&
    !(mesh as THREE.SkinnedMesh).isSkinnedMesh &&
    !(mesh as THREE.InstancedMesh).isInstancedMesh
  ) {
    const hud = mesh.userData as Record<string, unknown>;
    if (hud.m2mHullKey !== key) {
      hud.m2mHullKey = key;
      const geo = mesh.geometry;
      if (geo) {
        if (!geo.boundingBox) geo.computeBoundingBox();
        const bb = geo.boundingBox;
        const size = bb && !bb.isEmpty() ? bb.getSize(new THREE.Vector3()) : new THREE.Vector3(1, 1, 1);
        const hull = createEdgeHullMesh(geo, resolved.edge, Math.max(size.x, size.y, size.z, 1e-4));
        mesh.add(hull);
      }
    }
  }
}

/**
 * v0.17 PR2: per-frame shading writes for a mesh — material keyframes (after
 * the override opacity loop, so authored material animation wins) and the
 * cutaway plane advance. Keyframed slots clone first when not yet isolated.
 */
function writeMeshShadingFrame(mesh: THREE.Mesh, frame: MeshShadingFrame): void {
  const isArray = Array.isArray(mesh.material);
  const slots: THREE.Material[] = isArray ? [...(mesh.material as THREE.Material[])] : [mesh.material as THREE.Material];
  if (slots.some((m) => !m)) return;
  let changed = false;
  const out = slots.map((slot) => {
    let mat = slot;
    const hasKf = Boolean(frame.keyframes && frame.keyframes.length > 0);
    if (hasKf && !(mat.userData as Record<string, unknown>).m2mShadingIsolated) {
      mat = mat.clone();
      (mat.userData as Record<string, unknown>).m2mShadingIsolated = true;
      changed = true;
    }
    if (hasKf) {
      applyMaterialKeyframeState(mat, evaluateMaterialKeyframes(frame.keyframes, frame.progress01));
    }
    if (frame.cutaway && cutawayTargetsPart(frame.cutaway, frame.nodeName)) {
      let binding = (mat.userData as Record<string, unknown>).m2mCutawayBinding as CutawayBinding | undefined;
      if (!binding) {
        binding = attachCutawayToMaterial(mat, frame.cutaway);
        (mat.userData as Record<string, unknown>).m2mCutawayBinding = binding;
      }
      binding.setProgress(frame.progress01);
    }
    return mat;
  });
  if (changed) mesh.material = isArray ? out : out[0];
}

/** v0.17 PR2: layer-level shading defaults for every mesh (node loop refines). */
function applyLayerShadingDefaults(model: THREE.Object3D, controls: GlbOverrideControls, beatProgress: number): void {
  const resolved = resolveShadingCascade({ layer: controls, beat: controls.beatShading ?? null, skill: controls.skillShading ?? null });
  const cutaway = cutawayEnabled(controls.cutaway3d) ? controls.cutaway3d! : null;
  const meshes: THREE.Mesh[] = [];
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.material) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    touchMeshShading(mesh, resolved);
    writeMeshShadingFrame(mesh, {
      keyframes: controls.materialKeyframes,
      cutaway,
      progress01: beatProgress,
      nodeName: mesh.name,
    });
  }
}

/**
 * Applies every `glbNodeOverrides[]` entry for the current frame. Must run
 * AFTER the AnimationMixer seek so authored overrides win over clip poses on
 * the nodes they name (unoverridden nodes keep the mixer pose).
 */
export function applyGlbNodeOverrides(
  model: THREE.Object3D,
  controls: GlbOverrideControls,
  localSec: number,
  beatProgress = 0,
): void {
  const overrides = controls.glbNodeOverrides;
  const layerShaded = layerHasShadingSurface(controls);
  if (!overrides?.length && !layerShaded) return;
  // v0.17 PR2: layer-level shading defaults run first; the per-node loop
  // below refines slots that carry node overrides.
  if (layerShaded) applyLayerShadingDefaults(model, controls, beatProgress);
  if (!overrides?.length) return;
  let cache = model.userData.glbRestCache as Map<string, RestNode | null> | undefined;
  if (!cache) {
    cache = cacheRestNodes(model, overrides);
  } else {
    // Lazy fill: an override naming a node not seen at first evaluation gets
    // its rest transform cached on demand (production rebuilds on authored
    // changes via the layer signature; this keeps same-instance edits safe).
    // v0.14.13: entries primed by `primeGlbRestCache` at build time carry the
    // POSE but no materials yet — the node's `pbr` block is only known here,
    // so they must be collected (or re-collected after a pbr edit) too.
    const pending = overrides.filter((override) => {
      const entry = cache!.get(override.nodeName);
      if (!entry) return true; // never seen
      if (entry === null) return false; // known missing name
      return !entry.materialsCollected || entry.pbr !== override.pbr;
    });
    if (pending.length) cacheRestNodes(model, pending, cache);
  }
  const explodeProgress = controls.explodeProgress ?? 0;

  // Sibling lookup for gear coupling (validated at schema level; map keeps it O(1)).
  const byName = new Map<string, GlbNodeOverride>();
  for (const override of overrides) byName.set(override.nodeName, override);

  for (const override of overrides) {
    const rest = cache.get(override.nodeName);
    if (!rest) continue;
    const { node } = rest;
    const osc = override.oscillate;
    const w = osc
      ? evaluateOscillateWave(localSec * osc.speed + (osc.phaseOffset ?? 0), osc.waveShape ?? 'sine', osc.powerRatio ?? 0.35)
      : 0;
    const ex = partExplodePose(override.explode, explodeProgress);
    const kf = samplePartKeyframes(override.motionKeyframes, localSec);

    // Scale: rest × oscillation pulse × keyframed scale × explode scale.
    const sMul = (1 + w * (osc?.ampScale ?? 0)) * (kf?.scale ?? 1) * ex.scale;

    // Rotation: absolute Euler (rest + deltas), then explode tumble + coupling.
    const axis = override.spinAxis ?? 'y';
    const spinTotal = ((override.spinSpeed ?? 0) + (kf?.spinSpeed ?? 0)) * localSec;
    const rx = rest.euler.x + THREE.MathUtils.degToRad(w * (osc?.ampRotX ?? 0) + (kf?.rotX ?? 0)) + (axis === 'x' ? spinTotal : 0);
    const ry = rest.euler.y + THREE.MathUtils.degToRad(w * (osc?.ampRotY ?? 0) + (kf?.rotY ?? 0)) + (axis === 'y' ? spinTotal : 0);
    const rz = rest.euler.z + THREE.MathUtils.degToRad(w * (osc?.ampRotZ ?? 0) + (kf?.rotZ ?? 0)) + (axis === 'z' ? spinTotal : 0);
    rotScratch.set(rx, ry, rz, node.rotation.order);
    quatScratch.setFromEuler(rotScratch);
    if (ex.rotRad !== 0) {
      axisScratch.set(ex.rotAxis[0], ex.rotAxis[1], ex.rotAxis[2]);
      quatScratch.multiply(new THREE.Quaternion().setFromAxisAngle(axisScratch, ex.rotRad));
    }
    if (override.coupledToPartId) {
      const parent = byName.get(override.coupledToPartId);
      if (parent) {
        const [cx, cy, cz] = coupledRotationRad(
          { motionKeyframes: parent.motionKeyframes, gearRatio: override.gearRatio ?? 1, couplingAxis: 'y' },
          localSec,
        );
        if (cx !== 0 || cy !== 0 || cz !== 0) {
          quatScratch.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(cx, cy, cz)));
        }
      }
    }
    node.quaternion.copy(quatScratch);

    // v0.14.9 (Fix 4): spin around the node's OWN rest-pose bounds centre.
    // Position = rest + deltas + (pivot - R·S·pivot), so the baked-vertex
    // geometry rotates in place instead of orbiting the assembly origin.
    // A node that is already pivot-centred (explicit group(..., pivot=...))
    // has spinPivot ≈ 0 and is untouched.
    const pivot = rest.spinPivot;
    // v0.14.14: authored part translations are measured against the fitted
    // unit-box the layer promises ("authored part coordinates/scale remain
    // relative to one another"). `group()` containers sit BELOW the parametric
    // root's uniform `1 / maxExtent` fit, so adding an authored
    // `crystal_assy = +0.88` straight into `node.position` was multiplied by
    // ~1/55 and read as a 1.6 % nudge — every assembly stayed sealed at rest.
    // Dividing the frame-local deltas back out puts them at full authored size
    // in the layer frame. `rest.position` already lives in this local frame, so
    // it is left alone.
    const fit = unitFitScale(model, node);
    node.position.set(
      rest.position.x + (w * (osc?.ampX ?? 0) + ex.offset[0] + (kf?.posX ?? 0)) / fit,
      rest.position.y + (w * (osc?.ampY ?? 0) + ex.offset[1] + (kf?.posY ?? 0)) / fit,
      rest.position.z + (w * (osc?.ampZ ?? 0) + ex.offset[2] + (kf?.posZ ?? 0)) / fit,
    );
    if (pivot) {
      scaledPivotScratch.set(
        pivot.x * rest.scale.x * sMul,
        pivot.y * rest.scale.y * sMul,
        pivot.z * rest.scale.z * sMul
      );
      pivotScratch.copy(scaledPivotScratch).applyQuaternion(quatScratch);
      node.position.set(
        node.position.x + (scaledPivotScratch.x - pivotScratch.x),
        node.position.y + (scaledPivotScratch.y - pivotScratch.y),
        node.position.z + (scaledPivotScratch.z - pivotScratch.z)
      );
    }
    node.scale.set(rest.scale.x * sMul, rest.scale.y * sMul, rest.scale.z * sMul);

    // v0.17 PR2: node shading touch (clone/swap/patch/hull once per slot key).
    const nodeResolved = resolveShadingCascade({
      part: override,
      layer: controls,
      beat: controls.beatShading ?? null,
      skill: controls.skillShading ?? null,
    });
    const nodeKeyframes =
      override.materialKeyframes && override.materialKeyframes.length > 0
        ? override.materialKeyframes
        : controls.materialKeyframes;
    const nodeCutaway = cutawayEnabled(controls.cutaway3d) ? controls.cutaway3d! : null;
    {
      const seenMeshes = new Set<THREE.Mesh>();
      for (const entry of rest.materials) seenMeshes.add(entry.mesh);
      for (const mesh of seenMeshes) touchMeshShading(mesh, nodeResolved);
      for (const entry of rest.materials) {
        entry.mat = Array.isArray(entry.mesh.material) ? entry.mesh.material[entry.index] : entry.mesh.material;
      }
    }

    // Visibility + opacity (keyframed opacity wins, then static override, else restore rest).
    node.visible = override.visible ?? rest.visible;
    const opacity = kf?.opacity ?? override.opacity;
    // v0.14.13: hero glass at a partial opacity (the sapphire crystal at
    // 0.26) must BLEND against what is already in the frame — the dial behind
    // it — instead of depth-writing over it. Physical transmission is kept
    // (it samples the opaque buffer, so the movement stays visible), depth
    // writing is dropped, and the node is lifted above any other transparent
    // shell. `renderOrder` lives on the Object3D, not the material.
    let heroGlassBlend = false;
    if (opacity !== undefined && opacity < 0.999) {
      heroGlassBlend = rest.materials.some((entry) => {
        const m = entry.mat as THREE.MeshPhysicalMaterial;
        return m.isMeshPhysicalMaterial && m.transmission > LOW_TRANSMISSION_MAX;
      });
    }
    node.renderOrder = heroGlassBlend ? Math.max(rest.baseRenderOrder, 1) : rest.baseRenderOrder;
    for (const entry of rest.materials) {
      // `#define OPAQUE` is a PROGRAM parameter in three
      // (`opaque: material.transparent === false && ...`), so a `transparent`
      // flip without `needsUpdate` leaves the material on its previous
      // program: `diffuseColor.a` stays forced to 1.0 and a glass node at
      // opacity 0.26 renders as a solid disc over the dial.
      const prevTransparent = entry.mat.transparent;
      if (opacity !== undefined) {
        const partial = opacity < 0.999;
        entry.mat.opacity = entry.baseOpacity * opacity;
        entry.mat.transparent = entry.baseTransparent || partial;
        const physical = entry.mat as THREE.MeshPhysicalMaterial;
        const heroGlass =
          physical.isMeshPhysicalMaterial && physical.transmission > LOW_TRANSMISSION_MAX;
        if (partial && heroGlass) {
          // Hero glass at a partial opacity (the sapphire crystal at 0.26):
          // keep the physical transmission so the dial stays visible through
          // it, keep the authored depth write so the closed shell does not
          // self-sort, and let the node's lifted `renderOrder` (set above)
          // blend it after the opaque pass.
          entry.mat.depthWrite = entry.baseDepthWrite;
        } else if (partial) {
          // Low-transmission / plain translucent node: blend, never depth-write.
          entry.mat.depthWrite = false;
        } else {
          // v0.14.12 (Addendum 2): `depthWrite` was only restored in the ELSE
          // branch, so a part that started opaque kept depth-writing after the
          // override made it translucent — it read as completely opaque.
          entry.mat.depthWrite = entry.mat.transparent ? false : entry.baseDepthWrite;
        }
      } else {
        entry.mat.opacity = entry.baseOpacity;
        entry.mat.transparent = entry.baseTransparent;
        entry.mat.depthWrite = entry.baseDepthWrite;
      }
      if (entry.mat.transparent !== prevTransparent) entry.mat.needsUpdate = true;
    }
    // v0.17 PR2: material keyframes + cutaway advance after the opacity loop
    // (authored material animation wins over static override opacity).
    {
      const seenMeshes = new Set<THREE.Mesh>();
      for (const entry of rest.materials) seenMeshes.add(entry.mesh);
      for (const mesh of seenMeshes) {
        writeMeshShadingFrame(mesh, {
          keyframes: nodeKeyframes,
          cutaway: nodeCutaway,
          progress01: beatProgress,
          nodeName: override.nodeName,
        });
      }
    }
  }
}
