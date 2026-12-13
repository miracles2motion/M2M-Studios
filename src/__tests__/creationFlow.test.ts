import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { useStudioStore } from '../store/studioStore';
import { aspectFromOrientationText } from '../rail/planComposer';

/**
 * No-modal creation + Plan-finalized setup: every creation entry creates
 * immediately and lands in Plan; orientation is a Plan setter that locks
 * at handover; the creation modal is gone from src entirely.
 */

function allSrc(): string {
  const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
  return files.map((f) => readFileSync(`src/${f.replace(/\\/g, '/')}`, 'utf-8')).join('\n');
}

describe('creation modal is gone', () => {
  it('no src file carries the creation-modal strings; the slim colour editor has no creation modes', () => {
    const src = allSrc();
    expect(src).not.toContain('New Project — Format & Brand Colours');
    expect(src).not.toContain('Continue to Studio');
    expect(src).not.toContain('brandModalState');
    const editor = readFileSync('src/shell/BrandSetupModal.tsx', 'utf-8');
    expect(editor).toContain('Customise colours');
    expect(editor).not.toContain('claimTemplate');
    expect(editor).not.toContain('createBlankProject');
    expect(editor).not.toContain('createNewProject');
  });

  it('Projects hub creation handlers create immediately and navigate', () => {
    const hub = readFileSync('src/shell/ProjectsHub.tsx', 'utf-8');
    expect(hub).toContain('const created = await createBlankProject();');
    expect(hub).toContain('const created = await createNewProject(templateId);');
    expect(hub).toContain('navigate(`/studio/${created.id}`)');
  });
});

describe('creation lands in Plan', () => {
  it('blank creation stamps studioMode plan with default title', async () => {
    const created = await useStudioStore.getState().createBlankProject();
    expect(created.studioMode).toBe('plan');
    expect(created.doc.title).toBeTruthy();
    expect(useStudioStore.getState().activeProject?.id).toBe(created.id);
  });

  it('template creation stamps studioMode plan', async () => {
    const created = await useStudioStore.getState().createNewProject('phase4-workbench-lab');
    expect(created.studioMode).toBe('plan');
  });

 it('blank creation stamps projectOrigin created', async () => {
 const created = await useStudioStore.getState().createBlankProject();
 expect(created.projectOrigin).toBe('created');
 });

 it('template creation stamps projectOrigin template', async () => {
 const created = await useStudioStore.getState().createNewProject('phase4-workbench-lab');
 expect(created.projectOrigin).toBe('template');
 });

 it('import stamps projectOrigin imported and lands in editor', async () => {
 const json = JSON.stringify(useStudioStore.getState().activeProject!);
 const rec = JSON.parse(json);
 rec.id = `imported_${Date.now()}`;
 const imported = await useStudioStore.getState().importProjectRecord(rec);
 expect(imported.projectOrigin).toBe('imported');
 });
});

describe('orientation finalized in Plan (store setter)', () => {
  it('setProjectAspectRatio reflows and reports change; same-aspect is a no-op', async () => {
    await useStudioStore.getState().createBlankProject({ aspectRatio: '9:16' });
    const before = useStudioStore.getState().activeProject!.doc.format.aspectRatio;
    const changed = useStudioStore.getState().setProjectAspectRatio('16:9');
    expect(changed).toBe(before !== '16:9');
    expect(useStudioStore.getState().activeProject!.doc.format.aspectRatio).toBe('16:9');
    expect(useStudioStore.getState().setProjectAspectRatio('16:9')).toBe(false);
  });

  it('chat orientation words map to existing aspect values', () => {
    expect(aspectFromOrientationText('make it vertical')).toBe('9:16');
    expect(aspectFromOrientationText('switch to widescreen')).toBe('16:9');
    expect(aspectFromOrientationText('go square')).toBe('1:1');
    expect(aspectFromOrientationText('use 4:5 please')).toBe('4:5');
    expect(aspectFromOrientationText('make the title bigger')).toBeNull();
  });

  it('Plan surface carries the orientation labels from the retired modal (in the Agreements drawer)', () => {
    const rail = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    const drawer = readFileSync('src/rail/AgreementsDrawer.tsx', 'utf-8');
    for (const label of ['9:16', '16:9', '1:1', '4:5', '5:4', 'Vertical Reels', 'Widescreen', 'Social Feed', 'Editorial']) {
      expect(drawer, `Agreements drawer missing ${label}`).toContain(label);
    }
    expect(drawer).toContain('Agreements');
    expect(rail).toContain('AgreementsDrawer');
    expect(rail).toContain('applyOrientation');
    // Setup controls live ONLY in the drawer — never permanently in the feed.
    expect(rail).not.toContain('m2m-plan-setup');
  });
});
