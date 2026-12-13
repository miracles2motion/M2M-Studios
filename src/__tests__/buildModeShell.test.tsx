import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { StudioModeSwitch } from '../shell/StudioModeSwitch';

/**
 * Phase 2 Build screen redesign — source guards (threeModeShell/autoPlanDriver style).
 * The Build segment is watch-only: header + readOnly StageViewport + BuildBottomBar.
 * No AgentRailPanel, no BuildBeatStrip, no Export button, no Inspector.
 */

function buildSegment(): string {
  const source = readFileSync('src/shell/StudioEditor.tsx', 'utf-8');
  const start = source.indexOf("if (studioMode === 'build') {");
  const end = source.indexOf('LAYOUT A', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('Phase 2 — Build segment is watch-only', () => {
  it('renders BuildBottomBar + readOnly StageViewport, not the rail/strip/export/inspector', () => {
    const segment = buildSegment();
    expect(segment).toContain('BuildBottomBar');
    expect(segment).toContain('readOnly');
    expect(segment).not.toContain('AgentRailPanel');
    expect(segment).not.toContain('BuildBeatStrip');
    expect(segment).not.toContain('setExportModalOpen');
    expect(segment).not.toContain('<Download');
    expect(segment).not.toContain('InspectorPanel');
  });

  it('StudioEditor gates editing keys + edit entry points in Build', () => {
    const source = readFileSync('src/shell/StudioEditor.tsx', 'utf-8');
    expect(source).toContain("if (studioMode === 'build') return;");
    expect(source).toContain('canEnterBuild');
    expect(source).toContain('Build is watch-only');
  });

  it('BuildBottomBar carries Prev/Next navigation plus Pause/Play/Retry requests', () => {
    const source = readFileSync('src/shell/BuildBottomBar.tsx', 'utf-8');
    for (const label of ['Prev', 'Next', 'Pause', 'Play', 'Retry', 'Beat ', 'buildPauseRequested', 'buildRetryRequestedBeatN']) {
      expect(source, `BuildBottomBar missing '${label}'`).toContain(label);
    }
    // Requests are transient flags only — never fake agentActivity.
    expect(source).not.toContain('setAgentActivity');
    expect(source).toContain('setBuildPauseRequested');
    expect(source).toContain('setBuildRetryRequestedBeatN');
  });

  it('StageViewport honors readOnly (selection/drag/handles/create/drop suppressed)', () => {
    const source = readFileSync('src/stage/StageViewport.tsx', 'utf-8');
    expect(source).toContain('readOnly?: boolean');
    expect(source).toContain('readOnly');
  });
});

describe('Composer send + column width (regression: send must never vanish)', () => {
  it('send is always rendered (disabled when empty) and the form stretches to the column', () => {
    const rail = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    expect(rail).toContain('<button type="submit" className="m2m-btn m2m-composer-send"');
    expect(rail).toContain('aria-label="Send direction"');
    expect(rail).not.toContain("prompt.trim() !== '' && <button type=\"submit\"");
    const css = readFileSync('src/design/shell.css', 'utf-8');
    expect(css).toContain('align-items: stretch');
    expect(css).toContain('.m2m-plan-studio .m2m-plan-column .m2m-agent-input { width: 100%; min-width: 0; align-self: stretch;');
    expect(css).toContain('.m2m-plan-studio .m2m-plan-column .m2m-composer-dock { width: 100%;');
    expect(css).toContain('.m2m-plan-studio .m2m-composer-send:disabled { opacity: 0.45; }');
  });
});

describe('Phase 2 — Build tab locks without a ready plan', () => {
  it('disables the Build tab with an explanatory title when locked', () => {
    render(<StudioModeSwitch mode="plan" onChange={() => undefined} disabledModes={['build']} lockedTitles={{ build: 'Build unlocks once a plan is ready.' }} />);
    const build = screen.getAllByRole('tab').find((t) => t.getAttribute('data-studio-mode') === 'build');
    expect(build?.getAttribute('aria-disabled')).toBe('true');
    expect(build?.title).toContain('Build unlocks');
  });

  it('leaves all tabs enabled without a lock', () => {
    render(<StudioModeSwitch mode="plan" onChange={() => undefined} />);
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.getAttribute('aria-disabled')).toBe('false');
    }
  });
});
