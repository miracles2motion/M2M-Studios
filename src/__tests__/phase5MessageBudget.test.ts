import { describe, expect, it } from 'vitest';
import { computeMessageBudget, estimateTokens, resolveRequestMaxOutputTokens, DEFAULT_CONTEXT_TOKENS } from '../ai/messageBudget';

describe('Phase 5 provider message budget', () => {
  it('estimates tokens conservatively at 3 chars/token', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('x'.repeat(300))).toBe(100);
  });
  it('unknown model falls back to the safe default context', () => {
    const b = computeMessageBudget({ systemChars: 3000, userChars: 300 });
    expect(b.available).toBe(DEFAULT_CONTEXT_TOKENS - 1100 - 512);
    expect(b.exceeded).toBe(false);
    expect(b.maxOutputTokens).toBeNull();
  });
  it('respects the model context window and output cap', () => {
    const b = computeMessageBudget({ systemChars: 30000, userChars: 0, contextLength: 128000, modelMaxOutputTokens: 16384 });
    expect(b.maxOutputTokens).toBe(16384);
  });
  it('flags exceeded when input alone busts the window', () => {
    const b = computeMessageBudget({ systemChars: 3 * 40000, userChars: 0, contextLength: 32000 });
    expect(b.exceeded).toBe(true);
    expect(b.available).toBeLessThan(512);
    expect(b.maxOutputTokens).toBeNull();
  });
  it('is deterministic', () => {
    const inp = { systemChars: 12345, userChars: 678, contextLength: 200000, modelMaxOutputTokens: 32768 };
    expect(computeMessageBudget(inp)).toEqual(computeMessageBudget(inp));
    expect(computeMessageBudget(inp).maxOutputTokens).toBe(32768);
  });
  it('passes a known 16384 output cap through with no app ceiling', () => {
    const b = computeMessageBudget({ systemChars: 5582, userChars: 2302, contextLength: 256000, modelMaxOutputTokens: 16384 });
    expect(b.maxOutputTokens).toBe(16384);
    expect(b.exceeded).toBe(false);
  });
  it('lets small known caps bind below the ceiling', () => {
    expect(computeMessageBudget({ systemChars: 300, userChars: 300, contextLength: 256000, modelMaxOutputTokens: 2048 }).maxOutputTokens).toBe(2048);
    expect(computeMessageBudget({ systemChars: 300, userChars: 300, contextLength: 256000, modelMaxOutputTokens: 1024 }).maxOutputTokens).toBe(1024);
  });
  it('binds to available context when the window is the tightest cap', () => {
    expect(computeMessageBudget({ systemChars: 9000, userChars: 0, contextLength: 10000, modelMaxOutputTokens: 16384 }).maxOutputTokens).toBe(6488);
  });
  it('passes a GPT-5-class 128000 output cap through', () => {
    expect(computeMessageBudget({ systemChars: 300, userChars: 300, contextLength: 400000, modelMaxOutputTokens: 128000 }).maxOutputTokens).toBe(128000);
  });
  it('resolves the wire value without inventing caps', () => {
    const unknown = computeMessageBudget({ systemChars: 3000, userChars: 300 });
    expect(resolveRequestMaxOutputTokens(unknown, false)).toBeNull();
    expect(resolveRequestMaxOutputTokens(unknown, true)).toBe(22388);
    const exceeded = computeMessageBudget({ systemChars: 3 * 40000, userChars: 0, contextLength: 32000 });
    expect(resolveRequestMaxOutputTokens(exceeded, false)).toBeNull();
    expect(resolveRequestMaxOutputTokens(exceeded, true)).toBeNull();
    const known = computeMessageBudget({ systemChars: 300, userChars: 300, contextLength: 256000, modelMaxOutputTokens: 2048 });
    expect(resolveRequestMaxOutputTokens(known, false)).toBe(2048);
    expect(resolveRequestMaxOutputTokens(known, true)).toBe(2048);
  });
});
