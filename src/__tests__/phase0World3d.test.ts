// v0.15.0 PR0 · Part B gates B1–B3 — world-meters grounding, stride-locked
// locomotion, actor collision. All pure/deterministic (no renderer), which
// is exactly what guarantees Stage ↔ Export ↔ CLI parity: both render loops
// resolve placements through these same functions.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  capsuleAabbPenetration,
  lintBeatActorCollisions,
  lintDocActorCollisions,
  simulateActorPath,
  type ObstacleBox,
  type PathSample,
} from '../stage/three/actorCollision3d';
import { resolveFloorSurfaceY, resolveGroundSnapY, worldLayerScale } from '../stage/three/worldGrounding3d';
import {
  buildSplineArcLut,
  evaluateTangentHeading,
  evaluateWalkKinematics,
  sampleArcLut,
} from '../stage/three/worldLocomotion3d';
import { prepareWorldBeat, resolveActorWorldPlacement } from '../stage/three/worldPlacement3d';
import { importProjectJson } from '../export/projectJson';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const part = (id: string, position: [number, number, number], scale: [number, number, number], extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'Primitive3D',
  primitiveShape: 'sphere',
  primitiveColor: '#888888',
  geometrySegments: 12,
  position,
  scale,
  ...extra,
});

// ---------------------------------------------------------------- B1 ------

describe('v0.15.0 Gate B1 — worldMeters + groundSnap grounding', () => {
  const film = () =>
    importProjectJson(
      JSON.stringify({
        title: 'Grounding Probe',
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 4,
            coordinateSpace: 'worldMeters',
            worldFloorY: 0,
            layers: [
              {
                id: 'set',
                kind: 'model3d',
                assembly3d: 'Group3D',
                worldPosition: [0, 0, 0],
                parts3d: [
                  part('plaza', [0, -0.084, 0], [6, 0.1, 6], { collider: 'floor' }),
                  part('terrace', [2, 0.096, 0], [3, 0.6, 3], { collider: 'floor' }),
                ],
              },
              {
                id: 'walker',
                kind: 'model3d',
                assembly3d: 'Group3D',
                // Authored standing on the terrace (y≈0.55); surfaceRaycast
                // refines the soles flush onto the 0.6 m terrace top.
                worldPosition: [2, 0.55, 0],
                worldScaleMeters: 1.35,
                groundSnap: 'surfaceRaycast',
                parts3d: [part('body', [0, 1, 0], [0.6, 1.8, 0.6])],
              },
              {
                id: 'walker_plaza',
                kind: 'model3d',
                assembly3d: 'Group3D',
                worldPosition: [-2, 0, 0],
                worldScaleMeters: 1.35,
                groundSnap: 'surfaceRaycast',
                parts3d: [part('body', [0, 1, 0], [0.6, 1.8, 0.6])],
              },
            ],
          },
        ],
      }),
    ).doc;

  it('character soles sit flush on plaza (0 m) and upper terrace (0.6 m) within 5 mm', () => {
    const doc = film();
    const beat = doc.beats[0];
    const prep = prepareWorldBeat(beat);
    expect(prep.floors.length).toBe(2);
    // Canonical sphere base 1.68 (v0.15.02): body scaleY 1.8 -> height 3.024,
    // centre y=1 -> spans -0.512..2.512 local. worldScaleMeters normalises the
    // rendered height to 1.35 m regardless of the base constant.
    const scale = worldLayerScale(3.024, 1.35);
    const restMinY = -0.512;
    const terraceWalker = beat.layers.find((l) => l.id === 'walker')!;
    const plazaWalker = beat.layers.find((l) => l.id === 'walker_plaza')!;
    const onTerrace = resolveActorWorldPlacement(terraceWalker, beat, prep, 0)!;
    const onPlaza = resolveActorWorldPlacement(plazaWalker, beat, prep, 0)!;
    expect(Math.abs(onTerrace.position[1] + restMinY * scale - 0.6)).toBeLessThan(0.005);
    expect(Math.abs(onPlaza.position[1] + restMinY * scale - 0)).toBeLessThan(0.005);
    expect(onTerrace.scale).toBeCloseTo(scale, 6);
  });

  it('floorPlane mode rests soles at worldFloorY + groundOffsetM; raycast falls back to the floor plane', () => {
    const floors = [{ min: [10, -0.1, 10] as [number, number, number], max: [12, 0.5, 12] as [number, number, number] }];
    const plane = resolveGroundSnapY({
      mode: 'floorPlane', floors, x: 0, z: 0, anchorY: 2, restMinYLocal: -0.9, scale: 0.75,
      worldFloorY: 0.2, groundOffsetM: 0.05,
    });
    expect(plane.surfaceY).toBeCloseTo(0.25, 9);
    expect(plane.originY + -0.9 * 0.75).toBeCloseTo(0.25, 9);
    // Nothing underneath (0,0) -> fallback worldFloorY, snap window respected.
    expect(resolveFloorSurfaceY(floors, 0, 0, 0, 0.5, 1, 0.2)).toBe(0.2);
    expect(resolveFloorSurfaceY(floors, 11, 11, 0, 0.5, 1, 0.2)).toBe(0.5);
    expect(resolveFloorSurfaceY(floors, 11, 11, 5, 0.5, 1, 0.2)).toBe(0.2); // above step-up window
  });
});

// ---------------------------------------------------------------- B2 ------

describe('v0.15.0 Gate B2 — stride-locked walk + tangent heading', () => {
  const straight = buildSplineArcLut([
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 2 },
  ]);

  it('leg phase advances strictly with arc length: phase = 2π·s/stride', () => {
    const at = (t: number) =>
      evaluateWalkKinematics({ lut: straight, durationSec: 4, timeSec: t, strideLengthM: 0.8 });
    expect(straight.total).toBeCloseTo(2, 3);
    expect(at(2).phaseRad).toBeCloseTo((2 * Math.PI * 1) / 0.8, 2);
    expect(at(3).phaseRad - at(1).phaseRad).toBeCloseTo((2 * Math.PI * 1) / 0.8, 2);
    expect(at(1).moveWeight).toBeCloseTo(1, 1);
  });

  it('settles to zero at stop: no skating when speed is 0', () => {
    const at = (t: number) =>
      evaluateWalkKinematics({ lut: straight, durationSec: 4, timeSec: t, strideLengthM: 0.8 });
    expect(at(6).speedMps).toBe(0);
    expect(at(6).moveWeight).toBe(0);
    expect(at(9).phaseRad).toBeCloseTo(at(6).phaseRad, 9);
    expect(at(4).moveWeight).toBeLessThan(0.05);
  });

  it('heading matches curve velocity within 2° on straight, sideways and S-curve paths', () => {
    const sCurve = [
      { x: 0, y: 0, z: -2 },
      { x: 1, y: 0, z: -0.7 },
      { x: 0, y: 0, z: 0.7 },
      { x: -1, y: 0, z: 2 },
    ];
    const lut = buildSplineArcLut(sCurve);
    const reference = new THREE.CatmullRomCurve3(sCurve.map((p) => new THREE.Vector3(p.x, p.y, p.z)), false, 'centripetal');
    const duration = 6;
    for (const t of [0, 1.5, 3, 4.5, 6]) {
      const kin = evaluateWalkKinematics({ lut, durationSec: duration, timeSec: t, strideLengthM: 0.9 });
      const heading = evaluateTangentHeading({ tangent: kin.tangent });
      const refTangent = reference.getTangentAt(Math.min(1, Math.max(0, t / duration)));
      const refYaw = Math.atan2(refTangent.x, refTangent.z);
      let delta = Math.abs(heading.yawRad - refYaw);
      while (delta > Math.PI) delta = 2 * Math.PI - delta;
      expect(delta).toBeLessThan(THREE.MathUtils.degToRad(2));
    }
    // Sideways travel (along +X) must face +X, not crab-walk.
    const sideways = evaluateWalkKinematics({
      lut: buildSplineArcLut([{ x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }]),
      durationSec: 4, timeSec: 2, strideLengthM: 0.8,
    });
    expect(Math.abs(evaluateTangentHeading({ tangent: sideways.tangent }).yawRad - Math.PI / 2)).toBeLessThan(0.01);
    // LUT sampling stays on the curve endpoints.
    expect(sampleArcLut(lut, 0).position.z).toBeCloseTo(-2, 3);
  });
});

// ---------------------------------------------------------------- B3 ------

describe('v0.15.0 Gate B3 — actor collision modes + <2 ms linter', () => {
  const wall: ObstacleBox = {
    min: [1.8, -0.5, -1],
    max: [2.2, 2, 1],
    layerId: 'wall',
    kind: 'solid',
  };
  const straightPath = (z: number): PathSample[] => {
    const out: PathSample[] = [];
    for (let i = 0; i <= 240; i++) out.push({ t: i / 60, x: i / 60, z, minY: 0 });
    return out;
  };
  const penetrationAt = (x: number, z: number) =>
    capsuleAabbPenetration({ x, z, radiusM: 0.3, minY: 0, maxY: 1.7 }, wall)?.penetrationM ?? 0;

  it('warn: authored path untouched, structured diagnostic recorded', () => {
    const samples = straightPath(0.3);
    const { resolved, collisions } = simulateActorPath(samples, {
      beatId: 'b1', layerId: 'actor', mode: 'warn', radiusM: 0.3, heightM: 1.7, stepHeightM: 0.28, obstacles: [wall],
    });
    expect(resolved).toEqual(samples);
    expect(collisions).toHaveLength(1);
    expect(collisions[0]).toMatchObject({ beatId: 'b1', layerId: 'actor', obstacleLayerId: 'wall', modeApplied: 'warn' });
    expect(collisions[0].penetrationM).toBeGreaterThan(0);
  });

  it('stop: halts cleanly outside the AABB with zero penetration', () => {
    const { resolved, collisions } = simulateActorPath(straightPath(0.3), {
      beatId: 'b1', layerId: 'actor', mode: 'stop', radiusM: 0.3, heightM: 1.7, stepHeightM: 0.28, obstacles: [wall],
    });
    const last = resolved[resolved.length - 1];
    expect(last.x).toBeLessThanOrEqual(1.5 + 1e-9);
    expect(penetrationAt(last.x, last.z)).toBe(0);
    expect(collisions[0].modeApplied).toBe('stop');
    // Scrub determinism: identical inputs -> identical halt point.
    const again = simulateActorPath(straightPath(0.3), {
      beatId: 'b1', layerId: 'actor', mode: 'stop', radiusM: 0.3, heightM: 1.7, stepHeightM: 0.28, obstacles: [wall],
    });
    expect(again.resolved).toEqual(resolved);
  });

  it('slide: glides around the obstacle corner with penetration === 0 everywhere', () => {
    const samples: PathSample[] = [];
    for (let i = 0; i <= 240; i++) {
      const t = i / 60;
      samples.push({ t, x: t, z: -1.5 + 0.5 * t, minY: 0 });
    }
    const { resolved } = simulateActorPath(samples, {
      beatId: 'b1', layerId: 'actor', mode: 'slide', radiusM: 0.3, heightM: 1.7, stepHeightM: 0.28, obstacles: [wall],
    });
    for (const s of resolved) expect(penetrationAt(s.x, s.z)).toBe(0);
    const last = resolved[resolved.length - 1];
    expect(last.x).toBeLessThanOrEqual(1.5 + 1e-6);
    expect(last.z).toBeGreaterThan(-0.6); // kept gliding along the face
  });

  it('pre-flight linter runs in < 2 ms and lintDoc surfaces actorCollisions', () => {
    const started = performance.now();
    const entries = lintBeatActorCollisions({
      beatId: 'b1', layerId: 'actor', durationSec: 4, mode: 'warn', radiusM: 0.3, heightM: 1.7,
      stepHeightM: 0.28, obstacles: [wall],
      sampleAt: (t) => ({ x: t, z: 0.3, minY: 0 }),
    });
    const elapsed = performance.now() - started;
    expect(entries).toHaveLength(1);
    expect(elapsed).toBeLessThan(2);

    const doc = importProjectJson(
      JSON.stringify({
        title: 'Collision Probe',
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 4,
            coordinateSpace: 'worldMeters',
            worldFloorY: 0,
            layers: [
              {
                id: 'wall', kind: 'model3d', assembly3d: 'Group3D', worldPosition: [0, 0, 0],
                parts3d: [part('wall_part', [2, 1, 0.3], [0.4, 2, 2], { collider: 'solid' })],
              },
              {
                id: 'walker', kind: 'model3d', assembly3d: 'Group3D', worldPosition: [0, 0, 0.3],
                actorCollision: { mode: 'warn' },
                splinePath3dPoints: [
                  { x: 0, y: 0, z: 0 },
                  { x: 3, y: 0, z: 0 },
                ],
                splinePath3dDurationSec: 4,
                parts3d: [part('body', [0, 0.9, 0], [0.6, 1.8, 0.6])],
              },
            ],
          },
        ],
      }),
    ).doc;
    const docEntries = lintDocActorCollisions(doc);
    expect(docEntries.length).toBeGreaterThan(0);
    expect(docEntries[0]).toMatchObject({ layerId: 'walker', obstacleLayerId: 'wall', modeApplied: 'warn' });
  });

  it('both render loops resolve placements through the shared world solver (no drift by construction)', () => {
    const stageSrc = readFileSync(join(__dirname, '../stage/three/ThreeVolumetricStage.tsx'), 'utf8');
    const exportSrc = readFileSync(join(__dirname, '../export/videoExportEngine.ts'), 'utf8');
    for (const src of [stageSrc, exportSrc]) {
      expect(src).toContain('resolveActorWorldPlacement(layer, beat, worldPrep, localSec)');
      expect(src).toContain('prepareWorldBeat(beat)');
    }
  });
});
