import { CORE_SCHEMA, load } from 'js-yaml';
import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate';
import { z } from 'zod/v3';
import { beatNodeObjectSchema, cameraRigSchema, globalLayerMetadataSchema, layerEasingSchema, layerEntranceSchema, stageLayerSchema, thingDefinitionSchema, transitionPresetSchema, type StageLayer } from '../types/motionDoc';
import type {
  DimensionProfile, SkillChrome, SkillChromeLayer, SkillComponentRecipe, SkillContrastCheck,
  SkillContrastPair, SkillImportDiagnostics, SkillImportIssue, SkillRecipeLayer, SkillVariableModePalette,
  SkillVariableModes, TasteSkillSpec,
} from './tasteSkillTypes';
import { pickReadableInk, wcagContrastRatio } from './wcagContrast';
import { SKILL_COLOR_FIELDS, SKILL_PALETTE_KEYS, resolveSkillPaletteTokens, skillPaletteToken } from './skillPalette';

const color = z.string().refine((value) => /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(value), 'Use a hex color.');
const modeSchema = z.object({
  surface: color.optional(), card: color.optional(), ink: color.optional(), mutedInk: color.optional(),
  border: color.optional(), accent: color.optional(), secondary: color.optional(), inkDark: color.optional(), inkLight: color.optional(),
}).passthrough();
const paletteSchema = modeSchema;
const motionSchema = z.object({ entrance: z.string().optional(), easing: z.string().optional(), transitionOut: z.string().optional(), staggerSec: z.number().finite().optional() }).passthrough();
const dnaSchema = z.object({ easingFamily: z.string().optional(), staggerCadenceMs: z.number().finite().optional(), overshootRatio: z.number().finite().optional(), velocityPeak: z.number().finite().optional(), spatialAxes: z.array(z.string()).optional() }).passthrough();
const fontsSchema = z.object({ display: z.string().optional(), body: z.string().optional(), mono: z.string().optional() }).passthrough();

/** The guide's YAML is deliberately separate from Markdown prose and JSON recipes. */
export const TasteSkillFrontmatterSchema = z.object({
  id: z.string().min(1).optional(), skillId: z.string().min(1).optional(), skillVersion: z.union([z.string(), z.number()]).optional(),
  name: z.string().min(1).optional(), dimensionProfile: z.enum(['2d', '2d+3d', '3d']).optional(),
  category: z.string().min(1).optional(), autoinvoke: z.boolean().optional(), tagline: z.string().optional(), visualThesis: z.string().optional(),
  fontPairing: fontsSchema.optional(), motionSignature: motionSchema.optional(), motionDna: dnaSchema.optional(),
  palette: paletteSchema.optional(), tokens: paletteSchema.optional(), variableModes: z.object({ activeMode: z.enum(['light', 'dark']).optional(), light: modeSchema.optional(), dark: modeSchema.optional() }).passthrough().optional(),
  keywords: z.array(z.string()).optional(), antiSlopBans: z.array(z.string()).optional(),
  backgroundPreset: z.string().optional(), stageMood: z.string().optional(),
  tasteDials: z.object({ motionIntensity: z.number().finite().optional(), visualDensity: z.number().finite().optional(), spatialVariance: z.number().finite().optional() }).passthrough().optional(),
  radiusPx: z.number().finite().optional(), cornerRadius: z.number().finite().optional(),
  rules: z.record(z.unknown()).optional(),
}).passthrough();

const recipeSchema = z.object({
  id: z.string().min(1), name: z.string().min(1).optional(), category: z.string().min(1),
  description: z.string().optional(), slots: z.array(z.string()).optional(), layers: z.array(z.record(z.unknown())),
}).passthrough();

const EASINGS = new Set<string>(layerEasingSchema.options);
const EASING_ALIASES: Record<string, string> = { easeOutExpo: 'easeOut', easeOutQuint: 'easeOut', easeInExpo: 'easeIn', easeInOutExpo: 'easeInOut', easeInOutQuint: 'easeInOut' };
const HEX = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i;
const SLOT = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;
const RESERVED = new Set(['beat.index', 'beat.total', 'beat.sectionLabel', 'format.fps', 'doc.title']);
const COLOR_FIELDS = SKILL_COLOR_FIELDS;
const PALETTE_KEYS = new Set<string>(SKILL_PALETTE_KEYS);
const PALETTE_DEFAULTS = {
  dark: { surface: '#0F111A', card: '#181C2A', ink: '#F8FAFC', mutedInk: '#94A3B8', accent: '#6366F1', secondary: '#22D3EE', border: '#2B3245' },
  light: { surface: '#F7F8FC', card: '#FFFFFF', ink: '#0F172A', mutedInk: '#64748B', accent: '#6366F1', secondary: '#22D3EE', border: '#E2E8F0' },
};

export const SKILL_IMPORT_EXTENSIBILITY = '## AI Component Extensibility Rule\nIf the scene needs a UI or motion element not listed in the Component Cheat-Sheet above, synthesize a new component that strictly inherits this Skill palette, Light/Dark variableModes, corner radius, typography pairing, and Motion DNA.\nNever fall back to generic neon dark-mode cards, off-brand gradients, or unstyled default chrome.';

export type SkillFrontmatterResult = { raw: Record<string, unknown>; data: Record<string, unknown>; found: boolean; issues: SkillImportIssue[] };

export function parseSkillFrontmatterWithDiagnostics(markdown: string): SkillFrontmatterResult {
  const match = markdown.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?=\r?\n|$)/);
  if (!match) return { raw: {}, data: {}, found: false, issues: [] };
  let raw: unknown;
  try { raw = load(match[1], { schema: CORE_SCHEMA, json: true }); }
  catch (error) { return { raw: {}, data: {}, found: true, issues: [{ severity: 'error', code: 'frontmatter-yaml', message: `Invalid YAML frontmatter: ${error instanceof Error ? error.message : String(error)}` }] }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { raw: {}, data: {}, found: true, issues: [{ severity: 'error', code: 'frontmatter-map', message: 'Taste Skill frontmatter must be a YAML mapping.' }] };
  const root = raw as Record<string, unknown>;
  const parsed = TasteSkillFrontmatterSchema.safeParse(root);
  if (parsed.success) return { raw: root, data: parsed.data as Record<string, unknown>, found: true, issues: [] };
  const issues = parsed.error.issues.map((issue) => ({ severity: 'error' as const, code: 'frontmatter-schema', path: issue.path.join('.'), message: `Frontmatter ${issue.path.join('.') || '(root)'}: ${issue.message}.` }));
  // A malformed field must not cause valid, independently authored siblings to be discarded.
  return { raw: root, data: root, found: true, issues };
}

/** Raw top-of-file YAML only; preserves nested structure and scalar types. */
export function parseSkillFrontmatter(markdown: string): Record<string, unknown> {
  return parseSkillFrontmatterWithDiagnostics(markdown).raw;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function mergeRecords(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const result = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) continue;
    result[key] = value && typeof value === 'object' && !Array.isArray(value) ? mergeRecords(record(result[key]), value as Record<string, unknown>) : value;
  }
  return result;
}
function text(value: unknown): string | undefined { return typeof value === 'string' && value.trim() ? value : undefined; }
function hex(value: unknown): string | undefined { return typeof value === 'string' && HEX.test(value) ? value : undefined; }
function number(value: unknown): number | undefined { return typeof value === 'number' && Number.isFinite(value) ? value : undefined; }
function strings(value: unknown): string[] | undefined { return Array.isArray(value) && value.every((v) => typeof v === 'string') ? value as string[] : undefined; }
function slug(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'imported-skill'; }
function cleanName(id: string): string {
  return id.replace(/[_-]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/\s+/).filter(Boolean).map((part) => /^(hud|cta|ui|ux|3d|2d|kpi|api)$/i.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}
export function skillRecipeLayerName(name: string, index: number): string {
  const suffix = ` part ${index + 1}`;
  return `${(name || 'Component').slice(0, 60 - suffix.length).trimEnd()}${suffix}`;
}
function issue(issues: SkillImportIssue[], severity: SkillImportIssue['severity'], code: string, message: string, path?: string): void {
  if (!issues.some((i) => i.code === code && i.message === message && i.path === path)) issues.push({ severity, code, message, ...(path ? { path } : {}) });
}
function fallback(issues: SkillImportIssue[], path: string, value: unknown): void {
  issue(issues, 'warning', 'fallback', `Fallback: ${path} was missing or invalid; using ${typeof value === 'string' ? value : JSON.stringify(value)}.`, path);
}

export function collectSkillSlotTokens(value: unknown, declared: readonly string[] = []): string[] {
  const found = new Set<string>();
  const visit = (v: unknown, field = ''): void => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(SLOT)) {
        if (!RESERVED.has(m[1]) && !/^(?:palette|skill|tokens)\./.test(m[1]) && !(COLOR_FIELDS.has(field) && PALETTE_KEYS.has(m[1]) && !declared.includes(m[1]))) found.add(m[1]);
      }
    } else if (Array.isArray(v)) v.forEach((entry) => visit(entry, field));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([key, entry]) => visit(entry, key));
  };
  visit(value);
  return [...found];
}

export function fillSkillSlotTokens<T>(value: T, slots: Record<string, string>): T {
  if (typeof value === 'string') return value.replace(SLOT, (whole, slot: string) => Object.prototype.hasOwnProperty.call(slots, slot) ? slots[slot] : whole) as T;
  if (Array.isArray(value)) return value.map((item) => fillSkillSlotTokens(item, slots)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fillSkillSlotTokens(entry, slots)])) as T;
  return value;
}


function fencedBlocks(markdown: string, issues: SkillImportIssue[]): Record<string, unknown[]> {
  const blocks: Record<string, unknown[]> = { 'skill-components': [], 'skill-doc-patch': [] };
  const lines = markdown.split(/\r?\n/);
  let outer: { marker: string; kind?: string; content: string[] } | undefined;
  for (const line of lines) {
    const fence = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*(.*)$/);
    if (outer) {
      if (fence && fence[1][0] === outer.marker[0] && fence[1].length >= outer.marker.length && !fence[2].trim()) {
        if (outer.kind) blocks[outer.kind].push(outer.content.join('\n'));
        outer = undefined;
      } else if (outer.kind) outer.content.push(line);
      continue;
    }
    if (fence) {
      const kind = fence[2].trim().match(/^(?:json[ \t]+)?(skill-components|skill-doc-patch)$/i)?.[1].toLowerCase();
      outer = { marker: fence[1], ...(kind ? { kind } : {}), content: [] };
    }
  }
  if (outer?.kind) {
    blocks[outer.kind].push(outer.content.join('\n'));
    issue(issues, 'error', 'unclosed-fence', `The ${outer.kind} Markdown fence is not closed; its content cannot be trusted.`, outer.kind);
  }
  return blocks;
}

export function encodeSkillRecipes(components: SkillComponentRecipe[]): { encoding: 'm2m-deflate-base64'; data: string } {
  const bytes = deflateSync(strToU8(JSON.stringify(components)), { level: 9 });
  let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { encoding: 'm2m-deflate-base64', data: btoa(binary) };
}

function decodeSkillRecipes(value: unknown): unknown[] {
  const data = record(value).data;
  if (typeof data !== 'string' || data.length > 64_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new Error('Invalid or oversized encoded component data.');
  const binary = atob(data), bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  const chunks: Uint8Array[] = []; let size = 0; let failure: Error | undefined;
  const stream = new Inflate((chunk, final) => {
    if (chunk instanceof Uint8Array) { size += chunk.length; if (size > 2_000_000) { failure = new Error('Encoded component data exceeds 2 MB.'); return; } chunks.push(chunk.slice()); }
    if (final && !chunks.length && size === 0) failure = new Error('Encoded component data is empty.');
  });
  stream.push(bytes, true);
  if (failure) throw failure;
  const output = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  const parsed = JSON.parse(strFromU8(output));
  if (!Array.isArray(parsed)) throw new Error('Encoded component data must contain an array.');
  return parsed;
}

function parseBlocks(markdown: string, issues: SkillImportIssue[]): { components: unknown[]; componentsPresent: boolean; patch: Record<string, unknown>; patchPresent: boolean } {
  const fences = fencedBlocks(markdown, issues);
  const components: unknown[] = [];
  let componentsPresent = false;
  for (const source of fences['skill-components']) {
    componentsPresent = true;
    try {
      const parsed = JSON.parse(String(source));
      if (Array.isArray(parsed)) components.push(...parsed);
      else if (record(parsed).encoding === 'm2m-deflate-base64') components.push(...decodeSkillRecipes(parsed));
      else if (Array.isArray(record(parsed).components)) components.push(...record(parsed).components as unknown[]);
      else issue(issues, 'error', 'components-json', 'skill-components JSON must be an array or an object containing components: [...].');
    } catch (error) { issue(issues, 'error', 'components-json', `Invalid skill-components JSON: ${error instanceof Error ? error.message : String(error)}`); }
  }
  let patch: Record<string, unknown> = {};
  let patchPresent = false;
  for (const source of fences['skill-doc-patch']) {
    patchPresent = true;
    try {
      const parsed = JSON.parse(String(source));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) issue(issues, 'error', 'doc-patch-json', 'skill-doc-patch JSON must be an object.');
      else patch = mergeRecords(patch, parsed);
    } catch (error) { issue(issues, 'error', 'doc-patch-json', `Invalid skill-doc-patch JSON: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return { components, componentsPresent, patch, patchPresent };
}

function cheatSheet(markdown: string): Array<{ id: string; name: string; category: string; description: string; slots?: string[] }> {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+Component Cheat-Sheet\b/i.test(line.trim()));
  if (start < 0) return [];
  const result: Array<{ id: string; name: string; category: string; description: string; slots?: string[] }> = [];
  for (let i = start + 1; i < lines.length && !/^#{1,2}\s+/.test(lines[i].trim()); i++) {
    const match = lines[i].match(/^[ \t]*-\s+`([^`]+)`\s*\(([^)]+)\)\s*:\s*(.*)$/);
    if (!match) continue;
    const id = match[1].trim(), category = match[2].trim();
    let description = match[3].trim();
    const slotMatch = description.match(/\s*\[slots:\s*([^\]]*)\]\s*$/i) ?? description.match(/\s*Slots?:\s*(.+?)[.]?\s*$/i);
    const slots = slotMatch ? slotMatch[1].split(',').map((s) => s.trim().replace(/^['"`]|['"`]$/g, '').replace(/\.$/, '')).filter(Boolean) : undefined;
    if (slotMatch) description = description.slice(0, slotMatch.index).trim();
    const nameMatch = description.match(/^\*\*([^*]+)\*\*(?:\s*[—–-]\s*|\s*:\s*)?(.*)$/);
    const name = nameMatch ? nameMatch[1].trim() : cleanName(id);
    if (nameMatch) description = nameMatch[2].trim();
    result.push({ id, name, category, description, ...(slots ? { slots } : {}) });
  }
  return result;
}

function antiSlop(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+Anti-Slop Bans\b/i.test(line.trim()));
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length && !/^#{1,2}\s+/.test(lines[i].trim()); i++) {
    const m = lines[i].match(/^[ \t]*-\s+(?:BAN:\s*)?(.+)$/i);
    if (m && m[1].trim().length > 8 && !m[1].includes('{{')) out.push(m[1].trim());
  }
  return out;
}

function resolveEasing(value: unknown, issues: SkillImportIssue[]): string {
  if (typeof value !== 'string' || !value.trim()) { fallback(issues, 'motionSignature.easing', 'easeOut'); return 'easeOut'; }
  if (EASINGS.has(value)) return value;
  if (Object.prototype.hasOwnProperty.call(EASING_ALIASES, value)) {
    issue(issues, 'info', 'easing-alias', `Easing alias: ${value} → ${EASING_ALIASES[value]} (canonical engine easing).`, 'motionSignature.easing');
    return EASING_ALIASES[value];
  }
  fallback(issues, 'motionSignature.easing', 'easeOut');
  issue(issues, 'warning', 'invalid-easing', `Unsupported easing "${value}"; preserved in parsedTokens and normalized to easeOut.`, 'motionSignature.easing');
  return 'easeOut';
}

function resolveMode(input: unknown, defaults: SkillVariableModePalette, path: string, issues: SkillImportIssue[]): SkillVariableModePalette {
  const raw = record(input);
  const keys = ['surface', 'card', 'ink', 'mutedInk', 'border', 'accent', 'secondary'] as const;
  const output: Record<string, unknown> = { ...raw };
  for (const key of keys) {
    if (hex(raw[key])) output[key] = raw[key];
    else if (key === 'surface' || key === 'card' || key === 'ink' || key === 'accent' || key === 'mutedInk' || key === 'border' || key === 'secondary') {
      output[key] = defaults[key];
      if (raw[key] !== undefined) issue(issues, 'warning', 'invalid-color', `Invalid ${path}.${key}; using ${defaults[key]}.`, `${path}.${key}`);
      else fallback(issues, `${path}.${key}`, defaults[key]);
    }
  }
  return output as unknown as SkillVariableModePalette;
}

function resolvePalette(raw: unknown, modes: SkillVariableModes, issues: SkillImportIssue[]): TasteSkillSpec['palette'] {
  const authored = record(raw);
  const active = modes[modes.activeMode];
  const defaults = { ...PALETTE_DEFAULTS[modes.activeMode], ...active };
  const out: Record<string, unknown> = { ...authored };
  for (const key of ['surface', 'card', 'ink', 'mutedInk', 'accent', 'secondary', 'border'] as const) {
    if (hex(authored[key])) out[key] = authored[key];
    else {
      out[key] = defaults[key];
      if (authored[key] !== undefined) issue(issues, 'warning', 'invalid-color', `Invalid palette.${key}; using ${defaults[key]}.`, `palette.${key}`);
      else fallback(issues, `palette.${key}`, defaults[key]);
    }
  }
  return out as unknown as TasteSkillSpec['palette'];
}

function inkPair(skill: Pick<TasteSkillSpec, 'palette' | 'variableModes' | 'docPatch'>): [string | undefined, string | undefined] {
  const brand = record(skill.docPatch?.brandKit);
  const dark = hex(skill.palette.inkDark) ?? hex(brand.inkDark) ?? hex(skill.variableModes?.light.inkDark) ?? hex(skill.variableModes?.dark.inkDark) ?? hex(skill.variableModes?.light.ink);
  const light = hex(skill.palette.inkLight) ?? hex(brand.inkLight) ?? hex(skill.variableModes?.light.inkLight) ?? hex(skill.variableModes?.dark.inkLight) ?? hex(skill.variableModes?.dark.ink);
  return [dark, light];
}

function colorChannels(value: string): [number, number, number, number] | undefined {
  const clean = value.replace(/^#/, '');
  if (!/^(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(clean)) return undefined;
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16), full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1];
}
function compositeColor(foreground: string, background: string): string | undefined {
  const fg = colorChannels(foreground), bg = colorChannels(background);
  if (!fg || !bg || bg[3] < 1) return undefined;
  if (fg[3] === 1) return foreground;
  return `#${fg.slice(0, 3).map((channel, index) => Math.round(channel * fg[3] + bg[index] * (1 - fg[3])).toString(16).padStart(2, '0')).join('')}`;
}

function contrastDiagnostics(skill: Pick<TasteSkillSpec, 'palette' | 'variableModes' | 'docPatch'>, issues: SkillImportIssue[]): Pick<SkillImportDiagnostics, 'contrast' | 'contrastChecks'> {
  const modes = skill.variableModes!;
  const contrast = {} as SkillImportDiagnostics['contrast'];
  const checks: SkillContrastCheck[] = [];
  for (const mode of ['light', 'dark'] as const) {
    const pal = modes[mode];
    const ctaInk = pickReadableInk(compositeColor(pal.accent, pal.surface) ?? pal.accent, ...inkPair(skill));
    const pairs: Array<[SkillContrastPair, string, string]> = [
      ['inkOnSurface', pal.ink, pal.surface], ['inkOnCard', pal.ink, pal.card], ['mutedInkOnCard', pal.mutedInk ?? pal.ink, pal.card],
      ['autoCtaInkOnAccent', ctaInk, pal.accent], ['accentOnSurface', pal.accent, pal.surface],
    ];
    const values = { ctaInk } as SkillImportDiagnostics['contrast'][typeof mode];
    for (const [pair, foreground, background] of pairs) {
      const backing = compositeColor(background, pal.surface);
      const visible = backing ? compositeColor(foreground, backing) : undefined;
      const ratio = visible && backing ? wcagContrastRatio(visible, backing) : 1;
      values[pair] = ratio;
      checks.push({ mode, pair, foreground, background, ratio, minimum: 4.5, passes: Boolean(visible && ratio >= 4.5) });
      if (!visible) issue(issues, 'warning', 'contrast', `WCAG: ${mode} ${pair} is indeterminate because its backing is transparent; no contrast pass was reported.`, `${mode}.${pair}`);
      else if (ratio < 4.5) issue(issues, 'warning', 'contrast', `WCAG: ${mode} ${pair} is ${ratio.toFixed(2)}:1 (${foreground} on ${background}); below 4.5:1. Authored colors were not swapped.`, `${mode}.${pair}`);
    }
    Object.defineProperties(values, {
      inkSurface: { value: values.inkOnSurface }, inkCard: { value: values.inkOnCard }, mutedInkCard: { value: values.mutedInkOnCard },
      ctaInkAccent: { value: values.autoCtaInkOnAccent }, accentSurface: { value: values.accentOnSurface },
    });
    contrast[mode] = values;
  }
  return { contrast, contrastChecks: checks };
}

const OFFLINE_VARIABLE_FONTS = new Set(['Inter', 'Plus Jakarta Sans', 'Figtree', 'Space Grotesk', 'Bricolage Grotesque', 'JetBrains Mono']);
function recipeFont(value: string | undefined, fallback: 'sans-serif' | 'serif' | 'monospace'): string | undefined {
  if (!value?.trim()) return undefined;
  const name = value.trim();
  const known = [...OFFLINE_VARIABLE_FONTS].find((font) => font.toLowerCase() === name.toLowerCase() || `${font.toLowerCase()} variable` === name.toLowerCase());
  const quoted = (font: string) => `"${font.replace(/["\\]/g, '')}"`;
  const generic = fallback === 'sans-serif' && name.toLowerCase() === 'instrument serif' ? 'serif' : fallback;
  const font = known ? `${quoted(`${known} Variable`)}, ${quoted(known)}, ${generic}` : `${quoted(name)}, ${generic}`;
  return font.length <= 80 ? font : undefined;
}

function motionFor(skill: TasteSkillSpec, category: string, metric = false): Pick<StageLayer, 'entrance' | 'easing'> & { countUp?: boolean } {
  const entrance = skill.motionSignature.entrance as StageLayer['entrance'];
  const easing = skill.motionSignature.easing as StageLayer['easing'];
  const bans = skill.antiSlopBans;
  const springBanned = skill.rules?.forbiddenEntrances?.includes('popSpring') || bans.some((b) => /\bpopSpring\b|\b(?:no|never|avoid|ban|forbid(?:den)?)\b[^.;]{0,35}\b(?:all\s+)?(?:spring|springs|bounce)\b/i.test(b));
  return category === 'hud' && metric && !springBanned ? { entrance: 'popSpring', easing: 'springGentle', countUp: true } : { entrance, easing, ...(category === 'hud' && metric ? { countUp: true } : {}) };
}

function synthesize(entry: { id: string; name: string; category: string; description: string; slots?: string[] }, skill: TasteSkillSpec, issues: SkillImportIssue[], radius?: number): SkillComponentRecipe {
  const palette = skill.palette;
  const ruleRadius = typeof skill.rules?.maxRadiusPx === 'number' && Number.isFinite(skill.rules.maxRadiusPx) ? Math.max(0, Math.min(999, skill.rules.maxRadiusPx)) : undefined;
  const cap = (value: number) => Math.max(0, Math.min(ruleRadius ?? 999, value));
  const baseRadius = cap(radius ?? 12);
  const slots = entry.slots ?? [];
  const used = new Set<string>();
  const token = (slot: string | undefined): string | undefined => { if (!slot) return undefined; used.add(slot); return `{{${slot}}}`; };
  const find = (patterns: RegExp[]): string | undefined => slots.find((s) => patterns.some((p) => p.test(s)));
  const isChip = /chip|pill|badge|tag|status/i.test(`${entry.id} ${entry.name}`);
  const isCta = /cta|button/i.test(`${entry.id} ${entry.name}`) || (!isChip && /cta|button|action|primary/i.test(`${entry.id} ${entry.name} ${entry.description}`));
  const layers: SkillRecipeLayer[] = [];
  const layer = (spec: SkillRecipeLayer, index: number, metric = false): SkillRecipeLayer => ({
    id: `${entry.id}-${index + 1}`, name: spec.name ?? entry.name, layerRole: 'component', groupId: entry.id,
    x: 0, y: 0, z: index + 1, ...motionFor(skill, entry.category, metric),
    ...(skill.motionSignature.staggerSec > 0 ? { inSec: Number((index * skill.motionSignature.staggerSec).toFixed(3)) } : {}), ...spec,
  });
  const add = (spec: SkillRecipeLayer, metric = false, roles: Record<string, NonNullable<SkillComponentRecipe['colorRoles']>[string]> = {}) => {
    layers.push(layer(spec, layers.length, metric));
    for (const [field, role] of Object.entries(roles)) colorRoles[`${entry.id}-${layers.length}.${field}`] = role;
  };
  const solid = (value: string) => ({ kind: 'solid' as const, color: value, opacity: 1, secondaryColor: value, angleDeg: 0 });
  const none = { kind: 'none' as const, color: '#FFFFFF', secondaryColor: '#FFFFFF', angleDeg: 0, opacity: 1 };
  const vector = (name: string, x: number, y: number, widthPct: number, heightScale: number, fill: string, border?: string, corner = baseRadius): SkillRecipeLayer => ({ kind: 'vector', name, vectorPrimitive: corner > 0 ? 'roundedRectangle' : 'rectangle', vectorCornerRadius: Math.min(50, corner), vectorFill: solid(fill), ...(border ? { vectorStroke: solid(border), vectorStrokeWidth: 1 } : { vectorStroke: none }), x, y, widthPct, heightScale, fillMode: 'solid' });
  const txt = (name: string, slot: string | undefined, x: number, y: number, widthPct: number, fontSizeMu: number, opts: SkillRecipeLayer = {}): SkillRecipeLayer => {
    const role = opts.textRole ?? 'title';
    const font = role === 'monoLabel' ? recipeFont(skill.fontPairing.mono, 'monospace') : role === 'subtitle' || role === 'caption' ? recipeFont(skill.fontPairing.body, 'sans-serif') : recipeFont(skill.fontPairing.display, 'sans-serif');
    return { kind: 'text', name, text: token(slot), textRole: 'title', x, y, widthPct, fontSizeMu, align: 'left', colorTone: 'custom', customColor: palette.ink, ...(font ? { fontFamilyOverride: font } : {}), ...opts };
  };
  let previewBg = palette.card;
  let previewFillToken: SkillComponentRecipe['previewFillToken'] = 'card';
  const colorRoles: NonNullable<SkillComponentRecipe['colorRoles']> = {};
  let previewInk = pickReadableInk(previewBg, ...inkPair(skill));
  const readableRole = (): 'ink' | 'contrastInk' => previewInk === palette.ink ? 'ink' : 'contrastInk';
  switch (entry.category) {
    case 'text': {
      previewBg = palette.surface; previewFillToken = 'surface'; previewInk = pickReadableInk(previewBg, ...inkPair(skill));
      const kicker = find([/^kicker$|^eyebrow$|^tag$/i]);
      const headline = find([/^headline$|^title$|^heading$|^text$/i]) ?? slots.find((s) => s !== kicker);
      if (kicker) add(txt('Kicker', kicker, -1, -8, 68, 1.8, { textRole: 'monoLabel', colorTone: 'custom', customColor: palette.accent, fontWeight: 700 }), false, { customColor: 'accent' });
      add(txt('Headline', headline, 0, 0, 78, 6.6, { text: token(headline) ?? entry.name, textRole: 'hero', fontWeight: 800, lineHeight: 0.96 }), false, { customColor: 'ink' });
      add({ ...vector('Rule', 0, 9, 62, 0.1, palette.accent), vectorPrimitive: 'line', vectorStroke: solid(palette.accent), vectorFill: none, vectorStrokeWidth: 2 }, false, { 'vectorStroke.color': 'accent' });
      break;
    }
    case 'card': {
      const badge = find([/^badge$|^tag$|^kicker$|^index$/i]);
      const title = find([/^title$|^headline$|^heading$|^text$/i]) ?? slots.find((s) => s !== badge);
      const body = find([/^body$|^caption$|^description$|^subtitle$|^message$/i]) ?? slots.find((s) => s !== badge && s !== title);
      add(vector('Card frame', 0, 0, 70, 0.62, palette.card, palette.border, baseRadius), false, { 'vectorFill.color': 'card', 'vectorStroke.color': 'border' });
      if (badge) add(txt('Badge', badge, -3, -8, 56, 2.8, { textRole: 'monoLabel', fontWeight: 700, colorTone: 'custom', customColor: palette.secondary }), false, { customColor: 'secondary' });
      add(txt('Title', title, -3, badge ? -1 : -4, 56, 4.2, { text: token(title) ?? entry.name, fontWeight: 700, customColor: previewInk }), false, { customColor: readableRole() });
      if (body) add(txt('Body', body, -3, 7, 56, 2.8, { textRole: 'caption', colorTone: 'custom', customColor: palette.mutedInk, fontWeight: 500 }), false, { customColor: 'mutedInk' });
      break;
    }
    case 'callout': {
      const status = find([/^status$|^badge$/i]);
      const messageCandidate = find([/^message$|^body$|^caption$|^subtitle$/i]);
      const title = find([/^title$|^heading$|^headline$|^label$|^text$|^callout$/i]) ?? slots.find((slot) => !/^(message|body|caption|subtitle|status|badge)$/i.test(slot)) ?? messageCandidate ?? (status ? undefined : slots[0]);
      const message = (messageCandidate && messageCandidate !== title ? messageCandidate : undefined) ?? slots.find((slot) => slot !== title && slot !== status && !/^(title|heading|headline|label|text|callout)$/i.test(slot));
      const multi = Boolean(message || status);
      previewBg = palette.card;
      previewInk = pickReadableInk(previewBg, ...inkPair(skill));
      add(vector('Callout box', 0, 0, 64, multi ? 0.42 : 0.2, previewBg, palette.border, baseRadius), false, { 'vectorFill.color': 'card', 'vectorStroke.color': 'border' });
      add(vector('Accent bar', -29, 0, 2, multi ? 0.42 : 0.2, palette.accent, undefined, 0), false, { 'vectorFill.color': 'accent' });
      add(txt('Callout label', title, status ? -5 : 1, message ? -4 : 0, status ? 40 : 52, 3.2, { text: token(title) ?? entry.name, textRole: 'monoLabel', customColor: previewInk, fontWeight: 700 }), false, { customColor: readableRole() });
      if (message) add(txt('Callout message', message, 1, 4, 52, 2.8, { textRole: 'caption', customColor: palette.mutedInk, fontWeight: 500 }), false, { customColor: 'mutedInk' });
      if (status) add(txt('Callout status', status, 22, message ? -4 : 0, 18, 1.8, { textRole: 'monoLabel', align: 'right', customColor: palette.secondary, fontWeight: 700 }), false, { customColor: 'secondary' });
      break;
    }
    case 'hud': {
      const value = find([/^value$|^metric$|^stat$|^number$/i]) ?? slots[0];
      const label = find([/^label$|^caption$|^unit$|^title$/i]) ?? slots.find((s) => s !== value);
      add({ kind: 'metric', name: 'Metric', metricValue: token(value) ?? '0', metricLabel: token(label) ?? entry.name, fontSizeMu: 10.5, widthPct: 62, align: 'left', colorTone: 'custom', customColor: palette.ink, countUp: true }, true, { customColor: 'ink' });
      break;
    }
    case 'control': {
      const label = find([/^cta$|^label$|^text$|^title$|^action$/i]) ?? slots[0];
      const filled = isCta || !isChip;
      if (filled) { previewBg = palette.accent; previewFillToken = 'accent'; previewInk = pickReadableInk(previewBg, ...inkPair(skill)); }
      else { previewBg = palette.card; previewInk = pickReadableInk(previewBg, ...inkPair(skill)); }
      const radiusPx = cap(isChip && !isCta ? 999 : baseRadius);
      const font = recipeFont(skill.fontPairing.mono, 'monospace');
      add({ kind: 'text', name: isCta ? 'CTA' : 'Chip', text: token(label) ?? entry.name, textRole: 'monoLabel', ...(font ? { fontFamilyOverride: font } : {}), align: 'center', widthPct: isCta ? 42 : 34, fontSizeMu: 1.8, fontWeight: isCta ? 800 : 700, colorTone: 'custom', customColor: previewInk, boxStyle: { fill: previewBg, borderColor: palette.border, borderWidthPx: 1, radiusPx, paddingXMu: isCta ? 1.6 : 1.4, paddingYMu: isCta ? 0.8 : 0.7, hugContent: true } }, false, { customColor: readableRole(), 'boxStyle.fill': filled ? 'accent' : 'card', 'boxStyle.borderColor': 'border' });
      break;
    }
    case 'surface': {
      const title = find([/^title$|^heading$|^headline$|^caption$|^label$/i]);
      const items = slots.filter((s) => /item|label|series|name/i.test(s) && s !== title);
      const values = find([/^values?$|^data$/i]);
      const subtitle = find([/^subtitle$|^description$|^body$/i]);
      const footer = find([/^footer$|^note$|^source$/i]);
      if (subtitle) add(txt('Chart subtitle', subtitle, 0, -18, 68, 2.8, { textRole: 'caption', customColor: palette.mutedInk }), false, { customColor: 'mutedInk' });
      add({ kind: 'widget', name: 'Chart', widgetKind: 'BarGrowth', widgetTitle: token(title) ?? entry.name, widgetCornerRadius: Math.min(48, baseRadius), widgetBgColor: palette.card, widgetBorderColor: palette.border, widgetPadding: 14, widgetBorderOpacity: 0.25, cardChrome: 'minimal', widthPct: 72, heightScale: 0.65, widgetData: { ...(items.length ? { items: items.map((s) => token(s)!) } : {}), ...(values ? { primaryText: token(values) } : {}), itemColors: [palette.mutedInk, palette.ink, palette.accent], values: values ? token(values) as unknown as number[] : [32, 56, 78] } }, false, { widgetBgColor: 'card', widgetBorderColor: 'border', 'widgetData.itemColors.0': 'mutedInk', 'widgetData.itemColors.1': 'ink', 'widgetData.itemColors.2': 'accent' });
      if (footer) add(txt('Chart footer', footer, 0, 18, 68, 1.8, { textRole: 'monoLabel', customColor: palette.mutedInk }), false, { customColor: 'mutedInk' });
      break;
    }
    case '3d': {
      const hint = `${entry.id} ${entry.name} ${entry.description}`;
      const swarm = /swarm|particle|voxel|\bdots?\b|\bpoints?\b/i.test(hint);
      const massive = swarm && /massive|\bdots?\b|\bpoints?\b/i.test(hint);
      const color = find([/^color$|^primaryColor$|^accentColor$/i]);
      const shape = /torus[\s_-]*knot/i.test(hint) ? 'torusKnot' : /\b(cube|box)\b/i.test(hint) ? 'roundedCube' : /\b(sphere|orb|ball)\b/i.test(hint) ? 'sphere' : /\bcylinder\b/i.test(hint) ? 'cylinder' : /\b(coin|disc|disk)\b/i.test(hint) ? 'coin' : /\b(torus|ring|donut|doughnut)\b/i.test(hint) ? 'torus' : /\b(capsule|pill)\b/i.test(hint) ? 'capsule' : /\b(plane|panel)\b/i.test(hint) ? 'plane' : /\b(phone|handset)\b/i.test(hint) ? 'phone' : 'torusKnot';
      add({ kind: 'model3d', name: swarm ? massive ? 'Dot Swarm' : 'Voxel Swarm' : '3D prop', assembly3d: swarm ? 'VoxelSwarm3D' : 'Primitive3D', ...(swarm ? { swarmFormation: 'vortex', particleTier: massive ? 'massive' : 'standard', particleCount: massive ? 10000 : 120, particleShape3d: massive ? 'dot' : 'cube', particlePalette: [token(color) ?? palette.accent, palette.secondary] } : { primitiveShape: shape, primitiveColor: token(color) ?? palette.accent, material3d: 'glossyVinylToy', pbr: { roughness: 0.28, metalness: 0.35 } }), renderPlane: 'above2d', widthPct: 42, heightScale: 1, rot3dX: 12, rot3dY: -18, spinSpeed: 0, envPreset: 'studioSoftbox', envIntensity: 1, castShadow3d: !massive, ...(massive ? {} : { shadowSoftness3d: 4 }) }, false, swarm ? { ...(color ? {} : { 'particlePalette.0': 'accent' }), 'particlePalette.1': 'secondary' } : color ? {} : { primitiveColor: 'accent' });
      break;
    }
    default:
      issue(issues, 'warning', 'component-category', `Component ${entry.id} has unrecognized category "${entry.category}"; preserved category and synthesized a bounded card.`, entry.id);
      add(vector('Surface', 0, 0, 64, 0.5, palette.card, palette.border, baseRadius), false, { 'vectorFill.color': 'card', 'vectorStroke.color': 'border' });
  }
  let extra = 0;
  for (const slot of slots) if (!used.has(slot)) {
    const y = entry.category === 'surface' ? (extra % 2 ? 22 : -22) + (extra >= 2 ? (extra % 2 ? 1 : -1) * Math.floor(extra / 2) * 5 : 0) : entry.category === 'callout' ? (extra % 2 ? 7 : -7) : Math.min(14, 10 + (layers.length - 2) * 4);
    add(txt(cleanName(slot), slot, 0, y, entry.category === 'surface' ? 64 : entry.category === 'callout' ? 46 : 58, 2.8, { textRole: 'caption', customColor: palette.mutedInk }), false, { customColor: 'mutedInk' });
    extra++;
  }
  if (!layers.length) add(txt(entry.name, undefined, 0, 0, 60, 4.2), false, { customColor: 'ink' });
  return { id: entry.id, name: entry.name, category: entry.category, description: entry.description, previewBg, previewAccent: palette.accent, previewInk, previewBorder: palette.border, previewRadiusPx: entry.category === 'control' && isChip && !isCta ? cap(999) : baseRadius, previewFillToken, ...(Object.keys(colorRoles).length ? { colorRoles } : {}), ...(entry.slots ? { slots } : {}), layers };
}

export function synthesizeSkillComponent(entry: { id: string; name: string; category: string; description: string; slots?: string[] }, skill: TasteSkillSpec, issues: SkillImportIssue[] = [], radius?: number): SkillComponentRecipe {
  return synthesize(entry, skill, issues, radius);
}

const FALLBACK_CHEAT = [
  { id: 'hero-title', category: 'text', slots: ['kicker', 'headline'] },
  { id: 'feature-card', category: 'card', slots: ['badge', 'title', 'body'] },
  { id: 'callout', category: 'callout', slots: ['label'] },
  { id: 'metric', category: 'hud', slots: ['value', 'label'] },
  { id: 'status-chip', category: 'control', slots: ['label'] },
  { id: 'action-button', category: 'control', slots: ['cta'] },
  { id: 'chart', category: 'surface', slots: [] },
];

function recipeWarnings(recipe: SkillComponentRecipe, issues: SkillImportIssue[]): void {
  const declared = new Set(recipe.slots ?? []), tokens = new Set(collectSkillSlotTokens(recipe.layers, recipe.slots ?? []));
  for (const slot of declared) if (!tokens.has(slot)) issue(issues, 'warning', 'slot-unbound', `Component ${recipe.id}: slot "${slot}" has no matching {{${slot}}} token. Authored recipe preserved.`, recipe.id);
  for (const token of tokens) if (!declared.has(token)) issue(issues, 'warning', 'token-unbound', `Component ${recipe.id}: {{${token}}} has no declared slot. Authored recipe preserved.`, recipe.id);
}

function uniqueId(id: string, occupied: Set<string>, issues: SkillImportIssue[], path: string): string {
  if (!occupied.has(id)) { occupied.add(id); return id; }
  let i = 2; while (occupied.has(`${id}-${i}`)) i++;
  const next = `${id}-${i}`; occupied.add(next);
  issue(issues, 'warning', 'id-collision', `ID collision: "${id}" already exists; saved as "${next}".`, path);
  return next;
}

const pct = z.number().finite().min(0).max(100);
const band = z.tuple([pct, pct]).refine(([start, end]) => start <= end, 'Band start must not exceed its end.');
const gridSchema = z.object({ columns: z.number().int().min(1), marginPct: pct, gutterPct: pct, columnStartsPct: z.array(pct).min(1), spanWidthsPct: z.record(pct), bands: z.object({ headerY: band, bodyY: band, footerY: band }) }).passthrough().refine((grid) => grid.columnStartsPct.length === grid.columns, 'columnStartsPct must contain one entry per column.');
const beatDefaultKeys = new Set(['childEntrance', 'childExit', 'transitionOut', 'transitionDurationSec', 'transitionOverlapSec', 'transitionEasing', 'transitionBezier', 'staggerMode', 'staggerStepSec', 'camera', 'foregroundSplitZ', 'backgroundOverride']);
function normalizeBeatDefaults(value: unknown, issues: SkillImportIssue[]): TasteSkillSpec['beatDefaults'] {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) { issue(issues, 'error', 'beat-defaults', 'beatDefaults must be an object.', 'beatDefaults'); return undefined; }
  const raw = record(value), safe: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!beatDefaultKeys.has(key)) { issue(issues, 'error', 'beat-defaults', `beatDefaults.${key} is not a Skill default; beat identity and content cannot be replaced.`, `beatDefaults.${key}`); continue; }
    if (key === 'camera' && (!entry || typeof entry !== 'object' || Array.isArray(entry))) { issue(issues, 'error', 'beat-defaults', 'beatDefaults.camera must be an object.', 'beatDefaults.camera'); continue; }
    const validator = key === 'camera' ? cameraRigSchema.partial() : beatNodeObjectSchema.shape[key as keyof typeof beatNodeObjectSchema.shape];
    if (validator) { const result = validator.safeParse(entry); if (!result.success) { for (const problem of result.error.issues) issue(issues, 'error', 'beat-defaults', `beatDefaults.${key}${problem.path.length ? `.${problem.path.join('.')}` : ''}: ${problem.message}.`, `beatDefaults.${key}`); continue; } }
    safe[key] = entry;
  }
  return safe as TasteSkillSpec['beatDefaults'];
}

type ValidationPalettes = { activeMode: 'light' | 'dark'; active: Partial<SkillVariableModePalette>; light?: Partial<SkillVariableModePalette>; dark?: Partial<SkillVariableModePalette> };
function validateLayer(value: unknown, id: string, path: string, issues: SkillImportIssue[], defaultKind?: string, defaultName = id, palettes?: ValidationPalettes): boolean {
  const raw = record(value);
  const prepare = (v: unknown, field = '', nestedPath = ''): unknown => {
    if (typeof v === 'string') {
      if (COLOR_FIELDS.has(field) && /^\{\{\s*[A-Za-z_][\w.-]*\s*\}\}$/.test(v)) {
        const token = skillPaletteToken(v);
        if (!token || !token.explicit && !PALETTE_KEYS.has(token.key)) return '#6366F1';
      }
      if (/^\{\{[^}]+\}\}$/.test(v)) {
        if (field === 'easing') return 'easeOut';
        if (field === 'values') return [32, 56, 78];
      }
      return v;
    }
    if (Array.isArray(v)) return v.map((entry, index) => prepare(entry, field, `${nestedPath}.${index}`));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([key, entry]) => [key, prepare(entry, key, nestedPath ? `${nestedPath}.${key}` : key)]));
    return v;
  };
  let valid = true;
  const active = palettes?.active;
  const resolved = resolveSkillPaletteTokens(raw, active, { path, invalidFallback: '#6366F1', onInvalid: (key, tokenPath) => {
    valid = false;
    issue(issues, 'error', 'palette-token', `${PALETTE_KEYS.has(key) ? 'Unresolved' : 'Unknown'} palette token "${key}" at ${tokenPath}. Valid keys: ${SKILL_PALETTE_KEYS.join(', ')}.`, tokenPath);
  } });
  const clones: Array<{ value: unknown; mode: string }> = [{ value: resolved, mode: palettes?.activeMode ?? 'active' }];
  if (palettes) for (const mode of ['light', 'dark'] as const) if (palettes[mode] && mode !== palettes.activeMode) clones.push({ value: resolveSkillPaletteTokens(raw, palettes[mode], { invalidFallback: '#6366F1' }), mode });
  for (const clone of clones) {
    const prepared = prepare(clone.value) as Record<string, unknown>;
    if (typeof prepared.groupId === 'string') prepared.groupId = prepared.groupId.slice(0, 64);
    const layer = stageLayerSchema.safeParse({ ...prepared, id: typeof raw.id === 'string' && raw.id ? raw.id : id, kind: raw.kind ?? defaultKind, name: raw.name ?? defaultName });
    if (!layer.success) {
      valid = false;
      for (const entry of layer.error.issues) {
        const label = clone.mode === palettes?.activeMode || !palettes ? '' : ` (${clone.mode} clone)`;
        issue(issues, 'error', 'layer-schema', `${path}${entry.path.length ? `.${entry.path.join('.')}` : ''}: ${entry.message}${label}.`, path);
      }
    }
  }
  return valid;
}

function validateGlobalLayers(value: unknown, issues: SkillImportIssue[], path: string, palettes?: ValidationPalettes): SkillChromeLayer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry, index) => {
    const metadata = globalLayerMetadataSchema.safeParse({ placement: record(entry).placement ?? 'aboveBeat', ...(record(entry).beatRange !== undefined ? { beatRange: record(entry).beatRange } : {}) });
    if (!metadata.success) for (const problem of metadata.error.issues) issue(issues, 'error', 'layer-schema', `${path}[${index}].${problem.path.join('.')}: ${problem.message}.`, path);
    return validateLayer(entry, `skill-chrome-${index + 1}`, `${path}[${index}]`, issues, 'text', undefined, palettes) && metadata.success;
  }) as SkillChromeLayer[];
}

function normalizeChrome(value: unknown, issues: SkillImportIssue[], palettes?: ValidationPalettes): SkillChrome | undefined {
  if (Array.isArray(value)) return validateGlobalLayers(value, issues, 'chrome', palettes) as SkillChrome;
  if (value && typeof value === 'object' && Array.isArray(record(value).globalLayers)) return { ...record(value), globalLayers: validateGlobalLayers(record(value).globalLayers, issues, 'chrome.globalLayers', palettes)! } as unknown as SkillChrome;
  return undefined;
}

function decodeRecipes(raw: unknown[], issues: SkillImportIssue[], label: string, palettes?: ValidationPalettes): SkillComponentRecipe[] {
  const output: SkillComponentRecipe[] = [];
  const seen = new Set<string>();
  const originals = new Map<string, SkillComponentRecipe>();
  for (const item of raw) {
    const parsed = recipeSchema.safeParse(item);
    if (!parsed.success) { issue(issues, 'error', 'component-schema', `${label} recipe is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}.`); continue; }
    const recipe = item as SkillComponentRecipe;
    const valid = recipe.layers.map((layer, index) => validateLayer(layer, `${recipe.id}-${index + 1}`, `${label}.${recipe.id}.layers[${index}]`, issues, undefined, skillRecipeLayerName(recipe.name ?? cleanName(recipe.id), index), palettes));
    if (valid.some((entry) => !entry)) continue;
    const prior = originals.get(recipe.id);
    if (prior && JSON.stringify(prior) === JSON.stringify(recipe)) continue;
    const id = uniqueId(recipe.id, seen, issues, label);
    if (!prior) originals.set(recipe.id, recipe);
    const next = { ...recipe, id, name: recipe.name ?? cleanName(id), description: recipe.description ?? '' } as SkillComponentRecipe;
    if (recipe.name === undefined) fallback(issues, `${label}.${id}.name`, next.name);
    if (recipe.description === undefined) fallback(issues, `${label}.${id}.description`, 'empty description');
    if (!recipe.layers.length) issue(issues, 'warning', 'component-empty', `Component ${id} has no authored layers; the empty recipe was preserved.`, id);
    recipeWarnings(next, issues);
    output.push(next);
  }
  return output;
}

function extractPackage(raw: unknown): { data: Record<string, unknown>; components: unknown[] | undefined } {
  const data = record(raw);
  const components = Array.isArray(raw) ? raw : Array.isArray(data.components) ? data.components : undefined;
  return { data: Array.isArray(raw) ? {} : data, components };
}

export interface SkillImportOptions { filename?: string; packageJson?: unknown; componentsJson?: unknown; markdown?: string }

/** Compile Markdown and/or a Skill v2 package; authored JSON wins, cheat-sheet synthesis is explicit. */
export function compileTasteSkillImport(options: SkillImportOptions): { skill: TasteSkillSpec; diagnostics: SkillImportDiagnostics } {
  const markdown = options.markdown ?? '';
  const parsed = parseSkillFrontmatterWithDiagnostics(markdown);
  const issues = [...parsed.issues];
  const pkg = extractPackage(options.packageJson);
  const external = extractPackage(options.componentsJson);
  const identity = (data: Record<string, unknown>) => typeof data.skillId === 'string' ? data.skillId : typeof data.id === 'string' ? data.id : undefined;
  const compareIdentity = (left: Record<string, unknown>, right: Record<string, unknown>, label: string) => {
    const shared = ['id', 'skillId'].filter((key) => typeof left[key] === 'string' && typeof right[key] === 'string');
    const key = shared.find((entry) => left[entry] !== right[entry]);
    const a = key ? left[key] : identity(left), b = key ? right[key] : identity(right);
    if (a && b && (key || !shared.length && a !== b)) issue(issues, 'error', 'package-identity', `${label} identity mismatch: ${a} and ${b}. Select files from the same Skill.`, 'skillId');
  };
  compareIdentity(parsed.data, external.data, 'Markdown and component kit');
  compareIdentity(pkg.data, external.data, 'Package');
  compareIdentity(parsed.data, pkg.data, 'Markdown and package');
  const version = (value: unknown) => String(value).trim().replace(/^v/i, '').replace(/(?:\.0+)+$/, '');
  const compareVersion = (left: Record<string, unknown>, right: Record<string, unknown>, label: string) => {
    if (left.skillVersion !== undefined && right.skillVersion !== undefined && version(left.skillVersion) !== version(right.skillVersion)) issue(issues, 'error', 'package-version', `${label} version mismatch: ${left.skillVersion} and ${right.skillVersion}.`, 'skillVersion');
  };
  compareVersion(pkg.data, external.data, 'Package');
  compareVersion(parsed.data, external.data, 'Markdown and component kit');
  compareVersion(parsed.data, pkg.data, 'Markdown and package');
  const embedded = parseBlocks(markdown, issues);
  const front = parsed.data;
  const data = { ...external.data, ...front, ...pkg.data };
  const { grid: _grid, beatDefaults: _beatDefaults, chrome: _chrome, globalLayers: _globalLayers, docPatch: _docPatch, rules: _rules, thingDefinitions: _thingDefinitions, ...skillData } = data;
  const embeddedPatch = embedded.patch;
  const patch = mergeRecords(record(data.docPatch), record(embeddedPatch.docPatch ?? (['renderMode', 'dimensionProfile', 'motionSignature', 'tasteSkillId', 'background', 'typography', 'brandKit', 'audio'].some((key) => embeddedPatch[key] !== undefined) ? embeddedPatch : undefined)));
  const rawRules = { ...record(data.rules), ...record(embeddedPatch.rules) };
  const title = markdown.match(/^#\s+(?:Taste Skill:\s*)?(.+)$/m)?.[1]?.trim();
  const name = text(data.name) ?? title ?? (options.filename ? options.filename.replace(/\.(md|markdown|txt|json)$/i, '').replace(/[-_]+/g, ' ') : 'Imported Taste Skill');
  if (!text(data.name)) fallback(issues, 'name', name);
  const authoredId = text(data.id) ?? text(data.skillId);
  const id = authoredId ?? slug(name);
  if (!authoredId) fallback(issues, 'id', id);
  if (!parsed.found && markdown) issue(issues, 'warning', 'frontmatter-missing', 'No top-of-file YAML frontmatter found; legacy Markdown/filename fallbacks are explicitly reported.');
  const rawModes = record(data.variableModes);
  const activeMode = rawModes.activeMode === 'light' || rawModes.activeMode === 'dark' ? rawModes.activeMode : 'dark';
  if (rawModes.activeMode !== 'light' && rawModes.activeMode !== 'dark') fallback(issues, 'variableModes.activeMode', activeMode);
  const authoredPalette = { ...record(data.tokens), ...record(data.palette) };
  if (data.tokens && !data.palette) issue(issues, 'info', 'tokens-alias', 'Frontmatter tokens → palette (legacy Skill v2 alias); authored values preserved.');
  if (data.tokens && data.palette) for (const [key, value] of Object.entries(record(data.tokens))) if (Object.prototype.hasOwnProperty.call(record(data.palette), key) && JSON.stringify(value) !== JSON.stringify(record(data.palette)[key])) issue(issues, 'warning', 'token-conflict', `Both palette.${key} and legacy tokens.${key} were authored with different values; palette.${key} wins and both are preserved in parsed tokens.`, `palette.${key}`);
  const darkInput = { ...record(rawModes.dark) }, lightInput = { ...record(rawModes.light) };
  const globalColors = Object.fromEntries(Object.entries(authoredPalette).filter(([k, v]) => k in PALETTE_DEFAULTS.dark && hex(v))) as Record<string, string>;
  const darkDefaults = { ...PALETTE_DEFAULTS.dark, ...(hex(globalColors.secondary) ? { secondary: globalColors.secondary } : {}), ...(activeMode === 'dark' || !Object.keys(darkInput).length && activeMode !== 'light' ? globalColors : {}) };
  const lightDefaults = { ...PALETTE_DEFAULTS.light, ...(hex(globalColors.secondary) ? { secondary: globalColors.secondary } : {}), ...(activeMode === 'light' ? globalColors : {}) };
  if (activeMode === 'light' && Object.keys(lightInput).length) for (const [key, value] of Object.entries(globalColors)) if (lightInput[key] === undefined) lightInput[key] = value;
  if (activeMode === 'dark' && Object.keys(darkInput).length) for (const [key, value] of Object.entries(globalColors)) if (darkInput[key] === undefined) darkInput[key] = value;
  if (hex(globalColors.secondary)) for (const [mode, raw, input] of [['light', rawModes.light, lightInput], ['dark', rawModes.dark, darkInput]] as const) {
    if (raw && input.secondary === undefined) {
      input.secondary = globalColors.secondary;
      issue(issues, 'info', 'secondary-inherited', `variableModes.${mode}.secondary inherited palette.secondary (${globalColors.secondary}); the mode did not provide a secondary color.`, `variableModes.${mode}.secondary`);
    }
  }
  if (!rawModes.light) issue(issues, 'warning', 'mode-missing', 'variableModes.light is missing; a deterministic light palette was synthesized. Authored dark/global colors were not swapped.', 'variableModes.light');
  if (!rawModes.dark) issue(issues, 'warning', 'mode-missing', 'variableModes.dark is missing; a deterministic dark palette was synthesized. Authored light/global colors were not swapped.', 'variableModes.dark');
  const variableModes: SkillVariableModes = { activeMode, light: resolveMode(Object.keys(lightInput).length ? lightInput : rawModes.light, lightDefaults, 'variableModes.light', issues), dark: resolveMode(Object.keys(darkInput).length ? darkInput : rawModes.dark, darkDefaults, 'variableModes.dark', issues) };
  if (Object.keys(authoredPalette).length === 0) issue(issues, 'warning', 'palette-missing', 'palette is missing; deterministic colors were selected from the active mode or defaults.');
  // Legacy prose hex scraping is allowed only when no palette and no mode tokens were authored.
  const legacyHexes = !Object.keys(authoredPalette).length && !Object.keys(rawModes).length ? [...new Set(markdown.match(/#[\da-fA-F]{6}\b/g) ?? [])] : [];
  if (legacyHexes.length) {
    const keys = ['surface', 'card', 'ink', 'accent', 'secondary'] as const;
    legacyHexes.slice(0, keys.length).forEach((v, i) => { authoredPalette[keys[i]] = v; });
    issue(issues, 'warning', 'legacy-hex', `Legacy Markdown hex-scrub fallback used ${legacyHexes.slice(0, keys.length).join(', ')} in surface/card/ink/accent/secondary order. Authored YAML, when present, always wins.`);
    for (const key of keys) if (authoredPalette[key]) { variableModes.dark[key] = authoredPalette[key] as string; }
  }
  const palette = resolvePalette(authoredPalette, variableModes, issues);
  const validationPalette = (mode: 'light' | 'dark'): Partial<SkillVariableModePalette> => ({
    ...palette, ...variableModes[mode],
    inkDark: hex(variableModes[mode].inkDark) ?? hex(palette.inkDark) ?? hex(variableModes.light.inkDark) ?? variableModes.light.ink,
    inkLight: hex(variableModes[mode].inkLight) ?? hex(palette.inkLight) ?? hex(variableModes.dark.inkLight) ?? variableModes.dark.ink,
  });
  const validationPalettes: ValidationPalettes = { activeMode, active: validationPalette(activeMode), light: validationPalette('light'), dark: validationPalette('dark') };
  const rawFonts = record(data.fontPairing);
  const fonts = { ...rawFonts, display: text(rawFonts.display) ?? 'Space Grotesk', body: text(rawFonts.body) ?? 'Inter', mono: text(rawFonts.mono) ?? 'JetBrains Mono' };
  for (const key of ['display', 'body', 'mono'] as const) if (!text(rawFonts[key])) fallback(issues, `fontPairing.${key}`, fonts[key]);
  const rawMotion = record(data.motionSignature);
  const entrance = text(rawMotion.entrance) && layerEntranceSchema.options.includes(rawMotion.entrance as never) ? rawMotion.entrance as string : 'wordBlurRise';
  if (entrance !== rawMotion.entrance) fallback(issues, 'motionSignature.entrance', entrance);
  const transitionOut = text(rawMotion.transitionOut) && transitionPresetSchema.options.includes(rawMotion.transitionOut as never) ? rawMotion.transitionOut as string : 'blurCrossfade';
  if (transitionOut !== rawMotion.transitionOut) fallback(issues, 'motionSignature.transitionOut', transitionOut);
  const staggerValue = number(rawMotion.staggerSec) ?? number(rawMotion.staggerStepSec);
  if (rawMotion.staggerSec === undefined && rawMotion.staggerStepSec !== undefined) issue(issues, 'info', 'stagger-alias', 'motionSignature.staggerStepSec → staggerSec (legacy Skill v2 alias); authored value preserved.');
  const staggerSec = staggerValue === undefined ? 0.07 : Math.min(1.5, Math.max(0, staggerValue));
  if (staggerValue === undefined || staggerSec !== staggerValue) fallback(issues, 'motionSignature.staggerSec', staggerSec);
  const profile = data.dimensionProfile === '2d' || data.dimensionProfile === '2d+3d' || data.dimensionProfile === '3d' ? data.dimensionProfile : /\b(2d\+3d|3d|three\.js|shader|pbr|mesh)\b/i.test(markdown) ? '2d+3d' : '2d';
  if (profile !== data.dimensionProfile) fallback(issues, 'dimensionProfile', profile);
  const rawDna = { ...record(data.motionDna) };
  if (rawDna.staggerCadenceMs === undefined && number(rawDna.staggerStepSec) !== undefined) { rawDna.staggerCadenceMs = number(rawDna.staggerStepSec)! * 1000; issue(issues, 'info', 'dna-stagger-alias', 'motionDna.staggerStepSec → staggerCadenceMs (seconds × 1000); authored cadence preserved.'); }
  const defaultAxes = profile === '2d' ? ['x', 'y'] : ['x', 'y', 'z'];
  const boundedDna = (key: string, min: number, max: number, d: number): number => { const n = number(rawDna[key]); const v = n === undefined ? d : Math.min(max, Math.max(min, n)); if (n === undefined || v !== n) fallback(issues, `motionDna.${key}`, v); return v; };
  const motionDna = { ...rawDna, easingFamily: text(rawDna.easingFamily) ?? 'cubic-bezier(0.22, 1, 0.36, 1)', staggerCadenceMs: boundedDna('staggerCadenceMs', 0, 1000, 70), overshootRatio: boundedDna('overshootRatio', 0, 1, 0.06), velocityPeak: boundedDna('velocityPeak', 0, 10, 1.65), spatialAxes: strings(rawDna.spatialAxes) ?? defaultAxes };
  for (const key of ['easingFamily', 'spatialAxes'] as const) if (!rawDna[key]) fallback(issues, `motionDna.${key}`, motionDna[key]);
  const tagline = text(data.tagline) ?? text(data.description) ?? 'Imported custom Taste Skill from Markdown specification.';
  if (!text(data.tagline) && !text(data.description)) fallback(issues, 'tagline', tagline);
  const category = text(data.category) ?? 'custom';
  if (!text(data.category)) fallback(issues, 'category', category);
  const autoinvoke = typeof data.autoinvoke === 'boolean' ? data.autoinvoke : false;
  if (typeof data.autoinvoke !== 'boolean') fallback(issues, 'autoinvoke', autoinvoke);
  const rawDials = record(data.tasteDials);
  const tasteDials = { ...rawDials, motionIntensity: number(rawDials.motionIntensity) ?? 68, visualDensity: number(rawDials.visualDensity) ?? 58, spatialVariance: number(rawDials.spatialVariance) ?? 45 };
  const authoredBans = strings(data.antiSlopBans);
  const bans = authoredBans ?? antiSlop(markdown);
  const defaultBans = ['Follow imported SKILL.md rules strictly', 'Maintain consistent typography and spacing rhythm'];
  if (!authoredBans && !bans.length) fallback(issues, 'antiSlopBans', defaultBans);
  const beatDefaults = normalizeBeatDefaults(embeddedPatch.beatDefaults ?? data.beatDefaults, issues);
  const chrome = normalizeChrome(embeddedPatch.chrome ?? data.chrome, issues, validationPalettes);
  const globalRaw = embeddedPatch.globalLayers ?? data.globalLayers ?? patch.globalLayers;
  const globalLayers = validateGlobalLayers(globalRaw, issues, 'globalLayers', validationPalettes);
  const rawDefinitions = embeddedPatch.thingDefinitions ?? data.thingDefinitions ?? patch.thingDefinitions;
  const definitions: NonNullable<TasteSkillSpec['thingDefinitions']> = [];
  if (rawDefinitions !== undefined) {
    if (!Array.isArray(rawDefinitions)) issue(issues, 'error', 'thing-definition', 'thingDefinitions must be an array.', 'thingDefinitions');
    else rawDefinitions.forEach((entry, index) => { const parsed = thingDefinitionSchema.safeParse(entry); if (parsed.success) definitions.push(entry as NonNullable<TasteSkillSpec['thingDefinitions']>[number]); else for (const problem of parsed.error.issues) issue(issues, 'error', 'thing-definition', `thingDefinitions[${index}].${problem.path.join('.')}: ${problem.message}.`, 'thingDefinitions'); });
  }
  const gridRaw = embeddedPatch.grid ?? data.grid;
  let grid: TasteSkillSpec['grid'];
  if (gridRaw !== undefined) { const parsedGrid = gridSchema.safeParse(gridRaw); if (parsedGrid.success) grid = parsedGrid.data as TasteSkillSpec['grid']; else for (const entry of parsedGrid.error.issues) issue(issues, 'error', 'grid-schema', `grid.${entry.path.join('.') || '(root)'}: ${entry.message}.`, 'grid'); }
  const authored = decodeRecipes([...(external.components ?? []), ...(pkg.components ?? []), ...embedded.components], issues, 'authored JSON', validationPalettes);
  const byId = new Map<string, SkillComponentRecipe>();
  for (const recipe of authored) if (!byId.has(recipe.id)) byId.set(recipe.id, recipe);
  const cheat = cheatSheet(markdown);
  const components: SkillComponentRecipe[] = [...byId.values()];
  const preliminary: TasteSkillSpec = {
    ...skillData, id, skillId: text(data.skillId) ?? id, ...(text(data.skillVersion) || typeof data.skillVersion === 'number' ? { skillVersion: typeof data.skillVersion === 'number' ? data.skillVersion === 2 ? '2.0' : String(data.skillVersion) : data.skillVersion as string } : {}), name, tagline, ...(text(data.visualThesis) ? { visualThesis: text(data.visualThesis) } : {}), dimensionProfile: profile as DimensionProfile, category, autoinvoke,
    keywords: strings(data.keywords) ?? [slug(name), 'imported', 'custom'], fontPairing: fonts as TasteSkillSpec['fontPairing'],
    motionSignature: { entrance, easing: resolveEasing(rawMotion.easing, issues), transitionOut, staggerSec, ...Object.fromEntries(Object.entries(rawMotion).filter(([key]) => !['entrance', 'easing', 'transitionOut', 'staggerSec'].includes(key))) },
    motionDna: motionDna as TasteSkillSpec['motionDna'], tasteDials: tasteDials as TasteSkillSpec['tasteDials'], palette, variableModes,
    backgroundPreset: text(data.backgroundPreset) ?? text(patch.background && record(patch.background).preset) ?? (profile === '2d' ? 'swissHairlineGrid' : 'flutedGlassRefraction'),
    stageMood: text(data.stageMood) ?? text(patch.background && record(patch.background).stageMood) ?? 'obsidianInk',
    antiSlopBans: authoredBans || bans.length ? bans : defaultBans, components,
    ...(Object.keys(patch).length ? { docPatch: patch } : {}), ...(beatDefaults ? { beatDefaults } : {}), ...(chrome ? { chrome } : {}), ...(globalLayers ? { globalLayers } : {}), ...(definitions.length ? { thingDefinitions: definitions } : {}),
    ...(Object.keys(rawRules).length ? { rules: rawRules as TasteSkillSpec['rules'] } : {}),
    ...(grid ? { grid } : {}), ...Object.fromEntries(['plates', 'copyRules', 'goldenExemplar', 'variationKnobs'].filter((key) => embeddedPatch[key] !== undefined || data[key] !== undefined).map((key) => [key, embeddedPatch[key] ?? data[key]])),
    skillMarkdown: markdown, source: ['builtin', 'imported-md', 'imported-openui', 'extracted', 'customized'].includes(String(data.source)) ? data.source as TasteSkillSpec['source'] : 'imported-md', starred: typeof data.starred === 'boolean' ? data.starred : true,
  };
  const authoredIds = new Set(components.map((c) => c.id));
  const known = new Set(authoredIds);
  let synthesized = 0, fallbackCount = 0;
  const radius = number(data.radiusPx) ?? number(data.cornerRadius) ?? number(record(data.radii).card);
  const radiusLimit = number(rawRules.maxRadiusPx);
  if (rawRules.maxRadiusPx !== undefined && radiusLimit === undefined) issue(issues, 'warning', 'radius-clamp', 'rules.maxRadiusPx must be a finite number; synthesized components ignore that limit.', 'rules.maxRadiusPx');
  if (radiusLimit !== undefined && (radiusLimit < 0 || radiusLimit > 999)) issue(issues, 'warning', 'radius-clamp', `rules.maxRadiusPx ${radiusLimit} exceeds the supported 0–999 range; synthesized components use a bounded radius.`, 'rules.maxRadiusPx');
  if (radius !== undefined && (radius < 0 || radius > Math.min(999, radiusLimit ?? 999))) issue(issues, 'warning', 'radius-clamp', `Authored radius ${radius}px exceeds the supported range; synthesized components use ${Math.max(0, Math.min(999, radiusLimit ?? 999, radius))}px. The authored radius is preserved.`, 'radiusPx');
  for (const entry of cheat) {
    if (authoredIds.has(entry.id)) continue;
    const id = uniqueId(entry.id, known, issues, 'component');
    components.push(synthesize({ ...entry, id }, preliminary, issues, radius)); synthesized++;
    issue(issues, 'warning', 'component-synthesis', `Synthesized component "${entry.id}" from the Component Cheat-Sheet; no authored JSON recipe was supplied.`, entry.id);
  }
  if (!components.length && !cheat.length && !embedded.componentsPresent && !pkg.components && !external.components) {
    for (const entry of FALLBACK_CHEAT) {
      const fallbackId = `${id}-${entry.id}`;
      components.push(synthesize({ id: fallbackId, name: cleanName(entry.id), category: entry.category, description: `Bounded ${entry.category} fallback for ${name}.`, slots: entry.slots }, preliminary, issues, radius)); fallbackCount++;
      issue(issues, 'warning', 'component-fallback', `Fallback: synthesized standard component "${fallbackId}" because no component JSON or Component Cheat-Sheet entries were present.`, fallbackId);
    }
  }
  const resolvedThing = (id: string) => definitions.some((entry) => record(entry).id === id);
  for (const recipe of components) for (const layer of recipe.layers) if (layer.kind === 'model3d' && !layer.assembly3d && layer.thingInstance?.thingId && !resolvedThing(layer.thingInstance.thingId)) issue(issues, 'warning', 'thing-dependency', `Component ${recipe.id} references Thing ${layer.thingInstance.thingId}; a matching definition must exist in the destination project.`, recipe.id);
  if (profile !== '2d' && !components.some((c) => c.layers.some((l) => l.kind === 'model3d' && (['CustomGlb', 'Primitive3D', 'VoxelSwarm3D', 'Extrude3D', 'Sheet3D', 'Lathe3D', 'Tube3D', 'CSG3D', 'Text3D', 'Asset3D', 'Scene3D', 'Group3D', 'ShaderStage3D'].includes(l.assembly3d ?? '') || l.thingInstance?.thingId && resolvedThing(l.thingInstance.thingId))))) {
    const propId = `${id}-3d-prop`;
    const unique = uniqueId(propId, known, issues, 'component');
    components.push(synthesize({ id: unique, name: '3D Prop', category: '3d', description: 'Bounded procedural 3D prop for the hybrid dimension profile.', slots: [] }, preliminary, issues, radius)); fallbackCount++;
    issue(issues, 'warning', 'component-3d-fallback', `Fallback: synthesized ${unique} (bounded model3d) because ${profile} requires a 3D component.`, unique);
  }
  if (!Object.keys(patch).length) issue(issues, 'warning', 'doc-patch-missing', 'No authored docPatch was supplied; document settings were left to the existing film/defaults.');
  if (!beatDefaults) issue(issues, 'warning', 'beat-defaults-missing', 'No authored beatDefaults were supplied; the motion signature is retained and beat settings were left to existing defaults.');
  if (!chrome && !globalLayers) issue(issues, 'warning', 'chrome-missing', 'No authored chrome.globalLayers were supplied; no global chrome was synthesized.');
  const contrast = contrastDiagnostics(preliminary, issues);
  const diagnostics: SkillImportDiagnostics = {
    frontmatterFound: parsed.found, frontmatter: parsed.raw, parsedTokens: { ...external.data, ...front, ...pkg.data }, tokens: { ...external.data, ...front, ...pkg.data },
    authoredJson: authored.length, synthesizedFromCheatSheet: synthesized, componentCounts: { authoredJson: authored.length, synthesizedFromCheatSheet: synthesized, fallback: fallbackCount },
    warnings: issues.filter((i) => i.severity !== 'error').map((i) => i.message), notices: issues.filter((i) => i.severity === 'info').map((i) => i.message), errors: issues.filter((i) => i.severity === 'error').map((i) => i.message), issues,
    ...contrast, collisions: issues.filter((i) => i.code === 'id-collision').map((i) => i.message),
  };
  const skillMarkdown = markdown ? /AI Component Extensibility Rule/i.test(markdown) ? markdown : `${markdown}\n\n${SKILL_IMPORT_EXTENSIBILITY}` : text(data.skillMarkdown) ?? '';
  return { skill: { ...preliminary, skillMarkdown, diagnostics, ...(typeof data.updatedAt === 'number' ? { updatedAt: data.updatedAt } : {}) }, diagnostics };
}

export function importMarkdownSkillWithDiagnostics(markdown: string, filename?: string): { skill: TasteSkillSpec; diagnostics: SkillImportDiagnostics } {
  return compileTasteSkillImport({ markdown, filename });
}

export function importSkillJson(primary: unknown, componentsJson?: unknown, markdown?: string): TasteSkillSpec {
  return compileTasteSkillImport({ packageJson: primary, componentsJson, markdown }).skill;
}

export function exportSkillPackage(skill: TasteSkillSpec): { skillJson: Record<string, unknown>; componentsJson: Record<string, unknown> } {
  const { diagnostics: _diagnostics, ...rest } = skill;
  const skillJson = { ...rest, skillId: skill.skillId ?? skill.id };
  const componentsJson = { id: skill.id, skillId: skill.skillId ?? skill.id, ...(skill.skillVersion ? { skillVersion: skill.skillVersion } : {}), name: skill.name, tagline: skill.tagline, ...(skill.visualThesis ? { visualThesis: skill.visualThesis } : {}), dimensionProfile: skill.dimensionProfile, category: skill.category, autoinvoke: skill.autoinvoke, keywords: skill.keywords, antiSlopBans: skill.antiSlopBans, backgroundPreset: skill.backgroundPreset, stageMood: skill.stageMood, palette: skill.palette, variableModes: skill.variableModes, ...(skill.tokens ? { tokens: skill.tokens } : {}), ...(skill.radiusPx !== undefined ? { radiusPx: skill.radiusPx } : {}), ...(skill.cornerRadius !== undefined ? { cornerRadius: skill.cornerRadius } : {}), ...(skill.radii ? { radii: skill.radii } : {}), fontPairing: skill.fontPairing, motionSignature: skill.motionSignature, motionDna: skill.motionDna, tasteDials: skill.tasteDials, components: skill.components, ...(skill.docPatch ? { docPatch: skill.docPatch } : {}), ...(skill.beatDefaults ? { beatDefaults: skill.beatDefaults } : {}), ...(skill.chrome ? { chrome: skill.chrome } : {}), ...(skill.globalLayers ? { globalLayers: skill.globalLayers } : {}), ...(skill.thingDefinitions ? { thingDefinitions: skill.thingDefinitions } : {}), ...(skill.grid ? { grid: skill.grid } : {}), ...(skill.plates ? { plates: skill.plates } : {}), ...(skill.rules ? { rules: skill.rules } : {}), ...(skill.copyRules ? { copyRules: skill.copyRules } : {}), ...(skill.goldenExemplar ? { goldenExemplar: skill.goldenExemplar } : {}), ...(skill.variationKnobs ? { variationKnobs: skill.variationKnobs } : {}) };
  return { skillJson, componentsJson };
}

export function isSkillPackageJson(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0 && value.every((v) => record(v).id && record(v).category && Array.isArray(record(v).layers));
  const data = record(value);
  if (data.openuiTheme && !data.skillVersion && !data.skillId && !data.motionSignature && !data.docPatch && !data.beatDefaults && !data.chrome && !data.dimensionProfile && !data.palette && !data.variableModes) return false;
  return Boolean(data.skillVersion || data.skillId || data.motionSignature || data.docPatch || data.beatDefaults || data.chrome || (data.id && (Array.isArray(data.components) || data.name || data.dimensionProfile || data.palette || data.variableModes)));
}

export { getSkillChromeLayers } from './skillChrome';

// v0.14.0 (G1): register the deflate encoder with tasteSkillsRegistry so the
// compact markdown branch works wherever the import runtime is loaded, while
// the registry entry graph stays free of fflate.
import { registerRecipeEncoder } from './tasteSkillsRegistry';
registerRecipeEncoder(encodeSkillRecipes);

/** Markdown import is a deterministic, diagnostics-first Skill v2 compiler (moved from tasteSkillsRegistry, v0.14.0 G1). */
export function importMarkdownSkill(markdown: string, filename?: string): import('./tasteSkillTypes').TasteSkillSpec {
  return compileTasteSkillImport({ markdown, filename }).skill;
}
