import { describe, expect, it } from 'vitest';
import { motionDocSchema, stageLayerSchema } from '../../types/motionDoc';
import { layerMotionBlurPlan } from '../layerMotionBlur';
import { motionBlurGhostOffsets } from '../physics';

const doc = (fps = 30) => motionDocSchema.parse({ id: 'd', title: 'd', format: { aspectRatio: '16:9', fps }, motionBlur: { enabled: true, shutterAngleDeg: 180, samples: 8 }, beats: [{ id: 'b', durationSec: 2, layers: [] }] });
const layer = (extra: Record<string, unknown> = {}) => stageLayerSchema.parse({ id: 'l', kind: 'text', text: 'Motion', entrance: 'none', ...extra });
const plan = (l: ReturnType<typeof layer>, d = doc()) => layerMotionBlurPlan({ layer: l, beat: d.beats[0], doc: d, timeSec: 1, width: 960, height: 540, entranceAt: () => ({ dxPx: 0, dyPx: 0, scaleMul: 1, rotAddDeg: 0 }) });

describe('deterministic layer motion blur', () => {
  it('uses motionTarget dx/dy/dScale/dRot and produces deterministic ghosts', () => {
    const l = layer({ motionTarget: { dxPct: 30, dyPct: -10, dScale: 0.4, dRotDeg: 20 } });
    const a = plan(l), b = plan(l);
    expect(a?.amountPx).toBeGreaterThan(0);
    expect(a?.ghosts.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
    expect(a?.ghosts.some((g) => g.dxPx !== 0 && g.dyPx !== 0 && g.scale !== 1 && g.rotDeg !== 0)).toBe(true);
    const aliases = layer({ motionTarget: { dx: 30, dy: -10, dScale: 0.4, dRot: 20 } });
    expect(aliases.motionTarget?.dxPct).toBe(30); expect(aliases.motionTarget?.dyPct).toBe(-10); expect(aliases.motionTarget?.dRotDeg).toBe(20);
  });

  it('uses keyframe deltas, respects document/layer overrides and fps', () => {
    const l = layer({ motionKeyframes: [{ id: 'x1', channel: 'x', timeSec: 0, value: 10 }, { id: 'x2', channel: 'x', timeSec: 2, value: 90 }] });
    const a = plan(l, doc(30)); const b = plan(l, doc(60));
    expect(a?.amountPx).toBeGreaterThan(0);
    expect(b?.amountPx).toBeLessThan(a!.amountPx);
    expect(plan(layer({ motionBlur: { enabled: false } }))).toBeUndefined();
  });

  it('accepts legacy 13–16 samples but caps runtime ghosts at 12', () => {
    const l = layer({ motionBlur: { enabled: true, shutterAngleDeg: 360, samples: 16 }, motionTarget: { dxPct: 60 } });
    expect(l.motionBlur?.samples).toBe(16);
    expect(plan(l)?.ghosts.length).toBeLessThanOrEqual(12);
    const still = () => ({ xPx: 0, yPx: 0, scale: 1, rotDeg: 0 });
    expect(motionBlurGhostOffsets(still, 1, { enabled: true, samples: 16 })).toEqual([]);
  });
});
