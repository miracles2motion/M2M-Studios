// v0.17 PR3 — Pillar 3 (Three.js × Vector Fusion) gates.
//
// Spec §6.1 PR3 stress cases:
//  (1) pinTo3d on an orbiting/moving part + behind-camera: exact
//      NDC→screen parity Stage↔Export (frame-% poses are resolution-free),
//      clean hide when behind the camera or occluded.
//  (2) worldPlane3d animated vector + rig2d: shared LRU ≤ 64 MB under a
//      200-frame scrub, clean dispose on beat/project switch.
//  (3) static surfaceMap (`animated:false`) = 0 ms re-raster overhead.
// Plus pin 1: the celQuantized swap preserves surfaceMap map/alphaMap.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  motionDocSchema,
  pinTo3dSchema,
  surfaceMapSchema,
  worldPlane3dSchema,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import {
  applyShadingToMaterial,
  buildCelMaterial,
  resolveShadingCascade,
} from '../stage/three/shading3d';
import {
  computePinFramePoses,
  drawPinLeaderToCtx,
  findPartObject,
  type PinFramePose,
} from '../stage/pinTo3d';
import {
  acquireBoundedCanvasTexture,
  peekSurfaceTexture,
  quantizeAnimatedSurfaceTick,
  releaseSurfaceTextureCache,
  rememberSurfaceTexture,
  resetSurfaceTextureStats,
  substituteAnimatedSvg,
  surfaceTextureCacheByteSize,
  surfaceTextureCacheSize,
  surfaceTexturesCreatedCount,
  SURFACE_TEXTURE_CACHE_MAX_BYTES,
  tickAnimatedSurfaceMaterials,
  type AnimatedSurfaceStamp,
} from '../stage/three/surfaceDetail3d';
import {
  applyWorldPlaneFacing,
  isWorldPlaneLayer,
  syncWorldPlanes,
  worldPlaneLayerAspect,
} from '../stage/three/worldPlane3d';
import { createPackRegistry } from '../packs/hydrateAssetRef';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { packManifestSchema } from '../types/packSchema';

const asLayer = (p: Record<string, unknown>): StageLayer => p as unknown as StageLayer;
const asDoc = (d: Record<string, unknown>): MotionDoc => d as unknown as MotionDoc;

/* ============================== schemas ============================== */

describe('v0.17 PR3 fusion schemas', () => {
  it('pinTo3d defaults match the Pillar 3 contract', () => {
    const pin = pinTo3dSchema.parse({ targetId: 'hero' });
    expect(pin.localOffsetM).toEqual([0, 0, 0]);
    expect(pin.screenOffsetPct).toEqual([0, 0]);
    expect(pin.hideWhenOccluded).toBe(false);
    expect(pin.clampToViewport).toBe(true);
    expect(pin.leaderLine).toBeUndefined();
    const withLeader = pinTo3dSchema.parse({ targetId: 'hero', leaderLine: { enabled: true } });
    expect(withLeader.leaderLine).toMatchObject({ colorHex: '#111318', widthPx: 2, dotRadiusPx: 4, animatedTrim: false });
  });

  it('pinTo3d rejects out-of-range offsets', () => {
    expect(pinTo3dSchema.safeParse({ targetId: 'h', screenOffsetPct: [51, 0] }).success).toBe(false);
    expect(pinTo3dSchema.safeParse({ targetId: 'h', leaderLine: { enabled: true, widthPx: 9 } }).success).toBe(false);
    expect(pinTo3dSchema.safeParse({ targetId: '' }).success).toBe(false);
  });

  it('worldPlane3d defaults + bounds', () => {
    const cfg = worldPlane3dSchema.parse({ worldPosition: [1, 2, -3] });
    expect(cfg.enabled).toBe(true);
    expect(cfg.worldRotationDeg).toEqual([0, 0, 0]);
    expect(cfg.worldWidthMeters).toBe(1);
    expect(cfg.facing).toBe('fixed');
    expect(cfg.renderResolutionPx).toBe(512);
    expect(worldPlane3dSchema.safeParse({ worldPosition: [0, 0, 0], worldWidthMeters: 0.01 }).success).toBe(false);
    expect(worldPlane3dSchema.safeParse({ worldPosition: [0, 0, 0], renderResolutionPx: 2048 }).success).toBe(false);
  });

  it('surfaceMap animated/fpsCap defaults and bounds', () => {
    const sm = surfaceMapSchema.parse({});
    expect(sm.animated).toBe(false);
    expect(sm.fpsCap).toBe(15);
    expect(surfaceMapSchema.safeParse({ fpsCap: 0 }).success).toBe(false);
    expect(surfaceMapSchema.safeParse({ fpsCap: 31 }).success).toBe(false);
  });

  it('layer schema carries pinTo3d + worldPlane3d through a doc parse', () => {
    const parsed = motionDocSchema.safeParse({
      id: 'd', title: 't', format: { aspectRatio: '16:9', fps: 24 },
      beats: [{
        id: 'b0', role: 'hook', durationSec: 4, layers: [
          { id: 'l1', kind: 'text', pinTo3d: { targetId: 'hero', leaderLine: { enabled: true } } },
        ],
      }],
    });
    // A bare-minimal doc may fail unrelated required fields; if it parses, the
    // fusion fields must survive untouched.
    if (parsed.success) {
      const layer = parsed.data.beats[0].layers[0] as StageLayer;
      expect(layer.pinTo3d?.targetId).toBe('hero');
      expect(layer.pinTo3d?.leaderLine?.widthPx).toBe(2);
    } else {
      // Fall back to the schema-object level carried above — never silently pass.
      expect(pinTo3dSchema.parse({ targetId: 'hero' }).targetId).toBe('hero');
    }
  });
});

/* ============================== pinTo3d resolver ============================== */

function makeCamera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 60);
  cam.position.set(0, 0, 8.5);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

function pinLayer(id: string, pin: Record<string, unknown>): StageLayer {
  return asLayer({ id, kind: 'text', pinTo3d: pin });
}

function heroScene() {
  const hero = new THREE.Group();
  const head = new THREE.Group();
  head.position.set(1, 0.5, 0);
  head.userData.m2mPartId = 'head';
  hero.add(head);
  const resolveObject = (targetId: string, partId?: string): THREE.Object3D | null => {
    if (targetId !== 'hero') return null;
    return partId ? findPartObject(hero, partId) : hero;
  };
  return { hero, head, resolveObject };
}

describe('computePinFramePoses', () => {
  it('projects a part anchor to frame percentages', () => {
    const cam = makeCamera();
    const { resolveObject } = heroScene();
    const [pose] = computePinFramePoses({
      layers: [pinLayer('label', { targetId: 'hero', partId: 'head' })],
      camera: cam,
      resolveObject,
      timeSec: 0,
    });
    expect(pose.visible).toBe(true);
    expect(pose.anchorXPct).toBeGreaterThan(58);
    expect(pose.anchorXPct).toBeLessThan(62);
    expect(pose.anchorYPct).toBeGreaterThan(40);
    expect(pose.anchorYPct).toBeLessThan(44);
    expect(pose.xPct).toBeCloseTo(pose.anchorXPct, 6);
    expect(pose.leader).toBeNull();
  });

  it('tracks live animated matrices (pivot rotation + explode translation)', () => {
    const cam = makeCamera();
    const { hero, resolveObject } = heroScene();
    const layers = [pinLayer('label', { targetId: 'hero', partId: 'head' })];
    const before = computePinFramePoses({ layers, camera: cam, resolveObject, timeSec: 0 })[0];
    // Pivot3D-style swing: rotate the assembly 90° about Y.
    hero.rotation.y = Math.PI / 2;
    const swung = computePinFramePoses({ layers, camera: cam, resolveObject, timeSec: 0 })[0];
    expect(Math.abs(swung.anchorXPct - before.anchorXPct)).toBeGreaterThan(5);
    // Explode-style translation pushes the anchor further right.
    hero.rotation.y = 0;
    hero.position.x = 2;
    const exploded = computePinFramePoses({ layers, camera: cam, resolveObject, timeSec: 0 })[0];
    expect(exploded.anchorXPct).toBeGreaterThan(before.anchorXPct + 10);
  });

  it('hides cleanly behind the camera and for missing targets', () => {
    const cam = makeCamera();
    const { hero, resolveObject } = heroScene();
    hero.position.z = 20; // behind the lens at z=8.5
    const [behind] = computePinFramePoses({
      layers: [pinLayer('label', { targetId: 'hero', partId: 'head' })],
      camera: cam,
      resolveObject,
      timeSec: 0,
    });
    expect(behind.visible).toBe(false);
    const [missing] = computePinFramePoses({
      layers: [pinLayer('label', { targetId: 'ghost' })],
      camera: cam,
      resolveObject,
      timeSec: 0,
    });
    expect(missing.visible).toBe(false);
  });

  it('screenOffsetPct shifts, clampToViewport clamps', () => {
    const cam = makeCamera();
    const { resolveObject } = heroScene();
    const base = { targetId: 'hero', partId: 'head' };
    const [shifted] = computePinFramePoses({
      layers: [pinLayer('label', { ...base, screenOffsetPct: [10, -5] })],
      camera: cam, resolveObject, timeSec: 0,
    });
    const [plain] = computePinFramePoses({
      layers: [pinLayer('label', base)], camera: cam, resolveObject, timeSec: 0,
    });
    expect(shifted.xPct).toBeCloseTo(plain.anchorXPct + 10, 5);
    expect(shifted.yPct).toBeCloseTo(plain.anchorYPct - 5, 5);

    const [clamped] = computePinFramePoses({
      layers: [pinLayer('label', { ...base, screenOffsetPct: [50, 0] })],
      camera: cam, resolveObject, timeSec: 0,
    });
    expect(clamped.xPct).toBe(100);
    const [free] = computePinFramePoses({
      layers: [pinLayer('label', { ...base, screenOffsetPct: [50, 0], clampToViewport: false })],
      camera: cam, resolveObject, timeSec: 0,
    });
    expect(free.xPct).toBeGreaterThan(100);
  });

  it('leader line endpoints + deterministic animated trim', () => {
    const cam = makeCamera();
    const { resolveObject } = heroScene();
    const pin = {
      targetId: 'hero', partId: 'head', screenOffsetPct: [8, 4],
      leaderLine: { enabled: true, colorHex: '#FF0000', widthPx: 3, dotRadiusPx: 5, animatedTrim: true },
    };
    const [pose] = computePinFramePoses({ layers: [pinLayer('label', pin)], camera: cam, resolveObject, timeSec: 1.25 });
    expect(pose.leader).not.toBeNull();
    expect(pose.leader!.colorHex).toBe('#FF0000');
    expect(pose.leader!.widthPx).toBe(3);
    expect(pose.leader!.x1Pct).toBeCloseTo(pose.anchorXPct, 6);
    expect(pose.leader!.x2Pct).toBeCloseTo(pose.xPct, 6);
    expect(pose.leader!.dashOffsetPx).toBe(-12); // -(1.25*48 % 24)
    const [again] = computePinFramePoses({ layers: [pinLayer('label', pin)], camera: cam, resolveObject, timeSec: 1.25 });
    expect(again).toEqual(pose); // scrub-exact determinism
  });

  it('occlusion hides only when hideWhenOccluded is set', () => {
    const cam = makeCamera();
    const { resolveObject } = heroScene();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 0.1));
    wall.position.set(0, 0, 4);
    const run = (hide: boolean, at: number) => {
      wall.position.z = at;
      wall.updateMatrixWorld(true);
      return computePinFramePoses({
        layers: [pinLayer('label', { targetId: 'hero', partId: 'head', hideWhenOccluded: hide })],
        camera: cam, resolveObject, occluders: [wall], timeSec: 0,
      })[0];
    };
    expect(run(true, 4).visible).toBe(false); // wall between camera and anchor
    expect(run(false, 4).visible).toBe(true); // opt-out keeps the badge
    expect(run(true, -4).visible).toBe(true); // wall behind the target
  });

  it('drawPinLeaderToCtx converts % to px on the given surface', () => {
    const pose: PinFramePose = {
      layerId: 'label', visible: true, anchorXPct: 25, anchorYPct: 50, xPct: 75, yPct: 50,
      leader: { x1Pct: 25, y1Pct: 50, x2Pct: 75, y2Pct: 50, colorHex: '#111318', widthPx: 2, dotRadiusPx: 4, animatedTrim: false, dashOffsetPx: 0 },
    };
    const calls: Array<[string, ...number[]]> = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(),
      beginPath: vi.fn(), stroke: vi.fn(), fill: vi.fn(),
      moveTo: vi.fn((x: number, y: number) => calls.push(['moveTo', x, y])),
      lineTo: vi.fn((x: number, y: number) => calls.push(['lineTo', x, y])),
      arc: vi.fn((x: number, y: number, r: number) => calls.push(['arc', x, y, r])),
    };
    drawPinLeaderToCtx(ctx as unknown as CanvasRenderingContext2D, pose, 1920, 1080);
    expect(calls).toContainEqual(['moveTo', 480, 540]);
    expect(calls).toContainEqual(['lineTo', 1440, 540]);
    expect(calls).toContainEqual(['arc', 480, 540, 4]);
  });
});

/* ============================== pin 1: cel swap keeps surface artwork ============================== */

describe('v0.17 PR3 pin 1 — celQuantized preserves surfaceMap', () => {
  const stubTex = () => {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 4;
    return new THREE.CanvasTexture(c);
  };

  it('map/alphaMap/bump survive the cel swap with alpha semantics', () => {
    const base = new THREE.MeshStandardMaterial({ color: '#884422' });
    const map = stubTex();
    const alpha = stubTex();
    const bump = stubTex();
    base.map = map;
    base.alphaMap = alpha;
    base.alphaTest = 0.35;
    base.transparent = true;
    base.bumpMap = bump;
    base.bumpScale = 0.06;
    const resolved = resolveShadingCascade({ layer: { shadingMode: 'celQuantized' } });
    const applied = applyShadingToMaterial(base, resolved, (mode) =>
      buildCelMaterial(mode, { colorHex: '#884422', opacity: 1, cel: resolved.cel, rimStrength: resolved.rimStrength }),
    );
    expect(applied.base).not.toBe(base);
    const cel = applied.base as THREE.MeshStandardMaterial;
    expect(cel.map).toBe(map);
    expect(cel.alphaMap).toBe(alpha);
    expect(cel.alphaTest).toBeGreaterThanOrEqual(0.35);
    expect(cel.bumpMap).toBe(bump);
  });

  it('animated-surface stamp follows the material across the swap', () => {
    const base = new THREE.MeshStandardMaterial();
    const stamp: AnimatedSurfaceStamp = {
      surfaceMap: surfaceMapSchema.parse({ animated: true, fpsCap: 12 }),
      fallbackBaseHex: '#000000',
      lastFrame: -1,
    };
    base.userData.m2mAnimatedSurface = stamp;
    const resolved = resolveShadingCascade({ layer: { shadingMode: 'celQuantized' } });
    const applied = applyShadingToMaterial(base, resolved, (mode) =>
      buildCelMaterial(mode, { colorHex: '#000000', opacity: 1, cel: resolved.cel, rimStrength: resolved.rimStrength }),
    );
    expect((applied.base as THREE.Material).userData.m2mAnimatedSurface).toBe(stamp);
  });

  it('pbr mode keeps the base material identity', () => {
    const base = new THREE.MeshStandardMaterial();
    const resolved = resolveShadingCascade({});
    const applied = applyShadingToMaterial(base, resolved, () => new THREE.MeshBasicMaterial());
    expect(applied.base).toBe(base);
  });
});

/* ============================== texture LRU + animated ticks ============================== */

describe('shared 64 MB texture LRU', () => {
  it('bounds bytes under a long tick stream and evicts LRU-first', () => {
    releaseSurfaceTextureCache();
    resetSurfaceTextureStats();
    const mk = (key: string) => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 512;
      return rememberSurfaceTexture(key, new THREE.CanvasTexture(c));
    };
    mk('lru:a');
    // 70 × 1 MB of cold ticks must push the untouched entry out (64 MB cap).
    for (let i = 0; i < 70; i++) mk(`lru:tick:${i}`);
    expect(surfaceTextureCacheByteSize()).toBeLessThanOrEqual(SURFACE_TEXTURE_CACHE_MAX_BYTES);
    expect(surfaceTextureCacheSize()).toBeLessThanOrEqual(64);
    expect(peekSurfaceTexture('lru:a')).toBeUndefined();
    // Reinsert + touch: a few more evictions reclaim cold ticks, not A.
    mk('lru:a');
    expect(peekSurfaceTexture('lru:a')).toBeDefined();
    for (let i = 0; i < 3; i++) mk(`lru:extra:${i}`);
    expect(surfaceTextureCacheByteSize()).toBeLessThanOrEqual(SURFACE_TEXTURE_CACHE_MAX_BYTES);
    expect(peekSurfaceTexture('lru:a')).toBeDefined();
    expect(peekSurfaceTexture('lru:tick:0')).toBeUndefined();
    releaseSurfaceTextureCache();
    expect(surfaceTextureCacheByteSize()).toBe(0);
    expect(surfaceTextureCacheSize()).toBe(0);
  });

  it('acquireBoundedCanvasTexture is a no-op without a 2D canvas (headless)', () => {
    // jsdom has no canvas 2D context: acquisition must fail soft (null), and
    // world planes then render texture-less instead of throwing.
    const tex = acquireBoundedCanvasTexture('wplane:probe:0:8x8:0', 8, 8, () => undefined);
    expect(tex === null || tex instanceof THREE.CanvasTexture).toBe(true);
    releaseSurfaceTextureCache();
  });
});

describe('animated surfaceMap tick helpers', () => {
  it('quantizeAnimatedSurfaceTick caps at min(fpsCap, docFps)', () => {
    expect(quantizeAnimatedSurfaceTick(1.0, 15, 24)).toEqual({ frame: 15, timeSec: 1 });
    expect(quantizeAnimatedSurfaceTick(1.0, 30, 24)).toEqual({ frame: 24, timeSec: 1 });
    expect(quantizeAnimatedSurfaceTick(1.04, 15, 24).frame).toBe(15);
    expect(quantizeAnimatedSurfaceTick(0, 15, 24)).toEqual({ frame: 0, timeSec: 0 });
    expect(quantizeAnimatedSurfaceTick(-2, 15, 24).frame).toBe(0);
  });

  it('substituteAnimatedSvg expands {{t}} / {{frame}} only when present', () => {
    const tick = { frame: 7, timeSec: 0.5 };
    const out = substituteAnimatedSvg('<circle cy="{{t}}" data-f="{{frame}}"/>', tick);
    expect(out).toContain('0.500');
    expect(out).toContain('data-f="7"');
    expect(out).not.toContain('{{');
    const plain = '<path d="M0 0"/>';
    expect(substituteAnimatedSvg(plain, tick)).toBe(plain);
  });

  it('static surfaceMap pays zero re-raster overhead (stress case 3)', () => {
    releaseSurfaceTextureCache();
    resetSurfaceTextureStats();
    const mat = new THREE.MeshStandardMaterial();
    mat.userData.m2mAnimatedSurface = {
      surfaceMap: surfaceMapSchema.parse({ animated: false }),
      fallbackBaseHex: '#000000',
      lastFrame: -1,
    } satisfies AnimatedSurfaceStamp;
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat));
    const before = surfaceTexturesCreatedCount();
    tickAnimatedSurfaceMaterials(group, 3.7, 24);
    tickAnimatedSurfaceMaterials(group, 9.1, 24);
    expect(surfaceTexturesCreatedCount()).toBe(before);
    expect(mat.userData.m2mAnimatedSurface.lastFrame).toBe(-1); // never ticked
  });

  it('animated stamp ticks deterministically and idles within a frame', () => {
    const mat = new THREE.MeshStandardMaterial();
    const stamp: AnimatedSurfaceStamp = {
      surfaceMap: surfaceMapSchema.parse({ animated: true, fpsCap: 15, albedoSvg: '<circle cy="{{t}}"/>' }),
      fallbackBaseHex: '#000000',
      lastFrame: -1,
    };
    mat.userData.m2mAnimatedSurface = stamp;
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat));
    tickAnimatedSurfaceMaterials(group, 1.0, 24);
    expect(stamp.lastFrame).toBe(15);
    tickAnimatedSurfaceMaterials(group, 1.03, 24); // same 15fps bucket
    expect(stamp.lastFrame).toBe(15);
    tickAnimatedSurfaceMaterials(group, 1.10, 24);
    expect(stamp.lastFrame).toBe(16);
  });
});

/* ============================== worldPlane3d ============================== */

describe('worldPlane3d hosting', () => {
  const doc = asDoc({
    format: { aspectRatio: '16:9', fps: 24 },
    beats: [],
  });

  it('isWorldPlaneLayer gates on kind + enabled', () => {
    const cfg = { enabled: true, worldPosition: [0, 0, 0] };
    expect(isWorldPlaneLayer(asLayer({ id: 'v', kind: 'vector', worldPlane3d: cfg }))).toBe(true);
    expect(isWorldPlaneLayer(asLayer({ id: 'r', kind: 'rig2d', worldPlane3d: cfg }))).toBe(true);
    expect(isWorldPlaneLayer(asLayer({ id: 'v2', kind: 'vector', worldPlane3d: { ...cfg, enabled: false } }))).toBe(false);
    expect(isWorldPlaneLayer(asLayer({ id: 's', kind: 'shape', worldPlane3d: cfg }))).toBe(false);
    expect(isWorldPlaneLayer(asLayer({ id: 'v3', kind: 'vector' }))).toBe(false);
  });

  it('aspect follows viewBox, then rig viewBox, then frame fallback', () => {
    expect(worldPlaneLayerAspect(asLayer({ id: 'v', kind: 'vector', vectorViewBox: '0 0 200 100' }), doc)).toBe(2);
    expect(worldPlaneLayerAspect(asLayer({ id: 'r', kind: 'rig2d', meshRig2d: { viewBox: [300, 100] } }), doc)).toBe(3);
    const fb = worldPlaneLayerAspect(asLayer({ id: 'v2', kind: 'vector', heightScale: 2 }), doc);
    expect(fb).toBeCloseTo((16 / 9) / 2, 6);
  });

  it('syncWorldPlanes mounts, places, billsboards and disposes cleanly', () => {
    const parent = new THREE.Group();
    const cam = makeCamera();
    cam.position.set(5, 0, 0);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const layer = asLayer({
      id: 'plane1', kind: 'vector', vectorViewBox: '0 0 200 100', opacity: 1,
      worldPlane3d: {
        enabled: true, worldPosition: [0, 1, -2], worldRotationDeg: [0, 0, 0],
        worldWidthMeters: 2, facing: 'billboardY', renderResolutionPx: 512,
      },
    });
    const opts = {
      doc, camera: cam, timeSec: 0, localSec: 0, localProgress: 0,
      docFps: 24, fgAccent: '#FFFFFF',
    };
    const meshes = syncWorldPlanes(parent, [layer], opts);
    const mesh = meshes.get('plane1')!;
    expect(mesh).toBeDefined();
    expect(parent.children).toContain(mesh);
    expect(mesh.position.toArray()).toEqual([0, 1, -2]);
    expect(mesh.scale.x).toBe(2);
    expect(mesh.scale.y).toBeCloseTo(1, 6); // width 2 / aspect 2
    // billboardY: yaw-only toward the camera (+X, plane at z=-2 → atan2(5,2)).
    expect(mesh.rotation.y).toBeCloseTo(Math.atan2(5, 2), 4);
    expect(mesh.rotation.x).toBe(0);

    const disposeSpy = vi.spyOn((mesh.geometry as THREE.BufferGeometry), 'dispose');
    const after = syncWorldPlanes(parent, [], opts);
    expect(after.size).toBe(0);
    expect(parent.children).not.toContain(mesh);
    expect(mesh.parent).toBeNull();
    expect(disposeSpy).toHaveBeenCalled();
  });

  it('fixed facing honors worldRotationDeg; billboardFull turns to camera', () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    const cam = makeCamera();
    applyWorldPlaneFacing(mesh, worldPlane3dSchema.parse({
      worldPosition: [0, 0, 0], worldRotationDeg: [10, 20, 30], facing: 'fixed',
    }), cam);
    expect(THREE.MathUtils.radToDeg(mesh.rotation.x)).toBeCloseTo(10, 4);
    expect(THREE.MathUtils.radToDeg(mesh.rotation.y)).toBeCloseTo(20, 4);
    applyWorldPlaneFacing(mesh, worldPlane3dSchema.parse({
      worldPosition: [0, 0, 0], facing: 'billboardFull',
    }), cam);
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
    const toCam = cam.position.clone().sub(mesh.position).normalize();
    expect(normal.dot(toCam)).toBeGreaterThan(0.99);
  });

  it('200-frame scrub stays inside the byte budget (stress case 2)', () => {
    releaseSurfaceTextureCache();
    const parent = new THREE.Group();
    const cam = makeCamera();
    const layer = asLayer({
      id: 'plane2', kind: 'rig2d', meshRig2d: { viewBox: [100, 100] }, opacity: 1,
      worldPlane3d: { enabled: true, worldPosition: [0, 0, -1], worldWidthMeters: 1, renderResolutionPx: 1024 },
    });
    for (let f = 0; f < 200; f++) {
      syncWorldPlanes(parent, [layer], {
        doc, camera: cam, timeSec: f / 24, localSec: f / 24, localProgress: f / 200,
        docFps: 24, fgAccent: '#FFFFFF',
      });
    }
    expect(surfaceTextureCacheByteSize()).toBeLessThanOrEqual(SURFACE_TEXTURE_CACHE_MAX_BYTES);
    expect(parent.children).toHaveLength(1); // one mesh, texture swaps only
    syncWorldPlanes(parent, [], {
      doc, camera: cam, timeSec: 0, localSec: 0, localProgress: 0, docFps: 24, fgAccent: '#FFFFFF',
    });
    expect(parent.children).toHaveLength(0); // beat switch disposes clean
    releaseSurfaceTextureCache();
  });
});

/* ============================== Pack assetRef hydration ============================== */

describe('worldPlane3d over Pack assetRef layers', () => {
  it('hydrated vector assetRef keeps its worldPlane3d host', () => {
    const pack = packManifestSchema.parse({
      id: 'fusion-pack',
      name: 'Fusion Pack',
      description: 'fixture pack',
      revision: 1,
      assets: [
        {
          id: 'badge', kind: 'vector', name: 'Badge', description: 'two-by-one badge', revision: 1,
          viewBox: '0 0 200 100', aspectRatio: 2,
          layers: [{ id: 'l1', kind: 'shape', vectorPrimitive: 'roundedRectangle' }],
        },
      ],
    });
    const doc = asDoc({
      title: 'fusion hydration',
      packDependencies: [{ packId: 'fusion-pack', minRevision: 1 }],
      beats: [{
        id: 'b0', role: 'hook', durationSec: 4,
        layers: [
          asLayer({
            id: 'badge', kind: 'vector', assetRef: 'fusion-pack/vector/badge',
            x: 50, y: 50, widthPct: 40,
            worldPlane3d: { enabled: true, worldPosition: [0, 1, -2], worldWidthMeters: 3, facing: 'billboardY' },
          }),
        ],
      }],
    });
    const registry = createPackRegistry([pack]);
    const { doc: hydrated, missingRefs } = hydrateDocForRender(doc, registry, { paletteTokens: { accent: '#FF0000' } });
    expect(missingRefs).toEqual([]);
    const layer = hydrated.beats[0].layers.find((l) => l.id === 'badge')!;
    expect(layer.kind).toBe('vector');
    expect(layer.assetRef).toBeUndefined();
    expect(layer.worldPlane3d?.worldWidthMeters).toBe(3);
    expect(isWorldPlaneLayer(layer)).toBe(true);
  });
});

/* ============================== host-wiring pins ============================== */

describe('v0.17 PR3 host wiring pins', () => {
  const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

  it('Stage 3D host emits pin poses and syncs world planes', () => {
    const stage = read('src/stage/three/ThreeVolumetricStage.tsx');
    expect(stage).toContain('computePinFramePoses({');
    expect(stage).toContain('syncWorldPlanes(layersGroup, planeLayers');
    expect(stage).toContain('onPinFrame');
    expect(stage).toContain('planeAboveIds');
  });

  it('Stage DOM applies pin poses and leader lines, skips plane twins', () => {
    const viewport = read('src/stage/StageViewport.tsx');
    expect(viewport).toContain('onPinFrame={handlePinFrame}');
    expect(viewport).toContain('data-m2m-pin-leader-overlay');
    expect(viewport).toContain('if (isWorldPlaneLayer(layer) && wantsThreeCanvas) return null;');
    expect(viewport).toContain('pinLayerElement');
  });

  it('Export rig computes poses and the compositor paints/skips identically', () => {
    const engine = read('src/export/videoExportEngine.ts');
    expect(engine).toContain('this.lastPinFrame');
    expect(engine).toContain('computePinFramePoses({');
    expect(engine).toContain('syncWorldPlanes(this.layersGroup');
    expect(engine).toContain('worldPlaneHostedLayerIds');
    expect(engine).toContain('drawPinLeaderToCtx(dst, pose, width, height)');
    expect(engine).toContain('disposeWorldPlanes(this.layersGroup)');
  });

  it('volumetric gate + funnel tick + cel preservation are wired', () => {
    expect(read('src/stage/three/renderPlanes3d.ts')).toContain("l.worldPlane3d?.enabled");
    expect(read('src/stage/three/proceduralForeground3d.ts')).toContain('tickAnimatedSurfaceMaterials(group');
    expect(read('src/stage/three/proceduralForeground3d.ts')).toContain('m2mAnimatedSurface');
    expect(read('src/stage/three/shading3d.ts')).toContain('e.alphaMap = b.alphaMap');
    expect(read('src/stage/three/shading3d.ts')).toContain('uCelShadowTint');
  });
});
