/**
 * Provider message budget (Phase 5): one deterministic estimator + allocator
 * shared by the Agent Rail turn path. Pure math — same inputs, same budget,
 * in preview and export of the decision (and unit-testable).
 * Token estimate: ~4 chars/token typical English/JSON mix; we use /3 as a
 * conservative ceiling so budgets never over-promise the context window.
 */
export const OUTPUT_RESERVE_TOKENS = 512;
export const DEFAULT_CONTEXT_TOKENS = 24_000;
export const MIN_OUTPUT_TOKENS = 512;

export function estimateTokens(text: string): number {
  return Math.ceil((text?.length ?? 0) / 3);
}

export interface MessageBudgetInput {
  systemChars: number;
  userChars: number;
  /** Model context window in tokens; unknown models use the safe default. */
  contextLength?: number | null;
  /** Model hard output cap in tokens, when known. */
  modelMaxOutputTokens?: number | null;
}

export interface MessageBudget {
  /** Tokens left for output after system+user+reserve. */
  available: number;
  /** Output tokens to actually request (null = omit on the wire). */
  maxOutputTokens: number | null;
  /** True when even the minimum viable reply does not fit. */
  exceeded: boolean;
  estimatedInputTokens: number;
}

export function computeMessageBudget(input: MessageBudgetInput): MessageBudget {
  const estimatedInputTokens = Math.ceil(Math.max(0, input.systemChars + input.userChars) / 3);
  // DEFAULT_CONTEXT_TOKENS (24000) is preflight/available-only, never requested.
  const context = input.contextLength && input.contextLength > 0 ? input.contextLength : DEFAULT_CONTEXT_TOKENS;
  const available = context - estimatedInputTokens - OUTPUT_RESERVE_TOKENS;
  const knownCap = input.modelMaxOutputTokens && input.modelMaxOutputTokens > 0 ? input.modelMaxOutputTokens : null;
  // MIN_OUTPUT_TOKENS (512) is a preflight threshold ONLY — never requested/floored.
  const exceeded = available < MIN_OUTPUT_TOKENS;
  const maxOutputTokens = exceeded ? null : knownCap !== null ? Math.min(knownCap, available) : null;
  return { available, maxOutputTokens, exceeded, estimatedInputTokens };
}

/** Resolve the wire value: never invent a cap; Anthropic requires an explicit number. */
export function resolveRequestMaxOutputTokens(budget: MessageBudget, requiresExplicitMaxTokens: boolean): number | null {
  if (budget.exceeded) return null;
  if (budget.maxOutputTokens !== null) return budget.maxOutputTokens;
  return requiresExplicitMaxTokens ? budget.available : null;
}
