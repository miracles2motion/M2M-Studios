import { describe, expect, it } from 'vitest';
import { collectPlaceholderSlots } from '../PlaceholdersPanel';
import { motionDocSchema } from '../../types/motionDoc';

describe('Phase 2: PlaceholdersPanel Slot Collection', () => {
  it('collects placeholder and filled media slots across beats and globalLayers', () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Slots',
      format: { aspectRatio: '16:9', fps: 30 },
      globalLayers: [
        {
          id: 'g-media',
          kind: 'media',
          mediaKind: 'image',
          mediaUrl: 'https://example.com/logo.png',
          placeholderLabel: 'Global Watermark',
          placement: 'aboveBeat',
        },
      ],
      beats: [
        {
          id: 'b1',
          durationSec: 2,
          layers: [
            { id: 't1', kind: 'text', text: 'Title' },
            { id: 'm1', kind: 'media', mediaKind: 'placeholder', placeholderLabel: 'Hero Clip', mediaShape: 'squircle' },
          ],
        },
      ],
    });
    const slots = collectPlaceholderSlots(doc);
    expect(slots).toHaveLength(2);
    expect(slots[0]).toMatchObject({ layerId: 'm1', beatLabel: 'Beat 1', label: 'Hero Clip', isFilled: false });
    expect(slots[1]).toMatchObject({ layerId: 'g-media', beatLabel: 'Global', label: 'Global Watermark', isFilled: true });
  });
});
