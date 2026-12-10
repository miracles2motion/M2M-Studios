import { describe, expect, it } from 'vitest';
import { compileOpenUILangToDoc, buildMotionStageSystemPrompt, GOLD_EXAMPLES } from '../openui/motionStageLibrary';
import { buildJudgeRevisionInstruction, describeChangedBeatsForJudge, judgeFixPolicy } from '../ai/designJudge';
import { motionDocSchema, type CreativeBrief } from '../types/motionDoc';

/**
 * Fix 1: few-shot gold examples in the system prompt must be valid, compiling
 * transactions (a broken example teaches broken syntax at scale).
 * Fix 2: the auto judge-gate helpers must scope descriptions and revisions
 * to the changed beat only, and never loop (bounded policy).
 */

const base = () =>
  motionDocSchema.parse({
    title: 'Untitled Motion Film',
    beats: [
      {
        id: 'b1',
        role: 'hook',
        durationSec: 5,
        displayName: 'Beat 1',
        layers: [{ id: 'b1-title', kind: 'text', name: 'Title', x: 50, y: 20, widthPct: 80, text: 'Old title' }],
      },
      { id: 'b2', role: 'mechanism', durationSec: 5, displayName: 'Beat 2', layers: [] },
    ],
  });

/** Gold examples declare `EditBatch([...], 1)` — compile them against a single-beat base. */
const singleBeatBase = () =>
  motionDocSchema.parse({
    title: 'Untitled Motion Film',
    beats: [
      {
        id: 'b1',
        role: 'hook',
        durationSec: 5,
        displayName: 'Beat 1',
        layers: [{ id: 'b1-title', kind: 'text', name: 'Title', x: 50, y: 20, widthPct: 80, text: 'Old title' }],
      },
    ],
  });

const brief: CreativeBrief = {
  subjectKind: 'finance',
  subject: 'Savings app',
  audience: 'everyone',
  visualThesis: 'Calm money growth',
  skillPackId: '',
  palette: { accent: '#6A3FD0', secondary: '#2BB8E6', ink: '#0B0D14', paper: '#F6F5F0', stage: '#090B12' },
  backgroundFamily: 'obsidianInk',
  typePairing: { display: '', body: '' },
  illustrationStyle: 'flat-spot',
  seed: 1,
  banList: [],
  positiveRules: [],
  updatedAt: 0,
};

describe('Fix 1 — GOLD_EXAMPLES are valid compiling transactions', () => {
  it('exports exactly the two gold examples and the prompt contains them verbatim', () => {
    expect(GOLD_EXAMPLES).toHaveLength(2);
    expect(GOLD_EXAMPLES[0]).toContain('GOLD EDIT BATCH');
    expect(GOLD_EXAMPLES[1]).toContain('GOLD PATCH');
    const prompt = buildMotionStageSystemPrompt({ editMode: true, currentOpenUiProgram: '{}', lockedSummary: [], withGoldExamples: true });
    for (const ex of GOLD_EXAMPLES) expect(prompt).toContain(ex);
    // Opt-in: the compact turn's prompt excludes them so it stays inside budget.
    const compact = buildMotionStageSystemPrompt({ editMode: true, currentOpenUiProgram: '{}', lockedSummary: [] });
    for (const ex of GOLD_EXAMPLES) expect(compact).not.toContain(ex);
  });

  it('gold edit batch compiles against a single-beat base and lands its layers on b1', () => {
    const code = GOLD_EXAMPLES[0].split('\n').filter((l) => /^[a-z]+\d+ = StudioEdit|^root =/.test(l)).join('\n');
    const fresh = motionDocSchema.parse({ title: 'Untitled Motion Film', beats: [{ id: 'b1', role: 'hook', durationSec: 5, displayName: 'Beat 1', layers: [] }] });
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: fresh, isPatch: true });
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    const doc = compiled.doc!;
const beat1 = doc.beats.find((b) => b.id === 'b1')!;
    const ids = beat1.layers.map((l) => l.id);
    for (const id of ['b1-bg', 'b1-sun', 'b1-hills', 'b1-title', 'b1-caption']) expect(ids).toContain(id);
    expect(beat1.voiceoverLine).toContain('morning light');
    // Sun carries the living pulse modifier from the example.
    expect(beat1.layers.find((l) => l.id === 'b1-sun')!.motionModifiers?.length).toBeGreaterThan(0);
    // The batch touched only the one beat it declared.
    expect(doc.beats).toHaveLength(1);
  });

  it('gold patch compiles and only touches the title layer fields it names', () => {
    const code = GOLD_EXAMPLES[1].split('\n').filter((l) => /^[a-z]+\d+ = StudioEdit|^root =/.test(l)).join('\n');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: singleBeatBase(), isPatch: true });
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    const doc = compiled.doc!;
    const title = doc.beats.find((b) => b.id === 'b1')!.layers.find((l) => l.id === 'b1-title')!;
    expect(title.text).toContain('revised');
    expect(doc.beats.find((b) => b.id === 'b1')!.durationSec).toBe(5);
    expect(doc.beats).toHaveLength(1);
  });
});

describe('Fix 2 — judge-gate helpers are scoped and bounded', () => {
  it('describes only beats containing changed layers', () => {
    const doc = base();
    const descs = describeChangedBeatsForJudge(doc, ['b1-title']);
    expect(descs).toHaveLength(1);
    expect(descs[0]).toContain('Old title');
    expect(describeChangedBeatsForJudge(doc, ['nope'])).toEqual([]);
    expect(describeChangedBeatsForJudge(doc, [])).toEqual([]);
  });

  it('revision instruction names the score, the guess, the concrete issues and the single beat', () => {
    const req = buildJudgeRevisionInstruction(
      { score: 4, subjectGuess: 'a lamp', issues: ['Title overlaps the sun disc', 'No visual hierarchy'] },
      'b1',
    );
    expect(req.score).toBe(4);
    expect(req.subjectGuess).toBe('a lamp');
    expect(req.instruction).toContain('4/10');
    expect(req.instruction).toContain('Title overlaps the sun disc');
    expect(req.instruction).toContain('b1');
    expect(req.instruction).toContain('EditBatch');
  });

  it('revision instruction falls back to a concrete issue when the judge listed none', () => {
    const req = buildJudgeRevisionInstruction({ score: 3, subjectGuess: '', issues: [] }, 'b9');
    expect(req.instruction).toContain('generic');
    expect(req.instruction).toContain('b9');
  });

  it('bounded policy: pass accepts, fail revises once/twice then asks the owner (never loops)', () => {
    expect(judgeFixPolicy(0, { score: 9, subjectGuess: 'savings and investing app', issues: [] }, 'finance')).toBe('accept');
    expect(judgeFixPolicy(0, { score: 4, subjectGuess: 'a lamp', issues: ['x'] }, 'finance')).toBe('revise');
    expect(judgeFixPolicy(1, { score: 4, subjectGuess: 'a lamp', issues: ['x'] }, 'finance')).toBe('revise');
    expect(judgeFixPolicy(2, { score: 4, subjectGuess: 'a lamp', issues: ['x'] }, 'finance')).toBe('ask-owner');
    expect(judgeFixPolicy(0, null, 'finance')).toBe('revise');
    // High score but wrong subject guess must NOT pass.
    expect(judgeFixPolicy(0, { score: 9, subjectGuess: 'a lamp product', issues: [] }, 'finance')).toBe('revise');
  });

  it('descriptions carry no project title (judge blindness)', () => {
    const descs = describeChangedBeatsForJudge(base(), ['b1-title']);
    expect(descs.join('\n')).not.toContain('Untitled Motion Film');
  });
});

void brief;
