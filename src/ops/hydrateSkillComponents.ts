import { aspectRatioValue, layerEasingSchema, stageLayerSchema, type AspectRatio, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { parseVectorViewBox } from '../vector/viewBox';
import { measureLayerBox } from './layerBounds';
import type { SkillComponentRecipe, SkillVariableModePalette, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { collectSkillSlotTokens, fillSkillSlotTokens, skillRecipeLayerName } from '../marketplace/skillImport';
import { remapSkillThingReferences, resolveSkillThingDefinitions } from '../marketplace/skillThingReferences';
import { pickReadableInk, wcagContrastRatio } from '../marketplace/wcagContrast';
import { readableInkPair, resolveAccessibleStagePalette, resolveLayerBackingFill, resolveTextLayerColor } from '../stage/stageContrast';
import { resolveSkillPaletteTokens, skillHex, skillPaletteForMode, type SkillColorMode } from '../marketplace/skillPalette';
import { globalChromeRole } from '../stage/globalLayers';
import { stripStyledTextMarkup } from '../text/styledTextMarkup';
import { resolveSkillStageMode } from './skillStageMode';
export { resolveSkillStageMode } from './skillStageMode';
import { expandVectorMacro } from '../vector/proceduralMacros';

export type ComponentRefStampLayer = Partial<StageLayer> & {
  headline?: string;
  caption?: string;
  slotValues?: Record<string, string>;
  slots?: Record<string, string>;
  colorMode?: SkillColorMode;
  overrides?: Record<string, unknown>;
};

export interface HydrateSkillOptions { mode?: 'light' | 'dark'; colorMode?: SkillColorMode; palette?: Partial<SkillVariableModePalette>; skill?: TasteSkillSpec; occupiedIds?: ReadonlySet<string>; thingDefinitions?: MotionDoc['thingDefinitions']; motionSignature?: MotionDoc['motionSignature']; aspectRatio?: AspectRatio }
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

/** Slot-driven widget labels: a JSON array, or comma/pipe/newline separated. */
function widgetItems(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.slice(0, 64).map((entry) => String(entry));
    } catch { /* not JSON — fall through to the delimited form */ }
  }
  return trimmed.split(/[|,\n;]/).map((entry) => entry.trim()).filter(Boolean).slice(0, 64);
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

  // 3D — multi-layer component bounds. Child dx/dy are authored as ABSOLUTE
  // stage offsets that assume a landscape card, so on 9:16 they escaped the
  // frame ("GET weather" landed below the console). Bound every child to the
  // component's actual rendered card box so labels/CTAs stay inside on 9:16,
  // 4:5, 1:1 and 16:9 — a no-op wherever the authored offset already fits.
  const aspect: AspectRatio = opts.aspectRatio ?? '9:16';
  const stageAspect = aspectRatioValue(aspect);
  let boxW = 0;
  let boxH = 0;
  let frameX = 0;
  let frameY = 0;
  for (const part of recipe.layers) {
    if (part.kind !== 'vector') continue;
    const w = typeof part.widthPct === 'number' && part.widthPct > 0 ? part.widthPct : 0;
    if (!w) continue;
    const vb = part.vectorViewBox ? parseVectorViewBox(part.vectorViewBox) : undefined;
    const ratio = vb && vb.width > 0 ? vb.height / vb.width : 1;
    const h = w * ratio * clamp(typeof part.heightScale === 'number' ? part.heightScale : 1, 0.1, 3) * stageAspect;
    if (w * h > boxW * boxH) {
      boxW = w;
      boxH = h;
      frameX = typeof part.x === 'number' ? part.x : 0;
      frameY = typeof part.y === 'number' ? part.y : 0;
    }
  }
  const boxCX = anchorX + frameX * stampScale;
  const boxCY = anchorY + frameY * stampScale;
  const boundToBox = boxW > 0 && boxH > 0;
  const padY = Math.max(0.4, boxH * 0.03);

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
      const valuesSlot = chartValueSlot(part, declared) ?? Object.keys(slots).find((slot) => /^(values|data)$/i.test(slot));
      if (valuesSlot && slots[valuesSlot] !== undefined) widget.values = numericWidgetValues(slots[valuesSlot]);
      else if (typeof widget.values === 'string') widget.values = numericWidgetValues(widget.values);
      // 3D: a component slot always wins over the recipe's hardcoded labels
      // (kills the `ALLOY / CRYSTAL / CORE` leak on rigidity-chart widgets).
      const itemsSlot = declared.find((slot) => /^(items?|labels?|categories|names)$/i.test(slot))
        ?? collectSkillSlotTokens(part.widgetData?.items, declared).find((slot) => /^(items?|labels?|categories|names)$/i.test(slot))
        ?? Object.keys(slots).find((slot) => /^(items?|labels?|categories|names)$/i.test(slot));
      if (itemsSlot && slots[itemsSlot] !== undefined) widget.items = widgetItems(slots[itemsSlot]);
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
    if (boundToBox) {
      try {
        const measured = measureLayerBox({ ...merged, x: boxCX, y: boxCY } as unknown as StageLayer, aspect);
        // Bounded against the box HEIGHT only (the reported defect is vertical
        // escape: labels above the card, CTAs below the console) — authored
        // horizontal offsets stay byte-identical.
        const allowedY = Math.max(0, boxH / 2 - measured.heightPct / 2 - padY);
        const currentY = Number(merged.y);
        const nextY = boxCY + clamp(currentY - boxCY, -allowedY, allowedY);
        if (Number.isFinite(currentY) && Math.abs(nextY - currentY) > 0.001) merged.y = clamp(Number(nextY.toFixed(3)), -500, 600);
      } catch { /* measurement is advisory — never block hydration */ }
    }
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
 * v0.14.05 (3A): native `Text` fallback for a `SkillComponent` that cannot
 * hydrate (missing recipe, or a recipe that expands to zero layers). The
 * component's own slots/headline/caption/metric become editable Text layers at
 * the stamp anchor, and a diagnostic is recorded — a SkillComponent is NEVER
 * silently dropped to zero layers.
 */
function skillComponentTextFallback(layer: StageLayer, diagnostics: string[]): StageLayer[] {
  const stamp = layer as ComponentRefStampLayer;
  const slots: Record<string, string> = { ...(stamp.componentSlots ?? {}), ...(stamp.slots ?? {}), ...(stamp.slotValues ?? {}) };
  const seen = new Set<string>();
  const values: string[] = [];
  const push = (value: unknown): void => {
    if (typeof value !== 'string') return;
    const text = value.replace(/\{\{[^}]+\}\}/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 220 || seen.has(text)) return;
    seen.add(text);
    values.push(text);
  };
  push(stamp.headline);
  push(layer.text);
  push(stamp.caption);
  push(layer.metricValue);
  push(layer.metricLabel);
  for (const key of Object.keys(slots).sort()) push(slots[key]);
  const ref = layer.componentRef?.trim() || 'unknown-component';
  if (!values.length) {
    diagnostics.push(`SkillComponent "${ref}" (layer ${layer.id}) has no recipe and no readable slots — the stamp layer was kept as-is.`);
    return [];
  }
  diagnostics.push(`SkillComponent "${ref}" (layer ${layer.id}) failed to hydrate — fell back to ${values.length} native Text layer(s) from its slots.`);
  const baseId = bounded(`${layer.id ?? 'comp'}-fb`, 96);
  const anchorX = typeof layer.x === 'number' ? layer.x : 50;
  const anchorY = typeof layer.y === 'number' ? layer.y : 50;
  const widthPct = clamp(Number(layer.widthPct ?? 64), 16, 84);
  const step = Math.min(9, Math.max(3.5, 42 / Math.max(1, values.length)));
  const zBase = typeof layer.z === 'number' ? layer.z : 0;
  return values.map((text, index) => stageLayerSchema.parse({
    id: bounded(`${baseId}-${index + 1}`, 108),
    kind: 'text',
    name: text.slice(0, 60),
    text,
    x: anchorX,
    y: Number((anchorY + (index - (values.length - 1) / 2) * step).toFixed(3)),
    widthPct,
    fontSizeMu: index === 0 ? 6.4 : 4.2,
    align: layer.align ?? 'center',
    z: clamp(zBase + index + 1, -240, 240),
    ...(layer.groupId ? { groupId: layer.groupId } : {}),
    ...(layer.entrance ? { entrance: layer.entrance } : {}),
    ...(layer.inSec !== undefined ? { inSec: layer.inSec } : {}),
    componentSourceId: ref,
  }));
}

/**
 * Walks every beat in `doc` and expands any layer carrying a matching `componentRef`
 * into concrete editable `StageLayer[]` using `hydrateSkillComponentRef`.
 * Unmatched stamps with readable slots fall back to native Text; regular layers
 * pass through untouched.
 */
export function hydrateDocSkillComponents(
  doc: MotionDoc,
  recipes: SkillComponentRecipe[],
  options?: HydrateSkillOptions | TasteSkillSpec
): { doc: MotionDoc; hydratedCount: number; diagnostics: string[] } {
  const diagnostics: string[] = [];
  let hydratedCount = 0;
  let touched = false;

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
    const beatOptions = { ...opts, mode, aspectRatio: opts.aspectRatio ?? doc.format.aspectRatio, motionSignature: opts.motionSignature ?? doc.motionSignature, thingDefinitions: opts.thingDefinitions ?? doc.thingDefinitions, ...(paletteForMode(mode) ? { palette: paletteForMode(mode) } : {}) };
    const usedIds = new Set(beat.layers.filter((l) => !l.componentRef).map((l) => l.id));
    const nextLayers: StageLayer[] = [];

    for (const layer of beat.layers) {
      // 3A: a stamp carries its identity either as `componentRef` (resolved
      // against the catalog) or as raw `componentSlots` (unresolved ref) —
      // BOTH must hydrate or fall back, never silently collapse to 0 layers.
      if (layer.componentRef || (layer as ComponentRefStampLayer).componentSlots) {
        const stampMode = layer.colorMode === 'auto' ? autoMode : layer.colorMode ?? mode;
        const expanded = layer.componentRef ? hydrateSkillComponentRef(layer as ComponentRefStampLayer, recipes, { ...beatOptions, mode: stampMode, ...(paletteForMode(stampMode) ? { palette: paletteForMode(stampMode) } : {}), occupiedIds: usedIds }) : [];
        if (expanded.length > 0) {
          hydratedCount += 1;
          touched = true;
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
        // 3A: a SkillComponent must never collapse to zero layers.
        const fallback = skillComponentTextFallback(layer, diagnostics);
        if (fallback.length) {
          touched = true;
          for (const child of fallback) {
            let uniqueId = child.id;
            let suffix = 2;
            while (usedIds.has(uniqueId)) uniqueId = bounded(`${child.id}-${suffix++}`, 120);
            usedIds.add(uniqueId);
            nextLayers.push(uniqueId === child.id ? child : { ...child, id: uniqueId });
          }
          continue;
        }
      }

      usedIds.add(layer.id);
      nextLayers.push(layer);
    }

    return { ...beat, layers: nextLayers };
  });

  if (!touched) {
    return { doc: pruneDuplicateSkillChrome(doc), hydratedCount: 0, diagnostics };
  }

  return {
    doc: pruneDuplicateSkillChrome({ ...doc, beats: nextBeats }),
    hydratedCount,
    diagnostics,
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
  const beats = doc.beats.map((beat) => {
    const drop = new Set<number>();
    beat.layers.forEach((layer, index) => { if (isChrome(layer)) drop.add(index); });
    if (!drop.size) return beat;
    // 3A: NEVER silently drop a whole SkillComponent. If every layer of one
    // component would go, keep it unless the component's OWN authored identity
    // (part ids / componentRef / its copy) reads as folio/counter chrome.
    const byComponent = new Map<string, number[]>();
    beat.layers.forEach((layer, index) => {
      if (!layer.componentId) return;
      const members = byComponent.get(layer.componentId) ?? [];
      members.push(index);
      byComponent.set(layer.componentId, members);
    });
    for (const [, members] of byComponent) {
      if (!members.every((index) => drop.has(index))) continue;
      const owned = members.map((index) => beat.layers[index]);
      const probe = {
        kind: 'text' as const,
        id: owned.find((layer) => layer.componentSourceId)?.componentSourceId,
        componentRef: owned.find((layer) => layer.componentRef)?.componentRef,
        componentSourceId: owned.find((layer) => layer.componentSourceId)?.componentSourceId,
        text: owned.filter((layer) => layer.kind === 'text').map((layer) => layer.text).join(' '),
      };
      const role = globalChromeRole(probe);
      if (!role || !globals.has(role)) for (const index of members) drop.delete(index);
    }
    if (!drop.size) return beat;
    changed = true;
    return { ...beat, layers: beat.layers.filter((_, index) => !drop.has(index)) };
  });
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
