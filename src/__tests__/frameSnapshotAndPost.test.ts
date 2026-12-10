import { describe, expect, it } from 'vitest';
import { motionDocSchema, stageLayerSchema, beatNodeSchema } from '../types/motionDoc';
import { frameSnapshotTelemetry } from '../ops/frameSnapshot';
import { grainAlpha, grainOffsetPx, grainTileRgba, resolvePostFx, vignetteGradient, GRAIN_TILE_SIZE } from '../stage/postFx2d';

function docWith(beats: unknown[], extra: Record<string, unknown> = {}) {
  return motionDocSchema.parse({
    id: 'snap', title: 'Snapshot', renderMode: '2dMinimal',
    format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
    typography: { archetype: 'precisionGrotesk' },
    brandKit: {}, audio: {}, background: {},
    beats,
    ...extra,
  });
}

describe('headless frame snapshot', () => {
  it('reports each layer box and flags layers that run off the stage', () => {
    const beat = beatNodeSchema.parse({
      id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3,
      layers: [
        { id: 'inside', kind: 'text', name: 'Inside', text: 'hi', x: 50, y: 50, widthPct: 30 },
        { id: 'outside', kind: 'text', name: 'Outside', text: 'bye', x: 98, y: 50, widthPct: 40 },
      ],
    });
    const doc = docWith([beat]);
    const snap = frameSnapshotTelemetry(doc, 0);
    expect(snap.layerCount).toBe(2);
    expect(snap.layers.find((l) => l.id === 'inside')!.offStage).toBe(false);
    expect(snap.layers.find((l) => l.id === 'outside')!.offStage).toBe(true);
    expect(snap.offStageCount).toBe(1);
    expect(snap.beatId).toBe('b1');
  });

  it('throws a clear error for a beat index that does not exist', () => {
    const beat = beatNodeSchema.parse({ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [] });
    expect(() => frameSnapshotTelemetry(docWith([beat]), 5)).toThrow(/does not exist/);
  });

  it('is deterministic: the same doc gives the same snapshot', () => {
    const beat = beatNodeSchema.parse({ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [{ id: 'a', kind: 'text', name: 'A', text: 'x', x: 40, y: 40, widthPct: 20 }] });
    const doc = docWith([beat]);
    expect(frameSnapshotTelemetry(doc, 0)).toEqual(frameSnapshotTelemetry(doc, 0));
  });
});

describe('film camera and post effects (schema)', () => {
  it('accepts a continuous film camera path of 2 to 8 points and rejects one point', () => {
    const beat = beatNodeSchema.parse({ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [] });
    expect(docWith([beat], { camera3dPath: { points: [{ x: -2, y: 0, z: 6 }, { x: 2, y: 0, z: 6 }] } }).camera3dPath?.points).toHaveLength(2);
    expect(() => docWith([beat], { camera3dPath: { points: [{ x: 0, y: 0, z: 6 }] } })).toThrow();
  });

  it('accepts postFx values in 0..1 and rejects out-of-range ones', () => {
    const beat = beatNodeSchema.parse({ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [] });
    const ok = docWith([beat], { background: { postFx: { vignette: 0.4, grain: 0.2 } } });
    expect(ok.background.postFx).toEqual({ vignette: 0.4, grain: 0.2, bloom: 0, ssao: 0 });
    expect(() => docWith([beat], { background: { postFx: { vignette: 2 } } })).toThrow();
  });

  it('clamps post settings and defaults to off', () => {
    expect(resolvePostFx(undefined)).toEqual({ vignette: 0, grain: 0, bloom: 0, filmLook: 'neutral', halation: 0, chromaticAberration: 0, temperature: 0, tint: 0, contrast: 1, overlayFx: 'none' });
    expect(resolvePostFx({ vignette: 5, grain: -1 })).toEqual({ vignette: 1, grain: 0, bloom: 0, filmLook: 'neutral', halation: 0, chromaticAberration: 0, temperature: 0, tint: 0, contrast: 1, overlayFx: 'none' });
  });

  it('builds the same grain tile bytes every time and scales alpha within its bound', () => {
    const a = grainTileRgba();
    const b = grainTileRgba();
    expect(a.length).toBe(GRAIN_TILE_SIZE * GRAIN_TILE_SIZE * 4);
    expect(Array.from(a.slice(0, 64))).toEqual(Array.from(b.slice(0, 64)));
    expect(grainAlpha(1)).toBeCloseTo(0.22, 6);
    expect(grainAlpha(0)).toBe(0);
  });

  it('animates grain offset per frame deterministically and keeps the vignette edge bounded', () => {
    expect(grainOffsetPx(1 / 30)).toEqual(grainOffsetPx(1 / 30));
    expect(grainOffsetPx(0).x).toBe(0);
    expect(vignetteGradient(1).edgeAlpha).toBeCloseTo(0.85, 6);
    expect(vignetteGradient(0).edgeAlpha).toBe(0);
  });
});

describe('stage layer schema still accepts the new 3D modes', () => {
  it('parses a CSG3D layer with operation and defaults', () => {
    const layer = stageLayerSchema.parse({ id: 'c', kind: 'model3d', assembly3d: 'CSG3D', csgOperation: 'subtract' });
    expect(layer.csgBaseShape).toBe('box');
    expect(layer.csgToolShape).toBe('sphere');
  });
});
