import { describe, expect, it } from 'vitest';
import { normalizeLayerDialect } from '../ai/studioEdits';
import { stageLayerSchema } from '../types/motionDoc';
import { GOLD_EXAMPLES } from '../openui/motionStageLibrary';

const parse = (layer: unknown, aspectWH = 16/9) => stageLayerSchema.parse(normalizeLayerDialect(layer, aspectWH));

describe('H1: converter output always satisfies strict schema', () => {
  it('thin elements that previously converted below 0.1 now parse', () => {
    // recorded failures: 62x2=0.032, 84x8=0.095, 70x5=0.071, 72x1.5=0.021 (heightPct/widthPct)
    for (const [w,h] of [[62,2],[84,8],[70,5],[72,1.5]] as const) {
      const l = parse({ id: 'x', kind: 'shape', name: 'rule', widthPct: w, heightPct: h });
      expect(l.heightScale).toBeGreaterThanOrEqual(0.1);
      expect(l.heightScale).toBeLessThanOrEqual(3);
    }
  });
  it('property sweep: every heightPct/widthPct combo lands in schema range', () => {
    for (let w = 2; w <= 96; w += 7) for (let h = 1; h <= 100; h += 9) {
      const l = parse({ id: 'x', kind: 'vector', name: 'v', widthPct: w, heightPct: h, vectorPrimitive: 'rectangle' });
      expect(l.heightScale).toBeGreaterThanOrEqual(0.1);
      expect(l.heightScale).toBeLessThanOrEqual(3);
    }
  });
});

describe('H3: aspect-aware conversion', () => {
  it('1:1 leaves square-box ratio unchanged', () => {
    const l = parse({ id: 'x', kind: 'vector', name: 'v', widthPct: 50, heightPct: 50, vectorPrimitive: 'rectangle' }, 1);
    expect(l.heightScale).toBeCloseTo(1, 5);
  });
  it('9:16 boosts vector heightScale vs 16:9 for the same authored % box', () => {
    const mk = (a: number) => parse({ id: 'x', kind: 'vector', name: 'v', widthPct: 96, heightPct: 92, vectorPrimitive: 'rectangle' }, a).heightScale;
    expect(mk(9/16)).toBeGreaterThan(mk(16/9));
    expect(mk(9/16)).toBeCloseTo((92/96) * (16/9), 2);
  });
});

describe('H2: gold examples use only valid fields', () => {
  it('no gold example contains heightPct', () => {
    for (const g of GOLD_EXAMPLES) expect(g).not.toContain('heightPct');
  });
});
