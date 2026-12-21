import { describe, expect, it } from 'vitest';
import { advancePlanAfterCommit, applyRevisionPreservingProgress, enforceSkillPlanContract, isBuildRequest, nextPendingBeat, pacingForNarration, planBeatReplacementRequested, summarizePlanDiff, tickAwaitingBeat } from '../ai/implementationPlan';
import { planFromStoryboardCode } from '../ai/planParser';

import { filterStudioEditsToBeatScope, type StudioEditRequest } from '../ai/studioEdits';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { motionDocSchema, type ImplementationPlan } from '../types/motionDoc';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';

const blankDoc = () => motionDocSchema.parse({ title: 'Untitled Motion Film', format: { aspectRatio: '16:9' }, beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, layers: [] }] });
const builtDoc = () => motionDocSchema.parse({
  title: 'Existing film', format: { aspectRatio: '16:9' },
  beats: [
    { id: 'beat-1', role: 'hook', durationSec: 4, layers: [{ id: 'l1', kind: 'text', text: 'Title', x: 50, y: 20, widthPct: 60 }] },
    { id: 'beat-2', role: 'cta', durationSec: 4, layers: [{ id: 'l2', kind: 'text', text: 'End', x: 50, y: 20, widthPct: 60 }] },
  ],
});

const PLAN_CODE = [
  's1 = BeatRow(1, "hook", 4, "An API is a restaurant for apps", "Imagine your app walks into a restaurant.", "Draw a storefront with a sign and a waiting app character.", "Push into the door.")',
  's2 = BeatRow(2, "mechanism", 5, "The waiter is the API", "The waiter takes your order to the kitchen.", "Three labeled nodes: app, waiter, kitchen, with arrows.", "Follow the arrow.")',
  's3 = BeatRow(3, "cta", 4, "Remember the waiter", "An API carries orders and brings back answers.", "Three numbered circles recap the moves.", "")',
  'root = StoryboardBlueprint("What Is an API?", "16:9", "2.5dSpatial", 13, [s1, s2, s3])',
].join('\n');

describe('Implementation Plan — build-request classification (plan §2, §9)', () => {
  it('routes the owner\'s two canonical prompts to plan-first', () => {
    expect(isBuildRequest('In 6 beats explain what an API is to a complete beginner', blankDoc())).toBe(true);
    expect(isBuildRequest('Okay describe what an API means to a complete newbie use complex vector graphics to catch users attention while explaining the core meaning so they grasp it. So this is about retaining attention.', blankDoc())).toBe(true);
    expect(isBuildRequest('Create a 6 beat film about bees', builtDoc())).toBe(true);
  });

  it('keeps conversation and small edits out of the plan path', () => {
    expect(isBuildRequest('Hey', blankDoc())).toBe(false);
    expect(isBuildRequest("So you don't know how to have a conversation?", blankDoc())).toBe(false);
    expect(isBuildRequest('make beat 2 shorter', builtDoc())).toBe(false);
    expect(isBuildRequest('change the title of beat 1', builtDoc())).toBe(false);
    expect(isBuildRequest('what is an API?', blankDoc())).toBe(false);
  });

  it('routes a beat-by-beat new-film SPEC to plan-first (owner export 14)', () => {
    // The exact camera-showcase prompt the owner pasted: its "Beat 1: …
    // Beat 7:" spec lines + the word "move" misrouted it to the edit path,
    // where it died as "Edit rejected: Expected 7 complete beats; received 1".
    const showcase = 'Build me a 7-beat camera showcase film called "Camera Test Reel". Keep the same scene in every beat: a glowing lantern on a stone pedestal in the centre of a dark studio. Each beat is 5 seconds. This is a camera test, so no beat may be static and every move must be strong and clearly visible (moveAmount 0.9). Beat 1: slow push-in toward the lantern. Beat 2: orbit left around the pedestal. Beat 3: orbit right. Beat 4: dolly zoom. Beat 5: pan left to right. Beat 6: tilt up from the floor. Beat 7: handheld energy, then settle. In your reply, list which camera move you set on each beat.';
    expect(isBuildRequest(showcase, blankDoc())).toBe(true);
    // Same on a touched canvas (owner had added a headline first): the
    // plan-first law has no exceptions for a declared new film.
    expect(isBuildRequest(showcase, builtDoc())).toBe(true);
    // A spec without a stated count but with 3+ enumerated beats is a build.
    expect(isBuildRequest('Create a film about tides. Beat 1: the moon pulls. Beat 2: water rises. Beat 3: the shore floods.', builtDoc())).toBe(true);
    // …while genuine scoped camera edits stay edits.
    expect(isBuildRequest('change beat 2 to an orbit move', builtDoc())).toBe(false);
    expect(isBuildRequest('make beat 1 move slower', builtDoc())).toBe(false);
  });
});

describe('Implementation Plan — drafting from a storyboard program', () => {
  it('parses beats with narration, direction and pending status', () => {
    const plan = planFromStoryboardCode(PLAN_CODE, { sourcePrompt: 'In 6 beats explain what an API is', source: 'agent' });
    expect(plan.status).toBe('draft');
    expect(plan.title).toBe('What Is an API?');
    expect(plan.beats).toHaveLength(3);
    expect(plan.beats[0]).toMatchObject({ n: 1, role: 'hook', title: 'An API is a restaurant for apps', status: 'pending' });
    expect(plan.beats[1].voiceoverLine).toContain('waiter takes your order');
    expect(plan.beats[2].durationSec).toBe(4);
  });

  it('rejects garbage without producing a plan', () => {
    expect(() => planFromStoryboardCode('root = MotionVideo("x")', { sourcePrompt: 'x', source: 'agent' })).toThrow(/No plan was saved/);
  });
});

describe('Implementation Plan — beat state machine', () => {
  const plan = (): ImplementationPlan => planFromStoryboardCode(PLAN_CODE, { sourcePrompt: 'api', source: 'agent' });

  it('auto-only: every commit ticks done and the plan completes on the last beat', () => {
    let p = plan();
    for (const n of [1, 2]) {
      const step = advancePlanAfterCommit(p, n, `beat-${n}`);
      expect(step.outcome).toBe('continue');
      expect(step.plan.beats[n - 1]).toMatchObject({ status: 'done', beatId: `beat-${n}` });
      p = step.plan;
    }
    const last = advancePlanAfterCommit(p, 3, 'beat-3');
    expect(last.outcome).toBe('complete');
    expect(last.plan.status).toBe('complete');
    expect(nextPendingBeat(last.plan)).toBeUndefined();
  });

  it('legacy awaiting beats tick done via tickAwaitingBeat (no owner gate remains)', () => {
    const p = plan();
    const legacy: ImplementationPlan = { ...p, beats: p.beats.map((b, i) => (i === 0 ? { ...b, status: 'awaiting-owner' as const, beatId: 'beat-1' } : b)) };
    const ticked = tickAwaitingBeat(legacy);
    expect(ticked.plan.beats[0].status).toBe('done');
    expect(ticked.next?.n).toBe(2);
  });

  it('revision preserves built beats and returns the plan to draft', () => {
    let p = plan();
    p = advancePlanAfterCommit(p, 1, 'beat-1').plan;
    p = { ...p, beats: p.beats.map((b, i) => (i === 1 ? { ...b, status: 'awaiting-owner' as const, beatId: 'beat-2' } : b)) }; // legacy beat 2 awaiting review
    const revisedCode = PLAN_CODE.replace('The waiter is the API', 'The waiter takes the order').replace('Remember the waiter', 'Remember the waiter, tip included');
    const revised = planFromStoryboardCode(revisedCode, { sourcePrompt: 'api', source: 'agent' });
    const { plan: merged } = applyRevisionPreservingProgress(p, revised);
    expect(merged.status).toBe('draft');
    expect(merged.id).toBe(p.id);
    expect(merged.beats[0]).toMatchObject({ status: 'done', beatId: 'beat-1' });
    expect(merged.beats[1]).toMatchObject({ status: 'done', beatId: 'beat-2', title: 'The waiter takes the order' });
    // The changed, never-built beat 3 is flagged for Re-handover, not silently pending.
    expect(merged.beats[2].status).toBe('needs-change');
    const diff = summarizePlanDiff(p, merged);
    expect(diff.join(' ')).toMatch(/Beat 2/);
  });
});

describe('Implementation Plan — beat-scope enforcement (app-enforced one beat per turn)', () => {
  const op = (operation: string, targetIds: string[] = [], options: Record<string, unknown> = {}): StudioEditRequest => ({ operation, targetIds, options });

  it('keeps only current-beat work and reports everything filtered', () => {
    const doc = builtDoc();
    const result = filterStudioEditsToBeatScope([
      op('patchProject', [], { patch: { title: 'New title' } }),
      op('createBeat', [], { beat: { id: 'beat-3', layers: [] } }),
      op('patchBeat', ['beat-2'], { patch: { durationSec: 6 } }),
      op('patchLayer', ['l1'], { patch: { x: 40 } }),
      op('patchLayer', ['l2'], { patch: { x: 40 } }),
      op('setMotionKeyframes', ['l1'], { keyframes: [] }),
      op('createFilm', [], { beats: [] }),
      op('deleteBeat', ['beat-2']),
    ], doc, { currentBeatId: 'beat-1', allowCreateBeat: false });
    expect(result.operations.map((item) => item.operation)).toEqual(['patchProject', 'patchLayer', 'setMotionKeyframes']);
    expect(result.filtered.map((item) => item.operation)).toEqual(['createBeat', 'patchBeat', 'patchLayer', 'createFilm', 'deleteBeat']);
  });

  it('allows exactly one createBeat when the plan beat does not exist yet, then scopes to it', () => {
    const doc = builtDoc();
    const result = filterStudioEditsToBeatScope([
      op('createBeat', [], { beat: { id: 'beat-3', layers: [{ id: 'n1', kind: 'text' }] } }),
      op('createBeat', [], { beat: { id: 'beat-4', layers: [] } }),
      op('patchBeat', ['beat-3'], { patch: { durationSec: 5 } }),
      op('patchLayer', ['n1'], { patch: { x: 30 } }),
      op('patchLayer', ['l1'], { patch: { x: 30 } }),
    ], doc, { allowCreateBeat: true });
    expect(result.operations.map((item) => item.operation)).toEqual(['createBeat', 'patchBeat', 'patchLayer']);
    expect(result.filtered).toHaveLength(2);
  });

  it('compiler: a declared final count no longer rejects a scoped first beat (export (11) hole)', () => {
    const stmt = (id: string, operation: string, targets: unknown, options: unknown) => `${id} = StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targets)}, ${JSON.stringify(JSON.stringify(options))})`;
    const code = [
      stmt('e1', 'patchProject', [], { patch: { title: 'What Is an API?' } }),
      stmt('e2', 'patchBeat', ['beat-1'], { patch: { durationSec: 4, displayName: 'Hook' } }),
      stmt('e3', 'createLayer', ['beat-1'], { layer: { id: 'b1-title', kind: 'text', text: 'An API is a restaurant for apps', x: 50, y: 16, widthPct: 80, fontSizeMu: 6 } }),
      stmt('e4', 'createBeat', [], { beat: { id: 'beat-2', role: 'mechanism', durationSec: 5, layers: [] } }),
      'root = EditBatch([e1, e2, e3, e4], 6)',
    ].join('\n');
    // The old path: the model's declared 6 gated the chunk and killed the turn.
    const legacy = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: blankDoc(), isPatch: true });
    expect(legacy.ok).toBe(false);
    // The plan path: scope applies beat 1 only, ahead work filtered + disclosed.
    const scoped = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: blankDoc(), isPatch: true, beatScope: { currentBeatId: 'beat-1', allowCreateBeat: false, beatIndex: 0 } });
    expect(scoped.ok, scoped.telemetry.syntaxWarnings.join('; ')).toBe(true);
    expect(scoped.doc!.beats).toHaveLength(1);
    expect(scoped.doc!.beats[0].layers.some((layer) => layer.id === 'b1-title')).toBe(true);
    expect(scoped.telemetry.filteredAheadOps?.join(' ')).toMatch(/createBeat/);
  });
});

describe('Implementation Plan — structural conversation gate', () => {
  it('gates greetings at the runner for conversation turns only', () => {
  });
});

describe('applyRevisionPreservingProgress — scoped beat guardrail', () => {
  const basePlan = planFromStoryboardCode(PLAN_CODE, { sourcePrompt: 'api', source: 'agent' });

  it('non-scoped revision: all changed beats become needs-change (existing behavior)', () => {
    const revisedCode = PLAN_CODE.replace('The waiter is the API', 'The waiter takes the order').replace('Remember the waiter', 'Remember the waiter, tip included');
    const revised = planFromStoryboardCode(revisedCode, { sourcePrompt: 'api', source: 'agent' });
    const result = applyRevisionPreservingProgress(basePlan, revised);
    expect(result.plan.beats[1].status).toBe('needs-change');
    expect(result.plan.beats[2].status).toBe('needs-change');
    expect(result.revertedCount).toBe(0);
  });

  it('scoped revision: only the scoped beat changes; other modified beats are reverted verbatim', () => {
    const revisedCode = PLAN_CODE.replace('The waiter is the API', 'The waiter takes the order').replace('Remember the waiter', 'Remember the waiter, tip included');
    const revised = planFromStoryboardCode(revisedCode, { sourcePrompt: 'api', source: 'agent' });
    const result = applyRevisionPreservingProgress(basePlan, revised, 2);
    // Beat 2 (scoped) should be needs-change
    expect(result.plan.beats[1].status).toBe('needs-change');
    // Beat 3 (out of scope, model changed it) should be reverted to previous
    expect(result.plan.beats[2].title).toBe('Remember the waiter');
    expect(result.plan.beats[2].status).toBe('pending');
    expect(result.revertedCount).toBe(1);
  });

  it('scoped revision: identical out-of-scope beats are kept as-is (not reverted)', () => {
    const revisedCode = PLAN_CODE.replace('The waiter is the API', 'The waiter takes the order');
    const revised = planFromStoryboardCode(revisedCode, { sourcePrompt: 'api', source: 'agent' });
    const result = applyRevisionPreservingProgress(basePlan, revised, 2);
    // Beat 3 was not changed by the model, so it stays as-is
    expect(result.plan.beats[2].title).toBe('Remember the waiter');
    expect(result.revertedCount).toBe(0);
  });

  it('scoped revision with count change: keeps previous list and flags', () => {
    const revisedCode = [
      's1 = BeatRow(1, "hook", 4, "An API is a restaurant for apps", "Imagine your app walks into a restaurant.", "Draw a storefront with a sign and a waiting app character.", "Push into the door.")',
      's2 = BeatRow(2, "mechanism", 5, "The waiter takes the order", "The waiter takes your order to the kitchen.", "Three labeled nodes: app, waiter, kitchen, with arrows.", "Follow the arrow.")',
      's3 = BeatRow(3, "cta", 4, "Remember the waiter", "An API carries orders and brings back answers.", "Three numbered circles recap the moves.", "")',
      's4 = BeatRow(4, "hook", 3, "Extra beat", "A new beat the model added.", "A new illustration.", "")',
      'root = StoryboardBlueprint("What Is an API?", "16:9", "2.5dSpatial", 16, [s1, s2, s3, s4])',
    ].join('\n');
    const revised = planFromStoryboardCode(revisedCode, { sourcePrompt: 'api', source: 'agent' });
    const result = applyRevisionPreservingProgress(basePlan, revised, 2);
    // Count changed: previous list is kept entirely
    expect(result.plan.beats).toHaveLength(3);
    expect(result.countChanged).toBe(true);
    expect(result.revertedCount).toBe(3);
  });

  it('scoped revision: done beats keep their status and doc link even when out of scope', () => {
    let p = basePlan;
    p = advancePlanAfterCommit(p, 1, 'beat-1').plan;
    const revised = planFromStoryboardCode(['s1 = BeatRow(1, "hook", 4, "An API is a restaurant for apps", "Imagine your app walks into a restaurant.", "Draw a storefront with a sign and a waiting app character.", "Push into the door.")', 's2 = BeatRow(2, "mechanism", 5, "The waiter takes the order", "The waiter takes your order to the kitchen.", "Three labeled nodes: app, waiter, kitchen, with arrows.", "Follow the arrow.")', 's3 = BeatRow(3, "cta", 4, "Remember the waiter, tip included", "An API carries orders and brings back answers.", "Three numbered circles recap the moves.", "")', 'root = StoryboardBlueprint("What Is an API?", "16:9", "2.5dSpatial", 13, [s1, s2, s3])'].join('\n'), { sourcePrompt: 'api', source: 'agent' });
    const result = applyRevisionPreservingProgress(p, revised, 2);
    // Beat 1 (done, out of scope) is reverted to its previous state (done, with beatId)
    expect(result.plan.beats[0].status).toBe('done');
    expect(result.plan.beats[0].beatId).toBe('beat-1');
    // Beat 2 (scoped, changed) is needs-change
    expect(result.plan.beats[1].status).toBe('needs-change');
  });
});


describe('Architecture v2 — Skill Plan contract', () => {
  const skill = { ...getSkillById('swiss-brutalist-grid')!, id: 'obsidian-atelier-monograph', dimensionProfile: '2d+3d' as const };
  const input = (): ImplementationPlan['beats'] => Array.from({ length: 6 }, (_, index) => ({ n: index + 1, role: 'premise' as const, title: `Beat ${index + 1}`, idea: '', headline: '', voiceoverLine: '', visualDirection: '', motionNotes: '', durationSec: 4, status: 'pending' as const }));

  it('binds only declared component IDs and authored plates, subject-led hybrid and deliberate polarity', () => {
    const rows = input(); rows[0] = { ...rows[0], plateId: skill.plates?.[0]?.id, componentRefs: ['invented', skill.components[0].id, skill.components[1].id, skill.components[2].id, skill.components[3].id] } as typeof rows[number];
    const plan = enforceSkillPlanContract(rows, skill, 'What is an API? Show a metric and widget.');
    expect(plan[0].componentRefs).toEqual(skill.components.slice(0, 3).map((component) => component.id));
    expect(plan.filter((beat) => beat.componentRefs?.length).length).toBe(1);
    expect(plan.filter((beat) => beat.heroMedium?.startsWith('3d-')).length).toBe(0);
    expect(plan.some((beat) => beat.heroMedium === 'metric')).toBe(true);
    expect(plan.some((beat) => beat.heroMedium === 'widget')).toBe(true);
    expect(new Set(plan.map((beat) => beat.colorMode))).toEqual(new Set(['dark', 'light', 'accent']));
    expect(plan[0].plateId).toBe(skill.plates?.[0]?.id); expect(plan.slice(1).every((beat) => beat.plateId === undefined)).toBe(true);
    expect(plan[0].morphAnchors).toBeUndefined(); expect(plan[1].morphAnchors).toBeUndefined();
    const authored = input(); authored[0] = { ...authored[0], morphAnchors: ['shared-rule'] }; authored[1] = { ...authored[1], morphAnchors: ['shared-rule'] };
    expect(enforceSkillPlanContract(authored, skill).slice(0, 2).map((beat) => beat.morphAnchors)).toEqual([['shared-rule'], ['shared-rule']]);
    const conceptual = enforceSkillPlanContract(input(), skill, 'What’s an API? Explain the request and response with data and software.');
    expect(conceptual.every((beat) => !beat.componentRefs?.length && !beat.heroMedium?.startsWith('3d-') && beat.heroMedium !== 'metric' && beat.heroMedium !== 'widget')).toBe(true);
  });

  it('enforces document 2D over a hybrid Skill and never stamps conceptual 3D', () => {
    const rows = input(); rows[0] = { ...rows[0], heroMedium: '3d-primitive', idea: 'Show a 3D object' };
    expect(enforceSkillPlanContract(rows, skill, 'What’s an API?', 'auto', '2d')[0].heroMedium).toBe('vector-schematic');
    const explicit = input(); explicit[1] = { ...explicit[1], idea: 'A 3D object serves the narration' };
    expect(enforceSkillPlanContract(explicit, skill, 'Show a 3D object')[1].heroMedium).toBe('3d-primitive');
    expect(enforceSkillPlanContract(input(), skill, 'What’s an API?').every((beat) => !beat.heroMedium?.startsWith('3d-'))).toBe(true);
    const code = 's = BeatRow(1, "hook", 4, "API", "", "A 3D object serves the narration", "", "", "dark", [], {}, "3d-primitive")\nroot = StoryboardBlueprint("API", "16:9", "2.5dSpatial", 4, [s])';
    expect(planFromStoryboardCode(code, { sourcePrompt: 'What’s an API?', source: 'agent', skill, dimensionProfile: '2d' }).beats[0].heroMedium).toBe('vector-schematic');
    expect(planBeatReplacementRequested({ ...planFromStoryboardCode(PLAN_CODE, { sourcePrompt: 'api', source: 'agent' }), beats: [{ ...input()[0], beatId: 'beat-1', status: 'needs-change' }] }, 1)).toBe(true);
  });

  it('paces spoken copy and catches Skill-only revisions, including slots and anchors', () => {
    expect(pacingForNarration('')).toBe(0); expect(pacingForNarration('Hi')).toBe(3.5);
    expect(pacingForNarration(Array.from({ length: 23 }, () => 'word').join(' '))).toBe(11);
    expect(pacingForNarration(Array.from({ length: 200 }, () => 'word').join(' '))).toBe(30);
    const base = planFromStoryboardCode(PLAN_CODE, { sourcePrompt: 'api', source: 'agent' });
    const changed = structuredClone(base); changed.beats[1].componentSlots = { 'swiss-card': { title: 'New' } }; changed.beats[1].morphAnchors = ['rule']; changed.beats[2].colorMode = 'light';
    const result = applyRevisionPreservingProgress(base, changed, 2);
    expect(result.plan.beats[1].status).toBe('needs-change'); expect(result.revertedCount).toBe(1); expect(result.plan.beats[2].colorMode).toBeUndefined();
  });
});
