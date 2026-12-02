import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { measureLayerSafeBox } from './safeZoneEngine';

/**
 * Layout Guard — deterministic reading-area protection for agent and human edits.
 *
 * Facts, not taste: measured layer boxes (ink-aware via measureLayerSafeBox) are checked
 * for overlaps that threaten reading. Label-on-card composition (a text fully contained
 * in the artwork it labels, rendered above it, or sharing its groupId) is intentional and
 * exempt. Everything else — artwork covering text, artwork crossing text, text on text —
 * is reported, and `repairLayoutOverlaps` can move only the artwork (never the text,
 * never backgrounds, never locked layers) the minimum distance needed to clear reading.
 */

export interface LayoutOverlap {
  beatId: string;
  textLayerId: string;
  otherLayerId: string;
  kind: 'artwork-covers-text' | 'artwork-crosses-text' | 'text-overlaps-text';
  overlapXPct: number;
  overlapYPct: number;
  message: string;
}

type Box = ReturnType<typeof measureLayerSafeBox>;
interface Placed { layer: StageLayer; box: Box; index: number }

const isTextual = (layer: StageLayer) => layer.kind === 'text' || layer.kind === 'metric';
const overlap1d = (aMin: number, aMax: number, bMin: number, bMax: number) => Math.min(aMax, bMax) - Math.max(aMin, bMin);

function placedLayers(doc: MotionDoc, beat: MotionDoc['beats'][number]): Placed[] {
  return beat.layers
    .map((layer, index) => ({ layer, index, box: measureLayerSafeBox(layer, doc.format.aspectRatio) }))
    .filter(({ layer }) => layer.opacity > 0.005 && layer.layerRole !== 'background' && layer.kind !== 'model3d');
}

/** Render stacking: higher z wins; on equal z the later layer paints above. */
function paintsAbove(a: Placed, b: Placed): boolean {
  if ((a.layer.z ?? 0) !== (b.layer.z ?? 0)) return (a.layer.z ?? 0) > (b.layer.z ?? 0);
  return a.index > b.index;
}

function contained(inner: Box, outer: Box, slack = 1.5): boolean {
  return inner.left >= outer.left - slack && inner.right <= outer.right + slack && inner.top >= outer.top - slack && inner.bottom <= outer.bottom + slack;
}

export function analyzeBeatOverlaps(doc: MotionDoc, beat: MotionDoc['beats'][number]): LayoutOverlap[] {
  const placed = placedLayers(doc, beat);
  const out: LayoutOverlap[] = [];
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const A = placed[i];
    const B = placed[j];
    const ox = overlap1d(A.box.left, A.box.right, B.box.left, B.box.right);
    const oy = overlap1d(A.box.top, A.box.bottom, B.box.top, B.box.bottom);
    if (ox <= 3 || oy <= 2) continue;
    if (A.layer.groupId && A.layer.groupId === B.layer.groupId) continue; // component internals
    const aText = isTextual(A.layer);
    const bText = isTextual(B.layer);
    if (aText && bText) {
      if (oy <= 1.2) continue;
      out.push({ beatId: beat.id, textLayerId: A.layer.id, otherLayerId: B.layer.id, kind: 'text-overlaps-text', overlapXPct: ox, overlapYPct: oy, message: `Beat "${beat.displayName || beat.id}": texts "${A.layer.name}" and "${B.layer.name}" overlap (${ox.toFixed(0)}x${oy.toFixed(0)}%).` });
      continue;
    }
    if (!aText && !bText) continue;
    const text = aText ? A : B;
    const art = aText ? B : A;
    // Label pattern: text sits on a substantial card/shape it names — readable and intentional.
    // Thin/open geometry (lines, strokes, paths) is never a label backdrop: a line through
    // text is exactly the "black line over words" defect this guard exists to catch.
    const artArea = art.box.widthPct * art.box.heightPct;
    const textArea = text.box.widthPct * text.box.heightPct;
    const isBackdrop = art.layer.vectorPrimitive !== 'line' && art.layer.vectorPrimitive !== 'path' && artArea >= textArea * 1.1;
    if (isBackdrop && contained(text.box, art.box) && paintsAbove(text, art)) continue;
    const covers = paintsAbove(art, text);
    out.push({
      beatId: beat.id,
      textLayerId: text.layer.id,
      otherLayerId: art.layer.id,
      kind: covers ? 'artwork-covers-text' : 'artwork-crosses-text',
      overlapXPct: ox,
      overlapYPct: oy,
      message: `Beat "${beat.displayName || beat.id}": artwork "${art.layer.name}" ${covers ? 'covers' : 'crosses'} text "${text.layer.name}" (${ox.toFixed(0)}x${oy.toFixed(0)}% overlap).`,
    });
  }
  return out;
}

export function analyzeLayoutOverlaps(doc: MotionDoc): LayoutOverlap[] {
  return doc.beats.flatMap((beat) => analyzeBeatOverlaps(doc, beat));
}

const clampCenter = (value: number) => Math.min(97, Math.max(3, value));

/**
 * Move artwork (never text/background/locked) the minimum distance that clears every
 * reading overlap in the beat. Returns the repaired doc plus what moved and what could not.
 */
export function repairLayoutOverlaps(doc: MotionDoc): { doc: MotionDoc; movedLayerIds: string[]; unresolved: LayoutOverlap[] } {
  const next: MotionDoc = structuredClone(doc);
  const moved = new Set<string>();
  for (const beat of next.beats) {
    for (let pass = 0; pass < 24; pass++) {
      const overlaps = analyzeBeatOverlaps(next, beat);
      if (!overlaps.length) break;
      const issue = overlaps[0];
      const artFirst = issue.kind !== 'text-overlaps-text';
      const moverId = artFirst ? issue.otherLayerId : issue.otherLayerId;
      const mover = beat.layers.find((layer) => layer.id === moverId);
      const anchor = beat.layers.find((layer) => layer.id === issue.textLayerId);
      if (!mover || !anchor || mover.locked || mover.layerRole === 'background') break;
      const aspect = next.format.aspectRatio;
      const moverBox = measureLayerSafeBox(mover, aspect);
      const anchorBox = measureLayerSafeBox(anchor, aspect);
      const gap = 2;
      const shifts: Array<{ x: number; y: number }> = [
        { x: mover.x, y: mover.y + (anchorBox.bottom - moverBox.top) + gap },
        { x: mover.x, y: mover.y - (moverBox.bottom - anchorBox.top) - gap },
        { x: mover.x + (anchorBox.right - moverBox.left) + gap, y: mover.y },
        { x: mover.x - (moverBox.right - anchorBox.left) - gap, y: mover.y },
      ];
      let applied = false;
      for (const shift of shifts) {
        const candidate: StageLayer = { ...mover, x: clampCenter(shift.x), y: clampCenter(shift.y) };
        const trial = { ...beat, layers: beat.layers.map((layer) => (layer.id === mover.id ? candidate : layer)) };
        const remaining = analyzeBeatOverlaps(next, trial).filter((item) => item.otherLayerId === mover.id || item.textLayerId === mover.id);
        if (!remaining.length) {
          beat.layers = trial.layers;
          moved.add(mover.id);
          applied = true;
          break;
        }
      }
      if (!applied) {
        // Shrink the artwork once; if that still cannot clear reading areas, stop and report.
        const shrunk: StageLayer = { ...mover, widthPct: Math.max(8, Math.round(mover.widthPct * 0.75)), scale: Math.max(0.25, Number((mover.scale * 0.85).toFixed(3))) };
        const trial = { ...beat, layers: beat.layers.map((layer) => (layer.id === mover.id ? shrunk : layer)) };
        const remaining = analyzeBeatOverlaps(next, trial).filter((item) => item.otherLayerId === mover.id || item.textLayerId === mover.id);
        if (remaining.length) break;
        beat.layers = trial.layers;
        moved.add(mover.id);
      }
    }
  }
  return { doc: next, movedLayerIds: [...moved], unresolved: analyzeLayoutOverlaps(next) };
}

/* ------------------------------------------------------------------ */
/* Design richness audit — measurable facts handed back to the model.  */
/* ------------------------------------------------------------------ */

export interface DesignRichnessFacts {
  issues: string[];
  stats: { beatsWithArtwork: number; distinctPrimitives: number; textLevels: number; darkOutlineCount: number; repeatedTitleLayoutBeats: number };
}

export function analyzeDesignRichness(doc: MotionDoc): DesignRichnessFacts {
  const issues: string[] = [];
  const primitives = new Set<string>();
  let darkOutlineCount = 0;
  let beatsWithArtwork = 0;
  const titlePositions = new Map<string, number>();
  for (const beat of doc.beats) {
    const art = beat.layers.filter((layer) => !isTextual(layer) && layer.layerRole !== 'background' && layer.kind !== 'model3d');
    if (art.length) beatsWithArtwork++;
    for (const layer of art) {
      if (layer.kind === 'vector') primitives.add(layer.vectorPrimitive ?? 'path');
      else if (layer.kind === 'shape') primitives.add(layer.shapeKind ?? 'shape');
      else if (layer.kind === 'widget') primitives.add(layer.widgetKind ?? 'widget');
      else primitives.add(layer.kind);
      const stroke = layer.vectorStroke;
      if (stroke?.kind === 'solid' && (layer.vectorStrokeWidth ?? 0) >= 1.5) {
        const hex = stroke.color.replace('#', '');
        const r = parseInt(hex.slice(0, 2), 16) || 0; const g = parseInt(hex.slice(2, 4), 16) || 0; const b = parseInt(hex.slice(4, 6), 16) || 0;
        if (r + g + b < 220) darkOutlineCount++;
      }
    }
    const texts = beat.layers.filter(isTextual);
    if (texts.length && !art.length) issues.push(`Beat "${beat.displayName || beat.id}" has text but no illustration.`);
    const title = texts.slice().sort((a, b) => (b.fontSizeMu ?? 0) - (a.fontSizeMu ?? 0))[0];
    if (title) {
      const key = `${Math.round(title.x / 5)}:${Math.round(title.y / 5)}:${Math.round(title.fontSizeMu ?? 0)}`;
      titlePositions.set(key, (titlePositions.get(key) ?? 0) + 1);
    }
    const sizes = new Set(texts.map((layer) => Math.round((layer.fontSizeMu ?? 0) * 2)));
    if (texts.length >= 3 && sizes.size < 2) issues.push(`Beat "${beat.displayName || beat.id}" text is one flat size — no hierarchy.`);
  }
  const repeatedTitleLayoutBeats = Math.max(0, ...[...titlePositions.values()]);
  if (doc.beats.length >= 3 && beatsWithArtwork < doc.beats.length) issues.push(`${doc.beats.length - beatsWithArtwork} of ${doc.beats.length} beats have no artwork.`);
  if (doc.beats.length >= 3 && primitives.size <= 2 && beatsWithArtwork >= 3) issues.push(`Illustrations repeat only ${[...primitives].join(', ') || 'no'} shapes — vary geometry (paths, arcs, stars, waves, grouped multi-part artwork).`);
  if (darkOutlineCount >= 5) issues.push(`${darkOutlineCount} shapes use heavy dark outlines — prefer soft fills, tints and shadows over black linework.`);
  if (repeatedTitleLayoutBeats >= 4) issues.push(`${repeatedTitleLayoutBeats} beats repeat the identical title placement/size — vary composition while keeping text clear.`);
  const textLevels = new Set(doc.beats.flatMap((beat) => beat.layers.filter(isTextual).map((layer) => Math.round((layer.fontSizeMu ?? 0) * 2)))).size;
  return { issues, stats: { beatsWithArtwork, distinctPrimitives: primitives.size, textLevels, darkOutlineCount, repeatedTitleLayoutBeats } };
}
