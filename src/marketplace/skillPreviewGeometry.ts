import type { SkillComponentRecipe, SkillRecipeLayer } from './tasteSkillTypes';
import { parseVectorViewBox } from '../vector/pathEditing';

export const SKILL_PREVIEW_STAGE_WIDTH = 1600;
export const SKILL_PREVIEW_STAGE_HEIGHT = 900;
export const SKILL_PREVIEW_STAGE_ASPECT = SKILL_PREVIEW_STAGE_WIDTH / SKILL_PREVIEW_STAGE_HEIGHT;
export const SKILL_PREVIEW_SAFE_AREA = 0.72;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const coord = (value: unknown) => finite(value) ? value : 0;

export function skillPreviewLayerWidth(layer: SkillRecipeLayer): number {
  return finite(layer.widthPct) ? clamp(layer.widthPct, 0.5, 100) : 68;
}

export function skillPreviewLayerHeight(layer: SkillRecipeLayer): number {
  const heightScale = finite(layer.heightScale) ? clamp(layer.heightScale, 0.1, 3) : 1;
  if (layer.kind === 'vector') {
    const rawViewBox: unknown = layer.vectorViewBox;
    const viewBox = typeof rawViewBox === 'string' ? rawViewBox : Array.isArray(rawViewBox) ? rawViewBox.join(' ') : undefined;
    const box = parseVectorViewBox(viewBox);
    return skillPreviewLayerWidth(layer) * (box.height / box.width) * heightScale * SKILL_PREVIEW_STAGE_ASPECT;
  }
  if (layer.kind === 'text') {
    const font = finite(layer.fontSizeMu) ? layer.fontSizeMu : layer.textRole === 'hero' ? 8 : layer.textRole === 'title' ? 5 : 4;
    const line = finite(layer.lineHeight) ? layer.lineHeight : 1.15;
    const padding = finite(layer.boxStyle?.paddingYMu) ? layer.boxStyle.paddingYMu * 2 : 0;
    return Math.max(8, Math.min(34, font * line * 1.5 + padding));
  }
  if (layer.kind === 'metric') return 24;
  if (layer.kind === 'widget') return 40;
  if (layer.kind === 'model3d') return 34;
  if (layer.kind === 'shape' && layer.shapeKind === 'pillLine') return Math.max(1, 2 * heightScale);
  return 24 * (layer.kind === 'shape' ? heightScale : 1);
}

export function skillPreviewTilt(layer: SkillRecipeLayer) {
  const x = finite(layer.rot3dX) ? clamp(layer.rot3dX, -180, 180) : 0;
  const y = finite(layer.rot3dY) ? clamp(layer.rot3dY, -180, 180) : 0;
  const z = clamp((finite(layer.rot3dZ) ? layer.rot3dZ : 0) + (finite(layer.rotationDeg) ? layer.rotationDeg : 0), -360, 360);
  const authoredPerspective = finite(layer.perspectivePx) ? clamp(layer.perspectivePx, 120, 4000) : 960;
  const radius = Math.hypot(skillPreviewLayerWidth(layer) * SKILL_PREVIEW_STAGE_WIDTH / 100, skillPreviewLayerHeight(layer) * SKILL_PREVIEW_STAGE_HEIGHT / 100) / 2;
  const perspective = Math.max(authoredPerspective, radius * 1.05);
  const scale = finite(layer.scale) ? clamp(layer.scale, 0.25, 3.5) : 1;
  return { x, y, z, perspective, scale };
}

/** Project a layer's corners in square 1600×900 stage pixels before fitting it. */
function projectedExtents(width: number, height: number, tilt: ReturnType<typeof skillPreviewTilt>) {
  const rx = tilt.x * Math.PI / 180, ry = tilt.y * Math.PI / 180, rz = tilt.z * Math.PI / 180;
  const points = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => {
    let x = sx * width / 2 * tilt.scale, y = sy * height / 2 * tilt.scale;
    const zx = x * Math.cos(rz) - y * Math.sin(rz), zy = x * Math.sin(rz) + y * Math.cos(rz);
    const xx = zx * Math.cos(ry), zz = -zx * Math.sin(ry);
    const yy = zy * Math.cos(rx) - zz * Math.sin(rx);
    const z = zy * Math.sin(rx) + zz * Math.cos(rx);
    const perspective = tilt.perspective / Math.max(tilt.perspective * 0.08, tilt.perspective - z);
    x = xx * perspective; y = yy * perspective;
    return { x, y };
  }));
  return { left: Math.min(...points.map((point) => point.x)), right: Math.max(...points.map((point) => point.x)), top: Math.min(...points.map((point) => point.y)), bottom: Math.max(...points.map((point) => point.y)) };
}

export function skillPreviewGeometry(recipe: SkillComponentRecipe) {
  const positioned = recipe.layers.length === 1 || recipe.layers.some((layer) => finite(layer.x) || finite(layer.y));
  const entries = recipe.layers.map((layer) => {
    const width = skillPreviewLayerWidth(layer), height = skillPreviewLayerHeight(layer), x = coord(layer.x), y = coord(layer.y);
    const tilt = skillPreviewTilt(layer);
    const extent = projectedExtents(width * SKILL_PREVIEW_STAGE_WIDTH / 100, height * SKILL_PREVIEW_STAGE_HEIGHT / 100, tilt);
    return { x, y, width, height, tilt, left: x * SKILL_PREVIEW_STAGE_WIDTH / 100 + extent.left, right: x * SKILL_PREVIEW_STAGE_WIDTH / 100 + extent.right, top: y * SKILL_PREVIEW_STAGE_HEIGHT / 100 + extent.top, bottom: y * SKILL_PREVIEW_STAGE_HEIGHT / 100 + extent.bottom };
  });
  const bounds = entries.length ? {
    left: Math.min(...entries.map((entry) => entry.left)), right: Math.max(...entries.map((entry) => entry.right)),
    top: Math.min(...entries.map((entry) => entry.top)), bottom: Math.max(...entries.map((entry) => entry.bottom)),
  } : { left: -400, right: 400, top: -200, bottom: 200 };
  const width = Math.max(1, bounds.right - bounds.left), height = Math.max(1, bounds.bottom - bounds.top);
  const centerX = (bounds.left + bounds.right) / 2, centerY = (bounds.top + bounds.bottom) / 2;
  // Compact specimens (22–34% authored width) need up to ~3.27× to occupy 72%. Very thin rules stay intentionally small.
  const widthPct = width / SKILL_PREVIEW_STAGE_WIDTH * 100;
  const cap = widthPct >= 18 && widthPct <= 36 ? 3.3 : 2.2;
  const fitScale = Math.min(SKILL_PREVIEW_STAGE_WIDTH * SKILL_PREVIEW_SAFE_AREA / width, SKILL_PREVIEW_STAGE_HEIGHT * SKILL_PREVIEW_SAFE_AREA / height, cap);
  return { positioned, entries, bounds: { ...bounds, width, height }, centerX, centerY, fitScale };
}

export function skillPreviewTransform(layer: SkillRecipeLayer, positioned: boolean, fitScale = 1): string | undefined {
  const tilt = skillPreviewTilt(layer);
  const transforms: string[] = positioned ? ['translate(-50%, -50%)'] : [];
  if (tilt.x || tilt.y) transforms.push(`perspective(${tilt.perspective * fitScale / SKILL_PREVIEW_STAGE_WIDTH * 100}cqw)`, `rotateX(${tilt.x}deg)`, `rotateY(${tilt.y}deg)`);
  if (tilt.z) transforms.push(`rotateZ(${tilt.z}deg)`);
  if (tilt.scale !== 1) transforms.push(`scale(${tilt.scale})`);
  return transforms.length ? transforms.join(' ') : undefined;
}

export function skillPreview3dLabel(layer: SkillRecipeLayer): string {
  const assembly = typeof layer.assembly3d === 'string' ? layer.assembly3d : '';
  if (assembly === 'ShaderStage3D' && typeof layer.shaderPreset === 'string' && layer.shaderPreset) return layer.shaderPreset;
  if (assembly && assembly !== 'Primitive3D') return assembly;
  if (typeof layer.primitiveShape === 'string' && layer.primitiveShape) return layer.primitiveShape;
  return assembly || (typeof layer.shaderPreset === 'string' && layer.shaderPreset ? layer.shaderPreset : '3D');
}

export function skillPreviewWidgetReadout(layer: SkillRecipeLayer): string {
  const data = layer.widgetData;
  const explicit = [data?.secondaryText, data?.primaryText].find((value) => typeof value === 'string' && /^[-+]?\d+(?:\.\d+)?%$/.test(value.trim()));
  if (typeof explicit === 'string') return explicit.trim();
  if (Array.isArray(data?.values) && data.values.length === 1 && finite(data.values[0])) return `${data.values[0]}%`;
  return finite(layer.widthPct) && layer.widthPct > 0 ? `${layer.widthPct}%` : '';
}
