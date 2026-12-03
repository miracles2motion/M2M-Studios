import type { MotionDoc } from '../types/motionDoc';
import { renderMasterMixBuffer } from './musicAndMixEngine';
import { computeAudioEnvelope, sampleAudioEnvelope, type AudioEnvelope } from './audioEnvelope';

/**
 * Blueprint Pillar 9: film-time loudness for audio-reactive layers. Stage and export both call this
 * with the same document, so they analyse the same generated score with the same options.
 *
 * Limit: the analysis uses the generated score only (beds and effects, no decoded custom music or
 * sprite clips). A layer reacts to the score, not to an uploaded track.
 *
 * The score is rendered only when a layer actually sets `audioReactive`. Films without it never pay
 * for the render.
 */
const SAMPLE_RATE = 48000;
const cache = new WeakMap<MotionDoc, (filmTimeSec: number) => number>();

export function hasAudioReactiveLayers(doc: MotionDoc): boolean {
  return doc.beats.some((beat) => beat.layers.some((layer) => (layer.audioReactive?.amount ?? 0) > 0));
}

export function resolveAudioLevelAt(doc: MotionDoc): (filmTimeSec: number) => number {
  const cached = cache.get(doc);
  if (cached) return cached;
  let level: (filmTimeSec: number) => number = () => 0;
  if (hasAudioReactiveLayers(doc)) {
    const mix = renderMasterMixBuffer(doc, { sampleRate: SAMPLE_RATE, includeMetronome: false });
    const mono = new Float32Array(mix.left.length);
    for (let i = 0; i < mono.length; i++) mono[i] = 0.5 * (mix.left[i] + (mix.right[i] ?? mix.left[i]));
    const envelope: AudioEnvelope = computeAudioEnvelope(mono, mix.sampleRate);
    level = (filmTimeSec: number) => sampleAudioEnvelope(envelope, filmTimeSec);
  }
  cache.set(doc, level);
  return level;
}
