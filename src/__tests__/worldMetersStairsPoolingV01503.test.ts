// v0.15.03 — regression gates for the three live-telemetry defects:
//
//  1. Unscaled splines: on worldMeters beats `splinePath3dPoints` are
//     already world meters — a `worldScaleMeters: 1.25` actor with authored
//     height 2.90 (s ≈ 0.4311) must START at exactly (-1.0, +3.10) and END
//     at (-1.0, -1.55), rendered through the real Stage transform chain
//     (placement + pivot update), not shrunk to 43%.
//  2. Stair climb: a 10-step collider:"floor" staircase (0.24 m rise) is
//     climbed tread-by-tread by the 60 Hz sim + groundSnap — zero
//     actorCollisions, rendered soles flush with tread tops (±0.02 m),
//     never sinking under the stairs.
//  3. Batching + pooling: a 120-part Pack environment batches to a handful
//     of draw calls on worldMeters beats, and its pool signature is
//     identical across beats (content-addressed reuse, no 3x geometry
//     duplication across cuts).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  lintDocActorCollisionsHydrated,
} from '../stage/three/actorCollision3d';
import {
  buildProceduralForegroundGroup,
  proceduralForegroundSignature,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { prepareWorldBeat, resolveActorWorldPlacement } from '../stage/three/worldPlacement3d';
import { createPackRegistry } from '../packs/hydrateAssetRef';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { importProjectJson } from '../export/projectJson';
import type { BeatNode, StageLayer } from '../types/motionDoc';

const BASE = 1.68;
const sizeScale = (w: number, h: number, d: number): [number, number, number] => [
  w / BASE,
  h / BASE,
  d / BASE,
];

const part = (
  id: string,
  sizeM: [number, number, number],
  centreM: [number, number, number],
  extra: Record<string, unknown> = {},
) => ({
  id,
  kind: 'Primitive3D',
  primitiveShape: 'roundedCube',
  primitiveColor: '#9db4a0',
  bevelRadius: 0.05,
  geometrySegments: 12,
  position: centreM,
  scale: sizeScale(...sizeM),
  ...extra,
});

// Authored height exactly 2.90 local units (soles at local y=0). With
// worldScaleMeters 1.25 the uniform scale is 1.25 / 2.90 ≈ 0.4311 — the
// exact live-telemetry configuration.
const actorParts290 = () => [
  part('legs', [0.7, 1.2, 0.5], [0, 0.6, 0]),
  part('torso', [0.95, 1.1, 0.55], [0, 1.75, 0]),
  part('head', [0.6, 0.6, 0.6], [0, 2.6, 0]),
];

/** Replicates the Stage transform chain: placement, then the per-frame update. */
function renderActorAt(
  group: THREE.Group,
  layer: StageLayer,
  beat: BeatNode,
  prep: ReturnType<typeof prepareWorldBeat>,
  t: number,
): { box: THREE.Box3; centre: THREE.Vector3 } {
  const placement = resolveActorWorldPlacement(layer, beat, prep, t)!;
  group.position.set(placement.position[0], placement.position[1], placement.position[2]);
  group.scale.set(placement.scale, placement.scale * (layer.heightScale ?? 1), placement.scale);
  group.rotation.set(
    THREE.MathUtils.degToRad(layer.rot3dX ?? 0),
    THREE.MathUtils.degToRad(layer.rot3dY ?? 0),
    THREE.MathUtils.degToRad(-(layer.rotationDeg ?? 0)),
  );
  updateProceduralForegroundGroup(group, layer, t, { filmTimeSec: t, bpm: 120 }, 0);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  return { box, centre: box.getCenter(new THREE.Vector3()) };
}

const plazaFloor = () => part('plaza', [40, 0.5, 40], [0, -0.25, 0], { collider: 'floor' });

describe('v0.15.03 Fix 1 — unscaled worldMeters spline paths', () => {
  it('worldScaleMeters actor walks authored world metres, unscaled by s≈0.4311', () => {
    const doc = importProjectJson(
      JSON.stringify({
        title: 'Unscaled Spline Probe',
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 6,
            coordinateSpace: 'worldMeters',
            worldFloorY: 0,
            layers: [
              {
                id: 'env', kind: 'model3d', assembly3d: 'Group3D', worldPosition: [0, 0, 0],
                parts3d: [plazaFloor()],
              },
              {
                id: 'pip', kind: 'model3d', assembly3d: 'Group3D',
                worldPosition: [0, 0, 0],
                worldScaleMeters: 1.25,
                groundSnap: 'surfaceRaycast',
                actorCollision: { mode: 'slide', stepHeightM: 0.36 },
                splinePath3dPoints: [
                  { x: -1.0, y: 0, z: 3.1 },
                  { x: -1.0, y: 2.4, z: -1.55 },
                ],
                splinePath3dDurationSec: 6,
                parts3d: actorParts290(),
              },
            ],
          },
        ],
      }),
    ).doc;
    const beat = doc.beats[0];
    const prep = prepareWorldBeat(beat);
    const pip = beat.layers.find((l) => l.id === 'pip')!;
    const group = buildProceduralForegroundGroup(pip, 'normal', undefined, {
      coordinateSpace: 'worldMeters',
    });

    const at0 = renderActorAt(group, pip, beat, prep, 0);
    expect(at0.box.getSize(new THREE.Vector3()).y).toBeCloseTo(1.25, 1);
    // THE regression: pre-hotfix centre was (-0.431, +1.337).
    expect(Math.abs(at0.centre.x - -1.0)).toBeLessThan(0.01);
    expect(Math.abs(at0.centre.z - 3.1)).toBeLessThan(0.01);

    const atEnd = renderActorAt(group, pip, beat, prep, 6);
    expect(Math.abs(atEnd.centre.x - -1.0)).toBeLessThan(0.01);
    expect(Math.abs(atEnd.centre.z - -1.55)).toBeLessThan(0.01);

    const mid = renderActorAt(group, pip, beat, prep, 3);
    expect(Math.abs(mid.centre.x - -1.0)).toBeLessThan(0.02);
    expect(Math.abs(mid.centre.z - 0.775)).toBeLessThan(0.02);
  });
});

describe('v0.15.03 Fix 2 — 10-step staircase climb (real THREE Box3)', () => {
  const STEP_RISE = 0.24;
  const TREAD = 0.34;
  const STAIR_FRONT = 3.1;
  const stairParts = () => {
    const parts = [plazaFloor()];
    for (let i = 0; i < 10; i++) {
      const top = STEP_RISE * (i + 1);
      const front = STAIR_FRONT - i * TREAD;
      parts.push(
        part(`stair_center_${i + 1}`, [2.4, STEP_RISE, TREAD], [0, top - STEP_RISE / 2, front - TREAD / 2], {
          collider: 'floor',
        }),
      );
    }
    // Terrace slab: top flush with the 10th tread (2.40 m), extending to z=-6.
    parts.push(part('terrace', [6, 0.5, 5.7], [0, 2.15, -3.15], { collider: 'floor' }));
    return parts;
  };
  const expectedSole = (z: number): number => {
    if (z > STAIR_FRONT) return 0;
    const i = Math.floor((STAIR_FRONT - z) / TREAD);
    if (i >= 10) return 2.4;
    return STEP_RISE * (i + 1);
  };

  it('climbs 0.00 → 2.40 m flush tread-by-tread with zero collision hits', () => {
    const doc = importProjectJson(
      JSON.stringify({
        title: 'Stair Climb Probe',
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 8,
            coordinateSpace: 'worldMeters',
            worldFloorY: 0,
            layers: [
              {
                id: 'env', kind: 'model3d', assembly3d: 'Group3D', worldPosition: [0, 0, 0],
                parts3d: stairParts(),
              },
              {
                id: 'pip', kind: 'model3d', assembly3d: 'Group3D',
                worldPosition: [0, 0, 3.6],
                worldScaleMeters: 1.25,
                groundSnap: 'surfaceRaycast',
                actorCollision: { mode: 'slide', stepHeightM: 0.36 },
                splinePath3dPoints: [
                  { x: 0, y: 0, z: 0 },
                  { x: 0, y: 0, z: -7.6 },
                ],
                splinePath3dDurationSec: 8,
                parts3d: actorParts290(),
              },
            ],
          },
        ],
      }),
    ).doc;
    const beat = doc.beats[0];
    const prep = prepareWorldBeat(beat);
    const pip = beat.layers.find((l) => l.id === 'pip')!;

    // Diagnostics: climbable treads must NEVER be reported as wall hits.
    const entries = lintDocActorCollisionsHydrated(doc, createPackRegistry([]));
    expect(entries).toHaveLength(0);

    const group = buildProceduralForegroundGroup(pip, 'normal', undefined, {
      coordinateSpace: 'worldMeters',
    });
    let prevSole = -Infinity;
    for (let i = 0; i <= 480; i++) {
      const t = (8 * i) / 480;
      const { box, centre } = renderActorAt(group, pip, beat, prep, t);
      const expected = expectedSole(centre.z);
      expect(Math.abs(box.min.y - expected), `sole vs tread at t=${t.toFixed(2)} z=${centre.z.toFixed(2)}`).toBeLessThanOrEqual(0.02);
      // Sole height is non-decreasing along the climb (within the ±0.02
      // groundOffsetM warm-bias tolerance) — no backward wall pushes.
      expect(box.min.y).toBeGreaterThanOrEqual(prevSole - 0.02);
      prevSole = box.min.y;
    }
    const end = renderActorAt(group, pip, beat, prep, 8);
    expect(Math.abs(end.box.min.y - 2.4)).toBeLessThanOrEqual(0.02);
  });
});

describe('v0.15.03 Fix 3 — worldMeters batching + cross-beat pool signature', () => {
  const courtyardPack = (): PackManifest => {
    const palette = ['#b59a6a', '#8fa3b8', '#a3b18a', '#c9ada7'];
    const blocks = Array.from({ length: 120 }, (_, i) =>
      part(`block_${i}`, [1.68, 1.68, 1.68], [(i % 12) * 2 - 11, 0.84, Math.floor(i / 12) * 2 - 9], {
        primitiveColor: palette[i % 4],
      }),
    );
    return packManifestSchema.parse({
      id: 'parity-courtyard',
      name: 'Parity Courtyard',
      description: '120-part batching fixture.',
      revision: 1,
      assets: [
        {
          id: 'courtyard120', kind: 'environment', name: 'Courtyard 120',
          description: '120 blocks on a plaza.', revision: 1,
          setGroup3dParts: [
            part('plaza', [30, 0.5, 24], [0, -0.25, 0], { collider: 'floor' }),
            ...blocks,
          ],
        },
      ],
    });
  };

  it('120-part worldMeters environment batches (<40 draw calls) and signatures match across beats', () => {
    const registry = createPackRegistry([courtyardPack()]);
    const beats = [1, 2, 3].map((n) => ({
      id: `beat-${n}`,
      role: 'hook',
      durationSec: 4,
      coordinateSpace: 'worldMeters',
      worldFloorY: 0,
      layers: [
        {
          id: `env-b${n}`, kind: 'model3d', worldPosition: [0, 0, 0],
          assetRef: 'parity-courtyard/environment/courtyard120',
        },
      ],
    }));
    const doc = importProjectJson(JSON.stringify({ title: 'Pooling Probe', beats })).doc;
    const hydrated = hydrateDocForRender(doc, registry).doc;

    // Pool signature identical across all 3 beats (different layer ids!).
    const sigs = hydrated.beats.map((beat) => {
      const env = beat.layers.find((l) => l.id.startsWith('env-'))!;
      expect(env.parts3d?.length).toBe(121);
      return proceduralForegroundSignature(env, 'normal', undefined, beat.coordinateSpace);
    });
    expect(sigs[0]).toBe(sigs[1]);
    expect(sigs[1]).toBe(sigs[2]);

    // Static parts batch on worldMeters beats: ~121 meshes collapse to a
    // handful of BatchedMesh draws (one per shared material), not 120+ calls.
    const env = hydrated.beats[0].layers[0];
    const group = buildProceduralForegroundGroup(env, 'normal', undefined, {
      coordinateSpace: 'worldMeters',
    });
    let renderables = 0;
    let batched = 0;
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && obj.visible !== false) {
        renderables++;
        if ((obj as THREE.BatchedMesh).isBatchedMesh) batched++;
      }
    });
    expect(batched).toBeGreaterThan(0);
    expect(renderables).toBeLessThan(40);
  });
});
