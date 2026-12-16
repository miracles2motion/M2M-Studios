import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MarketplaceHubPane } from '../marketplace/MarketplaceHubPane';
import { SkillComponentPreviewCard } from '../marketplace/SkillDetailSheet';
import { compileOpenUiDesignSystem } from '../marketplace/openUiCompiler';
import { compileTasteSkillImport, exportSkillPackage, isSkillPackageJson, synthesizeSkillComponent } from '../marketplace/skillImport';
import { applyTasteSkillToDoc, getSkillById, listLibrarySkills, saveSkillToLibrary, skillRevisionKey } from '../marketplace/tasteSkillsRegistry';
import type { SkillComponentRecipe } from '../marketplace/tasteSkillTypes';
import { hydrateSkillComponentRef } from '../ops/hydrateSkillComponents';
import { validateEmbeddedSkillGlb } from '../ops/creationPolicy';
import { resolveLayerBackingFill } from '../stage/stageContrast';
import { widgetBorderColorWithOpacity } from '../stage/widgets/MotionWidgets';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';

const base = (extra: Record<string, unknown> = {}) => ({ id: 'hardening', name: 'Hardening', dimensionProfile: '2d', ...extra });
const recipe = (layers: SkillComponentRecipe['layers'], slots: string[] = []): SkillComponentRecipe => ({ id: 'hardening-recipe', name: 'Recipe', category: 'card', description: 'Test', slots, layers });
const upload = (name: string, content: string, deferred?: Promise<string>) => {
  const file = new File([content], name, { type: name.endsWith('.json') ? 'application/json' : 'text/markdown' });
  Object.defineProperty(file, 'text', { value: () => deferred ?? Promise.resolve(content) });
  fireEvent.change(screen.getByTestId('skill-import-input'), { target: { files: [file] } });
};

beforeEach(() => window.localStorage.clear());

describe('Taste Skill import and hydration hardening', () => {
  it('preserves native easing and treats prototype names as unsupported', () => {
    for (const easing of ['expoOut', 'expoInOut', 'quintOut', 'quintInOut']) {
      const compiled = compileTasteSkillImport({ packageJson: base({ motionSignature: { easing } }) });
      expect(compiled.skill.motionSignature.easing).toBe(easing);
      expect(compiled.diagnostics.issues.some((i) => i.code === 'easing-alias')).toBe(false);
    }
    const invalid = compileTasteSkillImport({ packageJson: base({ motionSignature: { easing: 'toString' } }) });
    expect(invalid.skill.motionSignature.easing).toBe('easeOut');
    expect(invalid.diagnostics.issues.some((i) => i.code === 'invalid-easing')).toBe(true);
  });

  it('ignores labeled examples inside other fences and diagnoses unclosed labeled fences', () => {
    const markdown = `---\nid: nested\nname: Nested\n---\n\`\`\`\`markdown\n\`\`\`json skill-doc-patch\n{"docPatch":{"renderMode":"2.5dSpatial"}}\n\`\`\`\n\`\`\`\`\n\`\`\`json skill-components\n[]\n\`\`\``;
    const compiled = compileTasteSkillImport({ markdown });
    expect(compiled.skill.docPatch).toBeUndefined();
    expect(compiled.diagnostics.errors).toEqual([]);
    const broken = compileTasteSkillImport({ markdown: '---\nid: broken\n---\n```json skill-components\n[]' });
    expect(broken.diagnostics.issues.some((i) => i.code === 'unclosed-fence')).toBe(true);
  });

  it('rejects unusable recipe layers and unsafe beat defaults, grid and global layers without publishing them', () => {
    const compiled = compileTasteSkillImport({ packageJson: base({ components: [recipe([{}])], grid: { columns: 6 }, beatDefaults: { id: 'replace', layers: [], camera: { zoom: 99 } }, chrome: { globalLayers: [{ kind: 'text', opacity: 2 }] } }) });
    expect(compiled.skill.components).toEqual([]);
    expect(compiled.skill.grid).toBeUndefined();
    expect(compiled.skill.beatDefaults).toEqual({});
    expect(compiled.skill.chrome).toEqual({ globalLayers: [] });
    expect(compiled.diagnostics.errors.join(' ')).toMatch(/layers\[0\].*kind/);
    expect(compiled.diagnostics.errors.join(' ')).toMatch(/beatDefaults.id/);
    expect(compiled.diagnostics.errors.join(' ')).toMatch(/beatDefaults.layers/);
    expect(compiled.diagnostics.errors.join(' ')).toMatch(/grid/);
    expect(compiled.diagnostics.errors.join(' ')).toMatch(/chrome.globalLayers\[0\].opacity/);
  });

  it('seeds the active light palette from global colors and reports transparent contrast honestly', () => {
    const compiled = compileTasteSkillImport({ packageJson: base({ palette: { surface: '#FFFFFF', card: '#FFFFFF', ink: '#00000000', accent: '#123456' }, variableModes: { activeMode: 'light' } }) });
    expect(compiled.skill.variableModes?.light).toMatchObject({ surface: '#FFFFFF', card: '#FFFFFF', ink: '#00000000', accent: '#123456' });
    expect(compiled.diagnostics.contrast.light.inkOnSurface).toBe(1);
    expect(compiled.diagnostics.contrastChecks.find((c) => c.mode === 'light' && c.pair === 'inkOnSurface')?.passes).toBe(false);
  });

  it('binds chart values to validated numeric data and preserves explicit metric slots over shorthand', () => {
    const skill = compileTasteSkillImport({ packageJson: base() }).skill;
    const chart = synthesizeSkillComponent({ id: 'chart', name: 'Chart', category: 'surface', description: 'Chart', slots: ['values'] }, skill);
    expect(hydrateSkillComponentRef({ id: 'c', componentRef: chart.id, componentSlots: { values: '12, 24, 36' } }, [chart])[0].widgetData?.values).toEqual([12, 24, 36]);
    expect(hydrateSkillComponentRef({ id: 'c', componentRef: chart.id }, [chart])[0].widgetData?.values).toEqual([32, 56, 78]);
    expect(() => hydrateSkillComponentRef({ id: 'c', componentRef: chart.id, componentSlots: { values: 'bad' } }, [chart])).toThrow(/Invalid values slot/);
    const metric = recipe([{ id: 'm', kind: 'metric', metricValue: '{{value}}', metricLabel: '{{label}}' }], ['value', 'label']);
    expect(hydrateSkillComponentRef({ id: 'm', componentRef: metric.id, metricValue: '42', metricLabel: 'Users', componentSlots: { value: '99', label: 'Active' } }, [metric])[0]).toMatchObject({ metricValue: '99', metricLabel: 'Active' });
    expect(hydrateSkillComponentRef({ id: 'm', componentRef: metric.id, text: '42', caption: 'Users' }, [metric])[0]).toMatchObject({ metricValue: '42', metricLabel: 'Users' });
  });

  it('bounds scoped IDs and group IDs while remapping references', () => {
    const long = 'a'.repeat(118);
    const item = recipe([{ id: long, kind: 'vector', vectorPrimitive: 'rectangle' }, { id: 'child', kind: 'text', parentLayerId: long }]);
    const expanded = hydrateSkillComponentRef({ id: 'S', componentRef: item.id }, [item]);
    expect(expanded[0].id.length).toBeLessThanOrEqual(108);
    expect(expanded[1].parentLayerId).toBe(expanded[0].id);
    const longRecipe = { ...item, id: 'abcdefghijklmnopqrstuvwxyz' };
    const first = hydrateSkillComponentRef({ id: 'stamp-abcdefghijklmnopqrstuvwxyz', componentRef: longRecipe.id }, [longRecipe]);
    const second = hydrateSkillComponentRef({ id: 'stamp-abcdefghijklmnopqrstuvwxyz-2', componentRef: longRecipe.id }, [longRecipe]);
    expect(first[0].groupId).not.toBe(second[0].groupId);
  });

  it('preserves OpenUI palettes and compact Markdown recipes on re-import', () => {
    const openui = { id: 'openui-input', name: 'Example OS', openuiTheme: { light_colors: { openui_bg: '#F3F3F3', openui_accent: '#0067C0' }, dark_colors: { openui_bg: '#202020', openui_accent: '#60CDFF' } }, tokens: ['mica_card', 'acrylic_flyout', 'content_dialog', 'infobar_callout', 'accent_button', 'status_badge'].map((name) => ({ name, role: name, description: 'Example component' })) };
    expect(isSkillPackageJson(openui)).toBe(false);
    const compiled = compileOpenUiDesignSystem(openui);
    expect(compiled.skillMarkdown.length).toBeLessThan(4500);
    const round = compileTasteSkillImport({ markdown: compiled.skillMarkdown });
    expect(round.skill.components).toEqual(compiled.components);
    expect(round.diagnostics.errors).toEqual([]);
    expect(round.skill.variableModes?.light.accent).toBe('#0067C0');
  });

  it('writes copied legacy Markdown identity and standalone kit ID', () => {
    const original = compileTasteSkillImport({ markdown: '# Taste Skill: Paper\n\nA legacy Skill.' }).skill;
    saveSkillToLibrary(original, { collision: 'update' });
    const copy = saveSkillToLibrary(original, { collision: 'copy' });
    expect(copy.id).toBe('paper-2');
    expect(compileTasteSkillImport({ markdown: copy.skillMarkdown }).skill.id).toBe('paper-2');
    expect(exportSkillPackage({ ...copy, skillId: 'author-origin' }).componentsJson).toMatchObject({ id: 'paper-2', skillId: 'author-origin' });
  });

  it('checks collision revisions before an explicit update', () => {
    const original = saveSkillToLibrary(compileTasteSkillImport({ packageJson: base() }).skill);
    const expected = skillRevisionKey(original);
    saveSkillToLibrary({ ...original, name: 'Changed elsewhere' }, { collision: 'update' });
    expect(() => saveSkillToLibrary({ ...original, name: 'Stale' }, { collision: 'update', expectedRevision: expected })).toThrow(/changed/);
  });

  it('chooses the topmost covering grouped backing instead of the widest sibling', () => {
    const frame = stageLayerSchema.parse({ id: 'frame', kind: 'vector', groupId: 'g', x: 50, y: 50, z: 1, widthPct: 70, vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color: '#FFFFFF' } });
    const panel = stageLayerSchema.parse({ id: 'panel', kind: 'vector', groupId: 'g', x: 50, y: 50, z: 2, widthPct: 35, vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color: '#000000' } });
    const label = stageLayerSchema.parse({ id: 'label', kind: 'text', groupId: 'g', x: 50, y: 50, z: 3, widthPct: 12, text: 'Label' });
    expect(resolveLayerBackingFill(label, [frame, panel, label], '#123456')).toBe('#000000');
    expect(resolveLayerBackingFill({ ...label, x: 95 }, [frame, panel, label], '#123456')).toBe('#123456');
  });

  it('resolves generated body color roles for the selected mode and applies widget border opacity', () => {
    const skill = compileTasteSkillImport({ packageJson: base({ palette: { mutedInk: '#94A3B8' }, variableModes: { activeMode: 'dark', light: { surface: '#FFFFFF', card: '#FFFFFF', ink: '#000000', mutedInk: '#52525B', accent: '#D9381E' } } }) }).skill;
    const card = synthesizeSkillComponent({ id: 'card', name: 'Feature Card', category: 'card', description: 'Card', slots: ['title', 'body'] }, skill);
    const hydrated = hydrateSkillComponentRef({ id: 'c', componentRef: card.id }, [card], { skill, mode: 'light' });
    expect(hydrated.find((layer) => layer.textRole === 'caption')?.customColor).toBe('#52525B');
    const { container } = render(<SkillComponentPreviewCard recipe={card} surfaceBg="#FFFFFF" cardBg="#FFFFFF" ink="#000000" mutedInk="#52525B" border="#D4D4D8" accent="#D9381E" />);
    expect([...container.querySelectorAll('span')].some((node) => node.style.color === 'rgb(82, 82, 91)')).toBe(true);
    expect(widgetBorderColorWithOpacity('#123456', 0)).toBe('rgba(18, 52, 86, 0)');
    expect(widgetBorderColorWithOpacity('#123456', 0.5)).toBe('rgba(18, 52, 86, 0.5)');
  });

  it('does not automatically save compiler errors and ignores stale file reads', async () => {
    render(<MarketplaceHubPane onUseInNewFilm={() => {}} />);
    upload('broken.md', '---\nid: [\n---');
    expect(await screen.findByText(/Import contains errors/)).toBeTruthy();
    expect(listLibrarySkills()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Save incomplete result' }));
    expect(listLibrarySkills()).toHaveLength(1);
    let resolveA!: (value: string) => void;
    const pendingA = new Promise<string>((resolve) => { resolveA = resolve; });
    upload('a.md', '', pendingA);
    upload('b.md', '---\nid: b\nname: B\n---');
    await waitFor(() => expect(getSkillById('b')).toBeDefined());
    await act(async () => resolveA('---\nid: a\nname: A\n---'));
    expect(getSkillById('a')).toBeUndefined();
  });

  it('rejects embedded Skill models with external buffers without fetching them', () => {
    const dataUrl = (json: unknown) => `data:model/gltf+json,${encodeURIComponent(JSON.stringify(json))}`;
    expect(() => validateEmbeddedSkillGlb(dataUrl({ asset: { version: '2.0' }, buffers: [{ uri: 'https://example.test/model.bin' }] }))).toThrow(/Embed external/);
    expect(() => validateEmbeddedSkillGlb(dataUrl({ asset: { version: '2.0' }, buffers: [{ uri: 'data:application/octet-stream;base64,AAAA' }] }))).not.toThrow();
    expect(() => validateEmbeddedSkillGlb('https://example.test/model.glb')).toThrow(/data URL/);
  });

  it('keeps beat identity and content when applying a Skill and preserves brand secondary in both modes', () => {
    const doc = motionDocSchema.parse({ title: 'Hardening', beats: [{ id: 'beat', layers: [{ id: 'owner', kind: 'text', text: 'Owner' }] }] });
    const skill = compileTasteSkillImport({ packageJson: base({ beatDefaults: { layers: [], id: 'replace' }, variableModes: { activeMode: 'dark', light: { surface: '#FFFFFF', card: '#FFFFFF', ink: '#000000', accent: '#D9381E', secondary: '#111111' }, dark: { surface: '#000000', card: '#111111', ink: '#FFFFFF', accent: '#FF4D24', secondary: '#222222' } } }) }).skill;
    const applied = applyTasteSkillToDoc(doc, skill, { colorSource: 'brand', customBrandKit: { accent: '#123456', secondary: '#654321' } });
    expect(applied.beats[0]).toMatchObject({ id: 'beat', layers: [{ id: 'owner' }] });
    expect(applied.brandKit.variableModes).toMatchObject({ light: { accent: '#123456', secondary: '#654321' }, dark: { accent: '#123456', secondary: '#654321' } });
  });
});
