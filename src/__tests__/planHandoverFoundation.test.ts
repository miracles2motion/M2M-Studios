import { describe, expect, it } from 'vitest';
import { advanceAfterHandover, beatsNeedingRehandover, canEnterBuild, cloneReceiptForBeat, flagUnmetCloneContracts, handOverPlan, markBeatNeedsChange } from '../ai/implementationPlan';
import { planFromStoryboardCode } from '../ai/planParser';

import { createBlankProjectRecord } from '../data/starterProjects';
import {
  implementationPlanSchema,
  migrateLoadedProjectRecord,
  planBeatStatusSchema,
  projectRecordSchema,
  type ImplementationPlan,
} from '../types/motionDoc';

/**
 * Phase 1 foundation (schema-only): new plan/project fields parse, the
 * handover helpers behave immutably, and load migration is idempotent.
 * No UI or behavior changes are asserted here by design.
 */

const PLAN_CODE = [
  's1 = BeatRow(1, "hook", 4, "The Question", "What is an API?", "Draw a door.", "")',
  's2 = BeatRow(2, "mechanism", 5, "The Messenger", "A waiter takes the order.", "Draw a menu.", "")',
  's3 = BeatRow(3, "cta", 4, "Remember", "An API carries orders.", "Draw a check.", "")',
  'root = StoryboardBlueprint("API Explained", "16:9", "2.5dSpatial", 13, [s1, s2, s3])',
].join('\n');

const draftPlan = (): ImplementationPlan =>
  planFromStoryboardCode(PLAN_CODE, { sourcePrompt: 'Explain APIs', source: 'agent' });

describe('Phase 1 — old plans parse without new fields', () => {
  it('a pre-foundation plan object parses with defaults', () => {
    const legacy = {
      id: 'plan_legacy',
      title: 'Legacy',
      totalSeconds: 12,
      sourcePrompt: 'old',
      source: 'agent',
      status: 'draft',
      beats: [{ n: 1, title: 'Only', status: 'pending' }],
      createdAt: 1,
      updatedAt: 1,
    };
    const parsed = implementationPlanSchema.parse(legacy);
    expect(parsed.status).toBe('draft');
    expect(parsed.beats).toHaveLength(1);
    expect(parsed.handoverSnapshot).toBeUndefined();
    expect(parsed.beats[0].referenceShots).toBeUndefined();
  });

  it('awaiting-handover parses as a plan status but NOT as a beat status', () => {
    expect(implementationPlanSchema.parse({ ...draftPlan(), status: 'awaiting-handover' }).status).toBe('awaiting-handover');
    // Deliberate Phase 1 deviation: no beat-level awaiting state — beats keep
    // their own statuses while the plan as a whole awaits handover.
    expect(planBeatStatusSchema.safeParse('awaiting-handover').success).toBe(false);
  });

  it('referenceShots + handoverSnapshot round-trip', () => {
    const shots = [{ shotIndex: 2, referenceTimeSec: 9.5, timingWindowSec: 1.5, content: 'match this framing' }];
    const withNew = {
      ...draftPlan(),
      status: 'awaiting-handover' as const,
      beats: draftPlan().beats.map((beat, i) => (i === 0 ? { ...beat, referenceShots: shots } : beat)),
      handoverSnapshot: {
        capturedAt: 123,
        skillId: 'director-v1',
        palette: { accent: '#fff' },
        beats: [{ n: 1, title: 'loose' }],
        referenceShots: shots,
      },
    };
    const parsed = implementationPlanSchema.parse(JSON.parse(JSON.stringify(withNew)));
    expect(parsed.beats[0].referenceShots).toHaveLength(1);
    expect(parsed.handoverSnapshot?.skillId).toBe('director-v1');
    expect(parsed.handoverSnapshot?.beats).toEqual([{ n: 1, title: 'loose' }]);
  });
});

describe('Phase 1 — project-level stop bookkeeping parses', () => {
  it('pendingPlanConcerns + lastStopReason parse, incl. null and absent', () => {
    const base = createBlankProjectRecord();
    const withConcerns = projectRecordSchema.parse({
      ...base,
      pendingPlanConcerns: [
        { text: 'beat 2 feels rushed', category: 'cat3', beatN: 2, at: 10 },
        { text: 'general worry', category: 'cat1', beatN: null, at: 11 },
      ],
      lastStopReason: 'owner stopped the build',
    });
    expect(withConcerns.pendingPlanConcerns).toHaveLength(2);
    expect(withConcerns.pendingPlanConcerns?.[1].beatN).toBeNull();
    expect(projectRecordSchema.parse({ ...base, lastStopReason: null }).lastStopReason).toBeNull();
    const bare = projectRecordSchema.parse(base);
    expect(bare.pendingPlanConcerns).toBeUndefined();
    expect(bare.lastStopReason).toBeUndefined();
  });
});

describe('Phase 1 — handover helpers (pure, immutable)', () => {
  it('advanceAfterHandover resumes the first pending beat and sets building', () => {
    const plan: ImplementationPlan = {
      ...draftPlan(),
      status: 'paused',
      beats: draftPlan().beats.map((beat, i) => ({ ...beat, status: (i === 0 ? 'done' : 'pending') as ImplementationPlan['beats'][number]['status'] })),
    };
    const next = advanceAfterHandover(plan);
    expect(next.status).toBe('building');
    expect(next.beats.map((beat) => beat.status)).toEqual(['done', 'building', 'pending']);
    // Input untouched.
    expect(plan.status).toBe('paused');
    expect(plan.beats[1].status).toBe('pending');
  });

  it('advanceAfterHandover prefers needs-change beats and no-ops when none qualify', () => {
    const plan: ImplementationPlan = {
      ...draftPlan(),
      status: 'paused',
      beats: draftPlan().beats.map((beat, i) => ({ ...beat, status: (i === 1 ? 'needs-change' : 'done') as ImplementationPlan['beats'][number]['status'] })),
    };
    const next = advanceAfterHandover(plan);
    expect(next.beats[1].status).toBe('building');
    const finished: ImplementationPlan = { ...plan, beats: plan.beats.map((beat) => ({ ...beat, status: 'done' as const })) };
    expect(advanceAfterHandover(finished)).toBe(finished);
  });

  it('markBeatNeedsChange only touches the target beat and preserves its doc link', () => {
    const plan: ImplementationPlan = {
      ...draftPlan(),
      beats: draftPlan().beats.map((beat) => ({ ...beat, status: 'done' as const, beatId: `doc-${beat.n}` })),
    };
    const next = markBeatNeedsChange(plan, 2);
    expect(next.beats[1]).toMatchObject({ status: 'needs-change', beatId: 'doc-2' });
    expect(next.needsChangeBeatId).toBe('doc-2');
    expect(next.beats[0]).toMatchObject({ status: 'done', beatId: 'doc-1' });
    expect(next.beats[2]).toMatchObject({ status: 'done', beatId: 'doc-3' });
    expect(plan.beats[1].status).toBe('done');
  });
});

describe('Phase 2 — build lock (canEnterBuild)', () => {
  it('locks null/draft/rejected/superseded plans', () => {
    expect(canEnterBuild(null)).toBe(false);
    expect(canEnterBuild(undefined)).toBe(false);
    expect(canEnterBuild({ ...draftPlan(), status: 'draft' })).toBe(false);
    expect(canEnterBuild({ ...draftPlan(), status: 'rejected' })).toBe(false);
    expect(canEnterBuild({ ...draftPlan(), status: 'superseded' })).toBe(false);
  });

  it('unlocks actionable/resumable statuses', () => {
    for (const status of ['awaiting-handover', 'building', 'paused', 'complete'] as const) {
      expect(canEnterBuild({ ...draftPlan(), status }), status).toBe(true);
    }
  });

  it('unlocks any plan carrying a handover snapshot, and paused legacy plans without one', () => {
    const snapshotted = {
      ...draftPlan(),
      status: 'draft' as const,
      handoverSnapshot: { capturedAt: 1, beats: [{ n: 1 }] },
    };
    expect(canEnterBuild(snapshotted)).toBe(true);
    // Paused legacy (migrated stale 'building') with no snapshot stays viewable.
    expect(canEnterBuild({ ...draftPlan(), status: 'paused' })).toBe(true);
  });
});

describe('Handover to Build (only building trigger)', () => {
  it('snapshots brief/brand/skill/palette/beats/referenceShots and parks at awaiting-handover', () => {
    const plan = draftPlan();
    const withShots = { ...plan, beats: plan.beats.map((b, i) => (i === 0 ? { ...b, referenceShots: [{ shotIndex: 1, referenceTimeSec: 0, timingWindowSec: 4, content: 'hook framing' }] } : b)) };
    const handed = handOverPlan(withShots, { brief: { subject: 'API' }, brand: { name: 'M2' }, skillId: 'skill-1', palette: { accent: '#fff' } });
    expect(handed.status).toBe('awaiting-handover');
    expect(handed.handoverSnapshot?.skillId).toBe('skill-1');
    expect(handed.handoverSnapshot?.beats).toHaveLength(3);
    expect(handed.handoverSnapshot?.referenceShots).toHaveLength(1);
    expect(canEnterBuild(handed)).toBe(true);
    // Input untouched.
    expect(plan.status).toBe('draft');
    expect(plan.handoverSnapshot).toBeUndefined();
  });

  it('re-handover set is exactly the needs-change beats', () => {
    const plan = markBeatNeedsChange(markBeatNeedsChange(draftPlan(), 2), 3);
    expect(beatsNeedingRehandover(plan).map((b) => b.n)).toEqual([2, 3]);
    expect(beatsNeedingRehandover(draftPlan())).toEqual([]);
  });
});

describe('Clone receipts (reference vs built)', () => {
  const beatWithShots = (over: Record<string, unknown> = {}) => ({
    ...draftPlan().beats[0],
    durationSec: 4,
    referenceShots: [{ shotIndex: 1, referenceTimeSec: 0, timingWindowSec: 4, content: 'match framing' }],
    ...over,
  }) as ReturnType<typeof draftPlan>['beats'][number];

  it('reports ref/built/delta and stays clean when timing matches', () => {
    const receipt = cloneReceiptForBeat(beatWithShots({ status: 'done' }), { durationSec: 4.2, layers: [{}] });
    expect(receipt).toMatchObject({ hasContract: true, referenceSec: 4, builtSec: 4.2, deltaSec: 0.2, warning: null });
    expect(receipt.label).toContain('ref 4s');
  });

  it('flags timing drift, missing built beat, and empty shot content — never silently done', () => {
    expect(cloneReceiptForBeat(beatWithShots({ status: 'done' }), { durationSec: 9, layers: [{}] }).warning).toContain('Timing drift');
    expect(cloneReceiptForBeat(beatWithShots({ status: 'done' }), undefined).warning).toContain('no built beat');
    const emptyContent = beatWithShots({ status: 'done', referenceShots: [{ shotIndex: 1, referenceTimeSec: 0, timingWindowSec: 4, content: ' ' }] });
    expect(cloneReceiptForBeat(emptyContent, { durationSec: 4, layers: [{}] }).warning).toContain('missing shot content');
  });

  it('flagUnmetCloneContracts moves broken done beats to needs-change only', () => {
    const plan = { ...draftPlan(), status: 'complete' as const, beats: draftPlan().beats.map((b, i) => (i === 0 ? beatWithShots({ status: 'done', beatId: 'doc-1' }) : { ...b, status: 'done' as const })) };
    const doc = { beats: [{ id: 'doc-1', durationSec: 12, layers: [{}] }, { id: 'doc-2', durationSec: 5, layers: [{}] }, { id: 'doc-3', durationSec: 4, layers: [{}] }] } as never;
    const flagged = flagUnmetCloneContracts(plan, doc);
    expect(flagged.flagged).toEqual([1]);
    expect(flagged.plan.beats[0].status).toBe('needs-change');
    expect(flagged.plan.beats[1].status).toBe('done');
  });
});

describe('Phase 1 — load migration (idempotent, loaded records only)', () => {
  it('clears persisted buildMode, pauses stale building plans, leaves the rest alone', () => {
    const base = createBlankProjectRecord();
    const stale = {
      ...base,
      buildMode: 'auto' as const,
      implementationPlan: { ...draftPlan(), status: 'building' as const },
    };
    const migrated = migrateLoadedProjectRecord(stale);
    expect(migrated.buildMode).toBeUndefined();
    expect(migrated.implementationPlan?.status).toBe('paused');
    // Untouched statuses pass through.
    for (const status of ['paused', 'complete', 'draft', 'awaiting-handover', 'rejected', 'superseded'] as const) {
      expect(migrateLoadedProjectRecord({ ...base, implementationPlan: { ...draftPlan(), status } }).implementationPlan?.status).toBe(status);
    }
    expect(migrateLoadedProjectRecord({ ...base, buildMode: undefined }).buildMode).toBeUndefined();
  });

  it('running migration twice is the same result', () => {
    const base = createBlankProjectRecord();
    const stale = { ...base, buildMode: 'manual' as const, implementationPlan: { ...draftPlan(), status: 'building' as const } };
    const once = migrateLoadedProjectRecord(stale);
    expect(migrateLoadedProjectRecord(once)).toEqual(once);
  });
});
