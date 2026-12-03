import { describe, expect, it } from 'vitest';
import { POST_FX_OFF, bloomBackdropFilter, bloomCanvasFilter, bloomPlan, resolvePostFx } from '../stage/postFx2d';
import { motionDocSchema } from '../types/motionDoc';

describe('bloom (glow) post effect', () => {
  it('is off by default and at zero strength', () => {
    expect(POST_FX_OFF.bloom).toBe(0);
    expect(resolvePostFx(undefined).bloom).toBe(0);
    expect(bloomPlan(0)).toBeNull();
    expect(bloomPlan(Number.NaN)).toBeNull();
  });

  it('clamps strength to 0–1 and grows monotonically with it', () => {
    expect(resolvePostFx({ bloom: 9 }).bloom).toBe(1);
    expect(resolvePostFx({ bloom: -2 }).bloom).toBe(0);
    const weak = bloomPlan(0.2)!;
    const strong = bloomPlan(0.9)!;
    expect(strong.blurPx).toBeGreaterThan(weak.blurPx);
    expect(strong.alpha).toBeGreaterThan(weak.alpha);
    expect(strong.brightness).toBeGreaterThan(weak.brightness);
  });

  it('Stage and export read the same plan: the filter strings are derived from one value', () => {
    const plan = bloomPlan(0.5)!;
    expect(bloomCanvasFilter(plan)).toContain(`blur(${plan.blurPx.toFixed(2)}px)`);
    expect(bloomBackdropFilter(plan)).toBe(bloomCanvasFilter(plan));
  });

  it('the schema accepts bloom on background.postFx and rejects out-of-range values', () => {
    const base = (postFx: unknown) => motionDocSchema.safeParse({
      id: 'b', title: 'Bloom', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
      typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: { postFx },
      beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [{ id: 't', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50, widthPct: 30 }] }],
    });
    expect(base({ bloom: 0.4 }).success).toBe(true);
    expect(base({ bloom: 1.5 }).success).toBe(false);
  });
});
