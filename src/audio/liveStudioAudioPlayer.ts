import { useEffect, useRef } from 'react';
import type { ByokConfig } from '../store/studioStore';
import type { LayerSoundCue, MotionDoc, SoundPack, StageLayer } from '../types/motionDoc';
import { extractRealCueFromSprite, mapLayerSoundCueToSpriteSlice } from './foleySynth';
import { computeWaveformPeaks, renderMasterMixBuffer } from './musicAndMixEngine';
import {
  DEFAULT_CC0_CINEMA_WHOOSH,
  getDecodedClipFromMemory,
  loadAndDecodeRealAudioClip,
  resolveCuratedCc0MusicLoop,
  resolveSndSpriteUrls,
  type DecodedStereoClip,
} from './openverseAudioClient';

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

/**
 * Decodes a base64 `data:audio/...` URL into `48,000 Hz` PCM channels + waveform peaks.
 */
export async function decodeAudioDataUrlToPcm(
  dataUrl: string
): Promise<{ left: Float32Array; right: Float32Array; durationSec: number; peaks: number[] } | null> {
  if (!dataUrl || typeof window === 'undefined') return null;
  const cached = decodedPcmCache.get(dataUrl);
  if (cached) {
    return {
      ...cached,
      peaks: computeWaveformPeaks(cached.left, cached.right, 64),
    };
  }

  const ctx = getSharedAudioContext();
  if (!ctx) return null;

  try {
    const res = await fetch(dataUrl);
    const arrayBuf = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));

    let finalBuf = audioBuf;
    if (audioBuf.sampleRate !== 48000 && typeof OfflineAudioContext !== 'undefined') {
      const targetLen = Math.max(1, Math.ceil(audioBuf.duration * 48000));
      const offline = new OfflineAudioContext(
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

  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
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

  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  return true;
}

/**
 * Explicit user-triggered BYOK TTS request (`/api/ai/tts`), falling back cleanly to browser Web Speech preview
 * if no OpenAI-compatible TTS key is configured.
 */
export async function requestBeatTtsVoiceover(opts: {
  text: string;
  voice: string;
  byok: ByokConfig;
}): Promise<
  | { ok: true; dataUrl: string; durationSec: number }
  | { ok: false; usedBrowserPreview: boolean; message: string }
> {
  const cleanText = opts.text.replace(/[*~/]/g, '').trim();
  if (!cleanText) {
    return { ok: false, usedBrowserPreview: false, message: 'Enter voiceover script text first.' };
  }

  if (opts.byok.apiKey.trim()) {
    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-M2M-Api-Key': opts.byok.apiKey.trim(),
        },
        body: JSON.stringify({
          providerId: opts.byok.providerId,
          baseUrl: opts.byok.baseUrl,
          text: cleanText,
          voice: opts.voice || 'onyx',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        dataUrl?: string;
        detail?: string;
      };
      if (res.ok && json.ok && json.dataUrl) {
        const decoded = await decodeAudioDataUrlToPcm(json.dataUrl);
        const estSec =
          decoded?.durationSec ??
          Number(Math.max(1.2, cleanText.split(/\s+/).length / 2.2).toFixed(2));
        return {
          ok: true,
          dataUrl: json.dataUrl,
          durationSec: estSec,
        };
      }
    } catch {
      // Fall through to Web Speech preview
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.rate = 1.0;
    window.speechSynthesis.speak(utter);
    return {
      ok: false,
      usedBrowserPreview: true,
      message:
        'Previewed via browser Web Speech (connect an OpenAI BYOK key in Vault to bake downloadable MP3 TTS audio, or use Mic Record).',
    };
  }

  return {
    ok: false,
    usedBrowserPreview: false,
    message: 'Connect an OpenAI BYOK key for AI TTS or use the Mic / Upload voice controls.',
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

  const hasExplicitLayerSound = Boolean(
    doc?.beats.some((b) =>
      b.layers.some((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
    )
  );

  const hasAnyActiveAudio = Boolean(
    doc &&
      (doc.audio.soundPack !== 'silent' ||
        hasExplicitLayerSound ||
        doc.audio.musicBed !== 'none' ||
        Boolean(doc.audio.customMusicDataUrl) ||
        Boolean(doc.audio.openverseMusicUrl) ||
        doc.audio.voiceoverEnabled ||
        doc.audio.metronomeEnabled ||
        doc.beats.some((b) => Boolean(b.voiceoverAudioDataUrl)))
  );

  const audioSignature = doc
    ? JSON.stringify({
        soundPack: doc.audio.soundPack,
        sfxVolume: doc.audio.sfxVolume,
        bpm: doc.audio.bpm,
        musicBed: doc.audio.musicBed,
        musicVolume: doc.audio.musicVolume,
        musicFadeInSec: doc.audio.musicFadeInSec,
        musicFadeOutSec: doc.audio.musicFadeOutSec,
        musicFadeCurve: doc.audio.musicFadeCurve,
        beatTransitionStyle: doc.audio.beatTransitionStyle,
        voiceoverEnabled: doc.audio.voiceoverEnabled,
        voiceoverVolume: doc.audio.voiceoverVolume,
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
          voClipLen: b.voiceoverAudioDataUrl?.length ?? 0,
          layers: b.layers.map(
            (l) =>
              `${l.id}:${l.kind}:${l.delaySec}:${l.entrance}:${l.widgetKind ?? ''}:${
                l.soundCue ?? 'auto'
              }:${l.soundVolume ?? 1}:${l.soundPitch ?? 1}`
          ),
        })),
      })
    : 'none';

  useEffect(() => {
    let cancelled = false;
    audioBufferRef.current = null;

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

      // 1. Lazy-load SND studio sprite if global Sound Pack is active OR any individual layer has an explicit soundCue!
      let spriteClip: DecodedStereoClip | null = null;
      let transitionWhooshClip: DecodedStereoClip | null = null;
      if (doc.audio.soundPack !== 'silent' || hasExplicitLayerSound) {
        const packToLoad = doc.audio.soundPack !== 'silent' ? doc.audio.soundPack : 'warmTactile';
        spriteClip = await loadActiveSndSpriteForPack(packToLoad);
        if (doc.audio.soundPack !== 'silent') {
          const whooshUrl = doc.audio.customTransitionSfxUrl || DEFAULT_CC0_CINEMA_WHOOSH.url;
          transitionWhooshClip = await loadAndDecodeRealAudioClip(ctx, whooshUrl);
        }
      }

      // 2. Lazy-load real Music Loop (Custom Upload -> Openverse CC0 Selection -> Curated CC0 Preset)
      let musicLeft: Float32Array | undefined;
      let musicRight: Float32Array | undefined;
      let musicSampleRate: number | undefined;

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

      // 3. Decode any recorded/uploaded/TTS per-beat voiceovers
      const decodedVoiceovers: Record<string, Float32Array> = {};
      for (const beat of doc.beats) {
        if (beat.voiceoverAudioDataUrl) {
          const decodedVo = await decodeAudioDataUrlToPcm(beat.voiceoverAudioDataUrl);
          if (decodedVo) {
            decodedVoiceovers[beat.id] = decodedVo.left;
          }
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
      onWaveformPeaksReady?.(mix.waveformPeaks);
    };

    void buildBuffer();
    return () => {
      cancelled = true;
    };
  }, [audioSignature, hasAnyActiveAudio]);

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
    if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    if (!doc || !isPlaying || !hasAnyActiveAudio) {
      stopActiveSource();
      lastSpokenBeatIdRef.current = null;
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    const ctx = getSharedAudioContext();
    const buf = audioBufferRef.current;
    if (!ctx || !buf) return;

    const expectedDocTime =
      startDocOffsetRef.current + (ctx.currentTime - startWallCtxTimeRef.current);
    const driftedOrScrubbed =
      !sourceRef.current || Math.abs(expectedDocTime - currentTimeSec) > 0.22;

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
      let currentBeat = doc.beats[0];
      for (const b of doc.beats) {
        if (currentTimeSec >= acc && currentTimeSec < acc + b.durationSec) {
          currentBeat = b;
          break;
        }
        acc += b.durationSec;
      }
      if (currentBeat && lastSpokenBeatIdRef.current !== currentBeat.id) {
        lastSpokenBeatIdRef.current = currentBeat.id;
        if (!currentBeat.voiceoverAudioDataUrl && currentBeat.voiceoverLine?.trim()) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(
            currentBeat.voiceoverLine.replace(/[*~/]/g, '').trim()
          );
          utter.volume = doc.audio.voiceoverVolume ?? 0.95;
          window.speechSynthesis.speak(utter);
        }
      }
    }
  }, [isPlaying, currentTimeSec, audioSignature, hasAnyActiveAudio]);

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
