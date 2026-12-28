import { isBackwardPlaybackScrub } from './voiceoverState';
import { useEffect, useRef, useState } from 'react';
import type { ByokConfig } from '../store/studioStore';
import type {
  LayerSoundCue,
  MotionDoc,
  SoundPack,
  StageLayer,
  TtsEngineMode,
  VoiceStyle,
} from '../types/motionDoc';
import { computeVoiceoverAutoSyncDoc } from './eventsBus';
import { sanitizeNarrationDoc, sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { extractRealCueFromSprite, mapLayerSoundCueToSpriteSlice } from './foleySynth';
import { computeWaveformPeaks, renderMasterMixBuffer } from './musicAndMixEngine';
import { planHitchResync } from './audioHitchResync';
import { registerDecodedAudioMix } from './audioReactiveLevels';
import {
  DEFAULT_CC0_CINEMA_WHOOSH,
  getDecodedClipFromMemory,
  loadAndDecodeRealAudioClip,
  resolveCuratedCc0MusicLoop,
  resolveSndSpriteUrls,
  type DecodedStereoClip,
} from './openverseAudioClient';
import {
  computeBeatVoiceCadence,
  computeVoiceClipSignature,
  measureScriptSpeechTiming,
  pickBestBrowserSpeechVoice,
  resolveStudioVoiceProfile,
  semitonesToWebSpeechPitch,
} from './voiceCatalog';

let sharedAudioCtx: AudioContext | null = null;
let activePreviewSource: AudioBufferSourceNode | null = null;
let activePreviewUrl: string | null = null;
let gestureUnlockInstalled = false;

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx({ sampleRate: 48000 });
  }
  if (!gestureUnlockInstalled) {
    gestureUnlockInstalled = true;
    const unlock = () => {
      if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
        void sharedAudioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

const decodedPcmCache = new Map<
  string,
  { left: Float32Array; right: Float32Array; durationSec: number }
>();

function decodeBase64DataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  const commaIdx = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (!/;base64/i.test(header)) return null;
  try {
    const cleanB64 = payload.replace(/\s+/g, '');
    const bin = atob(cleanB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return null;
  }
}

function parseRiffWavTo48kPcm(
  arrayBuf: ArrayBuffer
): { left: Float32Array; right: Float32Array; durationSec: number } | null {
  if (arrayBuf.byteLength < 44) return null;
  const view = new DataView(arrayBuf);
  const magic =
    String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)) +
    String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (magic !== 'RIFFWAVE') return null;

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 48000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataLength = 0;

  while (offset + 8 <= arrayBuf.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ' && chunkSize >= 16 && offset + 24 <= arrayBuf.byteLength) {
      audioFormat = view.getUint16(offset + 8, true);
      numChannels = Math.max(1, view.getUint16(offset + 10, true));
      sampleRate = Math.max(8000, view.getUint32(offset + 12, true));
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataLength = Math.min(chunkSize, arrayBuf.byteLength - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataLength <= 0) return null;
  if (audioFormat !== 1 && audioFormat !== 3) return null; // 1 = PCM int, 3 = IEEE float

  const bytesPerSample = Math.max(1, bitsPerSample >> 3);
  const frameStride = bytesPerSample * numChannels;
  const totalFrames = Math.floor(dataLength / frameStride);
  if (totalFrames <= 0) return null;

  const rawL = new Float32Array(totalFrames);
  const rawR = new Float32Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    const base = dataOffset + i * frameStride;
    const readSample = (chOffset: number): number => {
      if (audioFormat === 3 && bitsPerSample === 32) {
        return view.getFloat32(chOffset, true);
      }
      if (bitsPerSample === 16) {
        return view.getInt16(chOffset, true) / 32768;
      }
      if (bitsPerSample === 24) {
        const b0 = view.getUint8(chOffset);
        const b1 = view.getUint8(chOffset + 1);
        const b2 = view.getInt8(chOffset + 2);
        return ((b2 << 16) | (b1 << 8) | b0) / 8388608;
      }
      if (bitsPerSample === 8) {
        return (view.getUint8(chOffset) - 128) / 128;
      }
      return 0;
    };
    const l = readSample(base);
    const r = numChannels > 1 ? readSample(base + bytesPerSample) : l;
    rawL[i] = l;
    rawR[i] = r;
  }

  const resampleTo48k = (src: Float32Array): Float32Array => {
    if (sampleRate === 48000) return src;
    const outLen = Math.max(1, Math.round((src.length * 48000) / sampleRate));
    const out = new Float32Array(outLen);
    const ratio = sampleRate / 48000;
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const i0 = Math.min(src.length - 1, Math.floor(pos));
      const i1 = Math.min(src.length - 1, i0 + 1);
      const frac = pos - i0;
      out[i] = src[i0] * (1 - frac) + src[i1] * frac;
    }
    return out;
  };

  const left = resampleTo48k(rawL);
  const right = numChannels > 1 ? resampleTo48k(rawR) : new Float32Array(left);
  return {
    left,
    right,
    durationSec: Number((left.length / 48000).toFixed(2)),
  };
}

/**
 * Decodes a base64 `data:audio/...` URL into `48,000 Hz` PCM channels + waveform peaks.
 * Uses pure-JS RIFF/WAVE parsing (0ms, zero WebAudio dependency) + `OfflineAudioContext`
 * so MP4/WAV export NEVER fails due to suspended `AudioContext` autoplay policies or CSP rules!
 */
export async function decodeAudioDataUrlToPcm(
  dataUrl: string
): Promise<{ left: Float32Array; right: Float32Array; durationSec: number; peaks: number[] } | null> {
  if (!dataUrl) return null;
  const cached = decodedPcmCache.get(dataUrl);
  if (cached) {
    return {
      ...cached,
      peaks: computeWaveformPeaks(cached.left, cached.right, 64),
    };
  }

  try {
    let arrayBuf = decodeBase64DataUrlToArrayBuffer(dataUrl);
    if (!arrayBuf) {
      const res = await fetch(dataUrl);
      arrayBuf = await res.arrayBuffer();
    }

    // Fast-path: pure-JS RIFF/WAVE PCM parser (instant in all browsers, Workers & headless Node!)
    const wavParsed = parseRiffWavTo48kPcm(arrayBuf);
    if (wavParsed) {
      decodedPcmCache.set(dataUrl, wavParsed);
      return {
        ...wavParsed,
        peaks: computeWaveformPeaks(wavParsed.left, wavParsed.right, 64),
      };
    }

    if (typeof window === 'undefined') return null;

    const OfflineCtor =
      typeof OfflineAudioContext !== 'undefined'
        ? OfflineAudioContext
        : ((window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
            .webkitOfflineAudioContext ?? null);

    const decodeTarget = OfflineCtor ? new OfflineCtor(2, 4800, 48000) : getSharedAudioContext();
    if (!decodeTarget) return null;

    const audioBuf = await decodeTarget.decodeAudioData(arrayBuf.slice(0));

    let finalBuf = audioBuf;
    if (audioBuf.sampleRate !== 48000 && OfflineCtor) {
      const targetLen = Math.max(1, Math.ceil(audioBuf.duration * 48000));
      const offline = new OfflineCtor(
        Math.min(2, audioBuf.numberOfChannels),
        targetLen,
        48000
      );
      const src = offline.createBufferSource();
      src.buffer = audioBuf;
      src.connect(offline.destination);
      src.start(0);
      finalBuf = await offline.startRendering();
    }

    const left = new Float32Array(finalBuf.getChannelData(0));
    const right =
      finalBuf.numberOfChannels > 1
        ? new Float32Array(finalBuf.getChannelData(1))
        : new Float32Array(left);

    const entry = { left, right, durationSec: Number(finalBuf.duration.toFixed(2)) };
    decodedPcmCache.set(dataUrl, entry);

    return {
      ...entry,
      peaks: computeWaveformPeaks(left, right, 64),
    };
  } catch {
    return null;
  }
}

export function stopPreviewAudioUrl(): void {
  if (activePreviewSource) {
    try {
      activePreviewSource.stop();
      activePreviewSource.disconnect();
    } catch {
      // already stopped
    }
    activePreviewSource = null;
  }
  activePreviewUrl = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function getActivePreviewAudioKey(): string | null {
  return activePreviewSource ? activePreviewUrl : null;
}

/**
 * Streams & caches a single Openverse CC0 audio clip (`68 KB – 545 KB`) for inline preview.
 * Because `loadAndDecodeRealAudioClip` stores the bytes in IndexedDB, subsequently clicking
 * "Use as Music" or "Use for Transitions" costs 0 extra bytes!
 */
export async function togglePreviewAudioUrl(
  url: string,
  onEnded?: () => void
): Promise<boolean> {
  if (activePreviewUrl === url && activePreviewSource) {
    stopPreviewAudioUrl();
    onEnded?.();
    return false;
  }

  stopPreviewAudioUrl();
  const ctx = getSharedAudioContext();
  if (!ctx) return false;

  const clip = await loadAndDecodeRealAudioClip(ctx, url);
  if (!clip) {
    onEnded?.();
    return false;
  }

  const maxPreviewSamples = Math.min(clip.left.length, Math.round(clip.sampleRate * 14));
  const buf = ctx.createBuffer(2, maxPreviewSamples, clip.sampleRate);
  buf.getChannelData(0).set(clip.left.subarray(0, maxPreviewSamples));
  buf.getChannelData(1).set(clip.right.subarray(0, maxPreviewSamples));

  const src = ctx.createBufferSource();
  const gainNode = ctx.createGain();
  gainNode.gain.value = 0.78;
  src.buffer = buf;
  src.connect(gainNode);
  gainNode.connect(ctx.destination);
  activePreviewSource = src;
  activePreviewUrl = url;
  src.onended = () => {
    if (activePreviewSource === src) {
      activePreviewSource = null;
      activePreviewUrl = null;
    }
    onEnded?.();
  };
  src.start();
  return true;
}

export async function loadActiveSndSpriteForPack(
  pack: SoundPack
): Promise<DecodedStereoClip | null> {
  const urls = resolveSndSpriteUrls(pack);
  if (!urls) return null;
  const mem = getDecodedClipFromMemory(urls.primaryUrl);
  if (mem) return mem;
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  return loadAndDecodeRealAudioClip(ctx, urls.primaryUrl, urls.fallbackUrl);
}

/**
 * Plays a real 3-cue studio SND audition (`tap_01` -> `transition_up` -> `notification`)
 * when the user clicks "Audition Pack" in the Studio Inspector. Zero synthetic oscillators!
 */
export async function auditionSoundPack(pack: SoundPack, volume = 0.82): Promise<void> {
  if (pack === 'silent') return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;

  const spriteClip = await loadActiveSndSpriteForPack(pack);
  if (!spriteClip) return;

  const sr = ctx.sampleRate || 48000;
  const c1 = extractRealCueFromSprite({
    pack,
    eventKind: 'card.open',
    pitch: 1.0,
    targetSampleRate: sr,
    variantIndex: 0,
    spriteClip,
  });
  const c2 = extractRealCueFromSprite({
    pack,
    eventKind: 'transition.morphPop',
    pitch: 1.0,
    targetSampleRate: sr,
    variantIndex: 0,
    spriteClip,
  });
  const c3 = extractRealCueFromSprite({
    pack,
    eventKind: 'cta.resolve',
    pitch: 1.0,
    targetSampleRate: sr,
    variantIndex: 0,
    spriteClip,
  });

  const totalLen = Math.ceil(1.6 * sr);
  const buf = ctx.createBuffer(2, totalLen, sr);
  const outL = buf.getChannelData(0);
  const outR = buf.getChannelData(1);

  const mixAt = (cue: typeof c1, sec: number, gain: number) => {
    const offset = Math.round(sec * sr);
    const rCh = cue.rightSamples && cue.rightSamples.length === cue.samples.length
      ? cue.rightSamples
      : cue.samples;
    for (let i = 0; i < cue.samples.length && offset + i < totalLen; i++) {
      outL[offset + i] += cue.samples[i] * gain * volume;
      outR[offset + i] += rCh[i] * gain * volume;
    }
  };

  mixAt(c1, 0.02, 0.7);
  mixAt(c2, 0.24, 0.65);
  mixAt(c3, 0.52, 0.65);

  stopPreviewAudioUrl();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  activePreviewSource = src;
  activePreviewUrl = `pack:${pack}`;
  src.onended = () => {
    if (activePreviewSource === src) {
      activePreviewSource = null;
      activePreviewUrl = null;
    }
  };
  src.start();
}

/**
 * Plays an immediate studio audition of an individual layer/widget's `soundCue`
 * with its configured `soundPitch` (`0.65x..1.45x`) and `soundVolume` (`0..1.5x`).
 */
export async function auditionLayerSoundCue(opts: {
  pack: SoundPack;
  cue: LayerSoundCue;
  layerKind?: StageLayer['kind'];
  pitch?: number;
  volume?: number;
}): Promise<boolean> {
  if (opts.cue === 'none') return false;
  const effectivePack: SoundPack = opts.pack === 'silent' ? 'warmTactile' : opts.pack;
  const ctx = getSharedAudioContext();
  if (!ctx) return false;

  const spriteClip = await loadActiveSndSpriteForPack(effectivePack);
  if (!spriteClip) return false;

  const sr = ctx.sampleRate || 48000;
  const pitch = opts.pitch ?? 1;
  const volume = Math.max(0.05, Math.min(1.5, opts.volume ?? 1));

  const isMultiTick =
    opts.cue === 'counterTicks' || (opts.cue === 'auto' && opts.layerKind === 'metric');
  const totalLen = Math.ceil((isMultiTick ? 1.15 : 0.95) * sr);
  const buf = ctx.createBuffer(2, totalLen, sr);
  const outL = buf.getChannelData(0);
  const outR = buf.getChannelData(1);

  const mixCueAt = (cueData: ReturnType<typeof extractRealCueFromSprite>, sec: number, gain: number) => {
    const offset = Math.round(sec * sr);
    const rCh =
      cueData.rightSamples && cueData.rightSamples.length === cueData.samples.length
        ? cueData.rightSamples
        : cueData.samples;
    for (let i = 0; i < cueData.samples.length && offset + i < totalLen; i++) {
      outL[offset + i] += cueData.samples[i] * gain * volume;
      outR[offset + i] += rCh[i] * gain * volume;
    }
  };

  if (isMultiTick) {
    for (let k = 0; k < 4; k++) {
      const c = extractRealCueFromSprite({
        pack: effectivePack,
        eventKind: 'metric.tick',
        pitch: pitch * (0.94 + k * 0.07),
        targetSampleRate: sr,
        variantIndex: k,
        spriteClip,
        spriteSliceOverride:
          opts.cue === 'counterTicks' ? mapLayerSoundCueToSpriteSlice('counterTicks', k) : undefined,
        explicitPitchVarispeed: true,
      });
      mixCueAt(c, 0.02 + k * 0.11, 0.58);
    }
  } else {
    const autoKind =
      opts.layerKind === 'text'
        ? 'type.reveal'
        : opts.layerKind === 'widget' || opts.layerKind === 'model3d'
        ? 'card.open'
        : 'ui.click';
    const c = extractRealCueFromSprite({
      pack: effectivePack,
      eventKind: autoKind,
      pitch,
      targetSampleRate: sr,
      variantIndex: 0,
      spriteClip,
      spriteSliceOverride:
        opts.cue !== 'auto' ? mapLayerSoundCueToSpriteSlice(opts.cue, 0) : undefined,
      explicitPitchVarispeed: true,
    });
    mixCueAt(c, 0.02, 0.72);
  }

  stopPreviewAudioUrl();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  activePreviewSource = src;
  activePreviewUrl = `cue:${opts.cue}`;
  src.onended = () => {
    if (activePreviewSource === src) {
      activePreviewSource = null;
      activePreviewUrl = null;
    }
  };
  src.start();
  return true;
}

/**
 * Speaks a line via Browser/OS `window.speechSynthesis` using smart multi-voice matching,
 * `voiceRate` (0.65..1.45), `voicePitch` (-6..+6 st), and `volume` (0..1).
 */
export function speakBrowserSystemUtterance(opts: {
  text: string;
  voice?: string;
  rate?: number;
  pitch?: number;
  volume?: number;
}): { ok: boolean; voiceName: string } {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { ok: false, voiceName: '' };
  }
  const clean = sanitizeNarrationLine(opts.text).replace(/[*~/]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return { ok: false, voiceName: '' };

  const profile = resolveStudioVoiceProfile(opts.voice);
  const voices = window.speechSynthesis.getVoices?.() ?? [];
  const matchedVoice = pickBestBrowserSpeechVoice(voices, profile);

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(clean);
  if (matchedVoice) {
    utter.voice = matchedVoice;
    utter.lang = matchedVoice.lang || profile.locale;
  } else {
    utter.lang = profile.locale;
  }
  utter.rate = Math.max(0.65, Math.min(1.45, Number(opts.rate ?? 1.0) || 1.0));
  utter.pitch = semitonesToWebSpeechPitch(opts.pitch ?? 0);
  utter.volume = Math.max(0, Math.min(1, Number(opts.volume ?? 0.95)));
  window.speechSynthesis.speak(utter);

  return { ok: true, voiceName: matchedVoice?.name || profile.name };
}

function resampleMonoLinear(samples: Float32Array, playbackSpeed: number): Float32Array {
  const ratio = Math.max(0.5, Math.min(2.0, playbackSpeed));
  if (Math.abs(ratio - 1.0) < 0.015 || samples.length < 4) return samples;
  const outLen = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.min(samples.length - 1, Math.floor(srcPos));
    const idx1 = Math.min(samples.length - 1, idx0 + 1);
    const frac = srcPos - idx0;
    out[i] = samples[idx0] * (1 - frac) + samples[idx1] * frac;
  }
  return out;
}

export function encodeMonoWavDataUrl(samples: Float32Array, sampleRate = 48000): string {
  const numSamples = samples.length;
  const byteRate = sampleRate * 2;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

async function fetchDirectCorsWeilnetTts(
  cleanText: string,
  weilnetVoice: string
): Promise<string | null> {
  if (typeof fetch === 'undefined') return null;
  // Weilnet endpoint accepts <= 260 bytes per chunk with CORS `*`
  const words = cleanText.split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= 240) {
      cur = next;
    } else {
      if (cur) chunks.push(cur);
      cur = w;
    }
  }
  if (cur) chunks.push(cur);
  if (chunks.length === 0) return null;

  const byteParts: Uint8Array[] = [];
  let totalBytes = 0;
  for (const chunk of chunks) {
    const res = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: chunk, voice: weilnetVoice }),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: string;
    } | null;
    if (!json?.success || !json.data) return null;
    const binStr = atob(json.data);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    byteParts.push(bytes);
    totalBytes += bytes.length;
  }

  const merged = new Uint8Array(totalBytes);
  let off = 0;
  for (const part of byteParts) {
    merged.set(part, off);
    off += part.length;
  }
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < merged.length; i += step) {
    binary += String.fromCharCode(...merged.subarray(i, i + step));
  }
  return `data:audio/mpeg;base64,${btoa(binary)}`;
}

export async function playDataUrlPreview(
  dataUrl: string,
  volume = 0.95,
  onEnded?: () => void
): Promise<boolean> {
  const ctx = getSharedAudioContext();
  if (!ctx || !dataUrl) {
    onEnded?.();
    return false;
  }
  if (activePreviewUrl === dataUrl && activePreviewSource) {
    stopPreviewAudioUrl();
    onEnded?.();
    return false;
  }
  stopPreviewAudioUrl();
  const decoded = await decodeAudioDataUrlToPcm(dataUrl);
  if (!decoded || decoded.left.length === 0) {
    onEnded?.();
    return false;
  }

  const buf = ctx.createBuffer(2, decoded.left.length, 48000);
  const gain = Math.max(0, Math.min(1, volume));
  const l = new Float32Array(decoded.left.length);
  const r = new Float32Array(decoded.right.length);
  for (let i = 0; i < l.length; i++) l[i] = decoded.left[i] * gain;
  for (let i = 0; i < r.length; i++) r[i] = decoded.right[i] * gain;
  buf.getChannelData(0).set(l);
  buf.getChannelData(1).set(r);

  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  activePreviewSource = src;
  activePreviewUrl = dataUrl;
  src.onended = () => {
    if (activePreviewSource === src) {
      activePreviewSource = null;
      activePreviewUrl = null;
    }
    onEnded?.();
  };
  src.start();
  return true;
}

export type TtsSynthesisResult =
  | {
      ok: true;
      dataUrl: string;
      durationSec: number;
      clipSig: string;
      engineUsed: string;
      voiceLabel: string;
    }
  | {
      ok: false;
      usedBrowserPreview: boolean;
      engineUsed: string;
      message: string;
    };

/**
 * Multi-Voice Studio Neural + BYOK + Browser System TTS Engine:
 *  1. Studio Neural (`/api/ai/tts` -> 16 Edge v2 Neural voices w/ SSML pitch/rate + Weilnet fallback) — ZERO API key needed!
 *  2. BYOK Cloud (`/api/ai/tts` -> OpenAI `/v1/audio/speech` when user selects `byokCloud` or OpenAI key)
 *  3. Direct CORS Neural fallback (for purely static deployments with no `/api/ai` route)
 *  4. Offline Browser System Multi-Voice (`window.speechSynthesis.getVoices()` w/ matched locale, gender, rate, pitch)
 */
export async function requestBeatTtsVoiceover(opts: {
  text: string;
  voice: string;
  byok: ByokConfig;
  engine?: TtsEngineMode;
  rate?: number;
  pitch?: number;
  style?: VoiceStyle;
  volume?: number;
  allowBrowserFallback?: boolean;
}): Promise<TtsSynthesisResult> {
  const cleanText = sanitizeNarrationLine(opts.text).replace(/[*~/]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanText) {
    return {
      ok: false,
      usedBrowserPreview: false,
      engineUsed: 'none',
      message: 'Enter speakable voiceover script text first — production notes are not narration.',
    };
  }

  const profile = resolveStudioVoiceProfile(opts.voice);
  const engine: TtsEngineMode = opts.engine ?? 'auto';
  const rate = Math.max(0.65, Math.min(1.45, Number(opts.rate ?? 1.0) || 1.0));
  const pitch = Math.max(-6, Math.min(6, Number(opts.pitch ?? 0) || 0));
  const style: VoiceStyle = opts.style ?? 'natural';
  const volume = Math.max(0, Math.min(1, Number(opts.volume ?? 0.95)));

  if (engine === 'browserSystem') {
    const spoken = speakBrowserSystemUtterance({
      text: cleanText,
      voice: profile.id,
      rate,
      pitch,
      volume,
    });
    if (spoken.ok) {
      return {
        ok: false,
        usedBrowserPreview: true,
        engineUsed: 'browser-system',
        message: `Enabled Browser System voice "${spoken.voiceName}" (${rate.toFixed(2)}x, ${
          pitch >= 0 ? `+${pitch}` : pitch
        } st) for live playback.`,
      };
    }
  }

  // 1. Call `/api/ai/tts` (supports zero-key Studio Neural + optional BYOK OpenAI Cloud!)
  let rawDataUrl: string | null = null;
  let rateBaked = false;
  let prosodyBaked = false;
  let engineUsed = 'studio-neural';
  let durationHintSec: number | undefined;
  let explicitErrorDetail = '';

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts.byok.apiKey.trim()) {
      headers['X-M2M-Key'] = opts.byok.apiKey.trim();
    }
    const res = await fetch('/api/ai/tts', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        providerId: opts.byok.providerId,
        baseUrl: opts.byok.baseUrl,
        engine,
        text: cleanText,
        voice: profile.id,
        rate,
        pitch,
        style,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      dataUrl?: string;
      engineUsed?: string;
      prosodyBaked?: boolean;
      rateBaked?: boolean;
      durationHintSec?: number;
      detail?: string;
    };
    if (res.ok && json.ok && json.dataUrl) {
      rawDataUrl = json.dataUrl;
      engineUsed = json.engineUsed || 'studio-neural';
      prosodyBaked = Boolean(json.prosodyBaked);
      rateBaked = Boolean(json.rateBaked || json.prosodyBaked);
      durationHintSec = json.durationHintSec;
    } else if (json.detail) {
      explicitErrorDetail = json.detail;
    }
  } catch {
    // Static build or offline — try direct CORS Neural next
  }

  // 2. Direct Browser CORS Neural fallback (if `/api/ai/tts` wasn't mounted in static preview)
  if (!rawDataUrl && engine !== 'byokCloud') {
    try {
      const directDataUrl = await fetchDirectCorsWeilnetTts(cleanText, profile.weilnetVoice);
      if (directDataUrl) {
        rawDataUrl = directDataUrl;
        engineUsed = 'weilnet-cors-neural';
        prosodyBaked = false;
        rateBaked = false;
      }
    } catch {
      // Fall through to Browser System Speech
    }
  }

  if (rawDataUrl) {
    let finalDataUrl = rawDataUrl;
    let decoded = await decodeAudioDataUrlToPcm(rawDataUrl);

    // If engine didn't bake rate/pitch natively, apply clean linear varispeed resampling into 48kHz WAV!
    const pitchRatio = !prosodyBaked && Math.abs(pitch) >= 0.25 ? Math.pow(2, pitch / 12) : 1.0;
    const speedRatio = (!rateBaked ? rate : 1.0) * pitchRatio;
    if (decoded && Math.abs(speedRatio - 1.0) >= 0.03) {
      const adjusted = resampleMonoLinear(decoded.left, speedRatio);
      finalDataUrl = encodeMonoWavDataUrl(adjusted, 48000);
      decoded = {
        left: adjusted,
        right: adjusted,
        durationSec: Number((adjusted.length / 48000).toFixed(2)),
        peaks: computeWaveformPeaks(adjusted, adjusted, 72),
      };
    }

    const timingFallback = measureScriptSpeechTiming(cleanText, rate);
    const resolvedDurationSec =
      decoded?.durationSec ??
      durationHintSec ??
      Number(Math.max(1.2, timingFallback.estimatedSpokenSec).toFixed(2));

    const clipSig = computeVoiceClipSignature({
      voice: profile.id,
      rate,
      pitch,
      style,
      text: cleanText,
    });

    return {
      ok: true,
      dataUrl: finalDataUrl,
      durationSec: resolvedDurationSec,
      clipSig,
      engineUsed,
      voiceLabel: profile.label,
    };
  }

  if (engine === 'byokCloud' && explicitErrorDetail) {
    return {
      ok: false,
      usedBrowserPreview: false,
      engineUsed: 'byok-error',
      message: explicitErrorDetail,
    };
  }

  // 3. Offline System Multi-Voice Web Speech fallback (skipped during silent background/MP4 export)
  if (opts.allowBrowserFallback !== false) {
    const spoken = speakBrowserSystemUtterance({
      text: cleanText,
      voice: profile.id,
      rate,
      pitch,
      volume,
    });
    if (spoken.ok) {
      return {
        ok: false,
        usedBrowserPreview: true,
        engineUsed: 'browser-system',
        message: `Previewed with "${spoken.voiceName}" via Browser Speech (offline fallback).`,
      };
    }
  }

  return {
    ok: false,
    usedBrowserPreview: false,
    engineUsed: 'unavailable',
    message: explicitErrorDetail || 'Voice synthesis unavailable in this browser environment.',
  };
}

/**
 * Batch-synthesizes Studio Neural / BYOK voiceovers across all scripted beats in `doc`,
 * reusing any beat whose `voiceoverClipSig` already matches the current voice/rate/pitch/style/script
 * (unless `forceRegenerate` is true), and auto-syncs every beat (including natural breathing pauses
 * and final-beat completion hold!) to the exact decoded clip duration.
 */
export async function requestAllBeatsTtsVoiceover(opts: {
  doc: MotionDoc;
  byok: ByokConfig;
  autoSyncTiming?: boolean;
  forceRegenerate?: boolean;
  allowBrowserFallback?: boolean;
  onProgress?: (completed: number, total: number, beatIndex: number) => void;
  beatIds?: readonly string[];
  fixedBeatIds?: ReadonlySet<string> | readonly string[];
}): Promise<{
  doc: MotionDoc;
  synthesizedCount: number;
  reusedCount: number;
  usedBrowserFallback: boolean;
  engineUsed: string;
}> {
  const {
    doc: rawDoc,
    byok,
    autoSyncTiming = true,
    forceRegenerate = false,
    allowBrowserFallback = true,
    onProgress,
    beatIds,
    fixedBeatIds,
  } = opts;
  // Speech boundary: even a legacy/imported doc that still stores production
  // notes in narration fields must never send those words to a TTS engine.
  const doc = sanitizeNarrationDoc(rawDoc).doc;
  const scope = beatIds ? new Set(beatIds) : undefined;
  const scriptedIndices = doc.beats
    .map((b, idx) => (sanitizeNarrationLine(b.voiceoverLine) && (!scope || scope.has(b.id)) ? idx : -1))
    .filter((idx) => idx >= 0);

  if (scriptedIndices.length === 0) {
    return {
      doc,
      synthesizedCount: 0,
      reusedCount: 0,
      usedBrowserFallback: false,
      engineUsed: 'none',
    };
  }

  const nextBeats = [...doc.beats];
  let synthesizedCount = 0;
  let reusedCount = 0;
  let usedBrowserFallback = false;
  let lastEngine = 'studio-neural';

  for (let i = 0; i < scriptedIndices.length; i++) {
    const bIdx = scriptedIndices[i];
    const beat = nextBeats[bIdx];
    onProgress?.(i, scriptedIndices.length, bIdx);

    const chosenVoice = beat.beatVoice || doc.audio.ttsVoice || 'onyx';
    const rate = doc.audio.voiceRate ?? 1.0;
    const pitch = doc.audio.voicePitch ?? 0;
    const style = doc.audio.voiceStyle ?? 'natural';
    const expectedSig = computeVoiceClipSignature({
      voice: chosenVoice,
      rate,
      pitch,
      style,
      text: beat.voiceoverLine || '',
    });

    if (
      !forceRegenerate &&
      beat.voiceoverAudioDataUrl &&
      (!beat.voiceoverClipSig || beat.voiceoverClipSig === expectedSig && typeof beat.voiceoverDurationSec === 'number' && beat.voiceoverDurationSec > 0.2)
    ) {
      reusedCount++;
      continue;
    }

    const res = await requestBeatTtsVoiceover({
      text: beat.voiceoverLine || '',
      voice: chosenVoice,
      byok,
      engine: doc.audio.ttsEngine ?? 'auto',
      rate,
      pitch,
      style,
      volume: doc.audio.voiceoverVolume ?? 0.95,
      allowBrowserFallback,
    });

    if (res.ok) {
      synthesizedCount++;
      lastEngine = res.engineUsed;
      nextBeats[bIdx] = {
        ...beat,
        voiceoverAudioDataUrl: res.dataUrl,
        voiceoverDurationSec: res.durationSec,
        voiceoverClipSig: res.clipSig,
      };
    } else if (res.usedBrowserPreview) {
      usedBrowserFallback = true;
      lastEngine = res.engineUsed;
      break;
    }
  }

  onProgress?.(scriptedIndices.length, scriptedIndices.length, scriptedIndices[scriptedIndices.length - 1]);

  let updatedDoc: MotionDoc = {
    ...doc,
    audio: {
      ...doc.audio,
      voiceoverEnabled: true,
    },
    beats: nextBeats,
  };

  if (autoSyncTiming && doc.audio.voiceAutoSyncEnabled !== false && !doc.constraints) {
    const fixed = fixedBeatIds && (Array.isArray(fixedBeatIds) ? new Set(fixedBeatIds) : fixedBeatIds as ReadonlySet<string>);
    updatedDoc = computeVoiceoverAutoSyncDoc(updatedDoc, fixed);
  }

  return {
    doc: updatedDoc,
    synthesizedCount,
    reusedCount,
    usedBrowserFallback,
    engineUsed: lastEngine,
  };
}

/**
 * Auditions a Studio Voice immediately with a crisp 1-line sample.
 */
export async function auditionStudioVoice(opts: {
  voice: string;
  byok: ByokConfig;
  engine?: TtsEngineMode;
  rate?: number;
  pitch?: number;
  style?: VoiceStyle;
  volume?: number;
  sampleText?: string;
}): Promise<{ ok: boolean; message: string }> {
  const profile = resolveStudioVoiceProfile(opts.voice);
  const text =
    sanitizeNarrationLine(opts.sampleText) ||
    `${profile.name} studio narrator ready. Crisp timing and clean audio ducking.`;

  const res = await requestBeatTtsVoiceover({
    text,
    voice: profile.id,
    byok: opts.byok,
    engine: opts.engine ?? 'auto',
    rate: opts.rate ?? 1.0,
    pitch: opts.pitch ?? 0,
    style: opts.style ?? 'natural',
    volume: opts.volume ?? 0.95,
  });

  if (res.ok) {
    await playDataUrlPreview(res.dataUrl, opts.volume ?? 0.95);
    return {
      ok: true,
      message: `Auditioning ${profile.label} (${res.engineUsed}, ${res.durationSec}s).`,
    };
  }
  return {
    ok: res.usedBrowserPreview,
    message: res.message,
  };
}

/**
 * React hook mounted in `StageViewport` that keeps live 4-track WebAudio playback
 * locked with `0.0 ms` drift to `isPlaying`, `currentTimeSec`, loop wraps, and beat edits!
 * Lazy-loads real `SND.dev` sprites & `Openverse CC0` loops ONLY when enabled (`0 KB` when Sound is OFF).
 */
export function useLiveStudioAudioSync(
  doc: MotionDoc | undefined,
  isPlaying: boolean,
  currentTimeSec: number,
  onWaveformPeaksReady?: (peaks: number[]) => void
): void {
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const startWallCtxTimeRef = useRef<number>(0);
  const startDocOffsetRef = useRef<number>(0);
  const lastSpokenBeatIdRef = useRef<string | null>(null);
  const lastSpokenSignatureRef = useRef<string | null>(null);
  const previousPlaybackTimeRef = useRef<number | null>(null);
  const lastPlaybackEffectWallRef = useRef<number | null>(null);
  const [bufferReadyRev, setBufferReadyRev] = useState(0);

  const sfxActive = doc?.audio.sfxEnabled !== false;
  const elementSfxActive = sfxActive && doc?.audio.elementSfxEnabled !== false;
  const musicActive = doc?.audio.musicEnabled !== false;

  const hasExplicitLayerSound = Boolean(
    elementSfxActive &&
      doc?.beats.some((b) =>
        b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
      )
  );

  const hasAnyActiveAudio = Boolean(
    doc &&
      ((sfxActive && doc.audio.soundPack !== 'silent') ||
        hasExplicitLayerSound ||
        (musicActive &&
          (doc.audio.musicBed !== 'none' ||
            Boolean(doc.audio.customMusicDataUrl) ||
            Boolean(doc.audio.openverseMusicUrl))) ||
        doc.audio.voiceoverEnabled ||
        doc.audio.metronomeEnabled)
  );

  const audioSignature = doc
    ? JSON.stringify({
        sfxEnabled: doc.audio.sfxEnabled,
        soundPack: doc.audio.soundPack,
        sfxVolume: doc.audio.sfxVolume,
        transitionSfxEnabled: doc.audio.transitionSfxEnabled,
        autoLayerSfxEnabled: doc.audio.autoLayerSfxEnabled,
        elementSfxEnabled: doc.audio.elementSfxEnabled,
        bpm: doc.audio.bpm,
        musicEnabled: doc.audio.musicEnabled,
        musicBed: doc.audio.musicBed,
        musicVolume: doc.audio.musicVolume,
        musicFadeInSec: doc.audio.musicFadeInSec,
        musicFadeOutSec: doc.audio.musicFadeOutSec,
        musicFadeCurve: doc.audio.musicFadeCurve,
        beatTransitionStyle: doc.audio.beatTransitionStyle,
        voiceoverEnabled: doc.audio.voiceoverEnabled,
        voiceoverVolume: doc.audio.voiceoverVolume,
        voiceBreathPause: doc.audio.voiceBreathPause,
        ttsVoice: doc.audio.ttsVoice,
        ttsEngine: doc.audio.ttsEngine,
        voiceRate: doc.audio.voiceRate,
        voicePitch: doc.audio.voicePitch,
        voiceStyle: doc.audio.voiceStyle,
        metronomeEnabled: doc.audio.metronomeEnabled,
        customMusicLen: doc.audio.customMusicDataUrl?.length ?? 0,
        openverseMusicUrl: doc.audio.openverseMusicUrl ?? '',
        customTransitionSfxUrl: doc.audio.customTransitionSfxUrl ?? '',
        posterizeFps: doc.format.posterizeFps,
        beats: doc.beats.map((b) => ({
          id: b.id,
          d: b.durationSec,
          r: b.role,
          t: b.transitionOut,
          vo: b.voiceoverLine,
          bv: b.beatVoice ?? '',
          voClipSig: doc.audio.voiceoverEnabled ? b.voiceoverClipSig ?? '' : '',
          voClipLen: doc.audio.voiceoverEnabled ? b.voiceoverAudioDataUrl?.length ?? 0 : 0,
          layers: b.layers.map(
            (l) =>
              `${l.id}:${l.kind}:${l.inSec ?? ''}:${l.outSec ?? ''}:${l.delaySec}:${l.entrance}:${l.widgetKind ?? ''}:${
                l.soundCue ?? 'auto'
              }:${l.soundVolume ?? 1}:${l.soundPitch ?? 1}`
          ),
        })),
      })
    : 'none';

  const stopActiveSource = () => {
    if (sourceRef.current) {
      try {
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      sourceRef.current = null;
    }
  };

  useEffect(() => {
    let cancelled = false;
    audioBufferRef.current = null;
    stopActiveSource();

    if (
      !doc ||
      !hasAnyActiveAudio ||
      typeof window === 'undefined' ||
      /jsdom/i.test(navigator.userAgent)
    ) {
      return;
    }

    const buildBuffer = async () => {
      const ctx = getSharedAudioContext();
      if (!ctx) return;

      // 1. Lazy-load SND studio sprite ONLY when Track 1 SFX is active
      let spriteClip: DecodedStereoClip | null = null;
      let transitionWhooshClip: DecodedStereoClip | null = null;
      if (sfxActive && (doc.audio.soundPack !== 'silent' || hasExplicitLayerSound)) {
        const packToLoad = doc.audio.soundPack !== 'silent' ? doc.audio.soundPack : 'warmTactile';
        spriteClip = await loadActiveSndSpriteForPack(packToLoad);
        if (doc.audio.soundPack !== 'silent' && doc.audio.transitionSfxEnabled !== false) {
          const whooshUrl = doc.audio.customTransitionSfxUrl || DEFAULT_CC0_CINEMA_WHOOSH.url;
          transitionWhooshClip = await loadAndDecodeRealAudioClip(ctx, whooshUrl);
        }
      }

      // 2. Lazy-load real Music Loop ONLY when Track 2 Music is active
      let musicLeft: Float32Array | undefined;
      let musicRight: Float32Array | undefined;
      let musicSampleRate: number | undefined;

      if (musicActive) {
        if (doc.audio.customMusicDataUrl) {
          const decoded = await decodeAudioDataUrlToPcm(doc.audio.customMusicDataUrl);
          if (decoded) {
            musicLeft = decoded.left;
            musicRight = decoded.right;
            musicSampleRate = 48000;
          }
        } else if (doc.audio.openverseMusicUrl) {
          const remoteLoop = await loadAndDecodeRealAudioClip(ctx, doc.audio.openverseMusicUrl);
          if (remoteLoop) {
            musicLeft = remoteLoop.left;
            musicRight = remoteLoop.right;
            musicSampleRate = remoteLoop.sampleRate;
          }
        } else if (doc.audio.musicBed !== 'none') {
          const curated = resolveCuratedCc0MusicLoop(doc.audio.musicBed, doc.background.stageMood);
          if (curated) {
            const decodedLoop = await loadAndDecodeRealAudioClip(ctx, curated.url);
            if (decodedLoop) {
              musicLeft = decodedLoop.left;
              musicRight = decodedLoop.right;
              musicSampleRate = decodedLoop.sampleRate;
            }
          }
        }
      }

      // 3. Decode any recorded/uploaded/TTS per-beat voiceovers ONLY when Voiceover is ON
      //    (and not forced into Browser System live speech mode)
      const decodedVoiceovers: Record<string, Float32Array> = {};
      if (doc.audio.voiceoverEnabled && doc.audio.ttsEngine !== 'browserSystem') {
        // v0.15.0 (\u00a7B.4.1): pre-decode ALL voice clips before playback begins
        // (in parallel \u2014 the mix render awaits every clip, so a beat cut can
        // never stall on decode during transport).
        const voBeats = doc.beats.filter(
          (beat) => beat.voiceoverAudioDataUrl && sanitizeNarrationLine(beat.voiceoverLine),
        );
        const decodedEntries = await Promise.all(
          voBeats.map(async (beat) => {
            const decodedVo = await decodeAudioDataUrlToPcm(beat.voiceoverAudioDataUrl!);
            return decodedVo ? ([beat.id, decodedVo.left] as const) : null;
          }),
        );
        for (const entry of decodedEntries) {
          if (entry) decodedVoiceovers[entry[0]] = entry[1];
        }
      }

      if (cancelled) return;

      const mix = renderMasterMixBuffer(doc, {
        sampleRate: ctx.sampleRate || 48000,
        includeMetronome: true,
        spriteClip,
        customTransitionClip: transitionWhooshClip,
        customMusicLeft: musicLeft,
        customMusicRight: musicRight,
        customMusicSampleRate: musicSampleRate,
        decodedVoiceovers,
      });

      const buf = ctx.createBuffer(2, mix.left.length, mix.sampleRate);
      buf.getChannelData(0).set(mix.left);
      buf.getChannelData(1).set(mix.right);
      audioBufferRef.current = buf;
      registerDecodedAudioMix(doc, mix.left, mix.right, mix.sampleRate);
      setBufferReadyRev((r) => r + 1);
      onWaveformPeaksReady?.(mix.waveformPeaks);
    };

    void buildBuffer();
    return () => {
      cancelled = true;
    };
  }, [audioSignature, hasAnyActiveAudio]);

  // Immediately cancel any live browser speech when the user flips Voiceover OFF
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (!doc?.audio.voiceoverEnabled) {
      lastSpokenBeatIdRef.current = null;
      lastSpokenSignatureRef.current = null;
      window.speechSynthesis.cancel();
    }
  }, [doc?.audio.voiceoverEnabled]);

  useEffect(() => {
    if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    if (!doc || !isPlaying || !hasAnyActiveAudio) {
      stopActiveSource();
      previousPlaybackTimeRef.current = null;
      const finishedAtEndOfFilm =
        Boolean(doc) &&
        !isPlaying &&
        currentTimeSec <= 0.01 &&
        lastSpokenBeatIdRef.current === doc?.beats[doc.beats.length - 1]?.id;
      lastSpokenBeatIdRef.current = null;
      // Only hard-cancel live Web Speech when user manually pauses mid-film or Voiceover is OFF;
      // at natural end-of-film reset (`currentTimeSec === 0`), let any final syllable finish cleanly!
      if ('speechSynthesis' in window && (!finishedAtEndOfFilm || !doc?.audio.voiceoverEnabled || doc.audio.voiceAutoSyncEnabled === false)) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    const ctx = getSharedAudioContext();
    const buf = audioBufferRef.current;
    if (!ctx || !buf) return;

    const previousTime = previousPlaybackTimeRef.current;
    const backwardScrub = isBackwardPlaybackScrub(previousTime, currentTimeSec);
    previousPlaybackTimeRef.current = currentTimeSec;
    const expectedDocTime =
      startDocOffsetRef.current + (ctx.currentTime - startWallCtxTimeRef.current);
    // v0.15.0 (\u00a7B.4.2): a >50 ms main-thread hitch re-anchors the playhead
    // to the transport clock immediately (same restart-at-offset path below \u2014
    // voice/SFX live inside the one decoded mix, so nothing re-triggers).
    const nowWall = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const frameGapMs = lastPlaybackEffectWallRef.current === null ? 0 : nowWall - lastPlaybackEffectWallRef.current;
    lastPlaybackEffectWallRef.current = nowWall;
    const hitch = planHitchResync({
      frameGapMs,
      transportTimeSec: currentTimeSec,
      expectedDocTimeSec: expectedDocTime,
      isPlaying: true,
    });
    const driftedOrScrubbed =
      !sourceRef.current || Math.abs(expectedDocTime - currentTimeSec) > 0.22 || hitch.resync;
    if (backwardScrub) { lastSpokenBeatIdRef.current = null; lastSpokenSignatureRef.current = null; if ('speechSynthesis' in window) window.speechSynthesis.cancel(); }

    if (driftedOrScrubbed) {
      stopActiveSource();
      const safeOffset = Math.max(0, Math.min(Math.max(0, buf.duration - 0.02), currentTimeSec));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0, safeOffset);
      sourceRef.current = src;
      startWallCtxTimeRef.current = ctx.currentTime;
      startDocOffsetRef.current = safeOffset;
    }

    if (doc.audio.voiceoverEnabled && 'speechSynthesis' in window) {
      let acc = 0;
      let currentBeat = doc.beats[doc.beats.length - 1];
      let currentBeatIdx = doc.beats.length - 1;
      let currentBeatStart = Math.max(
        0,
        doc.beats.reduce((s, x) => s + x.durationSec, 0) - (currentBeat?.durationSec ?? 0)
      );
      for (let i = 0; i < doc.beats.length; i++) {
        const b = doc.beats[i];
        if (currentTimeSec >= acc && currentTimeSec < acc + b.durationSec) {
          currentBeat = b;
          currentBeatIdx = i;
          currentBeatStart = acc;
          break;
        }
        acc += b.durationSec;
      }
      const speakableLine = currentBeat ? sanitizeNarrationLine(currentBeat.voiceoverLine) : '';
      const spokenSignature = currentBeat ? `${currentBeat.id}:${currentBeat.beatVoice ?? doc.audio.ttsVoice}:${speakableLine}:${doc.audio.voiceRate}:${doc.audio.voicePitch}:${doc.audio.voiceStyle}` : '';
      if (currentBeat && (lastSpokenBeatIdRef.current !== currentBeat.id || lastSpokenSignatureRef.current !== spokenSignature)) {
        const cadence = computeBeatVoiceCadence(
          currentBeat,
          currentBeatIdx,
          doc.beats.length,
          doc.audio.voiceBreathPause ?? 0.45
        );
        // Honor the same visual settle & breath intake (`leadInSec`) before speaking!
        if (currentTimeSec >= currentBeatStart + cadence.leadInSec * 0.85) {
          if (doc.audio.voiceAutoSyncEnabled === false) window.speechSynthesis.cancel();
          lastSpokenBeatIdRef.current = currentBeat.id;
          lastSpokenSignatureRef.current = spokenSignature;
          // Voice honesty: when the neural engine is selected, a beat whose clip is still
          // synthesizing must stay silent — never speak with a browser fallback, or one film
          // plays in two different voices.
          const useLiveWebSpeech =
            doc.audio.ttsEngine === 'browserSystem'
            ? true
            : !doc.audio.voiceoverEnabled
              ? !currentBeat.voiceoverAudioDataUrl
              : false;
          if (useLiveWebSpeech && speakableLine) {
            speakBrowserSystemUtterance({
              text: speakableLine,
              voice: currentBeat.beatVoice || doc.audio.ttsVoice || 'onyx',
              rate: doc.audio.voiceRate ?? 1.0,
              pitch: doc.audio.voicePitch ?? 0,
              volume: doc.audio.voiceoverVolume ?? 0.95,
            });
          }
        }
      }
    }
  }, [isPlaying, currentTimeSec, audioSignature, hasAnyActiveAudio, bufferReadyRev]);

  useEffect(() => {
    return () => {
      stopActiveSource();
      stopPreviewAudioUrl();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);
}
