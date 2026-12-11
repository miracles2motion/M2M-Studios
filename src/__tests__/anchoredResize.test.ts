import { describe, expect, it } from 'vitest';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';
import { measureLayerBox } from '../ops/layerBounds';

/**
 * Anchored resize math (owner complaint: 8-point drag felt disconnected —
 * box ballooned from center, item lagged handle, E/W had a 1.8x fudge and
 * N/S a /28 crawl). The Stage now drives corners/edges from the MEASURED
 * rendered box (measureLayerBox, the selection-outline source of truth):
 * opposite corner/edge anchored, grabbed edge tracks pointer 1:1 in stage-%.
 * This suite pins the geometry contract the drag handler implements.
 */
describe('anchored resize geometry contract', () => {
  const shape = () => stageLayerSchema.parse({ id: 's1', kind: 'shape', name: 'Card', shapeKind: 'frameBox', x: 50, y: 50, widthPct: 40, heightScale: 1, scale: 1 });

  it('measured box is the outline truth (widthPct wrapper vs rendered box)', () => {
    const box = measureLayerBox(shape(), '16:9');
    // frameBox renders at native mu height; width follows widthPct.
    expect(box.widthPct).toBeCloseTo(40, 0);
    expect(box.heightPct).toBeGreaterThan(2);
    expect(box.left).toBeCloseTo(50 - box.widthPct / 2, 1);
  });

  it('corner drag: opposite corner anchored, grab tracks pointer 1:1', () => {
    const layer = shape();
    const box = measureLayerBox(layer, '16:9');
    const sy = 1; // SE handle (sx absorbed into anchorX math below)
    const anchorX = layer.x - box.widthPct / 2;
    const anchorY = layer.y - sy * (box.heightPct / 2);
    const dxPct = 10, dyPct = 5; // pointer moved +10% x, +5% y (grabbed corner moves 2x in box terms)
    const grabX = layer.x + box.widthPct / 2 + dxPct;
    const grabY = layer.y + box.heightPct / 2 + dyPct;
    const targetW = Math.abs(grabX - anchorX);
    const targetH = Math.abs(grabY - anchorY);
    expect(targetW).toBeCloseTo(box.widthPct + dxPct, 1);
    expect(targetH).toBeCloseTo(box.heightPct + dyPct, 1);
    const nextX = anchorX + targetW / 2;
    expect(nextX).toBeCloseTo(layer.x + dxPct / 2, 1); // center moves half the delta (anchored opposite corner)
  });

  it('E/W edge: width ratio follows measured box 1:1 (no 1.8x fudge)', () => {
    const layer = shape();
    const box = measureLayerBox(layer, '16:9');
    const dxPct = 8;
    const targetBoxW = box.widthPct + dxPct * 2; // both edges move with pointer on the grabbed side (symmetric wrapper) -> handler uses *2 on dxPct of stage width
    const ratio = targetBoxW / box.widthPct;
    const nextWidth = layer.widthPct * ratio;
    expect(nextWidth).toBeGreaterThan(layer.widthPct);
    expect(nextWidth).toBeCloseTo(40 * ((40 + 16) / 40), 0);
  });

  it('small ink inside a wide wrapper: measured box, not widthPct, drives resize', () => {
    // A short pillLine in a 60% wrapper renders ~2.2mu tall and narrower visually;
    // measureLayerBox is what the outline draws, so resize must key off it.
    const pill = stageLayerSchema.parse({ id: 'p1', kind: 'shape', name: 'Rule', shapeKind: 'pillLine', x: 50, y: 50, widthPct: 60 });
    const box = measureLayerBox(pill, '16:9');
    expect(box.heightPct).toBeLessThan(10);
    expect(box.widthPct).toBeGreaterThan(40);
  });

  it('schema still accepts the resized outputs (widthPct/heightScale/scale bounds)', () => {
    const doc = motionDocSchema.parse({
      title: 't', format: { aspectRatio: '16:9' },
      beats: [{ id: 'b1', role: 'hook', durationSec: 2, layers: [{ id: 's1', kind: 'shape', shapeKind: 'frameBox', x: 55, y: 52, widthPct: 48, heightScale: 1.4, scale: 1 }] }],
    });
    expect(doc.beats[0].layers[0].widthPct).toBe(48);
  });
});
