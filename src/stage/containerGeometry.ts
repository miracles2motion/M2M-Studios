import type { StageLayer } from '../types/motionDoc';
import { unscaledLayerBoxPx, type TextBoxTypography } from '../types/layerBoxModel';
import { resolveLayoutPadding, type LayoutOptions } from '../types/layoutContainers';
import { parseVectorViewBox } from '../vector/pathEditing';

/** A frame is a parent only when it owns children; ordinary SVG contour groups remain independent. */
export function isCardContainer(layer: StageLayer): boolean {
  return Boolean(layer.autoLayout || (layer.kind === 'vector' && /(?:frame|surface|card|panel|backdrop|background)/i.test(`${layer.name ?? ''} ${layer.componentSourceId ?? ''}`) && (layer.vectorFill?.kind !== 'none' || layer.vectorPrimitive === 'roundedRectangle' || layer.vectorPrimitive === 'rectangle')) || (layer.kind === 'shape' && (layer.shapeKind === 'frameBox' || /(?:frame|card|panel|backdrop)/i.test(layer.name ?? ''))));
}

export function containerParent(layer: StageLayer, siblings: readonly StageLayer[]): StageLayer | undefined {
  const safe = (id: string): StageLayer | undefined => {
    const byId = new Map(siblings.map((item) => [item.id, item])); let cursor = byId.get(id); const seen = new Set([layer.id]);
    while (cursor && !seen.has(cursor.id)) { seen.add(cursor.id); if (cursor.parentLayerId) cursor = byId.get(cursor.parentLayerId); else if (cursor.layoutParentId && byId.get(cursor.layoutParentId)?.autoLayout) cursor = byId.get(cursor.layoutParentId); else return byId.get(id); }
    return undefined;
  };
  if (layer.parentLayerId) { const parent = safe(layer.parentLayerId); if (parent) return parent; }
  if (layer.layoutParentId) { const parent = safe(layer.layoutParentId); if (parent?.autoLayout) return parent; }
  if (!layer.groupId || !layer.componentId || !['text', 'metric'].includes(layer.kind)) return undefined;
  return siblings.find((item) => item.id !== layer.id && item.groupId === layer.groupId && item.componentId === layer.componentId && isCardContainer(item));
}

export function containerChildren(parent: StageLayer, siblings: readonly StageLayer[]): StageLayer[] {
  return siblings.filter((layer) => containerParent(layer, siblings)?.id === parent.id);
}

/** No authored rotation/scale is included: this is the plane the children live in. */
export function containerBoxPx(layer: StageLayer, width: number, height: number, typography?: TextBoxTypography, widthOverride?: number): { width: number; height: number } {
  const w = Math.max(1, widthOverride ?? layer.widthPct / 100 * width);
  if (layer.kind === 'vector' || layer.kind === 'rig_part') {
    const box = parseVectorViewBox(layer.vectorViewBox);
    return { width: w, height: Math.max(1, w * box.height / box.width * (layer.heightScale ?? 1)) };
  }
  const measured = unscaledLayerBoxPx(widthOverride === undefined ? layer : { ...layer, widthPct: w / width * 100 }, width, height, typography);
  return { width: w, height: Math.max(1, measured.heightPx) };
}

/** Shared parent-relative padding: legacy padding remains stage-percent; explicit fields may use parent percent or mu. */
export function containerPadding(parent: StageLayer, box: { width: number; height: number }, width: number, height: number): { left: number; right: number; top: number; bottom: number } {
  const auto = parent.autoLayout;
  if (!auto) return { left: 0, right: 0, top: 0, bottom: 0 };
  const stageBox = { x: 0, y: 0, widthPct: box.width / width * 100, heightPct: box.height / height * 100 };
  const mu = Math.min(width, height) / 100;
  const edges = resolveLayoutPadding(stageBox, { ...auto, muXPct: mu / width * 100, muYPct: mu / height * 100 } as LayoutOptions);
  return { left: edges.left / Math.max(0.001, stageBox.widthPct) * 100, right: edges.right / Math.max(0.001, stageBox.widthPct) * 100, top: edges.top / Math.max(0.001, stageBox.heightPct) * 100, bottom: edges.bottom / Math.max(0.001, stageBox.heightPct) * 100 };
}

/** Explicit local coordinates opt in; existing parent links and auto-layout results are stage-global. */
export function localContainerPosition(layer: StageLayer, parent: StageLayer, width: number, height: number, typography?: TextBoxTypography, parentWidth?: number, parentCenter?: { x: number; y: number }): { x: number; y: number; width: number } {
  const box = containerBoxPx(parent, width, height, typography, parentWidth);
  const { left, right, top, bottom } = containerPadding(parent, box, width, height);
  const innerW = Math.max(0, box.width * (1 - (left + right) / 100));
  const innerH = Math.max(0, box.height * (1 - (top + bottom) / 100));
  const local = layer.containerCoordinates === 'local';
  return { x: local ? (left / 100 * box.width - box.width / 2) + layer.x / 100 * innerW : (layer.x - (parentCenter ? parentCenter.x / width * 100 : parent.x)) / 100 * width, y: local ? (top / 100 * box.height - box.height / 2) + layer.y / 100 * innerH : (layer.y - (parentCenter ? parentCenter.y / height * 100 : parent.y)) / 100 * height, width: layer.widthPct / 100 * (local ? innerW : width) };
}

export function containerRadius(layer: StageLayer, boxHeight: number): number {
  return Math.max(0, Math.min(layer.cornerRadiusPx ?? layer.glassmorphic?.cornerRadius ?? (layer.vectorPrimitive === 'roundedRectangle' ? layer.vectorCornerRadius ?? 0 : 0), boxHeight / 2));
}

/** The parent owns the common plane; a duplicate identical Skill tilt must not be projected twice. */
export function childOfComposite(layer: StageLayer, parent: StageLayer): StageLayer {
  const duplicate = Boolean((parent.groupId && parent.groupId === layer.groupId || layer.containerCoordinates === 'local') && parent.rot3dX === layer.rot3dX && parent.rot3dY === layer.rot3dY && (parent.rot3dX || parent.rot3dY));
  return { ...layer, parentLayerId: undefined, layoutParentId: undefined, ...(duplicate ? { rot3dX: 0, rot3dY: 0, rot3dZ: 0, perspectivePx: 960, zDepth: 0 } : {}) };
}

/** Stage-space authored center for a local child, recursively through nested containers. */
export function containerStagePosition(layer: StageLayer, siblings: readonly StageLayer[], width: number, height: number, typography?: TextBoxTypography, seen = new Set<string>()): { x: number; y: number; width: number } {
  const own = { x: layer.x / 100 * width, y: layer.y / 100 * height, width: layer.widthPct / 100 * width };
  if (layer.containerCoordinates !== 'local' || seen.has(layer.id)) return own;
  const parent = containerParent(layer, siblings); if (!parent) return own;
  seen.add(layer.id);
  const point = containerStagePosition(parent, siblings, width, height, typography, seen);
  const local = localContainerPosition(layer, parent, width, height, typography, point.width);
  return { x: point.x + local.x, y: point.y + local.y, width: local.width };
}

/** Convert explicit local authored x/y and keyframes to the common stage plane before evaluation. */
export function containerChildRenderLayer(layer: StageLayer, parent: StageLayer, siblings: readonly StageLayer[], width: number, height: number, typography?: TextBoxTypography): StageLayer {
  const base = childOfComposite(layer, parent);
  if (layer.containerCoordinates !== 'local') return base;
  const point = containerStagePosition(layer, siblings, width, height, typography);
  const parentPoint = containerStagePosition(parent, siblings, width, height, typography);
  const plane = containerBoxPx(parent, width, height, typography, parentPoint.width);
  const padding = containerPadding(parent, plane, width, height);
  const xRatio = Math.max(0, 1 - (padding.left + padding.right) / 100);
  const yRatio = Math.max(0, 1 - (padding.top + padding.bottom) / 100);
  const xBase = parentPoint.x - plane.width / 2 + padding.left / 100 * plane.width;
  const yBase = parentPoint.y - plane.height / 2 + padding.top / 100 * plane.height;
  const mapKey = (key: NonNullable<StageLayer['motionKeyframes']>[number]) => key.channel === 'x' ? { ...key, value: (xBase + key.value / 100 * plane.width * xRatio) / width * 100 } : key.channel === 'y' ? { ...key, value: (yBase + key.value / 100 * plane.height * yRatio) / height * 100 } : key.channel === 'widthPct' ? { ...key, value: key.value / 100 * plane.width * xRatio / width * 100 } : key;
  const motionModifiers = base.motionModifiers.map((modifier) => modifier.channel === 'x' ? { ...modifier, amplitude: modifier.amplitude * plane.width * xRatio / width } : modifier.channel === 'y' ? { ...modifier, amplitude: modifier.amplitude * plane.height * yRatio / height } : modifier);
  const motionTarget = base.motionTarget ? { ...base.motionTarget, dxPct: base.motionTarget.dxPct * plane.width * xRatio / width, dyPct: base.motionTarget.dyPct * plane.height * yRatio / height } : undefined;
  return { ...base, x: point.x / width * 100, y: point.y / height * 100, widthPct: point.width / width * 100, motionKeyframes: base.motionKeyframes.map(mapKey), motionModifiers, motionTarget };
}
