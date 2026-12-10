/**
 * Phase 7 (C4a) — Animated GIF + transparent-alpha WebM export coverage.
 *
 * GIF: pure frame-plan math (count from duration/fps, fps cap, dimension
 * clamping) plus a real `gifenc` encode of tiny synthetic RGBA frames that
 * must emit bytes starting with `GIF89a`. The encoder core takes raw RGBA
 * arrays so this runs headless (no canvas).
 *
 * WebM: capability-detection matrix with mocked probes, alpha frame-plan
 * (background skipped, shutter forced crisp), and the unsupported-codec path
 * resolving a typed `{ ok: false, error }` outcome instead of throwing.
 */
import { describe, expect, it } from 'vitest';
import {
  GIF_MAX_EDGE_PX,
  GIF_MAX_FPS,
  clampGifDimensions,
  encodeRgbaFramesToGif,
  planGifFrameCount,
  resolveGifFps,
  type GifRgbaFrame,
} from '../export/gifExport';
import {
  WEBM_ALPHA_CODEC,
  WEBM_ALPHA_MIME_CANDIDATES,
  detectWebmAlphaSupport,
  exportTransparentWebm,
  planWebmAlphaFrames,
  shouldPaintStageBackground,
} from '../export/webmExport';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const film = (durations: number[]): MotionDoc =>
  motionDocSchema.parse({
    title: 'Alpha Overlay',
    format: { aspectRatio: '16:9' },
    beats: durations.map((durationSec, i) => ({
      id: `b${i + 1}`,
      role: i === durations.length - 1 ? 'cta' : i === 0 ? 'hook' : 'mechanism',
      durationSec,
      displayName: `Beat ${i + 1}`,
      layers: [],
    })),
  });

/** Builds a tiny solid-color RGBA frame (optionally as Uint8ClampedArray, like getImageData). */
function solidFrame(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  clamped = false
): GifRgbaFrame {
  const raw = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    raw[i * 4] = r;
    raw[i * 4 + 1] = g;
    raw[i * 4 + 2] = b;
    raw[i * 4 + 3] = 255;
  }
  return {
    data: clamped ? new Uint8ClampedArray(raw) : raw,
    width,
    height,
  };
}

function gifMagic(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes.slice(0, 6));
}

describe('GIF frame-plan math (pure, deterministic)', () => {
  it('counts frames from duration x fps', () => {
    expect(planGifFrameCount(2, 30)).toBe(60);
    expect(planGifFrameCount(0.5, 30)).toBe(15);
    expect(planGifFrameCount(1.5, 15)).toBe(23);
    expect(planGifFrameCount(0, 30)).toBeGreaterThanOrEqual(1);
  });

  it('falls back safely on invalid input', () => {
    expect(planGifFrameCount(Number.NaN, 30)).toBeGreaterThanOrEqual(1);
    expect(planGifFrameCount(2, 0)).toBeGreaterThanOrEqual(1);
    expect(planGifFrameCount(-3, -12)).toBeGreaterThanOrEqual(1);
  });

  it('caps the fps at the GIF ceiling', () => {
    expect(GIF_MAX_FPS).toBe(15);
    expect(resolveGifFps(30)).toBe(15);
    expect(resolveGifFps(24)).toBe(15);
    expect(resolveGifFps(60)).toBe(15);
    expect(resolveGifFps(10)).toBe(10);
    expect(resolveGifFps(Number.NaN)).toBe(GIF_MAX_FPS);
    expect(resolveGifFps(30, 10)).toBe(10);
  });

  it('clamps the long edge, preserves aspect, keeps even pixels', () => {
    expect(GIF_MAX_EDGE_PX).toBe(480);
    expect(clampGifDimensions(1920, 1080)).toEqual({ width: 480, height: 270 });
    expect(clampGifDimensions(1080, 1920)).toEqual({ width: 270, height: 480 });
    expect(clampGifDimensions(320, 240)).toEqual({ width: 320, height: 240 });
    expect(clampGifDimensions(321, 241)).toEqual({ width: 320, height: 240 });
    expect(clampGifDimensions(800, 600, 300)).toEqual({ width: 300, height: 224 });
  });
});

describe('GIF89a encoding core (raw RGBA, headless)', () => {
  it('encodes tiny synthetic frames to bytes starting with GIF89a', () => {
    const bytes = encodeRgbaFramesToGif([solidFrame(4, 4, 255, 0, 0), solidFrame(4, 4, 0, 0, 255)], {
      fps: 10,
    });
    expect(bytes.length).toBeGreaterThan(13);
    expect(gifMagic(bytes)).toBe('GIF89a');
  });

  it('accepts Uint8ClampedArray pixel data like getImageData', () => {
    const bytes = encodeRgbaFramesToGif([solidFrame(2, 2, 0, 255, 0, true)], { fps: 5 });
    expect(gifMagic(bytes)).toBe('GIF89a');
  });

  it('encodes a single frame as a valid still GIF', () => {
    const bytes = encodeRgbaFramesToGif([solidFrame(8, 6, 18, 22, 30)]);
    expect(gifMagic(bytes)).toBe('GIF89a');
    expect(bytes.length).toBeGreaterThan(13);
  });

  it('rejects empty or malformed input with a typed throw', () => {
    expect(() => encodeRgbaFramesToGif([])).toThrow(/at least one RGBA frame/);
    expect(() =>
      encodeRgbaFramesToGif([{ data: new Uint8Array(4), width: 4, height: 4 }])
    ).toThrow(/shorter than/);
  });
});

describe('WebM alpha capability detection (mocked probes)', () => {
  it('reports support when WebCodecs VP9 and a VP9 mime both pass', async () => {
    const support = await detectWebmAlphaSupport({
      encoderProbe: async () => ({ supported: true }),
      mimeSupport: () => true,
    });
    expect(support).toEqual({
      supported: true,
      codec: WEBM_ALPHA_CODEC,
      mimeType: WEBM_ALPHA_MIME_CANDIDATES[0],
    });
  });

  it('picks the first mime the browser claims to support', async () => {
    const support = await detectWebmAlphaSupport({
      encoderProbe: async () => ({ supported: true }),
      mimeSupport: (mime) => mime === 'video/webm',
    });
    expect(support.supported).toBe(true);
    if (support.supported) expect(support.mimeType).toBe('video/webm');
  });

  it('reports unsupported when the VP9 codec probe fails', async () => {
    const support = await detectWebmAlphaSupport({
      encoderProbe: async () => ({ supported: false }),
      mimeSupport: () => true,
    });
    expect(support.supported).toBe(false);
    if (!support.supported) expect(support.reason).toContain(WEBM_ALPHA_CODEC);
  });

  it('reports unsupported when the encoder probe throws', async () => {
    const support = await detectWebmAlphaSupport({
      encoderProbe: async () => {
        throw new Error('nope');
      },
      mimeSupport: () => true,
    });
    expect(support.supported).toBe(false);
  });

  it('reports unsupported when WebCodecs is missing entirely', async () => {
    const support = await detectWebmAlphaSupport({
      encoderProbe: null,
      mimeSupport: () => true,
    });
    expect(support.supported).toBe(false);
    if (!support.supported) expect(support.reason).toMatch(/WebCodecs/i);
  });

  it('reports unsupported when no VP9 mime is recordable', async () => {
    const support = await detectWebmAlphaSupport({
      encoderProbe: async () => ({ supported: true }),
      mimeSupport: () => false,
    });
    expect(support.supported).toBe(false);
    if (!support.supported) expect(support.reason).toMatch(/VP9 WebM/i);
  });
});

describe('WebM alpha frame plan', () => {
  it('skips the opaque background only in alpha mode', () => {
    expect(shouldPaintStageBackground(true)).toBe(false);
    expect(shouldPaintStageBackground(false)).toBe(true);
  });

  it('forces crisp 1x shutter in alpha mode with a warning', () => {
    const plan = planWebmAlphaFrames({
      durationSec: 2,
      fps: 30,
      width: 1920,
      height: 1080,
      alpha: true,
      shutterSamples: 4,
    });
    expect(plan.paintBackground).toBe(false);
    expect(plan.shutterSamples).toBe(1);
    expect(plan.totalFrames).toBe(60);
    expect(plan.warnings.some((w) => w.includes('shutter'))).toBe(true);
  });

  it('keeps background + shutter for opaque WebM', () => {
    const plan = planWebmAlphaFrames({
      durationSec: 2,
      fps: 30,
      width: 1920,
      height: 1080,
      alpha: false,
      shutterSamples: 4,
    });
    expect(plan.paintBackground).toBe(true);
    expect(plan.shutterSamples).toBe(4);
    expect(plan.warnings.some((w) => w.includes('shutter'))).toBe(false);
  });

  it('clamps odd dimensions to even pixels', () => {
    const plan = planWebmAlphaFrames({
      durationSec: 1,
      fps: 30,
      width: 1921,
      height: 1081,
      alpha: true,
    });
    expect(plan.width).toBe(1920);
    expect(plan.height).toBe(1080);
    expect(plan.width % 2).toBe(0);
    expect(plan.height % 2).toBe(0);
  });
});

describe('transparent WebM unsupported path (headless jsdom)', () => {
  it('returns a typed error outcome instead of throwing into the void', async () => {
    const outcome = await exportTransparentWebm({ doc: film([2, 2]) });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toMatch(/PNG Sequence/);
    expect(outcome.mimeType).toBe('video/webm');
    expect(outcome.blob).toBeNull();
    expect(outcome.diagnostic.warnings.length).toBeGreaterThan(0);
  });
});
