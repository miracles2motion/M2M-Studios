/**
 * v0.13 LIVE CUTOVER acceptance (proposal Part 0.5 + gates G2/G3 evidence).
 *
 * Asserts the P0 cutover end-to-end at the unit level:
 *  1. Lean cache-friendly SceneTree Build system prompt (≤ 5,500 chars).
 *  2. Pre-parse Lossless Sanitizer — clampables never reject a whole beat.
 *  3. `beat.sceneTree` compiles + persists through the native Build path.
 *  4. Multi-Beat Batch Building — partial commits, scoped failures.
 *  5. Smart daily-429 quota classifier (RPD halt vs transient RPM).
 *  6. Honest spend estimate / live HUD / Build Spend Summary formatters.
 *  7. Live Build runner has ZERO blind text-Judge code paths.
 *  8. `composeBeatsFromSceneTrees` tool registered with partial results.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBatchUserContext, buildStaticBuildContext } from '../ai/buildContext';
import { compileNativeBeat, compileNativeBeats } from '../ai/nativeBeat';
import { isDailyQuotaFailure } from '../ai/providerErrors';
import {
  addSpend,
  BUILD_BATCH_SIZE,
  BUILD_BATCH_SIZE_TURBO,
  emptyBuildSpend,
  estimateBuildSpend,
  formatLiveSpend,
  formatSpendSummary,
} from '../ai/spendEstimate';
import { callAgentTool, CANONICAL_AGENT_TOOLS, PHASE1_TOOLS, type AgentToolContext } from '../ai/agentTools';
import { preSanitizeRawBeat, type SanitizeNotice } from '../layout/sanitizer';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { useStudioStore } from '../store/studioStore';
import { layerEasingSchema, motionDocSchema, type MotionDoc } from '../types/motionDoc';

const skill = getSkillById('swiss-brutalist-grid')!;

function baseDoc(): MotionDoc {
  return motionDocSchema.parse({
    title: 'Cutover',
    format: { aspectRatio: '9:16' },
    tasteSkillId: skill.id,
    beats: [
      { id: 'beat-1', displayName: 'one', role: 'hook', headline: 'One', voiceoverLine: 'Line one.', layers: [] },
      { id: 'beat-2', displayName: 'two', role: 'premise', headline: 'Two', voiceoverLine: 'Line two.', layers: [] },
      { id: 'beat-3', displayName: 'three', role: 'mechanism', headline: 'Three', voiceoverLine: 'Line three.', layers: [] },
    ],
  });
}

const simpleTree = {
  node: 'StageRoot',
  flow: 'column',
  children: [
    { node: 'Text', id: 't1', text: 'Headline that fits', typeScale: 'headline' },
    { node: 'Text', id: 't2', text: 'Supporting body line.', typeScale: 'body' },
  ],
};

describe('v0.13 live cutover — lean SceneTree Build prompt', () => {
  it('static Build system prompt is ≤5,500 chars and teaches SceneTree + batch authoring', () => {
    const blocks = buildStaticBuildContext();
    const dsl = blocks.find((block) => block.key === 'dsl');
    expect(dsl).toBeTruthy();
    expect(dsl!.stable).toBe(true);
    expect(dsl!.text.length).toBeLessThanOrEqual(5500);
    // SceneTree grammar + batch contract + native return shape.
    expect(dsl!.text).toContain('StageRoot');
    expect(dsl!.text).toContain('sceneTree');
    expect(dsl!.text).toContain('"beats"');
    expect(dsl!.text).toContain('HeroCanvas');
    expect(dsl!.text).toContain('autoSplitToStack');
    expect(dsl!.text).toContain('Quota-Saver');
    // Prompt-parity obligations retained from the legacy CORE.
    for (const easing of layerEasingSchema.options) expect(dsl!.text).toContain(easing);
    expect(dsl!.text).toContain('motionSignature.easing');
    expect(dsl!.text).toContain('reading-order stagger');
  });

  it('batch user context carries every target row + the ONE-response directive', () => {
    const doc = baseDoc();
    const plan = {
      title: 'Plan',
      status: 'building' as const,
      beats: [
        { n: 1, role: 'hook' as const, title: 'a', idea: '', headline: '', voiceoverLine: '', visualDirection: '', motionNotes: '', durationSec: 5, status: 'pending' as const, beatId: 'beat-1' },
        { n: 2, role: 'premise' as const, title: 'b', idea: '', headline: '', voiceoverLine: '', visualDirection: '', motionNotes: '', durationSec: 5, status: 'pending' as const, beatId: 'beat-2' },
        { n: 3, role: 'mechanism' as const, title: 'c', idea: '', headline: '', voiceoverLine: '', visualDirection: '', motionNotes: '', durationSec: 5, status: 'pending' as const, beatId: 'beat-3' },
      ],
      updatedAt: Date.now(),
    };
    const ctx = buildBatchUserContext({ doc, plan: plan as never, beats: plan.beats as never, tier: 'standard' });
    expect(ctx).toContain('ONE batched response');
    expect(ctx).toContain('beat-1');
    expect(ctx).toContain('beat-2');
    expect(ctx).toContain('beat-3');
    expect(ctx).toContain('DOCUMENT LOCKS');
    expect(ctx.length).toBeLessThan(12000);
  });
});

describe('v0.13 live cutover — lossless pre-parse repair (never reject a beat)', () => {
  it('clamps every clampable field and keeps the layer + beat', () => {
    const notices: SanitizeNotice[] = [];
    const repaired = preSanitizeRawBeat(
      {
        id: 'beat-1',
        durationSec: 5,
        layout: 'cover',
        layers: [
          { id: 'b3-col-left-label', kind: 'text', text: 'x', fontSizeMu: 1.2, heightScale: 9, vectorCornerRadius: 80, inSec: 9, outSec: 4, motionKeyframes: [{ id: 'k-ok', channel: 'x', timeSec: 1, value: 2 }, { id: 'k-bad', channel: 'nonsenseChannel', timeSec: 1, value: 2 }] },
        ],
      },
      notices,
    );
    const layer = (repaired.layers as Record<string, unknown>[])[0];
    expect(layer.fontSizeMu).toBe(1.4);
    expect(layer.heightScale).toBe(3);
    expect(layer.vectorCornerRadius).toBe(50);
    expect(layer.inSec).toBeLessThan(5);
    expect((layer.outSec as number)).toBeGreaterThan(layer.inSec as number);
    expect((layer.motionKeyframes as unknown[]).length).toBe(1);
    expect(repaired.layout).toBe('autoReflow');
    expect(notices.length).toBeGreaterThanOrEqual(5);
    expect(notices.some((notice) => notice.message.includes('fontSizeMu'))).toBe(true);
    expect(notices.some((notice) => notice.message.includes('nonsenseChannel'))).toBe(true);
  });

  it('a fontSizeMu < 1.4 raw layer survives the native Build compile (FLIGHT[06] fix)', () => {
    const doc = baseDoc();
    const result = compileNativeBeat(
      JSON.stringify({
        beat: {
          id: 'beat-1',
          role: 'hook',
          durationSec: 5,
          layers: [{ id: 'b3-col-left-label', kind: 'text', text: 'Tiny label', x: 30, y: 80, widthPct: 40, fontSizeMu: 1.2, z: 20 }],
        },
      }),
      { baseDoc: doc, targetId: 'beat-1', beatIndex: 0 },
    );
    expect(result?.ok).toBe(true);
    const committed = result!.doc!.beats.find((beat) => beat.id === 'beat-1')!;
    const label = committed.layers.find((layer) => layer.id === 'b3-col-left-label');
    expect(label).toBeTruthy();
    expect(label!.fontSizeMu!).toBeGreaterThanOrEqual(1.4);
    expect(result!.telemetry.autoHealed.some((line) => line.includes('fontSizeMu'))).toBe(true);
  });
});

describe('v0.13 live cutover — SceneTree native Build path', () => {
  it('compiles beat.sceneTree into native layers and persists the tree on the beat', () => {
    const doc = baseDoc();
    const result = compileNativeBeat(
      JSON.stringify({ beat: { id: 'beat-1', role: 'hook', durationSec: 5, voiceoverLine: 'Spoken line.', sceneTree: simpleTree } }),
      { baseDoc: doc, targetId: 'beat-1', beatIndex: 0 },
    );
    expect(result?.ok).toBe(true);
    const committed = result!.doc!.beats.find((beat) => beat.id === 'beat-1')!;
    expect(committed.layers.length).toBeGreaterThan(0);
    expect(committed.layers.some((layer) => layer.kind === 'text')).toBe(true);
    // Persisted sceneTree unlocks 1-Click Orientation Reflow.
    expect((committed as unknown as { sceneTree?: unknown }).sceneTree).toBeTruthy();
    expect(JSON.stringify((committed as unknown as { sceneTree?: unknown }).sceneTree)).toContain('StageRoot');
  });
});

describe('v0.13 live cutover — Multi-Beat Batch Building (partial commits)', () => {
  it('extracts {"beats":[…]} responses and commits valid beats while scoping failures', () => {
    const doc = baseDoc();
    const planBeats = [
      { n: 1, role: 'hook' as const, title: 'a', idea: '', headline: '', voiceoverLine: '', visualDirection: '', motionNotes: '', durationSec: 5, status: 'pending' as const, beatId: 'beat-1' },
      { n: 2, role: 'premise' as const, title: 'b', idea: '', headline: '', voiceoverLine: '', visualDirection: '', motionNotes: '', durationSec: 5, status: 'pending' as const, beatId: 'beat-2' },
      { n: 3, role: 'mechanism' as const, title: 'c', idea: '', headline: '', voiceoverLine: '', visualDirection: '', motionNotes: '', durationSec: 5, status: 'pending' as const, beatId: 'beat-3' },
    ];
    const raw = JSON.stringify({
      beats: [
        { id: 'beat-1', role: 'hook', durationSec: 5, sceneTree: simpleTree },
        { id: 'beat-3', role: 'mechanism', durationSec: 5, sceneTree: { node: 'BogusRoot', children: [] } },
        { id: 'beat-2', role: 'premise', durationSec: 5, sceneTree: simpleTree },
      ],
    });
    const result = compileNativeBeats(raw, { baseDoc: doc, planBeats: planBeats as never });
    expect(result).toBeTruthy();
    expect(result!.ok.map((entry) => entry.n)).toEqual([1, 2]);
    expect(result!.failed).toHaveLength(1);
    expect(result!.failed[0].n).toBe(3);
    expect(result!.doc.beats.find((beat) => beat.id === 'beat-1')!.layers.length).toBeGreaterThan(0);
    expect(result!.doc.beats.find((beat) => beat.id === 'beat-2')!.layers.length).toBeGreaterThan(0);
    expect(result!.doc.beats.find((beat) => beat.id === 'beat-3')!.layers).toHaveLength(0);
    // v0.14.05: the Quota-Saver batch default dropped5 → 3 beats per call.
    expect(BUILD_BATCH_SIZE).toBe(3);
    expect(result!.ok.length + result!.failed.length).toBe(planBeats.length);
  });
});

describe('v0.13 live cutover — smart 429 quota classifier', () => {
  it('halts on daily RPD/billing exhaustion and stays silent on transient RPM', () => {
    const daily = isDailyQuotaFailure({
      httpStatus: 429,
      error: { code: '429', message: 'Quota exceeded for quota metric GenerateRequestsPerDay and limit 0 requests per day. Please retry in 23h 59m' },
    });
    expect(daily).toBeTruthy();
    expect(daily).toContain('GenerateRequestsPerDay');
    expect(daily).toContain('23h 59m');

    const freeTier = isDailyQuotaFailure({ httpStatus: 429, error: { code: 'RESOURCE_EXHAUSTED', message: 'free_tier_requests quota exceeded; retry tomorrow' } });
    expect(freeTier).toBeTruthy();

    const billing = isDailyQuotaFailure({ httpStatus: 402, error: { code: 'insufficient_quota', message: 'You exceeded your current quota, please check your plan and billing details.' } });
    expect(billing).toBeTruthy();

    const rpm = isDailyQuotaFailure({ httpStatus: 429, error: { code: 'rate_limit_exhausted', message: 'Too many requests per minute, retry in 12s' } });
    expect(rpm).toBeNull();

    const fiveOhThree = isDailyQuotaFailure({ httpStatus: 503, error: { code: 'overloaded_error', message: 'Temporarily overloaded' } });
    expect(fiveOhThree).toBeNull();
  });
});

describe('v0.13 live cutover — honest token/request HUD', () => {
  it('estimates a 10-beat Batch film at 6 requests and formats live + summary strings', () => {
    const batch = estimateBuildSpend({ beatCount: 10, mode: 'batch', visionCritic: true });
    // v0.14.05: 4 batch builds (3 beats/call) + critic + repair budget.
    expect(batch.requests).toBe(6);
    expect(batch.line).toContain('Batch / Quota-Saver');
    expect(batch.line).toContain('6 requests');
    // The 5-beat turbo packs the same film into 2 builds + critic + repair.
    expect(estimateBuildSpend({ beatCount: 10, mode: 'batch', visionCritic: true, batchSize: BUILD_BATCH_SIZE_TURBO }).requests).toBe(4);

    const single = estimateBuildSpend({ beatCount: 10, mode: 'single', visionCritic: false });
    expect(single.requests).toBe(10);
    expect(single.line).toContain('critic skipped');

    let spend = emptyBuildSpend();
    spend = addSpend(spend, { promptTokens: 10000, completionTokens: 3800, cachedTokens: 4200 });
    spend = addSpend(spend, { promptTokens: 6000, completionTokens: 1600, cachedTokens: 1000 });
    expect(formatLiveSpend(spend, 4)).toBe('Calls: 2/4 · Tokens: 21.4k (5.2k cached)');
    expect(
      formatSpendSummary({ builtBeats: 10, totalBeats: 10, spend: { calls: 4, promptTokens: 22000, completionTokens: 5400, cachedTokens: 9000 }, elapsedMs: 78000 }),
    ).toBe('Built 10/10 beats in 4 calls · 27.4k tokens · 78s');
  });

  it('aiFlightLog usage rows carry honest per-call cachedTokens (schema round-trip)', async () => {
    const { aiFlightEntrySchema } = await import('../types/motionDoc');
    const entry = aiFlightEntrySchema.parse({
      turnId: 't1',
      requestId: 'r1',
      attemptIndex: 0,
      at: 1,
      phase: 'build',
      provider: 'gemini',
      model: 'gemini-helium',
      httpStatus: 200,
      timing: { ttftMs: 1, totalMs: 2, streamChunks: 1, aborted: false },
      usage: { promptTokens: 4200, completionTokens: 900, cachedTokens: 3100 },
      promptDigest: { aspectRatio: '9:16', renderMode: '2.5dSpatial', beatCount: 10, lockedPaths: [] },
      rawModelOutput: '{}',
      openUiParse: { validStatements: 1, recoveredStatements: 0, syntaxWarnings: [], unknownComponents: [] },
      linterReactions: { autoHealed: [], rejectedOps: [], autoRetryTriggered: false },
      execution: { status: 'committed', message: 'ok' },
    });
    expect(entry.usage?.cachedTokens).toBe(3100);
  });
});

describe('v0.13 live cutover — live Build runner wiring', () => {
  const railSource = fs.readFileSync(path.resolve(__dirname, '../rail/AgentRailPanel.tsx'), 'utf8');

  it('hard-removed the per-beat blind text Judge loop (0 code paths)', () => {
    expect(railSource).not.toContain('judgeGateCommitted');
    expect(railSource).not.toContain('runBlindJudge');
    expect(railSource).not.toContain('JudgeTransport');
    // Replaced by the batch driver + end-of-film vision critic + quota guard.
    expect(railSource).toContain('buildBeatBatch');
    expect(railSource).toContain('runEndOfFilmCritic');
    expect(railSource).toContain('haltForDailyQuota');
    expect(railSource).toContain('collectPendingBatch');
  });

  it('store defaults: Batch / Quota-Saver ON, Vision Critic ON', () => {
    const state = useStudioStore.getState();
    expect(state.quotaBuildMode).toBe('batch');
    expect(state.visionCriticEnabled).toBe(true);
  });
});

describe('v0.13 live cutover — composeBeatsFromSceneTrees tool', () => {
  it('is registered in the canonical tool set (docs gate counts include it)', () => {
    expect(CANONICAL_AGENT_TOOLS.some((tool) => tool.name === 'composeBeatsFromSceneTrees')).toBe(true);
    expect(PHASE1_TOOLS).toBe(10);
    expect(CANONICAL_AGENT_TOOLS).toHaveLength(13); // v0.17 PR5: + inspectStageTopology/resolveSpatialAnchors (phase 3)
  });

  it('batch-compiles with partial results — one bad entry never discards valid beats', async () => {
    const ctx: AgentToolContext = { doc: baseDoc(), skill, aspectRatio: '9:16' };
    const result = await callAgentTool(
      'composeBeatsFromSceneTrees',
      {
        beats: [
          { beatId: 'beat-1', sceneTree: simpleTree },
          { beatId: 'beat-2', sceneTree: { node: 'Nope' } },
          { beatId: 'beat-3', sceneTree: simpleTree },
        ],
      },
      ctx,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as { composed: Array<{ beatId: string; layers: unknown[] }>; failed: Array<{ beatId: string }>; partial: boolean };
    expect(data.composed.map((entry) => entry.beatId)).toEqual(['beat-1', 'beat-3']);
    expect(data.composed[0].layers.length).toBeGreaterThan(0);
    expect(data.failed).toHaveLength(1);
    expect(data.partial).toBe(true);
  });
});
