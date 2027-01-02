// v0.17 PR4 — Pillar 4 (Living Choreography) + Pillar 5B (World Atmosphere).
//
// Spec §6.1 PR4 stress cases:
//  (1) 6-actor actionSequence (moveTo arc hop → attachTo socket → playClip
//      cross-fade → detach): random scrub 3.2 → 0.4 → 5.8 → 3.2 asserts
//      EXACT equality of every actor state/pivot rotation at t=3.2 s.
//  (2) Multi-gait stride locking: zero foot-skating at speed 0; omitted gait
//      is byte-identical to the legacy biped driver.
//  (3) worldLightClock + 4 emitters × 400 particles: 1 draw call/emitter
//      (one InstancedMesh), 0 Math.random(), bit-identical positions.
// Plus user pins: cel uCelShadowTint driven by the clock + inheritStage
// continuity; moveTo arc above the resolved groundSnap surface.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  beatNodeSchema,
  fxEmitter3dSchema,
  stageLayerSchema,
  surfaceDecal3dSchema,
  worldLightClockStopSchema,
  type ActionClip,
  type ActionStep,
  type StageLayer,
} from '../types/motionDoc';
import { skillLookDev3dSchema } from '../types/packSchema';
import {
  applyAttachPose,
  createRestPointResolver,
  evaluateActionSequence,
  validateActionGraph,
} from '../stage/actionSequence';
import {
  buildProceduralForegroundGroup,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { prepareWorldBeat, resolveActorWorldPlacement } from '../stage/three/worldPlacement3d';
import { buildCelMaterial, type CelUniformHandle } from '../stage/three/shading3d';
import {
  applyWorldLightClockToLights,
  evaluateWorldLightClock,
  resolveBeatWorldLightClockStops,
  resolveWorldLightClockState,
  sunPositionFromAzEl,
  syncWorldLightClockCelTint,
  syncWorldLightClockSky,
} from '../stage/three/worldLightClock';
import { createPhysicalSkyMaterial } from '../stage/three/proceduralPbr3d';
import { PHYSICAL_SKY_DOME } from '../stage/three/materials3d';
import { syncBeatFxAndDecals, type FxBeatSyncArgs } from '../stage/three/fx3d';
import { serializeDocForAi } from '../ai/coDirectorBrain';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const asLayer = (p: Record<string, unknown>): StageLayer => p as unknown as StageLayer;
const part = (id: string, position: [number, number, number] = [0, 0, 0]) => ({
  id,
  kind: 'Pivot3D' as const,
  position,
});

/* ============================== schemas ============================== */

describe('v0.17 PR4 schemas', () => {
  it('walkDriver3d gait defaults to biped; multi-gait joints parse', () => {
    const wd = (joints: Record<string, unknown>) =>
      stageLayerSchema.parse({ id: 'w', kind: 'model3d', walkDriver3d: { enabled: true, joints } } as never).walkDriver3d!;
    expect(wd({ legL: 'a', legR: 'b' }).joints!.gait).toBe('biped');
    expect(wd({ legL: 'a', legR: 'b', rearLegL: 'c', rearLegR: 'd', gait: 'quadruped' }).joints!.rearLegL).toBe('c');
    expect(wd({ legL: 'a', legR: 'b', wheelIds: ['w1', 'w2'], gait: 'wheelTrack' }).joints!.wheelIds).toEqual(['w1', 'w2']);
    expect(stageLayerSchema.safeParse({ id: 'w', kind: 'model3d', walkDriver3d: { joints: { legL: 'a', legR: 'b', gait: 'sideways' } } }).success).toBe(false);
  });

  it('fxEmitter3d + surfaceDecal3d defaults match the Pillar 5B contract', () => {
    const fx = fxEmitter3dSchema.parse({ id: 'e', kind: 'rain' });
    expect(fx.count).toBe(48);
    expect(fx.seed).toBe(1337);
    expect(fx.colorHex).toBe('#FFFFFF');
    expect(fx.originM).toEqual([0, 0, 0]);
    expect(fx.sizeM).toBe(0.08);
    expect(fx33Safe(fxEmitter3dSchema, { id: 'e', kind: 'rain', count: 401 })).toBe(false);
    const decal = surfaceDecal3dSchema.parse({
      id: 'd',
      targetId: 't',
      localPosM: [0, 1, 0],
      sizeM: [0.5, 0.5],
      svgMarkup: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    });
    expect(decal.opacity).toBe(1);
    expect(decal.revealAtPct).toBe(0);
    expect(decal.localNormal).toEqual([0, 1, 0]);
  });

  it('worldLightClock stop ranges are enforced', () => {
    expect(worldLightClockStopSchema.safeParse({ atPct: 0.5, sunAzimuthDeg: 10, sunElevationDeg: 45 }).success).toBe(true);
    expect(worldLightClockStopSchema.safeParse({ atPct: 0.5, sunAzimuthDeg: 10, sunElevationDeg: 91 }).success).toBe(false);
    expect(worldLightClockStopSchema.safeParse({ atPct: 0.5, sunAzimuthDeg: 10, sunElevationDeg: 20, keyIntensity: 9 }).success).toBe(false);
    expect(worldLightClockStopSchema.safeParse({ atPct: 1.4 }).success).toBe(false);
  });

  it('Skill lookDev3d carries fxStyleDefault + worldLightClockDefaults (PR5 rung)', () => {
    const parsed = skillLookDev3dSchema.parse({
      fxStyleDefault: 'cel',
      worldLightClockDefaults: { atPct: 0, sunAzimuthDeg: 40, sunElevationDeg: 30, keyIntensity: 2 },
    });
    expect(parsed.fxStyleDefault).toBe('cel');
    expect(parsed.worldLightClockDefaults?.sunElevationDeg).toBe(30);
  });

  it('serializer allowlists PR4 layers in 3d profiles and strips them in 2d', () => {
    const doc = motionDocSchema.parse({
      version: '0.17.3',
      title: 'pr4 serializer probe',
      format: { widthPx: 1280, heightPx: 720, aspectRatio: '16:9', fps: 30 },
      background: { kind: 'color', colorHex: '#101014' },
      beats: [
        {
          id: 'b1',
          displayName: 'B',
          role: 'premise',
          durationSec: 4,
          worldLightClock: [{ atPct: 0, sunAzimuthDeg: 20, sunElevationDeg: 40, keyIntensity: 2 }],
          layers: [
            {
              id: 'a',
              kind: 'model3d',
              x: 50, y: 50, z: 0, widthPct: 30, heightScale: 1, scale: 1, opacity: 1,
              fxEmitters3d: [{ id: 'e1', kind: 'motes' }],
              surfaceDecals3d: [],
            },
          ],
        },
      ],
    }) as MotionDoc;
    const full = serializeDocForAi(doc, '3d') as { beats: Array<Record<string, unknown>> };
    const layerFull = (full.beats[0].layers as Array<Record<string, unknown>>)[0];
    expect(layerFull.fxEmitters3d).toBeTruthy();
    expect(full.beats[0].worldLightClock).toBeTruthy();
    const strict2d = serializeDocForAi(doc, '2d') as { beats: Array<Record<string, unknown>> };
    const layer2d = (strict2d.beats[0].layers as Array<Record<string, unknown>>)[0];
    expect(layer2d.fxEmitters3d).toBeUndefined();
  });
});

function fx33Safe(schema: { safeParse: (v: unknown) => { success: boolean } }, v: unknown): boolean {
  return schema.safeParse(v).success;
}

/* ============================== pure action evaluator (§6.1-1) ============================== */

const waveClip: ActionClip = {
  id: 'wave',
  durationSec: 2,
  loop: false,
  pivotTracks: {
    armL: [
      { atPct: 0, rotDeg: [0, 0, 0] },
      { atPct: 1, rotDeg: [0, 0, 60] },
    ],
  },
} as ActionClip;

function sixActorLayers(): StageLayer[] {
  const mk = (id: string, steps: ActionStep[], extra: Partial<StageLayer> = {}): StageLayer =>
    asLayer({
      id,
      kind: 'model3d',
      worldPosition: [0, 0, 0],
      parts3d: [part('armL'), part('legL'), part('head')],
      actionClips: [waveClip],
      actionSequence: steps,
      ...extra,
    });
  return [
    mk('hop', [
      { kind: 'moveTo', startSec: 1, durationSec: 2, waypoints: [[0, 0, 0], [2, 0, 1], [4, 0, 2]], arcHeightM: 0.8, orientToPath: true },
      { kind: 'attachTo', startSec: 3.1, targetId: 'anchor', partId: 'armL', offsetM: [0, 0.4, 0] },
      { kind: 'detach', startSec: 5.2 },
    ]),
    mk('waver', [
      { kind: 'playClip', startSec: 0.5, durationSec: 2, clipId: 'wave', blendSec: 0.3, speed: 1 },
      { kind: 'moveTo', startSec: 2.5, durationSec: 1.5, waypoints: [[0, 0, 0], [0, 0, -3]], orientToPath: false, arcHeightM: 0 },
    ]),
    mk('looker', [
      { kind: 'lookAt', startSec: 0, durationSec: 6, pivotId: 'head', worldPoint: [3, 1.5, 4], maxAngleDeg: 75, blendSec: 0.15 },
    ]),
    mk('crosser', [
      { kind: 'playClip', startSec: 0, durationSec: 2, clipId: 'wave', blendSec: 0.1, speed: 1 },
      { kind: 'playClip', startSec: 2.8, durationSec: 2, clipId: 'wave', blendSec: 0.9, speed: 1.5 },
    ]),
    mk('carrier', [{ kind: 'moveTo', startSec: 0, durationSec: 6, waypoints: [[0, 0, 0], [6, 0, 0]], orientToPath: false, arcHeightM: 0 }]),
    mk('anchor', [], { worldPosition: [5, 1, 2] }),
  ];
}

function stateSnapshot(layer: StageLayer, t: number, resolver: (id: string, p?: string) => [number, number, number] | null) {
  const s = evaluateActionSequence(layer.actionSequence ?? [], layer.actionClips ?? [], t, {
    anchorM: layer.worldPosition,
    resolveTargetPointM: resolver,
    resolvePivotPointM: (pid) => resolver(layer.id, pid),
  });
  return {
    offsetM: s.offsetM,
    arcLiftM: s.arcLiftM,
    yawRad: s.yawRad,
    clipId: s.clipId,
    surfaceVariant: s.surfaceVariant,
    attach: s.attach,
    attachPointM: s.attachPointM,
    pivotPose: [...s.pivotPose.entries()].map(([k, v]) => [k, v.pos ?? null, v.rotDeg ?? null, v.scale ?? null, v.weight]),
  };
}

describe('v0.17 PR4 §6.1-1: six-actor scrub-exact actionSequence', () => {
  it('t=3.2 → 0.4 → 5.8 → 3.2 lands bit-identical on every actor', () => {
    const layers = sixActorLayers();
    const at = (t: number) => {
      const resolver = createRestPointResolver({ layers, timeSec: t });
      return layers.map((l) => stateSnapshot(l, t, resolver));
    };
    const first = at(3.2);
    at(0.4);
    at(5.8);
    const back = at(3.2);
    expect(back).toEqual(first);
    // Sanity: the states actually evolved between scrubs.
    expect(at(0.4)).not.toEqual(first);
    expect(at(5.8)).not.toEqual(first);
  });

  it('moveTo: chained travel persists, arc lift peaks mid-hop, yaw follows path', () => {
    const steps: ActionStep[] = [
      { kind: 'moveTo', startSec: 1, durationSec: 2, waypoints: [[0, 0, 0], [2, 0, 0], [4, 0, 0]], arcHeightM: 0.8, orientToPath: true },
    ];
    const mid = evaluateActionSequence(steps, [], 2, {});
    expect(mid.offsetM[0]).toBeCloseTo(2, 6);
    expect(mid.arcLiftM).toBeCloseTo(0.8, 6);
    expect(mid.yawRad).toBeCloseTo(Math.PI / 2, 6);
    const before = evaluateActionSequence(steps, [], 0.5, {});
    expect(before.offsetM).toEqual([0, 0, 0]);
    const after = evaluateActionSequence(steps, [], 3.5, {});
    expect(after.offsetM[0]).toBeCloseTo(4, 6);
    expect(after.arcLiftM).toBe(0);
  });

  it('attachTo uses the latest event; detach clears; pure point includes offset + target travel', () => {
    const layers = sixActorLayers();
    const resolverAt = (t: number) => createRestPointResolver({ layers, timeSec: t });
    const attached = evaluateActionSequence(layers[0].actionSequence ?? [], [], 3.2, {
      resolveTargetPointM: resolverAt(3.2),
    });
    expect(attached.attach?.targetId).toBe('anchor');
    // anchor worldPosition [5,1,2] + part rest 0 + offset [0,0.4,0]
    expect(attached.attachPointM).toEqual([5, 1.4, 2]);
    const detached = evaluateActionSequence(layers[0].actionSequence ?? [], [], 5.8, {
      resolveTargetPointM: resolverAt(5.8),
    });
    expect(detached.attach).toBeNull();
    expect(detached.attachPointM).toBeNull();
  });

  it('playClip cross-fade blends pivot rotation between clips (cosine ramp)', () => {
    const clipB: ActionClip = {
      id: 'hold',
      durationSec: 4,
      loop: false,
      pivotTracks: { armL: [{ atPct: 0, rotDeg: [0, 0, 10] }, { atPct: 1, rotDeg: [0, 0, 10] }] },
    } as ActionClip;
    const steps: ActionStep[] = [
      { kind: 'playClip', startSec: 0, durationSec: 4, clipId: 'hold', blendSec: 0.1, speed: 1 },
      { kind: 'playClip', startSec: 2, durationSec: 2, clipId: 'wave', blendSec: 1, speed: 1 },
    ];
    const s = evaluateActionSequence(steps, [clipB, waveClip], 2.5, {});
    const rot = s.pivotPose.get('armL')?.rotDeg;
    // wave at local 0.5s/2s → u .25 → z 15°; blend weight cosine(0.5)=0.5 → z ≈ 12.5
    expect(rot?.[2]).toBeCloseTo(12.5, 4);
    expect(s.clipId).toBe('wave');
  });

  it('lookAt clamps yaw/pitch to maxAngleDeg and blends in', () => {
    const steps: ActionStep[] = [
      { kind: 'lookAt', startSec: 0, durationSec: 4, pivotId: 'head', worldPoint: [10, 1, 0.1], maxAngleDeg: 30, blendSec: 0.2 },
    ];
    const s = evaluateActionSequence(steps, [], 2, { anchorM: [0, 1, 0] });
    const rot = s.pivotPose.get('head')?.rotDeg;
    expect(rot).toBeTruthy();
    expect(Math.abs(rot![1])).toBeLessThanOrEqual(30);
    expect(rot![1]).toBeCloseTo(30, 4); // ~89° clamped to 30
  });

  it('rest resolver walks part parent chains and the target\u2019s own moveTo', () => {
    const target = asLayer({
      id: 'tgt',
      kind: 'model3d',
      worldPosition: [1, 2, 3],
      rot3dY: 0,
      parts3d: [
        { id: 'a', kind: 'Pivot3D', position: [1, 0, 0], pivot: [0, 0.5, 0], parentPartId: 'b' },
        { id: 'b', kind: 'Pivot3D', position: [0, 1, 0] },
      ],
      actionSequence: [{ kind: 'moveTo', startSec: 0, durationSec: 2, waypoints: [[0, 0, 0], [0, 0, 4]] }],
    });
    const resolve = createRestPointResolver({ layers: [target], timeSec: 1 });
    // base [1,2,3] + moveTo mid [0,0,2] + part chain ([1,0.5,0]+[0,1,0]) = [2, 3.5, 5]
    expect(resolve('tgt', 'a')).toEqual([2, 3.5, 5]);
    expect(resolve('missing')).toBeNull();
  });

  it('validateActionGraph flags attach cycles + dangling clips, clean graphs pass', () => {
    const a = asLayer({ id: 'a', kind: 'model3d', actionSequence: [{ kind: 'attachTo', startSec: 0, targetId: 'b' }] });
    const b = asLayer({ id: 'b', kind: 'model3d', actionSequence: [{ kind: 'attachTo', startSec: 0, targetId: 'a' }] });
    const issues = validateActionGraph([a, b]);
    expect(issues.some((i) => i.code === 'attach_cycle')).toBe(true);
    const bad = asLayer({
      id: 'c',
      kind: 'model3d',
      parts3d: [part('x')],
      actionSequence: [{ kind: 'playClip', startSec: 0, clipId: 'ghost' }],
    });
    expect(validateActionGraph([bad]).some((i) => i.code === 'unknown_clip')).toBe(true);
    expect(validateActionGraph(sixActorLayers())).toEqual([]);
  });

  it('applyAttachPose rides the target\u2019s live matrix (parent + pivot chain)', () => {
    const scene = new THREE.Scene();
    const parent = new THREE.Group();
    parent.position.set(10, 0, 0);
    const pivot = new THREE.Group();
    pivot.position.set(0, 2, 0);
    pivot.rotation.y = Math.PI / 2;
    parent.add(pivot);
    scene.add(parent);
    const actor = new THREE.Group();
    scene.add(actor);
    applyAttachPose(actor, pivot, [1, 0, 0]);
    // local +X after Y-rotation π/2 maps to world -Z: point = (10, 2, -1)
    expect(actor.position.x).toBeCloseTo(10, 5);
    expect(actor.position.y).toBeCloseTo(2, 5);
    expect(actor.position.z).toBeCloseTo(-1, 5);
  });
});

/* ============================== clip application through the updater ============================== */

function gaitLayer(gait?: string): StageLayer {
  return stageLayerSchema.parse({
    id: `g-${gait ?? 'omit'}`,
    kind: 'model3d',
    assembly3d: 'Group3D',
    parts3d: [
      part('legL', [0.15, -0.5, 0]),
      part('legR', [-0.15, -0.5, 0]),
      part('armL', [0.3, 0.1, 0]),
      part('armR', [-0.3, 0.1, 0]),
      part('head', [0, 0.6, 0]),
      part('rearL', [0.15, -0.5, -1]),
      part('rearR', [-0.15, -0.5, -1]),
      part('wheelL', [0.3, -0.4, 0]),
      part('wheelR', [-0.3, -0.4, 0]),
    ],
    splinePath3dPoints: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 4 },
    ],
    splinePath3dDurationSec: 4,
    walkDriver3d: {
      enabled: true,
      strideLengthM: 1,
      legSwingDeg: 30,
      armSwingDeg: 20,
      joints: {
        legL: 'legL', legR: 'legR', armL: 'armL', armR: 'armR', head: 'head',
        rearLegL: 'rearL', rearLegR: 'rearR', wheelIds: ['wheelL', 'wheelR'],
        ...(gait ? { gait } : {}),
      },
    },
  } as never);
}

function partRotX(group: THREE.Group, id: string): number {
  const obj = group.getObjectByName(`group3d-part-${id}`) ?? group.getObjectByName(id);
  return obj ? obj.rotation.x : Number.NaN;
}

describe('v0.17 PR4 §6.1-2: multi-gait stride locking', () => {
  it('omitted gait is byte-identical to explicit biped', () => {
    const la = gaitLayer(undefined);
    const lb = gaitLayer('biped');
    const ga = buildProceduralForegroundGroup(la);
    const gb = buildProceduralForegroundGroup(lb);
    updateProceduralForegroundGroup(ga, la, 2.3);
    updateProceduralForegroundGroup(gb, lb, 2.3);
    for (const j of ['legL', 'legR', 'armL', 'armR', 'head']) {
      expect(partRotX(ga, j)).toBe(partRotX(gb, j));
    }
    expect(Math.abs(partRotX(ga, 'legL'))).toBeGreaterThan(0.05); // actually walking
  });

  it('zero foot-skating at speed 0: gaits rest before start and after settle', () => {
    for (const gait of [undefined, 'biped', 'quadruped', 'avianHop', 'wheelTrack']) {
      const layer = gaitLayer(gait);
      const group = buildProceduralForegroundGroup(layer);
      updateProceduralForegroundGroup(group, layer, 0);
      for (const j of ['legL', 'legR', 'armL', 'armR', 'rearL', 'rearR', 'wheelL', 'wheelR']) {
        expect(partRotX(group, j), `${gait}/${j} at t=0`).toBe(0);
      }
    }
  });

  it('quadruped: diagonal pairs anti-phase (trot)', () => {
    const layer = gaitLayer('quadruped');
    const group = buildProceduralForegroundGroup(layer);
    updateProceduralForegroundGroup(group, layer, 2.3);
    const legL = partRotX(group, 'legL');
    expect(partRotX(group, 'legR')).toBeCloseTo(-legL, 9);
    expect(partRotX(group, 'rearL')).toBeCloseTo(-legL, 9);
    expect(partRotX(group, 'rearR')).toBeCloseTo(legL, 9);
    expect(Math.abs(legL)).toBeGreaterThan(0.05);
  });

  it('avianHop: legs together, wings flapping anti-phase', () => {
    const layer = gaitLayer('avianHop');
    const group = buildProceduralForegroundGroup(layer);
    updateProceduralForegroundGroup(group, layer, 2.3);
    expect(partRotX(group, 'legL')).toBe(partRotX(group, 'legR'));
    expect(partRotX(group, 'armL')).toBeCloseTo(-partRotX(group, 'armR'), 9);
    expect(Math.abs(partRotX(group, 'legL'))).toBeGreaterThan(0.05);
  });

  it('wheelTrack: wheels spin together, legs parked', () => {
    const layer = gaitLayer('wheelTrack');
    const group = buildProceduralForegroundGroup(layer);
    updateProceduralForegroundGroup(group, layer, 2.3);
    expect(partRotX(group, 'legL')).toBe(0);
    expect(partRotX(group, 'legR')).toBe(0);
    expect(partRotX(group, 'wheelL')).toBe(partRotX(group, 'wheelR'));
    expect(Math.abs(partRotX(group, 'wheelL'))).toBeGreaterThan(0.05);
  });

  it('clip pivot poses apply over rest and restore exactly on scrub-back', () => {
    const legClip: ActionClip = {
      id: 'leglift',
      durationSec: 2,
      loop: false,
      pivotTracks: {
        legL: [
          { atPct: 0, rotDeg: [0, 0, 0] },
          { atPct: 1, rotDeg: [40, 0, 0] },
        ],
      },
    } as ActionClip;
    const layer = stageLayerSchema.parse({
      id: 'clippy',
      kind: 'model3d',
      assembly3d: 'Group3D',
      parts3d: [part('legL', [0.1, -0.5, 0]), part('torso', [0, 0.2, 0])],
      actionClips: [legClip],
      actionSequence: [{ kind: 'playClip', startSec: 1, durationSec: 2, clipId: 'leglift', blendSec: 0.2 }],
    } as never);
    const group = buildProceduralForegroundGroup(layer);
    const drive = (t: number) => {
      const state = evaluateActionSequence(layer.actionSequence ?? [], layer.actionClips ?? [], t, {});
      updateProceduralForegroundGroup(group, layer, t, undefined, 0, 0, state);
      return partRotX(group, 'legL');
    };
    const mid1 = drive(2); // clip local 1s of 2s → u .5 → rotX 20°
    const rest = drive(0.5); // before clip start → restored to authored rest
    const mid2 = drive(2);
    expect(mid1).toBeCloseTo(THREE.MathUtils.degToRad(20), 6);
    expect(rest).toBe(0);
    expect(mid1).toBe(mid2);
  });
});

/* ============================== placement arc above snapped surface ============================== */

describe('v0.17 PR4 pin 2: parabolic arc above resolved surface', () => {
  function hopBeat(withAction: boolean) {
    const actor = stageLayerSchema.parse({
      id: 'hopper',
      kind: 'model3d',
      assembly3d: 'Group3D',
      worldPosition: [0, 0.9, 0],
      groundSnap: 'floorPlane',
      parts3d: [{ id: 'body', kind: 'Primitive3D', primitiveShape: 'roundedCube', position: [0, 0, 0], scale: [1, 1, 1] }],
      ...(withAction
        ? {
            actionSequence: [
              { kind: 'moveTo', startSec: 1, durationSec: 2, waypoints: [[0, 0, 0], [2, 0, 2], [2, 0, 4]], arcHeightM: 0.9 },
            ],
          }
        : {}),
    } as never);
    return beatNodeSchema.parse({
      id: 'b',
      displayName: 'B',
      role: 'premise',
      durationSec: 4,
      coordinateSpace: 'worldMeters',
      worldFloorY: 0,
      layers: [actor],
    } as never);
  }

  it('mid-hop Y = snapped sole + arc lift; endpoints unchanged', () => {
    const beatA = hopBeat(true);
    const beatB = hopBeat(false);
    const prepA = prepareWorldBeat(beatA);
    const prepB = prepareWorldBeat(beatB);
    const layerA = beatA.layers[0];
    const layerB = beatB.layers[0];
    const midA = resolveActorWorldPlacement(layerA, beatA, prepA, 2)!;
    const midB = resolveActorWorldPlacement(layerB, beatB, prepB, 2)!;
    expect(midA.position[1] - midB.position[1]).toBeCloseTo(0.9, 6); // arc peak
    // Arc-length param: half of total length (2√2+2) lands 85.36% along segment 1.
    const segTotal = 2 * Math.SQRT2 + 2;
    const midTravel = ((segTotal / 2) / (2 * Math.SQRT2)) * 2;
    expect(midA.position[0] - midB.position[0]).toBeCloseTo(midTravel, 6); // travel lands on surface
    expect(midA.position[2] - midB.position[2]).toBeCloseTo(midTravel, 6);
    const endA = resolveActorWorldPlacement(layerA, beatA, prepA, 3)!;
    const endB = resolveActorWorldPlacement(layerB, beatB, prepB, 3)!;
    expect(endA.position[1]).toBeCloseTo(endB.position[1], 6); // lift gone after landing
    const startA = resolveActorWorldPlacement(layerA, beatA, prepA, 0.5)!;
    const startB = resolveActorWorldPlacement(layerB, beatB, prepB, 0.5)!;
    expect(startA.position[1]).toBeCloseTo(startB.position[1], 6);
  });
});

/* ============================== world light clock ============================== */

describe('v0.17 PR4 pin 3: worldLightClock', () => {
  it('evaluates per-field brackets; unauthored fields stay null', () => {
    const stops = worldLightClockStopSchema.array().parse([
      { atPct: 0, sunAzimuthDeg: 0, sunElevationDeg: 20, keyIntensity: 1, keyColorHex: '#000000' },
      { atPct: 1, sunAzimuthDeg: 90, sunElevationDeg: 60, keyIntensity: 3, keyColorHex: '#FFFFFF', shadowTintHex: '#223344' },
    ]);
    const mid = evaluateWorldLightClock(stops, 0.5);
    expect(mid.sunAzimuthDeg).toBeCloseTo(45, 6);
    expect(mid.keyIntensity).toBeCloseTo(2, 6);
    expect(mid.shadowTintHex).toBe('#223344'); // only authored in last stop → held
    expect(mid.ambientIntensity).toBeNull();
    const grey = mid.keyColorHex!;
    expect(grey.startsWith('#')).toBe(true);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(grey.slice(i, i + 2), 16));
    expect(r).toBe(g);
    expect(g).toBe(b);
    expect(r).toBeGreaterThan(0x40);
    expect(r).toBeLessThan(0xe0);
    const before = evaluateWorldLightClock(stops, 0);
    expect(before.sunAzimuthDeg).toBe(0);
    const after = evaluateWorldLightClock(stops, 1);
    expect(after.sunAzimuthDeg).toBe(90);
  });

  it('inheritStage previous walks back and breaks at a non-inheriting beat', () => {
    const beats = beatNodeSchema.array().parse([
      { id: 'b1', displayName: '1', role: 'premise', durationSec: 2, layers: [], worldLightClock: [{ atPct: 0, sunAzimuthDeg: 10, sunElevationDeg: 30, keyIntensity: 1.5 }] },
      { id: 'b2', displayName: '2', role: 'premise', durationSec: 2, layers: [], inheritStage: 'previous' },
      { id: 'b3', displayName: '3', role: 'premise', durationSec: 2, layers: [], inheritStage: 'previous' },
      { id: 'b4', displayName: '4', role: 'premise', durationSec: 2, layers: [] },
    ] as never);
    expect(resolveBeatWorldLightClockStops(beats, 'b3', undefined, 'previous')?.[0].keyIntensity).toBe(1.5);
    expect(resolveBeatWorldLightClockStops(beats, 'b4', undefined, undefined)).toBeNull();
    expect(resolveBeatWorldLightClockStops(beats, 'b2', [{ atPct: 0, sunAzimuthDeg: 0, sunElevationDeg: 10, keyIntensity: 9 } as never], 'previous')?.[0].keyIntensity).toBe(9);
  });

  it('sun position: az/el on the rig radius', () => {
    expect(sunPositionFromAzEl(0, 0, 5)).toEqual([0, 0, 5]);
    const [x, y, z] = sunPositionFromAzEl(90, 0, 5);
    expect(x).toBeCloseTo(5, 6);
    expect(y).toBeCloseTo(0, 6);
    expect(z).toBeCloseTo(0, 6);
    const [nx, ny, nz] = sunPositionFromAzEl(0, 90, 5);
    expect(nx).toBeCloseTo(0, 6);
    expect(ny).toBeCloseTo(5, 6);
    expect(nz).toBeCloseTo(0, 6);
  });

  it('applies to PBR lights; null fields leave rig values untouched', () => {
    const key = new THREE.DirectionalLight('#FFFFFF', 2);
    key.position.set(3, 0, 4);
    const fill = new THREE.HemisphereLight('#FFFFFF', '#000000', 0.5);
    applyWorldLightClockToLights(
      {
        sunAzimuthDeg: 90, sunElevationDeg: 0, keyColorHex: '#FF0000', keyIntensity: 2.5,
        ambientIntensity: 1.25, shadowTintHex: null, skyTopHex: null, skyHorizonHex: null,
      },
      { key, fill },
    );
    expect(key.intensity).toBe(2.5);
    expect(key.color.getHexString()).toBe('ff0000');
    expect(key.position.x).toBeCloseTo(5, 6); // radius preserved (3-4-5)
    expect(fill.intensity).toBe(1.25);
    applyWorldLightClockToLights(
      {
        sunAzimuthDeg: null, sunElevationDeg: null, keyColorHex: null, keyIntensity: null,
        ambientIntensity: null, shadowTintHex: null, skyTopHex: null, skyHorizonHex: null,
      },
      { key, fill },
    );
    expect(key.intensity).toBe(2.5);
  });

  it('drives cel uCelShadowTint through the stamped handle and restores defaults', () => {
    const cel = { bands: 3 } as never;
    const plain = buildCelMaterial('celQuantized', { colorHex: '#FF0000', opacity: 1, cel, rimStrength: 0 });
    const tinted = buildCelMaterial('celQuantized', {
      colorHex: '#00FF00', opacity: 1, cel, rimStrength: 0.4, shadowTintHex: '#112233',
    });
    const plainHandle = plain.userData.m2mCelUniforms as CelUniformHandle;
    const tintedHandle = tinted.userData.m2mCelUniforms as CelUniformHandle;
    expect(plainHandle).toBeTruthy();
    expect(plainHandle.defaultTintMix).toBe(0);
    expect(tintedHandle.defaultTintMix).toBe(1);
    expect(tintedHandle.defaultTintHex).toBe('#112233');

    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), plain));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), tinted));
    syncWorldLightClockCelTint(root, '#445566');
    expect(plainHandle.tintColor.getHexString()).toBe('445566');
    expect(plainHandle.tintMix.value).toBe(1);
    expect(tintedHandle.tintColor.getHexString()).toBe('445566');
    syncWorldLightClockCelTint(root, null);
    expect(plainHandle.tintMix.value).toBe(0);
    expect(tintedHandle.tintMix.value).toBe(1);
    expect(tintedHandle.tintColor.getHexString()).toBe('112233');
  });

  it('sky ramp: dome clock uniforms default mix 0 (legacy) and follow the clock', () => {
    const mat = createPhysicalSkyMaterial();
    expect(mat.uniforms.uClockMix.value).toBe(0);
    const host = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 8, 6), mat);
    dome.name = PHYSICAL_SKY_DOME;
    host.add(dome);
    syncWorldLightClockSky(host, {
      sunAzimuthDeg: null, sunElevationDeg: null, keyColorHex: null, keyIntensity: null,
      ambientIntensity: null, shadowTintHex: null, skyTopHex: '#010203', skyHorizonHex: '#A0B0C0',
    });
    expect(mat.uniforms.uClockMix.value).toBe(1);
    expect((mat.uniforms.uClockTop.value as THREE.Color).getHexString()).toBe('010203');
    expect((mat.uniforms.uClockHorizon.value as THREE.Color).getHexString()).toBe('a0b0c0');
    syncWorldLightClockSky(host, null);
    expect(mat.uniforms.uClockMix.value).toBe(0);
    // No dome → safe no-op.
    syncWorldLightClockSky(new THREE.Group(), { sunAzimuthDeg: null, sunElevationDeg: null, keyColorHex: null, keyIntensity: null, ambientIntensity: null, shadowTintHex: null, skyTopHex: '#010203', skyHorizonHex: null });
  });

  it('resolveWorldLightClockState prefers beat clock over inheritance', () => {
    const doc = motionDocSchema.parse({
      version: '0.17.3',
      title: 'clock probe',
      format: { widthPx: 640, heightPx: 360, aspectRatio: '16:9', fps: 24 },
      background: { kind: 'color', colorHex: '#000000' },
      beats: [
        { id: 'b1', displayName: '1', role: 'premise', durationSec: 2, layers: [], worldLightClock: [{ atPct: 0, sunAzimuthDeg: 10, sunElevationDeg: 30, keyIntensity: 1.5 }] },
        { id: 'b2', displayName: '2', role: 'premise', durationSec: 2, layers: [], inheritStage: 'previous' },
      ],
    }) as MotionDoc;
    const s1 = resolveWorldLightClockState(doc, doc.beats[0], 0.5);
    const s2 = resolveWorldLightClockState(doc, doc.beats[1], 0.5);
    expect(s1?.keyIntensity).toBe(1.5);
    expect(s2?.keyIntensity).toBe(1.5); // inherited seamlessly
  });
});

/* ============================== FX emitters + decals (§6.1-3) ============================== */

function fxArgs(groups: Map<string, THREE.Group>, layers: StageLayer[], t: number, progress: number, style?: FxBeatSyncArgs['fxStyleDefault']): FxBeatSyncArgs {
  return {
    layers,
    resolveGroup: (id) => groups.get(id),
    resolveObject: (id, partId) => {
      const g = groups.get(id);
      if (!g) return null;
      return partId ? (g.getObjectByName(`group3d-part-${partId}`) ?? g) : g;
    },
    timeSec: t,
    progress,
    beatDurationSec: 6,
    fxStyleDefault: style,
  };
}

function instancedMeshes(root: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) out.push(o as THREE.InstancedMesh);
  });
  return out;
}

describe('v0.17 PR4 §6.1-3: FX emitters deterministic + instanced', () => {
  const kinds = ['rain', 'sparkBurst', 'motes', 'lightShafts'] as const;

  it('4 emitters × 400: one InstancedMesh each, bit-identical after scrub-back', () => {
    const owner = asLayer({
      id: 'o',
      kind: 'model3d',
      fxEmitters3d: kinds.map((kind, i) => ({
        id: `e${i}`, kind, count: 400, seed: 42 + i, colorHex: '#FFAA00', secondaryColorHex: '#FF0044',
      })),
    });
    const groups = new Map([['o', new THREE.Group()]]);
    const g = groups.get('o')!;
    syncBeatFxAndDecals(fxArgs(groups, [owner], 1.3, 0.5));
    const meshes1 = instancedMeshes(g);
    expect(meshes1).toHaveLength(4);
    for (const m of meshes1) expect(m.count).toBe(400);
    const snap = () => meshes1.map((m) => Array.from(m.instanceMatrix.array));
    const a = snap();
    syncBeatFxAndDecals(fxArgs(groups, [owner], 4.7, 0.8));
    const b = snap();
    expect(b).not.toEqual(a);
    syncBeatFxAndDecals(fxArgs(groups, [owner], 1.3, 0.5));
    expect(snap()).toEqual(a); // scrub-exact, closed-form in t
  });

  it('zero Math.random in the FX module (source pin)', () => {
    const src = readFileSync(resolve(__dirname, '../stage/three/fx3d.ts'), 'utf8');
    expect(src).not.toContain('Math.random(');
    expect(src).toContain('mulberry32');
  });

  it('emit window gates instances; removal disposes and detaches the mesh', () => {
    const owner = asLayer({
      id: 'o',
      kind: 'model3d',
      fxEmitters3d: [{ id: 'e0', kind: 'motes', count: 10, startPct: 0.5, endPct: 0.6 }],
    });
    const groups = new Map([['o', new THREE.Group()]]);
    const g = groups.get('o')!;
    syncBeatFxAndDecals(fxArgs(groups, [owner], 1, 0.1));
    expect(instancedMeshes(g)[0].count).toBe(0);
    syncBeatFxAndDecals(fxArgs(groups, [owner], 3.3, 0.55));
    expect(instancedMeshes(g)[0].count).toBe(10);
    const bare = asLayer({ id: 'o', kind: 'model3d', fxEmitters3d: [] });
    syncBeatFxAndDecals(fxArgs(groups, [bare], 3.3, 0.55));
    expect(instancedMeshes(g)).toHaveLength(0);
    expect((g.userData.m2mFxEmitters as Map<string, unknown>).size).toBe(0);
  });

  it('fxStyle resolution: Skill default cel → MeshToonMaterial; vectorCard → MeshBasicMaterial', () => {
    const owner = asLayer({ id: 'o', kind: 'model3d', fxEmitters3d: [{ id: 'e0', kind: 'snow', count: 4 }] });
    const g1 = new THREE.Group();
    syncBeatFxAndDecals(fxArgs(new Map([['o', g1]]), [owner], 1, 0.5, 'cel'));
    expect(instancedMeshes(g1)[0].material).toBeInstanceOf(THREE.MeshToonMaterial);
    const g2 = new THREE.Group();
    syncBeatFxAndDecals(fxArgs(new Map([['o', g2]]), [owner], 1, 0.5, 'vectorCard'));
    expect(instancedMeshes(g2)[0].material).toBeInstanceOf(THREE.MeshBasicMaterial);
    const g3 = new THREE.Group();
    syncBeatFxAndDecals(fxArgs(new Map([['o', g3]]), [asLayer({ id: 'o', kind: 'model3d', fxEmitters3d: [{ id: 'e0', kind: 'snow', count: 4, style: 'cel' }] })], 1, 0.5, 'vectorCard'));
    expect(instancedMeshes(g3)[0].material).toBeInstanceOf(THREE.MeshToonMaterial); // emitter style wins
  });

  it('attached emitter parents to the target object', () => {
    const owner = asLayer({
      id: 'o',
      kind: 'model3d',
      fxEmitters3d: [{ id: 'e0', kind: 'risingPuff', count: 4, attachTargetId: 'tgt', attachPartId: 'armL', originM: [0, 1, 0] }],
    });
    const targetGroup = new THREE.Group();
    const arm = new THREE.Group();
    arm.name = 'group3d-part-armL';
    targetGroup.add(arm);
    const groups = new Map([
      ['o', new THREE.Group()],
      ['tgt', targetGroup],
    ]);
    syncBeatFxAndDecals(fxArgs(groups, [owner], 1, 0.5));
    const mesh = instancedMeshes(targetGroup)[0];
    expect(mesh).toBeTruthy();
    expect(mesh.parent).toBe(arm);
    expect(instancedMeshes(groups.get('o')!)).toHaveLength(0);
  });
});

describe('v0.17 PR4: surface decals', () => {
  const decal = {
    id: 'd1',
    targetId: 't',
    targetPartId: 'body',
    localPosM: [0, 1, 0],
    localNormal: [0, 1, 0],
    sizeM: [0.5, 0.25],
    svgMarkup: '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="80" height="80" fill="#FF0000"/></svg>',
    opacity: 0.8,
    revealAtPct: 0.2,
  };

  function decalScene(withCutaway: boolean) {
    const targetGroup = new THREE.Group();
    const body = new THREE.Group();
    body.name = 'group3d-part-body';
    targetGroup.add(body);
    const target = asLayer({
      id: 't',
      kind: 'model3d',
      ...(withCutaway
        ? { cutaway3d: { enabled: true, mode: 'plane', normal: [0, 1, 0], offsetStartM: 1, offsetEndM: -0.5, startPct: 0.2, endPct: 0.8 } }
        : {}),
    });
    const owner = asLayer({ id: 'o', kind: 'model3d', surfaceDecals3d: [decal] });
    const groups = new Map([
      ['t', targetGroup],
      ['o', new THREE.Group()],
    ]);
    return { targetGroup, body, target, owner, groups };
  }

  it('mounts on the target part, polygon-offset, normal-aligned, reveal-gated', () => {
    const { body, target, owner, groups } = decalScene(false);
    syncBeatFxAndDecals(fxArgs(groups, [target, owner], 1, 0.1));
    const mesh = body.getObjectByName('m2mDecal-d1') as THREE.Mesh;
    expect(mesh).toBeTruthy();
    expect(mesh.visible).toBe(false);
    syncBeatFxAndDecals(fxArgs(groups, [target, owner], 3, 0.5));
    expect(mesh.visible).toBe(true);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    expect(mat.polygonOffset).toBe(true);
    expect(mat.polygonOffsetFactor).toBe(-4);
    expect(mat.opacity).toBeCloseTo(0.8, 6);
    expect(mesh.position.y).toBeCloseTo(1.0015, 6);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
    expect(n.y).toBeCloseTo(1, 6);
    expect(mesh.scale.x).toBeCloseTo(0.5, 6);
    expect(mesh.scale.y).toBeCloseTo(0.25, 6);
    // Removal cleans up.
    syncBeatFxAndDecals(fxArgs(groups, [target, asLayer({ id: 'o', kind: 'model3d' })], 3, 0.5));
    expect(body.getObjectByName('m2mDecal-d1')).toBeUndefined();
  });

  it('honors the target layer cutaway planes', () => {
    const { body, target, owner, groups } = decalScene(true);
    syncBeatFxAndDecals(fxArgs(groups, [target, owner], 3, 0.5));
    const mesh = body.getObjectByName('m2mDecal-d1') as THREE.Mesh;
    const mat = mesh.material as THREE.Material;
    expect(mat.clippingPlanes).toBeTruthy();
    expect(mat.clippingPlanes!.length).toBeGreaterThan(0);
  });
});

/* ============================== host wiring source pins ============================== */

describe('v0.17 PR4 host wiring (Stage ≡ Export source pins)', () => {
  it('both hosts evaluate actions, drive the light clock, and sync FX/decals', () => {
    const stage = readFileSync(resolve(__dirname, '../stage/three/ThreeVolumetricStage.tsx'), 'utf8');
    const exp = readFileSync(resolve(__dirname, '../export/videoExportEngine.ts'), 'utf8');
    for (const src of [stage, exp]) {
      expect(src).toContain('evaluateActionSequence');
      expect(src).toContain('applyWorldLightClockToLights');
      expect(src).toContain('syncWorldLightClockCelTint');
      expect(src).toContain('syncBeatFxAndDecals');
      expect(src).toContain('applyAttachPose');
    }
    expect(stage).toContain("from '../actionSequence'");
    expect(exp).toContain("from '../stage/actionSequence'");
  });
});
