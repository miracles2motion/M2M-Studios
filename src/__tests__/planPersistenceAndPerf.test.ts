import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planFromStoryboardCode } from '../ai/implementationPlan';
import { getProject, recoverProjectRecord, saveProject } from '../persist/db';
import { useStudioStore } from '../store/studioStore';
import { implementationPlanSchema, motionDocSchema, projectRecordSchema } from '../types/motionDoc';

/**
 * Owner session (Long Tail build, v0.08.19) — four compounding defects:
 *  1. A 16-beat plan filled the phone screen; Approve was unreachable
 *     (no height cap, no internal scroll on the plan panel).
 *  2. The minimised Director sheet left almost no room for the chat feed.
 *  3. Long builds felt frozen ("clicking won't work until it cools"):
 *     the generation watchdog re-serialized the whole 300-layer doc on
 *     every store event, and every stream chunk re-rendered the rail.
 *  4. After the export crash + reload, the plan, build mode and blueprint
 *     were GONE: an over-limit plan field (model prose) failed the strict
 *     record parse, and the recovery fallback dropped those three fields.
 * Laws pinned below: drafted plans always fit the record schema; recovery
 * never strips build state; the watchdog never stringifies per event.
 */

const LONG_PROSE = 'word '.repeat(240); // 1200 chars — over every plan field limit

describe('plan drafting can never poison the persisted record', () => {
  it('truncates model prose to the schema limits so a reload keeps the plan', () => {
    const code = [
      `s1 = BeatRow(1, "hook", 4, "${LONG_PROSE}", "narration", "${LONG_PROSE}", "")`,
      'root = StoryboardBlueprint("Long", "1:1", "2.5dSpatial", 4, [s1])',
    ].join('\n');
    const plan = planFromStoryboardCode(code, { sourcePrompt: 'test prompt', source: 'agent' });
    expect(() => implementationPlanSchema.parse(plan)).not.toThrow();
    expect(plan.beats[0].headline.length).toBeLessThanOrEqual(200);
    expect(plan.beats[0].title.length).toBeLessThanOrEqual(160);
    expect(plan.beats[0].idea.length).toBeLessThanOrEqual(600);
    expect(plan.beats[0].visualDirection.length).toBeLessThanOrEqual(800);
  });
});

describe('record recovery never strips the build state', () => {
  const planFixture = () => implementationPlanSchema.parse({
    id: 'plan_fixture', title: 'Fixture', status: 'building',
    beats: [{ n: 1, role: 'hook', title: 'One', status: 'done' }, { n: 2, role: 'cta', title: 'Two', status: 'pending' }],
    createdAt: 1, updatedAt: 2,
  });

  it('keeps plan, mode and blueprint even when another field fails the strict parse', () => {
    const doc = motionDocSchema.parse({ title: 'T', format: { aspectRatio: '1:1' }, beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, layers: [] }] });
    const raw = {
      id: 'proj_fixture', createdAt: 1, updatedAt: 2, doc,
      rail: [{ bogus: true }], // forces the strict record parse to fail
      opLog: [], aiFlightLog: [],
      implementationPlan: planFixture(), buildMode: 'auto',
      blueprint: { shotsSummary: 'summary', approved: true, updatedAt: 3 },
    };
    expect(projectRecordSchema.safeParse(raw).success).toBe(false);
    const recovered = recoverProjectRecord(raw);
    // Phase 1 foundation migration: a stale mid-build status never resumes
    // silently after reload ('building' -> 'paused') and the retired
    // Manual/Auto mode is cleared. Everything else still survives intact.
    expect(recovered?.implementationPlan?.status).toBe('paused');
    expect(recovered?.implementationPlan?.beats.map((b) => b.status)).toEqual(['done', 'pending']);
    expect(recovered?.buildMode).toBeUndefined();
    expect(recovered?.blueprint?.approved).toBe(true);
  });

  it('round-trips the plan through the real store save/load path', async () => {
    const store = useStudioStore.getState();
    await store.createBlankProject({ aspectRatio: '1:1' });
    useStudioStore.getState().setImplementationPlan(planFixture(), { summary: 'fixture plan', source: 'agent' });
    const active = useStudioStore.getState().activeProject!;
    await saveProject(active);
    const loaded = await getProject(active.id);
    expect(loaded?.implementationPlan?.id).toBe('plan_fixture');
    expect(loaded?.implementationPlan?.beats).toHaveLength(2);
  });
});

describe('long-build UI stays responsive (source guards)', () => {
  it('the plan panel is height-capped with an internally scrolling beat list', () => {
    const css = readFileSync('src/design/shell.css', 'utf-8');
    expect(css).toContain('max-height: min(58%, 520px)');
    expect(css).toMatch(/\.m2m-agent-plan-beats \{[^}]*overflow-y: auto/);
  });

  it('the generation watchdog never re-serializes the doc per store event', () => {
    const railSource = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    expect(railSource).not.toContain('JSON.stringify(next.activeProject.doc)');
    expect(railSource).toContain('doc !== cachedDoc');
  });

  it('streamed UI updates are throttled and rail entries are memoized', () => {
    const railSource = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    expect(railSource).toContain('uiPushDue');
    expect(railSource).toContain('React.memo(function RailEntryView');
  });

  it('the export modal serializes project JSON only when asked', () => {
    const modalSource = readFileSync('src/shell/ExportFlightModal.tsx', 'utf-8');
    expect(modalSource).toContain("inspectorView !== 'json'");
  });
});
