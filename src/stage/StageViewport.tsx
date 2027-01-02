import { layerMotionBlurPlan } from './layerMotionBlur';
import { layerAllowsWideBounds, layerAuthoringBounds } from '../types/layerBounds';
import { layerCornerRadius, layerMaskCss } from './layerClip';
import { editorLayerTransform } from './layerProjection';
import { containerBoxPx, containerChildren, containerParent, containerRadius, containerChildRenderLayer, containerStagePosition, localContainerPosition } from './containerGeometry';
import { fitStageFrame } from './stageFrameFit';
import { resolveEditorBeatTime } from './stageTime';
import { above3dStackZ, beatLayerStackZ, foregroundSplitZ, hasAbove3dLayers, hasVolumetric3dBeat, model3dHasRenderableSource, wantsThreePassCanvas } from './three/renderPlanes3d';
import type { PinFramePose } from './pinTo3d';
import { isWorldPlaneLayer } from './three/worldPlane3d';
import { compileParametric, parametricCompileEpoch, parametricCompileState, subscribeParametricCompile } from '../parametric/sceneBridge';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { computeParticles2D, particle2dGlyphGeometry, particle2dUsesCustomGeometry } from './particle2dEngine';
import { clampTextBoxRadius, measureTextBox, metricTextGeometry, resolveTextLineHeight } from './textMeasure';
import {
  AlignCenter,
  Check,
  CheckSquare,
  Compass,
  Copy,
  Edit3,
  Eye,
  Grid,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computeEffectivePlaybackDurationSec,
  restoreVisualTimingOnVoiceOff,
} from '../audio/eventsBus';
import {
  requestAllBeatsTtsVoiceover,
  stopPreviewAudioUrl,
  useLiveStudioAudioSync,
} from '../audio/liveStudioAudioPlayer';
import { mergeAutoVoiceoverClips, plannedTimingBeatIds, remainingVoiceoverBeatIds, syncMeasuredVoiceoverTiming, voiceoverClipSignature, voiceoverNeedsSynthesis } from '../audio/voiceoverState';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { HEIGHT_SCALE_RANGE, SHAPE_NATIVE_MU } from '../types/layerBoxModel';
import { pickReadableInk } from '../marketplace/wcagContrast';
import { ensureCustomFontLoaded, resolveStageFontStack } from '../fonts/fontRegistry';
import { fontAxisCss, resolveFontAxes } from '../fonts/fontAxes';
import { layoutTextOnPath } from '../text/textOnPath';
import { parseVectorViewBox } from '../vector/pathEditing';
import { measureLayerBox } from '../ops/layerBounds';
import { useStudioStore } from '../store/studioStore';
import { paintPlayheadNeedle, playhead } from './playheadClock';
import { resolveMediaAspectRatio, resolveMediaClipCss } from './mediaShapeUtils';
import { VectorGraphic } from '../vector/VectorGraphic';
import { Rig2dStageLayerView } from './rig2d/Rig2dStageLayerView';
import { Lighting2dStageOverlay, layerMatchesLightingPass, type MatchedRect } from './lighting2d/Lighting2dStageOverlay';
import { resolveVectorSymbol } from '../vector/vectorScene';
import { VectorDrawingOverlay, VectorNodeOverlay, VectorToolbar } from '../vector/VectorWorkbench';
import {
  aspectRatioValue,
  resolvePixelDimensions,
  type AspectRatio,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import {
  clamp,
  easeOutQuint,
  evaluateLayerEasingCurve,
  monotoneSpline,
  posterizeTime,
  springEval,
} from './physics';
import { duplicatorPathContext, evaluateMotionLayer } from './motionEvaluator';
import { isLayerActiveAt, layerStartSec, resolveLayerTimeWindow } from './layerTiming';
import { formatAnimatedNumber } from './numericMotion';
import { cameraFocusBlur, cameraWantsPlane2d, evaluateCameraMove, focalToPerspectivePx, focalVerticalFovDeg, evaluateCursorFollowZoom, combineCameraFrames, evaluateContinuousCameraFrame, plane2dForegroundBlurPx } from './cameraEvaluator';
import { buildCamera25dContext, dofBlurDisplayPx, evaluateLayer25dCameraTransform, type Camera25dContext, type Camera25dState } from './camera2dParallax';
import { peekCompositor25dPool } from './compositor25d/Compositor25dPool';
import { disposeSharedRig2dWebGLRenderer, peekRig2dWebGLRenderer } from './rig2d/Rig2dWebGLRenderer';
import { peekStage25dFrameStats, peekStage25dSnapshot } from '../export/compositor25dTelemetry';
import { scheduleBeatSurfacePrewarm } from './beatSurfacePrewarm';
import { frameBudgetWarnings } from './frameBudget';
import { evaluateDynamicFocus } from './three/cameraStops3d';
import { evaluateParticles } from './particleEvaluator';
import { StageBackgroundRenderer } from './StageBackgroundRenderer';
import {
  ensureMinContrast,
  watermarkInk,
  resolveLayerTextInk,
  resolveAccessibleStagePalette,
  resolveTextLayerColor,
  resolveBeatEffectiveDoc,
  resolveHighlightMarker,
  type AccessibleStagePalette,
} from './stageContrast';
import { repairBrokenWordSlash, splitStyledTextLines, parseStyledTextLine, scrambleDecodeLines, styledCharLines, stripStyledTextMarkup, tokenizeStyledTextLine, SELECTION_EDGE, SELECTION_FILL, type StyledChar, type StyledCharKind } from '../text/styledTextMarkup';
import { addLetterSpacingEm, evaluateTextRange, groupRangeTokensByWord, resolveTextRangeParams, type TextRangeEvaluation } from '../text/textRangeAnimator';
import { inkCaptionFontFloorPx, inkCaptionSafeMaxWidthPx, resolveInkCaptionStroke } from '../text/inkCaptionPreset';
import { globalLayersForBeat, isGlobalOverlayLayerId } from './globalLayers';
import {
  adjustmentCssFilter,
  clampAdjustmentParams,
  hiddenMatteSourceIdsFor,
  resolveTrackMatteSource,
  invertPctBoxToContentLocal,
  trackMatteCssMask,
  transformPctBox,
  IDENTITY_PCT_TRANSFORM,
  type MatteSourceEntry,
  type MatteSourceOptions,
  type PctBox,
  type PctBoxTransform,
} from './matteAdjustment';
import { cssBackdropFilter, cssBlendMode, cssLayerFilter, resolveLayerShadow } from './layerEffects';
import { cursorClickProgress, connectorPulsePhase, duplicatorItemAt, duplicatorPoses, resolveIconSlug, cursorChoreographyPoseAt } from './primitives';
import { resolveFrameAsset } from './frameAssets';
import {
  interpolateMorphedLayer,
  resolveDualBeatComposition,
  resolveEffectiveLayerMotionProps,
  transitionParamsToCss,
  type TransitionFrameStyle,
} from './transitions';
import { withResolvedBeatLayers } from './stageEntities';
import { PostFxOverlay } from './PostFxOverlay';
import { resolvePostFx } from './postFx2d';
import { getChromeTierProfile, resolveChromePerfTier } from './chromePerfTier';

const ThreeVolumetricStage = lazy(() =>
  import('./three/ThreeVolumetricStage').then((m) => ({ default: m.ThreeVolumetricStage }))
);
import {
  getDefaultWidgetData,
  MotionWidgetCard,
  WIDGET_FIELD_CONFIG,
} from './widgets/MotionWidgets';
import { FrameDecorationOverlay, RevealEffectOverlay } from './RevealOverlay';
import { revealEnvelopeProgress, revealEffectActive } from './revealOverlayPaint';
import { rigPartWithContrastStroke } from './rigPartContrast';
import { computeSmartSnap, type GuideDistance, type GuideLine } from './smartGuides';
import { estimateLayoutHeightPct } from '../types/layoutContainers';
import { resolveAudioLevelForLayer } from '../audio/audioReactiveLevels';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { getPackBinaries, useInstalledPackRegistry } from '../packs/packStore';
import { MissingPackBanner } from '../packs/MissingPackBanner';
import { PackImportModal } from '../packs/PackImportModal';
import { PackRevisionSyncBanner } from '../packs/PackRevisionSyncBanner';

interface StageViewportProps {
  compact?: boolean;
  /** Phase 2 watch-only canvas (Build mode): suppresses all editing pointer
      interactions while playback/scrub/viewing stay live. Defaults to false. */
  readOnly?: boolean;
}

type HandleDirection = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

/** Per-kind inline style shared by static and animated rich text (Stage). */
export function styledCharStyle(kind: StyledCharKind, accent: string, foreground: string): React.CSSProperties {
  switch (kind) {
    case 'highlight':
      return { color: ensureMinContrast(foreground, accent, 4.5) };
    case 'selection':
      return { backgroundColor: SELECTION_FILL, boxShadow: `inset 2px 0 0 ${SELECTION_EDGE}, inset -2px 0 0 ${SELECTION_EDGE}`, borderRadius: '2px' };
    case 'accent':
      return { color: accent, fontWeight: 'inherit' };
    case 'underline':
      return {
        textDecoration: 'underline',
        textDecorationColor: accent,
        textUnderlineOffset: '0.16em',
        textDecorationThickness: '0.09em',
      };
    case 'strike':
      return {
        textDecoration: 'line-through',
        textDecorationThickness: '0.09em',
        opacity: 0.72,
      };
    default:
      return {};
  }
}

/**
 * Milestone B (Phase 5 item 6): render shared text-range poses as Stage spans.
 * One animated span per unit (markup kinds preserved); whitespace and `/`
 * breaks flow exactly like the legacy word/letter branches. Poses come from
 * the shared evaluator, so export draws the same motion.
 */
export function renderTextRangeUnits(
  rangeEval: TextRangeEvaluation,
  palette: AccessibleStagePalette,
  fontPx: number,
  // v0.16.04 (W5): explicit mu-scaled outer stroke (otherwise spans only
  // inherit it from the wrapper div) — paint-order stroke fill.
  inkStroke?: { cssWidthPx: number; hex: string } | null
): React.ReactNode[] {
  const lines: React.ReactNode[][] = [[]];
  const groups = groupRangeTokensByWord(rangeEval.tokens);
  groups.forEach((group, gi) => {
    const current = lines[lines.length - 1];
    if (group[0].lineBreak) { lines.push([]); return; }
    if (group[0].space || /^\s+$/.test(group[0].text)) { current.push(<React.Fragment key={gi}>{group.map((token) => token.text).join('')}</React.Fragment>); return; }
    current.push(<span key={gi} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>{group.map((tok, ti) => {
      const pose = rangeEval.poses[tok.unitIndex];
      if (!pose) return <React.Fragment key={ti}>{tok.text}</React.Fragment>;
      return <span key={ti} style={{ display: 'inline-block', opacity: pose.opacity, transform: `translateY(${(pose.dyEm * fontPx).toFixed(1)}px) scale(${pose.scale.toFixed(3)}) rotate(${pose.rotationDeg.toFixed(2)}deg)`, filter: pose.blurPx > 0.05 ? `blur(${pose.blurPx.toFixed(1)}px)` : undefined, color: tok.highlight ? ensureMinContrast(palette.fgPrimary, palette.fgAccent, 4.5) : tok.accent ? palette.fgAccent : undefined, textDecoration: tok.strikethrough ? 'line-through' : tok.underline ? 'underline' : undefined, textDecorationColor: tok.underline && !tok.strikethrough ? palette.fgAccent : undefined, backgroundColor: tok.highlight ? palette.fgAccent : tok.selection ? SELECTION_FILL : undefined, boxShadow: tok.selection && !tok.highlight ? `inset 2px 0 0 ${SELECTION_EDGE}, inset -2px 0 0 ${SELECTION_EDGE}` : undefined, borderRadius: tok.highlight ? '0.22em' : tok.selection ? '2px' : undefined, ...(inkStroke ? { WebkitTextStroke: `${inkStroke.cssWidthPx}px ${inkStroke.hex}`, paintOrder: 'stroke fill' } : {}), padding: tok.highlight ? '0.025em 0.14em' : undefined }}>{tok.text}</span>;
    })}</span>);
  });
  return lines.map((line, li) => (<React.Fragment key={li}>{line}{li < lines.length - 1 && <br />}</React.Fragment>));
}

/**
 * Render one line of styled characters. Consecutive characters of one kind form a run; highlight
 * runs get a single pill background so animated characters still read as one marker.
 */
export function renderStyledCharRuns(
  line: StyledChar[],
  indexBase: number,
  accent: string,
  foreground: string,
  renderChar: (char: StyledChar, index: number, style: React.CSSProperties) => React.ReactNode
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    const start = cursor; const kind = line[cursor].kind;
    while (cursor < line.length && line[cursor].kind === kind) cursor++;
    const end = cursor;
    const style = styledCharStyle(kind, accent, foreground);
    const content: React.ReactNode[] = [];
    let word = start;
    while (word < end) {
      const wordStart = word; const whitespace = /\s/.test(line[word].ch);
      while (word < end && /\s/.test(line[word].ch) === whitespace) word++;
      const chars = line.slice(wordStart, word).map((char, k) => renderChar(char, indexBase + wordStart + k, style));
      if (whitespace) content.push(...chars);
      else content.push(<span key={`word-${indexBase + wordStart}`} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>{chars}</span>);
    }
    if (kind === 'highlight') out.push(<span key={`hl-${indexBase + start}`} style={{ backgroundColor: accent, borderRadius: '0.22em', padding: '0.025em 0.14em', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{content}</span>);
    else if (kind === 'selection') out.push(<span key={`sel-${indexBase + start}`} style={{ backgroundColor: SELECTION_FILL, boxShadow: `inset 2px 0 0 ${SELECTION_EDGE}, inset -2px 0 0 ${SELECTION_EDGE}`, borderRadius: '2px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{content}</span>);
    else out.push(...content);
  }
  return out;
}

export function renderStyledTextMarkup(
  text: string,
  accentColor: string,
  foregroundColor = '#111318',
  visibleCharacters = Number.POSITIVE_INFINITY
): React.ReactNode[] {
  const lines = splitStyledTextLines(text).map((s) => s.trim());
  const out: React.ReactNode[] = [];
  let remaining = visibleCharacters;

  lines.forEach((line, lineIdx) => {
    if (remaining <= 0) return;
    parseStyledTextLine(line).forEach((token, tokIdx) => {
      if (remaining <= 0) return;
      const shownText = Number.isFinite(remaining) ? token.text.slice(0, remaining) : token.text;
      if (!shownText) return;
      if (Number.isFinite(remaining)) remaining -= shownText.length;

      if (token.highlight) {
        out.push(
          <span
            key={`${lineIdx}-${tokIdx}`}
            style={{
              color: ensureMinContrast(foregroundColor, accentColor, 4.5),
              backgroundColor: accentColor,
              borderRadius: '0.22em',
              padding: '0.025em 0.14em',
              boxDecorationBreak: 'clone',
              WebkitBoxDecorationBreak: 'clone',
            }}
          >
            {shownText}
          </span>
        );
      } else if (token.accent) {
        out.push(
          <span key={`${lineIdx}-${tokIdx}`} style={{ color: accentColor, fontWeight: 'inherit' }}>
            {shownText}
          </span>
        );
      } else if (token.strikethrough) {
        out.push(
          <span
            key={`${lineIdx}-${tokIdx}`}
            style={{
              textDecoration: 'line-through',
              textDecorationThickness: '0.09em',
              opacity: 0.72,
            }}
          >
            {shownText}
          </span>
        );
      } else if (token.selection) {
        out.push(
          <span
            key={`${lineIdx}-${tokIdx}`}
            style={{
              backgroundColor: SELECTION_FILL,
              boxShadow: `inset 2px 0 0 ${SELECTION_EDGE}, inset -2px 0 0 ${SELECTION_EDGE}`,
              borderRadius: '2px',
              boxDecorationBreak: 'clone',
              WebkitBoxDecorationBreak: 'clone',
            }}
          >
            {shownText}
          </span>
        );
      } else if (token.underline) {
        out.push(
          <span
            key={`${lineIdx}-${tokIdx}`}
            style={{
              textDecoration: 'underline',
              textDecorationColor: accentColor,
              textUnderlineOffset: '0.16em',
              textDecorationThickness: '0.09em',
            }}
          >
            {shownText}
          </span>
        );
      } else {
        out.push(<React.Fragment key={`${lineIdx}-${tokIdx}`}>{shownText}</React.Fragment>);
      }
    });
    if (lineIdx < lines.length - 1 && remaining > 0) {
      out.push(<br key={`br-${lineIdx}`} />);
      if (Number.isFinite(remaining)) remaining--;
    }
  });
  return out;
}

export function computeLayerEntranceTransform(
  layer: StageLayer,
  localTimeSec: number,
  isPlaying: boolean,
  beatDurationSec = 4.0
): {
  opacity: number;
  dxPx: number;
  dyPx: number;
  scaleMul: number;
  rotAddDeg: number;
  blurPx: number;
  clipInsetPct: number;
} {
  const timeWindow = resolveLayerTimeWindow(layer, beatDurationSec);
  const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
  if (hasExplicitLifetime && !isLayerActiveAt(layer, localTimeSec, beatDurationSec)) {
    return { opacity: 0, dxPx: 0, dyPx: 0, scaleMul: 1, rotAddDeg: 0, blurPx: 0, clipInsetPct: 0 };
  }
  if (!isPlaying) {
    return {
      opacity: layer.opacity,
      dxPx: 0,
      dyPx: 0,
      scaleMul: 1,
      rotAddDeg: 0,
      blurPx: 0,
      clipInsetPct: 0,
    };
  }
  const tRel = localTimeSec - layerStartSec(layer);
  if (tRel <= 0) {
    return layer.entrance === 'none' || layer.entrance === 'marqueeScroll'
      ? {
          opacity: layer.opacity,
          dxPx: 0,
          dyPx: 0,
          scaleMul: 1,
          rotAddDeg: 0,
          blurPx: 0,
          clipInsetPct: 0,
        }
      : {
          opacity: 0,
          dxPx: 0,
          dyPx: 14,
          scaleMul: 0.94,
          rotAddDeg: 0,
          blurPx: 6,
          clipInsetPct: 100,
        };
  }

  const dur = Math.max(0.12, layer.entranceDurationSec ?? 0.55);
  const u = clamp(tRel / dur, 0, 1);
  const easedRaw = evaluateLayerEasingCurve(layer.easing, tRel, dur, false, layer.easingBezier);
  const eased = clamp(easedRaw, 0, 1);
  const sp = evaluateLayerEasingCurve(layer.easing, tRel, dur, true, layer.easingBezier);

  let opacity = layer.opacity;
  let dxPx = 0;
  let dyPx = 0;
  let scaleMul = 1;
  let rotAddDeg = 0;
  let blurPx = 0;
  let clipInsetPct = 0;

  switch (layer.entrance) {
    case 'none':
    case 'marqueeScroll':
    case 'typewriter':
    case 'typewriterCursor':
    case 'wordStagger':
    case 'wordFocusDim':
    case 'letterWave':
    case 'scrambleDecode':
      break;
    case 'highlightSweep':
      opacity = layer.opacity * clamp(u * 2.2, 0, 1);
      dyPx = (1 - sp) * 8;
      break;
    case 'wordBlurRise':
      opacity = layer.opacity * eased;
      dyPx = (1 - sp) * 18;
      blurPx = (1 - eased) * 7;
      break;
    case 'editorialMaskSlide':
      dyPx = (1 - sp) * 22;
      clipInsetPct = Math.round((1 - eased) * 100);
      break;
    case 'scaleSnapLock':
    case 'popSpring':
      opacity = layer.opacity * clamp(u * 2.2, 0, 1);
      scaleMul = Math.max(0.15, 0.82 + 0.18 * sp);
      break;
    case 'elasticPop': {
      const el = evaluateLayerEasingCurve(
        layer.easing === 'auto' ? 'elasticBounce' : layer.easing,
        tRel,
        dur,
        true,
        layer.easingBezier
      );
      opacity = layer.opacity * clamp(u * 2.6, 0, 1);
      scaleMul = Math.max(0.15, 0.72 + 0.28 * el);
      break;
    }
    case 'focusPull':
      opacity = layer.opacity * clamp(u * 1.6, 0, 1);
      scaleMul = 1.04 - 0.04 * eased;
      blurPx = (1 - eased) * 11;
      break;
    case 'slideLeft':
      opacity = layer.opacity * eased;
      dxPx = (1 - sp) * -38;
      break;
    case 'slideRight':
      opacity = layer.opacity * eased;
      dxPx = (1 - sp) * 38;
      break;
    case 'slideUp':
      opacity = layer.opacity * eased;
      dyPx = (1 - sp) * 34;
      break;
    case 'slideDown':
      opacity = layer.opacity * eased;
      dyPx = (1 - sp) * -42;
      break;
    case 'dropBounce': {
      const spBounce =
        layer.easing && layer.easing !== 'auto'
          ? sp
          : clamp(springEval(tRel * (0.55 / dur), { stiffness: 185, damping: 13.5 }), 0, 1.24);
      opacity = layer.opacity * clamp(u * 2.6, 0, 1);
      dyPx = (1 - spBounce) * -72;
      scaleMul = Math.max(0.2, 0.9 + 0.1 * spBounce);
      break;
    }
  }

  // Continuous Idle / Loop Motion across the beat (`floatIdle`, `pulseBreath`, `pendulumSway`)
  const loopKind = layer.loopMotion ?? 'none';
  const loopSpd = layer.loopSpeed ?? 1.0;
  if (loopKind === 'floatIdle') {
    dyPx += Math.sin(localTimeSec * 2.4 * loopSpd) * 7.5;
  } else if (loopKind === 'pulseBreath') {
    scaleMul *= 1 + Math.sin(localTimeSec * 2.8 * loopSpd) * 0.038;
  } else if (loopKind === 'pendulumSway') {
    rotAddDeg += Math.sin(localTimeSec * 2.2 * loopSpd) * 3.2;
  }

  // Per-Element Exit Animation in the final `exitDurationSec` of the beat
  const exitKind = layer.exitAnimation ?? 'none';
  const exitEndSec = layer.outSec ?? beatDurationSec;
  const exitDur = hasExplicitLifetime
    ? timeWindow.exitDurationSec
    : Math.min(beatDurationSec * 0.48, Math.max(0.12, layer.exitDurationSec ?? 0.42));
  if (exitKind !== 'none' && exitEndSec > exitDur + 0.15) {
    const exitStart = exitEndSec - exitDur;
    if (localTimeSec > exitStart) {
      const eu = clamp((localTimeSec - exitStart) / exitDur, 0, 1);
      const eCurve = eu * eu * (3 - 2 * eu);
      if (exitKind === 'fadeOut') {
        opacity *= 1 - eCurve;
      } else if (exitKind === 'slideUpOut') {
        opacity *= 1 - eCurve;
        dyPx -= eCurve * 34;
      } else if (exitKind === 'slideDownOut') {
        opacity *= 1 - eCurve;
        dyPx += eCurve * 34;
      } else if (exitKind === 'scaleShrinkOut') {
        opacity *= 1 - eCurve;
        scaleMul *= Math.max(0.2, 1 - 0.28 * eCurve);
      } else if (exitKind === 'blurDissolveOut') {
        opacity *= 1 - eCurve;
        blurPx += eCurve * 10;
      } else if (exitKind === 'zoomPopOut') {
        opacity *= 1 - eCurve;
        scaleMul *= 1 + 0.34 * eCurve;
        blurPx += eCurve * 4;
      }
    }
  }

  return { opacity, dxPx, dyPx, scaleMul, rotAddDeg, blurPx, clipInsetPct };
}

/** Bake an evaluated beat layer + motionTarget drift at beat-local `t` for cross-beat morph interpolation. */
export function bakeLayerPoseForMorph(
  rawLayer: StageLayer,
  beat: BeatNode,
  doc: MotionDoc,
  localSec: number,
  audioLevel: number
): StageLayer {
  const effective = resolveEffectiveLayerMotionProps(rawLayer, beat, doc);
  const evalLayer = evaluateMotionLayer(
    effective,
    localSec,
    beat.layers,
    new Set(),
    aspectRatioValue(doc.format.aspectRatio),
    audioLevel
  );
  const uProgress = clamp(localSec / Math.max(0.1, beat.durationSec), 0, 1);
  const driftCurve =
    rawLayer.easing && rawLayer.easing !== 'auto'
      ? clamp(evaluateLayerEasingCurve(rawLayer.easing, localSec, Math.max(0.2, beat.durationSec), false), 0, 1.25)
      : uProgress;
  const mt = rawLayer.motionTarget;
  const ent = computeLayerEntranceTransform(evalLayer, localSec, true, beat.durationSec);
  return {
    ...evalLayer,
    x: evalLayer.x + (mt ? mt.dxPct * driftCurve : 0),
    y: evalLayer.y + (mt ? mt.dyPct * driftCurve : 0),
    scale: evalLayer.scale * ent.scaleMul * (mt ? 1 + mt.dScale * driftCurve : 1),
    rotationDeg: evalLayer.rotationDeg + ent.rotAddDeg + (mt ? mt.dRotDeg * driftCurve : 0),
    opacity: ent.opacity,
  };
}

function matteLayerBox(layer: StageLayer, siblings: readonly StageLayer[], aspect: AspectRatio, typography: { archetype: MotionDoc['typography']['archetype']; customFontName?: string }): PctBox {
  const dims = resolvePixelDimensions(aspect, '1080p');
  const point = containerStagePosition(layer, siblings, dims.width, dims.height, typography);
  const effective = { ...layer, x: point.x / dims.width * 100, y: point.y / dims.height * 100, widthPct: point.width / dims.width * 100, scale: 1, rotationDeg: 0, motionTarget: undefined };
  const measured = measureLayerBox(effective, aspect, typography);
  let width = point.width / dims.width * 100;
  let height = measured.heightPct;
  if (layer.kind === 'vector' || layer.kind === 'rig_part') height = containerBoxPx(effective, dims.width, dims.height, typography, point.width).height / dims.height * 100;
  else if (layer.kind === 'rig2d' && layer.meshRig2d) height = (point.width * (layer.meshRig2d.viewBox[1] / Math.max(1e-9, layer.meshRig2d.viewBox[0])) * (layer.heightScale ?? 1)) / dims.height * 100;
  else if (layer.kind === 'shape' && layer.shapeKind === 'pillLine') height = Math.min(dims.width, dims.height) / 100 * 1.15 * (layer.heightScale ?? 1) / dims.height * 100;
  else if (layer.kind === 'shape' && (layer.shapeKind === 'circleOrb' || layer.shapeKind === 'crosshair')) width = measured.widthPct;
  return { left: point.x / dims.width * 100 - width / 2, top: point.y / dims.height * 100 - height / 2, widthPct: width, heightPct: height };
}

function matteOptions(layer: StageLayer, box: PctBox, doc: MotionDoc, palette: AccessibleStagePalette, aspect: AspectRatio): MatteSourceOptions {
  const dims = resolvePixelDimensions(aspect, '1080p');
  const role = layer.textRole === 'monoLabel' ? 'mono' : layer.textRole === 'subtitle' || layer.textRole === 'caption' ? 'body' : 'display';
  const stack = resolveStageFontStack(doc.typography.archetype, role, doc.brandKit.customFontName);
  return { fontFamily: layer.fontFamilyOverride ?? stack.fontFamily, fontWeight: layer.fontWeight, color: layer.kind === 'vector' || layer.kind === 'rig_part' ? palette.fgAccent : resolveTextLayerColor(layer, palette), frameWidthPx: box.widthPct / 100 * dims.width, frameHeightPx: box.heightPct / 100 * dims.height, mu: Math.min(dims.width, dims.height) / 100, surfaceColor: palette.cardBg, doc, align: layer.align };
}

/**
 * v0.12.13 (Bug 5): optional evaluation context so the CSS mask follows the
 * SAME animated pose the Stage renders — the matte source's `scale` keyframes,
 * entrance transform and drift, and the content element's own transform (the
 * mask lives inside the content's pre-transform local space).
 */
export interface MatteMaskEvaluation {
  /** Beat-local time at which to evaluate the matte source's pose. */
  timeSec?: number;
  isPlaying?: boolean;
  beat?: BeatNode;
  localProgress?: number;
  /** The content layer's already-computed final transform (Stage render values). */
  contentTransform?: PctBoxTransform;
  /** The content layer's evaluated rotation (degrees); counter-rotated in mask space. */
  contentRotationDeg?: number;
}

/** Shared CSS matte for native sources; Canvas still owns media/widget/3D pixels. */
export function matteMaskStyleFor(
  layer: StageLayer,
  siblings: readonly StageLayer[],
  aspectRatio: AspectRatio,
  doc: MotionDoc,
  palette: AccessibleStagePalette,
  evaluation?: MatteMaskEvaluation
): React.CSSProperties | undefined {
  if (!layer.trackMatte) return undefined;
  const source = resolveTrackMatteSource(siblings, layer);
  if (!source) return undefined;
  const typography = { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName };
  const dims = resolvePixelDimensions(aspectRatio, '1080p');
  const contentBox = matteLayerBox(layer, siblings, aspectRatio, typography);
  const sourceBox = matteLayerBox(source, siblings, aspectRatio, typography);
  const contentTx = evaluation?.contentTransform ?? IDENTITY_PCT_TRANSFORM;
  const evaluateTime = evaluation?.timeSec !== undefined && evaluation.beat ? evaluation.timeSec : undefined;

  /** Evaluated pose (scale/translate/rotation/opacity) of a matte participant. */
  const poseOf = (target: StageLayer): { tx: PctBoxTransform; rotationDeg: number; opacity: number } => {
    if (evaluateTime === undefined || !evaluation?.beat) {
      return { tx: IDENTITY_PCT_TRANSFORM, rotationDeg: 0, opacity: target.opacity };
    }
    const beat = evaluation.beat;
    const ev = evaluateMotionLayer(target, evaluateTime, [...siblings], new Set(), aspectRatioValue(aspectRatio), 0, beat);
    const en = computeLayerEntranceTransform(ev, evaluateTime, evaluation.isPlaying ?? false, beat.durationSec);
    const driftCurve =
      evaluation.isPlaying && target.easing && target.easing !== 'auto'
        ? clamp(evaluateLayerEasingCurve(target.easing, evaluateTime, Math.max(0.2, beat.durationSec), false), 0, 1.25)
        : (evaluation.localProgress ?? 0);
    const mt = evaluation.isPlaying ? ev.motionTarget : undefined;
    const scale = ev.scale * en.scaleMul * (mt ? 1 + mt.dScale * driftCurve : 1);
    const dxPct = (mt ? mt.dxPct * driftCurve : 0) + (ev.x - target.x) + en.dxPx / Math.max(1, dims.width) * 100;
    const dyPct = (mt ? mt.dyPct * driftCurve : 0) + (ev.y - target.y) + en.dyPx / Math.max(1, dims.height) * 100;
    const rotationDeg = ev.rotationDeg + (mt ? mt.dRotDeg * driftCurve : 0) + en.rotAddDeg;
    return {
      tx: { scale, dxPct, dyPct },
      rotationDeg,
      opacity: en.opacity,
    };
  };

  const options = matteOptions(source, sourceBox, doc, palette, aspectRatio);
  const hidden = hiddenMatteSourceIdsFor(siblings);
  const entries: MatteSourceEntry[] = [];
  let sourceLocalBox = sourceBox;
  const visit = (item: StageLayer, seen = new Set<string>()) => {
    if (seen.has(item.id) || item.id !== source.id && hidden.has(item.id)) return;
    seen.add(item.id);
    const baseBox = item.id === source.id ? sourceBox : matteLayerBox(item, siblings, aspectRatio, typography);
    const pose = poseOf(item);
    const frameBox = transformPctBox(baseBox, pose.tx);
    const localBox = invertPctBoxToContentLocal(frameBox, contentBox, contentTx);
    if (item.id === source.id) sourceLocalBox = localBox;
    entries.push({
      layer: item,
      box: localBox,
      options: matteOptions(item, frameBox, doc, palette, aspectRatio),
      rotationDeg: pose.rotationDeg,
      opacity: pose.opacity,
    });
    for (const child of containerChildren(item, siblings).sort((a, b) => a.z - b.z)) visit(child, seen);
  };
  visit(source);
  const mask = trackMatteCssMask(contentBox, sourceLocalBox, source, layer.trackMatte.mode ?? 'alpha', options, entries, evaluation?.contentRotationDeg ?? 0);
  if (!mask) return undefined;
  return {
    maskImage: mask.maskImage,
    WebkitMaskImage: mask.maskImage,
    maskSize: mask.maskSize,
    WebkitMaskSize: mask.maskSize,
    maskPosition: mask.maskPosition,
    WebkitMaskPosition: mask.maskPosition,
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
  };
}

/** Shared non-interactive stage layer renderer used by globals, outgoing transitions, morph layers, and ShowcasePlayer. */
export function PassiveStageLayerView({
  layer,
  beat,
  doc,
  siblings,
  palette,
  mu,
  localTimeSec,
  localProgress,
  isPlaying,
  audioLevel,
  webGlActive = false,
  alreadyEvaluated = false,
  zIndex,
  editorCanvas = false,
  nested = false,
  camera25d = null,
}: {
  layer: StageLayer;
  beat: BeatNode;
  doc: MotionDoc;
  siblings: StageLayer[];
  palette: AccessibleStagePalette;
  mu: number;
  localTimeSec: number;
  localProgress: number;
  isPlaying: boolean;
  audioLevel: number;
  webGlActive?: boolean;
  alreadyEvaluated?: boolean;
  zIndex?: number;
  editorCanvas?: boolean;
  nested?: boolean;
  camera25d?: Camera25dContext | null;
}) {
  const splitZ = foregroundSplitZ(doc, beat);
  const ratio = aspectRatioValue(doc.format.aspectRatio); const width = ratio >= 1 ? mu * 100 * ratio : mu * 100, height = ratio >= 1 ? mu * 100 : mu * 100 / ratio;
  const typography = { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName };
  const parent = nested ? containerParent(layer, siblings) : undefined;
  const parentPoint = parent ? containerStagePosition(parent, siblings, width, height, typography) : undefined;
  const parentPlane = parent ? containerBoxPx(parent, width, height, typography, parentPoint?.width) : undefined;
  const local = parent ? localContainerPosition(layer, parent, width, height, typography, parentPoint?.width, parentPoint) : undefined;
  const point = containerStagePosition(layer, siblings, width, height, typography);
  const children = alreadyEvaluated ? [] : containerChildren(layer, siblings);
  const plane = children.length ? containerBoxPx(layer, width, height, typography, point.width) : undefined;
  const blurPlan = isPlaying ? stageMotionBlurPlan(layer, doc, beat, localTimeSec, mu, audioLevel) : undefined;
  const effectiveLayer = alreadyEvaluated ? layer : resolveEffectiveLayerMotionProps(parent ? containerChildRenderLayer(layer, parent, siblings, width, height, typography) : layer, beat, doc);
  const motionLayer = alreadyEvaluated
    ? layer
    : evaluateMotionLayer(
        effectiveLayer,
        localTimeSec,
        siblings,
        new Set(),
        aspectRatioValue(doc.format.aspectRatio),
        audioLevel
      );
  const ent = alreadyEvaluated
    ? { opacity: motionLayer.opacity, dxPx: 0, dyPx: 0, scaleMul: 1, rotAddDeg: 0, blurPx: 0, clipInsetPct: 0 }
    : computeLayerEntranceTransform(motionLayer, localTimeSec, isPlaying, beat.durationSec);
  const driftCurve =
    !alreadyEvaluated && isPlaying && layer.easing && layer.easing !== 'auto'
      ? clamp(evaluateLayerEasingCurve(layer.easing, localTimeSec, Math.max(0.2, beat.durationSec), false), 0, 1.25)
      : localProgress;
  const mt = !alreadyEvaluated && isPlaying ? effectiveLayer.motionTarget : undefined;
  const driftDx = mt ? mt.dxPct * driftCurve : 0;
  const driftDy = mt ? mt.dyPct * driftCurve : 0;
  const driftScale = mt ? 1 + mt.dScale * driftCurve : 1;
  const driftRot = mt ? mt.dRotDeg * driftCurve : 0;
  const finalScale = motionLayer.scale * ent.scaleMul * driftScale;
  const finalRot = motionLayer.rotationDeg + driftRot + ent.rotAddDeg;
  /* v0.16.0: custom anchor pivot + shared 2.5D camera deltas. The anchor is
     always honoured (0.5/0.5 == legacy); parallax/DOF only when the beat
     enables them and a camera context was supplied (in-plane layers). */
  const anchorX = clamp(motionLayer.anchorX ?? 0.5, -1, 2);
  const anchorY = clamp(motionLayer.anchorY ?? 0.5, -1, 2);
  const anchorXPct = Math.round(anchorX * 10000) / 100;
  const anchorYPct = Math.round(anchorY * 10000) / 100;
  const cam25d = !editorCanvas && camera25d
    ? evaluateLayer25dCameraTransform(
        { kind: motionLayer.kind, z: motionLayer.z ?? layer.z ?? 0, parallaxWeight: motionLayer.parallaxWeight, dofExempt: motionLayer.dofExempt, blurPx: ent.blurPx + (motionLayer.blurPx ?? 0) },
        camera25d.state,
        camera25d.parallax,
        camera25d.dof,
      )
    : null;
  const cam25dActive = Boolean(cam25d?.active);
  const cam25dExtraX = cam25dActive ? ((cam25d!.effectivePanXPct - (camera25d?.state.panXPct ?? 0)) / 100) * width : 0;
  const cam25dExtraY = cam25dActive ? ((cam25d!.effectivePanYPct - (camera25d?.state.panYPct ?? 0)) / 100) * height : 0;
  const cam25dZoomRatio = cam25dActive && (camera25d?.state.zoom ?? 0) > 0.01 ? cam25d!.effectiveZoom / camera25d!.state.zoom : 1;
  const effFinalScale = finalScale * cam25dZoomRatio;
  const cam25dPrefix = cam25dActive && (cam25dExtraX || cam25dExtraY) ? `translate(${cam25dExtraX.toFixed(1)}px, ${cam25dExtraY.toFixed(1)}px) ` : '';

  // Phase 6 (C2a): hidden matte sources never render (export skips them too).
  // v0.12.12 Part 2.7: the shared set encodes consumer-or-source hideMatteSource.
  if (hiddenMatteSourceIdsFor(siblings).has(motionLayer.id)) {
    return null;
  }
  if (motionLayer.kind === 'text' && !motionLayer.text?.trim() && !children.length) return null;
  const isAdjustment = motionLayer.kind === 'adjustment';
  const adjustmentCss = isAdjustment ? adjustmentCssFilter(motionLayer.adjustment) : undefined;
  const adjustmentGlow = isAdjustment ? clampAdjustmentParams(motionLayer.adjustment).glow : 0;
  const rotXDeg = motionLayer.rot3dX ?? 0;
  const rotYDeg = motionLayer.rot3dY ?? 0;
  const rotZDeg = motionLayer.rot3dZ ?? 0;
  const matteStyle = isAdjustment
    ? undefined
    : matteMaskStyleFor(motionLayer, siblings, doc.format.aspectRatio, doc, palette, {
        timeSec: localTimeSec,
        isPlaying,
        beat,
        localProgress,
        contentTransform: {
          scale: finalScale,
          dxPct: driftDx + ent.dxPx / Math.max(1, width) * 100,
          dyPct: driftDy + ent.dyPx / Math.max(1, height) * 100,
        },
        contentRotationDeg: finalRot,
      });

  if (isAdjustment) {
    // Grade-only layer: full-stage overlay grading the below-composite, mirroring export.
    const glowBlurPx = Math.max(4, motionLayer.adjustment?.blurPx ?? 8);
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: zIndex ?? beatLayerStackZ(layer, splitZ),
          backdropFilter: adjustmentCss,
          WebkitBackdropFilter: adjustmentCss,
          opacity: ent.opacity,
          pointerEvents: 'none',
        }}
      >
        {adjustmentGlow > 0.005 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backdropFilter: `blur(${glowBlurPx.toFixed(1)}px) brightness(1.5)`,
              WebkitBackdropFilter: `blur(${glowBlurPx.toFixed(1)}px) brightness(1.5)`,
              mixBlendMode: 'screen',
              opacity: adjustmentGlow,
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        left: local && parentPlane ? `${50 + (local.x + (motionLayer.x - effectiveLayer.x + driftDx) / 100 * width) / parentPlane.width * 100}%` : `${motionLayer.x + driftDx}%`,
        top: local && parentPlane ? `${50 + (local.y + (motionLayer.y - effectiveLayer.y + driftDy) / 100 * height) / parentPlane.height * 100}%` : `${motionLayer.y + driftDy}%`,
        width: local && parentPlane ? `${local.width / parentPlane.width * 100 * motionLayer.widthPct / Math.max(0.001, effectiveLayer.widthPct)}%` : `${motionLayer.widthPct}%`,
        ...(plane ? { height: `${plane.height}px`, transformStyle: 'preserve-3d' as const } : {}),
        zIndex: zIndex ?? (layer.layerRole === 'background' ? 1 : beatLayerStackZ(layer, splitZ)),
        transform: editorCanvas
          ? `${cam25dPrefix}${editorLayerTransform(motionLayer, { dxPx: ent.dxPx, dyPx: ent.dyPx, scale: effFinalScale, rotationDeg: finalRot }, effectiveLayer, siblings)}`
          : `${rotXDeg || rotYDeg || rotZDeg || motionLayer.zDepth ? `perspective(${motionLayer.perspectivePx ?? 960}px) ` : ''}${cam25dPrefix}translate(${-anchorXPct}%, ${-anchorYPct}%) translate3d(${ent.dxPx.toFixed(1)}px, ${ent.dyPx.toFixed(1)}px, ${(motionLayer.zDepth ?? layer.z ?? 0)}px) scale(${effFinalScale.toFixed(3)}) rotate(${finalRot.toFixed(1)}deg) rotateX(${rotXDeg.toFixed(1)}deg) rotateY(${rotYDeg.toFixed(1)}deg) rotateZ(${rotZDeg.toFixed(1)}deg)`,
        transformOrigin: `${anchorXPct}% ${anchorYPct}%`,
        perspective: editorCanvas ? undefined : (motionLayer.perspectivePx ?? 960) + 'px',
        ...(motionLayer.clipContent || children.length && motionLayer.autoLayout && containerRadius(motionLayer, plane?.height ?? height) > 0 ? { overflow: 'hidden' as const, borderRadius: `${containerRadius(motionLayer, plane?.height ?? height)}px`, ...layerMaskCss(motionLayer) } : {}),
        opacity: ent.opacity,
        filter: cssLayerFilter(cam25dActive ? dofBlurDisplayPx(cam25d!.finalBlurPx, mu) + (blurPlan?.amountPx ?? 0) : ent.blurPx + motionLayer.blurPx + (blurPlan?.amountPx ?? 0), motionLayer.kind === 'model3d' && webGlActive && model3dHasRenderableSource(motionLayer) ? null : resolveLayerShadow(motionLayer.shadow, palette.fgAccent)),
        backdropFilter: motionLayer.glassmorphic?.enabled
          ? `blur(${motionLayer.glassmorphic.blurPx}px) saturate(1.65)`
          : cssBackdropFilter(motionLayer.backdropBlurPx),
        WebkitBackdropFilter: motionLayer.glassmorphic?.enabled
          ? `blur(${motionLayer.glassmorphic.blurPx}px) saturate(1.65)`
          : cssBackdropFilter(motionLayer.backdropBlurPx),
        ...(motionLayer.glassmorphic?.enabled
          ? {
              background: palette.isDarkStage
                ? `rgba(255,255,255,${(motionLayer.glassmorphic.tintOpacity * 0.55).toFixed(2)})`
                : `rgba(255,255,255,${motionLayer.glassmorphic.tintOpacity.toFixed(2)})`,
              border: `1px solid rgba(255,255,255,${motionLayer.glassmorphic.borderOpacity.toFixed(2)})`,
              borderRadius: `${layerCornerRadius(motionLayer)}px`,
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.58), inset 0 -1px 0 rgba(147,197,253,0.22), 0 12px 32px rgba(15,23,42,0.14)',
            }
          : {}),
        mixBlendMode: cssBlendMode(motionLayer.blendMode) as React.CSSProperties['mixBlendMode'],
        // Phase B (Bug 2): see main stage wrapper - 0.25em top headroom under the reveal clip.
        clipPath: ent.clipInsetPct > 0.2 ? `inset(-0.25em 0 ${ent.clipInsetPct.toFixed(1)}% 0)` : undefined,
        ...matteStyle,
        pointerEvents: 'none',
      }}
    >
      {blurPlan && <MotionBlurGhostVisuals plan={blurPlan} baseScale={finalScale} layer={motionLayer} doc={doc} palette={palette} mu={mu} localTimeSec={localTimeSec} localProgress={localProgress} siblings={siblings} beat={beat} beatDurationSec={beat.durationSec} />}
      <StageLayerVisual
        layer={motionLayer}
        doc={doc}
        palette={palette}
        mu={mu}
        localTimeSec={localTimeSec}
        localProgress={localProgress}
        isPlaying={isPlaying}
        isEditing={false}
        webGlActive={webGlActive}
        editorCanvas={editorCanvas}
        siblings={siblings}
        beat={beat}
        beatDurationSec={beat.durationSec}
        audioLevel={audioLevel}
        camera25dState={camera25d?.state}
      />
      {children.map((child) => <PassiveStageLayerView key={child.id} layer={child} beat={beat} doc={doc} siblings={siblings} palette={palette} mu={mu} localTimeSec={localTimeSec} localProgress={localProgress} isPlaying={isPlaying} audioLevel={audioLevel} webGlActive={webGlActive} editorCanvas={editorCanvas} nested camera25d={camera25d} />)}
      {(motionLayer.frameDecoration ?? 'none') !== 'none' && (
        <div aria-hidden="true" style={{ position: 'absolute', inset: '-0.25em 0', pointerEvents: 'none' }}>
          <FrameDecorationOverlay layer={motionLayer} />
        </div>
      )}
      {revealEffectActive(motionLayer, localTimeSec) && (
        <RevealEffectOverlay layer={motionLayer} progress={revealEnvelopeProgress(motionLayer, localTimeSec)} />
      )}
    </div>
  );
}

function stageMotionBlurPlan(layer: StageLayer, doc: MotionDoc, beat: BeatNode, localTimeSec: number, mu: number, audioLevel = 0) {
  const ratio = aspectRatioValue(doc.format.aspectRatio);
  const width = ratio >= 1 ? mu * 100 * ratio : mu * 100, height = ratio >= 1 ? mu * 100 : mu * 100 / ratio;
  return layerMotionBlurPlan({ layer, beat, doc, timeSec: localTimeSec, width, height, entranceAt: (l, t) => computeLayerEntranceTransform(l, t, true, beat.durationSec), audioLevel });
}

function MotionBlurGhostVisuals({ plan, baseScale, layer, doc, palette, mu, localTimeSec, localProgress, siblings, beat, beatDurationSec }: { plan: NonNullable<ReturnType<typeof stageMotionBlurPlan>>; baseScale: number; layer: StageLayer; doc: MotionDoc; palette: AccessibleStagePalette; mu: number; localTimeSec: number; localProgress: number; siblings: StageLayer[]; beat: BeatNode; beatDurationSec: number }) {
  if (layer.kind === 'model3d' || layer.kind === 'media' || layer.kind === 'rig_anchor' || !plan.ghosts.length) return null;
  return <>{plan.ghosts.map((ghost, i) => <div key={`blur-${i}`} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: Math.min(0.22, ghost.weight * 0.18), transform: `translate(${ghost.dxPx / Math.max(0.001, baseScale)}px, ${ghost.dyPx / Math.max(0.001, baseScale)}px) rotate(${ghost.rotDeg}deg) scale(${ghost.scale})`, transformOrigin: 'center' }}><StageLayerVisual layer={layer} doc={doc} palette={palette} mu={mu} localTimeSec={localTimeSec} localProgress={localProgress} isPlaying={true} isEditing={false} siblings={siblings} beat={beat} beatDurationSec={beatDurationSec} /></div>)}</>;
}

/**
 * v0.14.6: lightweight compiling/error state for a ParametricScript3D slot.
 * Subscribes to sceneBridge compile settles — returns null once the Worker
 * answers so the WebGL render takes over with no stale overlay.
 */
function ParametricCompilingChip({ script }: { script: string }) {
  const epoch = useSyncExternalStore(subscribeParametricCompile, parametricCompileEpoch, () => 0);
  const state = parametricCompileState(script);
  useEffect(() => {
    if (state === 'pending' && script) void compileParametric(script);
  }, [state, script, epoch]);
  if (state === 'ready') return null;
  if (state === 'error') {
    return (
      <span
        data-m2m-parametric-state="error"
        style={{ fontSize: '10px', letterSpacing: '0.06em', color: 'var(--m2m-text-secondary)', opacity: 0.85 }}
      >
        SCRIPT ERROR — SEE PROPS
      </span>
    );
  }
  return (
    <span
      data-m2m-parametric-state="compiling"
      style={{ fontSize: '10px', letterSpacing: '0.08em', color: 'var(--m2m-text-secondary)', opacity: 0.65 }}
    >
      COMPILING SCRIPT…
    </span>
  );
}

export function StageLayerVisual({
  layer,
  doc,
  palette,
  mu,
  localTimeSec,
  localProgress,
  isPlaying,
  isEditing,
  webGlActive = false,
  siblings = [],
  beat,
  onPatchLayer,
  onEndInlineEdit,
  editorCanvas = false,
  beatDurationSec,
  audioLevel = 0,
  camera25dState,
}: {
  layer: StageLayer;
  doc: MotionDoc;
  palette: AccessibleStagePalette;
  mu: number;
  localTimeSec: number;
  localProgress: number;
  isPlaying: boolean;
  isEditing: boolean;
  webGlActive?: boolean;
  editorCanvas?: boolean;
  beatDurationSec?: number;
  siblings?: StageLayer[];
  beat?: BeatNode;
  /** v0.16.1: faceRig audio drive + 2.5D camera state for rig2d layers. */
  audioLevel?: number;
  camera25dState?: Camera25dState;
  onPatchLayer?: (summary: string, patch: Partial<StageLayer>) => void;
  onEndInlineEdit?: () => void;
}) {
  // Phase 6 (C2a): adjustment layers paint no content; the wrapper grades the below-composite.
  if (layer.kind === 'adjustment') return null;
  const toneColor = layer.kind === 'text' || layer.kind === 'metric' ? resolveLayerTextInk(layer, palette, siblings, doc, beat) : resolveTextLayerColor(layer, palette);

  const inlinePanelStyle: React.CSSProperties = {
    width: '100%',
    background: palette.isDarkStage ? 'rgba(12, 15, 24, 0.95)' : 'rgba(255, 255, 255, 0.96)',
    border: `2px solid ${palette.fgAccent}`,
    borderRadius: '10px',
    padding: '8px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    color: palette.fgPrimary,
    boxShadow: '0 14px 36px rgba(0,0,0,0.45)',
  };

  const inlineInputStyle: React.CSSProperties = {
    width: '100%',
    background: palette.isDarkStage ? 'rgba(255,255,255,0.08)' : 'rgba(11,13,20,0.06)',
    color: palette.fgPrimary,
    border: `1px solid ${palette.cardBorder}`,
    borderRadius: '6px',
    padding: '5px 7px',
    fontSize: '12px',
    outline: 'none',
  };

  if (layer.kind === 'text') {
    const roleKind =
      layer.textRole === 'monoLabel'
        ? 'mono'
        : layer.textRole === 'subtitle' || layer.textRole === 'caption'
        ? 'body'
        : 'display';
    const stack = resolveStageFontStack(doc.typography.archetype, roleKind, doc.brandKit.customFontName);
    const effStack = { ...stack, fontFamily: layer.fontFamilyOverride ?? stack.fontFamily };
    // v0.14.19 (Part 0.2): captions honour the authored size, floored at the
    // shared 44px/3.2mu minimum — the same clamp the export fit applies.
    const fontPx = layer.textRole === 'caption'
      ? Math.max(layer.fontSizeMu * mu, inkCaptionFontFloorPx(mu))
      : layer.fontSizeMu * mu;
    // Phase A (A1): variable font axes resolve once per layer and feed every text site below.
    const axisCss = fontAxisCss(resolveFontAxes(layer), effStack.fontFamily, layer.fontStyleOverride);
    // Milestone B item 6: keyframed extra tracking adds to the archetype spacing.
    const baseLetterSpacing = addLetterSpacingEm(stack.letterSpacing, layer.letterSpacingEm ?? 0);

    if (isEditing) {
      return (
        <textarea
          autoFocus
          defaultValue={layer.text ?? ''}
          rows={Math.max(2, splitStyledTextLines(layer.text ?? '').length + 1)}
          onBlur={(e) => {
            onPatchLayer?.('Edited text inline on canvas', { text: e.target.value });
            onEndInlineEdit?.();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === 'Enter')) {
              e.currentTarget.blur();
            }
            e.stopPropagation();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            width: '100%',
            background: palette.isDarkStage ? 'rgba(10,12,20,0.88)' : 'rgba(255,255,255,0.94)',
            color: toneColor,
            fontFamily: stack.fontFamily,
            fontSize: `${Math.max(12, fontPx)}px`,
            ...axisCss,
            letterSpacing: stack.letterSpacing,
            lineHeight: layer.lineHeight !== undefined ? resolveTextLineHeight(layer, stack.lineHeight) : stack.lineHeight,
            textAlign: layer.align,
            border: `2px solid ${palette.fgAccent}`,
            borderRadius: '8px',
            padding: '6px 8px',
            outline: 'none',
            resize: 'none',
          }}
        />
      );
    }

    if (!layer.text?.trim()) return null;

    const isMarquee =
      layer.entrance === 'marqueeScroll' ||
      layer.loopMotion === 'marqueeLeft' ||
      layer.loopMotion === 'marqueeRight';

    if (isMarquee) {
      const cleanStrip = repairBrokenWordSlash(layer.text ?? '').replace(/\s*\/\s*/g, '  ·  ');
      const dirRight = layer.loopMotion === 'marqueeRight';
      const speed = layer.loopSpeed ?? 1.0;
      const cyclePct = ((localTimeSec * 14 * speed) % 50 + 50) % 50;
      const shiftPct = dirRight ? -50 + cyclePct : -cyclePct;

      return (
        <div
          style={{
            width: '100%',
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            WebkitMaskImage:
              'linear-gradient(90deg, transparent 0%, #000 7%, #000 93%, transparent 100%)',
            maskImage:
              'linear-gradient(90deg, transparent 0%, #000 7%, #000 93%, transparent 100%)',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              width: 'max-content',
              transform: `translate3d(${shiftPct.toFixed(2)}%, 0, 0)`,
              fontFamily: stack.fontFamily,
              fontSize: `${fontPx}px`,
              ...axisCss,
              letterSpacing: stack.letterSpacing,
              lineHeight: layer.lineHeight !== undefined ? resolveTextLineHeight(layer, stack.lineHeight) : 1.2,
              color: toneColor,
              WebkitFontSmoothing: 'antialiased',
            }}
          >
            {[0, 1].map((halfIdx) => (
              <div key={halfIdx} style={{ display: 'inline-flex', alignItems: 'center' }}>
                {[0, 1, 2].map((repIdx) => (
                  <span key={repIdx} style={{ paddingRight: `${Math.max(18, fontPx * 0.85)}px` }}>
                    {renderStyledTextMarkup(cleanStrip, palette.fgAccent, palette.fgPrimary)}
                    <span style={{ opacity: 0.45, marginLeft: `${Math.max(18, fontPx * 0.85)}px` }}>
                      ✦
                    </span>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      );
    }

    const rawText = layer.text ?? '';
    const textWrapMode = (
      layer.lineHeight !== undefined ? 'wrap' : layer.textRole === 'subtitle' || layer.textRole === 'caption' ? 'pretty' : 'balance'
    ) as React.CSSProperties['textWrap'];
    const boxCfg = layer.boxStyle;
    const boxFill = boxCfg
      ? boxCfg.fill || (palette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.06)')
      : undefined;
    const resolvedBoxTextColor = toneColor;
    const frameW = mu * 100 * Math.max(1, aspectRatioValue(doc.format.aspectRatio)); const frameH = mu * 100 / Math.min(1, aspectRatioValue(doc.format.aspectRatio));
    const boxWidth = layer.containerCoordinates === 'local' ? containerStagePosition(layer, siblings, frameW, frameH, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }).width : layer.widthPct / 100 * frameW;
    const boxMeasure = boxCfg ? measureTextBox({ text: rawText, fontSizePx: fontPx, fontWeight: axisCss.fontWeight, fontFamily: effStack.fontFamily, lineHeight: resolveTextLineHeight(layer, stack.lineHeight), maxWidthPx: Math.max(1, boxWidth), paddingXMu: boxCfg.paddingXMu ?? 1.8, paddingYMu: boxCfg.paddingYMu ?? 0.9, mu }) : undefined;
    const boxRadius = boxCfg && boxMeasure ? clampTextBoxRadius(boxCfg.radiusPx, boxMeasure.contentHeightPx + (boxCfg.paddingYMu ?? 0.9) * mu * 2) : undefined;
    const inkCaptionStroke = resolveInkCaptionStroke(layer, mu);
    const baseTextStyle: React.CSSProperties = {
      width: boxCfg && boxCfg.hugContent !== false ? 'fit-content' : '100%',
      boxSizing: 'border-box',
      // v0.14.19 (Part 0.2): captions cap at the shared 920-master-px safe
      // width (box-aware), centred when the cap actually narrows the box.
      maxWidth: layer.textRole === 'caption' ? `${inkCaptionSafeMaxWidthPx(boxWidth, mu * 100)}px` : '100%',
      margin: boxCfg && boxCfg.hugContent !== false
        ? layer.align === 'center'
          ? '0 auto'
          : layer.align === 'right'
          ? '0 0 0 auto'
          : undefined
        : layer.textRole === 'caption' && layer.align === 'center'
        ? '0 auto'
        : undefined,
      fontFamily: effStack.fontFamily,
      fontSize: `${fontPx}px`,
      ...axisCss,
      textTransform: layer.textCaseOverride ?? 'none',
      letterSpacing: baseLetterSpacing,
      lineHeight: resolveTextLineHeight(layer, stack.lineHeight),
      textAlign: layer.align,
      color: resolvedBoxTextColor,
      // Ink-Story-Shorts captions: optional glyph outline, authored at the
      // 1080 master and scaled by mu exactly like the export canvas stroke
      // (shared resolver: 2× authored width so the visible outer stroke —
      // fill paints over the inner half — matches on both hosts).
      ...(inkCaptionStroke && layer.textStrokeHex
        ? {
            WebkitTextStroke: `${inkCaptionStroke.cssWidthPx}px ${layer.textStrokeHex}`,
            paintOrder: 'stroke fill',
          }
        : {}),
      textWrap: textWrapMode,
      overflowWrap: 'normal',
      wordBreak: 'normal',
      WebkitFontSmoothing: 'antialiased',
      ...(boxCfg
        ? {
            background: boxFill,
            borderRadius: `${boxRadius ?? 12}px`,
            padding: `${(boxCfg.paddingYMu ?? 0.9) * mu}px ${(boxCfg.paddingXMu ?? 1.8) * mu}px`,
            border:
              (boxCfg.borderWidthPx ?? 1) > 0
                ? `${boxCfg.borderWidthPx ?? 1}px solid ${boxCfg.borderColor || palette.fgAccent}`
                : undefined,
            backdropFilter:
              (boxCfg.backdropBlurPx ?? 0) > 0 ? `blur(${boxCfg.backdropBlurPx}px)` : undefined,
            WebkitBackdropFilter:
              (boxCfg.backdropBlurPx ?? 0) > 0 ? `blur(${boxCfg.backdropBlurPx}px)` : undefined,
          }
        : {}),
    };

    // Phase B (R2.4): text on a path. Rendered as one positioned glyph per
    // character, so the string follows the curve and rotates with its tangent.
    // Glyph widths are measured in a hidden span using the layer's own font, so
    // the layout matches what the browser will actually paint.
    if (layer.textPathData) {
      const pathText = splitStyledTextLines(rawText).map(stripStyledTextMarkup).join(' ');
      const measureCtx = document.createElement('canvas').getContext('2d');
      const fontShorthand = `${axisCss.fontStyle ?? 'normal'} ${axisCss.fontWeight} ${fontPx}px ${effStack.fontFamily}`;
      if (measureCtx) measureCtx.font = fontShorthand;
      const glyphs = layoutTextOnPath(
        pathText,
        layer.textPathData,
        (char) => (measureCtx ? measureCtx.measureText(char).width : fontPx * 0.55),
        {
          startOffset: layer.textPathStart ?? 0,
          tracking: layer.textPathTracking ?? 0,
          align: layer.textPathAlign ?? 'start',
          flipUpsideDown: layer.textPathFlip !== false,
        }
      );
      const box = parseVectorViewBox(layer.vectorViewBox);
      return (
        <div style={{ position: 'relative', width: '100%', aspectRatio: `${box.width} / ${box.height}` }}>
          <svg
            viewBox={layer.vectorViewBox}
            preserveAspectRatio="none"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}
            role="img"
            aria-label={pathText}
          >
            {glyphs.map((glyph, index) => (
              <text
                key={`${index}-${glyph.char}`}
                x={glyph.x}
                y={glyph.y}
                transform={`rotate(${glyph.angleDeg.toFixed(2)} ${glyph.x} ${glyph.y})`}
                textAnchor="middle"
                dominantBaseline="middle"
                style={{
                  fontFamily: effStack.fontFamily,
                  fontSize: `${fontPx}px`,
                  ...axisCss,
                  // v0.16.04 (W5): text-on-path glyphs carry the same
                  // mu-scaled outer stroke as the plain text surface.
                  ...(inkCaptionStroke && layer.textStrokeHex
                    ? { stroke: layer.textStrokeHex, strokeWidth: inkCaptionStroke.cssWidthPx, paintOrder: 'stroke fill', strokeLinejoin: 'round' }
                    : {}),
                  fill: toneColor,
                }}
              >
                {glyph.char}
              </text>
            ))}
          </svg>
        </div>
      );
    }

    const tRelText = Math.max(0, localTimeSec - layerStartSec(layer));
    const inDurText = Math.max(0.2, layer.entranceDurationSec ?? 0.65);

    // 1. Typewriter Kinetic Reveal (character-by-character typing + blinking styled caret)
    if (isPlaying && (layer.entrance === 'typewriter' || layer.entrance === 'typewriterCursor')) {
      const fullFlat = splitStyledTextLines(rawText).map(stripStyledTextMarkup).map((s) => s.trim()).join('\n');
      const totalChars = Math.max(1, fullFlat.length);
      const charProgress = clamp(tRelText / inDurText, 0, 1);
      const shownCount = Math.floor(charProgress * totalChars);
      const showCursor = charProgress < 0.995 || Math.floor(localTimeSec * 3.2) % 2 === 0;
      const caretGlyph = layer.cursorStyle === 'block' ? '█' : layer.cursorStyle === 'underscore' ? '_' : '|';
      const caretColor = layer.cursorColor || palette.fgAccent;

      return (
        <div style={baseTextStyle}>
          {renderStyledTextMarkup(rawText, palette.fgAccent, palette.fgPrimary, shownCount)}
          {showCursor && (
            <span
              aria-hidden="true"
              style={{
                display: 'inline-block',
                marginLeft: '2px',
                color: caretColor,
                fontWeight: layer.cursorStyle === 'bar' ? 300 : 800,
                fontSize: layer.cursorStyle === 'bar' ? '0.85em' : undefined,
                opacity: charProgress < 0.995 ? 1 : 0.75,
              }}
            >
              {caretGlyph}
            </span>
          )}
        </div>
      );
    }

    // 2. Word-by-Word Staggered Pop / Rise (`wordStagger`) & Focus-Dim (`wordFocusDim`)
    // Milestone B item 6: when `textRangeAnimator` is set, the shared range
    // evaluator drives the units (legacy cascade below is untouched otherwise).
    if (isPlaying && (layer.entrance === 'wordStagger' || layer.entrance === 'wordFocusDim')) {
      const rangeParams = resolveTextRangeParams(layer);
      if (rangeParams) {
        const rangeEval = evaluateTextRange(rawText, rangeParams, tRelText, inDurText);
        return (
          <div style={{ ...baseTextStyle, letterSpacing: addLetterSpacingEm(baseLetterSpacing, rangeEval.letterSpacingEm) }}>
            {renderTextRangeUnits(rangeEval, palette, fontPx, inkCaptionStroke && layer.textStrokeHex ? { cssWidthPx: inkCaptionStroke.cssWidthPx, hex: layer.textStrokeHex } : null)}
          </div>
        );
      }
      const isFocusDim = layer.entrance === 'wordFocusDim';
      const segments = splitStyledTextLines(rawText).map((s) => s.trim());
      const allWords = segments.flatMap((seg) => tokenizeStyledTextLine(seg).filter((token) => !/^\s+$/.test(token.text)));
      const wordCount = Math.max(1, allWords.length);
      let globalWordIdx = 0;

      return (
        <div style={baseTextStyle}>
          {segments.map((seg, sIdx) => (
            <React.Fragment key={sIdx}>
              {tokenizeStyledTextLine(seg).map((token, tokenIdx) => {
                if (/^\s+$/.test(token.text)) {
                  return <React.Fragment key={`${sIdx}-space-${tokenIdx}`}>{token.text}</React.Fragment>;
                }
                const idx = globalWordIdx++;
                const staggerSpan = inDurText * 0.68;
                const syncedStart = layer.wordTimingsSec?.[idx];
                const wordStart = syncedStart !== undefined ? syncedStart : wordCount > 1 ? (idx / (wordCount - 1)) * staggerSpan : 0;
                const wordDur = clamp(inDurText * 0.35, 0.16, 0.42);
                const wp = clamp((tRelText - wordStart) / wordDur, 0, 1);
                const wEase = easeOutQuint(wp);
                const focusOpacity = isFocusDim && wp >= 1 && tRelText > wordStart + wordDur * 1.3 && idx < wordCount - 1 ? 0.38 : wEase;
                return (
                  <span
                    key={`${sIdx}-${tokenIdx}`}
                    style={{
                      display: 'inline-block',
                      opacity: focusOpacity,
                      transform: `translateY(${((1 - wEase) * 14).toFixed(1)}px) scale(${(
                        0.9 +
                        0.1 * wEase
                      ).toFixed(3)})`,
                      filter: wp < 0.98 ? `blur(${((1 - wEase) * 5).toFixed(1)}px)` : undefined,
                      color: token.highlight ? ensureMinContrast(palette.fgPrimary, palette.fgAccent, 4.5) : token.accent ? palette.fgAccent : undefined,
                      textDecoration: token.strikethrough ? 'line-through' : token.underline ? 'underline' : undefined,
                      textDecorationColor: token.underline && !token.strikethrough ? palette.fgAccent : undefined,
                      backgroundColor: token.highlight ? palette.fgAccent : token.selection ? SELECTION_FILL : undefined,
                      boxShadow: token.selection && !token.highlight ? `inset 2px 0 0 ${SELECTION_EDGE}, inset -2px 0 0 ${SELECTION_EDGE}` : undefined,
                      borderRadius: token.highlight ? '0.22em' : token.selection ? '2px' : undefined,
                      padding: token.highlight ? '0.025em 0.14em' : undefined,
                    }}
                  >
                    {token.text}
                  </span>
                );
              })}
              {sIdx < segments.length - 1 && <br />}
            </React.Fragment>
          ))}
        </div>
      );
    }

    // 3. Letter-by-Letter Wave Cascade (`letterWave`)
    // Characters keep their markup kind (accent / underline / highlight) while animating.
    // Milestone B item 6: a `textRangeAnimator` field switches to the shared evaluator.
    if (isPlaying && layer.entrance === 'letterWave') {
      const rangeParams = resolveTextRangeParams(layer);
      if (rangeParams) {
        const rangeEval = evaluateTextRange(rawText, rangeParams, tRelText, inDurText);
        return (
          <div style={{ ...baseTextStyle, letterSpacing: addLetterSpacingEm(baseLetterSpacing, rangeEval.letterSpacingEm) }}>
            {renderTextRangeUnits(rangeEval, palette, fontPx, inkCaptionStroke && layer.textStrokeHex ? { cssWidthPx: inkCaptionStroke.cssWidthPx, hex: layer.textStrokeHex } : null)}
          </div>
        );
      }
      if (tRelText >= inDurText) {
        return <div style={baseTextStyle}>{renderStyledTextMarkup(rawText, palette.fgAccent, palette.fgPrimary)}</div>;
      }
      const styledLines = styledCharLines(rawText);
      const totalChars = Math.max(1, styledLines.reduce((n, ln) => n + ln.length, 0));
      let base = 0;

      return (
        <div style={baseTextStyle}>
          {styledLines.map((ln, li) => {
            const lineBase = base;
            base += ln.length;
            return (
              <React.Fragment key={li}>
                {renderStyledCharRuns(ln, lineBase, palette.fgAccent, palette.fgPrimary, (c, idx, style) => {
                  const charStart = (idx / totalChars) * (inDurText * 0.72);
                  const cp = clamp((tRelText - charStart) / Math.max(0.16, inDurText * 0.38), 0, 1);
                  const ce = easeOutQuint(cp);
                  return (
                    <span
                      key={idx}
                      style={{
                        ...style,
                        display: c.ch === ' ' ? 'inline' : 'inline-block',
                        opacity: ce,
                        transform: c.ch === ' ' ? undefined : `translateY(${((1 - ce) * 16).toFixed(1)}px)`,
                      }}
                    >
                      {c.ch}
                    </span>
                  );
                })}
                {li < styledLines.length - 1 && <br />}
              </React.Fragment>
            );
          })}
        </div>
      );
    }

    // 4. Deterministic Cipher Scramble Decode (`scrambleDecode`) — shared with export.
    if (isPlaying && layer.entrance === 'scrambleDecode') {
      if (tRelText >= inDurText) {
        return <div style={baseTextStyle}>{renderStyledTextMarkup(rawText, palette.fgAccent, palette.fgPrimary)}</div>;
      }
      const decodeProgress = clamp(tRelText / inDurText, 0, 1);
      const tickSeed = Math.floor(localTimeSec * 28);
      const decoded = scrambleDecodeLines(styledCharLines(rawText), decodeProgress, tickSeed);
      let base = 0;

      return (
        <div style={baseTextStyle}>
          {decoded.map((ln, li) => {
            const lineBase = base;
            base += ln.length;
            return (
              <React.Fragment key={li}>
                {renderStyledCharRuns(ln, lineBase, palette.fgAccent, palette.fgPrimary, (c, idx, style) => (
                  <span key={idx} style={style}>
                    {c.ch}
                  </span>
                ))}
                {li < decoded.length - 1 && <br />}
              </React.Fragment>
            );
          })}
        </div>
      );
    }

    // 5. Brand-Accent Highlighter Marker Sweep (`highlightSweep`)
    // The band behind the glyphs is a translucent accent TINT (shared rule in
    // stageContrast.resolveHighlightMarker) — never an ink blend, which read
    // as a dark shadow smear under dark text on light stages.
    if (layer.entrance === 'highlightSweep') {
      const sweepPct = isPlaying ? Math.round(easeOutQuint(clamp(tRelText / inDurText, 0, 1)) * 100) : 100;
      const markerFill = resolveHighlightMarker(palette).cssColor;
      return (
        <div style={baseTextStyle}>
          <span
            style={{
              backgroundImage: `linear-gradient(105deg, transparent 0%, ${markerFill} 6%, ${markerFill} 94%, transparent 100%)`,
              backgroundRepeat: 'no-repeat',
              backgroundSize: `${sweepPct}% 36%`,
              backgroundPosition: '0 88%',
              padding: '0 0.08em',
              borderRadius: '4px',
            }}
          >
            {renderStyledTextMarkup(rawText, palette.fgAccent, palette.fgPrimary)}
          </span>
        </div>
      );
    }

    // Milestone B item 6: standalone range animation rides on any other entrance
    // (including `none`) when `textRangeAnimator` is set.
    if (isPlaying) {
      const rangeParams = resolveTextRangeParams(layer);
      if (rangeParams) {
        const rangeEval = evaluateTextRange(rawText, rangeParams, tRelText, inDurText);
        return (
          <div style={{ ...baseTextStyle, letterSpacing: addLetterSpacingEm(baseLetterSpacing, rangeEval.letterSpacingEm) }}>
            {renderTextRangeUnits(rangeEval, palette, fontPx, inkCaptionStroke && layer.textStrokeHex ? { cssWidthPx: inkCaptionStroke.cssWidthPx, hex: layer.textStrokeHex } : null)}
          </div>
        );
      }
    }

    return (
      <div style={baseTextStyle}>
        {renderStyledTextMarkup(rawText, palette.fgAccent, palette.fgPrimary)}
      </div>
    );
  }

  if (layer.kind === 'metric') {    if (isEditing) {
      return (
        <div
          style={inlinePanelStyle}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <input
            autoFocus
            style={{ ...inlineInputStyle, fontWeight: 700, fontFamily: 'var(--m2m-font-mono)' }}
            value={layer.metricValue ?? ''}
            placeholder="94% or $2.4M"
            onChange={(e) => onPatchLayer?.('Edited metric value on canvas', { metricValue: e.target.value })}
          />
          <input
            style={inlineInputStyle}
            value={layer.metricLabel ?? ''}
            placeholder="Metric label"
            onChange={(e) => onPatchLayer?.('Edited metric label on canvas', { metricLabel: e.target.value })}
          />
          <button
            type="button"
            onClick={() => onEndInlineEdit?.()}
            style={{
              alignSelf: 'flex-end',
              padding: '4px 10px',
              borderRadius: '6px',
              border: 'none',
              background: palette.fgAccent,
              color: '#FFFFFF',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Done
          </button>
        </div>
      );
    }

    const stack = resolveStageFontStack(doc.typography.archetype, 'display', doc.brandKit.customFontName);
    const bodyStack = resolveStageFontStack(doc.typography.archetype, 'body', doc.brandKit.customFontName);
    const valStr = layer.metricValue || '94%';
    const rollU = clamp(localProgress * 1.5, 0, 1);
    const displayVal =
      isPlaying && layer.countUp
        ? formatAnimatedNumber(valStr, easeOutQuint(rollU))
        : valStr;
    const isSlotBlurring = isPlaying && layer.countUp && layer.rollStyle === 'slotBlur' && rollU < 0.96;
    const slotBlurPx = isSlotBlurring ? (1 - rollU / 0.96) * 3.5 : 0;
    const slotJitterY = isSlotBlurring ? Math.sin(localTimeSec * 48) * (1 - rollU) * 3 : 0;
    const metricFontPx = Math.max(16, layer.fontSizeMu * mu);
    const metricFrameW = aspectRatioValue(doc.format.aspectRatio) >= 1 ? mu * 100 * aspectRatioValue(doc.format.aspectRatio) : mu * 100;
    const metricFrameH = aspectRatioValue(doc.format.aspectRatio) >= 1 ? mu * 100 : mu * 100 / aspectRatioValue(doc.format.aspectRatio);
    const metricWidth = layer.containerCoordinates === 'local' ? containerStagePosition(layer, siblings, metricFrameW, metricFrameH, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }).width : layer.widthPct / 100 * metricFrameW;
    const metricGeometry = metricTextGeometry(metricFontPx, layer.metricLabel ? measureTextBox({ text: layer.metricLabel, fontSizePx: 3.1 * mu, fontWeight: 500, fontFamily: bodyStack.fontFamily, lineHeight: 1.2, maxWidthPx: metricWidth, mu }).lineCount : 0, mu);
    return (
      <div style={{ width: '100%', textAlign: layer.align }}>
        <div
          style={{
            fontFamily: stack.fontFamily,
            fontSize: `${metricFontPx}px`,
            fontWeight: 800,
            lineHeight: 0.98,
            letterSpacing: '-0.04em',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap', overflowWrap: 'normal', wordBreak: 'normal',
            color: toneColor,
            filter: slotBlurPx > 0.1 ? `blur(${slotBlurPx.toFixed(1)}px)` : undefined,
            transform: Math.abs(slotJitterY) > 0.1 ? `translateY(${slotJitterY.toFixed(1)}px)` : undefined,
          }}
        >
          {displayVal}
        </div>
        {layer.metricLabel && (
          <div
            style={{
              marginTop: `${metricGeometry.gapPx}px`,
              fontSize: `${mu * 3.1}px`,
              fontFamily: bodyStack.fontFamily, lineHeight: 1.2, overflowWrap: 'normal', wordBreak: 'normal',
              color: resolveLayerTextInk({ ...layer, colorTone: 'secondary', customColor: undefined }, palette, siblings, doc, beat),
              fontWeight: 500,
            }}
          >
            {layer.metricLabel}
          </div>
        )}
      </div>
    );
  }

  if (layer.kind === 'widget') {
    const wk = layer.widgetKind && layer.widgetKind !== 'none' ? layer.widgetKind : 'DualRailEasing';
    if (isEditing) {
      const defaults = getDefaultWidgetData(wk);
      const curData = layer.widgetData ?? defaults;
      const fields = WIDGET_FIELD_CONFIG[wk];
      return (
        <div
          style={inlinePanelStyle}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--m2m-font-sm)', fontWeight: 700, color: palette.fgAccent }}>
            <span>EDIT {wk.toUpperCase()}</span>
            <button
              type="button"
              onClick={() => onEndInlineEdit?.()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '2px 8px',
                borderRadius: '999px',
                border: 'none',
                background: palette.fgAccent,
                color: '#FFF',
                fontSize: 'var(--m2m-font-sm)',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Check size={11} /> Done
            </button>
          </div>

          <input
            style={inlineInputStyle}
            value={layer.widgetTitle ?? ''}
            placeholder="Card Header (optional)"
            onChange={(e) =>
              onPatchLayer?.('Updated widget header on canvas', { widgetTitle: e.target.value || undefined })
            }
          />

          {fields.primaryLabel && (
            <input
              autoFocus
              style={inlineInputStyle}
              value={curData.primaryText ?? defaults.primaryText}
              placeholder={fields.primaryLabel}
              onChange={(e) =>
                onPatchLayer?.('Edited widget text on canvas', {
                  widgetData: { ...defaults, ...curData, primaryText: e.target.value },
                })
              }
            />
          )}

          {fields.secondaryLabel && (
            <input
              style={inlineInputStyle}
              value={curData.secondaryText ?? defaults.secondaryText}
              placeholder={fields.secondaryLabel}
              onChange={(e) =>
                onPatchLayer?.('Edited widget subtext on canvas', {
                  widgetData: { ...defaults, ...curData, secondaryText: e.target.value },
                })
              }
            />
          )}

          {fields.itemsLabel && (
            <textarea
              rows={3}
              style={{ ...inlineInputStyle, fontFamily: 'var(--m2m-font-mono)', resize: 'vertical' }}
              value={(curData.items ?? defaults.items).join('\n')}
              placeholder={fields.itemsLabel}
              onChange={(e) =>
                onPatchLayer?.('Edited widget items on canvas', {
                  widgetData: {
                    ...defaults,
                    ...curData,
                    items: e.target.value.split('\n'),
                  },
                })
              }
            />
          )}

          {fields.valuesLabel && (
            <input
              style={{ ...inlineInputStyle, fontFamily: 'var(--m2m-font-mono)' }}
              defaultValue={(curData.values ?? defaults.values).join(', ')}
              placeholder={fields.valuesLabel}
              onBlur={(e) => {
                const parsed = e.target.value
                  .split(',')
                  .map((s) => parseFloat(s.trim()))
                  .filter((n) => !Number.isNaN(n));
                if (parsed.length > 0) {
                  onPatchLayer?.('Edited widget numbers on canvas', {
                    widgetData: { ...defaults, ...curData, values: parsed },
                  });
                }
              }}
            />
          )}
        </div>
      );
    }

    return (
      <MotionWidgetCard
        kind={wk}
        title={layer.widgetTitle}
        widgetData={layer.widgetData}
        cardChrome={layer.cardChrome ?? 'glass'}
        heightScale={layer.heightScale ?? 1}
        customAccent={layer.colorTone === 'custom' ? layer.customColor : undefined}
        localProgress={localProgress}
        localTimeSec={localTimeSec}
        palette={palette}
        mu={mu}
        aspectRatio={doc.format.aspectRatio}
        widthPct={layer.widthPct}
        typographyArchetype={doc.typography.archetype}
        customFontName={doc.brandKit.customFontName}
        widgetCornerRadius={layer.widgetCornerRadius}
        widgetPadding={layer.widgetPadding}
        widgetBgColor={layer.widgetBgColor}
        widgetBorderColor={layer.widgetBorderColor}
        widgetBorderOpacity={layer.widgetBorderOpacity}
        widgetAreaFill={layer.widgetAreaFill}
        widgetArcSpanDeg={layer.widgetArcSpanDeg}
        frameAsset={resolveFrameAsset(layer.widgetData, siblings)}
      />
    );
  }

  if (layer.kind === 'vector' || layer.kind === 'rig_part') return <VectorGraphic layer={rigPartWithContrastStroke(resolveVectorSymbol(doc, layer))} progress={localProgress} timeSec={localTimeSec} fallbackColor={doc.brandKit?.accent ?? palette.fgAccent} />;
  /* v0.16.1 (Living 2.5D Phase 2): deformable mesh-skinning rigs paint via
     the shared rig evaluator (WebGL pooled ctx, Canvas2D fallback). */
  if (layer.kind === 'rig2d' && layer.meshRig2d) return <Rig2dStageLayerView layer={layer} timeSec={localTimeSec} audioLevel={audioLevel} camera25d={camera25dState} />;
  // Rig anchors/joints are skeleton scaffolding: never painted (posed via children).
  if (layer.kind === 'rig_anchor' || layer.kind === 'rig_joint') return null;

  if (layer.kind === 'icon') {
    const icon = resolveIconSlug(layer.iconSlug);
    if (icon.kind === 'glyph') {
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}>
          <path d={icon.d} fill="none" stroke={toneColor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: `${mu * 0.6}px ${mu * 1.1}px`,
          borderRadius: '999px',
          border: `1px solid ${toneColor}`,
          color: toneColor,
          fontWeight: 800,
          fontSize: `${Math.max(10, mu * 2)}px`,
          letterSpacing: '0.04em',
          whiteSpace: 'nowrap',
        }}
      >
        {icon.text}
      </div>
    );
  }

  if (layer.kind === 'duplicator') {
    const pathCtx = duplicatorPathContext(layer, siblings);
    const poses = duplicatorPoses(layer, localTimeSec, pathCtx?.samples, pathCtx?.bounds);
    const itemPct = clamp(layer.duplicatorItemSizePct ?? 7, 1, 20);
    return (
      <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1' }}>
        {poses.map((pose) => {
          const item = duplicatorItemAt(layer, pose.index);
          const icon = item?.icon ? resolveIconSlug(item.icon) : undefined;
          const chipColor = item?.color ?? toneColor;
          const chipBg = item?.bg ?? palette.cardBg;
          return (
            <div
              key={pose.index}
              style={{
                position: 'absolute',
                left: `${(pose.nx + 0.5) * 100}%`,
                top: `${(pose.ny + 0.5) * 100}%`,
                width: `${itemPct}%`,
                aspectRatio: '1 / 1',
                transform: `translate(-50%, -50%) scale(${pose.scale.toFixed(3)})${pose.angleDeg !== undefined ? ` rotate(${pose.angleDeg.toFixed(1)}deg)` : ''}`,
                opacity: pose.opacity,
                filter: pose.blurFactor > 0.001 ? `blur(${(pose.blurFactor * 100 * 0.18).toFixed(2)}px)` : undefined,
                zIndex: Math.round(pose.depth * 100),
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '24%',
                background: chipBg,
                border: `1px solid ${palette.cardBorder}`,
                color: chipColor,
                fontWeight: 700,
                fontSize: `${Math.max(8, mu * 1.5)}px`,
                overflow: 'hidden',
              }}
            >
              {icon && icon.kind === 'glyph' ? (
                <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: '60%', height: '60%' }}>
                  <path d={icon.d} fill="none" stroke={chipColor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : item?.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.label || ''}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                <span style={{ padding: '0 4%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {icon?.kind === 'badge' ? icon.text : item?.label ?? ''}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  if (layer.kind === 'cursor') {
    const ripple = cursorClickProgress(layer, localTimeSec);
    const choreo = cursorChoreographyPoseAt(layer, localTimeSec);
    const showLabel = choreo && layer.cursorChoreography?.labelVisible !== false && (choreo.label || choreo.keys);
    const dotStyle = layer.cursorChoreography?.style === 'dot';
    return (
      <div style={{ position: 'relative', width: `${mu * 4}px`, height: `${mu * 4}px` }}>
        {ripple > 0 && ripple < 1 && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: `${mu * 4}px`,
              height: `${mu * 4}px`,
              borderRadius: '999px',
              border: `2px solid ${toneColor}`,
              transform: `translate(-50%, -50%) scale(${(0.4 + ripple * 1.2).toFixed(3)})`,
              opacity: 1 - ripple,
            }}
          />
        )}
        {dotStyle ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: '25%',
              borderRadius: '50%',
              background: toneColor,
              border: `2px solid ${palette.isDarkStage ? '#000000' : '#FFFFFF'}`,
              boxShadow: '0 2px 4px rgba(0,0,0,0.35)',
            }}
          />
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.35))' }}>
            <path d="M3 2l16 8-7 2-3 7z" fill={toneColor} stroke={palette.isDarkStage ? '#000000' : '#FFFFFF'} strokeWidth={1.2} strokeLinejoin="round" />
          </svg>
        )}
        {showLabel && (
          <div
            style={{
              position: 'absolute',
              left: '100%',
              top: '60%',
              marginLeft: `${mu * 0.8}px`,
              display: 'flex',
              alignItems: 'center',
              gap: `${mu * 0.6}px`,
              whiteSpace: 'nowrap',
              // Phase B (Bug 4): accent pill, WCAG-checked ink (overridable via cursorChoreography label colors).
              background: layer.cursorChoreography?.labelBgColor ?? palette.fgAccent,
              border: `1px solid ${layer.cursorChoreography?.labelBgColor ?? palette.fgAccent}`,
              borderRadius: `${mu * 1}px`,
              padding: `${mu * 0.4}px ${mu * 0.9}px`,
              fontSize: `${Math.max(10, mu * 1.9)}px`,
              fontWeight: 600,
              color: layer.cursorChoreography?.labelTextColor ?? pickReadableInk(layer.cursorChoreography?.labelBgColor ?? palette.fgAccent, '#FFFFFF', '#111111'),
              boxShadow: palette.isDarkStage ? '0 8px 24px rgba(0,0,0,0.45)' : '0 6px 18px rgba(12,16,28,0.12)',
            }}
          >
            {choreo.label && <span>{choreo.label}</span>}
            {choreo.keys && (
              <kbd
                style={{
                  fontFamily: 'var(--m2m-font-mono)',
                  fontSize: '0.85em',
                  background: palette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(11,13,20,0.08)',
                  border: `1px solid ${palette.cardBorder}`,
                  borderBottomWidth: '2px',
                  borderRadius: '4px',
                  padding: '0 4px',
                  color: 'inherit',
                }}
              >
                {choreo.keys}
              </kbd>
            )}
          </div>
        )}
      </div>
    );
  }

  if (layer.kind === 'connector') {
    const phase = connectorPulsePhase(localTimeSec);
    const h = clamp(layer.connectorWidthPx ?? 3, 1, 12) * (mu / 8);
    return (
      <div
        style={{
          width: '100%',
          height: `${h}px`,
          borderRadius: '999px',
          background: layer.connectorPulse === false
            ? toneColor
            : `linear-gradient(90deg, ${toneColor}55 0%, ${toneColor} 50%, ${toneColor}55 100%)`,
          backgroundSize: '200% 100%',
          backgroundPosition: `${((1 - phase) * 200 - 100).toFixed(1)}% 0`,
        }}
      />
    );
  }

  if (layer.kind === 'shape') {
    const sk = layer.shapeKind ?? 'pillLine';
    const hMul = clamp(layer.heightScale ?? 1, HEIGHT_SCALE_RANGE.min, HEIGHT_SCALE_RANGE.max);
    if (sk === 'pillLine') {
      return (
        <div
          style={{
            width: '100%',
            height: `${mu * 1.15 * hMul}px`,
            borderRadius: '999px',
            background: toneColor,
          }}
        />
      );
    }
    if (sk === 'circleOrb') {
      const d = mu * 16 * hMul;
      const orbTone = layer.colorTone === 'primary' ? palette.fgAccent : toneColor;
      return (
        <div
          style={{
            width: `${d}px`,
            height: `${d}px`,
            margin: '0 auto',
            borderRadius: '50%',
            background:
              layer.fillMode === 'outline'
                ? 'transparent'
                : `radial-gradient(circle at 32% 28%, ${orbTone}55, ${orbTone}14 68%, transparent 100%)`,
            border: `2px solid ${orbTone}99`,
            boxShadow: `0 0 28px ${orbTone}33, inset 0 0 18px ${orbTone}26`,
            backdropFilter: 'blur(6px)',
          }}
        />
      );
    }
    if (sk === 'arrowRight') {
      return (
        <svg viewBox="0 0 120 36" style={{ width: '100%', height: `${mu * 6 * hMul}px`, overflow: 'visible' }}>
          <line x1="4" y1="18" x2="104" y2="18" stroke={toneColor} strokeWidth="4" strokeLinecap="round" />
          <polyline
            points="90,6 108,18 90,30"
            fill="none"
            stroke={toneColor}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }
    if (sk === 'crosshair') {
      const sz = mu * 8 * hMul;
      return (
        <svg viewBox="0 0 40 40" style={{ width: `${sz}px`, height: `${sz}px`, display: 'block', margin: '0 auto' }}>
          <circle cx="20" cy="20" r="14" fill="none" stroke={toneColor} strokeWidth="2" />
          <line x1="20" y1="2" x2="20" y2="38" stroke={toneColor} strokeWidth="2" />
          <line x1="2" y1="20" x2="38" y2="20" stroke={toneColor} strokeWidth="2" />
        </svg>
      );
    }
    if (sk === 'particleBurst') {
      const ratio = aspectRatioValue(doc.format.aspectRatio);
      const frameW = ratio >= 1 ? mu * 100 * ratio : mu * 100;
      const boxW = particle2dUsesCustomGeometry(layer.particleConfig) ? Math.max(1, layer.widthPct / 100 * frameW) : mu * 22;
      const boxH = mu * 22 * hMul;
      const dur = beatDurationSec ?? (localProgress > 0.001 ? localTimeSec / localProgress : 4);
      const particles = computeParticles2D(layer, localTimeSec, dur, boxW, boxH);
      const accent = palette.fgAccent;
      return (
        <svg
          viewBox={`${-boxW / 2} ${-boxH / 2} ${boxW} ${boxH}`}
          style={{ width: '100%', height: `${boxH}px`, overflow: 'visible', pointerEvents: 'none' }}
        >
          {particles.map((p, idx) => {
            const fill = p.color ?? (p.useAccent ? accent : toneColor);
            const geometry = particle2dGlyphGeometry(p);
            if (p.glyph === 'rect') {
              return (
                <rect
                  key={idx}
                  x={-geometry.width / 2}
                  y={-geometry.height / 2}
                  width={geometry.width}
                  height={geometry.height}
                  rx={geometry.radius}
                  fill={fill}
                  opacity={p.opacity}
                  transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) rotate(${p.rotDeg.toFixed(1)})`}
                />
              );
            }
            if (p.glyph === 'streak') {
              return (
                <line
                  key={idx}
                  x1={-geometry.length / 2}
                  y1={0}
                  x2={geometry.length / 2}
                  y2={0}
                  stroke={fill}
                  strokeWidth={geometry.thickness}
                  strokeLinecap={geometry.lineCap}
                  opacity={p.opacity}
                  transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) rotate(${p.rotDeg.toFixed(1)})`}
                />
              );
            }
            return (
              <circle
                key={idx}
                cx={p.x.toFixed(1)}
                cy={p.y.toFixed(1)}
                r={p.r.toFixed(2)}
                fill={fill}
                opacity={p.opacity}
              />
            );
          })}
        </svg>
      );
    }
    return (
      <div
        style={{
          width: '100%',
          minHeight: `${mu * SHAPE_NATIVE_MU * hMul}px`,
          borderRadius: `${mu * 2.4}px`,
          background:
            layer.fillMode === 'solid'
              ? `${toneColor}22`
              : layer.fillMode === 'glass'
              ? palette.cardBg
              : 'transparent',
          border: `2px solid ${toneColor}`,
          backdropFilter: layer.fillMode === 'glass' ? 'blur(10px)' : undefined,
        }}
      />
    );
  }

  if (layer.kind === 'logo') {
    const rawLogoSrc = layer.logoDataUrl || doc.brandKit.customLogoDataUrl;
    // Gate G2: refs render the caption placeholder box until hydration lands.
    const src = rawLogoSrc && !rawLogoSrc.startsWith('asset://') ? rawLogoSrc : undefined;
    const hMul = clamp(layer.heightScale ?? 1, 0.1, 2.8);
    return (
      <div style={{ display: 'flex', width: '100%', flexDirection: 'column', alignItems: 'center', gap: layer.logoCaption ? '6px' : 0 }}>
        {src ? (
          <img
            src={src}
            alt={layer.logoCaption || doc.brandKit.name || 'Brand Logo'}
            onLoad={(event) => { const img = event.currentTarget; const ratio = img.naturalWidth / Math.max(1, img.naturalHeight); if (!layer.logoAspectRatio && Number.isFinite(ratio)) onPatchLayer?.('Measured uploaded image aspect ratio', { logoAspectRatio: Number(ratio.toFixed(4)) }); }}
            style={{ display: 'block', width: '100%', height: 'auto', aspectRatio: layer.logoAspectRatio ? String(layer.logoAspectRatio) : 'auto', objectFit: 'contain', transform: hMul !== 1 ? `scaleY(${hMul})` : undefined }}
          />
        ) : (
          <div
            style={{
              padding: `${mu * 2 * hMul}px ${mu * 2.6}px`,
              borderRadius: '10px',
              border: `1.5px dashed ${palette.fgAccent}`,
              color: palette.fgSecondary,
              fontSize: `${mu * 2.6}px`,
              textAlign: 'center',
            }}
          >
            Upload Your Logo in Style Tab
          </div>
        )}
        {layer.logoCaption && (
          <span style={{ fontSize: `${mu * 2.8}px`, fontWeight: 600, color: palette.fgPrimary }}>
            {layer.logoCaption}
          </span>
        )}
      </div>
    );
  }

  if (layer.kind === 'media') {
    const hMul = clamp(layer.heightScale ?? 1, 0.1, 3.0);
    const shape = layer.mediaShape ?? 'rounded';
    const aspect = resolveMediaAspectRatio(layer.mediaAspectRatio, shape, hMul);
    const clipCss = resolveMediaClipCss(shape, layer.mediaCornerRadius ?? 16, layer.mediaClipPathData);
    const clipStyle: React.CSSProperties = {
      width: '100%',
      aspectRatio: String(aspect),
      borderRadius: clipCss.borderRadius,
      clipPath: clipCss.clipPath,
      overflow: 'hidden',
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    };
    const mediaUrl = (layer.mediaUrl ?? '').trim();
    const kind = layer.mediaKind ?? 'placeholder';
    // Gate G2: `asset://` refs stream in after mount — show the clean
    // placeholder box (never a broken-image icon) until the blob lands.
    if (!mediaUrl || kind === 'placeholder' || mediaUrl.startsWith('asset://')) {
      return (
        <div
          style={{
            ...clipStyle,
            border: `1.75px dashed ${palette.fgAccent}`,
            background: palette.isDarkStage ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)',
            color: palette.fgSecondary,
            flexDirection: 'column',
            gap: '6px',
            padding: `${mu * 1.6}px`,
            textAlign: 'center',
          }}
        >
          <span style={{ fontSize: `${Math.max(10, mu * 2.5)}px`, fontWeight: 700, color: palette.fgPrimary }}>
            {layer.placeholderLabel || 'Media Placeholder'}
          </span>
          <span style={{ fontSize: `${Math.max(9, mu * 2.0)}px`, opacity: 0.78 }}>
            Drop image, GIF, video, or URL in Placeholders
          </span>
        </div>
      );
    }
    const fit = layer.mediaFit ?? 'cover';
    const zoom = clamp(layer.mediaZoom ?? 1, 0.5, 3);
    const ox = clamp(layer.mediaOffsetX ?? 0, -50, 50);
    const oy = clamp(layer.mediaOffsetY ?? 0, -50, 50);
    const mediaPos = `${50 + ox}% ${50 + oy}%`;
    const mediaStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      objectFit: fit,
      objectPosition: mediaPos,
      transform: zoom !== 1 ? `scale(${zoom})` : undefined,
      transformOrigin: mediaPos,
      display: 'block',
    };
    if (kind === 'video') {
      const targetSec = Math.max(0, localTimeSec * (layer.mediaPlaybackRate ?? 1) + (layer.mediaTrimStartSec ?? 0));
      return (
        <div style={clipStyle}>
          <video
            src={mediaUrl}
            muted={layer.mediaMuted ?? true}
            loop={layer.mediaLoop ?? true}
            playsInline
            draggable={false}
            autoPlay={isPlaying}
            ref={(el) => {
              if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
              const desired = (layer.mediaLoop ?? true) ? targetSec % el.duration : Math.min(el.duration, targetSec);
              if (Math.abs(el.currentTime - desired) > 0.12) {
                try { el.currentTime = desired; } catch { /* ignore seek before metadata */ }
              }
            }}
            style={mediaStyle}
          />
        </div>
      );
    }
    return (
      <div style={clipStyle}>
        <img
          src={mediaUrl}
          alt={layer.placeholderLabel || layer.name || 'Media'}
          draggable={false}
          style={{ ...mediaStyle, userSelect: 'none' }}
        />
      </div>
    );
  }

  if (layer.kind === 'model3d') {
    const hMul = clamp(layer.heightScale ?? 1, 0.1, 2.8);
    if (webGlActive && (!editorCanvas || model3dHasRenderableSource(layer))) {
      return (
        <div
          style={{
            width: '100%',
            height: `${mu * 22 * hMul}px`,
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* v0.14.6: subtle compiling state while the worker first builds the script. */}
          {editorCanvas && layer.assembly3d === 'ParametricScript3D' && (
            <ParametricCompilingChip script={layer.parametricScript3d ?? ''} />
          )}
        </div>
      );
    }

    // v0.14.6: ParametricScript3D NEVER shows the GLB-upload placeholder —
    // only a lightweight compiling/error state until the Worker answers.
    if (layer.assembly3d === 'ParametricScript3D') {
      return (
        <div
          data-m2m-model-placeholder={editorCanvas ? 'parametric' : undefined}
          aria-label="Parametric 3D model"
          style={{
            width: '100%',
            height: `${mu * 20 * hMul}px`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: `${mu * 1.2}px`,
          }}
        >
          <ParametricCompilingChip script={layer.parametricScript3d ?? ''} />
        </div>
      );
    }

    // v0.14.6: the dashed upload slot is strictly for a CustomGlb with no
    // uploaded bytes — procedural assemblies never ask the human to upload.
    if (layer.assembly3d !== 'CustomGlb') {
      return (
        <div
          data-m2m-model-placeholder={editorCanvas ? 'procedural' : undefined}
          aria-label="Procedural 3D model"
          style={{
            width: '100%',
            height: `${mu * 20 * hMul}px`,
            borderRadius: `${mu * 1.2}px`,
          }}
        />
      );
    }

    // Thumbnails stay lightweight; the editor also shows this truthful slot when no model source exists.
    return (
      <div
        data-m2m-model-placeholder={editorCanvas ? (layer.glbDataUrl ? 'uploaded' : 'missing') : undefined}
        aria-label={layer.glbDataUrl ? 'Human-uploaded 3D model' : 'No 3D model uploaded'}
        style={{
          width: '100%',
          height: `${mu * 20 * hMul}px`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: `1px dashed ${palette.cardBorder}`,
          borderRadius: `${mu * 1.2}px`,
          color: palette.fgSecondary,
          fontSize: `${mu * 2.2}px`,
          letterSpacing: '0.08em',
        }}
      >
        {layer.glbDataUrl ? 'UPLOADED 3D MODEL' : 'UPLOAD A GLB MODEL'}
      </div>
    );
  }

  return null;
}

export const StageViewport: React.FC<StageViewportProps> = ({ compact = false, readOnly = false }) => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const voiceProviderId = useStudioStore((s) => s.byok.providerId);
  const voiceModel = useStudioStore((s) => s.byok.model);
  const agentPreviewDoc = useStudioStore((s) => s.agentPreviewDoc);
  const agentStageTransaction = useStudioStore((s) => s.agentStageTransaction);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const selectedLayerIds = useStudioStore((s) => s.selectedLayerIds);
  const isMultiSelectMode = useStudioStore((s) => s.isMultiSelectMode);
  const setMultiSelectMode = useStudioStore((s) => s.setMultiSelectMode);
  const editingLayerId = useStudioStore((s) => s.editingLayerId);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const currentTimeSec = useStudioStore((s) => s.currentTimeSec);
  const stageTimeExplicit = useStudioStore((s) => s.stageTimeExplicit);
  const safeZoneOverlay = useStudioStore((s) => s.safeZoneOverlay);
  const isOrbitMode = useStudioStore((s) => s.isOrbitMode);
  const vectorMode = useStudioStore((s) => s.vectorMode);
  const vectorTool = useStudioStore((s) => s.vectorTool);
  const vectorContinueLayerId = useStudioStore((s) => s.vectorContinueLayerId);
  const setOrbitMode = useStudioStore((s) => s.setOrbitMode);

  const selectLayer = useStudioStore((s) => s.selectLayer);
  const selectAllSceneLayers = useStudioStore((s) => s.selectAllSceneLayers);
  const centralizeSelectedLayers = useStudioStore((s) => s.centralizeSelectedLayers);
  const setEditingLayerId = useStudioStore((s) => s.setEditingLayerId);
  const addLayerToSelectedBeat = useStudioStore((s) => s.addLayerToSelectedBeat);
  const updateSelectedLayer = useStudioStore((s) => s.updateSelectedLayer);
  const beginLayerDrag = useStudioStore((s) => s.beginLayerDrag);
  const updateLayerLive = useStudioStore((s) => s.updateLayerLive);
  const updateLayersLive = useStudioStore((s) => s.updateLayersLive);
  const commitLayerDrag = useStudioStore((s) => s.commitLayerDrag);
  const duplicateSelectedLayer = useStudioStore((s) => s.duplicateSelectedLayer);
  const deleteSelectedLayer = useStudioStore((s) => s.deleteSelectedLayer);
  const togglePlaying = useStudioStore((s) => s.togglePlaying);
  const seekTo = useStudioStore((s) => s.seekTo);
  const advancePlayhead = useStudioStore((s) => s.advancePlayhead);
  /** G4: needle denominator — totalDuration is computed below the doc guard. */
  const totalDurRef = useRef(0);
  /** v0.16.04 (W6): Stage 2.5D telemetry sampler state (effect below). */
  const stage25dBeatRef = useRef<string | null>(null);
  const stage25dLastPushRef = useRef(0);
  const stage25dSizeRef = useRef({ w: 0, h: 0 });
  const setSafeZoneOverlay = useStudioStore((s) => s.setSafeZoneOverlay);
  const setInspectorTab = useStudioStore((s) => s.setInspectorTab);
  const setMobileTab = useStudioStore((s) => s.setMobileTab);
  const setMobileSheetSnap = useStudioStore((s) => s.setMobileSheetSnap);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const recordRenderDiagnostic = useStudioStore((s) => s.recordRenderDiagnostic);
  /** Wave 3C: partIds already reported by the `clearance()` linter (dedupe). */
  const collisionLoggedRef = useRef<Set<string>>(new Set());
  const motionPreview = useStudioStore((s) => s.motionPreview);
  const applyBeatChoreographyStagger = useStudioStore((s) => s.applyBeatChoreographyStagger);

  const stageWellRef = useRef<HTMLDivElement | null>(null);
  const stageCanvasRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 340, h: 604 });
  const [fullscreenPreview, setFullscreenPreview] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{ x50: boolean; y50: boolean }>({ x50: false, y50: false });
  /* Milestone B (Phase 5 item 10): magnetic sibling guides + Alt distance HUD (preview-only). */
  const [smartSnap, setSmartSnap] = useState<{ guides: GuideLine[]; distances: GuideDistance[]; alt: boolean }>({
    guides: [],
    distances: [],
    alt: false,
  });

  useEffect(() => {
    if (!fullscreenPreview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreenPreview(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreenPreview]);
  const [gpuMs, setGpuMs] = useState<number | null>(null);
  const orbitDragRef = useRef<{
    startX: number;
    startY: number;
    pitch0: number;
    yaw0: number;
    beatId: string;
  } | null>(null);

  // Active 60fps pointer drag state (supports single/multi group move + 4-corner scale + 4-edge stretch!)
  const dragStateRef = useRef<{
    mode: 'move' | HandleDirection;
    beatId: string;
    layerId: string;
    groupMembers?: Array<{ id: string; startX: number; startY: number; startScale: number; startWidthPct: number; startHeightScale: number }>;
    clickedMemberOfMulti?: boolean;
    groupCenterX?: number;
    groupCenterY?: number;
    startClientX: number;
    startClientY: number;
    centerClientX: number;
    centerClientY: number;
    startRadiusPx: number;
    startX: number;
    startY: number;
    startWidthPct: number;
    startHeightScale: number;
    startScale: number;
    startBoxWidthPct?: number;
    startBoxHeightPct?: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isPlaying && !motionPreview) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (isPlaying) {
        // G4: advance the external clock; store sync is throttled (~12 Hz) and
        // the timeline needle is painted straight to the DOM — zero 60 Hz
        // React setState during playback.
        advancePlayhead(dt);
        const needleTotal = totalDurRef.current;
        if (needleTotal > 0) {
          paintPlayheadNeedle(Math.min(100, (playhead.timeSec / needleTotal) * 100));
        }
        rafId = requestAnimationFrame(tick);
      } else if (motionPreview) {
        const nextT = useStudioStore.getState().currentTimeSec + dt;
        if (nextT >= motionPreview.endSec) {
          useStudioStore.getState().clearMotionPreview();
          return;
        }
        useStudioStore.setState({ currentTimeSec: nextT });
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, motionPreview, advancePlayhead]);

  // v0.16.04 (W6): release pooled 2.5D GPU objects on unmount; project
  // switches additionally destroy the whole pool from the store.
  useEffect(() => () => {
    disposeSharedRig2dWebGLRenderer();
  }, []);

  // v0.16.05 (P2): beat-surface prewarm. The store dispatches
  // `m2m:prewarm-beat` 250ms before a playback cut, but only the 3D stage
  // consumed it — mesh-gradient tiles, boil paths, brush grain and rig
  // textures initialized on first mount and hitched the cut for seconds.
  // Consume the event as a final sweep, and warm the NEXT beat across the
  // current beat (time-sliced idle fills) whenever the active beat/doc
  // changes, so the cut paints from warm caches.
  const prewarmCancelRef = useRef<(() => void) | null>(null);
  const prewarmBeatRef = useRef<string>('');
  const prewarmDocRef = useRef<unknown>(null);
  useEffect(() => {
    const onPrewarm = (event: Event) => {
      const beatId = (event as CustomEvent<{ beatId?: string }>).detail?.beatId;
      const docNow = useStudioStore.getState().activeProject?.doc;
      if (!beatId || !docNow) return;
      prewarmCancelRef.current?.();
      prewarmCancelRef.current = scheduleBeatSurfacePrewarm(docNow, beatId);
    };
    window.addEventListener('m2m:prewarm-beat', onPrewarm);
    return () => {
      window.removeEventListener('m2m:prewarm-beat', onPrewarm);
      prewarmCancelRef.current?.();
      prewarmCancelRef.current = null;
    };
  }, []);
  useEffect(() => {
    const state = useStudioStore.getState();
    const docNow = state.activeProject?.doc;
    if (!docNow) return;
    const beatId = state.selectedBeatId ?? docNow.beats[0]?.id;
    if (!beatId) return;
    if (prewarmBeatRef.current === beatId && prewarmDocRef.current === docNow) return;
    prewarmBeatRef.current = beatId;
    prewarmDocRef.current = docNow;
    const idx = docNow.beats.findIndex((b) => b.id === beatId);
    const next = docNow.beats[idx + 1] ?? (docNow.format.seamlessLoop ? docNow.beats[0] : undefined);
    if (!next || next.id === beatId) return;
    prewarmCancelRef.current?.();
    prewarmCancelRef.current = scheduleBeatSurfacePrewarm(docNow, next.id);
  });

  // v0.16.04 (W6): sample live-Stage 2.5D compositor telemetry into
  // renderDiagnostics so 2.5D-only projects export non-empty diagnostics
  // (previously only the Three.js volumetric stage pushed entries).
  // Runs every commit but pushes at most once per 2s per beat — and once
  // immediately on beat change — deriving counts from the beat at the
  // live playhead clock.
  useEffect(() => {
    const state = useStudioStore.getState();
    const proj = state.activeProject;
    if (!proj) return;
    const doc = proj.doc;
    const t = playhead.timeSec || state.currentTimeSec;
    let acc = 0;
    let beat = doc.beats[0];
    for (const b of doc.beats) {
      if (t >= acc && t < acc + b.durationSec) { beat = b; break; }
      acc += b.durationSec;
    }
    if (!beat) return;
    const passes = (beat.lighting2d ?? []).filter((p) => p.enabled);
    const rigParts = beat.layers.reduce((n, l) => n + (l.kind === 'rig2d' ? (l.meshRig2d?.parts.length ?? 0) : 0), 0);
    const hasMesh = beat.layers.some(
      (l) =>
        l.vectorFill?.kind === 'meshGradient' ||
        (l.vectorFills?.some((f) => f.kind === 'meshGradient') ?? false) ||
        (l.vectorStrokes?.some((s) => s.kind === 'meshGradient') ?? false),
    );
    const uses25d = rigParts > 0 || passes.length > 0 || hasMesh || Boolean(beat.camera?.camera2dParallax?.enabled || beat.camera?.dof2d?.enabled);
    if (!uses25d) {
      stage25dBeatRef.current = beat.id;
      return;
    }
    const nowMs = performance.now();
    const beatChanged = stage25dBeatRef.current !== beat.id;
    const windowMs = stage25dLastPushRef.current > 0 ? nowMs - stage25dLastPushRef.current : 0;
    if (!beatChanged && windowMs < 2000) return;
    stage25dBeatRef.current = beat.id;
    stage25dLastPushRef.current = nowMs;
    // v0.16.07: include rig-renderer GPU bytes (part textures + FBOs) —
    // the pool counter alone read 0 while WebGL painted every frame.
    const gpu = (peekCompositor25dPool()?.stats().gpuTextureMemMB ?? 0) + (peekRig2dWebGLRenderer()?.textureMemoryMB() ?? 0);
    const snap = peekStage25dSnapshot(gpu, passes.length);
    const stats = peekStage25dFrameStats();
    const size = stage25dSizeRef.current;
    recordRenderDiagnostic({
      at: Date.now(),
      kind: 'compositor25d_telemetry',
      fps: doc.format.fps ?? 30,
      resolution: size.w > 0 ? `${Math.round(size.w)}x${Math.round(size.h)}` : 'stage',
      durationMs: Math.round(windowMs),
      warnings: [],
      frameTimeMs: snap?.frame25dMs ?? stats?.meanMs,
      frameP50Ms: stats?.p50Ms,
      frameP95Ms: stats?.p95Ms,
      frameMaxMs: stats?.maxMs,
      compositor25d: snap ?? {
        rig2dParts: rigParts,
        gpuTextureMemMB: gpu,
        lighting2dPasses: passes.length,
        frame25dMs: stats?.meanMs ?? 0,
      },
    });
  });

  const sourceDoc = agentPreviewDoc ?? activeProject?.doc;
  // Pack v1 (v0.14.23): hydrate assetRef layers against the installed-pack
  // registry before any rendering derivation. Docs without assetRefs return
  // the identical object (zero behavior change); unresolved refs become
  // deterministic Smart Placeholders and hydrate live on pack import.
  const packRegistry = useInstalledPackRegistry();
  const doc = useMemo(
    () => sourceDoc ? hydrateDocForRender(syncMeasuredVoiceoverTiming(sourceDoc), packRegistry, { binariesForPack: getPackBinaries }).doc : undefined,
    [sourceDoc, packRegistry],
  );
  const dims = useMemo(
    () => (doc ? resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier) : { width: 1080, height: 1920 }),
    [doc]
  );

  useEffect(() => {
    if (doc?.brandKit.customFontName && doc?.brandKit.customFontDataUrl) {
      void ensureCustomFontLoaded(doc.brandKit.customFontName, doc.brandKit.customFontDataUrl);
    }
  }, [doc?.brandKit.customFontName, doc?.brandKit.customFontDataUrl]);

  useEffect(() => {
    const el = stageWellRef.current;
    if (!el) return;
    const computeFit = () => {
      const rect = el.getBoundingClientRect();
      setStageSize(fitStageFrame(rect.width, rect.height, dims.width / dims.height, compact));
    };
    computeFit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(computeFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dims.width, dims.height, compact]);

  useLiveStudioAudioSync(doc, isPlaying, currentTimeSec, (peaks) => {
    useStudioStore.getState().setLiveWaveformPeaks(peaks);
  });

  // Automatic background Studio Neural voiceover synthesizer whenever `voiceoverEnabled` is ON
  // and any beat has missing or stale neural audio (e.g. after switching template, voice, speed, or script!)
  const voAutoSynthBusyRef = useRef(false);
  const voGenerationRef = useRef(0);
  const voQueuedRef = useRef(false);
  const voRetryRef = useRef({ key: '', attempts: 0 });
  const [voWake, setVoWake] = useState(0);
  const voDesiredSig = useMemo(() => {
    if (!doc || !doc.audio.voiceoverEnabled || doc.audio.ttsEngine === 'browserSystem') {
      return '';
    }
    return doc.beats
      .map((b) =>
        sanitizeNarrationLine(b.voiceoverLine)
          ? `${b.id}:${voiceoverClipSignature(doc, b)}:${b.voiceoverAudioDataUrl ? b.voiceoverClipSig ?? 'custom' : 'missing'}`
          : ''
      )
      .join('||');
  }, [doc]);

  useEffect(() => {
    if (
      !voDesiredSig || agentStageTransaction ||
      typeof window === 'undefined' ||
      /jsdom/i.test(navigator.userAgent || '')
    ) {
      return;
    }
    const latest = useStudioStore.getState().activeProject?.doc;
    if (!latest || !latest.audio.voiceoverEnabled) return;

    const remaining = remainingVoiceoverBeatIds(latest);
    if (!remaining.length) {
      voRetryRef.current = { key: '', attempts: 0 };
      const timed = syncMeasuredVoiceoverTiming(latest);
      if (timed !== latest) useStudioStore.getState().mutateDoc('stage_sync_measured_vo_timing', 'Matched measured voiceover timing to unlocked beats', () => timed, 'system');
      return;
    }
    const remainingKey = JSON.stringify([activeProject?.id, voiceProviderId, voiceModel, latest.audio.ttsEngine, latest.audio.ttsVoice, latest.audio.voiceRate, latest.audio.voicePitch, latest.audio.voiceStyle, remaining.map((id) => { const beat = latest.beats.find((item) => item.id === id)!; return [id, voiceoverClipSignature(latest, beat)]; })]);
    if (voRetryRef.current.key !== remainingKey) voRetryRef.current = { key: remainingKey, attempts: 0 };
    if (voAutoSynthBusyRef.current) { voQueuedRef.current = true; return; }
    if (voRetryRef.current.attempts >= 2) return;

    let cancelled = false;
    const generation = ++voGenerationRef.current;
    let retryTimer: number | undefined;
    const timer = window.setTimeout(async () => {
      if (cancelled || voAutoSynthBusyRef.current) return;
      const curDoc = useStudioStore.getState().activeProject?.doc;
      const curByok = useStudioStore.getState().byok;
      if (!curDoc || !curDoc.audio.voiceoverEnabled) return;
      const projectId = useStudioStore.getState().activeProject?.id;
      const fixed = plannedTimingBeatIds(useStudioStore.getState().activeProject?.implementationPlan, curDoc);
      const targets = remainingVoiceoverBeatIds(curDoc).filter((id) => remaining.includes(id));
      if (!targets.length) return;
      voRetryRef.current.attempts += 1;
      voAutoSynthBusyRef.current = true;
      try {
        const batch = await requestAllBeatsTtsVoiceover({
          doc: curDoc,
          byok: curByok,
          autoSyncTiming: curDoc.audio.voiceAutoSyncEnabled !== false && !curDoc.constraints,
          fixedBeatIds: fixed,
          allowBrowserFallback: false,
          beatIds: targets,
        });
        const postDoc = useStudioStore.getState().activeProject?.doc;
        if (projectId === useStudioStore.getState().activeProject?.id && voGenerationRef.current === generation && postDoc?.audio.voiceoverEnabled) {
          if (batch.synthesizedCount > 0) {
            const merged = mergeAutoVoiceoverClips(postDoc, batch.doc);
            if (merged.overflowedIndices.length) {
              useStudioStore.getState().appendRailMessage('system', `Voiceover exceeded fixed beat duration on Beat(s) ${merged.overflowedIndices.join(', ')}; kept other fitting clips.`);
            }
            if (merged.appliedCount > 0) useStudioStore.getState().mutateDoc('stage_auto_neural_vo', `Auto-synthesized ${merged.appliedCount} Studio Neural voiceover clip(s)`, () => merged.doc, 'system');
          }
          if (remainingVoiceoverBeatIds(useStudioStore.getState().activeProject?.doc).some((id) => targets.includes(id))) voQueuedRef.current = true;
        }
      } catch {
        voQueuedRef.current = true;
      } finally {
        voAutoSynthBusyRef.current = false;
        if (voQueuedRef.current) {
          voQueuedRef.current = false;
          if (voiceoverNeedsSynthesis(useStudioStore.getState().activeProject?.doc)) {
            const retryDelay = projectId !== useStudioStore.getState().activeProject?.id ? 0 : voRetryRef.current.attempts >= 2 ? -1 : 1500;
            if (retryDelay >= 0) retryTimer = window.setTimeout(() => { if (voGenerationRef.current === generation) setVoWake((value) => value + 1); }, retryDelay);
          }
        }
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [voDesiredSig, agentStageTransaction?.id, activeProject?.id, voiceProviderId, voiceModel, voWake]);

  if (!doc) return null;

  const evalTimeSec = posterizeTime(currentTimeSec, doc.format.posterizeFps);
  const totalDuration = computeEffectivePlaybackDurationSec(doc, plannedTimingBeatIds(activeProject?.implementationPlan, doc));
  totalDurRef.current = totalDuration; // G4 needle paint reads it from the RAF loop

  const beatMidTimes: number[] = [];
  const pitches: number[] = [];
  const yaws: number[] = [];
  const rolls: number[] = [];
  const zooms: number[] = [];

  let accT = 0;
  let currentBeat: BeatNode = doc.beats[0];
  let beatIndex = 0;

  const isMotionActive = isPlaying || Boolean(motionPreview);

  for (let i = 0; i < doc.beats.length; i++) {
    const b = doc.beats[i];
    beatMidTimes.push(accT + b.durationSec * 0.5);
    pitches.push(b.camera.pitchX);
    yaws.push(b.camera.yawY);
    rolls.push(b.camera.rollZ);
    zooms.push(b.camera.zoom);

    const isLast = i === doc.beats.length - 1;
    if (isMotionActive) {
      if ((evalTimeSec >= accT && evalTimeSec < accT + b.durationSec) || (isLast && evalTimeSec >= accT)) {
        currentBeat = b;
        beatIndex = i;
      }
    } else if (b.id === selectedBeatId) {
      currentBeat = b;
      beatIndex = i;
    }
    accT += b.durationSec;
  }

  const dualComp = isMotionActive ? resolveDualBeatComposition(doc, evalTimeSec) : null;
  if (dualComp) {
    currentBeat = dualComp.activeBeat;
    beatIndex = dualComp.activeBeatIndex;
  } else {
    // v0.17 PR1: the editor (non-playing) canvas shows the same resolved
    // stage the exporters resolve — persistent entities, inherited layers,
    // stage deltas and spatial anchors — so Live Stage ≡ Storyboard at
    // every scrub point. Authored beats in the store are untouched; layer
    // patches by id still target authored beat.layers.
    currentBeat = withResolvedBeatLayers(doc, currentBeat, beatIndex);
  }

  const beatStartSec = doc.beats.slice(0, beatIndex).reduce((sum, beat) => sum + beat.durationSec, 0);
  const localSec = dualComp ? dualComp.localSec : resolveEditorBeatTime(currentBeat.durationSec, beatStartSec, evalTimeSec, stageTimeExplicit || Math.abs(evalTimeSec - beatStartSec) > 0.001);
  const localProgress = dualComp ? dualComp.localProgress : clamp(localSec / Math.max(0.1, currentBeat.durationSec), 0, 1);
  // Blueprint Pillar 1: persistent overlays composed OUTSIDE the beat transition wrapper.
  const globalOverlays = globalLayersForBeat(doc, beatIndex);
  const belowGlobalLayers = [...globalOverlays.below].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  const aboveGlobalLayers = [...globalOverlays.above].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  const globalSiblings = [...belowGlobalLayers, ...aboveGlobalLayers];
  const sortedBeatLayers = [...currentBeat.layers]
    .filter((l) => !(dualComp && dualComp.suppressedIncomingIds.has(l.id)))
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  // Phase 6 (C2a): matte sources hidden from normal rendering (export parity).
  const hiddenMatteIds = hiddenMatteSourceIdsFor(sortedBeatLayers);

  // v0.14.11 (Fix A): memoised — a beat with `backgroundOverride.enabled`
  // used to hand back a NEW object every render, which re-triggered every
  // `doc`-dependent effect (including the PMREM pre-bake) on each frame.
  const effectiveBeatDoc = useMemo(() => resolveBeatEffectiveDoc(doc, currentBeat), [doc, currentBeat]);
  const palette = resolveAccessibleStagePalette(doc, currentBeat);
  const mu = Math.min(stageSize.w, stageSize.h) / 100;
  stage25dSizeRef.current = { w: stageSize.w, h: stageSize.h };

  const camPitch = isMotionActive ? monotoneSpline(beatMidTimes, pitches, evalTimeSec) : currentBeat.camera.pitchX;
  const camYaw = isMotionActive ? monotoneSpline(beatMidTimes, yaws, evalTimeSec) : currentBeat.camera.yawY;
  const camRoll = isMotionActive ? monotoneSpline(beatMidTimes, rolls, evalTimeSec) : currentBeat.camera.rollZ;
  const camZoom = isMotionActive ? monotoneSpline(beatMidTimes, zooms, evalTimeSec) : currentBeat.camera.zoom;
  // Camera 2.0: within-beat move + lens + focus, evaluated deterministically.
  // Milestone B: cursor follow-zoom layers over the base move (shared with export).
  // B3: the OneTake continuous spline frame layers over both (identity unless
  // a beat- or film-level spline path is authored, so legacy docs are unchanged).
  const camMoveFrame = combineCameraFrames(
    combineCameraFrames(
      evaluateCameraMove(currentBeat, localSec),
      evaluateCursorFollowZoom(currentBeat, localSec)
    ),
    evaluateContinuousCameraFrame(doc, currentBeat, localSec, evalTimeSec)
  );
  const focusLive = evaluateDynamicFocus(currentBeat, localSec, {
    fovDeg: 38 / Math.max(0.65, camZoom),
    aspect: Math.max(0.2, stageSize.w / Math.max(1, stageSize.h)),
    localProgress: Math.min(1, Math.max(0, localSec / Math.max(0.1, currentBeat.durationSec))),
  });
  // v0.14.9 (Fix 6): when the beat authors a macro frustum, blur comes from a
  // real thin-lens CoC over nearPlane/farPlane + the resolved focus distance —
  // aperture 1.8 at dof 0.45 finally shows shallow bokeh instead of a flat
  // couple of pixels on every plane.
  const camFocus = cameraFocusBlur(
    { ...currentBeat, camera: { ...currentBeat.camera, focusDistance: focusLive.focusDistance, aperture: focusLive.aperture, dof: focusLive.dof } },
    currentBeat.camera.nearPlane !== undefined && currentBeat.camera.farPlane !== undefined
      ? {
          nearPlane: currentBeat.camera.nearPlane,
          farPlane: currentBeat.camera.farPlane,
          viewportHeightPx: Math.max(1, stageSize.h),
        }
      : undefined
  );
  // v0.14.11 (Fix D): the 2D typography plane stays sharp under a macro
  // frustum unless the beat explicitly racks focus onto a named layer.
  const typographyBlurPx = plane2dForegroundBlurPx(currentBeat, camFocus);
  const camFocalPx = focalToPerspectivePx(currentBeat.camera.focalLengthMm * camMoveFrame.focalMul, Math.max(320, stageSize.w));
  // Wave 3C (W3-G6): followTarget pans to keep the named layer centred; it
  // rides the same transform as the authored pan so both stay in one plane.
  const camTxPct = camMoveFrame.txPct + (camMoveFrame.followXpct ?? 0);
  const camTyPct = camMoveFrame.tyPct + (camMoveFrame.followYpct ?? 0);
  /* v0.16.0: shared 2.5D camera context for in-plane beat layers (null
     unless the beat enables camera2dParallax and/or dof2d). */
  const camera25dCtx = buildCamera25dContext(currentBeat, camMoveFrame, camZoom * camMoveFrame.scaleMul);
  const camRotXDeg = clamp(camPitch * (doc.renderMode === '2.5dSpatial' ? 0.6 : 0.3), -20, 20) + (camMoveFrame.rotXAddDeg ?? 0);
  const camRotZDeg = clamp(camRoll * 0.5, -14, 14) + (camMoveFrame.rotZAddDeg ?? 0);
  const cameraWantsPlane = cameraWantsPlane2d({
    renderMode: doc.renderMode,
    camera: currentBeat.camera,
    camPitch,
    camYaw,
    camRoll,
    camZoom,
    camMoveFrame,
  });

  const transitionFrame: TransitionFrameStyle = dualComp
    ? transitionParamsToCss(dualComp.incomingParams, camFocalPx)
    : { containerStyle: {}, floodProgress: 0 };
  const outgoingTransitionStyle: TransitionFrameStyle | null =
    dualComp?.outgoingParams ? transitionParamsToCss(dualComp.outgoingParams, camFocalPx) : null;
  const effectiveFloodProgress = dualComp ? dualComp.floodProgress : transitionFrame.floodProgress;
  const chromeTierProfile = getChromeTierProfile(resolveChromePerfTier());

  const selectedLayer = currentBeat.layers.find((l) => l.id === selectedLayerId) ?? null;
  const isLayerEditableInline =
    selectedLayer &&
    (selectedLayer.kind === 'text' || selectedLayer.kind === 'metric' || selectedLayer.kind === 'widget');

  const hasVolumetric3D = hasVolumetric3dBeat(doc, effectiveBeatDoc, currentBeat);
  // v0.12.12 Part 1.2: the WebGL canvas also serves document-level splat clouds
  // on pure-2D beats — kept separate from the camera-plane gate above.
  const wantsThreeCanvas = wantsThreePassCanvas(doc, effectiveBeatDoc, currentBeat);
  // v0.17 PR3: pinned layers with leader lines get an SVG annotation overlay.
  const pinLeaderLayers = currentBeat.layers.filter((l) => l.pinTo3d?.leaderLine?.enabled);

  const [freeOrbit3d, setFreeOrbit3d] = useState(false);
  const above3dCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // v0.17 PR3 (pinTo3d): poses arrive per frame from the 3D stage; applying
  // them straight to the layer DOM nodes avoids 60fps React re-renders.
  const pinPrevIdsRef = useRef<Set<string>>(new Set());
  const pinLeaderElsRef = useRef<Map<string, SVGGElement>>(new Map());
  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;
  function pinLayerElement(id: string): HTMLElement | null {
    const esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '');
    return document.querySelector<HTMLElement>(`[data-m2m-layer-id="${esc}"]`);
  }
  function clearPinnedDomStyles(): void {
    for (const id of pinPrevIdsRef.current) {
      const el = pinLayerElement(id);
      if (el) {
        el.style.left = '';
        el.style.top = '';
        el.style.visibility = '';
      }
      pinLeaderElsRef.current.get(id)?.setAttribute('opacity', '0');
    }
    pinPrevIdsRef.current = new Set();
  }
  useEffect(() => {
    if (wantsThreeCanvas) return;
    clearPinnedDomStyles();
  }, [wantsThreeCanvas]);
  useEffect(() => () => clearPinnedDomStyles(), []);
  const handlePinFrame = useCallback((poses: PinFramePose[]) => {
    const seen = new Set<string>();
    const w = stageSizeRef.current.w;
    const h = stageSizeRef.current.h;
    for (const pose of poses) {
      seen.add(pose.layerId);
      const el = pinLayerElement(pose.layerId);
      if (el) {
        el.style.left = `${pose.xPct.toFixed(3)}%`;
        el.style.top = `${pose.yPct.toFixed(3)}%`;
        el.style.visibility = pose.visible ? '' : 'hidden';
      }
      const g = pinLeaderElsRef.current.get(pose.layerId);
      if (g) {
        const leader = pose.leader;
        if (pose.visible && leader) {
          g.setAttribute('opacity', '1');
          const line = g.querySelector('line');
          const dot = g.querySelector('circle');
          if (line) {
            line.setAttribute('x1', String((leader.x1Pct / 100) * w));
            line.setAttribute('y1', String((leader.y1Pct / 100) * h));
            line.setAttribute('x2', String((leader.x2Pct / 100) * w));
            line.setAttribute('y2', String((leader.y2Pct / 100) * h));
            line.setAttribute('stroke', leader.colorHex);
            line.setAttribute('stroke-width', String(leader.widthPx));
            if (leader.animatedTrim) {
              line.setAttribute('stroke-dasharray', '6 4');
              line.setAttribute('stroke-dashoffset', String(leader.dashOffsetPx));
            } else {
              line.removeAttribute('stroke-dasharray');
              line.removeAttribute('stroke-dashoffset');
            }
          }
          if (dot) {
            dot.setAttribute('cx', String((leader.x1Pct / 100) * w));
            dot.setAttribute('cy', String((leader.y1Pct / 100) * h));
            dot.setAttribute('r', String(Math.max(0, leader.dotRadiusPx)));
            dot.setAttribute('fill', leader.colorHex);
          }
        } else {
          g.setAttribute('opacity', '0');
        }
      }
    }
    if (pinPrevIdsRef.current.size > 0) {
      const stale = [...pinPrevIdsRef.current].filter((id) => !seen.has(id));
      if (stale.length > 0) {
        for (const id of stale) {
          const el = pinLayerElement(id);
          if (el) {
            el.style.left = '';
            el.style.top = '';
            el.style.visibility = '';
          }
          pinLeaderElsRef.current.get(id)?.setAttribute('opacity', '0');
        }
      }
    }
    pinPrevIdsRef.current = seen;
  }, []);
  const splitZ = foregroundSplitZ(doc, currentBeat);
  const above3dActive = hasAbove3dLayers(doc, currentBeat);

  const cameraPlaneActive = isMotionActive && !hasVolumetric3D && cameraWantsPlane;

  const beginHandleResize = (
    e: React.PointerEvent,
    layer: StageLayer,
    handle: HandleDirection
  ) => {
    e.stopPropagation();
    const stageEl = stageCanvasRef.current;
    if (!stageEl || layer.locked) return;
    beginLayerDrag();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = stageEl.getBoundingClientRect();
    const centerClientX = rect.left + (layer.x / 100) * rect.width;
    const centerClientY = rect.top + (layer.y / 100) * rect.height;
    const startRadiusPx = Math.max(18, Math.hypot(e.clientX - centerClientX, e.clientY - centerClientY));

    const resizeMembers = layer.groupId
      ? currentBeat.layers.filter((member) => member.groupId === layer.groupId && !member.locked).map((member) => ({ id: member.id, startX: member.x, startY: member.y, startScale: member.scale, startWidthPct: member.widthPct, startHeightScale: member.heightScale ?? 1 }))
      : undefined;
    const measuredBox = measureLayerBox(layer, doc.format.aspectRatio, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName });
    const startBoxWidthPct = Math.max(2, measuredBox.widthPct);
    const startBoxHeightPct = Math.max(2, measuredBox.heightPct);
    dragStateRef.current = {
      mode: handle,
      beatId: currentBeat.id,
      layerId: layer.id,
      groupMembers: resizeMembers,
      groupCenterX: resizeMembers && resizeMembers.length > 1 ? resizeMembers.reduce((sum, member) => sum + member.startX, 0) / resizeMembers.length : layer.x,
      groupCenterY: resizeMembers && resizeMembers.length > 1 ? resizeMembers.reduce((sum, member) => sum + member.startY, 0) / resizeMembers.length : layer.y,
      startClientX: e.clientX,
      startClientY: e.clientY,
      centerClientX,
      centerClientY,
      startRadiusPx,
      startX: layer.x,
      startY: layer.y,
      startWidthPct: layer.widthPct,
      startHeightScale: layer.heightScale ?? 1,
      startScale: layer.scale,
      startBoxWidthPct,
      startBoxHeightPct,
      moved: false,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    if (orbitDragRef.current) {
      const od = orbitDragRef.current;
      // Full continuous 360-degree horizontal yaw wraparound + generous -80..+80 vertical pitch!
      let rawYaw = od.yaw0 + (e.clientX - od.startX) * 0.55;
      while (rawYaw > 180) rawYaw -= 360;
      while (rawYaw < -180) rawYaw += 360;
      const dPitch = clamp(od.pitch0 + (e.clientY - od.startY) * 0.42, -80, 80);
      const proj = useStudioStore.getState().activeProject;
      if (proj) {
        useStudioStore.setState({
          activeProject: {
            ...proj,
            doc: {
              ...proj.doc,
              beats: proj.doc.beats.map((b) =>
                b.id === od.beatId
                  ? {
                      ...b,
                      camera: {
                        ...b.camera,
                        pitchX: Number(dPitch.toFixed(1)),
                        yawY: Number(rawYaw.toFixed(1)),
                      },
                    }
                  : b
              ),
            },
          },
        });
      }
      return;
    }

    const drag = dragStateRef.current;
    const stageEl = stageCanvasRef.current;
    if (!drag || !stageEl) return;

    const rect = stageEl.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.startClientX) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / Math.max(1, rect.height)) * 100;

    if (Math.abs(dxPct) > 0.25 || Math.abs(dyPct) > 0.25) {
      drag.moved = true;
    }

    const boundsFor = (id: string) => layerAuthoringBounds(currentBeat.layers.find((l) => l.id === id) ?? {}, currentBeat);
    const dragBounds = boundsFor(drag.layerId);
    const dragWide = layerAllowsWideBounds(currentBeat.layers.find((l) => l.id === drag.layerId) ?? {}, currentBeat);
    if (drag.mode === 'move') {
      if (drag.groupMembers && drag.groupMembers.length > 1) {
        const patches: Record<string, Partial<StageLayer>> = {};
        for (const m of drag.groupMembers) {
          const b = boundsFor(m.id);
          const wide = layerAllowsWideBounds(currentBeat.layers.find((l) => l.id === m.id) ?? {}, currentBeat);
          patches[m.id] = {
            x: Number(clamp(m.startX + dxPct, wide ? b.xMin : -15, wide ? b.xMax : 115).toFixed(1)),
            y: Number(clamp(m.startY + dyPct, wide ? b.yMin : -15, wide ? b.yMax : 115).toFixed(1)),
          };
        }
        updateLayersLive(drag.beatId, patches);
        return;
      }

      let nextX = clamp(drag.startX + dxPct, dragWide ? dragBounds.xMin : -15, dragWide ? dragBounds.xMax : 115);
      let nextY = clamp(drag.startY + dyPct, dragWide ? dragBounds.yMin : -15, dragWide ? dragBounds.yMax : 115);
      const snapX = Math.abs(nextX - 50) < 1.4;
      const snapY = Math.abs(nextY - 50) < 1.4;
      if (snapX) nextX = 50;
      if (snapY) nextY = 50;
      setSnapGuides({ x50: snapX, y50: snapY });
      /* Milestone B (Phase 5 item 10): magnetic snap to sibling edges/centers.
         Preview-only; the snapped position flows through the existing live-drag
         commit path, so no new mutation semantics. */
      const movingLayer = currentBeat.layers.find((l) => l.id === drag.layerId);
      if (movingLayer) {
        const groupedIds = new Set((drag.groupMembers ?? []).map((m) => m.id));
        const aspect = { width: Math.max(1, dims.width), height: Math.max(1, dims.height) };
        const siblings = currentBeat.layers
          .filter((l) => l.id !== drag.layerId && !groupedIds.has(l.id))
          .map((l) => ({
            id: l.id,
            x: l.x,
            y: l.y,
            widthPct: l.widthPct,
            heightPct: estimateLayoutHeightPct(l, aspect, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }),
          }));
        const smart = computeSmartSnap(
          {
            id: drag.layerId,
            x: nextX,
            y: nextY,
            widthPct: movingLayer.widthPct,
            heightPct: estimateLayoutHeightPct({ ...movingLayer, x: nextX, y: nextY }, aspect, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }),
          },
          siblings,
          1.2
        );
        if (smart.snappedX) nextX = Number(smart.x.toFixed(1));
        if (smart.snappedY) nextY = Number(smart.y.toFixed(1));
        setSmartSnap({ guides: smart.guides, distances: smart.distances, alt: e.altKey });
      } else {
        setSmartSnap({ guides: [], distances: [], alt: e.altKey });
      }
      updateLayerLive(drag.beatId, drag.layerId, {
        x: Number(nextX.toFixed(1)),
        y: Number(nextY.toFixed(1)),
      });
      return;
    }

    // 4 Corner Handles (NW, NE, SW, SE) -> anchored box resize.
    // Owner fix: corners previously scaled `scale` by pointer-radius ratio from the
    // layer CENTER, so the box ballooned away from the grab point and the visible
    // item (often much smaller than the widthPct wrapper) lagged behind the handle.
    // Now the opposite corner stays fixed, the grabbed corner tracks the pointer 1:1
    // in stage-% against the MEASURED rendered box (same source as the selection
    // outline), and widthPct/heightScale/scale are derived from that ratio.
    if (drag.mode === 'nw' || drag.mode === 'ne' || drag.mode === 'sw' || drag.mode === 'se') {
      const boxW = drag.startBoxWidthPct ?? drag.startWidthPct;
      const boxH = drag.startBoxHeightPct ?? 20;
      const sx = drag.mode === 'ne' || drag.mode === 'se' ? 1 : -1;
      const sy = drag.mode === 'sw' || drag.mode === 'se' ? 1 : -1;
      const anchorX = drag.startX - sx * (boxW / 2);
      const anchorY = drag.startY - sy * (boxH / 2);
      const grabX = drag.startX + sx * (boxW / 2) + dxPct;
      const grabY = drag.startY + sy * (boxH / 2) + dyPct;
      const targetW = clamp(Math.abs(grabX - anchorX), 2, dragWide ? dragBounds.widthMax : 120);
      const targetH = clamp(Math.abs(grabY - anchorY), 2, 120);
      const ratioX = targetW / Math.max(2, boxW);
      const ratioY = targetH / Math.max(2, boxH);
      const ratio = Math.max(ratioX, ratioY);
      const lower = currentBeat.layers.find((l) => l.id === drag.layerId);
      const kind = lower?.kind;
      const applyRatio = (member: { id: string; startWidthPct: number; startHeightScale: number; startScale: number; startX: number; startY: number }) => {
        if (kind === 'shape' || kind === 'widget' || kind === 'model3d' || kind === 'duplicator' || kind === 'vector') {
          return {
            x: Number((anchorX + sx * (targetW / 2)).toFixed(1)),
            y: Number((anchorY + sy * (targetH / 2)).toFixed(1)),
            widthPct: Number(clamp(member.startWidthPct * ratioX, 0.5, boundsFor(member.id).widthMax).toFixed(1)),
            heightScale: Number(clamp(member.startHeightScale * ratio, 0.1, 3).toFixed(2)),
            scale: Number(clamp(member.startScale, 0.3, 3.2).toFixed(2)),
          };
        }
        // Text/metric/logo: proportional scale keeps glyphs crisp; width follows the box.
        return {
          x: Number((anchorX + sx * (targetW / 2)).toFixed(1)),
          y: Number((anchorY + sy * (targetH / 2)).toFixed(1)),
          widthPct: Number(clamp(member.startWidthPct * ratioX, 0.5, boundsFor(member.id).widthMax).toFixed(1)),
          scale: Number(clamp(member.startScale * ratio, 0.3, 3.2).toFixed(2)),
          heightScale: Number(clamp(member.startHeightScale, 0.1, 3).toFixed(2)),
        };
      };
      if (drag.groupMembers && drag.groupMembers.length > 1) {
        const patches: Record<string, Partial<StageLayer>> = {};
        for (const member of drag.groupMembers) patches[member.id] = applyRatio(member);
        updateLayersLive(drag.beatId, patches);
      } else {
        updateLayerLive(drag.beatId, drag.layerId, applyRatio({ id: drag.layerId, startWidthPct: drag.startWidthPct, startHeightScale: drag.startHeightScale, startScale: drag.startScale, startX: drag.startX, startY: drag.startY }));
      }
      return;
    }

    // East / West Edge Handles -> Horizontal Width Reflow!
    if (drag.mode === 'e' || drag.mode === 'w') {
      const sign = drag.mode === 'e' ? 1 : -1;
      // 1:1 with the MEASURED box (drop the old 1.8x fudge that made width outrun the pointer).
      const startBoxW = drag.startBoxWidthPct ?? drag.startWidthPct;
      const targetBoxW = clamp(startBoxW + sign * dxPct * 2, 2, dragWide ? dragBounds.widthMax : 120);
      const nextWidth = clamp(drag.startWidthPct * (targetBoxW / Math.max(2, startBoxW)), 0.5, dragBounds.widthMax);
      if (drag.groupMembers && drag.groupMembers.length > 1) {
        const ratio = nextWidth / Math.max(1, drag.startWidthPct); const patches: Record<string, Partial<StageLayer>> = {};
        for (const member of drag.groupMembers) patches[member.id] = { x: Number(((drag.groupCenterX ?? drag.startX) + (member.startX - (drag.groupCenterX ?? drag.startX)) * ratio).toFixed(1)), widthPct: Number(clamp(member.startWidthPct * ratio, 0.5, boundsFor(member.id).widthMax).toFixed(1)) };
        updateLayersLive(drag.beatId, patches);
      } else updateLayerLive(drag.beatId, drag.layerId, { widthPct: Number(nextWidth.toFixed(1)) });
      return;
    }

    // North / South Edge Handles -> Vertical Height Stretch!
    if (drag.mode === 'n' || drag.mode === 's') {
      const sign = drag.mode === 's' ? 1 : -1;
      // 1:1 with the MEASURED box height (drop the old /28 crawl that made height lag the pointer).
      const startBoxH = drag.startBoxHeightPct ?? 20;
      const targetBoxH = clamp(startBoxH + sign * dyPct * 2, 2, 120);
      const nextHeightScale = clamp(drag.startHeightScale * (targetBoxH / Math.max(2, startBoxH)), 0.1, 3);
      if (drag.groupMembers && drag.groupMembers.length > 1) {
        const ratio = nextHeightScale / Math.max(0.01, drag.startHeightScale); const patches: Record<string, Partial<StageLayer>> = {};
        for (const member of drag.groupMembers) patches[member.id] = { y: Number(((drag.groupCenterY ?? drag.startY) + (member.startY - (drag.groupCenterY ?? drag.startY)) * ratio).toFixed(1)), heightScale: Number(clamp(member.startHeightScale * ratio, 0.1, 2.8).toFixed(2)) };
        updateLayersLive(drag.beatId, patches);
      } else updateLayerLive(drag.beatId, drag.layerId, { heightScale: Number(nextHeightScale.toFixed(2)) });
    }
  };

  const handleStagePointerUp = () => {
    if (orbitDragRef.current) {
      const od = orbitDragRef.current;
      orbitDragRef.current = null;
      const b = doc.beats.find((bt) => bt.id === od.beatId);
      commitLayerDrag(b ? `Orbited 3D camera (${b.camera.pitchX}°, ${b.camera.yawY}°)` : 'Orbited 3D camera');
      return;
    }

    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    setSnapGuides({ x50: false, y50: false });
    setSmartSnap({ guides: [], distances: [], alt: false });
    if (drag.moved) {
      commitLayerDrag(
        drag.mode === 'move'
          ? drag.groupMembers && drag.groupMembers.length > 1
            ? `Moved ${drag.groupMembers.length} selected layers together`
            : 'Moved layer on canvas'
          : drag.mode.length === 2
          ? 'Scaled layer size from corner handle'
          : 'Adjusted layer edge dimensions'
      );
    } else {
      useStudioStore.setState({ dragStartDocSnapshot: null });
      if (drag.clickedMemberOfMulti && !isMultiSelectMode) {
        selectLayer(drag.layerId);
      }
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent) => {
    if (readOnly || isOrbitMode) return;
    const stageEl = stageCanvasRef.current;
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    const clickX = clamp(((e.clientX - rect.left) / rect.width) * 100, 12, 88);
    const clickY = clamp(((e.clientY - rect.top) / rect.height) * 100, 12, 88);
    const created = addLayerToSelectedBeat({
      kind: 'text',
      name: 'Text Layer',
      text: 'Your *headline* here',
      textRole: 'title',
      x: Number(clickX.toFixed(1)),
      y: Number(clickY.toFixed(1)),
      widthPct: 76,
      align: 'center',
      fontSizeMu: 6.0,
      fontWeight: 700,
    });
    if (created) {
      setEditingLayerId(created.id);
    }
  };

  const watermarkPosStyle: React.CSSProperties =
    doc.watermark.position === 'bottomLeft'
      ? { bottom: '3.2%', left: '4.2%' }
      : doc.watermark.position === 'topRight'
      ? { top: '3.2%', right: '4.2%' }
      : { bottom: '3.2%', right: '4.2%' };

  const watermark = watermarkInk(doc, currentBeat);
  const m2WatermarkSrc = doc.brandKit.logos[watermark.logo] ?? doc.brandKit.logos[watermark.logo === 'white' ? 'black' : 'white'];

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: 'var(--m2m-cinema-mat)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: fullscreenPreview ? 'fixed' : 'relative',
        ...(fullscreenPreview ? { inset: 0, zIndex: 120 } : {}),
        userSelect: 'none',
      }}
    >
      {fullscreenPreview && (
        <button
          type="button"
          className="m2m-btn m2m-btn-primary"
          onClick={() => setFullscreenPreview(false)}
          style={{ position: 'absolute', top: '12px', right: '14px', zIndex: 130, boxShadow: 'var(--m2m-shadow-lg)' }}
          title="Exit Fullscreen Preview (Esc)"
        >
          <Minimize2 size={13} /> Exit Preview
        </button>
      )}
      {compact && <button type="button" className="m2m-btn" aria-label="Open Layers" title="Show all layers" onClick={() => window.dispatchEvent(new Event('m2m:open-layers'))} style={{ position: 'absolute', bottom: '44px', left: '8px', zIndex: 35, width: '42px', height: '42px', minWidth: '42px', padding: 0, borderRadius: '50%', background: 'var(--m2m-bg-panel)', border: '1px solid var(--m2m-border-strong)', boxShadow: 'var(--m2m-shadow-lg)' }}><Layers size={21} strokeWidth={2.3} /></button>}

      {/* Top Non-Overlapping Stage Selection & Guides Bar */}
      <div
        style={{
          minHeight: compact ? '30px' : '40px',
          padding: compact ? '2px 8px' : '4px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: compact ? 'nowrap' : 'wrap',
          gap: compact ? '4px' : '6px',
          overflow: compact ? 'hidden' : undefined,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: compact ? 'nowrap' : 'wrap', minWidth: 0, overflow: compact ? 'hidden' : undefined, flexShrink: compact ? 1 : undefined }}>
          {!compact && <button type="button" className="m2m-btn m2m-btn-ghost" style={{ height: '26px', padding: '0 8px' }} aria-label="Open Layers" title="Show all layers" onClick={() => window.dispatchEvent(new Event('m2m:open-layers'))}><Layers size={14} /></button>}
          {!readOnly && <button type="button" className="m2m-btn m2m-btn-ghost" style={{ height: '26px', padding: '0 8px', fontSize: '11px', background: vectorMode ? 'var(--m2m-accent-soft)' : 'transparent', border: vectorMode ? '1px solid var(--m2m-border-accent)' : undefined }} aria-pressed={vectorMode} title="Vector Studio — pen, node editing, gradients and boolean path operations" onClick={() => useStudioStore.getState().setVectorMode(!vectorMode)}>Vector Studio</button>}

          {!compact && (
            <span className="m2m-badge">
              <Layers size={11} /> {doc.renderMode}
            </span>
          )}
          {wantsThreeCanvas && gpuMs !== null && !compact && (
            <span className="m2m-badge m2m-mono" style={{ color: 'var(--m2m-ok)' }}>
              WebGL2 · {gpuMs}ms
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' }}>
          {!readOnly && wantsThreeCanvas && !compact && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{
                height: '26px',
                padding: '0 8px',
                fontSize: '11px',
                background: freeOrbit3d ? 'var(--m2m-accent-soft)' : 'transparent',
                border: freeOrbit3d ? '1px solid var(--m2m-border-accent)' : undefined,
              }}
              onClick={() => setFreeOrbit3d((v) => !v)}
              title="Free Orbit 3D — drag to orbit, scroll to zoom, right-drag to pan without altering the film camera"
            >
              <Compass size={12} />
              <span>{freeOrbit3d ? 'Exit Free Orbit' : 'Free Orbit'}</span>
            </button>
          )}
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{
              height: '26px',
              padding: '0 8px',
              fontSize: '11px',
              background: isOrbitMode ? 'var(--m2m-accent-soft)' : 'transparent',
              border: isOrbitMode ? '1px solid var(--m2m-border-accent)' : undefined,
              display: readOnly ? 'none' : undefined,
            }}
            onClick={() => setOrbitMode(!isOrbitMode)}
            title="Full 360° 3D Camera Orbit — locks all elements in place while orbiting"
          >
            <Compass size={12} />
            <span>{isOrbitMode ? '360° Orbit (Locked)' : 'Orbit'}</span>
          </button>

          {!readOnly && isOrbitMode && (
            <button
              type="button"
              className="m2m-btn"
              style={{ height: '26px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
              onClick={() =>
                mutateDoc('reset_orbit_camera', 'Reset 3D camera to front view', (d) => ({
                  ...d,
                  beats: d.beats.map((b) =>
                    b.id === currentBeat.id ? { ...b, camera: { ...b.camera, pitchX: 0, yawY: 0, rollZ: 0 } } : b
                  ),
                }))
              }
              title="Reset 3D Camera Angle to Front (0°, 0°)"
            >
              <RotateCcw size={11} /> 0°
            </button>
          )}

          {!readOnly && !isPlaying && !isOrbitMode && currentBeat.layers.length > 0 && (
            <>
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                style={{
                  height: '26px',
                  padding: '0 8px',
                  fontSize: '11px',
                  background:
                    isMultiSelectMode || selectedLayerIds.length > 1
                      ? 'var(--m2m-accent-soft)'
                      : 'transparent',
                  border:
                    isMultiSelectMode || selectedLayerIds.length > 1
                      ? '1px solid var(--m2m-border-accent)'
                      : undefined,
                }}
                onClick={() => setMultiSelectMode(!isMultiSelectMode)}
                title="Multi-Select Mode — tap multiple items on canvas (or Shift+Click on desktop)"
              >
                <CheckSquare size={11} />
                <span>
                  {selectedLayerIds.length > 1 ? `Multi (${selectedLayerIds.length})` : 'Multi'}
                </span>
              </button>

              {(isMultiSelectMode || currentBeat.layers.length > 1) && (
                <button
                  type="button"
                  className="m2m-btn m2m-btn-ghost"
                  style={{ height: '26px', padding: '0 7px', fontSize: '11px' }}
                  onClick={selectAllSceneLayers}
                  title="Select all items on this canvas scene"
                >
                  All
                </button>
              )}
            </>
          )}

          {!readOnly && (selectedLayerIds.length > 0 || selectedLayer) && !isPlaying && !isOrbitMode && (
            <>
              {selectedLayerIds.length <= 1 && selectedLayer && (
                <>
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{
                      height: '26px',
                      padding: '0 7px',
                      fontSize: '11px',
                      background: selectedLayer.locked ? 'var(--m2m-accent-soft)' : undefined,
                      borderColor: selectedLayer.locked ? 'var(--m2m-border-accent)' : undefined,
                    }}
                    onClick={() =>
                      updateSelectedLayer(
                        selectedLayer.locked ? 'Unlocked element position' : 'Locked element position',
                        { locked: !selectedLayer.locked }
                      )
                    }
                    title={
                      selectedLayer.locked
                        ? 'Unlock element to move or resize'
                        : 'Lock element position with padlock'
                    }
                  >
                    {selectedLayer.locked ? <Lock size={11} /> : <Unlock size={11} />}
                  </button>

                  {isLayerEditableInline && !selectedLayer.locked && (
                    <button
                      type="button"
                      className="m2m-btn"
                      style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
                      onClick={() =>
                        setEditingLayerId(editingLayerId === selectedLayer.id ? null : selectedLayer.id)
                      }
                      title="Edit text & values directly on canvas"
                    >
                      <Edit3 size={11} /> {!compact && 'Edit'}
                    </button>
                  )}

                  {!compact && (
                    <button
                      type="button"
                      className="m2m-btn"
                      style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
                      onClick={() => {
                        setInspectorTab('properties');
                        setMobileTab('properties');
                        if (compact) setMobileSheetSnap('half');
                      }}
                      title="Open Properties Inspector"
                    >
                      <SlidersHorizontal size={11} /> Props
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                className="m2m-btn"
                style={{
                  height: '26px',
                  padding: '0 8px',
                  fontSize: '11px',
                  fontWeight: 700,
                  background:
                    selectedLayerIds.length > 1 ? 'var(--m2m-accent-soft)' : undefined,
                  borderColor:
                    selectedLayerIds.length > 1 ? 'var(--m2m-border-accent)' : undefined,
                }}
                onClick={centralizeSelectedLayers}
                title={
                  selectedLayerIds.length > 1
                    ? `Centralise all ${selectedLayerIds.length} selected items cleanly without overlapping`
                    : 'Centralise selected item on canvas'
                }
              >
                <AlignCenter size={11} />
                <span>
                  {selectedLayerIds.length > 1
                    ? `Centralise (${selectedLayerIds.length})`
                    : 'Centralise'}
                </span>
              </button>

              {selectedLayerIds.length > 1 && (
                <>
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ height: '26px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                    onClick={() => applyBeatChoreographyStagger('simultaneous')}
                    title="Animate all elements in this beat simultaneously (delay = 0s)"
                  >
                    <span>All at Once</span>
                  </button>
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ height: '26px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                    onClick={() => applyBeatChoreographyStagger('staggerCascade', 0.22)}
                    title="Stagger elements sequentially one after another and preview live"
                  >
                    <span>1-by-1 Stagger</span>
                  </button>
                </>
              )}

              <button
                type="button"
                className="m2m-btn"
                style={{ height: '26px', padding: '0 6px', fontSize: '11px' }}
                onClick={duplicateSelectedLayer}
                title={
                  selectedLayerIds.length > 1
                    ? `Duplicate ${selectedLayerIds.length} Selected Layers`
                    : 'Duplicate Selected Layer'
                }
              >
                <Copy size={11} />
              </button>

              <button
                type="button"
                className="m2m-btn"
                style={{ height: '26px', padding: '0 6px', fontSize: '11px' }}
                onClick={deleteSelectedLayer}
                title={
                  selectedLayerIds.length > 1
                    ? `Delete ${selectedLayerIds.length} Selected Layers`
                    : 'Delete Selected Layer'
                }
              >
                <Trash2 size={11} />
              </button>
            </>
          )}

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{
              height: '26px',
              padding: '0 7px',
              fontSize: '11px',
              background: safeZoneOverlay !== 'none' ? 'var(--m2m-accent-soft)' : 'transparent',
            }}
            title="Toggle Rule-of-Thirds Guides"
            onClick={() =>
              setSafeZoneOverlay(safeZoneOverlay === 'none' ? 'grid' : 'none')
            }
          >
            {safeZoneOverlay === 'grid' ? <Grid size={12} /> : <Eye size={12} />}
            {!compact && (
              <span>{safeZoneOverlay === 'none' ? 'Guides' : 'Thirds'}</span>
            )}
          </button>

          
        </div>
      </div>

      {agentPreviewDoc && <div className="m2m-agent-status" role="status" data-agent-preview="true">Preview only. Your saved document is unchanged.{agentStageTransaction?.pending && <><button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().confirmAgentStageStream(agentStageTransaction.id)}>Apply Replacement</button><button type="button" className="m2m-btn" onClick={() => useStudioStore.getState().cancelAgentStageStream(agentStageTransaction.id)}>Keep Current</button></>}</div>}
      {sourceDoc && !readOnly && (
        <div style={{ padding: '0 12px' }}>
          <MissingPackBanner doc={sourceDoc} />
          <PackRevisionSyncBanner doc={sourceDoc} />
          {/* v0.14.30: the ONE eager import modal (opened synchronously by the
              banner above via packImportModalStore; mounted here so every
              Studio layout that renders a Stage can open it). */}
          <PackImportModal />
        </div>
      )}
      {!readOnly && <VectorToolbar />}
      {/* Center Stage Well */}
      <div
        ref={stageWellRef}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
        }}
        onPointerDown={(e) => {
          if (readOnly) return;
          if (e.target === e.currentTarget) {
            selectLayer(null);
          }
        }}
      >
        <div
          ref={stageCanvasRef}
          data-m2m-stage-canvas="true"
          aria-label={agentPreviewDoc ? 'Uncommitted agent preview' : 'Stage canvas'}
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
          }}
          onDrop={(e) => {
            if (readOnly) return;
            const file = e.dataTransfer?.files?.[0];
            if (!file || !/^image\/(png|jpeg|webp|svg\+xml)$/i.test(file.type)) return;
            e.preventDefault();
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            const dropX = clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100, 10, 90);
            const dropY = clamp(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100, 10, 90);
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = typeof reader.result === 'string' ? reader.result : '';
              if (!dataUrl) return;
              useStudioStore.getState().addLayerToSelectedBeat({
                kind: 'logo',
                name: file.name.slice(0, 24),
                logoDataUrl: dataUrl,
                x: Math.round(dropX),
                y: Math.round(dropY),
                widthPct: 42,
                entrance: 'scaleSnapLock',
              });
            };
            reader.readAsDataURL(file);
          }}
          onPointerDown={(e) => {
            if (readOnly) return;
            if (isOrbitMode || e.altKey) {
              e.stopPropagation();
              beginLayerDrag();
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              orbitDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                pitch0: currentBeat.camera.pitchX,
                yaw0: currentBeat.camera.yawY,
                beatId: currentBeat.id,
              };
              return;
            }
            if (e.target === e.currentTarget) {
              selectLayer(null);
            }
          }}
          onDoubleClick={handleCanvasDoubleClick}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          style={{
            position: 'relative',
            width: `${stageSize.w}px`,
            height: `${stageSize.h}px`,
            borderRadius: compact ? '10px' : '14px',
            boxShadow: 'var(--m2m-stage-frame-shadow)',
            background: palette.bgGradient,
            isolation: 'isolate',
            overflow: 'hidden',
            touchAction: 'none',
            pointerEvents: agentPreviewDoc ? 'none' : undefined,
            cursor: isOrbitMode ? 'move' : undefined,
          }}
        >
          <div style={{ position: 'absolute', inset: 0, zIndex: 0, filter: isMotionActive && camFocus.backgroundBlurPx > 0.4 ? `blur(${camFocus.backgroundBlurPx}px)` : undefined }}>
            {!(hasVolumetric3D && effectiveBeatDoc.background.family === 'threeWorld') ? (
              <StageBackgroundRenderer
                doc={effectiveBeatDoc}
                palette={palette}
                timeSec={evalTimeSec}
                beatIndex={beatIndex}
                width={stageSize.w}
                height={stageSize.h}
              />
            ) : (
              <div style={{ position: 'absolute', inset: 0, background: palette.bgGradient, pointerEvents: 'none' }} />
            )}
          </div>

          {vectorMode && !isPlaying && (vectorTool === 'pen' || vectorTool === 'pencil') && <VectorDrawingOverlay key={`${currentBeat.id}-${vectorTool}-${vectorContinueLayerId}`} doc={doc} beatId={currentBeat.id} />}

          {/* Uploaded GLB models, procedural 3D rigs & instanced background worlds */}
          {wantsThreeCanvas && (
            <Suspense fallback={null}>
              <ThreeVolumetricStage
                externalClock={playhead}
                doc={effectiveBeatDoc}
                beat={currentBeat}
                palette={palette}
                timeSec={evalTimeSec}
                localSec={localSec}
                localProgress={localProgress}
                isPlaying={isMotionActive}
                camPitchDeg={camPitch}
                camYawDeg={camYaw}
                camRollDeg={camRoll}
                camZoom={camZoom * (38 / focalVerticalFovDeg(currentBeat.camera.focalLengthMm)) * camMoveFrame.scaleMul}
                width={stageSize.w}
                height={stageSize.h}
                freeOrbit={freeOrbit3d}
                aboveCanvas={above3dCanvasRef}
                onPinFrame={handlePinFrame}
                onFrameSample={(frameTimeMs, drawCalls, triangles, telemetry) => {
                  setGpuMs(frameTimeMs);
                  recordRenderDiagnostic({
                    at: Date.now(),
                    kind: 'webgl3d_telemetry',
                    fps: doc.format.fps,
                    resolution: `${dims.width}x${dims.height}`,
                    durationMs: frameTimeMs,
                    frameTimeMs,
                    drawCalls,
                    triangles,
                    geometries: telemetry?.geometries,
                    textures: telemetry?.textures,
                    frame0Ms: telemetry?.frame0Ms,
                    frameP50Ms: telemetry?.frameP50Ms,
                    frameP95Ms: telemetry?.frameP95Ms,
                    frameMaxMs: telemetry?.frameMaxMs,
                    cutBreakdownMs: telemetry?.cutBreakdownMs,
                    warnings: frameBudgetWarnings(doc.format.fps, frameTimeMs, telemetry?.frameMaxMs, {
                      // v0.15.0 (§A.3): cold-open Frame 0 (first mount renders
                      // only the background pass, drawCalls <= 1) is warm-up
                      // telemetry, never a beat-cut hitch.
                      coldOpen: telemetry?.frame0Ms !== undefined && drawCalls <= 1,
                    }),
                  });
                }}
                onWasmFallback={(message) => {
                  recordRenderDiagnostic({
                    at: Date.now(),
                    kind: 'wasm_fallback',
                    fps: doc.format.fps,
                    resolution: `${dims.width}x${dims.height}`,
                    durationMs: 0,
                    warnings: [message],
                  });
                }}
                projectKey={activeProject?.id}
                onParametricCompileIssue={(warnings) => {
                  // v0.14.12 (Workstream 2): compile failure / 0-triangle abort
                  // -> a `parametric_compile` entry in diagnostics.renderDiagnostics.
                  recordRenderDiagnostic({
                    at: Date.now(),
                    kind: 'parametric_compile',
                    fps: doc.format.fps,
                    resolution: `${dims.width}x${dims.height}`,
                    durationMs: 0,
                    warnings,
                  });
                }}
                onCameraCollision={(issues) => {
                  // Wave 3C (W3-G5): `clearance()` hits -> structured diagnostic.
                  // Dedupe per part so a static breach logs once, not per frame.
                  for (const issue of issues) {
                    if (collisionLoggedRef.current.has(issue.partId)) continue;
                    collisionLoggedRef.current.add(issue.partId);
                    recordRenderDiagnostic({
                      at: Date.now(),
                      kind: 'camera_collision',
                      fps: doc.format.fps,
                      resolution: `${dims.width}x${dims.height}`,
                      durationMs: 0,
                      warnings: [
                        `camera_collision @ ${issue.timeSec.toFixed(2)}s on ${issue.partId} ` +
                          `(clearance ${issue.clearance.toFixed(3)}): ${issue.suggestion}`,
                      ],
                    });
                  }
                }}
              />
            </Suspense>
          )}

          {/* Empty Blank Canvas Onboarding Hint */}
          {currentBeat.layers.length === 0 && !isPlaying && (
            <div
              style={{
                position: 'absolute',
                inset: '12%',
                border: `1.5px dashed ${palette.fgSecondary}55`,
                borderRadius: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
                padding: '16px',
                textAlign: 'center',
                color: palette.fgSecondary,
                pointerEvents: 'auto',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ fontSize: `${Math.max(12, mu * 3.6)}px`, fontWeight: 700, color: palette.fgPrimary }}>
                Blank Motion Canvas
              </div>
              <div style={{ fontSize: `${Math.max(10.5, mu * 2.8)}px`, maxWidth: '240px', lineHeight: 1.4 }}>
                {readOnly ? 'Use Prev / Next below to review each beat.' : 'Double-tap anywhere to type, or drop Headlines, Metrics, Widgets & Shapes.'}
              </div>
              {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  addLayerToSelectedBeat({
                    kind: 'text',
                    name: 'Headline',
                    text: 'Click or drag *anywhere*',
                    textRole: 'hero',
                    x: 50,
                    y: 48,
                    widthPct: 80,
                    align: 'center',
                    fontSizeMu: 6.4,
                    fontWeight: 700,
                  });
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 13px',
                  borderRadius: '999px',
                  border: 'none',
                  background: palette.fgAccent,
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Plus size={13} /> Add Headline on Stage
              </button>
              )}
            </div>
          )}

          {/* Persistent Below-Beat Global Overlays (unaffected by beat transition container, strictly below 3D canvas) */}
          {belowGlobalLayers.length > 0 && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1 }}>
              {belowGlobalLayers.filter((layer) => !containerParent(layer, belowGlobalLayers)).map((gLayer) => (
                <PassiveStageLayerView
                  key={gLayer.id}
                  layer={gLayer}
                  beat={currentBeat}
                  doc={effectiveBeatDoc}
                  siblings={globalSiblings}
                  palette={palette}
                  mu={mu}
                  localTimeSec={localSec}
                  localProgress={localProgress}
                  isPlaying={isMotionActive}
                  audioLevel={resolveAudioLevelForLayer(doc, evalTimeSec, gLayer)}
                  webGlActive={hasVolumetric3D}
                  editorCanvas
                  zIndex={1}
                />
              ))}
            </div>
          )}

          {/* Crisp Screen-Aligned 2D Typography & Interactive Layer Overlay Plane */}
          <div
            data-m2m-stage-layer-plane="true"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 5,
              // Each authored layer can tilt locally. Sharing a 3D context lets a card's
              // projected z occlude its own text and shifts the separate WebGL canvas.
              transformStyle: 'flat',
              transform: cameraPlaneActive
                ? `perspective(${camFocalPx}px) translate(${camTxPct.toFixed(2)}%, ${camTyPct.toFixed(2)}%) scale(${(camZoom * camMoveFrame.scaleMul).toFixed(3)}) rotateX(${camRotXDeg.toFixed(2)}deg) rotateY(${clamp(camYaw * 0.6 + camMoveFrame.rotYAddDeg, -26, 26).toFixed(2)}deg) rotateZ(${camRotZDeg.toFixed(2)}deg)`
                : undefined,
              filter: isMotionActive && typographyBlurPx > 0.4 ? `blur(${typographyBlurPx}px)` : undefined,
              pointerEvents: 'none',
            }}
          >
            {/* Outgoing Beat Layer Pass during Cross-Beat Transition Window */}
            {dualComp?.outgoingBeat && outgoingTransitionStyle && dualComp.outgoingParams && dualComp.outgoingParams.opacity > 0.005 && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  transformStyle: 'flat',
                  pointerEvents: 'none',
                  ...outgoingTransitionStyle.containerStyle,
                }}
              >
                {[...dualComp.outgoingBeat.layers]
                  .filter(
                    (l) =>
                      !dualComp.suppressedOutgoingIds.has(l.id) && !containerParent(l, dualComp.outgoingBeat!.layers) &&
                      (l.kind !== 'model3d' || !hasVolumetric3D || !model3dHasRenderableSource(l))
                  )
                  .sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
                  .map((outLayer) => {
                    const outDoc = resolveBeatEffectiveDoc(doc, dualComp.outgoingBeat!);
                    const outPalette = resolveAccessibleStagePalette(doc, dualComp.outgoingBeat!);
                    return (
                      <PassiveStageLayerView
                        key={`out-${dualComp.outgoingBeat!.id}-${outLayer.id}`}
                        layer={outLayer}
                        beat={dualComp.outgoingBeat!}
                        doc={outDoc}
                        siblings={dualComp.outgoingBeat!.layers}
                        palette={outPalette}
                        mu={mu}
                        localTimeSec={dualComp.outgoingLocalSec}
                        localProgress={1}
                        isPlaying={isMotionActive}
                        audioLevel={resolveAudioLevelForLayer(doc, evalTimeSec, outLayer)}
                        webGlActive={hasVolumetric3D}
                        editorCanvas
                      />
                    );
                  })}
              </div>
            )}

            <div
              data-m2m-stage-beat-plane="true"
              style={{
                position: 'absolute',
                inset: 0,
                transformStyle: 'flat',
                ...transitionFrame.containerStyle,
              }}
            >
              {above3dActive && <canvas ref={above3dCanvasRef} data-m2m-stage-above3d="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: above3dStackZ(splitZ), pointerEvents: 'none' }} />}
              {pinLeaderLayers.length > 0 && (
                <svg data-m2m-pin-leader-overlay="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible', zIndex: 60 }} viewBox={`0 0 ${stageSize.w} ${stageSize.h}`}>
                  {pinLeaderLayers.map((l) => (
                    <g key={l.id} ref={(el) => { if (el) pinLeaderElsRef.current.set(l.id, el); else pinLeaderElsRef.current.delete(l.id); }} opacity={0}>
                      <line strokeLinecap="round" />
                      <circle />
                    </g>
                  ))}
                </svg>
              )}
              {(() => {
              const renderLayer = (layer: StageLayer, nested = false): React.ReactNode => {
                const parent = containerParent(layer, currentBeat.layers);
                const children = containerChildren(layer, currentBeat.layers);
                const point = containerStagePosition(layer, currentBeat.layers, stageSize.w, stageSize.h, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName });
                const parentPoint = nested && parent ? containerStagePosition(parent, currentBeat.layers, stageSize.w, stageSize.h, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }) : undefined;
                const plane = children.length ? containerBoxPx(layer, stageSize.w, stageSize.h, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }, point.width) : undefined;
                const local = nested && parent ? localContainerPosition(layer, parent, stageSize.w, stageSize.h, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }, parentPoint?.width, parentPoint) : undefined;
                const parentPlane = nested && parent ? containerBoxPx(parent, stageSize.w, stageSize.h, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }, parentPoint?.width) : undefined;
                const multiOrderIdx = selectedLayerIds.indexOf(layer.id);
                const isSelected =
                  !isPlaying && (multiOrderIdx >= 0 || layer.id === selectedLayerId);
                const isMultiGroup = !isPlaying && selectedLayerIds.length > 1;
                const isEditing = !isPlaying && layer.id === editingLayerId;
                const effectiveLayer = resolveEffectiveLayerMotionProps(nested && parent ? containerChildRenderLayer(layer, parent, currentBeat.layers, stageSize.w, stageSize.h, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName }) : layer, currentBeat, doc);
                const motionLayer = evaluateMotionLayer(effectiveLayer, localSec, currentBeat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), resolveAudioLevelForLayer(doc, evalTimeSec, effectiveLayer));
                const ent = computeLayerEntranceTransform(
                  motionLayer,
                  localSec,
                  isMotionActive,
                  currentBeat.durationSec
                );
                const driftCurve =
                  isMotionActive && layer.easing && layer.easing !== 'auto'
                    ? clamp(
                        evaluateLayerEasingCurve(
                          layer.easing,
                          localSec,
                          Math.max(0.2, currentBeat.durationSec),
                          false
                        ),
                        0,
                        1.25
                      )
                    : localProgress;

                const driftDx =
                  isMotionActive && effectiveLayer.motionTarget ? effectiveLayer.motionTarget.dxPct * driftCurve : 0;
                const driftDy =
                  isMotionActive && effectiveLayer.motionTarget ? effectiveLayer.motionTarget.dyPct * driftCurve : 0;
                const driftScale =
                  isMotionActive && effectiveLayer.motionTarget ? 1 + effectiveLayer.motionTarget.dScale * driftCurve : 1;
                const driftRot =
                  isMotionActive && effectiveLayer.motionTarget ? effectiveLayer.motionTarget.dRotDeg * driftCurve : 0;

                const finalScale = isEditing ? 1 : motionLayer.scale * ent.scaleMul * driftScale;
                const blurPlan = isMotionActive ? stageMotionBlurPlan(layer, doc, currentBeat, localSec, mu, resolveAudioLevelForLayer(doc, evalTimeSec, layer)) : undefined;
                const finalRot = isEditing ? 0 : motionLayer.rotationDeg + driftRot + ent.rotAddDeg;
                /* v0.16.0: custom anchor pivot + shared 2.5D camera (same
                   evaluator as export/showcase; inactive = legacy pose). */
                const anchorX25 = clamp(motionLayer.anchorX ?? 0.5, -1, 2);
                const anchorY25 = clamp(motionLayer.anchorY ?? 0.5, -1, 2);
                const cam25dMain = !isEditing && camera25dCtx
                  ? evaluateLayer25dCameraTransform(
                      { kind: motionLayer.kind, z: motionLayer.z ?? layer.z ?? 0, parallaxWeight: motionLayer.parallaxWeight, dofExempt: motionLayer.dofExempt, blurPx: ent.blurPx + (motionLayer.blurPx ?? 0) },
                      camera25dCtx.state,
                      camera25dCtx.parallax,
                      camera25dCtx.dof,
                    )
                  : null;
                const cam25dMainActive = Boolean(cam25dMain?.active);
                const cam25dMainScale = cam25dMainActive ? finalScale * (cam25dMain!.effectiveZoom / Math.max(0.01, camera25dCtx!.state.zoom)) : finalScale;
                const cam25dMainPrefix = cam25dMainActive
                  ? `translate(${(((cam25dMain!.effectivePanXPct - camera25dCtx!.state.panXPct) / 100) * stageSize.w).toFixed(1)}px, ${(((cam25dMain!.effectivePanYPct - camera25dCtx!.state.panYPct) / 100) * stageSize.h).toFixed(1)}px) `
                  : '';

                // Counter-scale handle sizes so handles stay crisp regardless of layer.scale!
                const invScale = 1 / Math.max(0.45, finalScale);

                // Phase 6 (C2a): hidden matte sources never render (export skips them too).
                if (hiddenMatteIds.has(motionLayer.id)) {
                  return null;
                }

                // v0.17 PR3: worldPlane3d layers are hosted inside the WebGL
                // pass (Stage and Export agree) — no flat DOM twin.
                if (isWorldPlaneLayer(layer) && wantsThreeCanvas) return null;

                // Phase 6 (C2a): adjustment layers grade the full-stage below-composite.
                if (motionLayer.kind === 'adjustment') {
                  const adjCss = adjustmentCssFilter(motionLayer.adjustment);
                  const adjGlow = clampAdjustmentParams(motionLayer.adjustment).glow;
                  const adjGlowBlurPx = Math.max(4, motionLayer.adjustment?.blurPx ?? 8);
                  return (
                    <div
                      key={layer.id}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        zIndex: layer.layerRole === 'background' ? 1 : beatLayerStackZ(layer, splitZ),
                        backdropFilter: adjCss,
                        WebkitBackdropFilter: adjCss,
                        opacity: ent.opacity,
                        pointerEvents: 'none',
                      }}
                    >
                      {adjGlow > 0.005 && (
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            backdropFilter: `blur(${adjGlowBlurPx.toFixed(1)}px) brightness(1.5)`,
                            WebkitBackdropFilter: `blur(${adjGlowBlurPx.toFixed(1)}px) brightness(1.5)`,
                            mixBlendMode: 'screen',
                            opacity: adjGlow,
                            pointerEvents: 'none',
                          }}
                        />
                      )}
                    </div>
                  );
                }

                const matteStyleMain = matteMaskStyleFor(motionLayer, sortedBeatLayers, doc.format.aspectRatio, effectiveBeatDoc, palette, {
                  timeSec: localSec,
                  isPlaying: isMotionActive,
                  beat: currentBeat,
                  localProgress,
                  contentTransform: {
                    scale: cam25dMainScale,
                    dxPct: driftDx + ent.dxPx / Math.max(1, stageSize.w) * 100,
                    dyPct: driftDy + ent.dyPx / Math.max(1, stageSize.h) * 100,
                  },
                  contentRotationDeg: finalRot,
                });

                return (
                  <div
                    key={layer.id}
                    data-m2m-layer-id={layer.id}
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    onPointerDown={(e) => {
                      if (readOnly) return;
                      if (isPlaying || isEditing || isOrbitMode || isGlobalOverlayLayerId(layer.id) || vectorMode && layer.id === selectedLayerId && layer.kind === 'vector' && (vectorTool === 'node' || vectorTool === 'gradient')) return;
                      e.stopPropagation();

                      const additive =
                        e.shiftKey || e.metaKey || e.ctrlKey || isMultiSelectMode;
                      const alreadyInMulti =
                        selectedLayerIds.length > 1 && selectedLayerIds.includes(layer.id);
                      if (additive && !selectedLayerIds.includes(layer.id)) {
                        selectLayer(layer.id, { additive: true });
                        return;
                      }

                      if (!alreadyInMulti) {
                        selectLayer(layer.id);
                      }

                      if (layer.locked) return;
                      beginLayerDrag();
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

                      const activeGroupIds = alreadyInMulti
                        ? selectedLayerIds
                        : layer.groupId
                        ? currentBeat.layers.filter((candidate) => candidate.groupId === layer.groupId).map((candidate) => candidate.id)
                        : [layer.id];
                      const groupMembers =
                        activeGroupIds.length > 1
                          ? currentBeat.layers
                              .filter((l) => activeGroupIds.includes(l.id) && !l.locked)
                              .map((l) => ({ id: l.id, startX: l.x, startY: l.y, startScale: l.scale, startWidthPct: l.widthPct, startHeightScale: l.heightScale ?? 1 }))
                          : undefined;

                      dragStateRef.current = {
                        mode: 'move',
                        beatId: currentBeat.id,
                        layerId: layer.id,
                        groupMembers,
                        clickedMemberOfMulti: alreadyInMulti,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        centerClientX: 0,
                        centerClientY: 0,
                        startRadiusPx: 50,
                        startX: layer.x,
                        startY: layer.y,
                        startWidthPct: layer.widthPct,
                        startHeightScale: layer.heightScale ?? 1,
                        startScale: layer.scale,
                        moved: false,
                      };
                    }}
                    onDoubleClick={(e) => {
                      if (readOnly || isOrbitMode || layer.locked || isMultiSelectMode) return;
                      e.stopPropagation();
                      if (layer.kind === 'text' || layer.kind === 'metric' || layer.kind === 'widget') {
                        setEditingLayerId(layer.id);
                      }
                    }}
                    style={{
                      position: 'absolute',
                      left: local && parentPlane ? `${50 + (local.x + (motionLayer.x - effectiveLayer.x + driftDx) / 100 * stageSize.w) / parentPlane.width * 100}%` : `${motionLayer.x + driftDx}%`,
                      top: local && parentPlane ? `${50 + (local.y + (motionLayer.y - effectiveLayer.y + driftDy) / 100 * stageSize.h) / parentPlane.height * 100}%` : `${motionLayer.y + driftDy}%`,
                      ...(plane ? { height: `${plane.height}px`, transformStyle: 'preserve-3d' as const } : {}),
                      width: local && parentPlane ? `${local.width / parentPlane.width * 100 * motionLayer.widthPct / Math.max(0.001, effectiveLayer.widthPct)}%` : `${
                        layer.layerRole === 'background' && motionLayer.widthPct >= 95
                          ? 102
                          : isEditing && layer.kind === 'widget'
                            ? Math.max(motionLayer.widthPct, 78)
                            : motionLayer.widthPct
                      }%`,
                      minHeight: layer.layerRole === 'background' && motionLayer.widthPct >= 95 ? '102%' : undefined,
                      zIndex: layer.layerRole === 'background' ? 1 : isEditing ? 45 : isSelected ? 35 : beatLayerStackZ(layer, splitZ),
                      transformOrigin: `${Math.round(anchorX25 * 10000) / 100}% ${Math.round(anchorY25 * 10000) / 100}%`,
                      transform: `${cam25dMainPrefix}${editorLayerTransform(motionLayer, { dxPx: ent.dxPx, dyPx: ent.dyPx, scale: cam25dMainScale, rotationDeg: finalRot }, layer, currentBeat.layers)}`,
                      ...(motionLayer.clipContent || children.length && motionLayer.autoLayout && containerRadius(motionLayer, plane?.height ?? stageSize.h) > 0 ? { overflow: 'hidden' as const, borderRadius: `${containerRadius(motionLayer, plane?.height ?? stageSize.h)}px`, ...layerMaskCss(motionLayer) } : {}),
                      opacity: ent.opacity,
                      filter: cssLayerFilter(cam25dMainActive ? dofBlurDisplayPx(cam25dMain!.finalBlurPx, mu) + (blurPlan?.amountPx ?? 0) : ent.blurPx + motionLayer.blurPx + (blurPlan?.amountPx ?? 0), motionLayer.kind === 'model3d' && hasVolumetric3D && model3dHasRenderableSource(motionLayer) ? null : resolveLayerShadow(motionLayer.shadow, palette.fgAccent)),
                      backdropFilter: motionLayer.glassmorphic?.enabled
                        ? `blur(${motionLayer.glassmorphic.blurPx}px) saturate(1.65)`
                        : cssBackdropFilter(motionLayer.backdropBlurPx),
                      WebkitBackdropFilter: motionLayer.glassmorphic?.enabled
                        ? `blur(${motionLayer.glassmorphic.blurPx}px) saturate(1.65)`
                        : cssBackdropFilter(motionLayer.backdropBlurPx),
                      borderRadius: motionLayer.clipContent || children.length && motionLayer.autoLayout && containerRadius(motionLayer, plane?.height ?? stageSize.h) > 0 ? `${containerRadius(motionLayer, plane?.height ?? stageSize.h)}px` : '6px',
                      ...(motionLayer.glassmorphic?.enabled
                        ? {
                            background: palette.isDarkStage
                              ? `rgba(255,255,255,${(motionLayer.glassmorphic.tintOpacity * 0.55).toFixed(2)})`
                              : `rgba(255,255,255,${motionLayer.glassmorphic.tintOpacity.toFixed(2)})`,
                            border: `1px solid rgba(255,255,255,${motionLayer.glassmorphic.borderOpacity.toFixed(2)})`,
                            borderRadius: `${layerCornerRadius(motionLayer)}px`,
                            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.58), inset 0 -1px 0 rgba(147,197,253,0.22), 0 12px 32px rgba(15,23,42,0.14)',
                          }
                        : {}),
                      mixBlendMode: cssBlendMode(motionLayer.blendMode) as React.CSSProperties['mixBlendMode'],
                      // Phase B (Bug 2): editorialMaskSlide bottom clip gets 0.25em headroom so descenders never slice mid-glyph.
                      clipPath: ent.clipInsetPct > 0 ? `inset(-0.25em 0 ${ent.clipInsetPct}% 0)` : undefined,
                      ...matteStyleMain,
                      outline:
                        isSelected && !isEditing && !isOrbitMode
                          ? `${2 * invScale}px ${layer.locked ? 'dashed' : 'solid'} ${palette.fgAccent}`
                          : undefined,
                      outlineOffset: `${5 * invScale}px`,
                      cursor: isPlaying || isOrbitMode || readOnly ? 'default' : layer.locked ? 'not-allowed' : 'grab',
                      pointerEvents: isOrbitMode || isGlobalOverlayLayerId(layer.id) ? 'none' : 'auto',
                    }}
                  >
                    {blurPlan && <MotionBlurGhostVisuals plan={blurPlan} baseScale={finalScale} layer={motionLayer} doc={effectiveBeatDoc} palette={palette} mu={mu} localTimeSec={localSec} localProgress={localProgress} siblings={currentBeat.layers} beat={currentBeat} beatDurationSec={currentBeat.durationSec} />}
                    <StageLayerVisual
                      layer={motionLayer}
                      doc={effectiveBeatDoc}
                      palette={palette}
                      mu={mu}
                      localTimeSec={localSec}
                      localProgress={localProgress}
                      isPlaying={isMotionActive}
                      isEditing={isEditing}
                      webGlActive={hasVolumetric3D}
                      editorCanvas
                      siblings={currentBeat.layers}
                      beat={currentBeat}
                      beatDurationSec={currentBeat.durationSec}
                      audioLevel={resolveAudioLevelForLayer(doc, evalTimeSec, motionLayer)}
                      camera25dState={camera25dCtx?.state}
                      onPatchLayer={(summary, patch) => updateSelectedLayer(summary, patch)}
                      onEndInlineEdit={() => setEditingLayerId(null)}
                    />
                    {children.map((child) => renderLayer(child, true))}
                    {(motionLayer.frameDecoration ?? 'none') !== 'none' && (
        <div aria-hidden="true" style={{ position: 'absolute', inset: '-0.25em 0', pointerEvents: 'none' }}>
          <FrameDecorationOverlay layer={motionLayer} />
        </div>
      )}
                    {revealEffectActive(motionLayer, localSec) && (
                      <RevealEffectOverlay layer={motionLayer} progress={revealEnvelopeProgress(motionLayer, localSec)} />
                    )}

                    {vectorMode && !isPlaying && isSelected && layer.kind === 'vector' && !layer.locked && (vectorTool === 'node' || vectorTool === 'gradient') && <VectorNodeOverlay key={layer.id} layer={resolveVectorSymbol(doc, layer)} beatId={currentBeat.id} />}

                    {/* Multi-Select Badge Indicator */}
                    {isSelected && isMultiGroup && !isEditing && !isOrbitMode && (
                      <div
                        style={{
                          position: 'absolute',
                          top: '-12px',
                          left: '-10px',
                          transform: `translate(-35%, -35%) scale(${invScale.toFixed(2)})`,
                          minWidth: '20px',
                          height: '20px',
                          padding: '0 6px',
                          borderRadius: '999px',
                          background: palette.fgAccent,
                          color: '#FFFFFF',
                          fontSize: 'var(--m2m-font-sm)',
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                          pointerEvents: 'none',
                          zIndex: 36,
                        }}
                      >
                        {multiOrderIdx + 1}
                      </div>
                    )}

                    {/* Explicit On-Element Padlock Pill when Selected & Locked */}
                    {isSelected && !isMultiGroup && !isEditing && !isOrbitMode && layer.locked && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          updateSelectedLayer('Unlocked element via on-canvas padlock', { locked: false });
                        }}
                        style={{
                          position: 'absolute',
                          top: '-14px',
                          right: '-8px',
                          transform: `translateY(-50%) scale(${invScale.toFixed(2)})`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 8px',
                          borderRadius: '999px',
                          border: 'none',
                          background: palette.fgAccent,
                          color: '#FFFFFF',
                          fontSize: 'var(--m2m-font-sm)',
                          fontWeight: 700,
                          cursor: 'pointer',
                          zIndex: 35,
                          boxShadow: '0 3px 10px rgba(0,0,0,0.45)',
                        }}
                        title="Tap padlock to unlock element movement"
                      >
                        <Lock size={11} /> Locked · Tap to Unlock
                      </button>
                    )}

                    {/* FULL 8-HANDLE BOUNDING BOX: 4 Corners (Scale Size) + 4 Edges (Width & Height)! */}
                    {!readOnly && isSelected && !isMultiGroup && !isEditing && !isOrbitMode && !layer.locked && !(vectorMode && layer.kind === 'vector' && vectorTool !== 'select') && (
                      <>
                        {(
                          [
                            { id: 'nw' as const, left: '-5px', top: '-5px', cursor: 'nwse-resize', corner: true },
                            { id: 'ne' as const, right: '-5px', top: '-5px', cursor: 'nesw-resize', corner: true },
                            { id: 'sw' as const, left: '-5px', bottom: '-5px', cursor: 'nesw-resize', corner: true },
                            { id: 'se' as const, right: '-5px', bottom: '-5px', cursor: 'nwse-resize', corner: true },
                            { id: 'w' as const, left: '-5px', top: '50%', cursor: 'ew-resize', corner: false, verticalPill: true },
                            { id: 'e' as const, right: '-5px', top: '50%', cursor: 'ew-resize', corner: false, verticalPill: true },
                            { id: 'n' as const, left: '50%', top: '-5px', cursor: 'ns-resize', corner: false, verticalPill: false },
                            { id: 's' as const, left: '50%', bottom: '-5px', cursor: 'ns-resize', corner: false, verticalPill: false },
                          ] as const
                        ).map((h) => {
                          const posStyle: React.CSSProperties = {
                            position: 'absolute',
                            ...('left' in h ? { left: h.left } : {}),
                            ...('right' in h ? { right: h.right } : {}),
                            ...('top' in h ? { top: h.top } : {}),
                            ...('bottom' in h ? { bottom: h.bottom } : {}),
                            width: '26px',
                            height: '26px',
                            transform: `translate(${
                              'left' in h && h.left === '50%' ? '-50%' : 'left' in h ? '-35%' : '35%'
                            }, ${
                              'top' in h && h.top === '50%' ? '-50%' : 'top' in h ? '-35%' : '35%'
                            }) scale(${invScale.toFixed(2)})`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: h.cursor,
                            zIndex: 30,
                          };

                          const dotStyle: React.CSSProperties = h.corner
                            ? {
                                width: '11px',
                                height: '11px',
                                borderRadius: '50%',
                                background: '#FFFFFF',
                                border: `2.5px solid ${palette.fgAccent}`,
                                boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
                              }
                            : {
                                width: h.verticalPill ? '7px' : '18px',
                                height: h.verticalPill ? '18px' : '7px',
                                borderRadius: '999px',
                                background: palette.fgAccent,
                                border: '1.5px solid #FFFFFF',
                                boxShadow: '0 2px 6px rgba(0,0,0,0.4)',
                              };

                          return (
                            <div
                              key={h.id}
                              onPointerDown={(e) => beginHandleResize(e, layer, h.id)}
                              title={
                                h.corner
                                  ? 'Drag corner to scale size'
                                  : h.verticalPill
                                  ? 'Drag left/right edge to adjust width'
                                  : 'Drag top/bottom edge to adjust height'
                              }
                              style={posStyle}
                            >
                              <div style={dotStyle} />
                            </div>
                          );
                        })}
                      </>
                    )}
                  </div>
                );
              };
              /* v0.16.2 (Living 2.5D Phase 3): lighting2d preview overlays,
                 interleaved into the stack at each pass's compositeZ so
                 layers above stay untouched (export runs the exact group
                 pipeline). Absent lighting2d = legacy stack, unchanged. */
              const lightingOverlayItems = (currentBeat.lighting2d ?? [])
                .filter((pass) => pass.enabled)
                .map((pass) => {
                  const matchedLayers = currentBeat.layers.filter((l) => layerMatchesLightingPass(l, pass, currentBeat.layers, (candidate) => containerParent(candidate, currentBeat.layers)));
                  const maxMatchedZ = matchedLayers.reduce((acc, l) => Math.max(acc, l.z ?? 0), 0);
                  const rects: MatchedRect[] = matchedLayers.map((l) => {
                    const b = measureLayerBox(l, doc.format.aspectRatio, { archetype: doc.typography.archetype, customFontName: doc.brandKit.customFontName });
                    return { leftPct: b.left, topPct: b.top, widthPct: b.widthPct, heightPct: b.heightPct };
                  });
                  return {
                    pass,
                    compositeZ: pass.compositeZ ?? maxMatchedZ,
                    node: (
                      <Lighting2dStageOverlay
                        key={`light2d-${pass.id}`}
                        pass={pass}
                        matchedRects={rects}
                        beatId={currentBeat.id}
                        timeSec={localSec}
                        stageW={stageSize.w}
                        stageH={stageSize.h}
                        cameraState={camera25dCtx?.state}
                      />
                    ),
                  };
                });
              const topLevelLayers = sortedBeatLayers.filter((layer) => !containerParent(layer, currentBeat.layers));
              return topLevelLayers.map((layer, idx) => {
                const nextZ = idx + 1 < topLevelLayers.length ? (topLevelLayers[idx + 1].z ?? 0) : Infinity;
                const layerZ = layer.z ?? 0;
                const before = idx === 0 ? lightingOverlayItems.filter((o) => o.compositeZ < layerZ) : [];
                const after = lightingOverlayItems.filter((o) => layerZ <= o.compositeZ && o.compositeZ < nextZ);
                const nodes = [...before.map((o) => o.node), renderLayer(layer), ...after.map((o) => o.node)];
                return <React.Fragment key={layer.id}>{nodes}</React.Fragment>;
              });
              })()}
              {isMotionActive &&
                currentBeat.layers.map((layer) => {
                  if (!layer.particleBurst) return null;
                  const motionLayer = evaluateMotionLayer(layer, localSec, currentBeat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), resolveAudioLevelForLayer(doc, evalTimeSec, layer));
                  const parts = evaluateParticles(motionLayer, localSec, [palette.fgAccent, palette.fgAccent2, '#FFFFFF']);
                  if (!parts.length) return null;
                  return (
                    <div key={`${layer.id}-particles`} style={{ position: 'absolute', left: `${motionLayer.x}%`, top: `${motionLayer.y}%`, width: 0, height: 0, pointerEvents: 'none', zIndex: 40 }}>
                      {parts.map((part, partIdx) => (
                        <span
                          key={partIdx}
                          style={{
                            position: 'absolute',
                            width: `${(part.wPct / 100) * stageSize.w}px`,
                            height: `${(part.hPct / 100) * stageSize.w}px`,
                            background: part.color,
                            opacity: part.opacity,
                            borderRadius: layer.particleBurst?.kind === 'sparkle' ? '1px' : '2px',
                            transform: `translate(-50%, -50%) translate(${(part.dxPct / 100) * stageSize.w}px, ${(part.dyPct / 100) * stageSize.w}px) rotate(${part.rotDeg}deg)`,
                          }}
                        />
                      ))}
                    </div>
                  );
                })}
            </div>

            {/* Matched morphId layers glide continuously outside beat transition containers */}
            {dualComp?.outgoingBeat && dualComp.morphPairs.length > 0 && (
              <div style={{ position: 'absolute', inset: 0, transformStyle: 'flat', pointerEvents: 'none' }}>
                {dualComp.morphPairs.map((pair) => {
                  const audioLv = resolveAudioLevelForLayer(doc, evalTimeSec, pair.incomingLayer);
                  const outDoc = resolveBeatEffectiveDoc(doc, dualComp.outgoingBeat!);
                  const bakedOut = bakeLayerPoseForMorph(
                    pair.outgoingLayer,
                    dualComp.outgoingBeat!,
                    outDoc,
                    dualComp.outgoingLocalSec,
                    audioLv
                  );
                  const bakedIn = bakeLayerPoseForMorph(
                    pair.incomingLayer,
                    currentBeat,
                    effectiveBeatDoc,
                    localSec,
                    audioLv
                  );
                  const morphed = interpolateMorphedLayer(bakedOut, bakedIn, dualComp.transitionProgress);
                  return (
                    <PassiveStageLayerView
                      key={`morph-${pair.morphKey}`}
                      layer={morphed}
                      beat={currentBeat}
                      doc={effectiveBeatDoc}
                      siblings={currentBeat.layers}
                      palette={palette}
                      mu={mu}
                      localTimeSec={localSec}
                      localProgress={localProgress}
                      isPlaying={isMotionActive}
                      audioLevel={audioLv}
                      webGlActive={hasVolumetric3D}
                      alreadyEvaluated
                      editorCanvas
                      zIndex={26}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Persistent Above-Beat Global Overlays (unaffected by beat transition container) */}
          {aboveGlobalLayers.length > 0 && (
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 41 }}>
              {aboveGlobalLayers.filter((layer) => !containerParent(layer, aboveGlobalLayers)).map((gLayer) => (
                <PassiveStageLayerView
                  key={gLayer.id}
                  layer={gLayer}
                  beat={currentBeat}
                  doc={effectiveBeatDoc}
                  siblings={globalSiblings}
                  palette={palette}
                  mu={mu}
                  localTimeSec={localSec}
                  localProgress={localProgress}
                  isPlaying={isMotionActive}
                  audioLevel={resolveAudioLevelForLayer(doc, evalTimeSec, gLayer)}
                  webGlActive={hasVolumetric3D}
                  editorCanvas
                  zIndex={41}
                />
              ))}
            </div>
          )}

          {/* Flood Shape-Morph Transition Overlay */}
          {effectiveFloodProgress > 0.01 && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: `${Math.hypot(stageSize.w, stageSize.h) * 1.15}px`,
                height: `${Math.hypot(stageSize.w, stageSize.h) * 1.15}px`,
                borderRadius: '50%',
                background: palette.fgAccent,
                transform: `translate(-50%, -50%) scale(${effectiveFloodProgress.toFixed(3)})`,
                opacity: 0.88,
                pointerEvents: 'none',
                zIndex: 41,
              }}
            />
          )}

          {/* Shared Stage PostFX (bloom + vignette + film grain) */}
          <PostFxOverlay
            postFx={resolvePostFx(effectiveBeatDoc.background.postFx, { toneMappingLook: effectiveBeatDoc.background.toneMappingLook })}
            timeSec={evalTimeSec}
            disableBloom={!chromeTierProfile.cssBloom}
            zIndexBase={43}
            stageMood={effectiveBeatDoc.background.stageMood}
          />

          {/* Smart Center Alignment Snap Hairlines */}
          {snapGuides.x50 && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: 0,
                bottom: 0,
                width: '1px',
                background: '#2BB8E6',
                pointerEvents: 'none',
              }}
            />
          )}
          {snapGuides.y50 && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: 0,
                right: 0,
                height: '1px',
                background: '#2BB8E6',
                pointerEvents: 'none',
              }}
            />
          )}

          {/* Milestone B (Phase 5 item 10): magnetic sibling guides + Alt distance HUD (preview-only). */}
          {smartSnap.guides.map((guide, gi) =>
            guide.axis === 'v' ? (
              <div
                key={`sg-v-${gi}`}
                style={{
                  position: 'absolute',
                  left: `${guide.pos}%`,
                  top: 0,
                  bottom: 0,
                  width: '1px',
                  background: '#B388FF',
                  pointerEvents: 'none',
                }}
              />
            ) : (
              <div
                key={`sg-h-${gi}`}
                style={{
                  position: 'absolute',
                  top: `${guide.pos}%`,
                  left: 0,
                  right: 0,
                  height: '1px',
                  background: '#B388FF',
                  pointerEvents: 'none',
                }}
              />
            )
          )}
          {smartSnap.alt && smartSnap.distances.length > 0 && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                bottom: '8px',
                transform: 'translateX(-50%)',
                display: 'flex',
                gap: '8px',
                padding: '3px 10px',
                borderRadius: '999px',
                background: 'rgba(9, 11, 18, 0.78)',
                color: '#E9E4FF',
                fontSize: 'var(--m2m-font-sm)',
                fontFamily: 'var(--m2m-font-mono)',
                pointerEvents: 'none',
                whiteSpace: 'nowrap',
              }}
            >
              {smartSnap.distances.map((d, di) => (
                <span key={di}>{d.label}</span>
              ))}
            </div>
          )}

          {/* Phase 2b: watermark glued above every layer incl. adjustment overlays; no filter inheritance */}
          {doc.watermark.enabled && doc.watermark.tier === 'free' && (
            <img
              src={m2WatermarkSrc}
              alt="M2 Watermark"
              style={{
                position: 'absolute',
                zIndex: 2147483647,
                ...watermarkPosStyle,
                height: `${Math.max(13, Math.round(stageSize.h * 0.026))}px`,
                width: 'auto',
                opacity: doc.watermark.opacity,
                pointerEvents: 'none',
                filter: 'none',
                transform: 'none',
              }}
            />
          )}

          {safeZoneOverlay === 'grid' && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundImage:
                  'linear-gradient(to right, rgba(43,184,230,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(43,184,230,0.4) 1px, transparent 1px)',
                backgroundSize: '33.333% 33.333%',
                pointerEvents: 'none',
              }}
            />
          )}
        </div>
      </div>

      {/* Dedicated Non-Overlapping Bottom Transport Bar */}
      <div
        style={{
          height: compact ? '42px' : '48px',
          padding: '0 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          flexShrink: 0,
        }}
      >
        <div className="m2m-glass-hud">
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            style={{ height: '26px', padding: '0 11px', borderRadius: 'var(--m2m-radius-pill)', fontSize: '12px' }}
            onClick={togglePlaying}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ height: '26px', padding: '0 7px' }}
            onClick={() => seekTo(0)}
            title="Restart from 0.0s"
          >
            <RotateCcw size={13} />
          </button>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{
              height: '26px',
              padding: '0 7px',
              color:
                (doc.audio.sfxEnabled === false ||
                  (doc.audio.soundPack === 'silent' &&
                    !doc.beats.some((b) =>
                      b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
                    ))) &&
                (doc.audio.musicEnabled === false ||
                  (doc.audio.musicBed === 'none' &&
                    !doc.audio.customMusicDataUrl &&
                    !doc.audio.openverseMusicUrl)) &&
                !doc.audio.voiceoverEnabled &&
                !doc.audio.metronomeEnabled
                  ? 'var(--m2m-text-muted)'
                  : 'var(--m2m-ok)',
            }}
            onClick={() => {
              stopPreviewAudioUrl();
              mutateDoc(
                'toggle_stage_mute',
                'Toggled stage master sound',
                (d) => {
                  const hasElementCues =
                    d.audio.elementSfxEnabled !== false &&
                    d.beats.some((b) =>
                      b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
                    );
                  const anySoundActive =
                    (d.audio.sfxEnabled !== false && (d.audio.soundPack !== 'silent' || hasElementCues)) ||
                    (d.audio.musicEnabled !== false &&
                      (d.audio.musicBed !== 'none' ||
                        Boolean(d.audio.customMusicDataUrl) ||
                        Boolean(d.audio.openverseMusicUrl))) ||
                    d.audio.voiceoverEnabled ||
                    d.audio.metronomeEnabled;

                  if (anySoundActive) {
                    const voRestored = d.audio.voiceoverEnabled ? restoreVisualTimingOnVoiceOff(d) : d;
                    return {
                      ...voRestored,
                      audio: {
                        ...voRestored.audio,
                        sfxEnabled: false,
                        musicEnabled: false,
                        voiceoverEnabled: false,
                        metronomeEnabled: false,
                      },
                    };
                  }
                  const mood = d.background.stageMood;
                  const tailoredPack =
                    mood === 'espressoVelvet' || mood === 'editorialIvory' || mood === 'warmPaper'
                      ? ('editorialAnalog' as const)
                      : mood === 'midnightNavy' || mood === 'cyberViolet' || mood === 'alabasterGrid'
                      ? ('cleanGlass' as const)
                      : ('warmTactile' as const);
                  const tailoredBed =
                    mood === 'espressoVelvet' || mood === 'editorialIvory'
                      ? ('editorialDrone' as const)
                      : mood === 'midnightNavy' || mood === 'cyberViolet'
                      ? ('minimalPluck' as const)
                      : mood === 'crimsonNoir' || mood === 'studioCyclorama'
                      ? ('lofiChord' as const)
                      : ('warmPulse' as const);
                  return {
                    ...d,
                    audio: {
                      ...d.audio,
                      sfxEnabled: true,
                      soundPack: d.audio.soundPack === 'silent' ? tailoredPack : d.audio.soundPack,
                      musicEnabled: true,
                      musicBed: d.audio.musicBed === 'none' ? tailoredBed : d.audio.musicBed,
                    },
                  };
                }
              );
            }}
            title={`Studio Audio: ${doc.audio.sfxEnabled === false ? 'SFX Off' : doc.audio.soundPack} + ${
              doc.audio.musicEnabled === false ? 'Music Off' : doc.audio.openverseMusicTitle || doc.audio.musicBed
            }${doc.audio.voiceoverEnabled ? ` + Voice (${doc.audio.ttsVoice})` : ''} — click to mute/unmute all audio`}
          >
            {(doc.audio.sfxEnabled === false ||
              (doc.audio.soundPack === 'silent' &&
                (doc.audio.elementSfxEnabled === false ||
                  !doc.beats.some((b) =>
                    b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
                  )))) &&
            (doc.audio.musicEnabled === false ||
              (doc.audio.musicBed === 'none' &&
                !doc.audio.customMusicDataUrl &&
                !doc.audio.openverseMusicUrl)) &&
            !doc.audio.voiceoverEnabled &&
            !doc.audio.metronomeEnabled ? (
              <VolumeX size={13} />
            ) : (
              <Volume2 size={13} />
            )}
          </button>

          <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-md)', color: 'var(--m2m-text-primary)', minWidth: '84px' }}>
            {currentTimeSec.toFixed(1)}s / {totalDuration.toFixed(1)}s
          </span>

          {!compact && (
            <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
              Beat {beatIndex + 1}/{doc.beats.length}
            </span>
          )}

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ height: '26px', padding: '0 7px' }}
            onClick={() => setFullscreenPreview((v) => !v)}
            title={fullscreenPreview ? 'Exit Fullscreen Preview (Esc)' : 'Fullscreen Canvas Preview'}
            aria-label={fullscreenPreview ? 'Exit Fullscreen Preview' : 'Fullscreen Canvas Preview'}
          >
            {fullscreenPreview ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>
    </div>
  );
};
