import type React from 'react';
import type { BeatNode, MotionDoc, StageLayer, TransitionPreset } from '../types/motionDoc';
import { vectorPath } from '../vector/vectorScene';
import { morphPathData } from './motionEvaluator';
import { clamp, cubicBezierEase, evaluateLayerEasingCurve, lerp } from './physics';
import { withResolvedBeatLayers } from './stageEntities';
import type { EasingBezier, LayerEasing } from '../types/motionDoc';

export interface ClipInsetPct {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface TransitionFrameParams {
  txPct: number;
  tyPct: number;
  scale: number;
  rotXDeg: number;
  rotYDeg: number;
  opacity: number;
  blurPx: number;
  clipInset: ClipInsetPct | null;
  floodProgress: number; // 0..1 when floodShapeMorph is active
}

export interface TransitionFrameStyle {
  containerStyle: React.CSSProperties;
  floodProgress: number; // 0..1 when floodShapeMorph is active
}

export interface MorphedLayerPair {
  morphKey: string;
  outgoingLayer: StageLayer;
  incomingLayer: StageLayer;
}

export interface DualBeatComposition {
  activeBeat: BeatNode;
  activeBeatIndex: number;
  beatStartSec: number;
  localSec: number;
  localProgress: number;
  outgoingBeat: BeatNode | null;
  outgoingBeatIndex: number;
  outgoingLocalSec: number;
  transitionProgress: number; // 0 at cut -> 1 once transition finishes (1 when idle)
  incomingParams: TransitionFrameParams;
  outgoingParams: TransitionFrameParams | null;
  floodProgress: number;
  morphPairs: MorphedLayerPair[];
  suppressedOutgoingIds: Set<string>;
  suppressedIncomingIds: Set<string>;
}

const HEX6 = /^#[0-9a-fA-F]{6}$/;

function identityParams(): TransitionFrameParams {
  return {
    txPct: 0,
    tyPct: 0,
    scale: 1,
    rotXDeg: 0,
    rotYDeg: 0,
    opacity: 1,
    blurPx: 0,
    clipInset: null,
    floodProgress: 0,
  };
}

function easeTransition(t: number): number {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

export interface TransitionTimingSpec {
  durationSec?: number;
  easing?: LayerEasing;
  bezier?: EasingBezier;
}

/** Phase 2a: named easing or cubic-bezier for a transition; legacy cubic when absent. */
export function easeTransitionWithSpec(t: number, spec?: TransitionTimingSpec): number {
  const u = clamp(t, 0, 1);
  if (spec?.bezier) return cubicBezierEase(spec.bezier, u);
  if (spec?.easing && spec.easing !== 'auto') return clamp(evaluateLayerEasingCurve(spec.easing, u, 1, false), 0, 1.15);
  return easeTransition(u);
}

/** Resolve a beat's transition window (explicit duration wins; legacy formula otherwise). */
export function resolveTransitionWindowSec(beat: { durationSec: number; transitionDurationSec?: number }): number {
  const legacy = transitionWindowSec(beat.durationSec);
  if (typeof beat.transitionDurationSec === 'number') {
    return Math.max(0.08, Math.min(beat.transitionDurationSec, Math.max(0.08, beat.durationSec - 0.05)));
  }
  return legacy;
}

function mergeClip(a: ClipInsetPct | null, b: ClipInsetPct): ClipInsetPct {
  if (!a) return b;
  return {
    top: Math.max(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
    left: Math.max(a.left, b.left),
  };
}

function applyIncomingPreset(p: TransitionFrameParams, preset: TransitionPreset, enterU: number, spec?: TransitionTimingSpec): void {
  const e = easeTransitionWithSpec(enterU, spec);
  const inv = 1 - e;
  if (inv <= 0.0001) return;

  switch (preset) {
    case 'blurCrossfade':
      p.opacity *= e;
      p.blurPx += inv * 10;
      p.scale *= 1 + inv * 0.03;
      break;
    case 'floodShapeMorph':
      p.floodProgress = Math.max(p.floodProgress, inv * 0.85);
      p.opacity *= clamp(e * 1.4, 0, 1);
      break;
    case 'magicMoveMorph':
      p.opacity *= e;
      p.scale *= 0.98 + 0.02 * e;
      break;
    case 'zPortalFlyThrough':
      p.scale *= 0.68 + 0.32 * e;
      p.opacity *= clamp(e * 1.45, 0, 1);
      p.blurPx += inv * 11;
      break;
    case 'whipPanDirectional':
      p.txPct += inv * 104;
      p.blurPx += inv * 8;
      p.opacity *= clamp(e * 1.6, 0, 1);
      break;
    case 'edgeOnOrbitSwap':
      p.rotYDeg += inv * -84;
      p.scale *= 0.86 + 0.14 * e;
      p.opacity *= clamp(e * 1.5, 0, 1);
      break;
    case 'hingedDepthSwing':
      p.rotXDeg += inv * -34;
      p.rotYDeg += inv * 16;
      p.tyPct += inv * 7;
      p.opacity *= clamp(e * 1.4, 0, 1);
      break;
    case 'verticalEditorialPush':
      p.tyPct += inv * 100;
      p.opacity *= clamp(e * 1.85, 0, 1);
      break;
    case 'softScaleThrough':
      p.scale *= 0.9 + 0.1 * e;
      p.opacity *= e;
      p.blurPx += inv * 5;
      break;
    case 'splitColumnShutter':
      p.clipInset = mergeClip(p.clipInset, { top: 0, right: inv * 50, bottom: 0, left: inv * 50 });
      p.opacity *= clamp(e * 1.8, 0, 1);
      break;
    case 'baselineMaskWipe':
      p.clipInset = mergeClip(p.clipInset, { top: inv * 100, right: 0, bottom: 0, left: 0 });
      p.tyPct += inv * 4;
      p.opacity *= clamp(e * 1.8, 0, 1);
      break;
    case 'focusRackDissolve':
      p.blurPx += inv * 16;
      p.scale *= 1 + inv * 0.05;
      p.opacity *= clamp(e * 1.35, 0, 1);
      break;
    case 'worldCameraContinuous':
      p.opacity *= clamp(e * 2.4, 0, 1);
      p.blurPx += inv * 1.5;
      break;
  }
}

function applyOutgoingPreset(p: TransitionFrameParams, preset: TransitionPreset, exitU: number, spec?: TransitionTimingSpec): void {
  const e = easeTransitionWithSpec(exitU, spec);
  if (e <= 0.0001) return;

  switch (preset) {
    case 'blurCrossfade':
      p.opacity *= 1 - e;
      p.blurPx += e * 10;
      p.scale *= 1 - e * 0.03;
      break;
    case 'floodShapeMorph':
      p.floodProgress = Math.max(p.floodProgress, e);
      p.opacity *= 1 - e * 0.55;
      break;
    case 'magicMoveMorph':
      p.opacity *= 1 - e;
      p.scale *= 1 - e * 0.02;
      break;
    case 'zPortalFlyThrough':
      p.scale *= 1 + e * 0.52;
      p.opacity *= 1 - e;
      p.blurPx += e * 13;
      break;
    case 'whipPanDirectional':
      p.txPct -= e * 104;
      p.blurPx += e * 8;
      p.opacity *= 1 - e * 0.85;
      break;
    case 'edgeOnOrbitSwap':
      p.rotYDeg += e * 84;
      p.scale *= 1 - e * 0.14;
      p.opacity *= clamp(1 - e * 1.15, 0, 1);
      break;
    case 'hingedDepthSwing':
      p.rotXDeg += e * 30;
      p.rotYDeg += e * -14;
      p.tyPct -= e * 6;
      p.opacity *= 1 - e;
      break;
    case 'verticalEditorialPush':
      p.tyPct -= e * 100;
      p.opacity *= 1 - e * 0.72;
      break;
    case 'softScaleThrough':
      p.scale *= 1 + e * 0.14;
      p.opacity *= 1 - e;
      p.blurPx += e * 6;
      break;
    case 'splitColumnShutter':
      p.clipInset = mergeClip(p.clipInset, { top: 0, right: e * 50, bottom: 0, left: e * 50 });
      p.opacity *= 1 - e * 0.45;
      break;
    case 'baselineMaskWipe':
      p.clipInset = mergeClip(p.clipInset, { top: 0, right: 0, bottom: e * 100, left: 0 });
      p.tyPct -= e * 4;
      break;
    case 'focusRackDissolve':
      p.blurPx += e * 16;
      p.scale *= 1 - e * 0.04;
      p.opacity *= clamp(1 - e * 1.05, 0, 1);
      break;
    case 'worldCameraContinuous':
      p.opacity *= clamp(1 - e, 0, 1);
      p.blurPx += e * 1.5;
      break;
  }
}

export function transitionWindowSec(beatDurationSec: number): number {
  return Math.min(0.42, beatDurationSec * 0.24);
}

/** Shared numeric transition math consumed identically by Stage React DOM and Canvas2D Export. */
export function computeBeatTransitionParams(
  incomingPreset: TransitionPreset | null,
  outgoingPreset: TransitionPreset | null,
  localTimeSec: number,
  beatDurationSec: number,
  spec?: TransitionTimingSpec & { windowSec?: number }
): TransitionFrameParams {
  const win = Math.max(0.08, spec?.windowSec ?? transitionWindowSec(beatDurationSec));
  const enterU = incomingPreset ? clamp(localTimeSec / win, 0, 1) : 1;
  const exitU = outgoingPreset ? clamp((localTimeSec - (beatDurationSec - win)) / win, 0, 1) : 0;
  const params = identityParams();
  if (incomingPreset && enterU < 1) applyIncomingPreset(params, incomingPreset, enterU, spec);
  if (outgoingPreset && exitU > 0) applyOutgoingPreset(params, outgoingPreset, exitU, spec);
  params.opacity = clamp(params.opacity, 0, 1);
  return params;
}

export function computeOutgoingBeatExitParams(
  preset: TransitionPreset,
  transitionProgress01: number,
  spec?: TransitionTimingSpec
): TransitionFrameParams {
  const params = identityParams();
  applyOutgoingPreset(params, preset, clamp(transitionProgress01, 0, 1), spec);
  params.opacity = clamp(params.opacity, 0, 1);
  return params;
}

export function transitionParamsToCss(
  params: TransitionFrameParams,
  perspectivePx = 960
): TransitionFrameStyle {
  const transforms: string[] = [];
  if (Math.abs(params.rotXDeg) > 0.05 || Math.abs(params.rotYDeg) > 0.05) {
    transforms.push(`perspective(${perspectivePx}px)`);
  }
  if (Math.abs(params.txPct) > 0.02 || Math.abs(params.tyPct) > 0.02) {
    transforms.push(`translate(${params.txPct.toFixed(2)}%, ${params.tyPct.toFixed(2)}%)`);
  }
  if (Math.abs(params.scale - 1) > 0.002) {
    transforms.push(`scale(${clamp(params.scale, 0.05, 4).toFixed(4)})`);
  }
  if (Math.abs(params.rotXDeg) > 0.05) {
    transforms.push(`rotateX(${params.rotXDeg.toFixed(2)}deg)`);
  }
  if (Math.abs(params.rotYDeg) > 0.05) {
    transforms.push(`rotateY(${params.rotYDeg.toFixed(2)}deg)`);
  }

  return {
    containerStyle: {
      transform: transforms.length > 0 ? transforms.join(' ') : undefined,
      opacity: params.opacity < 0.999 ? clamp(params.opacity, 0, 1) : undefined,
      filter: params.blurPx > 0.12 ? `blur(${params.blurPx.toFixed(1)}px)` : undefined,
      clipPath: params.clipInset
        ? `inset(${params.clipInset.top.toFixed(1)}% ${params.clipInset.right.toFixed(1)}% ${params.clipInset.bottom.toFixed(1)}% ${params.clipInset.left.toFixed(1)}%)`
        : undefined,
    },
    floodProgress: params.floodProgress,
  };
}

export function computeBeatTransitionStyle(
  incomingPreset: TransitionPreset | null,
  outgoingPreset: TransitionPreset | null,
  localTimeSec: number,
  beatDurationSec: number
): TransitionFrameStyle {
  return transitionParamsToCss(
    computeBeatTransitionParams(incomingPreset, outgoingPreset, localTimeSec, beatDurationSec)
  );
}

function matchMorphPairs(outgoingBeat: BeatNode, activeBeat: BeatNode): {
  pairs: MorphedLayerPair[];
  suppressedOutgoingIds: Set<string>;
  suppressedIncomingIds: Set<string>;
} {
  const pairs: MorphedLayerPair[] = [];
  const suppressedOutgoingIds = new Set<string>();
  const suppressedIncomingIds = new Set<string>();

  const outByKey = new Map<string, StageLayer>();
  for (const layer of outgoingBeat.layers) {
    if (layer.kind === 'model3d') continue;
    const key = layer.morphId?.trim();
    if (key && !outByKey.has(key)) outByKey.set(key, layer);
  }
  for (const layer of activeBeat.layers) {
    if (layer.kind === 'model3d') continue;
    const key = layer.morphId?.trim();
    if (!key) continue;
    const prev = outByKey.get(key);
    if (prev && !suppressedOutgoingIds.has(prev.id)) {
      pairs.push({ morphKey: key, outgoingLayer: prev, incomingLayer: layer });
      suppressedOutgoingIds.add(prev.id);
      suppressedIncomingIds.add(layer.id);
    }
  }

  // Fallback for beat-level `beat.morphId` when layer-level morphIds are omitted
  const beatKey = outgoingBeat.morphId?.trim();
  if (pairs.length === 0 && beatKey && beatKey === activeBeat.morphId?.trim()) {
    const firstOut = outgoingBeat.layers.find((l) => l.kind === 'vector' || l.kind === 'text' || l.kind === 'metric' || l.kind === 'shape');
    const firstIn = firstOut ? activeBeat.layers.find((l) => l.kind === firstOut.kind) : undefined;
    if (firstOut && firstIn) {
      pairs.push({ morphKey: beatKey, outgoingLayer: firstOut, incomingLayer: firstIn });
      suppressedOutgoingIds.add(firstOut.id);
      suppressedIncomingIds.add(firstIn.id);
    }
  }

  return { pairs, suppressedOutgoingIds, suppressedIncomingIds };
}

/**
 * Dual-beat timeline & transition resolver shared across StageViewport, LiveStageShowcasePlayer,
 * and Canvas2D Video Export. During `[0, win)` after a cut, both outgoing and incoming beats
 * remain visible so transitions and `morphId` handoffs cross smoothly with zero empty-frame pops.
 */
export function resolveDualBeatComposition(doc: MotionDoc, evalTimeSec: number): DualBeatComposition {
  const beats = doc.beats;
  const totalDurationSec = beats.reduce((sum, b) => sum + b.durationSec, 0);
  const clampedTime =
    doc.format.seamlessLoop && totalDurationSec > 0
      ? ((evalTimeSec % totalDurationSec) + totalDurationSec) % totalDurationSec
      : clamp(evalTimeSec, 0, Math.max(0, totalDurationSec));

  let activeBeatIndex = 0;
  let beatStartSec = 0;
  let acc = 0;
  for (let i = 0; i < beats.length; i++) {
    const end = acc + beats[i].durationSec;
    if (clampedTime >= acc && clampedTime < end) {
      activeBeatIndex = i;
      beatStartSec = acc;
      break;
    }
    if (i === beats.length - 1 && clampedTime >= acc) {
      activeBeatIndex = i;
      beatStartSec = acc;
    }
    acc = end;
  }

  // v0.17 PR1: the shared dual-beat resolver is THE Stage/Export choke
  // point — substitute each beat's resolved stage layers (persistent
  // entities + inheritance + deltas + anchors) here so morph matching,
  // transitions, Live Stage, Storyboard and MP4 all see the same layers.
  // Identity-fast-path for docs without stage features.
  const rawActiveBeat = beats[activeBeatIndex] ?? beats[0];
  const activeBeat = withResolvedBeatLayers(doc, rawActiveBeat, beats[activeBeatIndex] ? activeBeatIndex : 0);
  const localSec = clamp(clampedTime - beatStartSec, 0, activeBeat?.durationSec ?? 0);
  const localProgress = clamp(localSec / Math.max(0.1, activeBeat?.durationSec ?? 1), 0, 1);

  const hasPrevious = beats.length > 1 && (activeBeatIndex > 0 || doc.format.seamlessLoop);
  // Phase 2a: the OUTGOING beat owns this transition's timing (its transitionOut).
  const prevBeatForTiming = hasPrevious && activeBeat ? beats[activeBeatIndex > 0 ? activeBeatIndex - 1 : beats.length - 1] : null;
  const win = prevBeatForTiming ? Math.max(0.08, resolveTransitionWindowSec(prevBeatForTiming)) : activeBeat ? Math.max(0.08, transitionWindowSec(activeBeat.durationSec)) : 0.08;
  const overlapSec = prevBeatForTiming ? Math.min(prevBeatForTiming.transitionOverlapSec ?? 0, Math.max(0, prevBeatForTiming.durationSec - 0.1)) : 0;
  const timingSpec: TransitionTimingSpec & { windowSec: number } = {
    durationSec: win,
    windowSec: win,
    easing: prevBeatForTiming?.transitionEasing,
    bezier: prevBeatForTiming?.transitionBezier,
  };

  if (hasPrevious && activeBeat && localSec < win) {
    const outgoingBeatIndex = activeBeatIndex > 0 ? activeBeatIndex - 1 : beats.length - 1;
    const outgoingBeat = withResolvedBeatLayers(doc, beats[outgoingBeatIndex], outgoingBeatIndex);
    const transitionProgress = clamp(localSec / win, 0, 1);
    // Overlap: the outgoing beat is sampled *before* its end while the incoming
    // beat already plays — momentum carries across the cut, zero dead frames.
    const outgoingLocalSec = Math.max(0, outgoingBeat.durationSec - overlapSec - 0.001 + localSec);
    const preset = outgoingBeat.transitionOut;

    const incomingParams = computeBeatTransitionParams(preset, null, localSec, activeBeat.durationSec, timingSpec);
    const outgoingParams = computeOutgoingBeatExitParams(preset, transitionProgress, timingSpec);
    const { pairs, suppressedOutgoingIds, suppressedIncomingIds } = matchMorphPairs(outgoingBeat, activeBeat);

    return {
      activeBeat,
      activeBeatIndex,
      beatStartSec,
      localSec,
      localProgress,
      outgoingBeat,
      outgoingBeatIndex,
      outgoingLocalSec,
      transitionProgress,
      incomingParams,
      outgoingParams,
      floodProgress: Math.max(incomingParams.floodProgress, outgoingParams.floodProgress),
      morphPairs: pairs,
      suppressedOutgoingIds,
      suppressedIncomingIds,
    };
  }

  const incomingParams = identityParams();
  return {
    activeBeat,
    activeBeatIndex,
    beatStartSec,
    localSec,
    localProgress,
    outgoingBeat: null,
    outgoingBeatIndex: -1,
    outgoingLocalSec: 0,
    transitionProgress: 1,
    incomingParams,
    outgoingParams: null,
    floodProgress: 0,
    morphPairs: [],
    suppressedOutgoingIds: new Set(),
    suppressedIncomingIds: new Set(),
  };
}

function lerpHexColor(a: string, b: string, u: number): string {
  const mix = (offset: number) =>
    Math.round(clamp(lerp(parseInt(a.slice(offset, offset + 2), 16), parseInt(b.slice(offset, offset + 2), 16), u), 0, 255));
  return `#${[1, 3, 5].map((o) => mix(o).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Smoothly interpolate two evaluated StageLayers sharing a `morphId` across a beat boundary. */
export function interpolateMorphedLayer(
  outgoingLayer: StageLayer,
  incomingLayer: StageLayer,
  progress01: number
): StageLayer {
  const e = clamp(progress01, 0, 1) < 0.5 ? easeTransition(progress01) : easeTransition(progress01);
  const base = e >= 0.5 ? incomingLayer : outgoingLayer;
  const out: StageLayer = {
    ...base,
    id: `morph:${incomingLayer.id}`,
    x: lerp(outgoingLayer.x, incomingLayer.x, e),
    y: lerp(outgoingLayer.y, incomingLayer.y, e),
    z: Math.round(lerp(outgoingLayer.z, incomingLayer.z, e)),
    widthPct: lerp(outgoingLayer.widthPct, incomingLayer.widthPct, e),
    heightScale: lerp(outgoingLayer.heightScale ?? 1, incomingLayer.heightScale ?? 1, e),
    scale: lerp(outgoingLayer.scale, incomingLayer.scale, e),
    rotationDeg: lerp(outgoingLayer.rotationDeg, incomingLayer.rotationDeg, e),
    opacity: clamp(lerp(outgoingLayer.opacity, incomingLayer.opacity, e), 0, 1),
    fontSizeMu: lerp(outgoingLayer.fontSizeMu, incomingLayer.fontSizeMu, e),
    // Phase 2b parametric box: 2.5D + scroll + corner radius ride the morph.
    rot3dX: lerp(outgoingLayer.rot3dX ?? 0, incomingLayer.rot3dX ?? 0, e),
    rot3dY: lerp(outgoingLayer.rot3dY ?? 0, incomingLayer.rot3dY ?? 0, e),
    rot3dZ: lerp(outgoingLayer.rot3dZ ?? 0, incomingLayer.rot3dZ ?? 0, e),
    zDepth: lerp(outgoingLayer.zDepth ?? outgoingLayer.z ?? 0, incomingLayer.zDepth ?? incomingLayer.z ?? 0, e),
    perspectivePx: lerp(outgoingLayer.perspectivePx ?? 960, incomingLayer.perspectivePx ?? 960, e),
    scrollX: lerp(outgoingLayer.scrollX ?? 0, incomingLayer.scrollX ?? 0, e),
    scrollY: lerp(outgoingLayer.scrollY ?? 0, incomingLayer.scrollY ?? 0, e),
    glassmorphic: {
      ...(base.glassmorphic ?? { enabled: false, blurPx: 16, tintOpacity: 0.18, borderOpacity: 0.35, cornerRadius: 18 }),
      cornerRadius: lerp(outgoingLayer.glassmorphic?.cornerRadius ?? 0, incomingLayer.glassmorphic?.cornerRadius ?? 0, e),
    },
  };

  if (
    outgoingLayer.customColor &&
    incomingLayer.customColor &&
    HEX6.test(outgoingLayer.customColor) &&
    HEX6.test(incomingLayer.customColor)
  ) {
    out.colorTone = 'custom';
    out.customColor = lerpHexColor(outgoingLayer.customColor, incomingLayer.customColor, e);
  }

  if (outgoingLayer.kind === 'vector' && incomingLayer.kind === 'vector') {
    const srcPath = vectorPath(outgoingLayer);
    const dstPath = vectorPath(incomingLayer);
    if (srcPath && dstPath) {
      out.vectorPrimitive = 'path';
      out.vectorPathData = morphPathData(srcPath, dstPath, e, 48);
    }
  }

  return out;
}

/**
 * Resolve effective layer entrance & exit inheritance shared across Stage, Showcase, and Export:
 * Beat `childEntrance` overrides default (`wordBlurRise`), else `doc.typography.entranceMode` applies
 * to typography/metric/widget layers with default entrance. `childExit` applies when `exitAnimation === 'none'`.
 */
export function resolveEffectiveLayerMotionProps(
  layer: StageLayer,
  beat: BeatNode,
  doc: MotionDoc
): StageLayer {
  let effectiveEntrance = layer.entrance;
  if (!effectiveEntrance || effectiveEntrance === 'wordBlurRise') {
    if (beat.childEntrance) {
      effectiveEntrance = beat.childEntrance;
    } else if (
      doc.typography.entranceMode &&
      doc.typography.entranceMode !== 'wordBlurRise' &&
      (layer.kind === 'text' || layer.kind === 'metric' || layer.kind === 'widget')
    ) {
      effectiveEntrance = doc.typography.entranceMode;
    }
  }

  const effectiveExit =
    (!layer.exitAnimation || layer.exitAnimation === 'none') && beat.childExit && beat.childExit !== 'none'
      ? beat.childExit
      : layer.exitAnimation;

  if (effectiveEntrance === layer.entrance && effectiveExit === layer.exitAnimation) return layer;
  return { ...layer, entrance: effectiveEntrance, exitAnimation: effectiveExit };
}
