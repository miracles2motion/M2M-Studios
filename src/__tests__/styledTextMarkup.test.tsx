import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { renderStyledCharRuns, renderStyledTextMarkup, styledCharStyle } from '../stage/StageViewport';
import { encodeStyledCharLines, parseStyledTextLine, scrambleDecodeLines, SCRAMBLE_GLYPHS, sliceStyledTextMarkup, splitStyledTextLines, styledCharLines, stripStyledTextMarkup, tokenizeStyledTextLine } from '../text/styledTextMarkup';

describe('inline rich-text background highlights', () => {
  it('parses ==word== as a background token without changing existing accent and underline marks', () => {
    expect(parseStyledTextLine('Ship ==faster== with *clarity* and ~care~')).toEqual([
      { text: 'Ship ', accent: false, underline: false, highlight: false, strikethrough: false, selection: false },
      { text: 'faster', accent: false, underline: false, highlight: true, strikethrough: false, selection: false },
      { text: ' with ', accent: false, underline: false, highlight: false, strikethrough: false, selection: false },
      { text: 'clarity', accent: true, underline: false, highlight: false, strikethrough: false, selection: false },
      { text: ' and ', accent: false, underline: false, highlight: false, strikethrough: false, selection: false },
      { text: 'care', accent: false, underline: true, highlight: false, strikethrough: false, selection: false },
    ]);
    expect(stripStyledTextMarkup('Ship ==faster== with *clarity* and ~care~')).toBe('Ship faster with clarity and care');
  });

  it('retains highlight styling on word tokens and whitespace for staggered rendering', () => {
    expect(tokenizeStyledTextLine('==long tail== now')).toEqual([
      { text: 'long', accent: false, underline: false, highlight: true, strikethrough: false, selection: false },
      { text: ' ', accent: false, underline: false, highlight: true, strikethrough: false, selection: false },
      { text: 'tail', accent: false, underline: false, highlight: true, strikethrough: false, selection: false },
      { text: ' ', accent: false, underline: false, highlight: false, strikethrough: false, selection: false },
      { text: 'now', accent: false, underline: false, highlight: false, strikethrough: false, selection: false },
    ]);
  });

  it('renders accent pills with contrasting text and removes the == delimiters', () => {
    const html = renderToStaticMarkup(
      <>{renderStyledTextMarkup('Build ==together==', '#84CC16', '#111318')}</>
    );
    expect(html).toContain('background-color:#84CC16');
    expect(html).toContain('color:#111318');
    expect(html).toContain('together');
    expect(html).not.toContain('==');
  });

  it('reveals only visible characters without leaking markup during typewriter playback', () => {
    const html = renderToStaticMarkup(
      <>{renderStyledTextMarkup('Say ==hello==', '#84CC16', '#111318', 9)}</>
    );
    expect(html).toContain('hello');
    expect(html).not.toContain('==');
  });
});

describe('visible-prefix markup slicing (typewriter parity)', () => {
  it('keeps delimiters for partially typed styled runs and never leaks half markers', () => {
    expect(sliceStyledTextMarkup('Say ==hello== now', 6)).toBe('Say ==he==');
    expect(sliceStyledTextMarkup('Say *big* / next', 4)).toBe('Say ');
    expect(sliceStyledTextMarkup('a ~under~ b', 4)).toBe('a ~un~');
  });

  it('counts the line break the same way the Stage renderer does', () => {
    expect(sliceStyledTextMarkup('one / ==two==', 3)).toBe('one');
    expect(sliceStyledTextMarkup('one / ==two==', 5)).toBe('one/==t==');
  });
});

describe('animated rich-text parity (Stage and Canvas share these helpers)', () => {
  const sample = 'Ship ==faster== with *clarity* and ~care~/second ==line==';

  it('per-character lines round-trip back to the authored markup', () => {
    expect(encodeStyledCharLines(styledCharLines(sample))).toBe(sample);
    // Lines are trimmed around '/', matching the static renderer.
    expect(encodeStyledCharLines(styledCharLines('plain / two'))).toBe('plain/two');
  });

  it('tags every character with the markup kind it came from', () => {
    const [first, second] = styledCharLines(sample);
    expect(first.filter((c) => c.kind === 'highlight').map((c) => c.ch).join('')).toBe('faster');
    expect(first.filter((c) => c.kind === 'accent').map((c) => c.ch).join('')).toBe('clarity');
    expect(first.filter((c) => c.kind === 'underline').map((c) => c.ch).join('')).toBe('care');
    expect(second.every((c) => c.ch === ' ' || c.kind === 'plain' || c.kind === 'highlight')).toBe(true);
  });

  it('scramble decode is complete at progress 1 and locks the prefix as the front advances', () => {
    const lines = styledCharLines(sample);
    expect(encodeStyledCharLines(scrambleDecodeLines(lines, 1, 3))).toBe(sample);
    const mid = scrambleDecodeLines(lines, 0.5, 3);
    const flat = mid.flat();
    const original = lines.flat();
    const locked = Math.floor(0.5 * original.length);
    for (let i = 0; i < locked; i++) expect(flat[i]).toEqual(original[i]);
    // Glyphs keep their markup kind, so an underlined or highlighted glyph stays styled mid-decode.
    const scrambled = flat.slice(locked, locked + 8).filter((c) => c.ch !== ' ');
    for (const c of scrambled) expect(SCRAMBLE_GLYPHS).toContain(c.ch);
  });

  it('scramble output re-encodes as valid markup for the same frame in Stage and Canvas', () => {
    const encoded = encodeStyledCharLines(scrambleDecodeLines(styledCharLines(sample), 0.4, 11));
    // Highlight, accent and underline runs survive as delimiters, and the parser reads them back.
    expect(parseStyledTextLine(encoded.split('/')[0]).some((run) => run.highlight)).toBe(true);
    expect(encoded.includes('==')).toBe(true);
  });

  it('highlight runs render one accent pill with contrast-safe text while characters keep their span', () => {
    const [line] = styledCharLines('==go fast==');
    const html = renderToStaticMarkup(
      <>{renderStyledCharRuns(line, 0, '#ffd166', '#111318', (c, idx, style) => <span key={idx} style={style}>{c.ch}</span>)}</>
    );
    expect(html.match(/background-color:#ffd166/g)).toHaveLength(1);
    expect(html.match(/display:inline-block;white-space:nowrap/g)).toHaveLength(2);
    expect(html.replace(/<[^>]+>/g, '')).toBe('go fast');
    expect(styledCharStyle('underline', '#00ff00', '#111318')).toMatchObject({ textDecoration: 'underline' });
    expect(styledCharStyle('accent', '#00ff00', '#111318')).toMatchObject({ color: '#00ff00' });
  });
});


describe('explicit line breaks and literal technical slashes', () => {
  it('preserves legacy slash separators, newlines and leading slash heuristics', () => {
    expect(splitStyledTextLines('Hello/World')).toEqual(['Hello', 'World']);
    expect(splitStyledTextLines('Hello /World')).toEqual(['Hello ', 'World']);
    expect(splitStyledTextLines('one / two\nthree\rfour')).toEqual(['one ', ' two', 'three', 'four']);
    expect(splitStyledTextLines('GET /photos')).toEqual(['GET /photos']);
  });

  it('preserves escaped slashes and technical paths across line splitting, markup and animation', () => {
    const escaped = 'and\\/or';
    expect(splitStyledTextLines(escaped)).toEqual(['and/or']);
    expect(stripStyledTextMarkup(escaped)).toBe('and/or');
    expect(styledCharLines(escaped).flat().map((c) => c.ch).join('')).toBe('and/or');
    expect(sliceStyledTextMarkup(escaped, 6)).toBe('and\\/or');
    expect(splitStyledTextLines(sliceStyledTextMarkup(escaped, 6))).toEqual(['and/or']);
    expect(splitStyledTextLines('/api/v1/users')).toEqual(['/api/v1/users']);
    expect(splitStyledTextLines('https://example.com/api/users')).toEqual(['https://example.com/api/users']);
    expect(styledCharLines('https://example.com/api/users').flat().map((c) => c.ch).join('')).toBe('https://example.com/api/users');
    expect(encodeStyledCharLines(scrambleDecodeLines(styledCharLines(escaped), 1, 4))).toBe('and\\/or');
  });
});
