import { describe, expect, it } from 'vitest';
import { applyMotionFloor } from '../ai/motionFloor';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const plainFilm = (): MotionDoc => motionDocSchema.parse({
  title: "What's an API? A Newbie's Guide", format: { aspectRatio: '16:9' },
  beats: [0, 1, 2, 3].map((i) => ({
    id: `b${i + 1}`, role: ['hook', 'premise', 'mechanism', 'cta'][i], durationSec: 6, displayName: `Beat ${i + 1}`,
    voiceoverLine: `Narration for beat ${i + 1}.`,
    layers: [
      { id: `b${i + 1}-title`, kind: 'text', text: `Title ${i + 1}`, x: 50, y: 20, widthPct: 76, fontSizeMu: 5 },
      { id: `b${i + 1}-art`, kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 50, widthPct: 26, groupId: `g${i + 1}`, vectorFill: { kind: 'solid', color: '#FF6B4A' } },
      { id: `b${i + 1}-accent`, kind: 'vector', vectorPrimitive: 'star', x: 63, y: 38, widthPct: 12, groupId: `g${i + 1}`, vectorFill: { kind: 'solid', color: '#0E7C7B' } },
      { id: `b${i + 1}-label`, kind: 'text', text: 'LABEL', x: 50, y: 68, widthPct: 40, fontSizeMu: 2.2, groupId: `g${i + 1}` },
    ],
  })),
});

describe('Motion floor (Phase 5 x 6)', () => {
  it('deals a moment into every beat that had none, and the evaluator actually moves the art', () => {
    const doc = plainFilm();
    const brief = draftCreativeBrief(doc, 'Explain what an API is to a newbie');
    const floor = applyMotionFloor(doc, brief);
    expect(floor.momentsApplied.length).toBe(4);
    for (const beat of floor.doc.beats) {
      const art = beat.layers.find((layer) => layer.id.endsWith('-art'))!;
      expect((art.motionKeyframes?.length ?? 0) + (art.motionModifiers?.length ?? 0)).toBeGreaterThan(0);
      const early = evaluateMotionLayer(art, 0.3, beat.layers);
      const late = evaluateMotionLayer(art, 2.2, beat.layers);
      expect(JSON.stringify([early.x, early.y, early.scale, early.opacity])).not.toBe(JSON.stringify([late.x, late.y, late.scale, late.opacity]));
    }
  });

  it('never overwrites model-authored motion; beat without art is skipped honestly', () => {
    const doc = plainFilm();
    doc.beats[1].layers[1].motionModifiers = [{ id: 'mine', kind: 'pulse', channel: 'scale', amplitude: 0.2, frequencyHz: 0.5, phaseDeg: 0, seed: 1 }];
    const floor = applyMotionFloor(doc, draftCreativeBrief(doc, 'api explainer'));
    expect(floor.doc.beats[1].layers[1].motionModifiers?.[0].id).toBe('mine');
    expect(floor.momentsApplied.some((entry) => entry.startsWith('Beat 2'))).toBe(false);
    expect(floor.momentsApplied.length).toBe(3);
  });

  it('replaces uniform default entrances with dealt variety + stagger, and varies transitions', () => {
    const doc = plainFilm();
    expect(new Set(doc.beats[0].layers.map((layer) => layer.entrance)).size).toBe(1);
    const floor = applyMotionFloor(doc, draftCreativeBrief(doc, 'api explainer'));
    expect(floor.entrancesVaried).toBe(4);
    for (const beat of floor.doc.beats) {
      expect(new Set(beat.layers.map((layer) => layer.entrance)).size).toBeGreaterThan(1);
      expect(new Set(beat.layers.map((layer) => layer.delaySec)).size).toBeGreaterThan(1);
    }
    expect(new Set(floor.doc.beats.map((beat) => beat.transitionOut)).size).toBeGreaterThan(1);
    expect(floor.transitionsVaried).toBe(3);
  });

  it('is deterministic and inert without a brief', () => {
    const doc = plainFilm();
    const brief = draftCreativeBrief(doc, 'api explainer');
    expect(applyMotionFloor(doc, brief).doc).toEqual(applyMotionFloor(doc, brief).doc);
    expect(applyMotionFloor(doc, undefined).doc).toBe(doc);
    expect(applyMotionFloor(doc, undefined).momentsApplied).toEqual([]);
  });
});
