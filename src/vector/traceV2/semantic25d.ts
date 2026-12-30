import type { MeshGradientSpec } from '../../types/motionDoc';
import { flattenPathData } from '../../stage/lighting2d/lighting2dEval';
import type { RasterImage, TraceLayerPayload } from './types';

/**
 * v0.16.2 (Living 2.5D Phase 3): semantic classification pass for trace
 * mode `semantic25d` (runs on the celArt segmentation). Layers are sorted
 * into depth bands — backdrop group at the bottom (z 0..), subject
 * regions in the middle, dark ink barriers (mean luma < 0.08) on top with
 * a medial-axis stroke-width estimate — and large subject regions get a
 * 3×3 / 4×4 OKLab mesh-gradient fill fit by sampling the source raster at
 * the grid nodes (ridge-smoothed toward the region mean). Deterministic:
 * identical input raster, identical classification.
 */

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9A-Fa-f]{6})$/.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
  return `#${c(r)}${c(g)}${c(b)}`;
}

function relLumaHex(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

interface Pt { x: number; y: number }

function pathStats(pathData: string): { bbox: [number, number, number, number]; length: number } {
  const pts = flattenPathData(pathData);
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  let length = 0;
  let prev: Pt | null = null;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (prev) length += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  if (!Number.isFinite(minX)) return { bbox: [0, 0, 1, 1], length: 0 };
  return { bbox: [minX, minY, Math.max(0.01, maxX - minX), Math.max(0.01, maxY - minY)], length };
}

function fitMeshGradient(
  layer: TraceLayerPayload,
  raster: RasterImage,
  bbox: readonly [number, number, number, number],
): MeshGradientSpec {
  const areaFrac = layer.pixelCount / Math.max(1, raster.width * raster.height);
  const grid = areaFrac >= 0.08 ? 4 : 3;
  const [bx, by, bw, bh] = bbox;
  const [mr, mg, mb] = hexToRgb(layer.color);
  const nodes: MeshGradientSpec['nodes'] = [];
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const u = c / (grid - 1);
      const v = r / (grid - 1);
      const px = Math.min(raster.width - 1, Math.max(0, Math.round(bx + u * bw)));
      const py = Math.min(raster.height - 1, Math.max(0, Math.round(by + v * bh)));
      const idx = (py * raster.width + px) * 4;
      const alpha = raster.data[idx + 3];
      // Ridge smoothing toward the region mean: transparent samples (and
      // 25% of every sample) fall back to the flat region color so the fit
      // never invents detail outside the region.
      const sr = alpha > 128 ? raster.data[idx] : mr;
      const sg = alpha > 128 ? raster.data[idx + 1] : mg;
      const sb = alpha > 128 ? raster.data[idx + 2] : mb;
      nodes.push({
        u,
        v,
        color: rgbToHex(sr * 0.75 + mr * 0.25, sg * 0.75 + mg * 0.25, sb * 0.75 + mb * 0.25),
        opacity: 1,
      });
    }
  }
  return { cols: grid, rows: grid, nodes, colorSpace: 'oklab', interpolation: 'bicubic' };
}

export interface Semantic25dResult {
  layers: TraceLayerPayload[];
  diagnostics: string[];
}

/**
 * Classify traced layers into semantic depth bands + mesh fits. `raster`
 * is the working-resolution source (same coordinate space as viewBox).
 */
export function classifySemantic25d(layers: readonly TraceLayerPayload[], raster: RasterImage): Semantic25dResult {
  const diagnostics: string[] = [];
  const bandOf = (layer: TraceLayerPayload): 0 | 1 | 2 => {
    if (layer.role === 'background') return 0;
    if (relLumaHex(layer.color) < 0.08) return 2;
    return 1;
  };
  const decorated = layers.map((layer, index) => ({ layer, index, band: bandOf(layer) }));
  const sorted = [...decorated].sort((a, b) => a.band - b.band || a.index - b.index);
  const bandCounts = [0, 0, 0];
  const out: TraceLayerPayload[] = sorted.map(({ layer, band }) => {
    const slot = bandCounts[band]++;
    const zBase = band === 0 ? 0 : band === 1 ? 20 : 100;
    const next: TraceLayerPayload = { ...layer, z: zBase + slot };
    if (band === 2) {
      const { length } = pathStats(layer.pathData);
      const widthEst = length > 1 ? layer.pixelCount / length : 1;
      next.role = 'detail';
      next.inkBarrier = true;
      next.strokeWidthEstimate = Math.round(Math.min(16, Math.max(0.75, widthEst)) * 2) / 2;
    } else if (band === 1 && layer.pixelCount >= Math.max(400, raster.width * raster.height * 0.01)) {
      const { bbox } = pathStats(layer.pathData);
      next.fill = { ...layer.fill, kind: 'meshGradient', meshGradient: fitMeshGradient(layer, raster, bbox) };
    }
    return next;
  });
  diagnostics.push(
    `semantic25d: ${bandCounts[0]} backdrop layer(s), ${bandCounts[1]} subject layer(s), ${bandCounts[2]} ink barrier(s) on top.`,
  );
  const inkWidths = out.filter((l) => l.inkBarrier && l.strokeWidthEstimate !== undefined).map((l) => l.strokeWidthEstimate!);
  if (inkWidths.length) {
    diagnostics.push(`semantic25d: ink stroke-width estimate ${Math.min(...inkWidths)}–${Math.max(...inkWidths)}px (medial-axis area/length).`);
  }
  const meshCount = out.filter((l) => l.fill.kind === 'meshGradient').length;
  if (meshCount) diagnostics.push(`semantic25d: OKLab mesh-gradient fit on ${meshCount} subject region(s).`);
  return { layers: out, diagnostics };
}
