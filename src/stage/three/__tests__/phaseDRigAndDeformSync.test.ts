import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { deformDisplacementAt } from '../deform3d';
import { buildRigGroup3d, poseRigGroup3d } from '../rigStage3d';
import { rigDefinitionSchema, stageLayerSchema } from '../../../types/motionDoc';

describe('Phase D: Multi-Part Deform Sync & 3-Axis Parametric Rigs', () => {
  it('computes synchronized 3D deform displacement at free edges and zero at anchor', () => {
    const box = { min: [-1, -1, 0] as [number, number, number], size: [2, 2, 0.2] as [number, number, number] };
    const deform = { bend: 0.4, cup: 0, twist: 0, windStrength: 0.3, windSpeed: 1, anchor: 'bottom' as const, radialPulse: 0.5, travelingWave: 0.3, phaseOffset: 0 };
    const atAnchor = deformDisplacementAt([0, -1, 0], box, deform, 1.2);
    const atFreeEdge = deformDisplacementAt([0, 1, 0], box, deform, 1.2);
    expect(atAnchor[2]).toBeCloseTo(0, 5);
    expect(Math.hypot(atFreeEdge[0], atFreeEdge[1], atFreeEdge[2])).toBeGreaterThan(0.1);
  });

  it('builds parametric lathe/tube rig parts and evaluates 3-axis rotations & squash/stretch', () => {
    const def = rigDefinitionSchema.parse({
      id: 'jelly-rig',
      name: 'Jelly Rig',
      kind: 'character',
      joints: [
        { id: 'root', restX: 0, restY: 0, restRot3dDeg: [10, 0, 0] },
        { id: 'arm', parentId: 'root', restX: 12, restY: 0, restRotDeg: 0 },
      ],
      parts: [
        {
          id: 'bell',
          jointId: 'root',
          primitive3d: 'lathe',
          latheProfile: [{ r: 0.05, y: 0.5 }, { r: 0.5, y: 0 }, { r: 0.3, y: -0.3 }],
          sizePct: 60,
        },
        {
          id: 'tentacle',
          jointId: 'arm',
          primitive3d: 'tube',
          tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0.2, y: -0.5, z: 0.1 }, { x: -0.1, y: -1, z: 0 }],
          tubeRadius: 0.04,
          sizePct: 45,
        },
      ],
      poses: [
        {
          id: 'rest',
          name: 'Rest',
          jointAngles: { arm: 15 },
          jointAngles3d: { root: [0, 20, 0] },
          jointScales3d: { root: [1.2, 0.85, 1.2] },
        },
      ],
      clips: [
        {
          id: 'swim',
          name: 'Swim',
          durationSec: 2,
          loop: true,
          tracks: [
            {
              jointId: 'root',
              keys: [
                { timeSec: 0, deg: 0, deg3d: [0, 0, 0], scale3d: [1, 1, 1], easing: 'linear' },
                { timeSec: 1, deg: 0, deg3d: [30, 60, -20], scale3d: [1.3, 0.7, 1.3], easing: 'linear' },
              ],
            },
          ],
        },
      ],
    });

    const group = buildRigGroup3d(def, 'pixarSoftClay');
    expect(group.getObjectByName('part:bell')).toBeDefined();
    expect(group.getObjectByName('part:tentacle')).toBeDefined();

    const layer = stageLayerSchema.parse({
      id: 'l1',
      kind: 'rig_anchor',
      rig: { rigId: 'jelly-rig', dimension: '3d', poseId: 'rest', clipId: 'swim' },
    });

    poseRigGroup3d(group, def, layer, 0.5);
    const rootObj = group.getObjectByName('joint:root')!;
    expect(THREE.MathUtils.radToDeg(rootObj.rotation.x)).toBeCloseTo(25, 1); // rest 10 + 15
    expect(THREE.MathUtils.radToDeg(rootObj.rotation.y)).toBeCloseTo(30, 1);
    expect(rootObj.scale.x).toBeCloseTo(1.15, 2);
    expect(rootObj.scale.y).toBeCloseTo(0.85, 2);

    const armObj = group.getObjectByName('joint:arm')!;
    expect(THREE.MathUtils.radToDeg(armObj.rotation.z)).toBeCloseTo(-15, 1); // 1D pose fallback preserved!
  });
});
