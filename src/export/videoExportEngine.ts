import JSZip from 'jszip';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import * as THREE from 'three';
import { decodeAudioDataUrlToPcm } from '../audio/liveStudioAudioPlayer';
import { renderMasterMixBuffer, type MasterMixResult } from '../audio/musicAndMixEngine';
import {
  DEFAULT_CC0_CINEMA_WHOOSH,
  loadAndDecodeRealAudioClip,
  resolveCuratedCc0MusicLoop,
  resolveSndSpriteUrls,
  type DecodedStereoClip,
} from '../audio/openverseAudioClient';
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
  type AccessibleStagePalette,
} from '../stage/stageContrast';
import { computeLayerEntranceTransform } from '../stage/StageViewport';
import { buildDioramaAssemblyGroup, evaluateDioramaPose } from '../stage/three/dioramaAssemblies';
import { buildAndUpdateInstancedWorld } from '../stage/three/instancedWorlds3d';
import { getProceduralStudioEnvMap, resolveSilhouetteState } from '../stage/three/materials3d';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';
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

  if (isBrowserWithAudio && AudioCtxCtor) {
    const decodeCtx = new AudioCtxCtor(2, 4800, 48000);

    const hasExplicitLayerCues = doc.beats.some((b) =>
      b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
    );

    if (doc.audio.soundPack !== 'silent' || hasExplicitLayerCues) {
      const packToLoad = doc.audio.soundPack !== 'silent' ? doc.audio.soundPack : 'warmTactile';
      const spriteInfo = resolveSndSpriteUrls(packToLoad);
      if (spriteInfo) {
        spriteClip = await loadAndDecodeRealAudioClip(
          decodeCtx,
          spriteInfo.primaryUrl,
          spriteInfo.fallbackUrl
        );
      }
      if (doc.audio.soundPack !== 'silent') {
        const sfxUrl = doc.audio.customTransitionSfxUrl || DEFAULT_CC0_CINEMA_WHOOSH.url;
        transitionClip = await loadAndDecodeRealAudioClip(decodeCtx, sfxUrl);
      }
    }

    if (doc.audio.customMusicDataUrl) {
      const dec = await decodeAudioDataUrlToPcm(doc.audio.customMusicDataUrl);
      if (dec) {
        musicLeft = dec.left;
        musicRight = dec.right;
        musicSampleRate = 48000;
      }
    } else if (doc.audio.openverseMusicUrl) {
      const clip = await loadAndDecodeRealAudioClip(decodeCtx, doc.audio.openverseMusicUrl);
      if (clip) {
        musicLeft = clip.left;
        musicRight = clip.right;
        musicSampleRate = clip.sampleRate;
      }
    } else if (doc.audio.musicBed !== 'none') {
      const loop = resolveCuratedCc0MusicLoop(doc.audio.musicBed);
      if (loop) {
        const clip = await loadAndDecodeRealAudioClip(decodeCtx, loop.url);
        if (clip) {
          musicLeft = clip.left;
          musicRight = clip.right;
          musicSampleRate = clip.sampleRate;
        }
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
    const radius = 8.5 / Math.max(0.35, camZoom);
    const phi = THREE.MathUtils.degToRad(clamp(camPitchDeg, -82, 82));
    const theta = THREE.MathUtils.degToRad(-camYawDeg);
    const camX = radius * Math.cos(phi) * Math.sin(theta);
    const camY = radius * Math.sin(phi);
    const camZ = radius * Math.cos(phi) * Math.cos(theta);

    for (const cam of [this.bgCamera, this.fgCamera]) {
      cam.position.set(camX, camY, camZ);
      cam.up.set(0, 1, 0);
      cam.lookAt(0, 0, 0);
      if (Math.abs(camRollDeg) > 0.01) {
        cam.rotateZ(THREE.MathUtils.degToRad(camRollDeg));
      }
    }

    const counterMap: Record<string, string> = {
      brand: palette.fgAccent2,
      sky: '#8FD7EF',
      sand: '#F5DEC0',
      sage: '#9FE0C3',
    };
    const counterHex = counterMap[doc.background.counterLightTone] ?? palette.fgAccent2;
    this.rimLight.color.set(counterHex);
    this.keyLight.intensity = doc.background.lightingRig === 'macroKeyLight' ? 2.65 : 2.05;
    this.fillLight.intensity = doc.background.lightingRig === 'macroKeyLight' ? 0.68 : 1.05;
    this.shadowFloor.visible = doc.background.floorReflection;
    (this.shadowFloor.material as THREE.ShadowMaterial).opacity = palette.isDarkStage ? 0.32 : 0.16;

    const silState = resolveSilhouetteState(
      doc.background.flatSilhouetteMode,
      doc.background.silhouetteFlashAtPct,
      localProgress
    );

    if (doc.background.family === 'threeWorld') {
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
    const frustumHalfH = Math.tan(THREE.MathUtils.degToRad(this.fgCamera.fov * 0.5)) * 8.5;
    const frustumHalfW = frustumHalfH * aspect;

    for (const layer of model3dLayers) {
      activeIds.add(layer.id);
      const primaryColor =
        layer.colorTone === 'custom' && layer.customColor
          ? layer.customColor
          : layer.colorTone === 'secondary'
          ? palette.fgSecondary
          : layer.colorTone === 'primary'
          ? palette.fgPrimary
          : palette.fgAccent;

      const assembly = layer.assembly3d ?? 'SdfHardwarePod';
      const sig = [
        assembly,
        layer.material3d,
        primaryColor,
        palette.fgAccent2,
        layer.rimTint || counterHex,
        layer.roughness3d.toFixed(2),
        layer.metalness3d.toFixed(2),
        layer.text3dContent ?? '',
        layer.extrudeDepth.toFixed(2),
        layer.bevelSize.toFixed(2),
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
          rimTintHex: layer.rimTint || counterHex,
          roughness: layer.roughness3d,
          metalness: layer.metalness3d,
          castShadow: layer.castShadow3d,
          text3dContent: layer.text3dContent || layer.text || 'M2M 3D',
          glbDataUrl: layer.glbDataUrl,
          extrudeDepth: layer.extrudeDepth,
          bevelSize: layer.bevelSize,
          silhouetteState: silState,
        });
        this.layersGroup.add(built);
        entry = { sig, group: built };
        this.layerCache.set(layer.id, entry);
      }

      const normX = (layer.x - 50) / 50;
      const normY = (50 - layer.y) / 50;
      let worldX = normX * frustumHalfW * 0.78;
      let worldY = normY * frustumHalfH * 0.78;
      const worldZ = clamp((layer.z - 20) * 0.02, -1.6, 1.4);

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
        layer.spinSpeed,
        layer.squashIntensity
      );
    }

    for (const [id, entry] of this.layerCache.entries()) {
      if (!activeIds.has(id)) {
        this.layersGroup.remove(entry.group);
        this.layerCache.delete(id);
      }
    }

    this.renderer.clear();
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

function paintExportBackground(
  ctx: CanvasRenderingContext2D,
  doc: MotionDoc,
  palette: AccessibleStagePalette,
  timeSec: number,
  width: number,
  height: number,
  loadedImages: Map<string, HTMLImageElement>
): void {
  ctx.fillStyle = palette.bgBaseHex;
  ctx.fillRect(0, 0, width, height);

  // Custom Photo Background
  if (doc.background.family === 'photo' && doc.brandKit.customBgPhotoDataUrl) {
    const img = loadedImages.get(doc.brandKit.customBgPhotoDataUrl);
    if (img && img.width > 0 && img.height > 0) {
      const scale = Math.max(width / img.width, height / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
      ctx.fillStyle = palette.isDarkStage ? 'rgba(9, 11, 18, 0.52)' : 'rgba(246, 245, 240, 0.55)';
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Atmospheric radial spotlight / shader bloom
  const driftX = width * (0.5 + Math.sin(timeSec * 0.55) * 0.08);
  const driftY = height * (0.42 + Math.cos(timeSec * 0.45) * 0.06);
  const glow = ctx.createRadialGradient(
    driftX,
    driftY,
    width * 0.04,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  if (doc.background.family === 'shader') {
    glow.addColorStop(0, `${palette.fgAccent}44`);
    glow.addColorStop(0.45, `${palette.fgAccent2}22`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    glow.addColorStop(
      0,
      palette.isDarkStage ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.42)'
    );
    glow.addColorStop(1, 'rgba(0,0,0,0)');
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Architectural Grid / Hairline Ledger
  if (doc.background.family === 'grid') {
    ctx.save();
    ctx.strokeStyle = palette.gridStroke;
    ctx.lineWidth = Math.max(1, Math.min(width, height) / 900);
    const step = Math.max(28, Math.round(Math.min(width, height) / 14));
    if (doc.background.preset === 'concentricArcs') {
      for (let r = step; r < Math.max(width, height); r += step * 1.35) {
        ctx.beginPath();
        ctx.arc(width * 0.5, height * 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (doc.background.preset === 'dotMatrixMargin') {
      ctx.fillStyle = palette.gridStroke;
      for (let gx = step * 0.5; gx < width; gx += step) {
        for (let gy = step * 0.5; gy < height; gy += step) {
          ctx.fillRect(gx - 1, gy - 1, 2.2, 2.2);
        }
      }
    } else {
      for (let gx = step; gx < width; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = step; gy < height; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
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
        // Trim trailing whitespace on previous line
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

function paintWidgetLayerCanvas(
  ctx: CanvasRenderingContext2D,
  layer: StageLayer,
  doc: MotionDoc,
  palette: AccessibleStagePalette,
  mu: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  localProgress: number,
  localTimeSec: number
): void {
  const kind = layer.widgetKind && layer.widgetKind !== 'none' ? layer.widgetKind : 'SparklineTrend';
  const defaults = getDefaultWidgetData(kind);
  const wd = layer.widgetData ?? defaults;
  const primaryText = wd.primaryText ?? defaults.primaryText ?? '';
  const secondaryText = wd.secondaryText ?? defaults.secondaryText ?? '';
  const items = wd.items && wd.items.length > 0 ? wd.items : defaults.items ?? [];
  const values = wd.values && wd.values.length > 0 ? wd.values : defaults.values ?? [24, 52, 74, 92];

  const accent = layer.colorTone === 'custom' && layer.customColor ? layer.customColor : palette.fgAccent;
  const accent2 = palette.fgAccent2;
  const eased = easeOutQuint(clamp(localProgress * 1.35, 0, 1));
  const spring = clamp(springEval(localTimeSec, { stiffness: 210, damping: 18 }), 0, 1.1);
  const pad = mu * 2.4;
  const radius = mu * 2.6;

  // Card Shell
  if ((layer.cardChrome ?? 'glass') !== 'minimal') {
    ctx.save();
    ctx.fillStyle =
      layer.cardChrome === 'solid'
        ? palette.isDarkStage
          ? '#151926'
          : '#FFFFFF'
        : palette.cardBg;
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = Math.max(1, mu * 0.14);
    drawRoundedRect(ctx, bx, by, bw, bh, radius);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  let cursorY = by + pad;
  const innerX = bx + pad;
  const innerW = Math.max(24, bw - pad * 2);

  if (layer.widgetTitle) {
    ctx.fillStyle = palette.fgSecondary;
    ctx.font = `700 ${Math.max(10, Math.round(mu * 2.0))}px sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(layer.widgetTitle.toUpperCase(), innerX, cursorY, innerW);
    cursorY += mu * 3.1;
  }

  const bodyH = Math.max(24, by + bh - pad - cursorY);

  if (kind === 'SparklineTrend') {
    const pts = values.length >= 2 ? values : [18, 34, 29, 54, 62, 78, 86, 96];
    const minV = Math.min(...pts);
    const maxV = Math.max(...pts);
    const span = Math.max(1, maxV - minV);
    const chartH = Math.max(24, bodyH - mu * 3.4);
    const coords = pts.map((v, idx) => ({
      x: innerX + (idx / (pts.length - 1)) * innerW,
      y: cursorY + chartH - ((v - minV) / span) * (chartH * 0.82) - chartH * 0.08,
    }));

    const visCount = Math.max(2, Math.ceil(eased * coords.length));
    const shown = coords.slice(0, visCount);

    ctx.save();
    const grad = ctx.createLinearGradient(0, cursorY, 0, cursorY + chartH);
    grad.addColorStop(0, `${accent}55`);
    grad.addColorStop(1, `${accent}00`);
    ctx.beginPath();
    shown.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.lineTo(shown[shown.length - 1].x, cursorY + chartH);
    ctx.lineTo(shown[0].x, cursorY + chartH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    shown.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2, mu * 0.42);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    const tip = shown[shown.length - 1];
    ctx.fillStyle = accent2;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(3, mu * 0.65), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (primaryText || secondaryText) {
      const footY = by + bh - pad - mu * 2.1;
      ctx.font = `600 ${Math.max(10, Math.round(mu * 2.1))}px sans-serif`;
      ctx.fillStyle = palette.fgSecondary;
      ctx.textBaseline = 'top';
      ctx.fillText(primaryText, innerX, footY, innerW * 0.62);
      if (secondaryText) {
        ctx.fillStyle = accent;
        ctx.font = `700 ${Math.max(10, Math.round(mu * 2.2))}px monospace`;
        const sw = ctx.measureText(secondaryText).width;
        ctx.fillText(secondaryText, innerX + innerW - sw, footY);
      }
    }
    return;
  }

  if (kind === 'BarGrowth' || kind === 'StaggerBars') {
    const heights = values.length > 0 ? values : [38, 56, 48, 78, 96];
    const chartH = Math.max(24, bodyH - mu * 2.8);
    const gap = innerW * 0.06;
    const barW = Math.max(6, (innerW - gap * (heights.length - 1)) / heights.length);
    heights.forEach((hPct, i) => {
      const norm = clamp(hPct, 5, 100) / 100;
      const bp = easeOutQuint(clamp((localProgress - i * 0.08) * 2.2, 0, 1));
      const bhPx = Math.max(4, chartH * norm * bp);
      const x = innerX + i * (barW + gap);
      const y = cursorY + chartH - bhPx;
      ctx.fillStyle = i === heights.length - 1 ? accent : `${accent2}BB`;
      drawRoundedRect(ctx, x, y, barW, bhPx, mu * 0.8);
      ctx.fill();
    });
    if (primaryText) {
      ctx.fillStyle = palette.fgSecondary;
      ctx.font = `600 ${Math.max(10, Math.round(mu * 2.0))}px sans-serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(primaryText, innerX, by + bh - pad * 0.7, innerW);
    }
    return;
  }

  if (kind === 'CodeDiffWindow') {
    const dotR = Math.max(2.5, mu * 0.6);
    ['#F43F5E', '#F59E0B', '#10B981'].forEach((c, idx) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(innerX + dotR + idx * dotR * 3, cursorY + dotR, dotR, 0, Math.PI * 2);
      ctx.fill();
    });
    let ly = cursorY + dotR * 3.4;
    const rowH = Math.max(14, (bodyH - dotR * 3.4) / Math.max(1, items.length));
    items.slice(0, 5).forEach((rawLine, idx) => {
      const trimmed = rawLine.trim();
      const show = clamp((localProgress - idx * 0.14) * 3.2, 0, 1);
      if (show <= 0.02) return;
      const isRem = trimmed.startsWith('-');
      const isAdd = trimmed.startsWith('+');
      ctx.save();
      ctx.globalAlpha *= show;
      ctx.fillStyle = isRem
        ? 'rgba(244,63,94,0.16)'
        : isAdd
        ? 'rgba(16,185,129,0.18)'
        : palette.isDarkStage
        ? 'rgba(255,255,255,0.07)'
        : 'rgba(0,0,0,0.05)';
      drawRoundedRect(ctx, innerX, ly, innerW, Math.max(12, rowH - mu * 0.6), mu * 0.8);
      ctx.fill();
      ctx.fillStyle = isRem ? '#F43F5E' : isAdd ? '#10B981' : palette.fgPrimary;
      ctx.font = `600 ${Math.max(9.5, Math.round(mu * 1.95))}px monospace`;
      ctx.textBaseline = 'middle';
      ctx.fillText(trimmed, innerX + mu * 1.0, ly + (rowH - mu * 0.6) * 0.5, innerW - mu * 2);
      ctx.restore();
      ly += rowH;
    });
    return;
  }

  // Generic crisp adaptive step/chip/stat card renderer (ProcessFlow, LockSecurity, OdometerStat, BentoRevealGrid, etc.)
  const isLandscapeCanvas =
    doc.format.aspectRatio === '16:9' ||
    doc.format.aspectRatio === '4:3' ||
    doc.format.aspectRatio === '5:4';
  const isWide = isLandscapeCanvas && layer.widthPct >= 34;

  if (primaryText || secondaryText) {
    ctx.fillStyle = kind === 'OdometerStat' ? accent : palette.fgPrimary;
    ctx.font = `800 ${Math.max(12, Math.round(mu * (kind === 'OdometerStat' ? 4.8 : 2.55)))}px sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(primaryText, innerX, cursorY, innerW * (secondaryText ? 0.68 : 1));

    if (secondaryText) {
      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.max(10, Math.round(mu * 2.05))}px monospace`;
      const sw = Math.min(innerW * 0.32, ctx.measureText(secondaryText).width);
      ctx.fillText(secondaryText, innerX + innerW - sw, cursorY + mu * 0.3, innerW * 0.32);
    }
    cursorY += mu * (kind === 'OdometerStat' ? 5.6 : 3.4);
  }

  const shownItems = items.slice(0, 4);
  if (shownItems.length > 0 && cursorY < by + bh - pad * 0.6) {
    const remH = Math.max(18, by + bh - pad - cursorY);
    if (isWide && shownItems.length >= 2) {
      const gap = mu * 0.9;
      const colW = (innerW - gap * (shownItems.length - 1)) / shownItems.length;
      shownItems.forEach((st, idx) => {
        const active = spring > 0.2 && localProgress >= idx * (0.7 / shownItems.length);
        const cx = innerX + idx * (colW + gap);
        ctx.fillStyle = active
          ? `${accent}24`
          : palette.isDarkStage
          ? 'rgba(255,255,255,0.07)'
          : 'rgba(11,13,20,0.06)';
        ctx.strokeStyle = active ? accent : palette.cardBorder;
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, cx, cursorY, colW, remH, mu * 1.1);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = active ? palette.fgPrimary : palette.fgSecondary;
        ctx.font = `700 ${Math.max(9.5, Math.round(mu * 1.95))}px sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(`${idx + 1}. ${st}`, cx + mu * 0.9, cursorY + remH * 0.5, Math.max(16, colW - mu * 1.8));
      });
    } else {
      const rowGap = mu * 0.7;
      const rowH = Math.max(14, (remH - rowGap * (shownItems.length - 1)) / shownItems.length);
      shownItems.forEach((st, idx) => {
        const active = localProgress >= idx * (0.7 / shownItems.length);
        const ry = cursorY + idx * (rowH + rowGap);
        ctx.fillStyle = active
          ? `${accent}24`
          : palette.isDarkStage
          ? 'rgba(255,255,255,0.07)'
          : 'rgba(11,13,20,0.06)';
        ctx.strokeStyle = active ? accent : palette.cardBorder;
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, innerX, ry, innerW, rowH, mu * 1.0);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = active ? palette.fgPrimary : palette.fgSecondary;
        ctx.font = `700 ${Math.max(10, Math.round(mu * 2.0))}px sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(`${idx + 1}. ${st}`, innerX + mu * 1.2, ry + rowH * 0.5, innerW - mu * 2.4);
      });
    }
  }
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

  // 1. Background Pass
  paintExportBackground(ctx, effectiveBeatDoc, palette, evalTimeSec, width, height, loadedImages);

  // 2. Volumetric Three.js 3D Pass
  const hasVolumetric3D =
    effectiveBeatDoc.renderMode === '3dTactileClay' ||
    effectiveBeatDoc.renderMode === 'hybridCinema' ||
    effectiveBeatDoc.background.family === 'threeWorld' ||
    currentBeat.layers.some((l) => l.kind === 'model3d');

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
      camZoom,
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

  let beatTxPct = 0;
  let beatTyPct = 0;
  let beatScale = !hasVolumetric3D && doc.renderMode === '2.5dSpatial' ? camZoom : 1;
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
  const sortedLayers = [...currentBeat.layers]
    .filter((l) => l.kind !== 'model3d')
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

  for (const rawLayer of sortedLayers) {
    const effectiveLayer: StageLayer =
      (!rawLayer.exitAnimation || rawLayer.exitAnimation === 'none') &&
      currentBeat.childExit &&
      currentBeat.childExit !== 'none'
        ? { ...rawLayer, exitAnimation: currentBeat.childExit }
        : rawLayer;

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
        ? effectiveLayer.customColor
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

      // Highlight sweep marker backdrop
      if (effectiveLayer.entrance === 'highlightSweep') {
        const sweep = easeOutQuint(clamp(tRelText / inDurText, 0, 1));
        ctx.fillStyle = `${palette.fgAccent}38`;
        ctx.fillRect(-bw * 0.48, -totalTextH * 0.45, bw * 0.96 * sweep, totalTextH * 0.92);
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
            const wStart = (wIdx / allWordsCount) * (inDurText * 0.68);
            const wp = easeOutQuint(clamp((tRelText - wStart) / Math.max(0.16, inDurText * 0.42), 0, 1));
            wordAlpha = wp;
            wordDy = (1 - wp) * fontPx * 0.35;
          }

          ctx.save();
          ctx.globalAlpha *= wordAlpha;
          ctx.fillStyle = tok.accent ? palette.fgAccent : toneColor;
          ctx.fillText(tok.text, curX, startY + wordDy);
          if (tok.underline) {
            ctx.fillRect(curX, startY + wordDy + fontPx * 0.44, lineWidths[ti], Math.max(1.5, fontPx * 0.07));
          }
          ctx.restore();
          curX += lineWidths[ti];
        });
        startY += lineH;
      }
    } else if (effectiveLayer.kind === 'metric') {
      const valStr = effectiveLayer.metricValue || '94%';
      let displayVal = valStr;
      if (effectiveLayer.countUp) {
        const match = valStr.match(/^([+-]?)(\d+(?:\.\d+)?)(.*)$/);
        if (match) {
          const [, sign, numPart, suffix] = match;
          const target = parseFloat(numPart);
          const decimals = numPart.includes('.') ? numPart.split('.')[1].length : 0;
          const cur = target * easeOutQuint(clamp(localProgress * 1.5, 0, 1));
          displayVal = `${sign}${cur.toFixed(decimals)}${suffix}`;
        }
      }
      const statPx = Math.max(16, effectiveLayer.fontSizeMu * mu);
      ctx.font = `800 ${Math.round(statPx)}px monospace`;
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
        ctx.font = `600 ${Math.max(10, Math.round(mu * 3.0))}px sans-serif`;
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
        -bw * 0.5,
        -bh * 0.5,
        bw,
        bh,
        localProgress,
        localSec
      );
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

  // Optional Free-Tier M2 Corner Watermark
  if (doc.watermark.enabled) {
    ctx.save();
    ctx.globalAlpha = clamp(doc.watermark.opacity, 0.2, 1);
    const pad = mu * 2.8;
    const wx = doc.watermark.position === 'bottomLeft' ? pad : width - pad - mu * 6.5;
    const wy = doc.watermark.position === 'topRight' ? pad : height - pad - mu * 2.8;
    ctx.fillStyle = palette.fgSecondary;
    ctx.font = `800 ${Math.max(10, Math.round(mu * 2.2))}px sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText('M2', wx, wy);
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
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.logoDataUrl) urls.add(layer.logoDataUrl);
    }
  }

  const map = new Map<string, HTMLImageElement>();
  if (typeof Image === 'undefined' || urls.size === 0) return map;

  await Promise.all(
    Array.from(urls).map(
      (u) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            map.set(u, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = u;
        })
    )
  );
  return map;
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
export async function exportStudioDeliverable(
  options: VideoExportOptions
): Promise<VideoExportOutcome> {
  const startedAt = Date.now();
  const doc = normalizeMotionDoc(options.doc);
  const tier = options.resolutionTier ?? doc.format.resolutionTier;
  const dims = resolvePixelDimensions(doc.format.aspectRatio, tier);
  // Enforce strict even pixel dimensions for H.264 / YUV420p compatibility
  const width = dims.width - (dims.width % 2);
  const height = dims.height - (dims.height % 2);
  const fps = doc.format.fps;
  const durationSec = Math.max(0.5, doc.beats.reduce((acc, b) => acc + b.durationSec, 0));
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const shutterSamples: ShutterBlurSamples = options.shutterSamples ?? 4;
  const includeAudio = options.includeAudio ?? true;
  const requestedFormat: VideoExportFormat = options.format ?? 'mp4';

  const slug =
    doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'm2m-film';

  const warnings: string[] = [];

  try {
    // 1. Prepare 48,000 Hz Master Audio Mix
    options.onProgress?.({
      phase: 'preparing_audio',
      completedFrames: 0,
      totalFrames,
      percent: 4,
      message: 'Mixing 48kHz stereo soundtrack, foley & voiceover...',
    });

    const masterMix = includeAudio
      ? await prepareExportMasterAudio(doc)
      : renderMasterMixBuffer(
          {
            ...doc,
            audio: {
              ...doc.audio,
              soundPack: 'silent',
              musicBed: 'none',
              customMusicDataUrl: '',
              openverseMusicUrl: '',
              voiceoverEnabled: false,
            },
          },
          { sampleRate: 48000 }
        );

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

    const loadedImages = await preloadDocImages(doc);
    const any3D =
      doc.renderMode === '3dTactileClay' ||
      doc.renderMode === 'hybridCinema' ||
      doc.background.family === 'threeWorld' ||
      doc.beats.some((b) => b.layers.some((l) => l.kind === 'model3d'));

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
