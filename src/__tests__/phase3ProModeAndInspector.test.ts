// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { InspectorPanel } from '../inspector/InspectorPanel';
import {
  PRO_MODE_STORAGE_KEY,
  readStoredProMode,
  writeStoredProMode,
} from '../shell/StudioEditor';
import { CommandPaletteModal, triggerCommandPaletteOpen } from '../shell/CommandPaletteModal';
import { useStudioStore } from '../store/studioStore';
import { motionDocSchema, normalizeMotionDoc } from '../types/motionDoc';
import { getProceduralStudioEnvMap } from '../stage/three/materials3d';
import { BUILTIN_TASTE_SKILLS, saveSkillToLibrary } from '../marketplace/tasteSkillsRegistry';
import { importMarkdownSkill } from '../marketplace/skillImport';
import { studioCommandRegistry } from '../ops/studioCommandRegistry';
import '../ai/studioEdits';

function seedTestProject() {
  const baseDoc = normalizeMotionDoc(
    motionDocSchema.parse({
      format: { aspectRatio: '9:16', fps: 30, resolutionTier: '1080p' },
      beats: [{ id: 'beat_intro', role: 'hook', durationSec: 3.5, layers: [] }],
    })
  );
  const doc = normalizeMotionDoc(
    motionDocSchema.parse({
      ...baseDoc,
      title: 'Aurora Launch Film',
      background: {
        ...baseDoc.background,
        reflectionEnv: 'studio',
      },
      componentDefinitions: [
        {
          id: 'comp_cta_pill',
          name: 'Primary CTA Pill',
          updatedAt: Date.now(),
          layers: [
            {
              id: 'cta_pill_text',
              kind: 'text',
              name: 'CTA Label',
              text: 'Start Creating',
              x: 50,
              y: 78,
              w: 60,
              h: 10,
            },
          ],
        },
      ],
      beats: [
        {
          ...baseDoc.beats[0],
          id: 'beat_intro',
          role: 'hook',
          displayName: 'Solaris Intro Beat',
          headline: 'Velocity Meets Craft',
          layers: [
            {
              id: 'layer_headline_1',
              kind: 'text',
              name: 'Hero Kinetic Headline',
              text: 'Quantum *Motion* Studio',
              x: 50,
              y: 30,
              w: 80,
              h: 18,
            },
            {
              id: 'layer_bot_3d',
              kind: 'model3d',
              name: 'Orbital Drone Assembly',
              assembly3d: 'Group3D',
              x: 50,
              y: 58,
              w: 56,
              h: 40,
              parts3d: [
                {
                  id: 'core_chassis',
                  kind: 'Primitive3D',
                  primitiveShape: 'sphere',
                  primitiveColor: '#3B82F6',
                  opacity: 1,
                  emissiveIntensity: 0.4,
                },
                {
                  id: 'wing_ring',
                  parentPartId: 'core_chassis',
                  kind: 'Primitive3D',
                  primitiveShape: 'torus',
                  primitiveColor: '#F59E0B',
                  opacity: 0.85,
                  oscillate: {
                    ampY: 0.12,
                    speed: 1.5,
                  },
                },
              ],
            },
          ],
        },
      ],
    })
  );

  const emptyLedger = {
    updatedAt: Date.now(),
    beats: [],
    goal: '',
    decisions: [],
    openQuestions: [],
  };

  const projectRecord = {
    id: 'proj_aurora_test',
    createdAt: Date.now() - 5000,
    updatedAt: Date.now(),
    trashedAt: null,
    doc,
    rail: [],
    opLog: [],
    aiFlightLog: [],
    intentLedger: emptyLedger,
  };

  const secondaryProject = {
    id: 'proj_kinetic_reel',
    createdAt: Date.now() - 10000,
    updatedAt: Date.now() - 2000,
    trashedAt: null,
    doc: normalizeMotionDoc(
      motionDocSchema.parse({
        title: 'Kinetic Product Reel',
        format: { aspectRatio: '16:9', fps: 30, resolutionTier: '1080p' },
        beats: [{ id: 'beat_sec_1', role: 'hook', durationSec: 3.2, layers: [] }],
      })
    ),
    rail: [],
    opLog: [],
    aiFlightLog: [],
    intentLedger: emptyLedger,
  };

  useStudioStore.setState({
    activeProject: projectRecord,
    projects: [projectRecord, secondaryProject],
    selectedBeatId: 'beat_intro',
    selectedLayerId: 'layer_bot_3d',
    selectedLayerIds: ['layer_bot_3d'],
    inspectorTab: 'properties',
  });

  return { projectRecord, secondaryProject };
}

beforeEach(() => {
  window.localStorage.clear();
  seedTestProject();
});

afterEach(() => {
  cleanup();
});

describe('Slice A3-3: Watermark copy, Pro Mode, 3D Part Tree, IBL reflectionEnv & Global ⌘K Search', () => {
  it('removes fake SaaS tier copy from InspectorPanel.tsx and renders honest Studio Corner Badge copy', () => {
    const source = readFileSync(
      join(process.cwd(), 'src', 'inspector', 'InspectorPanel.tsx'),
      'utf8'
    );
    expect(source).not.toContain('Included on Free tier');
    expect(source).not.toContain('Pro plan unlock ready');
    expect(source).toContain('Studio Corner Badge — Toggle or swap with your Brand Kit logo');

    render(React.createElement(InspectorPanel, { forcedSection: 'look', proMode: true }));
    expect(
      screen.getByText('Studio Corner Badge — Toggle or swap with your Brand Kit logo')
    ).toBeTruthy();
  });

  it('persists proMode in localStorage (defaults to true) and hides Pro-only inspector sections in Create Mode', () => {
    expect(readStoredProMode()).toBe(true);

    writeStoredProMode(false);
    expect(window.localStorage.getItem(PRO_MODE_STORAGE_KEY)).toBe('false');
    expect(readStoredProMode()).toBe(false);

    writeStoredProMode(true);
    expect(window.localStorage.getItem(PRO_MODE_STORAGE_KEY)).toBe('true');
    expect(readStoredProMode()).toBe(true);

    // Pro Mode shows advanced 3D lighting rig section in Style tab
    const { rerender } = render(
      React.createElement(InspectorPanel, { forcedSection: 'look', proMode: true })
    );
    expect(screen.getByTestId('pro-lighting-rig-section')).toBeTruthy();

    // Create Mode hides advanced 3D lighting rig section while keeping Reflection Environment
    rerender(React.createElement(InspectorPanel, { forcedSection: 'look', proMode: false }));
    expect(screen.queryByTestId('pro-lighting-rig-section')).toBeNull();
    expect(screen.getByTestId('reflection-env-select')).toBeTruthy();

    // Create Mode shows calm hint in Props tab instead of raw MotionSystemsSection
    rerender(React.createElement(InspectorPanel, { forcedSection: 'properties', proMode: false }));
    expect(screen.getByTestId('create-mode-inspector-hint')).toBeTruthy();
  });

  it('renders expandable 3D Part-Tree Inspector for Group3D layers with inline color, oscillate badge, and visibility/opacity controls', () => {
    render(React.createElement(InspectorPanel, { forcedSection: 'properties', proMode: true }));

    const tree = screen.getByTestId('part-tree-inspector');
    expect(tree).toBeTruthy();
    expect(screen.getByTestId('part-tree-row-core_chassis')).toBeTruthy();
    expect(screen.getByTestId('part-tree-row-wing_ring')).toBeTruthy();
    expect(screen.getByText(/Oscillate 1\.5Hz/i)).toBeTruthy();

    // Toggle visibility of wing_ring to hidden (opacity -> 0)
    const hideBtn = screen.getByLabelText('Hide part wing_ring');
    fireEvent.click(hideBtn);

    const updatedLayer = useStudioStore
      .getState()
      .activeProject?.doc.beats[0].layers.find((l) => l.id === 'layer_bot_3d');
    const updatedPart = updatedLayer?.parts3d?.find((p) => p.id === 'wing_ring');
    expect(updatedPart?.opacity).toBe(0);
  });

  it('binds 3D Reflection Environment (IBL) selector to doc.background.reflectionEnv and generates distinct procedural env maps', () => {
    render(React.createElement(InspectorPanel, { forcedSection: 'look', proMode: true }));

    const select = screen.getByTestId('reflection-env-select') as HTMLSelectElement;
    expect(select.value).toBe('studio');

    fireEvent.change(select, { target: { value: 'neon' } });
    expect(useStudioStore.getState().activeProject?.doc.background.reflectionEnv).toBe('neon');

    fireEvent.change(select, { target: { value: 'none' } });
    expect(useStudioStore.getState().activeProject?.doc.background.reflectionEnv).toBe('none');

    const studioTex = getProceduralStudioEnvMap('studio');
    const cityTex = getProceduralStudioEnvMap('city');
    const sunsetTex = getProceduralStudioEnvMap('sunset');
    const neonTex = getProceduralStudioEnvMap('neon');

    expect(studioTex).not.toBe(cityTex);
    expect(sunsetTex).not.toBe(neonTex);
    // Verify deterministic RGB differences across presets
    const studioData = studioTex.image.data as Float32Array;
    const neonData = neonTex.image.data as Float32Array;
    expect(studioData[0]).not.toBeCloseTo(neonData[0], 3);
  });

  it('global ⌘K CommandPaletteModal searches beats, layers, local projects, saved components, studioCommandRegistry commands, and Taste Skills', async () => {
    // Save a custom skill into My Library to ensure My Library skills are indexed too
    const customSkill = importMarkdownSkill(
      '# Custom Kinetic Zen\nMinimalist motion design system for calm editorial reels.',
      'kinetic-zen.md'
    );
    saveSkillToLibrary(customSkill);

    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/studio/proj_aurora_test'] },
        React.createElement(CommandPaletteModal)
      )
    );

    // Open via ⌘K event helper
    fireEvent(window, new CustomEvent('m2m:open-command-palette'));
    expect(screen.getByTestId('command-palette-modal')).toBeTruthy();

    const searchInput = screen.getByLabelText('Search Studio Commands') as HTMLInputElement;

    // 1. Search layer name in active film & click to select
    fireEvent.change(searchInput, { target: { value: 'Hero Kinetic Headline' } });
    const layerOption = screen.getByRole('option', { name: /Hero Kinetic Headline/i });
    expect(layerOption).toBeTruthy();
    fireEvent.click(layerOption);
    expect(useStudioStore.getState().selectedLayerId).toBe('layer_headline_1');

    // Re-open palette via trigger helper
    act(() => {
      triggerCommandPaletteOpen();
    });
    const reopenedInput = screen.getByLabelText('Search Studio Commands') as HTMLInputElement;

    // 2. Search beat copy
    fireEvent.change(reopenedInput, { target: { value: 'Solaris Intro' } });
    expect(screen.getByRole('option', { name: /Beat 1 · HOOK/i })).toBeTruthy();

    // 3. Search local projects
    fireEvent.change(reopenedInput, { target: { value: 'Kinetic Product Reel' } });
    expect(screen.getByRole('option', { name: /Kinetic Product Reel/i })).toBeTruthy();

    // 4. Search saved components
    fireEvent.change(reopenedInput, { target: { value: 'Primary CTA Pill' } });
    expect(screen.getByRole('option', { name: /Primary CTA Pill/i })).toBeTruthy();

    // 5. Search registered studioCommandRegistry command
    const firstRegistered = studioCommandRegistry.list()[0];
    expect(firstRegistered).toBeTruthy();
    fireEvent.change(reopenedInput, { target: { value: firstRegistered.id } });
    expect(screen.getByRole('option', { name: new RegExp(firstRegistered.title, 'i') })).toBeTruthy();

    // 6. Search Built-in Taste Skill & My Library Taste Skill
    const firstBuiltin = BUILTIN_TASTE_SKILLS[0];
    // v0.14.0 (G1): taste-skill search indexes load asynchronously (registry is
    // an entry-graph-free chunk bound at studio boot), so wait for the index.
    fireEvent.change(reopenedInput, { target: { value: firstBuiltin.name } });
    await waitFor(() =>
      expect(screen.getByRole('option', { name: new RegExp(firstBuiltin.name, 'i') })).toBeTruthy()
    );

    fireEvent.change(reopenedInput, { target: { value: 'Custom Kinetic Zen' } });
    await waitFor(() =>
      expect(screen.getByRole('option', { name: /Custom Kinetic Zen/i })).toBeTruthy()
    );
  });
});
