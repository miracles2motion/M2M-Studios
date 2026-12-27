import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MarketplaceHubPane } from '../marketplace/MarketplaceHubPane';
import { SkillComponentPreviewCard } from '../marketplace/SkillDetailSheet';
import { compileOpenUiDesignSystem } from '../marketplace/openUiCompiler';
import { compileTasteSkillImport, exportSkillPackage, isSkillPackageJson, synthesizeSkillComponent } from '../marketplace/skillImport';
import { applyTasteSkillToDoc, enforceSkillRulesOnDoc, getSkillById, listLibrarySkills, saveSkillToLibrary, skillRevisionKey } from '../marketplace/tasteSkillsRegistry';
import type { SkillComponentRecipe } from '../marketplace/tasteSkillTypes';
import { allocateSkillStampBase, hydrateDocSkillComponents, hydrateSkillComponentRef, skillRecipeSlotDefaults } from '../ops/hydrateSkillComponents';
import { validateEmbeddedSkillGlb } from '../ops/creationPolicy';
import { resolveLayerBackingFill } from '../stage/stageContrast';
import { widgetBorderColorWithOpacity } from '../stage/widgets/MotionWidgets';
import { motionDocSchema, resolveThingInstancesDoc, stageLayerSchema } from '../types/motionDoc';
import { ComponentPalette } from '../inspector/ComponentPalette';
import { useStudioStore } from '../store/studioStore';
import { createBlankProjectRecord } from '../data/starterProjects';

const base = (extra: Record<string, unknown> = {}) => ({ id: 'hardening', name: 'Hardening', dimensionProfile: '2d', ...extra });
const recipe = (layers: SkillComponentRecipe['layers'], slots: string[] = []): SkillComponentRecipe => ({ id: 'hardening-recipe', name: 'Recipe', category: 'card', description: 'Test', slots, layers });
const upload = (name: string, content: string, deferred?: Promise<string>) => {
  const file = new File([content], name, { type: name.endsWith('.json') ? 'application/json' : 'text/markdown' });
  Object.defineProperty(file, 'text', { value: () => deferred ?? Promise.resolve(content) });
  if (!screen.queryByTestId('pack-import-file-input')) fireEvent.click(screen.getAllByRole('button', { name: /Import Skill \/ Pack/ })[0]);
  fireEvent.change(screen.getByTestId('pack-import-file-input'), { target: { files: [file] } });
};

beforeEach(() => { window.localStorage.clear(); useStudioStore.setState({ activeProject: null, selectedBeatId: null, selectedLayerId: null, selectedLayerIds: [] }); });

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
    expect(hydrateSkillComponentRef({ id: 'c', componentRef: chart.id, componentSlots: { values: '12' } }, [chart])[0].widgetData?.values).toEqual([12]);
    expect(hydrateSkillComponentRef({ id: 'c', componentRef: chart.id, componentSlots: { values: '[12]' } }, [chart])[0].widgetData?.values).toEqual([12]);
    expect(skillRecipeSlotDefaults(chart)).toEqual({ values: '32, 56, 78' });
    expect(hydrateSkillComponentRef({ id: 'c', componentRef: chart.id }, [chart])[0].widgetData?.values).toEqual([32, 56, 78]);
    expect(() => hydrateSkillComponentRef({ id: 'c', componentRef: chart.id, componentSlots: { values: 'bad' } }, [chart])).toThrow(/Invalid values slot/);
    const metric = recipe([{ id: 'm', kind: 'metric', metricValue: '{{value}}', metricLabel: '{{label}}' }], ['value', 'label']);
    expect(hydrateSkillComponentRef({ id: 'm', componentRef: metric.id, metricValue: '42', metricLabel: 'Users', componentSlots: { value: '99', label: 'Active' } }, [metric])[0]).toMatchObject({ metricValue: '99', metricLabel: 'Active' });
    expect(hydrateSkillComponentRef({ id: 'm', componentRef: metric.id, text: '42', caption: 'Users' }, [metric])[0]).toMatchObject({ metricValue: '42', metricLabel: 'Users' });
    expect(hydrateSkillComponentRef({ id: 'm', componentRef: metric.id }, [metric])[0].metricValue).toBe('0');
    const mixed = recipe([{ kind: 'metric', metricValue: '{{value}}' }, { kind: 'widget', widgetKind: 'BarGrowth', widgetData: { values: '{{values}}' as unknown as number[] } }], ['value', 'values']);
    expect(skillRecipeSlotDefaults(mixed)).toEqual({ value: '0', values: '32, 56, 78' });
    expect(hydrateSkillComponentRef({ id: 'mixed', componentRef: mixed.id }, [mixed]).map((layer) => layer.metricValue ?? layer.widgetData?.values)).toEqual(['0', [32, 56, 78]]);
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
    const veryLong = { ...recipe([{ id: 'a'.repeat(102), kind: 'text' }, { id: 'child', kind: 'text', parentLayerId: 'a'.repeat(102) }]), id: 'r'.repeat(102) };
    const base = allocateSkillStampBase(veryLong.id, []);
    const one = hydrateSkillComponentRef({ id: base, componentRef: veryLong.id }, [veryLong]);
    const next = allocateSkillStampBase(veryLong.id, one.map((layer) => layer.id));
    const two = hydrateSkillComponentRef({ id: next, componentRef: veryLong.id }, [veryLong], { occupiedIds: new Set(one.map((layer) => layer.id)) });
    expect(next).not.toBe(base);
    expect(one[0].id).not.toBe(two[0].id);
    expect(two[1].parentLayerId).toBe(two[0].id);
    expect(two.every((layer) => layer.id.length <= 108)).toBe(true);
    const occupied = new Set([one[0].id, one[1].id]);
    const repeated = hydrateSkillComponentRef({ id: base, componentRef: veryLong.id }, [veryLong], { occupiedIds: occupied });
    expect(repeated[0].id).not.toBe(one[0].id);
    expect(repeated[1].parentLayerId).toBe(repeated[0].id);
  });

  it('preserves semantic vector paints and uses the hydration name for unnamed layers', () => {
    const id = 'r'.repeat(59);
    const paints = ['token:accent', 'var(--skill-accent)', '{{palette.accent}}', 'accent'];
    const item = { ...recipe(paints.map((color) => ({ kind: 'vector', vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color } }))), id, name: 'Card' };
    const compiled = compileTasteSkillImport({ packageJson: base({ palette: { accent: '#123456' }, components: [item] }) });
    expect(compiled.diagnostics.errors).toEqual([]);
    expect(compiled.skill.components[0].layers.map((layer) => layer.vectorFill?.color)).toEqual(paints);
    const hydrated = hydrateSkillComponentRef({ id: 'semantic', componentRef: id }, compiled.skill.components, { skill: compiled.skill, palette: { accent: '#123456' } });
    expect(hydrated.map((layer) => layer.vectorFill.color)).toEqual(paints.map(() => '#123456'));
    expect(hydrated.map((layer) => layer.name)).toEqual(['Card part 1', 'Card part 2', 'Card part 3', 'Card part 4']);
    const unsafe = compileTasteSkillImport({ packageJson: base({ components: [{ ...recipe([{ kind: 'vector', vectorFill: { kind: 'solid', color: 'url(https://example.test)' } }]), id: 'unsafe' }] }) });
    expect(unsafe.diagnostics.errors.join(' ')).toMatch(/CSS color/);
  });

  it('compares Markdown and package identity and version directly and leaves parsed mode inputs untouched', () => {
    const markdown = '---\nid: markdown\nname: Markdown\nskillVersion: "2.0"\n---';
    const mismatch = compileTasteSkillImport({ markdown, packageJson: base({ id: 'package', skillVersion: '3.0' }) });
    expect(mismatch.diagnostics.errors.join(' ')).toMatch(/Markdown and package identity mismatch/);
    expect(mismatch.diagnostics.errors.join(' ')).toMatch(/Markdown and package version mismatch/);
    const matching = compileTasteSkillImport({ markdown, packageJson: base({ id: 'markdown', skillVersion: '2.0.0' }) });
    expect(matching.diagnostics.errors).toEqual([]);
    const modes = { activeMode: 'light', light: { ink: '#000000' }, dark: { ink: '#FFFFFF' } };
    const input = base({ palette: { accent: '#123456', secondary: '#654321' }, variableModes: modes });
    const compiled = compileTasteSkillImport({ packageJson: input });
    expect(modes.light).toEqual({ ink: '#000000' });
    expect(compiled.diagnostics.parsedTokens.variableModes).toEqual(modes);
    expect(compiled.skill.variableModes?.light).toMatchObject({ ink: '#000000', accent: '#123456', secondary: '#654321' });
  });

  it('preserves legacy tokens alongside canonical palette values and explicit empty bans', () => {
    const compiled = compileTasteSkillImport({ packageJson: base({ tokens: { accent: '#123456', secondary: '#654321' }, palette: { accent: '#ABCDEF' }, antiSlopBans: [], radiusPx: 18, rules: { maxRadiusPx: 8 } }) });
    expect(compiled.skill.palette).toMatchObject({ accent: '#ABCDEF', secondary: '#654321' });
    expect(compiled.skill.tokens).toEqual({ accent: '#123456', secondary: '#654321' });
    expect(compiled.skill.antiSlopBans).toEqual([]);
    expect(compiled.skill.radiusPx).toBe(18);
    expect(compiled.diagnostics.issues.some((issue) => issue.code === 'token-conflict' && issue.path === 'palette.accent')).toBe(true);
    expect(compiled.diagnostics.issues.some((issue) => issue.code === 'radius-clamp')).toBe(true);
    const kit = exportSkillPackage(compiled.skill).componentsJson;
    expect(kit).toMatchObject({ tokens: compiled.skill.tokens, antiSlopBans: [], radiusPx: 18 });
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
    const translucent = { ...panel, vectorFill: { ...panel.vectorFill, color: '#000000', opacity: 0.3 } };
    expect(resolveLayerBackingFill(label, [frame, translucent, label], '#FFFFFF')).toBe('#b3b3b3');
    expect(resolveLayerBackingFill(label, [{ ...translucent, opacity: 0.5, vectorFill: { ...translucent.vectorFill, opacity: 0.5 } }, label], '#FFFFFF')).toBe('#bfbfbf');
    const white = { ...panel, vectorFill: { ...panel.vectorFill, color: '#FFFFFF', opacity: 0.3 } };
    expect(resolveLayerBackingFill(label, [{ ...frame, vectorFill: { ...frame.vectorFill, color: '#000000' } }, white, label], '#FFFFFF')).toBe('#4d4d4d');
    const outline = stageLayerSchema.parse({ id: 'outline', kind: 'shape', shapeKind: 'frameBox', fillMode: 'outline', colorTone: 'custom', customColor: '#000000', groupId: 'g', x: 50, y: 50, z: 1, widthPct: 70 });
    expect(resolveLayerBackingFill(label, [outline, label], '#FFFFFF')).toBe('#FFFFFF');
    expect(resolveLayerBackingFill(label, [{ ...outline, fillMode: 'solid' }, label], '#FFFFFF')).toBe('#dddddd');
    expect(resolveLayerBackingFill({ ...label, boxStyle: { fill: '#00000080' } }, [frame, label], '#FFFFFF')).toBe('#7f7f7f');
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
    expect(widgetBorderColorWithOpacity('rgba(18, 52, 86, 50%)', 0.5)).toBe('rgba(18, 52, 86, 0.25)');
    expect(widgetBorderColorWithOpacity('rgb(18 52 86 / 50%)', 0.5)).toBe('rgba(18, 52, 86, 0.25)');
    expect(widgetBorderColorWithOpacity('rgb(18 52 86)', 0.5)).toBe('rgba(18, 52, 86, 0.5)');
    expect(widgetBorderColorWithOpacity('#1234', 0.5)).toBe('rgba(17, 34, 51, 0.13333333333333333)');
  });

  it('opens the Inspector chart prompt with a valid default and stamps it without editing', () => {
    const skill = saveSkillToLibrary(compileTasteSkillImport({ packageJson: base({ components: [recipe([{ kind: 'widget', widgetKind: 'BarGrowth', widgetData: { values: '{{values}}' as unknown as number[] } }], ['values'])] }) }).skill);
    const project = createBlankProjectRecord();
    project.doc = { ...project.doc, tasteSkillId: skill.id };
    useStudioStore.setState({ activeProject: project, selectedBeatId: project.doc.beats[0].id });
    render(<ComponentPalette />);
    fireEvent.click(screen.getByTestId(`skill-component-preview-${skill.components[0].id}`));
    expect((screen.getByLabelText('values') as HTMLInputElement).value).toBe('32, 56, 78');
    fireEvent.click(screen.getByRole('button', { name: 'Add to stage' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useStudioStore.getState().activeProject?.doc.beats[0].layers[0].widgetData?.values).toEqual([32, 56, 78]);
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

  it('accepts a 24.5 MiB base64 GLB while retaining the decoded size limit', () => {
    const size = 24.5 * 1024 * 1024;
    const bytes = Buffer.alloc(size);
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' } }));
    const padded = (json.length + 3) & ~3;
    bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(size, 8);
    bytes.writeUInt32LE(padded, 12); bytes.writeUInt32LE(0x4e4f534a, 16); json.copy(bytes, 20); bytes.fill(0x20, 20 + json.length, 20 + padded);
    bytes.writeUInt32LE(size - 20 - padded - 8, 20 + padded); bytes.writeUInt32LE(0x004e4942, 24 + padded);
    const encoded = bytes.toString('base64');
    expect(encoded.length).toBe(34_253_484);
    expect(() => validateEmbeddedSkillGlb(`data:model/gltf-binary;base64,${encoded}`)).not.toThrow();
    expect(() => validateEmbeddedSkillGlb(`data:model/gltf-binary;base64,${'A'.repeat(34_952_537)}`)).toThrow(/25 MB/);
  }, 20_000);

  it('rejects embedded Skill models with external buffers without fetching them', () => {
    const dataUrl = (json: unknown) => `data:model/gltf+json,${encodeURIComponent(JSON.stringify(json))}`;
    expect(() => validateEmbeddedSkillGlb(dataUrl({ asset: { version: '2.0' }, buffers: [{ uri: 'https://example.test/model.bin' }] }))).toThrow(/Embed external/);
    expect(() => validateEmbeddedSkillGlb(dataUrl({ asset: { version: '2.0' }, buffers: [{ uri: 'data:application/octet-stream;base64,AAAA' }] }))).not.toThrow();
    expect(() => validateEmbeddedSkillGlb('https://example.test/model.glb')).toThrow(/data URL/);
  });

  it('namespaces conflicting imported Things without changing project instances and remaps Skill hydration and chrome', () => {
    const projectThing = { id: 'shared', name: 'Project', defaultSlots: {}, parts: [{ id: 'part', kind: 'Primitive3D' as const, primitiveColor: '#111111' }] };
    const importedThing = { id: 'shared', name: 'Skill', defaultSlots: {}, parts: [{ id: 'part', kind: 'Primitive3D' as const, primitiveColor: '#FF4D24' }] };
    const model = recipe([{ id: 'model', kind: 'model3d', thingInstance: { thingId: 'shared' } }]);
    const skill = compileTasteSkillImport({ packageJson: base({ dimensionProfile: '2d+3d', thingDefinitions: [importedThing], components: [model], chrome: { globalLayers: [{ id: 'skill-global', kind: 'model3d', thingInstance: { thingId: 'shared' } }] } }) }).skill;
    const doc = motionDocSchema.parse({ title: 'Things', thingDefinitions: [projectThing], beats: [{ id: 'beat', layers: [{ id: 'project', kind: 'model3d', thingInstance: { thingId: 'shared' } }, { id: 'stamp', kind: 'shape', componentRef: model.id }] }] });
    const applied = applyTasteSkillToDoc(doc, skill);
    expect(applied.thingDefinitions).toHaveLength(2);
    expect(applied.thingDefinitions[0]).toMatchObject({ id: 'shared', name: 'Project' });
    const renamed = applied.thingDefinitions[1].id;
    expect(renamed).not.toBe('shared');
    expect(renamed.length).toBeLessThanOrEqual(60);
    expect(applied.thingDefinitions[1]).toMatchObject({ name: 'Skill', parts: [{ primitiveColor: '#FF4D24' }] });
    expect(applied.beats[0].layers[0].thingInstance?.thingId).toBe('shared');
    expect(applied.globalLayers[0].thingInstance?.thingId).toBe(renamed);
    const hydrated = hydrateDocSkillComponents(applied, skill.components, { skill }).doc;
    expect(hydrated.beats[0].layers.find((layer) => layer.componentSourceId === 'model')?.thingInstance?.thingId).toBe(renamed);
    const resolved = resolveThingInstancesDoc(hydrated);
    expect(resolved.beats[0].layers[0].parts3d?.[0].primitiveColor).toBe('#111111');
    expect(resolved.beats[0].layers[1].parts3d?.[0].primitiveColor).toBe('#FF4D24');
    expect(applyTasteSkillToDoc(applied, skill).thingDefinitions).toEqual(applied.thingDefinitions);
    const identical = applyTasteSkillToDoc(doc, { ...skill, thingDefinitions: [projectThing] });
    expect(identical.thingDefinitions).toHaveLength(1);
  });

  it('enforces contrast against the patched solid background and reports the fix', () => {
    const doc = motionDocSchema.parse({ title: 'Contrast', background: { family: 'solid', preset: 'solidColor', customBgColor: '#000000' }, beats: [{ id: 'beat', layers: [{ id: 'label', kind: 'text', text: 'Label', colorTone: 'custom', customColor: '#FFFFFF' }] }] });
    const skill = compileTasteSkillImport({ packageJson: base({ palette: { ink: '#111111' }, docPatch: { background: { customBgColor: '#FFFFFF' } }, rules: { minContrast: { smallText: 4.5, largeText: 3 } } }) }).skill;
    const result = enforceSkillRulesOnDoc(doc, skill);
    expect(result.doc.background).toMatchObject({ family: 'solid', preset: 'solidColor', customBgColor: '#FFFFFF' });
    expect(result.doc.beats[0].layers[0].customColor).not.toBe('#FFFFFF');
    expect(result.fixes.some((fix) => fix.includes('contrast'))).toBe(true);
  });

  it('keeps beat identity and content when applying a Skill and preserves brand secondary in both modes', () => {
    const doc = motionDocSchema.parse({ title: 'Hardening', beats: [{ id: 'beat', layers: [{ id: 'owner', kind: 'text', text: 'Owner' }] }] });
    const skill = compileTasteSkillImport({ packageJson: base({ beatDefaults: { layers: [], id: 'replace' }, variableModes: { activeMode: 'dark', light: { surface: '#FFFFFF', card: '#FFFFFF', ink: '#000000', accent: '#D9381E', secondary: '#111111' }, dark: { surface: '#000000', card: '#111111', ink: '#FFFFFF', accent: '#FF4D24', secondary: '#222222' } } }) }).skill;
    const applied = applyTasteSkillToDoc(doc, skill, { colorSource: 'brand', customBrandKit: { accent: '#123456', secondary: '#654321' } });
    expect(applied.beats[0]).toMatchObject({ id: 'beat', layers: [{ id: 'owner' }] });
    expect(applied.brandKit.variableModes).toMatchObject({ light: { accent: '#123456', secondary: '#654321' }, dark: { accent: '#123456', secondary: '#654321' } });
  });
});
