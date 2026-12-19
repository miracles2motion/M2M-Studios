/**
 * Phase 1 (v0.13) — Settled contact sheet builder (proposal 4.3).
 *
 * Renders every (or selected) beat as a single SVG contact sheet, hard-capped
 * at ≤1400px wide (Settled frame), deterministic — no randomness, no clocks.
 * The browser rasterizes it via `contactSheetToPngDataUrl` (visionCritic).
 */
import { orientationAspect } from './sceneTree';
import type { MotionDoc, StageLayer } from '../types/motionDoc';

export interface ContactSheetOptions {
  /** Hard cap on sheet width (proposal: ≤1400px). Default 1400. */
  maxWidth?: number;
  /** Restrict to specific beat IDs (order preserved). */
  beatIds?: string[];
  /** Aspect for each cell (defaults to the document format). */
  aspectRatio?: string;
  /** Label bar height under each cell (px). Default 18. */
  labelBarPx?: number;
  /** Cell gutter (px). Default 8. */
  gutterPx?: number;
}

export interface ContactSheetArtifact {
  svg: string;
  beatIds: string[];
  width: number;
  height: number;
  cellWidthPx: number;
  cellHeightPx: number;
  cols: number;
  rows: number;
  diagnostics: string[];
}

function esc(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function layerFill(layer: StageLayer): string {
  const vectorFill = layer.vectorFill as { kind?: string; color?: string } | undefined;
  if (vectorFill?.color) return vectorFill.color;
  if (layer.boxStyle?.fill) return layer.boxStyle.fill;
  if (layer.customColor) return layer.customColor;
  if (layer.kind === 'text') return '#F5F5F7';
  if (layer.kind === 'shape' || layer.kind === 'vector') return '#3A3A44';
  if (layer.kind === 'metric') return '#FFFFFF';
  return '#26262E';
}

/** Simplified beat rendering: shapes as rects/ellipses, text as <text>. */
function renderBeatSvg(
  doc: MotionDoc,
  beatId: string,
  cellW: number,
  cellH: number,
  aspect: number,
  diagnostics: string[],
): string {
  const beat = doc.beats.find((candidate) => candidate.id === beatId);
  if (!beat) {
    diagnostics.push(`contact sheet: beat "${beatId}" not found — skipped.`);
    return '';
  }
  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${cellW}" height="${cellH}" fill="#0E0E12"/>`);
  const scaleX = cellW / 100;
  const scaleY = cellH / 100;
  const layers = [...beat.layers].sort((a, b) => a.z - b.z);
  for (const layer of layers) {
    if ((layer.opacity ?? 1) <= 0.05) continue;
    const cx = (layer.x ?? 50) * scaleX;
    const cy = (layer.y ?? 50) * scaleY;
    const w = Math.max(2, (layer.widthPct ?? 50) * scaleX);
    const fill = layerFill(layer);
    if (layer.kind === 'text' && layer.text) {
      const fontSize = Math.max(7, Math.min(cellH * 0.14, ((layer.fontSizeMu ?? 4) / 100) * cellH * 1.6));
      const anchor = layer.align === 'center' ? 'middle' : layer.align === 'right' ? 'end' : 'start';
      const tx = anchor === 'middle' ? cx : anchor === 'end' ? cx + w / 2 : cx - w / 2;
      const lines = String(layer.text).split('\n').slice(0, 4);
      lines.forEach((line, index) => {
        parts.push(
          `<text x="${tx.toFixed(1)}" y="${(cy + fontSize * 0.36 + index * fontSize * 1.15 - ((lines.length - 1) * fontSize) / 2).toFixed(1)}" fill="${fill}" font-size="${fontSize.toFixed(1)}" font-family="Inter, Arial, sans-serif" font-weight="600" text-anchor="${anchor}">${esc(line)}</text>`,
        );
      });
      continue;
    }
    if (layer.kind === 'metric') {
      const fontSize = Math.max(9, Math.min(cellH * 0.18, ((layer.fontSizeMu ?? 6) / 100) * cellH * 1.8));
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${(cy + fontSize * 0.35).toFixed(1)}" fill="${fill}" font-size="${fontSize.toFixed(1)}" font-family="Inter, Arial, sans-serif" font-weight="800" text-anchor="middle">${esc(layer.metricValue ?? '')}</text>`,
      );
      if (layer.metricLabel) {
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy + fontSize * 1.5).toFixed(1)}" fill="#9A9AA6" font-size="${(fontSize * 0.5).toFixed(1)}" font-family="Inter, Arial, sans-serif" text-anchor="middle">${esc(layer.metricLabel)}</text>`,
        );
      }
      continue;
    }
    if (layer.kind === 'widget') {
      const h = Math.max(10, cellH * 0.16);
      parts.push(`<rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="#1C1C24" stroke="#3A3A44"/>`);
      const label = layer.widgetTitle ?? (layer.widgetData?.primaryText as string | undefined) ?? layer.widgetKind;
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" fill="#E8E8EE" font-size="${Math.max(7, h * 0.42).toFixed(1)}" font-family="Inter, Arial, sans-serif" text-anchor="middle">${esc(String(label ?? 'widget'))}</text>`,
      );
      continue;
    }
    if (layer.kind === 'shape' || layer.kind === 'vector' || layer.kind === 'logo' || layer.kind === 'media') {
      const heightScale = layer.heightScale ?? 1;
      const h = Math.max(2, w * (1 / Math.max(0.2, aspect)) * heightScale * (cellH / cellW) * aspect);
      const primitive = layer.vectorPrimitive ?? '';
      if (primitive === 'circle' || primitive === 'ellipse' || layer.shapeKind === 'circleOrb') {
        parts.push(
          `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}" fill="${fill}"/>`,
        );
      } else if (primitive === 'path' && layer.vectorPathData) {
        parts.push(
          `<rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}" opacity="0.85"/>`,
        );
      } else {
        const rx = (layer.boxStyle?.radiusPx ?? layer.vectorCornerRadius ?? 0) > 4 ? Math.min(12, w * 0.12) : 0;
        parts.push(
          `<rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${rx}" fill="${fill}"/>`,
        );
      }
      continue;
    }
    if (layer.kind === 'model3d') {
      const h = Math.max(8, cellH * 0.22);
      parts.push(
        `<rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="8" fill="#14141C" stroke="#4A4A58" stroke-dasharray="4 3"/>`,
      );
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" fill="#8A8A98" font-size="9" font-family="Inter, Arial, sans-serif" text-anchor="middle">3D</text>`,
      );
    }
  }
  return parts.join('');
}

/**
 * Build the Settled contact sheet (≤maxWidth px) for the whole film or a
 * beat subset. Deterministic — same doc + options → identical SVG.
 */
export function buildStoryboardContactSheet(doc: MotionDoc, options: ContactSheetOptions = {}): ContactSheetArtifact {
  const diagnostics: string[] = [];
  const maxWidth = Math.min(1400, Math.max(320, options.maxWidth ?? 1400));
  const gutter = options.gutterPx ?? 8;
  const labelBar = options.labelBarPx ?? 18;
  const aspectLabel = String(options.aspectRatio ?? doc.format?.aspectRatio ?? '16:9');
  const aspect = orientationAspect(aspectLabel);

  let beatIds: string[];
  if (options.beatIds?.length) {
    beatIds = [];
    for (const id of options.beatIds) {
      if (doc.beats.some((beat) => beat.id === id)) beatIds.push(id);
      else diagnostics.push(`contact sheet: beat "${id}" not found — skipped.`);
    }
  } else {
    beatIds = doc.beats.map((beat) => beat.id);
  }
  if (!beatIds.length) {
    beatIds = doc.beats.map((beat) => beat.id);
  }

  const n = Math.max(1, beatIds.length);
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const cellWidthPx = Math.max(80, Math.floor((maxWidth - gutter * (cols + 1)) / cols));
  const cellBodyH = Math.round(cellWidthPx / aspect);
  const cellHeightPx = cellBodyH + labelBar;
  const width = gutter * (cols + 1) + cols * cellWidthPx;
  const height = gutter * (rows + 1) + rows * cellHeightPx;

  const cells: string[] = [];
  beatIds.forEach((beatId, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = gutter + col * (cellWidthPx + gutter);
    const y = gutter + row * (cellHeightPx + gutter);
    const body = renderBeatSvg(doc, beatId, cellWidthPx, cellBodyH, aspect, diagnostics);
    cells.push(
      `<g transform="translate(${x},${y})"><clipPath id="clip-${esc(beatId)}"><rect x="0" y="0" width="${cellWidthPx}" height="${cellBodyH}" rx="4"/></clipPath><g clip-path="url(#clip-${esc(beatId)})">${body}</g>` +
        `<rect x="0.5" y="0.5" width="${cellWidthPx - 1}" height="${cellHeightPx - 1}" rx="4" fill="none" stroke="#2E2E38"/>` +
        `<text x="6" y="${cellBodyH + 13}" fill="#8A8A98" font-size="11" font-family="Inter, Arial, sans-serif">${esc(beatId)}</text></g>`,
    );
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#08080B"/>${cells.join('')}</svg>`;

  return {
    svg,
    beatIds,
    width,
    height,
    cellWidthPx,
    cellHeightPx,
    cols,
    rows,
    diagnostics,
  };
}
