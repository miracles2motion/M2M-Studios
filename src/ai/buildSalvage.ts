import type { MotionDoc } from '../types/motionDoc';
import { readMarkdownFences } from './markdownFences';

/**
 * Build-salvage utilities (export-failure fixes F1/F3, see
 * "EXPORT FAILURE DIAGNOSIS - v0.07.97 Wisp Build Attempts.md").
 *
 * F1: a complete film that misses the requested total duration is rescaled
 * deterministically instead of being rejected wholesale. Beat durations are
 * scaled proportionally, clamped to the schema bounds (1..30s), and rounded by
 * largest remainder so the total hits the target exactly (0.1s grid).
 *
 * F3: provider/Zod rejection text is translated to plain language before it can
 * reach the owner. No raw JSON issue dumps in the rail.
 */

export interface DurationRescaleResult {
  doc: MotionDoc;
  fromSec: number;
  toSec: number;
  rescaled: boolean;
}

const BEAT_MIN = 1;
const BEAT_MAX = 30;

/**
 * F8 (export 9, entry 4): what to do when a compiled batch misses the prompt's
 * target duration. A PARTIAL chunk of an in-progress build must never be
 * treated as a failed complete film — commit it and continue. Only a
 * complete-looking film may be rescaled in place; a complete film that also
 * cannot be rescaled (e.g. a single beat asked to become 32s) is the only
 * rejected case.
 */
export type DurationDecision =
  | { action: 'met' }
  | { action: 'rescale' }
  | { action: 'commit-and-continue'; reason: string }
  | { action: 'reject'; reason: string };

export function decideDurationAction(input: { totalSec: number; targetSec: number; beats: number; chunked: boolean; canRescale: boolean }): DurationDecision {
  const { totalSec, targetSec, beats, chunked, canRescale } = input;
  if (totalSec === targetSec) return { action: 'met' };
  const partial = chunked || totalSec < targetSec * 0.75;
  if (partial) {
    // A partial build can always grow: continue rather than reject, even when
    // the first chunk alone could never stretch to the target (canRescale is
    // false there by construction — that is precisely export 9, entry 4).
    void canRescale;
    return { action: 'commit-and-continue', reason: `${totalSec.toFixed(1)}s of ${targetSec}s across ${beats} beat${beats === 1 ? '' : 's'} so far` };
  }
  if (canRescale) return { action: 'rescale' };
  return { action: 'reject', reason: `the film is ${totalSec.toFixed(1)}s but the prompt asked for ${targetSec}s, and the beat durations could not be rescaled to fit` };
}

export function rescaleDocToDuration(doc: MotionDoc, targetSec: number): DurationRescaleResult {
  const fromSec = doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0);
  const result: DurationRescaleResult = { doc, fromSec, toSec: targetSec, rescaled: false };
  if (!doc.beats.length || !(targetSec > 0)) return result;
  if (Math.abs(fromSec - targetSec) <= 0.5) return result;
  // Feasibility: every beat must stay within 1..30s.
  if (targetSec < doc.beats.length * BEAT_MIN || targetSec > doc.beats.length * BEAT_MAX) return result;

  const next = structuredClone(doc);
  const weights = next.beats.map((beat) => Math.max(0.05, beat.durationSec / Math.max(0.05, fromSec)));
  let durations = weights.map((w) => Math.min(BEAT_MAX, Math.max(BEAT_MIN, w * targetSec)));

  // Iteratively redistribute clamping error so the total stays exact.
  for (let pass = 0; pass < 8; pass++) {
    const total = durations.reduce((a, b) => a + b, 0);
    const error = targetSec - total;
    if (Math.abs(error) < 0.051) break;
    const adjustable = durations
      .map((d, i) => ({ i, room: error > 0 ? BEAT_MAX - d : d - BEAT_MIN }))
      .filter((entry) => entry.room > 0.001);
    if (!adjustable.length) break;
    const roomTotal = adjustable.reduce((a, e) => a + e.room, 0);
    for (const entry of adjustable) {
      durations[entry.i] += error * (entry.room / roomTotal);
      durations[entry.i] = Math.min(BEAT_MAX, Math.max(BEAT_MIN, durations[entry.i]));
    }
  }

  // Largest-remainder rounding to the 0.1s grid, preserving the exact total.
  const targetTenths = Math.round(targetSec * 10);
  const tenths = durations.map((d) => Math.floor(d * 10));
  let remainder = targetTenths - tenths.reduce((a, b) => a + b, 0);
  const fractions = durations.map((d, i) => ({ i, frac: d * 10 - Math.floor(d * 10) })).sort((a, b) => b.frac - a.frac);
  let cursor = 0;
  while (remainder > 0 && fractions.length) {
    const { i } = fractions[cursor % fractions.length];
    if (tenths[i] < BEAT_MAX * 10) { tenths[i] += 1; remainder -= 1; }
    cursor += 1;
    if (cursor > fractions.length * 4) break;
  }
  while (remainder < 0 && fractions.length) {
    const { i } = fractions[(fractions.length - 1 - (cursor % fractions.length) + fractions.length) % fractions.length];
    if (tenths[i] > BEAT_MIN * 10) { tenths[i] -= 1; remainder += 1; }
    cursor += 1;
    if (cursor > fractions.length * 4) break;
  }
  const finalTotal = tenths.reduce((a, b) => a + b, 0) / 10;
  if (Math.abs(finalTotal - targetSec) > 0.11) return result; // cannot honour bounds; caller rejects honestly
  next.beats.forEach((beat, i) => { beat.durationSec = tenths[i] / 10; });
  return { doc: next, fromSec, toSec: targetSec, rescaled: true };
}

/** Translate Zod-style issue dumps and schema jargon into owner-readable text. */
export function humanizeRejection(reason: string): string {
  let text = reason.trim();
  // Unwrap a stringified Zod issues array: [{code, minimum, path, message}, ...]
  const jsonStart = text.indexOf('[');
  const jsonEnd = text.lastIndexOf(']');
  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(text.slice(jsonStart, jsonEnd + 1)) as Array<{ path?: unknown[]; message?: string; minimum?: number; maximum?: number; code?: string; received?: string; expected?: string }>;
      if (Array.isArray(parsed) && parsed.length) {
        const parts = parsed.slice(0, 4).map((issue) => {
          const path = Array.isArray(issue.path) ? issue.path.filter((p) => typeof p === 'string' || typeof p === 'number').join('.') : '';
          const field = path || 'a value';
          if (issue.minimum !== undefined) return `${field} must be at least ${issue.minimum}`;
          if (issue.maximum !== undefined) return `${field} must be at most ${issue.maximum}`;
          if (issue.received === 'null') return `${field} cannot be null; expected ${issue.expected ?? 'a valid value'}`;
          return `${field}: ${issue.message ?? 'invalid value'}`;
        });
        return `The draft had ${parts.length === 1 ? 'an invalid value' : 'invalid values'} — ${parts.join('; ')}. Nothing was applied; ask the agent to correct and retry.`;
      }
    } catch { /* fall through to textual cleanup */ }
  }
  text = text
    .replace(/"code":\s*"[a-z_]+",?/gi, '')
    .replace(/"type":\s*"[a-z]+",?/gi, '')
    .replace(/"inclusive":\s*(true|false),?/gi, '')
    .replace(/"exact":\s*(true|false),?/gi, '')
    .replace(/"minimum":\s*([\d.]+),?/gi, 'minimum $1 ')
    .replace(/"maximum":\s*([\d.]+),?/gi, 'maximum $1 ')
    .replace(/"message":\s*"/gi, '')
    .replace(/"path":\s*\[[^\]]*\]/gi, '')
    .replace(/[{}[\]"]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .trim()
    .replace(/^[,;:\s]+/, '');
  if (/^(Number must be|String must be|Array must)/i.test(text) || text.length < 8) {
    return `The draft had a value out of range (${text || 'unspecified'}). Nothing was applied; ask the agent to correct and retry.`;
  }
  return text.length > 420 ? `${text.slice(0, 417)}…` : text;
}

/**
 * Count beats in an OpenUI program fragment without executing it. Used to
 * decide whether a truncated provider stream carried recoverable complete
 * beats (F2): complete `bN = Beat(...)`/`Scene(...)` statements whose
 * parentheses balance.
 */
/**
 * Owner-facing chat hygiene (v0.08.02): nothing technical reaches the chat —
 * no raw JSON, no Zod issue dumps, no stack lines, no code fences full of
 * payloads. Markdown the model wrote is preserved; only machine payloads are
 * removed or translated (via humanizeRejection). Full fidelity stays in the
 * flight log for diagnostics; chat gets plain language only.
 */
export function sanitizeOwnerText(text: string, preserveExamples = false): string {
  let value = String(text ?? '');
  // Provider failures are never chat copy — not the code, not the JSON body.
  // The full detail belongs in the flight log; chat gets plain language.
  if (!preserveExamples && (/\bprovider_(?:rate_limited|upstream_5xx|quota_exhausted|request_failed|response_not_applied)\b/i.test(value) || /Provider response not applied/i.test(value) || (/\"error\"\s*:/.test(value) && /\b(?:401|402|403|429|500|502|503|504|529)\b/.test(value)))) {
    if (/provider_quota_exhausted|insufficient_quota|\b402\b/i.test(value)) return 'The provider account has exhausted its quota or credits. Check billing in your provider dashboard. No changes were applied.';
    if (/rate_limited|\b429\b|\b529\b/i.test(value)) return 'The provider is rate-limited right now. No changes were applied — give it a moment, or switch provider or model and try again.';
    if (/key_rejected|invalid_api_key|\b(?:401|403)\b/i.test(value)) return 'The provider rejected the API key or permissions. Check the key in BYOK Vault. No changes were applied.';
    if (/upstream_5xx|\b(?:500|502|503|504)\b|unavailable|high demand/i.test(value)) return 'The provider is temporarily unavailable. No changes were applied — try again in a moment, or switch provider or model.';
    if (/output_truncated|output limit/i.test(value)) return 'The provider hit its output limit. No changes were applied — try a smaller, beat-by-beat request.';
    return 'The provider request did not complete. No changes were applied — try again, or switch provider or model.';
  }
  // A whole-message JSON payload is never chat copy.
  const trimmed = value.trim();
  if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && trimmed.length > 2) {
    try { JSON.parse(trimmed); return preserveExamples ? `\`\`\`json\n${trimmed}\n\`\`\`` : 'That draft could not be applied. No changes were made — try again, or ask for a smaller change.'; } catch { /* not pure JSON; continue cleaning */ }
  }
  // Drop machine/example payload fences by default; explicitly requested technical examples are preserved.
  if (!preserveExamples) {
    for (const fence of readMarkdownFences(value).reverse()) {
      const tag = fence.tag.toLowerCase();
      const machine = /^(?:json|openui(?:[-_][\w-]+)?|stage|edit)$/.test(tag) || /\b(?:StudioEdit|VectorEdit|EditBatch|MotionVideo)\s*\(|(?:^|\n)\s*root\s*=/.test(fence.code) || /\{|\[/.test(fence.code) && (!tag || /^(?:text|txt|js|javascript|ts|typescript)$/.test(tag));
      if (machine) value = value.slice(0, fence.start) + value.slice(fence.end);
    }
  }
  // Only translate actual issue dumps; prose containing “Number must be…” remains readable.
  if (!preserveExamples && /"issues"\s*:|"code"\s*:\s*"(?:invalid_type|too_small|too_big|invalid_enum_value|unrecognized_keys)"|(?:^|\n)\s*(?:\[\s*)?\{\s*"code"\s*:|(?:^|\n)\s*Unrecognized key/i.test(value)) value = humanizeRejection(value);
  // Stack-trace lines are never chat copy.
  if (!preserveExamples) value = value.split('\n').filter((line) => !/^\s*at\s+[\w$.]+\s*\(/.test(line)).join('\n');
  // Any remaining inline JSON object spans become words.
  if (!preserveExamples) value = value.replace(/\{[^{}]*"[^{}]*\}/g, 'the details');
  return value.replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000);
}

/**
 * F10 (export 10, entries 1+4): truncation salvage for EditBatch responses.
 * The F2 salvager only understood MotionVideo programs; a truncated EditBatch
 * (the dialect smaller models actually speak) yielded nothing even when
 * several complete StudioEdit statements had already arrived. Extract every
 * statement whose parentheses balance (string-aware, so parens inside JSON
 * text don't count) and rebuild a clean batch from just those.
 */
export function extractCompleteEditStatements(code: string): string[] {
  const statements: string[] = [];
  const re = /(?:StudioEdit|VectorEdit)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    let depth = 0; let inString = false; let escaped = false; let closed = false;
    for (let i = match.index; i < code.length; i += 1) {
      const ch = code[i];
      if (inString) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') inString = false; continue; }
      if (ch === '"') inString = true;
      else if (ch === '(') depth += 1;
      else if (ch === ')') { depth -= 1; if (depth === 0) { statements.push(code.slice(match.index, i + 1)); re.lastIndex = i + 1; closed = true; break; } }
    }
    if (!closed) break; // truncated mid-statement: nothing complete can follow
  }
  return statements;
}

export function buildSalvageBatchCode(statements: string[]): string {
  return `root = EditBatch([${statements.join(',\n')}])`;
}

export function countCompleteBeatStatements(code: string): number {
  const starts = [...code.matchAll(/(?:^|\n)\s*[A-Za-z_$][\w$]*\s*=\s*(?:Beat|Scene)\s*\(/g)];
  let complete = 0;
  for (const match of starts) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    const from = (match.index ?? 0) + match[0].length - 1;
    for (let i = from; i < code.length; i++) {
      const ch = code[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (depth === 0) { complete++; break; } }
    }
  }
  return complete;
}
