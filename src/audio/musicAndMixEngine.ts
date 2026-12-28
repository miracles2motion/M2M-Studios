import type { MotionDoc, RenderDiagnosticEntry } from '../types/motionDoc';
import { compileMotionEvents, type MotionAudioEvent } from './eventsBus';
import { extractRealCueFromSprite, resolveCueMixStartSample } from './foleySynth';
import type { DecodedStereoClip } from './openverseAudioClient';
import { computeBeatVoiceCadence } from './voiceCatalog';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { isBeatTimingFixed, syncMeasuredVoiceoverTiming } from './voiceoverState';

export interface DecodedBeatVoiceover {
  beatId: string;
  channels: Float32Array[];
  sampleRate: number;
}

export interface MasterMixOptions {
  sampleRate?: number;
  /** True ONLY in live Studio preview when user toggles Beat-Grid Click ON; always false in MP4 export! */
  includeMetronome?: boolean;
  /** Decoded real SND.dev studio sprite (`01` | `02` | `03`) — zero synthetic oscillators! */
  spriteClip?: DecodedStereoClip | null;
  /** Optional decoded real CC0 transition SFX clip (e.g. Openverse CC0 whoosh) */
  customTransitionClip?: DecodedStereoClip | null;
  /** Decoded real music loop / custom uploaded audio samples */
  customMusicLeft?: Float32Array;
  customMusicRight?: Float32Array;
  customMusicSampleRate?: number;
  /** Optional decoded per-beat voiceover PCM clips */
  decodedVoiceovers?: Record<string, Float32Array>;
  /** Explicit fixed beat IDs; plan membership alone is never a timing lock. */
  preserveBeatIds?: ReadonlySet<string>;
}

export interface MasterMixResult {
  sampleRate: number;
  durationSec: number;
  left: Float32Array;
  right: Float32Array;
  peakLinear: number;
  peakDbfs: number;
  events: MotionAudioEvent[];
  waveformPeaks: number[];
  worstSyncOffsetMs: number;
}

export interface SunoPromptOption {
  id: string;
  title: string;
  styleTags: string;
  structurePrompt: string;
}

const MINUS_ONE_DBFS_LINEAR = Math.pow(10, -1.0 / 20); // 0.8912509

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes `barCount` normalized `[0.04..1.0]` peak bars from a mono or stereo signal
 * for instant rendering inside the Studio Timeline Audio & Foley Lane.
 */
export function computeWaveformPeaks(
  left: Float32Array,
  right?: Float32Array,
  barCount = 72
): number[] {
  const n = left.length;
  if (n === 0 || barCount <= 0) {
    return Array.from({ length: Math.max(1, barCount) }, () => 0.06);
  }
  const step = Math.max(1, Math.floor(n / barCount));
  const raw: number[] = [];
  let globalMax = 1e-5;

  for (let b = 0; b < barCount; b++) {
    const start = b * step;
    const end = b === barCount - 1 ? n : Math.min(n, start + step);
    let maxVal = 0;
    for (let i = start; i < end; i++) {
      const l = Math.abs(left[i] ?? 0);
      const r = right ? Math.abs(right[i] ?? 0) : l;
      const v = Math.max(l, r);
      if (v > maxVal) maxVal = v;
    }
    raw.push(maxVal);
    if (maxVal > globalMax) globalMax = vMaxSafe(maxVal, globalMax);
  }

  return raw.map((v) => Number(Math.max(0.05, Math.min(1, v / globalMax)).toFixed(3)));
}

function vMaxSafe(a: number, b: number): number {
  return a > b ? a : b;
}

/**
 * Renders Track 2 from a REAL decoded audio loop (`customLeft` / `customRight` — curated CC0 loop,
 * Openverse CC0 track, or uploaded custom `.mp3`/`.wav`) with seamless loop crossfading,
 * automatic `-8 dB` Voiceover Sidechain Ducking, and `1.2s` CTA S-curve fade-out.
 * Never generates synthetic oscillator tones — outputs clean silence when no real track is active.
 */
export function renderBpmMusicStem(
  doc: MotionDoc,
  totalSamples: number,
  sampleRate: number,
  voActiveEnvelope: Float32Array,
  customLeft?: Float32Array,
  customRight?: Float32Array,
  customSampleRate?: number
): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const musicVol = doc.audio.musicVolume;

  const hasMusicSource =
    doc.audio.musicEnabled !== false &&
    (doc.audio.musicBed !== 'none' ||
      Boolean(doc.audio.customMusicDataUrl) ||
      Boolean(doc.audio.openverseMusicUrl));

  if (
    musicVol <= 0.001 ||
    !hasMusicSource ||
    !customLeft ||
    customLeft.length < 32
  ) {
    return { left, right };
  }

  const totalSec = totalSamples / sampleRate;
  const fadeInSec = Math.min(totalSec * 0.45, Math.max(0, doc.audio.musicFadeInSec ?? 0.8));
  const fadeOutWindowSec = Math.min(totalSec * 0.48, Math.max(0, doc.audio.musicFadeOutSec ?? 1.6));
  const fadeCurve = doc.audio.musicFadeCurve ?? 'sCurve';
  const beatTransStyle = doc.audio.beatTransitionStyle ?? 'subtleDip';

  const evalFadeProgress = (u: number): number => {
    const c = Math.max(0, Math.min(1, u));
    if (fadeCurve === 'linear') return c;
    if (fadeCurve === 'cinematicSwell') return c * c * c;
    return c * c * (3 - 2 * c); // sCurve
  };

  // Precompute beat cut timestamps (excluding 0 and end) for musical beat-transition breathing!
  const cutTimes: number[] = [];
  let ctaStartSec = totalSec * 0.78;
  let acc = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    if (i > 0) cutTimes.push(acc);
    if (doc.beats[i].role === 'cta' || i === doc.beats.length - 1) {
      ctaStartSec = acc;
    }
    acc += doc.beats[i].durationSec;
  }

  const srcSr = customSampleRate && customSampleRate > 0 ? customSampleRate : sampleRate;
  const srRatio = srcSr / sampleRate;
  const srcLen = customLeft.length;
  const srcRight = customRight && customRight.length === srcLen ? customRight : customLeft;
  const crossfadeSamples = Math.min(Math.floor(srcLen * 0.08), Math.round(srcSr * 0.18));

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const fadeIn = fadeInSec <= 0.01 ? 1 : evalFadeProgress(t / fadeInSec);
    const fadeOut =
      fadeOutWindowSec <= 0.01
        ? 1
        : evalFadeProgress((totalSec - t) / fadeOutWindowSec);

    // Beat-transition envelope (subtle dip on cut or riser swell into cut)
    let cutMod = 1.0;
    if (beatTransStyle !== 'none' && cutTimes.length > 0) {
      for (let cIdx = 0; cIdx < cutTimes.length; cIdx++) {
        const dt = t - cutTimes[cIdx];
        if (Math.abs(dt) < 0.32) {
          const bell = Math.cos((dt / 0.32) * (Math.PI * 0.5));
          if (beatTransStyle === 'subtleDip') {
            cutMod *= 1 - 0.18 * bell * bell;
          } else if (beatTransStyle === 'riserSwell') {
            cutMod *= 1 + 0.16 * bell * bell;
          }
        }
      }
    }

    // -8 dB sidechain ducking (`0.398x`) whenever voiceover is active!
    const voStrength = voActiveEnvelope[i] ?? 0;
    const duckGain = 1 - voStrength * (1 - dbToLinear(-8));
    const revealLift = 1 + 0.08 * smoothstep(ctaStartSec - 0.3, ctaStartSec + 0.3, t);
    const masterGain = musicVol * fadeIn * fadeOut * cutMod * duckGain * revealLift;

    const srcPos = (i * srRatio) % srcLen;
    const idx0 = Math.floor(srcPos);
    const idx1 = (idx0 + 1) % srcLen;
    const frac = srcPos - idx0;

    let sampleL = customLeft[idx0] * (1 - frac) + customLeft[idx1] * frac;
    let sampleR = srcRight[idx0] * (1 - frac) + srcRight[idx1] * frac;

    // Micro loop-boundary crossfade so seamless loop restarts never click
    if (crossfadeSamples > 8 && idx0 > srcLen - crossfadeSamples) {
      const wrapAlpha = (idx0 - (srcLen - crossfadeSamples)) / crossfadeSamples;
      const headIdx = idx0 - (srcLen - crossfadeSamples);
      sampleL = sampleL * (1 - wrapAlpha) + customLeft[headIdx] * wrapAlpha;
      sampleR = sampleR * (1 - wrapAlpha) + srcRight[headIdx] * wrapAlpha;
    }

    left[i] = sampleL * masterGain;
    right[i] = sampleR * masterGain;
  }

  return { left, right };
}

/**
 * Applies a transparent soft-knee `-1.0 dBFS` (`0.89125`) master brickwall limiter
 * across stereo channels so combined Foley + Music + Voiceover stems NEVER clip above `-1.0 dBFS`.
 */
export function applyMasterBrickwallLimiter(
  left: Float32Array,
  right: Float32Array,
  ceiling = MINUS_ONE_DBFS_LINEAR
): { peakLinear: number; peakDbfs: number } {
  const n = left.length;
  const kneeStart = ceiling * 0.78;
  const kneeSpan = ceiling - kneeStart;
  let envGain = 1.0;
  let peakLinear = 0;

  for (let i = 0; i < n; i++) {
    const absMax = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    let targetGain = 1.0;

    if (absMax > kneeStart) {
      const excess = absMax - kneeStart;
      const compressed = kneeStart + kneeSpan * Math.tanh(excess / Math.max(1e-6, kneeSpan));
      targetGain = Math.min(1.0, compressed / absMax);
    }

    if (targetGain < envGain) {
      envGain = targetGain;
    } else {
      envGain = envGain + (1.0 - envGain) * 0.0012;
    }

    left[i] = Math.max(-ceiling, Math.min(ceiling, left[i] * envGain));
    right[i] = Math.max(-ceiling, Math.min(ceiling, right[i] * envGain));

    const outMax = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (outMax > peakLinear) peakLinear = outMax;
  }

  const peakDbfs = peakLinear > 1e-8 ? Number((20 * Math.log10(peakLinear)).toFixed(2)) : -96;
  return { peakLinear, peakDbfs };
}

/**
 * Renders the deterministic 4-Track Master Mix (`48,000 Hz` stereo `Float32Array`s)
 * exclusively from REAL decoded audio samples (`SND.dev` sprites + `Openverse CC0` / uploaded loops + VO):
 *  - Track 1: `window.EVENTS` Peak-Aligned Real SND/CC0 Foley
 *  - Track 2: Real CC0 Loop or Uploaded Custom Track (with `-8 dB` VO sidechain ducking & `1.2s` CTA fade)
 *  - Track 3: Voiceover Stem (decoded mic/file/TTS clips + script sidechain envelope)
 *  - Track 4: Beat-Grid Click (`includeMetronome: true` ONLY in Studio preview, NEVER in MP4 export!)
 */
export function renderMasterMixBuffer(
  doc: MotionDoc,
  opts: MasterMixOptions = {}
): MasterMixResult {
  const sampleRate = opts.sampleRate ?? 48000;
  if (doc.audio.voiceoverEnabled && doc.audio.voiceAutoSyncEnabled !== false && !doc.constraints && opts.decodedVoiceovers) {
    doc = { ...doc, beats: doc.beats.map((beat) => {
      const clip = opts.decodedVoiceovers?.[beat.id];
      return clip && clip.length > 0 && !isBeatTimingFixed(doc, beat, opts.preserveBeatIds) ? { ...beat, voiceoverDurationSec: clip.length / sampleRate } : beat;
    }) };
  }
  doc = syncMeasuredVoiceoverTiming(doc, opts.preserveBeatIds);
  const nominalDurationSec = Math.max(
    0.5,
    doc.beats.reduce((sum, b) => sum + b.durationSec, 0)
  );

  const breathPause = doc.audio.voiceBreathPause ?? 0.45;
  const totalBeats = doc.beats.length;

  // Auto-sync mode extends to protect decoded speech; manual timing clips every decoded line at its beat boundary.
  let requiredVoEndSec = nominalDurationSec;
  if (doc.audio.voiceoverEnabled && doc.audio.voiceAutoSyncEnabled !== false && opts.decodedVoiceovers && totalBeats > 0) {
    let cursor = 0;
    doc.beats.forEach((beat, bIdx) => {
      const clip = opts.decodedVoiceovers?.[beat.id];
      if (clip && clip.length > 0 && !isBeatTimingFixed(doc, beat, opts.preserveBeatIds)) {
        const cadence = computeBeatVoiceCadence(beat, bIdx, totalBeats, breathPause);
        const tailPad = bIdx === totalBeats - 1 ? Math.max(0.85, cadence.breathAfterSec * 0.5) : 0.25;
        const clipEndSec = cursor + cadence.leadInSec + clip.length / sampleRate + tailPad;
        if (beat.durationSec < clip.length / sampleRate + 0.35 && clipEndSec > requiredVoEndSec) {
          requiredVoEndSec = clipEndSec;
        }
      }
      cursor += beat.durationSec;
    });
  }

  const durationSec = Math.max(nominalDurationSec, Number(requiredVoEndSec.toFixed(3)));
  const totalSamples = Math.max(1, Math.ceil(durationSec * sampleRate));

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const voEnvelope = new Float32Array(totalSamples);

  // v0.15.0 (§B.4.3): precompute every beat's voice onset so a clip with
  // `voiceCrossBeatOverflow` can finish across the cut, clamped 40 ms
  // before the next onset instead of being hard-chopped mid-word.
  const crossBeatOverflow = doc.audio.voiceCrossBeatOverflow === true;
  const voiceOnsetsSec: number[] = [];
  {
    let onsetCursor = 0;
    doc.beats.forEach((beat, bIdx) => {
      voiceOnsetsSec.push(onsetCursor + computeBeatVoiceCadence(beat, bIdx, totalBeats, breathPause).leadInSec);
      onsetCursor += beat.durationSec;
    });
  }

  // 1. Track 3 — Voiceover Stem & Breathing Sidechain Ducking Envelope (strictly gated by `doc.audio.voiceoverEnabled`!)
  let beatStartCursor = 0;
  doc.beats.forEach((beat, bIdx) => {
    const cadence = computeBeatVoiceCadence(beat, bIdx, totalBeats, breathPause);
    const decodedVo =
      doc.audio.voiceoverEnabled && (!beat.voiceoverLine?.trim() || sanitizeNarrationLine(beat.voiceoverLine))
        ? opts.decodedVoiceovers?.[beat.id]
        : undefined;
    const hasScriptVo = doc.audio.voiceoverEnabled && Boolean(sanitizeNarrationLine(beat.voiceoverLine));

    if (decodedVo && decodedVo.length > 0 && (doc.audio.voiceoverVolume ?? 0.95) > 0.001) {
      const startSample = Math.round((beatStartCursor + cadence.leadInSec) * sampleRate);
      const beatEndSample = Math.round((beatStartCursor + beat.durationSec) * sampleRate);
      let remainingInBeat = isBeatTimingFixed(doc, beat, opts.preserveBeatIds)
        ? Math.max(0, beatEndSample - startSample)
        : totalSamples - startSample;
      let overflowClipped = false;
      if (crossBeatOverflow && isBeatTimingFixed(doc, beat, opts.preserveBeatIds)) {
        const nextOnsetSec = voiceOnsetsSec[bIdx + 1];
        if (nextOnsetSec !== undefined) {
          const limitSample = Math.round(nextOnsetSec * sampleRate) - Math.round(0.04 * sampleRate);
          const overflowRoom = Math.max(0, limitSample - startSample);
          if (overflowRoom > remainingInBeat) {
            remainingInBeat = Math.min(totalSamples - startSample, overflowRoom);
            overflowClipped = decodedVo.length > remainingInBeat;
          }
        }
      }
      const maxLen = Math.max(0, Math.min(decodedVo.length, totalSamples - startSample, remainingInBeat));
      const voVol = doc.audio.voiceoverVolume ?? 0.95;
      const fadeInSamples = Math.min(Math.round(0.012 * sampleRate), Math.floor(maxLen / 6));
      const fadeOutSamples = Math.min(
        Math.round((overflowClipped ? 0.04 : 0.022) * sampleRate),
        Math.floor(maxLen / 4),
      );

      // Smooth 120ms sidechain pre-duck before narrator begins speaking
      const preDuckSamples = Math.round(0.12 * sampleRate);
      const duckStart = Math.max(0, startSample - preDuckSamples);
      for (let p = duckStart; p < Math.min(totalSamples, startSample); p++) {
        const u = (p - duckStart) / Math.max(1, startSample - duckStart);
        voEnvelope[p] = Math.max(voEnvelope[p], smoothstep(0, 1, u));
      }

      for (let i = 0; i < maxLen; i++) {
        const idx = startSample + i;
        let edgeGain = 1.0;
        if (fadeInSamples > 0 && i < fadeInSamples) {
          edgeGain = i / fadeInSamples;
        } else if (fadeOutSamples > 0 && i >= maxLen - fadeOutSamples) {
          edgeGain = (maxLen - 1 - i) / fadeOutSamples;
        }
        const s = decodedVo[i] * voVol * edgeGain;
        left[idx] += s;
        right[idx] += s;
        voEnvelope[idx] = 1.0;
      }

      // Smooth 220ms musical release during the breathing pause after the line finishes!
      const endSample = startSample + maxLen;
      const releaseSamples = Math.round(0.22 * sampleRate);
      const duckEnd = Math.min(totalSamples, endSample + releaseSamples);
      for (let r = endSample; r < duckEnd; r++) {
        const u = 1 - (r - endSample) / Math.max(1, releaseSamples);
        voEnvelope[r] = Math.max(voEnvelope[r], smoothstep(0, 1, u));
      }
    } else if (hasScriptVo && (doc.audio.voiceoverVolume ?? 0.95) > 0.001) {
      const activeDur = Math.max(
        0.4,
        beat.durationSec - cadence.leadInSec - cadence.breathAfterSec
      );
      const s0 = Math.round((beatStartCursor + cadence.leadInSec) * sampleRate);
      const s1 = Math.min(totalSamples, Math.round((beatStartCursor + cadence.leadInSec + activeDur) * sampleRate));
      for (let i = s0; i < s1; i++) {
        const u = (i - s0) / Math.max(1, s1 - s0);
        voEnvelope[i] = Math.max(
          voEnvelope[i],
          smoothstep(0, 0.08, u) * (1 - smoothstep(0.9, 1.0, u))
        );
      }
    }
    beatStartCursor += beat.durationSec;
  });

  // 2. Track 2 — Real CC0 / Custom Audio Loop Stem (sidechain-ducked under VO!)
  const music = renderBpmMusicStem(
    doc,
    totalSamples,
    sampleRate,
    voEnvelope,
    opts.customMusicLeft,
    opts.customMusicRight,
    opts.customMusicSampleRate
  );
  for (let i = 0; i < totalSamples; i++) {
    left[i] += music.left[i];
    right[i] += music.right[i];
  }

  // 3. Track 1 — `window.EVENTS` Peak-Aligned Real Studio Foley Stem (`snd-lib` + optional CC0 whoosh)
  const events = compileMotionEvents(doc);
  let worstSyncOffsetMs = 0;

  const hasExplicitLayerCues = events.some((e) => e.explicitLayerCue);

  if (
    doc.audio.sfxEnabled !== false &&
    (doc.audio.soundPack !== 'silent' || hasExplicitLayerCues) &&
    doc.audio.sfxVolume > 0.001 &&
    opts.spriteClip
  ) {
    events.forEach((evt, idx) => {
      // When global soundPack is 'silent', play ONLY explicitly opted-in individual layer cues!
      if (doc.audio.soundPack === 'silent' && !evt.explicitLayerCue) {
        return;
      }
      const cue = extractRealCueFromSprite({
        pack: doc.audio.soundPack,
        eventKind: evt.name,
        pitch: evt.pitch,
        targetSampleRate: sampleRate,
        variantIndex: idx,
        spriteClip: opts.spriteClip,
        customTransitionClip: opts.customTransitionClip,
        spriteSliceOverride: evt.spriteSlice,
        explicitPitchVarispeed: Boolean(evt.explicitLayerCue || evt.customPitchRange),
      });
      if (cue.samples.length === 0) return;

      const { startSample, anchorSample, targetSample } = resolveCueMixStartSample(
        cue,
        evt.t,
        evt.align
      );

      const clampedStart = Math.max(0, startSample);
      const actualAnchorSample = clampedStart + anchorSample;
      const offsetMs = (Math.abs(actualAnchorSample - targetSample) / sampleRate) * 1000;
      if (offsetMs > worstSyncOffsetMs) {
        worstSyncOffsetMs = offsetMs;
      }

      const gain = doc.audio.sfxVolume * dbToLinear(evt.gainDb + 16);
      const pan = ((evt.beatIndex % 3) - 1) * 0.12;
      const gainL = gain * (1 - pan);
      const gainR = gain * (1 + pan);
      const cueRight = cue.rightSamples && cue.rightSamples.length === cue.samples.length
        ? cue.rightSamples
        : cue.samples;

      const skipInCue = clampedStart - startSample;
      for (let k = skipInCue; k < cue.samples.length; k++) {
        const dst = clampedStart + (k - skipInCue);
        if (dst < 0 || dst >= totalSamples) break;
        left[dst] += cue.samples[k] * gainL;
        right[dst] += cueRight[k] * gainR;
      }
    });
  }

  // 4. Track 4 — Beat-Grid Click (Studio Preview ONLY — NEVER exported!)
  if (opts.includeMetronome && doc.audio.metronomeEnabled) {
    const beatPeriod = 60 / doc.audio.bpm;
    const totalBeats = Math.floor(durationSec / beatPeriod);
    const realTickCue = opts.spriteClip
      ? extractRealCueFromSprite({
          pack: doc.audio.soundPack === 'silent' ? 'warmTactile' : doc.audio.soundPack,
          eventKind: 'metric.tick',
          pitch: 1.0,
          targetSampleRate: sampleRate,
          variantIndex: 0,
          spriteClip: opts.spriteClip,
        })
      : null;

    for (let b = 0; b <= totalBeats; b++) {
      const tBeat = b * beatPeriod;
      const start = Math.round(tBeat * sampleRate);
      const isDownbeat = b % 4 === 0;
      const clickGain = isDownbeat ? 0.35 : 0.18;

      if (realTickCue && realTickCue.samples.length > 0) {
        for (let k = 0; k < realTickCue.samples.length && start + k < totalSamples; k++) {
          const s = realTickCue.samples[k] * clickGain;
          left[start + k] += s;
          right[start + k] += s;
        }
      } else {
        // Ultra-short 3ms neutral transient impulse (never a tonal beep!)
        const impulseLen = Math.max(4, Math.round(0.003 * sampleRate));
        for (let k = 0; k < impulseLen && start + k < totalSamples; k++) {
          const env = Math.exp((-k / impulseLen) * 5);
          const s = (k === 0 ? 0.45 : -0.18) * env * clickGain;
          left[start + k] += s;
          right[start + k] += s;
        }
      }
    }
  }

  // 5. Master `-1.0 dBFS` Soft-Knee Brickwall Limiter
  const { peakLinear, peakDbfs } = applyMasterBrickwallLimiter(left, right, MINUS_ONE_DBFS_LINEAR);
  const waveformPeaks = computeWaveformPeaks(left, right, 72);

  return {
    sampleRate,
    durationSec: Number(durationSec.toFixed(3)),
    left,
    right,
    peakLinear,
    peakDbfs,
    events,
    waveformPeaks,
    worstSyncOffsetMs: Number(worstSyncOffsetMs.toFixed(3)),
  };
}

/**
 * Runs an automated Sub-Frame Audio Sync & `-1.0 dBFS` Headroom Audit on `doc`
 * and produces a Flight-Recorder `RenderDiagnosticEntry` (`kind: 'audio_sync_audit'`).
 */
export function verifyAudioSyncAudit(
  doc: MotionDoc,
  sampleRate = 48000,
  spriteClip?: DecodedStereoClip | null
): {
  passed: boolean;
  frameBudgetMs: number;
  worstOffsetMs: number;
  peakDbfs: number;
  eventCount: number;
  diagnosticEntry: RenderDiagnosticEntry;
} {
  const started = Date.now();
  const mix = renderMasterMixBuffer(doc, {
    sampleRate,
    includeMetronome: false,
    spriteClip,
  });
  const frameBudgetMs = Number((1000 / doc.format.fps).toFixed(2));
  const warnings: string[] = [];

  if (mix.worstSyncOffsetMs >= frameBudgetMs) {
    warnings.push(
      `Worst Foley transient offset (${mix.worstSyncOffsetMs.toFixed(2)}ms) exceeded 1-frame budget (${frameBudgetMs}ms).`
    );
  }
  if (mix.peakLinear > MINUS_ONE_DBFS_LINEAR + 1e-4) {
    warnings.push(`Master bus exceeded -1.0 dBFS ceiling (${mix.peakDbfs} dBFS).`);
  }

  const diagnosticEntry: RenderDiagnosticEntry = {
    at: Date.now(),
    kind: 'audio_sync_audit',
    fps: doc.format.fps,
    resolution: doc.format.resolutionTier,
    durationMs: Math.max(1, Date.now() - started),
    worstAudioOffsetMs: mix.worstSyncOffsetMs,
    warnings,
  };

  return {
    passed: warnings.length === 0,
    frameBudgetMs,
    worstOffsetMs: mix.worstSyncOffsetMs,
    peakDbfs: mix.peakDbfs,
    eventCount: mix.events.length,
    diagnosticEntry,
  };
}

/**
 * Generates 3 BPM-matched Suno / Udio AI Music Prompts timed so the musical `[Drop]`
 * lands squarely on the film's Resolution / Hero Reveal beat (legacy master plan §5.2, archived outside the repo in Phase E).
 */
export function generateBpmMusicPrompts(doc: MotionDoc): SunoPromptOption[] {
  const bpm = doc.audio.bpm;
  const totalSec = doc.beats.reduce((s, b) => s + b.durationSec, 0);

  let dropTimeSec = Number((totalSec * 0.55).toFixed(1));
  let outroTimeSec = Number(
    Math.max(0, totalSec - doc.beats[doc.beats.length - 1].durationSec).toFixed(1)
  );
  let acc = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    const role = doc.beats[i].role;
    if (role === 'mechanism' || role === 'rule' || i === Math.floor(doc.beats.length * 0.6)) {
      dropTimeSec = Number(acc.toFixed(1));
      break;
    }
    acc += doc.beats[i].durationSec;
  }

  const moodVibe =
    doc.background.stageMood === 'espressoVelvet' || doc.background.stageMood === 'editorialIvory'
      ? 'Archival Chamber Minimal, Felt Piano, Bowed Cello Pulse, Documentary Warmth'
      : doc.background.stageMood === 'cyberViolet' || doc.background.stageMood === 'midnightNavy'
      ? 'Precision Analog Synth, Warm Sub Bass, Crisp Pluck Arpeggio, Clean Tech Cinema'
      : doc.background.stageMood === 'crimsonNoir' || doc.background.stageMood === 'studioCyclorama'
      ? 'Velvet Neo-Soul Minimal, Silky Rhodes Chords, Brushed Rim Groove, Luxury Editorial'
      : 'Modern Tactile Electronic, Marimba Harmonic Grid, Warm Analog Sub, Instrumental Only';

  const structure = `[Instrumental] [Tempo: ${bpm} BPM] [Total: ${totalSec.toFixed(
    1
  )}s]\n[Intro 0.0s–${Math.min(3.5, dropTimeSec * 0.5).toFixed(
    1
  )}s: Sparse tactile pulse, clean headroom]\n[Build -> ${dropTimeSec}s: Rising harmonic filter tension]\n[Drop @ ${dropTimeSec}s: Crisp harmonic lock on visual reveal, mix -9dB under voiceover]\n[Outro @ ${outroTimeSec}s–${totalSec.toFixed(
    1
  )}s: Warm chord resolve + 1.2s S-curve fade]`;

  return [
    {
      id: 'cinema-tailored',
      title: `${bpm} BPM Tailored Stage Score (${doc.background.stageMood})`,
      styleTags: `${bpm} BPM, ${moodVibe}, No Vocals, Clean -14 LUFS Studio Mix`,
      structurePrompt: structure,
    },
    {
      id: 'tactile-marimba',
      title: `${bpm} BPM Tactile Marimba & Felt Pulse`,
      styleTags: `${bpm} BPM, Muted Wooden Marimba, Felted Upright Piano, Deep Warm Sub, Apple Keynote Minimal, Instrumental`,
      structurePrompt: structure,
    },
    {
      id: 'documentary-drone',
      title: `${bpm} BPM Vox / Archival Tension Score`,
      styleTags: `${bpm} BPM, Warm Tape Mellotron, Subtle Ticking Polyrhythm, Intimate Documentary Underscore, Instrumental`,
      structurePrompt: structure,
    },
  ];
}
