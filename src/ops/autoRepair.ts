/**
 * Auto-repair pipeline (weak-model guide, section 3). Runs on a MotionDoc before it is shown, and again from the
 * "Fix N issues" button. Every change is reported as a note in the lint style of the guide:
 *   [beat-3 / b3-tree] asset "oak tree" not found. Used "tree.oak". ...
 * Nothing is deleted silently. Locked beats keep their timing. Unknown names stay as they are (the placeholder
 * and its lint remain) because guessing a different asset would change the artwork.
 *
 * Steps run in a fixed order and each one reuses an existing engine: name resolution (Phase A), read-time floors
 * (lintMotionDoc), overlap repair (layoutGuard), and the safe-zone fitter (safeZoneEngine).
 */
import { resolveAssetName } from '../engine3d/catalogue';
import { normalizeMotionDoc, type MotionDoc, type BeatNode } from '../types/motionDoc';
import { computeBeatReadTimeFloorSec, lintMotionDoc, type QAReport } from './lintMotionDoc';
import { repairLayoutOverlaps } from './layoutGuard';
import { fitDocToSafeZone } from './safeZoneEngine';
import { fitThinHighlights } from './highlightFit';

export type RepairKind = 'asset' | 'camera' | 'timing' | 'layout' | 'safe-zone';

export interface RepairNote {
  kind: RepairKind;
  beatId?: string;
  layerId?: string;
  message: string;
}

export interface RepairResult {
  doc: MotionDoc;
  notes: RepairNote[];
}

/** Rotation used to break a run of the same camera move. Only moves the core guide documents. */
export const CAMERA_ROTATION = ['pushIn', 'panRight', 'orbitRight', 'pullOut', 'panLeft', 'tiltUp', 'tiltDown', 'orbitLeft'] as const;

const beatTag = (beat: BeatNode, layerId?: string) => (layerId ? `[${beat.id} / ${layerId}]` : `[${beat.id}]`);

/** Step 1: resolve asset names that are an alias, a reordered form, or a close misspelling. Unknown names stay. */
function resolveAssets(doc: MotionDoc, notes: RepairNote[]): MotionDoc {
  const beats = doc.beats.map((beat) => ({
    ...beat,
    layers: beat.layers.map((layer) => {
      if (layer.assembly3d !== 'Asset3D' || typeof layer.asset !== 'string') return layer;
      const { match } = resolveAssetName(layer.asset);
      if (!match || match.id === layer.asset) return layer;
      notes.push({
        kind: 'asset',
        beatId: beat.id,
        layerId: layer.id,
        message: `${beatTag(beat, layer.id)} asset "${layer.asset}" resolved to "${match.id}". To avoid this, write "${match.id}".`,
      });
      return { ...layer, asset: match.id };
    }),
  }));
  return { ...doc, beats };
}

/**
 * Step 2: a move repeated three times in a row. The middle beat takes the first rotation move that differs from
 * both neighbours. `static` is exempt, as in lintMotionDoc: stillness is a deliberate choice.
 */
function breakCameraRuns(doc: MotionDoc, notes: RepairNote[]): MotionDoc {
  const beats = doc.beats.map((b) => ({ ...b }));
  for (let i = 1; i < beats.length - 1; i++) {
    const move = beats[i].camera.move;
    if (move === 'static') continue;
    if (!(beats[i - 1].camera.move === move && beats[i + 1].camera.move === move)) continue;
    const next = CAMERA_ROTATION.find((m) => m !== move && m !== beats[i - 1].camera.move && m !== beats[i + 1].camera.move);
    if (!next) continue;
    beats[i] = { ...beats[i], camera: { ...beats[i].camera, move: next } };
    notes.push({
      kind: 'camera',
      beatId: beats[i].id,
      message: `${beatTag(beats[i])} camera.move "${move}" appears 3 times in a row. Changed ${beats[i].id} to "${next}". Vary camera.move.`,
    });
  }
  return { ...doc, beats };
}

/** Step 3: raise a beat to its reading-time floor. Locked beats are kept. A fixed film length is never broken. */
function raiseReadTimeFloors(doc: MotionDoc, notes: RepairNote[]): MotionDoc {
  const timing: RepairNote[] = [];
  const beats = doc.beats.map((beat) => {
    if (beat.locked) return beat;
    const floor = computeBeatReadTimeFloorSec(beat);
    if (beat.durationSec + 0.05 >= floor) return beat;
    timing.push({
      kind: 'timing',
      beatId: beat.id,
      message: `${beatTag(beat)} duration ${beat.durationSec.toFixed(1)}s is below the reading floor. Set to ${floor.toFixed(1)}s. Keep narration within the beat.`,
    });
    return { ...beat, durationSec: Number(floor.toFixed(2)) };
  });
  if (!timing.length) return doc;
  const constraint = doc.constraints?.durationSec;
  if (constraint) {
    const total = beats.reduce((sum, b) => sum + b.durationSec, 0);
    if (Math.abs(total - constraint) > (doc.constraints?.toleranceSec ?? 0.5)) {
      // A fixed film length wins. Leave timing alone and say so, so the author can revise the plan.
      notes.push({
        kind: 'timing',
        message: `Reading-time floors would break the fixed film length of ${constraint}s. Timing was left unchanged; revise the timing plan yourself.`,
      });
      return doc;
    }
  }
  notes.push(...timing);
  return { ...doc, beats };
}

/** Step 4: separate overlapping reading layers. Uses the same repair the Studio already runs. */
function separateOverlaps(doc: MotionDoc, notes: RepairNote[]): MotionDoc {
  const { doc: repaired, movedLayerIds } = repairLayoutOverlaps(doc);
  for (const id of movedLayerIds) {
    const beat = repaired.beats.find((b) => b.layers.some((l) => l.id === id));
    notes.push({ kind: 'layout', beatId: beat?.id, layerId: id, message: `${beat ? beatTag(beat, id) : `[${id}]`} overlapped another text layer. Moved it apart. Keep reading text separate.` });
  }
  return repaired;
}

/** Step 5: fit reading content inside the safe zone (the same fitter as the Studio's Fit Safe Zone action). */
function fitSafeZone(doc: MotionDoc, notes: RepairNote[]): MotionDoc {
  const fitted = fitDocToSafeZone(doc, { respectLocks: true, allowResize: true });
  for (const note of fitted.notes) notes.push({ kind: 'safe-zone', message: `Safe zone: ${note}` });
  return fitted.doc;
}

/**
 * Runs the whole pipeline. Pure: the input is not mutated. Each structural step runs only when lintMotionDoc
 * reports the matching problem, so a clean film is returned unchanged. Running it twice adds no notes.
 */
export function repairMotionDoc(input: MotionDoc): RepairResult {
  const notes: RepairNote[] = [];
  let doc = normalizeMotionDoc(structuredClone(input));
  const flagged = (prefix: string) => lintMotionDoc(doc).checks.some((c) => c.severity !== 'pass' && c.id.startsWith(prefix));
  doc = resolveAssets(doc, notes);
  if (flagged('camera-monotony')) doc = breakCameraRuns(doc, notes);
  if (flagged('read-')) doc = raiseReadTimeFloors(doc, notes);
  if (flagged('highlight-')) doc = fitThinHighlights(doc, notes);
  if (flagged('overlap-')) doc = separateOverlaps(doc, notes);
  if (flagged('safe-')) doc = fitSafeZone(doc, notes);
  return { doc, notes };
}

/** The lint lines the human (or a model) pastes back, from the report's warnings and errors. */
export function lintLinesFromQa(qa: QAReport): string[] {
  return qa.checks
    .filter((c) => c.severity === 'warn' || c.severity === 'error')
    .map((c) => (c.beatId ? `[${c.beatId}] ${c.message}` : c.message));
}

/** The "Copy fix prompt" text from the weak-model guide, section 4. */
export function fixPromptFor(lines: string[]): string {
  return [
    'M2M import produced these notes. Fix ONLY these items and return the complete corrected JSON file only:',
    ...lines,
  ].join('\n');
}

/** Number of items the "Fix N issues" button will change, read from the pipeline output. */
export function countFixableIssues(doc: MotionDoc): number {
  return repairMotionDoc(doc).notes.length;
}

