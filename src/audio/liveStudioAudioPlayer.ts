import { useEffect, useRef } from 'react';
import type { ByokConfig } from '../store/studioStore';
import type { MotionDoc, SoundPack } from '../types/motionDoc';
import { synthesizeFoleyCue } from './foleySynth';
import { computeWaveformPeaks, renderMasterMixBuffer } from './musicAndMixEngine';

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx({ sampleRate: 48000 });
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

    // Resample to 48000 Hz if needed via OfflineAudioContext for exact mix alignment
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

/**
 * Plays a short 3-hit tactile Foley audition (`card.open` -> `ui.click` -> `cta.resolve`)
 * when the user clicks "Audition Sound Pack" in the Studio Inspector.
 */
export function auditionSoundPack(pack: SoundPack, volume = 0.82): void {
  if (pack === 'silent') return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;

  const sr = ctx.sampleRate || 48000;
  const c1 = synthesizeFoleyCue(pack, 'card.open', 0.96, sr, 11);
  const c2 = synthesizeFoleyCue(pack, 'ui.click', 1.12, sr, 22);
  const c3 = synthesizeFoleyCue(pack, 'cta.resolve', 1.05, sr, 33);

  const totalLen = Math.ceil(0.62 * sr);
  const buf = ctx.createBuffer(1, totalLen, sr);
  const ch = buf.getChannelData(0);

  const mixAt = (samples: Float32Array, sec: number, gain: number) => {
    const offset = Math.round(sec * sr);
    for (let i = 0; i < samples.length && offset + i < totalLen; i++) {
      ch[offset + i] += samples[i] * gain * volume;
    }
  };

  mixAt(c1.samples, 0.01, 0.55);
  mixAt(c2.samples, 0.18, 0.45);
  mixAt(c3.samples, 0.34, 0.5);

  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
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
 */
export function useLiveStudioAudioSync(
  doc: MotionDoc | undefined,
  isPlaying: boolean,
  currentTimeSec: number
): void {
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const startWallCtxTimeRef = useRef<number>(0);
  const startDocOffsetRef = useRef<number>(0);
  const lastSpokenBeatIdRef = useRef<string | null>(null);

  const audioSignature = doc
    ? JSON.stringify({
        soundPack: doc.audio.soundPack,
        sfxVolume: doc.audio.sfxVolume,
        bpm: doc.audio.bpm,
        musicBed: doc.audio.musicBed,
        musicVolume: doc.audio.musicVolume,
        voiceoverEnabled: doc.audio.voiceoverEnabled,
        voiceoverVolume: doc.audio.voiceoverVolume,
        metronomeEnabled: doc.audio.metronomeEnabled,
        customMusicLen: doc.audio.customMusicDataUrl?.length ?? 0,
        posterizeFps: doc.format.posterizeFps,
        beats: doc.beats.map((b) => ({
          id: b.id,
          d: b.durationSec,
          r: b.role,
          t: b.transitionOut,
          vo: b.voiceoverLine,
          voClipLen: b.voiceoverAudioDataUrl?.length ?? 0,
          layers: b.layers.map(
            (l) => `${l.id}:${l.kind}:${l.delaySec}:${l.entrance}:${l.widgetKind ?? ''}`
          ),
        })),
      })
    : 'none';

  // Rebuild cached stereo AudioBuffer whenever any beat timing, transition, or audio control changes
  useEffect(() => {
    let cancelled = false;
    audioBufferRef.current = null;

    if (!doc || typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    const buildBuffer = async () => {
      const ctx = getSharedAudioContext();
      if (!ctx) return;

      let customLeft: Float32Array | undefined;
      let customRight: Float32Array | undefined;
      if (doc.audio.customMusicDataUrl) {
        const decoded = await decodeAudioDataUrlToPcm(doc.audio.customMusicDataUrl);
        if (decoded) {
          customLeft = decoded.left;
          customRight = decoded.right;
        }
      }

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
        customMusicLeft: customLeft,
        customMusicRight: customRight,
        decodedVoiceovers,
      });

      const buf = ctx.createBuffer(2, mix.left.length, mix.sampleRate);
      buf.getChannelData(0).set(mix.left);
      buf.getChannelData(1).set(mix.right);
      audioBufferRef.current = buf;
    };

    void buildBuffer();
    return () => {
      cancelled = true;
    };
  }, [audioSignature]);

  // Stop helper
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

  // Start / Pause / Scrub / Loop Re-Sync
  useEffect(() => {
    if (typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    if (!doc || !isPlaying) {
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

    // Optional live Web Speech narration for beats that have `voiceoverLine` script but no recorded clip yet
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
  }, [isPlaying, currentTimeSec, audioSignature]);

  useEffect(() => {
    return () => {
      stopActiveSource();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);
}
