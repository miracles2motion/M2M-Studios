/**
 * An untouched editor opens on the beat's representative 55% pose. Once the
 * user scrubs or plays, a paused canvas must stay on the actual timeline frame.
 */
export function resolveEditorBeatTime(durationSec: number, beatStartSec: number, filmTimeSec: number, explicit: boolean): number {
  const duration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  if (!explicit) return duration * 0.55;
  return Math.min(duration, Math.max(0, filmTimeSec - beatStartSec));
}
