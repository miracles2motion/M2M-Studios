import {
  normalizeSolidGroundInput,
  stageLayerSchema,
  transitionPresetSchema,
  type AspectRatio,
  type BackgroundFamily,
  type BackgroundPreset,
  type BeatNode,
  type BrandKit,
  type LayerEasing,
  type LayerEntrance,
  type LightingRig,
  type MotionDoc,
  type RenderMode,
  type SoundPack,
  type StageLayer,
  type StageMood,
  type TransitionPreset,
  type TypographyArchetype,
} from '../types/motionDoc';
import type {
  DimensionProfile,
  SkillComponentRecipe,
  SkillRecipeLayer,
  TasteSkillSpec,
} from './tasteSkillTypes';
import { pickReadableInk, wcagContrastRatio } from './wcagContrast';
import { getSkillChromeLayers } from './skillChrome';
import { resolveSkillStageMode } from '../ops/skillStageMode';
import { remapSkillThingReferences, resolveSkillThingDefinitions } from './skillThingReferences';
import { resolveAccessibleStagePalette, resolveLayerBackingFill, resolveStageMode } from '../stage/stageContrast';
import { resolveSkillPaletteTokens, skillPaletteForMode } from './skillPalette';
import { globalChromeRole } from '../stage/globalLayers';

const LIBRARY_STORAGE_KEY = 'm2m_taste_skill_library_v1';

const VALID_BACKGROUND_PRESETS = new Set<string>([
  'solidColor',
  'swissHairlineGrid',
  'crosshairLedger',
  'dotMatrixMargin',
  'isometricBlueprint',
  'perspectiveHorizonGrid',
  'gridPulseBeams',
  'concentricArcs',
  'warmPaperClassic',
  'corrugatedCardboard',
  'cottonRagWatercolor',
  'japaneseWashiBacklit',
  'risographPrint',
  'wovenBookcloth',
  'obsidianAnodized',
  'brushedTitanium',
  'silkFolds',
  'auroraCurtains',
  'softAuroraEdge',
  'topographicSeismic',
  'flutedGlassRefraction',
  'volumetricGodRays',
  'waterCaustics',
  'bayerOrderedDither',
  'halftoneScreen',
  'lineEngraving',
  'dotTerrainWave',
  'dottedGlobe3D',
  'architecturalSunlitBlinds',
  'painterlyRidgelines',
  'kineticMonoliths3D',
  'orbitalRings3D',
  'voxelSteps',
  'morphStoryHorizon',
]);

const VALID_STAGE_MOODS = new Set<string>([
  'warmPaper',
  'alabasterGrid',
  'obsidianInk',
  'editorialIvory',
  'mineralSlate',
  'brandWash',
  'studioCyclorama',
  'studioCycloramaWhite',
  'studioCycloramaDark',
  'midnightNavy',
  'emeraldNocturne',
  'espressoVelvet',
  'cyberViolet',
  'crimsonNoir',
]);

export const AI_COMPONENT_EXTENSIBILITY_RULE = [
  '## AI Component Extensibility Rule',
  'If the scene needs a UI or motion element not listed in the Component Cheat-Sheet above, synthesize a new component that strictly inherits this Skill palette, Light/Dark variableModes, corner radius, typography pairing, and Motion DNA.',
  'Never fall back to generic neon dark-mode cards, off-brand gradients, or unstyled default chrome.',
].join('\n');

export function stripSkillImplementationFences(markdown: string): string {
  const output: string[] = [];
  let outer: { marker: string; skip: boolean } | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    const fence = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*(.*)$/);
    if (outer) {
      if (fence && fence[1][0] === outer.marker[0] && fence[1].length >= outer.marker.length && !fence[2].trim()) outer = undefined;
      else if (!outer.skip) output.push(line);
      continue;
    }
    if (fence) {
      const skip = /^(?:json[ \t]+)?(?:skill-components|skill-doc-patch)$/i.test(fence[2].trim());
      outer = { marker: fence[1], skip };
      if (!skip) output.push(line);
    } else if (!/^#{1,3}\s+Authored Skill v2 (?:Recipes|Document Patch)\s*$/i.test(line.trim())) output.push(line);
  }
  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function skillProseSections(markdown: string | undefined, match: RegExp): string[] {
  if (!markdown) return [];
  const lines = stripSkillImplementationFences(markdown).split(/\r?\n/);
  const sections: string[] = [];
  let coveredUntil = -1;
  for (let i = 0; i < lines.length; i++) {
    if (i <= coveredUntil) continue;
    const heading = lines[i].match(/^(#{1,4})\s+(.+)$/);
    if (!heading || !match.test(heading[2])) continue;
    const level = heading[1].length, section = [lines[i]];
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].match(/^(#{1,4})\s+/);
      if (next && next[1].length <= level) break;
      section.push(lines[j]); coveredUntil = j;
    }
    sections.push(section.join('\n').trim());
  }
  return sections;
}

function boundedSkillProse(value: string, limit: number): string {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit);
  const newline = cut.lastIndexOf('\n');
  return `${(newline > limit * 0.65 ? cut.slice(0, newline) : cut).trimEnd()}…`;
}

function compactSkillGridPlates(spec: Omit<TasteSkillSpec, 'skillMarkdown'>, includeSlots = true): string[] {
  const out: string[] = [];
  if (spec.grid) {
    const g = spec.grid;
    out.push(`Grid: ${g.columns}-col starts=[${g.columnStartsPct.join(', ')}]% (margin ${g.marginPct}%, gutter ${g.gutterPct}%). Spans: ${Object.entries(g.spanWidthsPct).map(([n, v]) => `${n}:${v}%`).join(', ')}. Bands: header ${g.bands.headerY.join('–')}, body ${g.bands.bodyY.join('–')}, footer ${g.bands.footerY.join('–')}%.`);
  }
  if (spec.plates?.length) out.push(`Plates: ${spec.plates.map((plate) => plate.id).join(' | ')} — never repeat same plate twice.${includeSlots && spec.plates.some((plate) => plate.slots?.length) ? ` Slots: ${spec.plates.filter((plate) => plate.slots?.length).map((plate) => `${plate.id}(${plate.slots.map((slot) => `${slot.slot}:${slot.x},${slot.y},${slot.widthPct}${slot.align ? `:${slot.align}` : ''}`).join(';')})`).join(' | ')}.` : ''}`);
  return out;
}

/**
 * v0.14.0 (G1): js-yaml-compatible frontmatter serializer for the skill
 * markdown header — plain-safe scalars stay plain, everything else is a JSON
 * double-quoted scalar (valid YAML, losslessly re-readable by js-yaml.load in
 * skillImport). Keeps the taste-skill entry graph free of js-yaml (G1).
 */
function fmKey(key: string): string {
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(key) ? key : JSON.stringify(key);
}
function fmPlainOk(value: string): boolean {
  if (!value) return false;
  if (/^[\s]|[\s]$/.test(value)) return false;
  if (/^- |^-\?|^[,:#[\]{}&*!|>'"%@`]/.test(value)) return false;
  if (/:\s|\s#|\\$/.test(value)) return false;
  if (/^(?:true|false|null|~|y|n|yes|no|on|off)$/i.test(value)) return false;
  if (/^[+-]?(?:\d[\d_]*)(?:\.\d*)?(?:[eE][+-]?\d+)?$/.test(value)) return false;
  if (/^(?:\.inf|\.nan|\.Inf|\.NaN)$/.test(value)) return false;
  if (/[\n\t\r\u0000-\u001f\u007f-\u009f]/.test(value)) return false;
  return true;
}
function fmScalar(value: unknown): string {
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  const str = String(value);
  return fmPlainOk(str) ? str : JSON.stringify(str);
}
function fmBlock(value: unknown, indent: number): string | null {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return '\n' + value.map((item) => {
      if (item !== null && typeof item === 'object') return pad + '- ' + (fmBlock(item, indent + 2) ?? '').trimStart();
      return pad + '- ' + fmScalar(item);
    }).join('\n');
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (!entries.length) return ' {}';
    return '\n' + entries.map(([k, v]) => {
      if (v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length) return `${pad}${fmKey(k)}:${fmBlock(v, indent + 2)}`;
      if (Array.isArray(v) && v.length) return `${pad}${fmKey(k)}:${fmBlock(v, indent + 2)}`;
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) return `${pad}${fmKey(k)}: {}`;
      if (Array.isArray(v) && !v.length) return `${pad}${fmKey(k)}: []`;
      if (v === undefined) return null as unknown as string;
      return `${pad}${fmKey(k)}: ${fmScalar(v)}`;
    }).filter(Boolean).join('\n');
  }
  return fmScalar(value);
}
function dumpFrontmatter(value: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length) { lines.push(`${fmKey(k)}: {}`); continue; }
    if (Array.isArray(v) && !v.length) { lines.push(`${fmKey(k)}: []`); continue; }
    if (v !== null && typeof v === 'object') { lines.push(`${fmKey(k)}:${fmBlock(v, 2)}`); continue; }
    lines.push(`${fmKey(k)}: ${fmScalar(v)}`);
  }
  return lines.join('\n');
}

/**
 * v0.14.0 (G1): the deflate recipe encoder lives in skillImport (fflate) —
 * studio-only. The compact markdown branch needs it; registration happens when
 * any marketplace/import module loads. Unbound = compact rendering unavailable
 * (dashboard never renders compact skill markdown).
 */
type RecipeEncoder = (components: TasteSkillSpec['components']) => { encoding: string; data: string };
let recipeEncoder: RecipeEncoder | null = null;
export function registerRecipeEncoder(fn: RecipeEncoder | null): void {
  recipeEncoder = fn;
}
function requireRecipeEncoder(): RecipeEncoder {
  if (!recipeEncoder) throw new Error('Skill recipe encoder unavailable: load the marketplace import runtime first.');
  return recipeEncoder;
}

export function renderSkillMarkdown(
  spec: Omit<TasteSkillSpec, 'skillMarkdown'> & { skillMarkdown?: string },
  options?: { lean?: boolean; compact?: boolean; inline?: boolean }
): string {
  const modeSummary = spec.variableModes
    ? `Light(surface=${spec.variableModes.light.surface}, card=${spec.variableModes.light.card}, ink=${spec.variableModes.light.ink}, accent=${spec.variableModes.light.accent}) | Dark(surface=${spec.variableModes.dark.surface}, card=${spec.variableModes.dark.card}, ink=${spec.variableModes.dark.ink}, accent=${spec.variableModes.dark.accent})`
    : `surface=${spec.palette.surface}, card=${spec.palette.card}, ink=${spec.palette.ink}, accent=${spec.palette.accent}`;

  const componentLines = spec.components.map((c) => {
    const slotText = c.slots !== undefined ? ` [slots: ${c.slots.join(', ')}]` : '';
    return `- \`${c.id}\` (${c.category}): **${c.name}** — ${c.description}${slotText}`;
  });

  const frontmatter = dumpFrontmatter({
    id: spec.id, ...(spec.skillId ? { skillId: spec.skillId } : {}), ...(spec.skillVersion ? { skillVersion: spec.skillVersion } : {}), name: spec.name,
    dimensionProfile: spec.dimensionProfile, category: spec.category, autoinvoke: spec.autoinvoke, tagline: spec.tagline, ...(spec.visualThesis ? { visualThesis: spec.visualThesis } : {}),
    fontPairing: spec.fontPairing, motionSignature: spec.motionSignature, motionDna: spec.motionDna, tasteDials: spec.tasteDials,
    ...(spec.radiusPx !== undefined ? { radiusPx: spec.radiusPx } : {}), ...(spec.cornerRadius !== undefined ? { cornerRadius: spec.cornerRadius } : {}), ...(spec.radii ? { radii: spec.radii } : {}),
    palette: spec.palette, ...(spec.tokens && !options?.lean ? { tokens: spec.tokens } : {}), ...(spec.variableModes ? { variableModes: spec.variableModes } : {}),
    ...(spec.source !== 'builtin' ? { keywords: spec.keywords, antiSlopBans: spec.antiSlopBans, backgroundPreset: spec.backgroundPreset, stageMood: spec.stageMood } : {}),
  }).trimEnd();
  if (options?.lean) {
    const originalSheet = skillProseSections(spec.skillMarkdown, /^Component Cheat-Sheet\b/i)[0];
    const sheetProse = originalSheet ? boundedSkillProse(originalSheet, 2000) : undefined;
    const ids = new Set([...((sheetProse ?? '').matchAll(/^[ \t]*-\s+`?([\w.-]+)`?\s*\(/gm))].map((entry) => entry[1]));
    const missing = componentLines.filter((_, index) => !ids.has(spec.components[index].id));
    const sheet = options.inline && spec.source === 'builtin' ? [] : sheetProse ? [sheetProse, ...missing] : ['## Component Cheat-Sheet', ...componentLines];
    const blueprint = options.inline && spec.source === 'builtin' ? [] : skillProseSections(spec.skillMarkdown, /beat|storyboard|narrative|sequence|golden exemplar/i).map((section) => boundedSkillProse(section, 900)).slice(0, 2);
    const beat = spec.beatDefaults;
    const beatSummary = beat && !(options.inline && spec.source === 'builtin') ? `Beat defaults: ${[beat.childEntrance ? `entrance=${beat.childEntrance}` : '', beat.transitionOut ? `transition=${beat.transitionOut}` : '', beat.staggerStepSec !== undefined ? `stagger=${beat.staggerStepSec}s` : '', beat.camera ? `camera=${Object.entries(beat.camera).map(([key, value]) => `${key}:${value}`).join(',')}` : ''].filter(Boolean).join('; ')}.` : '';
    const identity = options.inline ? [] : ['---', frontmatter, '---', '', `# Taste Skill: ${spec.name}`, `Profile: ${spec.dimensionProfile} | BG: ${spec.backgroundPreset} | StageMood: ${spec.stageMood}`, ''];
    const inlinePalette = options.inline ? [`Palette: ${modeSummary}. Fonts: "${spec.fontPairing.display}" / "${spec.fontPairing.body}"${spec.fontPairing.mono ? ` / "${spec.fontPairing.mono}"` : ''}.`, ''] : [];
    const audio = spec.docPatch?.audio && typeof spec.docPatch.audio === 'object' ? `Audio defaults: ${Object.entries(spec.docPatch.audio).filter(([key]) => ['soundPack', 'musicBed', 'bpm', 'musicEnabled', 'sfxEnabled', 'musicVolume', 'voiceoverEnabled', 'voiceBreathPause'].includes(key)).map(([key, value]) => `${key}=${String(value)}`).join(', ')}.` : '';
    const bans = (options.inline && spec.source === 'builtin' ? spec.antiSlopBans.slice(0, 2) : spec.antiSlopBans).map((ban) => boundedSkillProse(ban, 240));
    const golden = !(options.inline && spec.source === 'builtin') ? spec.goldenExemplar?.slopSummary?.slice(0, 500) : undefined;
    return [...identity, ...inlinePalette, '## Anti-Slop Bans', ...bans.map((ban) => `- BAN: ${ban}`), '', ...sheet, '', ...compactSkillGridPlates(spec, !(options.inline && spec.source === 'builtin')), ...(audio ? [audio] : []), ...(blueprint.length ? ['', ...blueprint] : beatSummary || golden ? ['', '## Beat Blueprint', ...(beatSummary ? [beatSummary] : []), ...(golden ? [golden] : [])] : []), '', AI_COMPONENT_EXTENSIBILITY_RULE].join('\n');
  }
  if (options?.compact) {
    const compactLines = spec.components.map((c) => `- \`${c.id}\` (${c.category}): ${c.name}`);
    return ['---', frontmatter, '---', '', `# Taste Skill: ${spec.name}`, '', '## Component Cheat-Sheet', ...compactLines, '', AI_COMPONENT_EXTENSIBILITY_RULE, '', '## Authored Skill v2 Recipes', '```json skill-components', JSON.stringify(requireRecipeEncoder()(spec.components)), '```'].join('\n');
  }

  const embedded = spec.source === 'builtin' ? [] : [
    '', '## Authored Skill v2 Recipes', '```json skill-components', JSON.stringify(spec.components, null, 2), '```',
    ...(spec.docPatch || spec.beatDefaults || spec.chrome || spec.globalLayers || spec.grid || spec.plates || spec.rules || spec.copyRules || spec.goldenExemplar || spec.variationKnobs || spec.thingDefinitions ? ['', '## Authored Skill v2 Document Patch', '```json skill-doc-patch', JSON.stringify({ ...(spec.docPatch ? { docPatch: spec.docPatch } : {}), ...(spec.beatDefaults ? { beatDefaults: spec.beatDefaults } : {}), ...(spec.chrome ? { chrome: spec.chrome } : {}), ...(spec.globalLayers ? { globalLayers: spec.globalLayers } : {}), ...(spec.thingDefinitions ? { thingDefinitions: spec.thingDefinitions } : {}), ...(spec.grid ? { grid: spec.grid } : {}), ...(spec.plates ? { plates: spec.plates } : {}), ...(spec.rules ? { rules: spec.rules } : {}), ...(spec.copyRules ? { copyRules: spec.copyRules } : {}), ...(spec.goldenExemplar ? { goldenExemplar: spec.goldenExemplar } : {}), ...(spec.variationKnobs ? { variationKnobs: spec.variationKnobs } : {}) }, null, 2), '```'] : []),
  ];

  return [
    '---', frontmatter, '---', '',
    `# Taste Skill: ${spec.name}`,
    `id: ${spec.id} | profile: ${spec.dimensionProfile} | category: ${spec.category} | background: ${spec.backgroundPreset} (${spec.stageMood})`,
    `tagline: ${spec.tagline}`,
    '',
    '## Visual & Variable Tokens',
    `- Fonts: display="${spec.fontPairing.display}", body="${spec.fontPairing.body}"${spec.fontPairing.mono ? `, mono="${spec.fontPairing.mono}"` : ''}`,
    `- Modes: ${modeSummary}`,
    `- Palette: accent=${spec.palette.accent}, secondary=${spec.palette.secondary}, border=${spec.palette.border}`,
    '',
    '## Motion DNA & Signature Lock',
    `- Signature: entrance=${spec.motionSignature.entrance}, easing=${spec.motionSignature.easing}, transitionOut=${spec.motionSignature.transitionOut}, stagger=${spec.motionSignature.staggerSec}s`,
    `- DNA: easingFamily=${spec.motionDna.easingFamily}, stagger=${spec.motionDna.staggerCadenceMs}ms, overshoot=${spec.motionDna.overshootRatio}, velocityPeak=${spec.motionDna.velocityPeak}, axes=[${spec.motionDna.spatialAxes.join(', ')}]`,
    '',
    '## Anti-Slop Bans',
    ...spec.antiSlopBans.map((b) => `- BAN: ${b}`),
    '',
    `## Component Cheat-Sheet (${spec.components.length})`,
    ...componentLines,
    '',
    AI_COMPONENT_EXTENSIBILITY_RULE,
    ...embedded,
  ].join('\n');
}

function hasSkillImplementationFence(markdown: string, kind: string): boolean {
  let outer: string | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    const fence = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*(.*)$/);
    if (outer) { if (fence && fence[1][0] === outer[0] && fence[1].length >= outer.length && !fence[2].trim()) outer = undefined; continue; }
    if (!fence) continue;
    if (new RegExp(`^(?:json[ \\t]+)?${kind}$`, 'i').test(fence[2].trim())) return true;
    outer = fence[1];
  }
  return false;
}

/** Lossless download view: preserve authored Markdown/prose and append any missing implementation blocks. */
export function fullSkillMarkdown(skill: TasteSkillSpec): string {
  const raw = skill.skillMarkdown?.trim() ? skill.skillMarkdown : renderSkillMarkdown(skill);
  const additions: string[] = [];
  if (skill.components.length && !hasSkillImplementationFence(raw, 'skill-components')) additions.push('## Authored Skill v2 Recipes', '```json skill-components', JSON.stringify(skill.components, null, 2), '```');
  const patch = { ...(skill.docPatch ? { docPatch: skill.docPatch } : {}), ...(skill.beatDefaults ? { beatDefaults: skill.beatDefaults } : {}), ...(skill.chrome ? { chrome: skill.chrome } : {}), ...(skill.globalLayers ? { globalLayers: skill.globalLayers } : {}), ...(skill.thingDefinitions ? { thingDefinitions: skill.thingDefinitions } : {}), ...(skill.grid ? { grid: skill.grid } : {}), ...(skill.plates ? { plates: skill.plates } : {}), ...(skill.rules ? { rules: skill.rules } : {}), ...(skill.copyRules ? { copyRules: skill.copyRules } : {}), ...(skill.goldenExemplar ? { goldenExemplar: skill.goldenExemplar } : {}), ...(skill.variationKnobs ? { variationKnobs: skill.variationKnobs } : {}) };
  if (Object.keys(patch).length && !hasSkillImplementationFence(raw, 'skill-doc-patch')) additions.push('## Authored Skill v2 Document Patch', '```json skill-doc-patch', JSON.stringify(patch, null, 2), '```');
  return additions.length ? `${raw}${raw.endsWith('\n\n') ? '' : raw.endsWith('\n') ? '\n' : '\n\n'}${additions.join('\n')}` : raw;
}

interface RecipeSeed {
  id: string;
  name: string;
  category: SkillComponentRecipe['category'];
  description: string;
  radiusPx: number;
  slots: string[];
  accentFill?: boolean;
  layers: SkillRecipeLayer[];
}

function buildRecipes(
  palette: TasteSkillSpec['palette'],
  seeds: RecipeSeed[]
): SkillComponentRecipe[] {
  return seeds.map((seed) => {
    const bg = seed.accentFill ? palette.accent : palette.card;
    const inkOnBg = seed.accentFill
      ? pickReadableInk(palette.accent, palette.ink, palette.surface)
      : pickReadableInk(palette.card, palette.ink, palette.surface);
    return {
      id: seed.id,
      name: seed.name,
      category: seed.category,
      description: seed.description,
      previewBg: bg,
      previewAccent: seed.accentFill ? inkOnBg : palette.accent,
      previewInk: inkOnBg,
      previewBorder: palette.border,
      previewRadiusPx: seed.radiusPx,
      previewFillToken: seed.accentFill ? 'accent' : seed.category === 'text' ? 'surface' : 'card',
      slots: seed.slots,
      layers: seed.layers,
    };
  });
}

function makeBuiltinSkill(
  base: Omit<TasteSkillSpec, 'skillMarkdown' | 'source' | 'components'>,
  seeds: RecipeSeed[]
): TasteSkillSpec {
  const components = buildRecipes(base.palette, seeds);
  const full = { ...base, components, source: 'builtin' as const };
  return {
    ...full,
    skillMarkdown: renderSkillMarkdown(full),
  };
}

const STANDARD_BANNED_COPY_PHRASES = [
  'unlock',
  'elevate',
  'seamless',
  'supercharge',
  "in today's fast-paced world",
];

// Phase F: hybrid3dSeeds() factory retired - all builtin skills now carry hand-authored seeds.
export const BUILTIN_TASTE_SKILLS: TasteSkillSpec[] = [
  // 1. Swiss Brutalist Grid (2D) — Gold-Standard Skill v2
  makeBuiltinSkill(
    {
      id: 'swiss-brutalist-grid',
      skillVersion: '2.0',
      name: 'Swiss Brutalist Grid',
      tagline: 'Razor-sharp editorial rules, warm archival paper, vermilion focal punches.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['swiss', 'brutalist', 'grid', 'editorial', 'minimal', 'poster', 'typography'],
      fontPairing: {
        display: 'Helvetica Neue / Inter Display',
        body: 'Inter',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'editorialMaskSlide',
        easing: 'easeOut',
        transitionOut: 'splitColumnShutter',
        staggerSec: 0.06,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.16,1,0.3,1)',
        staggerCadenceMs: 60,
        overshootRatio: 0,
        velocityPeak: 1.85,
        spatialAxes: ['x', 'y'],
      },
      tasteDials: { motionIntensity: 68, visualDensity: 54, spatialVariance: 32 },
      palette: {
        surface: '#F4F1EA',
        card: '#FFFFFF',
        ink: '#121212',
        mutedInk: '#27272A',
        accent: '#E12D1E',
        secondary: '#1D4ED8',
        border: '#27272A',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F4F1EA',
          card: '#FFFFFF',
          ink: '#121212',
          mutedInk: '#27272A',
          border: '#27272A',
          accent: '#E12D1E',
        },
        dark: {
          surface: '#111111',
          card: '#1C1C1C',
          ink: '#F5F3EE',
          mutedInk: '#A8A29E',
          border: '#E5E2DC',
          accent: '#FF453A',
        },
      },
      backgroundPreset: 'swissHairlineGrid',
      stageMood: 'warmPaper',
      antiSlopBans: [
        'No soft blurred neon glows or purple SaaS gradients',
        'No rounded bubbly 24px corners — keep radii 0px–4px',
        'No bouncy cartoon springs or glassmorphic cards on editorial headlines',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'grid',
          preset: 'swissHairlineGrid',
          stageMood: 'warmPaper',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'swissKinetic',
          entranceMode: 'editorialMaskSlide',
        },
        brandKit: {
          id: 'custom',
          name: 'Swiss Brutalist Grid',
          accent: '#E12D1E',
          secondary: '#1D4ED8',
          inkDark: '#121212',
          inkLight: '#F5F3EE',
          paperWarm: '#F4F1EA',
          stageDark: '#111111',
        },
        audio: {
          soundPack: 'editorialAnalog',
        },
      },
      beatDefaults: {
        childEntrance: 'editorialMaskSlide',
        transitionOut: 'splitColumnShutter',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.06,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      chrome: [
        {
          id: 'swiss-chrome-folio',
          kind: 'text',
          name: 'Running Folio',
          text: '{{beat.index}} · {{beat.total}}',
          textRole: 'monoLabel',
          fontSizeMu: 2.8,
          fontWeight: 600,
          x: 86,
          y: 6,
          widthPct: 12,
          align: 'right',
          colorTone: 'primary',
          entrance: 'none',
          placement: 'aboveBeat',
        },
        {
          id: 'swiss-chrome-top-rule',
          kind: 'shape',
          name: 'Top Hairline Rule',
          shapeKind: 'pillLine',
          fillMode: 'solid',
          colorTone: 'custom',
          customColor: '#121212',
          x: 50,
          y: 11,
          widthPct: 84,
          heightScale: 0.12,
          entrance: 'none',
          placement: 'aboveBeat',
        },
      ],
      grid: {
        columns: 6,
        marginPct: 8,
        gutterPct: 2,
        columnStartsPct: [8, 22.3, 36.7, 51, 65.3, 79.7],
        spanWidthsPct: { '1': 12.3, '2': 26.7, '3': 41, '4': 55.3, '5': 69.7, '6': 84 },
        bands: { headerY: [8, 14], bodyY: [20, 80], footerY: [86, 92] },
      },
      plates: [
        {
          id: 'cover',
          name: 'Cover Poster',
          description: 'Asymmetric Swiss cover with vermilion folio tag, oversized left-anchored headline, and archival dek.',
          slots: [
            { slot: 'tag', kind: 'text', x: 8, y: 20, widthPct: 26.7, fontSizeMu: 2.8, align: 'left', componentId: 'swiss-folio-tag' },
            { slot: 'headline', kind: 'text', x: 8, y: 40, widthPct: 69.7, fontSizeMu: 10.5, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'body', kind: 'text', x: 8, y: 72, widthPct: 55.3, fontSizeMu: 4.2, align: 'left' },
          ],
        },
        {
          id: 'index',
          name: 'Index Ledger',
          description: 'Three-column modular index grid with crisp hairline rules and cobalt index numbers.',
          slots: [
            { slot: 'heading', kind: 'text', x: 8, y: 20, widthPct: 41, fontSizeMu: 6.6, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'col1', kind: 'shape', x: 8, y: 44, widthPct: 26.7, align: 'left', componentId: 'swiss-card' },
            { slot: 'col2', kind: 'shape', x: 36.7, y: 44, widthPct: 26.7, align: 'left', componentId: 'swiss-card' },
            { slot: 'col3', kind: 'shape', x: 65.3, y: 44, widthPct: 26.7, align: 'left', componentId: 'swiss-card' },
          ],
        },
        {
          id: 'specSheet',
          name: 'Technical Spec Sheet',
          description: 'Left editorial heading paired with right-hand 4-column spec ledger and cobalt status chip.',
          slots: [
            { slot: 'title', kind: 'text', x: 8, y: 22, widthPct: 26.7, fontSizeMu: 6.6, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'status', kind: 'text', x: 8, y: 66, widthPct: 26.7, fontSizeMu: 2.8, align: 'left', componentId: 'swiss-status-chip' },
            { slot: 'specCard', kind: 'shape', x: 36.7, y: 24, widthPct: 55.3, align: 'left', componentId: 'swiss-card' },
          ],
        },
        {
          id: 'dataPlate',
          name: 'Data Plate',
          description: 'Split 3+3 column quantitative plate pairing a giant KPI numeral with a chromeless tabular bar strip.',
          slots: [
            { slot: 'tag', kind: 'text', x: 8, y: 20, widthPct: 26.7, fontSizeMu: 2.8, align: 'left', componentId: 'swiss-folio-tag' },
            { slot: 'metric', kind: 'metric', x: 8, y: 38, widthPct: 41, fontSizeMu: 10.5, align: 'left', componentId: 'swiss-metric' },
            { slot: 'chart', kind: 'widget', x: 51, y: 38, widthPct: 41, align: 'left', componentId: 'swiss-bar' },
          ],
        },
        {
          id: 'statement',
          name: 'Manifesto Statement',
          description: 'Full-width 6-column typographic thesis statement anchored with a right-aligned footnote attribution.',
          slots: [
            { slot: 'statement', kind: 'text', x: 8, y: 34, widthPct: 84, fontSizeMu: 10.5, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'attribution', kind: 'text', x: 65.3, y: 74, widthPct: 26.7, fontSizeMu: 2.8, align: 'right' },
          ],
        },
        {
          id: 'colophon',
          name: 'Closing Colophon',
          description: 'Structured closing plate with vermilion CTA slab and archival colophon metadata.',
          slots: [
            { slot: 'closing', kind: 'text', x: 8, y: 26, widthPct: 55.3, fontSizeMu: 6.6, align: 'left', componentId: 'swiss-hero-title' },
            { slot: 'cta', kind: 'text', x: 8, y: 58, widthPct: 26.7, fontSizeMu: 4.2, align: 'left', componentId: 'swiss-cta-slab' },
            { slot: 'meta', kind: 'text', x: 51, y: 76, widthPct: 41, fontSizeMu: 2.8, align: 'right' },
          ],
        },
      ],
      rules: {
        allowedTransitions: ['splitColumnShutter', 'baselineMaskWipe', 'verticalEditorialPush'],
        forbiddenEntrances: ['wordBlurRise', 'popSpring', 'elasticPop', 'dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 4,
        maxAccentLayersPerBeat: 2,
        maxDistinctLeftEdgesPerBeat: 3,
        maxLayersPerBeat: 6,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        accentTextMinFontSizeMu: 4.2,
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 42,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      goldenExemplar: {
        slopSummary: 'Centered neon glass card with bouncy popSpring headline, 24px corners, and invented 98.4% metric.',
        skillBeatJson: {
          role: 'proof',
          durationSec: 4.5,
          transitionOut: 'splitColumnShutter',
          staggerMode: 'staggerCascade',
          staggerStepSec: 0.06,
          camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
          layers: [
            {
              id: 'ex-folio',
              kind: 'text',
              text: '{{label}}',
              textRole: 'monoLabel',
              fontSizeMu: 2.8,
              x: 8,
              y: 20,
              widthPct: 26.7,
              align: 'left',
              colorTone: 'custom',
              customColor: '#FFFFFF',
              boxStyle: { fill: '#E12D1E', radiusPx: 2, paddingXMu: 1.4, paddingYMu: 0.7, hugContent: true },
              entrance: 'editorialMaskSlide',
              easing: 'easeOut',
            },
            {
              id: 'ex-metric',
              kind: 'metric',
              metricValue: '{{value}}',
              metricLabel: '{{label}}',
              fontSizeMu: 10.5,
              x: 8,
              y: 42,
              widthPct: 41,
              align: 'left',
              entrance: 'editorialMaskSlide',
              easing: 'easeOut',
            },
            {
              id: 'ex-bar',
              kind: 'widget',
              widgetKind: 'BarGrowth',
              cardChrome: 'none',
              widgetCornerRadius: 0,
              x: 51,
              y: 42,
              widthPct: 41,
              entrance: 'editorialMaskSlide',
              easing: 'easeOut',
            },
          ],
        },
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: 'swiss-hero-title',
        name: 'Grid Manifesto Title',
        category: 'text',
        description: 'Two-layer Swiss headline lockup with cobalt index kicker and crisp grotesk display title.',
        radiusPx: 2,
        slots: ['kicker', 'headline'],
        layers: [
          {
            kind: 'text',
            name: 'Swiss Kicker',
            text: '{{kicker}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 41,
            align: 'left',
            colorTone: 'custom',
            customColor: '#1D4ED8',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Grid Manifesto Title',
            text: '{{headline}}',
            textRole: 'hero',
            fontSizeMu: 6.6,
            fontWeight: 800,
            widthPct: 69.7,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-card',
        name: 'Index Ledger Card',
        category: 'card',
        description: 'Crisp outlined hairline frameBox with cobalt spec badge, title, and body copy (zero glass).',
        radiusPx: 2,
        slots: ['badge', 'title', 'body'],
        layers: [
          {
            kind: 'shape',
            name: 'Index Ledger Frame',
            shapeKind: 'frameBox',
            widthPct: 55.3,
            fillMode: 'outline',
            colorTone: 'custom',
            customColor: '#27272A',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Index Ledger Badge',
            text: '{{badge}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#1D4ED8',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Index Ledger Title',
            text: '{{title}}',
            textRole: 'title',
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 50,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
          {
            kind: 'text',
            name: 'Index Ledger Body',
            text: '{{body}}',
            textRole: 'caption',
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 50,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-folio-tag',
        name: 'Vermilion Folio Tag',
        category: 'callout',
        description: 'Solid vermilion (#E12D1E) native boxStyle chapter tag with crisp white ink and 2px corners.',
        radiusPx: 2,
        slots: ['label'],
        accentFill: true,
        layers: [
          {
            kind: 'text',
            name: 'Vermilion Folio Tag',
            text: '{{label}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#FFFFFF',
            boxStyle: {
              fill: '#E12D1E',
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true,
            },
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-metric',
        name: 'Columnar KPI Block',
        category: 'hud',
        description: 'Oversized archival metric numeral with hairline-aligned caption.',
        radiusPx: 2,
        slots: ['value', 'label'],
        layers: [
          {
            kind: 'metric',
            name: 'Columnar KPI Block',
            metricValue: '{{value}}',
            metricLabel: '{{label}}',
            fontSizeMu: 10.5,
            widthPct: 41,
            align: 'left',
            colorTone: 'primary',
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-status-chip',
        name: 'Spec Index Chip',
        category: 'control',
        description: 'Sharp 2px cobalt (#1D4ED8) spec/index chip with native boxStyle and white ink.',
        radiusPx: 2,
        slots: ['label'],
        layers: [
          {
            kind: 'text',
            name: 'Spec Index Chip',
            text: '{{label}}',
            textRole: 'monoLabel',
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#FFFFFF',
            boxStyle: {
              fill: '#1D4ED8',
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true,
            },
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-cta-slab',
        name: 'Brutalist CTA Slab',
        category: 'control',
        description: 'Primary vermilion text button using native boxStyle (no highlightBlock) with 2px corners.',
        radiusPx: 2,
        slots: ['cta'],
        accentFill: true,
        layers: [
          {
            kind: 'text',
            name: 'Brutalist CTA Slab',
            text: '{{cta}}',
            textRole: 'title',
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 26.7,
            align: 'left',
            colorTone: 'custom',
            customColor: '#FFFFFF',
            boxStyle: {
              fill: '#E12D1E',
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true,
            },
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
      {
        id: 'swiss-bar',
        name: 'Tabular Growth Strip',
        category: 'surface',
        description: 'Chromeless 0px-radius BarGrowth strip aligned directly to the 6-column Swiss grid.',
        radiusPx: 0,
        slots: ['heading', 'items'],
        layers: [
          {
            kind: 'widget',
            name: 'Tabular Growth Strip',
            widgetKind: 'BarGrowth',
            cardChrome: 'none',
            widgetCornerRadius: 0,
            widthPct: 41,
            entrance: 'editorialMaskSlide',
            easing: 'easeOut',
          },
        ],
      },
    ]
  ),

  // 2. Kinetic Typography Manifesto (2D)
  makeBuiltinSkill(
    {
      id: 'kinetic-typography-manifesto',
      skillVersion: '2.0',
      name: 'Kinetic Typography Manifesto',
      tagline: 'High-velocity word choreography on obsidian ink with acid-lime accents.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['kinetic', 'typography', 'manifesto', 'bold', 'words', 'launch', 'teaser'],
      fontPairing: {
        display: 'Syne / Space Grotesk',
        body: 'Inter',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'wordBlurRise',
        easing: 'springBouncy',
        transitionOut: 'whipPanDirectional',
        staggerSec: 0.05,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.2, 0.95, 0.25, 1)',
        staggerCadenceMs: 50,
        overshootRatio: 0.12,
        velocityPeak: 2.35,
        spatialAxes: ['y', 'scale'],
      },
      tasteDials: { motionIntensity: 88, visualDensity: 46, spatialVariance: 60 },
      palette: {
        surface: '#0B0C10',
        card: '#161820',
        ink: '#F8F9FA',
        mutedInk: '#9CA3AF',
        accent: '#C8FF2E',
        secondary: '#38BDF8',
        border: '#2B2F3A',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#F7F8F5',
          card: '#FFFFFF',
          ink: '#0B0C10',
          mutedInk: '#52525B',
          border: '#D4D4D8',
          accent: '#4D7C0F',
        },
        dark: {
          surface: '#0B0C10',
          card: '#161820',
          ink: '#F8F9FA',
          mutedInk: '#9CA3AF',
          border: '#2B2F3A',
          accent: '#C8FF2E',
        },
      },
      backgroundPreset: 'crosshairLedger',
      stageMood: 'obsidianInk',
      antiSlopBans: [
        'No cluttered multi-paragraph blocks — max 7 words per beat',
        'No generic stock icons competing with headline scale',
        'No slow linear fades over 600ms',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'grid',
          preset: 'crosshairLedger',
          stageMood: 'obsidianInk',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'swissKinetic',
          entranceMode: 'wordBlurRise',
        },
        brandKit: {
          id: 'custom',
          name: 'Kinetic Typography Manifesto',
          accent: '#C8FF2E',
          secondary: '#38BDF8',
          inkDark: '#0B0C10',
          inkLight: '#F8F9FA',
          paperWarm: '#F7F8F5',
          stageDark: '#0B0C10',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'wordBlurRise',
        transitionOut: 'whipPanDirectional',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.05,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['whipPanDirectional', 'splitColumnShutter', 'softScaleThrough'],
        forbiddenEntrances: ['dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 8,
        maxLayersPerBeat: 6,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 36,
        maxBodyChars: 90,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'numeral',
        ruleWeightPx: 2,
        heroScale: 'oversized',
      },
    },
    [
      {
        id: "kinetic-hero-title",
        name: "Velocity Statement",
        category: "text",
        description: "Oversized velocity lockup: mono kicker over a 9.5mu hero headline with blur-rise entrances.",
        radiusPx: 6,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Velocity Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "wordBlurRise"
          },
          {
            kind: "text",
            name: "Velocity Statement",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 9.5,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "kinetic-feature-card",
        name: "Punchline Frame",
        category: "card",
        description: "Hard-edged pillLine frame with badge/title/body in kinetic cadence entrances.",
        radiusPx: 6,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Punchline Frame",
            shapeKind: "pillLine",
            widthPct: 68,
            fillMode: "solid",
            entrance: "wordStagger"
          },
          {
            kind: "text",
            name: "Punchline Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "wordStagger"
          },
          {
            kind: "text",
            name: "Punchline Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "wordStagger"
          },
          {
            kind: "text",
            name: "Punchline Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "wordStagger"
          }
        ]
      },
      {
        id: "kinetic-callout-pill",
        name: "Acid Tempo Stamp",
        category: "callout",
        description: "Acid-lime tempo stamp pill, snap-lock entrance.",
        radiusPx: 6,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Acid Tempo Stamp",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 6,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "kinetic-metric-stat",
        name: "Impact Counter",
        category: "hud",
        description: "Typewriter-counted impact numeral matched to the manifesto voice.",
        radiusPx: 6,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Impact Counter",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "typewriterCursor"
          }
        ]
      },
      {
        id: "kinetic-status-chip",
        name: "Beat Marker Pill",
        category: "control",
        description: "Focus-dim beat marker chip.",
        radiusPx: 6,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Beat Marker Pill",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 6,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "wordFocusDim"
          }
        ]
      },
      {
        id: "kinetic-action-button",
        name: "Manifesto CTA Bar",
        category: "control",
        description: "Acid CTA bar with pop-spring snap.",
        radiusPx: 6,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Manifesto CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 6,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "kinetic-signature-surface",
        name: "Cadence Timeline Surface",
        category: "surface",
        description: "Skill-defining TimelineKeyframes surface, unique to Kinetic.",
        radiusPx: 6,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Cadence Timeline",
            widgetKind: "TimelineKeyframes",
            widgetCornerRadius: 6,
            widthPct: 78,
            entrance: "slideUp"
          }
        ]
      }
    ]
  ),

  // 3. Tactile SaaS Cursor Demo (2D)
  makeBuiltinSkill(
    {
      id: 'tactile-saas-cursor-demo',
      skillVersion: '2.0',
      name: 'Tactile SaaS Cursor Demo',
      tagline: 'Crisp product walkthrough surfaces with springy cursor clicks and clean UI cards.',
      dimensionProfile: '2d',
      category: 'ui-demo',
      autoinvoke: true,
      keywords: ['saas', 'product', 'demo', 'cursor', 'ui', 'walkthrough', 'software'],
      fontPairing: {
        display: 'Plus Jakarta Sans',
        body: 'Inter',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'popSpring',
        easing: 'springGentle',
        transitionOut: 'magicMoveMorph',
        staggerSec: 0.08,
      },
      motionDna: {
        easingFamily: 'spring(1, 180, 22)',
        staggerCadenceMs: 80,
        overshootRatio: 0.08,
        velocityPeak: 1.65,
        spatialAxes: ['x', 'y', 'scale'],
      },
      tasteDials: { motionIntensity: 72, visualDensity: 68, spatialVariance: 45 },
      palette: {
        surface: '#F7F8FC',
        card: '#FFFFFF',
        ink: '#0F172A',
        mutedInk: '#64748B',
        accent: '#4F46E5',
        secondary: '#06B6D4',
        border: '#E2E8F0',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F7F8FC',
          card: '#FFFFFF',
          ink: '#0F172A',
          mutedInk: '#64748B',
          border: '#E2E8F0',
          accent: '#4F46E5',
        },
        dark: {
          surface: '#0F111A',
          card: '#181C2A',
          ink: '#F1F5F9',
          mutedInk: '#94A3B8',
          border: '#2B3245',
          accent: '#818CF8',
        },
      },
      backgroundPreset: 'dotMatrixMargin',
      stageMood: 'alabasterGrid',
      antiSlopBans: [
        'No unreadable 8px UI text — keep simulated UI labels >= 14px equivalent',
        'No raw unstyled browser chrome screenshots',
        'No jarring camera cuts during a single cursor click flow',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'grid',
          preset: 'dotMatrixMargin',
          stageMood: 'alabasterGrid',
          lightingRig: 'softboxCyclorama',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'geometricModern',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Tactile SaaS Cursor Demo',
          accent: '#4F46E5',
          secondary: '#06B6D4',
          inkDark: '#0F172A',
          inkLight: '#F1F5F9',
          paperWarm: '#F7F8FC',
          stageDark: '#0F111A',
        },
        audio: { soundPack: 'cleanGlass' },
      },
      beatDefaults: {
        childEntrance: 'popSpring',
        transitionOut: 'magicMoveMorph',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.08,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['magicMoveMorph', 'softScaleThrough', 'blurCrossfade'],
        forbiddenEntrances: ['dropBounce', 'elasticBounce'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 16,
        maxLayersPerBeat: 8,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 48,
        maxBodyChars: 120,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "saas-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 12,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.2,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "saas-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (glass) carrying badge, title and body.",
        radiusPx: 12,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "glass",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "elasticPop"
          }
        ]
      },
      {
        id: "saas-callout-pill",
        name: "Cursor Click Stamp",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 12,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Cursor Click Stamp",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 12,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "saas-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 12,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "saas-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 12,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 12,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "saas-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 12,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 12,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "slideRight"
          }
        ]
      },
      {
        id: "saas-signature-surface",
        name: "Signature BeforeAfterWipe Surface",
        category: "surface",
        description: "Skill-defining widget: BeforeAfterWipe, unique to this builtin.",
        radiusPx: 12,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature BeforeAfterWipe",
            widgetKind: "BeforeAfterWipe",
            widgetCornerRadius: 12,
            widthPct: 78,
            entrance: "focusPull"
          }
        ]
      }
    ]
  ),

  // 4. Editorial Data Storytelling (2D)
  makeBuiltinSkill(
    {
      id: 'editorial-data-storytelling',
      skillVersion: '2.0',
      name: 'Editorial Data Storytelling',
      tagline: 'NYT / Economist-grade charts, calm ivory stock, cobalt & terracotta emphasis.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['data', 'charts', 'journalism', 'report', 'finance', 'statistics', 'editorial'],
      fontPairing: {
        display: 'Newsreader / Georgia',
        body: 'Inter',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'slideUp',
        easing: 'easeOut',
        transitionOut: 'verticalEditorialPush',
        staggerSec: 0.09,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.22, 1, 0.36, 1)',
        staggerCadenceMs: 90,
        overshootRatio: 0.0,
        velocityPeak: 1.35,
        spatialAxes: ['y'],
      },
      tasteDials: { motionIntensity: 48, visualDensity: 72, spatialVariance: 24 },
      palette: {
        surface: '#FAF7F0',
        card: '#FFFFFF',
        ink: '#1C1917',
        mutedInk: '#6B6560',
        accent: '#1D4ED8',
        secondary: '#C2410C',
        border: '#E5DFD3',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#FAF7F0',
          card: '#FFFFFF',
          ink: '#1C1917',
          mutedInk: '#6B6560',
          border: '#E5DFD3',
          accent: '#1D4ED8',
        },
        dark: {
          surface: '#161513',
          card: '#211F1C',
          ink: '#F5F2EB',
          mutedInk: '#A8A29E',
          border: '#36322D',
          accent: '#60A5FA',
        },
      },
      backgroundPreset: 'warmPaperClassic',
      stageMood: 'editorialIvory',
      antiSlopBans: [
        'No 3D pie charts or rainbow 8-color palettes',
        'No decorative particle bursts behind financial numbers',
        'Always pair every stat with a clear source/unit subtitle',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'materialStock',
          preset: 'warmPaperClassic',
          stageMood: 'editorialIvory',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'editorialAuthority',
          entranceMode: 'editorialMaskSlide',
        },
        brandKit: {
          id: 'custom',
          name: 'Editorial Data Storytelling',
          accent: '#1D4ED8',
          secondary: '#C2410C',
          inkDark: '#1C1917',
          inkLight: '#F5F2EB',
          paperWarm: '#FAF7F0',
          stageDark: '#161513',
        },
        audio: { soundPack: 'editorialAnalog' },
      },
      beatDefaults: {
        childEntrance: 'slideUp',
        transitionOut: 'verticalEditorialPush',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.09,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['verticalEditorialPush', 'baselineMaskWipe', 'blurCrossfade'],
        forbiddenEntrances: ['popSpring', 'elasticPop', 'dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 6,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 48,
        maxBodyChars: 120,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'rule',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "data-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 4,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "slideUp"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.0,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "data-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured highlightBlock surface (solid) carrying badge, title and body.",
        radiusPx: 4,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "highlightBlock",
            widthPct: 68,
            fillMode: "solid",
            entrance: "editorialMaskSlide"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "editorialMaskSlide"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "editorialMaskSlide"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "editorialMaskSlide"
          }
        ]
      },
      {
        id: "data-callout-pill",
        name: "Finding Marker",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Finding Marker",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "data-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 4,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "data-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideLeft"
          }
        ]
      },
      {
        id: "data-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 4,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "data-signature-surface",
        name: "Signature DonutRingChart Surface",
        category: "surface",
        description: "Skill-defining widget: DonutRingChart, unique to this builtin.",
        radiusPx: 4,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature DonutRingChart",
            widgetKind: "DonutRingChart",
            widgetCornerRadius: 4,
            widthPct: 78,
            entrance: "wordStagger"
          }
        ]
      }
    ]
  ),

  // 5. Hand-Crafted Sketch Boil (2D)
  makeBuiltinSkill(
    {
      id: 'hand-crafted-sketch-boil',
      skillVersion: '2.0',
      name: 'Hand-Crafted Sketch Boil',
      tagline: 'Warm cotton rag paper, tactile ink outlines, 12fps posterized studio charm.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: false,
      keywords: ['sketch', 'handcrafted', 'paper', 'boil', 'illustration', 'analog', 'craft'],
      fontPairing: {
        display: 'Fraunces / Playfair Display',
        body: 'DM Sans',
        mono: 'Space Mono',
      },
      motionSignature: {
        entrance: 'scaleSnapLock',
        easing: 'springBouncy',
        transitionOut: 'baselineMaskWipe',
        staggerSec: 0.1,
      },
      motionDna: {
        easingFamily: 'steps(12) + spring(1, 150, 18)',
        staggerCadenceMs: 100,
        overshootRatio: 0.14,
        velocityPeak: 1.5,
        spatialAxes: ['x', 'y', 'rot'],
      },
      tasteDials: { motionIntensity: 62, visualDensity: 58, spatialVariance: 52 },
      palette: {
        surface: '#F6EFE2',
        card: '#FFFDF8',
        ink: '#231F20',
        mutedInk: '#6B6258',
        accent: '#D97706',
        secondary: '#0F766E',
        border: '#D7CBB8',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F6EFE2',
          card: '#FFFDF8',
          ink: '#231F20',
          mutedInk: '#6B6258',
          border: '#D7CBB8',
          accent: '#D97706',
        },
        dark: {
          surface: '#1D1A16',
          card: '#29241E',
          ink: '#F8F1E5',
          mutedInk: '#B8AD9E',
          border: '#423A30',
          accent: '#F59E0B',
        },
      },
      backgroundPreset: 'cottonRagWatercolor',
      stageMood: 'warmPaper',
      antiSlopBans: [
        'No sterile glossy SaaS glassmorphism',
        'No cold pure-black #000000 or pure-white #FFFFFF surfaces',
        'Keep line weights organic and consistent across callouts',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'materialStock',
          preset: 'cottonRagWatercolor',
          stageMood: 'warmPaper',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'humanistCreator',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Hand-Crafted Sketch Boil',
          accent: '#D97706',
          secondary: '#0F766E',
          inkDark: '#231F20',
          inkLight: '#F8F1E5',
          paperWarm: '#F6EFE2',
          stageDark: '#1D1A16',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'scaleSnapLock',
        transitionOut: 'baselineMaskWipe',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.1,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['baselineMaskWipe', 'verticalEditorialPush', 'blurCrossfade'],
        forbiddenEntrances: ['scrambleDecode'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'hard',
        glassmorphic: 'forbidden',
        maxRadiusPx: 12,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 44,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'rule',
        ruleWeightPx: 2,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "sketch-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 10,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "center",
            entrance: "scaleSnapLock"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.4,
            fontWeight: 800,
            widthPct: 84,
            align: "center",
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "sketch-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (outline) carrying badge, title and body.",
        radiusPx: 10,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "outline",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "center",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "center",
            entrance: "popSpring"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "center",
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "sketch-callout-pill",
        name: "Pencil Margin Note",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Pencil Margin Note",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "center",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "letterWave"
          }
        ]
      },
      {
        id: "sketch-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 10,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "center",
            entrance: "scrambleDecode"
          }
        ]
      },
      {
        id: "sketch-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "center",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "sketch-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 10,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "center",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "slideDown"
          }
        ]
      },
      {
        id: "sketch-signature-surface",
        name: "Signature StaggerBars Surface",
        category: "surface",
        description: "Skill-defining widget: StaggerBars, unique to this builtin.",
        radiusPx: 10,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature StaggerBars",
            widgetKind: "StaggerBars",
            widgetCornerRadius: 10,
            widthPct: 78,
            entrance: "wordStagger"
          }
        ]
      }
    ]
  ),

  // 6. Vox Documentary Explainer (2D)
  makeBuiltinSkill(
    {
      id: 'vox-documentary-explainer',
      skillVersion: '2.0',
      name: 'Vox Documentary Explainer',
      tagline: 'Punchy mustard highlights, risograph texture, map/timeline storytelling.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: true,
      keywords: ['vox', 'documentary', 'explainer', 'youtube', 'essay', 'highlight', 'journalism'],
      fontPairing: {
        display: 'Oswald / Space Grotesk',
        body: 'Inter',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'highlightSweep',
        easing: 'overshootSnap',
        transitionOut: 'blurCrossfade',
        staggerSec: 0.07,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.25, 1, 0.5, 1)',
        staggerCadenceMs: 70,
        overshootRatio: 0.06,
        velocityPeak: 1.75,
        spatialAxes: ['x', 'y'],
      },
      tasteDials: { motionIntensity: 74, visualDensity: 66, spatialVariance: 44 },
      palette: {
        surface: '#F4EFE6',
        card: '#FFFFFF',
        ink: '#171717',
        mutedInk: '#525252',
        accent: '#EAB308',
        secondary: '#0284C7',
        border: '#D4CEC3',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F4EFE6',
          card: '#FFFFFF',
          ink: '#171717',
          mutedInk: '#525252',
          border: '#D4CEC3',
          accent: '#EAB308',
        },
        dark: {
          surface: '#141414',
          card: '#202020',
          ink: '#F5F5F5',
          mutedInk: '#A3A3A3',
          border: '#333333',
          accent: '#FACC15',
        },
      },
      backgroundPreset: 'risographPrint',
      stageMood: 'editorialIvory',
      antiSlopBans: [
        'No vague buzzwords without visual evidence',
        'No unanchored floating text without highlighter or rule',
        'Keep beat duration aligned to spoken narration cadence',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'materialStock',
          preset: 'risographPrint',
          stageMood: 'editorialIvory',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'editorialAuthority',
          entranceMode: 'editorialMaskSlide',
        },
        brandKit: {
          id: 'custom',
          name: 'Vox Documentary Explainer',
          accent: '#EAB308',
          secondary: '#0284C7',
          inkDark: '#171717',
          inkLight: '#F5F5F5',
          paperWarm: '#F4EFE6',
          stageDark: '#141414',
        },
        audio: { soundPack: 'editorialAnalog' },
      },
      beatDefaults: {
        childEntrance: 'highlightSweep',
        transitionOut: 'blurCrossfade',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.07,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['blurCrossfade', 'verticalEditorialPush', 'baselineMaskWipe'],
        forbiddenEntrances: ['elasticPop', 'dropBounce', 'elasticBounce'],
        loopMotion: 'none',
        particleBurst: 'forbidden',
        shadow: 'none',
        glassmorphic: 'forbidden',
        maxRadiusPx: 6,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 48,
        maxBodyChars: 120,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 2,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "vox-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 4,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "left",
            entrance: "highlightSweep"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 6.6,
            fontWeight: 800,
            widthPct: 84,
            align: "left",
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "vox-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured highlightBlock surface (solid) carrying badge, title and body.",
        radiusPx: 4,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "highlightBlock",
            widthPct: 68,
            fillMode: "solid",
            entrance: "slideLeft"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "slideLeft"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "slideLeft"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "slideLeft"
          }
        ]
      },
      {
        id: "vox-callout-pill",
        name: "Explainer Highlight",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Explainer Highlight",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "editorialMaskSlide"
          }
        ]
      },
      {
        id: "vox-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 4,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "vox-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 4,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "vox-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 4,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 4,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "vox-signature-surface",
        name: "Signature TabIndicator Surface",
        category: "surface",
        description: "Skill-defining widget: TabIndicator, unique to this builtin.",
        radiusPx: 4,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature TabIndicator",
            widgetKind: "TabIndicator",
            widgetCornerRadius: 4,
            widthPct: 78,
            entrance: "focusPull"
          }
        ]
      }
    ]
  ),

  // 7. Anime Cel Motion Poster (2D)
  makeBuiltinSkill(
    {
      id: 'anime-cel-motion-poster',
      skillVersion: '2.0',
      name: 'Anime Cel Motion Poster',
      tagline: 'Halftone print energy, hard ink drop-shadows, high-contrast crimson & cyan.',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: false,
      keywords: ['anime', 'cel', 'poster', 'manga', 'halftone', 'bold', 'cyber'],
      fontPairing: {
        display: 'Archivo Black / Impact',
        body: 'Space Grotesk',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'scaleSnapLock',
        easing: 'overshootSnap',
        transitionOut: 'whipPanDirectional',
        staggerSec: 0.05,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.12, 0.98, 0.2, 1)',
        staggerCadenceMs: 50,
        overshootRatio: 0.16,
        velocityPeak: 2.5,
        spatialAxes: ['x', 'y', 'scale', 'rot'],
      },
      tasteDials: { motionIntensity: 92, visualDensity: 70, spatialVariance: 74 },
      palette: {
        surface: '#0C1021',
        card: '#151B36',
        ink: '#F8FAFC',
        mutedInk: '#94A3B8',
        accent: '#F43F5E',
        secondary: '#22D3EE',
        border: '#334155',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#FFF7F2',
          card: '#FFFFFF',
          ink: '#0F172A',
          mutedInk: '#475569',
          border: '#1E293B',
          accent: '#E11D48',
        },
        dark: {
          surface: '#0C1021',
          card: '#151B36',
          ink: '#F8FAFC',
          mutedInk: '#94A3B8',
          border: '#334155',
          accent: '#F43F5E',
        },
      },
      backgroundPreset: 'halftoneScreen',
      stageMood: 'midnightNavy',
      antiSlopBans: [
        'No soft blurred drop shadows — use crisp cel borders',
        'No timid 300ms ease-in-out slides — snap into frame',
        'Keep typography bold and high contrast against halftone grounds',
      ],
      docPatch: {
        renderMode: '2dMinimal',
        background: {
          family: 'shader',
          preset: 'halftoneScreen',
          stageMood: 'midnightNavy',
          lightingRig: 'flatCatalog',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'swissKinetic',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Anime Cel Motion Poster',
          accent: '#F43F5E',
          secondary: '#22D3EE',
          inkDark: '#0F172A',
          inkLight: '#F8FAFC',
          paperWarm: '#FFF7F2',
          stageDark: '#0C1021',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'scaleSnapLock',
        transitionOut: 'whipPanDirectional',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.05,
        camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['whipPanDirectional', 'splitColumnShutter', 'softScaleThrough'],
        forbiddenEntrances: ['wordBlurRise', 'focusPull'],
        loopMotion: 'subtle',
        particleBurst: 'allowed',
        shadow: 'hard',
        glassmorphic: 'forbidden',
        maxRadiusPx: 4,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 34,
        maxBodyChars: 90,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'numeral',
        ruleWeightPx: 3,
        heroScale: 'oversized',
      },
    },
    [
      {
        id: "anime-hero-title",
        name: "Signature Headline Lockup",
        category: "text",
        description: "Distinctive display lockup with kicker and hero headline in the skill's own entrance and scale.",
        radiusPx: 2,
        slots: [
          "kicker",
          "headline"
        ],
        layers: [
          {
            kind: "text",
            name: "Kicker",
            text: "{{kicker}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 54,
            align: "center",
            entrance: "scaleSnapLock"
          },
          {
            kind: "text",
            name: "Headline",
            text: "{{headline}}",
            textRole: "hero",
            fontSizeMu: 8.8,
            fontWeight: 800,
            widthPct: 84,
            align: "center",
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "anime-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured crosshair surface (solid) carrying badge, title and body.",
        radiusPx: 2,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "crosshair",
            widthPct: 68,
            fillMode: "solid",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "center",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "center",
            entrance: "elasticPop"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "center",
            entrance: "elasticPop"
          }
        ]
      },
      {
        id: "anime-callout-pill",
        name: "Speed-Line Burst Tag",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 2,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Speed-Line Burst Tag",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "center",
            boxStyle: {
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "dropBounce"
          }
        ]
      },
      {
        id: "anime-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 2,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "center",
            entrance: "popSpring"
          }
        ]
      },
      {
        id: "anime-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 2,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "center",
            boxStyle: {
              radiusPx: 2,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "anime-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 2,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "center",
            boxStyle: {
              radiusPx: 2,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "wordStagger"
          }
        ]
      },
      {
        id: "anime-signature-surface",
        name: "Signature CountdownTimer Surface",
        category: "surface",
        description: "Skill-defining widget: CountdownTimer, unique to this builtin.",
        radiusPx: 2,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature CountdownTimer",
            widgetKind: "CountdownTimer",
            widgetCornerRadius: 2,
            widthPct: 78,
            entrance: "scrambleDecode"
          }
        ]
      }
    ]
  ),

  // 8. Editorial Daylight Glass (2D+3D)
  makeBuiltinSkill(
    {
      id: 'editorial-daylight-glass',
      skillVersion: '2.0',
      name: 'Editorial Daylight Glass',
      tagline: 'Sunlit architectural studio cyclorama with fluted glass refraction and airy typography.',
      dimensionProfile: '2d+3d',
      category: 'cinema-3d',
      autoinvoke: true,
      keywords: ['daylight', 'glass', '3d', 'frosted', 'apple', 'clean', 'spatial', 'hybrid'],
      fontPairing: {
        display: 'SF Pro Display / Inter',
        body: 'Inter',
        mono: 'SF Mono / JetBrains Mono',
      },
      motionSignature: {
        entrance: 'focusPull',
        easing: 'springGentle',
        transitionOut: 'focusRackDissolve',
        staggerSec: 0.08,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.22, 1, 0.36, 1)',
        staggerCadenceMs: 80,
        overshootRatio: 0.03,
        velocityPeak: 1.45,
        spatialAxes: ['y', 'z', 'scale'],
      },
      tasteDials: { motionIntensity: 58, visualDensity: 50, spatialVariance: 64 },
      palette: {
        surface: '#F3F6FA',
        card: '#FFFFFF',
        ink: '#0F172A',
        mutedInk: '#64748B',
        accent: '#0284C7',
        secondary: '#6366F1',
        border: '#DCE4EE',
      },
      variableModes: {
        activeMode: 'light',
        light: {
          surface: '#F3F6FA',
          card: '#FFFFFF',
          ink: '#0F172A',
          mutedInk: '#64748B',
          border: '#DCE4EE',
          accent: '#0284C7',
        },
        dark: {
          surface: '#0E141F',
          card: '#161F30',
          ink: '#F1F5F9',
          mutedInk: '#94A3B8',
          border: '#28364F',
          accent: '#38BDF8',
        },
      },
      backgroundPreset: 'flutedGlassRefraction',
      stageMood: 'studioCycloramaWhite',
      antiSlopBans: [
        'No dark cyberpunk neon on daylight glass compositions',
        'No over-saturated plastic primitives — stick to fresnelGlass / frostedGlass',
        'Keep 3D spin slow and architectural (< 0.25 rad/s)',
      ],
      docPatch: {
        renderMode: 'hybridCinema',
        background: {
          family: 'shader',
          preset: 'flutedGlassRefraction',
          stageMood: 'studioCycloramaWhite',
          lightingRig: 'softboxCyclorama',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'precisionGrotesk',
          entranceMode: 'focusPull',
        },
        brandKit: {
          id: 'custom',
          name: 'Editorial Daylight Glass',
          accent: '#0284C7',
          secondary: '#6366F1',
          inkDark: '#0F172A',
          inkLight: '#F1F5F9',
          paperWarm: '#F3F6FA',
          stageDark: '#0E141F',
        },
        audio: { soundPack: 'cleanGlass' },
      },
      beatDefaults: {
        childEntrance: 'focusPull',
        transitionOut: 'focusRackDissolve',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.08,
        camera: { preset: 'gentleDrift', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['focusRackDissolve', 'blurCrossfade', 'softScaleThrough'],
        forbiddenEntrances: ['dropBounce', 'elasticBounce', 'scrambleDecode'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 24,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 44,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "daylight-glass-hero-3d",
        name: "Hero 3D Centerpiece",
        category: "3d",
        description: "Procedural roundedCube centerpiece in fresnelGlass.",
        radiusPx: 18,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Hero 3D",
            assembly3d: "Primitive3D",
            primitiveShape: "roundedCube",
            material3d: "fresnelGlass",
            widthPct: 38,
            rot3dX: 10,
            rot3dY: -18,
            spinSpeed: 0.14,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "daylight-glass-shader-stage",
        name: "Shader Stage Backdrop",
        category: "3d",
        description: "Procedural flutedGlass shader surface.",
        radiusPx: 18,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Shader Stage",
            assembly3d: "ShaderStage3D",
            shaderPreset: "flutedGlass",
            shaderIntensity: 0.9,
            shaderSpeed: 0.85,
            widthPct: 54,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "daylight-glass-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (glass) carrying badge, title and body.",
        radiusPx: 18,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "glass",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "daylight-glass-callout-pill",
        name: "Frosted Spec Chip",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 18,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Frosted Spec Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 18,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "daylight-glass-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 18,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "daylight-glass-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 16,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 16,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "daylight-glass-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 18,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 18,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "daylight-glass-signature-surface",
        name: "Signature ProcessSteps Surface",
        category: "surface",
        description: "Skill-defining widget: ProcessSteps, unique to this builtin.",
        radiusPx: 18,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature ProcessSteps",
            widgetKind: "ProcessFlow",
            widgetCornerRadius: 18,
            widthPct: 78,
            entrance: "editorialMaskSlide"
          }
        ]
      }
    ]
  ),

  // 9. Obsidian Macro Hardware (2D+3D)
  makeBuiltinSkill(
    {
      id: 'obsidian-macro-hardware',
      skillVersion: '2.0',
      name: 'Obsidian Macro Hardware',
      tagline: 'Anodized dark titanium, macro key-light rims, precision industrial telemetry.',
      dimensionProfile: '2d+3d',
      category: 'cinema-3d',
      autoinvoke: true,
      keywords: ['hardware', 'obsidian', 'metal', 'macro', '3d', 'industrial', 'product'],
      fontPairing: {
        display: 'Space Grotesk',
        body: 'Inter',
        mono: 'JetBrains Mono',
      },
      motionSignature: {
        entrance: 'scaleSnapLock',
        easing: 'easeOut',
        transitionOut: 'zPortalFlyThrough',
        staggerSec: 0.07,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.19, 1, 0.22, 1)',
        staggerCadenceMs: 70,
        overshootRatio: 0.02,
        velocityPeak: 1.7,
        spatialAxes: ['z', 'rotY'],
      },
      tasteDials: { motionIntensity: 70, visualDensity: 56, spatialVariance: 72 },
      palette: {
        surface: '#0A0B0F',
        card: '#14161D',
        ink: '#F4F5F7',
        mutedInk: '#8C92A4',
        accent: '#F59E0B',
        secondary: '#94A3B8',
        border: '#272B36',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#ECEEF2',
          card: '#FFFFFF',
          ink: '#111318',
          mutedInk: '#525866',
          border: '#D0D5DD',
          accent: '#D97706',
        },
        dark: {
          surface: '#0A0B0F',
          card: '#14161D',
          ink: '#F4F5F7',
          mutedInk: '#8C92A4',
          border: '#272B36',
          accent: '#F59E0B',
        },
      },
      backgroundPreset: 'obsidianAnodized',
      stageMood: 'obsidianInk',
      antiSlopBans: [
        'No pastel clay materials — use brushedMetal and precision chrome',
        'No bouncy cartoon springs on machined hardware',
        'Preserve dramatic rim-light contrast against obsidian stage',
      ],
      docPatch: {
        renderMode: 'hybridCinema',
        background: {
          family: 'materialStock',
          preset: 'obsidianAnodized',
          stageMood: 'obsidianInk',
          lightingRig: 'macroKeyLight',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'precisionGrotesk',
          entranceMode: 'scaleSnapLock',
        },
        brandKit: {
          id: 'custom',
          name: 'Obsidian Macro Hardware',
          accent: '#F59E0B',
          secondary: '#94A3B8',
          inkDark: '#111318',
          inkLight: '#F4F5F7',
          paperWarm: '#ECEEF2',
          stageDark: '#0A0B0F',
        },
        audio: { soundPack: 'cleanGlass' },
      },
      beatDefaults: {
        childEntrance: 'scaleSnapLock',
        transitionOut: 'zPortalFlyThrough',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.07,
        camera: { preset: 'heroTiltReveal', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['zPortalFlyThrough', 'focusRackDissolve', 'softScaleThrough'],
        forbiddenEntrances: ['dropBounce', 'elasticPop', 'elasticBounce'],
        loopMotion: 'subtle',
        particleBurst: 'forbidden',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 14,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 42,
        maxBodyChars: 100,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'rule',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "obsidian-hw-hero-3d",
        name: "Hero 3D Centerpiece",
        category: "3d",
        description: "Procedural phone centerpiece in brushedMetal.",
        radiusPx: 10,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Hero 3D",
            assembly3d: "Primitive3D",
            primitiveShape: "phone",
            material3d: "brushedMetal",
            widthPct: 38,
            rot3dX: 10,
            rot3dY: -18,
            spinSpeed: 0.14,
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "obsidian-hw-shader-stage",
        name: "Shader Stage Backdrop",
        category: "3d",
        description: "Procedural liquidChrome shader surface.",
        radiusPx: 10,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Shader Stage",
            assembly3d: "ShaderStage3D",
            shaderPreset: "liquidChrome",
            shaderIntensity: 0.9,
            shaderSpeed: 0.85,
            widthPct: 54,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "obsidian-hw-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured frameBox surface (glass) carrying badge, title and body.",
        radiusPx: 10,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "frameBox",
            widthPct: 68,
            fillMode: "glass",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "left",
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "obsidian-hw-callout-pill",
        name: "Machined Edge Tag",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Machined Edge Tag",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "left",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "obsidian-hw-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 10,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "left",
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "obsidian-hw-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 10,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "left",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "editorialMaskSlide"
          }
        ]
      },
      {
        id: "obsidian-hw-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 10,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "left",
            boxStyle: {
              radiusPx: 10,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "obsidian-hw-signature-surface",
        name: "Signature DualRailEasing Surface",
        category: "surface",
        description: "Skill-defining widget: DualRailEasing, unique to this builtin.",
        radiusPx: 10,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature DualRailEasing",
            widgetKind: "DualRailEasing",
            widgetCornerRadius: 10,
            widthPct: 78,
            entrance: "wordStagger"
          }
        ]
      }
    ]
  ),

  // 10. Organic Bioluminescence Sheet3D (2D+3D)
  makeBuiltinSkill(
    {
      id: 'organic-bioluminescence-sheet3d',
      skillVersion: '2.0',
      name: 'Organic Bioluminescence Sheet3D',
      tagline: 'Deep emerald nocturne, luminous aurora ribbons, fluid botanical 3D forms.',
      dimensionProfile: '2d+3d',
      category: 'cinema-3d',
      autoinvoke: false,
      keywords: ['organic', 'bioluminescence', 'nature', 'aurora', '3d', 'sheet3d', 'fluid'],
      fontPairing: {
        display: 'Cormorant Garamond / Fraunces',
        body: 'Plus Jakarta Sans',
        mono: 'IBM Plex Mono',
      },
      motionSignature: {
        entrance: 'wordBlurRise',
        easing: 'springGentle',
        transitionOut: 'blurCrossfade',
        staggerSec: 0.1,
      },
      motionDna: {
        easingFamily: 'cubic-bezier(0.37, 0, 0.2, 1)',
        staggerCadenceMs: 100,
        overshootRatio: 0.05,
        velocityPeak: 1.25,
        spatialAxes: ['y', 'z', 'wave'],
      },
      tasteDials: { motionIntensity: 54, visualDensity: 48, spatialVariance: 68 },
      palette: {
        surface: '#061514',
        card: '#0D2422',
        ink: '#ECFDF5',
        mutedInk: '#86B8AE',
        accent: '#2DD4BF',
        secondary: '#A3E635',
        border: '#1B3F3B',
      },
      variableModes: {
        activeMode: 'dark',
        light: {
          surface: '#F0FDF9',
          card: '#FFFFFF',
          ink: '#06201D',
          mutedInk: '#3D6B64',
          border: '#B8E6DB',
          accent: '#0D9488',
        },
        dark: {
          surface: '#061514',
          card: '#0D2422',
          ink: '#ECFDF5',
          mutedInk: '#86B8AE',
          border: '#1B3F3B',
          accent: '#2DD4BF',
        },
      },
      backgroundPreset: 'auroraCurtains',
      stageMood: 'emeraldNocturne',
      antiSlopBans: [
        'No harsh 90-degree brutalist boxes or jagged mechanical wipes',
        'No robotic linear easing — keep motion buoyant and fluid',
        'Balance glowing accents with deep breathing negative space',
      ],
      docPatch: {
        renderMode: 'hybridCinema',
        background: {
          family: 'shader',
          preset: 'auroraCurtains',
          stageMood: 'emeraldNocturne',
          lightingRig: 'softboxCyclorama',
          textZoneClearMask: true,
        },
        typography: {
          archetype: 'editorialAuthority',
          entranceMode: 'wordBlurRise',
        },
        brandKit: {
          id: 'custom',
          name: 'Organic Bioluminescence Sheet3D',
          accent: '#2DD4BF',
          secondary: '#A3E635',
          inkDark: '#06201D',
          inkLight: '#ECFDF5',
          paperWarm: '#F0FDF9',
          stageDark: '#061514',
        },
        audio: { soundPack: 'warmTactile' },
      },
      beatDefaults: {
        childEntrance: 'wordBlurRise',
        transitionOut: 'blurCrossfade',
        staggerMode: 'staggerCascade',
        staggerStepSec: 0.1,
        camera: { preset: 'gentleDrift', move: 'static', moveAmount: 0 },
      },
      rules: {
        allowedTransitions: ['blurCrossfade', 'focusRackDissolve', 'softScaleThrough'],
        forbiddenEntrances: ['scrambleDecode', 'dropBounce'],
        loopMotion: 'subtle',
        particleBurst: 'allowed',
        shadow: 'soft',
        glassmorphic: 'allowed',
        maxRadiusPx: 24,
        maxLayersPerBeat: 7,
        fontSizeMuScale: [2.8, 4.2, 6.6, 10.5],
        minContrast: { smallText: 4.5, largeText: 3 },
        bannedCopyPhrases: [...STANDARD_BANNED_COPY_PHRASES],
      },
      copyRules: {
        maxHeadlineChars: 44,
        maxBodyChars: 110,
        bannedPhrases: [...STANDARD_BANNED_COPY_PHRASES],
        requireBriefNumbersOnly: true,
      },
      variationKnobs: {
        gridAnchor: 'left',
        accentCarrier: 'tag',
        ruleWeightPx: 1,
        heroScale: 'standard',
      },
    },
    [
      {
        id: "biolum-hero-3d",
        name: "Hero 3D Centerpiece",
        category: "3d",
        description: "Procedural sphere centerpiece in foliageSSS.",
        radiusPx: 20,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Hero 3D",
            assembly3d: "Primitive3D",
            primitiveShape: "sphere",
            material3d: "foliageSSS",
            widthPct: 38,
            rot3dX: 10,
            rot3dY: -18,
            spinSpeed: 0.14,
            entrance: "wordBlurRise"
          }
        ]
      },
      {
        id: "biolum-shader-stage",
        name: "Shader Stage Backdrop",
        category: "3d",
        description: "Procedural volumetricAurora shader surface.",
        radiusPx: 20,
        slots: [

        ],
        layers: [
          {
            kind: "model3d",
            name: "Shader Stage",
            assembly3d: "ShaderStage3D",
            shaderPreset: "volumetricAurora",
            shaderIntensity: 0.9,
            shaderSpeed: 0.85,
            widthPct: 54,
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "biolum-feature-card",
        name: "Feature Surface Card",
        category: "card",
        description: "Structured circleOrb surface (glass) carrying badge, title and body.",
        radiusPx: 20,
        slots: [
          "title",
          "body",
          "badge"
        ],
        layers: [
          {
            kind: "shape",
            name: "Card Frame",
            shapeKind: "circleOrb",
            widthPct: 68,
            fillMode: "glass",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Badge",
            text: "{{badge}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 600,
            widthPct: 38,
            align: "center",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Title",
            text: "{{title}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 60,
            align: "center",
            entrance: "focusPull"
          },
          {
            kind: "text",
            name: "Card Body",
            text: "{{body}}",
            textRole: "caption",
            fontSizeMu: 2.8,
            fontWeight: 500,
            widthPct: 60,
            align: "center",
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "biolum-callout-pill",
        name: "Glow Spore Chip",
        category: "callout",
        description: "Accent-filled annotation pill unique to this skill voice.",
        radiusPx: 20,
        slots: [
          "label"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Glow Spore Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 44,
            align: "center",
            boxStyle: {
              radiusPx: 20,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "focusPull"
          }
        ]
      },
      {
        id: "biolum-metric-stat",
        name: "Signature Metric Block",
        category: "hud",
        description: "Hero counting metric with caption in this skill's numeral voice.",
        radiusPx: 20,
        slots: [
          "value",
          "label"
        ],
        layers: [
          {
            kind: "metric",
            name: "Signature Metric",
            metricValue: "{{value}}",
            metricLabel: "{{label}}",
            fontSizeMu: 10.5,
            widthPct: 62,
            align: "center",
            entrance: "scaleSnapLock"
          }
        ]
      },
      {
        id: "biolum-status-chip",
        name: "Status Chip",
        category: "control",
        description: "Hug-content status chip with the skill's corner language.",
        radiusPx: 16,
        slots: [
          "label"
        ],
        layers: [
          {
            kind: "text",
            name: "Status Chip",
            text: "{{label}}",
            textRole: "monoLabel",
            fontSizeMu: 2.8,
            fontWeight: 700,
            widthPct: 34,
            align: "center",
            boxStyle: {
              radiusPx: 16,
              paddingXMu: 1.4,
              paddingYMu: 0.7,
              hugContent: true
            },
            entrance: "slideUp"
          }
        ]
      },
      {
        id: "biolum-action-button",
        name: "Primary Action",
        category: "control",
        description: "Primary CTA surface in accent fill with readable ink.",
        radiusPx: 20,
        slots: [
          "cta"
        ],
        accentFill: true,
        layers: [
          {
            kind: "text",
            name: "Primary Action CTA",
            text: "{{cta}}",
            textRole: "title",
            fontSizeMu: 4.2,
            fontWeight: 700,
            widthPct: 42,
            align: "center",
            boxStyle: {
              radiusPx: 20,
              paddingXMu: 1.6,
              paddingYMu: 0.8,
              hugContent: true
            },
            entrance: "highlightSweep"
          }
        ]
      },
      {
        id: "biolum-signature-surface",
        name: "Signature OdometerStat Surface",
        category: "surface",
        description: "Skill-defining widget: OdometerStat, unique to this builtin.",
        radiusPx: 20,
        slots: [
          "heading",
          "items"
        ],
        layers: [
          {
            kind: "widget",
            name: "Signature OdometerStat",
            widgetKind: "OdometerStat",
            widgetCornerRadius: 20,
            widthPct: 78,
            entrance: "popSpring"
          }
        ]
      }
    ]
  ),
];

// In-memory fallback when localStorage is unavailable
let memoryLibraryCache: TasteSkillSpec[] = [];

function readLibraryStorage(): TasteSkillSpec[] {
  if (typeof window === 'undefined') return [...memoryLibraryCache];
  try {
    const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TasteSkillSpec[]) : [];
  } catch {
    return [...memoryLibraryCache];
  }
}

function writeLibraryStorage(skills: TasteSkillSpec[]): void {
  memoryLibraryCache = skills;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(skills));
  } catch {
    // Ignore quota errors in restricted environments
  }
}

export function getBuiltinSkillById(id: string): TasteSkillSpec | undefined {
  return BUILTIN_TASTE_SKILLS.find((s) => s.id === id);
}

export function listLibrarySkills(): TasteSkillSpec[] {
  return readLibraryStorage();
}

export function isSkillInLibrary(skillId: string): boolean {
  return readLibraryStorage().some((s) => s.id === skillId);
}

export function getSkillById(skillId: string): TasteSkillSpec | undefined {
  const library = readLibraryStorage();
  const fromLib = library.find((s) => s.id === skillId);
  if (fromLib) return fromLib;
  const builtin = getBuiltinSkillById(skillId);
  if (builtin) return builtin;
  return library.find((s) => s.skillId === skillId) ?? BUILTIN_TASTE_SKILLS.find((s) => s.skillId === skillId);
}

// Published Marketplace catalog. Legacy built-ins remain available to existing projects and internal tools,
// but are not advertised in the Marketplace until explicitly published here again.
export const MARKETPLACE_TASTE_SKILLS: readonly TasteSkillSpec[] = [];

export function listMarketplaceSkills(): TasteSkillSpec[] {
  const library = new Map(readLibraryStorage().map((skill) => [skill.id, skill]));
  return MARKETPLACE_TASTE_SKILLS.map((skill) => library.get(skill.id) ?? skill);
}

export function getLibrarySkillById(id: string): TasteSkillSpec | undefined {
  return readLibraryStorage().find((skill) => skill.id === id);
}

export function listAllSkills(): TasteSkillSpec[] {
  const lib = readLibraryStorage();
  const libMap = new Map(lib.map((s) => [s.id, s]));
  const merged: TasteSkillSpec[] = BUILTIN_TASTE_SKILLS.map((b) => {
    const override = libMap.get(b.id);
    if (override) {
      libMap.delete(b.id);
      return { ...override, starred: true };
    }
    return b;
  });
  for (const extra of libMap.values()) {
    merged.unshift({ ...extra, starred: true });
  }
  return merged;
}

/** Match explicit owner-named Skills, never fuzzy aliases or a different active Skill. */
export function resolveNamedSkillRequest(text: string, skills = listAllSkills()): { name?: string; skill?: TasteSkillSpec } {
  const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const plain = normalized(text);
  const matches = (value: string) => { const name = normalized(value); return name && ` ${plain} `.includes(` ${name} `); };
  const registered = skills.filter((skill) => matches(skill.id) || (skill.skillId ? matches(skill.skillId) : false) || matches(skill.name));
  const markers = [...text.matchAll(/\b(?:using|with|apply|switch to|select|choose|in)\s+(?:(?:the|my|our|your|this|that|active|current)\s+)?(?:(?:taste\s+)?skill\s*[:=]?\s*)?(?:["“']([^"”']+)["”']|([^.!?;\n]+))|\b(?:taste\s+)?skill\s*[:=]\s*(?:["“']([^"”']+)["”']|([^.!?;\n]+))/gi)];
  for (const marker of markers) {
    if (registered.length === 1) return { name: registered[0].name, skill: registered[0] };
    if (registered.length > 1) { registered.sort((a, b) => b.name.length - a.name.length); return { name: registered[0].name, skill: registered[0] }; }
    const raw = (marker[1] ?? marker[2] ?? marker[3] ?? marker[4] ?? '').trim();
    const name = raw.split(/\s+(?:for|to|about|on|and|with|while|please)\s+/i)[0].replace(/\s+(?:taste\s+skill|skill)$/i, '').trim();
    if (!name || /^(?:the|my|our|your|this|that|active|current|a|an|same|selected|default|existing|closest|matching|appropriate|suitable|similar|recommended|compatible|available|registered|any|another|different|generic|preferred)\s*(?:taste\s+)?skill$/i.test(raw) || /^(?:the|my|our|your|this|that|a|an|same|selected|default|existing|closest|matching|appropriate|suitable|similar|recommended|compatible|available|registered|any|another|different|generic|preferred)$/i.test(name)) continue;
    if (normalized(name) === 'skill' || normalized(name) === 'taste skill') continue;
    if (name.length > 100 || /^(?:a|an|the)\s+(?:film|video|project|beat|shot|scene|canvas|stage)\b/i.test(name) || /^(?:a|an|the)\s+(?:dark|light|bright|warm|cool|new|different|simple|clean)\s/i.test(name) || /^(?:align|match|choose|find|pick|use)\s/i.test(name)) continue;
    const explicitSkill = /\b(?:using|with|apply|switch to|select|choose|in)\s+(?:(?:the|my|our|your|this|that|active|current)\s+)?(?:taste\s+)?skill\b/i.test(marker[0]) || /\bskill\s*[:=]/i.test(marker[0]);
    const namedStyle = /[a-z0-9]-[a-z0-9]/i.test(name) || (name.match(/\b[A-Z][a-z][A-Za-z0-9]*/g)?.length ?? 0) >= 2 || Boolean(marker[1] || marker[3]);
    if (explicitSkill || namedStyle) return { name };
  }
  return {};
}

export function availableSkillId(id: string): string {
  const occupied = new Set([...BUILTIN_TASTE_SKILLS, ...readLibraryStorage()].map((s) => s.id));
  if (!occupied.has(id)) return id;
  let suffix = 2;
  while (occupied.has(`${id}-${suffix}`)) suffix++;
  return `${id}-${suffix}`;
}

function copySkillMarkdownIdentity(markdown: string, oldId: string, id: string, skillId?: string): string {
  if (!markdown) return markdown;
  const match = markdown.match(/^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?=\r?\n|$))/);
  if (!match) return `---\nid: ${JSON.stringify(id)}${skillId ? `\nskillId: ${JSON.stringify(skillId)}` : ''}\n---\n${markdown}`;
  const lines = match[2].split(/\r?\n/);
  const replace = (key: string, value: string): boolean => {
    const i = lines.findIndex((line) => new RegExp(`^${key}\\s*:`).test(line));
    if (i < 0) return false;
    lines[i] = `${key}: ${JSON.stringify(value)}`;
    return true;
  };
  if (!replace('id', id) && oldId !== id) lines.unshift(`id: ${JSON.stringify(id)}`);
  if (skillId && !replace('skillId', skillId) && skillId !== id) lines.push(`skillId: ${JSON.stringify(skillId)}`);
  return `${match[1]}${lines.join('\n')}${match[3]}${markdown.slice(match[0].length)}`;
}

export function skillRevisionKey(skill?: TasteSkillSpec): string | undefined { return skill ? JSON.stringify(skill) : undefined; }

export function saveSkillToLibrary(skill: TasteSkillSpec, options?: { collision?: 'copy' | 'update'; expectedRevision?: string }): TasteSkillSpec {
  const lib = readLibraryStorage();
  if (options && 'expectedRevision' in options && skillRevisionKey(getSkillById(skill.id)) !== options.expectedRevision) throw new Error('The target Skill changed after the collision prompt. Re-import and choose again.');
  const collision = Boolean(getBuiltinSkillById(skill.id) || lib.some((s) => s.id === skill.id));
  const copy = collision && options?.collision !== 'update' && (options?.collision === 'copy' || Boolean(skill.diagnostics) || skill.source === 'imported-md' || skill.source === 'imported-openui' || skill.source === 'extracted');
  const id = copy ? availableSkillId(skill.id) : skill.id;
  const collisionMessage = id !== skill.id ? `ID collision: "${skill.id}" already exists; saved as "${id}".` : '';
  const skillId = copy && (!skill.skillId || skill.skillId === skill.id) ? id : skill.skillId;
  const diagnostics = skill.diagnostics && collisionMessage ? {
    ...skill.diagnostics,
    warnings: [...skill.diagnostics.warnings, collisionMessage],
    collisions: [...skill.diagnostics.collisions, collisionMessage],
    issues: [...skill.diagnostics.issues, { severity: 'warning' as const, code: 'id-collision', message: collisionMessage, path: 'id' }],
  } : skill.diagnostics;
  const next: TasteSkillSpec = {
    ...skill,
    id,
    ...(skillId ? { skillId } : {}),
    starred: true,
    updatedAt: Date.now(),
    skillMarkdown: copy ? copySkillMarkdownIdentity(skill.skillMarkdown, skill.id, id, skillId) || renderSkillMarkdown({ ...skill, id, skillId }) : skill.skillMarkdown || renderSkillMarkdown(skill),
    ...(diagnostics ? { diagnostics } : {}),
  };
  const idx = lib.findIndex((s) => s.id === next.id);
  if (idx >= 0) lib[idx] = next;
  else lib.unshift(next);
  writeLibraryStorage(lib);
  return next;
}

export function removeSkillFromLibrary(skillId: string): void {
  const lib = readLibraryStorage().filter((s) => s.id !== skillId);
  writeLibraryStorage(lib);
}

export function toggleStarSkill(skillId: string): {
  inLibrary: boolean;
  skill: TasteSkillSpec | null;
} {
  if (isSkillInLibrary(skillId)) {
    removeSkillFromLibrary(skillId);
    return { inLibrary: false, skill: getBuiltinSkillById(skillId) ?? null };
  }
  const builtin = getBuiltinSkillById(skillId);
  if (!builtin) return { inLibrary: false, skill: null };
  const saved = saveSkillToLibrary(builtin);
  return { inLibrary: true, skill: saved };
}

export function resetLibrarySkillToDefault(skillId: string): TasteSkillSpec | null {
  const builtin = getBuiltinSkillById(skillId);
  if (!builtin) return null;
  const fresh: TasteSkillSpec = {
    ...builtin,
    components: builtin.components.map((c) => ({ ...c, layers: [...c.layers] })),
    starred: true,
    updatedAt: Date.now(),
  };
  fresh.skillMarkdown = renderSkillMarkdown(fresh);
  return saveSkillToLibrary(fresh);
}

export function appendComponentToLibrarySkill(
  skillId: string,
  recipe: SkillComponentRecipe
): TasteSkillSpec | null {
  const existing = getSkillById(skillId);
  if (!existing) return null;

  let dedupedId = recipe.id;
  let suffix = 2;
  while (existing.components.some((c) => c.id === dedupedId)) dedupedId = `${recipe.id}-${suffix++}`;

  const nextRecipe: SkillComponentRecipe = {
    ...recipe,
    id: dedupedId,
  };

  const nextSource: TasteSkillSpec['source'] =
    existing.source === 'builtin' ? 'customized' : existing.source;

  const updatedBase: Omit<TasteSkillSpec, 'skillMarkdown'> = {
    ...existing,
    source: nextSource,
    starred: true,
    updatedAt: Date.now(),
    components: [...existing.components, nextRecipe],
  };

  const original = existing.skillMarkdown?.trim() ? existing.skillMarkdown : '';
  let markdown = original || renderSkillMarkdown(updatedBase);
  if (original) {
    const lines = markdown.split(/\r?\n/);
    const line = `- \`${nextRecipe.id}\` (${nextRecipe.category}): **${nextRecipe.name}** — ${nextRecipe.description}${nextRecipe.slots !== undefined ? ` [slots: ${nextRecipe.slots.join(', ')}]` : ''}`;
    const heading = lines.findIndex((entry) => /^##\s+Component Cheat-Sheet\b/i.test(entry.trim()));
    if (heading >= 0) {
      let end = heading + 1;
      while (end < lines.length && !/^#{1,2}\s+/.test(lines[end].trim())) end++;
      while (end > heading + 1 && !lines[end - 1].trim()) end--;
      lines.splice(end, 0, line);
      markdown = lines.join('\n');
    } else markdown += `\n\n## Component Cheat-Sheet\n${line}`;
    const recipes = hasSkillImplementationFence(markdown, 'skill-components') ? [nextRecipe] : updatedBase.components;
    markdown += `${markdown.endsWith('\n') ? '\n' : '\n\n'}## Authored Skill v2 Recipes\n\`\`\`json skill-components\n${JSON.stringify(recipes, null, 2)}\n\`\`\``;
  }
  const updated: TasteSkillSpec = { ...updatedBase, skillMarkdown: markdown };

  return saveSkillToLibrary(updated, { collision: 'update' });
}

export function buildSkillPromptPack(
  skill: TasteSkillSpec,
  dimensionScope?: DimensionProfile
): string {
  const scope = dimensionScope ?? skill.dimensionProfile;
  const guidePath = scope === '2d' ? '/llms-full-2d.txt' : '/llms-full.txt';
  const scopeDirective =
    scope === '2d'
      ? 'SCOPE LOCK: 2D ONLY (Lightweight). Do NOT emit model3d, Three.js primitives, or 3D camera splines.'
      : scope === '3d' ? 'SCOPE: 3D-LED. Most beats expect subject-matched 3D heroes; never clone abstract Skill sample geometry onto unrelated subjects.' : 'SCOPE: SUBJECT-LED 2D + 3D HYBRID. 3D is unlocked, never mandatory; pure 2D vectors, typography, 2.5D cards, widgets and metrics are valid (0% 3D). Only use 3D when a concrete topic-relevant object directly serves the narration; inherit material/lighting DNA, not sample geometry.';

  return [
    `# M2M Studio Scoped AI Pack — ${skill.name}`,
    `Engine Reference: https://m2m-studios.vercel.app${guidePath}`,
    scopeDirective,
    '',
    renderSkillMarkdown(skill, { lean: true }),
  ].join('\n');
}

/** The accordion and copy action share the exact same lean payload; the full count is the displayed Markdown. */
export function skillMarkdownTokenCounts(skill: TasteSkillSpec): { lean: number; full: number; hasImplementation: boolean } {
  const markdown = skill.skillMarkdown?.trim() ? skill.skillMarkdown : fullSkillMarkdown(skill);
  const hasImplementation = hasSkillImplementationFence(markdown, 'skill-components') || hasSkillImplementationFence(markdown, 'skill-doc-patch');
  return {
    lean: Math.round(buildSkillPromptPack(skill).length / 4),
    full: Math.round((hasImplementation ? fullSkillMarkdown(skill) : markdown).length / 4),
    hasImplementation,
  };
}

export function formatSkillTokenCount(tokens: number): string {
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens);
}

const GRID_ANCHOR_OPTIONS: ReadonlyArray<'left' | 'right'> = ['left', 'right'];
const ACCENT_CARRIER_OPTIONS: ReadonlyArray<'numeral' | 'rule' | 'tag'> = ['numeral', 'rule', 'tag'];
const RULE_WEIGHT_OPTIONS: ReadonlyArray<number> = [1, 2, 3];
const HERO_SCALE_OPTIONS: ReadonlyArray<'standard' | 'oversized'> = ['standard', 'oversized'];

export function applySkillVariationSeed(
  skill: TasteSkillSpec,
  seed: number
): TasteSkillSpec {
  const normalized = Math.abs(Math.trunc(Number.isFinite(seed) ? seed : 0));
  const h1 = Math.imul(normalized ^ 0x9e3779b9, 2654435761) >>> 0;
  const h2 = Math.imul((normalized + 17) ^ 0x85ebca6b, 2246822519) >>> 0;
  const h3 = Math.imul((normalized + 31) ^ 0xc2b2ae35, 3266489917) >>> 0;
  const h4 = Math.imul((normalized + 53) ^ 0x27d4eb2f, 668265263) >>> 0;

  return {
    ...skill,
    variationKnobs: {
      gridAnchor: GRID_ANCHOR_OPTIONS[h1 % GRID_ANCHOR_OPTIONS.length],
      accentCarrier: ACCENT_CARRIER_OPTIONS[h2 % ACCENT_CARRIER_OPTIONS.length],
      ruleWeightPx: RULE_WEIGHT_OPTIONS[h3 % RULE_WEIGHT_OPTIONS.length],
      heroScale: HERO_SCALE_OPTIONS[h4 % HERO_SCALE_OPTIONS.length],
    },
  };
}

function buildSkillGlobalLayers(
  existing: MotionDoc['globalLayers'],
  chrome: TasteSkillSpec['chrome'],
  namespace = 'skill-chrome',
  palette?: Partial<TasteSkillSpec['palette']>
): MotionDoc['globalLayers'] {
  const layers = getSkillChromeLayers(chrome);
  if (!layers.length) return existing ?? [];
  const next = [...new Map((existing ?? []).map((layer) => [layer.id, layer])).values()];
  for (let i = 0; i < layers.length; i++) {
    const raw = layers[i];
    const id = raw.id?.trim() || `${namespace}-${i + 1}`;
    const { placement = 'aboveBeat', beatRange, ...layerRest } = raw;
    const resolved = resolveSkillPaletteTokens(layerRest, palette);
    if (layerRest.kind === 'text' && typeof layerRest.customColor === 'string' && /\{\{\s*palette\./.test(layerRest.customColor)) resolved.customColor = layerRest.customColor;
    const parsedLayer = stageLayerSchema.parse({
      ...resolved,
      id,
      kind: layerRest.kind ?? 'text',
      name: layerRest.name ?? id,
      autoContrastOnBeatGround: layerRest.autoContrastOnBeatGround ?? true,
    });
    const entry: NonNullable<MotionDoc['globalLayers']>[number] = {
      ...parsedLayer,
      placement,
      ...(beatRange ? { beatRange } : {}),
    };
    const idx = next.findIndex((item) => item.id === id);
    const role = globalChromeRole({ ...parsedLayer, id });
    if (idx < 0 && role && next.some((item) => globalChromeRole(item) === role)) continue;
    if (idx >= 0) {
      next[idx] = entry;
    } else {
      next.push(entry);
    }
  }
  return next;
}

function mergeSkillObjects<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch as T;
  const result = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key) || value === undefined) continue;
    result[key] = value && typeof value === 'object' && !Array.isArray(value) ? mergeSkillObjects(result[key], value) : value;
  }
  return result as T;
}

export function skillGlassForbidden(rules?: TasteSkillSpec['rules']): boolean {
  return rules?.glassmorphic === false || rules?.glassmorphic === 'forbidden';
}

export function skillPillRadiusExempt(layer: Pick<StageLayer, 'id' | 'name' | 'textRole' | 'boxStyle'>, rules?: TasteSkillSpec['rules']): boolean {
  if (layer.boxStyle?.radiusPx !== 999) return false;
  const explicit = [rules?.pillRadiusExempt, rules?.allowPillRadius, rules?.exemptPillRadius, rules?.pillRadius999Exempt].find((value) => typeof value === 'boolean');
  if (explicit !== undefined) return explicit as boolean;
  return true; // radius 999 is a pill sentinel unless the Skill explicitly opts out.
}

const SKILL_BEAT_DEFAULT_KEYS = new Set(['childEntrance', 'childExit', 'transitionOut', 'transitionDurationSec', 'transitionOverlapSec', 'transitionEasing', 'transitionBezier', 'staggerMode', 'staggerStepSec', 'camera', 'foregroundSplitZ', 'backgroundOverride']);
/** Apply only beat defaults; explicit new-beat input wins when `preserveExplicit` is true. */
export function applySkillBeatDefaults<T extends Partial<BeatNode> | Record<string, unknown>>(beat: T, skill?: TasteSkillSpec, preserveExplicit = false): T {
  if (!skill?.beatDefaults) return beat;
  const defaults = Object.fromEntries(Object.entries(skill.beatDefaults).filter(([key, value]) => SKILL_BEAT_DEFAULT_KEYS.has(key) && value !== undefined));
  return preserveExplicit ? mergeSkillObjects(defaults as T, beat) : mergeSkillObjects(beat, defaults);
}

export interface ApplyTasteSkillOptions {
  colorSource?: 'skill' | 'brand';
  customBrandKit?: Partial<BrandKit>;
  aspectRatio?: AspectRatio;
}

export function applyTasteSkillToDoc(
  doc: MotionDoc,
  skill: TasteSkillSpec,
  options?: ApplyTasteSkillOptions
): MotionDoc {
  const patch = skill.docPatch;
  const patchBg = (normalizeSolidGroundInput(patch?.background ?? {}) ?? {}) as Partial<MotionDoc['background']>;
  const patchTypo = (patch?.typography ?? {}) as Partial<MotionDoc['typography']>;
  const patchBrand = (patch?.brandKit ?? {}) as Partial<MotionDoc['brandKit']>;
  const patchAudio = (patch?.audio ?? {}) as Partial<MotionDoc['audio']>;
  const patchMotionBlur = patch?.motionBlur && typeof patch.motionBlur === 'object' ? patch.motionBlur as Partial<NonNullable<MotionDoc['motionBlur']>> : undefined;
  const ownerAudio = doc.audio.selectionSource === 'user';
  const effectivePatchAudio = { ...patchAudio };
  if (doc.audio.selectionSource === 'unset') {
    if (patchAudio.soundPack && effectivePatchAudio.sfxEnabled === undefined) effectivePatchAudio.sfxEnabled = patchAudio.soundPack !== 'silent';
    if (patchAudio.musicBed && effectivePatchAudio.musicEnabled === undefined) effectivePatchAudio.musicEnabled = patchAudio.musicBed !== 'none';
  }
  const patchFormat = (patch?.format ?? {}) as Partial<MotionDoc['format']>;
  const patchMotion = (patch?.motionSignature && typeof patch.motionSignature === 'object' ? patch.motionSignature : {}) as Partial<MotionDoc['motionSignature']>;
  const patchDimension = typeof patch?.dimensionProfile === 'string' && ['2d', '2d+3d', '3d'].includes(patch.dimensionProfile) ? patch.dimensionProfile as DimensionProfile : undefined;
  const patchSkillId = typeof patch?.tasteSkillId === 'string' && patch.tasteSkillId.trim() ? patch.tasteSkillId : undefined;
  const keepBrandColors = options?.colorSource === 'brand';
  const userBrand = options?.customBrandKit ?? (keepBrandColors ? doc.brandKit : undefined);

  const requestedPreset = (patchBg.preset as string | undefined) ?? skill.backgroundPreset;
  const requestedMood = (patchBg.stageMood as string | undefined) ?? skill.stageMood;

  const safePreset: BackgroundPreset = VALID_BACKGROUND_PRESETS.has(requestedPreset)
    ? (requestedPreset as BackgroundPreset)
    : doc.background.preset;
  const safeMood: StageMood = VALID_STAGE_MOODS.has(requestedMood)
    ? (requestedMood as StageMood)
    : doc.background.stageMood;

  const light = skill.variableModes?.light;
  const dark = skill.variableModes?.dark;

  const nextBeats = doc.beats.map((beat) => applySkillBeatDefaults(beat, skill));

  const skillDefinitions = skill.thingDefinitions ?? (Array.isArray(patch?.thingDefinitions) ? patch.thingDefinitions as MotionDoc['thingDefinitions'] : undefined);
  const resolvedThings = resolveSkillThingDefinitions(doc.thingDefinitions, skillDefinitions, skill.id);
  const thingDefinitions = resolvedThings.definitions;

  const effectiveAccent = keepBrandColors
    ? (userBrand?.accent ?? doc.brandKit.accent)
    : ((patchBrand.accent as string | undefined) ?? skill.palette.accent);
  const effectiveSecondary = keepBrandColors
    ? (userBrand?.secondary ?? doc.brandKit.secondary)
    : ((patchBrand.secondary as string | undefined) ?? skill.palette.secondary);
  const patchModes = patchBrand.variableModes as BrandKit['variableModes'] | undefined;
  const mergedModes = mergeSkillObjects(mergeSkillObjects(doc.brandKit.variableModes, skill.variableModes), patchModes);
  const variableModes = mergedModes ? {
    ...mergedModes,
    ...(mergedModes.light ? { light: { ...mergedModes.light, ...(keepBrandColors ? { accent: effectiveAccent, secondary: effectiveSecondary } : {}) } } : {}),
    ...(mergedModes.dark ? { dark: { ...mergedModes.dark, ...(keepBrandColors ? { accent: effectiveAccent, secondary: effectiveSecondary } : {}) } } : {}),
  } : undefined;
  const nextBackground = { ...mergeSkillObjects(doc.background, patchBg), preset: safePreset, stageMood: safeMood };
  const chromeMode = resolveSkillStageMode({ ...doc, background: nextBackground, brandKit: { ...doc.brandKit, variableModes } }, undefined, skill);
  const chromePalette = skillPaletteForMode(skill, chromeMode, variableModes?.[chromeMode]);

  return {
    ...doc,
    format: { ...doc.format, ...(patchFormat.fps && [24, 30, 60].includes(patchFormat.fps) ? { fps: patchFormat.fps } : {}), ...(options?.aspectRatio ? { aspectRatio: options.aspectRatio } : patchFormat.aspectRatio && ['9:16', '16:9', '1:1', '4:5', '5:4', '4:3'].includes(patchFormat.aspectRatio) ? { aspectRatio: patchFormat.aspectRatio } : {}) },
    tasteSkillId: patchSkillId ?? skill.id,
    thingDefinitions,
    dimensionProfile: patchDimension ?? skill.dimensionProfile,
    renderMode: (patch?.renderMode as RenderMode | undefined) ?? doc.renderMode,
    motionSignature: mergeSkillObjects(mergeSkillObjects(doc.motionSignature, skill.motionSignature), patchMotion),
    ...(patchMotionBlur ? { motionBlur: mergeSkillObjects(doc.motionBlur, patchMotionBlur) } : {}),
    brandKit: {
      ...mergeSkillObjects(doc.brandKit, keepBrandColors ? userBrand : patchBrand),
      origin: keepBrandColors ? 'user' : (patchBrand.origin ?? doc.brandKit.origin ?? 'template'),
      accent: effectiveAccent,
      secondary: effectiveSecondary,
      inkDark: keepBrandColors
        ? (userBrand?.inkDark ?? doc.brandKit.inkDark)
        : ((patchBrand.inkDark as string | undefined) ?? skill.palette.inkDark ?? light?.inkDark ?? light?.ink ?? skill.palette.ink),
      inkLight: keepBrandColors
        ? (userBrand?.inkLight ?? doc.brandKit.inkLight)
        : ((patchBrand.inkLight as string | undefined) ?? skill.palette.inkLight ?? dark?.inkLight ?? dark?.ink ?? '#F8FAFC'),
      paperWarm: keepBrandColors
        ? (userBrand?.paperWarm ?? doc.brandKit.paperWarm)
        : ((patchBrand.paperWarm as string | undefined) ?? light?.surface ?? skill.palette.surface),
      stageDark: keepBrandColors
        ? (userBrand?.stageDark ?? doc.brandKit.stageDark)
        : ((patchBrand.stageDark as string | undefined) ?? dark?.surface ?? '#0B0D14'),
      variableModes,
    },
    background: nextBackground,
    typography: {
      ...mergeSkillObjects(doc.typography, patchTypo),
      ...(patchTypo.archetype ? { archetype: patchTypo.archetype as TypographyArchetype } : {}),
      ...(patchTypo.entranceMode ? { entranceMode: patchTypo.entranceMode as MotionDoc['typography']['entranceMode'] } : {}),
      displayFont: patchTypo.displayFont ?? skill.fontPairing.display,
      bodyFont: patchTypo.bodyFont ?? skill.fontPairing.body,
    },
    audio: ownerAudio ? doc.audio : mergeSkillObjects(doc.audio, effectivePatchAudio),
    globalLayers: buildSkillGlobalLayers(buildSkillGlobalLayers(doc.globalLayers, remapSkillThingReferences(skill.chrome, resolvedThings.references), 'skill-chrome', chromePalette), remapSkillThingReferences(skill.globalLayers, resolvedThings.references), 'skill-global', chromePalette),
    beats: nextBeats,
  };
}

function snapToScale(value: number, scale: number[]): number {
  let nearest = scale[0];
  let bestDist = Math.abs(value - nearest);
  for (let i = 1; i < scale.length; i++) {
    const dist = Math.abs(value - scale[i]);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = scale[i];
    }
  }
  return nearest;
}

export function enforceSkillRulesOnDoc(
  doc: MotionDoc,
  skill: TasteSkillSpec
): { doc: MotionDoc; fixes: string[] } {
  const fixes: string[] = [];
  const rules = skill.rules;
  const patch = skill.docPatch;
  const bd = skill.beatDefaults;

  let nextRenderMode = doc.renderMode;
  if (patch?.renderMode && nextRenderMode !== patch.renderMode) {
    nextRenderMode = patch.renderMode as RenderMode;
    fixes.push(`Enforced renderMode="${nextRenderMode}" from skill docPatch.`);
  }

  let nextBg = doc.background;
  if (patch?.background) {
    const patchBg = normalizeSolidGroundInput(patch.background) as Partial<MotionDoc['background']>;
    const updatedBg = { ...nextBg };
    let bgChanged = false;
    if (patchBg.family && updatedBg.family !== patchBg.family) {
      updatedBg.family = patchBg.family as BackgroundFamily;
      bgChanged = true;
    }
    if (patchBg.preset && VALID_BACKGROUND_PRESETS.has(patchBg.preset) && updatedBg.preset !== patchBg.preset) {
      updatedBg.preset = patchBg.preset as BackgroundPreset;
      bgChanged = true;
    }
    if (patchBg.stageMood && VALID_STAGE_MOODS.has(patchBg.stageMood) && updatedBg.stageMood !== patchBg.stageMood) {
      updatedBg.stageMood = patchBg.stageMood as StageMood;
      bgChanged = true;
    }
    if (typeof patchBg.customBgColor === 'string' && updatedBg.customBgColor !== patchBg.customBgColor) {
      updatedBg.customBgColor = patchBg.customBgColor;
      bgChanged = true;
    }
    if (patchBg.lightingRig && updatedBg.lightingRig !== patchBg.lightingRig) {
      updatedBg.lightingRig = patchBg.lightingRig as LightingRig;
      bgChanged = true;
    }
    if (patchBg.postFx && typeof patchBg.postFx === 'object') { const merged = mergeSkillObjects(updatedBg.postFx, patchBg.postFx); if (JSON.stringify(merged) !== JSON.stringify(updatedBg.postFx)) { updatedBg.postFx = merged; bgChanged = true; } }
    if (typeof patchBg.textZoneClearMask === 'boolean' && updatedBg.textZoneClearMask !== patchBg.textZoneClearMask) {
      updatedBg.textZoneClearMask = patchBg.textZoneClearMask;
      bgChanged = true;
    }
    if (bgChanged) {
      nextBg = updatedBg;
      fixes.push(`Enforced background (${updatedBg.preset}/${updatedBg.stageMood}) from skill docPatch.`);
    }
  }

  let nextTypo = doc.typography;
  if (patch?.typography) {
    const patchTypo = patch.typography as Partial<MotionDoc['typography']>;
    const updatedTypo = { ...nextTypo };
    let typoChanged = false;
    if (patchTypo.archetype && updatedTypo.archetype !== patchTypo.archetype) {
      updatedTypo.archetype = patchTypo.archetype as TypographyArchetype;
      typoChanged = true;
    }
    if (patchTypo.entranceMode && updatedTypo.entranceMode !== patchTypo.entranceMode) {
      updatedTypo.entranceMode = patchTypo.entranceMode;
      typoChanged = true;
    }
    if (typoChanged) {
      nextTypo = updatedTypo;
      fixes.push(`Enforced typography (${updatedTypo.archetype}/${updatedTypo.entranceMode}) from skill docPatch.`);
    }
  }

  const patchMotionBlur = patch?.motionBlur && typeof patch.motionBlur === 'object' ? patch.motionBlur as Partial<NonNullable<MotionDoc['motionBlur']>> : undefined;
  const nextMotionBlur = patchMotionBlur ? mergeSkillObjects(doc.motionBlur, patchMotionBlur) : doc.motionBlur;
  if (patchMotionBlur && JSON.stringify(nextMotionBlur) !== JSON.stringify(doc.motionBlur)) fixes.push('Enforced motionBlur from Skill docPatch.');
  let nextAudio = doc.audio;
  if (patch?.audio) {
    const patchAudio = patch.audio as Partial<MotionDoc['audio']>;
    if (nextAudio.selectionSource !== 'user') {
      if (patchAudio.soundPack && nextAudio.soundPack !== patchAudio.soundPack) {
        nextAudio = { ...nextAudio, soundPack: patchAudio.soundPack as SoundPack };
        fixes.push(`Enforced audio.soundPack="${patchAudio.soundPack}" from skill docPatch.`);
      }
      if (patchAudio.musicBed && nextAudio.musicBed !== patchAudio.musicBed) {
        nextAudio = { ...nextAudio, musicBed: patchAudio.musicBed as MotionDoc['audio']['musicBed'] };
        fixes.push(`Enforced audio.musicBed="${patchAudio.musicBed}" from skill docPatch.`);
      }
      if (typeof patchAudio.musicEnabled === 'boolean' && nextAudio.musicEnabled !== patchAudio.musicEnabled) {
        nextAudio = { ...nextAudio, musicEnabled: patchAudio.musicEnabled };
        fixes.push(`Enforced audio.musicEnabled=${patchAudio.musicEnabled} from skill docPatch.`);
      }
      if (Object.keys(patchAudio).length) { const effective = { ...patchAudio }; if (nextAudio.selectionSource === 'unset') { if (effective.soundPack && effective.sfxEnabled === undefined) effective.sfxEnabled = effective.soundPack !== 'silent'; if (effective.musicBed && effective.musicEnabled === undefined) effective.musicEnabled = effective.musicBed !== 'none'; } nextAudio = mergeSkillObjects(nextAudio, effective); }
    }
  }

  const forbiddenEntrances = new Set(Array.isArray(rules?.forbiddenEntrances) ? rules.forbiddenEntrances : []);
  const forbiddenTransitions = new Set(Array.isArray(rules?.forbiddenTransitions) ? rules.forbiddenTransitions : []);
  const allowedTransitions = Array.isArray(rules?.allowedTransitions) && rules.allowedTransitions.length
    ? new Set(rules.allowedTransitions)
    : null;
  const entranceCandidates = [bd?.childEntrance, skill.motionSignature.entrance, 'none', 'slideUp'];
  const fallbackEntrance = (entranceCandidates.find((entry) => entry && !forbiddenEntrances.has(entry)) ?? 'none') as LayerEntrance;
  const fallbackEasing = (forbiddenEntrances.has(skill.motionSignature.easing) ? 'easeOut' : skill.motionSignature.easing) as LayerEasing;
  const transitionCandidates = [bd?.transitionOut, skill.motionSignature.transitionOut, ...(Array.isArray(rules?.allowedTransitions) ? rules.allowedTransitions : []), 'blurCrossfade', ...transitionPresetSchema.options];
  const fallbackTransition = (transitionCandidates.find((entry) => entry && transitionPresetSchema.options.includes(entry as TransitionPreset) && !forbiddenTransitions.has(entry) && (!allowedTransitions || allowedTransitions.has(entry))) ?? 'blurCrossfade') as TransitionPreset;

  const nextBeats = doc.beats.map((beat) => {
    let beatChanged = false;
    let nextTransitionOut = beat.transitionOut;
    let nextChildEntrance = beat.childEntrance;
    let nextCamera = beat.camera;
    if (bd?.camera && typeof bd.camera.dof === 'number' && beat.camera.dof !== bd.camera.dof) { nextCamera = { ...beat.camera, dof: bd.camera.dof }; beatChanged = true; fixes.push(`Beat ${beat.id}: enforced Skill camera.dof=${bd.camera.dof}.`); }

    if ((allowedTransitions && !allowedTransitions.has(beat.transitionOut)) || forbiddenTransitions.has(beat.transitionOut)) {
      fixes.push(
        `Beat ${beat.id}: replaced disallowed transitionOut "${beat.transitionOut}" with "${fallbackTransition}".`
      );
      nextTransitionOut = fallbackTransition;
      beatChanged = true;
    }

    if (beat.childEntrance && forbiddenEntrances.has(beat.childEntrance)) {
      fixes.push(
        `Beat ${beat.id}: replaced forbidden childEntrance "${beat.childEntrance}" with "${fallbackEntrance}".`
      );
      nextChildEntrance = fallbackEntrance;
      beatChanged = true;
    }

    const nextLayers = beat.layers.map((layer) => {
      let layerChanged = false;
      const updated: StageLayer = { ...layer };

      if (forbiddenEntrances.has(updated.entrance)) {
        fixes.push(
          `Layer ${updated.id}: replaced forbidden entrance "${updated.entrance}" with "${fallbackEntrance}".`
        );
        updated.entrance = fallbackEntrance;
        layerChanged = true;
      }

      if (updated.easing && forbiddenEntrances.has(updated.easing)) {
        fixes.push(
          `Layer ${updated.id}: replaced forbidden easing "${updated.easing}" with "${fallbackEasing}".`
        );
        updated.easing = fallbackEasing;
        layerChanged = true;
      }

      if (skillGlassForbidden(rules)) {
        if (updated.fillMode === 'glass') {
          fixes.push(`Layer ${updated.id}: stripped forbidden fillMode="glass" -> "solid".`);
          updated.fillMode = 'solid';
          layerChanged = true;
        }
        if (updated.glassmorphic?.enabled) {
          fixes.push(`Layer ${updated.id}: disabled forbidden glassmorphic surface.`);
          updated.glassmorphic = { ...updated.glassmorphic, enabled: false };
          layerChanged = true;
        }
      }

      if (typeof rules?.maxRadiusPx === 'number') {
        const maxR = rules.maxRadiusPx;
        if (updated.boxStyle && typeof updated.boxStyle.radiusPx === 'number' && updated.boxStyle.radiusPx > maxR && !skillPillRadiusExempt(updated, rules)) {
          fixes.push(
            `Layer ${updated.id}: clamped boxStyle.radiusPx ${updated.boxStyle.radiusPx} -> ${maxR}.`
          );
          updated.boxStyle = { ...updated.boxStyle, radiusPx: maxR };
          layerChanged = true;
        }
        if (updated.kind === 'widget' && typeof updated.widgetCornerRadius === 'number' && updated.widgetCornerRadius > maxR) {
          fixes.push(
            `Layer ${updated.id}: clamped widgetCornerRadius ${updated.widgetCornerRadius} -> ${maxR}.`
          );
          updated.widgetCornerRadius = maxR;
          layerChanged = true;
        }
        if (updated.kind === 'media' && typeof updated.mediaCornerRadius === 'number' && updated.mediaCornerRadius > maxR) {
          fixes.push(
            `Layer ${updated.id}: clamped mediaCornerRadius ${updated.mediaCornerRadius} -> ${maxR}.`
          );
          updated.mediaCornerRadius = maxR;
          layerChanged = true;
        }
        if (updated.kind === 'vector' && typeof updated.vectorCornerRadius === 'number' && updated.vectorCornerRadius > maxR) {
          fixes.push(`Layer ${updated.id}: clamped vectorCornerRadius ${updated.vectorCornerRadius} -> ${maxR}.`);
          updated.vectorCornerRadius = maxR;
          layerChanged = true;
        }
        if (typeof updated.cornerRadiusPx === 'number' && updated.cornerRadiusPx > maxR) {
          fixes.push(`Layer ${updated.id}: clamped cornerRadiusPx ${updated.cornerRadiusPx} -> ${maxR}.`);
          updated.cornerRadiusPx = maxR;
          layerChanged = true;
        }
      }

      if (
        rules?.fontSizeMuScale?.length &&
        (updated.kind === 'text' || updated.kind === 'metric') &&
        typeof updated.fontSizeMu === 'number'
      ) {
        const snapped = snapToScale(updated.fontSizeMu, rules.fontSizeMuScale);
        if (Math.abs(snapped - updated.fontSizeMu) > 1e-6) {
          fixes.push(
            `Layer ${updated.id}: snapped fontSizeMu ${updated.fontSizeMu} -> ${snapped}.`
          );
          updated.fontSizeMu = snapped;
          layerChanged = true;
        }
      }

      if (rules?.loopMotion === 'none' && updated.loopMotion && updated.loopMotion !== 'none') {
        fixes.push(`Layer ${updated.id}: cleared forbidden loopMotion "${updated.loopMotion}".`);
        updated.loopMotion = 'none';
        layerChanged = true;
      }

      if (rules?.particleBurst === 'forbidden' && updated.particleBurst) {
        fixes.push(`Layer ${updated.id}: removed forbidden particleBurst.`);
        updated.particleBurst = undefined;
        layerChanged = true;
      }

      // Phase 2c visual quality: contrast floor for custom-colored text/metric layers.
      if (rules?.minContrast && (updated.kind === 'text' || updated.kind === 'metric') && updated.colorTone === 'custom' && updated.customColor && /^#[0-9A-Fa-f]{6}$/.test(updated.customColor)) {
        const effectiveDoc = { ...doc, background: nextBg };
        const mode = resolveStageMode(effectiveDoc, beat);
        const palette = skill.variableModes?.[mode] ?? skill.palette;
        const baseHex = resolveLayerBackingFill(updated, beat.layers, resolveAccessibleStagePalette(effectiveDoc, beat).bgBaseHex, effectiveDoc, beat, palette);
        const need = (updated.fontSizeMu ?? 5) >= 6 ? rules.minContrast.largeText : rules.minContrast.smallText;
        const ratioNow = wcagContrastRatio(updated.customColor, baseHex);
        if (ratioNow < need) {
          const fixed = pickReadableInk(baseHex, skill.palette?.ink);
          fixes.push(`Layer ${updated.id}: raised customColor contrast ${ratioNow.toFixed(2)}:1 -> ${wcagContrastRatio(fixed, baseHex).toFixed(2)}:1 (skill palette ink).`);
          updated.customColor = fixed;
          layerChanged = true;
        }
      }
      // Phase 2c: accent min size — tiny accent text reads as noise; bump to floor.
      if (typeof rules?.accentTextMinFontSizeMu === 'number' && updated.colorTone === 'accent' && updated.kind === 'text' && (updated.fontSizeMu ?? 99) < rules.accentTextMinFontSizeMu) {
        fixes.push(`Layer ${updated.id}: raised accent text fontSizeMu ${updated.fontSizeMu} -> ${rules.accentTextMinFontSizeMu}.`);
        updated.fontSizeMu = rules.accentTextMinFontSizeMu;
        layerChanged = true;
      }

      if (rules?.shadow === 'none' && updated.shadow && updated.shadow !== 'none') {
        fixes.push(`Layer ${updated.id}: cleared forbidden shadow "${updated.shadow}".`);
        updated.shadow = 'none';
        layerChanged = true;
      }

      if (layerChanged) beatChanged = true;
      return layerChanged ? updated : layer;
    });

    // Phase 2c/3 visual quality: per-beat caps (accent layers, total layers, distinct left edges are report-only via fixes when over).
    let cappedLayers = nextLayers;
    if (typeof rules?.maxAccentLayersPerBeat === 'number') {
      const accents = cappedLayers.map((l, i) => ({ l, i })).filter(({ l }) => l.colorTone === 'accent');
      if (accents.length > rules.maxAccentLayersPerBeat) {
        const demote = new Set(accents.slice(rules.maxAccentLayersPerBeat).map(({ i }) => i));
        cappedLayers = cappedLayers.map((l, i) => {
          if (!demote.has(i)) return l;
          fixes.push(`Beat ${beat.id}: demoted excess accent layer ${l.id} to primary (maxAccentLayersPerBeat=${rules.maxAccentLayersPerBeat}).`);
          beatChanged = true;
          return { ...l, colorTone: 'primary' as const };
        });
      }
    }
    if (typeof rules?.maxLayersPerBeat === 'number' && cappedLayers.length > rules.maxLayersPerBeat) {
      fixes.push(`Beat ${beat.id}: ${cappedLayers.length} layers exceeds maxLayersPerBeat=${rules.maxLayersPerBeat} (density warning; layers kept).`);
    }
    if (typeof rules?.maxDistinctLeftEdgesPerBeat === 'number') {
      const edges = new Set(cappedLayers.map((l) => Math.round(l.x)));
      if (edges.size > rules.maxDistinctLeftEdgesPerBeat) {
        fixes.push(`Beat ${beat.id}: ${edges.size} distinct left edges exceeds maxDistinctLeftEdgesPerBeat=${rules.maxDistinctLeftEdgesPerBeat} (alignment warning).`);
      }
    }
    // Copy-length discipline (headline/body char budgets).
    const copyRules = (skill as { copyRules?: { maxHeadlineChars?: number; maxBodyChars?: number } }).copyRules;
    if (copyRules?.maxHeadlineChars || copyRules?.maxBodyChars) {
      cappedLayers = cappedLayers.map((l) => {
        if (l.kind !== 'text' || !l.text) return l;
        const isHeadline = (l.textRole ?? 'title') === 'title' || (l.fontSizeMu ?? 0) >= 6;
        const cap = isHeadline ? copyRules.maxHeadlineChars : copyRules.maxBodyChars;
        if (cap && l.text.length > cap) {
          fixes.push(`Layer ${l.id}: truncated text ${l.text.length} -> ${cap} chars (skill copy budget).`);
          beatChanged = true;
          return { ...l, text: l.text.slice(0, cap) };
        }
        return l;
      });
    }

    if (!beatChanged) return beat;
    return {
      ...beat,
      transitionOut: nextTransitionOut,
      childEntrance: nextChildEntrance,
      camera: nextCamera,
      layers: cappedLayers,
    };
  });

  const skillDefinitions = skill.thingDefinitions ?? (Array.isArray(patch?.thingDefinitions) ? patch.thingDefinitions as MotionDoc['thingDefinitions'] : undefined);
  const resolvedThings = resolveSkillThingDefinitions(doc.thingDefinitions, skillDefinitions, skill.id);
  const chromeMode = resolveSkillStageMode({ ...doc, background: nextBg }, undefined, skill);
  const chromePalette = skillPaletteForMode(skill, chromeMode, doc.brandKit.variableModes?.[chromeMode]);
  const nextGlobalLayers = buildSkillGlobalLayers(buildSkillGlobalLayers(doc.globalLayers, remapSkillThingReferences(skill.chrome, resolvedThings.references), 'skill-chrome', chromePalette), remapSkillThingReferences(skill.globalLayers, resolvedThings.references), 'skill-global', chromePalette);

  const nextDoc: MotionDoc = {
    ...doc,
    renderMode: nextRenderMode,
    motionBlur: nextMotionBlur,
    background: nextBg,
    typography: nextTypo,
    audio: nextAudio,
    globalLayers: nextGlobalLayers,
    thingDefinitions: resolvedThings.definitions,
    beats: nextBeats,
  };

  return { doc: nextDoc, fixes };
}
