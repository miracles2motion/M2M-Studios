import { describe, expect, it } from 'vitest';
import { buildDeviceSceneLayers, buildMascotLayers } from '../ai/compounds';
import { applyStudioEdits } from '../ai/studioEdits';
import { applyLaunchFloor } from '../ai/launchFloor';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { estimateWordTimings, splitNarrationWords } from '../ai/wordTiming';
import { evaluateParticles } from '../stage/particleEvaluator';
import { scoreLaunchTraits } from '../ai/launchTraits';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const launchDoc = (): MotionDoc => motionDocSchema.parse({
  title: 'Wisp', format: { aspectRatio: '16:9' },
  beats: [
    { id: 'b1', role: 'hook', durationSec: 4, displayName: 'Hook', voiceoverLine: 'Your week is full.', layers: [
      { id: 'b1-t', kind: 'text', text: 'Your week is full,', x: 32, y: 30, widthPct: 50, fontSizeMu: 4.2 },
    ] },
    { id: 'b2', role: 'mechanism', durationSec: 5, displayName: 'Approval', voiceoverLine: 'Never spends a cent without your yes.', layers: [
      { id: 'b2-t', kind: 'text', text: 'Never spends a cent without your yes.', x: 50, y: 14, widthPct: 80, fontSizeMu: 4.6 },
    ] },
    { id: 'b3', role: 'cta', durationSec: 4, displayName: 'Order placed', voiceoverLine: 'Order placed.', layers: [
      { id: 'b3-t', kind: 'text', text: 'Order placed.', x: 50, y: 20, widthPct: 60, fontSizeMu: 5.4 },
      { id: 'b3-logo', kind: 'text', text: 'Wisp', x: 50, y: 78, widthPct: 40, fontSizeMu: 6.4 },
    ] },
  ],
});

describe('Mascot rig (Phase 7)', () => {
  it('builds a valid grouped character with idle life; poses and props change the compound', () => {
    const idle = buildMascotLayers('b1', { name: 'Pom' });
    expect(idle.length).toBeGreaterThanOrEqual(10);
    expect(idle.every((layer) => layer.groupId === 'mascot')).toBe(true);
    const body = idle.find((layer) => layer.id.endsWith('body'))!;
    expect(body.motionModifiers?.some((mod) => mod.id.endsWith('breathe'))).toBe(true);
    const eyes = idle.find((layer) => layer.id.endsWith('eyes'))!;
    expect(eyes.motionKeyframes?.length).toBe(6);

    const captain = buildMascotLayers('b1', { pose: 'wave', prop: 'sailorHat', expression: 'wow' });
    expect(captain.some((layer) => layer.id.includes('hatTop'))).toBe(true);
    const armR = captain.find((layer) => layer.id.endsWith('armR'))!;
    expect(armR.rotationDeg).toBeLessThan(-100);
    expect(armR.motionModifiers?.some((mod) => mod.id.endsWith('waveArm'))).toBe(true);

    const celebrate = buildMascotLayers('b1', { pose: 'celebrate', prop: 'bouquet' });
    expect(celebrate.find((layer) => layer.id.endsWith('body'))!.motionModifiers?.some((mod) => mod.id.endsWith('hop'))).toBe(true);
    expect(celebrate.some((layer) => layer.id.includes('tulip'))).toBe(true);
  });

  it('setMascot stamps and re-stamps (replace, never duplicate); setDeviceScene builds live UI', () => {
    let doc = applyStudioEdits(launchDoc(), [{ operation: 'setMascot', targetIds: ['b1'], options: { mascot: { name: 'Pom', pose: 'idle' } } }]);
    const count = doc.beats[0].layers.length;
    doc = applyStudioEdits(doc, [{ operation: 'setMascot', targetIds: ['b1'], options: { mascot: { name: 'Pom', pose: 'celebrate', prop: 'giftBox' } } }]);
    expect(doc.beats[0].layers.length).toBe(count + 2); // gift box adds 2 over plain pose set
    expect(doc.beats[0].layers.filter((layer) => layer.groupId === 'mascot').length).toBe(count + 1); // 10 base members + 2 gift layers, group replaced not duplicated

    doc = applyStudioEdits(doc, [{ operation: 'setDeviceScene', targetIds: ['b2'], options: { device: { scene: 'approval', title: 'Allow Pom to order tulips for Gran?', body: 'Spring tulips, 12 stems', price: '$38.00' } } }]);
    const device = doc.beats[1].layers.filter((layer) => layer.groupId === 'device');
    expect(device.length).toBeGreaterThanOrEqual(12);
    expect(device.some((layer) => layer.text?.includes('Allow Pom'))).toBe(true);
    expect(device.some((layer) => layer.text === '$38.00')).toBe(true);
  });

  it('device scenes: waveform bars pulse, booking stands alone without a phone frame', () => {
    const wave = buildDeviceSceneLayers('b9', { scene: 'waveform', caption: 'Gran loves tulips.' });
    const bars = wave.find((layer) => layer.id.endsWith('waveBars'))!;
    expect(bars.vectorPathData?.split('M').length).toBeGreaterThanOrEqual(11);
    expect(bars.motionModifiers?.length).toBe(1);
    const booking = buildDeviceSceneLayers('b9', { scene: 'booking', title: 'Osteria Nina' });
    expect(booking.some((layer) => layer.id.endsWith('device-frame'))).toBe(false);
    expect(booking.some((layer) => layer.text === 'Osteria Nina')).toBe(true);
  });
});

describe('Word-timed type (Phase 7)', () => {
  it('estimates monotonic word timings inside the speaking window', () => {
    const timings = estimateWordTimings('Never spends a cent without your yes.', 3.4);
    expect(timings.length).toBe(splitNarrationWords('Never spends a cent without your yes.').length);
    expect(timings[0]).toBeGreaterThanOrEqual(0.1);
    for (let i = 1; i < timings.length; i++) expect(timings[i]).toBeGreaterThan(timings[i - 1]);
    expect(timings[timings.length - 1]).toBeLessThan(3.4);
  });

  it('floor stamps estimated sync on narration-carrying text and deals NO confetti, ever', () => {
    const doc = launchDoc();
    // Phase 8 casting rule: a mascot is dealt only on an explicit character
    // request (an "AI assistant agent" product alone no longer deals one).
    const brief = draftCreativeBrief(doc, 'launch film with a mascot character for an AI assistant');
    expect(brief.mascot?.name).toBeTruthy();
    expect(draftCreativeBrief(doc, 'launch film for an AI assistant agent').mascot).toBeUndefined();
    const floor = applyLaunchFloor(doc, brief);
    expect(floor.wordSyncedBeats).toBe(3);
    const synced = floor.doc.beats[1].layers.find((layer) => layer.id === 'b2-t')!;
    expect(synced.wordTimingSource).toBe('estimated');
    expect(synced.entrance).toBe('wordStagger');
    expect(synced.wordTimingsSec?.length).toBe(7);
    // Owner directive 2026-12-02: confetti appears only when the owner asks
    // for it. The floor must never deal a burst — not on the CTA, not once.
    expect(floor.doc.beats.every((beat) => beat.layers.every((layer) => !layer.particleBurst))).toBe(true);
    const again = applyLaunchFloor(floor.doc, brief);
    expect(again.wordSyncedBeats).toBe(0);
    expect(again.doc.beats.every((beat) => beat.layers.every((layer) => !layer.particleBurst))).toBe(true);
  });

  it('an owner-asked burst authored on a layer survives the floor untouched', () => {
    const doc = launchDoc();
    const ctaText = doc.beats[2].layers.find((layer) => layer.id === 'b3-t')!;
    ctaText.particleBurst = { kind: 'confetti', count: 40, startSec: 1, durationSec: 1.5, spreadPct: 24, seed: 42 };
    const brief = draftCreativeBrief(doc, 'launch film for an AI assistant agent');
    const floor = applyLaunchFloor(doc, brief);
    const kept = floor.doc.beats[2].layers.find((layer) => layer.id === 'b3-t')!;
    expect(kept.particleBurst).toEqual({ kind: 'confetti', count: 40, startSec: 1, durationSec: 1.5, spreadPct: 24, seed: 42 });
    expect(floor.doc.beats.flatMap((beat) => beat.layers).filter((layer) => layer.particleBurst).length).toBe(1);
  });

  it('briefs without a character story deal no mascot', () => {
    const doc = launchDoc();
    const brief = draftCreativeBrief(doc, 'Explain what an API is to a newbie');
    expect(brief.mascot).toBeUndefined();
  });
});

describe('Particles (Phase 7)', () => {
  it('are deterministic, bounded, palette-bound and silent outside the burst window', () => {
    const doc = launchDoc();
    const layer = { ...doc.beats[2].layers[0], particleBurst: { kind: 'confetti' as const, count: 40, startSec: 1, durationSec: 1.8, spreadPct: 30, seed: 42 } };
    expect(evaluateParticles(layer, 0.5, ['#111111'])).toEqual([]);
    const a = evaluateParticles(layer, 1.6, ['#6C4CF1', '#FFFFFF']);
    const b = evaluateParticles(layer, 1.6, ['#6C4CF1', '#FFFFFF']);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(5);
    expect(a.length).toBeLessThanOrEqual(40);
    expect(a.every((part) => part.opacity >= 0 && part.opacity <= 1 && ['#6C4CF1', '#FFFFFF'].includes(part.color))).toBe(true);
    expect(evaluateParticles(layer, 9, ['#111111'])).toEqual([]);
  });
});

describe('Launch trait benchmark (Phase 7)', () => {
  it('a Wisp-class build scores high; a plain film scores low', () => {
    let doc = launchDoc();
    const brief = draftCreativeBrief(doc, 'launch film for an AI assistant agent');
    doc = applyStudioEdits(doc, [
      { operation: 'setMascot', targetIds: ['b1'], options: { mascot: { name: 'Pom', pose: 'wave' } } },
      { operation: 'setMascot', targetIds: ['b2'], options: { mascot: { name: 'Pom', pose: 'hold', prop: 'bouquet' } } },
      { operation: 'setMascot', targetIds: ['b3'], options: { mascot: { name: 'Pom', pose: 'celebrate' } } },
      { operation: 'setDeviceScene', targetIds: ['b2'], options: { device: { scene: 'approval', title: 'Allow Pom to order tulips?', price: '$38.00' } } },
    ]);
    doc = applyLaunchFloor(doc, brief).doc;
    // The floor deals no confetti (owner directive); a celebration the owner
    // asked for is authored on the hero layer and still counts as a trait.
    expect(doc.beats.every((beat) => beat.layers.every((layer) => !layer.particleBurst))).toBe(true);
    const hero = doc.beats[2].layers.find((layer) => layer.groupId === 'mascot')!;
    hero.particleBurst = { kind: 'confetti', count: 72, startSec: 1.2, durationSec: 1.9, spreadPct: 30, seed: 7 };
    const traits = scoreLaunchTraits(doc);
    expect(traits.mascotBeats).toBe(3);
    expect(traits.deviceBeats).toBe(1);
    expect(traits.particleBeats).toBe(1);
    expect(traits.score).toBeGreaterThanOrEqual(70);

    const plain = scoreLaunchTraits(launchDoc());
    expect(plain.score).toBeLessThanOrEqual(25);
  });
});
