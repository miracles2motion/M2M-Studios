import { parseStudioEditOptions } from './studioEdits';
import type { ModelBriefStatement } from './creativeBrief';

/**
 * Reads the model's own brief statement: StudioEdit("setBrief", [], "{\"subject\":…,\"visualPlan\":…,\"skillPack\":…}").
 * Nothing is inferred from the owner's words. Every problem is returned as a note so the rail can report it.
 */
const SET_BRIEF = /StudioEdit\(\s*"setBrief"\s*,\s*\[[^\]]*\]\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)/g;
const FIELDS = new Set(['subject', 'visualPlan', 'skillPack']);

export interface ExtractedBriefStatement { statement?: ModelBriefStatement; notes: string[] }

export function extractModelBriefStatement(rawText: string): ExtractedBriefStatement {
  const notes: string[] = [];
  const matches = [...rawText.matchAll(SET_BRIEF)];
  if (!matches.length) {
    if (/setBrief/.test(rawText)) notes.push('The setBrief statement could not be read, so the brief was not changed. Write it as StudioEdit("setBrief", [], "{...}") with a JSON string.');
    return { notes };
  }
  if (matches.length > 1) notes.push(`${matches.length} setBrief statements were sent; the last one was applied.`);
  const body = matches[matches.length - 1][1];
  let options: Record<string, unknown>;
  try {
    const unescaped = JSON.parse(`"${body}"`) as string;
    const parsed = parseStudioEditOptions(unescaped);
    options = parsed.options;
    if (parsed.healed) notes.push('The setBrief options had a malformed JSON detail and were repaired.');
  } catch {
    notes.push('The setBrief options were not valid JSON, so the brief was not changed.');
    return { notes };
  }
  for (const key of Object.keys(options)) if (!FIELDS.has(key)) notes.push(`setBrief: "${key}" is not a brief field and was ignored. Use subject, visualPlan or skillPack.`);
  const text = (value: unknown, field: string): string | undefined => {
    if (value === undefined) return undefined;
    if (typeof value === 'string') return value.trim();
    notes.push(`setBrief: ${field} must be a string and was ignored.`);
    return undefined;
  };
  const statement: ModelBriefStatement = { subject: text(options.subject, 'subject'), visualPlan: text(options.visualPlan, 'visualPlan'), skillPack: text(options.skillPack, 'skillPack') };
  if (!statement.subject && !statement.visualPlan && !statement.skillPack) {
    notes.push('setBrief had no subject, visualPlan or skillPack, so the brief was not changed.');
    return { notes };
  }
  return { statement, notes };
}
