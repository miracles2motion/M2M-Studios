/**
 * Macro 3D Phase 1 (v0.13.5): camera stops + adaptive planes + exploded
 * assembly + part keyframes/coupling + tiered budgets + advanced PBR/patterns.
 *
 * Determinism law: every sampler here is a pure function of authored data, so
 * Stage, Storyboard PNG and MP4 export produce identical frames. Backwards
 * compatibility law: docs without the new fields resolve to the exact legacy
 * numbers (planes 0.1/60, orbit pose, identity explode).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  cameraStopListIssue,
  beatNodeSchema,
  motionChannelSchema,
  motionDocSchema,
  partExplodeConfigSchema,
  partMotionKeyframeSchema,
  envPresetSchema,
  pbrOverridesSchema,
  proceduralSurfacePatternSchema,
  stageLayerSchema,
  type MotionDoc,
} from '../types/motionDoc';
import { motionChannelValueIssue } from '../types/layerBounds';
import {
  LEGACY_CAMERA_FAR,
  LEGACY_CAMERA_NEAR,
  MACRO_AUTO_NEAR,
  cameraWantsMacroFrustum,
  focusDistanceFromWorldDistance,
  resolveCameraPlanes,
  sampleCameraStops,
  withStopDefaults,
} from '../stage/macroCamera3d';
import { ORBIT_RADIUS, resolveCameraPose, resolveCameraTarget } from '../stage/three/sceneRig3d';
import {
  coupledRotationRad,
  partExplodeFactor,
  partExplodePose,
  samplePartKeyframes,
} from '../stage/three/partKinematics';
import { evaluateDynamicFocus, resolveCameraSpaceMatrix } from '../stage/three/cameraStops3d';
import {
  buildProceduralForegroundGroup,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import {
  EXPORT_VERTEX_BUDGET,
  PROCEDURAL_GEOMETRY_BUDGET,
  VERTEX_BUDGET_BY_TIER,
  buildLatheGeometry,
  withVertexBudget,
} from '../stage/three/proceduralGeometry3d';
import {
  createProceduralPatternAuxTexture,
  createProceduralPatternTexture,
  isMachinedPatternKind,
} from '../stage/three/surfaceDetail3d';
import { evaluateMotionLayer, applyMotionEasing } from '../stage/motionEvaluator';
import { evaluateLayerEasingCurve } from '../stage/physics';

const linearKeys = [
  { id: 'k0', timeSec: 0, channel: 'rotY' as const, value: 0, easing: 'linear' as const },
  { id: 'k1', timeSec: 2, channel: 'rotY' as const, value: 90, easing: 'linear' as const },
];

function stop(atPct: number, x: number, overrides: Record<string, unknown> = {}) {
  return { atPct, position: { x, y: 0, z: 0 }, ...overrides };
}

describe('macro camera schema bounds', () => {
  it('rejects near/far planes outside the proposal ranges', () => {
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { nearPlane: 0.001 } })).toThrow();
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { nearPlane: 2 } })).toThrow();
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { farPlane: 4 } })).toThrow();
    // v0.15.02: farPlane headroom widened to 2000 for worldMeters scenes.
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { farPlane: 2001 } })).toThrow();
    const ok = beatNodeSchema.parse({ id: 'b', camera: { nearPlane: 0.002, farPlane: 500 } });
    expect(ok.camera.nearPlane).toBe(0.002);
    expect(ok.camera.farPlane).toBe(500);
  });

  it('caps splineStops at 16 and requires strictly increasing atPct', () => {
    const two = [stop(0, -4), stop(1, 4)];
    expect(beatNodeSchema.parse({ id: 'b', camera: { splineStops: two } }).camera.splineStops).toHaveLength(2);
    const sixteen = Array.from({ length: 16 }, (_, i) => stop(i / 15, -4 + (8 * i) / 15));
    expect(beatNodeSchema.parse({ id: 'b', camera: { splineStops: sixteen } }).camera.splineStops).toHaveLength(16);
    const seventeen = Array.from({ length: 17 }, (_, i) => stop(i / 16, -4));
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { splineStops: seventeen } })).toThrow();
    const flat = [stop(0.5, -4), stop(0.5, 4)];
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { splineStops: flat } })).toThrow(/strictly increase/);
    const descending = [stop(0.8, -4), stop(0.2, 4)];
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { splineStops: descending } })).toThrow(/strictly increase/);
    expect(cameraStopListIssue([{ atPct: 0 }, { atPct: 0 }])).toMatch(/strictly increase/);
    expect(cameraStopListIssue([{ atPct: 0 }, { atPct: 1 }])).toBeUndefined();
  });

  it('requires spaceLayerId when cameraSpace is localToLayer (beat + film)', () => {
    expect(() => beatNodeSchema.parse({ id: 'b', camera: { cameraSpace: 'localToLayer' } })).toThrow(/spaceLayerId/);
    const ok = beatNodeSchema.parse({ id: 'b', camera: { cameraSpace: 'localToLayer', spaceLayerId: 'L1' } });
    expect(ok.camera.spaceLayerId).toBe('L1');
    const valid = motionDocSchema.parse({
      beats: [{ id: 'b', layers: [] }],
      camera3dPath: { points: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }], cameraSpace: 'localToLayer', spaceLayerId: 'b' },
    });
    expect(valid.camera3dPath?.spaceLayerId).toBe('b');
    expect(() =>
      motionDocSchema.parse({
        beats: [{ id: 'b', layers: [] }],
        camera3dPath: { points: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }], cameraSpace: 'localToLayer' },
      }),
    ).toThrow(/spaceLayerId/);
  });

  it('rejects camera target refs pointing at missing layers/parts', () => {
    expect(() =>
      beatNodeSchema.parse({ id: 'b', layers: [], camera: { lookAtTarget: { layerId: 'ghost' } } }),
    ).toThrow(/missing layer ghost/);
    expect(() =>
      beatNodeSchema.parse({
        id: 'b',
        layers: [{ id: 'g', kind: 'model3d', assembly3d: 'Group3D', parts3d: [{ id: 'p1' }] }],
        camera: { focusTarget: { layerId: 'g', partId: 'nope' } },
      }),
    ).toThrow(/missing part nope/);
  });

  it('rejects gear coupling to a missing sibling part', () => {
    expect(() =>
      beatNodeSchema.parse({
        id: 'b',
        layers: [{
          id: 'g',
          kind: 'model3d',
          assembly3d: 'Group3D',
          parts3d: [{ id: 'p1', coupledToPartId: 'ghost' }],
        }],
      }),
    ).toThrow(/couples to missing part ghost/);
  });

  it('bounds part explode config, part keyframes and gear ratio', () => {
    expect(() => partExplodeConfigSchema.parse({ offset: [7, 0, 0] })).toThrow();
    expect(() => partExplodeConfigSchema.parse({ offset: [1, 1, 1], startPct: 0.9, endPct: 0.2 })).toThrow(/endPct/);
    expect(partExplodeConfigSchema.parse({ offset: [1, 0, 0], startPct: 0.2, endPct: 0.8 }).easing ?? 'expoInOut').toBe('expoInOut');
    expect(() =>
      partMotionKeyframeSchema.parse({ id: 'k', timeSec: 0, channel: 'opacity', value: 2 }),
    ).toThrow(/between 0 and 1/);
    expect(() =>
      partMotionKeyframeSchema.parse({ id: 'k', timeSec: 0, channel: 'spinSpeed', value: -99 }),
    ).toThrow(/between -8 and 8/);
    const part = stageLayerSchema.parse({
      id: 'g',
      kind: 'model3d',
      assembly3d: 'Group3D',
      parts3d: [{ id: 'p1', gearRatio: -32, couplingAxis: 'x' }],
    }).parts3d![0];
    expect(part.gearRatio).toBe(-32);
    expect(() =>
      stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'Group3D', parts3d: [{ id: 'p1', gearRatio: 40 }] }),
    ).toThrow();
  });

  it('exports every new motion channel with 0..1 bounds', () => {
    expect(motionChannelSchema.options).toContain('explodeProgress');
    expect(motionChannelSchema.options).toContain('glbClipProgress');
    expect(motionChannelValueIssue('explodeProgress', 1.5)).toMatch(/at most 1/);
    expect(motionChannelValueIssue('glbClipProgress', -0.1)).toMatch(/at least 0/);
    expect(motionChannelValueIssue('explodeProgress', 0.5)).toBeUndefined();
  });

  it('widens geometry caps (parts 256 / tube 128 / segments 128 / bevel 12)', () => {
    // v0.15.02: parts cap raised 128 -> 256 for worldMeters environments.
    const parts = Array.from({ length: 256 }, (_, i) => ({ id: `p${i}` }));
    expect(stageLayerSchema.parse({ id: 'g', kind: 'model3d', assembly3d: 'Group3D', parts3d: parts }).parts3d).toHaveLength(256);
    expect(() =>
      stageLayerSchema.parse({
        id: 'g', kind: 'model3d', assembly3d: 'Group3D',
        parts3d: Array.from({ length: 257 }, (_, i) => ({ id: `p${i}` })),
      }),
    ).toThrow();
    const tube = stageLayerSchema.parse({
      id: 't', kind: 'model3d', assembly3d: 'Tube3D',
      tubePoints: Array.from({ length: 128 }, (_, i) => ({ x: i * 0.01, y: 0, z: 0 })),
    });
    expect(tube.tubePoints).toHaveLength(128);
    expect(stageLayerSchema.parse({ id: 'x', kind: 'model3d', assembly3d: 'Extrude3D', geometryPathData: 'M0 0 L1 0 L1 1 Z', bevelSegments: 12 }).bevelSegments).toBe(12);
    expect(stageLayerSchema.parse({ id: 'y', kind: 'model3d', assembly3d: 'Lathe3D', latheProfile: [{ r: 0.2, y: -1 }, { r: 0.5, y: 1 }], geometrySegments: 128 }).geometrySegments).toBe(128);
    expect(PROCEDURAL_GEOMETRY_BUDGET.maxTubeSegments).toBe(1024);
    expect(PROCEDURAL_GEOMETRY_BUDGET.maxLatheSegments).toBe(128);
  });

  it('exposes advanced PBR bounds, machined patterns and the luxury env preset', () => {
    expect(pbrOverridesSchema.parse({ anisotropy: 1, anisotropyRotation: 6.283, ior: 2.5, thickness: 5, attenuationColor: '#AABBCC', attenuationDistance: 10, dispersion: 1 }).dispersion).toBe(1);
    expect(() => pbrOverridesSchema.parse({ ior: 3 })).toThrow();
    expect(() => pbrOverridesSchema.parse({ dispersion: 1.2 })).toThrow();
    for (const kind of ['brushedLinear', 'brushedRadial', 'wovenCarbon', 'knurledDiamond', 'machinedStripes'] as const) {
      expect(isMachinedPatternKind(kind)).toBe(true);
      expect(proceduralSurfacePatternSchema.parse({ kind, primaryColor: '#111111', secondaryColor: '#222222' }).kind).toBe(kind);
    }
    expect(isMachinedPatternKind('veins')).toBe(false);
    expect(envPresetSchema.options).toContain('luxuryStripStudio');
    expect(envPresetSchema.parse('luxuryStripStudio')).toBe('luxuryStripStudio');
  });

  it('adds step/stepEnd to both easing enums with deterministic evaluation', () => {
    expect(applyMotionEasing('step', 0.01)).toBe(1);
    expect(applyMotionEasing('step', 0)).toBe(0);
    expect(applyMotionEasing('stepEnd', 0.99)).toBe(0);
    expect(applyMotionEasing('stepEnd', 1)).toBe(1);
    expect(evaluateLayerEasingCurve('step', 0.4, 1)).toBe(1);
    expect(evaluateLayerEasingCurve('stepEnd', 0.4, 1)).toBe(0);
    expect(evaluateLayerEasingCurve('stepEnd', 1, 1)).toBe(1);
  });
});

describe('camera stop sampling (pure, deterministic)', () => {
  it('lands exactly on authored stops at every atPct boundary', () => {
    const stops = withStopDefaults(
      [stop(0, -6), stop(0.4, 0), stop(1, 6)],
      { focalMm: 35, rollDeg: 0, aperture: 8, dof: 0.2, focusDistance: 0.5 },
    );
    const at0 = sampleCameraStops(stops, 0)!;
    expect(at0.position[0]).toBeCloseTo(-6, 10);
    const atMid = sampleCameraStops(stops, 0.4)!;
    expect(atMid.position[0]).toBeCloseTo(0, 10);
    const at1 = sampleCameraStops(stops, 1)!;
    expect(at1.position[0]).toBeCloseTo(6, 10);
    // Determinism: identical inputs → byte-identical outputs.
    const again = sampleCameraStops(stops, 0.4)!;
    expect(again.position).toEqual(atMid.position);
  });

  it('returns null for legacy docs without stops', () => {
    expect(sampleCameraStops([], 0.5)).toBeNull();
    expect(sampleCameraStops([stop(0, 0)], 0.5)).toBeNull();
  });

  it('carries per-stop focal/roll/aperture/dof/focus through the sample', () => {
    const stops = withStopDefaults(
      [stop(0, -4, { focalLengthMm: 100, rollDeg: 10, aperture: 1.4, dof: 1, focusDistance: 0.1 }),
       stop(1, 4, { focalLengthMm: 16, rollDeg: -10, aperture: 16, dof: 0, focusDistance: 0.9 })],
      { focalMm: 35, rollDeg: 0, aperture: 8, dof: 0.2, focusDistance: 0.5 },
    );
    const start = sampleCameraStops(stops, 0)!;
    expect(start.focalMm).toBe(100);
    expect(start.rollDeg).toBe(10);
    expect(start.aperture).toBe(1.4);
    const end = sampleCameraStops(stops, 1)!;
    expect(end.focalMm).toBe(16);
    expect(end.focusDistance).toBeCloseTo(0.9, 10);
  });

  it('resolves lookAt target refs over authored lookAt', () => {
    const stops = withStopDefaults(
      [
        { ...stop(0, -4), lookAtTarget: { layerId: 'g' }, lookAtWorld: [1, 2, 3] as [number, number, number] },
        { ...stop(1, 4), lookAtTarget: { layerId: 'g' }, lookAtWorld: [5, 6, 7] as [number, number, number] },
      ],
      { focalMm: 35, rollDeg: 0, aperture: 8, dof: 0.2, focusDistance: 0.5 },
    );
    const mid = sampleCameraStops(stops, 0.5)!;
    expect(mid.lookAt).toEqual([3, 4, 5]);
  });
});

describe('adaptive near/far planes', () => {
  it('keeps the exact legacy rig when planes and macro tracking are absent', () => {
    expect(resolveCameraPlanes(undefined, false)).toEqual({ near: LEGACY_CAMERA_NEAR, far: LEGACY_CAMERA_FAR });
    expect(cameraWantsMacroFrustum(undefined)).toBe(false);
    expect(cameraWantsMacroFrustum({})).toBe(false);
  });

  it('auto-tightens near/far together on macro shots', () => {
    expect(cameraWantsMacroFrustum({ focusTarget: { layerId: 'g' } })).toBe(true);
    expect(cameraWantsMacroFrustum({ nearPlane: 0.02 })).toBe(true);
    const planes = resolveCameraPlanes(undefined, true);
    expect(planes.near).toBe(MACRO_AUTO_NEAR);
    expect(planes.far).toBeCloseTo(MACRO_AUTO_NEAR * 8000, 6); // 40
    const authored = resolveCameraPlanes({ nearPlane: 0.02 }, false);
    expect(authored.near).toBe(0.02);
    expect(authored.far).toBe(160); // near × 8000 when near < 0.05
    const farWins = resolveCameraPlanes({ nearPlane: 0.02, farPlane: 50 }, false);
    expect(farWins).toEqual({ near: 0.02, far: 50 });
    const macroNear = resolveCameraPlanes({ nearPlane: 0.5 }, true);
    expect(macroNear.near).toBe(0.5); // authored near wins even when macro
    expect(macroNear.far).toBe(LEGACY_CAMERA_FAR);
  });

  it('maps live world distance into the 0..1 focus space', () => {
    expect(focusDistanceFromWorldDistance(8.5)).toBeCloseTo(0.5, 10);
    expect(focusDistanceFromWorldDistance(17)).toBe(1);
    expect(focusDistanceFromWorldDistance(99)).toBe(1);
    expect(focusDistanceFromWorldDistance(0)).toBe(0.5);
  });
});

describe('legacy camera pose is bit-identical without stops', () => {
  it('orbit pose matches the historical formula', () => {
    const pose = resolveCameraPose({ camPitchDeg: 10, camYawDeg: 30, camRollDeg: 5, localProgress: 0.3 });
    const pitchRad = (10 * Math.PI) / 180;
    const yawRad = (30 * Math.PI) / 180;
    expect(pose.position[0]).toBeCloseTo(ORBIT_RADIUS * Math.cos(pitchRad) * Math.sin(yawRad), 10);
    expect(pose.position[1]).toBeCloseTo(ORBIT_RADIUS * Math.sin(pitchRad), 10);
    expect(pose.position[2]).toBeCloseTo(ORBIT_RADIUS * Math.cos(pitchRad) * Math.cos(yawRad), 10);
    expect(pose.focalMm).toBeUndefined();
    expect(pose.stopLookAt).toBeUndefined();
    const target = resolveCameraTarget(
      beatNodeSchema.parse({ id: 'b', camera: { lookAt: { x: 1, y: 2, z: 3 } } }),
      38, 16 / 9, 0.5,
    );
    expect(target).toEqual([1, 2, 3]);
  });
});

describe('exploded assembly + part keyframes + gear coupling', () => {
  it('gates the explode factor by startPct/endPct with expoInOut easing', () => {
    const cfg = { startPct: 0.2, endPct: 0.8, easing: 'expoInOut' as const };
    expect(partExplodeFactor(cfg, 0)).toBe(0);
    expect(partExplodeFactor(cfg, 0.1)).toBe(0);
    expect(partExplodeFactor(cfg, 0.9)).toBe(1);
    expect(partExplodeFactor(cfg, 0.5)).toBeCloseTo(0.5, 5); // expoInOut is symmetric at the midpoint
    expect(partExplodeFactor(undefined, 1)).toBe(0);
  });

  it('is exactly identity at explodeProgress 0 and exact full offset at 1 (recouple)', () => {
    const cfg = partExplodeConfigSchema.parse({ offset: [1.5, -0.5, 0.75], rotDeg: 90, scaleMul: 2, startPct: 0, endPct: 1 });
    const idle = partExplodePose(cfg, 0);
    expect(idle).toEqual({ offset: [0, 0, 0], rotAxis: expect.anything(), rotRad: 0, scale: 1 });
    const full = partExplodePose(cfg, 1);
    expect(full.offset).toEqual([1.5, -0.5, 0.75]);
    expect(full.rotRad).toBeCloseTo(Math.PI / 2, 10);
    expect(full.scale).toBe(2);
    // Radial axis is the normalised offset direction.
    const len = Math.hypot(1.5, -0.5, 0.75);
    expect(full.rotAxis[0]).toBeCloseTo(1.5 / len, 10);
  });

  it('samples part keyframes with ends holding and linear interpolation', () => {
    const keys = [
      { id: 'a', timeSec: 0, channel: 'posX' as const, value: -2, easing: 'linear' as const },
      { id: 'b', timeSec: 1, channel: 'posX' as const, value: 2, easing: 'linear' as const },
      { id: 'c', timeSec: 0, channel: 'opacity' as const, value: 1, easing: 'linear' as const },
      { id: 'd', timeSec: 1, channel: 'opacity' as const, value: 0, easing: 'linear' as const },
    ];
    expect(samplePartKeyframes(keys, 0.5)!.posX).toBeCloseTo(0, 10);
    expect(samplePartKeyframes(keys, -1)!.posX).toBe(-2);
    expect(samplePartKeyframes(keys, 9)!.opacity).toBe(0);
    expect(samplePartKeyframes(undefined, 1)).toBeUndefined();
  });

  it('couples child rotation to the parent keyframes × gearRatio and recouples exactly', () => {
    const spec = { motionKeyframes: linearKeys, gearRatio: 2, couplingAxis: 'y' as const };
    expect(coupledRotationRad(spec, 0)).toEqual([0, 0, 0]);
    const mid = coupledRotationRad(spec, 1);
    expect(mid[1]).toBeCloseTo((45 * Math.PI) / 180 * 2, 10);
    expect(coupledRotationRad(spec, 2)[1]).toBeCloseTo((90 * Math.PI) / 180 * 2, 10);
    // Absolute mapping: parent back at 0 (new track) → child exactly 0.
    const backHome = { motionKeyframes: [linearKeys[0]], gearRatio: 2, couplingAxis: 'y' as const };
    expect(coupledRotationRad(backHome, 5)).toEqual([0, 0, 0]);
    const rotXKeys = [
      { id: 'rx0', timeSec: 0, channel: 'rotX' as const, value: 0, easing: 'linear' as const },
      { id: 'rx1', timeSec: 2, channel: 'rotX' as const, value: 90, easing: 'linear' as const },
    ];
    const axisX = coupledRotationRad({ motionKeyframes: rotXKeys, gearRatio: 1, couplingAxis: 'x' }, 1);
    expect(axisX[1]).toBe(0);
    expect(axisX[0]).toBeCloseTo(Math.PI / 4, 10);
  });

  it('locks the rest-state fit cache: explode never rescales the assembly', () => {
    const baseParts = [
      { id: 'p1', position: [1, 0, 0] as [number, number, number], primitiveShape: 'roundedCube' as const },
      { id: 'p2', position: [-1, 0.5, 0] as [number, number, number], primitiveShape: 'sphere' as const },
    ];
    const resting = stageLayerSchema.parse({
      id: 'g', kind: 'model3d', assembly3d: 'Group3D', parts3d: baseParts,
    });
    const exploding = stageLayerSchema.parse({
      id: 'g', kind: 'model3d', assembly3d: 'Group3D',
      parts3d: baseParts.map((p) => ({ ...p, explode: { offset: [3, 0, 0] } })),
    });
    const groupA = buildProceduralForegroundGroup(resting);
    const groupB = buildProceduralForegroundGroup(exploding);
    const scaleA = (groupA.getObjectByName('group3d-normalized') as THREE.Group).scale.x;
    const scaleB = (groupB.getObjectByName('group3d-normalized') as THREE.Group).scale.x;
    expect(scaleB).toBe(scaleA); // fit computed from the rest bbox only
    const part = groupB.getObjectByName('group3d-part-p1')!;
    // Capture the REST world position (fit is locked at build time).
    updateProceduralForegroundGroup(groupB, { ...exploding, explodeProgress: 0 }, 0, undefined, 0);
    groupB.updateMatrixWorld(true);
    const rest = new THREE.Vector3();
    part.getWorldPosition(rest);
    expect(rest.length()).toBeGreaterThan(0.05); // placed inside the fitted assembly
    // Driving explodeProgress to 1 moves parts but never touches the fit scale.
    const exploded = { ...exploding, explodeProgress: 1 };
    updateProceduralForegroundGroup(groupB, exploded, 0, undefined, 1);
    updateProceduralForegroundGroup(groupB, exploded, 1.5, undefined, 1);
    expect((groupB.getObjectByName('group3d-normalized') as THREE.Group).scale.x).toBe(scaleA);
    groupB.updateMatrixWorld(true);
    const moved = new THREE.Vector3();
    part.getWorldPosition(moved);
    expect(moved.distanceTo(rest)).toBeGreaterThan(0.3); // part translated away from rest
    // explodeProgress 0 → back to the rest pose exactly (recouple).
    updateProceduralForegroundGroup(groupB, { ...exploding, explodeProgress: 0 }, 0, undefined, 0);
    groupB.updateMatrixWorld(true);
    const home = new THREE.Vector3();
    part.getWorldPosition(home);
    expect(home.distanceTo(rest)).toBeLessThan(1e-6);
  });
});

describe('keyframed explodeProgress reaches the evaluated layer', () => {
  it('evaluateMotionLayer samples the new channels like any other channel', () => {
    const layer = stageLayerSchema.parse({
      id: 'm',
      kind: 'model3d',
      assembly3d: 'Primitive3D',
      motionKeyframes: [
        { id: 'e0', timeSec: 0, channel: 'explodeProgress', value: 0, easing: 'linear' },
        { id: 'e1', timeSec: 2, channel: 'explodeProgress', value: 1, easing: 'linear' },
        { id: 'g0', timeSec: 0, channel: 'glbClipProgress', value: 0, easing: 'linear' },
        { id: 'g1', timeSec: 1, channel: 'glbClipProgress', value: 1, easing: 'linear' },
      ],
    });
    const mid = evaluateMotionLayer(layer, 1);
    expect(mid.explodeProgress).toBeCloseTo(0.5, 6);
    expect(mid.glbClipProgress).toBeCloseTo(1, 6); // glb keys end at t=1, ends hold
    const start = evaluateMotionLayer(layer, 0);
    expect(start.explodeProgress).toBe(0);
    expect(start.glbClipProgress).toBe(0);
  });
});

describe('tiered vertex budgets', () => {
  it('maps low/balanced/cinema to 60k/120k/200k and exports at cinema', () => {
    expect(VERTEX_BUDGET_BY_TIER).toEqual({ low: 60_000, balanced: 120_000, cinema: 200_000 });
    expect(EXPORT_VERTEX_BUDGET).toBe(200_000);
    expect(PROCEDURAL_GEOMETRY_BUDGET.maxVertices).toBe(60_000); // legacy default preserved
  });

  it('scopes the active budget with withVertexBudget (restore on exit)', () => {
    const profile = Array.from({ length: 64 }, (_, i) => ({ r: 0.5, y: i / 63 }));
    // 64 × 128 lathe ≈ 8.2k vertices: passes the default, fails a 5k scope.
    expect(() => buildLatheGeometry(profile, 128)).not.toThrow();
    expect(() => withVertexBudget(5_000, () => buildLatheGeometry(profile, 128))).toThrow(/limit is 5000/);
    // Budget restores after the scope exits.
    expect(() => buildLatheGeometry(profile, 128)).not.toThrow();
    expect(() => withVertexBudget(EXPORT_VERTEX_BUDGET, () => buildLatheGeometry(profile, 128))).not.toThrow();
  });
});

describe('machined procedural patterns', () => {
  const base = { kind: 'brushedLinear' as const, primaryColor: '#8A8F98', secondaryColor: '#2B2E33', scale: 8, seed: 7, lineWidth: 2.5 };

  it('builds albedo + paired roughness/bump maps deterministically', () => {
    const albedo = createProceduralPatternTexture(base, 64);
    const rough = createProceduralPatternAuxTexture(base, 64, 'roughness');
    const bump = createProceduralPatternAuxTexture(base, 64, 'bump');
    const roughData = (rough.image as { data: Uint8Array }).data;
    const bumpData = (bump.image as { data: Uint8Array }).data;
    expect(albedo.image.width).toBe(64);
    expect(roughData[0]).not.toBe(bumpData[0]); // channels describe different quantities
    const albedo2 = createProceduralPatternTexture({ ...base, seed: 8 }, 64);
    const a1 = (albedo.image as { data: Uint8Array }).data;
    const a2 = (albedo2.image as { data: Uint8Array }).data;
    expect(Array.from(a2.slice(0, 32))).not.toEqual(Array.from(a1.slice(0, 32))); // seed changes output
    const roughAgain = createProceduralPatternAuxTexture(base, 64, 'roughness');
    expect(Array.from((roughAgain.image as { data: Uint8Array }).data)).toEqual(Array.from(roughData)); // cache-stable determinism
  });

  it('builds every machined kind without throwing', () => {
    for (const kind of ['brushedLinear', 'brushedRadial', 'wovenCarbon', 'knurledDiamond', 'machinedStripes'] as const) {
      const tex = createProceduralPatternTexture({ ...base, kind }, 32);
      expect(tex.image.width).toBe(32);
      const aux = createProceduralPatternAuxTexture({ ...base, kind }, 32, 'bump');
      expect(aux.image.width).toBe(32);
    }
  });
});

describe('dynamic focus (bokeh feed)', () => {
  it('follows a focusTarget through the data-only world distance', () => {
    const beat = beatNodeSchema.parse({
      id: 'b',
      durationSec: 3,
      layers: [{ id: 'L1', kind: 'shape', x: 50, y: 50, z: 0 }],
      camera: { pitchX: 0, yawY: 0, focusTarget: { layerId: 'L1' } },
    });
    const focus = evaluateDynamicFocus(beat, 1, { fovDeg: 38, aspect: 16 / 9, localProgress: 0.33 });
    // Camera orbits at (0, 0, 8.5); the layer maps to the origin → d = 8.5 → 0.5.
    expect(focus.focusDistance).toBeCloseTo(0.5, 3);
    expect(focus.aperture).toBe(beat.camera.aperture);
    expect(focus.dof).toBe(beat.camera.dof);
  });

  it('falls back to the legacy rack evaluator without a focusTarget', () => {
    const beat = beatNodeSchema.parse({ id: 'b', durationSec: 3, layers: [], camera: {} });
    const focus = evaluateDynamicFocus(beat, 1, { fovDeg: 38, aspect: 16 / 9, localProgress: 0.33 });
    expect(focus.focusDistance).toBe(beat.camera.focusDistance);
  });
});

describe('cameraSpace localToLayer matrix', () => {
  it('returns null for world space or unknown layers and strips rotation on demand', () => {
    const group = new THREE.Group();
    group.position.set(4, 0, 0);
    group.rotation.y = Math.PI / 2;
    group.updateMatrixWorld(true);
    const cache = new Map([['L1', { group }]]);
    expect(resolveCameraSpaceMatrix(cache, { cameraSpace: 'world' })).toBeNull();
    expect(resolveCameraSpaceMatrix(cache, { cameraSpace: 'localToLayer' })).toBeNull();
    expect(resolveCameraSpaceMatrix(cache, undefined)).toBeNull();
    expect(resolveCameraSpaceMatrix(cache, { cameraSpace: 'localToLayer', spaceLayerId: 'missing' })).toBeNull();
    const withRot = resolveCameraSpaceMatrix(cache, { cameraSpace: 'localToLayer', spaceLayerId: 'L1' })!;
    expect(withRot.elements[0]).toBeCloseTo(0, 6); // 90° Y rotation
    const noRot = resolveCameraSpaceMatrix(cache, { cameraSpace: 'localToLayer', spaceLayerId: 'L1', spaceInheritRotation: false })!;
    expect(noRot.elements[0]).toBeCloseTo(1, 6);
    const pos = new THREE.Vector3().setFromMatrixPosition(noRot);
    expect(pos.x).toBeCloseTo(4, 6);
  });
});

describe('MotionDoc backwards compatibility', () => {
  it('a v0.13.00-shaped doc parses with the new fields absent (undefined, not defaulted)', () => {
    const legacy: MotionDoc = motionDocSchema.parse({
      title: 'Legacy',
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 3,
          camera: { splinePoints: [{ x: 0, y: 0, z: 5 }, { x: 2, y: 0, z: 5 }] },
          layers: [{ id: 'l1', kind: 'shape', x: 50, y: 50 }],
        },
      ],
    });
    const beat = legacy.beats[0];
    expect(beat.camera.splineStops).toBeUndefined();
    expect(beat.camera.nearPlane).toBeUndefined();
    expect(beat.camera.lookAtTarget).toBeUndefined();
    expect(beat.layers[0].explodeProgress).toBeUndefined();
    expect(beat.layers[0].glbClipProgress).toBeUndefined();
    // Legacy pose path: no stop extras leak out.
    const pose = resolveCameraPose({
      camPitchDeg: beat.camera.pitchX,
      camYawDeg: beat.camera.yawY,
      camRollDeg: beat.camera.rollZ,
      splinePoints: beat.camera.splinePoints,
      localProgress: 0.5,
      stops: undefined,
      stopProgress: 0.5,
    });
    expect(pose.focalMm).toBeUndefined();
    expect(pose.stopLookAt).toBeUndefined();
    expect(resolveCameraPlanes(beat.camera, cameraWantsMacroFrustum(beat.camera))).toEqual({ near: 0.1, far: 60 });
  });
});
