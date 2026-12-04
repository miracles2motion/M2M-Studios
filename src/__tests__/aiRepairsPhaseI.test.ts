import { describe, expect, it } from 'vitest';
import { applyStudioEdits, parseStudioEditOptions, repairStrayClosers } from '../ai/studioEdits';
import { compileOpenUILangToDoc, healEditBatchStringEscapes } from '../openui/motionStageLibrary';
import { motionDocSchema } from '../types/motionDoc';

// Reduced from the export "untitled-motion-film.project (16).json": the four patch requests that were
// rejected for an unknown property, a stray brace, an extra argument and a repeated layer ID.
const base = () => motionDocSchema.parse({ title: 'Untitled Motion Film', beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, layers: [] }] });
const stmt = (id: string, operation: string, targets: unknown, options: unknown) =>
  `${id} = StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targets)}, ${JSON.stringify(JSON.stringify(options))})`;

describe('unknown property names are dropped with a note, never silently', () => {
  it('a beat patch with "id" applies its real fields and reports "id"', () => {
    const notes: string[] = [];
    const next = applyStudioEdits(base(), [{ operation: 'patchBeat', targetIds: ['beat-1'], options: { id: 'beat-1', durationSec: 5 } }], undefined, notes);
    expect(next.beats[0].durationSec).toBe(5);
    expect(notes.some((n) => /"id" is not a property and was ignored/.test(n))).toBe(true);
  });

  it('a project patch with "locks" and "brand" applies the valid fields and reports both', () => {
    const notes: string[] = [];
    const next = applyStudioEdits(base(), [{ operation: 'patchProject', targetIds: [], options: { patch: { title: 'Kept', locks: ['beat-1'], brand: 'Acme' } } }], undefined, notes);
    expect(next.title).toBe('Kept');
    expect(notes.join(' ')).toMatch(/"locks" is not a property/);
    expect(notes.join(' ')).toMatch(/"brand" is not a property/);
  });

  it('a key beside "patch" is reported, not silently dropped', () => {
    const notes: string[] = [];
    const next = applyStudioEdits(base(), [{ operation: 'patchProject', targetIds: [], options: { locks: ['beat-1'], patch: { title: 'Kept' } } }], undefined, notes);
    expect(next.title).toBe('Kept');
    expect(notes.join(' ')).toMatch(/"locks" sits beside "patch" and was ignored/);
  });

  it('prototype keys still throw', () => {
    expect(() => applyStudioEdits(base(), [{ operation: 'patchBeat', targetIds: ['beat-1'], options: JSON.parse('{"constructor":{"x":1}}') }])).toThrow(/Unsupported property: constructor/);
  });
});

describe('stray closing braces before a sibling key', () => {
  // Shape copied from the export: the layer's object closes one brace early, so "groupId" sits outside it.
  // The layer closes after its stroke object and again before "groupId": one stray closer.
  const broken = '{"layers":[{"id":"a","stroke":{"width":2}},"groupId":"g1"},{"id":"b"}]}';

  it('repairStrayClosers removes exactly the stray closer and reports how many', () => {
    const fixed = repairStrayClosers(broken);
    expect(fixed).not.toBeNull();
    expect(fixed!.removed).toBe(1);
    expect(JSON.parse(fixed!.text).layers[0]).toEqual({ id: 'a', stroke: { width: 2 }, groupId: 'g1' });
  });

  it('parseStudioEditOptions heals and reports the repair', () => {
    const parsed = parseStudioEditOptions(broken);
    expect(parsed.healed).toBe(true);
    expect(parsed.strayClosers).toBe(1);
    expect(parsed.options.layers[0].groupId).toBe('g1');
    expect(parsed.options.layers[1]).toEqual({ id: 'b' });
  });

  it('valid JSON is untouched, and an unrelated syntax error is not "repaired" into something else', () => {
    expect(repairStrayClosers('{"a":1}')).toBeNull();
    expect(repairStrayClosers('{"a":1 "b":2}')).toBeNull();
  });
});

describe('extra StudioEdit arguments and repeated layer IDs', () => {
  it('a fourth argument is dropped and reported, and the batch compiles', () => {
    const code = [
      stmt('e01', 'patchBeat', ['beat-1'], { durationSec: 6 }).replace(/\)$/, ', 5)'),
      'root = EditBatch([e01], 1)',
    ].join('\n');
    const healed = healEditBatchStringEscapes(code);
    expect(healed).not.toMatch(/, 5\)/);
    const notes: string[] = [];
    healEditBatchStringEscapes(code, notes);
    expect(notes.join(' ')).toMatch(/extra argument 5 was removed/);
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base(), isPatch: true });
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    expect(compiled.doc!.beats[0].durationSec).toBe(6);
    expect(compiled.telemetry.autoHealed.join(' ')).toMatch(/extra argument 5 was removed/);
  });

  it('a repeated layer ID keeps both layers, renames the second, and reports it', () => {
    const layer = (id: string) => ({ id, kind: 'text', name: id, x: 8, y: 20, widthPct: 84, heightPct: 12, text: 'Hello', fontSize: 40, fontWeight: 700, color: '#222222' });
    const notes: string[] = [];
    const doc = applyStudioEdits(base(), [{ operation: 'createFilm', targetIds: [], options: { beats: [
      { id: 'beat-1', role: 'hook', durationSec: 3, layers: [layer('dup'), layer('dup')] },
    ] } }], undefined, notes);
    const ids = doc.beats.flatMap((b) => b.layers.map((l) => l.id));
    expect(ids).toEqual(['dup', 'dup-2']);
    expect(notes.join(' ')).toMatch(/layer ID "dup" was used twice.*renamed "dup-2"/);
  });
});
