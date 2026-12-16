import { stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import type { SkillComponentRecipe, SkillVariableModePalette, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { collectSkillSlotTokens, fillSkillSlotTokens } from '../marketplace/skillImport';
import { ensureReadableTextAccent, pickReadableInk, wcagContrastRatio } from '../marketplace/wcagContrast';
import { resolveAccessibleStagePalette, resolveLayerBackingFill, resolveStageMode } from '../stage/stageContrast';

export type ComponentRefStampLayer = Partial<StageLayer> & {
  headline?: string;
  caption?: string;
  slotValues?: Record<string, string>;
  slots?: Record<string, string>;
};

export interface HydrateSkillOptions { mode?: 'light' | 'dark'; palette?: Partial<SkillVariableModePalette>; skill?: TasteSkillSpec }
const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));
const refFields = new Set(['parentLayerId', 'layoutParentId', 'cursorTargetLayerId', 'connectorFromLayerId', 'connectorToLayerId', 'duplicatorPathLayerId', 'frameAssetLayerId', 'sourceLayerId', 'pathLayerId', 'vectorSymbolSourceId', 'focusAnchorA', 'focusAnchorB']);

function slotLabel(slot: string): string {
  return slot.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

function paletteFor(options?: HydrateSkillOptions | TasteSkillSpec): Partial<SkillVariableModePalette> | undefined {
  if (!options) return undefined;
  const opts = 'skill' in options || 'mode' in options || 'palette' in options ? options as HydrateSkillOptions : { skill: options as TasteSkillSpec };
  const skill = opts.skill;
  const mode = opts.mode ?? skill?.variableModes?.activeMode;
  return opts.palette ?? (skill?.variableModes && mode ? skill.variableModes[mode] : skill?.palette);
}

const colorFields = new Set(['color', 'secondaryColor', 'customColor', 'primitiveColor', 'emissiveColor', 'fill', 'borderColor', 'widgetBgColor', 'widgetBorderColor', 'itemColors', 'particlePalette', 'cursorColor', 'envBounceColor']);
function resolveSemantic(value: unknown, palette?: Partial<SkillVariableModePalette>, field = ''): unknown {
  if (!palette) return value;
  if (typeof value === 'string') {
    const token = value.match(/^(?:var\(--(?:skill|m2m)-([a-zA-Z]+)\)|\{\{\s*(?:(?:palette|skill|tokens)\.)?([A-Za-z]+)\s*\}\}|token:([A-Za-z]+)|([A-Za-z]+))$/);
    const key = token?.slice(1).find(Boolean);
    if (key && (token?.[4] === undefined || colorFields.has(field)) && key in palette && typeof palette[key as keyof SkillVariableModePalette] === 'string') return palette[key as keyof SkillVariableModePalette];
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveSemantic(v, palette, field));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveSemantic(v, palette, k)]));
  return value;
}

function remapReferences(value: unknown, ids: Map<string, string>, field = ''): unknown {
  if (typeof value === 'string') return refFields.has(field) ? ids.get(value) ?? value : value;
  if (Array.isArray(value)) return value.map((v) => field === 'vectorSourceIds' && typeof v === 'string' ? ids.get(v) ?? v : remapReferences(v, ids, field));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remapReferences(v, ids, k)]));
  return value;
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
  const anchorX = typeof layer.x === 'number' ? layer.x : 50;
  const anchorY = typeof layer.y === 'number' ? layer.y : 50;
  const baseZ = typeof layer.z === 'number' ? layer.z : 0;
  const groupId = (layer.groupId?.trim() || `skill:${recipe.id}:${baseId}`).slice(0, 64);
  const ids = new Map<string, string>();
  const partIds: string[] = [];
  const occupied = new Set<string>();
  recipe.layers.forEach((part, i) => {
    if (!part.id) { partIds[i] = ''; return; }
    let candidate = `${baseId}__${part.id}`;
    let suffix = 2;
    while (occupied.has(candidate)) candidate = `${baseId}__${part.id}-${suffix++}`;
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
  const allTokens = collectSkillSlotTokens(recipe.layers);
  const findSlot = (patterns: RegExp[]) => declared.find((slot) => patterns.some((p) => p.test(slot))) ?? allTokens.find((slot) => patterns.some((p) => p.test(slot)));
  const headlineSlot = findSlot([/^headline$|^title$|^heading$|^text$/i]);
  const captionSlot = findSlot([/^caption$|^body$|^subtitle$|^message$/i]);
  if (headline && headlineSlot && slots[headlineSlot] === undefined) slots[headlineSlot] = headline;
  if (caption && captionSlot && slots[captionSlot] === undefined) slots[captionSlot] = caption;
  if (layer.metricValue?.trim()) { const slot = findSlot([/^value$|^metric$|^stat$|^number$/i]); if (slot && slots[slot] === undefined) slots[slot] = layer.metricValue; }
  if (layer.metricLabel?.trim()) { const slot = findSlot([/^label$|^unit$/i]); if (slot && slots[slot] === undefined) slots[slot] = layer.metricLabel; }
  const palette = paletteFor(options);
  const defaults: Record<string, string> = {};
  for (const slot of new Set([...declared, ...allTokens])) if (slots[slot] === undefined) defaults[slot] = /^(value|metric|stat|number)$/i.test(slot) ? '0' : /^(color|primaryColor|accentColor)$/i.test(slot) ? palette?.accent ?? '#6366F1' : slotLabel(slot);
  const values = { ...defaults, ...slots };

  return recipe.layers.map((part, i) => {
    let id = part.id ? partIds[i] : `${baseId}__p${i + 1}`;
    let suffix = 2; while (occupied.has(id) && !part.id) id = `${baseId}__p${i + 1}-${suffix++}`;
    occupied.add(id);
    const localX = typeof part.x === 'number' ? part.x : 0;
    const localY = typeof part.y === 'number' ? part.y : 0;
    const localZ = typeof part.z === 'number' ? part.z : i + 1;
    const merged = remapReferences(resolveSemantic(fillSkillSlotTokens(part, values), palette), ids) as Record<string, unknown>;
    merged.id = id;
    merged.name = part.name || `${recipe.name} part ${i + 1}`;
    merged.layerRole = part.layerRole || 'component';
    merged.groupId = part.groupId && groups.size > 1 ? `${groupId}:${part.groupId}`.slice(0, 64) : part.groupId && part.groupId !== recipe.id && !layer.groupId ? `${groupId}:${part.groupId}`.slice(0, 64) : groupId;
    if (part.id && !part.componentSourceId) merged.componentSourceId = part.id;
    merged.x = clamp(Number((anchorX + localX).toFixed(3)), -500, 600);
    merged.y = clamp(Number((anchorY + localY).toFixed(3)), -500, 600);
    merged.z = clamp(baseZ + localZ, -240, 240);
    delete merged.componentRef;
    if (typeof layer.inSec === 'number') merged.inSec = layer.inSec;
    if (typeof layer.outSec === 'number') merged.outSec = layer.outSec;
    if (layer.entrance) merged.entrance = layer.entrance;
    if (layer.easing) merged.easing = layer.easing;
    if (layer.exitAnimation) merged.exitAnimation = layer.exitAnimation;
    if (typeof layer.opacity === 'number') merged.opacity = layer.opacity;
    if (layer.morphId && i === 0) merged.morphId = layer.morphId;
    if (part.kind === 'text') {
      if (i === primary && headline && !headlineSlot) merged.text = headline;
      else if (i === secondary && caption && !captionSlot) merged.text = caption;
    }
    if (part.kind === 'metric') {
      if (layer.metricValue?.trim()) merged.metricValue = layer.metricValue;
      else if (textIndices.length === 0 && headline && !findSlot([/^value$|^metric$|^stat$|^number$/i])) merged.metricValue = headline.slice(0, 32);
      if (layer.metricLabel?.trim()) merged.metricLabel = layer.metricLabel;
      else if (caption && !findSlot([/^label$|^unit$/i])) merged.metricLabel = caption.slice(0, 80);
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
  if (!recipes.length) return { doc, hydratedCount: 0 };

  let hydratedCount = 0;

  const nextBeats = doc.beats.map((beat) => {
    const explicitMode = options && 'mode' in options ? options.mode : undefined;
    const mode = explicitMode ?? resolveStageMode(doc, beat);
    const opts = options && ('skill' in options || 'mode' in options || 'palette' in options) ? options as HydrateSkillOptions : options ? { skill: options as TasteSkillSpec } : {};
    const beatOptions = { ...opts, mode, ...(opts.palette ? {} : doc.brandKit.variableModes?.[mode] ? { palette: doc.brandKit.variableModes[mode] } : {}) };
    const usedIds = new Set(beat.layers.filter((l) => !l.componentRef).map((l) => l.id));
    const nextLayers: StageLayer[] = [];

    for (const layer of beat.layers) {
      if (layer.componentRef) {
        const expanded = hydrateSkillComponentRef(layer as ComponentRefStampLayer, recipes, beatOptions);
        if (expanded.length > 0) {
          hydratedCount += 1;
          const remapped = new Map<string, string>();
          for (const child of expanded) {
            let uniqueId = child.id;
            let suffix = 2;
            while (usedIds.has(uniqueId)) uniqueId = `${child.id}-${suffix++}`;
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
    return { doc, hydratedCount: 0 };
  }

  return {
    doc: { ...doc, beats: nextBeats },
    hydratedCount,
  };
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/**
 * Post-commit WCAG AA contrast auto-fix:
 * For any `text` or `metric` layer with an explicit hex `customColor` whose contrast ratio
 * against its backing surface (`boxStyle.fill` if hex, otherwise the beat's stage mood hex)
 * falls below `minRatio` (4.5:1), smoothly lifts `customColor` via `ensureReadableTextAccent`
 * (falling back to `pickReadableInk`) so Co-Director can never commit invisible dark-on-dark
 * or washed-out light-on-light text.
 */
export function autoFixLowContrastText(
  doc: MotionDoc,
  minRatio = 4.5
): { doc: MotionDoc; fixedCount: number } {
  let fixedCount = 0;

  const fixLayer = (layer: StageLayer, bgBaseHex: string, siblings: readonly StageLayer[], beat: MotionDoc['beats'][number]): StageLayer => {
    if (layer.kind !== 'text' && layer.kind !== 'metric') return layer;
    const rawColor = typeof layer.customColor === 'string' ? layer.customColor.trim() : '';
    if (!rawColor || !HEX_COLOR_RE.test(rawColor)) return layer;

    const surfaceHex = resolveLayerBackingFill(layer, siblings, bgBaseHex, doc, beat);

    if (wcagContrastRatio(rawColor, surfaceHex) >= minRatio) return layer;

    let lifted = ensureReadableTextAccent(rawColor, surfaceHex, minRatio);
    if (wcagContrastRatio(lifted, surfaceHex) < minRatio) {
      lifted = pickReadableInk(surfaceHex);
    }
    fixedCount += 1;
    return { ...layer, customColor: lifted };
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
