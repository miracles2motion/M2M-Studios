import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { describe, expect, it, vi } from 'vitest';
import { createStarterProjectRecord } from '../data/starterProjects';
import {
  encodeStereoWavBlob,
  encodeStereoWavBytes,
  exportStudioDeliverable,
  renderMotionDocFrameWithShutter,
} from '../export/videoExportEngine';
import { resolveStudioViewportMode } from '../shell/StudioEditor';

function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('Milestone 6 — Responsive Phone Desktop-Site / Landscape Shell + WebCodecs MP4 / WAV / ZIP Cinema Export', () => {
  it('1. classifies Android Desktop-Site Portrait, Small-Phone Landscape, Mobile Portrait, and Tablet/Desktop viewports accurately', () => {
    // Standard portrait phones -> untouched mobilePortrait
    expect(resolveStudioViewportMode(390, 844)).toBe('mobilePortrait');
    expect(resolveStudioViewportMode(412, 915)).toBe('mobilePortrait');

    // Android Chrome "Desktop site" on tall portrait phones (~980x1950..2150) -> desktopPortraitPhone
    expect(resolveStudioViewportMode(980, 2050)).toBe('desktopPortraitPhone');
    expect(resolveStudioViewportMode(980, 1820)).toBe('desktopPortraitPhone');

    // Small phones rotated to landscape (both standard & desktop-site modes) -> compactLandscape
    expect(resolveStudioViewportMode(844, 390)).toBe('compactLandscape');
    expect(resolveStudioViewportMode(915, 412)).toBe('compactLandscape');
    expect(resolveStudioViewportMode(980, 442)).toBe('compactLandscape');

    // Tablets (iPad Pro portrait 1024x1366, iPad landscape 1180x820) & Desktop monitors -> untouched desktop
    expect(resolveStudioViewportMode(1024, 1366)).toBe('desktop');
    expect(resolveStudioViewportMode(1180, 820)).toBe('desktop');
    expect(resolveStudioViewportMode(1440, 900)).toBe('desktop');
    expect(resolveStudioViewportMode(1920, 1080)).toBe('desktop');
  });

  it('2. encodes IEEE-compliant 48kHz 16-bit Stereo RIFF WAVE audio and exports standalone .wav master deliverables', async () => {
    const left = new Float32Array(4800); // 0.1s @ 48kHz
    const right = new Float32Array(4800);
    for (let i = 0; i < 4800; i++) {
      left[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
      right[i] = Math.cos((2 * Math.PI * 440 * i) / 48000) * 0.5;
    }

    const wavBytes = encodeStereoWavBytes(left, right, 48000);
    const wavBlob = encodeStereoWavBlob(left, right, 48000);
    expect(wavBlob.type).toBe('audio/wav');
    expect(wavBlob.size).toBe(44 + 4800 * 4);
    expect(wavBytes.byteLength).toBe(44 + 4800 * 4);

    const view = new DataView(wavBytes.buffer);
    const riff = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3)
    );
    const wave = String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11)
    );
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(48000); // 48,000 Hz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit PCM

    const proj = createStarterProjectRecord('editorial-pacing-9x16');
    proj.doc.audio.soundPack = 'cleanGlass';
    proj.doc.audio.musicBed = 'warmPulse';

    const outcome = await exportStudioDeliverable({
      doc: proj.doc,
      format: 'wav',
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.filename.endsWith('-48khz-master.wav')).toBe(true);
    expect(outcome.blob!.size).toBeGreaterThan(44_000);
    expect(outcome.diagnostic.kind).toBe('mp4_export');
  });

  it('3. muxes valid Fast-Start ISO BMFF .mp4 containers (ftyp + moov + mdat) via mp4-muxer with even-pixel dimensions', () => {
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width: 1080,
        height: 1920,
        frameRate: 30,
      },
      audio: {
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: 2,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    // Minimal valid AVC decoderConfigurationRecord + keyframe & Opus packet
    const avcC = new Uint8Array([
      0x01, 0x64, 0x00, 0x28, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x64, 0x00, 0x28, 0x01, 0x00, 0x04,
      0x68, 0xeb, 0xef, 0x20,
    ]);
    muxer.addVideoChunkRaw(
      new Uint8Array([0x00, 0x00, 0x00, 0x02, 0x65, 0x88]),
      'key',
      0,
      33_333,
      {
        decoderConfig: {
          codec: 'avc1.640028',
          codedWidth: 1080,
          codedHeight: 1920,
          description: avcC,
        },
      }
    );
    muxer.addAudioChunkRaw(new Uint8Array([0xf8, 0xff, 0xfe]), 'key', 0, 20_000, {
      decoderConfig: {
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: 2,
        description: new Uint8Array([
          0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, 0x01, 0x02, 0x38, 0x01, 0x80, 0xbb, 0x00,
          0x00, 0x00, 0x00, 0x00,
        ]),
      },
    });
    muxer.finalize();

    const bytes = new Uint8Array(target.buffer);
    expect(bytes.byteLength).toBeGreaterThan(200);
    const asciiHeader = Array.from(bytes.slice(0, 64))
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    expect(asciiHeader).toContain('ftyp');
    expect(asciiHeader).toContain('moov');
  });

  it('4. rasterizes kinetic text + widgets with 4x 180-degree shutter accumulation and packages PNG + WAV .zip archives', async () => {
    const proj = createStarterProjectRecord('editorial-pacing-9x16');
    proj.doc.beats = [
      {
        ...proj.doc.beats[0],
        durationSec: 0.5,
        layers: [
          {
            ...proj.doc.beats[0].layers[0],
            entrance: 'typewriter',
            text: 'Ship *Fast* Video',
          },
        ],
      },
    ];
    proj.doc.format.fps = 24;

    const drawCalls: string[] = [];
    const fakeCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textBaseline: 'top',
      textAlign: 'left',
      lineCap: 'round',
      lineJoin: 'round',
      filter: 'none',
      save: () => {},
      restore: () => {},
      clearRect: () => {},
      fillRect: () => {
        drawCalls.push('fillRect');
      },
      strokeRect: () => {},
      fillText: () => {
        drawCalls.push('fillText');
      },
      strokeText: () => {},
      setLineDash: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      ellipse: () => {},
      rect: () => {},
      roundRect: () => {},
      clip: () => {},
      fill: () => {},
      stroke: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      drawImage: () => {
        drawCalls.push('drawImage');
      },
      measureText: (txt: string) => ({ width: txt.length * 8 }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    } as unknown as CanvasRenderingContext2D;

    const fakeScratch = document.createElement('canvas');
    renderMotionDocFrameWithShutter({
      targetCtx: fakeCtx,
      scratchCanvas: fakeScratch,
      scratchCtx: fakeCtx,
      doc: proj.doc,
      frameIndex: 3,
      fps: 24,
      width: 720,
      height: 1280,
      shutterSamples: 4,
    });
    expect(drawCalls.filter((c) => c === 'drawImage').length).toBe(4);
    expect(drawCalls.filter((c) => c === 'fillText').length).toBeGreaterThan(0);

    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(
        (() => fakeCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext
      );
    const toDataUrlSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue(
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
      );

    try {
      const zipOutcome = await exportStudioDeliverable({
        doc: proj.doc,
        format: 'png_zip',
        resolutionTier: '720p',
        shutterSamples: 4,
      });
      expect(zipOutcome.ok).toBe(true);
      expect(zipOutcome.totalFrames).toBe(12);

      const zipBuf = await readBlobAsArrayBuffer(zipOutcome.blob!);
      const zipLoaded = await JSZip.loadAsync(zipBuf);
      expect(Boolean(zipLoaded.file('manifest.json'))).toBe(true);
      expect(Boolean(zipLoaded.file('audio/master-48khz.wav'))).toBe(true);
      expect(Boolean(zipLoaded.file('frames/frame_00000.png'))).toBe(true);
      expect(Boolean(zipLoaded.file('frames/frame_00011.png'))).toBe(true);
    } finally {
      getCtxSpy.mockRestore();
      toDataUrlSpy.mockRestore();
    }
  });
});
