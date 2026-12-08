import { stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import type { SkillComponentRecipe } from '../marketplace/tasteSkillTypes';
import { ensureReadableTextAccent, pickReadableInk, wcagContrastRatio } from '../marketplace/wcagContrast';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';

export type ComponentRefStampLayer = Partial<StageLayer> & {
  headline?: string;
  caption?: string;
};

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

/**
 * Deterministically expands a single layer carrying `componentRef` (matching `recipe.id`)
 * into concrete editable `StageLayer[]` positioned around `(layer.x, layer.y)` with unique
 * IDs, a shared `groupId`, and preserved `text` / `headline` / `caption` / `metricValue` overrides.
 *
 * Returns an empty array if `layer.componentRef` is absent or does not match any recipe.
 */
export function hydrateSkillComponentRef(
  layer: ComponentRefStampLayer,
  recipes: SkillComponentRecipe[]
): StageLayer[] {
  const refId = layer.componentRef?.trim();
  if (!refId) return [];

  const recipe = recipes.find((r) => r.id === refId);
  if (!recipe || !Array.isArray(recipe.layers) || recipe.layers.length === 0) return [];

  const baseId = (layer.id && layer.id.trim()) || `comp-${recipe.id}`;
  const anchorX = typeof layer.x === 'number' ? layer.x : 50;
  const anchorY = typeof layer.y === 'number' ? layer.y : 50;
  const baseZ = typeof layer.z === 'number' ? layer.z : 0;
  const groupId = ((layer.groupId && layer.groupId.trim()) || `skill:${recipe.id}:${baseId}`).slice(0, 64);

  const headlineOverride = typeof layer.headline === 'string' && layer.headline.trim().length > 0 ? layer.headline : undefined;
  const textOverride = typeof layer.text === 'string' && layer.text.trim().length > 0 ? layer.text : undefined;
  const captionOverride = typeof layer.caption === 'string' && layer.caption.trim().length > 0 ? layer.caption : undefined;
  const metricValueOverride =
    typeof layer.metricValue === 'string' && layer.metricValue.trim().length > 0 ? layer.metricValue : undefined;
  const metricLabelOverride =
    typeof layer.metricLabel === 'string' && layer.metricLabel.trim().length > 0 ? layer.metricLabel : undefined;

  // Identify primary and secondary text layer indices in the recipe for clean slot mapping.
  const textIndices: number[] = [];
  recipe.layers.forEach((part, idx) => {
    if (part.kind === 'text') textIndices.push(idx);
  });
  const primaryTextIdx =
    textIndices.find((idx) => {
      const role = recipe.layers[idx]?.textRole;
      return role === 'hero' || role === 'title';
    }) ?? textIndices[0];
  const secondaryTextIdx = textIndices.find((idx) => idx !== primaryTextIdx);

  const expanded: StageLayer[] = [];

  for (let i = 0; i < recipe.layers.length; i++) {
    const part = recipe.layers[i];
    const partId = `${baseId}__p${i + 1}`;
    const localX = typeof part.x === 'number' ? part.x : 0;
    const localY = typeof part.y === 'number' ? part.y : 0;
    const localZ = typeof part.z === 'number' ? part.z : i + 1;

    const merged: Record<string, unknown> = {
      ...part,
      id: partId,
      name: part.name || `${recipe.name} part ${i + 1}`,
      layerRole: part.layerRole || 'component',
      groupId,
      x: clamp(Number((anchorX + localX).toFixed(3)), -30, 130),
      y: clamp(Number((anchorY + localY).toFixed(3)), -30, 130),
      z: clamp(baseZ + localZ, -240, 240),
    };

    // Never leave componentRef on expanded children so re-hydration is idempotent.
    delete merged.componentRef;

    // Inherit optional timing/motion overrides from the stamp layer when provided.
    if (typeof layer.inSec === 'number') merged.inSec = layer.inSec;
    if (typeof layer.outSec === 'number') merged.outSec = layer.outSec;
    if (layer.entrance) merged.entrance = layer.entrance;
    if (layer.easing) merged.easing = layer.easing;
    if (layer.exitAnimation) merged.exitAnimation = layer.exitAnimation;
    if (typeof layer.opacity === 'number') merged.opacity = layer.opacity;
    if (layer.morphId && i === 0) merged.morphId = layer.morphId;

    // Apply text / headline / caption slot overrides.
    if (part.kind === 'text') {
      if (i === primaryTextIdx) {
        if (headlineOverride !== undefined) {
          merged.text = headlineOverride;
        } else if (textOverride !== undefined) {
          merged.text = textOverride;
        }
      } else if (i === secondaryTextIdx) {
        if (captionOverride !== undefined) {
          merged.text = captionOverride;
        } else if (headlineOverride !== undefined && textOverride !== undefined) {
          merged.text = textOverride;
        }
      }
    }

    // Apply metric overrides if present on a metric part.
    if (part.kind === 'metric') {
      if (metricValueOverride !== undefined) {
        merged.metricValue = metricValueOverride;
      } else if (textIndices.length === 0 && (headlineOverride || textOverride)) {
        merged.metricValue = (headlineOverride || textOverride)!.slice(0, 32);
      }
      if (metricLabelOverride !== undefined) {
        merged.metricLabel = metricLabelOverride;
      } else if (captionOverride !== undefined) {
        merged.metricLabel = captionOverride.slice(0, 80);
      }
    }

    expanded.push(stageLayerSchema.parse(merged));
  }

  return expanded;
}

/**
 * Walks every beat in `doc` and expands any layer carrying a matching `componentRef`
 * into concrete editable `StageLayer[]` using `hydrateSkillComponentRef`.
 * Unmatched or regular layers pass through untouched.
 */
export function hydrateDocSkillComponents(
  doc: MotionDoc,
  recipes: SkillComponentRecipe[]
): { doc: MotionDoc; hydratedCount: number } {
  if (!recipes.length) return { doc, hydratedCount: 0 };

  let hydratedCount = 0;

  const nextBeats = doc.beats.map((beat) => {
    const usedIds = new Set<string>();
    const nextLayers: StageLayer[] = [];

    for (const layer of beat.layers) {
      if (layer.componentRef) {
        const expanded = hydrateSkillComponentRef(layer as ComponentRefStampLayer, recipes);
        if (expanded.length > 0) {
          hydratedCount += 1;
          for (const child of expanded) {
            let uniqueId = child.id;
            let suffix = 2;
            while (usedIds.has(uniqueId)) {
              uniqueId = `${child.id}_${suffix++}`;
            }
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

  const fixLayer = (layer: StageLayer, bgBaseHex: string): StageLayer => {
    if (layer.kind !== 'text' && layer.kind !== 'metric') return layer;
    const rawColor = typeof layer.customColor === 'string' ? layer.customColor.trim() : '';
    if (!rawColor || !HEX_COLOR_RE.test(rawColor)) return layer;

    const rawBoxFill = typeof layer.boxStyle?.fill === 'string' ? layer.boxStyle.fill.trim() : '';
    const surfaceHex = rawBoxFill && HEX_COLOR_RE.test(rawBoxFill) ? rawBoxFill : bgBaseHex;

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
      const updated = fixLayer(layer, bgBaseHex);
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
