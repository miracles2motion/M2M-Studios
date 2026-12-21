import { describe, expect, it, vi } from 'vitest';
import { compileNativeBeat } from '../ai/nativeBeat';
import { enforceSkillPlanContract } from '../ai/implementationPlan';
import { planFromStoryboardCode } from '../ai/planParser';

import { ensureSoundPlan, inferStoryboardSoundPlan } from '../ai/soundPlan';
import { computeEffectivePlaybackDurationSec, computeVoiceoverAutoSyncDoc } from '../audio/eventsBus';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import { selectMediaRecorderMime } from '../export/videoExportEngine';
import { requestAllBeatsTtsVoiceover } from '../audio/liveStudioAudioPlayer';
import { assertDocumentLocks } from '../ai/changeReceipt';
import { completeRemainingVoiceover, mergeAutoVoiceoverClips, plannedTimingBeatIds, remainingVoiceoverBeatIds, scaleBeatTiming, syncMeasuredVoiceoverTiming, synthesizedBeatDuration, voiceoverClipSignature } from '../audio/voiceoverState';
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

describe('v0.12.04 measured voice timing, explicit locks, Build completion and owner silence', () => {
  it('honors explicitly requested WebM even when MP4 recording is supported', () => {
    const supports = (mime: string) => mime === 'video/mp4' || mime === 'video/webm;codecs=vp8,opus';
    expect(selectMediaRecorderMime('webm', supports)).toBe('video/webm;codecs=vp8,opus');
    expect(selectMediaRecorderMime('mp4', supports)).toBe('video/mp4');
    expect(selectMediaRecorderMime('webm', (mime) => mime === 'video/mp4')).toBeUndefined();
    expect(selectMediaRecorderMime('mp4', (mime) => mime === 'video/webm')).toBe('video/webm');
  });

  it('uses plan timing as a baseline, not a cap, while Judge revisions preserve committed timing', () => {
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
    expect(compiled.doc!.beats[1].durationSec).toBe(13.5);
    expect(compiled.doc!.beats[0].durationSec).toBe(7.5);
    expect(compiled.telemetry.autoHealed.join(' ')).not.toContain('approved plan duration');
    const revised = compileNativeBeat(JSON.stringify({ beat: { id: 'second', durationSec: 3, layers: [{ id: 'new', kind: 'text', text: 'Revised' }] } }), { baseDoc: compiled.doc!, targetId: 'second', beatIndex: 1, planBeat: plan().beats[1], revision: true })!;
    expect(revised.ok).toBe(true);
    expect(revised.doc!.beats[1].durationSec).toBe(13.5);
    expect(revised.telemetry.autoHealed.join(' ')).toContain('committed 13.5s beat duration');
    const measured = withClip(compiled.doc!, 'second', 9);
    const omitted = compileNativeBeat(JSON.stringify({ beat: { id: 'second', layers: [{ id: 'new', kind: 'text', text: 'Omitted' }] } }), { baseDoc: measured, targetId: 'second', beatIndex: 1, revision: true })!;
    expect(omitted.doc!.beats[1].durationSec).toBe(13.5);
    const invalid = compileNativeBeat(JSON.stringify({ beat: { id: 'second', durationSec: 'invalid' } }), { baseDoc: measured, targetId: 'second', beatIndex: 1, revision: true })!;
    expect(invalid.doc!.beats[1].durationSec).toBe(13.5);
    const fixed = { ...doc, audio: { ...doc.audio, voiceAutoSyncEnabled: false } };
    const manual = compileNativeBeat(JSON.stringify({ beat: { id: 'second', durationSec: 13.5, layers: [{ id: 'new', kind: 'text', text: 'New' }] } }), { baseDoc: fixed, targetId: 'second', beatIndex: 1, planBeat: plan().beats[1] })!;
    expect(manual.doc!.beats[1].durationSec).toBe(8);
    expect(manual.telemetry.autoHealed.join(' ')).toContain('explicitly fixed beat duration');
    const empty = { ...fixed, beats: fixed.beats.map((beat) => beat.id === 'second' ? { ...beat, durationSec: 4, voiceoverLine: '', layers: [] } : beat) };
    const planned = compileNativeBeat(JSON.stringify({ beat: { id: 'second', durationSec: 13.5 } }), { baseDoc: empty, targetId: 'second', beatIndex: 1, planBeat: plan().beats[1] })!;
    expect(planned.doc!.beats[1].durationSec).toBe(8);
    expect(planned.telemetry.autoHealed.join(' ')).toContain('explicitly fixed plan duration');
  });

  it('does not treat plan membership as fixed; tightens short clips and expands overflow clips', () => {
    const doc = film();
    const reordered = { ...doc, beats: [...doc.beats].reverse() };
    expect([...plannedTimingBeatIds(plan(), reordered)]).toEqual([]);
    expect([...plannedTimingBeatIds({ ...plan(), beats: plan().beats.map((beat) => ({ ...beat, beatId: undefined })) }, reordered)]).toEqual([]);
    const generated = withClip(withClip(doc, 'first', 3), 'second', 9);
    const merged = mergeAutoVoiceoverClips(doc, generated, plannedTimingBeatIds(plan(), doc));
    expect(merged.appliedCount).toBe(2);
    expect(merged.overflowedIndices).toEqual([]);
    expect(merged.doc.beats.map((beat) => beat.voiceoverDurationSec)).toEqual([3, 9]);
    expect(merged.doc.beats.map((beat) => beat.durationSec)).toEqual([3.6, 9.6]);
    expect(merged.doc.beats.every((beat) => beat.visualDurationSec === undefined || beat.visualDurationSec === 8)).toBe(true);
    expect(computeEffectivePlaybackDurationSec(doc, plannedTimingBeatIds(plan(), doc))).toBe(15.5);
    expect(computeEffectivePlaybackDurationSec(generated, plannedTimingBeatIds(plan(), generated))).toBe(13.2);
    expect(synthesizedBeatDuration(3.01)).toBe(3.6);
  });

  it('protects manual timing, document constraints and explicit beat locks, including visual locks', () => {
    const doc = film();
    const generated = withClip(withClip(doc, 'first', 3), 'second', 9);
    const manual = { ...doc, audio: { ...doc.audio, voiceAutoSyncEnabled: false } };
    const constrained = { ...doc, constraints: { durationSec: 15.5, toleranceSec: 0.5 } };
    for (const fixedDoc of [manual, constrained]) {
      const merged = mergeAutoVoiceoverClips(fixedDoc, generated);
      expect(merged.appliedCount).toBe(1);
      expect(merged.overflowedIndices).toEqual([2]);
      expect(merged.doc.beats.map((beat) => beat.durationSec)).toEqual([7.5, 8]);
      expect(computeVoiceoverAutoSyncDoc(withClip(fixedDoc, 'second', 9)).beats[1].durationSec).toBe(8);
      expect([...plannedTimingBeatIds(plan(), fixedDoc)]).toEqual(['first', 'second']);
    }
    for (const lock of [{ locked: true }, { visualDurationLocked: true }]) {
      const locked = { ...doc, beats: doc.beats.map((beat) => beat.id === 'second' ? { ...beat, ...lock } : beat) };
      const merged = mergeAutoVoiceoverClips(locked, generated);
      expect(merged.appliedCount).toBe(1);
      expect(merged.overflowedIndices).toEqual([2]);
      expect(merged.doc.beats[1].durationSec).toBe(8);
      expect([...plannedTimingBeatIds(plan(), locked)]).toEqual(['second']);
      expect(scaleBeatTiming(locked.beats[1], 3.6)).toBe(locked.beats[1]);
      if ('visualDurationLocked' in lock) expect(() => assertDocumentLocks(locked, { ...locked, beats: locked.beats.map((beat) => beat.id === 'second' ? { ...beat, durationSec: 3.6 } : beat) })).toThrow(/Timing.*locked/);
      const fitting = mergeAutoVoiceoverClips(locked, withClip(doc, 'second', 3));
      expect(fitting.appliedCount).toBe(1);
      expect(fitting.doc.beats[1].durationSec).toBe(8);
    }
  });

  it('syncs measured clips independently and keeps fixed mix/playback boundaries', () => {
    const doc = withClip(film(), 'second', 9);
    expect(computeEffectivePlaybackDurationSec(doc)).toBe(17.1);
    expect(computeEffectivePlaybackDurationSec(doc, new Set(['second']))).toBe(15.5);
    expect(syncMeasuredVoiceoverTiming(doc).beats[1].durationSec).toBe(9.6);
    expect(computeVoiceoverAutoSyncDoc(doc).beats[1].durationSec).toBe(9.6);
    const fixed = renderMasterMixBuffer(doc, { sampleRate: 8000, preserveBeatIds: new Set(['first', 'second']), decodedVoiceovers: { second: new Float32Array(9 * 8000).fill(0.5) } });
    expect(fixed.durationSec).toBe(15.5);
    expect(fixed.left.length).toBe(15.5 * 8000);
    expect(fixed.left[15.5 * 8000 - 1]).toBe(0);
    const auto = renderMasterMixBuffer(doc, { sampleRate: 8000, decodedVoiceovers: { second: new Float32Array(9 * 8000).fill(0.5) } });
    expect(auto.durationSec).toBe(17.1);
    expect(auto.left.length).toBe(17.1 * 8000);
  });

  it('Build completion reports partial synthesis and retries only remaining IDs against the latest doc', async () => {
    const doc = film();
    const request = vi.fn(async (_ids: readonly string[]) => withClip(doc, 'first', 3));
    const first = await completeRemainingVoiceover({ doc, fixedBeatIds: plannedTimingBeatIds(plan(), doc), request });
    expect(first?.appliedCount).toBe(1);
    expect(first?.remainingBeatIds).toEqual(['second']);
    expect(request).toHaveBeenCalledWith(['first', 'second'], new Set());
    const retry = vi.fn(async (_ids: readonly string[]) => withClip(first!.doc, 'second', 4));
    const done = await completeRemainingVoiceover({ doc: first!.doc, fixedBeatIds: plannedTimingBeatIds(plan(), first!.doc), request: retry });
    expect(done?.remainingBeatIds).toEqual([]);
    expect(retry).toHaveBeenCalledWith(['second'], new Set());
    expect(done?.doc.beats.map((beat) => beat.durationSec)).toEqual([3.6, 4.6]);
    const latest = { ...doc, beats: doc.beats.map((beat) => beat.id === 'second' ? { ...beat, voiceoverLine: 'Owner changed this script.' } : beat) };
    const stale = await completeRemainingVoiceover({ doc, request: async () => withClip(doc, 'second', 4), latest: () => latest });
    expect(stale?.appliedCount).toBe(0);
    expect(stale?.remainingBeatIds).toEqual(['first', 'second']);
    const noOutput = await completeRemainingVoiceover({ doc, request: async () => doc });
    expect(noOutput?.remainingBeatIds).toEqual(['first', 'second']);
    await expect(completeRemainingVoiceover({ doc, request: async () => { throw new Error('offline'); } })).rejects.toThrow('offline');
  });

  it('forwards explicit IDs to provider timing and Build, while only merging clips still valid against latest', async () => {
    const doc = film();
    const generated = withClip(withClip(doc, 'first', 3), 'second', 9);
    const fixed = new Set(['second']);
    const byok = { providerId: 'openai', apiKey: '', model: 'gpt-4o', baseUrl: '', rememberKeyLocally: false } satisfies Parameters<typeof requestAllBeatsTtsVoiceover>[0]['byok'];
    const provider = await requestAllBeatsTtsVoiceover({ doc: generated, byok, fixedBeatIds: fixed, allowBrowserFallback: false });
    expect(provider.reusedCount).toBe(2);
    expect(provider.doc.beats.map((beat) => beat.durationSec)).toEqual([3.6, 8]);
    const request = vi.fn(async (_ids: readonly string[], ids: ReadonlySet<string>) => { expect(ids).toEqual(fixed); return generated; });
    const result = await completeRemainingVoiceover({ doc, fixedBeatIds: fixed, request });
    expect(result?.appliedCount).toBe(1);
    expect(result?.overflowedIndices).toEqual([2]);
    expect(result?.remainingBeatIds).toEqual(['second']);
    expect(result?.doc.beats[1].durationSec).toBe(8);
    const owner = { ...doc, beats: doc.beats.map((beat) => beat.id === 'second' ? { ...beat, voiceoverAudioDataUrl: 'data:audio/wav;base64,owner' } : beat) };
    expect(mergeAutoVoiceoverClips(owner, generated).doc.beats[1].voiceoverAudioDataUrl).toBe('data:audio/wav;base64,owner');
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
