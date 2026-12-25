/**
 * Ink-Story-Shorts Phase 2 — 2D cut-out billboard rig.
 *
 * Covers `resolveTurnaroundView` azimuth basins + flip side + elevation,
 * headless `createCutoutRig3d` build/pose/dispose (procedural parts, mouth and
 * blink card swaps, overhead swap at the authored threshold, walk-range
 * travel), the shared face/scale helpers, and a source-level parity gate
 * asserting Stage and Export drive the rig through the same module.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  computeCutoutRigScale,
  createCutoutRig3d,
  cutoutLayerSignature,
  cutoutWalkPhaseAt,
  getCutoutFaceState,
  resolveTurnaroundView,
  CUTOUT_RIG_WIDTH_RATIO,
} from '../stage/three/cutoutRig3d';
import { isCutoutRigLayer, isRig3dLayer } from '../stage/three/rigStage3d';
import { stageLayerSchema, type CutoutRigSpec, type RigFaceConfig } from '../types/motionDoc';

const ROOT = path.resolve(__dirname, '../..');
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const camAt = (azimuthDeg: number, elevationDeg = 0, dist = 8) => {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  return V3(Math.cos(el) * Math.cos(az) * dist, Math.sin(el) * dist, Math.cos(el) * Math.sin(az) * dist);
};

describe('resolveTurnaroundView — azimuth basins', () => {
  const facing = V3(1, 0, 0); // +X
  const actor = V3(0, 0, 0);

  it('0° (camera in front) → front, no flip', () => {
    const r = resolveTurnaroundView(facing, camAt(0), actor);
    expect(r.view).toBe('front');
    expect(r.flipX).toBe(false);
    expect(r.elevationDeg).toBeCloseTo(0, 5);
  });

  it('45° → threeQuarter', () => {
    expect(resolveTurnaroundView(facing, camAt(45), actor).view).toBe('threeQuarter');
    expect(resolveTurnaroundView(facing, camAt(-45), actor).view).toBe('threeQuarter');
  });

  it('90° → profile, mirrored only on the +Z side', () => {
    const plusZ = resolveTurnaroundView(facing, camAt(90), actor);
    expect(plusZ.view).toBe('profile');
    expect(plusZ.flipX).toBe(true);
    const minusZ = resolveTurnaroundView(facing, camAt(-90), actor);
    expect(minusZ.view).toBe('profile');
    expect(minusZ.flipX).toBe(false);
  });

  it('180° (behind) → front card reused, mirrored', () => {
    const r = resolveTurnaroundView(facing, camAt(180), actor);
    expect(r.view).toBe('front');
    expect(r.flipX).toBe(true);
  });

  it('reports elevation and stays finite overhead', () => {
    expect(resolveTurnaroundView(facing, camAt(0, 52), actor).elevationDeg).toBeCloseTo(52, 5);
    expect(resolveTurnaroundView(facing, camAt(0, 90), actor).elevationDeg).toBeCloseTo(90, 5);
    expect(resolveTurnaroundView(facing, camAt(0, -30), actor).elevationDeg).toBeCloseTo(-30, 5);
  });

  it('falls back to +X facing for a zero vector and never mutates inputs', () => {
    const zero = V3(0, 0, 0);
    const cam = camAt(0);
    const r = resolveTurnaroundView(zero, cam, actor);
    expect(r.view).toBe('front');
    expect(zero.length()).toBe(0);
    expect(cam.equals(camAt(0))).toBe(true);
  });
});

/* jsdom has no Canvas2D: stub a no-op context so procedural parts still
 * produce distinct canvas textures per part/view/shape. */
const realGetContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  const noop = () => undefined;
  const ctx = new Proxy({}, {
    get: (_t, p) => (typeof p === 'string' ? noop : undefined),
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
});
afterAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockRestore();
  void realGetContext;
});

const baseSpec: CutoutRigSpec = {
  height: 1.75,
  facing: [1, 0, 0],
  overheadSwapDeg: 52,
  tiltStartDeg: 28,
  shadowColorHex: '#263A7A',
  rimTintHex: '#F5D0B5',
  svgRasterSizePx: 512,
  proceduralFallback: true,
};

const cameraAt = (pos: THREE.Vector3) => {
  const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  cam.position.copy(pos);
  return cam;
};

const meshNamed = (root: THREE.Object3D, name: string) => root.getObjectByName(name) as THREE.Mesh | undefined;
const mapOf = (root: THREE.Object3D, name: string) =>
  (meshNamed(root, name)?.material as THREE.MeshBasicMaterial | undefined)?.map;

describe('createCutoutRig3d — headless build', () => {
  it('builds the full layered card set plus flat ground shadow', () => {
    const handle = createCutoutRig3d(baseSpec);
    const names = [
      'cutout-torso', 'cutout-head', 'cutout-eyes', 'cutout-mouth',
      'cutout-armLeft', 'cutout-armRight', 'cutout-legLeft', 'cutout-legRight',
      'cutout-overheadCard', 'cutout-groundShadow',
    ];
    for (const name of names) expect(meshNamed(handle.group, name), name).toBeTruthy();

    const shadow = meshNamed(handle.group, 'cutout-groundShadow')!;
    const shadowMat = shadow.material as THREE.MeshBasicMaterial;
    expect(shadowMat.color.getHexString()).toBe('263a7a');
    expect(shadow.rotation.x).toBeCloseTo(-Math.PI / 2, 6);

    const eyes = meshNamed(handle.group, 'cutout-eyes')!;
    const mouth = meshNamed(handle.group, 'cutout-mouth')!;
    expect((eyes.material as THREE.MeshBasicMaterial).map?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect((mouth.material as THREE.MeshBasicMaterial).toneMapped).toBe(false);
    expect((mouth.material as THREE.MeshBasicMaterial).alphaTest).toBe(0.5);
    handle.dispose();
  });

  it('ready settles and the rig is deterministic for identical inputs', async () => {
    const a = createCutoutRig3d(baseSpec);
    const b = createCutoutRig3d(baseSpec);
    await expect(a.ready).resolves.toBeUndefined();
    const cam = cameraAt(camAt(20));
    const state = { mouthShape: 'round' as const, walkPhase: 0.3, blink: false };
    a.update(1.25, cam, state);
    b.update(1.25, cam, state);
    const armA = a.group.getObjectByName('cutout-armLeft-pivot')!;
    const armB = b.group.getObjectByName('cutout-armLeft-pivot')!;
    expect(armA.rotation.z).toBeCloseTo(armB.rotation.z, 10);
    const walkA = a.group.getObjectByName('cutout-walk')!;
    const walkB = b.group.getObjectByName('cutout-walk')!;
    expect(walkA.position.toArray()).toEqual(walkB.position.toArray());
    a.dispose();
    b.dispose();
  });
});

describe('createCutoutRig3d — update swaps', () => {
  it('swaps mouth + eyes cards from state', () => {
    const handle = createCutoutRig3d(baseSpec);
    const cam = cameraAt(camAt(0));
    handle.update(0, cam, { mouthShape: 'rest', walkPhase: 0, blink: false });
    const restMap = mapOf(handle.group, 'cutout-mouth');
    const openEyesMap = mapOf(handle.group, 'cutout-eyes');
    handle.update(0.1, cam, { mouthShape: 'open', walkPhase: 0, blink: false });
    expect(mapOf(handle.group, 'cutout-mouth')).not.toBe(restMap);
    handle.update(0.2, cam, { mouthShape: 'open', walkPhase: 0, blink: true });
    expect(mapOf(handle.group, 'cutout-eyes')).not.toBe(openEyesMap);
    handle.dispose();
  });

  it('mirrors the art when the camera sees the profile from the +Z side', () => {
    const handle = createCutoutRig3d(baseSpec);
    handle.update(0, cameraAt(camAt(90)), { mouthShape: 'rest', walkPhase: 0, blink: false });
    expect(handle.group.getObjectByName('cutout-art')!.scale.x).toBe(-1);
    handle.update(0, cameraAt(camAt(-90)), { mouthShape: 'rest', walkPhase: 0, blink: false });
    expect(handle.group.getObjectByName('cutout-art')!.scale.x).toBe(1);
    handle.dispose();
  });

  it('tilts between tiltStartDeg and overheadSwapDeg, then swaps to the overhead card', () => {
    const handle = createCutoutRig3d(baseSpec);
    const art = handle.group.getObjectByName('cutout-art')!;
    const overhead = meshNamed(handle.group, 'cutout-overheadCard')!;

    handle.update(0, cameraAt(camAt(0, 40)), { mouthShape: 'rest', walkPhase: 0, blink: false });
    expect(art.visible).toBe(true);
    expect(overhead.visible).toBe(false);

    handle.update(0, cameraAt(camAt(0, 53)), { mouthShape: 'rest', walkPhase: 0, blink: false });
    expect(art.visible).toBe(false);
    expect(overhead.visible).toBe(true);

    handle.update(0, cameraAt(camAt(0, 86)), { mouthShape: 'rest', walkPhase: 0, blink: false });
    expect(overhead.visible).toBe(true);
    const q = handle.group.getObjectByName('cutout-billboard')!.quaternion;
    expect([q.x, q.y, q.z, q.w].every(Number.isFinite)).toBe(true);
    handle.dispose();
  });

  it('honours walkRange travel deterministically', () => {
    const spec: CutoutRigSpec = { ...baseSpec, walkRange: { startPos: [0, 0, 0], endPos: [2, 0, 0], speedMps: 1 } };
    const handle = createCutoutRig3d(spec);
    const cam = cameraAt(camAt(0));
    handle.update(1, cam, { mouthShape: 'rest', walkPhase: cutoutWalkPhaseAt(spec, 1), blink: false });
    const walk = handle.group.getObjectByName('cutout-walk')!;
    expect(walk.position.x).toBeCloseTo(1, 6);
    handle.dispose();
  });

  it('dispose is idempotent and update after dispose is a no-op', () => {
    const handle = createCutoutRig3d(baseSpec);
    handle.update(0, cameraAt(camAt(0)), { mouthShape: 'rest', walkPhase: 0, blink: false });
    handle.dispose();
    expect(() => handle.dispose()).not.toThrow();
    expect(() => handle.update(1, cameraAt(camAt(0)), { mouthShape: 'open', walkPhase: 0.5, blink: true })).not.toThrow();
  });
});

describe('face + scale helpers', () => {
  const faceRig: RigFaceConfig = {
    eyePartId: 'eyesPart',
    mouthPartId: 'mouthPart',
    blinkIntervalSec: 2.6,
    audioLipSync: true,
    visemeMode: 'wordTimed',
    blinkSeed: 42,
    wordTimings: [
      { word: 'boom', start: 0, end: 1 },
      { word: 'see', start: 2, end: 3 },
    ],
  };

  it('wordTimed mode reads mouth shapes from wordTimings, rest in gaps', () => {
    expect(getCutoutFaceState(faceRig, 0.1).mouthShape).toBe('closed');
    expect(getCutoutFaceState(faceRig, 0.5).mouthShape).toBe('round');
    expect(getCutoutFaceState(faceRig, 1.5).mouthShape).toBe('rest');
  });

  it('amplitude mode maps audio level to openness', () => {
    expect(getCutoutFaceState(undefined, 0, 0.9).mouthShape).toBe('open');
    expect(getCutoutFaceState(undefined, 0, 0.25).mouthShape).toBe('wide');
    expect(getCutoutFaceState(undefined, 0, 0).mouthShape).toBe('rest');
  });

  it('blink schedule is seed-deterministic and seed-sensitive', () => {
    const a = Array.from({ length: 60 }, (_, i) => getCutoutFaceState(faceRig, i * 0.5).blink);
    const b = Array.from({ length: 60 }, (_, i) => getCutoutFaceState(faceRig, i * 0.5).blink);
    expect(a).toEqual(b);
    const other: RigFaceConfig = { ...faceRig, blinkSeed: 7 };
    const c = Array.from({ length: 60 }, (_, i) => getCutoutFaceState(other, i * 0.5).blink);
    expect(c).not.toEqual(a);
    expect(a.some(Boolean)).toBe(true);
  });

  it('computeCutoutRigScale honours widthPct literally', () => {
    const s = computeCutoutRigScale(42, 1, 1.64, 1.75);
    expect(s * (1.75 * CUTOUT_RIG_WIDTH_RATIO)).toBeCloseTo(0.42 * 2 * 1.64, 8);
    expect(computeCutoutRigScale(42, 99, 1.64, 1.75)).toBeCloseTo(s * 1.65, 8);
  });

  it('cutoutWalkPhaseAt is 0 without a walk range and wraps with one', () => {
    expect(cutoutWalkPhaseAt(baseSpec, 3)).toBe(0);
    const spec: CutoutRigSpec = { ...baseSpec, walkRange: { startPos: [0, 0, 0], endPos: [2, 0, 0], speedMps: 1 } };
    const p = cutoutWalkPhaseAt(spec, 1);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThan(1);
  });
});

describe('layer gating', () => {
  it('isCutoutRigLayer is opt-in via layer.cutoutRig on rig_anchor', () => {
    const plain = stageLayerSchema.parse({ id: 'l', kind: 'rig_anchor' });
    expect(isCutoutRigLayer(plain)).toBe(false);
    const cutout = stageLayerSchema.parse({ id: 'l', kind: 'rig_anchor', cutoutRig: {} });
    expect(isCutoutRigLayer(cutout)).toBe(true);
    expect(cutout.cutoutRig?.height).toBe(1.75);
    expect(cutout.cutoutRig?.overheadSwapDeg).toBe(52);
  });
});

describe('Stage ↔ Export parity (source gate)', () => {
  it('both hosts build and pose cutouts through the same module', () => {
    const stage = readSrc('src/stage/three/ThreeVolumetricStage.tsx');
    const exp = readSrc('src/export/videoExportEngine.ts');
    for (const src of [stage, exp]) {
      expect(src).toContain('createCutoutRig3d(');
      expect(src).toContain('handle.update(localSec');
      expect(src).toContain('getCutoutFaceState(');
      expect(src).toContain('cutoutLayerSignature(');
      expect(src).toContain('isCutoutRigLayer');
    }
    expect(exp).toContain('await threeRig.prepareCutoutRigs(doc)');
    expect(exp).toContain('await rig.prepareCutoutRigs(relevant)');
    expect(exp).toContain('async prepareCutoutRigs');
  });

  it('headless render serves the app through Vite (SVG MIME by construction)', () => {
    const harness = readSrc('scripts/lib/browserHarness.mjs');
    expect(harness).toContain("from 'vite'");
    expect(harness).not.toContain('content-type');
  });

  it('procedural 3D rig builder stayed untouched by cutout gating', () => {
    const rig = readSrc('src/stage/three/rigStage3d.ts');
    expect(rig).toContain('export function buildRigGroup3d');
    expect(rig).toContain('export function poseRigGroup3d');
    expect(rig).toContain('export function isCutoutRigLayer');
    expect(isRig3dLayer).toBeTypeOf('function');
  });
});

describe('v0.14.19 Part 0.3 — GPU leak fixes (signature, ride-along opacity, disposal)', () => {
  const layerWith = (patch: Record<string, unknown>) =>
    stageLayerSchema.parse({ id: 'actor', kind: 'rig_anchor', cutoutRig: { height: 1.75 }, ...patch });

  it('signature ignores (evaluated) opacity so fades reuse the cached rig', () => {
    expect(cutoutLayerSignature(layerWith({ opacity: 0.2 }))).toBe(cutoutLayerSignature(layerWith({ opacity: 0.95 })));
  });

  it('signature still changes when the authored spec changes', () => {
    expect(cutoutLayerSignature(layerWith({ cutoutRig: { height: 1.9 } })))
      .not.toBe(cutoutLayerSignature(layerWith({})));
  });

  it('update rides opacity on the existing materials; dispose is idempotent and final', () => {
    const handle = createCutoutRig3d({ height: 1.75 } as CutoutRigSpec, {});
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 1, 8);
    handle.update(0, cam, { mouthShape: 'rest', blink: false, walkPhase: 0, opacity: 0.5 });
    const cardMats: THREE.MeshBasicMaterial[] = [];
    handle.group.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshBasicMaterial && m.alphaTest > 0) cardMats.push(m);
    });
    expect(cardMats.length).toBeGreaterThan(0);
    expect(cardMats.every((m) => m.opacity === 0.5 && m.transparent)).toBe(true);
    handle.update(0, cam, { mouthShape: 'rest', blink: false, walkPhase: 0, opacity: 1 });
    expect(cardMats.every((m) => m.opacity === 1 && !m.transparent)).toBe(true);
    expect(() => handle.dispose()).not.toThrow();
    expect(() => handle.dispose()).not.toThrow();
    expect(() => handle.update(0, cam, { mouthShape: 'open', blink: true, walkPhase: 0.3, opacity: 0.2 })).not.toThrow();
  });
});
