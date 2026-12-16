import type { BeatNode, MotionDoc } from '../types/motionDoc';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { computeVoiceClipSignature } from './voiceCatalog';

/** One signature for a beat's spoken text and its effective voice settings. */
export function voiceoverClipSignature(doc: MotionDoc, beat: MotionDoc['beats'][number]): string {
  return computeVoiceClipSignature({
    voice: beat.beatVoice || doc.audio.ttsVoice || 'onyx',
    rate: doc.audio.voiceRate ?? 1,
    pitch: doc.audio.voicePitch ?? 0,
    style: doc.audio.voiceStyle ?? 'natural',
    text: sanitizeNarrationLine(beat.voiceoverLine),
  });
}

export function remainingVoiceoverBeatIds(doc: MotionDoc | undefined): string[] {
  if (!doc?.audio.voiceoverEnabled || doc.audio.ttsEngine === 'browserSystem') return [];
  return doc.beats.filter((beat) => {
    const line = sanitizeNarrationLine(beat.voiceoverLine);
    if (!line) return false;
    if (!beat.voiceoverAudioDataUrl) return true;
    // An uploaded/custom clip has no generated signature: never replace it.
    return Boolean(beat.voiceoverClipSig && (beat.voiceoverClipSig !== voiceoverClipSignature(doc, beat) || !(beat.voiceoverDurationSec && beat.voiceoverDurationSec > 0.2)));
  }).map((beat) => beat.id);
}

export function voiceoverNeedsSynthesis(doc: MotionDoc | undefined): boolean { return remainingVoiceoverBeatIds(doc).length > 0; }

/** Exact post-synthesis pacing: speech plus 0.55s, rounded up to 0.1s, within the 2.8–30s beat schema. */
export function synthesizedBeatDuration(voDurationSec: number): number {
  return Math.max(2.8, Math.min(30, Math.ceil((voDurationSec + 0.55) * 10) / 10));
}

/** Resize narrated timing without leaving keyframes/holds frozen halfway through speech. */
export function scaleBeatTiming(beat: BeatNode, durationSec: number): BeatNode {
  if (!Number.isFinite(durationSec) || Math.abs(durationSec - beat.durationSec) <= 0.01 || beat.locked) return beat;
  const old = beat.durationSec;
  const next = Math.min(30, durationSec);
  const ratio = next / old;
  const scale = (value: number, max = next) => Number(Math.min(max, value * ratio).toFixed(3));
  return {
    ...beat,
    durationSec: Number(next.toFixed(3)),
    visualDurationSec: beat.visualDurationSec ?? (next > old ? old : undefined),
    layers: beat.layers.map((layer) => ({
      ...layer,
      ...(layer.inSec !== undefined && layer.delayBeats === undefined ? { inSec: scale(layer.inSec, 30) } : {}),
      ...(layer.outSec !== undefined && layer.delayBeats === undefined ? { outSec: scale(layer.outSec, 30) } : {}),
      ...(layer.delaySec && layer.delayBeats === undefined ? { delaySec: scale(layer.delaySec, 8) } : {}),
      ...(layer.motionKeyframes?.length ? { motionKeyframes: layer.motionKeyframes.map((key) => ({ ...key, timeSec: scale(key.timeSec, 30) })) } : {}),
      ...(layer.wordTimingSource === 'estimated' && layer.wordTimingsSec?.length ? { wordTimingsSec: layer.wordTimingsSec.map((time) => scale(time, 30)) } : {}),
    })),
  };
}

/** Merge only clips still valid against the CURRENT document, beat-by-beat. */
export function mergeAutoVoiceoverClips(current: MotionDoc, generated: MotionDoc): { doc: MotionDoc; appliedCount: number; overflowedIndices: number[] } {
  let appliedCount = 0;
  const overflowedIndices: number[] = [];
  const nextById = new Map(generated.beats.map((beat) => [beat.id, beat]));
  const beats = current.beats.map((beat, index) => {
    const next = nextById.get(beat.id);
    if (!next?.voiceoverAudioDataUrl || next.voiceoverAudioDataUrl === beat.voiceoverAudioDataUrl || sanitizeNarrationLine(beat.voiceoverLine) !== sanitizeNarrationLine(next.voiceoverLine)) return beat;
    if (next.voiceoverClipSig !== voiceoverClipSignature(current, beat)) return beat;
    if (beat.voiceoverAudioDataUrl && !beat.voiceoverClipSig) return beat;
    const fixed = Boolean(current.constraints || current.audio.voiceAutoSyncEnabled === false || beat.locked);
    if (fixed && (next.voiceoverDurationSec ?? 0) + 0.1 > beat.durationSec) { overflowedIndices.push(index + 1); return beat; }
    appliedCount++;
    const voSec = next.voiceoverDurationSec ?? 0;
    const target = current.audio.voiceAutoSyncEnabled !== false && !current.constraints && !beat.locked && voSec > 0.2 ? synthesizedBeatDuration(voSec) : next.durationSec;
    const staleVisual = typeof beat.visualDurationSec === 'number' && voSec > 0.2 && beat.visualDurationSec > voSec + 1.2 && !beat.visualDurationLocked;
    const baseline = staleVisual ? { ...beat, visualDurationSec: undefined } : beat;
    const timed = current.audio.voiceAutoSyncEnabled !== false && !current.constraints && !beat.locked ? scaleBeatTiming(baseline, beat.visualDurationLocked ? Math.max(beat.visualDurationSec ?? beat.durationSec, target) : target) : baseline;
    return { ...timed, voiceoverAudioDataUrl: next.voiceoverAudioDataUrl, voiceoverDurationSec: next.voiceoverDurationSec, voiceoverClipSig: next.voiceoverClipSig };
  });
  return { doc: appliedCount ? { ...current, beats } : current, appliedCount, overflowedIndices };
}

/** Ignore tiny timing jitter; a genuine backward scrub must re-arm spoken narration. */
export function isBackwardPlaybackScrub(previous: number | null, current: number): boolean {
  return previous !== null && current + 0.12 < previous;
}
