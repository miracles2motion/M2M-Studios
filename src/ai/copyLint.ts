/**
 * Phase 6 — copy intelligence: deterministic copy-lint for headlines and
 * voiceover lines. Banned slop mirrors the starter-template QA gate
 * (scripts/check-motion-qa.mjs) plus vagueness and filler checks. Findings are
 * reported truthfully in receipts; copy is never silently rewritten.
 */

export const BANNED_COPY_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /\bbuckle up\b/i, reason: 'banned slop phrase "buckle up"' },
  { pattern: /\blet['’]s dive in\b/i, reason: 'banned slop phrase "let\'s dive in"' },
  { pattern: /\bgame[- ]changer\b/i, reason: 'banned slop phrase "game-changer"' },
  { pattern: /\bin today['’]s fast[- ]paced\b/i, reason: 'banned slop opener "in today\'s fast-paced…"' },
  { pattern: /\bunlock the power\b/i, reason: 'banned slop phrase "unlock the power"' },
  { pattern: /\brevolutioni[sz]e\b/i, reason: 'banned slop claim "revolutionize"' },
  { pattern: /\bM2M Studio\b/i, reason: 'product self-reference in owner content' },
  { pattern: /\b(best|leading|top|premier) (solution|platform|service) in (the|our)\b/i, reason: 'unearned superlative claim' },
  { pattern: /\b(amazing|incredible|awesome|fantastic) (new )?(features?|solutions?|products?)\b/i, reason: 'vague hype without specifics' },
  { pattern: /\bstay tuned\b/i, reason: 'filler sign-off "stay tuned"' },
  { pattern: /\bwithout further ado\b/i, reason: 'filler phrase "without further ado"' },
];

export interface CopyIssue { text: string; reason: string }

export function lintCopy(texts: string[]): CopyIssue[] {
  const issues: CopyIssue[] = [];
  for (const raw of texts) {
    const text = (raw ?? '').trim();
    if (!text) continue;
    for (const { pattern, reason } of BANNED_COPY_PATTERNS) {
      if (pattern.test(text)) issues.push({ text: text.slice(0, 90), reason });
    }
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length >= 4 && !/[0-9]/.test(text) && /\b(our|your|we)\b/i.test(text) && !/\b(book|visit|call|learn|join|watch|try|start|meet|see|hear|make|grow|build)\b/i.test(text)) {
      // long, number-free, action-free copy is usually filler — flag once, softly
      if (text.length > 110) issues.push({ text: text.slice(0, 90), reason: 'long line with no concrete action or fact — consider one specific idea' });
    }
  }
  return issues.slice(0, 12);
}
