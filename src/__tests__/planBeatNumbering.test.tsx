import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { advancePlanAfterCommit, applyRevisionPreservingProgress, markBeatBuilding, nextPendingBeat } from '../ai/implementationPlan';
import { planFromStoryboardCode } from '../ai/planParser';

import { createBlankProjectRecord } from '../data/starterProjects';
import { buildProjectJsonExport, importProjectJson } from '../export/projectJson';
import { recoverProjectRecord } from '../persist/db';
import { AgreementsDrawer } from '../rail/AgreementsDrawer';
import { useStudioStore } from '../store/studioStore';
import { implementationPlanSchema, type ImplementationPlan } from '../types/motionDoc';

const TITLES = [
  'EVERY APP TALKS', 'MEET THE WAITER', 'TABLE · WAITER · KITCHEN', 'YOU PLACE AN ORDER', 'THE KITCHEN ANSWERS',
  'A SHARED LANGUAGE', 'REQUEST → RESPONSE', 'YOU NEVER SEE IT', 'NO WAITER, NO DINNER', 'THAT IS AN API',
];
const SEQUENTIAL = TITLES.map((_, index) => index + 1);
const DUPLICATE = [1, 1, 3, 4, 5, 6, 7, 8, 9, 10];

function planCode(numbers = SEQUENTIAL, titles = TITLES) {
  const refs = numbers.map((_, index) => `s${index + 1}`);
  return [
    `root = StoryboardBlueprint("API Explained", "9:16", "2.5dSpatial", ${numbers.length * 4}, [${refs.join(', ')}])`,
    ...numbers.map((number, index) => `s${index + 1} = BeatRow(${number}, "premise", 4, ${JSON.stringify(titles[index] ?? `Extra beat ${index + 1}`)}, "", "", "")`),
  ].join('\n');
}

const draft = (numbers = SEQUENTIAL, titles = TITLES) => planFromStoryboardCode(planCode(numbers, titles), { sourcePrompt: 'Explain APIs', source: 'agent' });
const legacy = (): ImplementationPlan => ({ ...draft(), beats: draft().beats.map((beat, index) => ({ ...beat, n: DUPLICATE[index] })) });
const numbers = (plan: ImplementationPlan) => plan.beats.map((beat) => beat.n);

function openDrawer(plan: ImplementationPlan) {
  const project = createBlankProjectRecord();
  useStudioStore.setState({ activeProject: { ...project, implementationPlan: plan }, agreementsOpen: true, brandEditorOpen: false });
  return render(<AgreementsDrawer onHandover={() => undefined} onApplyOrientation={() => undefined} />);
}

afterEach(() => {
  cleanup();
  useStudioStore.setState({ activeProject: null, agreementsOpen: false, brandEditorOpen: false });
});

describe('implementation plan beat numbering', () => {
  it('renumbers the screenshot’s duplicate 1 to 2 without dropping or reordering any shots', () => {
    const plan = draft(DUPLICATE);
    expect(numbers(plan)).toEqual(SEQUENTIAL);
    expect(plan.beats.map((beat) => beat.title)).toEqual(TITLES);
    expect(plan.beats[1]).toMatchObject({ n: 2, title: 'MEET THE WAITER', status: 'pending' });
    expect(plan.totalSeconds).toBe(40);
    expect(new Set(numbers(plan)).size).toBe(10);
  });

  it('uses the ordered shots list, not gaps or misleading unique model labels', () => {
    const plan = draft([8, 3, 3, 12]);
    expect(numbers(plan)).toEqual([1, 2, 3, 4]);
    expect(plan.beats.map((beat) => beat.title)).toEqual(TITLES.slice(0, 4));
    const shuffled = draft([3, 1, 2]);
    expect(numbers(shuffled)).toEqual([1, 2, 3]);
    expect(shuffled.beats.map((beat) => beat.title)).toEqual(TITLES.slice(0, 3));
  });

  it('keeps all 128 allowed beats sequential and rejects an oversized plan rather than dropping shots', () => {
    const max = draft(Array.from({ length: 128 }, () => 1));
    expect(numbers(max)).toEqual(Array.from({ length: 128 }, (_, index) => index + 1));
    expect(() => draft(Array.from({ length: 129 }, () => 1))).toThrow(/more than 128 beats/);
  });

  it('keeps scoped revision and build status attached to the second beat only', () => {
    const base = draft();
    const revised = draft(DUPLICATE, TITLES.map((title, index) => index === 1 ? 'A WAITER EXPLAINS' : title));
    const scoped = applyRevisionPreservingProgress(base, revised, 2);
    expect(scoped.revertedCount).toBe(0);
    expect(numbers(scoped.plan)).toEqual(SEQUENTIAL);
    expect(scoped.plan.beats[1]).toMatchObject({ n: 2, title: 'A WAITER EXPLAINS', status: 'needs-change' });
    expect(scoped.plan.beats[0]).toMatchObject({ n: 1, title: TITLES[0], status: 'pending' });
    expect(scoped.plan.beats[2]).toMatchObject({ n: 3, title: TITLES[2], status: 'pending' });
    const building = markBeatBuilding(scoped.plan, 2);
    expect(building.beats.filter((beat) => beat.status === 'building').map((beat) => beat.n)).toEqual([2]);
    const committed = advancePlanAfterCommit(building, 2, 'linked-second').plan;
    expect(committed.beats[1]).toMatchObject({ n: 2, status: 'done', beatId: 'linked-second' });
    expect(committed.beats[0].status).toBe('pending');
    const old = legacy();
    old.beats[1] = { ...old.beats[1], beatId: 'legacy-second' };
    const repairedRevision = applyRevisionPreservingProgress(old, revised, 2);
    expect(repairedRevision.plan.beats[1]).toMatchObject({ n: 2, title: 'A WAITER EXPLAINS', status: 'needs-change', beatId: 'legacy-second' });
    expect(repairedRevision.revertedCount).toBe(0);
  });

  it('commits ten sequential beats without skipping the waiter or ticking earlier work', () => {
    let plan = draft(DUPLICATE);
    for (const n of SEQUENTIAL) {
      expect(nextPendingBeat(plan)?.n).toBe(n);
      plan = markBeatBuilding(plan, n);
      const result = advancePlanAfterCommit(plan, n, `doc-${n}`);
      expect(result.outcome).toBe(n === 10 ? 'complete' : 'continue');
      plan = result.plan;
      expect(plan.beats[n - 1]).toMatchObject({ n, title: TITLES[n - 1], status: 'done', beatId: `doc-${n}` });
      expect(plan.beats.slice(0, n).every((beat) => beat.status === 'done')).toBe(true);
      expect(plan.beats.slice(n).every((beat) => beat.status === 'pending')).toBe(true);
    }
    expect(plan.status).toBe('complete');
    expect(nextPendingBeat(plan)).toBeUndefined();
  });

  it('repairs already-saved plans without losing titles, statuses or document links', () => {
    const old = legacy();
    old.beats[0] = { ...old.beats[0], status: 'done', beatId: 'doc-one' };
    old.beats[1] = { ...old.beats[1], status: 'needs-change', beatId: 'doc-two' };
    old.failedBeatNumber = 1;
    old.needsChangeBeatId = 'doc-two';
    old.handoverSnapshot = { beats: old.beats.map((beat) => ({ n: beat.n, title: beat.title })) };
    const project = { ...createBlankProjectRecord(), implementationPlan: old };
    const strict = recoverProjectRecord(project)!;
    const fallback = recoverProjectRecord({ ...project, rail: [{ bogus: true }] })!;
    for (const recovered of [strict, fallback]) {
      expect(numbers(recovered.implementationPlan!)).toEqual(SEQUENTIAL);
      expect(recovered.implementationPlan!.beats[0]).toMatchObject({ n: 1, status: 'done', beatId: 'doc-one' });
      expect(recovered.implementationPlan!.beats[1]).toMatchObject({ n: 2, title: TITLES[1], status: 'needs-change', beatId: 'doc-two' });
      expect(recovered.implementationPlan!.failedBeatNumber).toBe(2);
      expect(recovered.implementationPlan!.needsChangeBeatId).toBe('doc-two');
      expect(recovered.implementationPlan!.handoverSnapshot?.beats?.map((beat) => beat.n)).toEqual(SEQUENTIAL);
    }
    expect(numbers(old)).toEqual(DUPLICATE);
    expect(implementationPlanSchema.parse(old).beats.map((beat) => beat.n)).toEqual(SEQUENTIAL);
  });

  it('normalizes live store updates and imported plans as well as saved plans', () => {
    const project = createBlankProjectRecord();
    useStudioStore.setState({ activeProject: project });
    useStudioStore.getState().setImplementationPlan(legacy());
    expect(numbers(useStudioStore.getState().activeProject!.implementationPlan!)).toEqual(SEQUENTIAL);
    const payload = buildProjectJsonExport({ project, includeDiagnostics: false, uiInteractionLog: [], renderDiagnostics: [] });
    payload.implementationPlan = legacy();
    const imported = importProjectJson(JSON.stringify(payload));
    expect(numbers(imported.implementationPlan!)).toEqual(SEQUENTIAL);
    expect(imported.implementationPlan!.beats.map((beat) => beat.title)).toEqual(TITLES);
  });

  it('shows 1–10 in Agreements and expands only the selected beat, even for an old in-memory plan', () => {
    const { container } = openDrawer(legacy());
    const labels = [...container.querySelectorAll('.m2m-agreements-beat-n')].map((label) => label.textContent);
    expect(labels).toEqual(SEQUENTIAL.map(String));
    const first = screen.getByRole('button', { name: /EVERY APP TALKS/ });
    const second = screen.getByRole('button', { name: /MEET THE WAITER/ });
    expect(first.getAttribute('aria-controls')).toBe('beat-detail-1');
    expect(second.getAttribute('aria-controls')).toBe('beat-detail-2');
    fireEvent.click(second);
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelectorAll('#beat-detail-2')).toHaveLength(1);
    expect(document.querySelector('#beat-detail-2')?.textContent).toContain('MEET THE WAITER');
    fireEvent.click(first);
    expect(second.getAttribute('aria-expanded')).toBe('false');
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('#beat-detail-2')).toBeNull();
  });
});
