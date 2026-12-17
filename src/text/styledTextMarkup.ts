export interface StyledTextRun {
  text: string;
  accent: boolean;
  underline: boolean;
  highlight: boolean;
  strikethrough: boolean;
  /** Milestone B (Phase 5 item 9): native OS text-selection highlight `[[...]]`. */
  selection: boolean;
}

const STYLED_MARKUP = /(==[^=]+==|\[\[[^\]]+\]\]|\*[^*]+\*|~~[^~]+~~|~[^~]+~)/g;

/** Repair a slash that split a single short word, without touching intentional labels or technical paths. */
export function repairBrokenWordSlash(text: string): string {
  const match = /^([A-Za-z]{5,})(\s*)\/(\s*)([A-Za-z]{1,3})$/.exec(text.trim());
  if (!match) return text;
  const [, first, before, after, suffix] = match;
  if (!before && !after && !(first === first.toUpperCase() && suffix === suffix.toUpperCase())) return text;
  if (!/^(?:s|es|ed|er|ly|re|ing|ion|ate|ous|ful|less)$/i.test(suffix)) return text;
  const vowel = (char: string) => /[aeiou]/i.test(char);
  if (vowel(first.slice(-1)) === vowel(suffix[0])) return text;
  return first + suffix;
}

/** Legacy slash line breaks stay intact; escaped and technical slashes stay literal on Stage and export. */
export function splitStyledTextLines(text: string): string[] {
  const raw = repairBrokenWordSlash(String(text ?? ''));
  const lines: string[] = [];
  let line = '';
  for (let index = 0; index < raw.length; index++) {
    const ch = raw[index];
    if (ch === '\\' && raw[index + 1] === '/') { line += '/'; index++; continue; }
    if (ch === '\n' || ch === '\r') { if (ch === '\r' && raw[index + 1] === '\n') index++; lines.push(line); line = ''; continue; }
    if (ch !== '/') { line += ch; continue; }
    const before = raw.slice(0, index), after = raw.slice(index + 1);
    const prev = before.match(/([A-Za-z0-9_.-]+)$/)?.[1] ?? '';
    const next = after.match(/^([A-Za-z0-9_.-]+)/)?.[1] ?? '';
    const endpoint = /^(?:api|v\d+|graphql|rest|https?|www|localhost|users?|photos?|posts?|items?|orders?|products?|auth|login|health|search|status|data|widgets?|requests?|responses?|endpoints?|assets?|files?|docs?)$/i;
    const technical = Boolean(
      (prev && endpoint.test(prev) && next) ||
      (prev && /\.[a-z]{2,}$/i.test(prev) && /\b(?:https?:\/\/|www\.)[^\s]+$/i.test(before) && next) ||
      (prev === '' && next && (index === 0 || /(?:[(:])$/.test(before) || /\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|FETCH|API|HTTP|HTTPS|URL|endpoint|path|route)\s+$/i.test(before))) ||
      (prev && /^(?:v\d+|api|graphql|rest)$/i.test(prev)) ||
      (before.endsWith(':') && after.startsWith('/')) ||
      (before.endsWith('/') && next) ||
      (next && endpoint.test(next) && /\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|FETCH|API|HTTP|HTTPS|URL|endpoint|path|route)\s*$/i.test(before))
    );
    if (technical) line += '/'; else { lines.push(line); line = ''; }
  }
  lines.push(line);
  return lines;
}

/** Retain authored literal slashes when animated characters are re-encoded as rich text. */
export function escapeStyledTextSlashes(line: string): string { return line.replace(/\//g, '\\/'); }

/** Parse one slash-delimited rich-text line while preserving ordinary text and whitespace. */
export function parseStyledTextLine(line: string): StyledTextRun[] {
  return line.replace(/\\\//g, '/').split(STYLED_MARKUP).filter(Boolean).map((part) => {
    const highlight = part.startsWith('==') && part.endsWith('==') && part.length > 4;
    const strikethrough =
      !highlight && part.startsWith('~~') && part.endsWith('~~') && part.length > 4;
    const selection =
      !highlight &&
      !strikethrough &&
      part.startsWith('[[') &&
      part.endsWith(']]') &&
      part.length > 4;
    const accent =
      !highlight &&
      !strikethrough &&
      !selection &&
      part.startsWith('*') &&
      part.endsWith('*') &&
      part.length > 2;
    const underline =
      !highlight &&
      !strikethrough &&
      !selection &&
      part.startsWith('~') &&
      part.endsWith('~') &&
      part.length > 2;
    return {
      text:
        highlight || strikethrough
          ? part.slice(2, -2)
          : selection
            ? part.slice(2, -2)
            : accent || underline
              ? part.slice(1, -1)
              : part,
      accent,
      underline,
      highlight,
      strikethrough,
      selection,
    };
  });
}

/** Remove rich-text delimiters without changing the authored text. */
export function stripStyledTextMarkup(text: string): string {
  return text.replace(/\\\//g, '/').replace(STYLED_MARKUP, (part) => {
    if (part.startsWith('==') || part.startsWith('~~') || part.startsWith('[['))
      return part.slice(2, -2);
    return part.slice(1, -1);
  });
}

/** Return a visible-character prefix while retaining markup wrappers for Stage/export parity. */
export function sliceStyledTextMarkup(text: string, visibleCharacters: number): string {
  let remaining = Math.max(0, Math.floor(visibleCharacters));
  const lines = splitStyledTextLines(text);
  const output: string[] = [];

  for (let index = 0; index < lines.length && remaining > 0; index++) {
    let renderedLine = '';
    for (const run of parseStyledTextLine(lines[index].trim())) {
      if (remaining <= 0) break;
      const shown = run.text.slice(0, remaining);
      if (!shown) continue;
      remaining -= shown.length;
      if (run.highlight) renderedLine += `==${shown}==`;
      else if (run.strikethrough) renderedLine += `~~${shown}~~`;
      else if (run.selection) renderedLine += `[[${shown}]]`;
      else if (run.accent) renderedLine += `*${shown}*`;
      else if (run.underline) renderedLine += `~${shown}~`;
      else renderedLine += shown;
    }
    output.push(renderedLine);
    if (index < lines.length - 1 && remaining > 0) remaining--;
  }

  return output.map(escapeStyledTextSlashes).join('/');
}

/** Split parsed runs into words while retaining token style for staggered and canvas rendering. */
export function tokenizeStyledTextLine(line: string): StyledTextRun[] {
  return parseStyledTextLine(line).flatMap((run) =>
    run.text.split(/(\s+)/).filter(Boolean).map((text) => ({ ...run, text }))
  );
}

export type StyledCharKind = 'plain' | 'accent' | 'underline' | 'highlight' | 'strike' | 'selection';

export interface StyledChar {
  ch: string;
  kind: StyledCharKind;
}

/**
 * Per-character styling for animated entrances (letterWave, scrambleDecode). Each slash-delimited
 * line becomes characters tagged with the markup kind they came from, so animation keeps accents,
 * underlines, highlight pills and selection boxes instead of stripping the markup.
 */
export function styledCharLines(text: string): StyledChar[][] {
  return splitStyledTextLines(text).map((line) =>
    parseStyledTextLine(line.trim()).flatMap((run) => {
      const kind: StyledCharKind = run.highlight
        ? 'highlight'
        : run.strikethrough
          ? 'strike'
          : run.selection
            ? 'selection'
            : run.accent
              ? 'accent'
              : run.underline
                ? 'underline'
                : 'plain';
      return Array.from(run.text).map((ch) => ({ ch, kind }));
    })
  );
}

const MARKUP_DELIMITERS: Record<StyledCharKind, { open: string; close: string }> = {
  plain: { open: '', close: '' },
  accent: { open: '*', close: '*' },
  underline: { open: '~', close: '~' },
  highlight: { open: '==', close: '==' },
  strike: { open: '~~', close: '~~' },
  selection: { open: '[[', close: ']]' },
};

/**
 * Re-encode per-character lines back into rich-text markup. Runs of one kind are wrapped once, so
 * `encodeStyledCharLines(styledCharLines(text))` reproduces `text` for well-formed input.
 */
export function encodeStyledCharLines(lines: StyledChar[][]): string {
  return lines
    .map((line) => {
      let out = '';
      let i = 0;
      while (i < line.length) {
        const kind = line[i].kind;
        let text = '';
        while (i < line.length && line[i].kind === kind) {
          text += line[i].ch;
          i++;
        }
        const delimiter = MARKUP_DELIMITERS[kind];
        out += delimiter.open && text ? `${delimiter.open}${text}${delimiter.close}` : text;
      }
      return escapeStyledTextSlashes(out);
    })
    .join('/');
}

/** Glyph pool for the scramble decode. Single code units only, so indices stay stable. */
export const SCRAMBLE_GLYPHS = '01#X∆%7K9Λ§';

/* Milestone B (Phase 5 item 9): native OS selection style shared by Stage and export. */
export const SELECTION_FILL = 'rgba(37, 99, 235, 0.22)';
export const SELECTION_EDGE = '#2563EB';

/**
 * Deterministic cipher decode shared by Stage and export. Characters left of the decode front are
 * locked; the next eight show scrambled glyphs; the rest are hidden. Spaces keep their place and
 * every visible character keeps its markup kind, so accents, underlines, highlights and
 * selections survive the animation.
 */
export function scrambleDecodeLines(lines: StyledChar[][], progress: number, tickSeed: number): StyledChar[][] {
  const total = lines.reduce((n, line) => n + line.length, 0);
  const dp = Math.min(1, Math.max(0, progress));
  const locked = Math.floor(dp * total);
  let index = 0;
  return lines.map((line) =>
    line.flatMap((char) => {
      const i = index++;
      if (char.ch === ' ') return [char];
      if (i < locked || dp >= 0.995) return [char];
      if (i > locked + 7) return [];
      return [{ ch: SCRAMBLE_GLYPHS[(i * 7 + tickSeed) % SCRAMBLE_GLYPHS.length], kind: char.kind }];
    })
  );
}
