import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SkillComponentPreviewCard, SkillDetailSheet } from '../marketplace/SkillDetailSheet';
import { skillPreview3dLabel, skillPreviewGeometry, skillPreviewLayerHeight, skillPreviewTransform, skillPreviewWidgetReadout, SKILL_PREVIEW_STAGE_HEIGHT, SKILL_PREVIEW_STAGE_WIDTH } from '../marketplace/skillPreviewGeometry';
import { buildSkillPromptPack, BUILTIN_TASTE_SKILLS, formatSkillTokenCount, fullSkillMarkdown, skillMarkdownTokenCounts } from '../marketplace/tasteSkillsRegistry';
import type { SkillComponentRecipe, SkillRecipeLayer, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { buildStaticBuildContext } from '../ai/buildContext';
import { buildStoryboardSystemPrompt } from '../openui/chatRailLibrary';

const palette = { surfaceBg: '#090A0D', cardBg: '#161922', ink: '#F4F1EA', mutedInk: '#94A3B8', border: '#27272A', accent: '#FF4D24' };
const recipe = (layers: SkillRecipeLayer[], extra: Partial<SkillComponentRecipe> = {}): SkillComponentRecipe => ({ id: 'gallery-spec', name: 'Gallery Spec', category: 'card', description: 'Preview fixture', layers, ...extra });
const vector = (widthPct: number, extra: SkillRecipeLayer = {}): SkillRecipeLayer => ({ id: 'frame', kind: 'vector', x: 0, y: 0, z: 1, widthPct, vectorPrimitive: 'path', vectorPathData: 'M 0 0 H 200 V 100 H 0 Z', vectorViewBox: '0 0 200 100', vectorFill: { kind: 'solid', color: '#161922' }, vectorStroke: { kind: 'solid', color: '#94A3B8' }, ...extra });
const text = (extra: SkillRecipeLayer = {}): SkillRecipeLayer => ({ id: 'label', kind: 'text', x: 0, y: 0, z: 3, widthPct: 18, text: 'acs-cmd', textRole: 'monoLabel', fontSizeMu: 3, ...extra });
const imported = (): TasteSkillSpec => {
  const components = Array.from({ length: 8 }, (_, index) => recipe([vector(22), text()], { id: index ? `gallery-card-${index}` : 'gallery-card', name: index ? `Gallery Card ${index}` : 'Gallery Card', description: 'Authored component description with layout, typography and spacing guidance.' }));
  const raw = ['---', 'id: gallery-import', 'name: Gallery Import', 'dimensionProfile: 2d', '---', '', '## Component Cheat-Sheet', '- `gallery-card` (card): A compact authored card.', '', '## Beat Blueprint', 'Keep this authored storyboard guidance. Preserve the authored visual rhythm, component references and spacing across each beat.', '', '## Authored Skill v2 Recipes', '```json skill-components', JSON.stringify({ components, marker: `FULL_COMPONENT_JSON_ONLY ${'payload '.repeat(700)}` }), '```', '', '## Authored Skill v2 Document Patch', '```json skill-doc-patch', JSON.stringify({ docPatch: { renderMode: '2dMinimal', marker: `FULL_DOC_JSON_ONLY ${'payload '.repeat(300)}` } }), '```'].join('\n');
  return { ...BUILTIN_TASTE_SKILLS[0], id: 'gallery-import', name: 'Gallery Import', source: 'imported-md', components, skillMarkdown: raw };
};

afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear(); });

describe('visual component gallery thumbnails', () => {
  it('uses square 16:9 stage pixels and viewBox/heightScale for thin vector rules', () => {
    const rule = { kind: 'vector', widthPct: 7.5, heightScale: 2, vectorViewBox: '0 0 200 10' } as SkillRecipeLayer;
    expect(skillPreviewLayerHeight(rule)).toBeCloseTo(7.5 * 10 / 200 * 2 * 16 / 9, 8);
    const geometry = skillPreviewGeometry(recipe([rule]));
    expect(geometry.entries[0].width).toBe(7.5);
    expect(geometry.bounds.width).toBeCloseTo(120);
    expect(geometry.bounds.height).toBeCloseTo(12);
    expect(geometry.fitScale).toBe(2.2);
    expect(geometry.entries[0].width * geometry.fitScale).toBeLessThan(20);
    const { container } = render(<SkillComponentPreviewCard recipe={recipe([rule])} {...palette} />);
    expect((container.querySelector('[data-skill-specimen]') as HTMLElement).style.aspectRatio).toBe('16 / 9');
    expect((container.querySelector('[data-skill-vector]') as SVGElement).getAttribute('viewBox')).toBe('0 0 200 10');
  });

  it('auto-fits 22–34% composites to ~72%, leaves wide frames breathing room, and preserves z and offsets', () => {
    for (const width of [22, 28, 34]) {
      const item = recipe([vector(width), text({ widthPct: width * 0.72 })]);
      const geometry = skillPreviewGeometry(item);
      const renderedWidth = geometry.bounds.width * geometry.fitScale / SKILL_PREVIEW_STAGE_WIDTH * 100;
      expect(renderedWidth).toBeGreaterThanOrEqual(65);
      expect(renderedWidth).toBeLessThanOrEqual(72.001);
      expect(geometry.fitScale).toBeGreaterThan(2);
    }
    const wide = recipe([text({ x: -15, y: -6, widthPct: 32, z: 8 }), vector(76), text({ id: 'second', x: 15, y: 6, widthPct: 20, z: 2 })]);
    const geometry = skillPreviewGeometry(wide);
    expect(geometry.fitScale).toBeLessThan(1);
    expect(geometry.bounds.width * geometry.fitScale / SKILL_PREVIEW_STAGE_WIDTH).toBeCloseTo(0.72, 8);
    expect(geometry.bounds.height * geometry.fitScale / SKILL_PREVIEW_STAGE_HEIGHT).toBeLessThanOrEqual(0.72);
    const { container } = render(<SkillComponentPreviewCard recipe={wide} {...palette} />);
    const layers = [...container.querySelectorAll('[data-skill-layer-id]')];
    expect(layers.map((layer) => layer.getAttribute('data-skill-layer-id'))).toEqual(['frame', 'second', 'label']);
    expect(layers[2].getAttribute('data-local-x')).toBe('-15');
    expect(layers[2].getAttribute('data-local-y')).toBe('-6');
    expect(layers[2].getAttribute('data-local-z')).toBe('8');
    expect((layers[2] as HTMLElement).style.zIndex).toBe('8');
  });

  it('projects authored perspective and tilts before fitting, without mutating recipes', () => {
    const tilt = { rot3dX: 12, rot3dY: -18, rot3dZ: 7, perspectivePx: 720 };
    const item = recipe([vector(28, tilt), text({ ...tilt, widthPct: 21 })]);
    const original = JSON.stringify(item);
    const geometry = skillPreviewGeometry(item);
    expect(JSON.stringify(item)).toBe(original);
    expect(geometry.bounds.width).toBeGreaterThan(28 * SKILL_PREVIEW_STAGE_WIDTH / 100);
    expect(geometry.bounds.width * geometry.fitScale / SKILL_PREVIEW_STAGE_WIDTH).toBeLessThanOrEqual(0.72);
    expect(geometry.bounds.height * geometry.fitScale / SKILL_PREVIEW_STAGE_HEIGHT).toBeLessThanOrEqual(0.72);
    const transform = skillPreviewTransform(item.layers[0], true, geometry.fitScale)!;
    expect(transform).toContain('rotateX(12deg)');
    expect(transform).toContain('rotateY(-18deg)');
    expect(transform).toContain('rotateZ(7deg)');
    expect(transform).toContain(`perspective(${720 * geometry.fitScale / SKILL_PREVIEW_STAGE_WIDTH * 100}cqw)`);
    const { container } = render(<SkillComponentPreviewCard recipe={item} {...palette} />);
    expect((container.querySelector('[data-skill-layer-id="frame"]') as HTMLElement).style.transform).toContain('rotateY(-18deg)');
  });

  it('moves 3D type labels to a tiny corner badge only when sibling text exists', () => {
    const model = { id: 'model', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', widthPct: 34 } as SkillRecipeLayer;
    const { container, rerender } = render(<SkillComponentPreviewCard recipe={recipe([model, text()])} {...palette} />);
    const badge = container.querySelector('[data-skill-3d-badge]') as HTMLElement;
    expect(badge.textContent).toBe('torusKnot');
    expect(badge.style.position).toBe('absolute');
    expect(badge.style.top).toBe('6px');
    expect(badge.style.right).toBe('6px');
    expect(badge.style.fontSize).toBe('8px');
    expect(badge.style.opacity).toBe('0.72');
    expect(badge.style.pointerEvents).toBe('none');
    expect(container.querySelector('[data-skill-3d-caption]')).toBeNull();
    rerender(<SkillComponentPreviewCard recipe={recipe([model])} {...palette} />);
    expect(container.querySelector('[data-skill-3d-badge]')).toBeNull();
    const caption = container.querySelector('[data-skill-3d-caption]') as HTMLElement;
    expect(caption.textContent).toBe('torusKnot');
    expect(caption.parentElement?.style.gap).toBe('6px');
    expect(skillPreview3dLabel({ kind: 'model3d', assembly3d: 'VoxelSwarm3D' })).toBe('VoxelSwarm3D');
    expect(skillPreview3dLabel({ kind: 'model3d', assembly3d: 'Group3D' })).toBe('Group3D');
  });

  it('protects widget borders, title ellipsis and the 38% readout at narrow widths', () => {
    const widget = { id: 'chart', kind: 'widget', widgetKind: 'BarGrowth', widgetTitle: 'Rigidity Chart with a deliberately long title', widthPct: 38 } as SkillRecipeLayer;
    const { container } = render(<SkillComponentPreviewCard recipe={recipe([widget])} {...palette} compact />);
    const card = container.querySelector('[data-skill-widget]') as HTMLElement;
    const header = container.querySelector('[data-skill-widget-header]') as HTMLElement;
    const title = container.querySelector('[data-skill-widget-title]') as HTMLElement;
    const value = container.querySelector('[data-skill-widget-value]') as HTMLElement;
    expect(card.style.boxSizing).toBe('border-box');
    expect(card.style.overflow).toBe('hidden');
    expect(card.style.padding).toBe('6px 8px');
    expect(header.style.alignItems).toBe('center');
    expect(header.style.justifyContent).toBe('space-between');
    expect(header.style.gap).toBe('6px');
    expect(header.style.width).toBe('100%');
    expect(header.style.minWidth).toBe('0px'); // jsdom 31 cssstyle serializes zero lengths with units
    expect(title.style.flex).toBe('1 1 auto');
    expect(title.style.minWidth).toBe('0px');
    expect(title.style.overflow).toBe('hidden');
    expect(title.style.textOverflow).toBe('ellipsis');
    expect(title.style.whiteSpace).toBe('nowrap');
    expect(value.textContent).toBe('38%');
    expect(value.style.flexShrink).toBe('0');
    expect(value.style.fontVariantNumeric).toBe('tabular-nums');
    expect(skillPreviewWidgetReadout({ kind: 'widget', widthPct: 76, widgetData: { secondaryText: '38%' } })).toBe('38%');
  });

  it('labels actual lean/full counts and copies and injects only the stripped lean pack', async () => {
    const skill = imported();
    const pack = buildSkillPromptPack(skill);
    const counts = skillMarkdownTokenCounts(skill);
    expect(counts.hasImplementation).toBe(true);
    expect(counts.lean).toBe(Math.round(pack.length / 4));
    expect(counts.full).toBe(Math.round(fullSkillMarkdown(skill).length / 4));
    expect(counts.full).toBeGreaterThan(counts.lean);
    expect(counts.lean).toBeGreaterThanOrEqual(1000);
    expect(counts.lean).toBeLessThanOrEqual(1800);
    expect(pack).toContain('Keep this authored storyboard guidance. Preserve the authored visual rhythm, component references and spacing across each beat.');
    expect(pack).not.toMatch(/skill-components|skill-doc-patch|FULL_COMPONENT_JSON_ONLY|FULL_DOC_JSON_ONLY/);
    expect(buildStaticBuildContext(skill).find((block) => block.key === 'taste-skill')?.text).toBe(pack);
    const storyboard = buildStoryboardSystemPrompt({ aspectRatio: '16:9', renderMode: '2dMinimal', skillPack: pack });
    expect(storyboard).toContain(pack);
    expect(storyboard).not.toMatch(/skill-components|skill-doc-patch|FULL_COMPONENT_JSON_ONLY|FULL_DOC_JSON_ONLY/);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<SkillDetailSheet skill={skill} onClose={() => {}} />);
    const toggle = screen.getByTestId('skill-markdown-toggle');
    expect(toggle.textContent).toBe(`SKILL.md · AI Pack ~${formatSkillTokenCount(counts.lean)} tok (full bundle ~${formatSkillTokenCount(counts.full)})`);
    fireEvent.click(screen.getByRole('button', { name: 'Copy AI Pack' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(pack));
    fireEvent.click(toggle);
    expect(screen.getByTestId('skill-markdown-preview').textContent).toContain('FULL_COMPONENT_JSON_ONLY');
  });
});
