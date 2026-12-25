import * as THREE from 'three';
import type { RigDefinition, RigPart, StageLayer } from '../../types/motionDoc';
import { evaluateRigJointTransforms3d } from '../../ai/rigLibrary';
import { createStudio3DMaterial } from './materials3d';
import { buildProceduralGeometry } from './proceduralGeometry3d';
import { layerStartSec } from '../layerTiming';

/**
 * Phase 8 — procedural Three.js incarnation of a RigDefinition. Shared by the
 * live ThreeVolumetricStage and the export engine's Three rig so a posed rig
 * renders identical frames in preview and export. Native 3D here is
 * procedural (code-authored joints/parts the agent can pose); uploaded GLB
 * models use the separate uploadedGlb helper and are not procedural assets.
 */

const slotColor = (def: RigDefinition, slot: string): string => slot === 'belly' ? def.belly : slot === 'accent' ? def.accent : slot === 'ink' ? def.ink : slot === 'paper' ? '#FFFFFF' : def.body;

function partGeometry(part: RigPart, size: number, heightScale: number): THREE.BufferGeometry {
  const s = Math.max(0.02, size);
  if (part.primitive3d === 'lathe' || part.primitive3d === 'tube' || part.primitive3d === 'extrude') {
    const assembly3d = part.primitive3d === 'lathe' ? 'Lathe3D' : part.primitive3d === 'tube' ? 'Tube3D' : 'Extrude3D';
    try {
      const geo = buildProceduralGeometry({
        assembly3d,
        geometryPathData: part.geometryPathData,
        extrudeDepth: part.extrudeDepth ?? 0.25,
        latheProfile: part.latheProfile,
        tubePoints: part.tubePoints,
        tubeRadius: part.tubeRadius ?? 0.06,
      });
      geo.scale(s * 0.65, s * 0.65 * heightScale, s * 0.65);
      return geo;
    } catch {
      return new THREE.SphereGeometry(s * 0.5, 24, 18);
    }
  }
  switch (part.primitive3d) {
    case 'box': return new THREE.BoxGeometry(s, s * heightScale, s * 0.7);
    case 'capsule': return new THREE.CapsuleGeometry(s * 0.32, s * 0.7 * heightScale, 6, 14);
    case 'cylinder': return new THREE.CylinderGeometry(s * 0.5, s * 0.56, s * 0.4 * heightScale, 28);
    case 'cone': return new THREE.ConeGeometry(s * 0.55, s * 0.8 * heightScale, 28);
    case 'torus': return new THREE.TorusGeometry(s * 0.42, s * 0.16, 12, 28);
    default: return new THREE.SphereGeometry(s * 0.5, 24, 18);
  }
}

/** Build the joint hierarchy. Object3D names: `joint:<id>` and `part:<id>`. */
export function buildRigGroup3d(def: RigDefinition, materialPreset: StageLayer['material3d'] = 'pixarSoftClay'): THREE.Group {
  const root = new THREE.Group();
  root.name = `rig:${def.id}`;
  const jointObjects = new Map<string, THREE.Group>();
  const jointById = new Map(def.joints.map((j) => [j.id, j]));

  const makeJoint = (jointId: string, guard: Set<string>): THREE.Group => {
    const existing = jointObjects.get(jointId);
    if (existing) return existing;
    const joint = jointById.get(jointId);
    const group = new THREE.Group();
    group.name = `joint:${jointId}`;
    jointObjects.set(jointId, group);
    if (!joint || guard.has(jointId)) { root.add(group); return group; }
    guard.add(jointId);
    group.position.set(joint.restX / 28, -joint.restY / 28, 0);
    if (joint.restRot3dDeg) {
      group.rotation.set(
        THREE.MathUtils.degToRad(joint.restRot3dDeg[0]),
        THREE.MathUtils.degToRad(joint.restRot3dDeg[1]),
        THREE.MathUtils.degToRad(-joint.restRot3dDeg[2]),
      );
    } else {
      group.rotation.z = THREE.MathUtils.degToRad(-(joint.restRotDeg ?? 0));
    }
    if (joint.parentId && jointById.has(joint.parentId)) makeJoint(joint.parentId, guard).add(group);
    else root.add(group);
    return group;
  };
  for (const joint of def.joints) makeJoint(joint.id, new Set());

  for (const part of def.parts) {
    if (part.primitive3d === 'none' || part.id === 'shadow') continue;
    const parent = jointObjects.get(part.jointId) ?? root;
    const material = createStudio3DMaterial({ preset: materialPreset, colorHex: slotColor(def, part.colorSlot), opacity: 1, silhouetteState: 'normal', isAccentSubpart: part.colorSlot === 'accent' });
    const mesh = new THREE.Mesh(partGeometry(part, (part.sizePct / 100) * 1.9, part.heightScale), material);
    mesh.name = `part:${part.id}`;
    mesh.position.set(part.offsetX / 28, -part.offsetY / 28, (part.offsetZ ?? 0) / 28);
    mesh.rotation.z = THREE.MathUtils.degToRad(-(part.restRotDeg ?? 0));
    if (part.shape2d === 'blob' || part.primitive3d === 'sphere') mesh.scale.y = Math.max(0.1, part.heightScale);
    mesh.castShadow = true;
    parent.add(mesh);
  }
  return root;
}

/** Analytic 2-bone planar IK solver returning world-relative root & mid bend angles (degrees). */
export function solveTwoBoneIkDeg(
  rootX: number,
  rootY: number,
  l1: number,
  l2: number,
  targetX: number,
  targetY: number,
  poleDir: 1 | -1 = 1
): { rootDeg: number; midDeg: number } {
  const dx = targetX - rootX;
  const dy = targetY - rootY;
  const rawDist = Math.hypot(dx, dy);
  const len1 = Math.max(0.01, l1);
  const len2 = Math.max(0.01, l2);
  const dist = Math.max(Math.abs(len1 - len2) + 0.001, Math.min(len1 + len2 - 0.001, rawDist));
  const cosShoulder = Math.max(-1, Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist)));
  const cosElbow = Math.max(-1, Math.min(1, (len1 * len1 + len2 * len2 - dist * dist) / (2 * len1 * len2)));
  const baseAngle = Math.atan2(dy, dx);
  const shoulderOffset = Math.acos(cosShoulder) * poleDir;
  const elbowBend = (Math.PI - Math.acos(cosElbow)) * poleDir;
  return {
    rootDeg: THREE.MathUtils.radToDeg(baseAngle + shoulderOffset),
    midDeg: THREE.MathUtils.radToDeg(elbowBend),
  };
}

/** Pose the hierarchy at a beat-local time (pose → clip → 2-bone IK → overrides, supporting 3D X/Y/Z articulation & squash/stretch). */
export function poseRigGroup3d(group: THREE.Group, def: RigDefinition, layer: StageLayer, timeSec: number): void {
  const transforms = evaluateRigJointTransforms3d(
    def,
    { poseId: layer.rig?.poseId, clipId: layer.rig?.clipId, jointAngles: layer.rig?.jointAngles ?? {} },
    Math.max(0, timeSec - layerStartSec(layer))
  );
  const jointById = new Map(def.joints.map((j) => [j.id, j]));
  for (const ik of layer.rig?.ikTargets ?? []) {
    const rj = jointById.get(ik.rootJointId);
    const mj = jointById.get(ik.midJointId);
    const ej = jointById.get(ik.endJointId);
    if (!rj || !mj || !ej) continue;
    const l1 = Math.hypot(mj.restX - rj.restX, mj.restY - rj.restY);
    const l2 = Math.hypot(ej.restX - mj.restX, ej.restY - mj.restY);
    const solved = solveTwoBoneIkDeg(rj.restX, rj.restY, l1, l2, ik.targetX, ik.targetY, ik.poleDir ?? 1);
    if (transforms[ik.rootJointId]) transforms[ik.rootJointId].rotDeg[2] = solved.rootDeg - (rj.restRotDeg ?? 0);
    if (transforms[ik.midJointId]) transforms[ik.midJointId].rotDeg[2] = solved.midDeg - (mj.restRotDeg ?? 0);
  }
  const angles3d = layer.rig?.jointAngles3d;
  for (const joint of def.joints) {
    const object = group.getObjectByName(`joint:${joint.id}`);
    if (!object) continue;
    const tr = transforms[joint.id] ?? { rotDeg: [0, 0, 0], scale: [1, 1, 1] };
    const rest3d = joint.restRot3dDeg ?? [0, 0, joint.restRotDeg ?? 0];
    const j3 = angles3d?.[joint.id];
    const rotX = THREE.MathUtils.degToRad(rest3d[0] + (j3 && j3.x !== 0 ? j3.x : tr.rotDeg[0]));
    const rotY = THREE.MathUtils.degToRad(rest3d[1] + (j3 && j3.y !== 0 ? j3.y : tr.rotDeg[1]));
    const rotZDeg = rest3d[2] + (j3 && j3.z !== 0 ? j3.z : tr.rotDeg[2]);
    object.rotation.set(rotX, rotY, THREE.MathUtils.degToRad(-rotZDeg));
    object.scale.set(tr.scale[0], tr.scale[1], tr.scale[2]);
  }
}

/** Cache signature for a 3D rig layer (definition identity + paint + pose selectors). */
export function rigLayerSignature(def: RigDefinition, layer: StageLayer): string {
  return ['rig3d', def.id, def.body, def.belly, def.accent, def.ink, layer.material3d, layer.rig?.poseId ?? '', layer.rig?.clipId ?? '', JSON.stringify(layer.rig?.jointAngles ?? {}), JSON.stringify(layer.rig?.jointAngles3d ?? {}), layer.opacity.toFixed(2)].join('|');
}

export function isRig3dLayer(layer: StageLayer): boolean {
  return layer.kind === 'rig_anchor' && layer.rig?.dimension === '3d';
}

/**
 * Ink-Story-Shorts: opt-in 2D cut-out billboard rig (`cutoutRig3d.ts`).
 * Gated purely by `layer.cutoutRig` — when present it takes precedence over
 * the procedural 3D rig for that layer (the hosts exclude cut-out layers
 * from the `isRig3dLayer` loop so a layer is never built twice into the
 * single layer-cache slot). `buildRigGroup3d`/`poseRigGroup3d` are untouched.
 */
export function isCutoutRigLayer(layer: StageLayer): boolean {
  return layer.kind === 'rig_anchor' && Boolean(layer.cutoutRig);
}

/**
 * Layer 2 (v0.14.20): opt-in parametric 3D character rig (`char3d.ts`).
 * Gated purely by `layer.char3dRig` and — like the cut-out rig — takes
 * precedence over the procedural 3D rig for that layer (hosts exclude
 * char3d layers from both the `isRig3dLayer` and `isCutoutRigLayer` loops
 * so a layer is never built twice into the single layer-cache slot).
 * `buildRigGroup3d`/`poseRigGroup3d` remain untouched.
 */
export function isChar3dRigLayer(layer: StageLayer): boolean {
  return layer.kind === 'rig_anchor' && Boolean(layer.char3dRig);
}
