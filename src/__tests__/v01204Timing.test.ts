import { describe, expect, it, vi } from 'vitest';
import { compileNativeBeat } from '../ai/nativeBeat';
import { enforceSkillPlanContract, planFromStoryboardCode } from '../ai/implementationPlan';
import { ensureSoundPlan, inferStoryboardSoundPlan } from '../ai/soundPlan';
import { computeEffectivePlaybackDurationSec } from '../audio/eventsBus';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import { completeRemainingVoiceover, mergeAutoVoiceoverClips, plannedTimingBeatIds, remainingVoiceoverBeatIds, voiceoverClipSignature } from '../audio/voiceoverState';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { implementationPlanSchema, motionDocSchema, type MotionDoc } from '../types/motionDoc';

const film = (extra: Record<string, unknown> = {}) => motionDocSchema.parse({ title: 'Timing QA', format: { aspectRatio: '9:16', fps: 30 }, audio: { voiceoverEnabled: true, voiceAutoSyncEnabled: true, soundPack: 'silent', musicBed: 'none', sfxEnabled: false, musicEnabled: false, selectionSource: 'unset' }, beats: [
  { id: 'first', role: 'hook', durationSec: 7.5, voiceoverLine: 'The first short narration line.', layers: [] },
  { id: 'second', role: 'mechanism', durationSec: 8, voiceoverLine: 'The second short narration line.', layers: [] },
], ...extra });
const plan = () => implementationPlanSchema.parse({ id: 'timing-plan', title: 'Timing QA', status: 'building', beats: [
  { n: 1, beatId: 'first', title: 'First', durationSec: 7.5, status: 'done', voiceoverLine: 'The first short narration line.' },
  { n: 2, beatId: 'second', title: 'Second', durationSec: 8, status: 'building', voiceoverLine: 'The second short narration line.' },
], createdAt: 1, updatedAt: 1 });
const withClip = (doc: MotionDoc, id: string, duration: number) => ({ ...doc, beats: doc.beats.map((beat) => beat.id === id ? { ...beat, voiceoverAudioDataUrl: `data:audio/wav;base64,${id}`, voiceoverClipSig: voiceoverClipSignature(doc, beat), voiceoverDurationSec: duration } : beat) });

describe('v0.12.04 approved timing, Build completion and owner silence', () => {
  it('keeps explicit plan durations over narration pacing and protects committed native beat timing', () => {
    const code = [
      's1 = BeatRow(1, "hook", 7.5, "First", "A short line.", "Move", "")',
      's2 = BeatRow(2, "mechanism", 8, "Second", "A short line.", "Move", "")',
      'root = StoryboardBlueprint("Timing", "9:16", "2dMinimal", 15.5, [s1, s2])',
    ].join('\n');
    const drafted = planFromStoryboardCode(code, { sourcePrompt: 'Timing', source: 'agent' });
    expect(drafted.beats.map((beat) => beat.durationSec)).toEqual([7.5, 8]);
    const skill = getSkillById('swiss-brutalist-grid')!;
    expect(enforceSkillPlanContract(drafted.beats, skill).map((beat) => beat.durationSec)).toEqual([7.5, 8]);
    const doc = film();
    const compiled = compileNativeBeat(JSON.stringify({ beat: { id: 'second', durationSec: 13.5, layers: [{ id: 'new', kind: 'text', text: 'New' }] } }), { baseDoc: doc, targetId: 'second', beatIndex: 1, planBeat: plan().beats[1] })!;
    expect(compiled.ok).toBe(true);
    expect(compiled.doc!.beats[1].durationSec).toBe(8);
    expect(compiled.doc!.beats[0].durationSec).toBe(7.5);
    expect(compiled.telemetry.autoHealed.join(' ')).toContain('approved plan duration');
    const revised = compileNativeBeat(JSON.stringify({ beat: { id: 'second', durationSec: 3, layers: [{ id: 'new', kind: 'text', text: 'Revised' }] } }), { baseDoc: compiled.doc!, targetId: 'second', beatIndex: 1, planBeat: plan().beats[1], revision: true })!;
    expect(revised.ok).toBe(true);
    expect(revised.doc!.beats[1].durationSec).toBe(8);
    expect(revised.telemetry.autoHealed.join(' ')).toContain('committed 8s beat duration');
  });

  it('resolves fixed beat IDs rather than ordinal positions and skips overflow without changing baseline', () => {
    const doc = film();
    const reordered = { ...doc, beats: [...doc.beats].reverse() };
    expect([...plannedTimingBeatIds(plan(), reordered)]).toEqual(['first', 'second']);
    expect([...plannedTimingBeatIds({ ...plan(), beats: plan().beats.map((beat) => ({ ...beat, beatId: undefined })) }, reordered)]).toEqual(['second', 'first']);
    const generated = withClip(withClip(doc, 'first', 3), 'second', 9);
    const merged = mergeAutoVoiceoverClips(doc, generated, plannedTimingBeatIds(plan(), doc));
    expect(merged.appliedCount).toBe(1);
    expect(merged.overflowedIndices).toEqual([2]);
    expect(merged.doc.beats[0].voiceoverDurationSec).toBe(3);
    expect(merged.doc.beats[1].voiceoverAudioDataUrl).toBeUndefined();
    expect(merged.doc.beats.map((beat) => beat.durationSec)).toEqual([7.5, 8]);
    expect(merged.doc.beats.every((beat) => beat.visualDurationSec === undefined)).toBe(true);
  });

  it('does not extend fixed playback or mix duration and clips decoded overflow at a fixed beat boundary', () => {
    const doc = withClip(film(), 'second', 9);
    expect(computeEffectivePlaybackDurationSec(doc)).toBeGreaterThan(15.5);
    expect(computeEffectivePlaybackDurationSec(doc, plannedTimingBeatIds(plan(), doc))).toBe(15.5);
    const fixed = renderMasterMixBuffer(doc, { sampleRate: 8000, preserveBeatIds: new Set(['first', 'second']), decodedVoiceovers: { second: new Float32Array(9 * 8000).fill(0.5) } });
    expect(fixed.durationSec).toBe(15.5);
    expect(fixed.left.length).toBe(15.5 * 8000);
    expect(fixed.left[15.5 * 8000 - 1]).toBe(0);
    const auto = renderMasterMixBuffer(doc, { sampleRate: 8000, decodedVoiceovers: { second: new Float32Array(9 * 8000).fill(0.5) } });
    expect(auto.durationSec).toBeGreaterThan(15.5);
  });

  it('Build completion reports partial synthesis and retries only remaining IDs against the latest doc', async () => {
    const doc = film();
    const request = vi.fn(async (_ids: readonly string[]) => withClip(doc, 'first', 3));
    const first = await completeRemainingVoiceover({ doc, fixedBeatIds: plannedTimingBeatIds(plan(), doc), request });
    expect(first?.appliedCount).toBe(1);
    expect(first?.remainingBeatIds).toEqual(['second']);
    expect(request).toHaveBeenCalledWith(['first', 'second'], new Set(['first', 'second']));
    const retry = vi.fn(async (_ids: readonly string[]) => withClip(first!.doc, 'second', 4));
    const done = await completeRemainingVoiceover({ doc: first!.doc, fixedBeatIds: plannedTimingBeatIds(plan(), first!.doc), request: retry });
    expect(done?.remainingBeatIds).toEqual([]);
    expect(retry).toHaveBeenCalledWith(['second'], new Set(['first', 'second']));
    const latest = { ...doc, beats: doc.beats.map((beat) => beat.id === 'second' ? { ...beat, voiceoverLine: 'Owner changed this script.' } : beat) };
    const stale = await completeRemainingVoiceover({ doc, request: async () => withClip(doc, 'second', 4), latest: () => latest });
    expect(stale?.appliedCount).toBe(0);
    expect(stale?.remainingBeatIds).toEqual(['first', 'second']);
    const noOutput = await completeRemainingVoiceover({ doc, request: async () => doc });
    expect(noOutput?.remainingBeatIds).toEqual(['first', 'second']);
    await expect(completeRemainingVoiceover({ doc, request: async () => { throw new Error('offline'); } })).rejects.toThrow('offline');
  });

  it('respects owner silence and reports cancellation when voice is disabled during Build completion', async () => {
    const doc = film();
    const owner = { ...doc, audio: { ...doc.audio, selectionSource: 'user' as const, soundPack: 'silent' as const, musicBed: 'none' as const, musicEnabled: false, sfxEnabled: false, voiceoverEnabled: false } };
    const candidate = { ...owner, audio: { ...owner.audio, selectionSource: 'agent' as const, voiceoverEnabled: true, musicEnabled: true, sfxEnabled: true } };
    const sound = 'Calm narration; warm minimal piano; soft electronic pulse; a click at each request and return; silence under the final recap.';
    expect(inferStoryboardSoundPlan(owner.audio, sound)).toEqual(owner.audio);
    expect(ensureSoundPlan(candidate, owner, sound).doc.audio).toEqual(owner.audio);
    expect(remainingVoiceoverBeatIds(owner)).toEqual([]);
    const request = vi.fn(async () => doc);
    expect((await completeRemainingVoiceover({ doc: owner, request }))?.remainingBeatIds).toEqual([]);
    expect(request).not.toHaveBeenCalled();
    expect(await completeRemainingVoiceover({ doc, request: async () => withClip(doc, 'first', 3), latest: () => owner })).toBeUndefined();
  });
});
