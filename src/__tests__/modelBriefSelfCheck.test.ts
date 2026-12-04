import { describe, expect, it } from 'vitest';
import { applyModelBrief, draftCreativeBrief } from '../ai/creativeBrief';
import { extractModelBriefStatement } from '../ai/modelBrief';
import { buildReviewInstruction, reviewVerdict } from '../ai/beatReview';
import { filterStudioEditsToBeatScope } from '../ai/studioEdits';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { motionDocSchema } from '../types/motionDoc';

const base = () => motionDocSchema.parse({ title: 'Untitled Motion Film', beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, layers: [] }] });
const setBrief = (json: string) => `e01 = StudioEdit("setBrief", [], ${JSON.stringify(json)})\nroot = EditBatch([e01], 1)`;

describe('the model states its own brief (setBrief)', () => {
  it('reads a well-formed statement from a batch', () => {
    const raw = setBrief('{"subject":"A leaf study","visualPlan":"Soft light, visible veins.","skillPack":"clinic-calm"}');
    const { statement, notes } = extractModelBriefStatement(raw);
    expect(statement).toEqual({ subject: 'A leaf study', visualPlan: 'Soft light, visible veins.', skillPack: 'clinic-calm' });
    expect(notes).toEqual([]);
  });

  it('reports an unknown field instead of dropping it silently', () => {
    const { statement, notes } = extractModelBriefStatement(setBrief('{"subject":"A leaf","colour":"red"}'));
    expect(statement?.subject).toBe('A leaf');
    expect(notes.join(' ')).toMatch(/"colour" is not a brief field and was ignored/);
  });

  it('reports a non-string field and a statement with nothing usable', () => {
    const numeric = extractModelBriefStatement(setBrief('{"subject":5}'));
    expect(numeric.statement).toBeUndefined();
    expect(numeric.notes.join(' ')).toMatch(/subject must be a string/);
    expect(numeric.notes.join(' ')).toMatch(/no subject, visualPlan or skillPack/);
  });

  it('reports an unreadable statement and says the brief was not changed', () => {
    const { statement, notes } = extractModelBriefStatement('e01 = StudioEdit("setBrief", [], {"subject":"x"})\nroot = EditBatch([e01], 1)');
    expect(statement).toBeUndefined();
    expect(notes.join(' ')).toMatch(/could not be read, so the brief was not changed/);
  });

  it('is silent when the model never mentions a brief', () => {
    expect(extractModelBriefStatement('root = EditBatch([], 1)')).toEqual({ notes: [] });
  });

  it('is a no-op on the film: the batch compiles and the other edit still applies', () => {
    const code = [
      'e01 = StudioEdit("setBrief", [], "{\\"subject\\":\\"A leaf study\\"}")',
      'e02 = StudioEdit("patchBeat", ["beat-1"], "{\\"durationSec\\":6}")',
      'root = EditBatch([e01, e02], 1)',
    ].join('\n');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base(), isPatch: true });
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    expect(compiled.doc!.beats[0].durationSec).toBe(6);
    expect(compiled.doc!.title).toBe('Untitled Motion Film');
    expect(compiled.telemetry.autoHealed.join(' ')).toMatch(/setBrief updates the creative brief, not the film/);
  });

  it('is never filtered out of a plan-scoped turn', () => {
    const ops = [{ operation: 'setBrief', targetIds: [], options: { subject: 'x' } }];
    const result = filterStudioEditsToBeatScope(ops, base(), { currentBeatId: 'beat-1', allowCreateBeat: false });
    expect(result.operations.map((op) => op.operation)).toEqual(['setBrief']);
    expect(result.filtered).toEqual([]);
  });
});

describe('applying the model brief', () => {
  it('an unknown skill pack is reported and the current style is kept', () => {
    const brief = draftCreativeBrief(base());
    const notes: string[] = [];
    const next = applyModelBrief(brief, base(), { skillPack: 'hologram-pack', subject: 'Leaf' }, notes);
    expect(next.skillPackId).toBe(brief.skillPackId);
    expect(next.subject).toBe('Leaf');
    expect(notes.join(' ')).toMatch(/hologram-pack" is not one of/);
  });

  it('an authored brand kit keeps its own palette when the model picks a pack', () => {
    const doc = base();
    doc.brandKit = { ...doc.brandKit, origin: 'user', accent: '#123456', secondary: '#654321' };
    const next = applyModelBrief(draftCreativeBrief(doc), doc, { skillPack: 'music-expressive' }, []);
    expect(next.skillPackId).toBe('music-expressive');
    expect(next.palette.accent).toBe('#123456');
  });

  it('caps the stated subject and visual plan to the schema limits', () => {
    const next = applyModelBrief(draftCreativeBrief(base()), base(), { subject: 'x'.repeat(400), visualPlan: 'y'.repeat(900) }, []);
    expect(next.subject.length).toBe(160);
    expect(next.visualThesis.length).toBe(500);
  });
});

describe('the self-check pass', () => {
  it('treats a reply with no batch as a confirmation, and a batch as a revision', () => {
    expect(reviewVerdict('')).toBe('ok');
    expect(reviewVerdict('root = EditBatch([e01], 1)')).toBe('revise');
  });

  it('asks about the request and names the one beat to revise', () => {
    const text = buildReviewInstruction({ request: 'Draw me a leaf', subject: 'Leaves', visualPlan: 'Soft light', beatId: 'beat-2' });
    expect(text).toContain('Owner request: Draw me a leaf');
    expect(text).toContain('Beat under review: beat-2');
    expect(text).toContain('revises only beat beat-2');
  });
});
