import { describe, expect, it } from 'vitest';
import { summarizeFrameTimes } from '../export/exportProfile';

describe('export frame profile', () => {
  it('reports budget, mean, p95, max and over-budget frames at 30 fps', () => {
    const s = summarizeFrameTimes([10, 20, 30, 40, 50], 30);
    expect(s.frames).toBe(5);
    expect(s.budgetMs).toBeCloseTo(33.33, 2);
    expect(s.meanMs).toBe(30);
    expect(s.maxMs).toBe(50);
    expect(s.p95Ms).toBe(50);
    expect(s.overBudgetFrames).toBe(2);
  });

  it('p95 uses the nearest-rank method on sorted samples', () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(summarizeFrameTimes(samples, 60).p95Ms).toBe(95);
  });

  it('empty or invalid input gives a zero summary and a safe 30 fps budget', () => {
    expect(summarizeFrameTimes([], 30)).toEqual({ frames: 0, budgetMs: 33.33, meanMs: 0, p95Ms: 0, maxMs: 0, overBudgetFrames: 0 });
    expect(summarizeFrameTimes([5, Number.NaN, -1], 0).frames).toBe(1);
    expect(summarizeFrameTimes([5], 0).budgetMs).toBeCloseTo(33.33, 2);
  });
});
