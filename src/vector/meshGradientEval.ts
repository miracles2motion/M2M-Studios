import type { MeshGradientSpec } from '../types/motionDoc';
import { oklabToSrgb, parseSrgb, srgbToOklab } from './oklab';

/**
 * v0.16.0 (Living 2.5D Phase 1): deterministic Coons-style mesh gradient
 * evaluation. Nodes form a cols×rows lattice (row-major); each sample maps
 * into the lattice via per-column/row node-coordinate centres, then
 * bilinear or Catmull-Rom bicubic interpolation runs in OKLab (default) or
 * plain sRGB space. Pure function of (spec, u, v) — the WebGL2 fast path
 * uploads the same working-space node table as uniforms; the Canvas2D path
 * rasterizes this evaluator into an alpha tile clipped to the vector path.
 */

export interface MeshGradientWorkingNode {
  /** Working-space vec4: OKLab (L,a,b) + alpha, or sRGB (r,g,b) + alpha. */
  x: number; y: number; z: number; a: number;
  u: number; v: number;
}

export interface MeshGradientGrid {
  cols: number;
  rows: number;
  colorSpace: 'oklab' | 'srgb';
  nodes: MeshGradientWorkingNode[];
  /** Per-column u centres / per-row v centres (monotone-clamped). */
  colU: number[];
  rowV: number[];
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export function meshGradientWorkingNodes(spec: MeshGradientSpec): MeshGradientGrid {
  const cols = spec.cols;
  const rows = spec.rows;
  const nodes: MeshGradientWorkingNode[] = spec.nodes.map((node) => {
    const rgb = parseSrgb(node.color);
    if (spec.colorSpace === 'srgb') {
      return { x: rgb.r, y: rgb.g, z: rgb.b, a: node.opacity, u: node.u, v: node.v };
    }
    const lab = srgbToOklab(rgb);
    return { x: lab.l, y: lab.a, z: lab.b, a: node.opacity, u: node.u, v: node.v };
  });
  const colU: number[] = [];
  const rowV: number[] = [];
  for (let c = 0; c < cols; c++) {
    let sum = 0;
    for (let r = 0; r < rows; r++) sum += nodes[r * cols + c]?.u ?? (c / Math.max(1, cols - 1));
    colU.push(sum / Math.max(1, rows));
  }
  for (let r = 0; r < rows; r++) {
    let sum = 0;
    for (let c = 0; c < cols; c++) sum += nodes[r * cols + c]?.v ?? (r / Math.max(1, rows - 1));
    rowV.push(sum / Math.max(1, cols));
  }
  // Keep centres strictly monotone so cell fractions stay well-defined even
  // with sloppy authored pins (touching centres collapse to a hairline).
  for (let c = 1; c < cols; c++) if (colU[c] <= colU[c - 1]) colU[c] = colU[c - 1] + 1e-4;
  for (let r = 1; r < rows; r++) if (rowV[r] <= rowV[r - 1]) rowV[r] = rowV[r - 1] + 1e-4;
  return { cols, rows, colorSpace: spec.colorSpace, nodes, colU, rowV };
}

type Vec4 = [number, number, number, number];

function nodeAt(grid: MeshGradientGrid, cx: number, cy: number): Vec4 {
  const cc = Math.min(grid.cols - 1, Math.max(0, cx));
  const rr = Math.min(grid.rows - 1, Math.max(0, cy));
  const n = grid.nodes[rr * grid.cols + cc];
  return n ? [n.x, n.y, n.z, n.a] : [0.5, 0.5, 0.5, 1];
}

function cellFraction(centres: number[], value: number): { index: number; frac: number } {
  const last = centres.length - 1;
  if (value <= centres[0]) return { index: 0, frac: 0 };
  if (value >= centres[last]) return { index: Math.max(0, last - 1), frac: 1 };
  let i = 0;
  while (i < last - 1 && value > centres[i + 1]) i++;
  const span = Math.max(1e-9, centres[i + 1] - centres[i]);
  return { index: i, frac: Math.min(1, Math.max(0, (value - centres[i]) / span)) };
}

const lerp4 = (a: Vec4, b: Vec4, t: number): Vec4 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  a[3] + (b[3] - a[3]) * t,
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Evaluate the gradient at normalized layer-bbox coords (u,v) → sRGB(A) floats 0..1. */
export function evaluateMeshGradient(
  grid: MeshGradientGrid,
  interpolation: 'bicubic' | 'bilinear',
  u: number,
  v: number,
): { r: number; g: number; b: number; a: number } {
  const fx = cellFraction(grid.colU, u);
  const fy = cellFraction(grid.rowV, v);
  let out: Vec4;
  if (interpolation === 'bilinear') {
    const top = lerp4(nodeAt(grid, fx.index, fy.index), nodeAt(grid, fx.index + 1, fy.index), fx.frac);
    const bottom = lerp4(nodeAt(grid, fx.index, fy.index + 1), nodeAt(grid, fx.index + 1, fy.index + 1), fx.frac);
    out = lerp4(top, bottom, fy.frac);
  } else {
    // Tensor-product Catmull-Rom over the 4×4 stencil (edge-clamped).
    const rowVals: Vec4[] = [];
    for (let ry = -1; ry <= 2; ry++) {
      const c0 = nodeAt(grid, fx.index - 1, fy.index + ry);
      const c1 = nodeAt(grid, fx.index, fy.index + ry);
      const c2 = nodeAt(grid, fx.index + 1, fy.index + ry);
      const c3 = nodeAt(grid, fx.index + 2, fy.index + ry);
      rowVals.push([
        catmullRom(c0[0], c1[0], c2[0], c3[0], fx.frac),
        catmullRom(c0[1], c1[1], c2[1], c3[1], fx.frac),
        catmullRom(c0[2], c1[2], c2[2], c3[2], fx.frac),
        catmullRom(c0[3], c1[3], c2[3], c3[3], fx.frac),
      ]);
    }
    out = [
      catmullRom(rowVals[0][0], rowVals[1][0], rowVals[2][0], rowVals[3][0], fy.frac),
      catmullRom(rowVals[0][1], rowVals[1][1], rowVals[2][1], rowVals[3][1], fy.frac),
      catmullRom(rowVals[0][2], rowVals[1][2], rowVals[2][2], rowVals[3][2], fy.frac),
      catmullRom(rowVals[0][3], rowVals[1][3], rowVals[2][3], rowVals[3][3], fy.frac),
    ];
  }
  const a = clamp01(out[3]);
  if (grid.colorSpace === 'oklab') {
    const rgb = oklabToSrgb({ l: out[0], a: out[1], b: out[2] }); // gamut-clipped inside
    return { r: rgb.r, g: rgb.g, b: rgb.b, a };
  }
  return { r: clamp01(out[0]), g: clamp01(out[1]), b: clamp01(out[2]), a };
}

export interface MeshGradientTile {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Rasterize the full [0,1]² gradient domain into an RGBA tile (pixel centres). */
export function rasterizeMeshGradientTile(
  grid: MeshGradientGrid,
  interpolation: 'bicubic' | 'bilinear',
  px = 256,
): MeshGradientTile {
  const size = Math.max(4, Math.min(1024, Math.round(px)));
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const c = evaluateMeshGradient(grid, interpolation, u, v);
      const o = (y * size + x) * 4;
      data[o] = Math.round(clamp01(c.r) * 255);
      data[o + 1] = Math.round(clamp01(c.g) * 255);
      data[o + 2] = Math.round(clamp01(c.b) * 255);
      data[o + 3] = Math.round(clamp01(c.a) * 255);
    }
  }
  return { data, width: size, height: size };
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function meshGradientCacheKey(spec: MeshGradientSpec, px: number): string {
  return fnv1a(
    [spec.cols, spec.rows, spec.colorSpace, spec.interpolation, px,
      spec.nodes.map((n) => `${n.u},${n.v},${n.color},${n.opacity}`).join(';')].join('|'),
  );
}

const TILE_CACHE_MAX = 6;
const tileCache = new Map<string, { grid: MeshGradientGrid; tile: MeshGradientTile }>();

/** Cached tile + its working grid (LRU, 6 entries — tiles are the hot asset). */
export function getMeshGradientTile(
  spec: MeshGradientSpec,
  px = 256,
): { grid: MeshGradientGrid; tile: MeshGradientTile } {
  const key = meshGradientCacheKey(spec, px);
  const hit = tileCache.get(key);
  if (hit) return hit;
  const grid = meshGradientWorkingNodes(spec);
  const tile = rasterizeMeshGradientTile(grid, spec.interpolation, px);
  // v0.16.04: return the cached entry itself (miss/hit identity) so callers
  // can rely on referential reuse — previously a miss returned a fresh
  // wrapper around the same grid/tile.
  const entry = { grid, tile };
  tileCache.set(key, entry);
  if (tileCache.size > TILE_CACHE_MAX) {
    const oldest = tileCache.keys().next().value;
    if (oldest && oldest !== key) tileCache.delete(oldest);
  }
  return entry;
}
