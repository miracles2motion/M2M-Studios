import { describe, expect, it } from 'vitest';
import { duplicatorPoses } from '../primitives';
import { motionDocSchema, stageLayerSchema } from '../../types/motionDoc';

describe('Phase 4: Kinetic Type, Declarative Widgets & Orbit/Masonry Layouts', () => {
  it('computes orbitRing and masonryGrid duplicator poses deterministically', () => {
    const orbitLayer = stageLayerSchema.parse({
      id: 'd1',
      kind: 'duplicator',
      duplicatorDistribution: 'orbitRing',
      duplicatorItems: Array.from({ length: 10 }, (_, i) => ({ label: `T${i}`, imageUrl: `https://example.com/${i}.png` })),
    });
    const orbitPoses = duplicatorPoses(orbitLayer, 0.5);
    expect(orbitPoses).toHaveLength(10);
    expect(orbitPoses.some((p) => p.depth === 1)).toBe(true);
    expect(orbitPoses.some((p) => p.depth === 0.7)).toBe(true);

    const masonryLayer = stageLayerSchema.parse({
      id: 'd2',
      kind: 'duplicator',
      duplicatorDistribution: 'masonryGrid',
      duplicatorColumns: 3,
      duplicatorItems: Array.from({ length: 6 }, (_, i) => ({ label: `Card ${i}` })),
    });
    const masonryPoses = duplicatorPoses(masonryLayer, 0);
    expect(masonryPoses).toHaveLength(6);
  });

  it('validates new widgetKind and kinetic entrance presets', () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Widgets',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [
        {
          id: 'b1',
          durationSec: 3,
          layers: [
            { id: 't1', kind: 'text', text: 'Same face. Every angle.', entrance: 'wordFocusDim' },
            { id: 't2', kind: 'text', text: 'Compete for $100,000', entrance: 'typewriterCursor' },
            { id: 'w1', kind: 'widget', widgetKind: 'PromptSearchBar', widgetPrimaryText: 'warmer light' },
            { id: 'w2', kind: 'widget', widgetKind: 'CodeCollabWindow', widgetSecondaryText: 'Chanchal, Davo' },
            { id: 'w3', kind: 'widget', widgetKind: 'BrowserFrame', widgetPrimaryText: 'opentable.com' },
          ],
        },
      ],
    });
    expect(doc.beats[0].layers).toHaveLength(5);
  });
});
