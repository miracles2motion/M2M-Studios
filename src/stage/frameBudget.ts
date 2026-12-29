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
/**
 * v0.14.11 (Fix A): the frame-time window is SCOPED to the reporting beat.
 *
 * v0.14.9 kept a session-wide `maxMs`, so one 14.5 s beat-cut hitch latched
 * `frameMaxMs` (and therefore the `3D beat-cut hitch exceeded budget` warning)
 * for the rest of the session — every subsequent clean 2.2 ms frame still
 * reported the old stall. The window now rolls with the beat AND stays capped
 * at `windowSize` samples, so a hitch is reported for the beat it happened in
 * and then scrolls away on its own.
 */
export interface FrameSampleWindow {
  /** Beat the samples belong to; a change resets the window. */
  beatId: string | null;
  samples: number[];
}

/** Ring-buffer length of one reporting window (matches the Stage's history). */
export const FRAME_SAMPLE_WINDOW_SIZE = 120;

export function createFrameSampleWindow(): FrameSampleWindow {
  return { beatId: null, samples: [] };
}

/**
 * Append one frame sample. Switching beats resets the window so a hitch from
 * Beat N can never leak into Beat N+1's telemetry.
 */
export function pushFrameSample(
  win: FrameSampleWindow,
  beatId: string | null | undefined,
  frameMs: number,
  windowSize: number = FRAME_SAMPLE_WINDOW_SIZE,
  opts: { coldOpen?: boolean } = {}
): void {
  const key = beatId ?? null;
  if (win.beatId !== key) {
    win.beatId = key;
    win.samples = [];
  }
  // v0.15.01: cold-open Frame 0 is compile/PMREM warm-up, not playback —
  // it must never enter the rolling window (a 3090 ms cold open otherwise
  // poisons `frameMaxMs` for the next ~120 samples and fires false
  // beat-cut hitch warnings on healthy steady frames).
  if (opts.coldOpen) return;
  if (Number.isFinite(frameMs)) win.samples.push(frameMs);
  while (win.samples.length > windowSize) win.samples.shift();
}

/** Worst frame inside the CURRENT window (0 when the window is empty). */
export function windowFrameMaxMs(win: FrameSampleWindow): number {
  let max = 0;
  for (const sample of win.samples) if (Number.isFinite(sample) && sample > max) max = sample;
  return max;
}

export interface FrameBudgetWarningOptions {
  /**
   * v0.15.0 (§A.3): true for the initial cold-open Frame 0 (first mount,
   * `drawCalls <= 1` — only the background pass has drawn). Cold-open cost
   * is compile/PMREM warm-up, NOT a playback beat-cut stall, so it is
   * recorded as its own telemetry class instead of firing hitch warnings.
   */
  coldOpen?: boolean;
}

export function frameBudgetWarnings(
  fps: number | undefined,
  frameTimeMs: number,
  frameMaxMs?: number,
  opts: FrameBudgetWarningOptions = {}
): string[] {
  const budget = frameBudgetMs(fps);
  const warnings: string[] = [];
  if (opts.coldOpen) {
    warnings.push('cold-open frame0 classified separately (drawCalls<=1)');
    return warnings;
  }
  if (Number.isFinite(frameTimeMs) && frameTimeMs > budget) {
    warnings.push(`3D frame exceeded ${budget.toFixed(2)}ms budget`);
  }
  const worst = frameMaxMs ?? frameTimeMs;
  if (Number.isFinite(worst) && worst > budget * HITCH_BUDGET_MULTIPLIER) {
    warnings.push('3D beat-cut hitch exceeded budget');
  }
  return warnings;
}
