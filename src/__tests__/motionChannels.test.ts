import { describe, expect, it } from 'vitest';
import {
  applyNodeKeys,
  hasAnimatedChannels,
  maskRevealRect,
  resolveAnimatedStops,
  resolveDashOffset,
  resolveMaskReveal,
  resolveNodeKeys,
} from '../vector/motionChannels';
import { vectorDash } from '../vector/vectorRendering';
import { motionDocSchema, type StageLayer } from '../types/motionDoc';

/** Minimal vector layer; the schema fills every default. */
function vectorLayer(overrides: Partial<StageLayer> = {}): StageLayer {
  const doc = motionDocSchema.parse({
    title: 'channel test',
    beats: [
      {
        id: 'b1',
        role: 'hook',
        durationSec: 2,
        layers: [
          {
            id: 'v1',
            kind: 'vector',
            name: 'Path',
            vectorPathData: 'M 0 0 L 100 0 L 100 100 Z',
            vectorStroke: { kind: 'solid', color: '#FFFFFF' },
            ...overrides,
          },
        ],
      },
    ],
  });
  return doc.beats[0].layers[0];
}

describe('motionChannels — legacy safety', () => {
  it('reports no animation on a plain vector layer', () => {
    expect(hasAnimatedChannels(vectorLayer())).toBe(false);
  });

  it('returns the authored dash offset when nothing animates', () => {
    const layer = vectorLayer({ vectorDashOffset: 12 });
    expect(resolveDashOffset(layer, 0.5)).toBe(12);
  });

  it('returns no reveal and no node keys when unset', () => {
    const layer = vectorLayer();
    expect(resolveMaskReveal(layer, 0.5)).toBeNull();
    expect(maskRevealRect(layer, 0.5)).toBeNull();
    expect(resolveNodeKeys(layer, 0.5)).toBeNull();
  });

  it('leaves a static gradient byte-identical', () => {
    const paint = { kind: 'linearGradient' as const, color: '#000000', secondaryColor: '#FFFFFF', angleDeg: 0, opacity: 1 };
    const stops = resolveAnimatedStops(paint, 0.5);
    expect(stops).toEqual([
      { offset: 0, color: '#000000', opacity: 1 },
      { offset: 1, color: '#FFFFFF', opacity: 1 },
    ]);
  });
});

describe('motionChannels — dash offset', () => {
  it('interpolates from the authored offset to the target', () => {
    const layer = vectorLayer({ vectorDashOffset: 0, vectorDashOffsetTo: 100 });
    expect(resolveDashOffset(layer, 0)).toBe(0);
    expect(resolveDashOffset(layer, 1)).toBe(100);
    expect(resolveDashOffset(layer, 0.5)).toBeCloseTo(50, 5);
  });

  it('preserves explicit dashes while revealing a trimmed path, including a zero-length reveal', () => {
    const layer = vectorLayer({ vectorPrimitive: 'path', vectorPathData: 'M0 0L300 0', vectorDashArray: '10 10', vectorDashOffset: 3, vectorTrimStart: 0, vectorTrimEnd: 0.5 });
    const half = vectorDash(layer, 1);
    expect(half.array.length).toBeGreaterThan(2);
    expect(half.array.slice(0, 4)).toEqual([10, 10, 10, 10]);
    expect(half.array.reduce((sum, value) => sum + value, 0)).toBeCloseTo(300, 5);
    expect(half.offset).toBe(3);
    expect(vectorDash({ ...layer, vectorTrimEnd: 1 }, 1).array).toEqual([10, 10]);
    expect(vectorDash({ ...layer, vectorTrimEnd: 0 }, 1).array).toEqual([0.00001, 300]);
  });

  it('feeds the animated offset into the dash the renderer uses', () => {
    const layer = vectorLayer({ vectorDashArray: '10 10', vectorDashOffset: 0, vectorDashOffsetTo: 40 });
    expect(vectorDash(layer, 0).offset).toBe(0);
    expect(vectorDash(layer, 1).offset).toBe(40);
  });
});

describe('motionChannels — mask reveal', () => {
  it('grows the reveal rect from the chosen edge', () => {
    const layer = vectorLayer({ vectorMaskReveal: 'left', vectorMaskRevealStart: 0, vectorMaskRevealEnd: 1 });
    const half = maskRevealRect(layer, 0.5)!;
    expect(half.x).toBe(0);
    expect(half.width).toBeCloseTo(50, 5);
    expect(half.height).toBe(100);
  });

  it('reveals from the right edge by moving the origin', () => {
    const layer = vectorLayer({ vectorMaskReveal: 'right' });
    const half = maskRevealRect(layer, 0.5)!;
    expect(half.x).toBeCloseTo(50, 5);
    expect(half.width).toBeCloseTo(50, 5);
  });

  it('holds at zero before the reveal window opens', () => {
    const layer = vectorLayer({ vectorMaskReveal: 'down', vectorMaskRevealStart: 0.5, vectorMaskRevealEnd: 1 });
    expect(maskRevealRect(layer, 0.2)!.height).toBe(0);
    expect(maskRevealRect(layer, 1)!.height).toBeCloseTo(100, 5);
  });
});

describe('motionChannels — per-node keys', () => {
  it('moves only the keyed node', () => {
    const moved = applyNodeKeys('M 0 0 L 100 0 L 100 100 Z', { '1': { dx: 0, dy: 20 } });
    expect(moved).toContain('100 20');
    expect(moved).toContain('0 0');
  });

  it('interpolates a node delta across the beat', () => {
    const layer = vectorLayer({ vectorNodeKeys: { '1': { dx: 0, dy: 0, dyTo: 40 } } });
    expect(resolveNodeKeys(layer, 0)!['1'].dy).toBe(0);
    expect(resolveNodeKeys(layer, 1)!['1'].dy).toBe(40);
    expect(resolveNodeKeys(layer, 0.5)!['1'].dy).toBeCloseTo(20, 5);
  });

  it('returns the path unchanged for a malformed path instead of throwing', () => {
    expect(applyNodeKeys('not a path', { '0': { dx: 5, dy: 5 } })).toBe('not a path');
  });
});

describe('motionChannels — gradient stops', () => {
  it('sweeps a stop that declares a target offset', () => {
    const paint = {
      kind: 'linearGradient' as const,
      color: '#000000',
      secondaryColor: '#FFFFFF',
      angleDeg: 0,
      opacity: 1,
      stops: [
        { offset: 0, color: '#000000', opacity: 1, offsetTo: 0.5 },
        { offset: 1, color: '#FFFFFF', opacity: 1 },
      ],
    };
    expect(resolveAnimatedStops(paint, 0)[0].offset).toBe(0);
    expect(resolveAnimatedStops(paint, 1)[0].offset).toBe(0.5);
    expect(resolveAnimatedStops(paint, 0.5)[0].offset).toBeCloseTo(0.25, 5);
  });

  it('fades a stop that declares a target opacity', () => {
    const paint = {
      kind: 'radialGradient' as const,
      color: '#000000',
      secondaryColor: '#FFFFFF',
      angleDeg: 0,
      opacity: 1,
      stops: [
        { offset: 0, color: '#000000', opacity: 1, opacityTo: 0 },
        { offset: 1, color: '#FFFFFF', opacity: 1 },
      ],
    };
    expect(resolveAnimatedStops(paint, 1)[0].opacity).toBe(0);
  });
});
