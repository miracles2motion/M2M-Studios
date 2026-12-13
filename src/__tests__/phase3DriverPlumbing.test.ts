import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { canEnterEditor, type AgentActivity } from '../store/studioStore';

/**
 * Phase 3 mode decoupling + pause/resume plumbing + queue consumption.
 * Pure lock tests plus source guards in the existing style. Queue CONSUMPTION
 * executes at beat boundaries in the drivers (not unit-simulated here).
 */

const activity = (kind: AgentActivity['kind']): AgentActivity => ({ kind });

describe('canEnterEditor (pure)', () => {
  it('locks only while a build is actively running', () => {
    const building = { status: 'building' } as { status: 'building'; beats: [] } & Parameters<typeof canEnterEditor>[0];
    expect(canEnterEditor({ ...building, beats: [] } as never, activity('building'))).toBe(false);
    expect(canEnterEditor({ ...building, beats: [] } as never, activity('responding'))).toBe(false);
  });

  it('stays open for paused/needs-decision/idle/complete activity', () => {
    const building = { status: 'building', beats: [] };
    for (const kind of ['paused', 'needs-decision', 'idle', 'complete'] as const) {
      expect(canEnterEditor(building as never, activity(kind)), kind).toBe(true);
    }
    expect(canEnterEditor(building as never, null)).toBe(true);
  });

  it('stays open when no build is running', () => {
    for (const status of ['draft', 'paused', 'complete', 'awaiting-handover', 'rejected', 'superseded', undefined] as const) {
      expect(canEnterEditor(status === undefined ? null : ({ status, beats: [] } as never), activity('building')), String(status)).toBe(true);
    }
  });
});

describe('Phase 3 — source guards', () => {
  const rail = () => readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
  const shell = () => readFileSync('src/shell/StudioEditor.tsx', 'utf-8');
  const store = () => readFileSync('src/store/studioStore.ts', 'utf-8');
  const bar = () => readFileSync('src/shell/BuildBottomBar.tsx', 'utf-8');

  it('Editor lock is wired in every switch instance + changeStudioMode + Projects buttons', () => {
    const src = shell();
    expect(src).toContain('canEnterEditor');
    expect(src).toContain('Pause the agent first to enter Editor.');
    expect(src).toContain("m === 'editor'");
    expect(src).toContain('projectSwitchLocked');
    expect(src).toContain('Pause the agent first to leave this film.');
    expect(src).toContain('disabled={projectSwitchLocked}');
    // Plan switching is never gated.
    expect(src).not.toMatch(/m === 'plan' && !canEnter/);
  });

  it('transient mode requests flow store -> shell with guards', () => {
    expect(store()).toContain('studioModeRequest');
    expect(store()).toContain('setStudioModeRequest');
    const src = shell();
    expect(src).toContain('studioModeRequest');
    expect(src).toContain('setStudioModeRequest(null)');
  });

  it('pause is consumed at beat boundaries in both drivers, never mid-request', () => {
    const src = rail();
    expect(src).toContain('consumePauseAtBoundary');
    // Def + driver-loop top + post-commit + chunked run() loop.
    expect(src.split('consumePauseAtBoundary(').length - 1).toBeGreaterThanOrEqual(4);
    expect(src).toContain('g.chunkedRebuild || plannedChunks');
  });

  it('queue drains at boundaries with cat4 halt semantics', () => {
    const src = rail();
    for (const token of [
      'consumeQueueAtBoundary',
      'clearPlanConcernsByIds',
      'markBeatNeedsChange',
      'Plan change requested during build',
      'Owner notes queued during build',
      "implementationPlanStatusSchema.safeParse('needs-change')",
      'do not rebuild finished beats',
    ]) {
      expect(src, `missing '${token}'`).toContain(token);
    }
  });

  it('stop/fail/cat4-halt return to Plan from Build (pause never switches)', () => {
    const src = rail();
    expect(src.split("setProjectStudioMode('plan'").length - 1).toBeGreaterThanOrEqual(3);
    // Pause path persists 'paused' without touching the mode.
    expect(src).toContain("withPlanStatus(livePlan, 'paused')");
  });

  it('resume/stop flags + mount consumption exist in rail and bottom bar (no callback registry)', () => {
    const src = rail();
    for (const token of [
      'resumeRequestedAt',
      'stopRequestedAt',
      'stopOrphanedBuild',
      'preserveGenerationOnUnmountForProject',
      'resumePausedBuild',
      'Stopped from Build controls.',
    ]) {
      expect(src, `rail missing '${token}'`).toContain(token);
    }
    // The stale-closure registry is gone by design: flags cannot go stale.
    expect(src).not.toContain('setBuildResumer');
    expect(src).not.toContain('setBuildStopper');
    const bottom = bar();
    for (const token of ['setResumeRequestedAt', 'setStopRequestedAt', 'Stop']) {
      expect(bottom, `bottom bar missing '${token}'`).toContain(token);
    }
    expect(bottom).not.toContain('buildResumer');
    expect(bottom).not.toContain('buildStopper');
  });

  it('project-switch guard + stale-build reload fallback are wired', () => {
    expect(store()).toContain('canEnterEditor');
    expect(store()).toContain('current.id !== id');
    const src = shell();
    expect(src).toContain("still.id !== id");
    expect(src).toContain("planStatus === 'paused'");
  });
});
