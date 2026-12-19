/**
 * Plan-UI copy leak filter (proposal Part 4.2, v0.13.0). Shared by the
 * sanitizer (blocking) and the geometry audit (advisory) — kept in its own
 * module so neither imports the other.
 */

/** Plan-mode workflow chrome that must never ship as film copy. */
export const PLAN_UI_LEAK_PHRASES: readonly string[] = [
  'APPROVE TO BUILD',
  'END OF PLAN',
  'Reject to revise',
  'Approve this plan',
  'Approve to build',
  'REJECT TO REVISE',
  'APPROVE THIS PLAN',
];

const PLAN_UI_LEAK_RE = new RegExp(
  PLAN_UI_LEAK_PHRASES.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
  'i',
);

/** Returns the matched leak phrase, or null when the copy is clean. */
export function findPlanUiCopyLeaks(text: string | undefined): string | null {
  if (!text) return null;
  const match = text.match(PLAN_UI_LEAK_RE);
  return match ? match[0] : null;
}

/**
 * Remove every Plan-UI phrase from a copy string (blocking sanitizer path).
 * Layout/layer is never touched — only the workflow chrome text, so the film
 * ships with zero leaks (Gate 2/5). Returns the cleaned copy + removed phrases.
 */
export function scrubPlanUiCopy(text: string | undefined): { text: string; removed: string[] } {
  if (!text) return { text: text ?? '', removed: [] };
  let out = text;
  const removed: string[] = [];
  for (let guard = 0; guard < 12; guard += 1) {
    const leak = findPlanUiCopyLeaks(out);
    if (!leak) break;
    removed.push(leak);
    out = out.replace(new RegExp(PLAN_UI_LEAK_RE.source, 'i'), '');
  }
  out = out
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[\s·•-]+/, '')
    .replace(/[\s·•-]+$/, '')
    .trim();
  return { text: out, removed };
}
