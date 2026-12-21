/**
 * v0.14.0 (Gate G4): external mutable playhead clock.
 *
 * During playback the transport advances `playhead.timeSec` inside the
 * StageViewport RAF loop — NEVER through a 60 Hz React `setState`. React only
 * sees the time at the throttled HUD rate (10–15 Hz) or on beat-index change;
 * the timeline playhead needle is painted straight to the DOM from the same
 * RAF loop (spec §1.3 "Kick Playback Out of React").
 */
export const playhead = {
  timeSec: 0,
  playing: false,
};

/** Timeline playhead needle (TimelineDock registers it; RAF paints it). */
let needleEl: HTMLElement | null = null;
let needlePct = Number.NaN;

export function registerPlayheadNeedle(el: HTMLElement | null): void {
  needleEl = el;
  needlePct = Number.NaN;
}

/** Direct-DOM needle paint from the playback RAF loop (no React commit). */
export function paintPlayheadNeedle(pct: number): void {
  if (!needleEl || Number.isNaN(needlePct) || Math.abs(pct - needlePct) >= 0.01) {
    needlePct = pct;
    if (needleEl) needleEl.style.left = `calc(${pct}% - 1px)`;
  }
}

/** Seek/stop/loop-wrap: move the clock without touching React. */
export function resetPlayhead(timeSec = 0): void {
  playhead.timeSec = timeSec;
  needlePct = Number.NaN;
}
