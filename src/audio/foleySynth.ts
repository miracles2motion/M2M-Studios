import type { SoundPack } from '../types/motionDoc';
import type { AudioCueAlign, MotionAudioEventKind } from './eventsBus';

export interface SynthesizedCue {
  samples: Float32Array;
  sampleRate: number;
  peakSample: number;
  onsetSample: number;
  tailSample: number;
}

/**
 * Deterministic PRNG so synthesized brushed-air / paper-settle noise bursts are 100% reproducible
 * across live playback, Vitest sync audits, and Milestone 6 `.mp4` WebCodecs exports.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes a `10ms` smoothed amplitude envelope `env(s)` and locates:
 *  - `peakSample`: `argmax(env)` for `align: 'peak'`
 *  - `onsetSample`: first sample `env > 8%` of peak for `align: 'start'`
 *  - `tailSample`: last sample `env > 5%` of peak for `align: 'end'`
 */
export function computeSmoothedEnvelope10ms(
  samples: Float32Array,
  sampleRate: number
): { env: Float32Array; peakSample: number; onsetSample: number; tailSample: number } {
  const n = samples.length;
  const env = new Float32Array(n);
  if (n === 0) {
    return { env, peakSample: 0, onsetSample: 0, tailSample: 0 };
  }

  const win = Math.max(1, Math.round(sampleRate * 0.01));
  const half = Math.floor(win / 2);

  // Prefix sum of |samples| for O(N) centered 10ms moving-average envelope
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + Math.abs(samples[i]);
  }

  let peakVal = -1;
  let peakSample = 0;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half + 1);
    const avg = (prefix[hi] - prefix[lo]) / (hi - lo);
    env[i] = avg;
    if (avg > peakVal) {
      peakVal = avg;
      peakSample = i;
    }
  }

  const onsetThresh = peakVal * 0.08;
  const tailThresh = peakVal * 0.05;
  let onsetSample = 0;
  for (let i = 0; i < n; i++) {
    if (env[i] >= onsetThresh) {
      onsetSample = i;
      break;
    }
  }

  let tailSample = n - 1;
  for (let i = n - 1; i >= 0; i--) {
    if (env[i] >= tailThresh) {
      tailSample = i;
      break;
    }
  }

  return { env, peakSample, onsetSample, tailSample };
}

/**
 * Resolves exact sample offset where `cue` should begin mixing so its `peak`, `start`, or `end`
 * lands squarely on `eventTimeSec`.
 */
export function resolveCueMixStartSample(
  cue: SynthesizedCue,
  eventTimeSec: number,
  align: AudioCueAlign
): { startSample: number; anchorSample: number; targetSample: number } {
  const targetSample = Math.round(eventTimeSec * cue.sampleRate);
  const anchorSample =
    align === 'peak' ? cue.peakSample : align === 'start' ? cue.onsetSample : cue.tailSample;
  return {
    startSample: targetSample - anchorSample,
    anchorSample,
    targetSample,
  };
}

/**
 * Synthesizes a clean, copyright-free tactile motion Foley cue for `pack`, `eventKind`, and `pitch`.
 */
export function synthesizeFoleyCue(
  pack: SoundPack,
  eventKind: MotionAudioEventKind,
  pitch = 1.0,
  sampleRate = 48000,
  seed = 101
): SynthesizedCue {
  if (pack === 'silent') {
    return {
      samples: new Float32Array(0),
      sampleRate,
      peakSample: 0,
      onsetSample: 0,
      tailSample: 0,
    };
  }

  const rand = mulberry32(seed);
  const p = Math.max(0.65, Math.min(1.6, pitch));

  // Choose duration per semantic event kind
  const durSec =
    eventKind === 'transition.whoosh'
      ? 0.24
      : eventKind === 'beat.warning'
      ? 0.34
      : eventKind === 'cta.resolve'
      ? 0.32
      : eventKind === 'card.open'
      ? 0.14
      : eventKind === 'transition.morphPop'
      ? 0.11
      : eventKind === 'type.reveal'
      ? 0.085
      : eventKind === 'ui.click'
      ? 0.055
      : eventKind === 'metric.tick'
      ? 0.042
      : 0.09;

  const len = Math.max(64, Math.round(durSec * sampleRate));
  const out = new Float32Array(len);

  // Simple 1-pole state for shaped brushed-air / paper noise
  let lp = 0;
  let prevNoise = 0;

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const u = i / (len - 1);
    const white = rand() * 2 - 1;

    if (eventKind === 'transition.whoosh') {
      // Shaped symmetric air-whoosh peaking cleanly around u = 0.46
      const bell = Math.sin(Math.PI * Math.pow(u, 0.92)) ** 2.2;
      const alpha = pack === 'cleanGlass' ? 0.26 : pack === 'editorialAnalog' ? 0.14 : 0.18;
      lp += alpha * (white - lp);
      const bp = lp - prevNoise * 0.62;
      prevNoise = lp;
      const airTone = Math.sin(2 * Math.PI * (180 + 220 * u) * p * t) * 0.18;
      out[i] = (bp * 0.85 + airTone) * bell * 0.72;
    } else if (eventKind === 'card.open' || eventKind === 'transition.morphPop') {
      // Modal wood/marimba pop (`warmTactile`), harmonic droplet (`cleanGlass`), or paper settle (`editorialAnalog`)
      const attack = Math.min(1, t / 0.005);
      const decay = Math.exp(-t * (eventKind === 'transition.morphPop' ? 34 : 26));
      if (pack === 'cleanGlass') {
        const f1 = 560 * p * (1 + 0.16 * Math.exp(-t * 55));
        const f2 = f1 * 1.5;
        out[i] = (Math.sin(2 * Math.PI * f1 * t) * 0.75 + Math.sin(2 * Math.PI * f2 * t) * 0.25) * attack * decay;
      } else if (pack === 'editorialAnalog') {
        lp += 0.22 * (white - lp);
        const body = Math.sin(2 * Math.PI * 195 * p * Math.exp(-t * 14) * t);
        out[i] = (lp * 0.55 + body * 0.45) * attack * decay;
      } else {
        // warmTactile: muted marimba / felted wood resonator
        const sweep = 230 * p * (0.68 + 0.45 * Math.exp(-t * 48));
        const overtone = Math.sin(2 * Math.PI * sweep * 2.72 * t) * Math.exp(-t * 65) * 0.24;
        lp += 0.28 * (white - lp);
        out[i] =
          (Math.sin(2 * Math.PI * sweep * t) * 0.78 + overtone + lp * Math.exp(-t * 90) * 0.16) *
          attack *
          decay;
      }
    } else if (eventKind === 'ui.click' || eventKind === 'metric.tick') {
      // Crisp micro-switch / felted wooden or crystal counter tick
      const attack = Math.min(1, t / 0.0018);
      const decayRate = eventKind === 'metric.tick' ? 75 : 58;
      const decay = Math.exp(-t * decayRate);
      if (pack === 'cleanGlass') {
        const freq = (eventKind === 'metric.tick' ? 1320 : 980) * p;
        out[i] = Math.sin(2 * Math.PI * freq * t) * attack * decay * 0.85;
      } else if (pack === 'editorialAnalog') {
        lp += 0.42 * (white - lp);
        const shutter = Math.sin(2 * Math.PI * 520 * p * t) * 0.45;
        out[i] = (lp * 0.65 + shutter) * attack * decay;
      } else {
        const woodFreq = (eventKind === 'metric.tick' ? 680 : 540) * p;
        lp += 0.35 * (white - lp);
        out[i] =
          (Math.sin(2 * Math.PI * woodFreq * t) * 0.72 + lp * 0.28) * attack * decay;
      }
    } else if (eventKind === 'beat.warning') {
      // Restrained low analog/amber pulse on `consequence` beats (zero cheesy buzzers!)
      const env = Math.min(1, t / 0.025) * Math.exp(-t * 8.5);
      const f0 = (pack === 'cleanGlass' ? 146.8 : 110) * p;
      out[i] =
        (Math.sin(2 * Math.PI * f0 * t) * 0.75 + Math.sin(2 * Math.PI * f0 * 1.5 * t) * 0.25) *
        env *
        0.7;
    } else if (eventKind === 'cta.resolve') {
      // Warm harmonic fifth settle on the final CTA card
      const env = Math.min(1, t / 0.012) * Math.exp(-t * 9.5);
      const root = (pack === 'cleanGlass' ? 329.63 : 261.63) * p;
      out[i] =
        (Math.sin(2 * Math.PI * root * t) * 0.62 +
          Math.sin(2 * Math.PI * root * 1.498 * t) * 0.38) *
        env *
        0.78;
    } else {
      // `type.reveal` / `beat.enter`: delicate felted air brush
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 42);
      lp += 0.24 * (white - lp);
      const softTone = Math.sin(2 * Math.PI * 390 * p * t) * 0.35;
      out[i] = (lp * 0.5 + softTone) * env * 0.65;
    }
  }

  // Normalize raw cue peak to 0.92 before per-event dB gain staging
  let maxAbs = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(out[i]);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs > 1e-6) {
    const norm = 0.92 / maxAbs;
    for (let i = 0; i < len; i++) {
      out[i] *= norm;
    }
  }

  const { peakSample, onsetSample, tailSample } = computeSmoothedEnvelope10ms(out, sampleRate);
  return {
    samples: out,
    sampleRate,
    peakSample,
    onsetSample,
    tailSample,
  };
}
