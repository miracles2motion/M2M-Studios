import { layerMotionBlurPlan } from '../stage/layerMotionBlur';
import { layerProjectionActive, resolveEditorLayerProjection, warpProjectedCanvas } from '../stage/layerProjection';
import { layerCornerRadius, layerMaskMode, maskLuminance } from '../stage/layerClip';
import { containerBoxPx, containerChildren, containerParent, containerRadius, containerChildRenderLayer, containerStagePosition } from '../stage/containerGeometry';
import { parseVectorViewBox, transformVectorPath } from '../vector/pathEditing';
import { foregroundSplitZ, hasAbove3dLayers, hasVolumetric3dBeat, layerIn3dPass, model3dRenderPlane, wantsThreePassCanvas, type RenderPlanePass } from '../stage/three/renderPlanes3d';
import { computePinFramePoses, drawPinLeaderToCtx, findPartObject, type PinFramePose } from '../stage/pinTo3d';
import { disposeWorldPlanes, isWorldPlaneLayer, syncWorldPlanes } from '../stage/three/worldPlane3d';
import { above3dShadowPlan, composeAbove3dPass } from '../stage/three/above3dShadow';
import JSZip from 'jszip';
import { computeParticles2D, particle2dGlyphGeometry } from '../stage/particle2dEngine';
import { clampTextBoxRadius, metricTextGeometry, resolveTextLineHeight } from '../stage/textMeasure';
import { paintVectorCanvas, vectorPathLength } from '../vector/vectorRendering';
import { paintRig2dToCanvas } from '../rig2d/rig2dCanvasRenderer';
import { applyLighting2dToContext } from '../stage/lighting2d/Lighting2dPass';
import { peekCompositor25dPool } from '../stage/compositor25d/Compositor25dPool';
import { Compositor25dTelemetryAccumulator, nowMs } from './compositor25dTelemetry';
import { resolveVectorSymbol } from '../vector/vectorScene';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import * as THREE from 'three';
import {
  computeEffectivePlaybackDurationSec,
  computeVoiceoverAutoSyncDoc,
} from '../audio/eventsBus';
import {
  decodeAudioDataUrlToPcm,
  requestAllBeatsTtsVoiceover,
} from '../audio/liveStudioAudioPlayer';
import { renderMasterMixBuffer, type MasterMixResult } from '../audio/musicAndMixEngine';
import {
  DEFAULT_CC0_CINEMA_WHOOSH,
  loadAndDecodeRealAudioClip,
  resolveCuratedCc0MusicLoop,
  resolveSndSpriteUrls,
  type DecodedStereoClip,
} from '../audio/openverseAudioClient';
import { isBeatTimingFixed, mergeAutoVoiceoverClips, remainingVoiceoverBeatIds } from '../audio/voiceoverState';
import type { ByokConfig } from '../store/studioStore';
import { ensureDocTypeFontsLoaded, resolveStageFontStack } from '../fonts/fontRegistry';
import { canvasFontShorthand, canvasFontStretch, resolveFontAxes } from '../fonts/fontAxes';
import { layoutTextOnPath } from '../text/textOnPath';
import { estimateLayerBoxPct } from '../ops/lintMotionDoc';
import { unscaledLayerBoxPx } from '../types/layerBoxModel';
import { pickReadableInk } from '../marketplace/wcagContrast';
import {
  clamp,
  easeOutQuint,
  evaluateLayerEasingCurve,
  lerp,
  monotoneSpline,
  posterizeTime,
  springEval,
} from '../stage/physics';
import {
  ensureMinContrast,
  watermarkInk,
  resolveLayerTextInk,
  resolveAccessibleStagePalette,
  resolveBeatEffectiveDoc,
  resolveHighlightMarker,
  type AccessibleStagePalette,
} from '../stage/stageContrast';
import { repairBrokenWordSlash, splitStyledTextLines, sliceStyledTextMarkup, tokenizeStyledTextLine, stripStyledTextMarkup, encodeStyledCharLines, scrambleDecodeLines, styledCharLines, SELECTION_EDGE, SELECTION_FILL } from '../text/styledTextMarkup';
import { addLetterSpacingEm, evaluateTextRange, groupRangeTokensByWord, resolveTextRangeParams } from '../text/textRangeAnimator';
import { inkCaptionFontFloorPx, inkCaptionSafeMaxWidthPx, resolveInkCaptionStroke } from '../text/inkCaptionPreset';
import { globalLayersForBeat } from '../stage/globalLayers';
import { clipMediaShapeCanvas, resolveMediaAspectRatio } from '../stage/mediaShapeUtils';
import {
  interpolateMorphedLayer,
  resolveDualBeatComposition,
  resolveEffectiveLayerMotionProps,
  type TransitionFrameParams,
} from '../stage/transitions';
import {
  barGrowthProgress,
  buildCatmullRomSegments,
  candleRevealProgress,
  candlestickModel,
  donutSegments,
  sampleCatmullRomCurve,
  tabIndicatorState,
} from '../stage/widgets/chartModel';
import { connectorPulsePhase, cursorClickProgress, cursorChoreographyPoseAt, duplicatorItemAt, duplicatorPoses, resolveIconSlug } from '../stage/primitives';
import { paintFrameDecorationCanvas, paintRevealEffectCanvas, revealEffectActive, revealEnvelopeProgress } from '../stage/revealOverlayPaint';
import { resolveFrameAsset } from '../stage/frameAssets';
import { canvasCompositeForBlend, hexToRgba, resolveLayerShadow } from '../stage/layerEffects';
import {
  adjustmentCanvasFilter,
  buildTrackMatteMask,
  clampAdjustmentParams,
  getPooledCanvas,
  releasePooledCanvases,
  isIdentityAdjustment,
  resolveTrackMatteSource,
} from '../stage/matteAdjustment';
import { paintFullStageBackgroundToCanvas } from '../stage/StageBackgroundRenderer';
import { loadExportSafeImage, loadExportSafeVideo } from '../media/mediaUrlLoader';
import { cameraFocusBlur, cameraWantsPlane2d, evaluateCameraMove, focalVerticalFovDeg, evaluateCursorFollowZoom, combineCameraFrames, evaluateContinuousCameraFrame, plane2dForegroundBlurPx } from '../stage/cameraEvaluator';
import { buildCamera25dContext, dofBlurDisplayPx, evaluateLayer25dCameraTransform, type Camera25dContext } from '../stage/camera2dParallax';
import { cameraWantsMacroFrustum, resolveCameraPlanes } from '../stage/macroCamera3d';
import { evaluateDynamicFocus, resolveCameraRefWorld, resolveCameraSpaceMatrix, resolveCameraStopList, resolveRefWorldData } from '../stage/three/cameraStops3d';
import { evaluateParticles } from '../stage/particleEvaluator';
import { resolveTextLayerColor } from '../stage/stageContrast';
import { computeLayerEntranceTransform } from '../stage/StageViewport';
import { duplicatorPathContext, evaluateMotionLayer } from '../stage/motionEvaluator';
import { isLayerActiveAt, layerStartSec, resolveLayerTimeWindow } from '../stage/layerTiming';
import { buildUploadedGlbGroup, evaluateUploadedGlbMotion, preloadUserGlb, uploadedGlbState } from '../stage/three/uploadedGlb';
import { preloadParametricScripts } from '../parametric/sceneBridge';
import { buildRigGroup3d, isChar3dRigLayer, isCutoutRigLayer, isRig3dLayer, poseRigGroup3d, rigLayerSignature } from '../stage/three/rigStage3d';
import { computeCutoutRigScale, createCutoutRig3d, cutoutLayerSignature, cutoutWalkPhaseAt, getCutoutFaceState, type CutoutRig3dHandle } from '../stage/three/cutoutRig3d';
import { char3dLayerSignature, char3dRigWidthMeters, computeChar3dRigScale, createChar3dRig3d, type Char3dHandle } from '../stage/three/char3d';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { getInstalledPackRegistry, getPackBinaries } from '../packs/packStore';
import { createInkAtmosphere3d, hasInkAtmosphere, type InkAtmosphere3dHandle } from '../stage/three/inkAtmosphere3d';
import { applyGltfHeroRig, isGltfHeroRigLayer, type GltfHeroRigHandle } from '../stage/three/gltfHeroRig';
import { resolveInkLookPalette } from '../stage/three/inkLookPresets';
import { resolveRigDefinition, withRigColors } from '../ai/rigLibrary';
import { buildAndUpdateInstancedWorld } from '../stage/three/instancedWorlds3d';
import { applyEnvironmentToGroup, envIntensityValue, layerReflectionPreset, reflectionEnvKey, resolveEnvBounce, resolveReflectionEnv, resolveSilhouetteState, syncPhysicalSkyScenes } from '../stage/three/materials3d';
import { applyToneMapping } from '../stage/three/toneMapping3d';
import { acquireStudioEnvRT, releaseStudioEnvRTs } from '../stage/three/materials3d';
import { ORBIT_RADIUS, computeStage3dBaseScale, createShadowCatcherFloor, filmProgressAt, fitDirectionalShadowFrustum, heroBoundingRadius, resolveCameraPose, resolveCameraTarget, resolveEffectiveFloorMode, isFlatCeramicLayer, resolveLightingRig } from '../stage/three/sceneRig3d';
import { isSettleSwarmLayer, prepareSettleBake } from '../stage/three/physicsSettle3d';
import { takeWasmFallbackWarnings } from '../stage/three/wasmFallback';
import { installShaderFailureReporter, takeShaderFailureWarnings } from '../stage/three/shaderFailures';
import { rigPartWithContrastStroke } from '../stage/rigPartContrast';
import { GRAIN_TILE_SIZE, bloomCanvasFilter, bloomDownscaleFactor, bloomPlan, chromaticAberrationMaxPx, chromaticAberrationPixels, gradeRgbaPixels, halationCanvasFilter, halationPlan, isGradeIdentity, overlayFxComposite, paintOverlayFxRgba, grainAlpha, grainOffsetPx, grainTileRgba, resolveFilmGrade, resolvePostFx, vignetteColors, vignetteGradient, darkStudioVignetteMood, type PostFxSettings } from '../stage/postFx2d';
import { buildProceduralForegroundGroup, isProceduralForegroundAssembly, proceduralForegroundSignature, sharedFrameForLayer, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { evaluateActionSequence, createRestPointResolver, applyAttachPose, type ActionState } from '../stage/actionSequence';
import { syncBeatFxAndDecals, skillFxStyleDefault } from '../stage/three/fx3d';
import { resolveWorldLightClockState, applyWorldLightClockToLights, syncWorldLightClockCelTint, syncWorldLightClockSky } from '../stage/three/worldLightClock';
import { prepareWorldBeat, resolveActorWorldPlacement } from '../stage/three/worldPlacement3d';
import { lintDocActorCollisions } from '../stage/three/actorCollision3d';
import { EXPORT_VERTEX_BUDGET, withVertexBudget } from '../stage/three/proceduralGeometry3d';
import { getDefaultWidgetData, widgetBorderColorWithOpacity } from '../stage/widgets/MotionWidgets';
import { countdownParts, formatAnimatedNumber, formatCountdownParts } from '../stage/numericMotion';
import { sanitizeNarrationDoc } from '../ops/narrationIntegrity';
import {
  normalizeMotionDoc,
  aspectRatioValue,
  resolvePixelDimensions,
  type BeatNode,
  type MotionDoc,
  type RenderDiagnosticEntry,
  type ResolutionTier,
  type StageLayer,
} from '../types/motionDoc';
import { registerDecodedAudioMix, resolveAudioLevelForLayer } from '../audio/audioReactiveLevels';
import { summarizeFrameTimes, type FrameProfileSummary } from './exportProfile';
import { disposeSsao, renderForegroundPass } from '../stage/three/ssao3d';
import { beatShadingRung, resolveScreenEdgeStyle, skillShadingRung } from '../stage/three/shading3d';
import { ensureLocalClipping } from '../stage/three/cutaway3d';
import { disposeObject3dResources } from '../stage/three/dispose3d';

type SplatModule = typeof import('../stage/three/splatBackground3d');

export type VideoExportFormat = 'mp4' | 'webm' | 'wav' | 'png_zip';
export type ShutterBlurSamples = 1 | 4 | 8 | 12;

export interface VideoExportProgress {
  phase: 'preparing_audio' | 'rendering_frames' | 'encoding_audio' | 'muxing' | 'completed';
  completedFrames: number;
  totalFrames: number;
  percent: number;
  message: string;
}

export interface VideoExportOptions {
  doc: MotionDoc;
  format?: VideoExportFormat;
  resolutionTier?: ResolutionTier;
  shutterSamples?: ShutterBlurSamples;
  includeAudio?: boolean;
  /** Explicit beat IDs whose timing must not change during voice synthesis; plan estimates are not locks. */
  preserveBeatIds?: readonly string[];
  byok?: ByokConfig;
  onSyncedDoc?: (syncedDoc: MotionDoc) => void;
  signal?: AbortSignal;
  onProgress?: (progress: VideoExportProgress) => void;
}

export interface VideoExportOutcome {
  ok: boolean;
  aborted?: boolean;
  blob: Blob | null;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationSec: number;
  elapsedMs: number;
  encoderLabel: string;
  diagnostic: RenderDiagnosticEntry;
  /** Blueprint export polish: per-frame render timing for the recording path (report only). */
  frameProfile?: FrameProfileSummary;
  error?: string;
}

export function detectWebCodecsCapabilities(): {
  hasVideoEncoder: boolean;
  hasAudioEncoder: boolean;
  hasMediaRecorder: boolean;
} {
  return {
    hasVideoEncoder: typeof globalThis !== 'undefined' && 'VideoEncoder' in globalThis,
    hasAudioEncoder: typeof globalThis !== 'undefined' && 'AudioEncoder' in globalThis,
    hasMediaRecorder: typeof globalThis !== 'undefined' && 'MediaRecorder' in globalThis,
  };
}

/**
 * Encodes stereo `Float32Array` channels (`-1..+1`) into a standard RIFF WAVE
 * 16-bit PCM `Uint8Array` (`48,000 Hz` default). Zero-copy ready for ZIP or Blob.
 */
export function encodeStereoWavBytes(
  left: Float32Array,
  right: Float32Array,
  sampleRate = 48000
): Uint8Array {
  const numChannels = 2;
  const bytesPerSample = 2;
  const frameCount = Math.min(left.length, right.length);
  const dataByteLength = frameCount * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true); // 16-bit
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    const l = Math.max(-1, Math.min(1, left[i] || 0));
    const r = Math.max(-1, Math.min(1, right[i] || 0));
    view.setInt16(offset, l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff), true);
    offset += 2;
    view.setInt16(offset, r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff), true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Encodes stereo `Float32Array` channels (`-1..+1`) into a standard RIFF WAVE
 * 16-bit PCM `audio/wav` Blob (`48,000 Hz` default). Works in Browser & Node/Vitest.
 */
export function encodeStereoWavBlob(
  left: Float32Array,
  right: Float32Array,
  sampleRate = 48000
): Blob {
  const bytes = encodeStereoWavBytes(left, right, sampleRate);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/**
 * Loads all real audio assets referenced by `doc` (SND sprite, Openverse CC0 music/SFX,
 * uploaded music, and BYOK per-beat voiceovers) and renders the `-1.0 dBTP` `48,000 Hz` master mix.
 */
export async function prepareExportMasterAudio(doc: MotionDoc, preserveBeatIds?: ReadonlySet<string>): Promise<MasterMixResult> {
  let spriteClip: DecodedStereoClip | null = null;
  let transitionClip: DecodedStereoClip | null = null;
  let musicLeft: Float32Array | undefined;
  let musicRight: Float32Array | undefined;
  let musicSampleRate: number | undefined;
  const decodedVoiceovers: Record<string, Float32Array> = {};

  const isBrowserWithAudio =
    typeof window !== 'undefined' && !/jsdom/i.test(navigator.userAgent || '');

  const AudioCtxCtor =
    typeof OfflineAudioContext !== 'undefined'
      ? OfflineAudioContext
      : typeof window !== 'undefined'
      ? ((window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
          .webkitOfflineAudioContext ?? null)
      : null;

  const sfxActive = doc.audio.sfxEnabled !== false;
  const elementSfxActive = sfxActive && doc.audio.elementSfxEnabled !== false;
  const musicActive = doc.audio.musicEnabled !== false;

  // Always decode inline base64 data URLs (`customMusicDataUrl` & Track 3 `voiceoverAudioDataUrl`)
  // across ALL environments (pure-JS RIFF/WAVE + OfflineAudioContext/AudioContext)
  if (musicActive && doc.audio.customMusicDataUrl) {
    const dec = await decodeAudioDataUrlToPcm(doc.audio.customMusicDataUrl);
    if (dec) {
      musicLeft = dec.left;
      musicRight = dec.right;
      musicSampleRate = 48000;
    }
  }

  if (doc.audio.voiceoverEnabled) {
    for (const beat of doc.beats) {
      if (beat.voiceoverAudioDataUrl) {
        const dec = await decodeAudioDataUrlToPcm(beat.voiceoverAudioDataUrl);
        if (dec) {
          decodedVoiceovers[beat.id] = dec.left;
        }
      }
    }
  }

  if (isBrowserWithAudio && AudioCtxCtor) {
    const decodeCtx = new AudioCtxCtor(2, 4800, 48000);

    const hasExplicitLayerCues =
      elementSfxActive &&
      doc.beats.some((b) =>
        b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
      );

    if (sfxActive && (doc.audio.soundPack !== 'silent' || hasExplicitLayerCues)) {
      const packToLoad = doc.audio.soundPack !== 'silent' ? doc.audio.soundPack : 'warmTactile';
      const spriteInfo = resolveSndSpriteUrls(packToLoad);
      if (spriteInfo) {
        spriteClip = await loadAndDecodeRealAudioClip(
          decodeCtx,
          spriteInfo.primaryUrl,
          spriteInfo.fallbackUrl
        );
      }
      if (doc.audio.soundPack !== 'silent' && doc.audio.transitionSfxEnabled !== false) {
        const sfxUrl = doc.audio.customTransitionSfxUrl || DEFAULT_CC0_CINEMA_WHOOSH.url;
        transitionClip = await loadAndDecodeRealAudioClip(decodeCtx, sfxUrl);
      }
    }

    if (musicActive && !musicLeft) {
      if (doc.audio.openverseMusicUrl) {
        const clip = await loadAndDecodeRealAudioClip(decodeCtx, doc.audio.openverseMusicUrl);
        if (clip) {
          musicLeft = clip.left;
          musicRight = clip.right;
          musicSampleRate = clip.sampleRate;
        }
      } else if (doc.audio.musicBed !== 'none') {
        const loop = resolveCuratedCc0MusicLoop(doc.audio.musicBed, doc.background.stageMood);
        if (loop) {
          const clip = await loadAndDecodeRealAudioClip(decodeCtx, loop.url);
          if (clip) {
            musicLeft = clip.left;
            musicRight = clip.right;
            musicSampleRate = clip.sampleRate;
          }
        }
      }
    }
  }

  return renderMasterMixBuffer(doc, {
    sampleRate: 48000,
    includeMetronome: false,
    spriteClip,
    customTransitionClip: transitionClip,
    customMusicLeft: musicLeft,
    customMusicRight: musicRight,
    customMusicSampleRate: musicSampleRate,
    decodedVoiceovers,
    preserveBeatIds,
  });
}

/* ==========================================================================
   Offscreen Three.js WebGL2 Export Rig (uploaded GLB models, 3D rigs, worlds)
   ========================================================================== */

export class OffscreenThreeExportRig {
  get available(): boolean { return Boolean(this.renderer); }
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private bgScene: THREE.Scene | null = null;
  private fgScene: THREE.Scene | null = null;
  private bgCamera: THREE.PerspectiveCamera | null = null;
  private fgCamera: THREE.PerspectiveCamera | null = null;
  /** v0.17 PR3: pinTo3d poses from the latest main renderPass (frame %). */
  lastPinFrame: PinFramePose[] = [];
  private worldBgGroup: THREE.Group | null = null;
  private splatBgGroup: THREE.Group | null = null;
  private ssaoStrength = 0;
  private layersGroup: THREE.Group | null = null;
  private shadowFloor: THREE.Mesh | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private fillLight: THREE.HemisphereLight | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private lastReflectionEnv = reflectionEnvKey('studio');
  private splatMod: SplatModule | null = null;
  private layerCache = new Map<string, { sig: string; group: THREE.Group }>();
  /** Ink-Story-Shorts Phase 2: cut-out billboard handles by layer id. */
  private cutoutHandles = new Map<string, CutoutRig3dHandle>();
  private char3dHandles = new Map<string, Char3dHandle>();
  private gltfHeroHandles = new Map<string, GltfHeroRigHandle>();
  private inkAtmosphereHandle: InkAtmosphere3dHandle | null = null;
  private inkAtmosphereKey = '';

  /** v0.12.12 Part 2.8: restart the frame-accumulated WebGL render stats. */
  resetInfoStats(): void {
    try {
      this.renderer?.info.reset();
    } catch { /* renderer disposed */ }
  }

  /** Blueprint R7 / Pillar 5: build the seeded splat background (same specs as Stage) and wait for Spark. */
  async attachSplatBackground(doc: MotionDoc): Promise<void> {
    const cfg = doc.background.splatBackground;
    this.ssaoStrength = doc.background.postFx?.ssao ?? 0;
    if (!cfg || !this.renderer || !this.bgScene || !this.splatBgGroup) return;
    const mod = await import('../stage/three/splatBackground3d');
    this.splatMod = mod;
    // v0.12.12 Part 1.1: initSplatBackgroundPass is the shared WASM boundary —
    // a blocked WebAssembly build resolves null (warning recorded) instead of
    // rejecting, so Storyboard PNG / MP4 export never hard-crash here.
    await mod.initSplatBackgroundPass(this.renderer, this.bgScene, this.splatBgGroup, cfg);
  }

  /**
   * Ink-Story-Shorts Phase 2: pre-build every cut-out billboard rig in the
   * document and await its texture readiness before Frame 0 is captured, so
   * an export never races an SVG decode (the per-frame sync then reuses the
   * cached groups/handles verbatim — same single module as the live Stage).
   */
  async prepareCutoutRigs(doc: MotionDoc): Promise<void> {
    if (!this.layersGroup || !this.available) return;
    const pending: Promise<void>[] = [];
    for (const beat of doc.beats) {
      for (const layer of beat.layers) {
        if (!isCutoutRigLayer(layer) || !layer.cutoutRig) continue;
        const sig = cutoutLayerSignature(layer, doc.inkShortProfile);
        const existing = this.layerCache.get(layer.id);
        if (existing && existing.sig === sig && this.cutoutHandles.has(layer.id)) {
          pending.push(this.cutoutHandles.get(layer.id)!.ready);
          continue;
        }
        if (existing) {
          this.layersGroup.remove(existing.group);
          this.cutoutHandles.get(layer.id)?.dispose();
          this.cutoutHandles.delete(layer.id);
          disposeObject3dResources(existing.group);
          this.layerCache.delete(layer.id);
        }
        const handle = createCutoutRig3d(layer.cutoutRig, {
          faceRig: layer.faceRig,
          inkShortProfile: doc.inkShortProfile,
          opacity: layer.opacity,
        });
        this.cutoutHandles.set(layer.id, handle);
        this.layersGroup.add(handle.group);
        this.layerCache.set(layer.id, { sig, group: handle.group });
        pending.push(handle.ready);
      }
    }
    await Promise.all(pending);
  }

  /** Layer 2 (v0.14.20): pre-build every parametric 3D character before
   * Frame 0 (identical module as the live Stage; build is synchronous). */
  async prepareChar3dRigs(doc: MotionDoc): Promise<void> {
    if (!this.layersGroup || !this.available) return;
    const pending: Promise<void>[] = [];
    for (const beat of doc.beats) {
      for (const layer of beat.layers) {
        if (!isChar3dRigLayer(layer) || !layer.char3dRig) continue;
        const sig = char3dLayerSignature(layer, doc.inkShortProfile);
        const existing = this.layerCache.get(layer.id);
        if (existing && existing.sig === sig && this.char3dHandles.has(layer.id)) {
          pending.push(this.char3dHandles.get(layer.id)!.ready);
          continue;
        }
        if (existing) {
          this.layersGroup.remove(existing.group);
          this.char3dHandles.get(layer.id)?.dispose();
          this.char3dHandles.delete(layer.id);
          disposeObject3dResources(existing.group);
          this.layerCache.delete(layer.id);
        }
        const handle = createChar3dRig3d(layer.char3dRig, {
          faceRig: layer.faceRig,
          inkShortProfile: doc.inkShortProfile,
          opacity: layer.opacity,
        });
        this.char3dHandles.set(layer.id, handle);
        this.layersGroup.add(handle.group);
        this.layerCache.set(layer.id, { sig, group: handle.group });
        pending.push(handle.ready);
      }
    }
    await Promise.all(pending);
  }

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;

    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) {
      return;
    }

    try {
      const renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      // v0.14.15: a failed procedural-PBR compile is silent — the program
      // never links and the mesh draws nothing. Route it into the export
      // diagnostics so Flight Recorder names the dead material.
      ensureLocalClipping(renderer);
      installShaderFailureReporter(renderer);
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      // Wave 3A §1.1 (W3-G1): identical mapping to the Stage preview. The
      // constructor has no doc yet — the per-frame apply below writes the
      // authored pair before the first frame is drawn.
      applyToneMapping(renderer, undefined);
      renderer.autoClear = false;
      renderer.info.autoReset = false; // v0.12.12 Part 2.8: frame-accumulated stats parity with Stage.
      renderer.info.reset();

      const aspect = Math.max(0.2, width / Math.max(1, height));
      const bgScene = new THREE.Scene();
      const bgCamera = new THREE.PerspectiveCamera(38, aspect, 0.1, 60);
      bgCamera.position.set(0, 0, 8.5);
      bgScene.add(new THREE.HemisphereLight('#FFFFFF', '#181B2C', 1.1));
      const worldBgGroup = new THREE.Group();
      bgScene.add(worldBgGroup);
      // Blueprint R7 / Pillar 5: procedural splat background group, filled by attachSplatBackground(doc).
      const splatBgGroup = new THREE.Group();
      bgScene.add(splatBgGroup);
      this.splatBgGroup = splatBgGroup;

      const fgScene = new THREE.Scene();
      const envRT = acquireStudioEnvRT(renderer, 'studio');
      fgScene.environment = envRT.texture;
      bgScene.environment = envRT.texture;
      this.envRT = envRT;

      const fgCamera = new THREE.PerspectiveCamera(38, aspect, 0.1, 60);
      fgCamera.position.set(0, 0, 8.5);

      const fillLight = new THREE.HemisphereLight('#FFFFFF', '#22263A', 0.95);
      fgScene.add(fillLight);

      const keyLight = new THREE.DirectionalLight('#FFF9F0', 2.15);
      keyLight.position.set(4.2, 6.2, 5.8);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 24;
      keyLight.shadow.bias = -0.0006;
      keyLight.shadow.normalBias = 0.025;
      fgScene.add(keyLight);
      fgScene.add(keyLight.target);

      const rimLight = new THREE.DirectionalLight('#8FD7EF', 1.2);
      rimLight.position.set(-4.8, 2.8, -4.2);
      fgScene.add(rimLight);

      const shadowFloor = createShadowCatcherFloor(0.18);
      fgScene.add(shadowFloor);

      const layersGroup = new THREE.Group();
      fgScene.add(layersGroup);

      this.renderer = renderer;
      this.bgScene = bgScene;
      this.fgScene = fgScene;
      this.bgCamera = bgCamera;
      this.fgCamera = fgCamera;
      this.worldBgGroup = worldBgGroup;
      this.layersGroup = layersGroup;
      this.shadowFloor = shadowFloor;
      this.keyLight = keyLight;
      this.rimLight = rimLight;
      this.fillLight = fillLight;
    } catch {
      this.renderer = null;
    }
  }

  renderPass(params: {
    doc: MotionDoc;
    beat: BeatNode;
    palette: AccessibleStagePalette;
    timeSec: number;
    localSec: number;
    localProgress: number;
    camPitchDeg: number;
    camYawDeg: number;
    camRollDeg: number;
    camZoom: number;
    plane?: RenderPlanePass;
    onlyLayerIds?: ReadonlySet<string>;
  }): HTMLCanvasElement | null {
    if (
      !this.renderer ||
      !this.bgScene ||
      !this.fgScene ||
      !this.bgCamera ||
      !this.fgCamera ||
      !this.worldBgGroup ||
      !this.layersGroup ||
      !this.shadowFloor ||
      !this.keyLight ||
      !this.rimLight ||
      !this.fillLight
    ) {
      return null;
    }

    const {
      doc,
      beat,
      palette,
      timeSec,
      localSec,
      localProgress,
      camPitchDeg,
      camYawDeg,
      camRollDeg,
      camZoom,
      plane = 'all',
      onlyLayerIds,
    } = params;
    const splitZ = foregroundSplitZ(doc, beat);

    const aspect = this.fgCamera.aspect;
    const filmProgress = filmProgressAt(doc.beats.map((b) => b.durationSec), timeSec);
    // Macro 3D (v0.13.5): same stop/space/plane resolution as the Stage preview.
    const filmStopsActive = (doc.camera3dPath?.stops?.length ?? 0) >= 2;
    const spaceSource = filmStopsActive ? doc.camera3dPath : beat.camera;
    const spaceMatrix = resolveCameraSpaceMatrix(this.layerCache, spaceSource);
    const stopList = resolveCameraStopList({ doc, beat, filmProgress, localProgress, layerCache: this.layerCache, spaceMatrix });
    const macroActive = cameraWantsMacroFrustum(beat.camera)
      || (doc.camera3dPath?.stops?.some((stop) => stop.lookAtTarget || stop.focusTarget) ?? false)
      || (doc.camera3dPath?.nearPlane !== undefined && doc.camera3dPath.nearPlane < 0.05);

    const pose = resolveCameraPose({
      camPitchDeg, camYawDeg, camRollDeg, splinePoints: beat.camera?.splinePoints, localProgress,
      filmSplinePoints: doc.camera3dPath?.points,
      filmProgress,
      stops: stopList?.stops,
      stopProgress: stopList?.progress,
    });
    const fov = pose.focalMm !== undefined ? focalVerticalFovDeg(pose.focalMm) : 38 / Math.max(0.65, camZoom);
    const planes = resolveCameraPlanes(filmStopsActive ? doc.camera3dPath : beat.camera, macroActive, doc.beats.some((b) => b.coordinateSpace === 'worldMeters'));
    this.bgCamera.fov = fov;
    this.bgCamera.updateProjectionMatrix();
    this.fgCamera.fov = fov;
    this.fgCamera.near = planes.near;
    this.fgCamera.far = planes.far;
    this.fgCamera.updateProjectionMatrix();

    const macroFrustumHalfH = Math.tan((fov * Math.PI) / 360) * ORBIT_RADIUS;
    const macroFrustumHalfW = macroFrustumHalfH * aspect;
    let lookAtTargetLive: { live: [number, number, number]; rest: [number, number, number]; lagSec?: number } | undefined;
    if (beat.camera?.lookAtTarget) {
      const livePt = resolveCameraRefWorld(this.layerCache, beat.camera.lookAtTarget);
      const restPt = resolveRefWorldData(beat, beat.camera.lookAtTarget, macroFrustumHalfW, macroFrustumHalfH);
      if (livePt) lookAtTargetLive = { live: livePt, rest: restPt ?? livePt, lagSec: beat.camera.lookAtTarget.lagSec };
    }
    const target = resolveCameraTarget(beat, fov, aspect, localSec, {
      stopLookAt: pose.stopLookAt,
      stopLookAtIsWorld: pose.stopLookAtIsWorld,
      lookAtTarget: lookAtTargetLive,
      spaceMatrix,
    });
    this.fgCamera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    this.fgCamera.up.set(pose.up[0], pose.up[1], pose.up[2]);
    this.fgCamera.lookAt(target[0], target[1], target[2]);

    this.bgCamera.position.set(pose.backgroundPosition[0], pose.backgroundPosition[1], pose.backgroundPosition[2]);
    this.bgCamera.lookAt(0, 0, -2.5);

    const reflectionEnv = resolveReflectionEnv(doc.background.envPreset, doc.background.reflectionEnv);
    const reflectionKey = reflectionEnvKey(reflectionEnv, doc.background);
    if (this.lastReflectionEnv !== reflectionKey) {
      // Wave 3A §1.2: shared (renderer, preset + bounce) PMREM cache — no
      // per-frame PMREMGenerator bake, identical to the Stage preview.
      this.envRT = null;
      if (reflectionEnv !== 'none') this.envRT = acquireStudioEnvRT(this.renderer, reflectionEnv, doc.background);
      this.fgScene.environment = this.envRT?.texture ?? null; this.bgScene.environment = this.envRT?.texture ?? null; this.lastReflectionEnv = reflectionKey;
    }
    this.fgScene.environmentIntensity = envIntensityValue(doc.background.envIntensity);
    this.bgScene.environmentIntensity = envIntensityValue(doc.background.envIntensity);

    // v0.14.4 (G7): effective physical-sky env at document or layer level.
    let physicalSkyNeeded = reflectionEnv === 'physicalSky';
    const lighting = resolveLightingRig(doc.background.lightingRig, {
      dimKey: beat.layers.some(isFlatCeramicLayer),
    });
    this.fillLight.intensity = lighting.fillIntensity;
    this.fillLight.color.set(lighting.fillTint ?? '#FFFFFF'); // reset per rig: no tint leak from a previous preset
    this.keyLight.intensity = lighting.keyIntensity;
    // Phase 2c fidelity knobs (first model3d layer wins; defaults = legacy).
    const fidLayer = beat.layers.find((l) => l.kind === 'model3d' && (l.exposure3d !== undefined || l.keyLightIntensity3d !== undefined || l.shadowSoftness3d !== undefined));
    applyToneMapping(this.renderer, doc.background, fidLayer?.exposure3d);
    if (fidLayer?.keyLightIntensity3d !== undefined) this.keyLight.intensity = fidLayer.keyLightIntensity3d;
    this.keyLight.shadow.radius = fidLayer?.shadowSoftness3d ?? 1;
    this.keyLight.position.set(lighting.keyPosition[0], lighting.keyPosition[1], lighting.keyPosition[2]);
    this.rimLight.intensity = lighting.rimIntensity;
    this.rimLight.color.set(lighting.rimTint === 'accent' ? palette.fgAccent : palette.fgAccent2);

    const silState = resolveSilhouetteState(
      doc.background.flatSilhouetteMode,
      doc.background.silhouetteFlashAtPct ?? 0,
      localProgress
    );
    if (plane === 'above2d') this.renderer.setClearColor('#000000', 0);
    else if (silState === 'flashNegative') {
      this.renderer.setClearColor('#FFFFFF', 0.94);
    } else if (silState === 'flatSilhouette') {
      this.renderer.setClearColor('#05060A', 0.92);
    } else {
      this.renderer.setClearColor('#000000', 0);
    }

    // Same rule as Stage: the background pass runs for a 3D world family or a splat background.
    const worldOn = plane !== 'above2d' && doc.background.family === 'threeWorld' && silState === 'normal';
    const splatOn = plane !== 'above2d' && Boolean(doc.background.splatBackground) && silState === 'normal';
    if (this.splatBgGroup) this.splatBgGroup.visible = splatOn;
    if (worldOn) {
      this.worldBgGroup.visible = true;
      buildAndUpdateInstancedWorld(
        this.worldBgGroup,
        doc.background.preset,
        timeSec,
        palette
      );
    } else {
      this.worldBgGroup.visible = false;
    }

    const activeIds = new Set<string>();
    const model3dLayers = beat.layers.filter((l) => l.kind === 'model3d' && (l.assembly3d !== 'CustomGlb' || Boolean(l.glbDataUrl)));
    const passModels = model3dLayers.filter((l) => layerIn3dPass(l, plane, splitZ) && (!onlyLayerIds || onlyLayerIds.has(l.id)));

    // v0.17 PR3: worldPlane3d hosts inside the 3D pass (split-pass aware).
    syncWorldPlanes(this.layersGroup, beat.layers.filter(isWorldPlaneLayer), {
      doc,
      camera: this.fgCamera,
      timeSec,
      localSec,
      localProgress,
      beatDurationSec: beat.durationSec,
      docFps: doc.format.fps,
      fgAccent: palette.fgAccent,
      audioLevelForLayer: (l) => resolveAudioLevelForLayer(doc, timeSec, l),
      isPassVisible: (layer) =>
        plane === 'all' || (model3dRenderPlane(layer, splitZ) === plane && (!onlyLayerIds || onlyLayerIds.has(layer.id))),
    });
    // Phase 8: procedural rig instances render through the same builder as Stage.
    // Ink-Story-Shorts: `cutoutRig` layers render as billboards instead (one
    // cache slot per layer id), exactly as in the live Stage.
    // v0.14.20: precedence char3d > cutout > procedural rig (Stage parity).
    const char3dLayers = plane === 'above2d' ? [] : beat.layers.filter(isChar3dRigLayer);
    const cutoutLayers = plane === 'above2d' ? [] : beat.layers.filter((l) => isCutoutRigLayer(l) && !isChar3dRigLayer(l));
    const rigLayers = plane === 'above2d' ? [] : beat.layers.filter((l) => isRig3dLayer(l) && !isCutoutRigLayer(l) && !isChar3dRigLayer(l));
    for (const layer of rigLayers) activeIds.add(layer.id);
    for (const layer of cutoutLayers) activeIds.add(layer.id);
    for (const layer of char3dLayers) activeIds.add(layer.id);
    const frustumHalfH = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * ORBIT_RADIUS;
    const frustumHalfW = frustumHalfH * aspect;

    const floorMode = resolveEffectiveFloorMode(doc.background);
    this.shadowFloor.visible =
      plane !== 'above2d' && floorMode !== 'none' &&
      [...passModels, ...rigLayers, ...char3dLayers].some((l) => l.castShadow3d && l.opacity > 0.001) &&
      silState === 'normal';
    (this.shadowFloor.material as THREE.ShadowMaterial).opacity =
      floorMode === 'reflectiveStudio' ? (palette.isDarkStage ? 0.22 : 0.18) : palette.isDarkStage ? 0.16 : 0.13;
    // v0.14.19 (Part 0.4): ink palette shadow tint, identical to the live
    // Stage; absent profile → untouched legacy floor.
    if (doc.inkShortProfile) {
      (this.shadowFloor.material as THREE.ShadowMaterial).color.set(resolveInkLookPalette(doc.inkShortProfile).shadowHex);
    }
    let minShadowBaseY = Infinity;
    let sumShadowX = 0;
    let shadowCount = 0;

    // v0.15.0 (\u00a7B.1): shared world-space prep from authored AABBs (floors/solids) \u2014 identical to Stage.
    const worldPrep = beat.coordinateSpace === 'worldMeters' ? prepareWorldBeat(beat) : null;

    const shadingCascade = { beat: beatShadingRung(beat), skill: skillShadingRung(doc) };
    // v0.17 PR4: pure action states for this frame (shared evaluator; the
    // rest-point resolver feeds lookAt/attach context). Zero cost on beats
    // without actionSequence layers.
    const hasActionLayers = passModels.some((l) => l.actionSequence?.length);
    const restPointResolver = hasActionLayers ? createRestPointResolver({ layers: beat.layers, timeSec: localSec }) : null;
    const actionStates = new Map<string, ActionState>();
    for (const rawLayer of passModels) {
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), resolveAudioLevelForLayer(doc, timeSec, rawLayer));
      const actState = restPointResolver && layer.actionSequence?.length
        ? evaluateActionSequence(layer.actionSequence, layer.actionClips ?? [], localSec, {
            anchorM: layer.worldPosition,
            resolveTargetPointM: restPointResolver,
            resolvePivotPointM: (pivotId) => restPointResolver(layer.id, pivotId),
          })
        : null;
      if (actState) actionStates.set(layer.id, actState);
      activeIds.add(layer.id);
      const isProcedural = isProceduralForegroundAssembly(layer.assembly3d);
      const frame = isProcedural ? sharedFrameForLayer(beat.layers, layer) : undefined;
      const signature = isProcedural ? proceduralForegroundSignature(layer, silState, frame, beat.coordinateSpace, shadingCascade) : '';
      const glbState = isProcedural ? '' : uploadedGlbState(layer.glbDataUrl);
      const sig = isProcedural ? signature : [layer.glbDataUrl ?? '', glbState, layer.castShadow3d, layer.glbClipName ?? '', layer.glbClipIndex ?? '', layer.glbClipMode ?? '', layer.glbClipSpeed ?? 1, JSON.stringify(layer.glbNodeOverrides ?? null), JSON.stringify(layer.gltfHeroRig ?? null), JSON.stringify(layer.shadingMode ?? null), JSON.stringify(layer.celConfig ?? null), JSON.stringify(layer.edgeStyle ?? null), JSON.stringify(layer.materialKeyframes ?? null), JSON.stringify(layer.cutaway3d ?? null), JSON.stringify(shadingCascade)].join('|');

      let entry = this.layerCache.get(layer.id);
      if (!entry || entry.sig !== sig) {
        if (entry) {
          this.layersGroup.remove(entry.group);
          this.gltfHeroHandles.get(layer.id)?.dispose();
          this.gltfHeroHandles.delete(layer.id);
          disposeObject3dResources(entry.group);
        }
        const built = isProcedural
          ? withVertexBudget(EXPORT_VERTEX_BUDGET, () => buildProceduralForegroundGroup(layer, silState, frame, { coordinateSpace: beat.coordinateSpace, beatShading: shadingCascade.beat, skillShading: shadingCascade.skill }))
          : buildUploadedGlbGroup(layer.glbDataUrl, layer.castShadow3d);
        this.layersGroup.add(built);
        entry = { sig, group: built };
        this.layerCache.set(layer.id, entry);
        // v0.14.21: bind the CustomGlb hero rig once at build (Stage parity).
        if (!isProcedural && isGltfHeroRigLayer(layer) && layer.gltfHeroRig) {
          const heroHandle = applyGltfHeroRig(built, layer.gltfHeroRig, {
            faceRig: layer.faceRig ?? rawLayer.faceRig,
            inkShortProfile: doc.inkShortProfile,
          });
          this.gltfHeroHandles.set(layer.id, heroHandle);
        }
      }

      const timeWindow = resolveLayerTimeWindow(layer, beat.durationSec);
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow && (!isProcedural || layer.opacity > 0.001);
      if (!entry.group.visible) continue;

      let worldX = ((layer.x - 50) / 50) * frustumHalfW;
      let worldY = ((50 - layer.y) / 50) * frustumHalfH;
      let worldZ = (layer.z / 140) * 0.8; // let: v0.17 PR4 action travel adds here

      let entranceScaleMul = 1;
      let extraRotZDeg = 0;
      const dur = Math.max(0.12, layer.entranceDurationSec ?? 0.55);

      if (layer.entrance !== 'none' && layer.entrance !== 'marqueeScroll') {
        const tRel = localSec - layerStartSec(layer);
        if (tRel <= 0) {
          entranceScaleMul = 0.001;
        } else {
          const hasCustomEasing = Boolean((layer.easing && layer.easing !== 'auto') || layer.easingBezier);
          const sp = hasCustomEasing
            ? evaluateLayerEasingCurve(layer.easing, tRel, dur, true, layer.easingBezier)
            : springEval(tRel * (0.55 / dur), {
                stiffness: layer.entrance === 'dropBounce' ? 185 : 225,
                damping: layer.entrance === 'dropBounce' ? 13.2 : 19,
              });
          if (layer.entrance === 'dropBounce') {
            worldY += (1 - sp) * (frustumHalfH * 1.25);
            entranceScaleMul = Math.max(0.15, 0.88 + 0.12 * sp);
          } else if (layer.entrance === 'slideDown') {
            worldY += (1 - sp) * (frustumHalfH * 0.95);
          } else if (
            layer.entrance === 'slideUp' ||
            layer.entrance === 'wordBlurRise' ||
            layer.entrance === 'editorialMaskSlide'
          ) {
            worldY -= (1 - sp) * (frustumHalfH * 0.85);
          } else if (layer.entrance === 'slideLeft') {
            worldX -= (1 - sp) * (frustumHalfW * 0.9);
          } else if (layer.entrance === 'slideRight') {
            worldX += (1 - sp) * (frustumHalfW * 0.9);
          } else if (
            layer.entrance === 'popSpring' ||
            layer.entrance === 'scaleSnapLock' ||
            layer.entrance === 'elasticPop'
          ) {
            const el =
              layer.entrance === 'elasticPop' && !hasCustomEasing
                ? evaluateLayerEasingCurve('elasticBounce', tRel, dur, true)
                : sp;
            entranceScaleMul = Math.max(0.05, 0.28 + 0.72 * el);
          }
        }
      }

      const loopKind = layer.loopMotion ?? 'none';
      const loopSpd = layer.loopSpeed ?? 1.0;
      if (loopKind === 'floatIdle') {
        worldY += Math.sin(localSec * 2.4 * loopSpd) * 0.11;
      } else if (loopKind === 'pulseBreath') {
        entranceScaleMul *= 1 + Math.sin(localSec * 2.8 * loopSpd) * 0.045;
      } else if (loopKind === 'pendulumSway') {
        extraRotZDeg += Math.sin(localSec * 2.2 * loopSpd) * 4.0;
      }

      const exitKind =
        layer.exitAnimation && layer.exitAnimation !== 'none'
          ? layer.exitAnimation
          : beat.childExit ?? 'none';
      const exitEndSec = layer.outSec ?? beat.durationSec;
      const exitDur = hasExplicitLifetime
        ? timeWindow.exitDurationSec
        : Math.min(beat.durationSec * 0.48, Math.max(0.12, layer.exitDurationSec ?? 0.42));
      if (exitKind !== 'none' && exitEndSec > exitDur + 0.15 && localSec > exitEndSec - exitDur) {
        const eu = clamp((localSec - (exitEndSec - exitDur)) / exitDur, 0, 1);
        const eCurve = eu * eu * (3 - 2 * eu);
        if (exitKind === 'slideUpOut') {
          worldY += eCurve * frustumHalfH * 0.9;
        } else if (exitKind === 'slideDownOut') {
          worldY -= eCurve * frustumHalfH * 0.9;
        } else if (exitKind === 'zoomPopOut') {
          entranceScaleMul *= 1 + 0.32 * eCurve;
        } else {
          entranceScaleMul *= Math.max(0.001, 1 - eCurve);
        }
      }

      const baseScale = computeStage3dBaseScale(layer.widthPct, layer.scale, aspect) * entranceScaleMul;
      // v0.15.0 (\u00a7B.1/B.3): worldMeters layers place by authored meters via
      // the shared solver (identical in Stage and Export).
      const worldPlace = worldPrep ? resolveActorWorldPlacement(layer, beat, worldPrep, localSec) : null;
      // v0.17 PR4: pure actionSequence travel on the legacy path (the
      // worldMeters solver already carries offset + parabolic arc lift).
      if (!worldPlace && actState) {
        worldX += actState.offsetM[0];
        worldY += actState.offsetM[1] + actState.arcLiftM;
        worldZ += actState.offsetM[2];
      }
      if (worldPlace) {
        entry.group.position.set(worldPlace.position[0], worldPlace.position[1], worldPlace.position[2]);
        const ws = worldPlace.scale * entranceScaleMul;
        entry.group.scale.set(ws, ws * (layer.heightScale ?? 1), ws);
      } else {
        entry.group.position.set(worldX, worldY, worldZ);
        entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      }
      if (layer.castShadow3d && layer.opacity > 0.001) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }
      entry.group.rotation.set(
        THREE.MathUtils.degToRad(layer.rot3dX),
        THREE.MathUtils.degToRad(layer.rot3dY) + (actState?.yawRad ?? 0),
        THREE.MathUtils.degToRad(-(layer.rotationDeg + extraRotZDeg))
      );

      const effEnv = layerReflectionPreset(layer, doc.background);
      if (effEnv === 'physicalSky') physicalSkyNeeded = true;
      applyEnvironmentToGroup(entry.group, effEnv, layer.envIntensity ?? doc.background.envIntensity, resolveEnvBounce(doc.background, layer));
      if (isProcedural) updateProceduralForegroundGroup(entry.group, layer, localSec, { filmTimeSec: timeSec, bpm: doc.audio.bpm }, localProgress, doc.format.fps, actState);
      else {
        evaluateUploadedGlbMotion(entry.group, localSec, layer.spinSpeed, layer, localProgress, shadingCascade);
        // v0.14.21: hero-rig deltas compose over the mixer/clip pose (§4.8).
        const heroHandle = this.gltfHeroHandles.get(layer.id);
        if (heroHandle) {
          const face = getCutoutFaceState(layer.faceRig ?? rawLayer.faceRig, localSec, resolveAudioLevelForLayer(doc, timeSec, rawLayer));
          heroHandle.update(localSec, { mouthShape: face.mouthShape, blink: face.blink });
        }
      }
    }


    // v0.17 PR4: live attachTo — targets ride their CURRENT matrices
    // (Pivot3D chains, explodeProgress, parent moveTo included). Runs after
    // every layer's placement/update so matrices are this-frame fresh.
    if (actionStates.size) {
      for (const [layerId, actState] of actionStates) {
        if (!actState.attach) continue;
        const entry = this.layerCache.get(layerId);
        const targetEntry = this.layerCache.get(actState.attach.targetId);
        if (!entry || !targetEntry) continue;
        const partId = actState.attach.partId ?? actState.attach.socketId;
        const targetObj = partId
          ? (targetEntry.group.getObjectByName(`group3d-part-${partId}`) ?? targetEntry.group.getObjectByName(`group3d-part-socket:${partId}`) ?? targetEntry.group.getObjectByName(partId) ?? targetEntry.group)
          : targetEntry.group;
        applyAttachPose(entry.group, targetObj, actState.attach.offsetM);
      }
    }
    // v0.17 PR4: FX emitters + surface decals (identical sync to Stage).
    syncBeatFxAndDecals({
      layers: beat.layers,
      resolveGroup: (id) => this.layerCache.get(id)?.group,
      resolveObject: (id, partId) => {
        const g = this.layerCache.get(id)?.group;
        if (!g) return null;
        return partId ? (g.getObjectByName(`group3d-part-${partId}`) ?? g.getObjectByName(`group3d-part-socket:${partId}`) ?? g.getObjectByName(partId) ?? g) : g;
      },
      timeSec: localSec,
      progress: localProgress,
      beatDurationSec: beat.durationSec ?? 4,
      fxStyleDefault: skillFxStyleDefault(doc),
    });
    this.layersGroup.userData.m2mScreenEdge = resolveScreenEdgeStyle(passModels, shadingCascade.beat, shadingCascade.skill);
    for (const rawLayer of rigLayers) {
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), resolveAudioLevelForLayer(doc, timeSec, rawLayer));
      const def = resolveRigDefinition(doc, layer.rig?.rigId ?? '');
      if (!def) continue;
      const colored = withRigColors(def, { body: layer.customColor && layer.colorTone === 'custom' ? layer.customColor : undefined });
      const sig = rigLayerSignature(colored, layer);
      let entry = this.layerCache.get(layer.id);
      if (!entry || entry.sig !== sig) {
        if (entry) {
          this.layersGroup.remove(entry.group);
          disposeObject3dResources(entry.group);
        }
        const built = buildRigGroup3d(colored, layer.material3d);
        this.layersGroup.add(built);
        entry = { sig, group: built };
        this.layerCache.set(layer.id, entry);
      }
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow;
      if (!activeInWindow) continue;
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      entry.group.position.set(worldX, worldY, (layer.z / 140) * 0.8);
      const baseScale = computeStage3dBaseScale(layer.widthPct, layer.scale, aspect, { portraitFit: true });
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      entry.group.rotation.set(THREE.MathUtils.degToRad(layer.rot3dX), THREE.MathUtils.degToRad(layer.rot3dY), THREE.MathUtils.degToRad(-layer.rotationDeg));
      const effEnv = layerReflectionPreset(layer, doc.background);
      if (effEnv === 'physicalSky') physicalSkyNeeded = true;
      applyEnvironmentToGroup(entry.group, effEnv, doc.background.envIntensity, resolveEnvBounce(doc.background));
      poseRigGroup3d(entry.group, colored, layer, localSec);
      if (layer.castShadow3d && layer.opacity > 0.001) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }
    }

    // Ink-Story-Shorts Phase 2: 2D cut-out billboards — the identical
    // build/pose module as the live Stage (`cutoutRig3d.ts`); texture
    // readiness was awaited in `prepareCutoutRigs` before Frame 0.
    for (const rawLayer of cutoutLayers) {
      const audioLevel = resolveAudioLevelForLayer(doc, timeSec, rawLayer);
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), audioLevel);
      const spec = layer.cutoutRig ?? rawLayer.cutoutRig;
      if (!spec) continue;
      const faceRig = layer.faceRig ?? rawLayer.faceRig;
      // v0.14.19 (Part 0.3): signature from the RAW layer — frame-stable, so
      // animated opacity/fades reuse the cached rig (opacity rides update()).
      const sig = cutoutLayerSignature(rawLayer, doc.inkShortProfile);
      let entry = this.layerCache.get(layer.id);
      if (!entry || entry.sig !== sig) {
        if (entry) {
          this.layersGroup.remove(entry.group);
          this.cutoutHandles.get(layer.id)?.dispose();
          this.cutoutHandles.delete(layer.id);
          disposeObject3dResources(entry.group);
        }
        const handle = createCutoutRig3d(spec, { faceRig, inkShortProfile: doc.inkShortProfile, opacity: layer.opacity });
        this.cutoutHandles.set(layer.id, handle);
        this.layersGroup.add(handle.group);
        entry = { sig, group: handle.group };
        this.layerCache.set(layer.id, entry);
      }
      const handle = this.cutoutHandles.get(layer.id);
      if (!handle) continue;
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow;
      if (!activeInWindow) continue;
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      entry.group.position.set(worldX, worldY, (layer.z / 140) * 0.8);
      const baseScale = computeCutoutRigScale(layer.widthPct, layer.scale, frustumHalfW, spec.height ?? 1.75);
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      entry.group.rotation.set(THREE.MathUtils.degToRad(layer.rot3dX), THREE.MathUtils.degToRad(layer.rot3dY), THREE.MathUtils.degToRad(-layer.rotationDeg));
      const face = getCutoutFaceState(faceRig, localSec, audioLevel);
      handle.update(localSec, this.fgCamera, {
        mouthShape: face.mouthShape,
        blink: face.blink,
        walkPhase: cutoutWalkPhaseAt(spec, localSec),
        facing: spec.facing ? new THREE.Vector3(spec.facing[0], spec.facing[1], spec.facing[2]) : undefined,
        opacity: layer.opacity,
      });
    }

    // Layer 2 (v0.14.20): parametric 3D characters — identical builder/pose
    // module as the live Stage (`char3d.ts`); readiness awaited in
    // `prepareChar3dRigs` before Frame 0.
    for (const rawLayer of char3dLayers) {
      const audioLevel = resolveAudioLevelForLayer(doc, timeSec, rawLayer);
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers, new Set(), aspectRatioValue(doc.format.aspectRatio), audioLevel);
      const spec = layer.char3dRig ?? rawLayer.char3dRig;
      if (!spec) continue;
      const faceRig = layer.faceRig ?? rawLayer.faceRig;
      const sig = char3dLayerSignature(rawLayer, doc.inkShortProfile);
      let entry = this.layerCache.get(layer.id);
      if (!entry || entry.sig !== sig) {
        if (entry) {
          this.layersGroup.remove(entry.group);
          this.char3dHandles.get(layer.id)?.dispose();
          this.char3dHandles.delete(layer.id);
          disposeObject3dResources(entry.group);
        }
        const handle = createChar3dRig3d(spec, { faceRig, inkShortProfile: doc.inkShortProfile, opacity: layer.opacity });
        this.char3dHandles.set(layer.id, handle);
        this.layersGroup.add(handle.group);
        entry = { sig, group: handle.group };
        this.layerCache.set(layer.id, entry);
      }
      const handle = this.char3dHandles.get(layer.id);
      if (!handle) continue;
      const hasExplicitLifetime = layer.inSec !== undefined || layer.outSec !== undefined;
      const activeInWindow = !hasExplicitLifetime || isLayerActiveAt(layer, localSec, beat.durationSec);
      entry.group.visible = activeInWindow;
      if (!activeInWindow) continue;
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      entry.group.position.set(worldX, worldY, (layer.z / 140) * 0.8);
      const baseScale = computeChar3dRigScale(layer.widthPct, layer.scale, frustumHalfW, char3dRigWidthMeters(spec));
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      entry.group.rotation.set(THREE.MathUtils.degToRad(layer.rot3dX), THREE.MathUtils.degToRad(layer.rot3dY), THREE.MathUtils.degToRad(-layer.rotationDeg));
      const effEnv = layerReflectionPreset(layer, doc.background);
      if (effEnv === 'physicalSky') physicalSkyNeeded = true;
      applyEnvironmentToGroup(entry.group, effEnv, doc.background.envIntensity, resolveEnvBounce(doc.background));
      const face = getCutoutFaceState(faceRig, localSec, audioLevel);
      handle.update(localSec, { mouthShape: face.mouthShape, blink: face.blink, opacity: layer.opacity });
      if (layer.castShadow3d && layer.opacity > 0.001) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }
    }

    // Layer 2 (v0.14.20): seeded ink atmosphere — same profile-keyed
    // lifecycle as the live Stage (closed-form update per frame).
    if (plane !== 'above2d' && doc.inkShortProfile && hasInkAtmosphere(doc.inkShortProfile)) {
      const atmKey = JSON.stringify(doc.inkShortProfile);
      if (!this.inkAtmosphereHandle || this.inkAtmosphereKey !== atmKey) {
        this.inkAtmosphereHandle?.dispose();
        this.inkAtmosphereHandle?.group.removeFromParent();
        const atm = createInkAtmosphere3d(doc.inkShortProfile, resolveInkLookPalette(doc.inkShortProfile), {
          stageWidth: frustumHalfW * 2,
          stageHeight: frustumHalfH * 2,
        });
        this.layersGroup.add(atm.group);
        this.inkAtmosphereHandle = atm;
        this.inkAtmosphereKey = atmKey;
      }
      this.inkAtmosphereHandle.update(localSec);
    } else if (this.inkAtmosphereHandle) {
      this.inkAtmosphereHandle.dispose();
      this.inkAtmosphereHandle.group.removeFromParent();
      this.inkAtmosphereHandle = null;
      this.inkAtmosphereKey = '';
    }

    if ((rigLayers.length || char3dLayers.length) && floorMode !== 'none') this.shadowFloor.visible = shadowCount > 0;

    if (shadowCount > 0 && Number.isFinite(minShadowBaseY)) {
      this.shadowFloor.position.set(sumShadowX / shadowCount, minShadowBaseY, 0);
    } else {
      this.shadowFloor.position.set(0, -2.35, 0);
    }

    for (const [id, entry] of this.layerCache.entries()) {
      if (!activeIds.has(id)) {
        if (plane !== 'all' && (model3dLayers.some((l) => l.id === id) || beat.layers.some((l) => l.id === id && (isRig3dLayer(l) || isCutoutRigLayer(l) || isChar3dRigLayer(l))))) entry.group.visible = false;
        else {
          this.layersGroup.remove(entry.group);
          this.cutoutHandles.get(id)?.dispose();
          this.cutoutHandles.delete(id);
          this.char3dHandles.get(id)?.dispose();
          this.char3dHandles.delete(id);
          this.gltfHeroHandles.get(id)?.dispose();
          this.gltfHeroHandles.delete(id);
          disposeObject3dResources(entry.group);
          this.layerCache.delete(id);
        }
      }
    }

    // v0.14.4 (G7): install/remove the shared physical-sky dome + studio rig.
    const skyBackground = this.bgScene;
    const skyForeground = this.fgScene;
    const skyBoundsGroup = this.layersGroup;
    if (skyBackground && skyForeground && skyBoundsGroup) {
      syncPhysicalSkyScenes({ background: skyBackground, foreground: skyForeground }, physicalSkyNeeded, () => {
        skyBoundsGroup.updateWorldMatrix(true, true);
        return new THREE.Box3().setFromObject(skyBoundsGroup);
      });
    }
    // v0.17 PR4: world light clock (identical path to Stage — PBR rig + cel
    // uniforms + sky ramp, evaluated purely from beat progress).
    const lightClockState = resolveWorldLightClockState(doc, beat, localProgress);
    if (lightClockState) applyWorldLightClockToLights(lightClockState, { key: this.keyLight, fill: this.fillLight });
    syncWorldLightClockCelTint(this.layersGroup, lightClockState?.shadowTintHex ?? null);
    syncWorldLightClockSky(this.bgScene, lightClockState);
    const skyOn = plane !== 'above2d' && physicalSkyNeeded && silState === 'normal';
    this.renderer.clear(true, true, true);
    if (this.worldBgGroup.visible || (this.splatBgGroup?.visible ?? false) || skyOn) {
      this.renderer.render(this.bgScene, this.bgCamera);
      this.renderer.clearDepth();
    }
    fitDirectionalShadowFrustum(this.keyLight, this.layersGroup);
    renderForegroundPass(
      this.renderer,
      this.fgScene,
      this.fgCamera,
      this.ssaoStrength,
      doc.background.postFx?.bloom ?? 0,
      doc.background.postFx?.bloomThreshold,
      heroBoundingRadius(this.layersGroup),
      this.layersGroup.userData.m2mScreenEdge ?? null
    );
    // v0.17 PR3: pinTo3d poses for the 2D compositor — computed on the main
    // pass only (above2d sub-passes reuse the same matrices, no recompute).
    if (!onlyLayerIds) {
      this.lastPinFrame = beat.layers.some((l) => l.pinTo3d)
        ? computePinFramePoses({
            layers: beat.layers,
            camera: this.fgCamera,
            timeSec,
            resolveObject: (targetId, partId) => {
              const entry = this.layerCache.get(targetId);
              if (!entry) return null;
              return partId ? findPartObject(entry.group, partId) : entry.group;
            },
            occluders: this.layersGroup.children,
          })
        : [];
    }
    return this.canvas;
  }

  dispose(): void {
    for (const handle of this.cutoutHandles.values()) handle.dispose();
    this.cutoutHandles.clear();
    for (const handle of this.char3dHandles.values()) handle.dispose();
    this.char3dHandles.clear();
    for (const handle of this.gltfHeroHandles.values()) handle.dispose();
    this.gltfHeroHandles.clear();
    this.inkAtmosphereHandle?.dispose();
    this.inkAtmosphereHandle = null;
    this.inkAtmosphereKey = '';
    if (this.layersGroup) disposeWorldPlanes(this.layersGroup);
    for (const entry of this.layerCache.values()) {
      disposeObject3dResources(entry.group);
    }
    this.layerCache.clear();
    if (this.splatBgGroup) {
      for (const child of [...this.splatBgGroup.children]) {
        this.splatBgGroup.remove(child);
        this.splatMod?.disposeSplatMesh(child);
      }
    }
    if (this.worldBgGroup) disposeObject3dResources(this.worldBgGroup);
    if (this.shadowFloor) disposeObject3dResources(this.shadowFloor);
    if (this.renderer) releaseStudioEnvRTs(this.renderer);
    this.envRT = null;
    if (this.renderer) {
      this.splatMod?.disposeSplatRenderer(this.renderer);
      disposeSsao(this.renderer);
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

/* ==========================================================================
   High-DPI 2D / 2.5D Canvas Frame Rasterizer
   ========================================================================== */

let backdropScratch: HTMLCanvasElement | OffscreenCanvas | null = null;

function createScratchCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (!backdropScratch || backdropScratch.width < width || backdropScratch.height < height) {
    backdropScratch = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
    backdropScratch.width = width;
    backdropScratch.height = height;
  }
  return backdropScratch;
}

/**
 * Frosted-glass backdrop (blueprint Pillar 8): blur the already-painted pixels behind a layer's
 * device-space bounding box, then let the layer paint over them. The clip is the axis-aligned box
 * of the layer, so rotated layers blur a slightly larger area than their silhouette.
 */
function paintBackdropBlurRegion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  blurPx: number
): void {
  if (blurPx <= 0.2 || typeof ctx.filter !== 'string') return;
  const canvas = ctx.canvas;
  const m = ctx.getTransform();
  const toDevice = (x: number, y: number) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
  const corners = [toDevice(cx - w / 2, cy - h / 2), toDevice(cx + w / 2, cy - h / 2), toDevice(cx + w / 2, cy + h / 2), toDevice(cx - w / 2, cy + h / 2)];
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))));
  const x1 = Math.min(canvas.width, Math.ceil(Math.max(...corners.map((c) => c.x))));
  const y1 = Math.min(canvas.height, Math.ceil(Math.max(...corners.map((c) => c.y))));
  const rw = x1 - x0;
  const rh = y1 - y0;
  if (rw <= 0 || rh <= 0) return;
  const scratch = createScratchCanvas(rw, rh);
  const sctx = scratch.getContext('2d') as CanvasRenderingContext2D | null;
  if (!sctx) return;
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, rw, rh);
  sctx.filter = `blur(${blurPx.toFixed(1)}px)`;
  sctx.drawImage(canvas as CanvasImageSource, x0, y0, rw, rh, 0, 0, rw, rh);
  sctx.filter = 'none';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(x0, y0, rw, rh);
  ctx.clip();
  ctx.drawImage(scratch as CanvasImageSource, 0, 0, rw, rh, x0, y0, rw, rh);
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) * 0.5));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function wrapPlainLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(cand).width > maxWidth) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cand;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

function ellipsizeCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text || maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  if (ctx.measureText(ellipsis).width > maxWidth) return '';
  let end = text.length;
  while (end > 0 && ctx.measureText(`${text.slice(0, end).trimEnd()}${ellipsis}`).width > maxWidth) end--;
  return end > 0 ? `${text.slice(0, end).trimEnd()}${ellipsis}` : ellipsis;
}

interface RichWordToken {
  text: string;
  accent: boolean;
  underline: boolean;
  highlight: boolean;
  strikethrough: boolean;
  /** Milestone B (Phase 5 item 9): native OS selection `[[...]]`. */
  selection: boolean;
}

/**
 * Milestone B (Phase 5 item 9): native OS selection box shared by every text
 * branch (marquee, range units, letterWave, word cascade). Fill +
 * accent edge handles; callers paint it before the glyph fill so text stays
 * legible (Stage uses the same fill/edge colors via SELECTION_* consts).
 */
function paintSelectionBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  yCenter: number,
  w: number,
  fontPx: number
): void {
  if (w <= 0) return;
  const h = fontPx * 1.08;
  const top = yCenter - h * 0.54;
  ctx.fillStyle = SELECTION_FILL;
  ctx.fillRect(x, top, Math.max(1, w), h);
  ctx.fillStyle = SELECTION_EDGE;
  const handleW = Math.max(1.5, fontPx * 0.09);
  ctx.fillRect(x, top, handleW, h);
  ctx.fillRect(x + Math.max(1, w) - handleW, top, handleW, h);
}

function tokenizeStyledLine(line: string): RichWordToken[] {
  return tokenizeStyledTextLine(line);
}

function wrapRichLines(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
  explicitLeading = false
): RichWordToken[][] {
  const explicitLines = splitStyledTextLines(rawText).map((s) => s.trim());
  const wrapped: RichWordToken[][] = [];

  for (const exp of explicitLines) {
    if (explicitLeading && !exp) { wrapped.push([]); continue; }
    const tokens = tokenizeStyledLine(exp);
    let currentLine: RichWordToken[] = [];
    let currentWidth = 0;

    const groups: RichWordToken[][] = [];
    for (const tok of tokens) { if (/^\s+$/.test(tok.text)) groups.push([tok]); else if (groups.length && !/^\s+$/.test(groups[groups.length - 1][0].text)) groups[groups.length - 1].push(tok); else groups.push([tok]); }
    for (const group of groups) {
      if (/^\s+$/.test(group[0].text) && currentLine.length === 0) continue;
      const w = group.reduce((sum, tok) => sum + ctx.measureText(tok.text).width, 0);
      if (currentLine.length > 0 && currentWidth + w > maxWidth && !/^\s+$/.test(group[0].text)) {
        while (currentLine.length > 0 && /^\s+$/.test(currentLine[currentLine.length - 1].text)) currentLine.pop();
        wrapped.push(currentLine); currentLine = [...group]; currentWidth = w;
      } else { currentLine.push(...group); currentWidth += w; }
    }
    if (currentLine.length > 0) {
      while (currentLine.length > 0 && /^\s+$/.test(currentLine[currentLine.length - 1].text)) {
        currentLine.pop();
      }
      wrapped.push(currentLine);
    }
  }

  return wrapped.length > 0 ? wrapped : [[{ text: rawText, accent: false, underline: false, highlight: false, strikethrough: false, selection: false }]];
}

/**
 * 1:1 WYSIWYG Canvas2D renderer matching every `MotionWidgetCard` variant in `MotionWidgets.tsx`
 * (intrinsic card height, mixed-case title, stage typography, drop shadow, and zero generic box fallbacks).
 */
function paintWidgetLayerCanvas(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  doc: MotionDoc,
  palette: AccessibleStagePalette,
  mu: number,
  bw: number,
  localProgress: number,
  localTimeSec: number,
  assetCtx?: {
    siblings?: readonly StageLayer[];
    loadedImages?: Map<string, HTMLImageElement>;
    loadedVideos?: Map<string, HTMLVideoElement>;
  }
): void {
  const kind = layer.widgetKind && layer.widgetKind !== 'none' ? layer.widgetKind : 'SparklineTrend';
  const defaults = getDefaultWidgetData(kind);
  const wd = layer.widgetData;
  const hasAuthoredValues = Boolean(wd?.values && wd.values.length > 0);
  // v0.12.12 Part 2.4: sample-data placeholders only appear when the widget has
  // NO authored values — authored OHLC never renders the 'Sample series' caption.
  const samplePlaceholdersSuppressed = kind === 'CandlestickChart' && hasAuthoredValues;
  const primaryText = wd?.primaryText ?? (samplePlaceholdersSuppressed ? '' : defaults.primaryText ?? '');
  const secondaryText = wd?.secondaryText ?? (samplePlaceholdersSuppressed ? '' : defaults.secondaryText ?? '');
  const items =
    wd?.items && wd.items.length > 0
      ? wd.items
      : kind === 'ChatSequence' && (wd?.primaryText || wd?.secondaryText)
      ? [wd?.primaryText, wd?.secondaryText].filter((s): s is string => Boolean(s))
      : defaults.items ?? [];
  const values = wd?.values && wd.values.length > 0 ? wd.values : defaults.values ?? [24, 52, 74, 92];

  const isLandscapeCanvas =
    doc.format.aspectRatio === '16:9' ||
    doc.format.aspectRatio === '4:3' ||
    doc.format.aspectRatio === '5:4';
  const isWideCard = isLandscapeCanvas && layer.widthPct >= 34;
  const vDensity = isLandscapeCanvas ? 0.8 : 1.0;
  const hMul = clamp(layer.heightScale ?? 1, 0.1, 2.8) * vDensity;

  const bodyFont = resolveStageFontStack(
    doc.typography.archetype,
    'body',
    doc.brandKit.customFontName
  ).fontFamily;
  const monoFont = resolveStageFontStack(
    doc.typography.archetype,
    'mono',
    doc.brandKit.customFontName
  ).fontFamily;

  const baseFontPx = Math.max(10.5, mu * (isLandscapeCanvas ? 2.55 : 2.85));
  const accent = layer.colorTone === 'custom' && layer.customColor ? layer.customColor : palette.fgAccent;
  const accent2 = palette.fgAccent2;
  const trackBg = palette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(11,13,20,0.08)';
  const revStart = layer.widgetData?.revealStartSec ?? 0;
  const revDur = layer.widgetData?.revealDurationSec;
  const widgetProg =
    revDur !== undefined
      ? clamp((localTimeSec - revStart) / Math.max(0.1, revDur), 0, 1)
      : clamp(Math.max(0, localProgress - (revStart > 0 ? revStart * 0.15 : 0)) * 1.35, 0, 1);
  const eased = easeOutQuint(widgetProg);
  const spring = clamp(springEval(localTimeSec, { stiffness: 210, damping: 18 }), 0, 1.12);

  const isFrameless = (layer.cardChrome ?? 'glass') === 'none';
  const isMinimal = (layer.cardChrome ?? 'glass') === 'minimal' || isFrameless;
  const padX = isFrameless ? 0 : layer.widgetPadding !== undefined ? layer.widgetPadding : isMinimal ? mu * 1.2 : mu * 2.8;
  const padY = isFrameless ? 0 : layer.widgetPadding !== undefined ? layer.widgetPadding * hMul : isMinimal ? mu * 1.2 * hMul : mu * 2.5 * hMul;
  const radius = layer.widgetCornerRadius !== undefined ? layer.widgetCornerRadius : mu * (isLandscapeCanvas ? 2.3 : 2.8);
  const innerW = Math.max(32, bw - padX * 2);

  const titleFontPx = Math.max(9.5, baseFontPx * 0.76);
  const titleBlockH = layer.widgetTitle ? titleFontPx * 1.25 + mu * 1.5 : 0;

  // Milestone B: live-asset frame (parity with Stage MotionWidgetCard).
  // Resolves the same widgetData reference; draws only when the asset was
  // preloaded, otherwise the legacy static mock below renders unchanged.
  const frameAsset =
    kind === 'BrowserFrame' || kind === 'DeviceFrameCard'
      ? resolveFrameAsset(layer.widgetData, assetCtx?.siblings)
      : undefined;
  const frameImg =
    frameAsset && frameAsset.kind !== 'video' ? assetCtx?.loadedImages?.get(frameAsset.url) : undefined;
  const frameVid =
    frameAsset?.kind === 'video' ? assetCtx?.loadedVideos?.get(frameAsset.url) : undefined;
  const frameSrc: CanvasImageSource | undefined =
    frameImg && frameImg.width > 0 && frameImg.height > 0
      ? frameImg
      : frameVid && frameVid.videoWidth > 0 && frameVid.videoHeight > 0
        ? frameVid
        : undefined;
  const frameSrcW = frameImg && frameImg.width > 0 ? frameImg.width : (frameVid?.videoWidth ?? 0);
  const frameSrcH = frameImg && frameImg.height > 0 ? frameImg.height : (frameVid?.videoHeight ?? 0);
  const paintFrameAssetCover = (dx: number, dy: number, dw: number, dh: number, radius: number): boolean => {
    if (!frameAsset) return false;
    ctx.save();
    drawRoundedRect(ctx, dx, dy, dw, dh, radius);
    ctx.clip();
    ctx.fillStyle = trackBg;
    ctx.fillRect(dx, dy, dw, dh);
    if (frameSrc && frameSrcW > 0 && frameSrcH > 0) {
      const fit = frameAsset.fit ?? 'cover';
      if (fit === 'fill') {
        ctx.drawImage(frameSrc, dx, dy, dw, dh);
      } else {
        const sc =
          fit === 'contain'
            ? Math.min(dw / frameSrcW, dh / frameSrcH)
            : Math.max(dw / frameSrcW, dh / frameSrcH);
        const w = frameSrcW * sc;
        const h = frameSrcH * sc;
        ctx.drawImage(frameSrc, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
      }
    }
    ctx.restore();
    return true;
  };

  // Two-pass layout: pass='measure' computes exact body height; pass='paint' draws inside centered shell!
  const runBody = (paint: boolean, startX: number, startY: number): number => {
    let y = startY;

    switch (kind) {
      case 'OdometerStat': {
        const renderedVal = formatAnimatedNumber(primaryText || '94%', eased);
        const scaleMul = renderedVal.length > 7 ? 1.65 : renderedVal.length > 5 ? 1.95 : 2.25;
        const valPx = Math.round(baseFontPx * scaleMul);
        const subPx = Math.round(baseFontPx * 0.82);
        const rowPad = mu * 0.5 * hMul;
        const rowH = valPx * 1.08 + rowPad * 2;
        if (paint) {
          const baselineY = y + rowPad + valPx * 0.88;
          ctx.font = `800 ${valPx}px ${monoFont}`;
          ctx.fillStyle = accent;
          ctx.textBaseline = 'alphabetic';
          ctx.textAlign = 'left';
          ctx.fillText(renderedVal, startX, baselineY);

          if (secondaryText) {
            ctx.font = `500 ${subPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgSecondary;
            const valW = ctx.measureText(renderedVal).width;
            const secW = ctx.measureText(secondaryText).width;
            if (valW + secW + mu * 1.6 <= innerW) {
              ctx.textAlign = 'right';
              ctx.fillText(secondaryText, startX + innerW, baselineY);
              ctx.textAlign = 'left';
            } else {
              ctx.fillText(secondaryText, startX, baselineY + subPx * 1.35);
              return rowH + subPx * 1.45;
            }
          }
        } else if (secondaryText) {
          ctx.font = `800 ${valPx}px ${monoFont}`;
          const valW = ctx.measureText(renderedVal).width;
          ctx.font = `500 ${subPx}px ${bodyFont}`;
          const secW = ctx.measureText(secondaryText).width;
          if (valW + secW + mu * 1.6 > innerW) {
            return rowH + subPx * 1.45;
          }
        }
        return rowH;
      }

      case 'CountdownTimer': {
        const cells = formatCountdownParts(countdownParts(values, localTimeSec));
        const headerPx = Math.round(baseFontPx * 0.78);
        const headerH = primaryText || secondaryText ? headerPx * 1.35 + mu * 0.85 : 0;
        const gap = mu * 0.85;
        const cellW = Math.max(24, (innerW - gap * 3) / 4);
        const valuePx = Math.round(baseFontPx * 1.48);
        const unitPx = Math.max(8, Math.round(baseFontPx * 0.52));
        const cellH = valuePx * 1.08 + unitPx * 1.45 + mu * 1.7 * hMul;
        const rowH = headerH + cellH;
        if (paint) {
          let cursorY = y;
          if (primaryText || secondaryText) {
            ctx.textBaseline = 'top';
            if (primaryText) {
              ctx.font = `750 ${headerPx}px ${bodyFont}`;
              ctx.fillStyle = palette.fgPrimary;
              ctx.textAlign = 'left';
              ctx.fillText(primaryText, startX, cursorY, innerW * 0.68);
            }
            if (secondaryText) {
              ctx.font = `700 ${Math.round(headerPx * 0.72)}px ${monoFont}`;
              ctx.fillStyle = accent;
              ctx.textAlign = 'right';
              ctx.fillText(secondaryText, startX + innerW, cursorY + headerPx * 0.12, innerW * 0.3);
              ctx.textAlign = 'left';
            }
            cursorY += headerH;
          }
          cells.forEach((cell, index) => {
            const cellX = startX + index * (cellW + gap);
            ctx.save();
            ctx.fillStyle = index === 3 ? `${accent}24` : trackBg;
            ctx.strokeStyle = index === 3 ? `${accent}66` : palette.cardBorder;
            ctx.lineWidth = Math.max(1, mu * 0.1);
            drawRoundedRect(ctx, cellX, cursorY, cellW, cellH, mu * 1.25);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.font = `800 ${valuePx}px ${monoFont}`;
            ctx.fillStyle = index === 3 ? accent : palette.fgPrimary;
            ctx.fillText(cell.value, cellX + cellW / 2, cursorY + mu * 0.8 * hMul);
            ctx.font = `700 ${unitPx}px ${monoFont}`;
            ctx.fillStyle = palette.fgSecondary;
            ctx.fillText(cell.unit, cellX + cellW / 2, cursorY + mu * 0.9 * hMul + valuePx * 1.08);
            ctx.textAlign = 'left';
          });
        }
        return rowH;
      }

      case 'ProcessFlow': {
        const headerPx = Math.round(baseFontPx * 0.74);
        let curH = 0;
        if (primaryText || secondaryText) {
          if (paint) {
            ctx.textBaseline = 'top';
            if (primaryText) {
              ctx.font = `700 ${headerPx}px ${bodyFont}`;
              ctx.fillStyle = palette.fgPrimary;
              ctx.textAlign = 'left';
              ctx.fillText(primaryText, startX, y);
            }
            if (secondaryText) {
              ctx.font = `600 ${headerPx}px ${monoFont}`;
              ctx.fillStyle = accent;
              ctx.textAlign = 'right';
              ctx.fillText(secondaryText, startX + innerW, y);
              ctx.textAlign = 'left';
            }
          }
          curH += headerPx * 1.35 + mu * 0.85;
        }

        if (isWideCard && items.length >= 2 && items.length <= 4) {
          const gap = mu * 0.9;
          const colW = (innerW - gap * (items.length - 1)) / items.length;
          const stepFontPx = Math.round(baseFontPx * 0.78);
          const badgeD = mu * 2.05;
          const cardPadY = mu * 0.9;
          const cardPadX = mu * 1.0;
          ctx.font = `700 ${stepFontPx}px ${bodyFont}`;
          const wrappedCols = items.map((st) =>
            wrapPlainLines(ctx, st, Math.max(20, colW - cardPadX * 2), 3)
          );
          const maxLines = Math.max(1, ...wrappedCols.map((wl) => wl.length));
          const stepBoxH = cardPadY * 2 + badgeD + mu * 0.6 + maxLines * (stepFontPx * 1.26);

          if (paint) {
            items.forEach((_, idx) => {
              const active = localProgress >= idx * (0.75 / Math.max(1, items.length));
              const cx = startX + idx * (colW + gap);
              const cy = y + curH;
              ctx.fillStyle = active ? `${accent}22` : trackBg;
              ctx.strokeStyle = active ? accent : palette.cardBorder;
              ctx.lineWidth = 1;
              drawRoundedRect(ctx, cx, cy, colW, stepBoxH, mu * 1.2);
              ctx.fill();
              ctx.stroke();

              // Numbered circular badge at top-left (matches MotionWidgets.tsx!)
              const bxCenter = cx + cardPadX + badgeD * 0.5;
              const byCenter = cy + cardPadY + badgeD * 0.5;
              ctx.beginPath();
              ctx.arc(bxCenter, byCenter, badgeD * 0.5, 0, Math.PI * 2);
              ctx.fillStyle = active ? accent : trackBg;
              ctx.fill();

              ctx.font = `800 ${Math.max(8, Math.round(baseFontPx * 0.64))}px ${monoFont}`;
              ctx.fillStyle = active ? ensureMinContrast(palette.fgPrimary, accent, 4.5) : palette.fgSecondary;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(idx + 1), bxCenter, byCenter + 0.5);
              ctx.textAlign = 'left';

              // Wrapped bold step label below badge
              ctx.font = `700 ${stepFontPx}px ${bodyFont}`;
              ctx.fillStyle = active ? palette.fgPrimary : palette.fgSecondary;
              ctx.textBaseline = 'top';
              const lines = wrappedCols[idx];
              lines.forEach((ln, li) => {
                ctx.fillText(
                  ln,
                  cx + cardPadX,
                  cy + cardPadY + badgeD + mu * 0.6 + li * (stepFontPx * 1.26)
                );
              });
            });
          }
          return curH + stepBoxH;
        }

        // Vertical stepper fallback for portrait / narrow cards
        const stepFontPx = Math.round(baseFontPx * 0.8);
        const badgeD = mu * 2.2;
        const rowGap = mu * 0.85 * hMul;
        const rowH = Math.max(badgeD + mu * 1.6 * hMul, stepFontPx * 2.2);
        if (paint) {
          items.forEach((st, idx) => {
            const active = localProgress >= idx * (0.75 / Math.max(1, items.length));
            const ry = y + curH + idx * (rowH + rowGap);
            ctx.fillStyle = active ? `${accent}22` : trackBg;
            ctx.strokeStyle = active ? accent : palette.cardBorder;
            ctx.lineWidth = 1;
            drawRoundedRect(ctx, startX, ry, innerW, rowH, mu * 1.3);
            ctx.fill();
            ctx.stroke();

            const bxCenter = startX + mu * 1.4 + badgeD * 0.5;
            const byCenter = ry + rowH * 0.5;
            ctx.beginPath();
            ctx.arc(bxCenter, byCenter, badgeD * 0.5, 0, Math.PI * 2);
            ctx.fillStyle = active ? accent : trackBg;
            ctx.fill();

            ctx.font = `800 ${Math.max(8, Math.round(baseFontPx * 0.66))}px ${monoFont}`;
            ctx.fillStyle = active ? ensureMinContrast(palette.fgPrimary, accent, 4.5) : palette.fgSecondary;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(idx + 1), bxCenter, byCenter + 0.5);
            ctx.textAlign = 'left';

            ctx.font = `700 ${stepFontPx}px ${bodyFont}`;
            ctx.fillStyle = active ? palette.fgPrimary : palette.fgSecondary;
            const lns = wrapPlainLines(ctx, st, innerW - badgeD - mu * 3.8, 1);
            ctx.fillText(lns[0] ?? st, startX + mu * 1.4 + badgeD + mu * 1.1, byCenter);
          });
        }
        return curH + items.length * rowH + Math.max(0, items.length - 1) * rowGap;
      }

      case 'DonutRingChart': {
        const segments = donutSegments(values, items);
        const size = Math.min(innerW, mu * 22 * hMul);
        const stroke = Math.max(4, mu * 2.4);
        const capPx = Math.round(baseFontPx * 0.74);
        const hasCaption = Boolean(secondaryText);
        const totalH = size + (hasCaption ? mu * 0.8 + capPx * 1.3 : 0);
        if (paint) {
          const cx = startX + innerW / 2;
          const cy = y + size / 2;
          const r = (size - stroke) / 2;
          const sweep = eased;
          const spanFrac = clamp(layer.widgetArcSpanDeg ?? 360, 90, 360) / 360;
          const startRad = ((-90 - ((spanFrac * 360) - 360) * 0.5) * Math.PI) / 180;
          const totalRad = Math.PI * 2 * spanFrac;
          const colors = [accent, accent2, palette.fgSecondary, palette.fgPrimary];
          ctx.save();
          ctx.lineWidth = stroke;
          ctx.lineCap = spanFrac < 1 ? 'round' : 'butt';
          ctx.strokeStyle = trackBg;
          ctx.beginPath();
          ctx.arc(cx, cy, r, startRad, startRad + totalRad);
          ctx.stroke();
          let cumulative = 0;
          segments.forEach((seg, i) => {
            const a0 = startRad + cumulative * totalRad;
            const a1 = a0 + seg.fraction * sweep * totalRad;
            cumulative += seg.fraction;
            ctx.strokeStyle = colors[i % colors.length];
            ctx.beginPath();
            ctx.arc(cx, cy, r, a0, a1);
            ctx.stroke();
          });
          ctx.restore();
          ctx.save();
          ctx.font = `800 ${Math.round(size * 0.2)}px ${monoFont}`;
          ctx.fillStyle = palette.fgPrimary;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(primaryText, cx, cy);
          if (hasCaption) {
            ctx.font = `500 ${capPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgSecondary;
            ctx.textBaseline = 'top';
            ctx.fillText(secondaryText, cx, y + size + mu * 0.8);
          }
          ctx.restore();
        }
        return totalH;
      }

      case 'CandlestickChart': {
        const { candles } = candlestickModel(values);
        const chartH = mu * 12 * hMul;
        const capPx = Math.round(baseFontPx * 0.74);
        const hasFooter = Boolean(secondaryText);
        const totalH = chartH + (hasFooter ? mu * 0.9 + capPx * 1.3 : 0);
        if (paint && candles.length > 0) {
          const n = candles.length;
          const hi = Math.max(...candles.map((c) => c.high));
          const lo = Math.min(...candles.map((c) => c.low));
          const range = Math.max(1e-9, hi - lo);
          const yOf = (v: number) => y + ((hi - v) / range) * chartH;
          const slot = innerW / n;
          const bodyW = Math.max(2, slot * 0.56);
          candles.forEach((c, i) => {
            const p = candleRevealProgress(i, n, localProgress * 1.2);
            const up = c.close >= c.open;
            const col = up ? accent : palette.fgSecondary;
            const cxi = startX + slot * (i + 0.5);
            ctx.save();
            ctx.globalAlpha *= Math.max(0.15, p);
            ctx.fillStyle = col;
            ctx.fillRect(cxi - 0.5, yOf(c.high), Math.max(1, mu * 0.18), Math.max(0, yOf(c.low) - yOf(c.high)));
            const top = yOf(Math.max(c.open, c.close));
            const bottom = yOf(Math.min(c.open, c.close));
            ctx.fillRect(cxi - bodyW / 2, top, bodyW, Math.max(1.5, (bottom - top) * p));
            ctx.restore();
          });
          if (primaryText) {
            ctx.save();
            ctx.font = `800 ${capPx}px ${monoFont}`;
            const badgeW = ctx.measureText(primaryText).width + mu * 1.8;
            const badgeH = capPx * 1.7;
            ctx.fillStyle = accent;
            drawRoundedRect(ctx, startX + innerW - badgeW, y, badgeW, badgeH, badgeH / 2);
            ctx.fill();
            ctx.fillStyle = ensureMinContrast('#111318', accent, 4.5);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(primaryText, startX + innerW - badgeW / 2, y + badgeH / 2);
            ctx.restore();
          }
          if (hasFooter) {
            ctx.save();
            ctx.font = `500 ${capPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgSecondary;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(secondaryText, startX, y + chartH + mu * 0.9);
            ctx.restore();
          }
        }
        return totalH;
      }

      case 'TabIndicator': {
        const tabs = items.length > 0 ? items : ['Step 1', 'Step 2', 'Step 3'];
        const tabState = tabIndicatorState(tabs.length, values, localTimeSec, localProgress);
        const n = tabs.length;
        const pad = mu * 0.5;
        const tabH = mu * 4.2 * hMul;
        const trackH = tabH + pad * 2;
        if (paint) {
          const segW = (innerW - pad * 2) / n;
          const capPx = Math.max(8.5, Math.round(baseFontPx * 0.8));
          ctx.save();
          ctx.fillStyle = trackBg;
          drawRoundedRect(ctx, startX, y, innerW, trackH, trackH / 2);
          ctx.fill();
          ctx.fillStyle = accent;
          drawRoundedRect(ctx, startX + pad + tabState.pillIndex * segW, y + pad, segW, tabH, tabH / 2);
          ctx.fill();
          ctx.font = `700 ${capPx}px ${bodyFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          tabs.forEach((label, i) => {
            ctx.fillStyle = i === tabState.activeIndex ? ensureMinContrast('#111318', accent, 4.5) : palette.fgSecondary;
            ctx.fillText(label, startX + pad + segW * (i + 0.5), y + trackH / 2, segW - mu);
          });
          ctx.restore();
        }
        return trackH;
      }

      case 'NotificationToast': {
        const enter = easeOutQuint(clamp(localProgress * 2.2, 0, 1));
        const titlePx = Math.max(10, baseFontPx);
        const subPx = Math.max(8, baseFontPx * 0.76);
        const dotR = mu * 1.7;
        const dotX = startX + mu * 1.6 + dotR;
        const textX = dotX + dotR + mu * 1.2;
        const rightPad = mu * 1.6;
        ctx.save();
        ctx.font = `800 ${titlePx}px ${bodyFont}`;
        const secondaryWidth = secondaryText ? ctx.measureText(secondaryText).width : 0;
        const columnGap = secondaryText ? mu * 1.2 : 0;
        const textW = Math.max(0, startX + innerW - rightPad - textX - secondaryWidth - columnGap);
        ctx.font = `700 ${titlePx}px ${bodyFont}`;
        const title = ellipsizeCanvasText(ctx, primaryText, textW);
        ctx.font = `500 ${subPx}px ${bodyFont}`;
        const captionLines = items[0] ? wrapPlainLines(ctx, items[0], textW, Math.max(1, items[0].split(/\s+/).length)) : [];
        ctx.restore();
        const titleLineH = titlePx * 1.45, captionLineH = subPx * 1.45;
        const textBlockH = titleLineH + captionLines.length * captionLineH;
        const cardH = Math.max(mu * 4.4 * hMul, textBlockH + mu * 2.6 * hMul);
        if (paint) {
          const drop = (1 - enter) * mu * 2;
          const cardY = y + drop;
          ctx.save();
          ctx.globalAlpha *= enter;
          ctx.fillStyle = palette.isDarkStage ? '#151926' : '#FFFFFF';
          ctx.strokeStyle = palette.cardBorder;
          ctx.lineWidth = 1;
          drawRoundedRect(ctx, startX, cardY, innerW, cardH, mu * 2);
          ctx.fill();
          ctx.stroke();
          const dotY = cardY + cardH / 2;
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
          ctx.fill();
          const check = ensureMinContrast('#111318', accent, 4.5);
          ctx.strokeStyle = check;
          ctx.lineWidth = Math.max(1.5, mu * 0.32);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const k = dotR * 0.9;
          ctx.beginPath();
          ctx.moveTo(dotX - k * 0.6, dotY);
          ctx.lineTo(dotX - k * 0.1, dotY + k * 0.5);
          ctx.lineTo(dotX + k * 0.7, dotY - k * 0.6);
          ctx.stroke();
          const textTop = cardY + (cardH - textBlockH) / 2;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.font = `700 ${titlePx}px ${bodyFont}`;
          ctx.fillStyle = palette.fgPrimary;
          if (title) ctx.fillText(title, textX, textTop);
          if (captionLines.length) {
            ctx.font = `500 ${subPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgSecondary;
            captionLines.forEach((line, index) => ctx.fillText(line, textX, textTop + titleLineH + index * captionLineH));
          }
          if (secondaryText) {
            ctx.font = `800 ${titlePx}px ${bodyFont}`;
            ctx.fillStyle = accent;
            ctx.textAlign = 'right';
            ctx.fillText(secondaryText, startX + innerW - rightPad, cardY + (cardH - titleLineH) / 2);
          }
          ctx.restore();
        }
        return cardH;
      }

      case 'FocusSpotlight': {
        const gap = mu * 1.1 * hMul;
        let curH = 0;

        const focusU = easeOutQuint(clamp(localProgress * 1.6, 0, 1));
        const secFontPx = Math.round(baseFontPx * 0.78);
        ctx.font = `500 ${secFontPx}px ${bodyFont}`;
        const secLines = secondaryText ? wrapPlainLines(ctx, secondaryText, innerW, 2) : [];
        if (secLines.length > 0) {
          if (paint) {
            ctx.save();
            ctx.globalAlpha *= lerp(0.76, 0.38, focusU);
            if (typeof ctx.filter === 'string') {
              ctx.filter = `blur(${lerp(0.15, 1.35, focusU).toFixed(1)}px)`;
            }
            ctx.fillStyle = palette.fgSecondary;
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            secLines.forEach((ln, li) => {
              ctx.fillText(ln, startX, y + curH + li * (secFontPx * 1.3));
            });
            ctx.restore();
          }
          curH += secLines.length * (secFontPx * 1.3) + gap;
        }

        const priFontPx = Math.round(baseFontPx * 0.88);
        ctx.font = `700 ${priFontPx}px ${bodyFont}`;
        const boxPadX = mu * 1.6;
        const boxPadY = mu * 1.15 * hMul;
        const priLines = wrapPlainLines(
          ctx,
          primaryText || 'One Clear Focal Signal',
          innerW - boxPadX * 2,
          2
        );
        const pillH = boxPadY * 2 + priLines.length * (priFontPx * 1.3);
        if (paint) {
          ctx.save();
          const fgBlur = (1 - focusU) * 2.8;
          if (fgBlur > 0.2 && typeof ctx.filter === 'string') {
            ctx.filter = `blur(${fgBlur.toFixed(1)}px)`;
          }
          ctx.shadowColor = `${accent}44`;
          ctx.shadowBlur = mu * 2.2 * focusU;
          ctx.fillStyle = `${accent}1A`;
          ctx.strokeStyle = accent;
          ctx.lineWidth = Math.max(1.2, mu * 0.16);
          drawRoundedRect(ctx, startX, y + curH, innerW, pillH, mu * 1.4);
          ctx.fill();
          ctx.stroke();

          ctx.shadowBlur = 0;
          ctx.font = `700 ${priFontPx}px ${bodyFont}`;
          ctx.fillStyle = accent;
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          priLines.forEach((ln, li) => {
            ctx.fillText(ln, startX + boxPadX, y + curH + boxPadY + li * (priFontPx * 1.3));
          });
          ctx.restore();
        }
        curH += pillH;

        if (items.length > 0) {
          curH += gap;
          const chipFontPx = Math.max(9, Math.round(baseFontPx * 0.7));
          ctx.font = `600 ${chipFontPx}px ${monoFont}`;
          const chipPadX = mu * 0.8;
          const chipH = chipFontPx + mu * 0.7;
          const chipGap = mu * 0.6;
          let rowX = 0;
          let rowY = 0;
          items.slice(0, 4).forEach((meta) => {
            const cw = Math.min(innerW, ctx.measureText(meta).width + chipPadX * 2);
            if (rowX > 0 && rowX + cw > innerW) {
              rowX = 0;
              rowY += chipH + chipGap;
            }
            if (paint) {
              ctx.fillStyle = trackBg;
              drawRoundedRect(ctx, startX + rowX, y + curH + rowY, cw, chipH, 6);
              ctx.fill();
              ctx.fillStyle = palette.fgSecondary;
              ctx.textBaseline = 'middle';
              ctx.textAlign = 'left';
              ctx.fillText(meta, startX + rowX + chipPadX, y + curH + rowY + chipH * 0.52);
            }
            rowX += cw + chipGap;
          });
          curH += rowY + chipH;
        }
        return curH;
      }

      case 'ChatSequence': {
        const msgFontPx = Math.round(baseFontPx * 0.82);
        const bubblePadX = mu * 1.8;
        const bubblePadY = mu * 1.1 * hMul;
        const gap = mu * 1.2 * hMul;
        const maxBubbleW = innerW * 0.88;
        ctx.font = `500 ${msgFontPx}px ${bodyFont}`;

        let curH = 0;
        items.slice(0, 4).forEach((msg, idx) => {
          const isReply = idx % 2 === 1;
          const show = idx === 0 ? 1 : clamp((localProgress - idx * 0.18) * 3, 0, 1);
          const lines = wrapPlainLines(ctx, msg, maxBubbleW - bubblePadX * 2, 3);
          const textMaxW = Math.max(
            40,
            ...lines.map((ln) => ctx.measureText(ln).width)
          );
          const bwBubble = Math.min(maxBubbleW, textMaxW + bubblePadX * 2);
          const bhBubble = bubblePadY * 2 + lines.length * (msgFontPx * 1.32);

          if (paint && show > 0.02) {
            ctx.save();
            ctx.globalAlpha *= show;
            const bxBubble = isReply ? startX + innerW - bwBubble : startX;
            const byBubble = y + curH + (1 - show) * 6;
            ctx.fillStyle = isReply ? accent : trackBg;
            drawRoundedRect(ctx, bxBubble, byBubble, bwBubble, bhBubble, mu * 1.8);
            ctx.fill();

            ctx.font = `600 ${msgFontPx}px ${bodyFont}`;
            ctx.fillStyle = isReply ? ensureMinContrast(palette.fgPrimary, accent, 4.5) : palette.fgPrimary;
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            lines.forEach((ln, li) => {
              ctx.fillText(
                ln,
                bxBubble + bubblePadX,
                byBubble + bubblePadY + li * (msgFontPx * 1.32)
              );
            });
            ctx.restore();
          }
          curH += bhBubble + (idx < Math.min(4, items.length) - 1 ? gap : 0);
        });
        return curH;
      }

      case 'DeviceFrameCard': {
        const framePad = mu * 1.4;
        const frameInnerW = innerW - framePad * 2;
        const urlFontPx = Math.max(8.5, Math.round(baseFontPx * 0.68));
        const urlBarH = urlFontPx + mu * 0.95;
        const heroFontPx = Math.round(baseFontPx * 0.84);
        ctx.font = `700 ${heroFontPx}px ${bodyFont}`;
        const heroLines = wrapPlainLines(
          ctx,
          primaryText || 'Interactive Preview',
          frameInnerW - mu * 2.8,
          2
        );

        const chipFontPx = Math.max(8.5, Math.round(baseFontPx * 0.72));
        const hasChips = items.length > 0;
        const screenPadY = mu * 1.25;
        const screenH = Math.max(
          mu * (isWideCard ? 5.8 : 7.6) * hMul,
          screenPadY * 2 +
            heroLines.length * (heroFontPx * 1.3) +
            (hasChips ? mu * 0.8 + chipFontPx + mu * 0.7 : 0)
        );
        const totalFrameH = framePad * 2 + urlBarH + mu * 1.1 + screenH;

        if (paint) {
          ctx.fillStyle = palette.isDarkStage ? '#0E121B' : '#F7F9FC';
          ctx.strokeStyle = palette.cardBorder;
          ctx.lineWidth = 1.4;
          drawRoundedRect(ctx, startX, y, innerW, totalFrameH, mu * 2.0);
          ctx.fill();
          ctx.stroke();

          // Top URL / Archive Pill Bar
          const urlText = secondaryText || 'app.yourdomain.com';
          ctx.font = `600 ${urlFontPx}px ${monoFont}`;
          const urlW = Math.min(frameInnerW * 0.88, ctx.measureText(urlText).width + mu * 2.6);
          const urlX = startX + (innerW - urlW) * 0.5;
          const urlY = y + framePad;
          ctx.fillStyle = trackBg;
          drawRoundedRect(ctx, urlX, urlY, urlW, urlBarH, 999);
          ctx.fill();
          ctx.fillStyle = palette.fgSecondary;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(urlText, startX + innerW * 0.5, urlY + urlBarH * 0.52, urlW - mu * 1.6);

          // Inner Gradient Screen Banner (or live asset viewport when referenced)
          const scrX = startX + framePad;
          const scrY = urlY + urlBarH + mu * 1.1;
          const hasLiveScreen = Boolean(frameAsset && frameSrc);
          if (!hasLiveScreen) {
            const grad = ctx.createLinearGradient(scrX, scrY, scrX + frameInnerW, scrY + screenH);
            grad.addColorStop(0, `${accent}2E`);
            grad.addColorStop(1, `${accent2}1C`);
            ctx.fillStyle = grad;
            drawRoundedRect(ctx, scrX, scrY, frameInnerW, screenH, mu * 1.3);
            ctx.fill();
          } else {
            paintFrameAssetCover(scrX, scrY, frameInnerW, screenH, mu * 1.3);
          }

          ctx.font = `700 ${heroFontPx}px ${bodyFont}`;
          ctx.fillStyle = hasLiveScreen ? palette.fgPrimary : accent;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          let contentY = scrY + screenPadY;
          heroLines.forEach((ln) => {
            ctx.fillText(ln, scrX + frameInnerW * 0.5, contentY);
            contentY += heroFontPx * 1.3;
          });

          if (hasChips) {
            contentY += mu * 0.7;
            ctx.font = `600 ${chipFontPx}px ${bodyFont}`;
            const chipPadX = mu * 0.85;
            const chipH = chipFontPx + mu * 0.65;
            const chipGap = mu * 0.6;
            const chips = items.slice(0, 3);
            const widths = chips.map((c) => ctx.measureText(c).width + chipPadX * 2);
            const totalW = widths.reduce((a, b) => a + b, 0) + chipGap * (chips.length - 1);
            let cxChip = scrX + Math.max(mu * 0.6, (frameInnerW - totalW) * 0.5);
            chips.forEach((c, ci) => {
              const wChip = widths[ci];
              ctx.fillStyle = trackBg;
              drawRoundedRect(ctx, cxChip, contentY, wChip, chipH, 999);
              ctx.fill();
              ctx.fillStyle = palette.fgSecondary;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(c, cxChip + wChip * 0.5, contentY + chipH * 0.52);
              cxChip += wChip + chipGap;
            });
          }
          ctx.textAlign = 'left';
        }
        return totalFrameH;
      }

      case 'ComposerPromptCard': {
        /* Parity with the Stage card: thread bubbles + composer input row with
           attachment slot and ↑ action. Height is intrinsic (hug). */
        const thread = items.slice(0, 4);
        const bubbleFontPx = Math.round(baseFontPx * 0.78);
        const rowGap = mu * 1.1 * hMul;
        ctx.font = `500 ${bubbleFontPx}px ${bodyFont}`;
        const bubbleHs = thread.map((msg) => {
          const lines = wrapPlainLines(ctx, msg, innerW * 0.88 - mu * 2.4, 3);
          return mu * 1.6 + lines.length * bubbleFontPx * 1.32;
        });
        const inputFontPx = Math.round(baseFontPx * 0.8);
        ctx.font = `500 ${inputFontPx}px ${bodyFont}`;
        const promptLines = wrapPlainLines(ctx, primaryText || '', innerW - mu * 11, 4);
        const inputH = Math.max(mu * 4.4 * hMul, mu * 1.8 + promptLines.length * inputFontPx * 1.35);
        const totalH =
          bubbleHs.reduce((a, b) => a + b, 0) +
          Math.max(0, thread.length - 1) * mu * 0.55 +
          (thread.length > 0 ? rowGap : 0) +
          inputH;
        if (paint) {
          let cy = y;
          ctx.textBaseline = 'top';
          thread.forEach((msg, idx) => {
            const h = bubbleHs[idx];
            const mine = idx % 2 === 1;
            ctx.font = `500 ${bubbleFontPx}px ${bodyFont}`;
            const lines = wrapPlainLines(ctx, msg, innerW * 0.88 - mu * 2.4, 3);
            const bwBubble = Math.min(
              innerW * 0.88,
              Math.max(...lines.map((ln) => ctx.measureText(ln).width)) + mu * 2.4
            );
            const bx = mine ? startX + innerW - bwBubble : startX;
            ctx.fillStyle = mine ? `${accent}26` : trackBg;
            drawRoundedRect(ctx, bx, cy, bwBubble, h, mu * 1.2);
            ctx.fill();
            ctx.fillStyle = palette.fgPrimary;
            ctx.textAlign = 'left';
            lines.forEach((ln, li) => {
              ctx.fillText(ln, bx + mu * 1.2, cy + mu * 0.8 + li * bubbleFontPx * 1.32);
            });
            cy += h + mu * 0.55;
          });
          if (thread.length > 0) cy += rowGap - mu * 0.55;
          const thumbS = Math.min(mu * 4.4 * hMul, inputH);
          ctx.fillStyle = trackBg;
          drawRoundedRect(ctx, startX, cy, thumbS, thumbS, mu * 1.0);
          ctx.fill();
          ctx.strokeStyle = palette.cardBorder;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = palette.fgSecondary;
          ctx.font = `700 ${Math.round(baseFontPx * 0.9)}px ${bodyFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('+', startX + thumbS * 0.5, cy + thumbS * 0.52);
          const inputX = startX + thumbS + mu * 0.9;
          const actionS = mu * 3.4 * hMul;
          const inputW = Math.max(mu * 6, innerW - thumbS - mu * 0.9 - actionS - mu * 0.9);
          ctx.fillStyle = trackBg;
          drawRoundedRect(ctx, inputX, cy, inputW, inputH, mu * 1.4);
          ctx.fill();
          ctx.fillStyle = palette.fgPrimary;
          ctx.font = `500 ${inputFontPx}px ${bodyFont}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          promptLines.forEach((ln, li) => {
            ctx.fillText(ln, inputX + mu * 1.2, cy + mu * 0.9 + li * inputFontPx * 1.35);
          });
          const ax = inputX + inputW + mu * 0.9;
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(ax + actionS * 0.5, cy + inputH - actionS * 0.5, actionS * 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `800 ${Math.round(baseFontPx * 0.85)}px ${bodyFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(secondaryText || '↑', ax + actionS * 0.5, cy + inputH - actionS * 0.5 + 1);
          ctx.textAlign = 'left';
        }
        return totalH;
      }

      case 'TimelineKeyframes': {
        const maxVal = values.length > 0 ? Math.max(...values) : 100;
        const minVal = values.length > 0 ? Math.min(...values) : 0;
        const isYearOrRawMetric = maxVal > 100;
        const rowFontPx = Math.round(baseFontPx * 0.76);
        const rowH = Math.max(rowFontPx * 1.45, mu * 2.2 * hMul);
        const rowGap = mu * 1.15 * hMul;
        const rows = items.slice(0, 6);
        let curH = rows.length * rowH + Math.max(0, rows.length - 1) * rowGap;
        const hasFooter = Boolean(primaryText || secondaryText);
        const footFontPx = Math.round(baseFontPx * 0.72);
        const totalH = curH + (hasFooter ? mu * 1.2 + footFontPx * 1.4 : 0);

        if (paint) {
          rows.forEach((label, idx) => {
            const ry = y + idx * (rowH + rowGap);
            const rawVal = values[idx];
            const col = idx % 2 === 0 ? accent : accent2;
            const leftW = innerW * 0.53;
            const barX = startX + innerW * 0.57;
            const barW = innerW * 0.43;
            const barH = mu * 1.55 * hMul;
            const barY = ry + (rowH - barH) * 0.5;

            let labelX = startX;
            if (isYearOrRawMetric && rawVal !== undefined) {
              const badgeFontPx = Math.max(8.5, Math.round(baseFontPx * 0.66));
              ctx.font = `700 ${badgeFontPx}px ${monoFont}`;
              const bTxt = String(rawVal);
              const bW = ctx.measureText(bTxt).width + mu * 1.2;
              const bH = badgeFontPx + mu * 0.55;
              ctx.fillStyle = `${col}24`;
              drawRoundedRect(ctx, startX, ry + (rowH - bH) * 0.5, bW, bH, 4);
              ctx.fill();
              ctx.fillStyle = col;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(bTxt, startX + bW * 0.5, ry + rowH * 0.52);
              ctx.textAlign = 'left';
              labelX += bW + mu * 0.75;
            }

            ctx.font = `500 ${rowFontPx}px ${bodyFont}`;
            ctx.fillStyle = isYearOrRawMetric ? palette.fgPrimary : palette.fgSecondary;
            ctx.textBaseline = 'middle';
            const lns = wrapPlainLines(ctx, label, Math.max(24, startX + leftW - labelX), 1);
            ctx.fillText(lns[0] ?? label, labelX, ry + rowH * 0.52);

            ctx.fillStyle = trackBg;
            drawRoundedRect(ctx, barX, barY, barW, barH, 999);
            ctx.fill();

            if (isYearOrRawMetric) {
              const span = Math.max(1, maxVal - minVal);
              const frac =
                rawVal !== undefined ? 0.28 + ((rawVal - minVal) / span) * 0.72 : 0.35 + idx * 0.2;
              ctx.fillStyle = col;
              drawRoundedRect(ctx, barX, barY, Math.max(6, barW * frac * eased), barH, 999);
              ctx.fill();
            } else {
              const startFrac = ((idx * 12) % 36) / 100;
              const wFrac = (clamp(rawVal ?? 58, 18, 92) / 100) * eased;
              ctx.fillStyle = col;
              drawRoundedRect(
                ctx,
                barX + barW * startFrac,
                barY,
                Math.max(6, Math.min(barW * (1 - startFrac), barW * wFrac)),
                barH,
                6
              );
              ctx.fill();
            }
          });

          if (hasFooter) {
            const fy = y + curH + mu * 0.65;
            ctx.strokeStyle = trackBg;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(startX, fy);
            ctx.lineTo(startX + innerW, fy);
            ctx.stroke();

            const textY = fy + mu * 0.55;
            ctx.textBaseline = 'top';
            if (primaryText) {
              ctx.font = `600 ${footFontPx}px ${monoFont}`;
              ctx.fillStyle = accent;
              ctx.textAlign = 'left';
              ctx.fillText(primaryText, startX, textY);
            }
            if (secondaryText) {
              ctx.font = `500 ${footFontPx}px ${bodyFont}`;
              ctx.fillStyle = palette.fgSecondary;
              ctx.textAlign = 'right';
              ctx.fillText(secondaryText, startX + innerW, textY);
              ctx.textAlign = 'left';
            }
          }
        }
        return totalH;
      }

      case 'SparklineTrend': {
        const pts = values.length >= 2 ? values : [18, 34, 29, 54, 62, 78, 86, 96];
        const minV = Math.min(...pts);
        const maxV = Math.max(...pts);
        const span = Math.max(1, maxV - minV);
        const chartH = Math.max(54, mu * 11.5 * hMul);
        const footFontPx = Math.round(baseFontPx * 0.82);
        const hasFooter = Boolean(primaryText || secondaryText);
        const totalH = chartH + (hasFooter ? mu * 0.9 + footFontPx * 1.35 : 0);

        if (paint) {
          const coords = pts.map((v, idx) => ({
            x: startX + (idx / (pts.length - 1)) * innerW,
            y: y + chartH * 0.86 - ((maxV === minV ? 0.55 : (v - minV) / span) * (chartH * 0.72)),
          }));
          const allSegs = buildCatmullRomSegments(coords);
          const { point: activePt, partialSegs } = sampleCatmullRomCurve(allSegs, eased);

          ctx.save();
          ctx.strokeStyle = trackBg;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          for (const gy of [y + chartH * 0.28, y + chartH * 0.6]) {
            ctx.beginPath();
            ctx.moveTo(startX, gy);
            ctx.lineTo(startX + innerW, gy);
            ctx.stroke();
          }
          ctx.setLineDash([]);

          if (partialSegs.length > 0) {
            if (layer.widgetAreaFill ?? true) {
              const grad = ctx.createLinearGradient(0, y, 0, y + chartH);
              grad.addColorStop(0, `${accent}4D`);
              grad.addColorStop(1, `${accent}00`);
              ctx.beginPath();
              ctx.moveTo(partialSegs[0].p0.x, partialSegs[0].p0.y);
              for (const s of partialSegs) {
                ctx.bezierCurveTo(s.cp1.x, s.cp1.y, s.cp2.x, s.cp2.y, s.p1.x, s.p1.y);
              }
              ctx.lineTo(activePt.x, y + chartH * 0.94);
              ctx.lineTo(partialSegs[0].p0.x, y + chartH * 0.94);
              ctx.closePath();
              ctx.fillStyle = grad;
              ctx.fill();
            }

            ctx.beginPath();
            ctx.moveTo(partialSegs[0].p0.x, partialSegs[0].p0.y);
            for (const s of partialSegs) {
              ctx.bezierCurveTo(s.cp1.x, s.cp1.y, s.cp2.x, s.cp2.y, s.p1.x, s.p1.y);
            }
            ctx.strokeStyle = accent;
            ctx.lineWidth = Math.max(2.2, mu * 0.44);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
          }

          ctx.fillStyle = `${accent2}3D`;
          ctx.beginPath();
          ctx.arc(activePt.x, activePt.y, Math.max(6, mu * 1.15), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = accent2;
          ctx.beginPath();
          ctx.arc(activePt.x, activePt.y, Math.max(3.5, mu * 0.65), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          if (hasFooter) {
            const fy = y + chartH + mu * 0.85;
            ctx.textBaseline = 'top';
            if (primaryText) {
              ctx.font = `600 ${footFontPx}px ${bodyFont}`;
              ctx.fillStyle = palette.fgSecondary;
              ctx.textAlign = 'left';
              ctx.fillText(primaryText, startX, fy);
            }
            if (secondaryText) {
              ctx.font = `700 ${Math.round(footFontPx * 1.04)}px ${monoFont}`;
              ctx.fillStyle = accent;
              ctx.textAlign = 'right';
              ctx.fillText(secondaryText, startX + innerW, fy);
              ctx.textAlign = 'left';
            }
          }
        }
        return totalH;
      }

      case 'BarGrowth':
      case 'StaggerBars': {
        const heights = values.length > 0 ? values : [38, 56, 48, 78, 96];
        const maxBar = Math.max(...heights);
        const chartH = mu * 11.5 * hMul;
        const plotH = Math.max(1, chartH - mu);
        const capPx = baseFontPx * 0.74;
        const labelPx = baseFontPx * 0.66;
        const hasBarLabels = items.length > 0;
        const hasFooter = Boolean(primaryText || secondaryText);
        const totalH =
          chartH +
          (hasBarLabels ? mu * 0.55 + labelPx * 1.45 : 0) +
          (hasFooter ? mu * 0.8 + capPx * 1.45 : 0);

        if (paint) {
          const gap = innerW * 0.065;
          const barW = Math.max(8, (innerW - gap * (heights.length - 1)) / heights.length);
          heights.forEach((hPct, i) => {
            const norm = clamp(hPct, 5, 100) / 100;
            const bp = barGrowthProgress(i, localProgress, localTimeSec, wd);
            const bhPx = Math.max(10, Math.round(norm * bp * 100)) / 100 * plotH;
            const x = startX + i * (barW + gap);
            const byBar = y + chartH - bhPx;
            const isPeak = i === heights.length - 1 || hPct >= maxBar;
            const color = wd?.itemColors?.[i];
            ctx.save();
            ctx.globalAlpha *= color || isPeak ? 1 : 0.72;
            ctx.fillStyle = color || (isPeak ? accent : accent2);
            drawRoundedRect(ctx, x, byBar, barW, bhPx, mu * 1.4);
            ctx.fill();
            ctx.restore();

            if (hasBarLabels && items[i]) {
              ctx.font = `400 ${labelPx}px ${monoFont}`;
              ctx.fillStyle = palette.fgSecondary;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
              const shortLbl = wrapPlainLines(ctx, items[i], barW + gap * 0.6, 1)[0] ?? items[i];
              ctx.fillText(shortLbl, x + barW * 0.5, y + chartH + mu * 0.55);
              ctx.textAlign = 'left';
            }
          });

          if (hasFooter) {
            const fy = y + chartH + (hasBarLabels ? mu * 0.55 + labelPx * 1.45 : 0) + mu * 0.8;
            ctx.textBaseline = 'top';
            if (primaryText && secondaryText) {
              ctx.font = `700 ${capPx}px ${monoFont}`;
              ctx.fillStyle = accent;
              ctx.textAlign = 'left';
              ctx.fillText(primaryText, startX, fy);
              ctx.font = `500 ${capPx}px ${bodyFont}`;
              ctx.fillStyle = palette.fgSecondary;
              ctx.textAlign = 'right';
              ctx.fillText(secondaryText, startX + innerW, fy);
              ctx.textAlign = 'left';
            } else if (primaryText) {
              ctx.font = `500 ${capPx}px ${bodyFont}`;
              ctx.fillStyle = palette.fgSecondary;
              ctx.textAlign = 'right';
              ctx.fillText(primaryText, startX + innerW, fy);
              ctx.textAlign = 'left';
            }
          }
        }
        return totalH;
      }

      case 'DualRailEasing': {
        const lblPx = Math.round(baseFontPx * 0.8);
        const trackH = mu * 2.2 * hMul;
        const rowH = lblPx * 1.25 + mu * 0.7 + trackH;
        const gap = mu * 2.0 * hMul;
        if (paint) {
          const linearX = clamp(localProgress * 1.25, 0, 1) * 0.88;
          const springX = clamp(spring, 0, 1.04) * 0.88;
          const drawTrack = (
            ty: number,
            leftLbl: string,
            rightLbl: string,
            progressFrac: number,
            isSpring: boolean
          ) => {
            ctx.font = `${isSpring ? 700 : 500} ${lblPx}px ${bodyFont}`;
            ctx.fillStyle = isSpring ? accent : palette.fgSecondary;
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            ctx.fillText(leftLbl, startX, ty);
            ctx.font = `500 ${lblPx}px ${monoFont}`;
            ctx.textAlign = 'right';
            ctx.fillText(rightLbl, startX + innerW, ty);
            ctx.textAlign = 'left';

            const railY = ty + lblPx * 1.25 + mu * 0.7;
            ctx.fillStyle = trackBg;
            drawRoundedRect(ctx, startX, railY, innerW, trackH, 999);
            ctx.fill();

            const dotR = (isSpring ? mu * 1.5 : mu * 1.35);
            const dotX = startX + dotR + progressFrac * (innerW - dotR * 2);
            ctx.beginPath();
            ctx.arc(dotX, railY + trackH * 0.5, dotR, 0, Math.PI * 2);
            ctx.fillStyle = isSpring ? accent : palette.fgSecondary;
            ctx.fill();
          };
          drawTrack(y, secondaryText || 'Linear', 'constant', linearX, false);
          drawTrack(y + rowH + gap, primaryText || 'Spring Physics', 'ζ = 0.62', springX, true);
        }
        return rowH * 2 + gap;
      }

      case 'CodeDiffWindow': {
        const dotR = Math.max(2.5, mu * 0.68);
        const codeFontPx = Math.round(baseFontPx * 0.76);
        const rowH = codeFontPx * 1.35 + mu * 1.1 * hMul;
        const gap = mu * 0.8 * hMul;
        const shownLines = items.slice(0, 5);
        const topBarH = dotR * 2.4 + mu * 0.6;
        if (paint) {
          ['#F43F5E', '#F59E0B', '#10B981'].forEach((c, idx) => {
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.arc(startX + dotR + idx * dotR * 3.1, y + dotR, dotR, 0, Math.PI * 2);
            ctx.fill();
          });
          shownLines.forEach((rawLine, idx) => {
            const trimmed = rawLine.trim();
            const show = clamp((localProgress - idx * 0.14) * 3.2, 0, 1);
            if (show <= 0.02) return;
            const isRem = trimmed.startsWith('-');
            const isAdd = trimmed.startsWith('+');
            const ry = y + topBarH + idx * (rowH + gap);
            ctx.save();
            ctx.globalAlpha *= show;
            ctx.fillStyle = isRem
              ? 'rgba(244,63,94,0.14)'
              : isAdd
              ? 'rgba(16,185,129,0.16)'
              : trackBg;
            drawRoundedRect(ctx, startX + (1 - show) * 8, ry, innerW, rowH, mu * 1.0);
            ctx.fill();
            ctx.fillStyle = isRem ? '#F43F5E' : isAdd ? '#10B981' : palette.fgPrimary;
            ctx.font = `600 ${codeFontPx}px ${monoFont}`;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            const lns = wrapPlainLines(ctx, trimmed, innerW - mu * 2.4, 1);
            ctx.fillText(lns[0] ?? trimmed, startX + mu * 1.2 + (1 - show) * 8, ry + rowH * 0.52);
            ctx.restore();
          });
        }
        return topBarH + shownLines.length * rowH + Math.max(0, shownLines.length - 1) * gap;
      }

      case 'PromptSearchBar': {
        const barH = mu * 7.5 * hMul;
        const typedLen = Math.floor(clamp(localProgress * 1.4, 0, 1) * primaryText.length);
        const shown = primaryText.slice(0, typedLen);
        if (paint) {
          ctx.fillStyle = trackBg;
          drawRoundedRect(ctx, startX, y, innerW, barH, barH * 0.5);
          ctx.fill();
          ctx.font = `500 ${Math.round(baseFontPx * 0.85)}px ${bodyFont}`;
          ctx.fillStyle = palette.fgPrimary;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${shown}|`, startX + mu * 2, y + barH * 0.5, innerW * 0.68);
          const pillW = Math.min(innerW * 0.26, mu * 13);
          ctx.fillStyle = accent;
          drawRoundedRect(ctx, startX + innerW - pillW - mu, y + mu * 0.9, pillW, barH - mu * 1.8, (barH - mu * 1.8) * 0.5);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.round(baseFontPx * 0.72)}px ${bodyFont}`;
          ctx.textAlign = 'center';
          ctx.fillText(secondaryText || 'Run', startX + innerW - pillW * 0.5 - mu, y + barH * 0.5, pillW * 0.9);
        }
        return barH;
      }

      case 'CodeCollabWindow':
      case 'BrowserFrame': {
        const boxH = mu * 14 * hMul;
        if (paint) {
          if (kind === 'BrowserFrame' && frameAsset && frameSrc && paintFrameAssetCover(startX, y, innerW, boxH, mu * 1.8)) {
            // Live asset viewport (parity with Stage): media replaces the mock item grid.
          } else {
            ctx.fillStyle = trackBg;
            drawRoundedRect(ctx, startX, y, innerW, boxH, mu * 1.8);
            ctx.fill();
            ctx.font = `600 ${Math.round(baseFontPx * 0.78)}px ${bodyFont}`;
            ctx.fillStyle = palette.fgPrimary;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(primaryText || (kind === 'CodeCollabWindow' ? 'scene.tsx' : 'app.m2m.studio'), startX + mu * 1.8, y + mu * 1.4, innerW - mu * 3.6);
            items.slice(0, 3).forEach((line, idx) => {
              ctx.fillStyle = palette.fgSecondary;
              ctx.fillText(line, startX + mu * 1.8, y + mu * 5 + idx * mu * 2.8, innerW - mu * 3.6);
            });
          }
        }
        return boxH;
      }

      case 'BeforeAfterWipe': {
        const boxH = mu * 11.5 * hMul;
        if (paint) {
          const splitFrac = (25 + eased * 50) / 100;
          ctx.save();
          drawRoundedRect(ctx, startX, y, innerW, boxH, mu * 1.8);
          ctx.clip();
          ctx.fillStyle = trackBg;
          ctx.fillRect(startX, y, innerW, boxH);

          ctx.font = `500 ${Math.round(baseFontPx * 0.84)}px ${bodyFont}`;
          ctx.fillStyle = palette.fgSecondary;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(secondaryText || 'Before', startX + innerW - mu * 2.0, y + boxH * 0.52);

          const wipeW = innerW * splitFrac;
          const grad = ctx.createLinearGradient(startX, y, startX + wipeW, y + boxH);
          grad.addColorStop(0, `${accent}40`);
          grad.addColorStop(1, `${accent2}38`);
          ctx.fillStyle = grad;
          ctx.fillRect(startX, y, wipeW, boxH);

          ctx.strokeStyle = accent;
          ctx.lineWidth = Math.max(2, mu * 0.25);
          ctx.beginPath();
          ctx.moveTo(startX + wipeW, y);
          ctx.lineTo(startX + wipeW, y + boxH);
          ctx.stroke();

          ctx.beginPath();
          ctx.rect(startX, y, wipeW - mu * 0.6, boxH);
          ctx.clip();
          ctx.font = `700 ${Math.round(baseFontPx * 0.86)}px ${bodyFont}`;
          ctx.fillStyle = palette.fgPrimary;
          ctx.textAlign = 'left';
          ctx.fillText(primaryText || 'After', startX + mu * 2.0, y + boxH * 0.52);
          ctx.restore();
        }
        return boxH;
      }

      case 'LockSecurity': {
        const iconD = mu * 7.2;
        const rowH = iconD + mu * 1.0 * hMul;
        if (paint) {
          const checkP = clamp((localProgress - 0.16) * 3.4, 0, 1);
          const checkEase = easeOutQuint(checkP);
          const locked = checkP > 0.25;
          const iy = y + (rowH - iconD) * 0.5;
          ctx.fillStyle = `${accent}22`;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.5;
          drawRoundedRect(ctx, startX, iy, iconD, iconD, mu * 1.8);
          ctx.fill();
          ctx.stroke();

          // Animated SVG-matched checkmark reveal inside badge
          const sCheck = (iconD * 0.62) / 24;
          ctx.save();
          ctx.translate(startX + iconD * 0.19, iy + iconD * 0.19);
          ctx.scale(sCheck, sCheck);
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2.8;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          const seg1T = clamp(checkEase * 2.4, 0, 1);
          const seg2T = clamp((checkEase - 0.42) / 0.58, 0, 1);
          if (seg1T > 0.01) {
            ctx.moveTo(5, 12.5);
            ctx.lineTo(lerp(5, 10, seg1T), lerp(12.5, 17.5, seg1T));
          }
          if (seg2T > 0.01) {
            ctx.lineTo(lerp(10, 19, seg2T), lerp(17.5, 7.5, seg2T));
          }
          ctx.stroke();
          ctx.restore();

          const tx = startX + iconD + mu * 2.0;
          const headPx = Math.round(baseFontPx * 0.92);
          const subPx = Math.round(baseFontPx * 0.76);
          ctx.font = `700 ${headPx}px ${bodyFont}`;
          ctx.fillStyle = palette.fgPrimary;
          ctx.textBaseline = 'top';
          ctx.fillText(
            locked ? primaryText || 'Snapshot Verified' : 'Verifying...',
            tx,
            iy + (secondaryText ? iconD * 0.14 : iconD * 0.32)
          );
          if (secondaryText) {
            ctx.font = `500 ${subPx}px ${monoFont}`;
            ctx.fillStyle = palette.fgSecondary;
            ctx.fillText(secondaryText, tx, iy + iconD * 0.14 + headPx * 1.32);
          }
        }
        return rowH;
      }

      case 'ToggleChoice': {
        const swW = mu * 8.8;
        const swH = mu * 4.8;
        const rowH = Math.max(swH + mu * 1.0 * hMul, baseFontPx * 1.8);
        if (paint) {
          const knobT = clamp(springEval(Math.max(0, localTimeSec - 0.35), { stiffness: 260, damping: 16 }), 0, 1);
          const on = knobT > 0.5;
          const label = on ? primaryText || 'Enabled' : secondaryText || 'Disabled';
          const lblPx = Math.round(baseFontPx * 0.9);
          ctx.font = `600 ${lblPx}px ${bodyFont}`;
          ctx.fillStyle = palette.fgPrimary;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const lns = wrapPlainLines(ctx, label, innerW - swW - mu * 2.2, 2);
          if (lns.length === 1) {
            ctx.fillText(lns[0], startX, y + rowH * 0.52);
          } else {
            lns.forEach((ln, li) => {
              ctx.fillText(ln, startX, y + rowH * 0.32 + li * (lblPx * 1.25));
            });
          }

          const sx = startX + innerW - swW;
          const sy = y + (rowH - swH) * 0.5;
          ctx.fillStyle = on ? accent : trackBg;
          drawRoundedRect(ctx, sx, sy, swW, swH, 999);
          ctx.fill();

          const padPx = mu * 0.55;
          const knobR = (swH - padPx * 2) * 0.5;
          const kx = lerp(sx + padPx + knobR, sx + swW - padPx - knobR, knobT);
          ctx.beginPath();
          ctx.arc(kx, sy + swH * 0.5, knobR, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        }
        return rowH;
      }

      case 'BentoRevealGrid':
      case 'JitterGrid': {
        const isJitter = kind === 'JitterGrid';
        const cols = isWideCard && items.length >= 3 && items.length <= 4 ? items.length : 2;
        const gap = mu * 1.15;
        const tileW = (innerW - gap * (cols - 1)) / cols;
        const tileH = mu * 4.8 * hMul;
        const spanHero = !isJitter && !isWideCard && cols === 2 && items.length % 2 === 1;
        const effectiveCells = spanHero ? items.length + 1 : items.length;
        const rowsCount = Math.ceil(effectiveCells / cols);
        if (paint) {
          const tileFontPx = Math.round(baseFontPx * (isJitter ? 0.8 : 0.84));
          items.forEach((tLabel, idx) => {
            const cellIdx = spanHero && idx > 0 ? idx + 1 : idx;
            const c = cellIdx % cols;
            const r = Math.floor(cellIdx / cols);
            const isHeroSpan = spanHero && idx === 0;
            const curTileW = isHeroSpan ? innerW : tileW;
            const tx = startX + c * (tileW + gap);
            const ty = y + r * (tileH + gap);

            if (isJitter) {
              const sp = clamp(springEval(Math.max(0, localTimeSec - idx * 0.09), { stiffness: 250, damping: 14 }), 0, 1.15);
              const showAlpha = clamp(sp * 2.4, 0, 1);
              if (showAlpha <= 0.02) return;
              const rotDeg = Math.sin(idx * 2.1 + 0.6) * (1 - clamp(sp, 0, 1)) * 7;
              const tileScale = 0.76 + 0.24 * sp;
              ctx.save();
              ctx.globalAlpha *= showAlpha;
              ctx.translate(tx + curTileW * 0.5, ty + tileH * 0.5);
              ctx.rotate((rotDeg * Math.PI) / 180);
              ctx.scale(tileScale, tileScale);
              ctx.fillStyle = idx % 2 === 0 ? `${accent}1E` : trackBg;
              ctx.strokeStyle = idx === 0 ? accent : palette.cardBorder;
              ctx.lineWidth = 1;
              ctx.setLineDash([4, 3]);
              drawRoundedRect(ctx, -curTileW * 0.5, -tileH * 0.5, curTileW, tileH, mu * 1.2);
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.font = `800 ${tileFontPx}px ${monoFont}`;
              ctx.fillStyle = palette.fgPrimary;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(tLabel, 0, 0, curTileW - mu * 1.4);
              ctx.textAlign = 'left';
              ctx.restore();
            } else {
              const show = clamp((localProgress - idx * 0.1) * 3, 0, 1);
              const e = easeOutQuint(show);
              if (e <= 0.02) return;
              const dy = (1 - e) * 6;
              const sc = 0.92 + 0.08 * e;
              ctx.save();
              ctx.globalAlpha *= e;
              ctx.translate(tx + curTileW * 0.5, ty + tileH * 0.5 + dy);
              ctx.scale(sc, sc);
              ctx.fillStyle = idx === 0 ? `${accent}24` : trackBg;
              ctx.strokeStyle = idx === 0 ? accent : 'transparent';
              ctx.lineWidth = 1;
              drawRoundedRect(ctx, -curTileW * 0.5, -tileH * 0.5, curTileW, tileH, mu * 1.4);
              ctx.fill();
              if (idx === 0) ctx.stroke();
              ctx.font = `700 ${tileFontPx}px ${bodyFont}`;
              ctx.fillStyle = palette.fgPrimary;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(tLabel, 0, 0, curTileW - mu * 1.4);
              ctx.textAlign = 'left';
              ctx.restore();
            }
          });
        }
        return rowsCount * tileH + Math.max(0, rowsCount - 1) * gap;
      }

      case 'LayeredStackFan': {
        const boxH = mu * 13 * hMul;
        if (paint) {
          const cw = innerW * 0.74;
          const ch = boxH * 0.8;
          const centerX = startX + innerW * 0.5;
          const centerY = y + boxH * 0.5;
          const topFg = ensureMinContrast(palette.fgPrimary, accent, 4.5);
          for (const offset of [-1, 1, 0]) {
            ctx.save();
            ctx.translate(centerX + offset * eased * cw * 0.18, centerY);
            ctx.rotate(((offset * eased * 6) * Math.PI) / 180);
            ctx.fillStyle = offset === 0 ? accent : trackBg;
            ctx.strokeStyle = palette.cardBorder;
            ctx.lineWidth = 1;
            drawRoundedRect(ctx, -cw * 0.5, -ch * 0.5, cw, ch, mu * 1.7);
            ctx.fill();
            ctx.stroke();
            if (offset === 0) {
              ctx.font = `700 ${Math.round(baseFontPx * 0.84)}px ${bodyFont}`;
              ctx.fillStyle = topFg;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(
                primaryText || 'Active Layer',
                0,
                secondaryText ? -baseFontPx * 0.45 : 0,
                cw - mu * 2
              );
              if (secondaryText) {
                ctx.font = `500 ${Math.round(baseFontPx * 0.72)}px ${bodyFont}`;
                ctx.fillText(secondaryText, 0, baseFontPx * 0.65, cw - mu * 2);
              }
            }
            ctx.restore();
          }
          ctx.textAlign = 'left';
        }
        return boxH;
      }


    }
  };

  // Pass 1: Measure exact intrinsic body height
  const bodyH = runBody(false, 0, 0);
  const cardH = padY * 2 + titleBlockH + bodyH;
  const bx = -bw * 0.5;
  const by = -cardH * 0.5;

  // Card Shell + Drop Shadow (matches MotionWidgetCard CSS!)
  if (!isMinimal) {
    ctx.save();
    ctx.shadowColor = palette.isDarkStage ? 'rgba(0,0,0,0.46)' : 'rgba(12,16,28,0.10)';
    ctx.shadowBlur = mu * 3.8;
    ctx.shadowOffsetY = mu * 1.4;
    ctx.fillStyle =
      layer.widgetBgColor
        ? layer.widgetBgColor
        : layer.cardChrome === 'solid'
          ? palette.isDarkStage
            ? '#151926'
            : '#FFFFFF'
          : palette.cardBg;
    drawRoundedRect(ctx, bx, by, bw, cardH, radius);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = layer.widgetBorderColor ? widgetBorderColorWithOpacity(layer.widgetBorderColor, layer.widgetBorderOpacity) : (
      layer.widgetBorderOpacity !== undefined
        ? palette.isDarkStage
          ? `rgba(255,255,255,${clamp(layer.widgetBorderOpacity, 0, 1).toFixed(2)})`
          : `rgba(15,23,42,${clamp(layer.widgetBorderOpacity, 0, 1).toFixed(2)})`
        : palette.cardBorder);
    ctx.lineWidth = Math.max(1, mu * 0.14);
    drawRoundedRect(ctx, bx, by, bw, cardH, radius);
    ctx.stroke();
    ctx.restore();
  }

  let cursorY = by + padY;
  const startX = bx + padX;

  // Mixed-case Widget Title (matches MotionWidgets.tsx!)
  if (layer.widgetTitle) {
    ctx.font = `700 ${Math.round(titleFontPx)}px ${bodyFont}`;
    ctx.fillStyle = palette.fgSecondary;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(layer.widgetTitle, startX, cursorY, innerW);
    cursorY += titleBlockH;
  }

  // Pass 2: Paint exact widget contents inside the intrinsic card shell
  runBody(true, startX, cursorY);
}

export function measureSvgPathLength(pathData: string): number {
  return vectorPathLength(pathData);
}

/** Canvas-side post effects (vignette + grain). Cached grain tile, deterministic per frame time. */
let grainTileCanvas: HTMLCanvasElement | null = null;
function effectiveDocPostFx(doc: MotionDoc): Partial<PostFxSettings> | undefined {
  return doc.background.postFx;
}
let bloomScratchCanvas: HTMLCanvasElement | null = null;
let bloomFallbackCanvas: HTMLCanvasElement | null = null;
let overlayFxTileCanvas: HTMLCanvasElement | null = null;

function applyPostFxToCtx(ctx: CanvasRenderingContext2D, width: number, height: number, timeSec: number, fx: PostFxSettings, stageMood?: string): void {
  // Optical grade first (exact shared pixel math), so glow/halation sit on the graded image.
  // Skipped bit-identically when the grade is the identity (POST_FX_OFF and legacy docs).
  const grade = resolveFilmGrade(fx);
  if (!isGradeIdentity(grade) && width > 0 && height > 0) {
    try {
      const frame = ctx.getImageData(0, 0, width, height);
      frame.data.set(gradeRgbaPixels(frame.data, grade));
      ctx.putImageData(frame, 0, 0);
    } catch {
      // Headless contexts without pixel readback: leave the frame ungraded rather than failing export.
    }
  }
  // Radial chromatic aberration: exact R/B channel shift on frame pixels.
  if (fx.chromaticAberration != null && fx.chromaticAberration > 0 && chromaticAberrationMaxPx(fx.chromaticAberration, width) > 0 && width > 0 && height > 0) {
    try {
      const frame = ctx.getImageData(0, 0, width, height);
      frame.data.set(chromaticAberrationPixels(frame.data, width, height, fx.chromaticAberration));
      ctx.putImageData(frame, 0, 0);
    } catch {
      // Headless contexts without pixel readback: leave the frame unshifted rather than failing export.
    }
  }
  // Glow first, so the vignette and grain sit on top of it. Export reads the same plan as Stage.
  // Glow is never skipped: with ctx.filter it is a blurred, brightened copy; without it (Safari before 18) the
  // frame is shrunk and drawn back up, which blurs it by a similar radius. Stage shows the same glow via CSS.
  const bloom = bloomPlan(fx.bloom);
  // Checked on a plain object, so the capability test does not narrow ctx to never in the fallback branch.
  const supportsCanvasFilter: boolean = 'filter' in (ctx as object);
  if (bloom) {
    if (supportsCanvasFilter) {
      if (!bloomScratchCanvas || bloomScratchCanvas.width !== width || bloomScratchCanvas.height !== height) {
        bloomScratchCanvas = document.createElement('canvas');
        bloomScratchCanvas.width = width;
        bloomScratchCanvas.height = height;
      }
      const sctx = bloomScratchCanvas.getContext('2d');
      if (sctx) {
        sctx.clearRect(0, 0, width, height);
        sctx.drawImage(ctx.canvas, 0, 0, width, height);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = bloom.alpha;
        ctx.filter = bloomCanvasFilter(bloom);
        ctx.drawImage(bloomScratchCanvas, 0, 0, width, height);
        ctx.restore();
      }
    } else {
      const factor = bloomDownscaleFactor(bloom);
      const smallW = Math.max(1, Math.round(width * factor));
      const smallH = Math.max(1, Math.round(height * factor));
      if (!bloomFallbackCanvas || bloomFallbackCanvas.width !== smallW || bloomFallbackCanvas.height !== smallH) {
        bloomFallbackCanvas = document.createElement('canvas');
        bloomFallbackCanvas.width = smallW;
        bloomFallbackCanvas.height = smallH;
      }
      const small = bloomFallbackCanvas.getContext('2d');
      if (small) {
        small.clearRect(0, 0, smallW, smallH);
        small.imageSmoothingEnabled = true;
        small.imageSmoothingQuality = 'high';
        small.drawImage(ctx.canvas, 0, 0, smallW, smallH);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = bloom.alpha;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bloomFallbackCanvas, 0, 0, width, height);
        ctx.restore();
      }
    }
  }
  // Halation: warm highlight fringe. Same screen-blend recipe as bloom, but the copy is
  // thresholded brighter and warmed (sepia) so only highlights bloom red-orange. Stage shows
  // the identical filter string via backdrop-filter. Reuses the bloom scratch canvas.
  const halation = halationPlan(fx.halation ?? 0);
  if (halation) {
    if (!bloomScratchCanvas || bloomScratchCanvas.width !== width || bloomScratchCanvas.height !== height) {
      bloomScratchCanvas = document.createElement('canvas');
      bloomScratchCanvas.width = width;
      bloomScratchCanvas.height = height;
    }
    const sctx = bloomScratchCanvas.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(ctx.canvas, 0, 0, width, height);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = halation.alpha;
      if (supportsCanvasFilter) {
        ctx.filter = halationCanvasFilter(halation);
        ctx.drawImage(bloomScratchCanvas, 0, 0, width, height);
      } else {
        // No ctx.filter (Safari before 18): downscale-upscale blur like the bloom fallback,
        // then warm the copy with a translucent red-orange screen fill.
        const factor = bloomDownscaleFactor({ blurPx: halation.blurPx, alpha: 1, brightness: 1, contrast: 1 });
        const smallW = Math.max(1, Math.round(width * factor));
        const smallH = Math.max(1, Math.round(height * factor));
        if (!bloomFallbackCanvas || bloomFallbackCanvas.width !== smallW || bloomFallbackCanvas.height !== smallH) {
          bloomFallbackCanvas = document.createElement('canvas');
          bloomFallbackCanvas.width = smallW;
          bloomFallbackCanvas.height = smallH;
        }
        const small = bloomFallbackCanvas.getContext('2d');
        if (small) {
          small.clearRect(0, 0, smallW, smallH);
          small.imageSmoothingEnabled = true;
          small.imageSmoothingQuality = 'high';
          small.drawImage(ctx.canvas, 0, 0, smallW, smallH);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(bloomFallbackCanvas, 0, 0, width, height);
          ctx.globalCompositeOperation = 'screen';
          ctx.fillStyle = 'rgba(255,110,40,0.35)';
          ctx.fillRect(0, 0, width, height);
        }
      }
      ctx.restore();
    }
  }
  if (fx.vignette > 0) {
    const g = vignetteGradient(fx.vignette);
    const colors = vignetteColors(darkStudioVignetteMood(stageMood));
    const gradient = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * g.innerRadiusFactor, width / 2, height / 2, Math.max(width, height) * g.outerRadiusFactor);
    gradient.addColorStop(0, colors.center);
    gradient.addColorStop(1, `rgba(${colors.edge[0]},${colors.edge[1]},${colors.edge[2]},${g.edgeAlpha.toFixed(4)})`);
    ctx.save();
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
  if (fx.grain > 0) {
    if (!grainTileCanvas) {
      const tile = document.createElement('canvas');
      tile.width = GRAIN_TILE_SIZE; tile.height = GRAIN_TILE_SIZE;
      const tctx = tile.getContext('2d');
      if (tctx) {
        const image = tctx.createImageData(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
        image.data.set(grainTileRgba());
        tctx.putImageData(image, 0, 0);
      }
      grainTileCanvas = tile;
    }
    const pattern = ctx.createPattern(grainTileCanvas, 'repeat');
    if (pattern) {
      const off = grainOffsetPx(timeSec);
      if (typeof pattern.setTransform === 'function') pattern.setTransform(new DOMMatrix().translate(off.x, off.y));
      ctx.save();
      ctx.globalAlpha = grainAlpha(fx.grain);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
  // Deterministic overlay VFX (Phase 7): same overlayFxPixel math as the Stage canvas,
  // painted small and scaled up with the per-kind composite recipe.
  if (fx.overlayFx != null && fx.overlayFx !== 'none' && width > 0 && height > 0) {
    const recipe = overlayFxComposite(fx.overlayFx);
    const tileW = 192;
    const tileH = Math.max(1, Math.round((tileW * height) / Math.max(1, width)));
    if (!overlayFxTileCanvas || overlayFxTileCanvas.width !== tileW || overlayFxTileCanvas.height !== tileH) {
      overlayFxTileCanvas = document.createElement('canvas');
      overlayFxTileCanvas.width = tileW;
      overlayFxTileCanvas.height = tileH;
    }
    const tctx = overlayFxTileCanvas.getContext('2d');
    if (tctx) {
      try {
        const image = tctx.createImageData(tileW, tileH);
        image.data.set(paintOverlayFxRgba(tileW, tileH, fx.overlayFx, timeSec));
        tctx.putImageData(image, 0, 0);
        ctx.save();
        ctx.globalCompositeOperation = recipe.mode;
        ctx.globalAlpha = recipe.alpha;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(overlayFxTileCanvas, 0, 0, width, height);
        ctx.restore();
      } catch {
        // Headless contexts without pixel writeback: skip the overlay rather than failing export.
      }
    }
  }
}

/** Helper applying shared TransitionFrameParams cleanly to Canvas2D export context. */
function applyTransitionContainerToCtx(
  ctx: CanvasRenderingContext2D,
  p: TransitionFrameParams,
  width: number,
  height: number,
  mu: number
): void {
  const scaleX = p.scale * Math.cos((p.rotYDeg * Math.PI) / 180);
  const scaleY = p.scale * Math.cos((p.rotXDeg * Math.PI) / 180);
  ctx.translate(width * 0.5 + (p.txPct / 100) * width, height * 0.5 + (p.tyPct / 100) * height);
  ctx.scale(Math.max(0.01, scaleX), Math.max(0.01, scaleY));
  ctx.translate(-width * 0.5, -height * 0.5);
  ctx.globalAlpha *= clamp(p.opacity, 0, 1);
  if (p.blurPx > 0.35 && typeof ctx.filter === 'string') {
    ctx.filter = `blur(${(p.blurPx * (mu / 3.8)).toFixed(1)}px)`;
  }
  if (p.clipInset) {
    const lx = (p.clipInset.left / 100) * width;
    const ty = (p.clipInset.top / 100) * height;
    const cw = Math.max(1, ((100 - p.clipInset.left - p.clipInset.right) / 100) * width);
    const ch = Math.max(1, ((100 - p.clipInset.top - p.clipInset.bottom) / 100) * height);
    ctx.beginPath();
    ctx.rect(lx, ty, cw, ch);
    ctx.clip();
  }
}

/** Bake an evaluated beat layer + motionTarget drift at beat-local time for cross-beat morph interpolation. */
function bakeExportLayerForMorph(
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

export function renderMotionDocSubframeToCtx(params: {
  ctx: CanvasRenderingContext2D;
  doc: MotionDoc;
  timeSec: number;
  width: number;
  height: number;
  threeRig?: OffscreenThreeExportRig | null;
  loadedImages?: Map<string, HTMLImageElement>;
  loadedVideos?: Map<string, HTMLVideoElement>;
  /**
   * Phase 7 (C4a) transparent-alpha WebM: skip the opaque stage background so
   * the frame stays transparent wherever no layer paints. Opaque exports
   * leave this `false` (1:1 WYSIWYG with Stage).
   */
  skipBackground?: boolean;
  /** v0.16.03 Gate 13: optional 2.5D telemetry sink (null in previews/tests). */
  compositor25dTelemetry?: Compositor25dTelemetryAccumulator | null;
}): void {
  const { ctx, doc, width, height, threeRig = null, loadedImages = new Map(), loadedVideos = new Map(), skipBackground = false, compositor25dTelemetry = null } = params;
  const evalTimeSec = posterizeTime(params.timeSec, doc.format.posterizeFps);
  threeRig?.resetInfoStats(); // v0.12.12 Part 2.8: per-frame telemetry accumulator.

  const beatMidTimes: number[] = [];
  const pitches: number[] = [];
  const yaws: number[] = [];
  const rolls: number[] = [];
  const zooms: number[] = [];

  let accT = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    const b = doc.beats[i];
    beatMidTimes.push(accT + b.durationSec * 0.5);
    pitches.push(b.camera.pitchX);
    yaws.push(b.camera.yawY);
    rolls.push(b.camera.rollZ);
    zooms.push(b.camera.zoom);
    accT += b.durationSec;
  }

  const dualComp = resolveDualBeatComposition(doc, evalTimeSec);
  const currentBeat = dualComp.activeBeat;
  const beatIndex = dualComp.activeBeatIndex;
  const localSec = dualComp.localSec;
  const localProgress = dualComp.localProgress;

  const effectiveBeatDoc = resolveBeatEffectiveDoc(doc, currentBeat);
  const palette = resolveAccessibleStagePalette(doc, currentBeat);
  const mu = Math.min(width, height) / 100;

  const camPitch = monotoneSpline(beatMidTimes, pitches, evalTimeSec);
  const camYaw = monotoneSpline(beatMidTimes, yaws, evalTimeSec);
  const camRoll = monotoneSpline(beatMidTimes, rolls, evalTimeSec);
  const camZoom = monotoneSpline(beatMidTimes, zooms, evalTimeSec);
  const camMoveFrame = combineCameraFrames(
    combineCameraFrames(
      evaluateCameraMove(currentBeat, localSec),
      evaluateCursorFollowZoom(currentBeat, localSec)
    ),
    // Milestone B item 5: OneTake spline overlay (identity without a path).
    evaluateContinuousCameraFrame(doc, currentBeat, localSec, evalTimeSec)
  );
  const focusLive = evaluateDynamicFocus(currentBeat, localSec, {
    fovDeg: 38 / Math.max(0.65, camZoom),
    aspect: aspectRatioValue(doc.format.aspectRatio),
    localProgress,
  });
  // v0.14.9 (Fix 6): same thin-lens CoC as the Stage so the Storyboard PNG
  // export matches the live preview bokeh.
  const camFocus = cameraFocusBlur(
    { ...currentBeat, camera: { ...currentBeat.camera, focusDistance: focusLive.focusDistance, aperture: focusLive.aperture, dof: focusLive.dof } },
    currentBeat.camera.nearPlane !== undefined && currentBeat.camera.farPlane !== undefined
      ? {
          nearPlane: currentBeat.camera.nearPlane,
          farPlane: currentBeat.camera.farPlane,
          viewportHeightPx: Math.max(1, height),
        }
      : undefined
  );

  // 1. Background Pass (1:1 WYSIWYG shared with StageBackgroundRenderer).
  // Transparent-alpha exports skip the opaque stage fill entirely so the
  // frame keeps its alpha channel (VP9 alpha WebM overlays for NLEs).
  if (skipBackground) {
    ctx.clearRect(0, 0, width, height);
  } else {
    ctx.save();
    if (camFocus.backgroundBlurPx > 0.4) {
      try { ctx.filter = `blur(${camFocus.backgroundBlurPx}px)`; } catch { /* filter unsupported */ }
      ctx.translate(width / 2, height / 2);
      ctx.scale(1.03, 1.03);
      ctx.translate(-width / 2, -height / 2);
    }
    paintFullStageBackgroundToCanvas(
      ctx,
      effectiveBeatDoc,
      palette,
      evalTimeSec,
      beatIndex,
      width,
      height,
      loadedImages
    );
    ctx.restore();
  }

  // 2. Volumetric Three.js 3D Pass (rendered to offscreen canvas, composited after belowGlobalLayers)
  // Shared with StageViewport.cameraPlaneActive — one definition keeps DOM and bitmap gates in lockstep.
  const hasVolumetric3D = hasVolumetric3dBeat(doc, effectiveBeatDoc, currentBeat);
  // v0.12.12 Part 1.2: WebGL pass also serves document-level splat clouds on pure-2D beats.
  const wantsThreeCanvas = wantsThreePassCanvas(doc, effectiveBeatDoc, currentBeat);

  const splitZ = foregroundSplitZ(effectiveBeatDoc, currentBeat);
  const above3d = hasAbove3dLayers(effectiveBeatDoc, currentBeat);
  const threeParams = {
          doc: effectiveBeatDoc,
          beat: currentBeat,
          palette,
          timeSec: evalTimeSec,
          localSec,
          localProgress,
          camPitchDeg: camPitch,
          camYawDeg: camYaw,
          camRollDeg: camRoll,
          camZoom: camZoom * (38 / focalVerticalFovDeg(currentBeat.camera.focalLengthMm)) * camMoveFrame.scaleMul,
        };
  const renderedThreeCanvas = wantsThreeCanvas && threeRig ? threeRig.renderPass({ ...threeParams, plane: above3d ? 'behind2d' : 'all' }) : null;

  // v0.17 PR3: pin/world-plane state for the flat pass — identical resolver
  // and projection to the Stage (frame-% poses, leader lines after paint).
  const pinPoseByLayerId = new Map<string, PinFramePose>(
    (renderedThreeCanvas && threeRig ? threeRig.lastPinFrame : []).map((p) => [p.layerId, p] as const),
  );
  const worldPlaneHostedLayerIds = new Set<string>();
  if (wantsThreeCanvas && threeRig) {
    for (const l of currentBeat.layers) if (isWorldPlaneLayer(l)) worldPlaneHostedLayerIds.add(l.id);
  }

  // 3. Foreground 2D Layer Pass Renderer (reused across globals, outgoing/incoming transition beats, and morphId)
  // Phase 6 (C2a): adjustment-grade + track-matte composites. Both isolate to
  // pooled full-frame offscreen canvases at the adjustment z point / matte pair
  // (bounded: full-frame snapshot), then paint back onto the frame. Deterministic.
  const resetScratchTarget = (target: CanvasRenderingContext2D): void => {
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalCompositeOperation = 'source-over';
    target.globalAlpha = 1;
    target.shadowBlur = 0;
    target.shadowOffsetX = 0;
    target.shadowOffsetY = 0;
    if (typeof target.filter === 'string') target.filter = 'none';
    target.clearRect(0, 0, width, height);
  };
  const paintAdjustmentGrade = (adjLayer: StageLayer, opacity: number): void => {
    if (isIdentityAdjustment(adjLayer.adjustment)) return;
    const snap = getPooledCanvas('c2a-grade', width, height);
    if (!snap) return;
    const snapCtx = snap.getContext('2d');
    if (!snapCtx) return;
    resetScratchTarget(snapCtx);
    snapCtx.drawImage(ctx.canvas, 0, 0, width, height);
    const effectScale = mu / 3.8;
    const filt = adjustmentCanvasFilter(adjLayer.adjustment, effectScale);
    ctx.save();
    ctx.globalAlpha *= clamp(opacity, 0, 1);
    if (filt && typeof ctx.filter === 'string') ctx.filter = filt;
    ctx.drawImage(snap, 0, 0, width, height);
    ctx.restore();
    const glow = clampAdjustmentParams(adjLayer.adjustment).glow;
    if (glow > 0.005 && typeof ctx.filter === 'string') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp(opacity, 0, 1) * glow;
      try {
        ctx.filter = `blur(${Math.max(1, 8 * effectScale).toFixed(1)}px) brightness(1.5)`;
      } catch { /* filter unsupported */ }
      ctx.drawImage(snap, 0, 0, width, height);
      ctx.restore();
    }
  };
  const paintTrackMattedLayer = (args: {
    passBeat: BeatNode;
    passDoc: MotionDoc;
    passPalette: AccessibleStagePalette;
    passLocalSec: number;
    passLocalProgress: number;
    contentRaw: StageLayer;
    sourceRaw: StageLayer;
    blendMode: StageLayer['blendMode'];
    opacity: number;
    siblings?: StageLayer[];
    target: CanvasRenderingContext2D;
    skipIds?: ReadonlySet<string>;
  }): boolean => {
    const mode = args.contentRaw.trackMatte?.mode ?? 'alpha';
    const key = `${args.contentRaw.id}:${args.sourceRaw.id}`;
    const contentCanvas = getPooledCanvas(`c2a-matte-content:${key}`, width, height);
    const matteCanvas = getPooledCanvas(`c2a-matte-source:${key}`, width, height);
    const maskCanvas = getPooledCanvas(`c2a-matte-mask:${key}`, width, height);
    if (!contentCanvas || !matteCanvas || !maskCanvas) return false;
    const contentCtx = contentCanvas.getContext('2d');
    const matteCtx = matteCanvas.getContext('2d');
    const maskCtx = maskCanvas.getContext('2d');
    if (!contentCtx || !matteCtx || !maskCtx) return false;
    resetScratchTarget(contentCtx);
    resetScratchTarget(matteCtx);
    const skipIds = new Set([...(args.skipIds ?? []), args.contentRaw.id, args.sourceRaw.id]);
    const groupId = (layer: StageLayer) => containerParent(layer, args.siblings ?? [])?.id;
    drawStageLayersPass(args.passBeat, args.passDoc, args.passPalette, args.passLocalSec, args.passLocalProgress, [args.contentRaw], false, contentCtx, false, false, groupId(args.contentRaw), args.siblings, skipIds);
    drawStageLayersPass(args.passBeat, args.passDoc, args.passPalette, args.passLocalSec, args.passLocalProgress, [args.sourceRaw], false, matteCtx, false, false, groupId(args.sourceRaw), args.siblings, skipIds);
    try {
      const srcPixels = matteCtx.getImageData(0, 0, width, height);
      const maskPixels = buildTrackMatteMask(srcPixels.data, mode);
      const out = maskCtx.createImageData(width, height);
      out.data.set(maskPixels);
      resetScratchTarget(maskCtx);
      maskCtx.putImageData(out, 0, 0);
    } catch {
      // Tainted canvas (cross-origin media) or readback failure: matte ignored.
      return false;
    }
    contentCtx.save();
    contentCtx.globalCompositeOperation = 'destination-in';
    contentCtx.drawImage(maskCanvas, 0, 0, width, height);
    contentCtx.restore();
    args.target.save();
    args.target.globalAlpha *= clamp(args.opacity, 0, 1);
    args.target.globalCompositeOperation = canvasCompositeForBlend(args.blendMode);
    args.target.drawImage(contentCanvas, 0, 0, width, height);
    args.target.restore();
    return true;
  };
  const particleBursts: Array<{ layer: StageLayer; cx: number; cy: number; localSec: number; palette: AccessibleStagePalette }> = [];
  const globalOverlays = globalLayersForBeat(doc, beatIndex);
  const globalSiblings = [...globalOverlays.below, ...globalOverlays.above];

  /* v0.16.2: re-entrancy guard for the lighting2d group split below. */
  let lightingSplitActive = false;
  const drawStageLayersPass = (
    passBeat: BeatNode,
    passDoc: MotionDoc,
    passPalette: AccessibleStagePalette,
    passLocalSec: number,
    passLocalProgress: number,
    passLayers: StageLayer[],
    alreadyEvaluated = false,
    target: CanvasRenderingContext2D | null = null,
    skipProjection = false,
    skipMotionBlur = false,
    groupInnerParentId?: string,
    scopeLayers?: StageLayer[],
    matteSkipIds?: ReadonlySet<string>,
    camera25dCtx?: Camera25dContext | null
  ): void => {
    // Phase 6 (C2a): per-layer paint targets `dst` so matte content/source can
    // be isolated to pooled offscreen canvases; the main pass uses the frame ctx.
    const dst: CanvasRenderingContext2D = target ?? ctx;
    const siblings = scopeLayers ?? passBeat.layers;
    /* v0.16.2 (Living 2.5D Phase 3): group cel-lighting split. At the top
       level only (once per frame pass), matched layers render ascending-z
       into a pooled group offscreen, each enabled pass is applied to that
       group in authored order, and the group composites at compositeZ —
       untargeted layers below stay behind, above compositeZ paint on top
       untouched. Absent/empty lighting2d = legacy single pass, byte-identical. */
    if (!target && !alreadyEvaluated && !lightingSplitActive && groupInnerParentId === undefined) {
      const lightingPasses = (passBeat.lighting2d ?? []).filter((p) => p.enabled);
      if (lightingPasses.length > 0) {
        compositor25dTelemetry?.noteLightingPasses(lightingPasses.length);
        const layerMatchesAnyPass = (layer: StageLayer): boolean => {
          for (const pass of lightingPasses) {
            if (pass.targetLayerIds?.includes(layer.id)) return true;
            const groups = new Set(pass.targetGroupIds ?? []);
            if (groups.size === 0) continue;
            if (groups.has(layer.id)) return true;
            let cursor = containerParent(layer, siblings);
            const seen = new Set<string>();
            while (cursor && !seen.has(cursor.id)) {
              if (groups.has(cursor.id)) return true;
              seen.add(cursor.id);
              cursor = containerParent(cursor, siblings);
            }
          }
          return false;
        };
        const groupLayers = passLayers.filter((l) => layerMatchesAnyPass(l));
        if (groupLayers.length > 0) {
          let compositeZ = Math.max(...groupLayers.map((l) => l.z ?? 0));
          for (const pass of lightingPasses) {
            if (pass.compositeZ !== undefined) compositeZ = Math.max(compositeZ, pass.compositeZ);
          }
          const belowLayers = passLayers.filter((l) => !layerMatchesAnyPass(l) && (l.z ?? 0) <= compositeZ);
          const aboveLayers = passLayers.filter((l) => !layerMatchesAnyPass(l) && (l.z ?? 0) > compositeZ);
          lightingSplitActive = true;
          try {
            drawStageLayersPass(passBeat, passDoc, passPalette, passLocalSec, passLocalProgress, belowLayers, alreadyEvaluated, null, skipProjection, skipMotionBlur, groupInnerParentId, scopeLayers, matteSkipIds, camera25dCtx);
            const groupCanvas = getPooledCanvas('lighting2d-group', width, height);
            const groupCtx = groupCanvas?.getContext('2d');
            if (groupCanvas && groupCtx) {
              resetScratchTarget(groupCtx);
              drawStageLayersPass(passBeat, passDoc, passPalette, passLocalSec, passLocalProgress, groupLayers, alreadyEvaluated, groupCtx, skipProjection, true, groupInnerParentId, scopeLayers, matteSkipIds, camera25dCtx);
              for (const pass of lightingPasses) {
                const passT0 = compositor25dTelemetry ? nowMs() : 0;
                applyLighting2dToContext(groupCtx, pass, width, height, passLocalSec, { cameraState: camera25dCtx?.state, cacheKey: `${passBeat.id}:${pass.id}` });
                if (compositor25dTelemetry) compositor25dTelemetry.addLightingPass(nowMs() - passT0);
              }
              dst.drawImage(groupCanvas, 0, 0);
            } else {
              /* Pool exhaustion fallback: light the main composite in place
                 (below-band layers included) rather than dropping the pass. */
              drawStageLayersPass(passBeat, passDoc, passPalette, passLocalSec, passLocalProgress, groupLayers, alreadyEvaluated, null, skipProjection, skipMotionBlur, groupInnerParentId, scopeLayers, matteSkipIds, camera25dCtx);
              for (const pass of lightingPasses) {
                const passT0 = compositor25dTelemetry ? nowMs() : 0;
                applyLighting2dToContext(dst, pass, width, height, passLocalSec, { cameraState: camera25dCtx?.state, cacheKey: `${passBeat.id}:${pass.id}` });
                if (compositor25dTelemetry) compositor25dTelemetry.addLightingPass(nowMs() - passT0);
              }
            }
            drawStageLayersPass(passBeat, passDoc, passPalette, passLocalSec, passLocalProgress, aboveLayers, alreadyEvaluated, null, skipProjection, skipMotionBlur, groupInnerParentId, scopeLayers, matteSkipIds, camera25dCtx);
          } finally {
            lightingSplitActive = false;
          }
          return;
        }
      }
    }
    // Matte sources that opted into `hideMatteSource` sketch out of the normal
    // pass but still render into their matte pair's offscreen isolation below.
    const hiddenMatteSourceIds = new Set<string>();
    for (const candidate of siblings) {
      const src = candidate.trackMatte ? resolveTrackMatteSource(siblings, candidate) : undefined;
      // v0.12.12 Part 2.7: hideMatteSource honored from consumer OR source side.
      if (src && (src.hideMatteSource || candidate.hideMatteSource) && src.kind !== 'model3d') hiddenMatteSourceIds.add(src.id);
    }
    for (const rawLayer of passLayers) {
      if (hiddenMatteSourceIds.has(rawLayer.id) && !(matteSkipIds?.has(rawLayer.id) && (passLayers.length === 1 || rawLayer.id === groupInnerParentId))) continue;
      // Isolated matte/adjustment re-renders paint raw pixels: adjustment
      // layers grade only the main below-composite, matte links resolve only
      // in the main pass (avoids recursion).
      if (target && rawLayer.kind === 'adjustment') continue;
      const groupParent = containerParent(rawLayer, siblings);
      if (groupParent && groupParent.id !== groupInnerParentId && rawLayer.id !== groupInnerParentId) continue;
      const grouped = Boolean(groupParent && groupParent.id === groupInnerParentId && rawLayer.id !== groupInnerParentId);
      const renderRaw = grouped ? containerChildRenderLayer(rawLayer, groupParent!, siblings, width, height, { archetype: passDoc.typography.archetype, customFontName: passDoc.brandKit.customFontName }) : rawLayer.id === groupInnerParentId ? { ...rawLayer, parentLayerId: undefined, layoutParentId: undefined } : rawLayer;

      const effectiveLayer: StageLayer = alreadyEvaluated
        ? renderRaw
        : evaluateMotionLayer(
            resolveEffectiveLayerMotionProps(renderRaw, passBeat, doc),
            passLocalSec,
            siblings,
            new Set(),
            aspectRatioValue(doc.format.aspectRatio),
            resolveAudioLevelForLayer(doc, evalTimeSec, rawLayer)
          );

      const ent = alreadyEvaluated
        ? { opacity: effectiveLayer.opacity, dxPx: 0, dyPx: 0, scaleMul: 1, rotAddDeg: 0, blurPx: 0, clipInsetPct: 0 }
        : computeLayerEntranceTransform(effectiveLayer, passLocalSec, true, passBeat.durationSec);
      if (ent.opacity <= 0.005) continue;

      // v0.17 PR3: worldPlane3d layers render inside the 3D pass; pinned
      // layers hide when their anchor is behind the camera / occluded.
      // Isolated matte re-renders (target set) keep their flat paint.
      const pinPose = !target && passBeat.id === currentBeat.id ? pinPoseByLayerId.get(effectiveLayer.id) : undefined;
      if (!target && passBeat.id === currentBeat.id && worldPlaneHostedLayerIds.has(effectiveLayer.id)) continue;
      if (pinPose && !pinPose.visible) continue;

      // Phase 6 (C2a): adjustment layers grade the full-frame below-composite
      // snapshot at their z point, then subsequent layers paint over the grade.
      if (!target && effectiveLayer.kind === 'adjustment') {
        paintAdjustmentGrade(effectiveLayer, ent.opacity);
        continue;
      }

      // Phase 6 (C2a): track matte — isolate content + source to pooled
      // offscreen canvases, mask, composite. Invalid sources render normally.
      if (effectiveLayer.trackMatte && !matteSkipIds?.has(rawLayer.id)) {
        const matteSource = resolveTrackMatteSource(siblings, effectiveLayer);
        if (matteSource && matteSource.kind !== 'model3d') {
          if (paintTrackMattedLayer({
            passBeat, passDoc, passPalette, passLocalSec, passLocalProgress,
            contentRaw: rawLayer, sourceRaw: matteSource, siblings, target: dst, skipIds: matteSkipIds,
            blendMode: effectiveLayer.blendMode, opacity: ent.opacity,
          })) continue;
        }
      }

      const driftCurve =
        !alreadyEvaluated && rawLayer.easing && rawLayer.easing !== 'auto'
          ? clamp(
              evaluateLayerEasingCurve(
                rawLayer.easing,
                passLocalSec,
                Math.max(0.2, passBeat.durationSec),
                false
              ),
              0,
              1.25
            )
          : passLocalProgress;

      const mt = !alreadyEvaluated ? effectiveLayer.motionTarget : undefined;
      const driftDxPct = mt ? mt.dxPct * driftCurve : 0;
      const driftDyPct = mt ? mt.dyPct * driftCurve : 0;
      const driftScale = mt ? 1 + mt.dScale * driftCurve : 1;
      const driftRot = mt ? mt.dRotDeg * driftCurve : 0;

      let finalScale = effectiveLayer.scale * ent.scaleMul * driftScale;
      const finalRotDeg = effectiveLayer.rotationDeg + driftRot + ent.rotAddDeg;

      const box = estimateLayerBoxPct(effectiveLayer, doc.format.aspectRatio, { archetype: passDoc.typography.archetype, customFontName: passDoc.brandKit.customFontName });
      let cx = ((effectiveLayer.x + driftDxPct) / 100) * width + ent.dxPx * (mu / 3.4);
      let cy = ((effectiveLayer.y + driftDyPct) / 100) * height + ent.dyPx * (mu / 3.4);
      // v0.17 PR3: pinTo3d placement authority (anchor + screen offset).
      if (pinPose?.visible) {
        cx = (pinPose.xPct / 100) * width;
        cy = (pinPose.yPct / 100) * height;
      }
      if (effectiveLayer.particleBurst && !target) {
        particleBursts.push({ layer: effectiveLayer, cx, cy, localSec: passLocalSec, palette: passPalette });
      }
      const bw = Math.max(1, (effectiveLayer.widthPct / 100) * width);
      const bh = Math.max(1, (box.heightPct / 100) * height);
      /* v0.16.0: custom anchor offsets + shared 2.5D camera. Pan deltas are
         relative to the camera plane applied outside this pass, matching
         the Stage plane exactly; inactive settings leave cx/cy untouched. */
      const anchorOffX = ((effectiveLayer.anchorX ?? 0.5) - 0.5) * bw;
      const anchorOffY = ((effectiveLayer.anchorY ?? 0.5) - 0.5) * bh;
      const cam25d = camera25dCtx
        ? evaluateLayer25dCameraTransform(
            { kind: effectiveLayer.kind, z: effectiveLayer.z ?? 0, parallaxWeight: effectiveLayer.parallaxWeight, dofExempt: effectiveLayer.dofExempt, blurPx: (ent.blurPx + (effectiveLayer.blurPx ?? 0)) * (mu / 3.8) },
            camera25dCtx.state,
            camera25dCtx.parallax,
            camera25dCtx.dof,
          )
        : null;
      if (cam25d?.active) {
        cx += ((cam25d.effectivePanXPct - camera25dCtx!.state.panXPct) / 100) * width;
        cy += ((cam25d.effectivePanYPct - camera25dCtx!.state.panYPct) / 100) * height;
        if (camera25dCtx!.state.zoom > 0.01) finalScale *= cam25d.effectiveZoom / camera25dCtx!.state.zoom;
      }
      // v0.16.04 (W4): DOF blur is authored at the 1080 master — scale by
      // mu/10.8 to output pixels (identity at 1080p, proportional at 720p).
      const containerBlurPx = cam25d?.active ? dofBlurDisplayPx(cam25d.finalBlurPx, mu) : (effectiveLayer.blurPx + ent.blurPx) * (mu / 3.8);
      // Phase B (Bug 1): frame decoration must hug the layer's intrinsic box, not the
      // rotation-expanded AABB in `box` (which detached dots on rotated layers).
      // Intrinsic = unscaledLayerBoxPx at this frame size; vectors keep ink-box bh via box when smaller.
      const intrinsic = effectiveLayer.kind === 'vector' ? null : unscaledLayerBoxPx(effectiveLayer, width, height, { archetype: passDoc.typography.archetype, customFontName: passDoc.brandKit.customFontName });
      const decoBw = intrinsic ? Math.max(1, intrinsic.widthPx) : bw;
      const decoBh = intrinsic ? Math.max(1, intrinsic.heightPx) : bh;

      const blurPlan = !target && !skipMotionBlur && !alreadyEvaluated ? layerMotionBlurPlan({ layer: rawLayer, beat: passBeat, doc: passDoc, timeSec: passLocalSec, width, height, entranceAt: (l, t) => computeLayerEntranceTransform(l, t, true, passBeat.durationSec), audioLevel: resolveAudioLevelForLayer(doc, evalTimeSec, rawLayer) }) : undefined;
      const hasGhosts = Boolean(blurPlan?.ghosts.length && effectiveLayer.kind !== 'model3d' && effectiveLayer.kind !== 'media' && effectiveLayer.kind !== 'rig_anchor');
      const projectionPose = resolveEditorLayerProjection(effectiveLayer, renderRaw, siblings);
      const children = containerChildren(rawLayer, siblings);
      // Single-plane compositing (DOM `preserve-3d` parity): the container and
      // ALL of its descendants share one offscreen 2.5D plane that is warped
      // once by the container's pose — including keyframed rot3d and the
      // already-evaluated morph pass, whose baked descendants must ride the
      // same plane instead of painting flat on their own.
      if (children.length && effectiveLayer.kind !== 'model3d' && groupInnerParentId !== rawLayer.id) {
        const scratch = getPooledCanvas(`container-${rawLayer.id}`, width, height);
        const groupCtx = scratch?.getContext('2d');
        const rawPoint = containerStagePosition(rawLayer, siblings, width, height, { archetype: passDoc.typography.archetype, customFontName: passDoc.brandKit.customFontName }); const rawCx = rawPoint.x, rawCy = rawPoint.y;
        const plane = containerBoxPx(rawLayer, width, height, { archetype: passDoc.typography.archetype, customFontName: passDoc.brandKit.customFontName }, rawPoint.width);
        const clip = rawLayer.clipContent || Boolean(rawLayer.autoLayout && containerRadius(rawLayer, plane.height) > 0);
        const identity: StageLayer = { ...rawLayer, x: rawCx / width * 100, y: rawCy / height * 100, widthPct: rawPoint.width / width * 100, scale: 1, rotationDeg: 0, rot3dX: 0, rot3dY: 0, rot3dZ: 0, zDepth: 0, opacity: 1, entrance: 'none', inSec: 0, delaySec: 0, outSec: undefined, motionTarget: undefined, motionKeyframes: rawLayer.motionKeyframes.filter((key) => !['x', 'y', 'scale', 'rotationDeg', 'opacity', 'rot3dX', 'rot3dY', 'rot3dZ', 'zDepth'].includes(key.channel)) };
        const passChildren = children.map((child) => ({ ...child, parentLayerId: child.parentLayerId ?? rawLayer.id }));
        // Retain references in the raw clones so nested containers can discover their own descendants.
        const flat = [identity, ...passChildren.sort((a, b) => (a.z ?? 0) - (b.z ?? 0))];
        if (scratch && groupCtx) {
          resetScratchTarget(groupCtx);
          if (clip) { groupCtx.save(); drawRoundedRect(groupCtx, rawCx - plane.width / 2, rawCy - plane.height / 2, plane.width, plane.height, containerRadius(rawLayer, plane.height)); groupCtx.clip(); }
          drawStageLayersPass(passBeat, passDoc, passPalette, passLocalSec, passLocalProgress, flat, alreadyEvaluated, groupCtx, false, true, rawLayer.id, siblings, matteSkipIds, null);
          if (clip) groupCtx.restore();
          const pad = Math.max(8, mu * 2) + Math.max(Math.abs(((effectiveLayer.anchorX ?? 0.5) - 0.5) * plane.width), Math.abs(((effectiveLayer.anchorY ?? 0.5) - 0.5) * plane.height)) * Math.abs(finalScale);
          const descendants = (parent: StageLayer, visited = new Set<string>()): StageLayer[] => { if (visited.has(parent.id)) return []; visited.add(parent.id); return containerChildren(parent, siblings).flatMap((child) => [child, ...descendants(child, visited)]); };
          const extent = descendants(rawLayer).reduce((acc, child) => { const pos = containerStagePosition(child, siblings, width, height); const box = containerBoxPx(child, width, height, undefined, pos.width); return { x: Math.min(acc.x, pos.x - pos.width / 2), y: Math.min(acc.y, pos.y - box.height / 2), right: Math.max(acc.right, pos.x + pos.width / 2), bottom: Math.max(acc.bottom, pos.y + box.height / 2) }; }, { x: rawCx - plane.width / 2, y: rawCy - plane.height / 2, right: rawCx + plane.width / 2, bottom: rawCy + plane.height / 2 });
          const rect = { x: Math.max(0, Math.floor(extent.x - pad)), y: Math.max(0, Math.floor(extent.y - pad)), width: Math.max(1, Math.min(width, Math.ceil(extent.right + pad)) - Math.max(0, Math.floor(extent.x - pad))), height: Math.max(1, Math.min(height, Math.ceil(extent.bottom + pad)) - Math.max(0, Math.floor(extent.y - pad))) };
          dst.save(); dst.globalAlpha *= clamp(ent.opacity, 0, 1); dst.globalCompositeOperation = canvasCompositeForBlend(effectiveLayer.blendMode);
          if (containerBlurPx > 0.35 && typeof dst.filter === 'string') dst.filter = `blur(${containerBlurPx.toFixed(1)}px)`;
          dst.translate(cx, cy); dst.rotate(finalRotDeg * Math.PI / 180); dst.scale(finalScale, finalScale); dst.translate(-(rawCx + ((effectiveLayer.anchorX ?? 0.5) - 0.5) * plane.width), -(rawCy + ((effectiveLayer.anchorY ?? 0.5) - 0.5) * plane.height));
          if (layerProjectionActive(projectionPose)) warpProjectedCanvas(dst, scratch, rect, { x: rawCx, y: rawCy }, projectionPose); else dst.drawImage(scratch, 0, 0);
          dst.restore(); continue;
        }
        // No scratch context (headless/recording): still paint the complete group in order.
        dst.save(); dst.globalAlpha *= clamp(ent.opacity, 0, 1); dst.globalCompositeOperation = canvasCompositeForBlend(effectiveLayer.blendMode);
        if (containerBlurPx > 0.35 && typeof dst.filter === 'string') dst.filter = `blur(${containerBlurPx.toFixed(1)}px)`;
        dst.translate(cx, cy); if (Math.abs(finalRotDeg) > 0.05) dst.rotate(finalRotDeg * Math.PI / 180); dst.scale(finalScale, finalScale); dst.translate(-(rawCx + ((effectiveLayer.anchorX ?? 0.5) - 0.5) * plane.width), -(rawCy + ((effectiveLayer.anchorY ?? 0.5) - 0.5) * plane.height));
        if (clip) { dst.save(); drawRoundedRect(dst, rawCx - plane.width / 2, rawCy - plane.height / 2, plane.width, plane.height, containerRadius(rawLayer, plane.height)); dst.clip(); }
        drawStageLayersPass(passBeat, passDoc, passPalette, passLocalSec, passLocalProgress, flat, alreadyEvaluated, target, false, true, rawLayer.id, siblings, matteSkipIds, null);
        if (clip) dst.restore(); dst.restore(); continue;
      }
      const projection = !skipProjection && effectiveLayer.kind !== 'model3d' && layerProjectionActive(projectionPose);
      if (!target && !effectiveLayer.trackMatte && (projection || hasGhosts)) {
        const projected = getPooledCanvas(`layer-projection-${rawLayer.id}`, width, height);
        const projectedCtx = projected?.getContext('2d');
        if (projected && projectedCtx) {
          resetScratchTarget(projectedCtx);
          drawStageLayersPass(passBeat, passDoc, passPalette, passLocalSec, passLocalProgress, [rawLayer], alreadyEvaluated, projectedCtx, true, true, groupInnerParentId, siblings, matteSkipIds, camera25dCtx);
          let source = projected;
          if (hasGhosts && blurPlan) {
            const composite = getPooledCanvas(`layer-motion-blur-${rawLayer.id}`, width, height); const compositeCtx = composite?.getContext('2d');
            if (composite && compositeCtx) {
              resetScratchTarget(compositeCtx); compositeCtx.drawImage(projected, 0, 0);
              for (const ghost of blurPlan.ghosts) { compositeCtx.save(); compositeCtx.globalAlpha = Math.min(0.22, ghost.weight * 0.18); compositeCtx.translate(cx + ghost.dxPx, cy + ghost.dyPx); compositeCtx.rotate(ghost.rotDeg * Math.PI / 180); compositeCtx.scale(ghost.scale, ghost.scale); compositeCtx.translate(-cx, -cy); compositeCtx.drawImage(projected, 0, 0); compositeCtx.restore(); }
              source = composite;
            }
          }
          // The recursive paint suppresses ghosts to avoid recursion. Its velocity
          // blur must still apply to the completed layer (including ghosts), before
          // perspective warping; Stage applies the filter to that same wrapper.
          const motionBlurPx = blurPlan?.amountPx ?? 0;
          if (motionBlurPx > 0.35) {
            const filtered = source === projected ? getPooledCanvas('layer-motion-blur', width, height) : projected;
            const filteredCtx = filtered?.getContext('2d');
            if (filtered && filteredCtx && typeof filteredCtx.filter === 'string') {
              resetScratchTarget(filteredCtx);
              filteredCtx.save();
              filteredCtx.filter = `blur(${motionBlurPx.toFixed(1)}px)`;
              filteredCtx.drawImage(source, 0, 0);
              filteredCtx.restore();
              source = filtered;
            }
          }
          const pad = Math.max(16, mu * 2, (effectiveLayer.blurPx + (resolveLayerShadow(effectiveLayer.shadow, passPalette.fgAccent)?.blur ?? 0)) * (mu / 3.8), motionBlurPx * 3) + Math.max(Math.abs(anchorOffX), Math.abs(anchorOffY)) * Math.abs(finalScale);
          // The source is painted after scale/rotation. Box estimates already include the authored
          // scale and may include a rotated AABB; recover a conservative unscaled box before
          // applying the actual final pose, so enlarged/rotated projected art cannot be cropped.
          const boxScale = Math.max(0.001, effectiveLayer.scale);
          const vectorBox = effectiveLayer.kind === 'vector' || effectiveLayer.kind === 'rig_part'
            ? parseVectorViewBox(resolveVectorSymbol(doc, effectiveLayer).vectorViewBox)
            : null;
          const baseW = Math.max(bw, intrinsic?.widthPx ?? 0, (box.widthPct / 100) * width / boxScale);
          const baseH = Math.max(
            bh / boxScale,
            intrinsic?.heightPx ?? 0,
            vectorBox ? bw * (vectorBox.height / vectorBox.width) * effectiveLayer.heightScale : 0,
          );
          const radians = finalRotDeg * Math.PI / 180;
          const cos = Math.abs(Math.cos(radians)), sin = Math.abs(Math.sin(radians));
          const scaledW = (baseW * cos + baseH * sin) * Math.abs(finalScale);
          const scaledH = (baseW * sin + baseH * cos) * Math.abs(finalScale);
          const ghostX = blurPlan?.ghosts.reduce((max, ghost) => Math.max(max, Math.abs(ghost.dxPx)), 0) ?? 0;
          const ghostY = blurPlan?.ghosts.reduce((max, ghost) => Math.max(max, Math.abs(ghost.dyPx)), 0) ?? 0;
          const x = Math.max(0, Math.floor(cx - scaledW / 2 - pad - ghostX)), y = Math.max(0, Math.floor(cy - scaledH / 2 - pad - ghostY));
          const right = Math.min(width, Math.ceil(cx + scaledW / 2 + pad + ghostX)), bottom = Math.min(height, Math.ceil(cy + scaledH / 2 + pad + ghostY));
          if (right > x && bottom > y) {
            dst.save(); dst.globalCompositeOperation = canvasCompositeForBlend(effectiveLayer.blendMode);
            if (projection) warpProjectedCanvas(dst, source, { x, y, width: right - x, height: bottom - y }, { x: cx, y: cy }, projectionPose);
            else dst.drawImage(source, 0, 0);
            dst.restore();
          }
          continue;
        }
      }

      dst.save();
      dst.globalAlpha *= clamp(ent.opacity, 0, 1);
      const effectScale = mu / 3.8;
      // Backdrop blur MUST run before setting dst.shadow* so drop shadows do not contaminate the frosted glass pass.
      const backdropRotRad = (finalRotDeg * Math.PI) / 180;
      const backdropCx = cx + (Math.cos(backdropRotRad) * -anchorOffX - Math.sin(backdropRotRad) * -anchorOffY) * finalScale;
      const backdropCy = cy + (Math.sin(backdropRotRad) * -anchorOffX + Math.cos(backdropRotRad) * -anchorOffY) * finalScale;
      const glassBlur = effectiveLayer.glassmorphic?.enabled ? effectiveLayer.glassmorphic.blurPx : 0;
      const effectiveBackdropBlur = Math.max(effectiveLayer.backdropBlurPx, glassBlur);
      if (effectiveBackdropBlur > 0.2) {
        paintBackdropBlurRegion(dst, backdropCx, backdropCy, bw * finalScale, bh * finalScale, effectiveBackdropBlur * effectScale);
      }
      // Phase 2a: velocity motion blur — same sampler math + value as Stage.
      const motionBlurPx = skipMotionBlur ? 0 : (blurPlan?.amountPx ?? 0);
      const totalBlurPx = cam25d?.active ? dofBlurDisplayPx(cam25d.finalBlurPx, mu) + motionBlurPx : (ent.blurPx + effectiveLayer.blurPx) * effectScale + motionBlurPx;
      if (totalBlurPx > 0.35 && typeof dst.filter === 'string') {
        dst.filter = `blur(${totalBlurPx.toFixed(1)}px)`;
      }
      dst.globalCompositeOperation = canvasCompositeForBlend(effectiveLayer.blendMode);
      const layerShadow = resolveLayerShadow(effectiveLayer.shadow, passPalette.fgAccent);
      if (layerShadow) {
        dst.shadowColor = hexToRgba(layerShadow.color, layerShadow.opacity);
        dst.shadowBlur = layerShadow.blur * effectScale;
        dst.shadowOffsetX = layerShadow.x * effectScale;
        dst.shadowOffsetY = layerShadow.y * effectScale;
      }
      dst.translate(cx, cy);
      // Phase 2b 2.5D tilt approximating CSS rotateX/Y/Z (orthographic foreshortening + shear)
      if (!skipProjection && typeof dst.transform === 'function' && layerProjectionActive(projectionPose)) {
        const rx = ((projectionPose.rot3dX ?? 0) * Math.PI) / 180;
        const ry = ((projectionPose.rot3dY ?? 0) * Math.PI) / 180;
        const rz = ((projectionPose.rot3dZ ?? 0) * Math.PI) / 180;
        const persp = Math.max(120, projectionPose.perspectivePx ?? 960);
        const zd = projectionPose.zDepth ?? 0;
        dst.transform(
          Math.cos(ry) + zd * Math.sin(ry) * Math.sin(rz) / persp,
          Math.sin(rz) * Math.cos(ry) + zd * Math.sin(ry) * Math.sin(rx) * Math.cos(rz) / persp,
          -Math.sin(ry) + zd * Math.cos(ry) * Math.sin(rz) / persp,
          Math.cos(rx) * Math.cos(rz) + zd * (-Math.sin(rx) * Math.sin(ry) * Math.cos(rz) + Math.cos(rx) * Math.sin(rz)) / persp,
          0, 0
        );
      }
      if (effectiveLayer.clipContent) {
        const clipH = intrinsic ? Math.max(1, intrinsic.heightPx) : bh;
        const radius = Math.min(bw / 2, clipH / 2, layerCornerRadius(effectiveLayer));
        dst.beginPath(); drawRoundedRect(dst, -bw / 2, -clipH / 2, bw, clipH, radius); dst.clip();
        if (effectiveLayer.vectorClipPathData) {
          const vb = parseVectorViewBox(effectiveLayer.vectorViewBox);
          const sx = bw / vb.width, sy = clipH / vb.height;
          const pathData = transformVectorPath(effectiveLayer.vectorClipPathData, [sx, 0, 0, sy, -bw / 2 - vb.minX * sx, -clipH / 2 - vb.minY * sy]);
          const mode = layerMaskMode(effectiveLayer);
          const outer = `M ${-bw / 2} ${-clipH / 2} H ${bw / 2} V ${clipH / 2} H ${-bw / 2} Z `;
          if (typeof Path2D !== 'undefined') dst.clip(new Path2D(mode === 'inverted' ? outer + pathData : pathData), mode === 'inverted' ? 'evenodd' : effectiveLayer.vectorFillRule);
          if (mode === 'alpha' || mode === 'luminance') dst.globalAlpha *= (effectiveLayer.vectorMaskOpacity ?? 1) * (effectiveLayer.vectorMaskPaint?.opacity ?? 1) * (mode === 'luminance' ? maskLuminance(effectiveLayer.vectorMaskPaint?.color ?? '#FFFFFF') : 1);
        }
      }
      if (Math.abs(finalRotDeg) > 0.05) {
        dst.rotate((finalRotDeg * Math.PI) / 180);
      }
      dst.scale(finalScale, finalScale);
      /* v0.16.0: rotation/scale pivot at the authored anchor point (the
         anchor lands exactly on the authored x/y; default = centred). */
      if (anchorOffX || anchorOffY) dst.translate(-anchorOffX, -anchorOffY);

      if (ent.clipInsetPct > 0 && ent.clipInsetPct < 100) {
        const visRatio = 1 - ent.clipInsetPct / 100;
        // Phase B (Bug 2): +0.25em ascender/descender headroom above the reveal edge
        // (1em ~= fontSizeMu*mu; text layers) so glyphs never slice mid-glyph.
        const headroomPx = effectiveLayer.kind === 'text' ? 0.25 * (effectiveLayer.fontSizeMu || 4.8) * mu : bh * 0.08;
        dst.beginPath();
        dst.rect(-bw * 0.55 - anchorOffX, -bh * 0.55 - headroomPx - anchorOffY, bw * 1.1, bh * 1.1 * visRatio + headroomPx);
        dst.clip();
      }

      const toneColor = effectiveLayer.kind === 'text' || effectiveLayer.kind === 'metric' ? resolveLayerTextInk(effectiveLayer, passPalette, siblings, passDoc, passBeat) : resolveTextLayerColor(effectiveLayer, passPalette);

      if (effectiveLayer.kind === 'text' && !effectiveLayer.text?.trim()) {
        dst.restore();
        continue;
      }
      if (effectiveLayer.kind === 'text') {
        const roleKind =
          effectiveLayer.textRole === 'monoLabel'
            ? 'mono'
            : effectiveLayer.textRole === 'subtitle' || effectiveLayer.textRole === 'caption'
            ? 'body'
            : 'display';
        const stack = resolveStageFontStack(
          passDoc.typography.archetype,
          roleKind,
          passDoc.brandKit.customFontName
        );
        let fontPx = effectiveLayer.fontSizeMu * mu;
        const effFontFamily = effectiveLayer.fontFamilyOverride ?? stack.fontFamily;
        // Phase A (A1): variable font axes. Weight rides the shorthand (variable faces
        // interpolate it); stretch is a separate context property. Both mirror the CSS
        // that Stage applies, so preview and export agree.
        const axes = resolveFontAxes(effectiveLayer);
        dst.font = canvasFontShorthand(axes, effFontFamily, fontPx, effectiveLayer.fontStyleOverride);
        const stretch = canvasFontStretch(axes, effFontFamily, dst);
        if (stretch && 'fontStretch' in dst) {
          // Canvas fontStretch is typed as the CSS keyword enum, but browsers accept a
          // percentage for variable faces; the cast is the documented escape hatch.
          (dst as unknown as { fontStretch: string }).fontStretch = stretch;
        }
        // Milestone B item 6: keyframed extra tracking adds to the archetype spacing.
        const keyframedTrackingEm = effectiveLayer.letterSpacingEm ?? 0;
        if ('letterSpacing' in dst) {
          (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = addLetterSpacingEm(stack.letterSpacing, keyframedTrackingEm);
        }
        dst.textBaseline = 'middle';

        // Ink-Story-Shorts captions: optional glyph outline (authored at the
        // 1080 master, scaled by mu — the Stage paints the same stroke via CSS).
        // v0.14.19 (Part 0.2): shared resolver — round joins, miter-clamped
        // corners, and lineWidth at 2× the authored size so the visible outer
        // stroke (fill paints over the inner half) matches the design.
        const inkCaptionStroke = resolveInkCaptionStroke(effectiveLayer, mu);
        const inkStrokePx = inkCaptionStroke ? inkCaptionStroke.canvasWidthPx : 0;
        if (inkCaptionStroke) {
          dst.strokeStyle = effectiveLayer.textStrokeHex!;
          dst.lineWidth = inkCaptionStroke.canvasWidthPx;
          dst.lineJoin = inkCaptionStroke.lineJoin;
          dst.miterLimit = inkCaptionStroke.miterLimit;
        }

        // Phase B (R2.4): text on a path. Same layout function as Stage, so the
        // glyph positions match; only the measuring context differs.
        if (effectiveLayer.textPathData) {
          const pathText = splitStyledTextLines(effectiveLayer.text || '').map(stripStyledTextMarkup).join(' ');
          const glyphs = layoutTextOnPath(
            pathText,
            effectiveLayer.textPathData,
            (char) => dst.measureText(char).width,
            {
              startOffset: effectiveLayer.textPathStart ?? 0,
              tracking: effectiveLayer.textPathTracking ?? 0,
              align: effectiveLayer.textPathAlign ?? 'start',
              flipUpsideDown: effectiveLayer.textPathFlip !== false,
            }
          );
          const vb = (effectiveLayer.vectorViewBox ?? '0 0 100 100').trim().split(/[ ,]+/).map(Number);
          const vbW = vb.length === 4 && vb[2] > 0 ? vb[2] : 100;
          const vbH = vb.length === 4 && vb[3] > 0 ? vb[3] : 100;
          const vbX = vb.length === 4 ? vb[0] : 0;
          const vbY = vb.length === 4 ? vb[1] : 0;
          // Map viewBox units onto the layer box, then centre each glyph on its
          // own point with the tangent rotation applied.
          const scaleX = bw / vbW;
          const scaleY = (bw * (vbH / vbW)) / vbH;
          dst.save();
          dst.fillStyle = toneColor;
          dst.textAlign = 'center';
          for (const glyph of glyphs) {
            const px = (glyph.x - vbX) * scaleX - bw / 2;
            const py = (glyph.y - vbY) * scaleY - (bw * (vbH / vbW)) / 2;
            dst.save();
            dst.translate(px, py);
            dst.rotate((glyph.angleDeg * Math.PI) / 180);
            // v0.16.04 (W5): outer stroke first (lineJoin/miter set up with
            // inkCaptionStroke above), then fill — parity with the plain,
            // letterWave and token branches.
            if (inkStrokePx > 0) dst.strokeText(glyph.char, 0, 0);
            dst.fillText(glyph.char, 0, 0);
            dst.restore();
          }
          dst.restore();
          dst.textAlign = 'left';
          dst.restore();
          continue;
        }

        const isMarquee =
          effectiveLayer.entrance === 'marqueeScroll' ||
          effectiveLayer.loopMotion === 'marqueeLeft' ||
          effectiveLayer.loopMotion === 'marqueeRight';

        if (isMarquee) {
          const cleanStrip = repairBrokenWordSlash(effectiveLayer.text ?? '').replace(/\s*\/\s*/g, '  ·  ');
          const dirRight = effectiveLayer.loopMotion === 'marqueeRight';
          const speed = effectiveLayer.loopSpeed ?? 1.0;
          const tokens = tokenizeStyledTextLine(cleanStrip);
          const padPx = Math.max(18, fontPx * 0.85);
          const starW = dst.measureText('✦').width;
          const stripW = tokens.reduce((sum, tk) => sum + dst.measureText(tk.text).width, 0);
          const unitW = stripW + padPx * 2 + starW;
          const halfW = Math.max(1, unitW * 3);
          const cycleFrac = (((passLocalSec * 14 * speed) % 50) + 50) % 50 / 50;
          const shiftPx = (dirRight ? -1 + cycleFrac : -cycleFrac) * halfW;

          dst.save();
          dst.beginPath();
          dst.rect(-bw * 0.5, -fontPx * 0.85, bw, fontPx * 1.7);
          dst.clip();
          let runX = -bw * 0.5 + shiftPx;
          for (let halfIdx = 0; halfIdx < 2; halfIdx++) {
            for (let repIdx = 0; repIdx < 3; repIdx++) {
              let xPos = runX;
              for (const tok of tokens) {
                const tw = dst.measureText(tok.text).width;
                if (xPos + tw >= -bw * 0.6 && xPos <= bw * 0.6) {
                  if (tok.highlight && tok.text.trim()) {
                    const padX = Math.max(1.5, fontPx * 0.12);
                    const pillH = fontPx * 1.08;
                    dst.fillStyle = passPalette.fgAccent;
                    drawRoundedRect(dst, xPos - padX * 0.5, -pillH * 0.54, Math.max(1, tw + padX), pillH, pillH * 0.2);
                    dst.fill();
                  }
                  if (tok.selection && tok.text.trim()) paintSelectionBox(dst, xPos, 0, tw, fontPx);
                  dst.fillStyle = tok.highlight
                    ? ensureMinContrast(passPalette.fgPrimary, passPalette.fgAccent, 4.5)
                    : tok.accent ? passPalette.fgAccent : toneColor;
                  dst.fillText(tok.text, xPos, 0);
                }
                xPos += tw;
              }
              dst.save();
              dst.globalAlpha *= 0.45;
              dst.fillStyle = toneColor;
              dst.fillText('✦', xPos + padPx, 0);
              dst.restore();
              runX += unitW;
            }
          }
          dst.restore();
        } else {
          let displayRaw = effectiveLayer.text || '';
          if (effectiveLayer.textCaseOverride === 'uppercase') displayRaw = displayRaw.toUpperCase();
          else if (effectiveLayer.textCaseOverride === 'lowercase') displayRaw = displayRaw.toLowerCase();
          else if (effectiveLayer.textCaseOverride === 'capitalize') displayRaw = displayRaw.replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1));
          const tRelText = Math.max(0, passLocalSec - layerStartSec(effectiveLayer));
          const inDurText = Math.max(0.2, effectiveLayer.entranceDurationSec ?? 0.65);

          let showCaret = false;
          let caretAlpha = 1;
          if (effectiveLayer.entrance === 'typewriter' || effectiveLayer.entrance === 'typewriterCursor') {
            const normalizedClean = splitStyledTextLines(displayRaw).map(stripStyledTextMarkup)
              .map((s) => s.trim())
              .join('/');
            const cp = clamp(tRelText / inDurText, 0, 1);
            if (cp < 0.995) {
              const shownChars = Math.floor(cp * normalizedClean.length);
              displayRaw = sliceStyledTextMarkup(displayRaw, shownChars);
            }
            showCaret = cp < 0.995 || Math.floor(passLocalSec * 3.2) % 2 === 0;
            caretAlpha = cp < 0.995 ? 1 : 0.75;
          } else if (effectiveLayer.entrance === 'scrambleDecode') {
            const dp = clamp(tRelText / inDurText, 0, 1);
            const seed = Math.floor(passLocalSec * 28);
            displayRaw = encodeStyledCharLines(scrambleDecodeLines(styledCharLines(displayRaw), dp, seed));
          }

          // Milestone B item 6: shared range poses (Stage draws the same list).
          const rangeParams = resolveTextRangeParams(effectiveLayer);
          const rangeEval = rangeParams ? evaluateTextRange(displayRaw, rangeParams, tRelText, inDurText) : null;
          // Stage renders the range path for every entrance except the early-return
          // cascades (typewriter / scramble / highlightSweep / marquee); mirror that
          // gate here so preview and export never diverge.
          const useRangePath =
            rangeEval !== null &&
            effectiveLayer.entrance !== 'typewriter' &&
            effectiveLayer.entrance !== 'typewriterCursor' &&
            effectiveLayer.entrance !== 'scrambleDecode' &&
            effectiveLayer.entrance !== 'highlightSweep';
          if (rangeEval && 'letterSpacing' in dst) {
            (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = addLetterSpacingEm(
              addLetterSpacingEm(stack.letterSpacing, keyframedTrackingEm),
              rangeEval.letterSpacingEm
            );
          }

          const boxCfg = effectiveLayer.boxStyle;
          const padX = boxCfg ? (boxCfg.paddingXMu ?? 1.8) * mu : 0;
          const padY = boxCfg ? (boxCfg.paddingYMu ?? 0.9) * mu : 0;
          const textBw = Math.max(1, bw - padX * 2);
          // v0.14.19 (Part 0.2): native captions get safe horizontal bounds —
          // wrap width capped at 920 master px, balanced two-line wrapping,
          // and the font shrunk (never below the 44px/3.2mu floor) until the
          // chunk fits two lines, so longer captions never clip at the edges.
          // Authored size/colour otherwise honoured exactly; layers with
          // authored explicit line breaks keep their authored layout.
          let captionWrapW: number | null = null;
          if (effectiveLayer.textRole === 'caption' && splitStyledTextLines(displayRaw).filter((s) => s.trim()).length <= 2) {
            const floorPx = inkCaptionFontFloorPx(mu);
            const safeMaxW = inkCaptionSafeMaxWidthPx(textBw, dst.canvas?.width ?? 0);
            fontPx = Math.max(fontPx, floorPx);
            let wrapW = safeMaxW;
            for (let attempt = 0; attempt < 28; attempt++) {
              dst.font = canvasFontShorthand(axes, effFontFamily, fontPx, effectiveLayer.fontStyleOverride);
              const flat = stripStyledTextMarkup(displayRaw).replace(/\s*\n\s*/g, ' ');
              const totalW = dst.measureText(flat).width;
              wrapW = totalW <= safeMaxW ? safeMaxW : Math.min(safeMaxW, (totalW / 2) * 1.1);
              const trial = wrapRichLines(dst, displayRaw, wrapW, effectiveLayer.lineHeight !== undefined);
              if (trial.length <= 2 || fontPx <= floorPx) break;
              fontPx = Math.max(floorPx, fontPx * 0.92);
            }
            dst.font = canvasFontShorthand(axes, effFontFamily, fontPx, effectiveLayer.fontStyleOverride);
            captionWrapW = wrapW;
          }
          const lines = wrapRichLines(dst, displayRaw, captionWrapW ?? textBw, effectiveLayer.lineHeight !== undefined);
          const lineH = fontPx * resolveTextLineHeight(effectiveLayer, stack.lineHeight);
          const totalTextH = lines.length * lineH;
          let startY = -totalTextH * 0.5 + lineH * 0.5;

          let boxX = -bw * 0.5;
          let boxW = bw;
          if (boxCfg) {
            const maxLineW = lines.reduce(
              (mx, ln) => Math.max(mx, ln.reduce((s, tok) => s + dst.measureText(tok.text).width, 0)),
              fontPx * 0.6
            );
            boxW = boxCfg.hugContent !== false ? Math.min(bw, maxLineW + padX * 2) : bw;
            const boxH = totalTextH + padY * 2;
            boxX =
              effectiveLayer.align === 'center'
                ? -boxW * 0.5
                : effectiveLayer.align === 'right'
                ? bw * 0.5 - boxW
                : -bw * 0.5;
            const boxY = -boxH * 0.5;
            const boxFill =
              boxCfg.fill || (passPalette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.06)');
            if ((boxCfg.backdropBlurPx ?? 0) > 0) {
              paintBackdropBlurRegion(
                dst,
                boxX,
                boxY,
                boxW,
                boxH,
                boxCfg.radiusPx ?? 12
              );
            }
            dst.save();
            dst.fillStyle = boxFill;
            drawRoundedRect(dst, boxX, boxY, boxW, boxH, clampTextBoxRadius(boxCfg.radiusPx, boxH));
            dst.fill();
            if ((boxCfg.borderWidthPx ?? 1) > 0) {
              dst.strokeStyle = boxCfg.borderColor || passPalette.fgAccent;
              dst.lineWidth = boxCfg.borderWidthPx ?? 1;
              dst.stroke();
            }
            dst.restore();
          }

          if (effectiveLayer.entrance === 'highlightSweep') {
            const sweep = easeOutQuint(clamp(tRelText / inDurText, 0, 1));
            const sweepW = Math.max(1, bw * 0.96 * sweep);
            const bandH = totalTextH * 0.36;
            const bandY = totalTextH * 0.1;
            const bandX = -bw * 0.48;
            const markerFill = resolveHighlightMarker(passPalette).canvasFill;
            const grad = dst.createLinearGradient(bandX, bandY, bandX + sweepW, bandY + bandH * 0.27);
            grad.addColorStop(0, 'transparent');
            grad.addColorStop(0.06, markerFill);
            grad.addColorStop(0.94, markerFill);
            grad.addColorStop(1, 'transparent');
            dst.fillStyle = grad;
            drawRoundedRect(dst, bandX, bandY, sweepW, bandH, 4);
            dst.fill();
          }

          // Milestone B item 6: unified range renderer. Walks the shared token
          // stream (author order, `/` breaks preserved) with the shared poses;
          // Stage renders the same tokens/poses through DOM spans.
          if (useRangePath && rangeEval) {
            const authorLines: typeof rangeEval.tokens[] = [[]];
            for (const tok of rangeEval.tokens) {
              if (tok.lineBreak) authorLines.push([]);
              else authorLines[authorLines.length - 1].push(tok);
            }
            for (const aLine of authorLines) {
              const rows: typeof rangeEval.tokens[] = [[]];
              let rowW = 0;
              for (const group of groupRangeTokensByWord(aLine)) {
                const isWs = /^\s+$/.test(group[0].text);
                if (isWs && rows[rows.length - 1].length === 0) continue;
                const w = group.reduce((sum, tok) => sum + dst.measureText(tok.text).width, 0);
                if (rows[rows.length - 1].length > 0 && rowW + w > textBw && !isWs) {
                  while (rows[rows.length - 1].length > 0 && /^\s+$/.test(rows[rows.length - 1][rows[rows.length - 1].length - 1].text)) rows[rows.length - 1].pop();
                  rows.push([...group]); rowW = w;
                } else { rows[rows.length - 1].push(...group); rowW += w; }
              }
              for (const row of rows) {
                const widths = row.map((tok) => dst.measureText(tok.text).width);
                const totalRowW = widths.reduce((a, b) => a + b, 0);
                let curX =
                  effectiveLayer.align === 'center'
                    ? boxX + boxW * 0.5 - totalRowW * 0.5
                    : effectiveLayer.align === 'right'
                    ? boxX + boxW - padX - totalRowW
                    : boxX + padX;
                row.forEach((tok, ti) => {
                  const pose = tok.unitIndex >= 0 ? rangeEval.poses[tok.unitIndex] : undefined;
                  const wordAlpha = pose ? pose.opacity : 1;
                  const wordDy = pose ? pose.dyEm * fontPx : 0;
                  dst.save();
                  dst.globalAlpha *= wordAlpha;
                  if (tok.highlight && tok.text.trim()) {
                    const padX = Math.max(1.5, fontPx * 0.12);
                    const pillH = fontPx * 1.08;
                    dst.fillStyle = passPalette.fgAccent;
                    drawRoundedRect(dst, curX - padX * 0.5, startY + wordDy - pillH * 0.54, Math.max(1, widths[ti] + padX), pillH, pillH * 0.2);
                    dst.fill();
                  }
                  if (tok.selection && tok.text.trim()) paintSelectionBox(dst, curX, startY + wordDy, widths[ti], fontPx);
                  dst.fillStyle = tok.highlight
                    ? ensureMinContrast(passPalette.fgPrimary, passPalette.fgAccent, 4.5)
                    : tok.accent ? passPalette.fgAccent : toneColor;
                  if (inkStrokePx > 0) dst.strokeText(tok.text, curX, startY + wordDy);
                  dst.fillText(tok.text, curX, startY + wordDy);
                  if (tok.underline) {
                    dst.fillStyle = passPalette.fgAccent;
                    dst.fillRect(curX, startY + wordDy + fontPx * 0.44, widths[ti], Math.max(1.5, fontPx * 0.08));
                  }
                  if (tok.strikethrough) {
                    dst.fillStyle = toneColor;
                    dst.fillRect(curX, startY + wordDy, widths[ti], Math.max(1.5, fontPx * 0.08));
                  }
                  dst.restore();
                  curX += widths[ti];
                });
                startY += lineH;
              }
            }
          } else if (effectiveLayer.entrance === 'letterWave' && tRelText < inDurText) {
            const charLines = lines.map((ln) =>
              ln.flatMap((tok) =>
                [...tok.text].map((ch) => ({
                  ch,
                  accent: tok.accent,
                  underline: tok.underline,
                  highlight: tok.highlight,
                  strikethrough: tok.strikethrough,
                  selection: tok.selection,
                }))
              )
            );
            const totalChars = Math.max(1, charLines.reduce((acc, ln) => acc + ln.length, 0));
            let globalCharIdx = 0;

            for (const cLine of charLines) {
              const fullLineStr = cLine.map((c) => c.ch).join('');
              const totalLineW = dst.measureText(fullLineStr).width;
              const baseLineX =
                effectiveLayer.align === 'center'
                  ? boxX + boxW * 0.5 - totalLineW * 0.5
                  : effectiveLayer.align === 'right'
                  ? boxX + boxW - padX - totalLineW
                  : boxX + padX;
              let prevAdvW = 0;
              for (let ci = 0; ci < cLine.length; ci++) {
                const c = cLine[ci];
                const idx = globalCharIdx++;
                const charStart = (idx / totalChars) * (inDurText * 0.72);
                const cp = clamp((tRelText - charStart) / Math.max(0.16, inDurText * 0.38), 0, 1);
                const ce = easeOutQuint(cp);
                const curAdvW = dst.measureText(fullLineStr.slice(0, ci + 1)).width;
                const chW = Math.max(0.5, curAdvW - prevAdvW);
                const cxGlyph = baseLineX + prevAdvW;
                prevAdvW = curAdvW;
                const dyGlyph = c.ch === ' ' ? 0 : (1 - ce) * fontPx * 0.38;

                dst.save();
                dst.globalAlpha *= ce;
                if (c.highlight && c.ch.trim()) {
                  const pillH = fontPx * 1.08;
                  dst.fillStyle = passPalette.fgAccent;
                  dst.fillRect(cxGlyph, startY + dyGlyph - pillH * 0.54, chW + 0.5, pillH);
                }
                if (c.selection && c.ch.trim()) paintSelectionBox(dst, cxGlyph, startY + dyGlyph, chW + 0.5, fontPx);
                dst.fillStyle = c.highlight
                  ? ensureMinContrast(passPalette.fgPrimary, passPalette.fgAccent, 4.5)
                  : c.accent ? passPalette.fgAccent : toneColor;
                if (inkStrokePx > 0) dst.strokeText(c.ch, cxGlyph, startY + dyGlyph);
                dst.fillText(c.ch, cxGlyph, startY + dyGlyph);
                if (c.underline) {
                  dst.fillStyle = passPalette.fgAccent;
                  dst.fillRect(cxGlyph, startY + dyGlyph + fontPx * 0.44, chW, Math.max(1.5, fontPx * 0.08));
                }
                if (c.strikethrough) {
                  dst.fillStyle = toneColor;
                  dst.fillRect(cxGlyph, startY + dyGlyph, chW, Math.max(1.5, fontPx * 0.08));
                }
                dst.restore();
              }
              startY += lineH;
            }
          } else {
            const allWordsCount = Math.max(
              1,
              lines.reduce(
                (acc, ln) => acc + ln.filter((tok) => !/^\s+$/.test(tok.text)).length,
                0
              )
            );
            let globalWordIdx = 0;
            let lastLineEndX = 0;
            let lastLineY = startY;

            lines.forEach((ln, lIdx) => {
              const lineWidths = ln.map((tok) => dst.measureText(tok.text).width);
              const totalLineW = lineWidths.reduce((a, b) => a + b, 0);
              let curX =
                effectiveLayer.align === 'center'
                  ? boxX + boxW * 0.5 - totalLineW * 0.5
                  : effectiveLayer.align === 'right'
                  ? boxX + boxW - padX - totalLineW
                  : boxX + padX;

              ln.forEach((tok, ti) => {
                const isWhitespace = /^\s+$/.test(tok.text);
                const wIdx = isWhitespace ? -1 : globalWordIdx++;
                let wordAlpha = 1;
                let wordDy = 0;
                if (!isWhitespace && (effectiveLayer.entrance === 'wordStagger' || effectiveLayer.entrance === 'wordFocusDim')) {
                  const syncedStart = effectiveLayer.wordTimingsSec?.[wIdx];
                  const wStart = syncedStart !== undefined
                    ? syncedStart
                    : allWordsCount > 1
                    ? (wIdx / (allWordsCount - 1)) * (inDurText * 0.68)
                    : 0;
                  const wordFadeDur = clamp(inDurText * 0.35, 0.16, 0.42);
                  const wp = easeOutQuint(clamp((tRelText - wStart) / wordFadeDur, 0, 1));
                  wordAlpha = wp;
                  wordDy = (1 - wp) * fontPx * 0.35;
                }

                dst.save();
                dst.globalAlpha *= wordAlpha;
                if (tok.highlight && tok.text.trim()) {
                  const padX = Math.max(1.5, fontPx * 0.12);
                  const pillH = fontPx * 1.08;
                  dst.fillStyle = passPalette.fgAccent;
                  drawRoundedRect(
                    dst,
                    curX - padX * 0.5,
                    startY + wordDy - pillH * 0.54,
                    Math.max(1, lineWidths[ti] + padX),
                    pillH,
                    pillH * 0.2
                  );
                  dst.fill();
                }
                if (tok.selection && tok.text.trim()) paintSelectionBox(dst, curX, startY + wordDy, lineWidths[ti], fontPx);
                dst.fillStyle = tok.highlight
                  ? ensureMinContrast(passPalette.fgPrimary, passPalette.fgAccent, 4.5)
                  : tok.accent ? passPalette.fgAccent : toneColor;
                if (inkStrokePx > 0) dst.strokeText(tok.text, curX, startY + wordDy);
                dst.fillText(tok.text, curX, startY + wordDy);
                if (tok.underline) {
                  dst.fillStyle = passPalette.fgAccent;
                  dst.fillRect(curX, startY + wordDy + fontPx * 0.44, lineWidths[ti], Math.max(1.5, fontPx * 0.08));
                }
                if (tok.strikethrough) {
                  dst.fillStyle = toneColor;
                  dst.fillRect(curX, startY + wordDy, lineWidths[ti], Math.max(1.5, fontPx * 0.08));
                }
                dst.restore();
                curX += lineWidths[ti];
              });
              if (lIdx === lines.length - 1) {
                lastLineEndX = curX;
                lastLineY = startY;
              }
              startY += lineH;
            });

            if (showCaret) {
              dst.save();
              dst.globalAlpha *= caretAlpha;
              dst.fillStyle = effectiveLayer.cursorColor || passPalette.fgAccent;
              if (effectiveLayer.cursorStyle === 'bar') {
                // Phase B (Bug 3): crisp 2-3px vertical caret, never a block glyph.
                const caretW = Math.max(2, Math.min(3, fontPx * 0.08));
                dst.fillRect(lastLineEndX + 2, lastLineY - fontPx * 0.42, caretW, fontPx * 0.84);
              } else {
                const caretGlyph = effectiveLayer.cursorStyle === 'block' ? '█' : '_';
                dst.fillText(caretGlyph, lastLineEndX + 2, lastLineY);
              }
              dst.restore();
            }
          }
        }
        if ('letterSpacing' in dst) {
          (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
        }
      } else if (effectiveLayer.kind === 'metric') {
        const valStr = effectiveLayer.metricValue || '94%';
        const rollU = clamp(passLocalProgress * 1.5, 0, 1);
        const displayVal = effectiveLayer.countUp
          ? formatAnimatedNumber(valStr, easeOutQuint(rollU))
          : valStr;
        const statDisplayFont = resolveStageFontStack(
          passDoc.typography.archetype,
          'display',
          passDoc.brandKit.customFontName
        ).fontFamily;
        const statBodyFont = resolveStageFontStack(
          passDoc.typography.archetype,
          'body',
          passDoc.brandKit.customFontName
        ).fontFamily;
        const statPx = Math.max(16, effectiveLayer.fontSizeMu * mu);
        const labelPx = Math.max(10, Math.round(mu * 3.1));
        dst.font = `800 ${Math.round(statPx)}px ${statDisplayFont}`;
        if ('letterSpacing' in dst) {
          (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '-0.04em';
        }
        dst.fillStyle = toneColor;
        dst.textAlign = effectiveLayer.align;
        dst.textBaseline = 'middle';
        const anchorX =
          effectiveLayer.align === 'center' ? 0 : effectiveLayer.align === 'right' ? bw * 0.5 : -bw * 0.5;
        const labelCount = effectiveLayer.metricLabel ? (() => { const prior = dst.font; const tracking = 'letterSpacing' in dst ? (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing : ''; dst.font = `500 ${labelPx}px ${statBodyFont}`; if ('letterSpacing' in dst) (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px'; const count = wrapRichLines(dst, effectiveLayer.metricLabel, bw, true).length; dst.font = prior; if ('letterSpacing' in dst) (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = tracking; return count; })() : 0;
        const geometry = metricTextGeometry(statPx, labelCount, mu);
        const isSlotBlurring = effectiveLayer.countUp && effectiveLayer.rollStyle === 'slotBlur' && rollU < 0.96;
        const slotBlurPx = isSlotBlurring ? (1 - rollU / 0.96) * 3.5 * effectScale : 0;
        const slotJitterY = isSlotBlurring ? Math.sin(passLocalSec * 48) * (1 - rollU) * 3 * effectScale : 0;

        dst.save();
        if (slotBlurPx > 0.25 && typeof dst.filter === 'string') {
          dst.filter = `blur(${slotBlurPx.toFixed(1)}px)`;
        }
        dst.fillText(displayVal, anchorX, geometry.valueY + slotJitterY);
        dst.restore();

        if ('letterSpacing' in dst) {
          (dst as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
        }
        if (effectiveLayer.metricLabel) {
          dst.font = `500 ${labelPx}px ${statBodyFont}`;
          dst.fillStyle = resolveLayerTextInk({ ...effectiveLayer, colorTone: 'secondary', customColor: undefined }, passPalette, siblings, passDoc, passBeat);
          const labels = wrapRichLines(dst, effectiveLayer.metricLabel, bw, true);
          labels.forEach((line, index) => dst.fillText(line.map((token) => token.text).join(''), anchorX, geometry.labelY + index * geometry.labelLinePx));
        }
      } else if (effectiveLayer.kind === 'widget') {
        paintWidgetLayerCanvas(
          dst,
          effectiveLayer,
          passDoc,
          passPalette,
          mu,
          bw,
          passLocalProgress,
          passLocalSec,
          { siblings: siblings, loadedImages, loadedVideos }
        );
      } else if (effectiveLayer.kind === 'vector' || effectiveLayer.kind === 'rig_part') {
        const vectorLayer = rigPartWithContrastStroke(resolveVectorSymbol(doc, effectiveLayer));
        const vectorViewBox = (vectorLayer.vectorViewBox ?? '0 0 100 100')
          .trim().split(/[ ,]+/).map(Number);
        const vectorAspect = vectorViewBox.length === 4 && vectorViewBox.every(Number.isFinite) && vectorViewBox[2] > 0 && vectorViewBox[3] > 0
          ? vectorViewBox[3] / vectorViewBox[2]
          : 1;
        paintVectorCanvas(dst, vectorLayer, bw, bw * vectorAspect * vectorLayer.heightScale, passLocalProgress, passPalette.fgAccent, passLocalSec, finalScale);
      } else if (effectiveLayer.kind === 'rig2d' && effectiveLayer.meshRig2d) {
        /* v0.16.1 (Living 2.5D Phase 2): shared rig2d evaluator — the same
           pure (layer, beatTime) pose Stage previews. Painted centered in
           the layer CTM like vector; viewBox aspect drives draw height. */
        const [rvw, rvh] = effectiveLayer.meshRig2d.viewBox;
        const rigDrawW = Math.max(1, bw);
        const rigDrawH = Math.max(1, bw * (rvh / Math.max(1e-9, rvw)) * (effectiveLayer.heightScale ?? 1));
        dst.save();
        dst.translate(-rigDrawW / 2, -rigDrawH / 2);
        const rigT0 = compositor25dTelemetry ? nowMs() : 0;
        const rigPaint = paintRig2dToCanvas(dst, effectiveLayer, passLocalSec, rigDrawW, rigDrawH, {
          audioLevel: resolveAudioLevelForLayer(doc, evalTimeSec, rawLayer),
          cameraState: camera25dCtx?.state,
          imageResolver: (url) => loadedImages.get(url) ?? null,
        });
        if (compositor25dTelemetry) compositor25dTelemetry.addRigPaint(rigPaint.drawnParts, nowMs() - rigT0);
        dst.restore();
      } else if (effectiveLayer.kind === 'logo') {
        const url = effectiveLayer.logoDataUrl || passDoc.brandKit.customLogoDataUrl;
        const img = url ? loadedImages.get(url) : undefined;
        const hMul = clamp(effectiveLayer.heightScale ?? 1, 0.1, 2.8);
        let bottomY = 0;
        if (img && img.width > 0 && img.height > 0) {
          const ratio = effectiveLayer.logoAspectRatio || img.width / img.height;
          const drawW = bw;
          const drawH = (drawW / Math.max(0.05, ratio)) * hMul;
          dst.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
          bottomY = drawH * 0.5;
        } else {
          const boxW = bw;
          const boxH = mu * 9 * hMul;
          dst.save();
          dst.strokeStyle = passPalette.fgAccent;
          dst.lineWidth = Math.max(1.2, mu * 0.2);
          dst.setLineDash([4, 3]);
          drawRoundedRect(dst, -boxW * 0.5, -boxH * 0.5, boxW, boxH, 10);
          dst.stroke();
          dst.setLineDash([]);
          dst.fillStyle = passPalette.fgSecondary;
          dst.font = `500 ${Math.max(9, Math.round(mu * 2.6))}px ${resolveStageFontStack(passDoc.typography.archetype, 'body', passDoc.brandKit.customFontName).fontFamily}`;
          dst.textAlign = 'center';
          dst.textBaseline = 'middle';
          dst.fillText('Upload Your Logo in Style Tab', 0, 0, boxW * 0.9);
          dst.restore();
          bottomY = boxH * 0.5;
        }
        if (effectiveLayer.logoCaption) {
          dst.save();
          dst.fillStyle = passPalette.fgPrimary;
          dst.font = `600 ${Math.max(10, Math.round(mu * 2.8))}px ${resolveStageFontStack(passDoc.typography.archetype, 'body', passDoc.brandKit.customFontName).fontFamily}`;
          dst.textAlign = 'center';
          dst.textBaseline = 'top';
          dst.fillText(effectiveLayer.logoCaption, 0, bottomY + 6, bw);
          dst.restore();
        }
      } else if (effectiveLayer.kind === 'media') {
        const hMul = clamp(effectiveLayer.heightScale ?? 1, 0.1, 3.0);
        const shape = effectiveLayer.mediaShape ?? 'rounded';
        const aspect = resolveMediaAspectRatio(effectiveLayer.mediaAspectRatio, shape, hMul);
        const boxW = bw;
        const boxH = bw / Math.max(0.1, aspect);
        const r =
          shape === 'rect' ? 0
          : shape === 'circle' || shape === 'pill' ? Math.min(boxW, boxH) * 0.5
          : shape === 'squircle' ? Math.min(Math.min(boxW, boxH) * 0.35, Math.max(18, (effectiveLayer.mediaCornerRadius ?? 16) * 1.4))
          : Math.min(Math.min(boxW, boxH) * 0.5, effectiveLayer.mediaCornerRadius ?? 16);

        dst.save();
        clipMediaShapeCanvas(
          dst,
          shape,
          boxW,
          boxH,
          effectiveLayer.mediaCornerRadius ?? 16,
          drawRoundedRect,
          effectiveLayer.mediaClipPathData,
        );

        const mediaUrl = (effectiveLayer.mediaUrl ?? '').trim();
        const kind = effectiveLayer.mediaKind ?? 'placeholder';
        const zoom = clamp(effectiveLayer.mediaZoom ?? 1, 0.5, 3);
        const ox = clamp(effectiveLayer.mediaOffsetX ?? 0, -50, 50) / 100;
        const oy = clamp(effectiveLayer.mediaOffsetY ?? 0, -50, 50) / 100;
        const drawFitted = (src: CanvasImageSource, sw: number, sh: number) => {
          const fit = effectiveLayer.mediaFit ?? 'cover';
          let dw = boxW;
          let dh = boxH;
          if (fit === 'cover') {
            const sc = Math.max(boxW / Math.max(1, sw), boxH / Math.max(1, sh));
            dw = sw * sc;
            dh = sh * sc;
          } else if (fit === 'contain') {
            const sc = Math.min(boxW / Math.max(1, sw), boxH / Math.max(1, sh));
            dw = sw * sc;
            dh = sh * sc;
          }
          dw *= zoom;
          dh *= zoom;
          const dx = -dw * 0.5 + (boxW - dw) * ox;
          const dy = -dh * 0.5 + (boxH - dh) * oy;
          dst.drawImage(src, dx, dy, dw, dh);
        };

        const img = mediaUrl && (kind === 'image' || kind === 'gif') ? loadedImages.get(mediaUrl) : undefined;
        const vid = mediaUrl && kind === 'video' ? loadedVideos.get(mediaUrl) : undefined;
        if (img && img.width > 0 && img.height > 0) {
          drawFitted(img, img.width, img.height);
        } else if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
          drawFitted(vid, vid.videoWidth, vid.videoHeight);
        } else {
          dst.fillStyle = passPalette.isDarkStage ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)';
          dst.fillRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH);
          dst.strokeStyle = passPalette.fgAccent;
          dst.lineWidth = Math.max(1.5, mu * 0.2);
          dst.setLineDash([5, 4]);
          drawRoundedRect(dst, -boxW * 0.5 + 1, -boxH * 0.5 + 1, boxW - 2, boxH - 2, r);
          dst.stroke();
          dst.setLineDash([]);
          dst.fillStyle = passPalette.fgPrimary;
          dst.font = `700 ${Math.max(10, Math.round(mu * 2.5))}px ${resolveStageFontStack(passDoc.typography.archetype, 'body', passDoc.brandKit.customFontName).fontFamily}`;
          dst.textAlign = 'center';
          dst.textBaseline = 'middle';
          dst.fillText(effectiveLayer.placeholderLabel || 'Media Placeholder', 0, 0, boxW * 0.85);
        }
        dst.restore();
      } else if (effectiveLayer.kind === 'icon') {
        const icon = resolveIconSlug(effectiveLayer.iconSlug);
        if (icon.kind === 'glyph' && typeof Path2D !== 'undefined') {
          const size = Math.min(bw, bh > 0 ? bh : bw);
          dst.save();
          dst.translate(-size / 2, -size / 2);
          dst.scale(size / 24, size / 24);
          dst.strokeStyle = toneColor;
          dst.lineWidth = 2;
          dst.lineCap = 'round';
          dst.lineJoin = 'round';
          dst.stroke(new Path2D(icon.d));
          dst.restore();
        } else {
          const label = icon.kind === 'badge' ? icon.text : '';
          const padX = mu * 1.1;
          const padY = mu * 0.6;
          dst.font = `800 ${Math.max(10, Math.round(mu * 2))}px ${resolveStageFontStack(passDoc.typography.archetype, 'mono', passDoc.brandKit.customFontName).fontFamily}`;
          const textW = dst.measureText(label).width;
          const pillW = textW + padX * 2;
          const pillH = mu * 2 + padY * 2;
          dst.strokeStyle = toneColor;
          dst.lineWidth = Math.max(1, mu * 0.2);
          drawRoundedRect(dst, -pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);
          dst.stroke();
          dst.fillStyle = toneColor;
          dst.textAlign = 'center';
          dst.textBaseline = 'middle';
          dst.fillText(label, 0, 0);
          dst.textAlign = 'left';
        }
      } else if (effectiveLayer.kind === 'duplicator') {
        const pathCtx = duplicatorPathContext(effectiveLayer, passLayers);
        const poses = duplicatorPoses(effectiveLayer, passLocalSec, pathCtx?.samples, pathCtx?.bounds);
        const side = bw;
        const itemSide = side * (clamp(effectiveLayer.duplicatorItemSizePct ?? 7, 1, 20) / 100);
        for (const pose of poses) {
          const item = duplicatorItemAt(effectiveLayer, pose.index);
          const icon = item?.icon ? resolveIconSlug(item.icon) : undefined;
          const chipColor = item?.color ?? toneColor;
          const px = pose.nx * side;
          const py = pose.ny * side;
          const s = itemSide * pose.scale;
          dst.save();
          dst.globalAlpha *= clamp(pose.opacity, 0, 1);
          if (pose.blurFactor > 0.001 && typeof dst.filter === 'string') {
            dst.filter = `blur(${(pose.blurFactor * side * 0.18).toFixed(2)}px)`;
          }
          dst.fillStyle = item?.bg ?? passPalette.cardBg;
          dst.strokeStyle = passPalette.cardBorder;
          dst.lineWidth = 1;
          drawRoundedRect(dst, px - s / 2, py - s / 2, s, s, s * 0.24);
          dst.fill();
          dst.stroke();
          if (icon && icon.kind === 'glyph' && typeof Path2D !== 'undefined') {
            const g = s * 0.6;
            dst.save();
            dst.translate(px - g / 2, py - g / 2);
            dst.scale(g / 24, g / 24);
            dst.strokeStyle = chipColor;
            dst.lineWidth = 2;
            dst.lineCap = 'round';
            dst.lineJoin = 'round';
            dst.stroke(new Path2D(icon.d));
            dst.restore();
          } else {
            dst.fillStyle = chipColor;
            dst.font = `700 ${Math.max(8, Math.round(mu * 1.5))}px ${resolveStageFontStack(passDoc.typography.archetype, 'mono', passDoc.brandKit.customFontName).fontFamily}`;
            dst.textAlign = 'center';
            dst.textBaseline = 'middle';
            dst.fillText(icon?.kind === 'badge' ? icon.text : item?.label ?? '', px, py, s * 0.9);
            dst.textAlign = 'left';
          }
          dst.restore();
        }
      } else if (effectiveLayer.kind === 'cursor') {
        const ripple = cursorClickProgress(effectiveLayer, passLocalSec);
        const size = mu * 4;
        // Stage's fixed-size glyph is left-anchored inside the authored layer width.
        // Keep the waypoint, ripple and HUD in the same coordinate system in export.
        dst.save();
        dst.translate((size - bw) / 2, 0);
        if (ripple > 0 && ripple < 1) {
          dst.save();
          dst.globalAlpha *= 1 - ripple;
          dst.strokeStyle = toneColor;
          dst.lineWidth = 2;
          dst.beginPath();
          dst.arc(0, 0, ((0.4 + ripple * 1.2) * size) / 2, 0, Math.PI * 2);
          dst.stroke();
          dst.restore();
        }
        dst.save();
        dst.fillStyle = toneColor;
        dst.strokeStyle = passPalette.isDarkStage ? '#000000' : '#FFFFFF';
        dst.lineWidth = effectiveLayer.cursorChoreography?.style === 'dot' ? 2 : 1.2;
        dst.lineJoin = 'round';
        if (effectiveLayer.cursorChoreography?.style === 'dot') {
          dst.beginPath(); dst.arc(0, 0, size * 0.25, 0, Math.PI * 2); dst.fill(); dst.stroke();
        } else if (typeof Path2D !== 'undefined') {
          dst.translate(-size / 2, -size / 2);
          dst.scale(size / 24, size / 24);
          const tip = new Path2D('M3 2l16 8-7 2-3 7z');
          dst.fill(tip);
          dst.stroke(tip);
        }
        dst.restore();
        // Milestone B: choreography label + keystroke HUD (parity with Stage).
        const choreoPose = cursorChoreographyPoseAt(effectiveLayer, passLocalSec);
        if (
          choreoPose &&
          effectiveLayer.cursorChoreography?.labelVisible !== false &&
          (choreoPose.label || choreoPose.keys)
        ) {
          const label = choreoPose.label ?? '', keys = choreoPose.keys ?? '';
          dst.save();
          const fontPx = Math.max(10, Math.round(mu * 1.9));
          dst.font = `600 ${fontPx}px ${resolveStageFontStack(passDoc.typography.archetype, 'body', passDoc.brandKit.customFontName).fontFamily}`;
          dst.textBaseline = 'middle';
          const labelW = label ? dst.measureText(label).width : 0;
          const keyFontPx = fontPx * 0.85, keyPadX = mu * 1.1, gap = label && keys ? mu * 0.6 : 0;
          const monoFont = resolveStageFontStack(passDoc.typography.archetype, 'mono', passDoc.brandKit.customFontName).fontFamily;
          dst.font = `600 ${keyFontPx}px ${monoFont}`;
          const keyW = keys ? dst.measureText(keys).width + keyPadX * 2 + 2 : 0;
          const padX = mu * 0.9;
          const pillW = labelW + keyW + gap + padX * 2 + 2;
          const keyH = keyFontPx * 1.45 + 3;
          const pillH = Math.max(fontPx * 1.45, keyH) + mu * 0.8 + 2;
          const pillX = size * 0.5 + mu * 0.8;
          const pillY = size * 0.1;
          // Stage uses a flex pill and a distinct bordered keycap, not bracketed text.
          const pillBg = effectiveLayer.cursorChoreography?.labelBgColor ?? passPalette.fgAccent;
          const ink = effectiveLayer.cursorChoreography?.labelTextColor ?? pickReadableInk(pillBg, '#FFFFFF', '#111111');
          dst.fillStyle = pillBg; dst.strokeStyle = pillBg; dst.lineWidth = 1;
          drawRoundedRect(dst, pillX, pillY, pillW, pillH, mu); dst.fill(); dst.stroke();
          dst.fillStyle = ink; dst.textAlign = 'left';
          if (label) {
            dst.font = `600 ${fontPx}px ${resolveStageFontStack(passDoc.typography.archetype, 'body', passDoc.brandKit.customFontName).fontFamily}`;
            dst.fillText(label, pillX + padX + 1, pillY + pillH * 0.5);
          }
          if (keys) {
            const keyX = pillX + padX + 1 + labelW + gap;
            const keyY = pillY + (pillH - keyH) / 2;
            dst.fillStyle = passPalette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(11,13,20,0.08)';
            dst.strokeStyle = passPalette.cardBorder; dst.lineWidth = 1;
            drawRoundedRect(dst, keyX, keyY, keyW, keyH, 4); dst.fill(); dst.stroke();
            dst.lineWidth = 2; dst.beginPath(); dst.moveTo(keyX + 3, keyY + keyH); dst.lineTo(keyX + keyW - 3, keyY + keyH); dst.stroke();
            dst.font = `600 ${keyFontPx}px ${monoFont}`; dst.fillStyle = ink;
            dst.fillText(keys, keyX + keyPadX + 1, keyY + keyH * 0.5);
          }
          dst.restore();
        }
        dst.restore();
      } else if (effectiveLayer.kind === 'connector') {
        const h = clamp(effectiveLayer.connectorWidthPx ?? 3, 1, 12) * (mu / 8);
        const phase = connectorPulsePhase(passLocalSec);
        dst.save();
        dst.fillStyle = toneColor;
        dst.globalAlpha *= effectiveLayer.connectorPulse === false ? 1 : 0.45;
        drawRoundedRect(dst, -bw / 2, -h / 2, bw, h, h / 2);
        dst.fill();
        if (effectiveLayer.connectorPulse !== false) {
          const seg = bw * 0.22;
          const x0 = -bw / 2 + (bw + seg) * phase - seg;
          dst.globalAlpha = 1;
          dst.beginPath();
          dst.rect(-bw / 2, -h / 2, bw, h);
          dst.clip();
          dst.fillStyle = toneColor;
          drawRoundedRect(dst, x0, -h / 2, seg, h, h / 2);
          dst.fill();
        }
        dst.restore();
      } else if (effectiveLayer.kind === 'shape') {
        const sk = effectiveLayer.shapeKind ?? 'pillLine';
        const hMul = clamp(effectiveLayer.heightScale ?? 1, 0.1, 2.8);
        dst.strokeStyle = toneColor;
        dst.fillStyle = toneColor;
        dst.lineWidth = Math.max(2, mu * 0.35);
        if (sk === 'pillLine') {
          const ph = mu * 1.15 * hMul;
          drawRoundedRect(dst, -bw * 0.5, -ph * 0.5, bw, ph, ph * 0.5);
          dst.fill();
        } else if (sk === 'circleOrb') {
          const r = mu * 8 * hMul;
          const orbTone = effectiveLayer.colorTone === 'primary' ? passPalette.fgAccent : toneColor;
          if (effectiveLayer.fillMode !== 'outline') {
            const grad = dst.createRadialGradient(-r * 0.36, -r * 0.44, r * 0.04, 0, 0, r);
            grad.addColorStop(0, `${orbTone}55`);
            grad.addColorStop(0.68, `${orbTone}14`);
            grad.addColorStop(1, 'transparent');
            dst.fillStyle = grad;
            dst.beginPath();
            dst.arc(0, 0, r, 0, Math.PI * 2);
            dst.fill();
          }
          dst.strokeStyle = `${orbTone}99`;
          dst.lineWidth = Math.max(1.5, mu * 0.25);
          dst.beginPath();
          dst.arc(0, 0, r, 0, Math.PI * 2);
          dst.stroke();
        } else if (sk === 'arrowRight') {
          const ah = mu * 6 * hMul;
          dst.save();
          dst.translate(-bw * 0.5, -ah * 0.5);
          dst.scale(bw / 120, ah / 36);
          dst.strokeStyle = toneColor;
          dst.lineWidth = 4;
          dst.lineCap = 'round';
          dst.lineJoin = 'round';
          dst.beginPath();
          dst.moveTo(4, 18);
          dst.lineTo(104, 18);
          dst.moveTo(90, 6);
          dst.lineTo(108, 18);
          dst.lineTo(90, 30);
          dst.stroke();
          dst.restore();
        } else if (sk === 'crosshair') {
          const sz = mu * 8 * hMul;
          dst.save();
          dst.translate(-sz * 0.5, -sz * 0.5);
          dst.scale(sz / 40, sz / 40);
          dst.strokeStyle = toneColor;
          dst.lineWidth = 2;
          dst.beginPath();
          dst.arc(20, 20, 14, 0, Math.PI * 2);
          dst.moveTo(20, 2);
          dst.lineTo(20, 38);
          dst.moveTo(2, 20);
          dst.lineTo(38, 20);
          dst.stroke();
          dst.restore();
        } else if (sk === 'particleBurst') {
          const boxH = mu * 22 * hMul;
          const particles = computeParticles2D(effectiveLayer, passLocalSec, passBeat.durationSec, bw, boxH);
          const accent = passPalette.fgAccent;
          for (const p of particles) {
            dst.save();
            dst.globalAlpha *= p.opacity;
            dst.translate(p.x, p.y);
            if (p.rotDeg !== 0) dst.rotate((p.rotDeg * Math.PI) / 180);
            const fill = p.color ?? (p.useAccent ? accent : toneColor);
            const geometry = particle2dGlyphGeometry(p);
            dst.fillStyle = fill;
            dst.strokeStyle = fill;
            if (p.glyph === 'rect') {
              drawRoundedRect(dst, -geometry.width / 2, -geometry.height / 2, geometry.width, geometry.height, geometry.radius);
              dst.fill();
            } else if (p.glyph === 'streak') {
              dst.lineWidth = geometry.thickness;
              dst.lineCap = geometry.lineCap;
              dst.beginPath();
              dst.moveTo(-geometry.length / 2, 0);
              dst.lineTo(geometry.length / 2, 0);
              dst.stroke();
            } else {
              dst.beginPath();
              dst.arc(0, 0, p.r, 0, Math.PI * 2);
              dst.fill();
            }
            dst.restore();
          }
        } else {
          drawRoundedRect(dst, -bw * 0.5, -bh * 0.5, bw, bh, mu * 2.4);
          if (effectiveLayer.fillMode === 'solid' || effectiveLayer.fillMode === 'glass') {
            dst.save();
            if (effectiveLayer.fillMode === 'glass') dst.fillStyle = passPalette.cardBg;
            else dst.globalAlpha *= 0x22 / 255;
            dst.fill();
            dst.restore();
            dst.stroke();
          } else {
            dst.stroke();
          }
        }
      }

      /* Milestone B (Phase 5 item 9): frame decoration + reveal overlays share
         the Stage geometry helpers, so export matches preview. */
      if ((effectiveLayer.frameDecoration ?? 'none') !== 'none') {
        // Phase B (Bug 1): drawn inside the layer's rotated/scaled canvas transform,
        // sized to the intrinsic box so dots/handles/ticks track rotation exactly.
        paintFrameDecorationCanvas(dst, effectiveLayer.frameDecoration ?? 'none', decoBw, decoBh);
      }
      if (revealEffectActive(effectiveLayer, passLocalSec)) {
        paintRevealEffectCanvas(
          dst,
          effectiveLayer.revealEffect ?? 'none',
          effectiveLayer.id,
          effectiveLayer.revealSeed ?? 1,
          bw,
          bh,
          revealEnvelopeProgress(effectiveLayer, passLocalSec)
        );
      }

      dst.restore();
    }

    // v0.17 PR3: pin leader lines in frame space, after this pass's layers.
    if (!target && passBeat.id === currentBeat.id) {
      for (const l of passLayers) {
        const pose = pinPoseByLayerId.get(l.id);
        if (pose?.visible && pose.leader) drawPinLeaderToCtx(dst, pose, width, height);
      }
    }
  };

  // Persistent Below-Beat Global Overlays (outside beat transitions & 2.5D camera, strictly below 3D canvas)
  if (globalOverlays.below.length > 0) {
    drawStageLayersPass(
      currentBeat,
      effectiveBeatDoc,
      palette,
      localSec,
      localProgress,
      [...globalOverlays.below].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)), false, null, false, false, undefined, globalSiblings
    );
  }

  if (renderedThreeCanvas) {
    ctx.drawImage(renderedThreeCanvas, 0, 0, width, height);
  }
  const paintAbove3d = (): void => {
    if (!above3d || !threeRig) return;
    const shadowPlan = above3dShadowPlan(currentBeat.layers, splitZ, palette.fgAccent);
    composeAbove3dPass(ctx,
      () => threeRig.renderPass({ ...threeParams, plane: 'above2d' }),
      (ids) => threeRig.renderPass({ ...threeParams, plane: 'above2d', onlyLayerIds: new Set(ids) }),
      shadowPlan, mu / 3.8);
  };

  // 2.5D Camera & Depth-of-Field Foreground Wrapper
  ctx.save();
  // v0.14.11 (Fix D): same typography-plane gate as the Stage, so the
  // Storyboard PNG matches the live preview for macro-frustum beats.
  const typographyBlurPx = plane2dForegroundBlurPx(currentBeat, camFocus);
  if (typographyBlurPx > 0.4 && typeof ctx.filter === 'string') {
    ctx.filter = `blur(${(typographyBlurPx * (mu / 3.8)).toFixed(1)}px)`;
  }
  const hasCameraPlane =
    !hasVolumetric3D &&
    cameraWantsPlane2d({
      renderMode: doc.renderMode,
      camera: currentBeat.camera,
      camPitch,
      camYaw,
      camRoll,
      camZoom,
      // camera2dPath (multi-stop pan/zoom/rot) takes precedence over
      // move:"static"/moveAmount:0 — the shared gate opens on its
      // interpolated frame, otherwise Canvas/Storyboard/MP4 export silently
      // dropped the authored camera path that the Stage evaluates.
      camMoveFrame,
    });

  if (hasCameraPlane) {
    const pitchRad = (clamp(camPitch * (doc.renderMode === '2.5dSpatial' ? 0.6 : 0.3), -20, 20) * Math.PI) / 180;
    const yawRad = (clamp(camYaw * 0.6 + camMoveFrame.rotYAddDeg, -26, 26) * Math.PI) / 180;
    const rollRad = (clamp(camRoll * 0.5, -14, 14) * Math.PI) / 180;
    const followX = camMoveFrame.followXpct ?? 0;
    const followY = camMoveFrame.followYpct ?? 0;
    // Wave 3C (W3-G6): 2D camera-plane tilt (rotX) and Dutch roll (rotZ)
    // ride the same transform the Stage DOM plane applies.
    const tiltRad = ((camMoveFrame.rotXAddDeg ?? 0) * Math.PI) / 180;
    const dutchRad = ((camMoveFrame.rotZAddDeg ?? 0) * Math.PI) / 180;
    ctx.translate(
      width * 0.5 + ((camMoveFrame.txPct + followX) / 100) * width,
      height * 0.5 + ((camMoveFrame.tyPct + followY) / 100) * height
    );
    ctx.scale(
      camZoom * camMoveFrame.scaleMul * Math.cos(yawRad),
      camZoom * camMoveFrame.scaleMul * Math.cos(pitchRad) * Math.cos(tiltRad)
    );
    ctx.rotate(rollRad + dutchRad);
    ctx.translate(-width * 0.5, -height * 0.5);
  }

  // Outgoing Beat Pass during cross-beat transition window
  if (dualComp.outgoingBeat && dualComp.outgoingParams && dualComp.outgoingParams.opacity > 0.005) {
    const outDoc = resolveBeatEffectiveDoc(doc, dualComp.outgoingBeat);
    const outPalette = resolveAccessibleStagePalette(doc, dualComp.outgoingBeat);
    const outLayers = [...dualComp.outgoingBeat.layers]
      .filter((l) => l.kind !== 'model3d' && !dualComp.suppressedOutgoingIds.has(l.id))
      .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
    ctx.save();
    applyTransitionContainerToCtx(ctx, dualComp.outgoingParams, width, height, mu);
    if (splitZ === undefined) drawStageLayersPass(dualComp.outgoingBeat, outDoc, outPalette, dualComp.outgoingLocalSec, 1, outLayers);
    else { drawStageLayersPass(dualComp.outgoingBeat, outDoc, outPalette, dualComp.outgoingLocalSec, 1, outLayers.filter((l) => l.z <= splitZ)); paintAbove3d(); drawStageLayersPass(dualComp.outgoingBeat, outDoc, outPalette, dualComp.outgoingLocalSec, 1, outLayers.filter((l) => l.z > splitZ)); }
    ctx.restore();
  }

  /* v0.16.0: shared 2.5D camera context for the active beat pass (the
     outgoing pass and global overlays keep their legacy framing). */
  const activeCamera25d = buildCamera25dContext(currentBeat, camMoveFrame, camZoom * camMoveFrame.scaleMul);

  // Active Beat Pass
  const activeBeatLayers = [...currentBeat.layers]
    .filter((l) => l.kind !== 'model3d' && !dualComp.suppressedIncomingIds.has(l.id))
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  ctx.save();
  applyTransitionContainerToCtx(ctx, dualComp.incomingParams, width, height, mu);
  if (splitZ === undefined) drawStageLayersPass(currentBeat, effectiveBeatDoc, palette, localSec, localProgress, activeBeatLayers, false, null, false, false, undefined, undefined, undefined, activeCamera25d);
  else { drawStageLayersPass(currentBeat, effectiveBeatDoc, palette, localSec, localProgress, activeBeatLayers.filter((l) => l.z <= splitZ), false, null, false, false, undefined, undefined, undefined, activeCamera25d); if (!dualComp.outgoingBeat || !dualComp.outgoingParams || dualComp.outgoingParams.opacity <= 0.005) paintAbove3d(); drawStageLayersPass(currentBeat, effectiveBeatDoc, palette, localSec, localProgress, activeBeatLayers.filter((l) => l.z > splitZ), false, null, false, false, undefined, undefined, undefined, activeCamera25d); }
  ctx.restore();

  // Matched `morphId` Cross-Beat Layers
  if (dualComp.outgoingBeat && dualComp.morphPairs.length > 0) {
    const outDoc = resolveBeatEffectiveDoc(doc, dualComp.outgoingBeat);
    const morphedLayers = dualComp.morphPairs.map((pair) => {
      const bakedOut = bakeExportLayerForMorph(pair.outgoingLayer, dualComp.outgoingBeat!, outDoc, dualComp.outgoingLocalSec, resolveAudioLevelForLayer(doc, evalTimeSec, pair.outgoingLayer));
      const bakedIn = bakeExportLayerForMorph(pair.incomingLayer, currentBeat, effectiveBeatDoc, localSec, resolveAudioLevelForLayer(doc, evalTimeSec, pair.incomingLayer));
      return interpolateMorphedLayer(bakedOut, bakedIn, dualComp.transitionProgress);
    });
    // Re-point descendant links at their morphed container (`morph:<incoming id>`)
    // and include the morphed set in the sibling scope, so a morphed container
    // resolves its own morphed children and composites them onto ONE shared
    // 2.5D plane instead of the children painting flat on their own (their
    // authored parent ids belong to the OTHER beat and no longer resolve here).
    const morphIdBySource = new Map<string, string>();
    for (const pair of dualComp.morphPairs) {
      const morphedId = `morph:${pair.incomingLayer.id}`;
      morphIdBySource.set(pair.outgoingLayer.id, morphedId);
      morphIdBySource.set(pair.incomingLayer.id, morphedId);
    }
    const linkedMorphLayers = morphedLayers.map((layer) => ({
      ...layer,
      parentLayerId: layer.parentLayerId ? morphIdBySource.get(layer.parentLayerId) ?? layer.parentLayerId : layer.parentLayerId,
      layoutParentId: layer.layoutParentId ? morphIdBySource.get(layer.layoutParentId) ?? layer.layoutParentId : layer.layoutParentId,
    }));
    drawStageLayersPass(currentBeat, effectiveBeatDoc, palette, localSec, localProgress, linkedMorphLayers, true, null, false, false, undefined, [...currentBeat.layers, ...linkedMorphLayers]);
  }

  // Particle bursts (Phase 7): same deterministic evaluator as the Stage.
  for (const burst of particleBursts) {
    const parts = evaluateParticles(burst.layer, burst.localSec, [burst.palette.fgAccent, burst.palette.fgAccent2, '#FFFFFF']);
    for (const part of parts) {
      ctx.save();
      ctx.globalAlpha *= part.opacity;
      ctx.translate(burst.cx + (part.dxPct / 100) * width, burst.cy + (part.dyPct / 100) * width);
      ctx.rotate((part.rotDeg * Math.PI) / 180);
      ctx.fillStyle = part.color;
      const pw = (part.wPct / 100) * width;
      const ph = (part.hPct / 100) * width;
      if (burst.layer.particleBurst?.kind === 'sparkle') {
        ctx.beginPath();
        ctx.moveTo(0, -ph / 2); ctx.lineTo(pw / 2, 0); ctx.lineTo(0, ph / 2); ctx.lineTo(-pw / 2, 0);
        ctx.closePath(); ctx.fill();
      } else {
        ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      }
      ctx.restore();
    }
  }

  ctx.restore();
  if (splitZ === undefined) paintAbove3d();

  // Persistent Above-Beat Global Overlays (outside beat transitions & 2.5D camera)
  if (globalOverlays.above.length > 0) {
    drawStageLayersPass(
      currentBeat,
      effectiveBeatDoc,
      palette,
      localSec,
      localProgress,
      [...globalOverlays.above].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)), false, null, false, false, undefined, globalSiblings
    );
  }

  const floodProgress = dualComp.floodProgress;

  // Flood Shape Morph transition overlay
  if (floodProgress > 0.01) {
    ctx.save();
    ctx.globalAlpha = clamp(floodProgress, 0, 0.92);
    ctx.fillStyle = palette.fgAccent;
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.5, Math.hypot(width, height) * floodProgress, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  applyPostFxToCtx(ctx, width, height, evalTimeSec, resolvePostFx(effectiveDocPostFx(doc), { toneMappingLook: doc.background.toneMappingLook }), doc.background.stageMood);
  // Phase 2b: watermark painted LAST (post-postFx) — glued on top, never blurred/washed.
  if (doc.watermark.enabled && doc.watermark.tier === 'free') {
    ctx.save();
    ctx.globalAlpha = clamp(doc.watermark.opacity, 0.2, 1);
    const watermark = watermarkInk(doc, currentBeat);
    const wmSrc = doc.brandKit.logos[watermark.logo] ?? doc.brandKit.logos[watermark.logo === 'white' ? 'black' : 'white'];
    const wmImg = wmSrc ? loadedImages.get(wmSrc) : undefined;
    const wmH = Math.max(13, Math.round(height * 0.026));
    const marginX = width * 0.042;
    const marginY = height * 0.032;

    if (wmImg && wmImg.width > 0 && wmImg.height > 0) {
      const wmW = wmH * (wmImg.width / wmImg.height);
      const wx = doc.watermark.position === 'bottomLeft' ? marginX : width - marginX - wmW;
      const wy = doc.watermark.position === 'topRight' ? marginY : height - marginY - wmH;
      ctx.drawImage(wmImg, wx, wy, wmW, wmH);
    } else {
      const wmFont = resolveStageFontStack(
        doc.typography.archetype,
        'display',
        doc.brandKit.customFontName
      ).fontFamily;
      ctx.fillStyle = watermark.color;
      ctx.font = `800 ${wmH}px ${wmFont}`;
      ctx.textBaseline = 'top';
      const tw = ctx.measureText('M2').width;
      const wx = doc.watermark.position === 'bottomLeft' ? marginX : width - marginX - tw;
      const wy = doc.watermark.position === 'topRight' ? marginY : height - marginY - wmH;
      ctx.fillText('M2', wx, wy);
    }
    ctx.restore();
  }
}

/**
 * Renders frame `frameIndex` with configurable 180° cinema shutter subframe accumulation
 * (`shutterSamples`: 1 = crisp fast, 4 / 8 / 12 = authentic 180° motion blur).
 */
export function renderMotionDocFrameWithShutter(params: {
  targetCtx: CanvasRenderingContext2D;
  scratchCanvas?: HTMLCanvasElement | null;
  scratchCtx?: CanvasRenderingContext2D | null;
  doc: MotionDoc;
  frameIndex: number;
  fps: number;
  width: number;
  height: number;
  shutterSamples: ShutterBlurSamples;
  threeRig?: OffscreenThreeExportRig | null;
  loadedImages?: Map<string, HTMLImageElement>;
  loadedVideos?: Map<string, HTMLVideoElement>;
  /** Phase 7 (C4a): forwarded to the subframe renderer (transparent WebM skips the opaque background). */
  skipBackground?: boolean;
  /** v0.16.03 Gate 13: forwarded to every subframe; beginFrame folds per output frame. */
  compositor25dTelemetry?: Compositor25dTelemetryAccumulator | null;
}): void {
  const {
    targetCtx,
    scratchCanvas,
    scratchCtx,
    doc,
    frameIndex,
    fps,
    width,
    height,
    shutterSamples,
    threeRig,
    loadedImages,
    loadedVideos,
    skipBackground = false,
    compositor25dTelemetry = null,
  } = params;
  compositor25dTelemetry?.beginFrame();

  const baseTimeSec = frameIndex / Math.max(1, fps);
  if (shutterSamples <= 1 || !scratchCanvas || !scratchCtx) {
    renderMotionDocSubframeToCtx({
      ctx: targetCtx,
      doc,
      timeSec: baseTimeSec,
      width,
      height,
      threeRig,
      loadedImages,
      loadedVideos,
      skipBackground,
      compositor25dTelemetry,
    });
    return;
  }

  // 180-degree shutter angle spans 0.5 * (1 / fps)
  const shutterWindowSec = 0.5 / Math.max(1, fps);
  targetCtx.clearRect(0, 0, width, height);

  for (let s = 0; s < shutterSamples; s++) {
    const subTimeSec = baseTimeSec + (s / shutterSamples) * shutterWindowSec;
    renderMotionDocSubframeToCtx({
      ctx: scratchCtx,
      doc,
      timeSec: subTimeSec,
      width,
      height,
      threeRig,
      loadedImages,
      loadedVideos,
      compositor25dTelemetry,
    });
    targetCtx.save();
    targetCtx.globalAlpha = 1 / (s + 1);
    targetCtx.drawImage(scratchCanvas, 0, 0, width, height);
    targetCtx.restore();
  }
}

export async function preloadDocImages(doc: MotionDoc): Promise<Map<string, HTMLImageElement>> {
  const urls = new Set<string>();
  if (doc.brandKit.customBgPhotoDataUrl) urls.add(doc.brandKit.customBgPhotoDataUrl);
  if (doc.brandKit.customLogoDataUrl) urls.add(doc.brandKit.customLogoDataUrl);
  if (doc.brandKit.logos.white) urls.add(doc.brandKit.logos.white);
  if (doc.brandKit.logos.gradient) urls.add(doc.brandKit.logos.gradient);
  // v0.17 PR1: persistent stage entity layers preload exactly like beat
  // layers (they render through the resolved beat on every export surface).
  const preloadLayers = [
    ...doc.beats.flatMap((beat) => beat.layers),
    ...(doc.stageEntities ?? []).map((entity) => entity.layer),
  ];
  for (const layer of preloadLayers) {
    if (layer.logoDataUrl) urls.add(layer.logoDataUrl);
    if (layer.kind === 'media' && (layer.mediaKind === 'image' || layer.mediaKind === 'gif') && layer.mediaUrl) {
      urls.add(layer.mediaUrl);
    }
    // Milestone B: direct live-asset frame URLs (sibling refs are covered by the media/logo passes above).
    if (layer.widgetData?.frameMediaUrl && layer.widgetData.frameMediaKind !== 'video') {
      urls.add(layer.widgetData.frameMediaUrl);
    }
  }
  for (const gLayer of doc.globalLayers ?? []) {
    if (gLayer.logoDataUrl) urls.add(gLayer.logoDataUrl);
    if (gLayer.kind === 'media' && (gLayer.mediaKind === 'image' || gLayer.mediaKind === 'gif') && gLayer.mediaUrl) {
      urls.add(gLayer.mediaUrl);
    }
  }

  const map = new Map<string, HTMLImageElement>();
  const isJsdomEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (typeof Image === 'undefined' || urls.size === 0 || isJsdomEnv) return map;

  await Promise.all(
    Array.from(urls).map(async (u) => {
      const img = await loadExportSafeImage(u);
      if (img) map.set(u, img);
    })
  );
  return map;
}

export async function preloadDocVideos(doc: MotionDoc): Promise<Map<string, HTMLVideoElement>> {
  const urls = new Set<string>();
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.kind === 'media' && layer.mediaKind === 'video' && layer.mediaUrl) urls.add(layer.mediaUrl);
      // Milestone B: direct live-asset frame video URLs.
      if (layer.widgetData?.frameMediaUrl && layer.widgetData.frameMediaKind === 'video') {
        urls.add(layer.widgetData.frameMediaUrl);
      }
    }
  }
  for (const gLayer of doc.globalLayers ?? []) {
    if (gLayer.kind === 'media' && gLayer.mediaKind === 'video' && gLayer.mediaUrl) urls.add(gLayer.mediaUrl);
  }
  const map = new Map<string, HTMLVideoElement>();
  if (urls.size === 0) return map;  await Promise.all(
    Array.from(urls).map(async (u) => {
      const video = await loadExportSafeVideo(u);
      if (video) map.set(u, video);
    })
  );
  return map;
}

export async function renderCanonicalBeatSnapshot(doc: MotionDoc, beatId: string, frameProgress = 0.55): Promise<{ dataUrl: string; beatId: string; frameProgress: number; timeSec: number; hash: string }> {
  // Pack v1 parity (v0.14.23; unified v0.14.29): snapshots hydrate assetRefs
  // through the single `hydrateDocForRender` entrypoint, exactly like Stage/Export.
  doc = hydrateDocForRender(doc, getInstalledPackRegistry(), { binariesForPack: getPackBinaries }).doc;
  const index = doc.beats.findIndex((beat) => beat.id === beatId);
  if (index < 0) throw new Error('The requested beat does not exist.');
  const beat = doc.beats[index]; const progress = Math.max(0, Math.min(0.9999, frameProgress));
  const dimensions = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
  const scale = 720 / Math.max(dimensions.width, dimensions.height);
  const width = Math.round(dimensions.width * scale); const height = Math.round(dimensions.height * scale);
  const relevant = { ...doc, beats: doc.beats.slice(Math.max(0, index - 1), index + 2) };
  await Promise.all(relevant.beats.flatMap((item) => item.layers).filter((layer) => layer.assembly3d === 'CustomGlb' && layer.glbDataUrl).map((layer) => preloadUserGlb(layer.glbDataUrl!)));
  await preloadParametricScripts(relevant); // v0.14.6: settle every script before Frame 0
  await Promise.all(relevant.beats.flatMap((item) => item.layers).filter(isSettleSwarmLayer).map((layer) => prepareSettleBake(layer.particleCount, layer.vectorSeed || 1)));
  takeWasmFallbackWarnings(); // drain: snapshot has no diagnostics channel; console.warn already fired.
  await ensureDocTypeFontsLoaded(doc);
  if (document.fonts?.ready) await document.fonts.ready;
  const images = await preloadDocImages(relevant);
  const requiredImages = relevant.beats.flatMap((item) => item.layers).filter((layer) => layer.kind === 'logo' && layer.logoDataUrl).map((layer) => layer.logoDataUrl!);
  if (doc.background.family === 'photo' && doc.brandKit.customBgPhotoDataUrl) requiredImages.push(doc.brandKit.customBgPhotoDataUrl);
  if (requiredImages.some((url) => !images.has(url))) throw new Error('An uploaded image is unavailable; an incomplete snapshot was not sent.');
  const needs3D = doc.background.family === 'threeWorld' || Boolean(doc.background.splatBackground) || doc.background.envPreset === 'physicalSky' || relevant.beats.some((beat) => beat.backgroundOverride?.enabled && (beat.backgroundOverride.family === 'threeWorld' || beat.backgroundOverride.envPreset === 'physicalSky')) || relevant.beats.some((item) => item.layers.some((layer) => layer.kind === 'model3d' || (layer.kind === 'rig_anchor' && layer.rig?.dimension === '3d') || Boolean(layer.cutoutRig)));
  const rig = needs3D ? new OffscreenThreeExportRig(width, height) : null;
  if (rig && !rig.available) { rig.dispose(); throw new Error('This browser cannot render the requested 3D snapshot. Structured facts are still available.'); }
  if (rig) await rig.prepareCutoutRigs(relevant);
  try {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Snapshot canvas is unavailable.');
    const timeSec = doc.beats.slice(0, index).reduce((sum, item) => sum + item.durationSec, 0) + beat.durationSec * progress;
    renderMotionDocSubframeToCtx({ ctx, doc, timeSec, width, height, threeRig: rig, loadedImages: images });
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dataUrl));
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return { dataUrl, beatId, frameProgress: progress, timeSec, hash };
  } finally { rig?.dispose(); releasePooledCanvases(); }
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Keep low-resolution drafts compact while preserving the existing HD/4K bitrate ladder. */
export function resolveVideoTargetBitrate(width: number, height: number): number {
  const pixels = width * height;
  if (pixels <= 150_000) return 700_000; // 240p
  if (pixels <= 450_000) return 2_500_000; // 480p
  if (pixels >= 3840 * 2160) return 38_000_000;
  if (pixels >= 2560 * 1440) return 22_000_000;
  if (pixels >= 1920 * 1080) return 12_000_000;
  return 7_500_000;
}

async function selectSupportedVideoCodec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<{ webCodecsCodec: string; muxerCodec: 'avc' | 'vp9' | 'av1' } | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return null;
  }

  const candidates: Array<{ webCodecsCodec: string; muxerCodec: 'avc' | 'vp9' | 'av1' }> = [
    { webCodecsCodec: 'avc1.640028', muxerCodec: 'avc' }, // H.264 High L4.0 (1080p)
    { webCodecsCodec: 'avc1.640033', muxerCodec: 'avc' }, // H.264 High L5.1 (1440p/4K)
    { webCodecsCodec: 'avc1.4d002a', muxerCodec: 'avc' }, // H.264 Main L4.2
    { webCodecsCodec: 'avc1.42001f', muxerCodec: 'avc' }, // H.264 Baseline
    { webCodecsCodec: 'vp09.00.10.08', muxerCodec: 'vp9' }, // VP9 fallback in MP4 container
    { webCodecsCodec: 'av01.0.04M.08', muxerCodec: 'av1' }, // AV1 fallback in MP4 container
  ];

  for (const cand of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: cand.webCodecsCodec,
        width,
        height,
        framerate: fps,
        bitrate,
      });
      if (support.supported) {
        return cand;
      }
    } catch {
      // try next profile
    }
  }
  return null;
}

async function selectSupportedAudioCodec(): Promise<{
  webCodecsCodec: string;
  muxerCodec: 'aac' | 'opus';
  bitrate: number;
} | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return null;
  }

  const candidates: Array<{ webCodecsCodec: string; muxerCodec: 'aac' | 'opus'; bitrate: number }> = [
    { webCodecsCodec: 'mp4a.40.2', muxerCodec: 'aac', bitrate: 192_000 },
    { webCodecsCodec: 'opus', muxerCodec: 'opus', bitrate: 160_000 },
  ];

  for (const cand of candidates) {
    try {
      const support = await AudioEncoder.isConfigSupported({
        codec: cand.webCodecsCodec,
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: cand.bitrate,
      });
      if (support.supported) {
        return cand;
      }
    } catch {
      // try next codec
    }
  }
  return null;
}

/**
 * Primary Milestone 6 Deliverable Orchestrator:
 * Exports `.mp4` (WebCodecs + `mp4-muxer` H.264 + AAC/Opus, with automatic `MediaRecorder` fallback
 * on mobile browsers lacking WebCodecs), `.webm`, `.wav` (`48kHz` Master Audio), or `.zip` (PNG sequence + WAV).
 */
const FALLBACK_EXPORT_BYOK: ByokConfig = {
  providerId: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4.1-mini',
  apiKey: '',
  rememberKeyLocally: false,
};

export async function exportStudioDeliverable(
  options: VideoExportOptions
): Promise<VideoExportOutcome> {
  const startedAt = Date.now();
  let doc = sanitizeNarrationDoc(normalizeMotionDoc(options.doc, { preserveLocks: true })).doc;
  const tier = options.resolutionTier ?? doc.format.resolutionTier;
  const dims = resolvePixelDimensions(doc.format.aspectRatio, tier);
  // Enforce strict even pixel dimensions for H.264 / YUV420p compatibility
  const width = dims.width - (dims.width % 2);
  const height = dims.height - (dims.height % 2);
  const fps = doc.format.fps;
  const shutterSamples: ShutterBlurSamples = options.shutterSamples ?? 4;
  const includeAudio = options.includeAudio ?? true;
  const requestedFormat: VideoExportFormat = options.format ?? 'mp4';

  let durationSec = Math.max(0.5, computeEffectivePlaybackDurationSec(doc, options.preserveBeatIds ? new Set(options.preserveBeatIds) : undefined));
  let totalFrames = Math.max(1, Math.round(durationSec * fps));

  const slug =
    doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'm2m-film';

  const warnings: string[] = [];
  const fixedTiming = new Set(options.preserveBeatIds ?? []);

  try {
    // 0. If Voiceover is ON, guarantee EVERY scripted beat has a real, fresh 48kHz neural voice clip
    //    (e.g. when exporting a template right after flipping Voice ON or editing a beat's script!)
    const isRealBrowser =
      typeof window !== 'undefined' && !/jsdom/i.test(navigator.userAgent || '');

    if (includeAudio && doc.audio.voiceoverEnabled && isRealBrowser) {
      const needsNeuralVoSynthesis = remainingVoiceoverBeatIds(doc).length > 0;

      if (needsNeuralVoSynthesis) {
        options.onProgress?.({
          phase: 'preparing_audio',
          completedFrames: 0,
          totalFrames,
          percent: 2,
          message: 'Synthesizing Studio Neural voiceover clips for export...',
        });

        const batch = await requestAllBeatsTtsVoiceover({
          doc,
          byok: options.byok ?? FALLBACK_EXPORT_BYOK,
          autoSyncTiming: doc.audio.voiceAutoSyncEnabled !== false && !doc.constraints,
          fixedBeatIds: fixedTiming,
          allowBrowserFallback: false,
          onProgress: (done, total) => {
            options.onProgress?.({
              phase: 'preparing_audio',
              completedFrames: 0,
              totalFrames,
              percent: Math.min(5, 1 + Math.round((done / Math.max(1, total)) * 4)),
              message: `Synthesizing Studio Neural voiceover (${done}/${total} beats)...`,
            });
          },
        });

        if (batch.synthesizedCount > 0) {
          const merged = mergeAutoVoiceoverClips(doc, batch.doc, fixedTiming);
          if (merged.overflowedIndices.length) warnings.push(`Voiceover exceeded fixed beat duration on Beat(s) ${merged.overflowedIndices.join(', ')}; explicit timing was preserved and those clips were not applied.`);
          doc = normalizeMotionDoc(merged.doc, { preserveLocks: true });
          if (merged.appliedCount) options.onSyncedDoc?.(doc);
        } else {
          warnings.push(
            'Could not synthesize neural voiceover clips online; check network connection for voice export.'
          );
        }
      } else if (doc.audio.voiceAutoSyncEnabled !== false && !doc.constraints) {
        const before = doc;
        doc = normalizeMotionDoc(computeVoiceoverAutoSyncDoc(doc, fixedTiming), { preserveLocks: true });
        if (doc.beats.some((beat, index) => beat.durationSec !== before.beats[index]?.durationSec)) options.onSyncedDoc?.(doc);
      }
    }

    for (const [index, beat] of doc.beats.entries()) if (isBeatTimingFixed(doc, beat, fixedTiming) && (beat.voiceoverDurationSec ?? 0) + 0.1 > beat.durationSec) warnings.push(`Voiceover exceeds fixed beat ${index + 1} duration; explicit timing was preserved.`);
    durationSec = Math.max(0.5, computeEffectivePlaybackDurationSec(doc, fixedTiming));
    totalFrames = Math.max(1, Math.round(durationSec * fps));

    // 1. Prepare 48,000 Hz Master Audio Mix
    options.onProgress?.({
      phase: 'preparing_audio',
      completedFrames: 0,
      totalFrames,
      percent: 6,
      message: 'Mixing 48kHz stereo soundtrack, foley & voiceover...',
    });

    const masterMix = includeAudio
      ? await prepareExportMasterAudio(doc, fixedTiming)
      : renderMasterMixBuffer(
          {
            ...doc,
            audio: {
              ...doc.audio,
              sfxEnabled: false,
              soundPack: 'silent',
              musicEnabled: false,
              musicBed: 'none',
              customMusicDataUrl: '',
              openverseMusicUrl: '',
              voiceoverEnabled: false,
            },
          },
          { sampleRate: 48000, preserveBeatIds: fixedTiming }
        );

    // Lock video frame count to the exact master audio duration so voiceover is NEVER cut short!
    if (includeAudio && masterMix.durationSec > durationSec) {
      durationSec = masterMix.durationSec;
      totalFrames = Math.max(1, Math.round(durationSec * fps));
    }
    if (includeAudio) {
      registerDecodedAudioMix(doc, masterMix.left, masterMix.right, masterMix.sampleRate);
    }

    if (options.signal?.aborted) {
      return buildAbortedOutcome(width, height, fps, totalFrames, durationSec, startedAt, warnings);
    }

    // ─── DELIVERABLE A: STANDALONE 48kHz .WAV MASTER SOUNDTRACK ────────────
    if (requestedFormat === 'wav') {
      const wavBlob = encodeStereoWavBlob(masterMix.left, masterMix.right, masterMix.sampleRate);
      const elapsedMs = Math.max(1, Date.now() - startedAt);
      options.onProgress?.({
        phase: 'completed',
        completedFrames: totalFrames,
        totalFrames,
        percent: 100,
        message: '48kHz Stereo WAV Master ready!',
      });
      return {
        ok: true,
        blob: wavBlob,
        filename: `${slug}-48khz-master.wav`,
        mimeType: 'audio/wav',
        width,
        height,
        fps,
        totalFrames,
        durationSec,
        elapsedMs,
        encoderLabel: '48kHz 16-bit PCM Stereo WAV',
        diagnostic: {
          at: Date.now(),
          kind: 'mp4_export',
          fps,
          resolution: `${width}x${height}`,
          durationMs: elapsedMs,
          worstAudioOffsetMs: masterMix.worstSyncOffsetMs,
          encoderUsed: 'wasm-fallback',
          warnings,
        },
      };
    }

    /* v0.16.03 Gate 13: 2.5D compositor telemetry for the mp4_export diagnostic. */
    const compositor25dTelemetry = new Compositor25dTelemetryAccumulator();
    const compositor25dSnapshot = () => compositor25dTelemetry.snapshot(peekCompositor25dPool()?.stats().gpuTextureMemMB ?? 0);

    await ensureDocTypeFontsLoaded(doc);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1200)),
        ]);
      } catch {
        // Ignore font readiness rejection in headless/sandboxed environments
      }
    }

    // Pack v1 parity (v0.14.23; unified v0.14.29): hydrate assetRefs (or
    // Smart Placeholders) once, before Frame 0 — identical pass as the live
    // Stage, and record the outcome in export diagnostics (never silent).
    const packHydration = hydrateDocForRender(doc, getInstalledPackRegistry(), { binariesForPack: getPackBinaries });
    doc = packHydration.doc;
    if (packHydration.missingRefs.length > 0) {
      warnings.push(
        `Pack hydration: ${packHydration.hydratedRefs.length} assetRef(s) hydrated, ${packHydration.missingRefs.length} unresolved (Smart Placeholders rendered): ${packHydration.missingRefs.join(', ')}`,
      );
    } else if (packHydration.hydratedRefs.length > 0) {
      warnings.push(`Pack hydration: ${packHydration.hydratedRefs.length} assetRef(s) hydrated from installed packs.`);
    }
    // v0.15.02: pre-flight actor-path lint over the HYDRATED doc — Pack
    // environment colliders (setGroup3dParts floors/solids) and Pack actor
    // capsules are evaluated exactly as rendered, never silently dropped.
    const actorHits = lintDocActorCollisions(doc);
    if (actorHits.length > 0) {
      warnings.push(`Actor collisions: ${actorHits.length} contact(s) pre-flighted against hydrated geometry (full entries in Project JSON diagnostics.actorCollisions[]).`);
      for (const hit of actorHits.slice(0, 5)) {
        warnings.push(`  actor ${hit.layerId} (beat ${hit.beatId}) ${hit.modeApplied} vs ${hit.obstaclePartId ?? hit.obstacleLayerId ?? 'obstacle'}${hit.penetrationM > 0 ? ` penetration ${hit.penetrationM.toFixed(3)} m` : ''}`);
      }
    }
    await Promise.all([...new Set(doc.beats.flatMap((beat) => beat.layers).filter((layer) => layer.assembly3d === 'CustomGlb' && layer.glbDataUrl).map((layer) => layer.glbDataUrl!))].map(preloadUserGlb));
    await preloadParametricScripts(doc); // v0.14.6: settle every script before Frame 0
    await Promise.all(doc.beats.flatMap((beat) => beat.layers).filter(isSettleSwarmLayer).map((layer) => prepareSettleBake(layer.particleCount, layer.vectorSeed || 1)));
    warnings.push(...takeWasmFallbackWarnings(), ...takeShaderFailureWarnings());
    const loadedImages = await preloadDocImages(doc);
    const loadedVideos = await preloadDocVideos(doc);
    const any3D =
      doc.renderMode === '3dTactileClay' ||
      doc.renderMode === 'hybridCinema' ||
      doc.background.family === 'threeWorld' ||
      Boolean(doc.background.splatBackground) ||
      doc.background.envPreset === 'physicalSky' ||
      doc.beats.some((beat) => beat.backgroundOverride?.enabled && (beat.backgroundOverride.family === 'threeWorld' || beat.backgroundOverride.envPreset === 'physicalSky')) ||
      doc.beats.some((b) => b.layers.some((l) => l.kind === 'model3d' || (l.kind === 'rig_anchor' && l.rig?.dimension === '3d') || Boolean(l.cutoutRig)));

    const threeRig =
      any3D && typeof document !== 'undefined' ? new OffscreenThreeExportRig(width, height) : null;
    if (threeRig) await threeRig.attachSplatBackground(doc);
    if (threeRig) await threeRig.prepareCutoutRigs(doc);
    if (threeRig) await threeRig.prepareChar3dRigs(doc);
    // v0.12.12 Part 1.1: fold any non-fatal WASM fallback (splat/physics) into the
    // outcome diagnostics so `renderDiagnostics` carries the flight-recorder record.
    warnings.push(...takeWasmFallbackWarnings(), ...takeShaderFailureWarnings());

    try {
      // ─── DELIVERABLE B: LOSSLESS PNG SEQUENCE + WAV .ZIP ARCHIVE ─────────
      if (requestedFormat === 'png_zip') {
        const zip = new JSZip();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        const scratchCanvas = shutterSamples > 1 ? document.createElement('canvas') : null;
        if (scratchCanvas) {
          scratchCanvas.width = width;
          scratchCanvas.height = height;
        }
        const scratchCtx = scratchCanvas ? scratchCanvas.getContext('2d') : null;

        for (let f = 0; f < totalFrames; f++) {
          if (options.signal?.aborted) {
            return buildAbortedOutcome(width, height, fps, totalFrames, durationSec, startedAt, warnings);
          }
          if (ctx) {
            renderMotionDocFrameWithShutter({
              targetCtx: ctx,
              scratchCanvas,
              scratchCtx,
              doc,
              frameIndex: f,
              fps,
              width,
              height,
              shutterSamples,
              threeRig,
              loadedImages,
              loadedVideos,
              compositor25dTelemetry,
            });
async function canvasToPngBytes(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Uint8Array | null> {
  if ('convertToBlob' in canvas && typeof canvas.convertToBlob === 'function') {
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return new Uint8Array(await blob.arrayBuffer());
  }
  const htmlCanvas = canvas as HTMLCanvasElement;
  if (typeof htmlCanvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 150);
      try {
        htmlCanvas.toBlob((b) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(b);
          }
        }, 'image/png');
      } catch {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      }
    });
    if (blob) return new Uint8Array(await blob.arrayBuffer());
  }
  const dataUrl = htmlCanvas.toDataURL('image/png');
  const idx = dataUrl.indexOf('base64,');
  if (idx < 0) return null;
  const bin = atob(dataUrl.slice(idx + 7));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

            const pngBytes = await canvasToPngBytes(canvas);
            if (pngBytes) {
              zip.file(`frames/frame_${String(f).padStart(5, '0')}.png`, pngBytes);
            }
          }
          if (f % 4 === 0 || f === totalFrames - 1) {
            options.onProgress?.({
              phase: 'rendering_frames',
              completedFrames: f + 1,
              totalFrames,
              percent: Math.round(10 + ((f + 1) / totalFrames) * 80),
              message: `Rendering PNG frame ${f + 1} / ${totalFrames} (${width}×${height})...`,
            });
            await yieldToBrowser();
          }
        }

        if (includeAudio) {
          const wavBytes = encodeStereoWavBytes(
            masterMix.left,
            masterMix.right,
            masterMix.sampleRate
          );
          zip.file('audio/master-48khz.wav', wavBytes);
        }
        zip.file(
          'manifest.json',
          JSON.stringify(
            {
              title: doc.title,
              width,
              height,
              fps,
              totalFrames,
              durationSec,
              shutterSamples,
              ffmpegHint: `ffmpeg -framerate ${fps} -i frames/frame_%05d.png -i audio/master-48khz.wav -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest ${slug}.mp4`,
            },
            null,
            2
          )
        );

        options.onProgress?.({
          phase: 'muxing',
          completedFrames: totalFrames,
          totalFrames,
          percent: 95,
          message: 'Packaging PNG sequence + 48kHz WAV into ZIP...',
        });
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        const elapsedMs = Math.max(1, Date.now() - startedAt);
        options.onProgress?.({
          phase: 'completed',
          completedFrames: totalFrames,
          totalFrames,
          percent: 100,
          message: 'PNG Frame Sequence + WAV ZIP complete!',
        });
        return {
          ok: true,
          blob: zipBlob,
          filename: `${slug}-${width}x${height}-${fps}fps-frames.zip`,
          mimeType: 'application/zip',
          width,
          height,
          fps,
          totalFrames,
          durationSec,
          elapsedMs,
          encoderLabel: 'Lossless PNG Sequence + 48kHz WAV (.zip)',
          diagnostic: {
            at: Date.now(),
            kind: 'mp4_export',
            fps,
            resolution: `${width}x${height}`,
            durationMs: elapsedMs,
            worstAudioOffsetMs: masterMix.worstSyncOffsetMs,
            compositor25d: compositor25dSnapshot(),
            encoderUsed: 'wasm-fallback',
            warnings,
          },
        };
      }

      // ─── DELIVERABLE C: WEBCODECS + MP4-MUXER REAL .MP4 EXPORT ───────────
      const targetBitrate = resolveVideoTargetBitrate(width, height);

      const selectedVideo =
        requestedFormat === 'mp4'
          ? await selectSupportedVideoCodec(width, height, fps, targetBitrate)
          : null;

      if (requestedFormat === 'mp4' && selectedVideo && typeof VideoFrame !== 'undefined') {
        const hasAudibleSignal = includeAudio && masterMix.peakLinear > 1e-5;
        const selectedAudio = hasAudibleSignal ? await selectSupportedAudioCodec() : null;
        if (hasAudibleSignal && !selectedAudio) {
          warnings.push('Browser lacked WebCodecs AAC/Opus AudioEncoder; exported video track only.');
        }

        const target = new ArrayBufferTarget();
        const muxer = new Muxer({
          target,
          video: {
            codec: selectedVideo.muxerCodec,
            width,
            height,
            frameRate: fps,
          },
          audio: selectedAudio
            ? {
                codec: selectedAudio.muxerCodec,
                sampleRate: 48000,
                numberOfChannels: 2,
              }
            : undefined,
          fastStart: 'in-memory',
          firstTimestampBehavior: 'offset',
        });

        let encoderError: Error | null = null;
        const videoEncoder = new VideoEncoder({
          output: (chunk, meta) => {
            muxer.addVideoChunk(chunk, meta);
          },
          error: (err) => {
            encoderError = err instanceof Error ? err : new Error(String(err));
          },
        });

        videoEncoder.configure({
          codec: selectedVideo.webCodecsCodec,
          width,
          height,
          bitrate: targetBitrate,
          framerate: fps,
        });

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Could not initialize 2D export canvas context.');

        const scratchCanvas = shutterSamples > 1 ? document.createElement('canvas') : null;
        if (scratchCanvas) {
          scratchCanvas.width = width;
          scratchCanvas.height = height;
        }
        const scratchCtx = scratchCanvas ? scratchCanvas.getContext('2d') : null;

        const frameDurationUs = Math.round(1_000_000 / fps);
        const frameTimesMs: number[] = [];

        for (let f = 0; f < totalFrames; f++) {
          if (options.signal?.aborted) {
            try {
              videoEncoder.close();
            } catch {
              // ignore
            }
            return buildAbortedOutcome(width, height, fps, totalFrames, durationSec, startedAt, warnings);
          }
          if (encoderError) throw encoderError;

          const frameT0 = performance.now();
          renderMotionDocFrameWithShutter({
            targetCtx: ctx,
            scratchCanvas,
            scratchCtx,
            doc,
            frameIndex: f,
            fps,
            width,
            height,
            shutterSamples,
            threeRig,
            loadedImages,
            loadedVideos,
            compositor25dTelemetry,
          });
          frameTimesMs.push(performance.now() - frameT0);

          const timestampUs = Math.round((f * 1_000_000) / fps);
          const vFrame = new VideoFrame(canvas, {
            timestamp: timestampUs,
            duration: frameDurationUs,
          });
          videoEncoder.encode(vFrame, { keyFrame: f % Math.max(1, fps) === 0 });
          vFrame.close();

          // Respect hardware encoder queue backpressure
          while (videoEncoder.encodeQueueSize > 8) {
            await yieldToBrowser();
          }

          if (f % 3 === 0 || f === totalFrames - 1) {
            options.onProgress?.({
              phase: 'rendering_frames',
              completedFrames: f + 1,
              totalFrames,
              percent: Math.round(8 + ((f + 1) / totalFrames) * 76),
              message: `Encoding .mp4 frame ${f + 1} / ${totalFrames} (${width}×${height} @ ${fps}fps)...`,
            });
            await yieldToBrowser();
          }
        }

        await videoEncoder.flush();
        videoEncoder.close();

        // Encode 48kHz Stereo Master Audio into MP4 container
        if (selectedAudio && typeof AudioData !== 'undefined') {
          options.onProgress?.({
            phase: 'encoding_audio',
            completedFrames: totalFrames,
            totalFrames,
            percent: 88,
            message: `Encoding 48kHz stereo ${selectedAudio.muxerCodec.toUpperCase()} audio track...`,
          });

          const audioEncoder = new AudioEncoder({
            output: (chunk, meta) => {
              muxer.addAudioChunk(chunk, meta);
            },
            error: (err) => {
              warnings.push(`AudioEncoder warning: ${err.message}`);
            },
          });

          audioEncoder.configure({
            codec: selectedAudio.webCodecsCodec,
            sampleRate: 48000,
            numberOfChannels: 2,
            bitrate: selectedAudio.bitrate,
          });

          const chunkFrames = 1024;
          const totalAudioSamples = Math.min(masterMix.left.length, masterMix.right.length);
          for (let offset = 0; offset < totalAudioSamples; offset += chunkFrames) {
            if (options.signal?.aborted) {
              try {
                audioEncoder.close();
              } catch {
                // ignore
              }
              return buildAbortedOutcome(width, height, fps, totalFrames, durationSec, startedAt, warnings);
            }
            const count = Math.min(chunkFrames, totalAudioSamples - offset);
            const planar = new Float32Array(count * 2);
            planar.set(masterMix.left.subarray(offset, offset + count), 0);
            planar.set(masterMix.right.subarray(offset, offset + count), count);

            const ad = new AudioData({
              format: 'f32-planar',
              sampleRate: 48000,
              numberOfFrames: count,
              numberOfChannels: 2,
              timestamp: Math.round((offset / 48000) * 1_000_000),
              data: planar,
            });
            audioEncoder.encode(ad);
            ad.close();

            while (audioEncoder.encodeQueueSize > 16) {
              if (options.signal?.aborted) break;
              await yieldToBrowser();
            }
          }

          await audioEncoder.flush();
          audioEncoder.close();
        }

        options.onProgress?.({
          phase: 'muxing',
          completedFrames: totalFrames,
          totalFrames,
          percent: 96,
          message: 'Finalizing Fast-Start ISO MP4 container...',
        });

        muxer.finalize();
        const mp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
        const elapsedMs = Math.max(1, Date.now() - startedAt);
        const frameProfile = summarizeFrameTimes(frameTimesMs, fps);
        if (frameProfile.overBudgetFrames > 0) {
          warnings.push(`Frame budget ${frameProfile.budgetMs} ms: ${frameProfile.overBudgetFrames} of ${frameProfile.frames} frames rendered slower (p95 ${frameProfile.p95Ms} ms).`);
        }

        options.onProgress?.({
          phase: 'completed',
          completedFrames: totalFrames,
          totalFrames,
          percent: 100,
          message: `Exported ${width}×${height} ${fps}fps .mp4 (${(mp4Blob.size / (1024 * 1024)).toFixed(2)} MB)!`,
        });

        return {
          ok: true,
          blob: mp4Blob,
          filename: `${slug}-${width}x${height}-${fps}fps.mp4`,
          mimeType: 'video/mp4',
          width,
          height,
          fps,
          totalFrames,
          durationSec,
          elapsedMs,
          frameProfile,
          encoderLabel: `WebCodecs ${selectedVideo.webCodecsCodec}${
            selectedAudio ? ` + ${selectedAudio.muxerCodec.toUpperCase()}` : ''
          } (mp4-muxer)`,
          diagnostic: {
            at: Date.now(),
            kind: 'mp4_export',
            fps,
            resolution: `${width}x${height}`,
            durationMs: elapsedMs,
            frameTimeMs: Number((elapsedMs / totalFrames).toFixed(2)),
            worstAudioOffsetMs: masterMix.worstSyncOffsetMs,
            compositor25d: compositor25dSnapshot(),
            encoderUsed: 'webcodecs-hw',
            warnings,
          },
        };
      }

      // ─── DELIVERABLE D: UNIVERSAL MEDIARECORDER (.WEBM / MOBILE FALLBACK) ─
      if (requestedFormat === 'mp4') {
        warnings.push('WebCodecs H.264 unavailable on this browser; used universal MediaRecorder stream fallback.');
      }
      return await exportViaMediaRecorderFallback({
        doc,
        format: requestedFormat,
        slug,
        width,
        height,
        fps,
        totalFrames,
        durationSec,
        shutterSamples,
        includeAudio,
        masterMix,
        threeRig,
        loadedImages,
        loadedVideos,
        startedAt,
        warnings,
        signal: options.signal,
        onProgress: options.onProgress,
      });
    } finally {
      threeRig?.dispose();
      releasePooledCanvases();
    }
  } catch (err) {
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      blob: null,
      filename: `${slug}.${requestedFormat === 'webm' ? 'webm' : 'mp4'}`,
      mimeType: requestedFormat === 'webm' ? 'video/webm' : 'video/mp4',
      width,
      height,
      fps,
      totalFrames,
      durationSec,
      elapsedMs,
      encoderLabel: 'Export Failed',
      error: msg,
      diagnostic: {
        at: Date.now(),
        kind: 'mp4_export',
        fps,
        resolution: `${width}x${height}`,
        durationMs: elapsedMs,
        warnings: [...warnings, msg],
      },
    };
  }
}

/** Explicit WebM never silently becomes MP4; MP4 may fall back to WebM on older browsers. */
export function selectMediaRecorderMime(format: 'mp4' | 'webm', isSupported: (mime: string) => boolean): string | undefined {
  const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm'];
  const candidates = format === 'webm' ? webm : ['video/mp4;codecs=avc1', 'video/mp4', ...webm];
  return candidates.find((mime) => { try { return isSupported(mime); } catch { return false; } });
}

async function exportViaMediaRecorderFallback(params: {
  doc: MotionDoc;
  format: 'mp4' | 'webm';
  slug: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationSec: number;
  shutterSamples: ShutterBlurSamples;
  includeAudio: boolean;
  masterMix: MasterMixResult;
  threeRig: OffscreenThreeExportRig | null;
  loadedImages: Map<string, HTMLImageElement>;
  loadedVideos?: Map<string, HTMLVideoElement>;
  startedAt: number;
  warnings: string[];
  signal?: AbortSignal;
  onProgress?: (p: VideoExportProgress) => void;
}): Promise<VideoExportOutcome> {
  const {
    doc,
    format,
    slug,
    width,
    height,
    fps,
    totalFrames,
    durationSec,
    shutterSamples,
    includeAudio,
    masterMix,
    threeRig,
    loadedImages,
    loadedVideos,
    startedAt,
    warnings,
    signal,
    onProgress,
  } = params;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Neither WebCodecs VideoEncoder nor MediaRecorder is available in this environment. Use PNG Sequence + WAV (.zip) export.'
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create 2D canvas context for MediaRecorder.');

  const scratchCanvas = shutterSamples > 1 ? document.createElement('canvas') : null;
  if (scratchCanvas) {
    scratchCanvas.width = width;
    scratchCanvas.height = height;
  }
  const scratchCtx = scratchCanvas ? scratchCanvas.getContext('2d') : null;

  const chosenMime = selectMediaRecorderMime(format, (mime) => MediaRecorder.isTypeSupported(mime)) ?? (format === 'mp4' ? 'video/webm' : undefined);
  if (!chosenMime) throw new Error('WebM recording is unavailable in this browser. Use MP4 or PNG Sequence + WAV (.zip) export.');

  const isMp4Container = chosenMime.startsWith('video/mp4');
  const ext = isMp4Container ? 'mp4' : 'webm';

  const stream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  if (includeAudio && masterMix.peakLinear > 1e-5 && typeof AudioContext !== 'undefined') {
    try {
      audioCtx = new AudioContext({ sampleRate: 48000 });
      const buf = audioCtx.createBuffer(2, masterMix.left.length, 48000);
      buf.getChannelData(0).set(masterMix.left);
      buf.getChannelData(1).set(masterMix.right);
      const dest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = buf;
      audioSource.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch {
      // video-only fallback
    }
  }

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType: chosenMime,
    videoBitsPerSecond: resolveVideoTargetBitrate(width, height),
  });
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stoppedPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: isMp4Container ? 'video/mp4' : 'video/webm' }));
    };
  });

  recorder.start(200);
  audioSource?.start(0);

  const recStart = performance.now();
  const frameTimesMs: number[] = [];
  let videoBlob: Blob;
  /* v0.16.03 Gate 13: 2.5D compositor telemetry for the mp4_export diagnostic. */
  const compositor25dTelemetry = new Compositor25dTelemetryAccumulator();
  const compositor25dSnapshot = () => compositor25dTelemetry.snapshot(peekCompositor25dPool()?.stats().gpuTextureMemMB ?? 0);

  try {
    for (let f = 0; f < totalFrames; f++) {
      if (signal?.aborted) {
        recorder.stop();
        return buildAbortedOutcome(width, height, fps, totalFrames, durationSec, startedAt, warnings);
      }

      const frameT0 = performance.now();
      renderMotionDocFrameWithShutter({
        targetCtx: ctx,
        scratchCanvas,
        scratchCtx,
        doc,
        frameIndex: f,
        fps,
        width,
        height,
        shutterSamples: Math.min(shutterSamples, 4) as ShutterBlurSamples,
        threeRig,
        loadedImages,
        loadedVideos,
        compositor25dTelemetry,
      });
      frameTimesMs.push(performance.now() - frameT0);

      onProgress?.({
        phase: 'rendering_frames',
        completedFrames: f + 1,
        totalFrames,
        percent: Math.round(10 + ((f + 1) / totalFrames) * 84),
        message: `Recording .${ext} stream frame ${f + 1} / ${totalFrames}...`,
      });

      const targetWallMs = ((f + 1) / fps) * 1000;
      const waitMs = Math.max(0, targetWallMs - (performance.now() - recStart));
      if (waitMs > 1) {
        await new Promise((r) => setTimeout(r, waitMs));
      } else {
        await yieldToBrowser();
      }
    }

    recorder.stop();
    videoBlob = await stoppedPromise;
  } finally {
    try {
      audioSource?.stop();
      await audioCtx?.close();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((t) => t.stop());
  }
  const elapsedMs = Math.max(1, Date.now() - startedAt);
  onProgress?.({
    phase: 'completed',
    completedFrames: totalFrames,
    totalFrames,
    percent: 100,
    message: `Exported ${width}×${height} .${ext} video!`,
  });

  const frameProfile = summarizeFrameTimes(frameTimesMs, fps);
  if (frameProfile.overBudgetFrames > 0) {
    warnings.push(`Frame budget ${frameProfile.budgetMs} ms: ${frameProfile.overBudgetFrames} of ${frameProfile.frames} frames rendered slower (p95 ${frameProfile.p95Ms} ms).`);
  }

  return {
    ok: true,
    blob: videoBlob,
    filename: `${slug}-${width}x${height}-${fps}fps.${ext}`,
    mimeType: isMp4Container ? 'video/mp4' : 'video/webm',
    width,
    height,
    fps,
    totalFrames,
    durationSec,
    elapsedMs,
    frameProfile,
    encoderLabel: `MediaRecorder (${chosenMime})`,
    diagnostic: {
      at: Date.now(),
      kind: 'mp4_export',
      fps,
      resolution: `${width}x${height}`,
      durationMs: elapsedMs,
      worstAudioOffsetMs: masterMix.worstSyncOffsetMs,
      compositor25d: compositor25dSnapshot(),
      encoderUsed: 'wasm-fallback',
      warnings,
    },
  };
}

function buildAbortedOutcome(
  width: number,
  height: number,
  fps: number,
  totalFrames: number,
  durationSec: number,
  startedAt: number,
  warnings: string[]
): VideoExportOutcome {
  return {
    ok: false,
    aborted: true,
    blob: null,
    filename: '',
    mimeType: 'video/mp4',
    width,
    height,
    fps,
    totalFrames,
    durationSec,
    elapsedMs: Math.max(1, Date.now() - startedAt),
    encoderLabel: 'Cancelled',
    diagnostic: {
      at: Date.now(),
      kind: 'mp4_export',
      fps,
      resolution: `${width}x${height}`,
      durationMs: Math.max(1, Date.now() - startedAt),
      warnings: [...warnings, 'User cancelled export'],
    },
  };
}

/**
 * Triggers a browser file download for any exported Blob (`.mp4`, `.webm`, `.wav`, `.zip`).
 */
export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}
