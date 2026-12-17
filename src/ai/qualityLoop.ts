/**
 * Phase 1 (v0.10.52) — pre-commit quality loop.
 *
 * External LLMs beat in-app providers because they see renders and iterate.
 * This module gives the in-app rail the same deterministic half of that loop
 * BEFORE anything commits: heal → lint (QA 0-100) → design score → layout
 * overlap audit. If the audit fails thresholds, `buildRepairInstruction`
 * turns every finding into concrete fix lines the builder model can act on
 * in ONE revision round. The vision contact-sheet review (beatReview) and
 * blind judge (designJudge) remain as the post-commit creative half.
 *
 * Pure and seek-stable: same doc in → same audit out. Never throws.
 */
import type { CreativeBrief, MotionDoc } from '../types/motionDoc';
import { scoreDesign, type DesignScore } from './designDealers';
import { healAndLintAIDoc, type QAReport } from '../ops/lintMotionDoc';
import { analyzeLayoutOverlaps, type LayoutOverlap } from '../ops/layoutGuard';

export interface QualityThresholds {
  /** Minimum lintMotionDoc score (0-100) to accept without a repair round. */
  minQaScore: number;
  /** Minimum scoreDesign score (0-100) to accept without a repair round. */
  minDesignScore: number;
  /** Any unresolved layout overlap fails the audit. */
  requireZeroOverlaps: boolean;
}

export const DEFAULT_QUALITY_THRESHOLDS: QualityThresholds = {
  minQaScore: 80,
  minDesignScore: 40,
  requireZeroOverlaps: true,
};

export interface QualityAudit {
  doc: MotionDoc;
  qa: QAReport;
  design: DesignScore;
  overlaps: LayoutOverlap[];
  /** Concrete, model-actionable fix lines (empty when the doc passes). */
  issues: string[];
  rejectedOps: string[];
  pass: boolean;
}

function overlapIssue(o: LayoutOverlap): string {
  return `${o.message} (beat ${o.beatId}) Move the artwork aside, shrink it, or layer it intentionally behind the text.`;
}

export function auditDocQuality(
  candidate: MotionDoc,
  opts?: { base?: MotionDoc; brief?: CreativeBrief; thresholds?: QualityThresholds },
): QualityAudit {
  const t = { ...DEFAULT_QUALITY_THRESHOLDS, ...(opts?.thresholds ?? {}) };
  let healed: ReturnType<typeof healAndLintAIDoc>;
  try {
    healed = healAndLintAIDoc(candidate, opts?.base);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    healed = { doc: candidate, qa: { score: 0, totalDurationSec: 0, checks: [{ id: 'audit-exception', severity: 'error', category: 'spatial', message: `QA audit exception: ${message}` }] }, autoHealed: [], rejectedOps: [message] };
  }
  const { doc, qa, rejectedOps } = healed;
  let design: DesignScore = { score: 0, breakdown: {}, notes: [] };
  let overlaps: LayoutOverlap[] = [];
  try {
    design = scoreDesign(doc, opts?.brief);
  } catch (error) {
    design = { score: 0, breakdown: {}, notes: [`Design audit exception: ${error instanceof Error ? error.message : String(error)}`] };
  }
  try {
    overlaps = analyzeLayoutOverlaps(doc);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    overlaps = [{ beatId: candidate.beats[0]?.id ?? 'film', textLayerId: 'audit', otherLayerId: 'audit', kind: 'artwork-covers-text', overlapXPct: 0, overlapYPct: 0, message: `Overlap audit exception: ${message}` }];
  }

  const issues: string[] = [];
  for (const op of rejectedOps) issues.push(`Locked content was altered and restored: ${op}`);
  for (const check of qa.checks) {
    if (check.severity === 'error') issues.push(check.message);
  }
  if (qa.score < t.minQaScore) {
    for (const check of qa.checks) {
      if (check.severity === 'warn') issues.push(check.message);
    }
  }
  for (const overlap of overlaps) issues.push(overlapIssue(overlap));
  if (design.score < t.minDesignScore) {
    for (const note of design.notes) issues.push(`Design: ${note}`);
  }

  const pass =
    rejectedOps.length === 0 &&
    qa.score >= t.minQaScore &&
    !qa.checks.some((c) => c.severity === 'error') &&
    design.score >= t.minDesignScore &&
    (!t.requireZeroOverlaps || overlaps.length === 0);

  return { doc, qa, design, overlaps, issues, rejectedOps, pass };
}

/** Scope QA to the committed beat, never to unrelated earlier work. */
export function auditBeatQuality(doc: MotionDoc, beatId: string, brief?: CreativeBrief): QualityAudit | undefined {
  const beat = doc.beats.find((item) => item.id === beatId);
  if (!beat) return undefined;
  return auditDocQuality({ ...doc, beats: [beat] }, { brief });
}

/** One concrete revision instruction from a failed audit. */
export function buildRepairInstruction(audit: QualityAudit, opts: { beatId: string; request: string }): string {
  const lines = audit.issues.length
    ? audit.issues.slice(0, 14)
    : ['The build scored below the studio quality bar on aggregate checks.'];
  return [
    `Quality audit FAILED before commit (QA ${audit.qa.score}/100, design ${audit.design.score}/100). Owner request: ${opts.request}`,
    `Fix these concrete issues on beat ${opts.beatId} only, keeping existing layer IDs:`,
    ...lines.map((line) => `- ${line}`),
    'Return only one native JSON beat object for that target (preferred); legacy surgical EditBatch is accepted only for patch-mode fallback. Do not add beats, do not touch other beats, do not restyle anything not listed above.',
  ].join('\n');
}

/** Short human status for the rail log, e.g. "QA 96/100 · design 71/100 · pass". */
export function formatAuditSummary(audit: QualityAudit): string {
  const verdict = audit.pass ? 'pass' : `${audit.issues.length} issue(s) to repair`;
  const findings = audit.issues.length ? ` · ${audit.issues.join('; ')}` : '';
  return `QA ${audit.qa.score}/100 · design ${audit.design.score}/100 · overlaps ${audit.overlaps.length} · ${verdict}${findings}`;
}
