/**
 * Phase 1 (v0.13) — group-aware advisory geometry audit (proposal 4.2).
 *
 * Findings are ADVISORY (never reject a beat on their own):
 *   - textOverlap    sibling reading-text boxes colliding ≥8%
 *   - midWordBreak   text that would slice a word across lines
 *   - chromeCollision global chrome (folio/telemetry) over beat text
 *   - cameraClip     reading text outside 3–97% × 4–96% under a camera frame
 *   - emptyBox       placeholder-looking card with no content (containers and
 *                    thin decor are skipped)
 *
 * Group-aware: pairs inside the SAME illustration/component container
 * (hero:/skill: groups) are intentional stacking, not overlaps.
 */
import { measureLayerBox, type LayerBounds } from '../ops/layerBounds';
import { measureTextBox } from '../stage/textMeasure';
import { resolvePixelDimensions, type AspectRatio, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { cameraFrames } from './cameraSafe';

export type GeometryFindingKind = 'textOverlap' | 'midWordBreak' | 'chromeCollision' | 'cameraClip' | 'emptyBox';

export interface GeometryFinding {
  beatId: string;
  kind: GeometryFindingKind;
  layerIds: string[];
  severity: 'error' | 'warning';
  message: string;
  overlapPct?: number;
}

export interface GeometryAuditOptions {
  aspectRatio: string;
  /** SceneTree-backed beats are compiled — micro-nudge stays off them. */
  sceneTreeBacked?: boolean;
}

const OVERLAP_REPORT_PCT = 8; // ≥8% of the smaller box is a reportable collision
const CHROME_OVERLAP_PCT = 8;
const CAMERA_TOLERANCE = 0.1;

function boundsOf(layer: StageLayer, aspectRatio: string): LayerBounds {
  return measureLayerBox(layer, aspectRatio as AspectRatio);
}

function area(bounds: { left: number; right: number; top: number; bottom: number }): number {
  return Math.max(0, bounds.right - bounds.left) * Math.max(0, bounds.bottom - bounds.top);
}

function overlapAreaPct(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (w <= 0 || h <= 0) return 0;
  const overlap = w * h;
  const denom = Math.min(area(a), area(b));
  return denom > 0 ? (overlap / denom) * 100 : 0;
}

function isReading(layer: StageLayer): boolean {
  if (layer.kind === 'text') return Boolean(layer.text && layer.text.trim());
  if (layer.kind === 'metric') return Boolean(layer.metricValue);
  return false;
}

function isHeroish(layer: StageLayer): boolean {
  if (layer.kind === 'media' || layer.kind === 'model3d') return true;
  return Boolean(layer.groupId?.startsWith('hero:'));
}

function isIllustrationContainerGroup(layer: StageLayer): boolean {
  const groupId = layer.groupId ?? '';
  return groupId.startsWith('hero:') || groupId.startsWith('skill:');
}

/** Measure a text layer's wrap the same way the fitter does. */
function measureText(layer: StageLayer, aspectRatio: string): { midWordBreak: boolean } {
  const { width, height } = resolvePixelDimensions(aspectRatio as AspectRatio, '1080p');
  const unit = Math.min(width, height) / 100;
  const fontSizePx = (layer.fontSizeMu ?? 5.4) * unit;
  const measured = measureTextBox({
    text: layer.text ?? '',
    fontSizePx,
    lineHeight: layer.lineHeight ?? 1.12,
    maxWidthPx: Math.max(24, ((layer.widthPct ?? 50) / 100) * width),
    mu: unit,
    hugContent: false,
  });
  void height;
  return { midWordBreak: measured.midWordBreak };
}

/**
 * Audit one beat's geometry. Advisory: returns findings, never throws,
 * never mutates.
 */
export function auditBeatGeometry(beat: BeatNode, doc: MotionDoc, options: GeometryAuditOptions): GeometryFinding[] {
  const aspect = String(options.aspectRatio);
  const findings: GeometryFinding[] = [];
  const layers = beat.layers ?? [];
  const textLayers = layers.filter((layer) => layer.kind === 'text' && Boolean(layer.text));

  // --- sibling text overlaps (group-aware) ---------------------------
  for (let i = 0; i < textLayers.length; i += 1) {
    for (let j = i + 1; j < textLayers.length; j += 1) {
      const a = textLayers[i];
      const b = textLayers[j];
      // Same illustration/component container → intentional stacking.
      if (
        a.groupId &&
        a.groupId === b.groupId &&
        isIllustrationContainerGroup(a) &&
        isIllustrationContainerGroup(b)
      ) {
        continue;
      }
      const overlap = overlapAreaPct(boundsOf(a, aspect), boundsOf(b, aspect));
      if (overlap >= OVERLAP_REPORT_PCT) {
        findings.push({
          beatId: beat.id,
          kind: 'textOverlap',
          layerIds: [a.id, b.id],
          severity: 'error',
          overlapPct: Math.round(overlap * 10) / 10,
          message: `"${a.name || a.id}" and "${b.name || b.id}" overlap ${overlap.toFixed(1)}% (different containers).`,
        });
      }
    }
  }

  // --- mid-word breaks (sliced headlines) ---------------------------
  for (const layer of textLayers) {
    const { midWordBreak } = measureText(layer, aspect);
    if (midWordBreak) {
      findings.push({
        beatId: beat.id,
        kind: 'midWordBreak',
        layerIds: [layer.id],
        severity: 'error',
        message: `"${layer.name || layer.id}" slices a word across lines at ${layer.fontSizeMu}mu.`,
      });
    }
  }

  // --- global chrome collisions -------------------------------------
  const beatNo =
    options.sceneTreeBacked === undefined
      ? doc.beats.findIndex((candidate) => candidate.id === beat.id) + 1
      : doc.beats.findIndex((candidate) => candidate.id === beat.id) + 1;
  for (const chrome of doc.globalLayers ?? []) {
    const range = chrome.beatRange;
    if (range && (beatNo < range[0] || beatNo > range[1])) continue;
    if (chrome.kind !== 'text' && chrome.kind !== 'metric') continue;
    const chromeBounds = boundsOf(chrome, aspect);
    for (const layer of textLayers) {
      const overlap = overlapAreaPct(chromeBounds, boundsOf(layer, aspect));
      if (overlap >= CHROME_OVERLAP_PCT) {
        findings.push({
          beatId: beat.id,
          kind: 'chromeCollision',
          layerIds: [chrome.id, layer.id],
          severity: 'warning',
          overlapPct: Math.round(overlap * 10) / 10,
          message: `Global chrome "${chrome.name || chrome.id}" collides ${overlap.toFixed(0)}% with "${layer.id}".`,
        });
      }
    }
  }

  // --- camera clips (reading text outside the safe window) ----------
  const camera = beat.camera;
  const zoom = camera?.zoom ?? 1;
  const frames = cameraFrames(beat);
  for (const layer of textLayers) {
    const box = boundsOf(layer, aspect);
    for (const frame of frames) {
      const total = zoom * frame.s * frame.mul;
      const left = 50 + (box.left - 50) * total + frame.tx;
      const right = 50 + (box.right - 50) * total + frame.tx;
      const top = 50 + (box.top - 50) * total + frame.ty;
      const bottom = 50 + (box.bottom - 50) * total + frame.ty;
      const outside =
        left < 3 - CAMERA_TOLERANCE ||
        right > 97 + CAMERA_TOLERANCE ||
        top < 4 - CAMERA_TOLERANCE ||
        bottom > 96 + CAMERA_TOLERANCE;
      if (outside) {
        findings.push({
          beatId: beat.id,
          kind: 'cameraClip',
          layerIds: [layer.id],
          severity: 'error',
          message: `"${layer.name || layer.id}" clips outside the 3–97% × 4–96% safe window under camera frame ${frame.tag} (zoom ×${total.toFixed(2)}).`,
        });
        break; // one finding per layer is enough
      }
    }
  }

  // --- empty placeholder boxes ---------------------------------------
  const boxes = layers.filter(
    (layer) =>
      (layer.kind === 'shape' || layer.kind === 'vector') &&
      (layer.vectorPrimitive === 'roundedRectangle' || layer.shapeKind === 'highlightBlock' || layer.shapeKind === 'circleOrb') &&
      (layer.widthPct ?? 0) >= 14 &&
      (layer.opacity ?? 1) > 0.1,
  );
  for (const box of boxes) {
    const boxBounds = boundsOf(box, aspect);
    const isFullBleed = boxBounds.left <= 2 && boxBounds.right >= 98;
    // Container/backing layers (hero canvas artboards, widget plates, global
    // backgrounds) are intentionally text-less — not empty placeholders.
    const isContainer =
      Boolean(box.groupId?.startsWith('hero:')) ||
      box.layerRole === 'background' ||
      /artboard|plate|backing/i.test(box.name ?? '');
    // Thin decor (window slits, rules, ticks, accent bars) is line-work, not
    // a placeholder card — never flag it as an empty box.
    const boxH = boxBounds.bottom - boxBounds.top;
    const boxW = boxBounds.right - boxBounds.left;
    const isThinDecor = boxH < 8 || (boxW > 0 && boxH / boxW < 0.3);
    if (isFullBleed || isContainer || isThinDecor) continue;
    const hasContent = layers.some(
      (other) =>
        other.id !== box.id &&
        (other.kind === 'text' || // label slot present (even if copy was scrubbed)
          isReading(other) ||
          isHeroish(other) ||
          other.kind === 'vector' ||
          other.kind === 'media' ||
          other.kind === 'model3d' ||
          other.kind === 'widget') &&
        overlapAreaPct(boxBounds, boundsOf(other, aspect)) >= 40,
    );
    if (!hasContent) {
      findings.push({
        beatId: beat.id,
        kind: 'emptyBox',
        layerIds: [box.id],
        severity: 'warning',
        message: `Box "${box.name || box.id}" contains no text or hero content — possible empty placeholder.`,
      });
    }
  }

  return findings;
}

/** Audit every beat of a document (advisory). */
export function auditDocGeometry(doc: MotionDoc, aspectRatio?: string): GeometryFinding[] {
  const aspect = String(aspectRatio ?? doc.format?.aspectRatio ?? '16:9');
  return doc.beats.flatMap((beat) =>
    auditBeatGeometry(beat, doc, { aspectRatio: aspect, sceneTreeBacked: Boolean(beat.sceneTree) }),
  );
}
