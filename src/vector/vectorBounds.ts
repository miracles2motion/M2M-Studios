import paper from 'paper';
import { resolvePixelDimensions, type AspectRatio, type StageLayer } from '../types/motionDoc';
import { createVectorGeometry, parseVectorViewBox } from './pathEditing';
import { vectorPath } from './vectorScene';
import { registerVectorInkMeasure } from '../ops/layerBounds';

const cache = new Map<string, { left: number; top: number; right: number; bottom: number }>();

export function measureVectorInkBox(layer: StageLayer, aspect: AspectRatio): { left: number; top: number; right: number; bottom: number; widthPct: number; heightPct: number } {
  const data = vectorPath(layer); const box = parseVectorViewBox(layer.vectorViewBox);
  const key = JSON.stringify([data, layer.vectorViewBox, layer.vectorStroke.kind, layer.vectorStroke.color, layer.vectorStrokeWidth, layer.vectorStrokeLinecap, layer.vectorStrokeLinejoin, layer.vectorMiterLimit, layer.vectorRepeaterCopies, layer.vectorRepeaterRotation, layer.vectorRepeaterScale, layer.vectorRepeaterOpacityEnd]);
  let local = cache.get(key);
  if (!local) {
    const geometry = createVectorGeometry(data);
    if (layer.vectorStroke.kind !== 'none' && layer.vectorStroke.color !== 'none' && layer.vectorStrokeWidth > 0) {
      geometry.strokeColor = new paper.Color(0, 0, 0); geometry.strokeWidth = layer.vectorStrokeWidth; geometry.strokeCap = layer.vectorStrokeLinecap; geometry.strokeJoin = layer.vectorStrokeLinejoin; geometry.miterLimit = layer.vectorMiterLimit;
    }
    const bounds = geometry.strokeBounds;
    const corners = [[bounds.left, bounds.top], [bounds.right, bounds.top], [bounds.right, bounds.bottom], [bounds.left, bounds.bottom]];
    const points: number[][] = [];
    const cx = box.minX + box.width / 2; const cy = box.minY + box.height / 2;
    for (let i = 0; i < layer.vectorRepeaterCopies; i++) {
      const opacity = 1 + (layer.vectorRepeaterOpacityEnd - 1) * (layer.vectorRepeaterCopies > 1 ? i / (layer.vectorRepeaterCopies - 1) : 0);
      if (opacity <= 0.005) continue;
      const angle = layer.vectorRepeaterRotation * i * Math.PI / 180; const scale = Math.pow(layer.vectorRepeaterScale, i);
      for (const [x, y] of corners) points.push([cx + ((x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle)) * scale, cy + ((x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle)) * scale]);
    }
    local = points.length && data ? { left: Math.min(...points.map((p) => p[0])), top: Math.min(...points.map((p) => p[1])), right: Math.max(...points.map((p) => p[0])), bottom: Math.max(...points.map((p) => p[1])) } : { left: cx, right: cx, top: cy, bottom: cy };
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(key, local);
  }
  const dims = resolvePixelDimensions(aspect, '1080p');
  const scale = dims.width * layer.widthPct / 100 / box.width * layer.scale;
  const cx = box.minX + box.width / 2; const cy = box.minY + box.height / 2;
  const corners = [[local.left, local.top], [local.right, local.top], [local.right, local.bottom], [local.left, local.bottom]];
  const points: number[][] = [];
  const motion = layer.motionTarget;
  if (motion?.dRotDeg) {
    const radius = Math.max(...corners.map(([x, y]) => Math.hypot((x - cx) * scale, (y - cy) * scale * layer.heightScale))) * Math.max(1, 1 + motion.dScale);
    for (const t of [0, 1]) for (const [dx, dy] of [[-radius, -radius], [radius, radius]]) points.push([(layer.x + motion.dxPct * t) / 100 * dims.width + dx, (layer.y + motion.dyPct * t) / 100 * dims.height + dy]);
  } else for (const t of motion ? [0, 1] : [0]) {
    const angle = layer.rotationDeg * Math.PI / 180; const multiplier = 1 + (motion?.dScale ?? 0) * t;
    for (const [x, y] of corners) {
      const dx = (x - cx) * scale * multiplier; const dy = (y - cy) * scale * layer.heightScale * multiplier;
      points.push([(layer.x + (motion?.dxPct ?? 0) * t) / 100 * dims.width + dx * Math.cos(angle) - dy * Math.sin(angle), (layer.y + (motion?.dyPct ?? 0) * t) / 100 * dims.height + dx * Math.sin(angle) + dy * Math.cos(angle)]);
    }
  }
  const left = Math.min(...points.map((p) => p[0])) / dims.width * 100; const right = Math.max(...points.map((p) => p[0])) / dims.width * 100;
  const top = Math.min(...points.map((p) => p[1])) / dims.height * 100; const bottom = Math.max(...points.map((p) => p[1])) / dims.height * 100;
  return { left, right, top, bottom, widthPct: right - left, heightPct: bottom - top };
}

// v0.14.0 (G1): register with layerBounds on load (studio/tests); layerBounds
// itself stays paper-free so lint never drags the vector toolkit into entry JS.
registerVectorInkMeasure(measureVectorInkBox);
