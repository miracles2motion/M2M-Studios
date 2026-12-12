import { describe, expect, it } from 'vitest';
import { stageLayerSchema } from '../../types/motionDoc';
import { evaluateMotionExpression } from '../motionExpressions';
import { evaluateMotionLayer } from '../motionEvaluator';
import { seededScatterPoint } from '../physics';

const ctx = (over: Record<string, unknown> = {}) => ({ timeSec: 1, baseValue: 50, channel: 'x', ...over }) as never;

describe('Phase 4 expression graph builtins', () => {
  it('signal() aliases tracker(); lerp2/mapRange/pulse are exact', () => {
    const beat = { valueTrackers: [{ id: 'grow', from: 0, to: 100, startSec: 0, endSec: 2, easing: 'linear' }] };
    expect(evaluateMotionExpression("signal('grow')", ctx({ beat }))).toBeCloseTo(50);
    expect(evaluateMotionExpression('lerp2(0, 100, 0.25)', ctx())).toBe(25);
    expect(evaluateMotionExpression('mapRange(5, 0, 10, 0, 200)', ctx())).toBe(100);
    expect(evaluateMotionExpression('pulse(t, 1, 0.5)', ctx())).toBe(1);
    expect(evaluateMotionExpression('pulse(t, 3, 0.5)', ctx())).toBeCloseTo(0);
  });
  it('noise1d is deterministic and bounded', () => {
    const a = evaluateMotionExpression('noise1d(t*2, 7)', ctx());
    const b = evaluateMotionExpression('noise1d(t*2, 7)', ctx());
    expect(a).toBe(b); expect(Math.abs(a)).toBeLessThanOrEqual(1);
    expect(evaluateMotionExpression('noise1d(0, 7)', ctx())).not.toBeCloseTo(a, 3);
  });
  it('unknown functions fall back to baseValue (never throws)', () => {
    expect(evaluateMotionExpression('bogusFn(1)', ctx())).toBe(50);
  });
});

describe('Phase 4 seeded generative systems', () => {
  it('seededScatterPoint is pure and seed-sensitive', () => {
    expect(seededScatterPoint(42, 3, 20)).toEqual(seededScatterPoint(42, 3, 20));
    expect(seededScatterPoint(42, 3, 20)).not.toEqual(seededScatterPoint(43, 3, 20));
  });
  it('generative scatter offsets the evaluated pose deterministically', () => {
    const l = stageLayerSchema.parse({ id: 'g', kind: 'shape', x: 50, y: 50, generative: { seed: 9, instanceIndex: 2, spreadPct: 15, mode: 'scatter' } });
    const o1 = evaluateMotionLayer(l, 0); const o2 = evaluateMotionLayer(l, 0);
    expect(o1.x).toBe(o2.x); expect(o1.y).toBe(o2.y);
    const pt = seededScatterPoint(9, 2, 15);
    expect(o1.x).toBeCloseTo(50 + pt.xPct, 5); expect(o1.y).toBeCloseTo(50 + pt.yPct, 5);
  });
  it('grid mode lays instances out by index', () => {
    const base = { kind: 'shape', x: 50, y: 50, generative: { seed: 1, spreadPct: 20, mode: 'grid', gridCols: 4 } };
    const a = evaluateMotionLayer(stageLayerSchema.parse({ id: 'a', ...base, generative: { ...base.generative, instanceIndex: 0 } }), 0);
    const b = evaluateMotionLayer(stageLayerSchema.parse({ id: 'b', ...base, generative: { ...base.generative, instanceIndex: 1 } }), 0);
    expect(b.x).toBeGreaterThan(a.x); expect(b.y).toBe(a.y);
  });
  it('expression-bound layer evaluates through the graph', () => {
    const l = stageLayerSchema.parse({ id: 'e', kind: 'shape', x: 50, expressions: [{ id: 'ex', channel: 'x', expression: "value + signal('grow') * 0.1" }] });
    const beat = { id: 'b', durationSec: 2, valueTrackers: [{ id: 'grow', from: 0, to: 100, startSec: 0, endSec: 2, easing: 'linear' }], layers: [l] } as never;
    const out = evaluateMotionLayer(l, 1, [l], new Set(), 1, 0, beat);
    expect(out.x).toBeCloseTo(55);
  });
});
