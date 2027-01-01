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

/**
 * v0.16.04 (W6): live-Stage sampler. `Rig2dStageLayerView` and the lighting
 * overlay record their paint spans here; the Stage viewport folds them into
 * `diagnostics.renderDiagnostics` (`compositor25d_telemetry`) so 2.5D-only
 * projects export telemetry too — the accumulator above only sees
 * render-to-file passes. Telemetry only (performance.now spans); never
 * feeds render math. Reset on project switch via `resetStage25dTelemetry`.
 */
interface Stage25dTelemetryState {
  peakParts: number;
  touched: boolean;
  samples: { at: number; ms: number }[];
}

const stage25dState: Stage25dTelemetryState = { peakParts: 0, touched: false, samples: [] };
const STAGE25D_SAMPLE_CAP = 240;

/**
 * v0.16.05 (P1 telemetry): recency window for Stage span stats. The
 * previous all-time cumulative mean froze forever once paints stopped
 * (lighting toggled off → `lighting2dPasses: 0` but `frame25dMs` stuck
 * at the last lighting cost). Stats now describe spans from the last
 * `STAGE25D_RECENT_WINDOW_MS`; with no recent span, frame cost reads 0.
 * `at` stamps ride the telemetry-only `nowMs` clock — never render math.
 */
export const STAGE25D_RECENT_WINDOW_MS = 4000;

function recentStageSamples(now: number): { at: number; ms: number }[] {
  const cutoff = now - STAGE25D_RECENT_WINDOW_MS;
  return stage25dState.samples.filter((s) => s.at >= cutoff);
}

function recordStageSpan(ms: number): void {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const at = nowMs();
  stage25dState.samples.push({ at, ms: safe });
  // Prune expired spans opportunistically so the ring stays recent-only.
  const cutoff = at - STAGE25D_RECENT_WINDOW_MS;
  while (stage25dState.samples.length > 0 && stage25dState.samples[0]!.at < cutoff) stage25dState.samples.shift();
  if (stage25dState.samples.length > STAGE25D_SAMPLE_CAP) stage25dState.samples.shift();
  stage25dState.touched = true;
}

/** Record one live-Stage rig paint (parts drawn + wall ms). */
export function recordStage25dRigPaint(partsDrawn: number, ms: number): void {
  if (Number.isFinite(partsDrawn)) {
    stage25dState.peakParts = Math.max(stage25dState.peakParts, Math.max(0, Math.round(partsDrawn)));
  }
  recordStageSpan(ms);
}

/** Record one live-Stage lighting2d overlay application (wall ms). */
export function recordStage25dLightingPass(ms: number): void {
  recordStageSpan(ms);
}

/**
 * Stage snapshot for a `compositor25d_telemetry` diagnostic entry, or
 * `undefined` when no Stage 2.5D paint was recorded yet (callers may still
 * emit beat-derived counts with frame25dMs 0). `lighting2dPasses` is filled
 * by the caller from the beat (passes applied per frame) and
 * `gpuTextureMemMB` from the pooled compositor stats.
 */
export function peekStage25dSnapshot(gpuTextureMemMB: number, lighting2dPasses: number): Compositor25dTelemetrySnapshot | undefined {
  if (!stage25dState.touched) return undefined;
  // v0.16.05: mean over RECENT spans only — a pass toggled off (or paint
  // stopped) decays `frame25dMs` to the surviving surfaces' cost, then 0,
  // instead of freezing at the historical mean. `rig2dParts` keeps its
  // documented peak semantics.
  const recent = recentStageSamples(nowMs());
  const mean = recent.length > 0 ? recent.reduce((acc, s) => acc + s.ms, 0) / recent.length : 0;
  return {
    rig2dParts: stage25dState.peakParts,
    gpuTextureMemMB,
    lighting2dPasses: Math.max(0, Math.round(lighting2dPasses)),
    frame25dMs: Math.round(mean * 100) / 100,
  };
}

export interface Stage25dFrameStats {
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  samples: number;
}

/** Percentile frame-span stats over RECENT Stage 2.5D paint spans (v0.16.05 window). */
export function peekStage25dFrameStats(): Stage25dFrameStats | undefined {
  const recent = recentStageSamples(nowMs());
  if (recent.length === 0) return undefined;
  const sorted = recent.map((s) => s.ms).sort((a, b) => a - b);
  const at = (p: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))] ?? 0;
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const round2 = (v: number): number => Math.round(v * 100) / 100;
  return { meanMs: round2(mean), p50Ms: round2(at(0.5)), p95Ms: round2(at(0.95)), maxMs: round2(sorted[sorted.length - 1] ?? 0), samples: sorted.length };
}

/** Clear Stage telemetry (project switch / unmount). */
export function resetStage25dTelemetry(): void {
  stage25dState.peakParts = 0;
  stage25dState.touched = false;
  stage25dState.samples = [];
}
