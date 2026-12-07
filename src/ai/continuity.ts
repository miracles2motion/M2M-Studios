import type { AIFlightEntry, IntentLedger, MotionDoc, ProjectRecord, RailEntry } from '../types/motionDoc';
import { createEmptyIntentLedger } from '../types/motionDoc';

/**
 * Phase 5.5 — Context, Continuity & Provider Handover.
 * Pure, deterministic helpers: ledger formatting, resume protocol, failure
 * memory, history compaction and provider failover. No silent truncation:
 * anything dropped from context is summarized, and receipts say so.
 */

export const CONTINUE_PATTERN = /\b(continue|carry on|go on|resume|keep going|next|proceed)\b/i;
export const REBUILD_OVERRIDE_PATTERN = /\b(rebuild|redo|re-do|replace|start over|from scratch|anyway|go ahead|overwrite|regenerate)\b/i;

export function isContinueRequest(text: string): boolean {
  return CONTINUE_PATTERN.test(text) && text.trim().split(/\s+/).length <= 6;
}

/** Name the first not-yet-finished beat so a "continue" resumes a specific beat, not a vibe. */
export function resumeTarget(ledger: IntentLedger, doc: MotionDoc): { beatId: string; beatName: string; status: string } | null {
  const statusOf = (beatId: string) => ledger.beats.find((entry) => entry.beatId === beatId)?.status ?? 'planned';
  const inProgress = doc.beats.find((beat) => statusOf(beat.id) === 'in-progress');
  const planned = doc.beats.find((beat) => statusOf(beat.id) === 'planned');
  const beat = inProgress ?? planned;
  if (!beat) return null;
  return { beatId: beat.id, beatName: beat.displayName || beat.role, status: statusOf(beat.id) };
}

export function formatIntentLedger(ledger: IntentLedger, doc: MotionDoc): string {
  const statusOf = (beatId: string) => ledger.beats.find((entry) => entry.beatId === beatId);
  const lines = doc.beats.map((beat, index) => {
    const entry = statusOf(beat.id);
    const status = entry?.status ?? 'planned';
    return `- Beat ${index + 1} "${beat.displayName || beat.role}" [${status}]${entry?.note ? ` — ${entry.note}` : ''}`;
  });
  const decisions = ledger.decisions.slice(-12).map((d) => `- ${d.summary}${d.rejected ? ` (rejected alternative: ${d.rejected})` : ''}`);
  const questions = ledger.openQuestions.slice(0, 8).map((q) => `- ${q}`);
  return [
    'INTENT & PROGRESS LEDGER (durable project memory — honor it; do not rebuild done/owner-approved beats wholesale):',
    ledger.goal ? `Goal: ${ledger.goal}` : 'Goal: (not recorded yet)',
    'Beat progress:',
    ...(lines.length ? lines : ['- (no beats)']),
    ...(decisions.length ? ['Decisions (must still hold):', ...decisions] : []),
    ...(questions.length ? ['Open questions:', ...questions] : []),
  ].join('\n');
}

/** Wholesale = most of a guarded beat's layers removed/replaced in one candidate. */
export function wholesaleBeatChange(before: MotionDoc, after: MotionDoc, beatId: string): boolean {
  const b = before.beats.find((beat) => beat.id === beatId);
  if (!b) return false;
  const a = after.beats.find((beat) => beat.id === beatId);
  if (!a) return true;
  if (!b.layers.length) return false;
  const beforeIds = new Set(b.layers.map((layer) => layer.id));
  const kept = a.layers.filter((layer) => beforeIds.has(layer.id)).length;
  const changedKept = a.layers.filter((layer) => beforeIds.has(layer.id) && JSON.stringify(layer) !== JSON.stringify(b.layers.find((item) => item.id === layer.id))).length;
  return kept / b.layers.length < 0.4 || changedKept / Math.max(1, kept) > 0.6;
}

export interface ContinuityGuard {
  blockedBeatIds: string[];
  blockedBeatNames: string[];
}

/** Done/owner-approved beats are guarded against wholesale rebuild without explicit owner override words. */
export function guardFinishedBeats(before: MotionDoc, after: MotionDoc, ledger: IntentLedger, userText: string): ContinuityGuard {
  if (REBUILD_OVERRIDE_PATTERN.test(userText)) return { blockedBeatIds: [], blockedBeatNames: [] };
  // On a single-beat canvas where the owner explicitly commands a direct canvas edit (arrange, group, duplicate, swap, rotate, etc.),
  // apply immediately rather than holding every edit behind a replacement confirmation dialog.
  const explicitSingleBeatEdit =
    before.beats.length === 1 &&
    after.beats.length === 1 &&
    /\b(arrange|duplicate|group|ungroup|swap|change|move|rotate|animate|fit|place|put|delete|remove|resize|scale|circle|color|colour|shape)\b/i.test(userText);
  if (explicitSingleBeatEdit) return { blockedBeatIds: [], blockedBeatNames: [] };
  const blockedBeatIds: string[] = [];
  const blockedBeatNames: string[] = [];
  for (const entry of ledger.beats) {
    if (entry.status !== 'done' && entry.status !== 'owner-approved') continue;
    const beat = before.beats.find((item) => item.id === entry.beatId);
    if (!beat) continue;
    if (JSON.stringify(before.beats.find((item) => item.id === entry.beatId)) === JSON.stringify(after.beats.find((item) => item.id === entry.beatId))) continue;
    if (wholesaleBeatChange(before, after, entry.beatId)) {
      blockedBeatIds.push(entry.beatId);
      blockedBeatNames.push(beat.displayName || beat.role);
    }
  }
  return { blockedBeatIds, blockedBeatNames };
}

/** Distill the flight recorder into agent-readable failure memory: what construction failed, and the fix that worked. */
export function buildFailureDigest(flightLog: AIFlightEntry[], maxEntries = 6): string {
  const failures = flightLog.filter((entry) => entry.execution && (entry.execution.status === 'rejected' || entry.execution.status === 'failed' || entry.execution.status === 'no-op'));
  if (!failures.length) return '';
  const seen = new Map<string, { message: string; count: number; recovered: boolean }>();
  flightLog.forEach((entry, index) => {
    if (!entry.execution) return;
    const key = entry.execution.message.replace(/\d+/g, 'n').slice(0, 120);
    if (entry.execution.status === 'rejected' || entry.execution.status === 'failed' || entry.execution.status === 'no-op') {
      const prior = seen.get(key);
      seen.set(key, { message: entry.execution.message.slice(0, 220), count: (prior?.count ?? 0) + 1, recovered: prior?.recovered ?? false });
    } else if (entry.execution.status === 'committed') {
      for (const [key, value] of seen) if (!value.recovered && index > flightLog.indexOf(entry) - 40) seen.set(key, { ...value, recovered: true });
    }
  });
  const lines = [...seen.values()].slice(-maxEntries).map((item) => `- FAILED BEFORE (×${item.count})${item.recovered ? ' — later recovered; do not repeat the failing construction' : ''}: ${item.message}`);
  if (!lines.length) return '';
  return ['FAILURE MEMORY (from this project\'s flight recorder — when stuck: inspect the scene, consult this digest, make a smaller scoped edit, or ask the owner with options):', ...lines].join('\n');
}

const DECISION_MARKER = /^(decision|decided|remember|note|locked)\s*[:\-]/i;
const APPROVAL_PATTERN = /\b(approved|approve|looks good|perfect|ship it|that'?s right|exactly right)\b/i;

export function extractOwnerDecision(text: string): string | null {
  const trimmed = text.trim();
  if (DECISION_MARKER.test(trimmed)) return trimmed.replace(DECISION_MARKER, '').trim().slice(0, 400) || null;
  return null;
}

/**
 * Structured history compaction (replaces raw 20-turn/14k truncation):
 * approvals and decisions are always preserved as digest lines; the most
 * recent turns stay verbatim within the remaining budget. Nothing is
 * silently dropped — the caller discloses the compaction in the receipt.
 */
export function summarizeRailHistory(rail: RailEntry[], budgetChars = 7000): { text: string; compactedTurns: number; preservedSignals: number } {
  const signals: string[] = [];
  for (const entry of rail) {
    if (entry.role === 'user' && APPROVAL_PATTERN.test(entry.text)) signals.push(`Owner approved/agreed: "${entry.text.slice(0, 160)}"`);
    if (entry.role === 'user' && DECISION_MARKER.test(entry.text.trim())) signals.push(`Owner decision: "${entry.text.slice(0, 200)}"`);
    if (entry.role === 'agent' && /^(Applied|Completed|Updated|Built|Created)\b/.test(entry.text)) signals.push(`Agent: ${entry.text.slice(0, 140)}`);
  }
  const digest = signals.slice(-14).map((line) => `- ${line}`).join('\n');
  const digestBlock = digest ? `CONVERSATION DIGEST (older turns compacted — approvals and decisions preserved):\n${digest}\n` : '';
  let remaining = Math.max(1200, budgetChars - digestBlock.length);
  const recent: string[] = [];
  let used = 0;
  for (let i = rail.length - 1; i >= 0; i--) {
    const entry = rail[i];
    const line = `${entry.role === 'user' ? 'Owner' : entry.role === 'agent' ? 'Agent' : 'System'}: ${entry.text.slice(0, 900)}`;
    if (used + line.length > remaining && recent.length >= 4) break;
    recent.unshift(line);
    used += line.length;
    if (recent.length >= 10) break;
  }
  const verbatimCount = recent.length;
  const compactedTurns = Math.max(0, rail.length - verbatimCount);
  return { text: `${digestBlock}${recent.join('\n')}`.trim(), compactedTurns, preservedSignals: signals.length };
}

export function isRetryableProviderError(outcome: { ok: boolean; httpStatus?: number | null; error?: { code?: string; message?: string } | null }): boolean {
  if (outcome.ok) return false;
  if (outcome.httpStatus === 429 || outcome.httpStatus === 408 || (outcome.httpStatus != null && outcome.httpStatus >= 500)) return true;
  const code = outcome.error?.code ?? '';
  // Export (9), entry 1: proxy-wrapped 5xx arrives as httpStatus 200 with a
  // numeric-string code ("503") and a "high demand" message — still fail over.
  if (/^5\d{2}$/.test(code.trim())) return true;
  const message = outcome.error?.message ?? '';
  return /rate|limit|timeout|timed_out|overloaded|unavailable/i.test(code)
    || /high demand|try again later|temporar|overloaded|unavailable/i.test(message);
}

export interface FailoverCandidate {
  providerId: string;
  model: string;
}

/** Next configured provider (has key + model), in stable order, skipping the failed one. */
export function resolveFailoverCandidate(
  profiles: Record<string, { providerId: string; apiKey: string; model: string }>,
  failedProviderId: string,
  order: string[],
): FailoverCandidate | null {
  for (const id of order) {
    if (id === failedProviderId) continue;
    const profile = profiles[id];
    if (profile && profile.apiKey.trim() && profile.model.trim()) return { providerId: id, model: profile.model };
  }
  return null;
}

/** Canonical provider-agnostic handover packet: any provider (or human) can resume from this. */
export function buildHandoverPacket(project: ProjectRecord): string {
  const ledger = project.intentLedger ?? createEmptyIntentLedger();
  const history = summarizeRailHistory(project.rail, 4000);
  const failures = buildFailureDigest(project.aiFlightLog);
  const beatLines = project.doc.beats.map((beat, index) => {
    const status = ledger.beats.find((entry) => entry.beatId === beat.id)?.status ?? 'planned';
    return `${index + 1}. "${beat.displayName || beat.role}" (${beat.id}) — ${status}, ${beat.layers.length} layers, ${beat.durationSec.toFixed(1)}s`;
  });
  return [
    `# M2M CONTINUITY HANDOVER — "${project.doc.title}"`,
    `Project: ${project.id} · Format: ${project.doc.format.aspectRatio} · Beats: ${project.doc.beats.length}`,
    '',
    formatIntentLedger(ledger, project.doc),
    '',
    'Scene snapshot:',
    ...beatLines,
    ...(failures ? ['', failures] : []),
    '',
    history.text ? `History digest:\n${history.text}` : 'History digest: (none)',
    '',
    ...(project.creativeBrief ? [`Creative Brief: subject=${project.creativeBrief.subjectKind}, pack=${project.creativeBrief.skillPackId}, style=${project.creativeBrief.illustrationStyle}, palette accent ${project.creativeBrief.palette.accent} / secondary ${project.creativeBrief.palette.secondary}, thesis: ${project.creativeBrief.visualThesis}`] : []),
    'Resume protocol: honor the ledger; never rebuild done/owner-approved beats wholesale without owner confirmation; consult failure memory before retrying a construction; record decisions in the ledger.',
  ].join('\n');
}
