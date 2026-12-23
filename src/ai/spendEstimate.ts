/**
 * Pre-Build token/request budget estimate + live spend tracking helpers
 * (proposal 0.5.4 — honest pre-flight HUD, mobile ≤520px + desktop).
 *
 * Estimates are deterministic planning numbers shown BEFORE "Handover to
 * Build" (never billed telemetry). Live counters come from the actual
 * `aiFlightLog` usage rows (promptTokens / completionTokens / cachedTokens).
 */

export type BuildMode = 'batch' | 'single';

export interface BuildSpendEstimate {
  /** Planned API requests for the whole film. */
  requests: number;
  /** Planned total tokens (input + output, rounded to hundreds). */
  tokens: number;
  /** Batch / Quota-Saver mode label detail. */
  modeLabel: string;
  /** One-line HUD string, e.g. "Batch Mode: ~4 requests · ~26k tokens". */
  line: string;
}

/** Output tokens a SceneTree beat costs (~250–450) plus compile overhead. */
const TOKENS_PER_BEAT = 700;
/** Storyboard Plan request (when a plan already exists this is already spent). */
const TOKENS_PLAN = 4000;
/** Single-shot Vision Storyboard Critic pass. */
const TOKENS_CRITIC = 2500;
/** Batched atomic repair follow-up (only when the critic finds real defects). */
const TOKENS_REPAIR = 2000;
/** Single-call Beat-1 Look-Dev studies (proposal 2.1). */
const TOKENS_LOOKDEV = 1500;
/** Batch size for Batch / Quota-Saver mode (v0.14.05: 2–3 beats/call by default). */
export const BUILD_BATCH_SIZE = 3;
/** 5-beat turbo — an explicit owner opt-in from the Agreements drawer. */
export const BUILD_BATCH_SIZE_TURBO = 5;

/**
 * Deterministic pre-flight estimate for `beatCount` beats.
 *  - Batch (default): 1 plan request (if planning) + ceil(beats/batchSize) build
 *    requests + optional critic + optional repair (2–3 beats/call by default,
 *    5 with the turbo option).
 *  - Single-Beat: 1 request per beat (explicit owner opt-in for ultra-dense art).
 */
export function estimateBuildSpend(opts: {
  beatCount: number;
  mode: BuildMode;
  visionCritic?: boolean;
  /** Beat-1 Look-Dev gate (proposal 2.1): exactly +1 request. */
  lookDev?: boolean;
  includePlanRequest?: boolean;
  /** Beats per batched build request (defaults to `BUILD_BATCH_SIZE`). */
  batchSize?: number;
}): BuildSpendEstimate {
  const beats = Math.max(0, Math.floor(opts.beatCount));
  const batchSize = Math.max(1, Math.floor(opts.batchSize ?? BUILD_BATCH_SIZE));
  const planReq = opts.includePlanRequest ? 1 : 0;
  const criticReq = opts.visionCritic ? 1 : 0;
  const repairReq = opts.visionCritic ? 1 : 0; // budgeted; 0 when the critic passes
  const buildReqs = opts.mode === 'batch' ? Math.max(1, Math.ceil(beats / batchSize)) : beats;
  const lookDevReq = opts.lookDev ? 1 : 0;
  const requests = planReq + lookDevReq + buildReqs + criticReq + repairReq;
  const tokens =
    planReq * TOKENS_PLAN +
    lookDevReq * TOKENS_LOOKDEV +
    beats * TOKENS_PER_BEAT +
    criticReq * TOKENS_CRITIC +
    repairReq * TOKENS_REPAIR;
  const roundedTokens = Math.max(100, Math.round(tokens / 100) * 100);
  const modeLabel = opts.mode === 'batch' ? 'Batch / Quota-Saver' : 'Single-Beat';
  const lookDevNote = opts.lookDev ? ' · look-dev +1' : '';
  const line = `${modeLabel}: ~${requests} request${requests === 1 ? '' : 's'} · ~${formatTokens(roundedTokens)} tokens${opts.visionCritic ? '' : ' · critic skipped'}${lookDevNote}`;
  return { requests, tokens: roundedTokens, modeLabel, line };
}

/** Compact token formatting: 13800 → "13.8k". */
export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  return `${(tokens / 1000).toFixed(1)}k`;
}

export interface BuildSpendLive {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
}

export const emptyBuildSpend = (): BuildSpendLive => ({
  calls: 0,
  promptTokens: 0,
  completionTokens: 0,
  cachedTokens: 0,
});

/** Fold one completed API call's usage into the live counters. */
export function addSpend(
  spend: BuildSpendLive,
  usage: { promptTokens?: number; completionTokens?: number; cachedTokens?: number } | undefined,
): BuildSpendLive {
  return {
    calls: spend.calls + 1,
    promptTokens: spend.promptTokens + (usage?.promptTokens ?? 0),
    completionTokens: spend.completionTokens + (usage?.completionTokens ?? 0),
    cachedTokens: spend.cachedTokens + (usage?.cachedTokens ?? 0),
  };
}

/** Live HUD counter, e.g. "Calls: 2/4 · Tokens: 13.8k (4.2k cached)". */
export function formatLiveSpend(spend: BuildSpendLive, plannedRequests?: number): string {
  const total = spend.promptTokens + spend.completionTokens;
  const calls = plannedRequests != null ? `${spend.calls}/${plannedRequests}` : String(spend.calls);
  const cached = spend.cachedTokens > 0 ? ` (${formatTokens(spend.cachedTokens)} cached)` : '';
  return `Calls: ${calls} · Tokens: ${formatTokens(total)}${cached}`;
}

/** Post-build AI Rail summary, e.g. "Built 10/10 beats in 4 calls · 27.4k tokens · 78s". */
export function formatSpendSummary(opts: {
  builtBeats: number;
  totalBeats: number;
  spend: BuildSpendLive;
  elapsedMs: number;
}): string {
  const total = opts.spend.promptTokens + opts.spend.completionTokens;
  const seconds = Math.max(1, Math.round(opts.elapsedMs / 1000));
  return `Built ${opts.builtBeats}/${opts.totalBeats} beats in ${opts.spend.calls} call${opts.spend.calls === 1 ? '' : 's'} · ${formatTokens(total)} tokens · ${seconds}s`;
}
