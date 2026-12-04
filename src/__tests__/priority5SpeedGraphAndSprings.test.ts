import { describe, expect, it } from 'vitest';
import { evaluateMotionLayer, sampleMotionChannel, solveCubicBezierY } from '../stage/motionEvaluator';
import { stageLayerSchema } from '../types/motionDoc';

describe('Priority 5 — Interactive Speed-Graph Bezier & Secondary Follow-Through Physics', () => {
  it('solves custom cubic-bezier overshoot curves cleanly', () => {
    const overshootMid = solveCubicBezierY(0.34, 1.45, 0.64, 1, 0.55);
    expect(overshootMid).toBeGreaterThan(1.0);

    const layer = stageLayerSchema.parse({
      id: 'bez-layer',
      kind: 'shape',
      name: 'Bezier Target',
      motionKeyframes: [
        { id: 'k1', timeSec: 0, channel: 'x', value: 20, easing: 'easeInOut', bezier: [0.34, 1.45, 0.64, 1] },
        { id: 'k2', timeSec: 1, channel: 'x', value: 80, easing: 'easeInOut' },
      ],
    });
    const xAtMid = sampleMotionChannel(layer, 'x', 0.55)!;
    expect(xAtMid).toBeGreaterThan(80);
  });

  it('applies secondary follow-through lagSec on parent-child hierarchies', () => {
    const parent = stageLayerSchema.parse({
      id: 'p1',
      kind: 'shape',
      name: 'Parent',
      x: 30,
      y: 50,
      motionKeyframes: [
        { id: 'pk1', timeSec: 0, channel: 'x', value: 30, easing: 'linear' },
        { id: 'pk2', timeSec: 1, channel: 'x', value: 70, easing: 'linear' },
      ],
    });
    const childTight = stageLayerSchema.parse({
      id: 'c-tight',
      kind: 'shape',
      name: 'Tight Child',
      x: 30,
      y: 60,
      parentLayerId: 'p1',
      parentFollow: { rotation: true, scale: true, lagSec: 0 },
    });
    const childLagged = stageLayerSchema.parse({
      id: 'c-lag',
      kind: 'shape',
      name: 'Lagged Child',
      x: 30,
      y: 60,
      parentLayerId: 'p1',
      parentFollow: { rotation: true, scale: true, lagSec: 0.25 },
    });

    const tightEval = evaluateMotionLayer(childTight, 0.5, [parent, childTight], new Set(), 16 / 9, 0);
    const laggedEval = evaluateMotionLayer(childLagged, 0.5, [parent, childLagged], new Set(), 16 / 9, 0);
    expect(laggedEval.x).toBeLessThan(tightEval.x);
  });
});
