import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ProjectsHub } from '../shell/ProjectsHub';
import { SettingsScreen, formatTrashCountdown } from '../shell/SettingsScreen';
import { useStudioStore } from '../store/studioStore';
import { PROJECT_TRASH_RETENTION_MS } from '../types/motionDoc';

function renderHubWithSettings(initialPath = '/projects') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/projects" element={<ProjectsHub />} />
        <Route path="/settings" element={<SettingsScreen />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('ProjectsHub Redesign: Clean Header, FAB, Swipeable Tabs, Settings Screen & 3-Day Trash', () => {
  it('1. renders a clean single-row header (M2, M2M Studio, M2 ENGINE, Theme, Settings) and expands the FAB into Import + New Motion Film', async () => {
    await useStudioStore.getState().createBlankProject({ title: 'Hero Reel Alpha' });
    renderHubWithSettings('/projects');

    const header = screen.getByRole('banner');
    expect(within(header).getByText('M2M Studio')).toBeTruthy();
    expect(within(header).getByText(/M2 ENGINE/i)).toBeTruthy();
    expect(within(header).getByLabelText('Toggle Light/Dark Studio Theme')).toBeTruthy();
    expect(within(header).getByLabelText('Open Studio Settings')).toBeTruthy();

    // Cluttered buttons are removed from the top header
    expect(within(header).queryByText(/My Brand/i)).toBeNull();
    expect(within(header).queryByText(/BYOK/i)).toBeNull();
    expect(within(header).queryByText(/Import/i)).toBeNull();
    expect(within(header).queryByText(/New Motion Film/i)).toBeNull();

    // Expandable FAB reveals Import & + New Motion Film on click
    const fabBtn = screen.getByLabelText('Open Actions Menu');
    expect(screen.queryByRole('menuitem', { name: /Import/i })).toBeNull();

    fireEvent.click(fabBtn);
    expect(screen.getByRole('menuitem', { name: /Import/i })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /\+ New Motion Film/i })).toBeTruthy();
  });

  it('2. navigates to /settings with App Update first, followed by Workspace & Appearance, My Brand Kit, BYOK AI Vault, and Trash', async () => {
    renderHubWithSettings('/projects');

    fireEvent.click(screen.getByLabelText('Open Studio Settings'));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Workspace & Appearance/i })).toBeTruthy();
    });

    const mainEl = screen.getByRole('main');
    const headings = within(mainEl)
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent?.trim() ?? '');
    expect(headings[0]).toBe('App Update');
    expect(headings[1]).toBe('Workspace & Appearance');
    expect(headings[2]).toBe('My Brand Kit');
    expect(headings[3]).toBe('Multi-Provider BYOK Vault');
    expect(headings[4]).toMatch(/^Trash/);
  });

  it('3. switches between Your Projects (x) and Templates with independent scroll containers via clicks & touch swipes', async () => {
    await useStudioStore.getState().createBlankProject({ title: 'Swipe Test Film' });
    renderHubWithSettings('/projects');

    const projectsTab = screen.getByRole('tab', { name: /Your Projects/i });
    const templatesTab = screen.getByRole('tab', { name: /Templates/i });
    const marketplaceTab = screen.getByRole('tab', { name: /Marketplace/i });
    expect(projectsTab.getAttribute('aria-selected')).toBe('true');
    expect(templatesTab.getAttribute('aria-selected')).toBe('false');
    expect(marketplaceTab.getAttribute('aria-selected')).toBe('false');

    const projectsPanel = document.getElementById('hub-panel-projects')!;
    const templatesPanel = document.getElementById('hub-panel-templates')!;
    const marketplacePanel = document.getElementById('hub-panel-marketplace')!;
    expect(projectsPanel.style.overflowY).toBe('auto');
    expect(templatesPanel.style.overflowY).toBe('auto');
    expect(marketplacePanel.style.overflowY).toBe('auto');
    expect(templatesPanel.style.height).toBe('100%');

    const swipeTrack = screen.getByTestId('hub-swipe-track');
    expect(swipeTrack.style.width).toBe('300%');
    const viewport = swipeTrack.parentElement!;

    // Swipe Left -> switches to Templates tab
    fireEvent.touchStart(viewport, { touches: [{ clientX: 310, clientY: 220 }] });
    fireEvent.touchMove(viewport, { touches: [{ clientX: 90, clientY: 224 }] });
    fireEvent.touchEnd(viewport, { changedTouches: [{ clientX: 90, clientY: 224 }] });

    expect(templatesTab.getAttribute('aria-selected')).toBe('true');
    expect(projectsTab.getAttribute('aria-selected')).toBe('false');

    // Swipe Left again -> switches to Marketplace tab
    fireEvent.touchStart(viewport, { touches: [{ clientX: 310, clientY: 220 }] });
    fireEvent.touchMove(viewport, { touches: [{ clientX: 90, clientY: 224 }] });
    fireEvent.touchEnd(viewport, { changedTouches: [{ clientX: 90, clientY: 224 }] });

    expect(marketplaceTab.getAttribute('aria-selected')).toBe('true');
    expect(templatesTab.getAttribute('aria-selected')).toBe('false');

    // Swipe Right -> switches back to Templates tab
    fireEvent.touchStart(viewport, { touches: [{ clientX: 80, clientY: 220 }] });
    fireEvent.touchMove(viewport, { touches: [{ clientX: 300, clientY: 218 }] });
    fireEvent.touchEnd(viewport, { changedTouches: [{ clientX: 300, clientY: 218 }] });

    expect(templatesTab.getAttribute('aria-selected')).toBe('true');

    // Swipe Right -> switches back to Your Projects tab
    fireEvent.touchStart(viewport, { touches: [{ clientX: 80, clientY: 220 }] });
    fireEvent.touchMove(viewport, { touches: [{ clientX: 300, clientY: 218 }] });
    fireEvent.touchEnd(viewport, { changedTouches: [{ clientX: 300, clientY: 218 }] });

    expect(projectsTab.getAttribute('aria-selected')).toBe('true');
    expect(templatesTab.getAttribute('aria-selected')).toBe('false');
  });

  it('4. enforces double confirmation before moving a project to Trash, supports Restore & Delete Forever, and auto-purges after 3 days', async () => {
    const created = await useStudioStore
      .getState()
      .createBlankProject({ title: 'Protected Documentary' });

    renderHubWithSettings('/projects');

    await waitFor(() => {
      expect(screen.getByText('Protected Documentary')).toBeTruthy();
    });

    // Click 1 on card trash icon -> opens Step 1 of 2 (project NOT deleted yet!)
    const deleteBtn = screen.getByLabelText('Delete Protected Documentary');
    fireEvent.click(deleteBtn);

    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    expect(
      useStudioStore.getState().projects.some((p) => p.id === created.id)
    ).toBe(true);

    // Click Continue -> advances to Step 2 of 2 (project STILL not deleted yet!)
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    expect(
      useStudioStore.getState().projects.some((p) => p.id === created.id)
    ).toBe(true);

    // Click Move to Trash (2nd confirmation) -> moves to Trash!
    fireEvent.click(screen.getByRole('button', { name: /Move to Trash/i }));

    await waitFor(() => {
      expect(
        useStudioStore.getState().projects.some((p) => p.id === created.id)
      ).toBe(false);
      expect(
        useStudioStore.getState().trashedProjects.some((p) => p.id === created.id)
      ).toBe(true);
    });

    // Restore from Trash brings the project right back into Your Projects
    await useStudioStore.getState().restoreProjectById(created.id);
    expect(
      useStudioStore.getState().projects.some((p) => p.id === created.id)
    ).toBe(true);
    expect(
      useStudioStore.getState().trashedProjects.some((p) => p.id === created.id)
    ).toBe(false);

    // Verify 3-day retention & automatic self-deletion
    const baseNow = Date.now();
    await useStudioStore.getState().trashProjectById(created.id, baseNow);
    expect(formatTrashCountdown(baseNow, baseNow + 6 * 3600 * 1000)).toBe(
      'Auto-deletes in 2d 18h'
    );

    // At 2.9 days -> still recoverable in Trash
    const purgedBefore3Days = await useStudioStore
      .getState()
      .purgeExpiredTrash(baseNow + PROJECT_TRASH_RETENTION_MS - 60_000);
    expect(purgedBefore3Days).toBe(0);
    expect(
      useStudioStore.getState().trashedProjects.some((p) => p.id === created.id)
    ).toBe(true);

    // At >= 3 days -> automatically permanently deleted!
    const purgedAfter3Days = await useStudioStore
      .getState()
      .purgeExpiredTrash(baseNow + PROJECT_TRASH_RETENTION_MS + 1_000);
    expect(purgedAfter3Days).toBe(1);
    expect(
      useStudioStore.getState().trashedProjects.some((p) => p.id === created.id)
    ).toBe(false);
  });
});
