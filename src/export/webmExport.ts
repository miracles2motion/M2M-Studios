/**
 * Phase 7 (C4a) — Transparent-alpha VP9 WebM deliverable.
 *
 * Drop M2M motion overlays straight into Premiere / DaVinci Resolve / Final
 * Cut / CapCut: frames render through the exact shared stage renderer with
 * the opaque stage background skipped (`skipBackground`), so empty areas
 * stay transparent, and the canvas stream is recorded as VP9 WebM.
 *
 * Capability contract (never silent failure):
 * - The WebCodecs probe (`VideoEncoder.isConfigSupported` with
 *   `vp09.00.10.08`, the same codec string the MP4 path falls back to) plus a
 *   `MediaRecorder` VP9-mime check must both pass. Otherwise the export
 *   resolves a typed `{ ok: false, error }` outcome naming the missing
 *   capability and pointing at PNG Sequence + WAV (.zip) instead of
 *   throwing into the void.
 *
 * Notes / approximations (kept explicit, no silent behavior):
 * - 180° shutter multi-sampling is forced to crisp 1× in alpha mode:
 *   subframe accumulation would smear the alpha channel.
 * - Film grain / vignette / overlay-FX post passes still run (they are part
 *   of the shared frame); only the opaque background fill is skipped.
 * - Whether a given browser's VP9 encoder preserves the alpha channel is a
 *   platform property — the outcome warning says to verify in the NLE.
 * - No doc-schema changes; progress/cancellation mirror `VideoExportOptions`.
 */
import { computeEffectivePlaybackDurationSec } from '../audio/eventsBus';
import { ensureDocTypeFontsLoaded } from '../fonts/fontRegistry';
import { sanitizeNarrationDoc } from '../ops/narrationIntegrity';
import { releasePooledCanvases } from '../stage/matteAdjustment';
import { isSettleSwarmLayer, prepareSettleBake } from '../stage/three/physicsSettle3d';
import { takeWasmFallbackWarnings } from '../stage/three/wasmFallback';
import { preloadUserGlb } from '../stage/three/uploadedGlb';
import { preloadParametricScripts } from '../parametric/sceneBridge';
import {
  normalizeMotionDoc,
  resolvePixelDimensions,
  type MotionDoc,
  type ResolutionTier,
} from '../types/motionDoc';
import {
  OffscreenThreeExportRig,
  prepareExportMasterAudio,
  preloadDocImages,
  preloadDocVideos,
  renderMotionDocFrameWithShutter,
  resolveVideoTargetBitrate,
  type ShutterBlurSamples,
  type VideoExportOutcome,
  type VideoExportProgress,
} from './videoExportEngine';

/** VP9 codec string probed via WebCodecs (same string the MP4 path falls back to). */
export const WEBM_ALPHA_CODEC = 'vp09.00.10.08';
/** Preferred VP9 WebM recorder mimes, most-capable first. */
export const WEBM_ALPHA_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp9',
  'video/webm',
] as const;

export type WebmAlphaSupport =
  | { supported: true; codec: string; mimeType: string }
  | { supported: false; reason: string };

export type WebmAlphaEncoderProbe = (config: {
  codec: string;
  width: number;
  height: number;
  bitrate: number;
  framerate: number;
}) => Promise<{ supported: boolean }>;

/**
 * Capability probe for transparent-alpha WebM. Both halves must pass:
 * WebCodecs VP9 encode support AND a recordable VP9 WebM mime. Accepts
 * injected fakes so the matrix is unit-testable headless.
 */
export async function detectWebmAlphaSupport(overrides?: {
  encoderProbe?: WebmAlphaEncoderProbe | null;
  mimeSupport?: (mimeType: string) => boolean;
}): Promise<WebmAlphaSupport> {
  const probe: WebmAlphaEncoderProbe | null =
    overrides && 'encoderProbe' in overrides
      ? (overrides.encoderProbe ?? null)
      : typeof VideoEncoder !== 'undefined' &&
        typeof VideoEncoder.isConfigSupported === 'function'
      ? (config) =>
          VideoEncoder.isConfigSupported(config).then((result) => ({
            supported: result.supported === true,
          }))
      : null;

  if (!probe) {
    return {
      supported: false,
      reason:
        'WebCodecs VideoEncoder is unavailable in this browser, so VP9 alpha support cannot be verified.',
    };
  }

  let encoderOk = false;
  try {
    const result = await probe({
      codec: WEBM_ALPHA_CODEC,
      width: 1280,
      height: 720,
      bitrate: 5_000_000,
      framerate: 30,
    });
    encoderOk = result?.supported === true;
  } catch {
    encoderOk = false;
  }
  if (!encoderOk) {
    return {
      supported: false,
      reason: `This browser's WebCodecs encoder does not support ${WEBM_ALPHA_CODEC} (VP9), so transparent-alpha WebM cannot be recorded here.`,
    };
  }

  const mimeSupport =
    overrides?.mimeSupport ??
    ((mimeType: string): boolean => {
      try {
        return (
          typeof MediaRecorder !== 'undefined' &&
          typeof MediaRecorder.isTypeSupported === 'function' &&
          MediaRecorder.isTypeSupported(mimeType)
        );
      } catch {
        return false;
      }
    });
  const mimeType = WEBM_ALPHA_MIME_CANDIDATES.find((candidate) => {
    try {
      return mimeSupport(candidate);
    } catch {
      return false;
    }
  });
  if (!mimeType) {
    return {
      supported: false,
      reason:
        'This browser cannot record VP9 WebM (no supported video/webm mime type on MediaRecorder).',
    };
  }
  return { supported: true, codec: WEBM_ALPHA_CODEC, mimeType };
}

/** Pure: alpha mode skips the opaque stage background fill. */
export function shouldPaintStageBackground(alpha: boolean): boolean {
  return !alpha;
}

export interface WebmAlphaFramePlan {
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  paintBackground: boolean;
  shutterSamples: ShutterBlurSamples;
  warnings: string[];
}

/** Pure: frame-plan math for the WebM path (even-pixel clamp included). */
export function planWebmAlphaFrames(args: {
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  alpha: boolean;
  shutterSamples?: ShutterBlurSamples;
}): WebmAlphaFramePlan {
  const fps = Number.isFinite(args.fps) && args.fps > 0 ? Math.floor(args.fps) : 30;
  const durationSec = Number.isFinite(args.durationSec) && args.durationSec > 0 ? args.durationSec : 0.5;
  const even = (v: number): number => {
    const floored = Math.max(2, Math.floor(Number.isFinite(v) ? v : 2));
    return floored - (floored % 2);
  };
  const warnings: string[] = [];
  let shutterSamples: ShutterBlurSamples = args.shutterSamples ?? 4;
  if (args.alpha && shutterSamples !== 1) {
    shutterSamples = 1;
    warnings.push(
      '180° shutter motion blur is disabled for transparent-alpha WebM (multi-sample accumulation would smear the alpha channel); rendering crisp 1× frames.'
    );
  }
  return {
    width: even(args.width),
    height: even(args.height),
    fps,
    totalFrames: Math.max(1, Math.round(durationSec * fps)),
    paintBackground: shouldPaintStageBackground(args.alpha),
    shutterSamples,
    warnings,
  };
}

export interface TransparentWebmOptions {
  doc: MotionDoc;
  preserveBeatIds?: readonly string[];
  resolutionTier?: ResolutionTier;
  /** Default true: skip the opaque background so empty areas stay transparent. */
  alpha?: boolean;
  shutterSamples?: ShutterBlurSamples;
  /** Default false: NLE overlays are usually silent; opt into the 48kHz mix. */
  includeAudio?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: VideoExportProgress) => void;
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'm2m-film'
  );
}

/**
 * Transparent-alpha (or opaque, with `alpha: false`) VP9 WebM export.
 * Resolves a typed outcome; unsupported browsers get `{ ok: false, error }`
 * with fallback guidance — never a silent failure, never a void throw.
 */
export async function exportTransparentWebm(
  options: TransparentWebmOptions
): Promise<VideoExportOutcome> {
  const startedAt = Date.now();
  const doc = sanitizeNarrationDoc(normalizeMotionDoc(options.doc, { preserveLocks: true })).doc;
  const tier = options.resolutionTier ?? doc.format.resolutionTier;
  const dims = resolvePixelDimensions(doc.format.aspectRatio, tier);
  const alpha = options.alpha ?? true;
  const durationSec = Math.max(0.5, computeEffectivePlaybackDurationSec(doc, options.preserveBeatIds ? new Set(options.preserveBeatIds) : undefined));
  const plan = planWebmAlphaFrames({
    durationSec,
    fps: doc.format.fps,
    width: dims.width,
    height: dims.height,
    alpha,
    shutterSamples: options.shutterSamples,
  });
  const { width, height, fps, totalFrames } = plan;
  const slug = slugify(doc.title);
  const warnings: string[] = [...plan.warnings];
  if (alpha) {
    warnings.push(
      'Stage background skipped: empty areas stay transparent for NLE overlays. Alpha preservation depends on this browser\u2019s VP9 encoder — verify transparency in your editor.'
    );
  }

  const fail = (error: string, label: string): VideoExportOutcome => ({
    ok: false,
    blob: null,
    filename: '',
    mimeType: 'video/webm',
    width,
    height,
    fps,
    totalFrames,
    durationSec,
    elapsedMs: Math.max(1, Date.now() - startedAt),
    encoderLabel: label,
    error,
    diagnostic: {
      at: Date.now(),
      kind: 'mp4_export',
      fps,
      resolution: `${width}x${height}`,
      durationMs: Math.max(1, Date.now() - startedAt),
      warnings: [...warnings, error],
    },
  });

  // Capability gate FIRST: headless/unsupported environments return the
  // typed error before touching canvas or media APIs.
  const support = await detectWebmAlphaSupport();
  if (!support.supported) {
    return fail(
      `${support.reason} Transparent-alpha WebM export is unavailable here — use PNG Sequence + WAV (.zip) for a transparency-safe frame workflow instead.`,
      'Transparent WebM (unsupported)'
    );
  }
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    return fail(
      'Transparent WebM export needs a browser with MediaRecorder and canvas captureStream.',
      'Transparent WebM (unsupported)'
    );
  }
  if (options.signal?.aborted) {
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    return {
      ok: false,
      aborted: true,
      blob: null,
      filename: '',
      mimeType: 'video/webm',
      width,
      height,
      fps,
      totalFrames,
      durationSec,
      elapsedMs,
      encoderLabel: 'Cancelled',
      diagnostic: {
        at: Date.now(),
        kind: 'mp4_export',
        fps,
        resolution: `${width}x${height}`,
        durationMs: elapsedMs,
        warnings: [...warnings, 'User cancelled WebM export'],
      },
    };
  }

  try {
    const includeAudio = options.includeAudio ?? false;
    const masterMix = includeAudio ? await prepareExportMasterAudio(doc, options.preserveBeatIds ? new Set(options.preserveBeatIds) : undefined) : null;

    await ensureDocTypeFontsLoaded(doc);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1200)),
        ]);
      } catch {
        // Ignore font-readiness rejection in sandboxed environments.
      }
    }

    await Promise.all(
      [...new Set(doc.beats.flatMap((beat) => beat.layers).filter((layer) => layer.assembly3d === 'CustomGlb' && layer.glbDataUrl).map((layer) => layer.glbDataUrl!))].map(preloadUserGlb)
    );
    await preloadParametricScripts(doc); // v0.14.6: settle every script before Frame 0
    await Promise.all(
      doc.beats.flatMap((beat) => beat.layers).filter(isSettleSwarmLayer).map((layer) => prepareSettleBake(layer.particleCount, layer.vectorSeed || 1))
    );
    const loadedImages = await preloadDocImages(doc);
    const loadedVideos = await preloadDocVideos(doc);
    const any3D =
      doc.renderMode === '3dTactileClay' ||
      doc.renderMode === 'hybridCinema' ||
      doc.background.family === 'threeWorld' ||
      Boolean(doc.background.splatBackground) ||
      doc.background.envPreset === 'physicalSky' ||
      doc.beats.some((beat) => beat.backgroundOverride?.enabled && beat.backgroundOverride.envPreset === 'physicalSky') ||
      doc.beats.some((b) => b.layers.some((l) => l.kind === 'model3d' || (l.kind === 'rig_anchor' && l.rig?.dimension === '3d')));
    const threeRig = any3D ? new OffscreenThreeExportRig(width, height) : null;
    if (threeRig) await threeRig.attachSplatBackground(doc);
    warnings.push(...takeWasmFallbackWarnings());

    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not create 2D canvas context for WebM export.');

      const scratchCanvas = plan.shutterSamples > 1 ? document.createElement('canvas') : null;
      if (scratchCanvas) {
        scratchCanvas.width = width;
        scratchCanvas.height = height;
      }
      const scratchCtx = scratchCanvas ? scratchCanvas.getContext('2d') : null;

      const stream = canvas.captureStream(fps);
      let audioCtx: AudioContext | null = null;
      let audioSource: AudioBufferSourceNode | null = null;
      if (masterMix && masterMix.peakLinear > 1e-5 && typeof AudioContext !== 'undefined') {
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
          warnings.push('Master audio could not be attached; recording silent WebM.');
        }
      }

      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: support.mimeType,
        videoBitsPerSecond: resolveVideoTargetBitrate(width, height),
      });
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      const stoppedPromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: 'video/webm' }));
        };
      });
      recorder.start(200);
      audioSource?.start(0);

      const recStart = performance.now();
      const frameTimesMs: number[] = [];
      let videoBlob: Blob;
      try {
        for (let f = 0; f < totalFrames; f++) {
          if (options.signal?.aborted) {
            try {
              recorder.stop();
            } catch {
              // ignore stop errors on abort
            }
            const elapsedMs = Math.max(1, Date.now() - startedAt);
            return {
              ok: false,
              aborted: true,
              blob: null,
              filename: '',
              mimeType: 'video/webm',
              width,
              height,
              fps,
              totalFrames,
              durationSec,
              elapsedMs,
              encoderLabel: 'Cancelled',
              diagnostic: {
                at: Date.now(),
                kind: 'mp4_export',
                fps,
                resolution: `${width}x${height}`,
                durationMs: elapsedMs,
                warnings: [...warnings, 'User cancelled WebM export'],
              },
            };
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
            shutterSamples: plan.shutterSamples,
            threeRig,
            loadedImages,
            loadedVideos,
            skipBackground: !plan.paintBackground,
          });
          frameTimesMs.push(performance.now() - frameT0);

          options.onProgress?.({
            phase: 'rendering_frames',
            completedFrames: f + 1,
            totalFrames,
            percent: Math.round(10 + ((f + 1) / totalFrames) * 84),
            message: `Recording ${alpha ? 'transparent-alpha ' : ''}.webm frame ${f + 1} / ${totalFrames}...`,
          });

          const targetWallMs = ((f + 1) / fps) * 1000;
          const waitMs = Math.max(0, targetWallMs - (performance.now() - recStart));
          if (waitMs > 1) {
            await new Promise((r) => setTimeout(r, waitMs));
          } else {
            await yieldToBrowser();
          }
        }
        try {
          recorder.stop();
        } catch {
          // ignore stop errors after a full render
        }
        videoBlob = await stoppedPromise;
      } finally {
        try {
          audioSource?.stop();
          await audioCtx?.close();
        } catch {
          // ignore audio teardown errors
        }
        stream.getTracks().forEach((t) => t.stop());
      }

      const elapsedMs = Math.max(1, Date.now() - startedAt);
      options.onProgress?.({
        phase: 'completed',
        completedFrames: totalFrames,
        totalFrames,
        percent: 100,
        message: `Exported ${width}x${height} ${alpha ? 'transparent-alpha ' : ''}.webm!`,
      });
      return {
        ok: true,
        blob: videoBlob,
        filename: `${slug}-${width}x${height}-${fps}fps${alpha ? '-alpha' : ''}.webm`,
        mimeType: 'video/webm',
        width,
        height,
        fps,
        totalFrames,
        durationSec,
        elapsedMs,
        encoderLabel: `MediaRecorder VP9${alpha ? ' alpha' : ''} (${support.mimeType})`,
        diagnostic: {
          at: Date.now(),
          kind: 'mp4_export',
          fps,
          resolution: `${width}x${height}`,
          durationMs: elapsedMs,
          frameTimeMs: frameTimesMs.length > 0 ? Number((frameTimesMs.reduce((a, b) => a + b, 0) / frameTimesMs.length).toFixed(2)) : undefined,
          encoderUsed: 'wasm-fallback',
          warnings,
        },
      };
    } finally {
      threeRig?.dispose();
      releasePooledCanvases();
    }
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err), 'WebM Export Failed');
  }
}
