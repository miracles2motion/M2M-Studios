import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRequestedBeatCount } from '../ai/coDirectorBrain';
import { useStudioStore } from '../store/studioStore';

/**
 * Owner incident (Wisp export, v0.08.16): in Auto mode the plan driver
 * built beat 1 of 12 and then silently stopped — no error, no pause, the
 * film just sat there. "Complete the project" then built five beats in one
 * wholesale off-plan commit (four plan ticks at once), and "complete the
 * project one beat at a time" died on "Expected 1 complete beats;
 * received 8". Laws pinned here:
 *  1. A commit CLOSES the stream transaction, so generation currency must
 *     be re-based after every committed beat before it is judged.
 *  2. "One beat at a time" is a procedure, never a film-length demand.
 *  3. Finish-the-plan phrasings reach the plan driver, never free build.
 */

describe('stream transaction lifecycle (why Auto stopped after beat 1)', () => {
  it('a commit closes the transaction; re-beginning re-bases currency on the new canvas', async () => {
    const store = useStudioStore.getState();
    await store.createBlankProject({ aspectRatio: '16:9' });
    const s = () => useStudioStore.getState();

    const tx1 = s().beginAgentStageStream();
    expect(tx1).toBeTruthy();
    expect(s().isAgentStageStreamCurrent(tx1!)).toBe(true);

    const doc = s().activeProject!.doc;
    const receipt = s().commitAgentStageStream('test_commit', 'Retitle the film', { ...doc, title: 'Retitled' }, tx1!);
    expect(receipt.status).toBe('committed');

    // The mechanism that killed the driver: after ANY commit the old
    // transaction is closed and its base signature is stale, so a naive
    // "is the generation still current?" check reads success as cancel.
    expect(s().agentStageTransaction).toBeNull();
    expect(s().isAgentStageStreamCurrent(tx1!)).toBe(false);

    // The driver's remedy: re-begin on the committed canvas.
    const tx2 = s().beginAgentStageStream();
    expect(tx2).toBeTruthy();
    expect(tx2).not.toBe(tx1);
    expect(s().isAgentStageStreamCurrent(tx2!)).toBe(true);
  });

  it('the plan driver re-bases after each committed beat before judging liveness', () => {
    const source = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    expect(source).toContain('Re-base the generation onto the canvas just committed');
    expect(source).toContain('Driver liveness is');
    const driverAt = source.indexOf('const runPlanDriver');
    const buildsBeatAt = source.indexOf('await buildOnePlanBeat(g, n', driverAt);
    const rebaseAt = source.indexOf('beginAgentStageStream', buildsBeatAt);
    const advanceAt = source.indexOf('advancePlanAfterCommit', buildsBeatAt);
    expect(buildsBeatAt).toBeGreaterThan(-1);
    expect(rebaseAt).toBeGreaterThan(buildsBeatAt);
    expect(advanceAt).toBeGreaterThan(rebaseAt);
  });
});

describe('"one beat at a time" is a procedure, not a beat count', () => {
  it('procedural phrasings never become an expected beat count', () => {
    expect(parseRequestedBeatCount('complete the project one beat at a time')).toBeUndefined();
    expect(parseRequestedBeatCount("Can you complete the project one beat at a time you are in auto mode for god's sake")).toBeUndefined();
    expect(parseRequestedBeatCount('build it beat by beat')).toBeUndefined();
    expect(parseRequestedBeatCount('add 1 beat at a time until it feels done')).toBeUndefined();
  });

  it('genuine film-length demands still parse', () => {
    expect(parseRequestedBeatCount('Build a 7-beat film about tides')).toBe(7);
    expect(parseRequestedBeatCount('In 6 beats explain what an API is')).toBe(6);
    expect(parseRequestedBeatCount('make 12 beats, built one beat at a time')).toBe(12);
    expect(parseRequestedBeatCount('add 3 beats', 10)).toBe(13);
  });
});

describe('finish-the-plan routing (source guard)', () => {
  it('completion intent is routed to the plan driver before any free build', () => {
    const source = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    const completeAt = source.indexOf('isCompletePlanRequest(text)) { state().appendRailMessage');
    const buildAt = source.indexOf('isBuildRequest(text, projectNow.doc)) { await draftPlan(text); return; }');
    expect(completeAt).toBeGreaterThan(-1);
    expect(buildAt).toBeGreaterThan(completeAt);
    expect(source).toContain('finishPlanNow(); return; }');
  });
});

describe('request budget wiring (source guards)', () => {
  it('enriches the active model before budgeting so known caps bind', () => {
    const source = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    expect(source).toContain('enrichDiscoveredModel(activeByok.providerId, rawDiscovered ?? { id: activeByok.model, label: activeByok.model })');
  });

  it('resolves the wire value from the budget with an Anthropic dialect check', () => {
    const source = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    expect(source).toContain('resolveRequestMaxOutputTokens(budget, isAnthropicDialect)');
    expect(source).not.toContain('outputBudgetBoost');
    expect(source).not.toContain('KNOWN_MODEL_OUTPUT_CEILING_TOKENS');
  });

  it('never floors or invents the request value and never boosts the plan draft', () => {
    const source = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    const requestAt = source.indexOf('const request = async');
    const draftAt = source.indexOf('const draftPlan');
    const beatAt = source.indexOf('const buildOnePlanBeat');
    expect(requestAt).toBeGreaterThan(-1);
    expect(draftAt).toBeGreaterThan(requestAt);
    expect(beatAt).toBeGreaterThan(draftAt);
    const requestSeg = source.slice(requestAt, draftAt);
    expect(requestSeg).not.toContain('Math.max(512,');
    expect(requestSeg).toContain('budget.exceeded');
    const draftSeg = source.slice(draftAt, beatAt);
    expect(draftSeg).not.toContain('output_truncated');
    const beatSeg = source.slice(beatAt);
    expect(beatSeg).toContain('invisibleBurn');
    expect(beatSeg).toContain('if (!invisibleBurn && !zeroOutputTransient) break;');
    expect(beatSeg).toContain('Keep internal reasoning very brief');
  });

  it('keeps the scoped truncation retry and chunked rebuild without a boost', () => {
    const source = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    const runAt = source.indexOf('const run = async');
    const draftAt = source.indexOf('const draftPlan');
    expect(runAt).toBeGreaterThan(-1);
    expect(draftAt).toBeGreaterThan(runAt);
    const runSeg = source.slice(runAt, draftAt);
    expect(runSeg).toContain('truncationRetried = true; scopedRound = round; g.chunkedRebuild = true;');
  });
});
