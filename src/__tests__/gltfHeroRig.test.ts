// Layer 2 (v0.14.21): CustomGlb hero binding — boneMap/alias resolution,
// rigMath deltas composed on rest pose (deterministic, scrub-stable),
// styled-toon material override + restore, face3d attach, dispose finality.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { gltfHeroRigSchema, type GltfHeroRigSpec } from '../types/motionDoc';
import { applyGltfHeroRig, isGltfHeroRigLayer } from '../stage/three/gltfHeroRig';

/** Minimal synthetic armature with Mixamo-style names + a skinned-ish mesh. */
function fakeArmature(customNames = false): { group: THREE.Group; head: THREE.Group; thighL: THREE.Group; mesh: THREE.Mesh } {
  const group = new THREE.Group();
  const hips = new THREE.Group();
  hips.name = customNames ? 'root_hips' : 'Hips';
  const spine = new THREE.Group();
  spine.name = customNames ? 'root_spine' : 'Spine';
  const chest = new THREE.Group();
  chest.name = 'Chest';
  const neck = new THREE.Group();
  neck.name = 'Neck';
  const head = new THREE.Group();
  head.name = customNames ? 'root_head' : 'Head';
  spine.position.y = 0.2;
  chest.position.y = 0.2;
  neck.position.y = 0.25;
  head.position.y = 0.12;
  hips.add(spine);
  spine.add(chest);
  chest.add(neck);
  neck.add(head);

  const thighL = new THREE.Group();
  thighL.name = customNames ? 'root_thigh_l' : 'LeftUpLeg';
  thighL.position.set(0, 0, -0.1);
  const shinL = new THREE.Group();
  shinL.name = customNames ? 'root_shin_l' : 'LeftLeg';
  shinL.position.y = -0.45;
  const footL = new THREE.Group();
  footL.name = 'LeftFoot';
  footL.position.y = -0.45;
  thighL.add(shinL);
  shinL.add(footL);
  hips.add(thighL);

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 8),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#8A4B2A') }),
  );
  mesh.name = 'bodyMesh';
  head.add(mesh);

  group.add(hips);
  group.updateMatrixWorld(true);
  return { group, head, thighL, mesh };
}

const walkingSpec = (patch: Partial<GltfHeroRigSpec> = {}): GltfHeroRigSpec =>
  gltfHeroRigSchema.parse({
    overrideMaterialWithToon: true,
    attachFace3d: true,
    locomotion: { startPos: [0, 0, 0], endPos: [3, 0, 0], speedMps: 1.2, facing: [1, 0, 0] },
    ...patch,
  }) as GltfHeroRigSpec;

describe('gltfHeroRigSchema', () => {
  it('defaults like the spec (toon override on, face off, empty boneMap)', () => {
    const s = gltfHeroRigSchema.parse({}) as GltfHeroRigSpec;
    expect(s.facingOffsetRad).toBe(0);
    expect(s.boneMap).toEqual({});
    expect(s.overrideMaterialWithToon).toBe(true);
    expect(s.attachFace3d).toBe(false);
  });

  it('gates on model3d + CustomGlb only', () => {
    expect(isGltfHeroRigLayer({ kind: 'model3d', assembly3d: 'CustomGlb', gltfHeroRig: {} })).toBe(true);
    expect(isGltfHeroRigLayer({ kind: 'model3d', assembly3d: 'ParametricScript3D', gltfHeroRig: {} })).toBe(false);
    expect(isGltfHeroRigLayer({ kind: 'rig_anchor', assembly3d: 'CustomGlb', gltfHeroRig: {} })).toBe(false);
    expect(isGltfHeroRigLayer({ kind: 'model3d', assembly3d: 'CustomGlb' })).toBe(false);
  });
});

describe('applyGltfHeroRig', () => {
  it('resolves bones via aliases and via authored boneMap', () => {
    const a = fakeArmature();
    const ha = applyGltfHeroRig(a.group, walkingSpec());
    expect(ha.bones.pelvis?.name).toBe('Hips');
    expect(ha.bones.head?.name).toBe('Head');
    expect(ha.bones.leftThigh?.name).toBe('LeftUpLeg');
    expect(ha.bones.leftKnee?.name).toBe('LeftLeg');
    ha.dispose();

    const b = fakeArmature(true);
    const hb = applyGltfHeroRig(b.group, walkingSpec({ boneMap: { pelvis: 'root_hips', head: 'root_head', leftThigh: 'root_thigh_l', leftKnee: 'root_shin_l' } }));
    expect(hb.bones.pelvis?.name).toBe('root_hips');
    expect(hb.bones.head?.name).toBe('root_head');
    expect(hb.bones.leftThigh?.name).toBe('root_thigh_l');
    hb.dispose();
  });

  it('swaps materials to styled toon and restores originals on dispose', () => {
    const a = fakeArmature();
    const original = a.mesh.material as THREE.Material;
    const h = applyGltfHeroRig(a.group, walkingSpec());
    const swapped = a.mesh.material as THREE.Material;
    expect(swapped).not.toBe(original);
    expect((swapped as THREE.MeshToonMaterial).isMeshToonMaterial).toBe(true);
    expect(`#${((swapped as THREE.MeshToonMaterial).color).getHexString()}`).toBe('#8a4b2a');
    h.dispose();
    expect(a.mesh.material).toBe(original);
  });

  it('attaches the face3d shell to the head bone with skipOutline', () => {
    const a = fakeArmature();
    const h = applyGltfHeroRig(a.group, walkingSpec());
    const shell = a.head.children.find((c) => c.name === 'gltf-hero-face');
    expect(shell).toBeTruthy();
    expect(shell!.userData.skipOutline).toBe(true);
    h.dispose();
    expect(a.head.children.find((c) => c.name === 'gltf-hero-face')).toBeUndefined();
  });

  it('poses deterministically: same (spec, t) → identical bone quaternions; scrub-stable', () => {
    const a = fakeArmature();
    const b = fakeArmature();
    const ha = applyGltfHeroRig(a.group, walkingSpec());
    const hb = applyGltfHeroRig(b.group, walkingSpec());
    const snap = (arm: ReturnType<typeof fakeArmature>) => {
      const q = arm.thighL.quaternion;
      const y = arm.head.position.y;
      return [q.x, q.y, q.z, q.w, y];
    };
    ha.update(1.37, { mouthShape: 'open', blink: false });
    hb.update(1.37, { mouthShape: 'open', blink: false });
    expect(snap(a)).toEqual(snap(b));
    const first = snap(a);
    ha.update(2.9, { mouthShape: 'rest', blink: true });
    ha.update(1.37, { mouthShape: 'open', blink: false });
    expect(snap(a)).toEqual(first);
    ha.dispose();
    hb.dispose();
  });

  it('walking locomotion moves the thigh; idle spec leaves it at rest', () => {
    const a = fakeArmature();
    const restQuat = a.thighL.quaternion.clone();
    const h = applyGltfHeroRig(a.group, walkingSpec());
    h.update(0.8, { mouthShape: 'rest', blink: false });
    expect(a.thighL.quaternion.angleTo(restQuat)).toBeGreaterThan(0.05);
    h.dispose();
    expect(a.thighL.quaternion.angleTo(restQuat)).toBeCloseTo(0, 6);

    const b = fakeArmature();
    const idle = applyGltfHeroRig(b.group, gltfHeroRigSchema.parse({ locomotion: { speedMps: 0 } }) as GltfHeroRigSpec);
    const q0 = b.thighL.quaternion.clone();
    idle.update(1.234, { mouthShape: 'rest', blink: false });
    expect(b.thighL.quaternion.angleTo(q0)).toBeLessThan(0.02);
    idle.dispose();
  });

  it('applies and removes the facing offset; dispose is idempotent/final', () => {
    const a = fakeArmature();
    const h = applyGltfHeroRig(a.group, walkingSpec({ facingOffsetRad: 0.7 }));
    expect(a.group.rotation.y).toBeCloseTo(0.7, 6);
    h.update(0.5, { mouthShape: 'rest', blink: false });
    expect(() => h.dispose()).not.toThrow();
    expect(a.group.rotation.y).toBeCloseTo(0, 6);
    const q = a.thighL.quaternion.clone();
    h.update(2.2, { mouthShape: 'open', blink: true });
    expect(a.thighL.quaternion.angleTo(q)).toBe(0);
    expect(() => h.dispose()).not.toThrow();
  });
});
