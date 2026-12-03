/**
 * Blueprint Pillar 9 / export polish: per-frame render timing for the MP4/WebM recording path.
 * Pure: the caller records render milliseconds per frame, and this summarises them against the frame budget
 * (1000 / fps). It only reports, so it changes no output.
 */
export interface FrameProfileSummary {
  frames: number;
  budgetMs: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  overBudgetFrames: number;
}

export function summarizeFrameTimes(samplesMs: readonly number[], fps: number): FrameProfileSummary {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const budgetMs = Math.round((1000 / safeFps) * 100) / 100;
  const finite = samplesMs.filter((v) => Number.isFinite(v) && v >= 0);
  if (!finite.length) return { frames: 0, budgetMs, meanMs: 0, p95Ms: 0, maxMs: 0, overBudgetFrames: 0 };
  const sorted = [...finite].sort((a, b) => a - b);
  const sum = finite.reduce((acc, v) => acc + v, 0);
  const rank = Math.max(0, Math.ceil(0.95 * sorted.length) - 1);
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    frames: finite.length,
    budgetMs,
    meanMs: round(sum / finite.length),
    p95Ms: round(sorted[rank]),
    maxMs: round(sorted[sorted.length - 1]),
    overBudgetFrames: finite.filter((v) => v > 1000 / safeFps).length,
  };
}
