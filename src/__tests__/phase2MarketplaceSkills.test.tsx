import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compileOpenUiDesignSystem } from '../marketplace/openUiCompiler';
import { InEditorSkillPicker } from '../marketplace/InEditorSkillPicker';
import { MarketplaceHubPane } from '../marketplace/MarketplaceHubPane';
import { ensureReadableTextAccent, pickReadableInk, wcagContrastRatio } from '../marketplace/wcagContrast';
import { createBlankProjectRecord } from '../data/starterProjects';
import { useStudioStore } from '../store/studioStore';
import {
  appendComponentToLibrarySkill,
  BUILTIN_TASTE_SKILLS,
  getSkillById,
  listLibrarySkills,
  listMarketplaceSkills,
  removeSkillFromLibrary,
  resetLibrarySkillToDefault,
  saveSkillToLibrary,
  toggleStarSkill,
} from '../marketplace/tasteSkillsRegistry';
import { importMarkdownSkill, parseSkillFrontmatter } from '../marketplace/skillImport';

beforeEach(() => {
  window.localStorage.clear();
});

describe('Phase 2 Marketplace & Anti-Slop Taste Skills', () => {
  it('1. ships all 10 built-in Taste Skills (7 2D + 3 2D+3D) with 6+ component recipes and AI Extensibility Rule', () => {
    expect(BUILTIN_TASTE_SKILLS).toHaveLength(10);

    const skills2d = BUILTIN_TASTE_SKILLS.filter((s) => s.dimensionProfile === '2d');
    const skillsHybrid = BUILTIN_TASTE_SKILLS.filter((s) => s.dimensionProfile === '2d+3d');
    expect(skills2d).toHaveLength(7);
    expect(skillsHybrid).toHaveLength(3);

    const expectedIds = [
      'swiss-brutalist-grid',
      'kinetic-typography-manifesto',
      'tactile-saas-cursor-demo',
      'editorial-data-storytelling',
      'hand-crafted-sketch-boil',
      'vox-documentary-explainer',
      'anime-cel-motion-poster',
      'editorial-daylight-glass',
      'obsidian-macro-hardware',
      'organic-bioluminescence-sheet3d',
    ];
    expect(BUILTIN_TASTE_SKILLS.map((s) => s.id)).toEqual(expectedIds);

    for (const skill of BUILTIN_TASTE_SKILLS) {
      expect(skill.components.length).toBeGreaterThanOrEqual(6);
      expect(skill.variableModes?.light.surface).toBeTruthy();
      expect(skill.variableModes?.dark.surface).toBeTruthy();
      expect(skill.motionDna.staggerCadenceMs).toBeGreaterThan(0);
      expect(skill.skillMarkdown).toContain('AI Component Extensibility Rule');
      expect(skill.skillMarkdown.length).toBeLessThan(4500);
    }
  });

  it('2. compiles Windows 11 openui-1.0 + foundations JSON into Light/Dark modes, MotionDna, 6-10 distilled components (filtering micro-controls), and lean SKILL.md', () => {
    const win11Ui = {
      name: 'Windows 11 Pro Fluent',
      openuiTheme: {
        light_colors: {
          openui_bg: '#F3F3F3',
          openui_fg: '#FFFFFF',
          openui_text_primary: '#1B1B1B',
          openui_text_secondary: '#5D5D5D',
          openui_border: '#E5E5E5',
          openui_accent: '#0067C0',
        },
        dark_colors: {
          openui_bg: '#202020',
          openui_fg: '#2C2C2C',
          openui_text_primary: '#FFFFFF',
          openui_text_secondary: '#C8C8C8',
          openui_border: '#3F3F3F',
          openui_accent: '#60CDFF',
        },
        radii_dp: { card: 8, control: 4 },
        typography: {
          display: 'Segoe UI Variable Display',
          body: 'Segoe UI Variable Text',
          mono: 'Cascadia Mono',
        },
      },
      tokens: [
        { name: 'mica_card', role: 'card', description: 'Mica backdrop card surface' },
        { name: 'acrylic_flyout', role: 'flyout', description: 'Elevated acrylic flyout' },
        { name: 'content_dialog', role: 'dialog', description: 'Modal content dialog' },
        { name: 'infobar_callout', role: 'callout', description: 'Inline status infobar' },
        { name: 'accent_button', role: 'button', description: 'Primary Fluent action button' },
        { name: 'status_badge', role: 'badge', description: 'Semantic Fluent badge pill' },
        { name: 'search_input', role: 'input', description: 'Rounded Fluent search box' },
        { name: 'nav_list_item', role: 'list_item', description: 'Navigation rail item' },
        { name: 'page_title', role: 'title', description: 'Fluent display header' },
        // Irrelevant micro-controls that MUST be filtered out
        { name: 'vertical_scrollbar', role: 'scrollbar', description: 'Thin scrollbar track' },
        { name: 'radio_button_dot', role: 'radio', description: 'Radio dot' },
        { name: 'checkbox_tick', role: 'checkbox', description: 'Checkbox tick' },
      ],
    };

    const win11Foundations = {
      motion: {
        easingFamily: 'cubic-bezier(0.1, 0.9, 0.2, 1)',
        staggerCadenceMs: 45,
        overshootRatio: 0.02,
        velocityPeak: 1.9,
        spatialAxes: ['y', 'scale'],
      },
    };

    const compiled = compileOpenUiDesignSystem(win11Ui, win11Foundations);

    expect(compiled.source).toBe('imported-openui');
    expect(compiled.category).toBe('os-design-system');
    expect(compiled.variableModes?.light.accent).toBe('#0067C0');
    expect(compiled.variableModes?.dark.accent).toBe('#60CDFF');
    expect(compiled.motionDna.staggerCadenceMs).toBe(45);
    expect(compiled.motionDna.easingFamily).toBe('cubic-bezier(0.1, 0.9, 0.2, 1)');
    expect(compiled.components.length).toBeGreaterThanOrEqual(6);
    expect(compiled.components.length).toBeLessThanOrEqual(10);

    const names = compiled.components.map((c) => c.name.toLowerCase()).join(' ');
    expect(names).not.toContain('scrollbar');
    expect(names).not.toContain('radio');
    expect(names).not.toContain('checkbox');

    expect(compiled.skillMarkdown.length).toBeLessThan(4500);
    expect(compiled.skillMarkdown).toContain('AI Component Extensibility Rule');
  });

  it('3. manages My Library save/star and appendComponentToLibrarySkill refreshing SKILL.md immediately', () => {
    expect(listLibrarySkills()).toHaveLength(0);

    const toggled = toggleStarSkill('swiss-brutalist-grid');
    expect(toggled.inLibrary).toBe(true);
    expect(listLibrarySkills()).toHaveLength(1);

    const customRecipe = {
      id: 'swiss-pricing-tier',
      name: 'Swiss Pricing Matrix',
      category: 'card' as const,
      description: 'Hairline grid pricing card with vermilion CTA.',
      slots: ['price', 'tier', 'cta'],
      layers: [{ kind: 'text' as const, name: 'Tier Price', text: '$99' }],
    };

    const updated = appendComponentToLibrarySkill('editorial-daylight-glass', customRecipe);
    expect(updated).not.toBeNull();
    expect(updated!.source).toBe('customized');
    expect(updated!.components.some((c) => c.name === 'Swiss Pricing Matrix')).toBe(true);
    expect(updated!.skillMarkdown).toContain('Swiss Pricing Matrix');
    expect(listLibrarySkills().some((s) => s.id === 'editorial-daylight-glass')).toBe(true);

    // Resetting customized builtin restores original component count
    const reset = resetLibrarySkillToDefault('editorial-daylight-glass');
    expect(reset).not.toBeNull();
    expect(reset!.components.some((c) => c.name === 'Swiss Pricing Matrix')).toBe(false);

    // Save & remove roundtrip
    saveSkillToLibrary(reset!);
    removeSkillFromLibrary('editorial-daylight-glass');
    expect(listLibrarySkills().some((s) => s.id === 'editorial-daylight-glass')).toBe(false);
  });

  it('4. keeps Discover empty and opens a saved Skill from My Library with visual component previews & AI workshop', async () => {
    const onUse = vi.fn();
    render(<MarketplaceHubPane onUseInNewFilm={onUse} />);

    const discoverTab = screen.getByRole('tab', { name: /^Discover$/i });
    const libraryTab = screen.getByRole('tab', { name: /My Library \(0\)/i });
    expect(discoverTab.getAttribute('aria-selected')).toBe('true');
    expect(libraryTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByText('No Marketplace Skills available yet')).toBeTruthy();
    expect(screen.queryByTestId('skill-card-swiss-brutalist-grid')).toBeNull();

    // A previously saved built-in remains available in My Library, not Discover.
    toggleStarSkill('swiss-brutalist-grid');
    fireEvent.click(libraryTab);
    fireEvent.click(screen.getByTestId('skill-card-swiss-brutalist-grid'));

    const sheet = screen.getByTestId('skill-detail-sheet');
    expect(within(sheet).getByRole('heading', { name: 'Swiss Brutalist Grid' })).toBeTruthy();
    expect(within(sheet).getByText(/VISUAL COMPONENT GALLERY/i)).toBeTruthy();

    // Verify visual component preview cards are rendered
    const firstSkill = BUILTIN_TASTE_SKILLS[0];
    expect(
      within(sheet).getByTestId(`skill-component-preview-${firstSkill.components[0].id}`)
    ).toBeTruthy();

    // Open + Add Component with AI workshop, synthesize a notification toast, and save it
    fireEvent.click(within(sheet).getByRole('button', { name: /\+ Add Component with AI/i }));
    const promptInput = within(sheet).getByLabelText('Describe a component to add');
    fireEvent.change(promptInput, { target: { value: 'Add a notification toast' } });
    fireEvent.click(within(sheet).getByRole('button', { name: /Preview Component/i }));

    const saveBtn = await within(sheet).findByRole('button', { name: /Save to My Library Skill/i });
    fireEvent.click(saveBtn);

    expect(within(sheet).getByText(/refreshed SKILL\.md/i)).toBeTruthy();
    expect(listLibrarySkills().some((s) => s.id === 'swiss-brutalist-grid')).toBe(true);
    expect(within(sheet).getByTestId('skill-mode-light')).toBeTruthy();
    expect(within(sheet).getByTestId('skill-mode-dark')).toBeTruthy();
  });

  it('5. passes WCAG AA (>= 4.5:1) contrast audit across all 10 Taste Skills in Light & Dark modes and renders the Skill Guide download with an empty Discover', () => {
    for (const skill of BUILTIN_TASTE_SKILLS) {
      expect(skill.variableModes?.light).toBeTruthy();
      expect(skill.variableModes?.dark).toBeTruthy();
      for (const mode of ['light', 'dark'] as const) {
        const pal = skill.variableModes![mode];
        expect(wcagContrastRatio(pal.ink, pal.surface)).toBeGreaterThanOrEqual(4.5);
        expect(wcagContrastRatio(pal.ink, pal.card)).toBeGreaterThanOrEqual(4.5);
        const inkOnAccent = pickReadableInk(pal.accent, pal.ink, pal.surface);
        expect(wcagContrastRatio(inkOnAccent, pal.accent)).toBeGreaterThanOrEqual(4.5);
        const textAccentOnSurface = ensureReadableTextAccent(pal.accent, pal.surface);
        expect(wcagContrastRatio(textAccentOnSurface, pal.surface)).toBeGreaterThanOrEqual(4.5);
      }
      for (const comp of skill.components) {
        if (comp.previewBg && comp.previewInk) {
          expect(wcagContrastRatio(comp.previewInk, comp.previewBg)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }

    const { getByTestId, queryByTestId } = render(<MarketplaceHubPane onUseInNewFilm={() => {}} />);
    expect(getByTestId('download-skill-authoring-guide')).toBeTruthy();
    expect(queryByTestId('skill-card-star-vox-documentary-explainer')).toBeNull();
    expect(listMarketplaceSkills()).toEqual([]);
  });

  it('preserves imported Skills in My Library and deletes them from cards and details after confirmation', async () => {
    const markdown = '---\nid: local-delete\nname: Local Delete\n---\n# Local Delete';
    const imported = importMarkdownSkill(markdown);
    const kept = saveSkillToLibrary(importMarkdownSkill('---\nid: local-keep\nname: Local Keep\n---\n# Local Keep'));
    render(<MarketplaceHubPane onUseInNewFilm={() => {}} />);

    expect(screen.getByText('No Marketplace Skills available yet')).toBeTruthy();
    expect(screen.queryByTestId(`skill-card-${imported.id}`)).toBeNull();
    const file = new File([markdown], 'local-delete.md', { type: 'text/markdown' });
    Object.defineProperty(file, 'text', { value: async () => markdown });
    if (!screen.queryByTestId('pack-import-file-input')) fireEvent.click(screen.getAllByRole('button', { name: /Import Skill \/ Pack/ })[0]);
    fireEvent.change(screen.getByTestId('pack-import-file-input'), { target: { files: [file] } });
    const importedSheet = await screen.findByTestId('skill-detail-sheet');
    expect(within(importedSheet).getByRole('button', { name: 'Delete Skill' })).toBeTruthy();
    fireEvent.click(within(importedSheet).getByRole('button', { name: 'Close Skill Detail Sheet' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Discover' }));
    expect(screen.queryByTestId(`skill-card-${imported.id}`)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'My Library (2)' }));
    expect(screen.getByTestId(`skill-card-${imported.id}`)).toBeTruthy();
    expect(screen.getByTestId(`skill-card-${kept.id}`)).toBeTruthy();

    fireEvent.click(screen.getByTestId(`skill-card-${imported.id}`));
    const sheet = screen.getByTestId('skill-detail-sheet');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Delete Skill' }));
    const dialog = screen.getByRole('dialog', { name: 'Confirm Delete Skill' });
    expect(getSkillById(imported.id)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Skill' }));
    expect(screen.queryByTestId('skill-detail-sheet')).toBeNull();
    expect(screen.queryByTestId(`skill-card-${imported.id}`)).toBeNull();
    expect(screen.getByRole('tab', { name: 'My Library (1)' })).toBeTruthy();
    expect(getSkillById(imported.id)).toBeUndefined();
    expect(listLibrarySkills().map((skill) => skill.id)).toEqual([kept.id]);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Local Keep' }));
    const keepDialog = screen.getByRole('dialog', { name: 'Confirm Delete Skill' });
    fireEvent.click(within(keepDialog).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(keepDialog).getByRole('button', { name: 'Delete Skill' }));
    expect(screen.queryByTestId(`skill-card-${kept.id}`)).toBeNull();
    expect(screen.getByText('Your Skill Library is empty')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'My Library (0)' })).toBeTruthy();
    expect(listLibrarySkills()).toEqual([]);
    expect(screen.getByText(/Deleted "Local Keep"/)).toBeTruthy();
    expect(listMarketplaceSkills()).toEqual([]);
  });

  it('keeps the in-editor Marketplace empty and refreshes My Library after deleting an import', () => {
    const project = createBlankProjectRecord();
    useStudioStore.setState({ activeProject: project });
    const skill = saveSkillToLibrary(importMarkdownSkill('---\nid: picker-delete\nname: Picker Delete\n---\n# Picker Delete'));
    render(<InEditorSkillPicker isOpen onClose={() => {}} />);

    const picker = screen.getByTestId('in-editor-skill-picker');
    expect(within(picker).getByRole('tab', { name: 'My Library (1)' })).toBeTruthy();
    fireEvent.click(within(picker).getByRole('tab', { name: 'Browse Marketplace (0)' }));
    expect(within(picker).getByText('No Marketplace Skills available yet')).toBeTruthy();
    expect(within(picker).queryByText(skill.name)).toBeNull();
    fireEvent.click(within(picker).getByRole('tab', { name: 'My Library (1)' }));
    fireEvent.click(within(picker).getByRole('button', { name: `Delete ${skill.name}` }));
    const dialog = screen.getByRole('dialog', { name: 'Confirm Delete Skill' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Skill' }));
    expect(within(picker).getByRole('tab', { name: 'My Library (0)' })).toBeTruthy();
    expect(within(picker).queryByText(skill.name)).toBeNull();
    expect(listLibrarySkills()).toEqual([]);
    act(() => { useStudioStore.setState({ activeProject: null }); });
  });

  it('importMarkdownSkill honors the create-skill guide frontmatter (motion, fonts, palette, bans)', () => {
    const md = [
      '---',
      'id: tokyo-noir-test',
      'name: Tokyo Noir Test',
      'dimensionProfile: 2d',
      'tagline: Rain-slick neon with strict grid discipline.',
      'fontPairing:',
      '  display: Space Grotesk',
      '  body: Inter',
      '  mono: JetBrains Mono',
      'motionSignature:',
      '  entrance: editorialMaskSlide',
      '  easing: easeOutExpo',
      '  transitionOut: baselineMaskWipe',
      '  staggerSec: 0.12',
      'palette:',
      '  surface: "#101014"',
      '  card: "#1A1A22"',
      '  ink: "#F4F4F5"',
      '  accent: "#E11D48"',
      '---',
      '',
      '# Taste Skill: Tokyo Noir Test',
      '',
      '## Anti-Slop Bans',
      '- BAN: Never use rainbow gradients.',
      '- BAN: Never center every beat.',
      '',
    ].join('\n');

    const front = parseSkillFrontmatter(md);
    expect((front.motionSignature as Record<string, string>).entrance).toBe('editorialMaskSlide');

    const skill = importMarkdownSkill(md);
    expect(skill.name).toBe('Tokyo Noir Test');
    expect(skill.tagline).toContain('Rain-slick neon');
    expect(skill.motionSignature.entrance).toBe('editorialMaskSlide');
    // easeOutExpo is a documented alias; normalize to the canonical engine easing.
    expect(skill.motionSignature.easing).toBe('easeOut');
    expect(skill.diagnostics?.warnings.some((w) => w.includes('easeOutExpo → easeOut'))).toBe(true);
    expect(skill.motionSignature.transitionOut).toBe('baselineMaskWipe');
    expect(skill.motionSignature.staggerSec).toBe(0.12);
    expect(skill.palette.surface).toBe('#101014');
    expect(skill.palette.accent).toBe('#E11D48');
    expect(skill.antiSlopBans.some((b) => /rainbow gradients/i.test(b))).toBe(true);
    // Stamped components carry the imported entrance, not a hardcoded one.
    expect(skill.components[0].layers[0].entrance).toBe('editorialMaskSlide');
    // Every component slot binds to a {{token}} in its layers (no unbound slots).
    for (const comp of skill.components) {
      const layerText = JSON.stringify(comp.layers);
      for (const slot of comp.slots ?? []) {
        expect(layerText).toContain(`{{${slot}}}`);
      }
      const used = [...new Set([...layerText.matchAll(/\{\{([a-zA-Z]+)\}\}/g)].map((m) => m[1]))];
      for (const token of used) expect(comp.slots ?? []).toContain(token);
    }
  });

  it('importMarkdownSkill without frontmatter keeps the legacy hex-scrub fallback', () => {
    const skill = importMarkdownSkill('# Legacy Skill\nSome prose with #ABCDEF and #123456 colors.', 'legacy.md');
    expect(skill.name).toBe('Legacy Skill');
    expect(skill.palette.surface).toBe('#ABCDEF');
    expect(skill.motionSignature.entrance).toBe('wordBlurRise');
  });
});
