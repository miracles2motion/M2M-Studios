import type { MeshRig2d, RigFaceConfig, VisemeShape, WordTimingEntry } from '../types/motionDoc';
import { buildMouthTrack, getBlinkStateAt, getMouthShapeAt } from '../audio/lipSyncVisemes';

/**
 * v0.16.1 (Living 2.5D Phase 2): faceRig auto-binding for rig2d layers.
 * Reuses the deterministic lipSyncVisemes tracks (word-timed mouth shapes +
 * seeded blinks) and routes them onto rig2d params through `paramMap`
 * (defaults: mouthOpen / mouthForm / eyeBlinkL / eyeBlinkR). Pure function
 * of (layer, timeSec, audioLevel) — Stage, Export and CLI agree bit-for-bit.
 */

const OPENNESS: Record<VisemeShape, number> = {
  closed: 0,
  rest: 0.06,
  wide: 0.4,
  round: 0.7,
  open: 1,
};
const FORM: Record<VisemeShape, number> = {
  closed: 0,
  rest: 0,
  wide: 1,
  round: -0.6,
  open: 0.15,
};

const trackCache = new WeakMap<readonly WordTimingEntry[], ReturnType<typeof buildMouthTrack>>();
function mouthTrackFor(words: readonly WordTimingEntry[]) {
  let track = trackCache.get(words);
  if (!track) {
    track = buildMouthTrack(words);
    trackCache.set(words, track);
  }
  return track;
}

/**
 * Mutates `params` in place with face-driven values (only for params that
 * exist in the rig's param defs). Blink is a hard cel value (1 while the
 * seeded blink window is active, else 0) so eyeBlinkL >= 0.82 visibility
 * ranges snap cleanly with zero ghosting.
 */
export function applyFaceRig2d(
  params: Map<string, number>,
  rig: MeshRig2d,
  layerFace: RigFaceConfig | undefined,
  timeSec: number,
  audioLevel: number,
  hasParam: (id: string) => boolean,
): void {
  const bridge = rig.faceRig;
  const paramMap = bridge?.paramMap;
  const blinkL = paramMap?.blinkL ?? 'eyeBlinkL';
  const blinkR = paramMap?.blinkR ?? 'eyeBlinkR';
  const mouthOpen = paramMap?.mouthOpen ?? 'mouthOpen';
  const mouthForm = paramMap?.mouthForm ?? 'mouthForm';

  const blinkSeed = bridge?.blinkSeed ?? layerFace?.blinkSeed ?? 0;
  const blinkInterval = bridge?.blinkIntervalSec ?? layerFace?.blinkIntervalSec ?? 2.6;
  const blinking = getBlinkStateAt(timeSec, blinkSeed, blinkInterval) ? 1 : 0;
  if (hasParam(blinkL)) params.set(blinkL, blinking);
  if (hasParam(blinkR)) params.set(blinkR, blinking);

  const wordTimings = layerFace?.wordTimings;
  if (layerFace?.visemeMode === 'wordTimed' && wordTimings && wordTimings.length > 0) {
    const shape = getMouthShapeAt(mouthTrackFor(wordTimings), timeSec);
    if (hasParam(mouthOpen)) params.set(mouthOpen, OPENNESS[shape]);
    if (hasParam(mouthForm)) params.set(mouthForm, FORM[shape]);
    return;
  }
  if ((layerFace?.audioLipSync ?? true) && hasParam(mouthOpen)) {
    const level = Number.isFinite(audioLevel) ? Math.min(1, Math.max(0, audioLevel)) : 0;
    if (level > 0) params.set(mouthOpen, level);
  }
}
