import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { motionDocSchema, normalizeMotionDoc } from '../types/motionDoc';

const base = () => motionDocSchema.parse({
  id: 'ai', title: 'AI', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
  typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: {},
  beats: [{ id: 'b1', displayName: 'Beat 1', role: 'premise', durationSec: 4, layers: [
    { id: 'card', kind: 'shape', name: 'Card', x: 50, y: 50, widthPct: 60, heightScale: 0.5 },
    { id: 'title', kind: 'text', name: 'Title', text: 'Hello', x: 50, y: 50, widthPct: 40 },
  ] }],
});

describe('AI authoring of layout, audio, components and new effects', () => {
  it('patchLayer sets a container and a child, and the layout resolves on normalisation', () => {
    const doc = applyStudioEdits(base(), [
      { operation: 'patchLayer', targetIds: ['card'], options: { autoLayout: { mode: 'column', gapPct: 3 } } },
      { operation: 'patchLayer', targetIds: ['title'], options: { layoutParentId: 'card' } },
    ]);
    const card = doc.beats[0].layers.find((l) => l.id === 'card')!;
    expect(card.autoLayout?.mode).toBe('column');
    const resolved = normalizeMotionDoc(doc).beats[0].layers.find((l) => l.id === 'title')!;
    expect(resolved.x).toBeCloseTo(50, 3);
  });

  it('patchLayer accepts audioReactive within 0..0.5 and rejects more', () => {
    const ok = applyStudioEdits(base(), [{ operation: 'patchLayer', targetIds: ['title'], options: { audioReactive: { amount: 0.3 } } }]);
    expect(ok.beats[0].layers.find((l) => l.id === 'title')!.audioReactive?.amount).toBe(0.3);
    expect(() => applyStudioEdits(base(), [{ operation: 'patchLayer', targetIds: ['title'], options: { audioReactive: { amount: 0.9 } } }])).toThrow();
  });

  it('patchProject sets bloom, ssao and the splat background', () => {
    const doc = applyStudioEdits(base(), [{ operation: 'patchProject', targetIds: [], options: { background: { postFx: { bloom: 0.4, ssao: 0.3 }, splatBackground: { count: 3000, seed: 11, spread: 6, opacity: 0.5 } } } }]);
    expect(doc.background.postFx?.bloom).toBe(0.4);
    expect(doc.background.postFx?.ssao).toBe(0.3);
    expect(doc.background.splatBackground?.count).toBe(3000);
  });

  it('patchProject defines components and patchBeat instantiates them with slot overrides', () => {
    const withComponent = applyStudioEdits(base(), [
      { operation: 'patchProject', targetIds: [], options: { componentDefinitions: [{ id: 'tag', name: 'Tag', updatedAt: 0, layers: [{ id: 'label', kind: 'text', name: 'Label', text: 'Tag', x: 0, y: 0, widthPct: 20 }], slots: [{ id: 'labelText', layerId: 'label', field: 'text' }] }] } },
      { operation: 'patchBeat', targetIds: ['b1'], options: { componentInstances: [{ id: 'i1', componentId: 'tag', x: 30, y: 30, scale: 1, overrides: { labelText: { text: 'SALE' } } }] } },
    ]);
    const normalized = normalizeMotionDoc(withComponent);
    const label = normalized.beats[0].layers.find((l) => l.id === 'i1.label')!;
    expect(label.text).toBe('SALE');
    expect(label.x).toBe(30);
  });

  it('rejects an invalid component instance at the schema, with no silent partial result', () => {
    expect(() => applyStudioEdits(base(), [{ operation: 'patchBeat', targetIds: ['b1'], options: { componentInstances: [{ id: 'i1', componentId: 'tag', x: 1, y: 1, scale: 9 }] } }])).toThrow();
  });
});
