/**
 * Phase D regression: safe-zone envelope/fit/audit retired.
 * - measureLayerBox is the surviving geometry (no envelope fields).
 * - Same-aspect creation/transform never shrinks or clamps layers.
 * - Full-bleed layers pass through untouched.
 * - Cross-aspect reflow still renormalizes (creation-time aspect choice only).
 */
import { describe, expect, it } from 'vitest';
import { measureLayerBox, layersOverlapInTime } from '../ops/layerBounds';
import { transformDocAspectRatio } from '../ops/aspectTransform';
import { motionDocSchema } from '../types/motionDoc';

const layer = (extra: Record<string, unknown> = {}) =>
  motionDocSchema.parse({
    title: 'T', format: { aspectRatio: '16:9' },
    beats: [{ id: 'b1', durationSec: 3, layers: [{ id: 'l1', kind: 'text', text: 'Hello', x: 50, y: 50, widthPct: 40, ...extra }] }],
  }).beats[0].layers[0] as never;

describe('Phase D safe-zone retirement', () => {
  it('measureLayerBox reports geometry only (no envelope/overflow fields)', () => {
    const box = measureLayerBox(layer(), '16:9');
    expect(box.widthPct).toBeGreaterThan(0);
    expect(box.isOutsideStage).toBe(false);
    expect(box).not.toHaveProperty('overflowLeft');
    expect(box).not.toHaveProperty('isOutsideSafeZone');
  });
  it('flags truly off-stage boxes', () => {
    const box = measureLayerBox(layer({ x: 99, widthPct: 40 }), '16:9');
    expect(box.isOutsideStage).toBe(true);
  });
  it('same-aspect transform is identity (no shrink/clamp)', () => {
    const doc = motionDocSchema.parse({
      title: 'T', format: { aspectRatio: '16:9' },
      beats: [{ id: 'b1', durationSec: 3, layers: [{ id: 'l1', kind: 'vector', vectorPrimitive: 'rectangle', x: 2, y: 50, widthPct: 96 }] }],
    });
    const out = transformDocAspectRatio(doc, '16:9');
    expect(out.beats[0].layers[0].x).toBe(2);
    expect(out.beats[0].layers[0].widthPct).toBe(96);
  });
  it('cross-aspect reflow still applies', () => {
    const doc = motionDocSchema.parse({
      title: 'T', format: { aspectRatio: '16:9' },
      beats: [{ id: 'b1', durationSec: 3, layers: [{ id: 'l1', kind: 'text', text: 'Hi', x: 50, y: 50, widthPct: 60 }] }],
    });
    const out = transformDocAspectRatio(doc, '9:16');
    expect(out.format.aspectRatio).toBe('9:16');
  });
  it('overlap timing helper survived the extraction', () => {
    const a = layer({ inSec: 0, outSec: 2 }) as never;
    const b = layer({ id: 'l2', inSec: 2, outSec: 3 }) as never;
    expect(layersOverlapInTime(a, b, 3)).toBe(false);
  });
});
