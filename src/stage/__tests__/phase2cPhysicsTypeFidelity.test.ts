import { describe, expect, it } from 'vitest';
import { stageLayerSchema, motionDocSchema } from '../../types/motionDoc';
import { evaluatePhysics2D, evaluateLayerEasingCurve } from '../physics';
import { evaluateMotionLayer } from '../motionEvaluator';

const cfg = { gravityPctPerSec2: 100, bounce: 0.5, friction: 0.02, floorYPct: 90, initialVxPctPerSec: 0, initialVyPctPerSec: 0, collideFloor: true, settleEpsilonPctPerSec: 2 };

describe('Phase 2c physics2d (deterministic analytic)', () => {
  it('t=0 returns the authored pose untouched', () => {
    const p = evaluatePhysics2D({ xPct: 50, yPct: 20 }, cfg, 0);
    expect(p.yPct).toBe(20); expect(p.settled).toBe(false);
  });
  it('falls under gravity, bounces at floor, and settles', () => {
    const mid = evaluatePhysics2D({ xPct: 50, yPct: 20 }, cfg, 0.5);
    expect(mid.yPct).toBeGreaterThan(20);
    const late = evaluatePhysics2D({ xPct: 50, yPct: 20 }, cfg, 29);
    expect(late.yPct).toBeCloseTo(90, 5); expect(late.settled).toBe(true);
  });
  it('evaluateMotionLayer integrates physics from authored pose', () => {
    const l = stageLayerSchema.parse({ id: 'p', kind: 'shape', x: 50, y: 20, physics2d: cfg });
    const out = evaluateMotionLayer(l, 0.5);
    expect(out.y).toBeGreaterThan(20);
    expect(out.y).toBeCloseTo(evaluatePhysics2D({ xPct: 50, yPct: 20 }, cfg, 0.5).yPct, 5);
  });
  it('no floor collision when collideFloor=false', () => {
    const p = evaluatePhysics2D({ xPct: 50, yPct: 20 }, { ...cfg, collideFloor: false, gravityPctPerSec2: 100 }, 2);
    expect(p.yPct).toBeGreaterThan(90);
  });
});

describe('Phase 2c per-layer typography + 3D fidelity fields', () => {
  it('parses overrides and rejects out-of-range values', () => {
    const l = stageLayerSchema.parse({ id: 't', kind: 'text', fontFamilyOverride: 'Georgia', lineHeightOverride: 1.6, fontStyleOverride: 'italic', textCaseOverride: 'uppercase', exposure3d: 1.4, keyLightIntensity3d: 3, shadowSoftness3d: 6 });
    expect(l.textCaseOverride).toBe('uppercase'); expect(l.exposure3d).toBe(1.4);
    expect(stageLayerSchema.safeParse({ id: 't', kind: 'text', lineHeightOverride: 9 }).success).toBe(false);
    expect(stageLayerSchema.safeParse({ id: 't', kind: 'model3d', exposure3d: 9 }).success).toBe(false);
  });
  it('defaults stay absent (legacy archetype/exposure)', () => {
    const l = stageLayerSchema.parse({ id: 't', kind: 'text' });
    expect(l.fontFamilyOverride).toBeUndefined(); expect(l.lineHeightOverride).toBeUndefined(); expect(l.physics2d).toBeUndefined();
  });
  it('doc with physics layer validates end-to-end', () => {
    const doc = motionDocSchema.parse({ version: 1, title: 'T', format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b', durationSec: 2, layers: [{ id: 'p', kind: 'shape', physics2d: cfg }] }] });
    expect(doc.beats[0].layers[0].physics2d?.bounce).toBe(0.5);
    expect(evaluateLayerEasingCurve('easeInOut', 0.5, 1)).toBeGreaterThan(0);
  });
});
