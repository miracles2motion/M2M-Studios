import { describe, expect, it } from 'vitest';
import { computeMessageBudget, estimateTokens, DEFAULT_CONTEXT_TOKENS } from '../ai/messageBudget';

describe('Phase 5 provider message budget', () => {
  it('estimates tokens conservatively at 3 chars/token', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('x'.repeat(300))).toBe(100);
  });
  it('unknown model falls back to the safe default context', () => {
    const b = computeMessageBudget({ systemChars: 3000, userChars: 300 });
    expect(b.available).toBe(DEFAULT_CONTEXT_TOKENS - 1100 - 512);
    expect(b.exceeded).toBe(false);
    expect(b.maxOutputTokens).toBeLessThanOrEqual(24000);
  });
  it('respects the model context window and output cap', () => {
    const b = computeMessageBudget({ systemChars: 30000, userChars: 0, contextLength: 128000, modelMaxOutputTokens: 16384 });
    expect(b.maxOutputTokens).toBeLessThanOrEqual(16384);
    expect(b.maxOutputTokens).toBeGreaterThan(0);
  });
  it('flags exceeded when input alone busts the window', () => {
    const b = computeMessageBudget({ systemChars: 3 * 40000, userChars: 0, contextLength: 32000 });
    expect(b.exceeded).toBe(true);
    expect(b.available).toBeLessThan(512);
  });
  it('is deterministic', () => {
    const inp = { systemChars: 12345, userChars: 678, contextLength: 200000, modelMaxOutputTokens: 32768 };
    expect(computeMessageBudget(inp)).toEqual(computeMessageBudget(inp));
  });
});
