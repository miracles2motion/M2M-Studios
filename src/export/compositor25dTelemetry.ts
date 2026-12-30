/**
 * v0.16.03 (Living 2.5D Gate 13): export-side telemetry accumulator for the
 * pooled 2.5D compositor. The shared frame painter
 * (`renderMotionDocSubframeToCtx`) reports rig paints + lighting-pass
 * applications into an accumulator threaded through
 * `renderMotionDocFrameWithShutter`; at export end the snapshot lands on
 * the `mp4_export` render-diagnostic entry as `compositor25d`.
 *
 * Telemetry only: timings use `performance.now()` and never feed render
 * math, so scrub-exactness (pure `(doc, beatId, timeSec)` evaluators) is
 * untouched. An accumulator that saw no 2.5D work snapshots to `undefined`
 * so legacy (non-2.5D) diagnostics stay byte-identical.
 */

export interface Compositor25dTelemetrySnapshot {
  /** Peak rig2d parts drawn within any single frame. */
  rig2dParts: number;
  /** Pooled GPU texture memory (MB) at export end; 0 on the CPU path. */
  gpuTextureMemMB: number;
  /** Peak enabled lighting2d passes applied in any single frame. */
  lighting2dPasses: number;
  /** Mean ms per frame spent in rig paints + lighting passes. */
  frame25dMs: number;
}

/** Monotonic clock for telemetry spans (never for render decisions). */
export function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class Compositor25dTelemetryAccumulator {
  private frameParts = 0;
  private peakParts = 0;
  private peakPasses = 0;
  private totalMs = 0;
  private frames = 0;
  private touched = false;

  /** Fold the finished frame's part count into the peak; call once per output frame. */
  beginFrame(): void {
    this.peakParts = Math.max(this.peakParts, this.frameParts);
    this.frameParts = 0;
    this.frames++;
  }

  /** Record one `paintRig2dToCanvas` call: parts drawn + wall ms spent. */
  addRigPaint(partsDrawn: number, ms: number): void {
    this.frameParts += Math.max(0, partsDrawn);
    this.totalMs += Math.max(0, ms);
    this.touched = true;
  }

  /** Record one `applyLighting2dToContext` application: wall ms spent. */
  addLightingPass(ms: number): void {
    this.totalMs += Math.max(0, ms);
    this.touched = true;
  }

  /** Note how many enabled lighting passes a frame applied (peak wins). */
  noteLightingPasses(count: number): void {
    if (count > 0) {
      this.peakPasses = Math.max(this.peakPasses, count);
      this.touched = true;
    }
  }

  /**
   * Final snapshot for the diagnostic entry, or `undefined` when the export
   * did no 2.5D work. `gpuTextureMemMB` is supplied by the caller from the
   * pooled compositor stats (`peekCompositor25dPool`, never acquires).
   */
  snapshot(gpuTextureMemMB: number): Compositor25dTelemetrySnapshot | undefined {
    if (!this.touched) return undefined;
    return {
      rig2dParts: Math.max(this.peakParts, this.frameParts),
      gpuTextureMemMB,
      lighting2dPasses: this.peakPasses,
      frame25dMs: Math.round((this.totalMs / Math.max(1, this.frames)) * 100) / 100,
    };
  }
}
