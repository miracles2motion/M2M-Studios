import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { layersOverlapInTime, measureLayerSafeBox } from './safeZoneEngine';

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
    if (!layersOverlapInTime(A.layer, B.layer, beat.durationSec)) continue;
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
    // Highlight/pill pairing: a shallow rounded bar centred on the text and
    // painted underneath it is a deliberate highlight, even when the text's
    // conservative box is nearly as tall as the bar. This must not exempt a
    // stranded bar elsewhere on the beat: centres must align and the bar must
    // be at least as wide as the reading box.
    const artCenterX = (art.box.left + art.box.right) / 2;
    const artCenterY = (art.box.top + art.box.bottom) / 2;
    const textCenterX = (text.box.left + text.box.right) / 2;
    const textCenterY = (text.box.top + text.box.bottom) / 2;
    const isAlignedBackdrop =
      !paintsAbove(art, text) &&
      art.layer.vectorPrimitive !== 'line' &&
      art.layer.vectorPrimitive !== 'path' &&
      art.box.widthPct >= text.box.widthPct * 0.8 &&
      art.box.heightPct >= text.box.heightPct * 0.5 &&
      Math.abs(artCenterX - textCenterX) <= 4 &&
      Math.abs(artCenterY - textCenterY) <= 4;
    if (isAlignedBackdrop) continue;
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

export interface ComponentAlignmentIssue {
  beatId: string;
  groupId?: string;
  containerLayerId: string;
  contentLayerIds: string[];
  alignment: 'center' | 'contain';
  message: string;
}

const CONTAINER_NAME = /\b(?:pill|card|block|badge|button|highlight|bar|chip|panel|coin|token)\b/i;
const CENTERED_CONTAINER_NAME = /\b(?:pill|badge|button|highlight|bar|chip|coin|token)\b/i;
const CONTENT_NAME = /\b(?:glyph|icon|label|text|logo|title|value)\b/i;

function boxCenter(box: Box): { x: number; y: number } {
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
}

/** Authored component geometry: layer x/y is the placed centre. Motion
 * targets are deliberately excluded — a pill that only splits from its label
 * at an animation endpoint is a motion problem, while this guard judges the
 * composed component the author actually placed. */
function authoredBox(doc: MotionDoc, layer: StageLayer): Box {
  const measured = measureLayerSafeBox({ ...layer, motionTarget: undefined }, doc.format.aspectRatio);
  return {
    ...measured,
    left: layer.x - measured.widthPct / 2,
    right: layer.x + measured.widthPct / 2,
    top: layer.y - measured.heightPct / 2,
    bottom: layer.y + measured.heightPct / 2,
  };
}

function sharedNameToken(a: string | undefined, b: string | undefined): boolean {
  const stop = new Set(['pill', 'card', 'block', 'badge', 'button', 'highlight', 'bar', 'chip', 'panel', 'coin', 'token', 'glyph', 'icon', 'label', 'text', 'logo', 'title', 'value']);
  const tokens = (value: string | undefined) =>
    new Set((value ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length >= 3 && !stop.has(token)));
  const left = tokens(a);
  return [...tokens(b)].some((token) => left.has(token));
}

function isComponentContainer(layer: StageLayer): boolean {
  if (isTextual(layer) || layer.layerRole === 'background' || layer.kind === 'model3d') return false;
  if (CONTAINER_NAME.test(layer.name ?? '')) return true;
  return (
    layer.layerRole === 'component' &&
    (layer.vectorPrimitive === 'roundedRectangle' ||
      layer.vectorPrimitive === 'rectangle' ||
      layer.vectorPrimitive === 'capsule' ||
      layer.vectorPrimitive === 'circle' ||
      layer.vectorPrimitive === 'ellipse' ||
      layer.shapeKind === 'pillLine')
  );
}

/**
 * A pill/card/highlight and the words it carries are one component. Authored
 * layers can share a groupId yet sit far apart (the Long Tail pills were at
 * y≈90 while their labels were at y≈76), and the overlap guard deliberately
 * exempts same-group internals — so that split needs its own measured fact.
 * Only named/typed containers are judged, and only against content that is
 * horizontally paired with them; loose illustration groups are left alone.
 */
export function analyzeComponentAlignment(
  doc: MotionDoc,
  beat: MotionDoc['beats'][number]
): ComponentAlignmentIssue[] {
  const placed = beat.layers
    .map((layer, index) => ({ layer, index, box: authoredBox(doc, layer) }))
    .filter(({ layer }) => layer.opacity > 0.005 && layer.layerRole !== 'background' && layer.kind !== 'model3d');
  const issues: ComponentAlignmentIssue[] = [];

  const containers = placed.filter(({ layer }) => isComponentContainer(layer));
  const strongContainers = containers.filter(({ layer }) => CONTAINER_NAME.test(layer.name ?? ''));
  const assignedContents = new Map<string, Placed[]>();
  for (const candidate of placed) {
    if (!candidate.layer.groupId || CONTAINER_NAME.test(candidate.layer.name ?? '')) continue;
    if (!isTextual(candidate.layer) && !CONTENT_NAME.test(candidate.layer.name ?? '') && candidate.layer.kind !== 'logo') continue;
    const center = boxCenter(candidate.box);
    const nearestIn = (pool: Placed[]) =>
      pool
        .filter(({ layer }) => layer.groupId === candidate.layer.groupId && layer.id !== candidate.layer.id)
        .map((container) => {
          const distance =
            Math.abs(center.x - container.layer.x) / Math.max(12, container.box.widthPct) +
            Math.abs(center.y - container.layer.y) / Math.max(12, container.box.heightPct);
          return { container, distance };
        })
        .filter(({ distance }) => distance <= 2.25)
        .sort((a, b) => a.distance - b.distance)[0]?.container;
    // Named pills/cards/coins claim their labels before a generic component
    // shape (often the glyph itself) can claim them by proximity.
    const nearest = nearestIn(strongContainers) ?? nearestIn(containers);
    if (nearest) assignedContents.set(nearest.layer.id, [...(assignedContents.get(nearest.layer.id) ?? []), candidate]);
  }

  for (const container of containers) {
    const containerCenter = { x: container.layer.x, y: container.layer.y };
    if (container.layer.groupId) {
      const assigned = assignedContents.get(container.layer.id) ?? [];
      const namedContents = assigned.filter(({ layer }) => sharedNameToken(layer.name, container.layer.name));
      const contents = namedContents.length ? namedContents : assigned;
      if (contents.length) {
        const left = Math.min(...contents.map(({ box }) => box.left));
        const right = Math.max(...contents.map(({ box }) => box.right));
        const top = Math.min(...contents.map(({ box }) => box.top));
        const bottom = Math.max(...contents.map(({ box }) => box.bottom));
        const contentCenter = { x: (left + right) / 2, y: (top + bottom) / 2 };
        const distance = Math.hypot(contentCenter.x - containerCenter.x, contentCenter.y - containerCenter.y);
        const contained =
          contentCenter.x >= container.box.left - 2 &&
          contentCenter.x <= container.box.right + 2 &&
          contentCenter.y >= container.box.top - 2 &&
          contentCenter.y <= container.box.bottom + 2;
        // Pills, badges, chips and highlights carry centred labels. Cards,
        // blocks and panels may legitimately place content near an edge;
        // for those, only separation (content outside the artwork) is a
        // measured defect.
        const centered = CENTERED_CONTAINER_NAME.test(container.layer.name ?? '');
        if (centered ? !contained || distance > 5 : !contained) {
          issues.push({
            beatId: beat.id,
            groupId: container.layer.groupId,
            containerLayerId: container.layer.id,
            contentLayerIds: contents.map(({ layer }) => layer.id),
            alignment: centered ? 'center' : 'contain',
            message: `Beat "${beat.displayName || beat.id}": component "${container.layer.name}" is split from its label/content (${containerCenter.y.toFixed(0)}% vs ${contentCenter.y.toFixed(0)}% vertically) — centre the artwork on the words it carries and keep the group together.`,
          });
        }
        continue;
      }
    }

    // An explicitly named highlight must back a centred reading line. A bar
    // stranded at the bottom of a beat while its headline sits near the top
    // is not composition merely because the two never overlap.
    if (/\bhighlight\b/i.test(container.layer.name ?? '')) {
      const texts = placed.filter(({ layer }) => isTextual(layer));
      const aligned = texts.some(({ box }) => {
        const center = boxCenter(box);
        return (
          Math.abs(center.x - containerCenter.x) <= Math.max(5, container.box.widthPct * 0.15) &&
          Math.abs(center.y - containerCenter.y) <= 5
        );
      });
      if (!aligned) {
        issues.push({
          beatId: beat.id,
          groupId: container.layer.groupId,
          containerLayerId: container.layer.id,
          contentLayerIds: [],
          alignment: 'center',
          message: `Beat "${beat.displayName || beat.id}": highlight "${container.layer.name}" is not centred behind any text — move it behind the words it highlights or remove/rename the stray bar.`,
        });
      }
    }
  }
  return issues;
}

export function analyzeDocComponentAlignment(doc: MotionDoc): ComponentAlignmentIssue[] {
  return doc.beats.flatMap((beat) => analyzeComponentAlignment(doc, beat));
}

/** Centre split grouped containers back onto their own label/content. */
function repairComponentAlignmentInPlace(next: MotionDoc, moved: Set<string>): void {
  for (const beat of next.beats) {
    for (const issue of analyzeComponentAlignment(next, beat)) {
      if (!issue.groupId || !issue.contentLayerIds.length) continue;
      const container = beat.layers.find((layer) => layer.id === issue.containerLayerId);
      if (!container || container.locked || container.layerRole === 'background') continue;
      const contents = beat.layers.filter((layer) => issue.contentLayerIds.includes(layer.id));
      if (!contents.length) continue;
      const containerBox = authoredBox(next, container);
      const contentBoxes = contents.map((layer) => authoredBox(next, layer));
      const target = {
        x: (Math.min(...contentBoxes.map((box) => box.left)) + Math.max(...contentBoxes.map((box) => box.right))) / 2,
        y: (Math.min(...contentBoxes.map((box) => box.top)) + Math.max(...contentBoxes.map((box) => box.bottom))) / 2,
      };
      const current = { x: container.x, y: container.y };
      let dx = target.x - current.x;
      let dy = target.y - current.y;
      if (issue.alignment === 'contain') {
        // Cards/panels are not recentred on their content — that would
        // destroy deliberate internal layout. Shift only enough to put the
        // content centre back inside the artwork.
        dx = target.x < containerBox.left - 2 ? target.x - (containerBox.left - 1.5) : target.x > containerBox.right + 2 ? target.x - (containerBox.right + 1.5) : 0;
        dy = target.y < containerBox.top - 2 ? target.y - (containerBox.top - 1.5) : target.y > containerBox.bottom + 2 ? target.y - (containerBox.bottom + 1.5) : 0;
      }
      container.x = Number(Math.min(97, Math.max(3, container.x + dx)).toFixed(2));
      container.y = Number(Math.min(97, Math.max(3, container.y + dy)).toFixed(2));
      moved.add(container.id);
    }
  }
}

const clampCenter = (value: number) => Math.min(97, Math.max(3, value));

/**
 * Move artwork (never text/background/locked) the minimum distance that clears every
 * reading overlap in the beat. Returns the repaired doc plus what moved and what could not.
 */
export function repairLayoutOverlaps(doc: MotionDoc): { doc: MotionDoc; movedLayerIds: string[]; unresolved: LayoutOverlap[] } {
  const next: MotionDoc = structuredClone(doc);
  const moved = new Set<string>();
  // Never-worse guarantee: deterministic repair may explore a move that
  // clears one pair while creating two others. Keep the best measured state
  // seen (starting with the untouched document) and restore it if the final
  // state has more reading overlaps.
  let bestDoc = structuredClone(doc);
  let bestMoved = new Set<string>();
  let bestOverlapCount = analyzeLayoutOverlaps(doc).length;
  repairComponentAlignmentInPlace(next, moved);
  if (analyzeLayoutOverlaps(next).length <= bestOverlapCount) {
    bestDoc = structuredClone(next);
    bestMoved = new Set(moved);
    bestOverlapCount = analyzeLayoutOverlaps(next).length;
  }
  const rememberBest = () => {
    const count = analyzeLayoutOverlaps(next).length;
    if (count < bestOverlapCount) {
      bestOverlapCount = count;
      bestDoc = structuredClone(next);
      bestMoved = new Set(moved);
    }
  };
  for (const beat of next.beats) {
    const failedIssues = new Set<string>();
    for (let pass = 0; pass < 48; pass++) {
      const overlaps = analyzeBeatOverlaps(next, beat);
      if (!overlaps.length) break;
      const issue = overlaps.find((item) => !failedIssues.has(`${item.kind}:${item.textLayerId}:${item.otherLayerId}`));
      if (!issue) break;
      const issueKey = `${issue.kind}:${issue.textLayerId}:${issue.otherLayerId}`;
      const artFirst = issue.kind !== 'text-overlaps-text';
      const moverId = artFirst ? issue.otherLayerId : issue.otherLayerId;
      const mover = beat.layers.find((layer) => layer.id === moverId);
      const anchor = beat.layers.find((layer) => layer.id === issue.textLayerId);
      if (!mover || !anchor || mover.locked || mover.layerRole === 'background') {
        failedIssues.add(issueKey);
        continue;
      }
      const aspect = next.format.aspectRatio;
      const moverBox = measureLayerSafeBox(mover, aspect);
      const anchorBox = measureLayerSafeBox(anchor, aspect);
      const gap = 2;
      const shifts: Array<{ x: number; y: number }> = [
        { x: mover.x, y: mover.y + (anchorBox.bottom - moverBox.top) + gap },
        { x: mover.x, y: mover.y - (moverBox.bottom - anchorBox.top) - gap },
        { x: mover.x + (anchorBox.right - moverBox.left) + gap, y: mover.y },
        { x: mover.x - (moverBox.right - anchorBox.left) - gap, y: mover.y },
      ]
        .map((shift) => ({ x: clampCenter(shift.x), y: clampCenter(shift.y) }))
        // Minimum-displacement repair: the old down-first order could shove
        // a pill or card to the bottom edge even when a two-point nudge
        // upward cleared the text. Distance is measured after clamping.
        .sort((a, b) => Math.hypot(a.x - mover.x, a.y - mover.y) - Math.hypot(b.x - mover.x, b.y - mover.y));
      const groupMembers = mover.groupId
        ? beat.layers.filter((layer) => layer.groupId === mover.groupId)
        : [mover];
      if (groupMembers.some((layer) => layer.locked)) {
        failedIssues.add(issueKey);
        continue;
      }
      const groupIds = new Set(groupMembers.map((layer) => layer.id));
      let applied = false;
      for (const shift of shifts) {
        const candidate: StageLayer = { ...mover, x: shift.x, y: shift.y };
        const dx = candidate.x - mover.x;
        const dy = candidate.y - mover.y;
        // A grouped pill/card/illustration is one object. Moving only the
        // member that happens to touch text is how labels get torn from
        // their pills, so every member takes the same translation.
        const trialLayers = beat.layers.map((layer) => {
          if (layer.id === mover.id) return candidate;
          if (!groupIds.has(layer.id)) return layer;
          return { ...layer, x: clampCenter(layer.x + dx), y: clampCenter(layer.y + dy) };
        });
        const movedBoxes = trialLayers
          .filter((layer) => groupIds.has(layer.id))
          .map((layer) => measureLayerSafeBox(layer, aspect));
        if (movedBoxes.some((box) => box.left < -5 || box.right > 105 || box.top < -5 || box.bottom > 105)) continue;
        const trial = { ...beat, layers: trialLayers };
        const remaining = analyzeBeatOverlaps(next, trial).filter(
          (item) => groupIds.has(item.otherLayerId) || groupIds.has(item.textLayerId)
        );
        if (!remaining.length) {
          beat.layers = trial.layers;
          groupIds.forEach((id) => moved.add(id));
          failedIssues.clear();
          rememberBest();
          applied = true;
          break;
        }
      }
      if (!applied) {
        // Shrinking one member of a group would tear the component apart;
        // report it unresolved instead of silently splitting it.
        if (groupMembers.length > 1) {
          failedIssues.add(issueKey);
          continue;
        }
        // Shrink the artwork once; if that still cannot clear reading areas, report this pair and try the next one.
        const shrunk: StageLayer = { ...mover, widthPct: Math.max(0.5, Math.round(mover.widthPct * 0.75 * 10) / 10), scale: Math.max(0.25, Number((mover.scale * 0.85).toFixed(3))) };
        const trial = { ...beat, layers: beat.layers.map((layer) => (layer.id === mover.id ? shrunk : layer)) };
        const remaining = analyzeBeatOverlaps(next, trial).filter((item) => item.otherLayerId === mover.id || item.textLayerId === mover.id);
        if (remaining.length) {
          failedIssues.add(issueKey);
          continue;
        }
        beat.layers = trial.layers;
        moved.add(mover.id);
        failedIssues.clear();
        rememberBest();
      }
    }
  }
  const finalOverlaps = analyzeLayoutOverlaps(next);
  if (finalOverlaps.length > bestOverlapCount) {
    return { doc: bestDoc, movedLayerIds: [...bestMoved], unresolved: analyzeLayoutOverlaps(bestDoc) };
  }
  return { doc: next, movedLayerIds: [...moved], unresolved: finalOverlaps };
}

/* ------------------------------------------------------------------ */
/* Design richness audit — measurable facts handed back to the model.  */
/* ------------------------------------------------------------------ */

export interface DesignRichnessFacts {
  issues: string[];
  stats: {
    beatsWithArtwork: number;
    distinctPrimitives: number;
    textLevels: number;
    darkOutlineCount: number;
    repeatedTitleLayoutBeats: number;
    dominantCameraMove: string;
    dominantCameraShare: number;
    dominantEntranceShare: number;
    plainHeroNumbers: number;
    splitComponents: number;
  };
}

function dominantShare(values: string[]): { value: string; count: number; share: number } {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const [value, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['none', 0];
  return { value, count, share: values.length ? count / values.length : 0 };
}

function isPlainHeroNumber(layer: StageLayer): boolean {
  if (layer.kind !== 'text' || (layer.fontSizeMu ?? 0) < 5) return false;
  const text = (layer.text ?? '').trim();
  const match = /^([$€£])?(\d[\d,]*(?:\.\d+)?)(%|M\+|K\+|\+|x)?(?:\s+\S.*)?$/i.exec(text);
  if (!match) return false;
  const numeric = Number(match[2].replace(/,/g, ''));
  return Boolean(match[1] || match[3] || numeric >= 10);
}

/** Current-beat facts used by the plan driver before it is allowed to commit. */
export function analyzeBeatRichness(doc: MotionDoc, beat: MotionDoc['beats'][number]): string[] {
  const issues: string[] = analyzeComponentAlignment(doc, beat).map((issue) => issue.message);
  if (beat.layers.length >= 8) {
    const dominant = dominantShare(beat.layers.map((layer) => layer.entrance ?? 'none'));
    if (dominant.share >= 0.7) {
      issues.push(
        `Beat "${beat.displayName || beat.id}": ${dominant.count} of ${beat.layers.length} layers use the "${dominant.value}" entrance — vary entrances by role instead of stamping one motion on the whole beat.`
      );
    }
  }
  const plainNumbers = beat.layers.filter(isPlainHeroNumber);
  if (plainNumbers.length) {
    issues.push(
      `Beat "${beat.displayName || beat.id}": hero number(s) ${plainNumbers.map((layer) => `"${(layer.text ?? '').slice(0, 24)}"`).join(', ')} are plain text, so they cannot count or tick — use a metric/Odometer layer or a CountdownTimer where a deadline is meant.`
    );
  }
  return issues;
}

export function analyzeDesignRichness(doc: MotionDoc): DesignRichnessFacts {
  const issues: string[] = [];
  const primitives = new Set<string>();
  let darkOutlineCount = 0;
  let beatsWithArtwork = 0;
  const titlePositions = new Map<string, number>();
  for (const beat of doc.beats) {
    const art = beat.layers.filter((layer) => !isTextual(layer) && layer.layerRole !== 'background');
    if (art.length) beatsWithArtwork++;
    for (const layer of art) {
      if (layer.kind === 'vector') primitives.add(layer.vectorPrimitive ?? 'path');
      else if (layer.kind === 'shape') primitives.add(layer.shapeKind ?? 'shape');
      else if (layer.kind === 'widget') primitives.add(layer.widgetKind ?? 'widget');
      else if (layer.kind === 'media') primitives.add(layer.mediaKind ?? 'media');
      else if (layer.kind === 'model3d') primitives.add(layer.assembly3d ?? 'model3d');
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
  const cameraDominance = dominantShare(doc.beats.map((beat) => beat.camera?.move ?? 'static'));
  if (doc.beats.length >= 4 && cameraDominance.share >= 0.6) {
    issues.push(`${cameraDominance.count} of ${doc.beats.length} beats use the same camera move (${cameraDominance.value}) — a repeated move reads as one long mechanical zoom/drift, not camera direction.`);
  }
  const allEntrances = doc.beats.flatMap((beat) => beat.layers.map((layer) => layer.entrance ?? 'none'));
  const entranceDominance = dominantShare(allEntrances);
  const entranceCounts = new Map<string, number>();
  for (const entrance of allEntrances) entranceCounts.set(entrance, (entranceCounts.get(entrance) ?? 0) + 1);
  const topTwoEntranceShare = [...entranceCounts.values()].sort((a, b) => b - a).slice(0, 2).reduce((sum, count) => sum + count, 0) / Math.max(1, allEntrances.length);
  if (!doc.tasteSkillId && !doc.motionSignature && allEntrances.length >= 24 && topTwoEntranceShare >= 0.85) {
    issues.push(`Two entrances account for ${Math.round(topTwoEntranceShare * 100)}% of all layer motion — the film is stamped, not choreographed. Vary entrances by role (type, cards, artwork, chrome).`);
  }
  const componentIssues = analyzeDocComponentAlignment(doc);
  if (componentIssues.length) {
    issues.push(`${componentIssues.length} grouped/highlight component(s) are split or stranded — centre each pill, card or highlight bar on the words it carries and keep its group together. First: ${componentIssues[0].message}`);
  }
  const plainHeroNumbers = doc.beats.reduce((sum, beat) => sum + beat.layers.filter(isPlainHeroNumber).length, 0);
  if (plainHeroNumbers) {
    issues.push(`${plainHeroNumbers} hero number(s) are plain text, so they cannot count or tick — use metric/Odometer layers for prizes, totals and percentages, and CountdownTimer for a deadline.`);
  }
  const textLevels = new Set(doc.beats.flatMap((beat) => beat.layers.filter(isTextual).map((layer) => Math.round((layer.fontSizeMu ?? 0) * 2)))).size;
  return {
    issues,
    stats: {
      beatsWithArtwork,
      distinctPrimitives: primitives.size,
      textLevels,
      darkOutlineCount,
      repeatedTitleLayoutBeats,
      dominantCameraMove: cameraDominance.value,
      dominantCameraShare: Number(cameraDominance.share.toFixed(3)),
      dominantEntranceShare: Number(entranceDominance.share.toFixed(3)),
      plainHeroNumbers,
      splitComponents: componentIssues.length,
    },
  };
}
