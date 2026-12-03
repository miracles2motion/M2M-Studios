import { describe, expect, it } from 'vitest';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { stageLayerSchema, motionDocSchema } from '../types/motionDoc';
import { resolveAudioLevelAt, hasAudioReactiveLayers } from '../audio/audioReactiveLevels';

const rawLayer = (extra: Record<string, unknown> = {}) => ({ id: 'r', kind: 'text', name: 'R', text: 'Pulse', x: 50, y: 50, widthPct: 30, ...extra });
const layer = (extra: Record<string, unknown> = {}) => stageLayerSchema.parse(rawLayer(extra));

describe('audio-reactive scale in motion evaluation', () => {
  it('leaves scale unchanged without audioReactive, or at zero loudness', () => {
    const base = evaluateMotionLayer(layer(), 1, [], new Set(), 1, 1);
    expect(base.scale).toBe(1);
    const reactive = layer({ audioReactive: { amount: 0.4 } });
    expect(evaluateMotionLayer(reactive, 1, [], new Set(), 1, 0).scale).toBe(1);
  });

  it('scales by 1 + amount × loudness, clamped to the schema range', () => {
    const reactive = layer({ audioReactive: { amount: 0.5 } });
    expect(evaluateMotionLayer(reactive, 1, [], new Set(), 1, 1).scale).toBeCloseTo(1.5, 6);
    expect(evaluateMotionLayer(reactive, 1, [], new Set(), 1, 0.5).scale).toBeCloseTo(1.25, 6);
  });

  it('rejects amounts above 0.5 at the schema', () => {
    expect(stageLayerSchema.safeParse(rawLayer({ audioReactive: { amount: 0.6 } })).success).toBe(false);
  });

  it('is detected only when a layer sets a positive amount', () => {
    const doc = (layers: unknown[]) => motionDocSchema.parse({
      id: 'd', title: 'D', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
      typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: {},
      beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 2, layers }],
    });
    const plain = doc([{ id: 't', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50, widthPct: 30 }]);
    const reactive = doc([{ id: 't', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50, widthPct: 30, audioReactive: { amount: 0.2 } }]);
    expect(hasAudioReactiveLayers(plain)).toBe(false);
    expect(hasAudioReactiveLayers(reactive)).toBe(true);
    // Films without audio-reactive layers never render the score: the resolver returns a silent level.
    expect(resolveAudioLevelAt(plain)(1)).toBe(0);
  });
});
