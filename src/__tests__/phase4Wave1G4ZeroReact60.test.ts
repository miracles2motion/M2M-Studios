import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * v0.14.0 — Wave 1 Gate G4 (structural half): "Locked 60fps Mobile Playback".
 *
 * Asserts the mechanisms behind "0 React 60 Hz re-renders during playback"
 * (spec §1.3 "Kick Playback Out of React"):
 *  1. the transport RAF advances an EXTERNAL mutable playhead clock and
 *     throttles store sync to ~12 Hz (beat changes stay immediate);
 *  2. the timeline needle is painted straight to the DOM from that RAF loop;
 *  3. the stage renders from the clock in its own RAF loop (runSync) while an
 *     externalClock prop is present — no per-frame React setState;
 *  4. StageViewport's playback RAF never calls the full-sync stepPlayback.
 *
 * The fps half (≥ 55 fps @ 520×1000) and export-resolution parity need a real
 * browser benchmark and are recorded in the phase report.
 */
const storeSrc = readFileSync('src/store/studioStore.ts', 'utf8');
const viewportSrc = readFileSync('src/stage/StageViewport.tsx', 'utf8');
const stageSrc = readFileSync('src/stage/three/ThreeVolumetricStage.tsx', 'utf8');
const timelineSrc = readFileSync('src/timeline/TimelineDock.tsx', 'utf8');
const clockSrc = readFileSync('src/stage/playheadClock.ts', 'utf8');
const frameSrc = readFileSync('src/stage/playbackFrame.ts', 'utf8');

describe('Wave 1 · Gate G4 · zero 60Hz React re-renders during playback (structural)', () => {
  it('transport RAF advances the external clock with ~12 Hz store sync', () => {
    expect(storeSrc).toContain('advancePlayhead: (deltaSec) => {');
    expect(storeSrc).toContain('const HUD_SYNC_INTERVAL_MS = 83;');
    expect(storeSrc).toMatch(/beatChanged \|\| now - lastHudSyncMs >= HUD_SYNC_INTERVAL_MS/);
    // clock coherence: scrub/stop/legacy paths keep the module clock in step
    expect(storeSrc).toContain('resetPlayhead(clamped); // G4: the external clock follows every scrub');
    expect(storeSrc).toContain('playhead.timeSec = next; // keep the external clock coherent with legacy callers');
  });

  it('StageViewport playback RAF calls advancePlayhead — never stepPlayback', () => {
    expect(viewportSrc).toContain('advancePlayhead(dt);');
    expect(viewportSrc).not.toContain('stepPlayback(dt);');
    expect(viewportSrc).toContain('paintPlayheadNeedle(');
  });

  it('timeline needle is registered and painted via direct DOM style writes', () => {
    expect(clockSrc).toContain('export function paintPlayheadNeedle(pct: number): void');
    expect(clockSrc).toContain('needleEl.style.left =');
    expect(timelineSrc).toContain('ref={registerPlayheadNeedle}');
    // the throttled HUD commit samples the same clock the RAF paint uses
    expect(timelineSrc).toContain('const playheadTimeSec = isPlaying ? playhead.timeSec : currentTimeSec;');
  });

  it('stage renders from the external clock in its own RAF loop (runSync)', () => {
    expect(stageSrc).toContain('const runSync = useCallback((frame: SyncFrame) => {');
    expect(stageSrc).toContain('externalClock?: { timeSec: number };');
    expect(stageSrc).toContain('if (!isPlaying || !externalClock || isJsdomStage) return;');
    expect(stageSrc).toContain('raf = requestAnimationFrame(loop);');
    expect(stageSrc).toContain('deriveMotionFrame(doc, t)');
    // React-prop path remains for paused/scrub/jsdom/showcase (no external clock)
    expect(stageSrc).toContain('if (isPlaying && externalClock && !isJsdomStage) return;');
    // frame derivation is shared, byte-aligned math from StageViewport's render path
    expect(frameSrc).toContain('export function deriveMotionFrame(doc: MotionDoc, evalTimeSec: number)');
    expect(frameSrc).toContain('resolveDualBeatComposition(doc, evalTimeSec)');
    expect(frameSrc).toContain('monotoneSpline(beatMidTimes, pitches, evalTimeSec)');
  });

  it('stage palette follows the frame beat (no stale colors across cuts)', () => {
    expect(stageSrc).toContain('const palette = resolveAccessibleStagePalette(doc, beat);');
  });
});
