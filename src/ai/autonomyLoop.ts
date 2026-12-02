import type { MotionDoc, ProjectRecord } from '../types/motionDoc';
import { applyStudioEdits, type StudioEditRequest } from './studioEdits';
import { guardFinishedBeats } from './continuity';
import { ensureIntentLedger } from '../types/motionDoc';
import { preflightDoc, type PreflightIssue } from './components';

/**
 * Phase 10 — Co-Director autonomy loop (deterministic core). The rail already
 * plans/executes/observes across rounds; this module makes the loop contract
 * explicit and testable:
 *
 *   plan (model ops) -> execute (StudioEdit executor, transactional)
 *   -> observe (document facts: beat/layer deltas, preflight, continuity guard)
 *   -> revise or commit (bounded rounds; finished beats are never silently
 *      rebuilt — the guard holds those as proposals).
 *
 * No model calls live here: the loop consumes op batches and returns an
 * observation the rail feeds back to the model. Rollback = the input doc is
 * never mutated on failure (executor works on a clone; a rejected batch
 * returns the original document untouched).
 */

export interface AutonomyObservation {
  committed: boolean;
  round: number;
  beatCount: number;
  layerCount: number;
  changedLayerIds: string[];
  blockedBeatIds: string[];
  preflight: PreflightIssue[];
  note: string;
}

export interface AutonomyStepResult {
  doc: MotionDoc;
  observation: AutonomyObservation;
}

const layerIds = (doc: MotionDoc) => new Set(doc.beats.flatMap((beat) => beat.layers.map((layer) => layer.id)));

export function autonomyExecuteStep(input: {
  base: MotionDoc;
  project?: ProjectRecord;
  operations: StudioEditRequest[];
  round: number;
  ownerText?: string;
  expectedBeatCount?: number;
}): AutonomyStepResult {
  const { base, operations, round } = input;
  const before = layerIds(base);
  let next: MotionDoc;
  try {
    next = applyStudioEdits(base, operations, input.expectedBeatCount);
  } catch (error) {
    return {
      doc: base,
      observation: {
        committed: false, round, beatCount: base.beats.length, layerCount: before.size,
        changedLayerIds: [], blockedBeatIds: [], preflight: preflightDoc(base),
        note: `Step rejected; document unchanged (rollback). ${error instanceof Error ? error.message : 'Invalid operations.'}`,
      },
    };
  }
  const after = layerIds(next);
  const changedLayerIds = [...after].filter((id) => !before.has(id));
  for (const beat of next.beats) for (const layer of beat.layers) {
    if (before.has(layer.id)) {
      const prev = base.beats.flatMap((b) => b.layers).find((l) => l.id === layer.id);
      if (prev && JSON.stringify(prev) !== JSON.stringify(layer)) changedLayerIds.push(layer.id);
    }
  }
  const guard = input.project
    ? guardFinishedBeats(base, next, ensureIntentLedger(input.project.intentLedger), input.ownerText ?? '')
    : { blockedBeatIds: [] as string[], blockedBeatNames: [] as string[] };
  const committed = guard.blockedBeatIds.length === 0;
  return {
    doc: committed ? next : base,
    observation: {
      committed, round, beatCount: next.beats.length, layerCount: after.size,
      changedLayerIds: [...new Set(changedLayerIds)],
      blockedBeatIds: guard.blockedBeatIds,
      preflight: preflightDoc(next),
      note: committed
        ? `Committed: ${next.beats.length} beat(s), ${changedLayerIds.length} layer(s) created/changed. Preflight: ${preflightDoc(next).length} issue(s).`
        : `Held as a proposal: the step would wholesale-rebuild finished beat(s) ${guard.blockedBeatNames.join(', ')}; owner confirmation required. Document unchanged.`,
    },
  };
}

/**
 * Bounded multi-step driver for scripted/simulated runs (tests, storyboard
 * builds): executes op batches in order, threading the document, and stops at
 * the first rejected/held step with the observation trail. The rail's live
 * loop mirrors this contract with real model rounds.
 */
export function autonomyRunScript(input: {
  base: MotionDoc;
  project?: ProjectRecord;
  steps: StudioEditRequest[][];
  ownerText?: string;
  maxRounds?: number;
}): { doc: MotionDoc; observations: AutonomyObservation[] } {
  const max = Math.min(input.steps.length, input.maxRounds ?? 9);
  let doc = input.base;
  const observations: AutonomyObservation[] = [];
  for (let round = 0; round < max; round++) {
    const result = autonomyExecuteStep({ base: doc, project: input.project, operations: input.steps[round], round, ownerText: input.ownerText });
    observations.push(result.observation);
    doc = result.doc;
    if (!result.observation.committed) break;
  }
  return { doc, observations };
}
