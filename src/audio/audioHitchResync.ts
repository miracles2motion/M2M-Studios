/**
 * v0.15.0 Phase 0 (§B.4.2) — frame-hitch audio resync planner (pure).
 *
 * Mobile main-thread hitches (cold open, OS interruption, GC pauses) used
 * to let the WebAudio playhead drift away from the transport clock until
 * the coarse 220 ms drift threshold forced a hard restart. When a single
 * frame gap exceeds 50 ms, the player now re-anchors the already-decoded
 * master mix to the live transport clock at the next effect run — the
 * BufferSource restarts at the correct offset INSIDE the same mixed clip,
 * so voice lines never double-trigger and beat SFX (baked into the mix)
 * never re-fire.
 */

export const HITCH_FRAME_GAP_MS = 50;
/** Drift above which a >50 ms hitch forces an immediate re-anchor. */
export const HITCH_DRIFT_THRESHOLD_SEC = 0.05;

export interface HitchResyncPlan {
  resync: boolean;
  driftSec: number;
}

export function planHitchResync(input: {
  /** Wall-clock gap since the previous playback effect run, in ms. */
  frameGapMs: number;
  /** Transport-clock position the UI is showing, in seconds. */
  transportTimeSec: number;
  /** Position implied by the audio context clock, in seconds. */
  expectedDocTimeSec: number;
  isPlaying: boolean;
}): HitchResyncPlan {
  const driftSec = Math.abs(input.expectedDocTimeSec - input.transportTimeSec);
  const resync =
    input.isPlaying === true &&
    Number.isFinite(input.frameGapMs) &&
    input.frameGapMs > HITCH_FRAME_GAP_MS &&
    driftSec > HITCH_DRIFT_THRESHOLD_SEC;
  return { resync, driftSec };
}
