import { describe, expect, it } from 'vitest';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { applyMotionFloor } from '../ai/motionFloor';
import { resolveHighlightMarker } from '../stage/stageContrast';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Owner regression: titles on light stages kept rendering with a dark smear
 * under the text. Cause: the `highlightSweep` entrance backdrop blended 48%
 * toward the ink colour at ~85% opacity ("deep ink blend"), and the motion
 * floor dealt that entrance to ~1 in 4 text layers unasked.
 *
 * The band behind text must now ALWAYS be the pure accent hue as a
 * translucent tint (stage CSS + export canvas share resolveHighlightMarker),
 * and the floor must never deal highlightSweep on its own initiative.
 */
describe('highlight marker band colour rule', () => {
  it('light stage: pure accent tint, never an ink blend', () => {
    const fill = resolveHighlightMarker({ isDarkStage: false, fgAccent: '#0E7C6B' });
    expect(fill.canvasFill).toBe('#0e7c6b57'); // accent at ~34% opacity
    expect(fill.cssColor).toBe('color-mix(in srgb, #0e7c6b 34%, transparent)');
    expect(fill.cssColor).not.toContain('#141821'); // no fgPrimary ink mixed in
  });

  it('dark stage: same accent hue, stronger presence, still a tint', () => {
    const fill = resolveHighlightMarker({ isDarkStage: true, fgAccent: '#2DD4BF' });
    expect(fill.canvasFill).toBe('#2dd4bf99'); // accent at ~60% opacity
    expect(fill.cssColor).toBe('color-mix(in srgb, #2dd4bf 60%, transparent)');
  });

  it('never returns an opaque fill on either polarity', () => {
    for (const isDarkStage of [false, true]) {
      const fill = resolveHighlightMarker({ isDarkStage, fgAccent: '#FF6B4A' });
      expect(fill.canvasFill).toMatch(/#[0-9a-f]{6}[0-9a-f]{2}$/);
      expect(fill.canvasFill.endsWith('ff')).toBe(false);
    }
  });
});

const uniformFilm = (): MotionDoc =>
  motionDocSchema.parse({
    title: 'Floor regression film',
    format: { aspectRatio: '16:9' },
    beats: [0, 1, 2, 3].map((i) => ({
      id: `b${i + 1}`,
      role: ['hook', 'premise', 'mechanism', 'cta'][i],
      durationSec: 6,
      displayName: `Beat ${i + 1}`,
      voiceoverLine: `Narration for beat ${i + 1}.`,
      layers: [
        { id: `b${i + 1}-title`, kind: 'text', text: `Title ${i + 1}`, x: 50, y: 20, widthPct: 76, fontSizeMu: 5 },
        { id: `b${i + 1}-art`, kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 50, widthPct: 26, groupId: `g${i + 1}`, vectorFill: { kind: 'solid', color: '#FF6B4A' } },
        { id: `b${i + 1}-label`, kind: 'text', text: 'LABEL', x: 50, y: 68, widthPct: 40, fontSizeMu: 2.2, groupId: `g${i + 1}` },
      ],
    })),
  });

describe('motion floor never deals highlightSweep', () => {
  it('across many briefs/seeds, no dealt layer receives the marker entrance', () => {
    for (const prompt of [
      'Explain what an API is to a newbie',
      'A cozy dining room makeover reveal',
      'Quarterly revenue results for investors',
      'How photosynthesis works for kids',
      'Launch teaser for a coffee subscription',
    ]) {
      const doc = uniformFilm();
      const floor = applyMotionFloor(doc, draftCreativeBrief(doc, prompt));
      expect(floor.entrancesVaried).toBeGreaterThan(0);
      for (const beat of floor.doc.beats) {
        for (const layer of beat.layers) {
          expect(layer.entrance).not.toBe('highlightSweep');
        }
      }
    }
  });

  it('highlightSweep remains a valid, owner-selectable entrance', () => {
    const doc = uniformFilm();
    doc.beats[0].layers[0].entrance = 'highlightSweep';
    expect(motionDocSchema.parse(doc).beats[0].layers[0].entrance).toBe('highlightSweep');
  });
});
