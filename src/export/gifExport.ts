/**
 * Phase 7 (C4a) — Animated GIF deliverable (`gifenc`, MIT).
 *
 * Reuses the exact deterministic stage frame renderer shared with the MP4
 * export path (`renderMotionDocFrameWithShutter`), so preview/export parity
 * is structural: no duplicated evaluators. Each rendered RGBA frame is
 * perceptually quantized to a 256-color palette via `gifenc` and muxed into
 * a real GIF89a byte stream. The encoder core accepts raw RGBA arrays, so it
 * is unit-testable headless (no canvas required).
 *
 * GIFs are silent by design: audio/voiceover mixing is skipped entirely.
 * No doc-schema changes; progress/cancellation mirror `VideoExportOptions`.
 */
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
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
  preloadDocImages,
  preloadDocVideos,
  renderMotionDocFrameWithShutter,
  triggerBlobDownload,
  type VideoExportOutcome,
  type VideoExportProgress,
} from './videoExportEngine';
import { peekCompositor25dPool } from '../stage/compositor25d/Compositor25dPool';
import { Compositor25dTelemetryAccumulator } from './compositor25dTelemetry';

/** GIFs stay small: the long edge is clamped to this many pixels. */
export const GIF_MAX_EDGE_PX = 480;
/** GIF frame rate is capped — full 30/60 fps GIFs are enormous and janky. */
export const GIF_MAX_FPS = 15;
/** Single GIF frame in raw RGBA pixels (canvas-free, headless-testable). */
export interface GifRgbaFrame {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Pure: how many GIF frames a duration needs at `fps`.
 * Deterministic (no clock/random in frame math).
 */
export function planGifFrameCount(durationSec: number, fps: number): number {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0.5;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : GIF_MAX_FPS;
  return Math.max(1, Math.round(safeDur * safeFps));
}

/**
 * Pure: clamp the requested render fps to the GIF ceiling.
 * Returns the doc fps unchanged when it already fits.
 */
export function resolveGifFps(requestedFps: number, fpsCap = GIF_MAX_FPS): number {
  const cap = Number.isFinite(fpsCap) && fpsCap > 0 ? fpsCap : GIF_MAX_FPS;
  if (!Number.isFinite(requestedFps) || requestedFps <= 0) return Math.min(GIF_MAX_FPS, cap);
  return Math.max(1, Math.min(Math.floor(requestedFps), cap));
}

/**
 * Pure: clamp dimensions so the long edge fits `maxEdge` (default 480px),
 * preserving aspect ratio with even-pixel sides (GIF rows pack 2px cleanly
 * and this matches the export even-pixel convention).
 */
export function clampGifDimensions(
  width: number,
  height: number,
  maxEdge = GIF_MAX_EDGE_PX
): { width: number; height: number } {
  const w = Math.max(1, Math.floor(Number.isFinite(width) ? width : 2));
  const h = Math.max(1, Math.floor(Number.isFinite(height) ? height : 2));
  const edge = Number.isFinite(maxEdge) && maxEdge >= 2 ? Math.floor(maxEdge) : GIF_MAX_EDGE_PX;
  const long = Math.max(w, h);
  const even = (v: number): number => Math.max(2, Math.floor(v / 2) * 2);
  if (long <= edge) return { width: even(w), height: even(h) };
  const scale = edge / long;
  return { width: even(w * scale), height: even(h * scale) };
}

/**
 * Canvas-free GIF89a encoder core: quantizes each raw RGBA frame to a
 * 256-color perceptual palette and writes a looping GIF. Throws on empty
 * input (callers convert to a typed error outcome).
 */
export function encodeRgbaFramesToGif(
  frames: readonly GifRgbaFrame[],
  opts?: { fps?: number; repeat?: number; maxColors?: number }
): Uint8Array {
  if (!frames || frames.length === 0) {
    throw new Error('encodeRgbaFramesToGif: at least one RGBA frame is required.');
  }
  const fps = opts?.fps !== undefined ? resolveGifFps(opts.fps) : GIF_MAX_FPS;
  const delay = Math.max(20, Math.round(1000 / Math.max(1, fps)));
  const maxColors = opts?.maxColors !== undefined ? Math.max(2, Math.min(256, Math.floor(opts.maxColors))) : 256;
  const repeat = opts?.repeat !== undefined ? Math.max(0, Math.floor(opts.repeat)) : 0;
  const gif = GIFEncoder();
  frames.forEach((frame, i) => {
    if (!frame || !frame.data || frame.width < 1 || frame.height < 1) {
      throw new Error(`encodeRgbaFramesToGif: frame ${i} is empty or has invalid dimensions.`);
    }
    if (frame.data.length < frame.width * frame.height * 4) {
      throw new Error(`encodeRgbaFramesToGif: frame ${i} RGBA data is shorter than width*height*4.`);
    }
    const palette = quantize(frame.data, maxColors);
    const index = applyPalette(frame.data, palette);
    gif.writeFrame(index, frame.width, frame.height, {
      palette,
      delay,
      repeat: i === 0 ? repeat : -1,
    });
  });
  gif.finish();
  return gif.bytes();
}

export interface GifExportOptions {
  doc: MotionDoc;
  preserveBeatIds?: readonly string[];
  resolutionTier?: ResolutionTier;
  /** Long-edge clamp in px (default 480). */
  maxEdgePx?: number;
  /** Fps ceiling (default 15). */
  fpsCap?: number;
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
 * Full animated-GIF export: renders every frame through the shared stage
 * renderer, quantizes with `gifenc`, and returns a typed outcome (never
 * throws into the void — failures surface as `{ ok: false, error }`).
 */
export async function exportAnimatedGif(options: GifExportOptions): Promise<VideoExportOutcome> {
  const startedAt = Date.now();
  const doc = sanitizeNarrationDoc(normalizeMotionDoc(options.doc, { preserveLocks: true })).doc;
  const tier = options.resolutionTier ?? doc.format.resolutionTier;
  const profileDims = resolvePixelDimensions(doc.format.aspectRatio, tier);
  const { width, height } = clampGifDimensions(profileDims.width, profileDims.height, options.maxEdgePx);
  const fps = resolveGifFps(doc.format.fps, options.fpsCap);
  const durationSec = Math.max(0.5, computeEffectivePlaybackDurationSec(doc, options.preserveBeatIds ? new Set(options.preserveBeatIds) : undefined));
  const totalFrames = planGifFrameCount(durationSec, fps);
  const slug = slugify(doc.title);
  const warnings: string[] = [];
  if (fps < doc.format.fps) {
    warnings.push(
      `GIF frame rate capped at ${fps}fps (project runs ${doc.format.fps}fps) to keep the file small and smooth.`
    );
  }
  if (width !== profileDims.width || height !== profileDims.height) {
    warnings.push(
      `GIF resolution clamped to ${width}x${height} (project ${tier} is ${profileDims.width}x${profileDims.height}).`
    );
  }

  const fail = (error: string): VideoExportOutcome => ({
    ok: false,
    blob: null,
    filename: '',
    mimeType: 'image/gif',
    width,
    height,
    fps,
    totalFrames,
    durationSec,
    elapsedMs: Math.max(1, Date.now() - startedAt),
    encoderLabel: 'GIF Export Failed',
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

  try {
    if (typeof document === 'undefined') {
      return fail('Animated GIF export needs a browser canvas context.');
    }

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
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Could not initialize 2D canvas context for GIF export.');

      const gif = GIFEncoder();
      const delay = Math.max(20, Math.round(1000 / Math.max(1, fps)));
      const frameTimesMs: number[] = [];
      /* v0.16.03 Gate 13: 2.5D compositor telemetry for the mp4_export diagnostic. */
      const compositor25dTelemetry = new Compositor25dTelemetryAccumulator();
      const compositor25dSnapshot = () => compositor25dTelemetry.snapshot(peekCompositor25dPool()?.stats().gpuTextureMemMB ?? 0);

      for (let f = 0; f < totalFrames; f++) {
        if (options.signal?.aborted) {
          const elapsedMs = Math.max(1, Date.now() - startedAt);
          return {
            ok: false,
            aborted: true,
            blob: null,
            filename: '',
            mimeType: 'image/gif',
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
              compositor25d: compositor25dSnapshot(),
              warnings: [...warnings, 'User cancelled GIF export'],
            },
          };
        }

        const frameT0 = performance.now();
        // GIFs are opaque stills in motion: single-sample render (no shutter
        // accumulation) through the exact shared stage frame renderer.
        renderMotionDocFrameWithShutter({
          targetCtx: ctx,
          doc,
          frameIndex: f,
          fps,
          width,
          height,
          shutterSamples: 1,
          threeRig,
          loadedImages,
          loadedVideos,
          compositor25dTelemetry,
        });
        frameTimesMs.push(performance.now() - frameT0);

        let pixels: Uint8ClampedArray;
        try {
          pixels = ctx.getImageData(0, 0, width, height).data;
        } catch {
          throw new Error(
            'GIF frame pixels are unreadable (a cross-origin image or video tainted the canvas). Use same-origin or uploaded media.'
          );
        }
        const palette = quantize(pixels, 256);
        const index = applyPalette(pixels, palette);
        gif.writeFrame(index, width, height, { palette, delay, repeat: f === 0 ? 0 : -1 });

        options.onProgress?.({
          phase: 'rendering_frames',
          completedFrames: f + 1,
          totalFrames,
          percent: Math.round(8 + ((f + 1) / totalFrames) * 84),
          message: `Rendering GIF frame ${f + 1} / ${totalFrames} (${width}x${height} @ ${fps}fps)...`,
        });
        await yieldToBrowser();
      }

      gif.finish();
      const bytes = gif.bytes();
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/gif' });
      const elapsedMs = Math.max(1, Date.now() - startedAt);
      options.onProgress?.({
        phase: 'completed',
        completedFrames: totalFrames,
        totalFrames,
        percent: 100,
        message: `Exported ${width}x${height} ${fps}fps GIF (${(blob.size / 1024).toFixed(0)} KB)!`,
      });
      return {
        ok: true,
        blob,
        filename: `${slug}-${width}x${height}-${fps}fps.gif`,
        mimeType: 'image/gif',
        width,
        height,
        fps,
        totalFrames,
        durationSec,
        elapsedMs,
        encoderLabel: `gifenc perceptual 256-color GIF (loop, ${fps}fps)`,
        diagnostic: {
          at: Date.now(),
          kind: 'mp4_export',
          fps,
          resolution: `${width}x${height}`,
          durationMs: elapsedMs,
          frameTimeMs: Number((elapsedMs / totalFrames).toFixed(2)),
          compositor25d: compositor25dSnapshot(),
          encoderUsed: 'wasm-fallback',
          warnings,
        },
      };
    } finally {
      threeRig?.dispose();
      releasePooledCanvases();
    }
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/** Convenience: download a completed GIF outcome blob (mirrors other deliverables). */
export function triggerGifDownload(filename: string, blob: Blob): void {
  triggerBlobDownload(filename, blob);
}
