/**
 * v0.14.9 (Fix 7) — dynamic 3D frame-budget math for `webgl3d_telemetry`.
 *
 * The budget is derived from the project's own frame rate instead of a
 * hardcoded 16 ms, so a 30 fps project no longer reports false "exceeded"
 * warnings on healthy 20–33 ms frames, and a real beat-cut stall is surfaced
 * as a hitch no matter what the budget is.
 *
 * Pure functions of authored data only — Stage preview and MP4 export share
 * the exact same wording, and the regression test drives this module directly.
 */

/** Frames-per-second fallback when a document omits / corrupts `format.fps`. */
export const DEFAULT_TELEMETRY_FPS = 30;
/** A frame this much over budget is a hitch (beat cut / cold rebuild). */
export const HITCH_BUDGET_MULTIPLIER = 2;

/** Frame budget in milliseconds for `fps` (33.33 ms @ 30 fps, 16.67 ms @ 60 fps). */
export function frameBudgetMs(fps: number | undefined): number {
  const rate = Number.isFinite(fps) && (fps as number) > 0 ? (fps as number) : DEFAULT_TELEMETRY_FPS;
  return 1000 / rate;
}

/**
 * Budget warnings for one telemetry sample:
 *  - `3D frame exceeded {budget}ms budget` when THIS frame blew the budget;
 *  - `3D beat-cut hitch exceeded budget` when the window's worst frame blew
 *    2× budget (the cold rebuild / beat-cut stall the mobile telemetry saw).
 * Returns `[]` for healthy frames so `warnings` stays honest.
 */
export function frameBudgetWarnings(
  fps: number | undefined,
  frameTimeMs: number,
  frameMaxMs?: number
): string[] {
  const budget = frameBudgetMs(fps);
  const warnings: string[] = [];
  if (Number.isFinite(frameTimeMs) && frameTimeMs > budget) {
    warnings.push(`3D frame exceeded ${budget.toFixed(2)}ms budget`);
  }
  const worst = frameMaxMs ?? frameTimeMs;
  if (Number.isFinite(worst) && worst > budget * HITCH_BUDGET_MULTIPLIER) {
    warnings.push('3D beat-cut hitch exceeded budget');
  }
  return warnings;
}
