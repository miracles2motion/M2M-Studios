import { describe, expect, it } from 'vitest';
import { buildCoDirectorSystemPrompt, formatCommittedBeatsSummary } from '../ai/coDirectorBrain';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { CREATIVE_SKILLS, dealBackground, dealCompositionShell, dealMoment, skillForKind } from '../ai/designDealers';
import { shouldRefineLayout } from '../rail/AgentRailPanel';
import { createBlankProjectRecord } from '../data/starterProjects';
import { motionDocSchema } from '../types/motionDoc';

const docFor = (title: string) => motionDocSchema.parse({
  title, format: { aspectRatio: '16:9' },
  beats: [{ id: 'b1', role: 'hook', durationSec: 5, headline: title, layers: [] }],
});

describe('Foundation Sprint 1 — per-project creative entropy (audit §5)', () => {
  it('same prompt, different projects: different seeds and different deals', () => {
    const prompt = 'in 6 beats explain what an API is to a complete beginner';
    const a = draftCreativeBrief(docFor('Untitled Film'), prompt, 'project-alpha');
    const b = draftCreativeBrief(docFor('Untitled Film'), prompt, 'project-beta');
    expect(a.seed).not.toBe(b.seed);
    const dealsA = [0, 1, 2, 3, 4, 5].map((i) => `${dealCompositionShell(a, 'mechanism', i)}|${dealBackground(a, i)}|${dealMoment(a, 'mechanism', i).kind}`);
    const dealsB = [0, 1, 2, 3, 4, 5].map((i) => `${dealCompositionShell(b, 'mechanism', i)}|${dealBackground(b, i)}|${dealMoment(b, 'mechanism', i).kind}`);
    expect(dealsA.join('~')).not.toBe(dealsB.join('~'));
  });

  it('same project stays fully deterministic (undo/tests unaffected)', () => {
    const prompt = 'explain what an API is';
    const a = draftCreativeBrief(docFor('Untitled Film'), prompt, 'project-alpha');
    const b = draftCreativeBrief(docFor('Untitled Film'), prompt, 'project-alpha');
    expect(b.seed).toBe(a.seed);
    expect(b.palette).toEqual(a.palette);
  });

  it('palette comes from the pack variant list chosen by the seed', () => {
    for (const pack of CREATIVE_SKILLS) {
      expect(pack.paletteVariants.length).toBeGreaterThanOrEqual(3);
      expect(pack.paletteVariants[0]).toEqual(pack.palette);
    }
    const brief = draftCreativeBrief(docFor('Savings, simply'), 'financial explainer about savings', 'project-gamma');
    const pack = skillForKind(brief.subjectKind);
    expect(pack.paletteVariants).toContainEqual(brief.palette);
  });

  it('authored brand palettes are never replaced by a variant', () => {
    const doc = docFor('Owner brand film');
    doc.brandKit = { ...doc.brandKit, origin: 'user', accent: '#123456', secondary: '#654321', inkDark: '#111111', paperWarm: '#EEEEEE', stageDark: '#222222' };
    const brief = draftCreativeBrief(doc, '', 'project-delta');
    expect(brief.palette.accent).toBe('#123456');
    expect(brief.palette.secondary).toBe('#654321');
  });
});

describe('Foundation Sprint 1 — speed discipline (audit §4)', () => {
  it('only measured overlaps buy a refinement round, at most one', () => {
    expect(shouldRefineLayout({ overlapCount: 0, alreadyRefined: false })).toBe(false);
    expect(shouldRefineLayout({ overlapCount: 2, alreadyRefined: false })).toBe(true);
    expect(shouldRefineLayout({ overlapCount: 2, alreadyRefined: true })).toBe(false);
  });

  it('committed-beats summary is compact and names what exists', () => {
    const doc = motionDocSchema.parse({
      title: 'API film', format: { aspectRatio: '16:9' },
      beats: [
        { id: 'b1', role: 'hook', durationSec: 4, displayName: 'The waiter', voiceoverLine: 'An API is a waiter for software.', layers: [{ id: 'l1', kind: 'text', text: 'API?', x: 50, y: 20, widthPct: 60 }] },
        { id: 'b2', role: 'premise', durationSec: 5, displayName: 'The order', voiceoverLine: 'Your app places an order.', layers: [] },
      ],
    });
    const summary = formatCommittedBeatsSummary(doc);
    expect(summary).toContain('2 beat(s) committed');
    expect(summary).toContain('The waiter');
    expect(summary).toContain('Do not repeat or rebuild');
    expect(summary.length).toBeLessThan(1200);
  });

  it('blank-build system prompt stays under the budget ceiling', () => {
    // Fixed seed: the dealt-guidance text varies ~±20 chars with the project
    // seed, so the ceiling must be measured deterministically.
    const fixedId = 'proj_budget_ceiling_probe';
    const blank = createBlankProjectRecord();
    const brief = draftCreativeBrief(blank.doc, 'in 6 beats explain what an API is to a complete beginner', fixedId);
    const project = { ...blank, id: fixedId, creativeBrief: brief };
    const system = buildCoDirectorSystemPrompt({ project, selectedBeatId: 'beat-1', selectedLayerId: null, userPrompt: 'in 6 beats explain what an API is to a complete beginner' });
    // Measured 28,447 chars at audit time. Re-baselined 33k → 34k for
    // v0.12.12: the MotionStage prompt now documents the document-root
    // operations (patchDocument / upsertDefinition / global-layer IDs) that
    // the agent must be able to use. Still flags runaway per-round growth.
    expect(system.length).toBeLessThanOrEqual(34_800); // re-baselined 34k→34.5k (v0.13.0 Part 9) →34.8k (v0.13.7 Phase 3.3: inspectLayer + macro camera fields)
  });
});
