import { describe, expect, it } from 'vitest';
import { motionDocSchema } from '../../types/motionDoc';
import { evaluateCameraMove } from '../cameraEvaluator';
import { computeParticles2D } from '../particle2dEngine';

describe('Engine v5: camera2dPath & deterministic 2D particleBurst', () => {
  it('evaluates camera2dPath piecewise pan-zoom keyframes deterministically', () => {
    const doc = motionDocSchema.parse({
      title: 'Camera 2D Path Test',
      beats: [
        {
          id: 'b1',
          name: 'UI Focus',
          durationSec: 4,
          camera: {
            camera2dPath: [
              { atPct: 0, zoom: 1, panXPct: 0, panYPct: 0, rotYDeg: 0, easing: 'linear' },
              { atPct: 0.5, zoom: 1.8, panXPct: -12, panYPct: 16, rotYDeg: 4, easing: 'linear' },
              { atPct: 1, zoom: 1.1, panXPct: 8, panYPct: -6, rotYDeg: -2, easing: 'linear' },
            ],
          },
        },
      ],
    });

    const beat = doc.beats[0];
    const f0 = evaluateCameraMove(beat, 0);
    expect(f0.scaleMul).toBeCloseTo(1, 3);
    expect(f0.txPct).toBeCloseTo(0, 3);

    const fMid = evaluateCameraMove(beat, 2);
    expect(fMid.scaleMul).toBeCloseTo(1.8, 3);
    expect(fMid.txPct).toBeCloseTo(-12, 3);
    expect(fMid.tyPct).toBeCloseTo(16, 3);
    expect(fMid.rotYAddDeg).toBeCloseTo(4, 3);

    const fEnd = evaluateCameraMove(beat, 4);
    expect(fEnd.scaleMul).toBeCloseTo(1.1, 3);
    expect(fEnd.txPct).toBeCloseTo(8, 3);
  });

  it('computes identical deterministic particle positions for Stage and Export', () => {
    const doc = motionDocSchema.parse({
      title: 'Particles Test',
      beats: [
        {
          id: 'b1',
          name: 'Pop',
          durationSec: 3,
          layers: [
            {
              id: 'p1',
              kind: 'shape',
              shapeKind: 'particleBurst',
              particleConfig: {
                preset: 'confettiPop',
                count: 20,
                seed: 42,
                spread: 1.2,
                triggerAtPct: 0.2,
                gravity: 0.3,
              },
            },
          ],
        },
      ],
    });

    const layer = doc.beats[0].layers[0];
    // Before triggerAtPct (0.2 * 3s = 0.6s), burst has not fired yet
    expect(computeParticles2D(layer, 0.3, 3, 200, 200)).toHaveLength(0);

    // At 1.0s, both calls return identical coordinates
    const runA = computeParticles2D(layer, 1.0, 3, 200, 200);
    const runB = computeParticles2D(layer, 1.0, 3, 200, 200);
    expect(runA).toHaveLength(20);
    expect(runA).toEqual(runB);
  });
});
