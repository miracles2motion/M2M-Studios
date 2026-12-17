import { describe, expect, it } from 'vitest';
import { applyMotionFloor } from '../ai/motionFloor';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { motionDocSchema, vectorModifierSchema, type MotionDoc } from '../types/motionDoc';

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
      expect(new Set(beat.layers.map((layer) => layer.inSec)).size).toBeGreaterThan(1);
      expect(beat.layers.every((layer) => layer.delaySec === 0)).toBe(true);
    }
    expect(new Set(floor.doc.beats.map((beat) => beat.transitionOut)).size).toBeGreaterThan(1);
    expect(floor.transitionsVaried).toBe(3);
  });

  it('re-deals entrances when two stamps dominate a large long-form build', () => {
    const stamped = motionDocSchema.parse({
      title: 'Stamped film',
      format: { aspectRatio: '1:1' },
      beats: Array.from({ length: 6 }, (_, i) => ({
        id: `s${i + 1}`,
        role: i === 0 ? 'hook' : i === 5 ? 'cta' : 'mechanism',
        durationSec: 4,
        displayName: `Beat ${i + 1}`,
        voiceoverLine: '',
        layers: [
          { id: `s${i + 1}-title`, kind: 'text', text: `Title ${i + 1}`, x: 50, y: 18, widthPct: 70, fontSizeMu: 5, entrance: 'dropBounce' },
          { id: `s${i + 1}-body`, kind: 'text', text: `Body ${i + 1}`, x: 50, y: 50, widthPct: 60, fontSizeMu: 2.5, entrance: 'focusPull', delaySec: 0.5 },
          { id: `s${i + 1}-art`, kind: 'vector', vectorPrimitive: 'roundedRectangle', x: 50, y: 72, widthPct: 30, scale: 1, entrance: 'dropBounce', vectorFill: { kind: 'solid', color: '#111111' } },
        ],
      })),
    });
    const floor = applyMotionFloor(stamped, draftCreativeBrief(stamped, 'launch promo'));
    expect(floor.entrancesVaried).toBe(6);
    expect(new Set(floor.doc.beats.flatMap((beat) => beat.layers.map((layer) => layer.entrance))).size).toBeGreaterThan(2);
    expect(floor.doc.beats[0].layers.find((layer) => layer.id.endsWith('-body'))?.delaySec).toBe(0.5);
  });

  it('preserves authored kinetic type and drift without adding a competing floor', () => {
    const doc = plainFilm();
    const beat = doc.beats[0];
    beat.layers = [
      { ...beat.layers[0], entrance: 'wordStagger', easing: 'springBouncy', textRangeAnimator: { preset: 'wordStagger', unit: 'word', origin: 'leading', shape: 'rampUp', startPct: 0, endPct: 1, offsetPct: 0, seed: 1 } },
      { ...beat.layers[1], motionTarget: { dxPct: 4, dyPct: 2, dScale: 0.1, dRotDeg: 8 } },
    ];
    const result = applyMotionFloor({ ...doc, tasteSkillId: 'kinetic-typography-manifesto' }, undefined);
    const layers = result.doc.beats[0].layers;
    expect(layers[0]).toMatchObject({ entrance: 'wordStagger', easing: 'springBouncy', textRangeAnimator: { preset: 'wordStagger' } });
    expect(layers[0].motionKeyframes).toEqual([]);
    expect(layers[1].motionTarget).toEqual(beat.layers[1].motionTarget);
    expect(layers[1].motionKeyframes).toEqual([]);
  });

  it('uses document easing without a brief and staggers in reading order across the measured VO window', () => {
    const signature = { entrance: 'editorialMaskSlide', easing: 'expoOut', transitionOut: 'baselineMaskWipe', staggerSec: 0.2 };
    const make = (extra: Record<string, unknown> = {}) => motionDocSchema.parse({ title: 'Signature', motionSignature: signature, format: { aspectRatio: '9:16' }, beats: [{ id: 'b1', role: 'hook', durationSec: 8, voiceoverDurationSec: 6, layers: [
      { id: 'bottom', kind: 'text', text: 'Bottom', x: 50, y: 75, widthPct: 50, z: 1 },
      { id: 'hero', kind: 'vector', name: 'Hero', vectorPrimitive: 'path', vectorPathData: 'M 0 50 L 100 50', vectorViewBox: '0 0 100 100', x: 50, y: 50, widthPct: 40, z: 2 },
      { id: 'top', kind: 'text', text: 'Top', x: 50, y: 20, widthPct: 60, z: 3 },
      { id: 'ground', kind: 'shape', layerRole: 'background', x: 50, y: 50, widthPct: 100 },
    ] }], ...extra });
    const doc = make();
    const floor = applyMotionFloor(doc, undefined);
    const layers = floor.doc.beats[0].layers;
    expect(layers.find((layer) => layer.id === 'top')?.inSec).toBe(0);
    expect(layers.find((layer) => layer.id === 'hero')?.inSec).toBe(0.2);
    expect(layers.find((layer) => layer.id === 'bottom')?.inSec).toBe(0.4);
    expect(layers.every((layer) => layer.easing === 'expoOut')).toBe(true);
    expect(layers.find((layer) => layer.id === 'hero')?.motionKeyframes.some((key) => key.channel === 'vectorTrimEnd' && key.easing === 'expoOut')).toBe(true);
    expect(doc.beats[0].layers.find((layer) => layer.id === 'hero')?.easing).toBe('auto');
    const skill = getSkillById('swiss-brutalist-grid')!;
    const baseline = make({ tasteSkillId: skill.id, motionSignature: skill.motionSignature });
    const spread = applyMotionFloor(baseline, undefined).doc.beats[0].layers;
    expect(spread.find((layer) => layer.id === 'bottom')?.inSec).toBeCloseTo(3.3, 3);
    expect(spread.find((layer) => layer.id === 'hero')?.inSec).toBeCloseTo(1.65, 3);
  });

  it('preserves explicit stagger and legacy starts while enriching a still beat without overwriting authored motion', () => {
    const doc = plainFilm();
    const beat = doc.beats[0];
    beat.layers = [
      { ...beat.layers[0], inSec: 0.15, easing: 'quintOut' },
      { ...beat.layers[1], delaySec: 0.8 },
    ];
    const signature = { entrance: 'editorialMaskSlide', easing: 'expoOut', transitionOut: 'baselineMaskWipe', staggerSec: 0.08 };
    const floor = applyMotionFloor({ ...doc, motionSignature: signature }, undefined);
    expect(floor.doc.beats[0].layers[0]).toMatchObject({ inSec: 0.15, easing: 'quintOut' });
    expect(floor.doc.beats[0].layers[1].delaySec).toBe(0.8);
    expect(floor.doc.beats[0].layers[1].motionKeyframes.length).toBeGreaterThan(0);
    expect(floor.doc.beats[0].layers[1].motionKeyframes.every((key) => key.easing === 'expoOut')).toBe(true);
    const explicit = { ...doc, motionSignature: signature, beats: [{ ...beat, layers: [{ ...beat.layers[1], easing: 'quintOut' as const }] }] };
    expect(applyMotionFloor(explicit, undefined).doc.beats[0].layers[0].motionKeyframes.every((key) => key.easing === 'quintOut')).toBe(true);
    const authored = { ...explicit, beats: [{ ...explicit.beats[0], layers: [{ ...explicit.beats[0].layers[0], vectorModifiers: [vectorModifierSchema.parse({ id: 'authored', kind: 'mirror', axis: 'x' })] }] }] };
    expect(applyMotionFloor(authored, undefined).doc.beats[0].layers[0].motionKeyframes).toEqual([]);
  });

  it('honors zero cadence and manual or sequential timing without assigning starts to locked or still layers', () => {
    const base = plainFilm();
    const signature = { entrance: 'editorialMaskSlide', easing: 'expoOut', transitionOut: 'baselineMaskWipe', staggerSec: 0 };
    const doc = { ...base, motionSignature: signature, beats: [{ ...base.beats[0], layers: [
      { ...base.beats[0].layers[0], id: 'top', y: 15 },
      { ...base.beats[0].layers[1], id: 'locked', y: 35, locked: true, inSec: undefined },
      { ...base.beats[0].layers[2], id: 'still', y: 55, entrance: 'none' as const, inSec: undefined },
      { ...base.beats[0].layers[3], id: 'bottom', y: 75, inSec: undefined },
    ] }] };
    expect(applyMotionFloor(doc, undefined).doc.beats[0].layers.map((layer) => layer.inSec)).toEqual([undefined, undefined, undefined, undefined]);
    const manual = { ...doc, motionSignature: { ...signature, staggerSec: 0.2 }, beats: [{ ...doc.beats[0], staggerMode: 'manual' as const }] };
    expect(applyMotionFloor(manual, undefined).doc.beats[0].layers.map((layer) => layer.inSec)).toEqual([undefined, undefined, undefined, undefined]);
    const cascade = { ...manual, beats: [{ ...manual.beats[0], staggerMode: 'staggerCascade' as const }] };
    expect(applyMotionFloor(cascade, undefined).doc.beats[0].layers.map((layer) => layer.inSec)).toEqual([0, undefined, undefined, 0.2]);
  });

  it('is deterministic and inert without a brief', () => {
    const doc = plainFilm();
    const brief = draftCreativeBrief(doc, 'api explainer');
    expect(applyMotionFloor(doc, brief).doc).toEqual(applyMotionFloor(doc, brief).doc);
    expect(applyMotionFloor(doc, undefined).doc).toBe(doc);
    expect(applyMotionFloor(doc, undefined).momentsApplied).toEqual([]);
  });
});
