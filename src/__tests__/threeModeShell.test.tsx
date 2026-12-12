import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StudioModeSwitch, readStoredStudioMode } from '../shell/StudioModeSwitch';

describe('Three-mode shell switch', () => {
  it('renders Plan/Build/Editor tabs with Plan available', () => {
    render(<StudioModeSwitch mode="plan" onChange={() => undefined} />);
    expect(screen.getByText('Plan')).toBeTruthy();
    expect(screen.getByText('Build')).toBeTruthy();
    expect(screen.getByText('Editor')).toBeTruthy();
  });
  it('defaults to plan when nothing stored (non-window env)', () => {
    expect(readStoredStudioMode()).toBe('plan');
  });
  it('marks the active mode', () => {
    render(<StudioModeSwitch mode="build" onChange={() => undefined} />);
    const tabs = screen.getAllByRole('tab');
    const build = tabs.find((t) => t.getAttribute('data-studio-mode') === 'build');
    expect(build?.getAttribute('aria-selected')).toBe('true');
  });
});

import { resolveInitialStudioMode } from '../shell/StudioModeSwitch';
describe('resolveInitialStudioMode (per-project default)', () => {
  it('explicit project mode always wins', () => {
    expect(resolveInitialStudioMode('editor', 0)).toBe('editor');
    expect(resolveInitialStudioMode('plan', 5)).toBe('plan');
    expect(resolveInitialStudioMode('build', 0)).toBe('build');
  });
  it('invalid/absent ALWAYS opens in Plan/chat (owner rule v0.10.67 — new projects never inherit last-used mode)', () => {
    expect(resolveInitialStudioMode(undefined, 0)).toBe('plan');
    expect(resolveInitialStudioMode(undefined, 5)).toBe('plan');
    expect(resolveInitialStudioMode(null, 3)).toBe('plan');
    expect(resolveInitialStudioMode('bogus', 3)).toBe('plan');
  });
});
