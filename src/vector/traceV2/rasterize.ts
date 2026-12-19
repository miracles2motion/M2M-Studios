/**
 * Vector Trace Engine v2 — pure rasterizer (Stage 8 support).
 *
 * Flattens the emitted M/L/C/Z paths and scanline-fills them with nonzero
 * winding (Stage 5 normalizes outer/hole signs), sampling linear-gradient
 * fills with the same angleDeg convention as `vectorGradientPoints`
 * (0° = L→R, 90° = T→B, y down). No DOM: identical in the Worker, on the
 * main thread and headlessly in tests.
 */

import { hexToRgb } from './color';
import type { TraceLayerFill } from './types';

interface Polygon {
  points: Array<{ x: number; y: number }>;
}

/** Flatten M/L/C/Z path data (absolute commands only — our emitter's set). */
export function flattenPathData(pathData: string): Polygon[] {
  const tokens = pathData.match(/[MLCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const polygons: Polygon[] = [];
  let current: Polygon | null = null;
  let cursor = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  let index = 0;
  // Compact serialization omits repeated command letters (SVG implicit
  // repetition): a bare number continues the previous command — `M` pairs
  // continue as `L`, per the SVG 1.1 grammar.
  let lastCommand: string | null = null;
  const num = (): number => Number(tokens[index++]);
  while (index < tokens.length) {
    const token = tokens[index];
    let command: string;
    if (/^[MLCZ]$/i.test(token)) {
      command = token;
      index++;
    } else if (lastCommand) {
      command = lastCommand;
    } else {
      index++; // stray number with no prior command — skip
      continue;
    }
    if (command === 'M' || command === 'm') {
      const x = num();
      const y = num();
      cursor = { x, y };
      start = { x, y };
      current = { points: [{ x, y }] };
      polygons.push(current);
      lastCommand = command === 'M' ? 'L' : 'l';
    } else if (command === 'L' || command === 'l') {
      const x = num();
      const y = num();
      cursor = { x, y };
      current?.points.push({ x, y });
      lastCommand = command;
    } else if (command === 'C' || command === 'c') {
      const x1 = num();
      const y1 = num();
      const x2 = num();
      const y2 = num();
      const x = num();
      const y = num();
      // Sample the cubic at 8 t-steps (QA only — visual fidelity ≥ ε).
      const p0 = cursor;
      for (let step = 1; step <= 8; step++) {
        const t = step / 8;
        const u = 1 - t;
        const bx = u * u * u * p0.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x;
        const by = u * u * u * p0.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y;
        current?.points.push({ x: bx, y: by });
      }
      cursor = { x, y };
      lastCommand = command;
    } else if (command === 'Z' || command === 'z') {
      cursor = { ...start };
      lastCommand = null;
    }
  }
  return polygons.filter((polygon) => polygon.points.length >= 3);
}

interface GradientSpec {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: Array<{ offset: number; rgb: [number, number, number] }>;
}

function gradientSpec(fill: TraceLayerFill, viewBox: string): GradientSpec | null {
  if (fill.kind !== 'linearGradient' || !fill.stops?.length) return null;
  const [minX, minY, width, height] = viewBox.trim().split(/[\s,]+/).map(Number);
  const angle = (fill.angleDeg * Math.PI) / 180;
  const x1 = minX + (0.5 - Math.cos(angle) / 2) * width;
  const y1 = minY + (0.5 - Math.sin(angle) / 2) * height;
  const x2 = minX + (0.5 + Math.cos(angle) / 2) * width;
  const y2 = minY + (0.5 + Math.sin(angle) / 2) * height;
  const stops = fill.stops
    .map((stop) => ({ offset: stop.offset, rgb: hexToRgb(stop.color) ?? [128, 128, 128] }))
    .sort((a, b) => a.offset - b.offset);
  return { x1, y1, x2, y2, stops };
}

function sampleGradient(spec: GradientSpec, x: number, y: number): [number, number, number] {
  const dx = spec.x2 - spec.x1;
  const dy = spec.y2 - spec.y1;
  const lengthSq = dx * dx + dy * dy || 1;
  let t = ((x - spec.x1) * dx + (y - spec.y1) * dy) / lengthSq;
  t = Math.min(1, Math.max(0, t));
  const stops = spec.stops;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t >= a.offset && t <= b.offset) {
      const span = b.offset - a.offset || 1;
      const u = (t - a.offset) / span;
      return [
        a.rgb[0] + (b.rgb[0] - a.rgb[0]) * u,
        a.rgb[1] + (b.rgb[1] - a.rgb[1]) * u,
        a.rgb[2] + (b.rgb[2] - a.rgb[2]) * u,
      ];
    }
  }
  return stops[stops.length - 1].rgb;
}

export interface RasterizableLayer {
  pathData: string;
  fill: TraceLayerFill;
  viewBox: string;
  /** 0..1 layer opacity (highlights use 0.45). */
  opacity: number;
}

interface Edge {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
  dir: number;
}

/** Scanline-fill layers bottom-to-top onto an RGBA buffer (nonzero winding). */
export function rasterizeTraceLayers(layers: RasterizableLayer[], width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (const layer of layers) {
    const polygons = flattenPathData(layer.pathData);
    if (!polygons.length) continue;
    const edges: Edge[] = [];
    for (const polygon of polygons) {
      const points = polygon.points;
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        if (a.y === b.y) continue;
        edges.push({
          y0: Math.min(a.y, b.y),
          y1: Math.max(a.y, b.y),
          x0: a.y < b.y ? a.x : b.x,
          x1: a.y < b.y ? b.x : a.x,
          dir: a.y < b.y ? 1 : -1,
        });
      }
    }
    if (!edges.length) continue;
    const gradient = gradientSpec(layer.fill, layer.viewBox);
    const solidRgb = hexToRgb(layer.fill.color) ?? [255, 255, 255];
    const opacity = Math.min(1, Math.max(0, layer.opacity));
    // Bucket edges by scanline to keep rows O(active).
    const buckets: number[][] = Array.from({ length: height + 1 }, () => []);
    edges.forEach((edge, index) => {
      const yStart = Math.max(0, Math.floor(edge.y0));
      const yEnd = Math.min(height, Math.ceil(edge.y1));
      for (let y = yStart; y < yEnd; y++) buckets[y].push(index);
    });
    const active: Array<{ edge: Edge; x: number }> = [];
    for (let y = 0; y < height; y++) {
      const scanY = y + 0.5;
      for (const index of buckets[y]) {
        const edge = edges[index];
        if (scanY < edge.y0 || scanY >= edge.y1) continue;
        const t = (scanY - edge.y0) / (edge.y1 - edge.y0);
        active.push({ edge, x: edge.x0 + (edge.x1 - edge.x0) * t });
      }
      if (!active.length) continue;
      active.sort((a, b) => a.x - b.x || a.edge.dir - b.edge.dir);
      let winding = 0;
      for (let i = 0; i < active.length - 1; i++) {
        winding += active[i].edge.dir;
        if (winding === 0) continue;
        const fromX = Math.max(0, Math.ceil(active[i].x - 0.5));
        const toX = Math.min(width - 1, Math.floor(active[i + 1].x - 0.5));
        for (let x = fromX; x <= toX; x++) {
          const rgb = gradient ? sampleGradient(gradient, x + 0.5, scanY) : solidRgb;
          const di = (y * width + x) * 4;
          if (opacity >= 1) {
            out[di] = rgb[0];
            out[di + 1] = rgb[1];
            out[di + 2] = rgb[2];
            out[di + 3] = 255;
          } else {
            const a = opacity;
            out[di] = out[di] * (1 - a) + rgb[0] * a;
            out[di + 1] = out[di + 1] * (1 - a) + rgb[1] * a;
            out[di + 2] = out[di + 2] * (1 - a) + rgb[2] * a;
            out[di + 3] = Math.max(out[di + 3], Math.round(255 * a));
          }
        }
      }
      active.length = 0;
    }
  }
  return out;
}
