import { describe, expect, it } from 'vitest';
import { countCompleteBeatStatements, humanizeRejection, rescaleDocToDuration } from '../ai/buildSalvage';
import { normalizeLayerDialect } from '../ai/studioEdits';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Regression suite for the v0.07.97 export diagnosis
 * ("EXPORT FAILURE DIAGNOSIS - v0.07.97 Wisp Build Attempts.md"):
 * the owner's Wisp replication prompt failed twice — (1) a complete film was
 * rejected wholesale for missing the 32s total; (2) a single layer with
 * sub-0.5 widthPct surfaced as a raw Zod JSON dump; (3) truncated streams were
 * discarded in full. These tests pin the salvage behaviour.
 */

const film = (durations: number[]): MotionDoc => motionDocSchema.parse({
  title: 'Wisp',
  format: { aspectRatio: '16:9' },
  beats: durations.map((durationSec, i) => ({
    id: `b${i + 1}`,
    role: i === durations.length - 1 ? 'cta' : i === 0 ? 'hook' : 'mechanism',
    durationSec,
    displayName: `Beat ${i + 1}`,
    layers: [],
  })),
});

describe('F1 — duration salvage (flight entry 1: complete film, wrong total)', () => {
  it('rescales a 29.5s draft to exactly 32s, preserving proportions and bounds', () => {
    const doc = film([3, 3, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 3.5, 2, 2, 1]); // sums to 29.5
    const total = doc.beats.reduce((s, b) => s + b.durationSec, 0);
    expect(Math.abs(total - 29.5)).toBeLessThan(0.11);
    const result = rescaleDocToDuration(doc, 32);
    expect(result.rescaled).toBe(true);
    const newTotal = result.doc.beats.reduce((s, b) => s + b.durationSec, 0);
    expect(Math.abs(newTotal - 32)).toBeLessThanOrEqual(0.11);
    for (const beat of result.doc.beats) {
      expect(beat.durationSec).toBeGreaterThanOrEqual(1);
      expect(beat.durationSec).toBeLessThanOrEqual(30);
    }
    // Proportions preserved: the 3.5s beat remains the longest.
    const longest = Math.max(...result.doc.beats.map((b) => b.durationSec));
    expect(result.doc.beats[8].durationSec).toBe(longest);
    // Original doc untouched.
    expect(doc.beats.reduce((s, b) => s + b.durationSec, 0)).toBeCloseTo(29.5, 1);
  });

  it('is a no-op when already within tolerance, and refuses infeasible targets', () => {
    const doc = film([10, 10, 11.8]);
    expect(rescaleDocToDuration(doc, 32).rescaled).toBe(false);
    expect(rescaleDocToDuration(film([2, 2]), 90).rescaled).toBe(false); // > 2 beats * 30s
    expect(rescaleDocToDuration(film([2, 2, 2]), 2).rescaled).toBe(false); // < 3 beats * 1s
  });

  it('handles clamping pressure: a dominant beat does not starve the others below 1s', () => {
    const doc = film([28, 1.2, 1.2, 1.2, 1.2, 1.2]);
    const result = rescaleDocToDuration(doc, 12);
    expect(result.rescaled).toBe(true);
    for (const beat of result.doc.beats) expect(beat.durationSec).toBeGreaterThanOrEqual(1);
    expect(Math.abs(result.doc.beats.reduce((s, b) => s + b.durationSec, 0) - 12)).toBeLessThanOrEqual(0.11);
  });
});

describe('F3 — human-readable rejections (flight entry 2: raw Zod dump)', () => {
  it('translates a stringified Zod issues array into plain language', () => {
    const raw = '[\n  {\n    "code": "too_small",\n    "minimum": 0.5,\n    "type": "number",\n    "inclusive": true,\n    "exact": false,\n    "message": "Number must be greater than or equal to 0.5",\n    "path": [\n      "widthPct"\n    ]\n  }\n]';
    const human = humanizeRejection(raw);
    expect(human).not.toContain('"code"');
    expect(human).not.toContain('too_small');
    expect(human).toContain('widthPct');
    expect(human).toContain('0.5');
  });

  it('never returns JSON braces for schema-ish input', () => {
    const human = humanizeRejection('Invalid layer b1-x: widthPct: Number must be greater than or equal to 0.5');
    expect(human).not.toMatch(/[{}[\]]/);
  });

  it('near-miss numerics are normalized by the layer dialect, not rejected', () => {
    const normalized = normalizeLayerDialect({ id: 'x', kind: 'vector', widthPct: 0.1, x: 200, opacity: 1.4 }) as { widthPct: number; x: number; opacity: number };
    expect(normalized.widthPct).toBe(0.5);
    expect(normalized.x).toBe(130);
    expect(normalized.opacity).toBe(1);
  });
});

describe('F2 — truncated-stream beat accounting (flight entries 0/3/4)', () => {
  it('counts only parenthesis-balanced beat statements', () => {
    const partial = [
      'b1 = Beat("hook", 3, [t1])',
      'b2 = Beat("premise", 3, [TextLayer("Gran\'s birthday is \\"3 days\\" away")])',
      'b3 = Beat("mechanism", 3, [VectorLayer("phone", {w: 20}), TextLayer("Meet Wisp, your po',
    ].join('\n');
    expect(countCompleteBeatStatements(partial)).toBe(2);
  });

  it('returns zero for a stream cut before any beat completes', () => {
    expect(countCompleteBeatStatements('b1 = Beat("hook", 3, [TextLayer("Your week is fu')).toBe(0);
    expect(countCompleteBeatStatements('')).toBe(0);
  });
});
