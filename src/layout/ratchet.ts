/**
 * Phase 1 (v0.13) — Atomic Ratchet (proposal 4.4).
 *
 * A critic repair must never regress the film: `evaluateRatchet` compares the
 * candidate beat against its baseline snapshot and rolls back on any NEW
 * layer-drops, text overlaps, camera clips, or mid-word breaks.
 * `replaceBeatAtomic` = schema gate → ratchet gate → single-Undo replace.
 */
import { auditBeatGeometry, type GeometryFinding } from './geometryAudit';
import { motionDocSchema, type BeatNode, type MotionDoc } from '../types/motionDoc';

export interface RatchetInput {
  /** Baseline snapshot taken when the beat was opened for edit. */
  baseline: { beat: BeatNode; findings: GeometryFinding[] };
  candidate: BeatNode;
  /** Allowed layer-count swing. Default 2. */
  layerBudgetDelta?: number;
  aspectRatio: string;
}

export interface RatchetVerdict {
  ok: boolean;
  reason?: string;
  delta: number;
  newFindings: GeometryFinding[];
  rolledBack: boolean;
  notes: string[];
}

function findingKey(finding: GeometryFinding): string {
  const ids = [...finding.layerIds].sort().join('+');
  return `${finding.kind}:${ids}`;
}

/**
 * Symmetric ratchet gate: rejects the candidate if it drops more than
 * `layerBudgetDelta` layers (proposal 4.4 — Layer drops ≤ 2) or introduces
 * ANY new geometry finding of kind textOverlap / cameraClip / midWordBreak.
 */
export function evaluateRatchet(input: RatchetInput): RatchetVerdict {
  const budget = input.layerBudgetDelta ?? 2;
  const baselineBeat = input.baseline.beat;
  const candidate = input.candidate;
  const delta = (candidate.layers?.length ?? 0) - (baselineBeat.layers?.length ?? 0);
  const notes: string[] = [];

  const baselineKeys = new Set(input.baseline.findings.map(findingKey));
  const candidateFindings = auditBeatGeometry(candidate, { beats: [] } as unknown as MotionDoc, {
    aspectRatio: input.aspectRatio,
    sceneTreeBacked: Boolean(candidate.sceneTree),
  });
  const newFindings = candidateFindings.filter(
    (finding) =>
      (finding.kind === 'textOverlap' || finding.kind === 'cameraClip' || finding.kind === 'midWordBreak') &&
      !baselineKeys.has(findingKey(finding)),
  );

  if (delta < -budget) {
    return {
      ok: false,
      reason:
        delta === -(baselineBeat.layers.length) && baselineBeat.layers.length > 0
          ? `ratchet: candidate would drop ${baselineBeat.layers.length} layers (layer-drops).`
          : `ratchet: candidate drops ${Math.abs(delta)} layers (budget ${budget}).`,
      delta,
      newFindings,
      rolledBack: true,
      notes,
    };
  }
  if (newFindings.length) {
    notes.push(`${newFindings.length} new geometry finding(s) vs baseline.`);
    return {
      ok: false,
      reason: `ratchet: candidate introduces ${newFindings.length} new ${newFindings[0].kind} finding(s) — ${newFindings[0].message}`,
      delta,
      newFindings,
      rolledBack: true,
      notes,
    };
  }
  notes.push(`ratchet ok (layer delta ${delta >= 0 ? '+' : ''}${delta}, no new findings).`);
  return { ok: true, delta, newFindings: [], rolledBack: false, notes };
}

export interface ReplaceBeatAtomicOptions {
  layerBudgetDelta?: number;
  /** Baseline snapshot — required for the ratchet gate. */
  baseline: { beat: BeatNode; findings: GeometryFinding[] };
  aspectRatio: string;
  /** Single-Undo hook (studio store) — called at most once per replace. */
  pushUndo?: (snapshot: MotionDoc) => void;
}

export interface ReplaceBeatAtomicResult {
  doc: MotionDoc;
  ok: boolean;
  reason?: string;
  delta: number;
  rolledBack: boolean;
  notes: string[];
  newFindings: GeometryFinding[];
}

/**
 * Single-Undo atomic beat replacement (proposal 4.4):
 *   1. schema gate — the whole document must parse with the candidate beat;
 *   2. ratchet gate — regression → the ORIGINAL beat is returned untouched;
 *   3. otherwise the snapshot is pushed to undo exactly once and the
 *      candidate replaces the beat.
 */
export function replaceBeatAtomic(
  doc: MotionDoc,
  beatId: string,
  candidate: BeatNode,
  options: ReplaceBeatAtomicOptions,
): ReplaceBeatAtomicResult {
  const index = doc.beats.findIndex((beat) => beat.id === beatId);
  if (index < 0) {
    return { doc, ok: false, reason: `replaceBeatAtomic: beat "${beatId}" not found.`, delta: 0, rolledBack: false, notes: [], newFindings: [] };
  }

  // 1. Schema gate: the whole doc must parse with the candidate beat.
  const schemaCandidate = { ...doc, beats: doc.beats.map((beat, i) => (i === index ? candidate : beat)) };
  const parsed = motionDocSchema.safeParse(schemaCandidate);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      doc,
      ok: false,
      reason: `replaceBeatAtomic: schema rejected candidate for beat ${beatId} (${first.path.join('.')} — ${first.message}).`,
      delta: 0,
      rolledBack: true,
      notes: [],
      newFindings: [],
    };
  }

  // 2. Ratchet gate — regression → rollback to the original beat.
  if (!options.baseline) {
    return {
      doc,
      ok: false,
      reason: 'replaceBeatAtomic: baseline snapshot is required for the ratchet gate.',
      delta: 0,
      rolledBack: false,
      notes: [],
      newFindings: [],
    };
  }
  const verdict = evaluateRatchet({
    baseline: options.baseline,
    candidate,
    layerBudgetDelta: options.layerBudgetDelta,
    aspectRatio: options.aspectRatio,
  });
  if (!verdict.ok) {
    return {
      doc,
      ok: false,
      reason: verdict.reason,
      delta: verdict.delta,
      rolledBack: verdict.rolledBack,
      notes: verdict.notes,
      newFindings: verdict.newFindings,
    };
  }

  // 3. Single-Undo replace — the snapshot is pushed exactly once.
  options.pushUndo?.(doc);
  const nextBeats = doc.beats.map((beat, i) => (i === index ? candidate : beat));
  return {
    doc: { ...doc, beats: nextBeats },
    ok: true,
    delta: verdict.delta,
    rolledBack: false,
    notes: verdict.notes,
    newFindings: [],
  };
}
