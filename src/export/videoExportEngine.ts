import JSZip from 'jszip';
import { paintVectorCanvas, vectorPathLength } from '../vector/vectorRendering';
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
import { computeVoiceClipSignature } from '../audio/voiceCatalog';
import type { ByokConfig } from '../store/studioStore';
import { resolveStageFontStack } from '../fonts/fontRegistry';
import { estimateLayerBoxPct } from '../ops/lintMotionDoc';
import {
  clamp,
  easeInOutCubic,
  easeOutQuint,
  evaluateLayerEasingCurve,
  monotoneSpline,
  posterizeTime,
  springEval,
} from '../stage/physics';
import {
  resolveAccessibleStagePalette,
  resolveBeatEffectiveDoc,
  resolveHighlightMarker,
  type AccessibleStagePalette,
} from '../stage/stageContrast';
import { paintFullStageBackgroundToCanvas } from '../stage/StageBackgroundRenderer';
import { cameraFocusBlur, evaluateCameraMove, evaluateFocusDistance, focalVerticalFovDeg } from '../stage/cameraEvaluator';
import { evaluateParticles } from '../stage/particleEvaluator';
import { ensureMinContrast } from '../stage/stageContrast';
import { computeLayerEntranceTransform } from '../stage/StageViewport';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { buildDioramaAssemblyGroup, evaluateDioramaPose, preloadUserGlb, uploadedGlbState } from '../stage/three/dioramaAssemblies';
import { buildRigGroup3d, isRig3dLayer, poseRigGroup3d, rigLayerSignature } from '../stage/three/rigStage3d';
import { resolveRigDefinition, withRigColors } from '../ai/rigLibrary';
import { buildAndUpdateInstancedWorld } from '../stage/three/instancedWorlds3d';
import { getProceduralStudioEnvMap, resolveSilhouetteState } from '../stage/three/materials3d';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';
import { countdownParts, formatAnimatedNumber, formatCountdownParts } from '../stage/numericMotion';
import { sanitizeNarrationDoc } from '../ops/narrationIntegrity';
import {
  normalizeMotionDoc,
  resolvePixelDimensions,
  type BeatNode,
  type MotionDoc,
  type RenderDiagnosticEntry,
  type ResolutionTier,
  type StageLayer,
} from '../types/motionDoc';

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
export async function prepareExportMasterAudio(doc: MotionDoc): Promise<MasterMixResult> {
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
  });
}

/* ==========================================================================
   Offscreen Three.js WebGL2 Volumetric Export Rig (3D Clay, SDF, Text3D)
   ========================================================================== */

class OffscreenThreeExportRig {
  get available(): boolean { return Boolean(this.renderer); }
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private bgScene: THREE.Scene | null = null;
  private fgScene: THREE.Scene | null = null;
  private bgCamera: THREE.PerspectiveCamera | null = null;
  private fgCamera: THREE.PerspectiveCamera | null = null;
  private worldBgGroup: THREE.Group | null = null;
  private layersGroup: THREE.Group | null = null;
  private shadowFloor: THREE.Mesh | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private fillLight: THREE.HemisphereLight | null = null;
  private layerCache = new Map<string, { sig: string; group: THREE.Group }>();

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
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.autoClear = false;

      const aspect = Math.max(0.2, width / Math.max(1, height));
      const bgScene = new THREE.Scene();
      const bgCamera = new THREE.PerspectiveCamera(38, aspect, 0.1, 60);
      bgCamera.position.set(0, 0, 8.5);
      bgScene.add(new THREE.HemisphereLight('#FFFFFF', '#181B2C', 1.1));
      const worldBgGroup = new THREE.Group();
      bgScene.add(worldBgGroup);

      const fgScene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const envRT = pmrem.fromEquirectangular(getProceduralStudioEnvMap());
      fgScene.environment = envRT.texture;
      bgScene.environment = envRT.texture;
      pmrem.dispose();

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
      fgScene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#8FD7EF', 1.2);
      rimLight.position.set(-4.8, 2.8, -4.2);
      fgScene.add(rimLight);

      const shadowFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 24),
        new THREE.ShadowMaterial({ opacity: 0.18 })
      );
      shadowFloor.rotation.x = -Math.PI / 2;
      shadowFloor.position.y = -2.35;
      shadowFloor.receiveShadow = true;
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
    } = params;

    const aspect = this.fgCamera.aspect;
    const fov = 38 / Math.max(0.65, camZoom);
    this.bgCamera.fov = fov;
    this.bgCamera.updateProjectionMatrix();
    this.fgCamera.fov = fov;
    this.fgCamera.updateProjectionMatrix();

    const orbitRadius = 8.5;
    const pitchRad = THREE.MathUtils.degToRad(Math.max(-80, Math.min(80, camPitchDeg)));
    const yawRad = THREE.MathUtils.degToRad(camYawDeg);
    const rollRad = THREE.MathUtils.degToRad(camRollDeg);

    const camX = orbitRadius * Math.cos(pitchRad) * Math.sin(yawRad);
    const camY = orbitRadius * Math.sin(pitchRad);
    const camZ = orbitRadius * Math.cos(pitchRad) * Math.cos(yawRad);

    this.fgCamera.position.set(camX, camY, camZ);
    this.fgCamera.up.set(Math.sin(rollRad), Math.cos(rollRad), 0);
    this.fgCamera.lookAt(0, 0, 0);

    this.bgCamera.position.set(camX * 0.45, camY * 0.45, orbitRadius);
    this.bgCamera.lookAt(0, 0, -2.5);

    if (doc.background.lightingRig === 'macroKeyLight') {
      this.fillLight.intensity = 0.38;
      this.keyLight.intensity = 2.85;
      this.keyLight.position.set(1.6, 6.4, 5.2);
      this.rimLight.intensity = 1.55;
    } else {
      this.fillLight.intensity = 0.98;
      this.keyLight.intensity = 2.05;
      this.keyLight.position.set(1.8, 6.0, 5.6);
      this.rimLight.intensity = 1.15;
    }
    this.rimLight.color.set(palette.fgAccent2);

    const silState = resolveSilhouetteState(
      doc.background.flatSilhouetteMode,
      doc.background.silhouetteFlashAtPct ?? 0,
      localProgress
    );
    if (silState === 'flashNegative') {
      this.renderer.setClearColor('#FFFFFF', 0.94);
    } else if (silState === 'flatSilhouette') {
      this.renderer.setClearColor('#05060A', 0.92);
    } else {
      this.renderer.setClearColor('#000000', 0);
    }

    if (doc.background.family === 'threeWorld' && silState === 'normal') {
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
    const model3dLayers = beat.layers.filter((l) => l.kind === 'model3d');
    // Phase 8: procedural rig instances render through the same builder as Stage.
    const rigLayers = beat.layers.filter(isRig3dLayer);
    for (const layer of rigLayers) activeIds.add(layer.id);
    const frustumHalfH = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * orbitRadius;
    const frustumHalfW = frustumHalfH * aspect;

    this.shadowFloor.visible = model3dLayers.some((l) => l.castShadow3d) && silState === 'normal';
    (this.shadowFloor.material as THREE.ShadowMaterial).opacity = palette.isDarkStage ? 0.16 : 0.13;
    let minShadowBaseY = Infinity;
    let sumShadowX = 0;
    let shadowCount = 0;

    for (const rawLayer of model3dLayers) {
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers);
      activeIds.add(layer.id);
      const primaryColor =
        layer.colorTone === 'custom' && layer.customColor
          ? layer.customColor
          : layer.colorTone === 'secondary'
          ? palette.fgSecondary
          : palette.fgAccent;

      const assembly = layer.assembly3d ?? 'FocusCoreDome';
      const sig = [
        assembly,
        layer.material3d,
        primaryColor,
        palette.fgAccent2,
        layer.rimTint ?? '',
        layer.roughness3d,
        layer.metalness3d,
        layer.extrudeDepth,
        layer.bevelSize,
        layer.text3dContent ?? '',
        layer.glbDataUrl ?? '',
        uploadedGlbState(layer.glbDataUrl),
        layer.castShadow3d,
        layer.opacity.toFixed(2),
        silState,
      ].join('|');

      let entry = this.layerCache.get(layer.id);
      if (!entry || entry.sig !== sig) {
        if (entry) this.layersGroup.remove(entry.group);
        const built = buildDioramaAssemblyGroup({
          assembly,
          materialPreset: layer.material3d,
          primaryHex: primaryColor,
          secondaryHex: palette.fgAccent2,
          rimTintHex: layer.rimTint,
          roughness: layer.roughness3d,
          metalness: layer.metalness3d,
          castShadow: layer.castShadow3d,
          text3dContent: layer.text3dContent || layer.text || 'M2M 3D',
          glbDataUrl: layer.glbDataUrl,
          extrudeDepth: layer.extrudeDepth,
          bevelSize: layer.bevelSize,
          opacity: layer.opacity,
          silhouetteState: silState,
        });
        this.layersGroup.add(built);
        entry = { sig, group: built };
        this.layerCache.set(layer.id, entry);
      }

      let worldX = ((layer.x - 50) / 50) * frustumHalfW;
      let worldY = ((50 - layer.y) / 50) * frustumHalfH;
      const worldZ = (layer.z / 140) * 0.8;

      let entranceScaleMul = 1;
      let extraRotZDeg = 0;
      const dur = Math.max(0.12, layer.entranceDurationSec ?? 0.55);

      if (layer.entrance !== 'none' && layer.entrance !== 'marqueeScroll') {
        const tRel = localSec - (layer.delaySec ?? 0);
        if (tRel <= 0) {
          entranceScaleMul = 0.001;
        } else {
          const hasCustomEasing = Boolean(layer.easing && layer.easing !== 'auto');
          const sp = hasCustomEasing
            ? evaluateLayerEasingCurve(layer.easing, tRel, dur, true)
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
      const exitDur = Math.min(beat.durationSec * 0.48, Math.max(0.12, layer.exitDurationSec ?? 0.42));
      if (exitKind !== 'none' && beat.durationSec > exitDur + 0.15 && localSec > beat.durationSec - exitDur) {
        const eu = clamp((localSec - (beat.durationSec - exitDur)) / exitDur, 0, 1);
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

      entry.group.position.set(worldX, worldY, worldZ);
      const clampedLayerScale = Math.min(1.65, Math.max(0.35, layer.scale));
      const baseScale = Math.min(1.38, (layer.widthPct / 62) * clampedLayerScale * 0.86) * entranceScaleMul;
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      if (layer.castShadow3d) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }
      entry.group.rotation.set(
        THREE.MathUtils.degToRad(layer.rot3dX),
        THREE.MathUtils.degToRad(layer.rot3dY),
        THREE.MathUtils.degToRad(-(layer.rotationDeg + extraRotZDeg))
      );

      evaluateDioramaPose(
        entry.group,
        assembly,
        localSec,
        localProgress,
        layer.squashIntensity,
        layer.spinSpeed,
        true
      );
    }

    for (const rawLayer of rigLayers) {
      const layer = evaluateMotionLayer(rawLayer, localSec, beat.layers);
      const def = resolveRigDefinition(doc, layer.rig?.rigId ?? '');
      if (!def) continue;
      const colored = withRigColors(def, { body: layer.customColor && layer.colorTone === 'custom' ? layer.customColor : undefined });
      const sig = rigLayerSignature(colored, layer);
      let entry = this.layerCache.get(layer.id);
      if (!entry || entry.sig !== sig) {
        if (entry) this.layersGroup.remove(entry.group);
        const built = buildRigGroup3d(colored, layer.material3d);
        this.layersGroup.add(built);
        entry = { sig, group: built };
        this.layerCache.set(layer.id, entry);
      }
      const worldX = ((layer.x - 50) / 50) * frustumHalfW;
      const worldY = ((50 - layer.y) / 50) * frustumHalfH;
      entry.group.position.set(worldX, worldY, (layer.z / 140) * 0.8);
      const baseScale = Math.min(1.38, (layer.widthPct / 62) * Math.min(1.65, Math.max(0.35, layer.scale)) * 0.86);
      entry.group.scale.set(baseScale, baseScale * (layer.heightScale ?? 1), baseScale);
      entry.group.rotation.set(THREE.MathUtils.degToRad(layer.rot3dX), THREE.MathUtils.degToRad(layer.rot3dY), THREE.MathUtils.degToRad(-layer.rotationDeg));
      poseRigGroup3d(entry.group, colored, layer, localSec);
      if (layer.castShadow3d) {
        minShadowBaseY = Math.min(minShadowBaseY, worldY - Math.max(0.65, baseScale * 0.92));
        sumShadowX += worldX;
        shadowCount += 1;
      }
    }
    if (rigLayers.length) this.shadowFloor.visible = shadowCount > 0;

    if (shadowCount > 0 && Number.isFinite(minShadowBaseY)) {
      this.shadowFloor.position.set(sumShadowX / shadowCount, minShadowBaseY, 0);
    } else {
      this.shadowFloor.position.set(0, -2.35, 0);
    }

    for (const [id, entry] of this.layerCache.entries()) {
      if (!activeIds.has(id)) {
        this.layersGroup.remove(entry.group);
        this.layerCache.delete(id);
      }
    }

    this.renderer.clear(true, true, true);
    if (this.worldBgGroup.visible) {
      this.renderer.render(this.bgScene, this.bgCamera);
      this.renderer.clearDepth();
    }
    this.renderer.render(this.fgScene, this.fgCamera);
    return this.canvas;
  }

  dispose(): void {
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.layerCache.clear();
  }
}

/* ==========================================================================
   High-DPI 2D / 2.5D Canvas Frame Rasterizer
   ========================================================================== */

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

interface RichWordToken {
  text: string;
  accent: boolean;
  underline: boolean;
}

function tokenizeStyledLine(line: string): RichWordToken[] {
  const parts = line.split(/(\*[^*]+\*|~[^~]+~)/g).filter(Boolean);
  const words: RichWordToken[] = [];
  for (const part of parts) {
    const accent = part.startsWith('*') && part.endsWith('*') && part.length > 2;
    const underline = part.startsWith('~') && part.endsWith('~') && part.length > 2;
    const clean = accent || underline ? part.slice(1, -1) : part;
    const splitWords = clean.split(/(\s+)/).filter((s) => s.length > 0);
    for (const sw of splitWords) {
      words.push({ text: sw, accent, underline });
    }
  }
  return words;
}

function wrapRichLines(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number
): RichWordToken[][] {
  const explicitLines = rawText.split('/').map((s) => s.trim());
  const wrapped: RichWordToken[][] = [];

  for (const exp of explicitLines) {
    const tokens = tokenizeStyledLine(exp);
    let currentLine: RichWordToken[] = [];
    let currentWidth = 0;

    for (const tok of tokens) {
      if (/^\s+$/.test(tok.text) && currentLine.length === 0) continue;
      const w = ctx.measureText(tok.text).width;
      if (currentLine.length > 0 && currentWidth + w > maxWidth && !/^\s+$/.test(tok.text)) {
        while (currentLine.length > 0 && /^\s+$/.test(currentLine[currentLine.length - 1].text)) {
          currentLine.pop();
        }
        wrapped.push(currentLine);
        currentLine = [tok];
        currentWidth = w;
      } else {
        currentLine.push(tok);
        currentWidth += w;
      }
    }
    if (currentLine.length > 0) {
      while (currentLine.length > 0 && /^\s+$/.test(currentLine[currentLine.length - 1].text)) {
        currentLine.pop();
      }
      wrapped.push(currentLine);
    }
  }

  return wrapped.length > 0 ? wrapped : [[{ text: rawText, accent: false, underline: false }]];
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
  localTimeSec: number
): void {
  const kind = layer.widgetKind && layer.widgetKind !== 'none' ? layer.widgetKind : 'SparklineTrend';
  const defaults = getDefaultWidgetData(kind);
  const wd = layer.widgetData;
  const primaryText = wd?.primaryText ?? defaults.primaryText ?? '';
  const secondaryText = wd?.secondaryText ?? defaults.secondaryText ?? '';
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
  const hMul = clamp(layer.heightScale ?? 1, 0.45, 2.8) * vDensity;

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
  const eased = easeOutQuint(clamp(localProgress * 1.35, 0, 1));
  const spring = clamp(springEval(localTimeSec, { stiffness: 210, damping: 18 }), 0, 1.12);

  const isMinimal = (layer.cardChrome ?? 'glass') === 'minimal';
  const padX = isMinimal ? mu * 1.2 : mu * 2.8;
  const padY = isMinimal ? mu * 1.2 * hMul : mu * 2.5 * hMul;
  const radius = mu * (isLandscapeCanvas ? 2.3 : 2.8);
  const innerW = Math.max(32, bw - padX * 2);

  const titleFontPx = Math.max(9.5, baseFontPx * 0.76);
  const titleBlockH = layer.widgetTitle ? titleFontPx * 1.25 + mu * 1.5 : 0;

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
              ctx.fillStyle = active ? '#FFFFFF' : palette.fgSecondary;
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
            ctx.fillStyle = active ? '#FFFFFF' : palette.fgSecondary;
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

      case 'FocusSpotlight': {
        const gap = mu * 1.1 * hMul;
        let curH = 0;

        const secFontPx = Math.round(baseFontPx * 0.78);
        ctx.font = `500 ${secFontPx}px ${bodyFont}`;
        const secLines = secondaryText ? wrapPlainLines(ctx, secondaryText, innerW, 2) : [];
        if (secLines.length > 0) {
          if (paint) {
            ctx.save();
            ctx.globalAlpha *= 0.5;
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
          ctx.fillStyle = `${accent}1A`;
          ctx.strokeStyle = accent;
          ctx.lineWidth = Math.max(1.2, mu * 0.16);
          drawRoundedRect(ctx, startX, y + curH, innerW, pillH, mu * 1.4);
          ctx.fill();
          ctx.stroke();

          ctx.font = `700 ${priFontPx}px ${bodyFont}`;
          ctx.fillStyle = accent;
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          priLines.forEach((ln, li) => {
            ctx.fillText(ln, startX + boxPadX, y + curH + boxPadY + li * (priFontPx * 1.3));
          });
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
            ctx.fillStyle = isReply ? '#120E0B' : palette.fgPrimary;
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

          // Inner Gradient Screen Banner
          const scrX = startX + framePad;
          const scrY = urlY + urlBarH + mu * 1.1;
          const grad = ctx.createLinearGradient(scrX, scrY, scrX + frameInnerW, scrY + screenH);
          grad.addColorStop(0, `${accent}2E`);
          grad.addColorStop(1, `${accent2}1C`);
          ctx.fillStyle = grad;
          drawRoundedRect(ctx, scrX, scrY, frameInnerW, screenH, mu * 1.3);
          ctx.fill();

          ctx.font = `700 ${heroFontPx}px ${bodyFont}`;
          ctx.fillStyle = accent;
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

      case 'TimelineKeyframes': {
        const maxVal = values.length > 0 ? Math.max(...values) : 100;
        const minVal = values.length > 0 ? Math.min(...values) : 0;
        const isYearOrRawMetric = maxVal > 100;
        const rowFontPx = Math.round(baseFontPx * 0.76);
        const rowH = Math.max(rowFontPx * 1.45, mu * 2.2 * hMul);
        const rowGap = mu * 1.15 * hMul;
        const rows = items.slice(0, 5);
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
          const visCount = Math.max(2, Math.ceil(eased * coords.length));
          const shown = coords.slice(0, visCount);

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

          const grad = ctx.createLinearGradient(0, y, 0, y + chartH);
          grad.addColorStop(0, `${accent}4D`);
          grad.addColorStop(1, `${accent}00`);
          ctx.beginPath();
          shown.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
          ctx.lineTo(shown[shown.length - 1].x, y + chartH * 0.94);
          ctx.lineTo(shown[0].x, y + chartH * 0.94);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.beginPath();
          shown.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
          ctx.strokeStyle = accent;
          ctx.lineWidth = Math.max(2.2, mu * 0.44);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();

          const tip = shown[shown.length - 1];
          ctx.fillStyle = `${accent2}3D`;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, Math.max(6, mu * 1.15), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = accent2;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, Math.max(3.5, mu * 0.65), 0, Math.PI * 2);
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
        const chartH = mu * 11.5 * hMul;
        const capPx = Math.round(baseFontPx * 0.74);
        const hasBarLabels = items.length > 0;
        const hasFooter = Boolean(primaryText || secondaryText);
        const totalH =
          chartH +
          (hasBarLabels ? mu * 0.6 + capPx * 1.25 : 0) +
          (hasFooter ? mu * 0.9 + capPx * 1.3 : 0);

        if (paint) {
          const gap = innerW * 0.065;
          const barW = Math.max(8, (innerW - gap * (heights.length - 1)) / heights.length);
          heights.forEach((hPct, i) => {
            const norm = clamp(hPct, 5, 100) / 100;
            const bp = easeOutQuint(clamp((localProgress - i * 0.08) * 2.2, 0, 1));
            const bhPx = Math.max(6, chartH * norm * bp);
            const x = startX + i * (barW + gap);
            const byBar = y + chartH - bhPx;
            ctx.save();
            ctx.globalAlpha *= i === heights.length - 1 || (i === 0 && heights[0] >= heights[heights.length - 1]) ? 1 : 0.7;
            ctx.fillStyle =
              i === heights.length - 1 || (i === 0 && heights[0] > heights[heights.length - 1])
                ? accent
                : accent2;
            drawRoundedRect(ctx, x, byBar, barW, bhPx, mu * 0.9);
            ctx.fill();
            ctx.restore();

            if (hasBarLabels && items[i]) {
              ctx.font = `600 ${Math.max(8.5, Math.round(capPx * 0.88))}px ${monoFont}`;
              ctx.fillStyle = palette.fgSecondary;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
              const shortLbl = wrapPlainLines(ctx, items[i], barW + gap * 0.6, 1)[0] ?? items[i];
              ctx.fillText(shortLbl, x + barW * 0.5, y + chartH + mu * 0.55);
              ctx.textAlign = 'left';
            }
          });

          if (hasFooter) {
            const fy = y + chartH + (hasBarLabels ? mu * 0.6 + capPx * 1.25 : 0) + mu * 0.8;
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
          const locked = localProgress > 0.22;
          const iy = y + (rowH - iconD) * 0.5;
          ctx.fillStyle = `${accent}22`;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.5;
          drawRoundedRect(ctx, startX, iy, iconD, iconD, mu * 1.8);
          ctx.fill();
          ctx.stroke();

          ctx.font = `800 ${Math.round(baseFontPx * 1.05)}px ${bodyFont}`;
          ctx.fillStyle = accent;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(locked ? '✓' : '•', startX + iconD * 0.5, iy + iconD * 0.52);
          ctx.textAlign = 'left';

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
        const swW = mu * 8.6;
        const swH = mu * 4.8;
        const rowH = Math.max(swH + mu * 1.0 * hMul, baseFontPx * 1.8);
        if (paint) {
          const on = localProgress > 0.25;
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

          const knobR = (swH - mu * 1.1) * 0.5;
          const kx = on ? sx + swW - mu * 0.55 - knobR : sx + mu * 0.55 + knobR;
          ctx.beginPath();
          ctx.arc(kx, sy + swH * 0.5, knobR, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        }
        return rowH;
      }

      case 'BentoRevealGrid':
      case 'JitterGrid': {
        const cols = isWideCard && items.length >= 3 && items.length <= 4 ? items.length : 2;
        const rowsCount = Math.ceil(items.length / cols);
        const gap = mu * 1.15;
        const tileW = (innerW - gap * (cols - 1)) / cols;
        const tileH = mu * 4.8 * hMul;
        if (paint) {
          const tileFontPx = Math.round(baseFontPx * 0.84);
          items.forEach((tLabel, idx) => {
            const show = clamp((localProgress - idx * 0.1) * 3, 0, 1);
            if (show <= 0.02) return;
            const c = idx % cols;
            const r = Math.floor(idx / cols);
            const tx = startX + c * (tileW + gap);
            const ty = y + r * (tileH + gap);
            ctx.save();
            ctx.globalAlpha *= show;
            ctx.fillStyle = idx === 0 ? `${accent}24` : trackBg;
            ctx.strokeStyle = idx === 0 ? accent : 'transparent';
            ctx.lineWidth = 1;
            drawRoundedRect(ctx, tx, ty, tileW, tileH, mu * 1.4);
            ctx.fill();
            if (idx === 0) ctx.stroke();
            ctx.font = `700 ${tileFontPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgPrimary;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(tLabel, tx + tileW * 0.5, ty + tileH * 0.52, tileW - mu * 1.4);
            ctx.textAlign = 'left';
            ctx.restore();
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
              ctx.fillStyle = '#FFFFFF';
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

      case 'ClayDominoChain': {
        const dominoHeights = values.length > 0 ? values : [86, 86, 86, 86, 86];
        const stageH = mu * 11.5 * hMul;
        const capPx = Math.round(baseFontPx * 0.78);
        const totalH = stageH + (primaryText ? mu * 1.1 + capPx * 1.3 : 0);
        if (paint) {
          const domW = mu * 2.5;
          const step = innerW / dominoHeights.length;
          dominoHeights.forEach((hPct, idx) => {
            const dh = stageH * (clamp(hPct, 25, 100) / 100);
            const tipDeg = clamp((localProgress - idx * 0.12) * 3.2, 0, 1) * 34;
            const pivotX = startX + step * (idx + 0.5) + domW * 0.5;
            const pivotY = y + stageH;
            ctx.save();
            ctx.translate(pivotX, pivotY);
            ctx.rotate((tipDeg * Math.PI) / 180);
            ctx.fillStyle = idx % 2 === 0 ? accent : accent2;
            drawRoundedRect(ctx, -domW, -dh, domW, dh, mu * 1.0);
            ctx.fill();
            ctx.restore();
          });
          if (primaryText) {
            ctx.font = `500 ${capPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgSecondary;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(primaryText, startX + innerW * 0.5, y + stageH + mu * 1.0);
            ctx.textAlign = 'left';
          }
        }
        return totalH;
      }

      case 'ExpressiveClayOrb': {
        const d = mu * 10.5 * hMul;
        const lblPx = Math.round(baseFontPx * 0.84);
        const totalH = d + mu * 1.6 + (primaryText ? mu * 1.2 + lblPx * 1.3 : 0);
        if (paint) {
          const squash = 1 + Math.sin(localTimeSec * 4.5) * 0.08;
          const cxOrb = startX + innerW * 0.5;
          const cyOrb = y + mu * 0.8 + d * 0.5;
          ctx.save();
          ctx.translate(cxOrb, cyOrb);
          ctx.scale(squash, 2 - squash);
          const g = ctx.createRadialGradient(-d * 0.18, -d * 0.22, d * 0.04, 0, 0, d * 0.5);
          g.addColorStop(0, '#FFFFFFCC');
          g.addColorStop(0.55, accent);
          g.addColorStop(1, '#1E1038');
          ctx.beginPath();
          ctx.arc(0, 0, d * 0.5, 0, Math.PI * 2);
          ctx.fillStyle = g;
          ctx.fill();
          ctx.restore();
          if (primaryText) {
            ctx.font = `700 ${lblPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgPrimary;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(primaryText, cxOrb, y + mu * 0.8 + d + mu * 1.1);
            ctx.textAlign = 'left';
          }
        }
        return totalH;
      }

      case 'Text3DMonument': {
        const heroPx = Math.round(baseFontPx * 1.75);
        const subPx = Math.round(baseFontPx * 0.8);
        const totalH = heroPx * 1.35 + (secondaryText ? mu * 0.9 + subPx * 1.3 : 0);
        if (paint) {
          const cxM = startX + innerW * 0.5;
          const txt = primaryText || 'DEPTH 3D';
          ctx.font = `900 ${heroPx}px ${bodyFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          for (let d = 3; d >= 1; d--) {
            ctx.fillStyle = accent;
            ctx.fillText(txt, cxM + d * 1.3, y + d * 1.3);
          }
          ctx.fillStyle = palette.fgPrimary;
          ctx.fillText(txt, cxM, y);
          if (secondaryText) {
            ctx.font = `500 ${subPx}px ${bodyFont}`;
            ctx.fillStyle = palette.fgSecondary;
            ctx.fillText(secondaryText, cxM, y + heroPx * 1.35 + mu * 0.8);
          }
          ctx.textAlign = 'left';
        }
        return totalH;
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
      layer.cardChrome === 'solid'
        ? palette.isDarkStage
          ? '#151926'
          : '#FFFFFF'
        : palette.cardBg;
    drawRoundedRect(ctx, bx, by, bw, cardH, radius);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = palette.cardBorder;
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

export function renderMotionDocSubframeToCtx(params: {
  ctx: CanvasRenderingContext2D;
  doc: MotionDoc;
  timeSec: number;
  width: number;
  height: number;
  threeRig?: OffscreenThreeExportRig | null;
  loadedImages?: Map<string, HTMLImageElement>;
}): void {
  const { ctx, doc, width, height, threeRig = null, loadedImages = new Map() } = params;
  const evalTimeSec = posterizeTime(params.timeSec, doc.format.posterizeFps);

  const beatMidTimes: number[] = [];
  const pitches: number[] = [];
  const yaws: number[] = [];
  const rolls: number[] = [];
  const zooms: number[] = [];

  let accT = 0;
  let beatStart = 0;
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
      beatStart = accT;
    }
    accT += b.durationSec;
  }

  const localSec = clamp(evalTimeSec - beatStart, 0, currentBeat.durationSec);
  const localProgress = clamp(localSec / Math.max(0.1, currentBeat.durationSec), 0, 1);

  const effectiveBeatDoc = resolveBeatEffectiveDoc(doc, currentBeat);
  const palette = resolveAccessibleStagePalette(doc, currentBeat);
  const mu = Math.min(width, height) / 100;

  const camPitch = monotoneSpline(beatMidTimes, pitches, evalTimeSec);
  const camYaw = monotoneSpline(beatMidTimes, yaws, evalTimeSec);
  const camRoll = monotoneSpline(beatMidTimes, rolls, evalTimeSec);
  const camZoom = monotoneSpline(beatMidTimes, zooms, evalTimeSec);
  const camMoveFrame = evaluateCameraMove(currentBeat, localSec);
  const camFocus = cameraFocusBlur({ ...currentBeat, camera: { ...currentBeat.camera, focusDistance: evaluateFocusDistance(currentBeat, localSec) } });

  // 1. Background Pass (1:1 WYSIWYG shared with StageBackgroundRenderer)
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

  // 2. Volumetric Three.js 3D Pass
  const hasVolumetric3D =
    effectiveBeatDoc.renderMode === '3dTactileClay' ||
    effectiveBeatDoc.renderMode === 'hybridCinema' ||
    effectiveBeatDoc.background.family === 'threeWorld' ||
    currentBeat.layers.some((l) => l.kind === 'model3d' || (l.kind === 'rig_anchor' && l.rig?.dimension === '3d'));

  if (hasVolumetric3D && threeRig) {
    const threeCanvas = threeRig.renderPass({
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
    });
    if (threeCanvas) {
      ctx.drawImage(threeCanvas, 0, 0, width, height);
    }
  }

  // 3. Beat Transition Container Transform
  const prevBeat = beatIndex > 0 ? doc.beats[beatIndex - 1] : null;
  const isLastBeat = beatIndex === doc.beats.length - 1;
  const incomingPreset = prevBeat ? prevBeat.transitionOut : null;
  const outgoingPreset = !isLastBeat || doc.format.seamlessLoop ? currentBeat.transitionOut : null;
  const win = Math.min(0.42, currentBeat.durationSec * 0.24);
  const enterU = incomingPreset ? clamp(localSec / Math.max(0.08, win), 0, 1) : 1;
  const exitU = outgoingPreset
    ? clamp((localSec - (currentBeat.durationSec - win)) / Math.max(0.08, win), 0, 1)
    : 0;

  let beatTxPct = camMoveFrame.txPct;
  let beatTyPct = camMoveFrame.tyPct;
  let beatScale = (!hasVolumetric3D && doc.renderMode === '2.5dSpatial' ? camZoom : 1) * camMoveFrame.scaleMul;
  let beatAlpha = 1;
  let floodProgress = 0;

  if (incomingPreset && enterU < 1) {
    const inv = 1 - easeInOutCubic(enterU);
    if (incomingPreset === 'whipPanDirectional') beatTxPct += inv * 55;
    else if (incomingPreset === 'verticalEditorialPush') beatTyPct += inv * 45;
    else if (incomingPreset === 'zPortalFlyThrough') beatScale *= 0.55 + 0.45 * (1 - inv);
    else if (incomingPreset === 'floodShapeMorph') floodProgress = Math.max(floodProgress, inv * 0.85);
    beatAlpha *= 1 - inv * 0.72;
  }
  if (outgoingPreset && exitU > 0) {
    const e = easeInOutCubic(exitU);
    if (outgoingPreset === 'whipPanDirectional') beatTxPct -= e * 55;
    else if (outgoingPreset === 'verticalEditorialPush') beatTyPct -= e * 45;
    else if (outgoingPreset === 'zPortalFlyThrough') beatScale *= 1 + e * 0.48;
    else if (outgoingPreset === 'floodShapeMorph') floodProgress = Math.max(floodProgress, e * 0.88);
    beatAlpha *= 1 - e * 0.78;
  }

  ctx.save();
  ctx.translate(width * 0.5 + (beatTxPct / 100) * width, height * 0.5 + (beatTyPct / 100) * height);
  ctx.scale(beatScale, beatScale);
  ctx.translate(-width * 0.5, -height * 0.5);
  ctx.globalAlpha *= clamp(beatAlpha, 0, 1);

  // 4. Foreground 2D Layers in Z-Order
  const particleBursts: Array<{ layer: StageLayer; cx: number; cy: number }> = [];
  const sortedLayers = [...currentBeat.layers]
    .filter((l) => l.kind !== 'model3d')
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

  for (const rawLayer of sortedLayers) {
    const childExitLayer: StageLayer =
      (!rawLayer.exitAnimation || rawLayer.exitAnimation === 'none') &&
      currentBeat.childExit &&
      currentBeat.childExit !== 'none'
        ? { ...rawLayer, exitAnimation: currentBeat.childExit }
        : rawLayer;
    const effectiveLayer: StageLayer = evaluateMotionLayer(childExitLayer, localSec, currentBeat.layers);

    const ent = computeLayerEntranceTransform(
      effectiveLayer,
      localSec,
      true,
      currentBeat.durationSec
    );
    if (ent.opacity <= 0.005) continue;

    const driftCurve =
      effectiveLayer.easing && effectiveLayer.easing !== 'auto'
        ? clamp(
            evaluateLayerEasingCurve(
              effectiveLayer.easing,
              localSec,
              Math.max(0.2, currentBeat.durationSec),
              false
            ),
            0,
            1.25
          )
        : localProgress;

    const driftDxPct = effectiveLayer.motionTarget ? effectiveLayer.motionTarget.dxPct * driftCurve : 0;
    const driftDyPct = effectiveLayer.motionTarget ? effectiveLayer.motionTarget.dyPct * driftCurve : 0;
    const driftScale = effectiveLayer.motionTarget ? 1 + effectiveLayer.motionTarget.dScale * driftCurve : 1;
    const driftRot = effectiveLayer.motionTarget ? effectiveLayer.motionTarget.dRotDeg * driftCurve : 0;

    const finalScale = effectiveLayer.scale * ent.scaleMul * driftScale;
    const finalRotDeg = effectiveLayer.rotationDeg + driftRot + ent.rotAddDeg;

    const box = estimateLayerBoxPct(effectiveLayer, doc.format.aspectRatio);
    const cx = ((effectiveLayer.x + driftDxPct) / 100) * width + ent.dxPx * (mu / 3.4);
    const cy = ((effectiveLayer.y + driftDyPct) / 100) * height + ent.dyPx * (mu / 3.4);
    if (effectiveLayer.particleBurst) particleBursts.push({ layer: effectiveLayer, cx, cy });
    const bw = Math.max(24, (effectiveLayer.widthPct / 100) * width);
    const bh = Math.max(18, (box.heightPct / 100) * height);

    ctx.save();
    ctx.globalAlpha *= clamp(ent.opacity, 0, 1);
    if (ent.blurPx > 0.35 && typeof ctx.filter === 'string') {
      ctx.filter = `blur(${(ent.blurPx * (mu / 3.8)).toFixed(1)}px)`;
    }
    ctx.translate(cx, cy);
    if (Math.abs(finalRotDeg) > 0.05) {
      ctx.rotate((finalRotDeg * Math.PI) / 180);
    }
    ctx.scale(finalScale, finalScale);

    if (ent.clipInsetPct > 0 && ent.clipInsetPct < 100) {
      const visRatio = 1 - ent.clipInsetPct / 100;
      ctx.beginPath();
      ctx.rect(-bw * 0.55, -bh * 0.55, bw * 1.1, bh * 1.1 * visRatio);
      ctx.clip();
    }

    const toneColor =
      effectiveLayer.colorTone === 'accent'
        ? palette.fgAccent
        : effectiveLayer.colorTone === 'secondary'
        ? palette.fgSecondary
        : effectiveLayer.colorTone === 'custom' && effectiveLayer.customColor
        ? ensureMinContrast(effectiveLayer.customColor, palette.bgBaseHex, 3.1)
        : palette.fgPrimary;

    if (effectiveLayer.kind === 'text') {
      const roleKind =
        effectiveLayer.textRole === 'monoLabel'
          ? 'mono'
          : effectiveLayer.textRole === 'subtitle' || effectiveLayer.textRole === 'caption'
          ? 'body'
          : 'display';
      const stack = resolveStageFontStack(
        effectiveBeatDoc.typography.archetype,
        roleKind,
        effectiveBeatDoc.brandKit.customFontName
      );
      const fontPx = Math.max(11, effectiveLayer.fontSizeMu * mu);
      ctx.font = `${effectiveLayer.fontWeight} ${Math.round(fontPx)}px ${stack.fontFamily}`;
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = stack.letterSpacing;
      }
      ctx.textBaseline = 'middle';

      let displayRaw = effectiveLayer.text || '';
      const tRelText = Math.max(0, localSec - (effectiveLayer.delaySec ?? 0));
      const inDurText = Math.max(0.2, effectiveLayer.entranceDurationSec ?? 0.65);

      if (effectiveLayer.entrance === 'typewriter') {
        const clean = displayRaw.replace(/[*~]/g, '');
        const cp = clamp(tRelText / inDurText, 0, 1);
        const shown = clean.slice(0, Math.floor(cp * clean.length));
        const cursor = cp < 0.995 ? '▍' : '';
        displayRaw = `${shown}${cursor ? `*${cursor}*` : ''}`;
      } else if (effectiveLayer.entrance === 'scrambleDecode') {
        const glyphs = '01#X∆%7K9Λ§';
        const clean = displayRaw.replace(/[*~]/g, '');
        const dp = clamp(tRelText / inDurText, 0, 1);
        const locked = Math.floor(dp * clean.length);
        const seed = Math.floor(localSec * 28);
        displayRaw = Array.from(clean)
          .map((ch, idx) => {
            if (ch === ' ' || ch === '/') return ch;
            if (idx < locked || dp >= 0.995) return ch;
            if (idx > locked + 7) return '';
            return glyphs[(idx * 7 + seed) % glyphs.length];
          })
          .join('');
      }

      const lines = wrapRichLines(ctx, displayRaw, bw);
      const lineH = fontPx * Number(stack.lineHeight) * clamp(effectiveLayer.heightScale ?? 1, 0.75, 1.65);
      const totalTextH = lines.length * lineH;
      let startY = -totalTextH * 0.5 + lineH * 0.5;

      // Highlight sweep marker backdrop (matches Stage): a translucent accent
      // TINT via the shared resolveHighlightMarker rule — never a near-opaque
      // ink bar, which read as a dark shadow under text in exported frames.
      if (effectiveLayer.entrance === 'highlightSweep') {
        const sweep = easeOutQuint(clamp(tRelText / inDurText, 0, 1));
        ctx.fillStyle = resolveHighlightMarker(palette).canvasFill;
        ctx.fillRect(-bw * 0.48, totalTextH * 0.06, bw * 0.96 * sweep, totalTextH * 0.4);
      }

      const allWordsCount = Math.max(1, lines.reduce((acc, ln) => acc + ln.length, 0));
      let globalWordIdx = 0;

      for (const ln of lines) {
        const lineWidths = ln.map((tok) => ctx.measureText(tok.text).width);
        const totalLineW = lineWidths.reduce((a, b) => a + b, 0);
        let curX =
          effectiveLayer.align === 'center'
            ? -totalLineW * 0.5
            : effectiveLayer.align === 'right'
            ? bw * 0.5 - totalLineW
            : -bw * 0.5;

        ln.forEach((tok, ti) => {
          const wIdx = globalWordIdx++;
          let wordAlpha = 1;
          let wordDy = 0;
          if (effectiveLayer.entrance === 'wordStagger' || effectiveLayer.entrance === 'letterWave') {
            const syncedStart = effectiveLayer.wordTimingsSec?.[wIdx];
            const wStart = syncedStart !== undefined ? syncedStart : (wIdx / allWordsCount) * (inDurText * 0.68);
            const wp = easeOutQuint(clamp((tRelText - wStart) / Math.max(0.16, inDurText * 0.42), 0, 1));
            wordAlpha = wp;
            wordDy = (1 - wp) * fontPx * 0.35;
          }

          ctx.save();
          ctx.globalAlpha *= wordAlpha;
          ctx.fillStyle = tok.accent ? palette.fgAccent : toneColor;
          ctx.fillText(tok.text, curX, startY + wordDy);
          if (tok.underline) {
            ctx.fillStyle = palette.fgAccent;
            ctx.fillRect(curX, startY + wordDy + fontPx * 0.44, lineWidths[ti], Math.max(1.5, fontPx * 0.08));
          }
          ctx.restore();
          curX += lineWidths[ti];
        });
        startY += lineH;
      }
      if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
      }
    } else if (effectiveLayer.kind === 'metric') {
      const valStr = effectiveLayer.metricValue || '94%';
      const displayVal = effectiveLayer.countUp
        ? formatAnimatedNumber(valStr, easeOutQuint(clamp(localProgress * 1.5, 0, 1)))
        : valStr;
      const statMonoFont = resolveStageFontStack(
        effectiveBeatDoc.typography.archetype,
        'mono',
        effectiveBeatDoc.brandKit.customFontName
      ).fontFamily;
      const statBodyFont = resolveStageFontStack(
        effectiveBeatDoc.typography.archetype,
        'body',
        effectiveBeatDoc.brandKit.customFontName
      ).fontFamily;
      const statPx = Math.max(16, effectiveLayer.fontSizeMu * mu);
      ctx.font = `800 ${Math.round(statPx)}px ${statMonoFont}`;
      ctx.fillStyle =
        effectiveLayer.colorTone === 'custom' && effectiveLayer.customColor
          ? effectiveLayer.customColor
          : palette.fgAccent;
      ctx.textAlign = effectiveLayer.align;
      ctx.textBaseline = 'middle';
      const anchorX =
        effectiveLayer.align === 'center' ? 0 : effectiveLayer.align === 'right' ? bw * 0.5 : -bw * 0.5;
      ctx.fillText(displayVal, anchorX, effectiveLayer.metricLabel ? -mu * 1.8 : 0);

      if (effectiveLayer.metricLabel) {
        ctx.font = `600 ${Math.max(10, Math.round(mu * 3.0))}px ${statBodyFont}`;
        ctx.fillStyle = palette.fgSecondary;
        ctx.fillText(effectiveLayer.metricLabel, anchorX, statPx * 0.52 + mu * 1.4);
      }
    } else if (effectiveLayer.kind === 'widget') {
      paintWidgetLayerCanvas(
        ctx,
        effectiveLayer,
        effectiveBeatDoc,
        palette,
        mu,
        bw,
        localProgress,
        localSec
      );
    } else if (effectiveLayer.kind === 'vector' || effectiveLayer.kind === 'rig_part') {
      const vectorLayer = resolveVectorSymbol(doc, effectiveLayer);
      // The Stage SVG has width:100% and derives its intrinsic height from viewBox.
      // Recreate that box here instead of using the generic safe-zone height estimate.
      const vectorViewBox = (vectorLayer.vectorViewBox ?? '0 0 100 100')
        .trim().split(/[ ,]+/).map(Number);
      const vectorAspect = vectorViewBox.length === 4 && vectorViewBox.every(Number.isFinite) && vectorViewBox[2] > 0 && vectorViewBox[3] > 0
        ? vectorViewBox[3] / vectorViewBox[2]
        : 1;
      paintVectorCanvas(ctx, vectorLayer, bw, bw * vectorAspect * vectorLayer.heightScale, localProgress, palette.fgAccent);
    } else if (effectiveLayer.kind === 'logo') {
      const url = effectiveLayer.logoDataUrl || effectiveBeatDoc.brandKit.customLogoDataUrl;
      const img = url ? loadedImages.get(url) : undefined;
      if (img && img.width > 0 && img.height > 0) {
        const ratio = img.width / img.height;
        const drawW = bw;
        const drawH = drawW / ratio;
        ctx.drawImage(img, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      }
    } else if (effectiveLayer.kind === 'shape') {
      const sk = effectiveLayer.shapeKind ?? 'pillLine';
      ctx.strokeStyle = toneColor;
      ctx.fillStyle = toneColor;
      ctx.lineWidth = Math.max(2, mu * 0.35);
      if (sk === 'pillLine') {
        drawRoundedRect(ctx, -bw * 0.5, -mu * 0.35, bw, mu * 0.7, mu * 0.35);
        ctx.fill();
      } else if (sk === 'circleOrb') {
        const r = Math.min(bw, bh) * 0.45;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        if (effectiveLayer.fillMode === 'outline') ctx.stroke();
        else ctx.fill();
      } else {
        drawRoundedRect(ctx, -bw * 0.5, -bh * 0.5, bw, bh, mu * 1.5);
        if (effectiveLayer.fillMode === 'solid') {
          ctx.globalAlpha *= 0.22;
          ctx.fill();
        } else {
          ctx.stroke();
        }
      }
    }

    ctx.restore();
  }

  // Particle bursts (Phase 7): same deterministic evaluator as the Stage.
  for (const burst of particleBursts) {
    const parts = evaluateParticles(burst.layer, localSec, [palette.fgAccent, palette.fgAccent2, '#FFFFFF']);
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

  // Optional Free-Tier M2 Corner Brand Mark (1:1 parity with StageViewport)
  if (doc.watermark.enabled) {
    ctx.save();
    ctx.globalAlpha = clamp(doc.watermark.opacity, 0.2, 1);
    const wmSrc = palette.isDarkStage ? doc.brandKit.logos.white : doc.brandKit.logos.gradient;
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
      ctx.fillStyle = palette.fgSecondary;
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
  } = params;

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
    });
    targetCtx.save();
    targetCtx.globalAlpha = 1 / (s + 1);
    targetCtx.drawImage(scratchCanvas, 0, 0, width, height);
    targetCtx.restore();
  }
}

async function preloadDocImages(doc: MotionDoc): Promise<Map<string, HTMLImageElement>> {
  const urls = new Set<string>();
  if (doc.brandKit.customBgPhotoDataUrl) urls.add(doc.brandKit.customBgPhotoDataUrl);
  if (doc.brandKit.customLogoDataUrl) urls.add(doc.brandKit.customLogoDataUrl);
  if (doc.brandKit.logos.white) urls.add(doc.brandKit.logos.white);
  if (doc.brandKit.logos.gradient) urls.add(doc.brandKit.logos.gradient);
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.logoDataUrl) urls.add(layer.logoDataUrl);
    }
  }

  const map = new Map<string, HTMLImageElement>();
  const isJsdomEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (typeof Image === 'undefined' || urls.size === 0 || isJsdomEnv) return map;

  await Promise.all(
    Array.from(urls).map(
      (u) =>
        new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };
          const timer = setTimeout(finish, 5000);
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            clearTimeout(timer);
            map.set(u, img);
            finish();
          };
          img.onerror = () => {
            clearTimeout(timer);
            finish();
          };
          img.src = u;
        })
    )
  );
  return map;
}

export async function renderCanonicalBeatSnapshot(doc: MotionDoc, beatId: string, frameProgress = 0.55): Promise<{ dataUrl: string; beatId: string; frameProgress: number; timeSec: number; hash: string }> {
  const index = doc.beats.findIndex((beat) => beat.id === beatId);
  if (index < 0) throw new Error('The requested beat does not exist.');
  const beat = doc.beats[index]; const progress = Math.max(0, Math.min(0.9999, frameProgress));
  const dimensions = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
  const scale = 720 / Math.max(dimensions.width, dimensions.height);
  const width = Math.round(dimensions.width * scale); const height = Math.round(dimensions.height * scale);
  const relevant = { ...doc, beats: doc.beats.slice(Math.max(0, index - 1), index + 2) };
  await Promise.all(relevant.beats.flatMap((item) => item.layers).filter((layer) => layer.assembly3d === 'CustomGlb' && layer.glbDataUrl).map((layer) => preloadUserGlb(layer.glbDataUrl!)));
  if (document.fonts?.ready) await document.fonts.ready;
  const images = await preloadDocImages(relevant);
  const requiredImages = relevant.beats.flatMap((item) => item.layers).filter((layer) => layer.kind === 'logo' && layer.logoDataUrl).map((layer) => layer.logoDataUrl!);
  if (doc.background.family === 'photo' && doc.brandKit.customBgPhotoDataUrl) requiredImages.push(doc.brandKit.customBgPhotoDataUrl);
  if (requiredImages.some((url) => !images.has(url))) throw new Error('An uploaded image is unavailable; an incomplete snapshot was not sent.');
  const needs3D = doc.background.family === 'threeWorld' || relevant.beats.some((item) => item.layers.some((layer) => layer.kind === 'model3d' || (layer.kind === 'rig_anchor' && layer.rig?.dimension === '3d')));
  const rig = needs3D ? new OffscreenThreeExportRig(width, height) : null;
  if (rig && !rig.available) { rig.dispose(); throw new Error('This browser cannot render the requested 3D snapshot. Structured facts are still available.'); }
  try {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Snapshot canvas is unavailable.');
    const timeSec = doc.beats.slice(0, index).reduce((sum, item) => sum + item.durationSec, 0) + beat.durationSec * progress;
    renderMotionDocSubframeToCtx({ ctx, doc, timeSec, width, height, threeRig: rig, loadedImages: images });
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dataUrl));
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return { dataUrl, beatId, frameProgress: progress, timeSec, hash };
  } finally { rig?.dispose(); }
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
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
  let doc = sanitizeNarrationDoc(normalizeMotionDoc(options.doc)).doc;
  const tier = options.resolutionTier ?? doc.format.resolutionTier;
  const dims = resolvePixelDimensions(doc.format.aspectRatio, tier);
  // Enforce strict even pixel dimensions for H.264 / YUV420p compatibility
  const width = dims.width - (dims.width % 2);
  const height = dims.height - (dims.height % 2);
  const fps = doc.format.fps;
  const shutterSamples: ShutterBlurSamples = options.shutterSamples ?? 4;
  const includeAudio = options.includeAudio ?? true;
  const requestedFormat: VideoExportFormat = options.format ?? 'mp4';

  let durationSec = Math.max(0.5, computeEffectivePlaybackDurationSec(doc));
  let totalFrames = Math.max(1, Math.round(durationSec * fps));

  const slug =
    doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'm2m-film';

  const warnings: string[] = [];

  try {
    // 0. If Voiceover is ON, guarantee EVERY scripted beat has a real, fresh 48kHz neural voice clip
    //    (e.g. when exporting a template right after flipping Voice ON or editing a beat's script!)
    const isRealBrowser =
      typeof window !== 'undefined' && !/jsdom/i.test(navigator.userAgent || '');

    if (includeAudio && doc.audio.voiceoverEnabled && isRealBrowser) {
      const needsNeuralVoSynthesis = doc.beats.some((b) => {
        const line = b.voiceoverLine?.trim() || '';
        if (!line) return false;
        if (!b.voiceoverAudioDataUrl) return true;
        // If user recorded/uploaded a custom mic clip (no `voiceoverClipSig`), preserve their mic recording!
        if (!b.voiceoverClipSig) return false;
        const expectedSig = computeVoiceClipSignature({
          voice: b.beatVoice || doc.audio.ttsVoice || 'onyx',
          rate: doc.audio.voiceRate ?? 1.0,
          pitch: doc.audio.voicePitch ?? 0,
          style: doc.audio.voiceStyle ?? 'natural',
          text: line,
        });
        return b.voiceoverClipSig !== expectedSig;
      });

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
          autoSyncTiming: doc.audio.voiceAutoSyncEnabled !== false,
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
          doc = normalizeMotionDoc(batch.doc);
          options.onSyncedDoc?.(doc);
        } else {
          warnings.push(
            'Could not synthesize neural voiceover clips online; check network connection for voice export.'
          );
        }
      } else if (doc.audio.voiceAutoSyncEnabled !== false) {
        doc = normalizeMotionDoc(computeVoiceoverAutoSyncDoc(doc));
      }
    }

    durationSec = Math.max(0.5, computeEffectivePlaybackDurationSec(doc));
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
      ? await prepareExportMasterAudio(doc)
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
          { sampleRate: 48000 }
        );

    // Lock video frame count to the exact master audio duration so voiceover is NEVER cut short!
    if (includeAudio && masterMix.durationSec > durationSec) {
      durationSec = masterMix.durationSec;
      totalFrames = Math.max(1, Math.round(durationSec * fps));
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

    await Promise.all([...new Set(doc.beats.flatMap((beat) => beat.layers).filter((layer) => layer.assembly3d === 'CustomGlb' && layer.glbDataUrl).map((layer) => layer.glbDataUrl!))].map(preloadUserGlb));
    const loadedImages = await preloadDocImages(doc);
    const any3D =
      doc.renderMode === '3dTactileClay' ||
      doc.renderMode === 'hybridCinema' ||
      doc.background.family === 'threeWorld' ||
      doc.beats.some((b) => b.layers.some((l) => l.kind === 'model3d' || (l.kind === 'rig_anchor' && l.rig?.dimension === '3d')));

    const threeRig =
      any3D && typeof document !== 'undefined' ? new OffscreenThreeExportRig(width, height) : null;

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
            });
            const dataUrl = canvas.toDataURL('image/png');
            const base64Idx = dataUrl.indexOf('base64,');
            if (base64Idx >= 0) {
              zip.file(
                `frames/frame_${String(f).padStart(5, '0')}.png`,
                dataUrl.slice(base64Idx + 7),
                { base64: true }
              );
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
            encoderUsed: 'wasm-fallback',
            warnings,
          },
        };
      }

      // ─── DELIVERABLE C: WEBCODECS + MP4-MUXER REAL .MP4 EXPORT ───────────
      const pixels = width * height;
      const targetBitrate =
        pixels >= 3840 * 2160
          ? 38_000_000
          : pixels >= 2560 * 1440
          ? 22_000_000
          : pixels >= 1920 * 1080
          ? 12_000_000
          : 7_500_000;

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
          });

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
        startedAt,
        warnings,
        signal: options.signal,
        onProgress: options.onProgress,
      });
    } finally {
      threeRig?.dispose();
    }
  } catch (err) {
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      blob: null,
      filename: `${slug}.mp4`,
      mimeType: 'video/mp4',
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

async function exportViaMediaRecorderFallback(params: {
  doc: MotionDoc;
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
  startedAt: number;
  warnings: string[];
  signal?: AbortSignal;
  onProgress?: (p: VideoExportProgress) => void;
}): Promise<VideoExportOutcome> {
  const {
    doc,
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

  const mimeCandidates = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime =
    mimeCandidates.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    }) || 'video/webm';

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
    videoBitsPerSecond: 10_000_000,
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
  for (let f = 0; f < totalFrames; f++) {
    if (signal?.aborted) {
      recorder.stop();
      audioSource?.stop();
      void audioCtx?.close();
      return buildAbortedOutcome(width, height, fps, totalFrames, durationSec, startedAt, warnings);
    }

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
    });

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
  try {
    audioSource?.stop();
    await audioCtx?.close();
  } catch {
    // ignore
  }

  const videoBlob = await stoppedPromise;
  const elapsedMs = Math.max(1, Date.now() - startedAt);
  onProgress?.({
    phase: 'completed',
    completedFrames: totalFrames,
    totalFrames,
    percent: 100,
    message: `Exported ${width}×${height} .${ext} video!`,
  });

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
    encoderLabel: `MediaRecorder (${chosenMime})`,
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
