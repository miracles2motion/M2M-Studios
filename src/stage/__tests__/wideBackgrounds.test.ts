import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../../ai/studioEdits';
import { stampComponent } from '../../ai/components';
import { importProjectJson } from '../../export/projectJson';
import { effectiveBackgroundPreset, isSolidBackground, motionDocSchema, stageLayerSchema } from '../../types/motionDoc';
import { layerAllowsWideBounds, layerAuthoringBounds } from '../../types/layerBounds';
import { paintFullStageBackgroundToCanvas, StageBackgroundRenderer } from '../StageBackgroundRenderer';
import { contrastRatio, resolveAccessibleStagePalette, resolveBeatEffectiveDoc } from '../stageContrast';

const camera = { camera2dPath: [{ atPct: 0 }, { atPct: 1 }] };
const layer = (id: string, extra: Record<string, unknown> = {}) => ({ id, kind: 'vector', vectorPrimitive: 'rectangle', ...extra });
const doc = (layers: unknown[] = [], beat: Record<string, unknown> = {}, background: Record<string, unknown> = {}) => motionDocSchema.parse({ title: 'Wide ground', background, beats: [{ id: 'b', durationSec: 2, layers, ...beat }] });
const fakeCtx = () => {
  const calls: string[] = [];
  const ctx = new Proxy({}, {
    get(_target, key) {
      if (key === 'fillStyle') return undefined;
      return (...args: unknown[]) => calls.push(`${String(key)}:${JSON.stringify(args)}`);
    },
    set(_target, key, value) { calls.push(`set:${String(key)}=${String(value)}`); return true; },
  }) as CanvasRenderingContext2D;
  return { ctx, calls };
};

describe('arbitrary solid ground', () => {
  it('infers solid for a color-only document or beat, without changing explicit non-solid grounds', () => {
    const global = doc([], {}, { customBgColor: '#123456' });
    expect(global.background).toMatchObject({ family: 'solid', preset: 'solidColor', customBgColor: '#123456' });
    const beat = doc([], { backgroundOverride: { enabled: true, customBgColor: '#FEDCBA' } }, { customBgColor: '#123456' });
    expect(beat.beats[0].backgroundOverride).toMatchObject({ family: 'solid', preset: 'solidColor', customBgColor: '#FEDCBA' });
    expect(resolveBeatEffectiveDoc(beat, beat.beats[0]).background.customBgColor).toBe('#FEDCBA');
    const disabled = doc([], { backgroundOverride: { enabled: false, customBgColor: '#FEDCBA' } }, { customBgColor: '#123456' });
    expect(resolveBeatEffectiveDoc(disabled, disabled.beats[0])).toBe(disabled);
    const explicit = doc([], {}, { family: 'shader', preset: 'volumetricGodRays', customBgColor: '#123456' });
    expect(isSolidBackground(explicit.background)).toBe(false);
    expect(effectiveBackgroundPreset({ family: 'solid', preset: 'swissHairlineGrid' })).toBe('solidColor');
  });

  it('shares flat color and no pattern/floor between Stage and Canvas, including legacy mismatched presets', () => {
    const d = doc([], {}, { family: 'solid', preset: 'swissHairlineGrid', customBgColor: '#123456', floorReflection: true });
    const palette = resolveAccessibleStagePalette(d);
    const { ctx, calls } = fakeCtx();
    paintFullStageBackgroundToCanvas(ctx, d, palette, 1, 0, 640, 360, new Map());
    expect(calls).toEqual(['set:fillStyle=#123456', 'fillRect:[0,0,640,360]']);
    const markup = renderToStaticMarkup(React.createElement(StageBackgroundRenderer, { doc: d, palette, timeSec: 1, beatIndex: 0, width: 640, height: 360 }));
    expect(markup).toContain('background:#123456');
    expect(markup).not.toContain('linear-gradient');
    expect(palette.bgBaseHex).toBe('#123456');
    expect(palette.bgGradient).toBe('#123456');
  });

  it('uses the actual solid luminance for accessible palette tokens and preserves legacy mood defaults', () => {
    const dark = resolveAccessibleStagePalette(doc([], {}, { family: 'solid', customBgColor: '#101010', stageMood: 'warmPaper' }));
    const light = resolveAccessibleStagePalette(doc([], {}, { family: 'solid', customBgColor: '#F8F8F8', stageMood: 'obsidianInk' }));
    expect(dark.isDarkStage).toBe(true); expect(light.isDarkStage).toBe(false);
    expect(contrastRatio(dark.fgPrimary, '#101010')).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(light.fgPrimary, '#F8F8F8')).toBeGreaterThanOrEqual(7);
    const legacy = resolveAccessibleStagePalette(doc([], {}, { family: 'solid', stageMood: 'obsidianInk' }));
    expect(legacy.isDarkStage).toBe(true); expect(legacy.bgBaseHex).toBe('#0A0C14');
  });

  it('supports color-only AI patches without resetting unrelated background options', () => {
    const base = doc([], {}, { family: 'grid', postFx: { grain: 0.3 } });
    const next = applyStudioEdits(base, [
      { operation: 'patchProject', targetIds: [], options: { patch: { background: { customBgColor: '#A1B2C3' } } } },
      { operation: 'patchBeat', targetIds: ['b'], options: { patch: { backgroundOverride: { enabled: true, customBgColor: '#D4C3B2' } } } },
    ]);
    expect(next.background).toMatchObject({ family: 'solid', preset: 'solidColor', customBgColor: '#A1B2C3', postFx: { grain: 0.3 } });
    expect(next.beats[0].backgroundOverride).toMatchObject({ family: 'solid', preset: 'solidColor', customBgColor: '#D4C3B2' });
  });
});

describe('wide layer roles', () => {
  it('allows 130 and 500 for explicit roles/world beats while retaining ordinary content limits', () => {
    expect(doc([layer('bg', { layerRole: 'background', widthPct: 130, x: -120 }), layer('deco', { layerRole: 'decoration', widthPct: 500, y: 250 })]).beats[0].layers.map((l) => l.widthPct)).toEqual([130, 500]);
    expect(() => doc([layer('content', { widthPct: 130 })])).toThrow(/legacy stage bounds/);
    expect(doc([layer('world', { widthPct: 130, x: -120 })], { camera }).beats[0].layers[0].widthPct).toBe(130);
    expect(layerAllowsWideBounds({ layerRole: 'component' }, { camera })).toBe(true);
    expect(layerAuthoringBounds({ layerRole: 'content' }).widthMax).toBe(96);
    expect(layerAuthoringBounds({ layerRole: 'decoration' }).widthMax).toBe(500);
  });

  it('preserves role/world widths through raw import healing and clamps ordinary near misses', () => {
    const input = { title: 'Import wide', beats: [{ id: 'b', durationSec: 45, layers: [layer('bg', { layerRole: 'background', widthPct: 130, x: -120 }), layer('deco', { layerRole: 'decoration', widthPct: 300, y: 250 }), layer('content', { widthPct: 130, x: 200 })] }] };
    const imported = importProjectJson(JSON.stringify(input)).doc;
    expect(imported.beats[0].durationSec).toBe(30);
    expect(imported.beats[0].layers.map((l) => [l.widthPct, l.x, l.y])).toEqual([[130, -120, 50], [300, 50, 250], [96, 130, 50]]);
    const world = importProjectJson(JSON.stringify({ title: 'World', beats: [{ id: 'b', durationSec: 2, camera, layers: [layer('world', { widthPct: 130, x: -120 })] }] })).doc;
    expect(world.beats[0].layers[0]).toMatchObject({ widthPct: 130, x: -120 });
  });

  it('preserves explicit widths for AI create/patch/world beats and legacy ordinary healing', () => {
    const base = doc([layer('bg', { layerRole: 'background', widthPct: 96 })]);
    const next = applyStudioEdits(base, [
      { operation: 'createLayer', targetIds: ['b'], options: { layer: layer('deco', { layerRole: 'decoration', widthPct: 130, x: -120 }) } },
      { operation: 'patchLayer', targetIds: ['bg'], options: { patch: { widthPct: 130 } } },
      { operation: 'createLayer', targetIds: ['b'], options: { layer: layer('content', { widthPct: 130 }) } },
      { operation: 'createBeat', targetIds: [], options: { beat: { id: 'w', durationSec: 2, camera, layers: [layer('world', { widthPct: 130 })] } } },
    ]);
    expect(next.beats[0].layers.map((l) => l.widthPct)).toEqual([130, 130, 96]);
    expect(next.beats[0].layers[1].x).toBe(-120);
    expect(next.beats[1].layers[0].widthPct).toBe(130);
  });

  it('does not shrink wide background children when stamping an editable component', () => {
    const child = stageLayerSchema.parse(layer('plate', { layerRole: 'background', widthPct: 130, x: 0, y: 0 }));
    const stamped = stampComponent('b', { id: 'ground', name: 'Ground', layers: [child], updatedAt: 0 });
    expect(stamped[0]).toMatchObject({ widthPct: 130, x: 50, y: 50, layerRole: 'background' });
  });
});
