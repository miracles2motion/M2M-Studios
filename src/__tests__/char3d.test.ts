// Layer 2 (v0.14.20): parametric 3D character rig — schema defaults,
// deterministic closed-form posing, 360° hair/back-shell guarantee,
// proportion scaling, opacity ride-along and dispose finality.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { char3dRigSchema, type Char3dRigSpec, type StageLayer } from '../types/motionDoc';
import { char3dLayerSignature, char3dRigWidthMeters, computeChar3dRigScale, createChar3dRig3d } from '../stage/three/char3d';

const heroSpec = (patch: Partial<Char3dRigSpec> = {}): Char3dRigSpec =>
  char3dRigSchema.parse({
    seed: 42,
    proportions: { height: 1.88, heads: 7.5 },
    outfit: { style: 'trenchCoat', coatTails: true, highCollar: true },
    locomotion: {
      startPos: [0, 0, 0],
      endPos: [3, 0, 0],
      speedMps: 1.2,
      facing: [1, 0, 0],
    },
    ...patch,
  }) as Char3dRigSpec;

describe('char3dRig schema', () => {
  it('defaults proportions/hair/outfit like the spec hero', () => {
    const s = char3dRigSchema.parse({}) as Char3dRigSpec;
    expect(s.seed).toBe(42);
    expect(s.proportions.height).toBe(1.88);
    expect(s.proportions.heads).toBe(7.5);
    expect(s.hair.style).toBe('spikyAnime');
    expect(s.outfit.style).toBe('trenchCoat');
    expect(s.outfit.coatTails).toBe(false);
  });

  it('rejects out-of-range proportions', () => {
    expect(() => char3dRigSchema.parse({ proportions: { height: 9 } })).toThrow();
    expect(() => char3dRigSchema.parse({ proportions: { heads: 1 } })).toThrow();
  });
});

describe('createChar3dRig3d', () => {
  it('builds synchronously with the canonical bone set + coat tails', () => {
    const h = createChar3dRig3d(heroSpec());
    const names = Object.keys(h.bones);
    for (const bone of ['pelvis', 'spine', 'chest', 'neck', 'head', 'leftThigh', 'rightKnee', 'leftAnkle', 'leftShoulder', 'rightElbow', 'leftWrist']) {
      expect(names).toContain(bone);
    }
    expect(h.bones.coatTailBack).toBeTruthy();
    expect(h.bones.coatTailL).toBeTruthy();
    expect(h.bones.coatTailR).toBeTruthy();
    h.dispose();
  });

  it('poses deterministically: same (spec, t) → identical transforms across handles', () => {
    const a = createChar3dRig3d(heroSpec());
    const b = createChar3dRig3d(heroSpec());
    const snap = (h: ReturnType<typeof createChar3dRig3d>) => {
      h.group.updateMatrixWorld(true);
      const pelvis = new THREE.Vector3();
      h.bones.pelvis?.getWorldPosition(pelvis);
      const hip = h.bones.leftHip as THREE.Group;
      const knee = h.bones.rightKnee as THREE.Group;
      return [pelvis.x, pelvis.y, pelvis.z, hip.rotation.z, knee.rotation.z];
    };
    a.update(1.37, { mouthShape: 'open', blink: false });
    b.update(1.37, { mouthShape: 'open', blink: false });
    expect(snap(a)).toEqual(snap(b));
    // Scrubbing back reproduces the identical pose (closed-form).
    const first = snap(a);
    a.update(2.9, { mouthShape: 'rest', blink: true });
    a.update(1.37, { mouthShape: 'open', blink: false });
    expect(snap(a)).toEqual(first);
    a.dispose();
    b.dispose();
  });

  it('travels along locomotion and settles to idle after arrival', () => {
    const h = createChar3dRig3d(heroSpec());
    const pelvisX = (t: number) => {
      h.update(t, { mouthShape: 'rest', blink: false });
      h.group.updateMatrixWorld(true);
      const p = new THREE.Vector3();
      h.bones.pelvis?.getWorldPosition(p);
      return p.x;
    };
    expect(pelvisX(0)).toBeCloseTo(0, 5);
    expect(pelvisX(1)).toBeGreaterThan(0.8);
    expect(pelvisX(2.5)).toBeCloseTo(3, 4); // 3 m at 1.2 m/s = 2.5 s
    h.dispose();
  });

  it('keeps the back hair shell entirely behind the face (-X hemisphere)', () => {
    const h = createChar3dRig3d(heroSpec());
    const domes: THREE.Mesh[] = [];
    h.group.traverse((o) => {
      if ((o as THREE.Mesh).name === 'char3d-hair-dome') domes.push(o as THREE.Mesh);
    });
    expect(domes.length).toBeGreaterThanOrEqual(2); // main back dome + fringe band
    const main = domes[0];
    main.geometry.computeBoundingBox();
    expect(main.geometry.boundingBox!.max.x).toBeLessThanOrEqual(0.001);
    h.dispose();
  });

  it('mounts the face3d shell on the head and never outlines it', () => {
    const h = createChar3dRig3d(heroSpec());
    let face: THREE.Mesh | null = null;
    h.group.traverse((o) => {
      if (o.name === 'char3d-face') face = o as THREE.Mesh;
    });
    expect(face).toBeTruthy();
    expect((face as unknown as THREE.Object3D).userData.skipOutline).toBe(true);
    h.dispose();
  });

  it('scales pelvis height with the authored height', () => {
    const tall = createChar3dRig3d(heroSpec({ proportions: { ...heroSpec().proportions, height: 2.4 } }));
    const short = createChar3dRig3d(heroSpec({ proportions: { ...heroSpec().proportions, height: 1.2 } }));
    const pelvisY = (h: ReturnType<typeof createChar3dRig3d>) => {
      h.update(0, { mouthShape: 'rest', blink: false });
      h.group.updateMatrixWorld(true);
      const p = new THREE.Vector3();
      h.bones.pelvis?.getWorldPosition(p);
      return p.y;
    };
    expect(pelvisY(tall)).toBeGreaterThan(pelvisY(short) * 1.7);
    tall.dispose();
    short.dispose();
  });

  it('builds every hair style and outfit style without throwing', () => {
    for (const style of ['spikyAnime', 'brimmedCap', 'bob', 'shortCrop', 'bald'] as const) {
      const h = createChar3dRig3d(heroSpec({ hair: { ...heroSpec().hair, style } }));
      h.update(0.5, { mouthShape: 'wide', blink: true });
      h.dispose();
    }
    for (const style of ['trenchCoat', 'apronShirt', 'jacket', 'tunic'] as const) {
      const h = createChar3dRig3d(heroSpec({ outfit: { ...heroSpec().outfit, style } }));
      h.update(0.5, { mouthShape: 'rest', blink: false });
      h.dispose();
    }
  });

  it('rides layer opacity per-frame without rebuilding', () => {
    const h = createChar3dRig3d(heroSpec(), { opacity: 0.5 });
    const found: { mat: THREE.MeshToonMaterial | null } = { mat: null };
    h.group.traverse((o) => {
      if (!found.mat && (o as THREE.Mesh).isMesh) found.mat = (o as THREE.Mesh).material as THREE.MeshToonMaterial;
    });
    const meshMat = found.mat;
    expect(meshMat?.transparent).toBe(true);
    expect(meshMat?.opacity).toBeCloseTo(0.5, 5);
    h.update(0.1, { mouthShape: 'rest', blink: false, opacity: 1 });
    expect(meshMat?.opacity).toBe(1);
    expect(meshMat?.transparent).toBe(false);
    h.dispose();
  });

  it('dispose is idempotent/final: update after dispose is a no-op', () => {
    const h = createChar3dRig3d(heroSpec());
    h.update(0.4, { mouthShape: 'rest', blink: false });
    const hip = h.bones.leftHip as THREE.Group;
    const before = hip.rotation.z;
    h.dispose();
    expect(() => h.dispose()).not.toThrow();
    h.update(3.3, { mouthShape: 'open', blink: true });
    expect(hip.rotation.z).toBe(before);
  });
});

describe('char3d scale helpers', () => {
  it('computeChar3dRigScale mirrors the cut-out widthPct mapping with the 0.35…1.65 clamp', () => {
    const spec = heroSpec();
    const w = char3dRigWidthMeters(spec);
    // 30% of a 16 m-wide frustum over a 0.616 m rig → ~7.79×, clamped by layer scale 1 (no clamp on result)
    expect(computeChar3dRigScale(30, 1, 8, w)).toBeCloseTo((0.3 * 16) / w, 5);
    expect(computeChar3dRigScale(30, 0.1, 8, w)).toBeCloseTo(((0.3 * 16) / w) * 0.35, 5);
    expect(computeChar3dRigScale(30, 4, 8, w)).toBeCloseTo(((0.3 * 16) / w) * 1.65, 5);
  });

  it('signature is stable under opacity-only changes', () => {
    const base = { kind: 'rig_anchor', char3dRig: heroSpec(), faceRig: undefined, opacity: 1 } as unknown as StageLayer;
    const faded = { ...base, opacity: 0.4 } as unknown as StageLayer;
    expect(char3dLayerSignature(base)).toBe(char3dLayerSignature(faded));
    const other = { ...base, char3dRig: heroSpec({ seed: 7 }) } as unknown as StageLayer;
    expect(char3dLayerSignature(base)).not.toBe(char3dLayerSignature(other));
  });
});
