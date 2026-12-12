import { describe, expect, it } from 'vitest';
import { RELEASE_QA_MATRIX, buildQaReport, describeQaReport, type QaResult } from '../ops/releaseQaMatrix';

const allPassing = (): QaResult[] => RELEASE_QA_MATRIX.map((cell) => ({ cell, status: 'pass' as const }));

describe('releaseQaMatrix — verdict', () => {
  it('is release-ready only when every cell passed', () => {
    const report = buildQaReport(allPassing());
    expect(report.releaseReady).toBe(true);
    expect(report.passed).toBe(RELEASE_QA_MATRIX.length);
    expect(report.gaps).toEqual([]);
  });

  it('treats a never-run cell as a gap, not a pass', () => {
    const results = allPassing().slice(0, -1);
    const report = buildQaReport(results);
    expect(report.releaseReady).toBe(false);
    expect(report.notRun).toBe(1);
    expect(report.gaps).toHaveLength(1);
  });

  it('treats an explicit not-run as a gap', () => {
    const results = allPassing();
    results[0] = { ...results[0], status: 'not-run' };
    expect(buildQaReport(results).notRun).toBe(1);
  });

  it('names a failing cell', () => {
    const results = allPassing();
    results[2] = { ...results[2], status: 'fail', note: 'WebGL context lost' };
    const report = buildQaReport(results);
    expect(report.failed).toBe(1);
    expect(report.gaps[0]).toEqual(RELEASE_QA_MATRIX[2]);
  });

  it('ignores results for cells outside the matrix', () => {
    const results = [
      ...allPassing(),
      { cell: { browser: 'chromium' as const, device: 'desktop' as const, renderPath: 'gpu' as const, player: 'gif' as const }, status: 'fail' as const },
    ];
    expect(buildQaReport(results).releaseReady).toBe(true);
  });
});

describe('releaseQaMatrix — reporting', () => {
  it('summarises a complete run', () => {
    expect(describeQaReport(buildQaReport(allPassing()))).toContain('QA complete');
  });

  it('names what is missing in an incomplete run', () => {
    const summary = describeQaReport(buildQaReport([]));
    expect(summary).toContain('not run');
    expect(summary).toContain('QA incomplete');
  });

  it('covers every browser in the matrix', () => {
    const browsers = new Set(RELEASE_QA_MATRIX.map((cell) => cell.browser));
    expect(browsers).toEqual(new Set(['chromium', 'firefox', 'webkit']));
  });
});
