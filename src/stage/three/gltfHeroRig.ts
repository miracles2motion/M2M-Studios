/**
 * CustomGlb hero binding (Layer 2, v0.14.21) — `gltfHeroRig`.
 *
 * Binds an uploaded GLB armature to the canonical Layer-2 motion contract
 * without a second loader: named bones resolve through the authored
 * `boneMap` (canonical → glTF node name) with a small alias table for the
 * common rigs (Mixamo-style `mixamorig*`, `LeftUpLeg`, …) as fallback, then
 * the pure `rigMath` walk/idle/secondary motion is applied as Z-delta
 * rotations composed onto each bone's captured rest quaternion — so the
 * pose is a closed-form function of `(spec, t)` and scrubbing is exact.
 *
 * Optional restyle: `overrideMaterialWithToon` swaps every mesh material for
 * `createStyledToonMaterial` seeded by the original material colour (shared
 * per hex), and `attachFace3d` mounts a face3d shell on the resolved head
 * bone at `faceAnchorOffset`. Hosts (Stage + Export identically) apply the
 * binding once at build time and call `handle.update(localSec, state)` after
 * `evaluateUploadedGlbMotion` each frame; `dispose()` restores materials and
 * rest transforms and frees everything the binding created.
 *
 * Coordinate notes: bone-local axes vary per armature, so authored
 * `boneMap` + `faceAnchorOffset` + `facingOffsetRad` are the contract — the
 * rigMath sign rule (CCW +θ about +Z swings a downward bone forward) is
 * applied in each bone's local space. When the GLB also carries animation
 * clips, the hero update runs after the mixer seek, so mapped bones blend
 * rigMath deltas over the clip pose.
 */
import * as THREE from 'three';
import type {
  ActorLocomotion,
  CanonicalBoneName,
  GltfHeroRigSpec,
  InkShortProfile,
  RigFaceConfig,
  VisemeShape,
} from '../../types/motionDoc';
import { locomotionPoseAt, type LegDims } from './rigMath';
import { createFace3dShell, createFace3dTexture, getFaceCueAt, type Face3dHandle } from './face3d';
import { createStyledToonMaterial } from './toon3d';

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;

export interface GltfHeroRigUpdateState {
  mouthShape: VisemeShape;
  blink: boolean;
}

export interface ApplyGltfHeroRigOpts {
  faceRig?: RigFaceConfig;
  inkShortProfile?: InkShortProfile;
  /** Face shell radius in model units (the GLB wrapper normalises to ~1.85). */
  faceRadius?: number;
}

export interface GltfHeroRigHandle {
  bones: Partial<Record<CanonicalBoneName, THREE.Object3D>>;
  update: (timeSec: number, state: GltfHeroRigUpdateState) => void;
  dispose: () => void;
}

/** Fallback node names per canonical bone (authored boneMap always wins). */
const BONE_ALIASES: Partial<Record<CanonicalBoneName, string[]>> = {
  pelvis: ['Hips', 'hips', 'mixamorigHips', 'Pelvis'],
  spine: ['Spine', 'spine', 'mixamorigSpine'],
  chest: ['Chest', 'chest', 'Spine1', 'Spine2', 'mixamorigSpine1', 'mixamorigSpine2'],
  neck: ['Neck', 'neck', 'mixamorigNeck'],
  head: ['Head', 'head', 'mixamorigHead'],
  leftThigh: ['LeftUpLeg', 'leftThigh', 'Thigh_L', 'mixamorigLeftUpLeg'],
  rightThigh: ['RightUpLeg', 'rightThigh', 'Thigh_R', 'mixamorigRightUpLeg'],
  leftKnee: ['LeftLeg', 'leftKnee', 'Shin_L', 'mixamorigLeftLeg'],
  rightKnee: ['RightLeg', 'rightKnee', 'Shin_R', 'mixamorigRightLeg'],
  leftAnkle: ['LeftFoot', 'leftAnkle', 'Foot_L', 'mixamorigLeftFoot'],
  rightAnkle: ['RightFoot', 'rightAnkle', 'Foot_R', 'mixamorigRightFoot'],
  leftShoulder: ['LeftShoulder', 'leftShoulder', 'mixamorigLeftShoulder'],
  rightShoulder: ['RightShoulder', 'rightShoulder', 'mixamorigRightShoulder'],
  leftUpperArm: ['LeftArm', 'leftUpperArm', 'UpperArm_L', 'mixamorigLeftArm'],
  rightUpperArm: ['RightArm', 'rightUpperArm', 'UpperArm_R', 'mixamorigRightArm'],
  leftElbow: ['LeftForeArm', 'leftElbow', 'Forearm_L', 'mixamorigLeftForeArm'],
  rightElbow: ['RightForeArm', 'rightElbow', 'Forearm_R', 'mixamorigRightForeArm'],
  leftWrist: ['LeftHand', 'leftWrist', 'Hand_L', 'mixamorigLeftHand'],
  rightWrist: ['RightHand', 'rightWrist', 'Hand_R', 'mixamorigRightHand'],
};

const GLB_LEG_DIMS: LegDims = { thighLen: 0.45, shinLen: 0.45, footSole: 0.05, height: 1.8 };

const IDLE_LOCOMOTION: ActorLocomotion = {
  startPos: [0, 0, 0],
  endPos: [0, 0, 0],
  speedMps: 0,
  facing: [1, 0, 0],
  strideLengthRatio: 0.58,
  pelvisBobAmp: 0.034,
  headLagRad: -0.55,
  coatBillowGain: 1,
  idleBreathHz: 0.25,
};

/** Host gate (§4.8): the binding honours only CustomGlb model3d layers. */
export function isGltfHeroRigLayer(layer: { kind?: string; assembly3d?: string; gltfHeroRig?: unknown }): boolean {
  return layer.kind === 'model3d' && layer.assembly3d === 'CustomGlb' && Boolean(layer.gltfHeroRig);
}

function findNode(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (!found && o.name === name) found = o;
  });
  return found;
}

function sampleMaterialHex(mat: THREE.Material): string {
  const color = (mat as THREE.MeshStandardMaterial).color;
  if (color && typeof color.getHexString === 'function') return `#${color.getHexString()}`;
  return '#CCCCCC';
}

export function applyGltfHeroRig(group: THREE.Group, spec: GltfHeroRigSpec, opts: ApplyGltfHeroRigOpts = {}): GltfHeroRigHandle {
  const profile = opts.inkShortProfile ?? null;
  const faceRig = opts.faceRig;

  // --- facing offset (captured by evaluateUploadedGlbMotion's baseRotY) ---
  const facingOffset = Number.isFinite(spec.facingOffsetRad) ? spec.facingOffsetRad : 0;
  if (facingOffset !== 0) group.rotation.y += facingOffset;

  // --- bone resolution: authored boneMap first, aliases second ---
  const bones: Partial<Record<CanonicalBoneName, THREE.Object3D>> = {};
  const mapped = new Set<CanonicalBoneName>();
  for (const [canonical, nodeName] of Object.entries(spec.boneMap ?? {}) as Array<[CanonicalBoneName, string]>) {
    const node = findNode(group, nodeName);
    if (node) {
      bones[canonical] = node;
      mapped.add(canonical);
    }
  }
  for (const [canonical, aliases] of Object.entries(BONE_ALIASES) as Array<[CanonicalBoneName, string[]]>) {
    if (bones[canonical]) continue;
    for (const alias of aliases) {
      const node = findNode(group, alias);
      if (node) {
        bones[canonical] = node;
        break;
      }
    }
  }
  // Canonical segment aliases onto the same pivots (thigh→hip joint, shin→knee).
  if (bones.leftThigh && !bones.leftHip) bones.leftHip = bones.leftThigh;
  if (bones.rightThigh && !bones.rightHip) bones.rightHip = bones.rightThigh;
  if (bones.leftKnee && !bones.leftShin) bones.leftShin = bones.leftKnee;
  if (bones.rightKnee && !bones.rightShin) bones.rightShin = bones.rightKnee;
  if (bones.leftUpperArm && !bones.leftShoulder) bones.leftShoulder = bones.leftUpperArm;
  if (bones.rightUpperArm && !bones.rightShoulder) bones.rightShoulder = bones.rightUpperArm;
  if (bones.leftElbow && !bones.leftForearm) bones.leftForearm = bones.leftElbow;
  if (bones.rightElbow && !bones.rightForearm) bones.rightForearm = bones.rightElbow;
  void mapped;

  // --- rest pose capture ---
  const rest = new Map<THREE.Object3D, { quat: THREE.Quaternion; pos: THREE.Vector3 }>();
  for (const bone of Object.values(bones)) {
    if (bone && !rest.has(bone)) rest.set(bone, { quat: bone.quaternion.clone(), pos: bone.position.clone() });
  }

  // --- styled-toon material override (originals restored on dispose) ---
  const createdMats = new Set<THREE.Material>();
  const styledByHex = new Map<string, THREE.MeshToonMaterial>();
  const originals: Array<{ mesh: THREE.Mesh; materials: THREE.Material | THREE.Material[] }> = [];
  if (spec.overrideMaterialWithToon) {
    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const swap = (mat: THREE.Material): THREE.Material => {
        const hex = sampleMaterialHex(mat);
        let styled = styledByHex.get(hex);
        if (!styled) {
          styled = createStyledToonMaterial(hex, profile);
          styledByHex.set(hex, styled);
          createdMats.add(styled);
        }
        return styled;
      };
      originals.push({ mesh, materials: mesh.material });
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
  }

  // --- face3d attach on the head bone ---
  let faceHandle: Face3dHandle | null = null;
  let faceShell: THREE.Mesh | null = null;
  if (spec.attachFace3d && bones.head) {
    const cue0 = getFaceCueAt(faceRig, 0);
    faceHandle = createFace3dTexture({
      style: faceRig?.style ?? 'animeSharp',
      mouthShape: 'rest',
      blink: false,
      expression: cue0.expression,
      lookX: cue0.lookX,
      lookY: cue0.lookY,
      skinColor: faceRig?.skinColor,
      skinShadow: faceRig?.skinShadow,
      eyeColor: faceRig?.eyeColor,
      browColor: faceRig?.browColor,
      scleraColor: faceRig?.scleraColor,
      blush: faceRig?.blush,
      freckles: faceRig?.freckles,
      hatching: faceRig?.hatching,
    });
    faceShell = createFace3dShell(opts.faceRadius ?? 0.13, faceHandle, { preserveFlatColor: profile?.preserveFlatColor ?? true });
    faceShell.name = 'gltf-hero-face';
    const off = spec.faceAnchorOffset ?? [0.1, 0.02, 0];
    faceShell.position.set(off[0], off[1], off[2]);
    bones.head.add(faceShell);
  }

  const loc = spec.locomotion ?? IDLE_LOCOMOTION;
  const settlePelvisY = GLB_LEG_DIMS.footSole + GLB_LEG_DIMS.thighLen + GLB_LEG_DIMS.shinLen;
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const applyDelta = (bone: THREE.Object3D | undefined, deg: number): void => {
    if (!bone || deg === 0) return;
    const base = rest.get(bone);
    if (!base) return;
    tmpEuler.set(0, 0, deg * DEG);
    tmpQuat.setFromEuler(tmpEuler);
    bone.quaternion.copy(base.quat).multiply(tmpQuat);
  };

  let disposed = false;
  const update = (timeSec: number, state: GltfHeroRigUpdateState): void => {
    if (disposed) return;
    const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
    const pose = locomotionPoseAt(loc, t, GLB_LEG_DIMS);
    const L = pose.left;
    const R = pose.right;
    applyDelta(bones.leftHip ?? bones.leftThigh, L.thighDeg);
    applyDelta(bones.rightHip ?? bones.rightThigh, R.thighDeg);
    applyDelta(bones.leftKnee ?? bones.leftShin, L.kneeDeg);
    applyDelta(bones.rightKnee ?? bones.rightShin, R.kneeDeg);
    applyDelta(bones.leftAnkle, L.ankleDeg);
    applyDelta(bones.rightAnkle, R.ankleDeg);
    applyDelta(bones.leftShoulder ?? bones.leftUpperArm, L.upperArmDeg);
    applyDelta(bones.rightShoulder ?? bones.rightUpperArm, R.upperArmDeg);
    applyDelta(bones.leftElbow ?? bones.leftForearm, L.elbowDeg);
    applyDelta(bones.rightElbow ?? bones.rightForearm, R.elbowDeg);
    const spineDelta = -pose.spineTiltDeg;
    applyDelta(bones.spine, spineDelta);
    applyDelta(bones.chest, spineDelta * 0.5);
    applyDelta(bones.neck, spineDelta * 0.25);
    applyDelta(bones.head, Math.sin(TWO_PI * pose.phase) * pose.headLagRad * 0.32 * (180 / Math.PI) + spineDelta * 0.5);
    // pelvis bob relative to rest (small, never fights the wrapper centering)
    const pelvis = bones.pelvis;
    if (pelvis) {
      const base = rest.get(pelvis);
      if (base) pelvis.position.y = base.pos.y + (pose.pelvisY - settlePelvisY) * 0.25;
    }
    if (faceHandle) {
      const cue = getFaceCueAt(faceRig, t);
      faceHandle.update({
        style: faceRig?.style ?? 'animeSharp',
        mouthShape: state?.mouthShape ?? 'rest',
        blink: cue.blinkOverride ?? state?.blink ?? false,
        expression: cue.expression,
        lookX: cue.lookX,
        lookY: cue.lookY,
        skinColor: faceRig?.skinColor,
        skinShadow: faceRig?.skinShadow,
        eyeColor: faceRig?.eyeColor,
        browColor: faceRig?.browColor,
        scleraColor: faceRig?.scleraColor,
        blush: faceRig?.blush,
        freckles: faceRig?.freckles,
        hatching: faceRig?.hatching,
      });
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const { mesh, materials } of originals) mesh.material = materials;
    originals.length = 0;
    for (const mat of createdMats) mat.dispose();
    createdMats.clear();
    styledByHex.clear();
    if (faceShell) faceShell.removeFromParent();
    faceHandle?.dispose();
    faceHandle = null;
    faceShell = null;
    for (const [bone, base] of rest) {
      bone.quaternion.copy(base.quat);
      bone.position.copy(base.pos);
    }
    rest.clear();
    if (facingOffset !== 0) group.rotation.y -= facingOffset;
  };

  return { bones, update, dispose };
}
