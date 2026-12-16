import { CORE_SCHEMA, load } from 'js-yaml';
import { z } from 'zod/v3';
import { layerEntranceSchema, transitionPresetSchema, type StageLayer } from '../types/motionDoc';
import type {
  DimensionProfile, SkillChrome, SkillChromeLayer, SkillComponentRecipe, SkillContrastCheck,
  SkillContrastPair, SkillImportDiagnostics, SkillImportIssue, SkillRecipeLayer, SkillVariableModePalette,
  SkillVariableModes, TasteSkillSpec,
} from './tasteSkillTypes';
import { pickReadableInk, wcagContrastRatio } from './wcagContrast';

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
  category: z.string().min(1).optional(), autoinvoke: z.boolean().optional(), tagline: z.string().optional(),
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

const EASINGS = new Set(['auto', 'linear', 'easeIn', 'easeOut', 'easeInOut', 'springGentle', 'springBouncy', 'overshootSnap', 'elasticBounce']);
const EASING_ALIASES: Record<string, string> = { easeOutExpo: 'easeOut', expoOut: 'easeOut', easeOutQuint: 'easeOut', quintOut: 'easeOut', easeInExpo: 'easeIn', expoIn: 'easeIn', easeInOutExpo: 'easeInOut', expoInOut: 'easeInOut', quintInOut: 'easeInOut', easeInOutQuint: 'easeInOut' };
const HEX = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i;
const SLOT = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;
const RESERVED = new Set(['beat.index', 'beat.total', 'beat.sectionLabel']);
const COLOR_FIELDS = new Set(['color', 'secondaryColor', 'primaryColor', 'customColor', 'primitiveColor', 'emissiveColor', 'fill', 'borderColor', 'widgetBgColor', 'widgetBorderColor', 'itemColors', 'particlePalette', 'cursorColor', 'envBounceColor', 'sheenColor']);
const PALETTE_KEYS = new Set(['surface', 'card', 'ink', 'mutedInk', 'border', 'accent', 'secondary', 'inkDark', 'inkLight']);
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
function text(value: unknown): string | undefined { return typeof value === 'string' && value.trim() ? value : undefined; }
function hex(value: unknown): string | undefined { return typeof value === 'string' && HEX.test(value) ? value : undefined; }
function number(value: unknown): number | undefined { return typeof value === 'number' && Number.isFinite(value) ? value : undefined; }
function strings(value: unknown): string[] | undefined { return Array.isArray(value) && value.every((v) => typeof v === 'string') ? value as string[] : undefined; }
function slug(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'imported-skill'; }
function cleanName(id: string): string {
  return id.replace(/[_-]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/\s+/).filter(Boolean).map((part) => /^(hud|cta|ui|ux|3d|2d|kpi|api)$/i.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}
function issue(issues: SkillImportIssue[], severity: SkillImportIssue['severity'], code: string, message: string, path?: string): void {
  if (!issues.some((i) => i.code === code && i.message === message && i.path === path)) issues.push({ severity, code, message, ...(path ? { path } : {}) });
}
function fallback(issues: SkillImportIssue[], path: string, value: unknown): void {
  issue(issues, 'warning', 'fallback', `Fallback: ${path} was missing or invalid; using ${typeof value === 'string' ? value : JSON.stringify(value)}.`, path);
}

export function collectSkillSlotTokens(value: unknown): string[] {
  const found = new Set<string>();
  const visit = (v: unknown, field = ''): void => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(SLOT)) {
        if (!RESERVED.has(m[1]) && !/^(?:palette|skill|tokens)\./.test(m[1]) && !(COLOR_FIELDS.has(field) && PALETTE_KEYS.has(m[1]))) found.add(m[1]);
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

export function getSkillChromeLayers(chrome?: SkillChrome): SkillChromeLayer[] {
  if (Array.isArray(chrome)) return chrome;
  return chrome && typeof chrome === 'object' && Array.isArray((chrome as unknown as { globalLayers?: unknown }).globalLayers) ? (chrome as unknown as { globalLayers: SkillChromeLayer[] }).globalLayers : [];
}

function fencedBlocks(markdown: string): Record<string, unknown[]> {
  const blocks: Record<string, unknown[]> = { 'skill-components': [], 'skill-doc-patch': [] };
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/^[ \t]*(`{3,}|~{3,})[ \t]*(?:json[ \t]+)?(skill-components|skill-doc-patch)[ \t]*$/i);
    if (!open) continue;
    const marker = open[1], kind = open[2].toLowerCase();
    const content: string[] = [];
    for (i++; i < lines.length && !new RegExp(`^[ \\t]*${marker[0]}{${marker.length},}[ \\t]*$`).test(lines[i]); i++) content.push(lines[i]);
    blocks[kind].push(content.join('\n'));
  }
  return blocks;
}

function parseBlocks(markdown: string, issues: SkillImportIssue[]): { components: unknown[]; componentsPresent: boolean; patch: Record<string, unknown>; patchPresent: boolean } {
  const fences = fencedBlocks(markdown);
  const components: unknown[] = [];
  let componentsPresent = false;
  for (const source of fences['skill-components']) {
    componentsPresent = true;
    try {
      const parsed = JSON.parse(String(source));
      if (Array.isArray(parsed)) components.push(...parsed);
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
      else patch = { ...patch, ...parsed };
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
  if (EASING_ALIASES[value]) {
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

function contrastDiagnostics(skill: Pick<TasteSkillSpec, 'palette' | 'variableModes' | 'docPatch'>, issues: SkillImportIssue[]): Pick<SkillImportDiagnostics, 'contrast' | 'contrastChecks'> {
  const modes = skill.variableModes!;
  const contrast = {} as SkillImportDiagnostics['contrast'];
  const checks: SkillContrastCheck[] = [];
  for (const mode of ['light', 'dark'] as const) {
    const pal = modes[mode];
    const ctaInk = pickReadableInk(pal.accent, ...inkPair(skill));
    const pairs: Array<[SkillContrastPair, string, string]> = [
      ['inkOnSurface', pal.ink, pal.surface], ['inkOnCard', pal.ink, pal.card], ['mutedInkOnCard', pal.mutedInk ?? pal.ink, pal.card],
      ['autoCtaInkOnAccent', ctaInk, pal.accent], ['accentOnSurface', pal.accent, pal.surface],
    ];
    const values = { ctaInk } as SkillImportDiagnostics['contrast'][typeof mode];
    for (const [pair, foreground, background] of pairs) {
      const ratio = wcagContrastRatio(foreground, background);
      values[pair] = ratio;
      checks.push({ mode, pair, foreground, background, ratio, minimum: 4.5, passes: ratio >= 4.5 });
      if (ratio < 4.5) issue(issues, 'warning', 'contrast', `WCAG: ${mode} ${pair} is ${ratio.toFixed(2)}:1 (${foreground} on ${background}); below 4.5:1. Authored colors were not swapped.`, `${mode}.${pair}`);
    }
    Object.defineProperties(values, {
      inkSurface: { value: values.inkOnSurface }, inkCard: { value: values.inkOnCard }, mutedInkCard: { value: values.mutedInkOnCard },
      ctaInkAccent: { value: values.autoCtaInkOnAccent }, accentSurface: { value: values.accentOnSurface },
    });
    contrast[mode] = values;
  }
  return { contrast, contrastChecks: checks };
}

function motionFor(skill: TasteSkillSpec, category: string, metric = false): Pick<StageLayer, 'entrance' | 'easing'> & { countUp?: boolean } {
  const entrance = skill.motionSignature.entrance as StageLayer['entrance'];
  const easing = skill.motionSignature.easing as StageLayer['easing'];
  const bans = [...(skill.rules?.forbiddenEntrances ?? []), ...skill.antiSlopBans];
  const springBanned = bans.some((b) => /popSpring|springGentle|bounce|\bsprings?\b/i.test(b));
  return category === 'hud' && metric && !springBanned ? { entrance: 'popSpring', easing: 'springGentle', countUp: true } : { entrance, easing, ...(category === 'hud' && metric ? { countUp: true } : {}) };
}

function synthesize(entry: { id: string; name: string; category: string; description: string; slots?: string[] }, skill: TasteSkillSpec, issues: SkillImportIssue[], radius?: number): SkillComponentRecipe {
  const palette = skill.palette;
  const ruleRadius = typeof skill.rules?.maxRadiusPx === 'number' ? skill.rules.maxRadiusPx : undefined;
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
    delaySec: Number((index * skill.motionSignature.staggerSec).toFixed(3)), ...spec,
  });
  const add = (spec: SkillRecipeLayer, metric = false) => { layers.push(layer(spec, layers.length, metric)); };
  const solid = (value: string) => ({ kind: 'solid' as const, color: value, opacity: 1, secondaryColor: value, angleDeg: 0 });
  const none = { kind: 'none' as const, color: '#FFFFFF', secondaryColor: '#FFFFFF', angleDeg: 0, opacity: 1 };
  const vector = (name: string, x: number, y: number, widthPct: number, heightScale: number, fill: string, border?: string, corner = baseRadius): SkillRecipeLayer => ({ kind: 'vector', name, vectorPrimitive: corner > 0 ? 'roundedRectangle' : 'rectangle', vectorCornerRadius: Math.min(50, corner), vectorFill: solid(fill), ...(border ? { vectorStroke: solid(border), vectorStrokeWidth: 1 } : { vectorStroke: none }), x, y, widthPct, heightScale, fillMode: 'solid' });
  const txt = (name: string, slot: string | undefined, x: number, y: number, widthPct: number, fontSizeMu: number, opts: SkillRecipeLayer = {}): SkillRecipeLayer => ({ kind: 'text', name, text: token(slot), textRole: 'title', x, y, widthPct, fontSizeMu, align: 'left', colorTone: 'custom', customColor: palette.ink, ...opts });
  let previewBg = palette.card;
  let previewFillToken: SkillComponentRecipe['previewFillToken'] = 'card';
  let previewInk = pickReadableInk(previewBg, ...inkPair(skill));
  switch (entry.category) {
    case 'text': {
      previewBg = palette.surface; previewFillToken = 'surface'; previewInk = pickReadableInk(previewBg, ...inkPair(skill));
      const kicker = find([/^kicker$|^eyebrow$|^tag$/i]);
      const headline = find([/^headline$|^title$|^heading$|^text$/i]) ?? slots.find((s) => s !== kicker);
      add(txt('Kicker', kicker, -1, -8, 68, 2.8, { text: token(kicker) ?? '', textRole: 'monoLabel', colorTone: 'custom', customColor: palette.secondary, fontWeight: 700 }));
      add(txt('Headline', headline, 0, 0, 78, 6.6, { text: token(headline) ?? entry.name, textRole: 'hero', fontWeight: 800 }));
      add({ ...vector('Rule', 0, 9, 62, 0.1, palette.accent), vectorPrimitive: 'line', vectorStroke: solid(palette.accent), vectorFill: none, vectorStrokeWidth: 2 });
      break;
    }
    case 'card': {
      const badge = find([/^badge$|^tag$|^kicker$|^index$/i]);
      const title = find([/^title$|^headline$|^heading$|^text$/i]) ?? slots.find((s) => s !== badge);
      const body = find([/^body$|^caption$|^description$|^subtitle$|^message$/i]) ?? slots.find((s) => s !== badge && s !== title);
      add(vector('Card frame', 0, 0, 70, 0.62, palette.card, palette.border, baseRadius));
      add(txt('Badge', badge, -3, -8, 56, 2.8, { text: token(badge) ?? '', textRole: 'monoLabel', fontWeight: 700, colorTone: 'custom', customColor: palette.secondary }));
      add(txt('Title', title, -3, badge ? -1 : -4, 56, 4.2, { text: token(title) ?? entry.name, fontWeight: 700, customColor: previewInk }));
      add(txt('Body', body, -3, 7, 56, 2.8, { text: token(body) ?? '', textRole: 'caption', colorTone: 'custom', customColor: palette.mutedInk, fontWeight: 500 }));
      break;
    }
    case 'callout': {
      const label = find([/^label$|^text$|^title$|^message$|^callout$/i]) ?? slots[0];
      previewBg = palette.card;
      previewInk = pickReadableInk(previewBg, ...inkPair(skill));
      add(vector('Callout box', 0, 0, 58, 0.2, previewBg, palette.border, baseRadius));
      add(vector('Accent bar', -25, 0, 2, 0.2, palette.accent, undefined, 0));
      add(txt('Callout label', label, 2, 0, 48, 3.2, { text: token(label) ?? entry.name, textRole: 'monoLabel', customColor: previewInk, fontWeight: 700 }));
      break;
    }
    case 'hud': {
      const value = find([/^value$|^metric$|^stat$|^number$/i]) ?? slots[0];
      const label = find([/^label$|^caption$|^unit$|^title$/i]) ?? slots.find((s) => s !== value);
      add({ kind: 'metric', name: 'Metric', metricValue: token(value) ?? '0', metricLabel: token(label) ?? entry.name, fontSizeMu: 10.5, widthPct: 62, align: 'left', colorTone: 'custom', customColor: palette.ink, countUp: true }, true);
      break;
    }
    case 'control': {
      const label = find([/^cta$|^label$|^text$|^title$|^action$/i]) ?? slots[0];
      const filled = isCta || !isChip;
      if (filled) { previewBg = palette.accent; previewFillToken = 'accent'; previewInk = pickReadableInk(previewBg, ...inkPair(skill)); }
      else { previewBg = palette.card; previewInk = pickReadableInk(previewBg, ...inkPair(skill)); }
      const radiusPx = cap(isChip && !isCta ? 999 : baseRadius);
      add({ kind: 'text', name: isCta ? 'CTA' : 'Chip', text: token(label) ?? entry.name, textRole: isCta ? 'title' : 'monoLabel', align: isCta ? 'center' : 'left', widthPct: isCta ? 42 : 34, fontSizeMu: isCta ? 4.2 : 2.8, fontWeight: 700, colorTone: 'custom', customColor: previewInk, boxStyle: { fill: previewBg, borderColor: palette.border, borderWidthPx: 1, radiusPx, paddingXMu: isCta ? 1.6 : 1.4, paddingYMu: isCta ? 0.8 : 0.7, hugContent: true } });
      break;
    }
    case 'surface': {
      const title = find([/^title$|^heading$|^headline$|^caption$|^label$/i]);
      const items = slots.filter((s) => /item|label|series|name/i.test(s) && s !== title);
      const values = find([/^values?$|^data$/i]);
      add({ kind: 'widget', name: 'Chart', widgetKind: 'BarGrowth', widgetTitle: token(title) ?? entry.name, widgetCornerRadius: Math.min(48, baseRadius), widgetBgColor: palette.card, widgetBorderColor: palette.border, widgetPadding: 14, widgetBorderOpacity: 1, cardChrome: 'solid', widthPct: 78, widgetData: { ...(items.length ? { items: items.map((s) => token(s)!) } : {}), ...(values ? { primaryText: token(values) } : {}), itemColors: [palette.accent, palette.secondary, palette.ink], values: [32, 56, 78] } });
      break;
    }
    case '3d': {
      const swarm = /swarm|particle|voxel/i.test(`${entry.id} ${entry.name} ${entry.description}`);
      const color = find([/^color$|^primaryColor$|^accentColor$/i]);
      add({ kind: 'model3d', name: swarm ? 'Voxel Swarm' : '3D prop', assembly3d: swarm ? 'VoxelSwarm3D' : 'Primitive3D', ...(swarm ? { swarmFormation: 'vortex', particleCount: 120, particleShape3d: 'cube', particlePalette: [token(color) ?? palette.accent, palette.secondary] } : { primitiveShape: 'torusKnot', primitiveColor: token(color) ?? palette.accent, material3d: 'glossyVinylToy', pbr: { roughness: 0.28, metalness: 0.35 } }), renderPlane: 'above2d', widthPct: 42, heightScale: 1, rot3dX: 12, rot3dY: -18, spinSpeed: 0 });
      break;
    }
    default:
      issue(issues, 'warning', 'component-category', `Component ${entry.id} has unrecognized category "${entry.category}"; preserved category and synthesized a bounded card.`, entry.id);
      add(vector('Surface', 0, 0, 64, 0.5, palette.card, palette.border, baseRadius));
  }
  for (const slot of slots) if (!used.has(slot)) add(txt(cleanName(slot), slot, 0, Math.min(14, 10 + (layers.length - 2) * 4), 58, 2.8, { textRole: 'caption', customColor: palette.mutedInk }));
  if (!layers.length) add(txt(entry.name, undefined, 0, 0, 60, 4.2));
  return { id: entry.id, name: entry.name, category: entry.category, description: entry.description, previewBg, previewAccent: palette.accent, previewInk, previewBorder: palette.border, previewRadiusPx: entry.category === 'control' && isChip && !isCta ? cap(999) : baseRadius, previewFillToken, ...(entry.slots ? { slots } : {}), layers };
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
  const declared = new Set(recipe.slots ?? []), tokens = new Set(collectSkillSlotTokens(recipe.layers));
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

function normalizeChrome(value: unknown): SkillChrome | undefined {
  if (Array.isArray(value)) return value as SkillChrome;
  if (value && typeof value === 'object' && Array.isArray(record(value).globalLayers)) return value as unknown as SkillChrome;
  return undefined;
}

function decodeRecipes(raw: unknown[], issues: SkillImportIssue[], label: string): SkillComponentRecipe[] {
  const output: SkillComponentRecipe[] = [];
  const seen = new Set<string>();
  const originals = new Map<string, SkillComponentRecipe>();
  for (const item of raw) {
    const parsed = recipeSchema.safeParse(item);
    if (!parsed.success) { issue(issues, 'error', 'component-schema', `${label} recipe is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}.`); continue; }
    const recipe = item as SkillComponentRecipe;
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
  const embedded = parseBlocks(markdown, issues);
  const front = parsed.data;
  const data = { ...external.data, ...front, ...pkg.data };
  const embeddedPatch = embedded.patch;
  const patch = { ...record(data.docPatch), ...record(embeddedPatch.docPatch ?? (embeddedPatch.renderMode || embeddedPatch.background || embeddedPatch.typography || embeddedPatch.brandKit || embeddedPatch.audio ? embeddedPatch : undefined)) };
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
  const authoredPalette = record(data.palette ?? data.tokens);
  if (!data.palette && data.tokens) issue(issues, 'info', 'tokens-alias', 'Frontmatter tokens → palette (legacy Skill v2 alias); authored values preserved.');
  const darkInput = record(rawModes.dark);
  const darkDefaults = { ...PALETTE_DEFAULTS.dark, ...(Object.keys(darkInput).length ? {} : Object.fromEntries(Object.entries(authoredPalette).filter(([k, v]) => k in PALETTE_DEFAULTS.dark && hex(v)))) };
  const lightDefaults = { ...PALETTE_DEFAULTS.light };
  if (!rawModes.light) issue(issues, 'warning', 'mode-missing', 'variableModes.light is missing; a deterministic light palette was synthesized. Authored dark/global colors were not swapped.', 'variableModes.light');
  if (!rawModes.dark) issue(issues, 'warning', 'mode-missing', 'variableModes.dark is missing; a deterministic dark palette was synthesized. Authored light/global colors were not swapped.', 'variableModes.dark');
  const variableModes: SkillVariableModes = { activeMode, light: resolveMode(rawModes.light, lightDefaults, 'variableModes.light', issues), dark: resolveMode(rawModes.dark, darkDefaults, 'variableModes.dark', issues) };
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
  const bans = strings(data.antiSlopBans) ?? antiSlop(markdown);
  const defaultBans = ['Follow imported SKILL.md rules strictly', 'Maintain consistent typography and spacing rhythm'];
  if (!bans.length) fallback(issues, 'antiSlopBans', defaultBans);
  const beatDefaults = (embeddedPatch.beatDefaults ?? data.beatDefaults) as TasteSkillSpec['beatDefaults'];
  const chrome = normalizeChrome(embeddedPatch.chrome ?? data.chrome);
  const globalLayers = Array.isArray(embeddedPatch.globalLayers) ? embeddedPatch.globalLayers as SkillChromeLayer[] : Array.isArray(data.globalLayers) ? data.globalLayers as SkillChromeLayer[] : Array.isArray(patch.globalLayers) ? patch.globalLayers as SkillChromeLayer[] : undefined;
  const authored = decodeRecipes([...(external.components ?? []), ...(pkg.components ?? []), ...embedded.components], issues, 'authored JSON');
  const byId = new Map<string, SkillComponentRecipe>();
  for (const recipe of authored) if (!byId.has(recipe.id)) byId.set(recipe.id, recipe);
  const cheat = cheatSheet(markdown);
  const components: SkillComponentRecipe[] = [...byId.values()];
  const preliminary: TasteSkillSpec = {
    ...data, id, skillId: text(data.skillId) ?? id, ...(text(data.skillVersion) || typeof data.skillVersion === 'number' ? { skillVersion: typeof data.skillVersion === 'number' ? data.skillVersion === 2 ? '2.0' : String(data.skillVersion) : data.skillVersion as string } : {}), name, tagline, dimensionProfile: profile as DimensionProfile, category, autoinvoke,
    keywords: strings(data.keywords) ?? [slug(name), 'imported', 'custom'], fontPairing: fonts as TasteSkillSpec['fontPairing'],
    motionSignature: { entrance, easing: resolveEasing(rawMotion.easing, issues), transitionOut, staggerSec, ...Object.fromEntries(Object.entries(rawMotion).filter(([key]) => !['entrance', 'easing', 'transitionOut', 'staggerSec'].includes(key))) },
    motionDna: motionDna as TasteSkillSpec['motionDna'], tasteDials: tasteDials as TasteSkillSpec['tasteDials'], palette, variableModes,
    backgroundPreset: text(data.backgroundPreset) ?? text(patch.background && record(patch.background).preset) ?? (profile === '2d' ? 'swissHairlineGrid' : 'flutedGlassRefraction'),
    stageMood: text(data.stageMood) ?? text(patch.background && record(patch.background).stageMood) ?? 'obsidianInk',
    antiSlopBans: bans.length ? bans : defaultBans, components,
    ...(Object.keys(patch).length ? { docPatch: patch } : {}), ...(beatDefaults ? { beatDefaults } : {}), ...(chrome ? { chrome } : {}), ...(globalLayers ? { globalLayers } : {}),
    ...(Object.keys(rawRules).length ? { rules: rawRules as TasteSkillSpec['rules'] } : {}),
    ...Object.fromEntries(['grid', 'plates', 'copyRules', 'goldenExemplar', 'variationKnobs'].filter((key) => embeddedPatch[key] !== undefined || data[key] !== undefined).map((key) => [key, embeddedPatch[key] ?? data[key]])),
    skillMarkdown: markdown, source: ['builtin', 'imported-md', 'imported-openui', 'extracted', 'customized'].includes(String(data.source)) ? data.source as TasteSkillSpec['source'] : 'imported-md', starred: typeof data.starred === 'boolean' ? data.starred : true,
  };
  const authoredIds = new Set(components.map((c) => c.id));
  const known = new Set(authoredIds);
  let synthesized = 0, fallbackCount = 0;
  const radius = number(data.radiusPx) ?? number(data.cornerRadius) ?? number(record(data.radii).card);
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
  if (profile !== '2d' && !components.some((c) => c.layers.some((l) => l.kind === 'model3d' && (['CustomGlb', 'Primitive3D', 'VoxelSwarm3D', 'Extrude3D', 'Sheet3D', 'Lathe3D', 'Tube3D', 'CSG3D', 'Text3D', 'Asset3D', 'Scene3D', 'Group3D', 'ShaderStage3D'].includes(l.assembly3d ?? '') || l.thingInstance?.thingId)))) {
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
  const componentsJson = { skillId: skill.skillId ?? skill.id, ...(skill.skillVersion ? { skillVersion: skill.skillVersion } : {}), name: skill.name, dimensionProfile: skill.dimensionProfile, palette: skill.palette, variableModes: skill.variableModes, fontPairing: skill.fontPairing, motionSignature: skill.motionSignature, motionDna: skill.motionDna, components: skill.components, ...(skill.docPatch ? { docPatch: skill.docPatch } : {}), ...(skill.beatDefaults ? { beatDefaults: skill.beatDefaults } : {}), ...(skill.chrome ? { chrome: skill.chrome } : {}), ...(skill.globalLayers ? { globalLayers: skill.globalLayers } : {}), ...(skill.grid ? { grid: skill.grid } : {}), ...(skill.plates ? { plates: skill.plates } : {}), ...(skill.rules ? { rules: skill.rules } : {}) };
  return { skillJson, componentsJson };
}

export function isSkillPackageJson(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0 && value.every((v) => record(v).id && record(v).category && Array.isArray(record(v).layers));
  const data = record(value);
  return Boolean(data.skillVersion || data.skillId || data.motionSignature || data.docPatch || data.beatDefaults || data.chrome || (data.id && (Array.isArray(data.components) || data.name || data.dimensionProfile || data.palette || data.variableModes)));
}
