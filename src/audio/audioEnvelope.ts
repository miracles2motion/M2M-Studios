/**
 * Blueprint Pillar 9 — audio analysis for audio-reactive motion.
 *
 * Pure and deterministic: the same samples always give the same envelope, so a seek or an export
 * reproduces the same motion. Input is the shared master-mix buffer (`renderMasterMixBuffer`), which
 * Stage and export both use, so the envelope never depends on the playback path.
 *
 * Wiring this into layer motion (scale or opacity per frame) is a separate step; this module only
 * produces and samples the envelope.
 */

export interface AudioEnvelope {
  /** Normalised loudness, 0–1, one value per hop. */
  values: Float32Array;
  hopSec: number;
  durationSec: number;
}

export interface EnvelopeOptions {
  /** Hop between envelope values, in seconds. Defaults to 1/30 (one value per video frame at 30 fps). */
  hopSec?: number;
  /** Analysis window per hop, in seconds. Defaults to 50 ms. */
  windowSec?: number;
  /** Attack and release smoothing (0–1 per hop). Higher is faster. Defaults give a soft pulse. */
  attack?: number;
  release?: number;
}

/**
 * Root-mean-square loudness per hop, normalised to the loudest hop, then smoothed with an
 * attack/release follower. Silence stays at 0. The input is not modified.
 */
export function computeAudioEnvelope(samples: Float32Array, sampleRate: number, opts: EnvelopeOptions = {}): AudioEnvelope {
  const hopSec = Math.max(1 / 240, opts.hopSec ?? 1 / 30);
  const windowSec = Math.max(hopSec, opts.windowSec ?? 0.05);
  const attack = clamp01(opts.attack ?? 0.6);
  const release = clamp01(opts.release ?? 0.15);
  const durationSec = sampleRate > 0 ? samples.length / sampleRate : 0;
  const hops = Math.max(0, Math.ceil(durationSec / hopSec));
  const raw = new Float32Array(hops);
  const windowSamples = Math.max(1, Math.round(windowSec * sampleRate));

  let peak = 0;
  for (let h = 0; h < hops; h++) {
    const centre = Math.round((h + 0.5) * hopSec * sampleRate);
    const start = Math.max(0, centre - (windowSamples >> 1));
    const end = Math.min(samples.length, start + windowSamples);
    let sum = 0;
    let n = 0;
    for (let i = start; i < end; i++) {
      const v = samples[i];
      if (Number.isFinite(v)) sum += v * v;
      n++;
    }
    const rms = n > 0 ? Math.sqrt(sum / n) : 0;
    raw[h] = rms;
    if (rms > peak) peak = rms;
  }

  const values = new Float32Array(hops);
  let follower = 0;
  for (let h = 0; h < hops; h++) {
    const target = peak > 1e-9 ? raw[h] / peak : 0;
    const k = target > follower ? attack : release;
    follower += (target - follower) * k;
    values[h] = Math.min(1, Math.max(0, follower));
  }
  return { values, hopSec, durationSec };
}

/** Linear interpolation of the envelope at a time. Clamped to the analysed range; silent past the end. */
export function sampleAudioEnvelope(envelope: AudioEnvelope, timeSec: number): number {
  const { values, hopSec } = envelope;
  if (values.length === 0 || !Number.isFinite(timeSec)) return 0;
  const pos = Math.max(0, timeSec) / hopSec - 0.5;
  if (pos <= 0) return values[0];
  const i = Math.floor(pos);
  if (i >= values.length - 1) return values[values.length - 1];
  const frac = pos - i;
  return values[i] * (1 - frac) + values[i + 1] * frac;
}

/**
 * Maps an envelope value to a scale multiplier: `1 + amount * level`. `amount` is clamped to 0–0.5 so
 * a reactive layer can pulse but never blow up the frame. With amount 0 the layer is unchanged.
 */
export function audioReactiveScale(level: number, amount: number): number {
  const a = Math.min(0.5, Math.max(0, Number.isFinite(amount) ? amount : 0));
  return 1 + a * clamp01(level);
}

export interface AudioBandEnvelopes {
  full: AudioEnvelope;
  bass: AudioEnvelope;
  transient: AudioEnvelope;
}

/**
 * Computes deterministic 3-band envelopes (`full`, `bass` ~180Hz low-pass, `transient` onset energy)
 * from a mono mix buffer so reactive layers can pulse with kick/bass or transient hits.
 */
export function computeAudioBandEnvelopes(samples: Float32Array, sampleRate: number): AudioBandEnvelopes {
  const full = computeAudioEnvelope(samples, sampleRate);
  if (samples.length === 0 || sampleRate <= 0) {
    return { full, bass: full, transient: full };
  }

  const dt = 1 / sampleRate;
  const rcBass = 1 / (2 * Math.PI * 180);
  const alphaBass = dt / (rcBass + dt);
  const bassSamples = new Float32Array(samples.length);
  const transSamples = new Float32Array(samples.length);

  let lp = 0;
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = Number.isFinite(samples[i]) ? samples[i] : 0;
    lp += alphaBass * (s - lp);
    bassSamples[i] = lp;
    transSamples[i] = Math.abs(s - prev);
    prev = s;
  }

  const bass = computeAudioEnvelope(bassSamples, sampleRate, { attack: 0.72, release: 0.2 });
  const transient = computeAudioEnvelope(transSamples, sampleRate, { windowSec: 0.025, attack: 0.88, release: 0.38 });
  return { full, bass, transient };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
