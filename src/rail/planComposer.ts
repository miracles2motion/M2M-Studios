/**
 * Phase 2.5 Plan composer + status card — pure helpers (no React, no store).
 * Queue CONSUMPTION at beat boundaries is Phase 3; this module only classifies.
 */

/** Stop-words that halt a Plan-mode build mid-flight. */
export const BUILD_STOP_WORD_RE = /\b(stop|halt|cancel|abort|pause)\b/i;
/** Negation guard ("don't stop", curly apostrophe included). */
export const BUILD_STOP_NEGATION_RE = /\bdo\s+not\s+(stop|halt|cancel|abort|pause)\b|\bdon[’']?t\s+(stop|halt|cancel|abort|pause)\b/i;

export function isBuildStopWord(text: string): boolean {
  const normalized = text.replace(/[’]/g, "'");
  return BUILD_STOP_WORD_RE.test(normalized) && !BUILD_STOP_NEGATION_RE.test(normalized);
}

/** Progress questions get a local counts ack (no provider turn, no queue). */
const BUILD_PROGRESS_RE = /\bhow (much (left|longer|long)|long (left|to go|more)|far along)\b|\bwhat beat\b|\bwhich beat\b|\bprogress\b|\bhow[’']?s it (going|coming)\b/i;

export function isBuildProgressQuestion(text: string): boolean {
  return BUILD_PROGRESS_RE.test(text.replace(/[’]/g, "'"));
}

export type QueuedConcernCategory = 'cat2' | 'cat3' | 'cat4';

const STRUCTURAL_RE =
  /\bbrand\b|\bskill\b|\bcolou?r\b|\bpalette\b|\btypography\b|\brestructure\b|(?:\b(?:add|remove|reorder|delete)\b.{0,24}\bbeat\b)|(?:\bbeat\b.{0,24}\b(?:add|remove|reorder|delete)\b)/i;
const CURRENT_BEAT_RE = /\bbeat\s*\d+\b|\b(?:this|current)\s+beat\b/i;
const BEAT_NUMBER_RE = /\bbeat\s*(\d+)\b/i;

/**
 * Cat4 = structural (brand/skill/palette/beat add-remove-reorder…),
 * Cat3 = references the current/numbered beat, Cat2 = everything else.
 * beatN = parsed beat number, else the currently-building beat, else null.
 */
export function classifyQueuedMessage(
  text: string,
  buildingBeatN?: number | null
): { category: QueuedConcernCategory; beatN: number | null } {
  const refMatch = BEAT_NUMBER_RE.exec(text);
  const refN = refMatch ? Number.parseInt(refMatch[1], 10) : null;
  const fallback = buildingBeatN ?? null;
  if (STRUCTURAL_RE.test(text)) return { category: 'cat4', beatN: refN ?? fallback };
  if (CURRENT_BEAT_RE.test(text)) return { category: 'cat3', beatN: refN ?? fallback };
  return { category: 'cat2', beatN: fallback };
}

/**
 * Short display label for the composer provider pill. Rule:
 * 1. A discovered/enriched human label wins, with any trailing "(domain)"
 *    parenthetical stripped ("Muse Ember 1.1 (api.meta.ai)" → "Muse Ember 1.1").
 * 2. Otherwise prettify the raw id: drop any "provider/" prefix, split on
 *    -/_ , capitalise words, collapse a trailing run of numeric tokens into
 *    a dotted version ("claude-sonnet-4-5" → "Claude Sonnet 4.5",
 *    "muse-ember-1.1" → "Muse Ember 1.1"), and hyphen-join GPT versions
 *    ("gpt-5" → "GPT-5"). The full id/provider/effort belong in title/aria.
 */
export function shortModelLabel(modelId: string, discoveredLabel?: string | null): string {
  const cleaned = (discoveredLabel ?? '').replace(/\s*\([^()]*\)\s*$/, '').trim();
  if (cleaned && cleaned !== modelId && /[A-Z ]/.test(cleaned)) return cleaned;
  const bare = (modelId.split('/').pop() ?? modelId).trim();
  if (!bare) return 'AI Key';
  const tokens = bare.split(/[-_]+/).filter(Boolean);
  if (!tokens.length) return bare;
  const isNum = (t: string) => /^\d+(\.\d+)?$/.test(t);
  let version = '';
  while (tokens.length > 1 && isNum(tokens[tokens.length - 1])) {
    const num = tokens.pop()!;
    version = version ? `${num}.${version}` : num;
  }
  const words = tokens.map((t) => (/^gpt$/i.test(t) ? 'GPT' : t.charAt(0).toUpperCase() + t.slice(1)));
  const head = words.join(' ');
  if (!version) return head;
  return words[0] === 'GPT' ? `${head}-${version}` : `${head} ${version}`;
}

/** Explicit drafting intent: plan keywords, or a creation verb + film object with a specific subject. Bare creation verbs with no subject ("build a film", "make something") are conversation-only. */
export function isExplicitPlanIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  if (/\b(plan|draft|blueprint|storyboard)\b/.test(t)) return true;
  if (isBareCreationIntent(t)) return false;
  return /\b(create|make|build|generate)\b[^.!?]{0,60}\b(film|video|ad|clip|explainer|reel|movie|animation|project)\b/.test(t)
    || /^(create|make|build|generate)\b/.test(t) && /\b(30s|60s|\d+\s*(s|sec|second|beat|beats))\b/.test(t);
}

/**
 * Bare creation intent: a creation verb + film noun with no specific subject/topic.
 * "build a film" → bare (no topic). "build a film about APIs" → not bare (has topic).
 */
export function isBareCreationIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!/^(create|make|build|generate)\b/.test(t)) return false;
  if (!/\b(film|video|ad|clip|explainer|reel|movie|animation|project)\b/.test(t)) return false;
  const hasTopic = /\b(?:about|for|on|with|regarding|topic|subject|theme|story|narrative|concept|idea|based on|inspired by|called|titled|named|describing|explaining|using)\b/.test(t);
  if (hasTopic) return false;
  const filmNounMatch = t.match(/\b(film|video|ad|clip|explainer|reel|movie|animation|project)\b/);
  if (!filmNounMatch) return true;
  const afterFilm = t.slice(filmNounMatch.index! + filmNounMatch[0].length).trim();
  return !afterFilm || /^(?:please|now|today|soon|later|tonight|right\s*now|already)\s*$/.test(afterFilm);
}

/** Interrogative shape: ends with "?" or opens with a question word. */
export function isInterrogative(text: string): boolean {
  const t = text.trim().toLowerCase();
  return /\?$/.test(t) || /^(so|what|how|why|can|could|is|are|do|should|when)\b/.test(t);
}

/**
 * Short, anchored handover intent ("approve", "build it", "go ahead"…).
 * Conservative: the whole trimmed message must be the intent — longer
 * messages containing these words are normal chat. A match NEVER builds;
 * it only opens the Agreements drawer.
 */
export function isHandoverIntent(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[!.\s]+$/, '');
  if (!t || t.length > 40) return false;
  return /^(approve( the plan)?|handover|hand over|build it|go ahead|start building)$/.test(t);
}

export type AspectRatioValue = '9:16' | '16:9' | '1:1' | '4:5' | '5:4' | '4:3';

const ASPECT_WORDS: Array<[RegExp, AspectRatioValue]> = [
  [/\b(vertical|portrait|reels?|tiktok)\b/i, '9:16'],
  [/\b(widescreen|landscape|horizontal|wide)\b/i, '16:9'],
  [/\b(square|1:1)\b/i, '1:1'],
  [/\b4:5\b/, '4:5'],
  [/\b5:4\b/, '5:4'],
  [/\b4:3\b/, '4:3'],
];

export function isStandaloneOrientationIntent(text: string): boolean {
  const t = text.trim();
  if (!aspectFromOrientationText(t)) return false;
  if (/^(?:please\s+)?(?:make|set|switch|change)\s+(?:the|my|this|that|it)\s+(?:film|video|project|canvas|stage)\s+(?:to\s+)?(?:9:16|16:9|1:1|4:5|5:4|4:3|vertical|portrait|widescreen|landscape|horizontal|square)(?:\s+please)?[.!?]*$/i.test(t)) return true;
  if (/\b(?:film|video|project|explainer|reel|movie|animation|story|storyboard|presentation)\b/i.test(t) && /\b(?:create|make|build|draft|plan|generate|produce|design|explaining|about|on|for)\b/i.test(t) && !/^(?:please\s+)?(?:make|set|switch|change)\s+(?:the|my|this|that|it)\s+(?:film|video|project|canvas|stage)\s+(?:to\s+)?(?:9:16|16:9|1:1|4:5|5:4|4:3|vertical|portrait|widescreen|landscape|horizontal|square)(?:\s+please)?[.!?]*$/i.test(t)) return false;
  return /^(?:(?:please\s+)?(?:make|set|switch|change)(?:\s+(?:the|my|this|that|it|canvas|stage|aspect(?:\s+ratio)?|orientation|format|to))*)?\s*(?:9:16|16:9|1:1|4:5|5:4|4:3|vertical|portrait|widescreen|landscape|horizontal|square|reels?|tiktok)(?:\s+(?:please|mode|format|orientation|aspect(?:\s+ratio)?))?[.!?]*$/i.test(t) || /\b(?:set|switch|change)\s+(?:the\s+)?(?:canvas|stage|aspect(?:\s+ratio)?|orientation|format)\b/i.test(t) && !/\b(?:film|video|project|explainer|reel|movie|animation)\b/i.test(t);
}

/** Orientation intent in chat ("make it vertical") → an existing aspect value, or null. Pure. */
export function aspectFromOrientationText(text: string): AspectRatioValue | null {
  const explicit = /\b(9:16|16:9|1:1|4:5|5:4|4:3)\b/.exec(text);
  if (explicit) return explicit[1] as AspectRatioValue;
  for (const [re, value] of ASPECT_WORDS) if (re.test(text)) return value;
  return null;
}

/** Greeting shows only before any user/agent rail entry exists (system seed ignored). */
export function hasConversationEntries(rail: Array<{ role: string }>): boolean {
  return rail.some((entry) => entry.role === 'user' || entry.role === 'agent');
}

/**
 * Parse a scoped beat number from a revision instruction.
 * Returns the beat number if the user explicitly scoped a revision to a specific beat,
 * or null if the revision is unscoped (affects all beats).
 * Patterns: "beat 8", "beat eight", "only beat 3", "just beat 5", "change beat 2's narration"
 */
export function parseScopedBeat(text: string): number | null {
  const m = text.match(/\b(?:only|just|scoped\s+to|change\s+(?:the\s+)?beat|beat\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten))\b/i);
  if (!m) return null;
  const numMatch = text.match(/\b(?:beat\s*)?(\d{1,3})\b/i);
  if (!numMatch) return null;
  const n = Number.parseInt(numMatch[1], 10);
  return n >= 1 && n <= 128 ? n : null;
}

/** Static empty-Plan greeting (owner-chosen; no time-of-day variation). */
export function greetingText(): string {
  return "Let's create something";
}

/** @deprecated Kept as a compatibility alias; ignores the hour. */
export function greetingForHour(_hour: number): string {
  return greetingText();
}
