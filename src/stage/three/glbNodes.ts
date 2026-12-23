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
import type { GlbNodeOverride, PbrOverrides } from '../../types/motionDoc';
import { coupledRotationRad, partExplodePose, samplePartKeyframes } from './partKinematics';
import { evaluateOscillateWave } from './proceduralForeground3d';
import { applyPbrOverridesAndDarkCalibration } from './materials3d';

export interface GlbOverrideControls {
  /** Layer-level exploded-assembly driver (0..1); each override's `explode` config is gated by it. */
  explodeProgress?: number;
  glbNodeOverrides?: readonly GlbNodeOverride[];
}

interface RestMaterial {
  mat: THREE.Material;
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
      out.push({
        mat,
        baseOpacity: mat.opacity,
        baseTransparent: mat.transparent,
        baseDepthWrite: mat.depthWrite,
      });
    }
  });
  return out;
}

function cacheRestNodes(
  model: THREE.Object3D,
  overrides: readonly GlbNodeOverride[],
  cache: Map<string, RestNode | null> = new Map<string, RestNode | null>(),
): Map<string, RestNode | null> {
  for (const override of overrides) {
    if (cache.has(override.nodeName)) continue;
    const node = model.getObjectByName(override.nodeName);
    // Node names come from the uploaded binary; a missing name is a no-op
    // (exact-name lookup, first match wins — documented in the spec).
    if (!node) {
      cache.set(override.nodeName, null);
      continue;
    }
    cache.set(override.nodeName, {
      node,
      position: node.position.clone(),
      quaternion: node.quaternion.clone(),
      euler: new THREE.Euler().setFromQuaternion(node.quaternion, node.rotation.order),
      scale: node.scale.clone(),
      visible: node.visible,
      materials: collectMaterials(node, override.pbr),
      spinPivot: localBoundsCenter(node),
    });
  }
  model.userData.glbRestCache = cache;
  return cache;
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
): void {
  const overrides = controls.glbNodeOverrides;
  if (!overrides?.length) return;
  let cache = model.userData.glbRestCache as Map<string, RestNode | null> | undefined;
  if (!cache) {
    cache = cacheRestNodes(model, overrides);
  } else {
    // Lazy fill: an override naming a node not seen at first evaluation gets
    // its rest transform cached on demand (production rebuilds on authored
    // changes via the layer signature; this keeps same-instance edits safe).
    const missing = overrides.filter((override) => !cache!.has(override.nodeName));
    if (missing.length) cacheRestNodes(model, missing, cache);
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
    node.position.set(
      rest.position.x + w * (osc?.ampX ?? 0) + ex.offset[0] + (kf?.posX ?? 0),
      rest.position.y + w * (osc?.ampY ?? 0) + ex.offset[1] + (kf?.posY ?? 0),
      rest.position.z + w * (osc?.ampZ ?? 0) + ex.offset[2] + (kf?.posZ ?? 0),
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

    // Visibility + opacity (keyframed opacity wins, then static override, else restore rest).
    node.visible = override.visible ?? rest.visible;
    const opacity = kf?.opacity ?? override.opacity;
    for (const entry of rest.materials) {
      if (opacity !== undefined) {
        entry.mat.opacity = entry.baseOpacity * opacity;
        entry.mat.transparent = entry.baseTransparent || opacity < 0.999;
        // v0.14.12 (Addendum 2): `depthWrite` was only restored in the ELSE
        // branch, so a part that started opaque kept depth-writing after the
        // override made it translucent — it read as completely opaque.
        entry.mat.depthWrite = entry.mat.transparent ? false : entry.baseDepthWrite;
      } else {
        entry.mat.opacity = entry.baseOpacity;
        entry.mat.transparent = entry.baseTransparent;
        entry.mat.depthWrite = entry.baseDepthWrite;
      }
    }
  }
}
