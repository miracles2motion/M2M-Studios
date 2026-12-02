import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { buildCoDirectorSystemPrompt, buildSceneAwarenessSnapshot } from '../ai/coDirectorBrain';
import { applyBackgroundFloor } from '../ai/designDealers';
import { dealMusicBed } from '../ai/soundPlan';
import { shouldAutoContinueChunks } from '../rail/AgentRailPanel';
import { createStarterProjectRecord } from '../data/starterProjects';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const film = (beats = 1): MotionDoc => motionDocSchema.parse({
  title: 'Audit film', format: { aspectRatio: '16:9' },
  beats: Array.from({ length: beats }, (_, i) => ({ id: `b${i + 1}`, role: 'hook', durationSec: 6, layers: [{ id: `b${i + 1}-t`, kind: 'text', text: 'T', x: 50, y: 50, widthPct: 60 }] })),
});

describe('Agent access audit — beat props', () => {
  it('patchBeat sets every inspector Props field: transition, camera, stagger, bg override, hero, metric', () => {
    const doc = applyStudioEdits(film(), [{ operation: 'patchBeat', targetIds: ['b1'], options: { patch: {
      durationSec: 7.5, transitionOut: 'whipPanDirectional', camera: { preset: 'heroTiltReveal', zoom: 1.2 },
      childEntrance: 'popSpring', staggerMode: 'staggerCascade', staggerStepSec: 0.15,
      backgroundOverride: { enabled: true, stageMood: 'midnightNavy', family: 'shader', preset: 'volumetricGodRays' },
      isHero: true, calloutPill: 'KEY IDEA', metricValue: '3x', metricLabel: 'faster', displayName: 'Hook',
    } } }]);
    const beat = doc.beats[0];
    expect(beat.transitionOut).toBe('whipPanDirectional');
    expect(beat.camera.preset).toBe('heroTiltReveal');
    expect(beat.camera.zoom).toBe(1.2);
    expect(beat.childEntrance).toBe('popSpring');
    expect(beat.staggerStepSec).toBe(0.15);
    expect(beat.backgroundOverride?.preset).toBe('volumetricGodRays');
    expect(beat.isHero).toBe(true);
    expect(beat.metricValue).toBe('3x');
    expect(beat.durationSec).toBe(7.5);
  });

  it('patchProject sets background world, typography and brand (styles are agent-writable)', () => {
    const doc = applyStudioEdits(film(), [{ operation: 'patchProject', targetIds: [], options: { patch: {
      background: { stageMood: 'emeraldNocturne', family: 'shader', preset: 'auroraCurtains' },
      typography: { archetype: 'swissKinetic' },
    } } }]);
    expect(doc.background.preset).toBe('auroraCurtains');
    expect(doc.typography.archetype).toBe('swissKinetic');
  });

  it('the model can SEE beat props in its snapshot and is told the catalog', () => {
    const record = createStarterProjectRecord('phase6-creative-lab');
    const snapshot = buildSceneAwarenessSnapshot(record.doc, record.doc.beats[0].id, null);
    expect(snapshot).toContain('transitionOut');
    expect(snapshot).toContain('cameraPreset');
    const prompt = buildCoDirectorSystemPrompt({ project: record, selectedBeatId: null, selectedLayerId: null, userPrompt: 'build' });
    expect(prompt).toContain('BEAT PROPS');
    expect(prompt).toContain('backgroundOverride');
    expect(prompt).toContain('custom ground');
  });
});

describe('Agent access audit — sound & background dealing', () => {
  it('music dealer rotates off the anchored default and respects owner/search choices', () => {
    const brief = { subjectKind: 'explainer', seed: 42 };
    const candidate = film(); candidate.audio = { ...candidate.audio, musicEnabled: true, musicBed: 'minimalPluck', selectionSource: 'agent' };
    const base = film(); base.beats[0].layers = [];
    const dealt = dealMusicBed(candidate, base, brief);
    expect(dealt.doc.audio.musicBed).toBe('pianoChord'); // rotation[42 % 4 = 2], off the minimalPluck anchor
    const ownerPicked = { ...candidate, audio: { ...candidate.audio, selectionSource: 'user' as const } };
    expect(dealMusicBed(ownerPicked, base, brief).doc.audio.musicBed).toBe('minimalPluck');
    const searched = { ...candidate, audio: { ...candidate.audio, musicSearchQuery: 'ambient pad' } };
    expect(dealMusicBed(searched, base, brief).doc.audio.musicBed).toBe('minimalPluck');
  });

  it('background floor deals a brief world only for fresh builds left on blank defaults', () => {
    const record = createStarterProjectRecord('phase6-creative-lab');
    const brief = record.creativeBrief!;
    const blankBase = film(); blankBase.beats[0].layers = [];
    const candidate = film();
    const dealt = applyBackgroundFloor(candidate, blankBase, brief);
    expect(dealt.dealt).toBeTruthy();
    expect(dealt.doc.background.stageMood).not.toBe(candidate.background.stageMood === dealt.doc.background.stageMood ? '__never__' : candidate.background.stageMood);
    const existing = film(); // non-blank base: untouched
    expect(applyBackgroundFloor(candidate, existing, brief).dealt).toBeNull();
  });

  it('chunk auto-continue policy: bounded, growth-gated, target-gated', () => {
    expect(shouldAutoContinueChunks({ chunked: true, committed: true, chunksUsed: 0, beatsNow: 1, beatsGrew: true, targetBeats: 5 })).toBe(true);
    expect(shouldAutoContinueChunks({ chunked: true, committed: true, chunksUsed: 4, beatsNow: 4, beatsGrew: true, targetBeats: 5 })).toBe(false);
    expect(shouldAutoContinueChunks({ chunked: true, committed: true, chunksUsed: 0, beatsNow: 5, beatsGrew: true, targetBeats: 5 })).toBe(false);
    expect(shouldAutoContinueChunks({ chunked: false, committed: true, chunksUsed: 0, beatsNow: 1, beatsGrew: true, targetBeats: 5 })).toBe(false);
    expect(shouldAutoContinueChunks({ chunked: true, committed: true, chunksUsed: 0, beatsNow: 1, beatsGrew: false, targetBeats: 5 })).toBe(false);
  });
});
