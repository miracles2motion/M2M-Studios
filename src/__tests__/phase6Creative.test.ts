import { describe, expect, it } from 'vitest';
import { applyModelBrief, briefCopyIssues, draftCreativeBrief, enforceBriefTokens, formatCreativeBrief } from '../ai/creativeBrief';
import { CREATIVE_SKILLS, dealBackground, dealCompositionShell, dealIllustration, dealMoment, scoreDesign, tokenConformance } from '../ai/designDealers';
import { buildBlindJudgeRequest, judgeFixPolicy, judgePasses, parseJudgeVerdict, runBlindJudge } from '../ai/designJudge';
import { lintCopy } from '../ai/copyLint';
import { createCreativeLabFixture } from '../stage/creativeLabFixture';
import { buildTruncationRetryPrompt } from '../rail/AgentRailPanel';
import { describeSoundPlan, ensureSoundPlan } from '../ai/soundPlan';
import { buildCoDirectorSystemPrompt } from '../ai/coDirectorBrain';
import { M2M_ENGINE_VERSION } from '../version';
import { createStarterProjectRecord } from '../data/starterProjects';
import { buildProjectJsonExport, importProjectJson } from '../export/projectJson';
import { motionDocSchema } from '../types/motionDoc';

const docFor = (title: string) => motionDocSchema.parse({
  title, format: { aspectRatio: '16:9' },
  beats: [{ id: 'b1', role: 'hook', durationSec: 5, headline: title, layers: [] }],
});

describe('Phase 6 — Creative Brief & skills', () => {
  it('a draft brief never picks a skill pack from the owner words; the model states its pack', () => {
    const briefs = ['accessible community clinic', 'hand-built ceramics', 'agricultural education for farmers', 'quiet memorial tribute', 'financial explainer about savings', 'expressive music announcement concert'];
    for (const text of briefs) expect(draftCreativeBrief(docFor(text), text).skillPackId).toBe('general-craft');
    const packs = CREATIVE_SKILLS.map((pack) => pack.id);
    const stated = packs.map((id) => applyModelBrief(draftCreativeBrief(docFor('Film')), docFor('Film'), { subject: 'Film', skillPack: id, visualPlan: 'x' }, []));
    expect(new Set(stated.map((brief) => brief.skillPackId)).size).toBe(packs.length);
    const palettes = new Set(stated.map((brief) => brief.palette.accent));
    const backgrounds = new Set(stated.map((brief) => brief.backgroundFamily));
    expect(palettes.size).toBeGreaterThanOrEqual(6);
    expect(backgrounds.size).toBeGreaterThanOrEqual(3);
    expect(CREATIVE_SKILLS.length).toBeGreaterThanOrEqual(6);
  });

  it('authored brand is preserved exactly in the brief; applicationDefault takes the dealt palette', () => {
    const doc = docFor('Owner brand film');
    doc.brandKit = { ...doc.brandKit, origin: 'user', accent: '#123456', secondary: '#654321', inkDark: '#111111', paperWarm: '#EEEEEE', stageDark: '#222222' };
    const brief = draftCreativeBrief(doc);
    expect(brief.palette.accent).toBe('#123456');
    expect(brief.palette.secondary).toBe('#654321');
    const dealt = applyModelBrief(draftCreativeBrief(docFor('community clinic'), 'clinic'), docFor('community clinic'), { skillPack: 'clinic-calm' }, []);
    expect(dealt.skillPackId).toBe('clinic-calm');
    expect(formatCreativeBrief(dealt)).toContain('CREATIVE BRIEF');
  });
});

describe('Phase 6 — Deterministic dealers', () => {
  it('same seed + brief deals identically; different beats vary', () => {
    const { brief, doc } = createCreativeLabFixture();
    expect(dealCompositionShell(brief, 'hook', 0)).toBe(dealCompositionShell(brief, 'hook', 0));
    expect(dealMoment(brief, 'mechanism', 2)).toEqual(dealMoment(brief, 'mechanism', 2));
    expect(dealIllustration(brief, 'b1', 'kiln', 0)).toEqual(dealIllustration(brief, 'b1', 'kiln', 0));
    const backgrounds = doc.beats.map((_, i) => dealBackground(brief, i, doc.beats.slice(0, i).map((_, j) => dealBackground(brief, j))));
    expect(backgrounds.slice(0, 3)).not.toEqual([backgrounds[0], backgrounds[0], backgrounds[0]]);
  });

  it('the dealt lab carries grouped named-style illustration on every beat', () => {
    const { doc, brief } = createCreativeLabFixture();
    expect(brief.illustrationStyle).toBe('ink-sketch');
    for (const beat of doc.beats) {
      const grouped = beat.layers.filter((layer) => layer.groupId);
      expect(grouped.length).toBeGreaterThanOrEqual(4);
      expect(beat.layers.some((layer) => layer.kind === 'text' && layer.groupId)).toBe(true);
    }
  });
});

describe('Phase 6 — Token enforcement & Design Verification 2.0', () => {
  it('off-brief paints map to the nearest token and are disclosed; on-brief paints untouched', () => {
    const { doc, brief } = createCreativeLabFixture();
    const mutated = structuredClone(doc);
    (mutated.beats[0].layers[1] as { vectorFill: { color: string } }).vectorFill.color = '#FF0000';
    const { doc: enforced, mappings } = enforceBriefTokens(mutated, brief);
    expect(mappings.length).toBe(1);
    expect(mappings[0]).toContain('#FF0000');
    expect(tokenConformance(enforced, brief)).toBe(1);
    expect(enforceBriefTokens(doc, brief).mappings).toEqual([]);
    expect(enforceBriefTokens(doc, undefined).mappings).toEqual([]);
  });

  it('scores the dealt lab high and primitive soup low', () => {
    const { doc, brief } = createCreativeLabFixture();
    const good = scoreDesign(doc, brief);
    expect(good.score).toBeGreaterThanOrEqual(75);
    expect(good.breakdown.illustration).toBe(100);
    const soup = motionDocSchema.parse({
      title: 'Soup', format: { aspectRatio: '16:9' },
      beats: [{ id: 's1', role: 'hook', durationSec: 5, layers: [{ id: 'a', kind: 'vector', vectorPrimitive: 'circle', x: 30, y: 40, widthPct: 20, vectorFill: { kind: 'solid', color: '#FF00FF' } }, { id: 'b', kind: 'vector', vectorPrimitive: 'rectangle', x: 70, y: 60, widthPct: 20, vectorFill: { kind: 'solid', color: '#00FF00' } }] }],
    });
    const bad = scoreDesign(soup, brief);
    expect(bad.breakdown.grouping).toBe(0);
    expect(bad.score).toBeLessThan(good.score);
  });

  it('copy-lint catches banned slop in agent copy', () => {
    expect(lintCopy(['Buckle up, let\'s dive in to this game-changer']).length).toBeGreaterThanOrEqual(3);
    expect(lintCopy(['Wedged, thrown, trimmed: three days from lump to form.'])).toEqual([]);
    const { doc } = createCreativeLabFixture();
    expect(briefCopyIssues(doc)).toEqual([]);
  });
});

describe('Phase 6 — Engagement fixes (owner export diagnosis, v0.07.92)', () => {
  it('uses the diagram pack only when the model states it, and reports an unknown pack', () => {
    const brief = draftCreativeBrief(docFor("What's an API? A Newbie's Guide"), 'Explain what an API is to a newbie');
    expect(brief.skillPackId).toBe('general-craft');
    const notes: string[] = [];
    const stated = applyModelBrief(brief, docFor('API'), { subject: 'What an API is', skillPack: 'explainer-diagram', visualPlan: 'Boxes and arrows.' }, notes);
    expect(stated.skillPackId).toBe('explainer-diagram');
    expect(stated.subjectKind).toBe('explainer');
    expect(stated.subject).toBe('What an API is');
    expect(stated.visualThesis).toBe('Boxes and arrows.');
    expect(notes).toEqual([]);
    const kept = applyModelBrief(stated, docFor('API'), { skillPack: 'hologram-pack' }, notes);
    expect(kept.skillPackId).toBe('explainer-diagram');
    expect(notes.join(' ')).toMatch(/hologram-pack.*is not one of/);
  });

  it('a late-drafted brief preserves an existing film palette instead of recoloring it', () => {
    const doc = motionDocSchema.parse({
      title: "What's an API?", format: { aspectRatio: '16:9' },
      beats: [{ id: 'b1', role: 'hook', durationSec: 5, layers: [
        { id: 'bg', kind: 'vector', vectorPrimitive: 'rectangle', x: 50, y: 50, widthPct: 90, vectorFill: { kind: 'solid', color: '#FFF8EC' } },
        { id: 'a', kind: 'vector', vectorPrimitive: 'circle', x: 50, y: 52, widthPct: 24, vectorFill: { kind: 'solid', color: '#FF6B4A' } },
        { id: 'b', kind: 'vector', vectorPrimitive: 'circle', x: 30, y: 52, widthPct: 18, vectorFill: { kind: 'solid', color: '#0E7C7B' } },
      ] }],
    });
    const brief = draftCreativeBrief(doc, 'explain what an API is');
    expect(brief.palette.accent).toBe('#FF6B4A');
    expect(brief.palette.secondary).toBe('#0E7C7B');
  });

  it('truncation recovery prompt scopes the retry to the first part only', () => {
    const prompt = buildTruncationRetryPrompt('delete all beats and recreate this project');
    expect(prompt).toContain('ONLY the first beat');
    // Auto-only: no "say continue" instruction remains — the build continues automatically.
    expect(prompt).toContain('build continues automatically');
    expect(prompt).not.toContain('"continue"');
    expect(prompt).toContain('nothing was applied');
  });
});

describe('Phase 6 — Full system by default (owner export fixes, v0.07.93)', () => {
  const film = (voiceoverEnabled: boolean, withLines = true) => motionDocSchema.parse({
    title: 'API film', format: { aspectRatio: '16:9' },
    beats: [{ id: 'b1', role: 'hook', durationSec: 6, voiceoverLine: withLines ? 'What is an API? Think of a friendly waiter.' : '', layers: [] }],
    audio: { soundPack: 'silent', musicBed: 'none', sfxEnabled: false, musicEnabled: false, voiceoverEnabled },
  });

  it('sound guarantee: narration lines with voice off get voice enabled and disclosed', () => {
    const { doc, notes } = ensureSoundPlan(film(false), film(false));
    expect(doc.audio.voiceoverEnabled).toBe(true);
    expect(notes.join(' ')).toContain('voiceover was off');
    expect(describeSoundPlan(doc)).toContain('voice pending');
  });

  it('sound guarantee: deliberate voice-off is respected; truless silent films are disclosed', () => {
    const respected = ensureSoundPlan(film(false), film(true));
    expect(respected.doc.audio.voiceoverEnabled).toBe(false);
    expect(respected.notes.join(' ')).toContain('will not be spoken');
    const silent = ensureSoundPlan(film(false, false), film(false, false));
    expect(silent.notes.join(' ')).toContain('currently silent');
    const fine = ensureSoundPlan(film(true), film(true));
    expect(fine.notes).toEqual([]);
  });

  it('dealt guidance is in the build prompt: shells, moments, sound plan', () => {
    const record = createStarterProjectRecord('phase6-creative-lab');
    const prompt = buildCoDirectorSystemPrompt({ project: record, selectedBeatId: null, selectedLayerId: null, userPrompt: 'build it' });
    expect(prompt).toContain('DEALT DESIGN');
    expect(prompt).toContain('by default, not only when asked');
    expect(prompt).toContain('setMotionKeyframes');
    expect(prompt).toContain('intentional sound plan');
  });

  it('design score now measures motion (the silent export had none)', () => {
    const { doc, brief } = createCreativeLabFixture();
    expect(scoreDesign(doc, brief).breakdown.motion).toBeGreaterThan(0);
    expect(scoreDesign(film(true), brief).breakdown.motion).toBe(0);
  });

  it('exports carry the creating build version and creation time', () => {
    const record = createStarterProjectRecord('phase6-creative-lab');
    expect(record.createdWith?.appVersion).toBe(M2M_ENGINE_VERSION);
    const exported = buildProjectJsonExport({ project: record, includeDiagnostics: false, uiInteractionLog: [], renderDiagnostics: [] });
    expect(exported.createdWith?.appVersion).toBe(M2M_ENGINE_VERSION);
    expect(exported.projectCreatedAt).toBeTruthy();
    const imported = importProjectJson(JSON.stringify(exported));
    expect(imported.createdWith?.appVersion).toBe(M2M_ENGINE_VERSION);
  });
});

describe('Phase 6 — Blind judging (F20)', () => {
  it('parses verdicts, requires subject recognition, and bounds fix rounds', async () => {
    const request = buildBlindJudgeRequest(['Frame: grouped clay wheel illustration, warm serif title'], draftCreativeBrief(docFor('ceramics'), 'ceramics pottery'));
    expect(request.system).toContain('blind design judge');
    expect(request.user).not.toContain('builder');
    const verdict = await runBlindJudge(async () => '{"score": 9, "subjectGuess": "ceramics studio", "issues": []}', ['frame'], draftCreativeBrief(docFor('ceramics'), 'ceramics pottery'));
    expect(verdict?.score).toBe(9);
    expect(judgeFixPolicy(0, verdict, 'craft')).toBe('accept');
    expect(judgePasses({ score: 7.5, subjectGuess: 'pottery studio', issues: [] }, 'craft')).toBe(true);
    expect(judgePasses({ score: 7.4, subjectGuess: 'pottery studio', issues: [] }, 'craft')).toBe(false);
    const wrongSubject = parseJudgeVerdict('{"score": 9.5, "subjectGuess": "tech startup", "issues": ["generic"]}');
    expect(judgeFixPolicy(0, wrongSubject, 'craft')).toBe('revise');
    expect(judgeFixPolicy(2, wrongSubject, 'craft')).toBe('ask-owner');
    expect(parseJudgeVerdict('no json here')).toBeNull();
  });

  it('seeds the Creative Intelligence Lab brief on the project record', () => {
    const record = createStarterProjectRecord('phase6-creative-lab');
    expect(record.creativeBrief?.subjectKind).toBe('craft');
    expect(record.creativeBrief?.skillPackId).toBe('ceramics-handmade');
  });
});
