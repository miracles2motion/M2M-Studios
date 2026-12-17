import type { BeatNode, ImplementationPlan, MotionDoc } from '../types/motionDoc';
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

/** Plan membership is a pre-VO estimate, never a lock. The plan argument remains for call-site compatibility. */
export function plannedTimingBeatIds(_plan: ImplementationPlan | null | undefined, doc: MotionDoc): Set<string> {
  return new Set(doc.beats.filter((beat) => isBeatTimingFixed(doc, beat)).map((beat) => beat.id));
}

/** Only explicit document/beat timing controls protect authored duration; plan estimates do not. */
export function isBeatTimingFixed(doc: Pick<MotionDoc, 'audio' | 'constraints'>, beat: Pick<BeatNode, 'id' | 'locked' | 'visualDurationLocked'>, fixedBeatIds?: ReadonlySet<string>): boolean {
  return Boolean(doc.constraints || doc.audio.voiceAutoSyncEnabled === false || beat.locked || beat.visualDurationLocked || fixedBeatIds?.has(beat.id));
}

/** Exact post-synthesis pacing: speech plus 0.55s, rounded up to 0.1s, within the 2.8–30s beat schema. */
export function synthesizedBeatDuration(voDurationSec: number): number {
  return Math.max(2.8, Math.min(30, Math.ceil((voDurationSec + 0.55) * 10) / 10));
}

/** Resize narrated timing without leaving keyframes/holds frozen halfway through speech. */
export function scaleBeatTiming(beat: BeatNode, durationSec: number): BeatNode {
  if (!Number.isFinite(durationSec) || Math.abs(durationSec - beat.durationSec) <= 0.01 || beat.locked || beat.visualDurationLocked) return beat;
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

/** Apply only real measured speech timing; plans and unmeasured estimates never cap a clip. */
export function syncMeasuredVoiceoverTiming(doc: MotionDoc, fixedBeatIds?: ReadonlySet<string>): MotionDoc {
  if (!doc.audio.voiceoverEnabled || doc.audio.voiceAutoSyncEnabled === false || doc.constraints) return doc;
  let changed = false;
  const beats = doc.beats.map((beat) => {
    const vo = beat.voiceoverDurationSec;
    if (!(typeof vo === 'number' && vo > 0.2) || isBeatTimingFixed(doc, beat, fixedBeatIds)) return beat;
    const staleVisual = typeof beat.visualDurationSec === 'number' && beat.visualDurationSec > vo + 1.2;
    const baseline = staleVisual ? { ...beat, visualDurationSec: undefined } : beat;
    const target = synthesizedBeatDuration(vo);
    const timed = scaleBeatTiming(baseline, target);
    if (timed !== beat) changed = true;
    return timed;
  });
  return changed ? { ...doc, beats } : doc;
}

/** Merge only clips still valid against the CURRENT document, beat-by-beat. */
export function mergeAutoVoiceoverClips(current: MotionDoc, generated: MotionDoc, fixedBeatIds?: ReadonlySet<string>): { doc: MotionDoc; appliedCount: number; overflowedIndices: number[] } {
  let appliedCount = 0;
  const overflowedIndices: number[] = [];
  const nextById = new Map(generated.beats.map((beat) => [beat.id, beat]));
  const beats = current.beats.map((beat, index) => {
    const next = nextById.get(beat.id);
    if (!next?.voiceoverAudioDataUrl || next.voiceoverAudioDataUrl === beat.voiceoverAudioDataUrl && next.voiceoverDurationSec === beat.voiceoverDurationSec && next.voiceoverClipSig === beat.voiceoverClipSig || sanitizeNarrationLine(beat.voiceoverLine) !== sanitizeNarrationLine(next.voiceoverLine)) return beat;
    if (next.voiceoverClipSig !== voiceoverClipSignature(current, beat)) return beat;
    if (beat.voiceoverAudioDataUrl && !beat.voiceoverClipSig) return beat;
    const fixed = isBeatTimingFixed(current, beat, fixedBeatIds);
    if (fixed && (next.voiceoverDurationSec ?? 0) + 0.1 > beat.durationSec) { overflowedIndices.push(index + 1); return beat; }
    appliedCount++;
    const voSec = next.voiceoverDurationSec ?? 0;
    const target = !fixed && voSec > 0.2 ? synthesizedBeatDuration(voSec) : beat.durationSec;
    const staleVisual = typeof beat.visualDurationSec === 'number' && voSec > 0.2 && beat.visualDurationSec > voSec + 1.2 && !beat.visualDurationLocked;
    const baseline = staleVisual ? { ...beat, visualDurationSec: undefined } : beat;
    const timed = !fixed ? scaleBeatTiming(baseline, target) : baseline;
    return { ...timed, voiceoverAudioDataUrl: next.voiceoverAudioDataUrl, voiceoverDurationSec: next.voiceoverDurationSec, voiceoverClipSig: next.voiceoverClipSig };
  });
  return { doc: appliedCount ? { ...current, beats } : current, appliedCount, overflowedIndices };
}

/** Build completion uses this same explicit-timing merge and latest-document check as Stage synthesis. */
export async function completeRemainingVoiceover(options: {
  doc: MotionDoc;
  fixedBeatIds?: ReadonlySet<string>;
  request: (beatIds: readonly string[], fixed: ReadonlySet<string>) => Promise<MotionDoc>;
  latest?: () => MotionDoc | undefined;
}): Promise<{ doc: MotionDoc; remainingBeatIds: string[]; appliedCount: number; overflowedIndices: number[] } | undefined> {
  const pending = remainingVoiceoverBeatIds(options.doc);
  if (!pending.length) return { doc: options.doc, remainingBeatIds: [], appliedCount: 0, overflowedIndices: [] };
  const explicit = options.fixedBeatIds ?? new Set<string>();
  const fixed = new Set([...explicit, ...plannedTimingBeatIds(undefined, options.doc)]);
  const generated = await options.request(pending, fixed);
  const latest = options.latest ? options.latest() : options.doc;
  if (!latest?.audio.voiceoverEnabled) return undefined;
  const merged = mergeAutoVoiceoverClips(latest, generated, explicit);
  return { ...merged, remainingBeatIds: remainingVoiceoverBeatIds(merged.doc) };
}

/** Ignore tiny timing jitter; a genuine backward scrub must re-arm spoken narration. */
export function isBackwardPlaybackScrub(previous: number | null, current: number): boolean {
  return previous !== null && current + 0.12 < previous;
}
