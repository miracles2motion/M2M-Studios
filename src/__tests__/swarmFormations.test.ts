import { describe, expect, it } from 'vitest';
import { stageLayerSchema } from '../types/motionDoc';
import { lissajousPoint, spiralPoint } from '../stage/three/proceduralForeground3d';

describe('swarm formation extensions (spiral, lissajous)', () => {
  it('the schema accepts both formations', () => {
    expect(stageLayerSchema.parse({ id: 's', kind: 'model3d', assembly3d: 'VoxelSwarm3D', swarmFormation: 'spiral' }).swarmFormation).toBe('spiral');
    expect(stageLayerSchema.parse({ id: 's', kind: 'model3d', assembly3d: 'VoxelSwarm3D', swarmFormation: 'lissajous' }).swarmFormation).toBe('lissajous');
    expect(stageLayerSchema.safeParse({ id: 's', kind: 'model3d', assembly3d: 'VoxelSwarm3D', swarmFormation: 'helix' }).success).toBe(false);
  });

  it('points are deterministic for the same index, count and time', () => {
    expect(spiralPoint(7, 100, 1.5)).toEqual(spiralPoint(7, 100, 1.5));
    expect(lissajousPoint(7, 100, 1.5)).toEqual(lissajousPoint(7, 100, 1.5));
  });

  it('points stay inside the shared formation cube (|coordinate| <= 1)', () => {
    for (const formation of [spiralPoint, lissajousPoint]) {
      for (let i = 0; i < 300; i += 7) {
        const p = formation(i, 300, 3.3);
        expect(p.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
      }
    }
  });

  it('a spiral rises from bottom to top across the swarm', () => {
    const bottom = spiralPoint(0, 100, 0)[1];
    const top = spiralPoint(99, 100, 0)[1];
    expect(top).toBeGreaterThan(bottom);
  });
});
