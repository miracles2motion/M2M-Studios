import { describe, expect, it } from 'vitest';
import { audioReactiveScale, computeAudioEnvelope, sampleAudioEnvelope } from '../audio/audioEnvelope';

const SR = 48000;
const tone = (seconds: number, amp: number, freq = 220) => {
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
  return out;
};

describe('audio envelope (Pillar 9)', () => {
  it('silence gives an all-zero envelope', () => {
    const env = computeAudioEnvelope(new Float32Array(SR), SR);
    expect(env.values.every((v) => v === 0)).toBe(true);
    expect(sampleAudioEnvelope(env, 0.5)).toBe(0);
  });

  it('a louder passage gives a higher envelope than a quieter one', () => {
    const soft = tone(1, 0.1);
    const loud = tone(1, 0.9);
    const both = new Float32Array(soft.length * 2);
    both.set(soft, 0);
    both.set(loud, soft.length);
    const env = computeAudioEnvelope(both, SR, { attack: 1, release: 1 });
    const quietLevel = sampleAudioEnvelope(env, 0.9);
    const loudLevel = sampleAudioEnvelope(env, 1.9);
    expect(loudLevel).toBeGreaterThan(quietLevel);
    expect(loudLevel).toBeCloseTo(1, 1);
  });

  it('is deterministic and never modifies the input samples', () => {
    const samples = tone(0.5, 0.5);
    const copy = samples.slice();
    const a = computeAudioEnvelope(samples, SR);
    const b = computeAudioEnvelope(samples, SR);
    expect(Array.from(a.values)).toEqual(Array.from(b.values));
    expect(Array.from(samples)).toEqual(Array.from(copy));
  });

  it('produces one value per hop at the requested frame rate and clamps values to 0–1', () => {
    const env = computeAudioEnvelope(tone(2, 0.7), SR, { hopSec: 1 / 30 });
    expect(env.values.length).toBe(Math.ceil(2 * 30));
    expect(env.values.every((v) => v >= 0 && v <= 1)).toBe(true);
  });

  it('samples beyond the analysed range are clamped or silent, never extrapolated', () => {
    const env = computeAudioEnvelope(tone(1, 0.8), SR, { attack: 1, release: 1 });
    expect(sampleAudioEnvelope(env, -5)).toBe(env.values[0]);
    expect(sampleAudioEnvelope(env, 99)).toBe(env.values[env.values.length - 1]);
    expect(sampleAudioEnvelope(env, Number.NaN)).toBe(0);
  });

  it('the scale mapping pulses within a bounded range and is inert at amount 0', () => {
    expect(audioReactiveScale(1, 0)).toBe(1);
    expect(audioReactiveScale(0, 0.3)).toBe(1);
    expect(audioReactiveScale(1, 0.2)).toBeCloseTo(1.2, 9);
    expect(audioReactiveScale(1, 5)).toBeCloseTo(1.5, 9); // amount is capped at 0.5
    expect(audioReactiveScale(Number.NaN, 0.3)).toBe(1);
  });
});
