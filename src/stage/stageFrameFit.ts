export interface StageFrameSize { w: number; h: number }

/** Fit the editor frame without rounding its two axes independently (which distorts narrow mobile canvases). */
export function fitStageFrame(availableWidth: number, availableHeight: number, ratio: number, compact = false): StageFrameSize {
  const paddingX = compact ? 8 : 44;
  const paddingY = compact ? 6 : 26;
  const width = Math.max(1, availableWidth - paddingX);
  const height = Math.max(1, availableHeight - paddingY);
  const target = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  const w = Math.min(width, height * target);
  return { w, h: w / target };
}
