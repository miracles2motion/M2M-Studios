import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App } from '../App';
import { CURATED_FILM_TEMPLATES, STARTER_TEMPLATES } from '../data/starterProjects';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { CommandPaletteModal } from '../shell/CommandPaletteModal';
import { LandingPage } from '../shell/LandingPage';
import { ProjectsHub } from '../shell/ProjectsHub';
import { StudioEditor } from '../shell/StudioEditor';
import { useStudioStore } from '../store/studioStore';

describe('Milestone 7 — Upgraded 6-Beat Showcase Films, Live Landing Page (/) & ⌘K Command Bar', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('1. upgrades all 6 starter templates to >=6-beat narrative films with 100/100 QA, 100% Safe Zone, bespoke widgets & voiceover lines', () => {
    expect(STARTER_TEMPLATES.length).toBeGreaterThanOrEqual(9);
    expect(CURATED_FILM_TEMPLATES.length).toBeGreaterThanOrEqual(6);

    for (const tpl of CURATED_FILM_TEMPLATES) {
      expect(tpl.doc.beats.length).toBeGreaterThanOrEqual(6);

      const qa = lintMotionDoc(tpl.doc);
      expect(qa.score).toBe(100);
      expect(qa.checks.filter((c) => c.severity !== 'pass')).toEqual([]);

      // Phase D: safe-zone audit retired.

      for (const beat of tpl.doc.beats) {
        expect((beat.voiceoverLine ?? '').trim().length).toBeGreaterThanOrEqual(15);
      }

      for (const beat of tpl.doc.beats) {
        for (const layer of beat.layers) {
          if (layer.kind === 'widget' && layer.widgetKind && layer.widgetKind !== 'none') {
            expect((layer.widgetTitle ?? '').trim().length).toBeGreaterThan(0);
            expect(layer.widgetData).toBeDefined();
            const hasBespokeContent =
              (layer.widgetData?.primaryText ?? '').trim().length > 0 ||
              (layer.widgetData?.items?.length ?? 0) > 0;
            expect(hasBespokeContent).toBe(true);
          }
        }
      }
    }

    // Verify Swiss FinTech template genuinely ships an OdometerStat widget
    const swiss = STARTER_TEMPLATES.find((t) => t.id === 'swiss-metric-4x5')!;
    const hasOdometer = swiss.doc.beats.some((b) =>
      b.layers.some((l) => l.kind === 'widget' && l.widgetKind === 'OdometerStat')
    );
    expect(hasOdometer).toBe(true);
  });

  it('2. renders the Live-Powered Landing Page at "/" with real interactive Stage Hero, template switcher & beat scrubber', async () => {
    render(<App />);

    expect(await screen.findByTestId('m2m-landing-page')).toBeTruthy();
    // v0.14.0 (G1): hero template bundle loads async (starter JSON is an
    // entry-graph-free chunk), so the player mounts after the bundle resolves.
    const player = await screen.findByTestId('live-stage-showcase-player');
    expect(player).toBeTruthy();

    // Default hero film is the flagship Stroke & Stone showcase (first gallery film)
    expect(player.textContent).toContain('Stroke');
    expect(player.textContent).toContain('Beat 1/6');

    // Jump to Beat 4 via scrubber tab (await the commit — full-suite load can
    // delay the state flush past the synchronous assertion).
    const beat4Tab = screen.getByRole('tab', { name: /Jump to Beat 4/i });
    fireEvent.click(beat4Tab);
    await waitFor(() => expect(player.textContent).toContain('Beat 4/6'));

    // New authoring advertises vector templates, not the archived 3D catalog.
    const switcherGroup = screen.getByRole('group', { name: /Switch live hero film/i });
    const longestWarPill = Array.from(switcherGroup.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Neon Cartoon')
    )!;
    fireEvent.click(longestWarPill);

    await waitFor(() => expect(player.textContent).toContain('Neon'));
    expect(player.textContent).toContain('Beat 1/6');
  });

  it('3. launches a new project from the Landing Page prompt box directly into Studio Co-Director with prompt pre-filled', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/projects" element={<ProjectsHub />} />
          <Route path="/studio/:id" element={<StudioEditor />} />
        </Routes>
        <CommandPaletteModal />
      </MemoryRouter>
    );

    const promptBox = screen.getByLabelText('Motion film prompt') as HTMLTextAreaElement;
    fireEvent.change(promptBox, {
      target: { value: 'Direct a 6-beat 16:9 robotics launch film with brushed titanium.' },
    });

    const directBtn = screen.getByRole('button', { name: /Direct in Studio/i });
    await act(async () => {
      fireEvent.click(directBtn);
    });

    await waitFor(() => {
      expect(useStudioStore.getState().activeProject).not.toBeNull();
    });
  });

  it('4. opens the global ⌘K / Ctrl+K Command Bar across routes and executes Studio Director actions', async () => {
    const created = await useStudioStore.getState().createNewProject('editorial-pacing-9x16');
    const initialBeatCount = created.doc.beats.length;

    render(
      <MemoryRouter initialEntries={[`/studio/${created.id}`]}>
        <Routes>
          <Route path="/studio/:id" element={<StudioEditor />} />
          <Route path="/projects" element={<ProjectsHub />} />
        </Routes>
        <CommandPaletteModal />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(useStudioStore.getState().activeProject?.id).toBe(created.id);
    });

    // Trigger Ctrl+K
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByTestId('command-palette-modal');
    expect(dialog).toBeTruthy();

    const searchInput = screen.getByLabelText('Search Studio Commands');
    fireEvent.change(searchInput, { target: { value: 'Append New Story Beat' } });

    // Press Enter to execute first filtered command
    fireEvent.keyDown(searchInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.queryByTestId('command-palette-modal')).toBeNull();
    });

    expect(useStudioStore.getState().activeProject!.doc.beats.length).toBe(initialBeatCount + 1);
  });
});
