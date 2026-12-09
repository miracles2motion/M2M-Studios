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

/** Parse one slash-delimited rich-text line while preserving ordinary text and whitespace. */
export function parseStyledTextLine(line: string): StyledTextRun[] {
  return line.split(STYLED_MARKUP).filter(Boolean).map((part) => {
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
  return text.replace(STYLED_MARKUP, (part) => {
    if (part.startsWith('==') || part.startsWith('~~') || part.startsWith('[['))
      return part.slice(2, -2);
    return part.slice(1, -1);
  });
}

/** Return a visible-character prefix while retaining markup wrappers for Stage/export parity. */
export function sliceStyledTextMarkup(text: string, visibleCharacters: number): string {
  let remaining = Math.max(0, Math.floor(visibleCharacters));
  const lines = text.split('/');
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

  return output.join('/');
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
  return text.split('/').map((line) =>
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
      return out;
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
