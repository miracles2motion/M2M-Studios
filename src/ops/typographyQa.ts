import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { resolvePixelDimensions } from '../types/motionDoc';
import { measureTextBox, resolveTextLineHeight, type MeasuredTextBox } from '../stage/textMeasure';
import { resolveStageFontStack } from '../fonts/fontRegistry';
import { fontAxisCss, resolveFontAxes } from '../fonts/fontAxes';
import { repairBrokenWordSlash, splitStyledTextLines, stripStyledTextMarkup } from '../text/styledTextMarkup';
import { containerParent, containerStagePosition, localContainerPosition } from '../stage/containerGeometry';

export interface TypographyDiagnostic { code: 'mid_word_break' | 'short_pill_wrap'; beatId: string; layerId: string; message: string; word?: string; widthPx?: number; innerWidthPx?: number }

function effectiveWidthPct(layer: StageLayer, doc: MotionDoc, widthPct = layer.widthPct, seen = new Set<string>()): number {
  if (layer.containerCoordinates !== 'local' || seen.has(layer.id)) return widthPct; seen.add(layer.id);
  const siblings = doc.beats.find((beat) => beat.layers.some((item) => item.id === layer.id))?.layers ?? [];
  const parent = containerParent(layer, siblings); if (!parent) return widthPct;
  const dimensions = resolvePixelDimensions(doc.format.aspectRatio, '1080p'); const typography = { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName };
  const parentPoint = containerStagePosition(parent, siblings, dimensions.width, dimensions.height, typography, seen);
  const local = localContainerPosition({ ...layer, widthPct }, parent, dimensions.width, dimensions.height, typography, parentPoint.width, parentPoint);
  return local.width / dimensions.width * 100;
}

export function textBoxMeasurement(layer: StageLayer, doc: MotionDoc, widthPct = layer.widthPct, fontSizeMu = layer.fontSizeMu): MeasuredTextBox {
  const { width, height } = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
  const mu = Math.min(width, height) / 100;
  const role = layer.textRole === 'monoLabel' ? 'mono' : layer.textRole === 'subtitle' || layer.textRole === 'caption' ? 'body' : 'display';
  const stack = resolveStageFontStack(doc.typography.archetype, role, doc.brandKit.customFontName);
  const axes = fontAxisCss(resolveFontAxes(layer), layer.fontFamilyOverride ?? stack.fontFamily, layer.fontStyleOverride);
  const tracking = layer.letterSpacingEm !== undefined ? `${Math.round((parseFloat(stack.letterSpacing) + layer.letterSpacingEm) * 10000) / 10000}em` : stack.letterSpacing;
  const isMetric = layer.kind === 'metric';
  const text = isMetric ? layer.metricValue ?? '' : layer.text ?? '';
  return measureTextBox({ text: text || 'Text', fontSizePx: fontSizeMu * mu, fontWeight: isMetric ? 800 : axes.fontWeight, fontFamily: isMetric ? resolveStageFontStack(doc.typography.archetype, 'display', doc.brandKit.customFontName).fontFamily : layer.fontFamilyOverride ?? stack.fontFamily, fontStyle: axes.fontStyle, fontStretch: axes.fontStretch, textCase: layer.textCaseOverride, letterSpacing: isMetric ? '-0.04em' : tracking, lineHeight: isMetric ? 0.98 : resolveTextLineHeight(layer, stack.lineHeight), maxWidthPx: effectiveWidthPct(layer, doc, widthPct) / 100 * width, paddingXMu: layer.boxStyle?.paddingXMu ?? (layer.boxStyle ? 1.8 : 0), paddingYMu: layer.boxStyle?.paddingYMu ?? (layer.boxStyle ? 0.9 : 0), mu, hugContent: Boolean(layer.boxStyle && layer.boxStyle.hugContent !== false) });
}

export function metricLabelMeasurement(layer: StageLayer, doc: MotionDoc): MeasuredTextBox {
  const { width, height } = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
  const mu = Math.min(width, height) / 100;
  const stack = resolveStageFontStack(doc.typography.archetype, 'body', doc.brandKit.customFontName);
  return measureTextBox({ text: layer.metricLabel ?? '', fontSizePx: 3.1 * mu, fontWeight: 500, fontFamily: stack.fontFamily, lineHeight: 1.2, maxWidthPx: effectiveWidthPct(layer, doc) / 100 * width, mu });
}

export function shortPill(layer: StageLayer): boolean {
  if (layer.kind !== 'text' || !layer.boxStyle || !layer.text?.trim()) return false;
  const lines = splitStyledTextLines(layer.text);
  const plain = lines.map(stripStyledTextMarkup).join(' ').trim();
  if (plain.length > 28 || /[\r\n]/.test(layer.text) || lines.length > 1 && repairBrokenWordSlash(layer.text) === layer.text) return false;
  return (layer.boxStyle.radiusPx ?? 0) >= 18 || /pill|tag|badge|chip|folio|status|kicker/i.test(`${layer.name ?? ''} ${layer.id} ${layer.textRole ?? ''}`) || plain.length <= 18;
}

export function typographyDiagnostics(doc: MotionDoc): TypographyDiagnostic[] {
  const out: TypographyDiagnostic[] = [];
  for (const beat of doc.beats) for (const layer of beat.layers) {
    if (layer.opacity <= 0.005 || layer.layerRole === 'background' || layer.kind !== 'text' && layer.kind !== 'metric' || layer.kind === 'text' && !layer.text?.trim()) continue;
    const measure = textBoxMeasurement(layer, doc);
    const label = layer.kind === 'metric' && layer.metricLabel ? metricLabelMeasurement(layer, doc) : undefined;
    for (const entry of [measure, label].filter((item): item is MeasuredTextBox => Boolean(item))) if (entry.midWordBreak) out.push({ code: 'mid_word_break', beatId: beat.id, layerId: layer.id, word: entry.widestWord, widthPx: Number(entry.widestWordPx.toFixed(2)), innerWidthPx: Number(entry.innerWidthPx.toFixed(2)), message: `Beat ${beat.id}: "${layer.name || layer.id}" widest unbroken word "${entry.widestWord}" is ${entry.widestWordPx.toFixed(1)}px; inner width is ${entry.innerWidthPx.toFixed(1)}px (mid_word_break). Widen within 8–92% or shrink the font 10% repeatedly.` });
    if (shortPill(layer) && (measure.lineCount > 1 || repairBrokenWordSlash(layer.text ?? '') !== layer.text)) out.push({ code: 'short_pill_wrap', beatId: beat.id, layerId: layer.id, message: `Beat ${beat.id}: short pill/tag/badge "${layer.name || layer.id}" accidentally splits its word or wraps to ${measure.lineCount} lines; hug and center, or widen to at least 44% within safe margins.` });
  }
  return out;
}

/** Widen a short label, then repeatedly shrink at most 10% if the widest indivisible word still cannot fit. */
export function healTypography(doc: MotionDoc, beatId?: string): { doc: MotionDoc; adjustedLayerIds: string[]; diagnostics: TypographyDiagnostic[] } {
  const adjusted = new Set<string>(); const remaining: TypographyDiagnostic[] = [];
  const beats = doc.beats.map((beat) => {
    if (beatId && beat.id !== beatId) return beat;
    const layers = beat.layers.map((original) => {
      let changed = false;
      if (original.locked || original.opacity <= 0.005 || original.layerRole === 'background' || original.kind !== 'text' && original.kind !== 'metric' || original.kind === 'text' && !original.text?.trim()) return original;
      let layer = { ...original };
      if (layer.kind === 'text' && layer.text && layer.boxStyle) { const repaired = repairBrokenWordSlash(layer.text); if (repaired !== layer.text) { layer.text = repaired; changed = true; } }
      const isShort = shortPill(layer);
      if (isShort) {
        const measured = textBoxMeasurement(layer, doc);
        if (measured.lineCount > 1) { layer = { ...layer, align: 'center', boxStyle: { ...layer.boxStyle!, ...(layer.boxStyle?.hugContent !== false ? { hugContent: true } : {}) } }; changed = true; }
      }
      let measure = textBoxMeasurement(layer, doc);
      if (isShort && measure.lineCount > 1 && layer.widthPct < 44) {
        const width = 44;
        if (width > layer.widthPct) { layer.widthPct = width; if (layer.containerCoordinates !== 'local' && !layer.parentLayerId && !layer.layoutParentId) layer.x = Math.max(8 + width / 2, Math.min(92 - width / 2, layer.x)); changed = true; }
        measure = textBoxMeasurement(layer, doc);
      }
      if (measure.midWordBreak) {
        const { width, height } = resolvePixelDimensions(doc.format.aspectRatio, '1080p'); const mu = Math.min(width, height) / 100; const pad = (layer.boxStyle?.paddingXMu ?? (layer.boxStyle ? 1.8 : 0)) * mu;
        const needed = (measure.widestWordPx + pad * 2) / width * 100 + 2;
        const factor = effectiveWidthPct({ ...layer, widthPct: 100 }, doc) / 100;
        const maxW = Math.min(layer.containerCoordinates === 'local' ? 96 : 88, Math.max(layer.widthPct, needed / Math.max(0.01, factor)));
        if (maxW > layer.widthPct) { layer.widthPct = Number(maxW.toFixed(3)); if (layer.containerCoordinates !== 'local' && !layer.parentLayerId && !layer.layoutParentId) layer.x = Math.max(8 + maxW / 2, Math.min(92 - maxW / 2, layer.x)); changed = true; }
        for (let attempt = 0; attempt < 20; attempt++) {
          measure = textBoxMeasurement(layer, doc);
          if (!measure.midWordBreak || layer.fontSizeMu <= 1.4) break;
          layer.fontSizeMu = Math.max(1.4, Number((layer.fontSizeMu * 0.9).toFixed(3))); changed = true;
        }
      }
      if (layer.kind === 'metric' && layer.metricLabel) {
        const label = metricLabelMeasurement(layer, doc);
        if (label.midWordBreak) { const factor = effectiveWidthPct({ ...layer, widthPct: 100 }, doc) / 100; const dimensions = resolvePixelDimensions(doc.format.aspectRatio, '1080p'); const needed = (label.widestWordPx / dimensions.width * 100 + 2) / Math.max(0.01, factor); const maxW = Math.min(layer.containerCoordinates === 'local' ? 96 : 88, Math.max(layer.widthPct, needed)); if (maxW > layer.widthPct) { layer.widthPct = Number(maxW.toFixed(3)); if (layer.containerCoordinates !== 'local' && !layer.parentLayerId && !layer.layoutParentId) layer.x = Math.max(8 + maxW / 2, Math.min(92 - maxW / 2, layer.x)); changed = true; } }
      }
      if (changed) adjusted.add(layer.id);
      return changed ? layer : original;
    });
    const beatDoc = { ...doc, beats: [{ ...beat, layers }] };
    remaining.push(...typographyDiagnostics(beatDoc));
    return layers.some((layer, index) => layer !== beat.layers[index]) ? { ...beat, layers } : beat;
  });
  return { doc: adjusted.size ? { ...doc, beats } : doc, adjustedLayerIds: [...adjusted], diagnostics: remaining };
}
