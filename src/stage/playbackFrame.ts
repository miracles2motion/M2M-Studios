import type { BeatNode, MotionDoc } from '../types/motionDoc';
import { monotoneSpline, posterizeTime } from './physics';
import { resolveEditorBeatTime } from './stageTime';
import { resolveDualBeatComposition } from './transitions';

/**
 * v0.14.0 (Gate G4): per-frame playback derivation, extracted verbatim from
 * StageViewport's render-time math so the stage's imperative RAF loop can
 * compute the SAME frame without a React re-render.
 *
 * Keep this byte-for-byte aligned with StageViewport's motion-active path
 * (`isMotionActive = true`): beat spline tables, dual-beat composition,
 * local time/progress, and the monotone camera splines.
 */
export interface PlaybackFrame {
  beatIndex: number;
  beat: BeatNode;
  dualComp: ReturnType<typeof resolveDualBeatComposition> | null;
  localSec: number;
  localProgress: number;
  camPitch: number;
  camYaw: number;
  camRoll: number;
  camZoom: number;
}

/** Always motion-active (playback/RAF) — mirrors StageViewport with isPlaying=true. */
export function deriveMotionFrame(doc: MotionDoc, evalTimeSec: number): PlaybackFrame {
  const beatMidTimes: number[] = [];
  const pitches: number[] = [];
  const yaws: number[] = [];
  const rolls: number[] = [];
  const zooms: number[] = [];

  let accT = 0;
  let currentBeat: BeatNode = doc.beats[0];
  let beatIndex = 0;

  for (let i = 0; i < doc.beats.length; i++) {
    const b = doc.beats[i];
    beatMidTimes.push(accT + b.durationSec * 0.5);
    pitches.push(b.camera.pitchX);
    yaws.push(b.camera.yawY);
    rolls.push(b.camera.rollZ);
    zooms.push(b.camera.zoom);

    const isLast = i === doc.beats.length - 1;
    if ((evalTimeSec >= accT && evalTimeSec < accT + b.durationSec) || (isLast && evalTimeSec >= accT)) {
      currentBeat = b;
      beatIndex = i;
    }
    accT += b.durationSec;
  }

  const dualComp = resolveDualBeatComposition(doc, evalTimeSec);
  if (dualComp) {
    currentBeat = dualComp.activeBeat;
    beatIndex = dualComp.activeBeatIndex;
  }

  const beatStartSec = doc.beats.slice(0, beatIndex).reduce((sum, beat) => sum + beat.durationSec, 0);
  const localSec = dualComp
    ? dualComp.localSec
    : resolveEditorBeatTime(currentBeat.durationSec, beatStartSec, evalTimeSec, Math.abs(evalTimeSec - beatStartSec) > 0.001);
  const localProgress = dualComp ? dualComp.localProgress : Math.min(1, Math.max(0, localSec / Math.max(0.1, currentBeat.durationSec)));

  const camPitch = monotoneSpline(beatMidTimes, pitches, evalTimeSec);
  const camYaw = monotoneSpline(beatMidTimes, yaws, evalTimeSec);
  const camRoll = monotoneSpline(beatMidTimes, rolls, evalTimeSec);
  const camZoom = monotoneSpline(beatMidTimes, zooms, evalTimeSec);

  return { beatIndex, beat: currentBeat, dualComp, localSec, localProgress, camPitch, camYaw, camRoll, camZoom };
}

/** posterize helper shared by the RAF loop and callers. */
export function posterizedPlayhead(timeSec: number, posterizeFps: MotionDoc['format']['posterizeFps']): number {
  return posterizeTime(timeSec, posterizeFps);
}
