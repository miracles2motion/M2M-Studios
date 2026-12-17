import { isDarkStageMood, layerEasingSchema, stageLayerSchema, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import type { SkillComponentRecipe, SkillVariableModePalette, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { collectSkillSlotTokens, fillSkillSlotTokens, skillRecipeLayerName } from '../marketplace/skillImport';
import { remapSkillThingReferences, resolveSkillThingDefinitions } from '../marketplace/skillThingReferences';
import { pickReadableInk, wcagContrastRatio } from '../marketplace/wcagContrast';
import { readableInkPair, relativeLuminance, resolveAccessibleStagePalette, resolveLayerBackingFill, resolveStageMode, resolveTextLayerColor } from '../stage/stageContrast';
import { resolveSkillPaletteTokens, skillHex, skillPaletteForMode, type SkillColorMode } from '../marketplace/skillPalette';
import { globalChromeRole } from '../stage/globalLayers';
import { stripStyledTextMarkup } from '../text/styledTextMarkup';
import { expandVectorMacro } from '../vector/proceduralMacros';

export type ComponentRefStampLayer = Partial<StageLayer> & {
  headline?: string;
  caption?: string;
  slotValues?: Record<string, string>;
  slots?: Record<string, string>;
  colorMode?: SkillColorMode;
  overrides?: Record<string, unknown>;
};

export interface HydrateSkillOptions { mode?: 'light' | 'dark'; colorMode?: SkillColorMode; palette?: Partial<SkillVariableModePalette>; skill?: TasteSkillSpec; occupiedIds?: ReadonlySet<string>; thingDefinitions?: MotionDoc['thingDefinitions']; motionSignature?: MotionDoc['motionSignature'] }
const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));
const refFields = new Set(['parentLayerId', 'layoutParentId', 'cursorTargetLayerId', 'connectorFromLayerId', 'connectorToLayerId', 'duplicatorPathLayerId', 'frameAssetLayerId', 'sourceLayerId', 'pathLayerId', 'vectorSymbolSourceId', 'focusAnchorA', 'focusAnchorB']);

function bounded(value: string, max: number): string {
  if (value.length <= max) return value;
  let hash = 2166136261; for (const ch of value) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  const suffix = `-${(hash >>> 0).toString(36)}`;
  return `${value.slice(0, max - suffix.length)}${suffix}`;
}

function recordWidget(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }

function numericWidgetValues(value: string): number[] {
  let parsed: unknown;
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    try { parsed = JSON.parse(trimmed); } catch { throw new Error('Invalid values slot: provide 1–64 finite numbers separated by commas.'); }
  } else parsed = trimmed.split(/[,;\s]+/).filter(Boolean).map(Number);
  if (!Array.isArray(parsed) || !parsed.length || parsed.length > 64 || !parsed.every((entry) => typeof entry === 'number' && Number.isFinite(entry))) throw new Error('Invalid values slot: provide 1–64 finite numbers separated by commas.');
  return parsed;
}

/** Keep distinguishing stamp suffixes inside every scoped child/reference ID. */
export function allocateSkillStampBase(recipeId: string, occupiedIds: Iterable<string>): string {
  const occupied = new Set(occupiedIds);
  const stem = bounded(`stamp-${recipeId}`, 34);
  let base = stem, suffix = 2;
  while (occupied.has(base) || [...occupied].some((id) => id.startsWith(`${base}__`))) base = bounded(`${stem}-${suffix++}`, 42);
  return base;
}

function chartValueSlot(part: SkillComponentRecipe['layers'][number], declared: readonly string[]): string | undefined {
  if (part.kind !== 'widget') return undefined;
  const direct = collectSkillSlotTokens(part.widgetData?.values, declared)[0];
  if (direct) return direct;
  const primary = collectSkillSlotTokens(part.widgetData?.primaryText, declared).find((slot) => /^(values?|data)$/i.test(slot));
  return primary ?? (part.widgetData?.values === undefined ? declared.find((slot) => /^(values|data)$/i.test(slot)) : undefined);
}

export function skillRecipeSlotDefaults(recipe: SkillComponentRecipe, palette?: Partial<SkillVariableModePalette>): Record<string, string> {
  const declared = recipe.slots ?? [];
  const tokens = new Set([...declared, ...collectSkillSlotTokens(recipe.layers, declared)]);
  const chartSlots = new Set(recipe.layers.map((part) => chartValueSlot(part, declared)).filter((slot): slot is string => Boolean(slot)));
  const scalarSlots = new Set(recipe.layers.flatMap((part) => part.kind === 'metric' ? collectSkillSlotTokens(part.metricValue, declared) : []));
  return Object.fromEntries([...tokens].map((slot) => [slot,
    scalarSlots.has(slot) || /^(value|metric|stat|number)$/i.test(slot) && !chartSlots.has(slot) ? '0'
      : chartSlots.has(slot) || /^(values|data)$/i.test(slot) ? '32, 56, 78'
      : /color$/i.test(slot) || /^(accent|secondary)$/i.test(slot) ? (/secondary/i.test(slot) ? palette?.secondary : palette?.accent) ?? '#6366F1'
      : '',
  ]));
}

function hydrateOptions(options?: HydrateSkillOptions | TasteSkillSpec): HydrateSkillOptions {
  if (!options) return {};
  return 'components' in options && 'id' in options ? { skill: options as TasteSkillSpec } : options as HydrateSkillOptions;
}

function paletteFor(options?: HydrateSkillOptions | TasteSkillSpec): Partial<SkillVariableModePalette> | undefined {
  const opts = hydrateOptions(options);
  const skill = opts.skill;
  const mode = opts.mode ?? (opts.colorMode && opts.colorMode !== 'auto' ? opts.colorMode : skill?.variableModes?.activeMode);
  if (skill) return skillPaletteForMode(skill, mode, opts.palette);
  return opts.palette;
}

/** The beat override is authoritative when enabled; only otherwise consult the document background. */
export function resolveSkillStageMode(doc: MotionDoc, beat?: BeatNode | null, skill?: TasteSkillSpec): 'light' | 'dark' {
  if (!skill) return resolveStageMode(doc, beat);
  const modes = skill.variableModes ?? doc.brandKit.variableModes;
  const override = beat?.backgroundOverride?.enabled ? beat.backgroundOverride : undefined;
  const background = override ?? doc.background;
  const color = skillHex(background.customBgColor);
  const preferred = color ? relativeLuminance(color) >= 0.179 ? 'light' : 'dark' : isDarkStageMood(background.stageMood) ? 'dark' : 'light';
  if (modes?.[preferred]) return preferred;
  if (modes?.activeMode && modes[modes.activeMode]) return modes.activeMode;
  if (modes?.dark) return 'dark';
  if (modes?.light) return 'light';
  return preferred;
}

function resolveSemantic(value: unknown, palette?: Partial<SkillVariableModePalette>): unknown {
  return resolveSkillPaletteTokens(value, palette);
}

function remapReferences(value: unknown, ids: Map<string, string>, field = ''): unknown {
  if (typeof value === 'string') return refFields.has(field) ? ids.get(value) ?? value : value;
  if (Array.isArray(value)) return value.map((v) => field === 'vectorSourceIds' && typeof v === 'string' ? ids.get(v) ?? v : remapReferences(v, ids, field));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remapReferences(v, ids, k)]));
  return value;
}

function setColorRole(target: Record<string, unknown>, path: string, value: string): void {
  const keys = path.split('.');
  let current: unknown = target;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!current || typeof current !== 'object') return;
    current = (current as Record<string, unknown>)[keys[i]];
  }
  if (current && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, keys[keys.length - 1])) (current as Record<string, unknown>)[keys[keys.length - 1]] = value;
}

function roleColor(recipe: SkillComponentRecipe, role: NonNullable<SkillComponentRecipe['colorRoles']>[string], palette: Partial<SkillVariableModePalette> | undefined, skill?: TasteSkillSpec): string | undefined {
  if (role !== 'contrastInk') return palette?.[role];
  const surface = palette?.[recipe.previewFillToken ?? 'card'] ?? palette?.surface;
  if (!surface) return undefined;
  const dark = palette?.inkDark ?? skill?.palette.inkDark ?? skill?.variableModes?.light.inkDark ?? skill?.variableModes?.light.ink ?? palette?.ink;
  const light = palette?.inkLight ?? skill?.palette.inkLight ?? skill?.variableModes?.dark.inkLight ?? skill?.variableModes?.dark.ink;
  return pickReadableInk(surface, dark, light);
}

/** Expand a Skill recipe at the stamp anchor. Authored IDs become instance-scoped IDs; internal refs are remapped. */
export function hydrateSkillComponentRef(
  layer: ComponentRefStampLayer,
  recipes: SkillComponentRecipe[],
  options?: HydrateSkillOptions | TasteSkillSpec
): StageLayer[] {
  const refId = layer.componentRef?.trim();
  if (!refId) return [];
  const recipe = recipes.find((r) => r.id === refId);
  if (!recipe || !Array.isArray(recipe.layers) || recipe.layers.length === 0) return [];
  const baseId = layer.id?.trim() || `comp-${recipe.id}`;
  const scope = bounded(baseId, 48);
  const anchorX = typeof layer.x === 'number' ? layer.x : 50;
  const anchorY = typeof layer.y === 'number' ? layer.y : 50;
  const baseZ = typeof layer.z === 'number' ? layer.z : 0;
  const stampScale = typeof layer.scale === 'number' && Number.isFinite(layer.scale) ? layer.scale : 1;
  const groupId = bounded(layer.groupId?.trim() || `skill:${recipe.id}:${baseId}`, 64);
  const ids = new Map<string, string>();
  const partIds: string[] = [];
  const opts = { ...hydrateOptions(options) };
  const requestedMode = layer.colorMode && layer.colorMode !== 'auto' ? layer.colorMode : opts.colorMode && opts.colorMode !== 'auto' ? opts.colorMode : undefined;
  if (requestedMode) opts.mode = requestedMode;
  const occupied = new Set<string>(opts.occupiedIds ?? []);
  const thingReferences = opts.skill && opts.thingDefinitions ? resolveSkillThingDefinitions(opts.thingDefinitions, opts.skill.thingDefinitions ?? (Array.isArray(opts.skill.docPatch?.thingDefinitions) ? opts.skill.docPatch.thingDefinitions as MotionDoc['thingDefinitions'] : undefined), opts.skill.id).references : new Map<string, string>();
  recipe.layers.forEach((part, i) => {
    if (!part.id) { partIds[i] = ''; return; }
    const raw = `${scope}__${part.id}`;
    let candidate = bounded(raw, 108);
    let suffix = 2;
    while (occupied.has(candidate)) candidate = bounded(`${raw}-${suffix++}`, 108);
    occupied.add(candidate); partIds[i] = candidate; if (!ids.has(part.id)) ids.set(part.id, candidate);
  });
  const groups = new Set(recipe.layers.map((part) => part.groupId).filter(Boolean));
  const slots = { ...(layer.slots ?? {}), ...(layer.slotValues ?? {}), ...(layer.componentSlots ?? {}) };
  const textIndices = recipe.layers.flatMap((part, i) => part.kind === 'text' ? [i] : []);
  const primary = textIndices.find((i) => ['hero', 'title'].includes(recipe.layers[i].textRole ?? '')) ?? textIndices[0];
  const secondary = textIndices.find((i) => i !== primary);
  const headline = layer.headline?.trim() || layer.text?.trim();
  const caption = layer.caption?.trim();
  const declared = recipe.slots ?? [];
  const allTokens = collectSkillSlotTokens(recipe.layers, declared);
  const findSlot = (patterns: RegExp[]) => declared.find((slot) => patterns.some((p) => p.test(slot))) ?? allTokens.find((slot) => patterns.some((p) => p.test(slot)));
  const headlineSlot = findSlot([/^headline$|^title$|^heading$|^text$/i]);
  const captionSlot = findSlot([/^caption$|^body$|^subtitle$|^message$/i]);
  const metricSlot = (field: 'metricValue' | 'metricLabel', patterns: RegExp[]) => recipe.layers.flatMap((part) => part.kind === 'metric' && typeof part[field] === 'string' ? [...part[field]!.matchAll(/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g)].map((match) => match[1]) : []).find((slot) => patterns.some((pattern) => pattern.test(slot)));
  const valueSlot = metricSlot('metricValue', [/^value$|^metric$|^stat$|^number$/i]);
  const labelSlot = metricSlot('metricLabel', [/^label$|^unit$/i]);
  if (headline && headlineSlot && slots[headlineSlot] === undefined) slots[headlineSlot] = headline;
  if (caption && captionSlot && slots[captionSlot] === undefined) slots[captionSlot] = caption;
  if (layer.metricValue?.trim() && valueSlot && slots[valueSlot] === undefined) slots[valueSlot] = layer.metricValue;
  if (layer.metricLabel?.trim() && labelSlot && slots[labelSlot] === undefined) slots[labelSlot] = layer.metricLabel;
  if (textIndices.length === 0 && headline && valueSlot && slots[valueSlot] === undefined) slots[valueSlot] = headline;
  if (textIndices.length === 0 && caption && labelSlot && slots[labelSlot] === undefined) slots[labelSlot] = caption;
  const palette = paletteFor(opts);
  const defaults = skillRecipeSlotDefaults(recipe, palette);
  const values = { ...defaults, ...slots };

  return recipe.layers.map((part, i) => {
    let id = part.id ? partIds[i] : bounded(`${scope}__p${i + 1}`, 108);
    let suffix = 2; while (occupied.has(id) && !part.id) id = bounded(`${scope}__p${i + 1}-${suffix++}`, 108);
    occupied.add(id);
    const localX = typeof part.x === 'number' ? part.x : 0;
    const localY = typeof part.y === 'number' ? part.y : 0;
    const localZ = typeof part.z === 'number' ? part.z : i + 1;
    const perPart = layer.overrides && part.id && layer.overrides[part.id] && typeof layer.overrides[part.id] === 'object' && !Array.isArray(layer.overrides[part.id]) ? layer.overrides[part.id] as Record<string, unknown> : {};
    const common = layer.overrides && !part.id ? {} : layer.overrides && part.id && !Object.hasOwn(layer.overrides, part.id) && Object.keys(layer.overrides).some((key) => /^(x|y|z|widthPct|customColor|opacity|rotationDeg|scale|vectorFill|vectorStroke|fontSizeMu)$/.test(key)) ? layer.overrides : {};
    const expanded = expandVectorMacro(fillSkillSlotTokens(part, values) as Record<string, unknown>);
    const merged = remapReferences(remapSkillThingReferences(resolveSemantic({ ...expanded, ...common, ...perPart }, palette), thingReferences), ids) as Record<string, unknown>;
    const partX = typeof merged.x === 'number' ? merged.x : localX;
    const partY = typeof merged.y === 'number' ? merged.y : localY;
    if (part.id) for (const [key, role] of Object.entries(recipe.colorRoles ?? {})) {
      if (!key.startsWith(`${part.id}.`)) continue;
      const color = roleColor(recipe, role, palette, opts.skill);
      if (color) setColorRole(merged, key.slice(part.id.length + 1), color);
    }
    if ((part.kind === 'text' || part.kind === 'metric') && palette?.accent) {
      const boxFill = (merged.boxStyle as { fill?: string } | undefined)?.fill;
      const accentBacking = boxFill && skillHex(boxFill)?.toLowerCase() === skillHex(palette.accent)?.toLowerCase();
      const vectorBacking = recipe.category === 'control' && recipe.layers.some((item, index) => {
        if (item.kind !== 'vector' || (item.z ?? index + 1) > (part.z ?? i + 1)) return false;
        const paint = item.vectorFill?.color;
        const resolved = typeof paint === 'string' ? resolveSkillPaletteTokens(paint, palette, { field: 'color' }) : undefined;
        if (!resolved || item.vectorFill?.kind === 'none' || skillHex(resolved)?.toLowerCase() !== skillHex(palette.accent)?.toLowerCase()) return false;
        const width = item.widthPct ?? 68;
        const vb = typeof item.vectorViewBox === 'string' ? item.vectorViewBox.trim().split(/[\s,]+/).map(Number) : [];
        const ratio = vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? vb[3] / vb[2] : 1;
        const height = width * ratio * (item.heightScale ?? 1) * (item.vectorPrimitive === 'rectangle' || item.vectorPrimitive === 'roundedRectangle' ? 0.7 : 1);
        return Math.abs((part.x ?? 0) - (item.x ?? 0)) <= width / 2 && Math.abs((part.y ?? 0) - (item.y ?? 0)) <= Math.max(1, height / 2);
      });
      if (accentBacking || recipe.previewFillToken === 'accent' || vectorBacking) merged.customColor = pickReadableInk(palette.accent, palette.inkDark ?? opts.skill?.palette.inkDark ?? palette.ink, palette.inkLight ?? opts.skill?.palette.inkLight);
    }
    if (part.kind === 'widget') {
      const widget = recordWidget(merged.widgetData);
      const valuesSlot = chartValueSlot(part, declared);
      if (valuesSlot && slots[valuesSlot] !== undefined) widget.values = numericWidgetValues(slots[valuesSlot]);
      else if (typeof widget.values === 'string') widget.values = numericWidgetValues(widget.values);
      if (Object.keys(widget).length) merged.widgetData = widget;
    }
    merged.id = id;
    merged.name = part.name || skillRecipeLayerName(recipe.name, i);
    merged.layerRole = part.layerRole || 'component';
    merged.groupId = part.groupId && groups.size > 1 ? bounded(`${groupId}:${part.groupId}`, 64) : part.groupId && part.groupId !== recipe.id && !layer.groupId ? bounded(`${groupId}:${part.groupId}`, 64) : groupId;
    if (part.id && !part.componentSourceId) merged.componentSourceId = part.id;
    if (!merged.componentId && recipe.id.length <= 60) merged.componentId = recipe.id;
    merged.x = clamp(Number((anchorX + partX * stampScale).toFixed(3)), -500, 600);
    merged.y = clamp(Number((anchorY + partY * stampScale).toFixed(3)), -500, 600);
    if (stampScale !== 1) merged.scale = clamp((typeof merged.scale === 'number' ? merged.scale : 1) * stampScale, 0.25, 3.5);
    merged.z = clamp(baseZ + localZ, -240, 240);
    delete merged.componentRef;
    const partStart = typeof part.inSec === 'number' ? part.inSec : part.delaySec ?? 0;
    if (typeof layer.inSec === 'number') merged.inSec = Number(Math.min(30, layer.inSec + partStart).toFixed(3));
    else if (typeof layer.delaySec === 'number' && layer.delaySec > 0) merged.inSec = Number(Math.min(30, layer.delaySec + partStart).toFixed(3));
    else if (part.inSec === undefined && part.delaySec !== undefined && part.delaySec > 0) merged.inSec = part.delaySec;
    if (typeof layer.outSec === 'number') merged.outSec = layer.outSec;
    if (layer.entrance) merged.entrance = layer.entrance;
    if (layer.easing && layer.easing !== 'auto') merged.easing = layer.easing;
    else if (part.easing && part.easing !== 'auto') merged.easing = part.easing;
    else if (opts.motionSignature?.easing && opts.motionSignature.easing !== 'auto' && layerEasingSchema.options.includes(opts.motionSignature.easing as StageLayer['easing'])) merged.easing = opts.motionSignature.easing as StageLayer['easing'];
    else if (opts.skill?.motionSignature.easing && opts.skill.motionSignature.easing !== 'auto' && layerEasingSchema.options.includes(opts.skill.motionSignature.easing as StageLayer['easing'])) merged.easing = opts.skill.motionSignature.easing as StageLayer['easing'];
    if (layer.exitAnimation) merged.exitAnimation = layer.exitAnimation;
    if (typeof layer.opacity === 'number') merged.opacity = layer.opacity;
    if (layer.morphId && i === 0) merged.morphId = layer.morphId;
    if (part.kind === 'text') {
      if (i === primary && headline && !headlineSlot) merged.text = headline;
      else if (i === secondary && caption && !captionSlot) merged.text = caption;
      if (typeof merged.text === 'string' && typeof part.text === 'string' && collectSkillSlotTokens(part.text, declared).length) {
        const raw = merged.text.trim();
        const visible = stripStyledTextMarkup(raw).replace(/\{\{[^}]+\}\}/g, '').replace(/[\s*~\[\]=]/g, '');
        if (!visible) merged.text = '';
        else if (raw !== merged.text) merged.text = raw;
      }
    }
    if (part.kind === 'metric') {
      if (layer.metricValue?.trim() && !valueSlot) merged.metricValue = layer.metricValue;
      else if (textIndices.length === 0 && headline && !valueSlot) merged.metricValue = headline.slice(0, 32);
      if (layer.metricLabel?.trim() && !labelSlot) merged.metricLabel = layer.metricLabel;
      else if (caption && !labelSlot) merged.metricLabel = caption.slice(0, 80);
    }
    return stageLayerSchema.parse(merged);
  });
}

/**
 * Walks every beat in `doc` and expands any layer carrying a matching `componentRef`
 * into concrete editable `StageLayer[]` using `hydrateSkillComponentRef`.
 * Unmatched or regular layers pass through untouched.
 */
export function hydrateDocSkillComponents(
  doc: MotionDoc,
  recipes: SkillComponentRecipe[],
  options?: HydrateSkillOptions | TasteSkillSpec
): { doc: MotionDoc; hydratedCount: number } {
  if (!recipes.length) return { doc: pruneDuplicateSkillChrome(doc), hydratedCount: 0 };

  let hydratedCount = 0;

  const nextBeats = doc.beats.map((beat) => {
    const opts = hydrateOptions(options);
    const autoMode = resolveSkillStageMode(doc, beat, opts.skill);
    const requestedMode = opts.colorMode && opts.colorMode !== 'auto' ? opts.colorMode : opts.mode;
    const mode = requestedMode ?? autoMode;
    const paletteForMode = (selected: 'light' | 'dark') => {
      const projectPalette = !opts.skill || !doc.tasteSkillId || doc.tasteSkillId === opts.skill.id || doc.tasteSkillId === opts.skill.skillId ? doc.brandKit.variableModes?.[selected] : undefined;
      const base = opts.palette || projectPalette ? { ...projectPalette, ...opts.palette } : undefined;
      if (beat.colorMode !== 'accent' || !opts.skill) return base;
      const palette = skillPaletteForMode(opts.skill, selected, base);
      const ink = pickReadableInk(palette.accent, palette.inkDark ?? '#090A0D', palette.inkLight ?? '#FFFFFF');
      return { ...base, surface: palette.accent, ink, mutedInk: ink };
    };
    const beatOptions = { ...opts, mode, motionSignature: opts.motionSignature ?? doc.motionSignature, thingDefinitions: opts.thingDefinitions ?? doc.thingDefinitions, ...(paletteForMode(mode) ? { palette: paletteForMode(mode) } : {}) };
    const usedIds = new Set(beat.layers.filter((l) => !l.componentRef).map((l) => l.id));
    const nextLayers: StageLayer[] = [];

    for (const layer of beat.layers) {
      if (layer.componentRef) {
        const stampMode = layer.colorMode === 'auto' ? autoMode : layer.colorMode ?? mode;
        const expanded = hydrateSkillComponentRef(layer as ComponentRefStampLayer, recipes, { ...beatOptions, mode: stampMode, ...(paletteForMode(stampMode) ? { palette: paletteForMode(stampMode) } : {}), occupiedIds: usedIds });
        if (expanded.length > 0) {
          hydratedCount += 1;
          const remapped = new Map<string, string>();
          for (const child of expanded) {
            let uniqueId = child.id;
            let suffix = 2;
            while (usedIds.has(uniqueId)) uniqueId = bounded(`${child.id}-${suffix++}`, 120);
            usedIds.add(uniqueId);
            if (uniqueId !== child.id) remapped.set(child.id, uniqueId);
          }
          for (const child of expanded) nextLayers.push(remapped.size ? { ...remapReferences(child, remapped) as StageLayer, id: remapped.get(child.id) ?? child.id } : child);
          continue;
        }
      }

      usedIds.add(layer.id);
      nextLayers.push(layer);
    }

    return { ...beat, layers: nextLayers };
  });

  if (hydratedCount === 0) {
    return { doc: pruneDuplicateSkillChrome(doc), hydratedCount: 0 };
  }

  return {
    doc: pruneDuplicateSkillChrome({ ...doc, beats: nextBeats }),
    hydratedCount,
  };
}


/** Remove beat-level chrome only when an equivalent global layer owns the same semantic role. */
export function pruneDuplicateSkillChrome(doc: MotionDoc): MotionDoc {
  const globals = new Set((doc.globalLayers ?? []).map(globalChromeRole).filter((role): role is 'brand' | 'counter' => Boolean(role)));
  if (!globals.size) return doc;
  const isChrome = (layer: StageLayer) => {
    if (layer.locked || layer.kind === 'text' && layer.text !== undefined && !layer.text.trim()) return false;
    const semantic = layer.kind === 'text' || layer.kind === 'metric' ? layer : layer.componentRef || layer.componentId || layer.groupId ? { kind: 'text', componentRef: layer.componentRef, componentId: layer.componentId, groupId: layer.groupId } : undefined;
    const role = semantic ? globalChromeRole(semantic) : undefined;
    return Boolean(role && globals.has(role));
  };
  let changed = false;
  const beats = doc.beats.map((beat) => { const layers = beat.layers.filter((layer) => !isChrome(layer)); if (layers.length !== beat.layers.length) changed = true; return layers.length === beat.layers.length ? beat : { ...beat, layers }; });
  return changed ? { ...doc, beats } : doc;
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/**
 * Post-commit WCAG AA contrast auto-fix:
 * For any `text` or `metric` layer with an explicit hex `customColor` whose contrast ratio
 * against its backing surface (`boxStyle.fill` if hex, otherwise the beat's stage mood hex)
 * falls below `minRatio` (4.5:1), flips `customColor` to the stronger Studio ink
 * so Co-Director can never commit invisible dark-on-dark
 * or washed-out light-on-light text.
 */
export function autoFixLowContrastText(
  doc: MotionDoc,
  minRatio = 4.5
): { doc: MotionDoc; fixedCount: number } {
  let fixedCount = 0;

  const fixLayer = (layer: StageLayer, bgBaseHex: string, siblings: readonly StageLayer[], beat: MotionDoc['beats'][number]): StageLayer => {
    if (layer.locked || layer.kind !== 'text' && layer.kind !== 'metric' || layer.kind === 'text' && layer.text !== undefined && !layer.text.trim()) return layer;
    const explicit = typeof layer.customColor === 'string' ? layer.customColor.trim() : '';
    const palette = resolveAccessibleStagePalette(doc, beat);
    const rawColor = layer.colorTone === 'custom' && HEX_COLOR_RE.test(explicit) ? explicit : layer.kind === 'metric' && layer.colorTone === 'primary' ? palette.fgAccent : resolveTextLayerColor(layer, palette);
    if (!rawColor || !HEX_COLOR_RE.test(rawColor)) return layer;

    const surfaceHex = resolveLayerBackingFill(layer, siblings, bgBaseHex, doc, beat);

    if (wcagContrastRatio(rawColor, surfaceHex) >= minRatio) return layer;

    const lifted = readableInkPair(surfaceHex);
    fixedCount += 1;
    return { ...layer, colorTone: 'custom', customColor: lifted };
  };

  const nextBeats = doc.beats.map((beat) => {
    const bgBaseHex = resolveAccessibleStagePalette(doc, beat).bgBaseHex;
    let beatChanged = false;
    const nextLayers = beat.layers.map((layer) => {
      const updated = fixLayer(layer, bgBaseHex, beat.layers, beat);
      if (updated !== layer) beatChanged = true;
      return updated;
    });
    return beatChanged ? { ...beat, layers: nextLayers } : beat;
  });

  if (fixedCount === 0) {
    return { doc, fixedCount: 0 };
  }

  return {
    doc: { ...doc, beats: nextBeats },
    fixedCount,
  };
}
