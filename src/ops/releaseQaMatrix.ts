/**
 * Release QA matrix (Phase D / R7.9).
 *
 * A release is only as good as the combinations it was actually checked in.
 * This module defines the matrix — browsers, devices, GPU paths, players — and
 * tracks which cells have been verified, so "we tested it" becomes a table
 * rather than a claim.
 *
 * It does not run the tests. It records what was run and what was not, which is
 * the part that gets forgotten.
 */

export type QaBrowser = 'chromium' | 'firefox' | 'webkit';
export type QaDevice = 'desktop' | 'tablet' | 'mobile';
export type QaRenderPath = 'gpu' | 'software' | 'webcodecs' | 'no-webcodecs';
export type QaPlayer = 'native-mp4' | 'native-webm' | 'lottie' | 'gif';

export interface QaCell {
  browser: QaBrowser;
  device: QaDevice;
  renderPath: QaRenderPath;
  player: QaPlayer;
}

export type QaStatus = 'pass' | 'fail' | 'not-run';

export interface QaResult {
  cell: QaCell;
  status: QaStatus;
  /** Free-text note, already short. */
  note?: string;
}

/** The matrix a release must cover. Deliberately small enough to actually run. */
export const RELEASE_QA_MATRIX: readonly QaCell[] = [
  { browser: 'chromium', device: 'desktop', renderPath: 'gpu', player: 'native-mp4' },
  { browser: 'chromium', device: 'desktop', renderPath: 'webcodecs', player: 'native-webm' },
  { browser: 'chromium', device: 'mobile', renderPath: 'gpu', player: 'native-mp4' },
  { browser: 'chromium', device: 'tablet', renderPath: 'gpu', player: 'lottie' },
  { browser: 'firefox', device: 'desktop', renderPath: 'software', player: 'native-webm' },
  { browser: 'firefox', device: 'desktop', renderPath: 'no-webcodecs', player: 'gif' },
  { browser: 'webkit', device: 'desktop', renderPath: 'gpu', player: 'native-mp4' },
  { browser: 'webkit', device: 'mobile', renderPath: 'software', player: 'native-mp4' },
];

export interface QaReport {
  total: number;
  passed: number;
  failed: number;
  notRun: number;
  /** True only when every cell in the matrix passed. */
  releaseReady: boolean;
  /** Cells that failed or were never run, so the gap is named. */
  gaps: QaCell[];
}

const cellKey = (cell: QaCell) => `${cell.browser}/${cell.device}/${cell.renderPath}/${cell.player}`;

/**
 * Roll results into a release verdict.
 *
 * A cell that was never run is a gap, not a pass. That is the whole point: the
 * matrix exists to make the untested combinations visible.
 */
export function buildQaReport(
  results: readonly QaResult[],
  matrix: readonly QaCell[] = RELEASE_QA_MATRIX
): QaReport {
  const byKey = new Map<string, QaResult>();
  for (const result of results) byKey.set(cellKey(result.cell), result);

  let passed = 0;
  let failed = 0;
  let notRun = 0;
  const gaps: QaCell[] = [];

  for (const cell of matrix) {
    const result = byKey.get(cellKey(cell));
    if (!result || result.status === 'not-run') {
      notRun += 1;
      gaps.push(cell);
    } else if (result.status === 'pass') {
      passed += 1;
    } else {
      failed += 1;
      gaps.push(cell);
    }
  }

  return {
    total: matrix.length,
    passed,
    failed,
    notRun,
    releaseReady: failed === 0 && notRun === 0,
    gaps,
  };
}

/** A one-line human summary, for a release note. */
export function describeQaReport(report: QaReport): string {
  if (report.releaseReady) return `QA complete: ${report.passed}/${report.total} cells pass.`;
  const parts: string[] = [];
  if (report.failed > 0) parts.push(`${report.failed} failing`);
  if (report.notRun > 0) parts.push(`${report.notRun} not run`);
  return `QA incomplete: ${report.passed}/${report.total} cells pass (${parts.join(', ')}).`;
}
