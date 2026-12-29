// v0.15.02 (Fix 4) — visual-geometry parity gates for worldMeters beats.
//
// These tests build REAL THREE groups (no mocked math) and compare them
// against the authored-data extractors the solvers/diagnostics trust:
//   (a) No-shrink: a 20 m environment Group3D keeps authored metres
//       (legacy 1.6-unit auto-fit off), plaza top stays at y=0, and a
//       1.15 m Pack-hydrated character's rendered soles sit flush on the
//       plaza (0 m) and terrace (2.4 m) within ±0.01 m.
//   (b) Hydrated Pack collision E2E: diagnostics.actorCollisions fires
//       against Pack environment colliders, and slide/stop placements have
//       ZERO actor-AABB vs solid-AABB overlap at every 60 Hz sample.
//   (c) Wide paths/camera import: 12-waypoint ±14 m splines and ±40–60 m
//       camera stops pass importProjectJson and survive hydration.
//   (d) Extractor parity: per-part authored boxes (canonical base dims,
//       parentPartId chains, Z/Y rotations) match Box3.setFromObject of the
//       built meshes to <5 mm.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  authoredLayerLocalBox,
  authoredLayerObstacles,
  authoredPartLocalBoxes,
  lintDocActorCollisionsHydrated,
} from '../stage/three/actorCollision3d';
import { buildProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { authoredActorOffsetAt, prepareWorldBeat, resolveActorWorldPlacement } from '../stage/three/worldPlacement3d';
import { createPackRegistry } from '../packs/hydrateAssetRef';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { importProjectJson } from '../export/projectJson';

const BASE = 1.68; // canonical roundedCube base (PRIMITIVE_PART_BASE_DIMS)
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
  geometrySegments: 8,
  position: centreM,
  scale: sizeScale(...sizeM),
  ...extra,
});

// 1.15 m character: soles at local y=0, crown at 1.15.
const charParts = () => [
  part('legs', [0.3, 0.5, 0.22], [0, 0.25, 0]),
  part('torso', [0.42, 0.5, 0.24], [0, 0.75, 0]),
  part('head', [0.26, 0.26, 0.26], [0, 1.02, 0]),
];

// Pack: a character (group3d asset Pip) + an environment set with colliders.
const parityPack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'parity-courtyard',
    name: 'Parity Courtyard',
    description: 'v0.15.02 parity fixture pack.',
    revision: 1,
    assets: [
      {
        id: 'pip', kind: 'group3d', name: 'Pip', description: '1.15 m courier.', revision: 1,
        parts3d: charParts(),
      },
      {
        id: 'courtyard', kind: 'environment', name: 'Courtyard', description: '20 m set.', revision: 1,
        setGroup3dParts: [
          part('plaza', [20, 0.5, 20], [0, -0.25, 0], { collider: 'floor' }),
          part('terrace', [8, 0.5, 8], [-4, 2.15, 0], { collider: 'floor' }),
          part('pool_rim_outer', [1, 2, 6], [5, 1, 0], { collider: 'solid' }),
        ],
      },
    ],
  });

const filmJson = () =>
  JSON.stringify({
    title: 'WorldMeters Parity Probe',
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: 6,
        coordinateSpace: 'worldMeters',
        worldFloorY: 0,
        layers: [
          {
            id: 'env', kind: 'model3d', worldPosition: [0, 0, 0],
            assetRef: 'parity-courtyard/environment/courtyard',
          },
          {
            id: 'pip-terrace', kind: 'model3d', worldPosition: [-4, 2.4, 0],
            groundSnap: 'surfaceRaycast',
            assetRef: 'parity-courtyard/group3d/pip',
          },
          {
            id: 'pip-plaza', kind: 'model3d', worldPosition: [2, 0, 3],
            groundSnap: 'surfaceRaycast',
            assetRef: 'parity-courtyard/group3d/pip',
          },
          {
            id: 'slider', kind: 'model3d', assembly3d: 'Group3D',
            worldPosition: [-6, 0, 0], groundSnap: 'surfaceRaycast',
            actorCollision: { mode: 'slide' },
            splinePath3dPoints: [{ x: 0, y: 0, z: 0 }, { x: 12, y: 0, z: 3.5 }],
            splinePath3dDurationSec: 6,
            parts3d: charParts(),
          },
          {
            id: 'stopper', kind: 'model3d', assembly3d: 'Group3D',
            worldPosition: [-6, 0, 0], groundSnap: 'surfaceRaycast',
            actorCollision: { mode: 'stop' },
            splinePath3dPoints: [{ x: 0, y: 0, z: 0 }, { x: 12, y: 0, z: 0 }],
            splinePath3dDurationSec: 6,
            parts3d: charParts(),
          },
        ],
      },
    ],
  });

function hydratedFilm() {
  const registry = createPackRegistry([parityPack()]);
  const doc = importProjectJson(filmJson()).doc;
  const hydrated = hydrateDocForRender(doc, registry).doc;
  return { registry, doc: hydrated };
}

function partBox(group: THREE.Object3D, partId: string): THREE.Box3 {
  const obj = group.getObjectByName(`group3d-part-${partId}`);
  if (!obj) throw new Error(`part group not found: ${partId}`);
  return new THREE.Box3().setFromObject(obj);
}

/**
 * Box3 of a part's OWN meshes only (child parts nested under it excluded) —
 * the mesh-side twin of `authoredPartLocalBoxes`, which is per-part.
 */
function ownPartBox(group: THREE.Object3D, partId: string): THREE.Box3 {
  const root = group.getObjectByName(`group3d-part-${partId}`);
  if (!root) throw new Error(`part group not found: ${partId}`);
  const box = new THREE.Box3();
  const union = new THREE.Box3();
  const walk = (node: THREE.Object3D, isRoot: boolean) => {
    if (!isRoot && node.name.startsWith('group3d-part-')) return; // child part subtree
    if ((node as THREE.Mesh).isMesh) union.union(new THREE.Box3().setFromObject(node));
    for (const child of node.children) walk(child, false);
  };
  walk(root, true);
  box.copy(union);
  return box;
}

/** Apply a placement exactly like the Stage loop does, then measure the group. */
function placedBox(
  layer: Parameters<typeof buildProceduralForegroundGroup>[0],
  position: [number, number, number],
  scale: number,
): THREE.Box3 {
  const group = buildProceduralForegroundGroup(layer, 'normal', undefined, {
    coordinateSpace: 'worldMeters',
  });
  group.position.set(position[0], position[1], position[2]);
  group.scale.setScalar(scale);
  const box = new THREE.Box3().setFromObject(group);
  return box;
}

describe('v0.15.02 Fix 4a — no-shrink + strict snap (real THREE geometry)', () => {
  it('env Group3D keeps authored metres: 20 m wide, plaza top y=0, terrace top y=2.4', () => {
    const { doc } = hydratedFilm();
    const beat = doc.beats[0];
    const env = beat.layers.find((l) => l.id === 'env')!;
    expect(env.parts3d?.length).toBe(3); // hydrated from Pack setGroup3dParts

    const group = buildProceduralForegroundGroup(env, 'normal', undefined, {
      coordinateSpace: 'worldMeters',
      disableStaticBatching: true,
    });
    const bb = new THREE.Box3().setFromObject(group);
    const size = bb.getSize(new THREE.Vector3());
    expect(Math.abs(size.x - 20)).toBeLessThan(0.05);
    expect(Math.abs(size.z - 20)).toBeLessThan(0.05);
    // Not re-centred: authored plaza bottom (-0.5) survives in local space.
    expect(bb.min.y).toBeLessThan(-0.4);

    const plaza = partBox(group, 'plaza');
    expect(Math.abs(plaza.max.y - 0)).toBeLessThan(0.01);
    expect(Math.abs(plaza.getSize(new THREE.Vector3()).x - 20)).toBeLessThan(0.05);
    const terrace = partBox(group, 'terrace');
    expect(Math.abs(terrace.max.y - 2.4)).toBeLessThan(0.01);

    // The legacy fit (no opts) still normalises to ~1.6 — the discriminator
    // is what keeps worldMeters honest, and it must stay opt-in per beat.
    const legacy = buildProceduralForegroundGroup(env, 'normal', undefined);
    const legacySize = new THREE.Box3()
      .setFromObject(legacy)
      .getSize(new THREE.Vector3());
    expect(Math.max(legacySize.x, legacySize.y, legacySize.z)).toBeCloseTo(1.6, 1);
  });

  it('1.15 m Pack character stands flush: soles at 0.00 plaza / 2.40 terrace within ±0.01 m', () => {
    const { doc } = hydratedFilm();
    const beat = doc.beats[0];
    const prep = prepareWorldBeat(beat);
    const env = beat.layers.find((l) => l.id === 'env')!;
    const envGroup = buildProceduralForegroundGroup(env, 'normal', undefined, {
      coordinateSpace: 'worldMeters',
      disableStaticBatching: true,
    });
    const plazaTop = partBox(envGroup, 'plaza').max.y;
    const terraceTop = partBox(envGroup, 'terrace').max.y;

    for (const [id, floorTop] of [
      ['pip-plaza', plazaTop],
      ['pip-terrace', terraceTop],
    ] as const) {
      const layer = beat.layers.find((l) => l.id === id)!;
      const placement = resolveActorWorldPlacement(layer, beat, prep, 0)!;
      expect(placement).not.toBeNull();
      const bb = placedBox(layer, placement.position, placement.scale);
      // Soles flush on the REAL rendered floor surface.
      expect(Math.abs(bb.min.y - floorTop)).toBeLessThan(0.01);
      // Authored height preserved end-to-end (1.15 m Pip, no worldScaleMeters).
      expect(Math.abs(bb.max.y - bb.min.y - 1.15)).toBeLessThan(0.02);
      // The solver's authored-data sole agrees with the rasteriser's Box3.
      const local = authoredLayerLocalBox(layer)!;
      const solverSole = placement.position[1] + local.min[1] * placement.scale;
      expect(Math.abs(solverSole - bb.min.y)).toBeLessThan(0.01);
      expect(Math.abs(solverSole - floorTop)).toBeLessThan(0.01);
    }
  });
});

describe('v0.15.02 Fix 4b — hydrated Pack collision E2E', () => {
  it('diagnostics.actorCollisions fires against Pack setGroup3dParts solids', () => {
    const { doc, registry } = hydratedFilm();
    const entries = lintDocActorCollisionsHydrated(doc, registry);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((e) => e.obstaclePartId === 'pool_rim_outer')).toBe(true);
    const beat = doc.beats[0];
    const env = beat.layers.find((l) => l.id === 'env')!;
    const obstacles = authoredLayerObstacles(env);
    expect(obstacles.some((o) => o.partId === 'pool_rim_outer' && o.kind === 'solid')).toBe(true);
    expect(obstacles.filter((o) => o.kind === 'floor').length).toBe(2);
  });

  it('slide and stop placements have zero actor-AABB vs solid-AABB overlap at every 60 Hz sample', () => {
    const { doc } = hydratedFilm();
    const beat = doc.beats[0];
    const prep = prepareWorldBeat(beat);
    const wall = prep.solids.find((o) => o.partId === 'pool_rim_outer')!;
    expect(wall).toBeTruthy();

    const overlapDepth = (
      aMin: readonly [number, number, number],
      aMax: readonly [number, number, number],
    ) => {
      const dx = Math.min(aMax[0], wall.max[0]) - Math.max(aMin[0], wall.min[0]);
      const dy = Math.min(aMax[1], wall.max[1]) - Math.max(aMin[1], wall.min[1]);
      const dz = Math.min(aMax[2], wall.max[2]) - Math.max(aMin[2], wall.min[2]);
      return dx > 0 && dy > 0 && dz > 0 ? Math.min(dx, dy, dz) : 0;
    };

    for (const id of ['slider', 'stopper'] as const) {
      const layer = beat.layers.find((l) => l.id === id)!;
      const local = authoredLayerLocalBox(layer)!;
      let lastX = Number.NEGATIVE_INFINITY;
      for (let i = 0; i <= 360; i++) {
        const t = (6 * i) / 360;
        const placement = resolveActorWorldPlacement(layer, beat, prep, t)!;
        const s = placement.scale;
        const aMin: [number, number, number] = [
          placement.position[0] + local.min[0] * s,
          placement.position[1] + local.min[1] * s,
          placement.position[2] + local.min[2] * s,
        ];
        const aMax: [number, number, number] = [
          placement.position[0] + local.max[0] * s,
          placement.position[1] + local.max[1] * s,
          placement.position[2] + local.max[2] * s,
        ];
        expect(overlapDepth(aMin, aMax), `${id} penetrates wall at t=${t.toFixed(2)}`).toBeLessThanOrEqual(1e-6);
        // Actor CENTRE = group origin + authored spline offset (placement is
        // returned as a group origin, not a centre).
        const off = authoredActorOffsetAt(layer, placement.scale, t);
        lastX = placement.position[0] + off.offsetWorld[0];
      }
      if (id === 'stopper') {
        // Halted before the wall face (authored end x=+6 would be inside it).
        expect(lastX).toBeLessThan(wall.min[0]);
        expect(lastX).toBeGreaterThan(wall.min[0] - 0.5);
      } else {
        // Slide deflected around the corner and kept walking past the wall.
        expect(lastX).toBeGreaterThan(wall.max[0]);
      }
    }
  });
});

describe('v0.15.02 Fix 4c — wide paths and camera import', () => {
  it('12-waypoint ±14 m spline + ±40 m camera stops pass import and hydration', () => {
    const points = Array.from({ length: 12 }, (_, i) => ({
      x: -14 + (28 * i) / 11,
      y: 0,
      z: i % 2 === 0 ? -12 : 12,
    }));
    const doc = importProjectJson(
      JSON.stringify({
        title: 'Wide Path Probe',
        camera3dPath: {
          points: [
            { x: -60, y: 20, z: 80 },
            { x: 60, y: 20, z: 80 },
          ],
          farPlane: 2000,
        },
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 8,
            coordinateSpace: 'worldMeters',
            camera: {
              splineStops: [
                { atPct: 0, position: { x: -40, y: 8, z: 30 }, lookAt: { x: 0, y: 2, z: 0 } },
                { atPct: 1, position: { x: 40, y: 8, z: 30 }, lookAt: { x: 0, y: 2, z: 0 } },
              ],
            },
            layers: [
              {
                id: 'walker', kind: 'model3d', assembly3d: 'Group3D',
                worldPosition: [-14, 0, -12], groundSnap: 'surfaceRaycast',
                splinePath3dPoints: points,
                parts3d: charParts(),
              },
            ],
          },
        ],
      }),
    ).doc;
    const layer = doc.beats[0].layers[0];
    expect(layer.splinePath3dPoints).toHaveLength(12);
    expect(Math.abs(layer.splinePath3dPoints![11].x - 14)).toBeLessThan(1e-9);
    const hydrated = hydrateDocForRender(doc, createPackRegistry([parityPack()])).doc;
    expect(hydrated.beats[0].layers[0].splinePath3dPoints).toHaveLength(12);
    expect(doc.camera3dPath?.farPlane).toBe(2000);
  });
});

describe('v0.15.02 Fix 4d — extractor vs mesh parity (rotation + parent chain)', () => {
  it('authored part boxes match Box3.setFromObject of the built meshes to <5 mm', () => {
    const layer = {
      id: 'parity-layer',
      kind: 'model3d',
      assembly3d: 'Group3D',
      parts3d: [
        part('tilt', [3, 1.5, 1], [3, 2, 0], { rotation: [0, 0, 30] }),
        part('parent', [4, 2, 2], [-3, 1, 0], { rotation: [0, 90, 0], scale: [2, 1, 1] }),
        part('kid', [1.68, 1.68, 1.68], [1.5, 0, 0], { parentPartId: 'parent' }),
      ],
    } as never;
    const group = buildProceduralForegroundGroup(layer, 'normal', undefined, {
      coordinateSpace: 'worldMeters',
      disableStaticBatching: true,
    });
    const boxes = authoredPartLocalBoxes(layer as never);
    for (const id of ['tilt', 'parent', 'kid']) {
      const meshBox = ownPartBox(group, id);
      const authored = boxes.get(id)!;
      expect(authored, `missing authored box for ${id}`).toBeTruthy();
      const got = [meshBox.min.x, meshBox.min.y, meshBox.min.z, meshBox.max.x, meshBox.max.y, meshBox.max.z];
      const want = [...authored.min, ...authored.max];
      for (let i = 0; i < 6; i++) {
        expect(Math.abs(got[i] - want[i]), `${id} component ${i}`).toBeLessThan(0.005);
      }
    }
  });
});
