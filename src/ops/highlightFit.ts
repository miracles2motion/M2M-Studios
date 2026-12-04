/**
 * A highlightBlock used as a backing bar behind a text layer. heightScale multiplies a fixed native height, so an
 * author who writes 0.23 gets a bar about a quarter as tall as the headline, and the headline is crossed by a line.
 * This module is the one rule for that case. Lint (warn) and auto-repair (raise only) both call it.
 *
 * It applies only to a backing bar: a bar drawn before (behind) the text, whose centre lies inside the text box
 * horizontally and vertically. An underline sits below the text and is not matched. A bar in front of the text
 * is not matched either.
 */
import { SHAPE_NATIVE_MU, HEIGHT_SCALE_RANGE, unscaledLayerBoxPx } from '../types/layerBoxModel';
import { resolvePixelDimensions, type MotionDoc, type StageLayer } from '../types/motionDoc';
import type { RepairNote } from './autoRepair';

/** The bar must reach 90% of the text height to count as covering it. */
const COVER_RATIO = 0.9;
/** The bar is raised to 115% of the text height, so there is breathing room above and below. */
const PAD_RATIO = 1.15;

export interface ThinHighlight {
  beatId: string;
  barId: string;
  textId: string;
  text: string;
  barPx: number;
  textPx: number;
  /** heightScale that makes the bar cover the text, before the range clamp. */
  neededScale: number;
  /** False when the needed scale is above the range maximum: the text is too tall for one bar. */
  reachable: boolean;
}

/** Draw order: stable sort by z, then authored order. Export and Stage both draw in this order. */
function drawOrder(layers: readonly StageLayer[]): StageLayer[] {
  return layers
    .map((layer, index) => ({ layer, index }))
    .sort((a, b) => (a.layer.z ?? 0) - (b.layer.z ?? 0) || a.index - b.index)
    .map((x) => x.layer);
}

export function findThinHighlights(doc: MotionDoc): ThinHighlight[] {
  const { width: W, height: H } = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const mu = Math.min(W, H) / 100;
  const found: ThinHighlight[] = [];
  for (const beat of doc.beats) {
    const layers = drawOrder(beat.layers);
    layers.forEach((bar, barIndex) => {
      if (bar.kind !== 'shape' || bar.shapeKind !== 'highlightBlock') return;
      const barPx = unscaledLayerBoxPx(bar, W, H).heightPx;
      for (let t = barIndex + 1; t < layers.length; t++) {
        const text = layers[t];
        if (text.kind !== 'text' || !text.text) continue;
        const textPx = unscaledLayerBoxPx(text, W, H).heightPx;
        const textPct = (textPx / H) * 100;
        const withinX = Math.abs((text.x ?? 50) - (bar.x ?? 50)) <= (bar.widthPct || 40) / 2;
        const withinY = Math.abs((bar.y ?? 50) - (text.y ?? 50)) <= textPct / 2;
        if (!withinX || !withinY) continue;
        if (barPx >= textPx * COVER_RATIO) break;
        const neededScale = (textPx * PAD_RATIO) / (SHAPE_NATIVE_MU * mu);
        found.push({
          beatId: beat.id,
          barId: bar.id,
          textId: text.id,
          text: text.text.replace(/[*~]/g, '').slice(0, 40),
          barPx: Math.round(barPx),
          textPx: Math.round(textPx),
          neededScale: Math.round(neededScale * 100) / 100,
          reachable: neededScale <= HEIGHT_SCALE_RANGE.max,
        });
        break;
      }
    });
  }
  return found;
}

/**
 * Repair: raise heightScale on each flagged bar so it covers its text. Never lowers a bar. Each change is a note.
 * A bar that cannot reach the text (the text is too tall for one bar) is set to the maximum and reported again.
 */
export function fitThinHighlights(doc: MotionDoc, notes: RepairNote[]): MotionDoc {
  const hits = findThinHighlights(doc);
  if (hits.length === 0) return doc;
  const byBar = new Map(hits.map((h) => [`${h.beatId}/${h.barId}`, h]));
  const beats = doc.beats.map((beat) => ({
    ...beat,
    layers: beat.layers.map((layer) => {
      const hit = byBar.get(`${beat.id}/${layer.id}`);
      if (!hit) return layer;
      const from = layer.heightScale ?? 1;
      const to = Math.min(HEIGHT_SCALE_RANGE.max, Math.max(from, hit.neededScale));
      const tag = `[${beat.id} / ${layer.id}]`;
      notes.push({
        kind: 'layout',
        beatId: beat.id,
        layerId: layer.id,
        message: hit.reachable
          ? `${tag} highlight bar was ${from} of its native height (${hit.barPx} px), thinner than the text it sits on ("${hit.text}", ${hit.textPx} px). What was done: heightScale raised to ${to} so the bar covers the text. To avoid this, set heightScale to ${hit.neededScale} or more.`
          : `${tag} highlight bar is still thinner than the text it sits on ("${hit.text}"). What was done: heightScale raised to the maximum ${to}. How to fix: use a smaller fontSizeMu, or split the text over two beats.`,
      });
      return { ...layer, heightScale: to };
    }),
  }));
  return { ...doc, beats };
}
