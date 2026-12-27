import 'fake-indexeddb/auto';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MarketplaceHubPane } from '../marketplace/MarketplaceHubPane';
import { SkillDetailSheet } from '../marketplace/SkillDetailSheet';
import { M2M_CREATE_SKILL_GUIDE_MD } from '../marketplace/skillAuthoringGuide';
import {
  collectSkillSlotTokens, compileTasteSkillImport, exportSkillPackage, fillSkillSlotTokens,
  getSkillChromeLayers, importSkillJson, importMarkdownSkill, parseSkillFrontmatter, parseSkillFrontmatterWithDiagnostics, synthesizeSkillComponent,
  TasteSkillFrontmatterSchema,
} from '../marketplace/skillImport';
import {
  applyTasteSkillToDoc, getSkillById, listLibrarySkills, renderSkillMarkdown, saveSkillToLibrary,
} from '../marketplace/tasteSkillsRegistry';
import type { SkillComponentRecipe } from '../marketplace/tasteSkillTypes';
import { pickReadableInk, wcagContrastRatio } from '../marketplace/wcagContrast';
import { isRetiredAsset, validateNewAuthoring } from '../ops/creationPolicy';
import { autoFixLowContrastText, hydrateDocSkillComponents, hydrateSkillComponentRef, skillRecipeSlotDefaults } from '../ops/hydrateSkillComponents';
import { resolveAccessibleStagePalette, resolveTextLayerColor } from '../stage/stageContrast';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';
import { liveBlendTargetColor } from '../vector/vectorModifiers';

const FRONT = `---
id: forensic-skill
skillId: forensic-reference
skillVersion: "2.0"
name: Forensic Skill
category: editorial
autoinvoke: true
dimensionProfile: 2d+3d
tagline: Exact authored tokens and motion.
fontPairing:
  display: Bricolage Grotesque
  body: IBM Plex Sans
  mono: JetBrains Mono
motionSignature:
  entrance: editorialMaskSlide
  easing: easeOut
  transitionOut: magicMoveMorph
  staggerSec: 0.08
motionDna:
  easingFamily: expo-out
  staggerCadenceMs: 80
  overshootRatio: 0
  velocityPeak: 1.4
  spatialAxes: [x, y, z]
tasteDials:
  motionIntensity: 71
  visualDensity: 42
  spatialVariance: 36
radiusPx: 12
palette:
  surface: "#090A0D"
  card: "#161922"
  ink: "#F4F1EA"
  mutedInk: "#94A3B8"
  accent: "#FF4D24"
  secondary: "#94A3B8"
  border: "#27272A"
  inkDark: "#090A0D"
  inkLight: "#FFFFFF"
variableModes:
  activeMode: dark
  dark:
    surface: "#090A0D"
    card: "#161922"
    ink: "#F4F1EA"
    mutedInk: "#94A3B8"
    accent: "#FF4D24"
    secondary: "#94A3B8"
    border: "#27272A"
  light:
    surface: "#F4F1EA"
    card: "#FFFFFF"
    ink: "#090A0D"
    mutedInk: "#52525B"
    accent: "#D9381E"
    secondary: "#94A3B8"
    border: "#D4D4D8"
antiSlopBans:
  - Never use generic neon cards.
---`;

const CHEAT = `## Component Cheat-Sheet (8)
- \`forensic-hero-title\` (text): Oversized editorial headline with kicker and rule [slots: kicker, headline]
- \`forensic-feature-card\` (card): Bordered feature card with badge, title and body [slots: badge, title, body]
- \`forensic-callout\` (callout): Compact callout with a left accent bar [slots: label]
- \`forensic-metric\` (hud): Tabular metric readout [slots: value, label]
- \`forensic-status-chip\` (control): Compact status chip [slots: label]
- \`forensic-primary-cta\` (control): Centered primary action button [slots: cta]
- \`forensic-chart\` (surface): Bordered chart with three items [slots: title, itemA, itemB, itemC]
- \`forensic-orbit-prop\` (3d): Bounded procedural orbit prop [slots: ]`;

const IDS = ['forensic-hero-title', 'forensic-feature-card', 'forensic-callout', 'forensic-metric', 'forensic-status-chip', 'forensic-primary-cta', 'forensic-chart', 'forensic-orbit-prop'];
const fixture = `${FRONT}\n\n# Forensic Skill\n\n${CHEAT}\n`;

const authored: SkillComponentRecipe[] = [
  { id: 'authored-card', name: 'Authored Card', category: 'card', description: 'Verbatim grouped card.', slots: ['headline'], layers: [
    { id: 'frame', kind: 'vector', name: 'Frame', groupId: 'frame', x: -8, y: 3, z: 2, widthPct: 60, vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 8, vectorFill: { kind: 'solid', color: '#123456' }, autoLayout: { mode: 'column', gapPct: 3 } },
    { id: 'title', kind: 'text', name: 'Title', groupId: 'frame', parentLayerId: 'frame', layoutParentId: 'frame', x: 4, y: -2, z: 5, widthPct: 42, text: '{{headline}}', textRole: 'title', fontWeight: 800, colorTone: 'custom', customColor: '{{palette.ink}}' },
  ] },
  { id: 'authored-prop', name: 'Authored Prop', category: '3d', description: 'Verbatim 3D assembly.', slots: [], layers: [
    { id: 'prop', kind: 'model3d', name: 'Prop', assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', primitiveColor: '#FF4D24', renderPlane: 'above2d', x: 12, y: -4, z: 8, widthPct: 38, pbr: { roughness: 0.21, metalness: 0.8, clearcoat: 0.6 }, surfaceMap: { resolution: 512, albedoSvg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1" fill="#FF4D24"/></svg>' } },
  ] },
];
const patch = {
  docPatch: { renderMode: '2dMinimal', background: { family: 'grid', preset: 'swissHairlineGrid', stageMood: 'warmPaper' }, typography: { archetype: 'swissKinetic', entranceMode: 'editorialMaskSlide' }, brandKit: { accent: '#FF4D24', secondary: '#94A3B8' } },
  beatDefaults: { childEntrance: 'editorialMaskSlide', transitionOut: 'magicMoveMorph', staggerMode: 'staggerCascade', staggerStepSec: 0.08, camera: { preset: 'frontClean', move: 'static', moveAmount: 0 } },
  chrome: { globalLayers: [{ id: 'folio', kind: 'text', text: '{{beat.index}} · {{beat.total}}', placement: 'aboveBeat' }] },
  globalLayers: [{ id: 'top-rule', kind: 'vector', vectorPrimitive: 'line', placement: 'aboveBeat' }],
  grid: { columns: 6, marginPct: 8, gutterPct: 2, columnStartsPct: [8, 22, 36, 50, 64, 78], spanWidthsPct: { '1': 12 }, bands: { headerY: [8, 20], bodyY: [22, 82], footerY: [84, 92] } },
  plates: [{ id: 'cover', name: 'Cover', description: 'Authored plate', slots: [] }],
  rules: { maxRadiusPx: 8, forbiddenEntrances: ['wordBlurRise'] },
};

function embeddedMarkdown(): string {
  return `${FRONT}\n\n# Forensic Skill\n\n${CHEAT}\n\n\`\`\`json skill-components\n${JSON.stringify({ components: authored })}\n\`\`\`\n\n\`\`\`json skill-doc-patch\n${JSON.stringify(patch)}\n\`\`\`\n`;
}

beforeEach(() => window.localStorage.clear());

describe('Taste Skill importer and component compiler v2 fidelity', () => {
  it('parses only top-of-file spec-compliant YAML and preserves exact nested authored values', () => {
    const parsed = parseSkillFrontmatterWithDiagnostics(fixture);
    expect(parsed.found).toBe(true);
    expect(parsed.issues).toEqual([]);
    expect(TasteSkillFrontmatterSchema.safeParse(parsed.raw).success).toBe(true);
    expect(parsed.raw).toMatchObject({ id: 'forensic-skill', skillId: 'forensic-reference', name: 'Forensic Skill', dimensionProfile: '2d+3d', category: 'editorial', autoinvoke: true, fontPairing: { display: 'Bricolage Grotesque', body: 'IBM Plex Sans', mono: 'JetBrains Mono' }, motionSignature: { entrance: 'editorialMaskSlide', easing: 'easeOut', transitionOut: 'magicMoveMorph', staggerSec: 0.08 }, motionDna: { overshootRatio: 0, staggerCadenceMs: 80 } });
    expect(parseSkillFrontmatter('Intro\n---\nid: body-only\n---')).toEqual({});
    expect(parseSkillFrontmatterWithDiagnostics('---\nid: [broken\n---').issues[0].code).toBe('frontmatter-yaml');
  });

  it('compiles all eight exact cheat-sheet IDs and category recipes without motion, slot, layout, or contrast regressions', () => {
    const { skill, diagnostics } = compileTasteSkillImport({ markdown: fixture });
    expect(skill.id).toBe('forensic-skill');
    expect(skill.skillId).toBe('forensic-reference');
    expect(skill.components.map((c) => c.id)).toEqual(IDS);
    expect(skill.components.map((c) => c.category)).toEqual(['text', 'card', 'callout', 'hud', 'control', 'control', 'surface', '3d']);
    expect(skill.components[0]).toMatchObject({ name: 'Forensic Hero Title', description: 'Oversized editorial headline with kicker and rule', slots: ['kicker', 'headline'] });
    expect(skill.components[7].slots).toEqual([]);
    expect(diagnostics.authoredJson).toBe(0);
    expect(diagnostics.synthesizedFromCheatSheet).toBe(8);
    expect(diagnostics.componentCounts.fallback).toBe(0);
    expect(diagnostics.parsedTokens).toMatchObject({ palette: { surface: '#090A0D', accent: '#FF4D24', secondary: '#94A3B8' }, variableModes: { light: { surface: '#F4F1EA', accent: '#D9381E' } } });
    expect(skill.variableModes).toMatchObject({ dark: { surface: '#090A0D', accent: '#FF4D24', secondary: '#94A3B8' }, light: { surface: '#F4F1EA', accent: '#D9381E', secondary: '#94A3B8' } });
    expect(skill.motionSignature).toEqual({ entrance: 'editorialMaskSlide', easing: 'easeOut', transitionOut: 'magicMoveMorph', staggerSec: 0.08 });
    expect(skill.motionDna).toMatchObject({ overshootRatio: 0, staggerCadenceMs: 80 });
    expect(skill.tasteDials).toEqual({ motionIntensity: 71, visualDensity: 42, spatialVariance: 36 });
    expect(skill.radiusPx).toBe(12);
    expect(JSON.stringify(skill.components)).not.toContain('wordBlurRise');
    for (const component of skill.components) {
      expect(new Set(collectSkillSlotTokens(component.layers))).toEqual(new Set(component.slots ?? []));
      const filled = fillSkillSlotTokens(component.layers, Object.fromEntries((component.slots ?? []).map((slot) => [slot, `value-${slot}`])));
      expect(JSON.stringify(filled)).not.toMatch(/\{\{[^}]+\}\}/);
      for (const layer of component.layers) {
        expect(layer.x).toBeTypeOf('number'); expect(layer.y).toBeTypeOf('number'); expect(layer.z).toBeTypeOf('number'); expect(layer.groupId).toBe(component.id);
        expect(stageLayerSchema.safeParse(layer).success).toBe(true);
        if (component.category !== 'hud') expect(layer).toMatchObject({ entrance: 'editorialMaskSlide', easing: 'easeOut' });
      }
    }
    const [text, card, callout, hud, chip, cta, chart, prop] = skill.components;
    expect(text.layers.map((l) => l.name)).toEqual(['Kicker', 'Headline', 'Rule']);
    expect(text.layers[0]).toMatchObject({ kind: 'text', fontSizeMu: 1.8, textRole: 'monoLabel', customColor: '#FF4D24', fontFamilyOverride: expect.stringContaining('JetBrains Mono Variable') });
    expect(text.layers[1]).toMatchObject({ kind: 'text', textRole: 'hero', lineHeight: 0.96, fontFamilyOverride: expect.stringContaining('Bricolage Grotesque Variable') });
    expect(text.layers[2]).toMatchObject({ kind: 'vector', vectorPrimitive: 'line', vectorStroke: { color: '#FF4D24' } });
    expect(card.layers[0]).toMatchObject({ kind: 'vector', vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 12, vectorFill: { color: '#161922' } });
    expect(card.layers.slice(1).map((l) => l.text)).toEqual(['{{badge}}', '{{title}}', '{{body}}']);
    expect(card.layers[3].fontFamilyOverride).toContain('IBM Plex Sans');
    expect(callout.layers[0]).toMatchObject({ kind: 'vector', vectorFill: { color: '#161922' } });
    expect(callout.layers[1]).toMatchObject({ kind: 'vector', vectorFill: { color: '#FF4D24' } });
    expect(hud.layers[0]).toMatchObject({ kind: 'metric', entrance: 'popSpring', easing: 'springGentle', countUp: true, metricValue: '{{value}}', metricLabel: '{{label}}' });
    expect(chip.layers[0]).toMatchObject({ kind: 'text', textRole: 'monoLabel', align: 'center', boxStyle: { fill: '#161922', radiusPx: 999 } });
    expect(cta.layers[0]).toMatchObject({ kind: 'text', textRole: 'monoLabel', align: 'center', fontSizeMu: 1.8, fontWeight: 800, boxStyle: { fill: '#FF4D24' }, customColor: '#090A0D' });
    expect(cta.previewInk).toBe(cta.layers[0].customColor);
    expect(pickReadableInk('#FF4D24', '#090A0D', '#FFFFFF')).toBe('#090A0D');
    expect(chart.layers[0]).toMatchObject({ kind: 'widget', widgetKind: 'BarGrowth', cardChrome: 'minimal', widgetBgColor: '#161922', widgetBorderColor: '#27272A', widgetBorderOpacity: 0.25, widgetCornerRadius: 12, widgetData: { itemColors: ['#94A3B8', '#F4F1EA', '#FF4D24'], items: ['{{itemA}}', '{{itemB}}', '{{itemC}}'], values: [32, 56, 78] } });
    expect(prop.layers[0]).toMatchObject({ kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', renderPlane: 'above2d', envPreset: 'studioSoftbox', envIntensity: 1, castShadow3d: true, shadowSoftness3d: 4 });
    for (const mode of ['light', 'dark'] as const) {
      const p = skill.variableModes![mode];
      expect(diagnostics.contrast[mode].inkOnSurface).toBe(wcagContrastRatio(p.ink, p.surface));
      expect(diagnostics.contrast[mode].inkOnCard).toBe(wcagContrastRatio(p.ink, p.card));
      expect(diagnostics.contrast[mode].mutedInkOnCard).toBe(wcagContrastRatio(p.mutedInk!, p.card));
      expect(diagnostics.contrast[mode].autoCtaInkOnAccent).toBe(wcagContrastRatio(diagnostics.contrast[mode].ctaInk, p.accent));
      expect(diagnostics.contrast[mode].accentOnSurface).toBe(wcagContrastRatio(p.accent, p.surface));
    }
    expect(diagnostics.contrast.light.ctaInk).toBe('#FFFFFF');
    expect(diagnostics.warnings.some((w) => w.includes('light accentOnSurface') && w.includes('below 4.5'))).toBe(true);
    expect(skill.variableModes!.light.accent).toBe('#D9381E');
  });

  it('synthesizes a bounded optional massive dot swarm and explicit primitive shapes without changing generic props', () => {
    const skill = compileTasteSkillImport({ markdown: fixture }).skill;
    const dot = synthesizeSkillComponent({ id: 'massive-dots', name: 'Massive Dot Swarm', category: '3d', description: 'Optional bounded dot field.', slots: ['color'] }, skill);
    const hydrated = hydrateSkillComponentRef({ id: 'dots', componentRef: dot.id }, [dot], { skill, mode: 'light' })[0];
    expect(hydrated).toMatchObject({ assembly3d: 'VoxelSwarm3D', particleTier: 'massive', particleCount: 10000, particleShape3d: 'dot', particlePalette: ['#D9381E', '#94A3B8'], castShadow3d: false });
    expect(motionDocSchema.safeParse({ title: 'Dots', beats: [{ id: 'b1', durationSec: 2, layers: [hydrated] }] }).success).toBe(true);
    const cube = synthesizeSkillComponent({ id: 'cube', name: '3D Cube', category: '3d', description: 'Explicit primitive.', slots: [] }, skill);
    expect(cube.layers[0]).toMatchObject({ assembly3d: 'Primitive3D', primitiveShape: 'roundedCube', envPreset: 'studioSoftbox', castShadow3d: true });
  });

  it('preserves embedded authored JSON and doc patches verbatim and round-trips full and component kits', () => {
    const compiled = compileTasteSkillImport({ markdown: embeddedMarkdown() });
    expect(compiled.diagnostics.authoredJson).toBe(2);
    expect(compiled.diagnostics.synthesizedFromCheatSheet).toBe(8);
    expect(compiled.skill.components.slice(0, 2)).toEqual(authored);
    expect(compiled.skill.docPatch).toEqual(patch.docPatch);
    expect(compiled.skill.beatDefaults).toEqual(patch.beatDefaults);
    expect(compiled.skill.chrome).toEqual(patch.chrome);
    expect(compiled.skill.globalLayers).toEqual(patch.globalLayers);
    expect(compiled.skill.grid).toEqual(patch.grid);
    expect(compiled.skill.plates).toEqual(patch.plates);
    expect(compiled.skill.rules).toEqual(patch.rules);
    expect(getSkillChromeLayers(compiled.skill.chrome)).toEqual(patch.chrome.globalLayers);
    const kit = exportSkillPackage(compiled.skill);
    expect(kit.skillJson).toMatchObject({ id: 'forensic-skill', skillId: 'forensic-reference', fontPairing: compiled.skill.fontPairing, motionSignature: compiled.skill.motionSignature, docPatch: patch.docPatch, beatDefaults: patch.beatDefaults, chrome: patch.chrome });
    expect(kit.componentsJson).toMatchObject({ skillId: 'forensic-reference', fontPairing: compiled.skill.fontPairing, motionSignature: compiled.skill.motionSignature, docPatch: patch.docPatch, beatDefaults: patch.beatDefaults, chrome: patch.chrome });
    const round = importSkillJson(kit.skillJson, kit.componentsJson);
    expect(round.components).toEqual(compiled.skill.components);
    expect(round.variableModes).toEqual(compiled.skill.variableModes);
    expect(round.fontPairing).toEqual(compiled.skill.fontPairing);
    expect(round.motionSignature).toEqual(compiled.skill.motionSignature);
    expect(round.tasteDials).toEqual(compiled.skill.tasteDials);
    expect(round.radiusPx).toBe(12);
    expect(round.docPatch).toEqual(patch.docPatch);
    expect(round.beatDefaults).toEqual(patch.beatDefaults);
    expect(round.chrome).toEqual(patch.chrome);
    expect(round.globalLayers).toEqual(patch.globalLayers);
    expect(round.skillId).toBe('forensic-reference');
    const markdownRound = importMarkdownSkill(renderSkillMarkdown(round));
    expect(markdownRound.skillId).toBe('forensic-reference');
    expect(markdownRound.components).toEqual(round.components);
    expect(markdownRound.tasteDials).toEqual(round.tasteDials);
    expect(markdownRound.radiusPx).toBe(12);
  });

  it('hydrates authored IDs, grouped local coordinates, references, slots, 3D PBR and surfaceMap', () => {
    const doc = motionDocSchema.parse({ title: 'Hydrate', tasteSkillId: 'forensic-skill', brandKit: { variableModes: { activeMode: 'dark', dark: { surface: '#090A0D', card: '#161922', ink: '#F4F1EA', accent: '#FF4D24' }, light: { surface: '#F4F1EA', card: '#FFFFFF', ink: '#090A0D', accent: '#D9381E' } } }, beats: [{ id: 'b1', durationSec: 2, layers: [{ id: 'stamp', kind: 'shape', componentRef: 'authored-card', x: 40, y: 30, z: 10, componentSlots: { headline: 'Highest' }, slotValues: { headline: 'Lower' }, slots: { headline: 'Lowest' } }, { id: 'prop-stamp', kind: 'shape', componentRef: 'authored-prop', x: 60, y: 50, z: 2 }] }] });
    const hydrated = hydrateDocSkillComponents(doc, authored);
    expect(hydrated.hydratedCount).toBe(2);
    const [frame, title, prop] = hydrated.doc.beats[0].layers;
    expect(frame).toMatchObject({ id: 'stamp__frame', componentSourceId: 'frame', x: 32, y: 33, z: 12, vectorFill: { color: '#123456' }, autoLayout: { mode: 'column', gapPct: 3 } });
    expect(title).toMatchObject({ id: 'stamp__title', componentSourceId: 'title', x: 44, y: 28, z: 15, text: 'Highest', parentLayerId: 'stamp__frame', layoutParentId: 'stamp__frame', fontWeight: 800, customColor: '#F4F1EA' });
    expect(title.groupId).toBe(frame.groupId);
    expect(prop).toMatchObject({ id: 'prop-stamp__prop', componentSourceId: 'prop', x: 72, y: 46, z: 10, assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', pbr: { roughness: 0.21, metalness: 0.8, clearcoat: 0.6 }, surfaceMap: { resolution: 512, albedoSvg: authored[1].layers[0].surfaceMap?.albedoSvg } });
    expect(motionDocSchema.safeParse(hydrated.doc).success).toBe(true);
    expect(hydrateSkillComponentRef({ id: 'direct', componentRef: 'authored-card' }, authored)[1].text).toBe('');
    expect(hydrateDocSkillComponents(hydrated.doc, authored).hydratedCount).toBe(0);
  });

  it('leaves unfilled text slots blank and inherits document easing and per-part timing without losing explicit values', () => {
    const recipe: SkillComponentRecipe = { id: 'timed', name: 'Timed', category: 'card', description: 'Timing and slots', slots: ['title', 'value', 'values', 'accent'], layers: [
      { id: 'title', kind: 'text', text: '{{title}}', inSec: 0.2, easing: 'auto' },
      { id: 'authored', kind: 'text', text: 'Authored', delaySec: 0.4, easing: 'quintOut' },
      { id: 'metric', kind: 'metric', metricValue: '{{value}}' },
      { id: 'chart', kind: 'widget', widgetKind: 'BarGrowth', widgetData: { values: '{{values}}' as unknown as number[] } },
    ] };
    const skill = getSkillById('swiss-brutalist-grid')!;
    const signature = { entrance: 'editorialMaskSlide', easing: 'expoOut', transitionOut: 'baselineMaskWipe', staggerSec: 0.08 };
    const defaults = skillRecipeSlotDefaults(recipe, { accent: '#FF4D24' });
    expect(defaults).toMatchObject({ title: '', value: '0', values: '32, 56, 78', accent: '#FF4D24' });
    const parts = hydrateSkillComponentRef({ id: 'stamp', componentRef: recipe.id, inSec: 0.5 }, [recipe], { skill, motionSignature: signature });
    expect(parts[0]).toMatchObject({ text: '', inSec: 0.7, easing: 'expoOut' });
    expect(parts[1]).toMatchObject({ text: 'Authored', inSec: 0.9, easing: 'quintOut' });
    expect(parts[2]).toMatchObject({ metricValue: '0', inSec: 0.5, easing: 'expoOut' });
    expect(parts[3]).toMatchObject({ inSec: 0.5, easing: 'expoOut' });
    const explicit = hydrateSkillComponentRef({ id: 'explicit', componentRef: recipe.id, easing: 'springGentle', componentSlots: { title: 'Subject copy' } }, [recipe], { skill, motionSignature: signature });
    expect(explicit[0]).toMatchObject({ text: 'Subject copy', easing: 'springGentle' });
  });

  it('switches semantic tokens by beat mood and preserves explicit contrast-checked hex overrides', () => {
    const skill = compileTasteSkillImport({ markdown: fixture }).skill;
    const base = motionDocSchema.parse({ title: 'Mode', beats: [{ id: 'b1', durationSec: 2, backgroundOverride: { enabled: true, stageMood: 'warmPaper' }, layers: [{ id: 'stamp', kind: 'shape', componentRef: 'authored-card' }, { id: 'explicit', kind: 'text', text: 'Exact', colorTone: 'custom', customColor: '#FFFFFF', boxStyle: { fill: '#090A0D' } }] }] });
    const applied = applyTasteSkillToDoc(base, skill);
    const hydrated = hydrateDocSkillComponents(applied, authored, { skill }).doc;
    expect(hydrated.beats[0].layers.find((l) => l.id === 'stamp__title')?.customColor).toBe('#090A0D');
    const palette = resolveAccessibleStagePalette(hydrated, hydrated.beats[0]);
    expect(palette.bgBaseHex).toBe('#F4F1EA');
    expect(resolveTextLayerColor({ colorTone: 'custom', customColor: '{{palette.accent}}' }, palette)).toBe(palette.fgAccent);
    expect(resolveTextLayerColor({ colorTone: 'custom', customColor: '#FFFFFF' }, palette)).toBe('#FFFFFF');
    const fixed = autoFixLowContrastText(hydrated).doc;
    expect(fixed.beats[0].layers.find((l) => l.id === 'explicit')?.customColor).toBe('#FFFFFF');
  });

  it('reports missing light and low contrast without swapping authored colors; normalizes easing aliases explicitly', () => {
    const md = `---\nid: missing-light\nname: Missing Light\ndimensionProfile: 2d\nfontPairing:\n  display: Inter\n  body: Inter\nmotionSignature:\n  entrance: editorialMaskSlide\n  easing: easeOutExpo\n  transitionOut: magicMoveMorph\n  staggerSec: 0.08\npalette:\n  surface: "#090A0D"\n  card: "#161922"\n  ink: "#555555"\n  accent: "#FF4D24"\nvariableModes:\n  activeMode: dark\n  dark:\n    surface: "#090A0D"\n    card: "#161922"\n    ink: "#555555"\n    accent: "#FF4D24"\n---\n# Missing Light`;
    const { skill, diagnostics } = compileTasteSkillImport({ markdown: md });
    expect(skill.motionSignature.easing).toBe('easeOut');
    expect(diagnostics.issues.some((i) => i.severity === 'info' && i.message.includes('easeOutExpo → easeOut'))).toBe(true);
    expect(diagnostics.warnings.some((w) => w.includes('variableModes.light is missing'))).toBe(true);
    expect(diagnostics.warnings.some((w) => w.includes('dark inkOnSurface') && w.includes('below 4.5'))).toBe(true);
    expect(skill.palette.ink).toBe('#555555');
    expect(skill.variableModes!.dark.ink).toBe('#555555');
    expect(skill.variableModes!.light.surface).not.toBe('#090A0D');
  });

  it('preserves authored IDs when unused and uses deterministic -2 copies or explicit updates', () => {
    const skill = compileTasteSkillImport({ markdown: fixture.replaceAll('forensic-skill', 'collision-test').replace('skillId: forensic-reference', 'skillId: collision-test') }).skill;
    expect(saveSkillToLibrary(skill).id).toBe('collision-test');
    const copy = saveSkillToLibrary(skill);
    expect(copy.id).toBe('collision-test-2');
    expect(copy.skillId).toBe('collision-test-2');
    expect(copy.diagnostics?.collisions.some((w) => w.includes('collision-test-2'))).toBe(true);
    expect(parseSkillFrontmatter(copy.skillMarkdown).id).toBe('collision-test-2');
    expect(saveSkillToLibrary(skill).id).toBe('collision-test-3');
    expect(saveSkillToLibrary({ ...skill, name: 'Explicit Update' }, { collision: 'update' }).id).toBe('collision-test');
    expect(getSkillById('collision-test')?.name).toBe('Explicit Update');
    expect(listLibrarySkills()).toHaveLength(3);
  });

  it('allows valid thingInstance definitions without assembly3d and both Paint/string liveBlend targetFill forms', () => {
    const base = motionDocSchema.parse({ title: 'Base', beats: [{ id: 'b1', durationSec: 2, layers: [] }] });
    const doc = motionDocSchema.parse({ title: 'Things', thingDefinitions: [{ id: 'thing-1', name: 'Thing', parts: [{ id: 'part', kind: 'Primitive3D', primitiveColor: '#FF4D24' }] }], beats: [{ id: 'b1', durationSec: 2, layers: [{ id: 'thing', kind: 'model3d', thingInstance: { thingId: 'thing-1' } }] }] });
    expect(isRetiredAsset(doc.beats[0].layers[0], doc.thingDefinitions)).toBe(false);
    expect(() => validateNewAuthoring(doc, base)).not.toThrow();
    expect(isRetiredAsset(doc.beats[0].layers[0], [])).toBe(true);
    const paint = stageLayerSchema.parse({ id: 'blend-paint', kind: 'vector', vectorPrimitive: 'rectangle', vectorModifiers: [{ id: 'blend', kind: 'liveBlend', targetFill: { kind: 'solid', color: '#FF4D24' } }] });
    const string = stageLayerSchema.parse({ id: 'blend-string', kind: 'vector', vectorPrimitive: 'rectangle', vectorModifiers: [{ id: 'blend', kind: 'liveBlend', targetFill: '#090A0D' }] });
    expect(liveBlendTargetColor(paint.vectorModifiers[0].targetFill)).toBe('#FF4D24');
    expect(liveBlendTargetColor(string.vectorModifiers[0].targetFill)).toBe('#090A0D');
  });

  it('documents embedded recipes, hybrid/3D, and canonical easing', () => {
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('easing: easeOut');
    expect(M2M_CREATE_SKILL_GUIDE_MD).not.toContain('easing: easeOutExpo');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('json skill-components');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('json skill-doc-patch');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('2d+3d');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('model3d');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('skillVersion: "2.0"');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('thingInstance');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('targetFill');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('32, 56, 78');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('Save incomplete result');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('raw project import/load');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('10,000 particles');
    expect(M2M_CREATE_SKILL_GUIDE_MD).toContain('envPreset');
  });

  it('uses shared workshop synthesis with bound slots and the Skill motion rather than generic glass/blur layers', async () => {
    const skill = saveSkillToLibrary(compileTasteSkillImport({ markdown: fixture }).skill);
    render(<SkillDetailSheet skill={skill} onClose={() => {}} />);
    const sheet = screen.getByTestId('skill-detail-sheet');
    fireEvent.click(within(sheet).getByRole('button', { name: /\+ Add Component with AI/i }));
    const input = within(sheet).getByLabelText('Describe a component to add');
    for (const [prompt, name, slots] of [
      ['Add a notification toast', 'Notification Toast', ['title', 'message', 'status']],
      ['Add a headline', 'Headline', ['headline', 'subhead']],
      ['Add a 3d cube', '3d Cube', ['color']],
    ] as const) {
      fireEvent.change(input, { target: { value: prompt } });
      fireEvent.click(within(sheet).getByRole('button', { name: /Preview Component/i }));
      const save = await within(sheet).findByRole('button', { name: /Save to My Library Skill/i });
      fireEvent.click(save);
      const recipe = getSkillById(skill.id)!.components.find((component) => component.name === name)!;
      expect(recipe).toBeTruthy();
      expect(recipe.slots).toEqual(slots);
      expect(new Set(collectSkillSlotTokens(recipe.layers))).toEqual(new Set(slots));
      expect(JSON.stringify(recipe.layers)).not.toMatch(/wordBlurRise|\"fillMode\":\"glass\"/);
      expect(recipe.layers[0].entrance).toBe('editorialMaskSlide');
      if (name === '3d Cube') {
        expect(recipe.layers[0].primitiveShape).toBe('roundedCube');
        expect(recipe.layers[0].primitiveColor).toBe('{{color}}');
        expect(hydrateSkillComponentRef({ id: 'cube', componentRef: recipe.id }, [recipe], { skill })[0].primitiveColor).toBe('#FF4D24');
      }
    }
  });

  it('shows import diagnostics and explicit collision choices in Marketplace', async () => {
    render(<MarketplaceHubPane onUseInNewFilm={() => {}} />);
    const upload = (content: string) => {
      const file = new File([content], 'forensic.md', { type: 'text/markdown' });
      Object.defineProperty(file, 'text', { value: async () => content });
      if (!screen.queryByTestId('pack-import-file-input')) fireEvent.click(screen.getAllByRole('button', { name: /Import Skill \/ Pack/ })[0]);
      fireEvent.change(screen.getByTestId('pack-import-file-input'), { target: { files: [file] } });
    };
    upload(fixture);
    const sheet = await screen.findByTestId('skill-detail-sheet');
    expect(within(sheet).getByTestId('skill-detail-import-diagnostics')).toBeTruthy();
    expect(within(sheet).getByText(/0 authored JSON · 8 synthesized/)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close Skill Detail Sheet' }));
    upload(fixture);
    expect(await screen.findByRole('button', { name: 'Save copy as forensic-skill-2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Update existing forensic-skill' })).toBeTruthy();
    expect(screen.getByTestId('skill-import-diagnostics')).toBeTruthy();
  });
});
