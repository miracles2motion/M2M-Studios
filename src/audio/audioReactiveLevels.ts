import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { renderMasterMixBuffer } from './musicAndMixEngine';
import {
  computeAudioBandEnvelopes,
  sampleAudioEnvelope,
  type AudioBandEnvelopes,
} from './audioEnvelope';

/**
 * Blueprint Pillar 9 + Milestone 4: film-time 3-band loudness (`full | bass | transient`)
 * for audio-reactive layers. When live playback or export finishes decoding custom music,
 * sprites, and voiceovers, `registerDecodedAudioMix` feeds the real mixed bus into this cache;
 * otherwise it falls back deterministically to the synth master mix.
 */
const SAMPLE_RATE = 48000;
const bandCache = new WeakMap<MotionDoc, AudioBandEnvelopes>();

export type AudioReactiveBand = 'full' | 'bass' | 'transient';

export function hasAudioReactiveLayers(doc: MotionDoc): boolean {
  return doc.beats.some((beat) => beat.layers.some((layer) => (layer.audioReactive?.amount ?? 0) > 0));
}

function mixToMono(left: Float32Array, right?: Float32Array): Float32Array {
  const mono = new Float32Array(left.length);
  if (!right || right.length === 0) {
    mono.set(left);
    return mono;
  }
  for (let i = 0; i < mono.length; i++) {
    mono[i] = 0.5 * (left[i] + (right[i] ?? left[i]));
  }
  return mono;
}

/** Feeds real decoded master mix (custom music + sprites + VO + beds) into the shared reactivity cache. */
export function registerDecodedAudioMix(
  doc: MotionDoc,
  left: Float32Array,
  right: Float32Array | undefined,
  sampleRate: number
): void {
  if (!hasAudioReactiveLayers(doc) || left.length === 0) return;
  const mono = mixToMono(left, right);
  bandCache.set(doc, computeAudioBandEnvelopes(mono, sampleRate));
}

function ensureBandEnvelopes(doc: MotionDoc): AudioBandEnvelopes | null {
  if (!hasAudioReactiveLayers(doc)) return null;
  const cached = bandCache.get(doc);
  if (cached) return cached;
  const mix = renderMasterMixBuffer(doc, { sampleRate: SAMPLE_RATE, includeMetronome: false });
  const bands = computeAudioBandEnvelopes(mixToMono(mix.left, mix.right), mix.sampleRate);
  bandCache.set(doc, bands);
  return bands;
}

export function resolveAudioBandAt(doc: MotionDoc, band: AudioReactiveBand = 'full'): (filmTimeSec: number) => number {
  const bands = ensureBandEnvelopes(doc);
  if (!bands) return () => 0;
  const env = band === 'bass' ? bands.bass : band === 'transient' ? bands.transient : bands.full;
  return (filmTimeSec: number) => sampleAudioEnvelope(env, filmTimeSec);
}

export function resolveAudioLevelAt(doc: MotionDoc): (filmTimeSec: number) => number {
  return resolveAudioBandAt(doc, 'full');
}

export function resolveAudioLevelForLayer(doc: MotionDoc, filmTimeSec: number, layer: StageLayer): number {
  if (!layer.audioReactive || (layer.audioReactive.amount ?? 0) <= 0) return 0;
  const band: AudioReactiveBand = layer.audioReactive.band ?? 'full';
  return resolveAudioBandAt(doc, band)(filmTimeSec);
}
