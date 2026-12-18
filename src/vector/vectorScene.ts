import {
  resolvePixelDimensions,
  type MotionDoc,
  type StageLayer,
  type VectorPaint,
} from '../types/motionDoc';
import { createVectorGeometry, parseVectorViewBox, pointsToCubicSvgPath, roughenVectorPath, transformVectorPath, vectorPrimitiveToPath } from './pathEditing';
import type { VectorPoint } from './pathEditing';
import { applyVectorModifiers } from './vectorModifiers';
import { resolveGradientStops as resolveOklabStops } from './oklab';

const roughPathCache = new Map<string, string>();

/**
 * Phase 6 (C1b): squircle for rect/roundedRectangle/superellipse primitives.
 * `smoothing` 0..1 maps to a superellipse exponent 2..8 sampled at 40 points
 * in the legacy rect footprint (x 10..90, y 15..85). `0` is never called —
 * the legacy sharp path stays byte-identical.
 */
export function squirclePath(smoothing: number): string {
  const s = Math.min(1, Math.max(0, smoothing));
  const exponent = 2 + s * 6;
  const power = 2 / exponent;
  const pts: VectorPoint[] = [];
  const N = 40;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a);
    const si = Math.sin(a);
    pts.push({
      x: 50 + 40 * Math.sign(c) * Math.pow(Math.abs(c), power),
      y: 50 + 35 * Math.sign(si) * Math.pow(Math.abs(si), power),
    });
  }
  return pointsToCubicSvgPath(pts, true);
}

const SQUIRCLE_PRIMITIVES = new Set(['rectangle', 'roundedRectangle', 'superellipse']);

const primitiveFitCache = new Map<string, string>();

/**
 * Built-in primitives generate legacy `0..100` geometry, but Stage SVG and
 * Canvas/MP4 export map `vectorViewBox` units onto the layer's `widthPct` box.
 * When a layer authors a non-default box (e.g. `0 0 320 220`), fit the
 * primitive's bounds onto the full viewBox — centered, stretch-to-fill — so
 * cards fill their frame and circles orbit their own center instead of
 * drifting through the top-left quadrant. The default `0 0 100 100` box is
 * byte-identical to the legacy geometry. Shared by Stage and export through
 * `vectorPath()`, so both renderers always agree.
 */
export function fitPrimitiveToViewBox(path: string, viewBox?: string): string {
  if (!path) return path;
  const box = parseVectorViewBox(viewBox);
  if (box.minX === 0 && box.minY === 0 && box.width === 100 && box.height === 100) return path;
  const key = `${path}|${box.minX}|${box.minY}|${box.width}|${box.height}`;
  const cached = primitiveFitCache.get(key);
  if (cached !== undefined) return cached;
  let fitted = path;
  try {
    const bounds = createVectorGeometry(path).bounds;
    const bw = bounds.width;
    const bh = bounds.height;
    const sx = bw > 1e-6 ? box.width / bw : bh > 1e-6 ? box.height / bh : 1;
    const sy = bh > 1e-6 ? box.height / bh : sx;
    const tx =
      bw > 1e-6
        ? box.minX - bounds.x * sx
        : box.minX + box.width / 2 - (bounds.x + bw / 2) * sx;
    const ty =
      bh > 1e-6
        ? box.minY - bounds.y * sy
        : box.minY + box.height / 2 - (bounds.y + bh / 2) * sy;
    if (Math.abs(sx - 1) > 1e-9 || Math.abs(sy - 1) > 1e-9 || Math.abs(tx) > 1e-9 || Math.abs(ty) > 1e-9) {
      fitted = transformVectorPath(path, [sx, 0, 0, sy, tx, ty]);
    }
  } catch {
    fitted = path;
  }
  if (primitiveFitCache.size >= 512) primitiveFitCache.delete(primitiveFitCache.keys().next().value!);
  primitiveFitCache.set(key, fitted);
  return fitted;
}

export function vectorPath(layer: StageLayer): string {
  const fromPrimitive =
    layer.vectorPrimitive !== 'path' && !layer.vectorPathData?.trim();
  const smoothing = layer.vectorCornerSmoothing ?? 0;
  if (fromPrimitive && smoothing > 0 && SQUIRCLE_PRIMITIVES.has(layer.vectorPrimitive ?? '')) {
    const base = fitPrimitiveToViewBox(squirclePath(smoothing), layer.vectorViewBox);
    const roughness = layer.vectorRoughness ?? 0;
    if (!base || roughness <= 0.001) return base;
    return roughenVectorPath(base, roughness, layer.vectorSeed ?? 1, parseVectorViewBox(layer.vectorViewBox).width);
  }
  const base =
    layer.vectorPrimitive === 'path'
      ? (layer.vectorPathData ?? '')
      : layer.vectorPathData?.trim()
      ? layer.vectorPathData
      : fitPrimitiveToViewBox(
          vectorPrimitiveToPath(
            layer.vectorPrimitive ?? 'path',
            layer.vectorPoints,
            layer.vectorInnerRadius,
            layer.vectorCornerRadius,
            {
              outerRadius: layer.vectorOuterRadius,
              arcStart: layer.vectorArcStart,
              arcEnd: layer.vectorArcEnd,
              turns: layer.vectorTurns,
              waves: layer.vectorWaves,
              amplitude: layer.vectorAmplitude,
            }
          ),
          layer.vectorViewBox
        );

  const roughness = layer.vectorRoughness ?? 0;
  if (!base || roughness <= 0.001) return base;
  const seed = layer.vectorSeed ?? 1;
  const vb = parseVectorViewBox(layer.vectorViewBox);
  const key = `${base}|${roughness.toFixed(3)}|${seed}|${vb.width}`;
  const cached = roughPathCache.get(key);
  if (cached !== undefined) return cached;
  const roughened = roughenVectorPath(base, roughness, seed, vb.width);
  if (roughPathCache.size >= 256) roughPathCache.delete(roughPathCache.keys().next().value!);
  roughPathCache.set(key, roughened);
  return roughened;
}

/**
 * Milestone B (Phase 5 item 10): render-time path with the non-destructive
 * `vectorModifiers[]` stack applied. The authored base (`vectorPathData` /
 * primitive params) is never mutated; node editing keeps reading the base via
 * `vectorPath()`. Time only affects `sketchBoil` (stepped, deterministic).
 */
export function vectorRenderPath(layer: StageLayer, timeSec = 0): string {
  const base = vectorPath(layer);
  const mods = layer.vectorModifiers ?? [];
  if (!base || mods.every((mod) => mod.enabled === false)) return base;
  return applyVectorModifiers(base, layer, layer.vectorViewBox, timeSec);
}

export function vectorProperties(layer: StageLayer): Partial<StageLayer> {
  return Object.fromEntries(
    Object.entries(layer).filter(
      ([key]) =>
        key.startsWith('vector') &&
        !['vectorSymbolId', 'vectorSymbolSourceId', 'vectorSourceIds'].includes(key)
    )
  ) as Partial<StageLayer>;
}

export function resolveVectorSymbol(doc: MotionDoc, layer: StageLayer): StageLayer {
  if (layer.kind !== 'vector' || !layer.vectorSymbolSourceId) return layer;
  const master = doc.beats
    .flatMap((beat) => beat.layers)
    .find(
      (candidate) =>
        candidate.vectorSymbolId === layer.vectorSymbolSourceId && !candidate.vectorSymbolSourceId
    );
  return master ? { ...layer, ...vectorProperties(master) } : layer;
}

export function synchronizeVectorSymbols(doc: MotionDoc, previous?: MotionDoc): MotionDoc {
  const all = doc.beats.flatMap((beat) => beat.layers);
  const masters = new Map<string, StageLayer>();
  for (const layer of all)
    if (layer.kind === 'vector' && layer.vectorSymbolId && !layer.vectorSymbolSourceId) {
      if (masters.has(layer.vectorSymbolId))
        throw new Error(`Duplicate vector symbol master: ${layer.vectorSymbolId}`);
      masters.set(layer.vectorSymbolId, layer);
    }
  if (previous) {
    const before = previous.beats.flatMap((beat) => beat.layers);
    for (const instance of all.filter((layer) => layer.vectorSymbolSourceId)) {
      const old = before.find((layer) => layer.id === instance.id);
      const master = masters.get(instance.vectorSymbolSourceId!);
      const oldMaster = before.find(
        (layer) =>
          layer.vectorSymbolId === instance.vectorSymbolSourceId && !layer.vectorSymbolSourceId
      );
      if (
        old &&
        master &&
        oldMaster &&
        JSON.stringify(vectorProperties(master)) === JSON.stringify(vectorProperties(oldMaster)) &&
        JSON.stringify(vectorProperties(instance)) !== JSON.stringify(vectorProperties(old))
      ) {
        masters.set(instance.vectorSymbolSourceId!, { ...master, ...vectorProperties(instance) });
      }
    }
  }
  return {
    ...doc,
    beats: doc.beats.map((beat) => ({
      ...beat,
      layers: beat.layers.map((layer) => {
        if (layer.vectorSymbolId && !layer.vectorSymbolSourceId)
          return masters.get(layer.vectorSymbolId) ?? layer;
        if (!layer.vectorSymbolSourceId) return layer;
        const master = masters.get(layer.vectorSymbolSourceId);
        return master
          ? { ...layer, ...vectorProperties(master) }
          : { ...layer, vectorSymbolSourceId: undefined };
      }),
    })),
  };
}

export function vectorLayerMatrix(
  layer: StageLayer,
  doc: MotionDoc
): [number, number, number, number, number, number] {
  const dims = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const box = parseVectorViewBox(layer.vectorViewBox);
  const scale = ((dims.width * layer.widthPct) / 100 / box.width) * layer.scale;
  const angle = (layer.rotationDeg * Math.PI) / 180;
  const a = Math.cos(angle) * scale;
  const b = Math.sin(angle) * scale;
  const c = -Math.sin(angle) * scale * layer.heightScale;
  const d = Math.cos(angle) * scale * layer.heightScale;
  const cx = box.minX + box.width / 2;
  const cy = box.minY + box.height / 2;
  return [
    a,
    b,
    c,
    d,
    (layer.x / 100) * dims.width - a * cx - c * cy,
    (layer.y / 100) * dims.height - b * cx - d * cy,
  ];
}

export function inverseVectorMatrix(m: number[]): [number, number, number, number, number, number] {
  const determinant = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(determinant) < 1e-12) throw new Error('Cannot edit a singular vector transform.');
  return [
    m[3] / determinant,
    -m[1] / determinant,
    -m[2] / determinant,
    m[0] / determinant,
    (m[2] * m[5] - m[3] * m[4]) / determinant,
    (m[1] * m[4] - m[0] * m[5]) / determinant,
  ];
}

export function vectorPathInLayer(source: StageLayer, target: StageLayer, doc: MotionDoc): string {
  const resolved = resolveVectorSymbol(doc, source);
  return transformVectorPath(
    transformVectorPath(vectorPath(resolved), vectorLayerMatrix(resolved, doc)),
    inverseVectorMatrix(vectorLayerMatrix(target, doc))
  );
}

export function vectorGradientStops(
  paint: VectorPaint
): Array<{ offset: number; color: string; opacity: number }> {
  const base =
    paint.stops && paint.stops.length >= 2
      ? [...paint.stops].sort((a, b) => a.offset - b.offset)
      : [
          { offset: 0, color: paint.color, opacity: 1 },
          { offset: 1, color: paint.secondaryColor || paint.color, opacity: 1 },
        ];
  /* Milestone B (Phase 5 item 10): `oklab` interpolates perceptually and
     materializes sRGB stops; `srgb` (default) returns stops unchanged. */
  if ((paint.colorSpace ?? 'srgb') !== 'oklab') return base;
  return resolveOklabStops(base, 'oklab');
}

export function vectorGradientPoints(
  paint: VectorPaint,
  viewBox?: string
): { x1: number; y1: number; x2: number; y2: number; radius: number } {
  const box = parseVectorViewBox(viewBox);
  const angle = (paint.angleDeg * Math.PI) / 180;
  const radial = paint.kind === 'radialGradient';
  const x1 = box.minX + (paint.startX ?? (radial ? 0.5 : 0.5 - Math.cos(angle) / 2)) * box.width;
  const y1 = box.minY + (paint.startY ?? (radial ? 0.5 : 0.5 - Math.sin(angle) / 2)) * box.height;
  const x2 = box.minX + (paint.endX ?? 0.5 + Math.cos(angle) / 2) * box.width;
  const y2 = box.minY + (paint.endY ?? 0.5 + Math.sin(angle) / 2) * box.height;
  return { x1, y1, x2, y2, radius: Math.max(0.001, Math.hypot(x2 - x1, y2 - y1)) };
}

export function resolveVectorColor(value: string, fallback = '#FFFFFF'): string {
  if (value === 'currentColor') return fallback;
  if (value.startsWith('var(')) {
    const name = value.slice(4, -1);
    return typeof document === 'undefined'
      ? fallback
      : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }
  return value;
}
