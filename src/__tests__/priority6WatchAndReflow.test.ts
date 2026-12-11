import { describe, expect, it } from 'vitest';
import { transformDocAspectRatio } from '../ops/aspectTransform';
import { decodeShareDoc, encodeShareDoc } from '../shell/WatchPlayerPage';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';

describe('Priority 6 — Smart Multi-Ratio Reflow & Shareable Watch Encoding', () => {
  it('reflows autoLayout row <-> column across 16:9 <-> 9:16 transitions', () => {
    const rowContainer = stageLayerSchema.parse({
      id: 'row-box',
      kind: 'shape',
      name: 'Row Card',
      x: 50,
      y: 50,
      widthPct: 70,
      autoLayout: { mode: 'row', gapPct: 2, paddingPct: 2, justify: 'center', align: 'center' },
    });
    const doc16 = motionDocSchema.parse({
      title: 'Reflow Test',
      format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30 },
      beats: [{ id: 'b1', layers: [rowContainer] }],
    });

    const vertical = transformDocAspectRatio(doc16, '9:16');
    expect(vertical.beats[0].layers[0].autoLayout?.mode).toBe('column');

    const backToWide = transformDocAspectRatio(vertical, '16:9');
    expect(backToWide.beats[0].layers[0].autoLayout?.mode).toBe('row');
  });

  it('round-trips a MotionDoc through encodeShareDoc / decodeShareDoc for /watch/:id', () => {
    const doc = motionDocSchema.parse({
      title: 'Shared Watch Film',
      beats: [{ id: 'b1', layers: [{ id: 't1', kind: 'text', name: 'Head', text: 'Hello Watch' }] }],
    });
    const token = encodeShareDoc(doc);
    const decoded = decodeShareDoc(token);
    expect(decoded).not.toBeNull();
    expect(decoded!.title).toBe('Shared Watch Film');
    expect(decoded!.beats[0].layers[0].text).toBe('Hello Watch');
  });
});
