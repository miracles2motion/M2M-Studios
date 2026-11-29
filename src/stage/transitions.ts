import type React from 'react';
import type { TransitionPreset } from '../types/motionDoc';
import { clamp, easeInOutCubic } from './physics';

export interface TransitionFrameStyle {
  containerStyle: React.CSSProperties;
  floodProgress: number; // 0..1 when floodShapeMorph is active
}

/**
 * Computes deterministic transition choreography for an active beat:
 *  - `enterProgress` in [0..1] over the opening 0.38s of a beat (from previous beat's transitionOut)
 *  - `exitProgress` in [0..1] over the closing 0.38s of a beat (using this beat's transitionOut)
 */
export function computeBeatTransitionStyle(
  incomingPreset: TransitionPreset | null,
  outgoingPreset: TransitionPreset | null,
  localTimeSec: number,
  beatDurationSec: number
): TransitionFrameStyle {
  const win = Math.min(0.42, beatDurationSec * 0.24);
  const enterU = incomingPreset ? clamp(localTimeSec / Math.max(0.08, win), 0, 1) : 1;
  const exitU = outgoingPreset ? clamp((localTimeSec - (beatDurationSec - win)) / Math.max(0.08, win), 0, 1) : 0;

  let tx = 0;
  let ty = 0;
  let scale = 1;
  let rotY = 0;
  let rotX = 0;
  let opacity = 1;
  let blurPx = 0;
  let clipPath: string | undefined;
  let floodProgress = 0;

  // 1. Incoming transition settlement (enterU: 0 -> 1)
  if (incomingPreset && enterU < 1) {
    const e = easeInOutCubic(enterU);
    const inv = 1 - e;
    switch (incomingPreset) {
      case 'blurCrossfade':
      case 'focusRackDissolve':
        opacity *= e;
        blurPx += inv * (incomingPreset === 'focusRackDissolve' ? 14 : 7);
        scale *= 1 - inv * 0.04;
        break;
      case 'floodShapeMorph':
        floodProgress = Math.max(floodProgress, inv * 0.85);
        scale *= 0.96 + 0.04 * e;
        break;
      case 'magicMoveMorph':
        opacity *= 0.35 + 0.65 * e;
        scale *= 0.97 + 0.03 * e;
        break;
      case 'zPortalFlyThrough':
        opacity *= e;
        scale *= 0.55 + 0.45 * e;
        blurPx += inv * 6;
        break;
      case 'whipPanDirectional':
        tx += inv * 55;
        blurPx += inv * 10;
        break;
      case 'edgeOnOrbitSwap':
        rotY += inv * -75;
        opacity *= e;
        break;
      case 'hingedDepthSwing':
        rotX += inv * 55;
        opacity *= e;
        break;
      case 'verticalEditorialPush':
        ty += inv * 45;
        opacity *= 0.3 + 0.7 * e;
        break;
      case 'softScaleThrough':
        scale *= 1.12 - 0.12 * e;
        opacity *= e;
        break;
      case 'splitColumnShutter':
        clipPath = `inset(0 ${Math.round(inv * 50)}% 0 ${Math.round(inv * 50)}%)`;
        break;
      case 'baselineMaskWipe':
        clipPath = `inset(${Math.round(inv * 100)}% 0 0 0)`;
        break;
      case 'worldCameraContinuous':
        tx += inv * 32;
        ty += inv * -14;
        scale *= 0.92 + 0.08 * e;
        break;
    }
  }

  // 2. Outgoing transition departure (exitU: 0 -> 1)
  if (outgoingPreset && exitU > 0) {
    const e = easeInOutCubic(exitU);
    switch (outgoingPreset) {
      case 'blurCrossfade':
      case 'focusRackDissolve':
        opacity *= 1 - e;
        blurPx += e * (outgoingPreset === 'focusRackDissolve' ? 14 : 7);
        scale *= 1 + e * 0.04;
        break;
      case 'floodShapeMorph':
        floodProgress = Math.max(floodProgress, e);
        scale *= 1 - e * 0.03;
        break;
      case 'magicMoveMorph':
        opacity *= 1 - e * 0.65;
        scale *= 1 + e * 0.03;
        break;
      case 'zPortalFlyThrough':
        opacity *= 1 - e;
        scale *= 1 + e * 0.85;
        blurPx += e * 8;
        break;
      case 'whipPanDirectional':
        tx -= e * 55;
        blurPx += e * 10;
        break;
      case 'edgeOnOrbitSwap':
        rotY += e * 75;
        opacity *= 1 - e;
        break;
      case 'hingedDepthSwing':
        rotX -= e * 55;
        opacity *= 1 - e;
        break;
      case 'verticalEditorialPush':
        ty -= e * 45;
        opacity *= 1 - e * 0.7;
        break;
      case 'softScaleThrough':
        scale *= 1 - e * 0.12;
        opacity *= 1 - e;
        break;
      case 'splitColumnShutter':
        clipPath = `inset(0 ${Math.round(e * 50)}% 0 ${Math.round(e * 50)}%)`;
        break;
      case 'baselineMaskWipe':
        clipPath = `inset(0 0 ${Math.round(e * 100)}% 0)`;
        break;
      case 'worldCameraContinuous':
        tx -= e * 32;
        ty += e * 14;
        scale *= 1 - e * 0.08;
        break;
    }
  }

  return {
    containerStyle: {
      opacity: Number(opacity.toFixed(3)),
      transform: `translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0) scale(${scale.toFixed(3)}) rotateX(${rotX.toFixed(
        1
      )}deg) rotateY(${rotY.toFixed(1)}deg)`,
      filter: blurPx > 0.2 ? `blur(${blurPx.toFixed(1)}px)` : undefined,
      clipPath,
    },
    floodProgress,
  };
}
