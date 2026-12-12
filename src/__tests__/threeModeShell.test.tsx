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
