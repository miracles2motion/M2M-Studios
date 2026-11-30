import type { MotionDoc, RenderDiagnosticEntry } from '../types/motionDoc';
import { compileMotionEvents, type MotionAudioEvent } from './eventsBus';
import { resolveCueMixStartSample, synthesizeFoleyCue } from './foleySynth';

export interface DecodedBeatVoiceover {
  beatId: string;
  channels: Float32Array[];
  sampleRate: number;
}

export interface MasterMixOptions {
  sampleRate?: number;
  /** True ONLY in live Studio preview when user toggles Beat-Grid Click ON; always false in MP4 export! */
  includeMetronome?: boolean;
  /** Optional decoded custom music track samples (resampled/matched to `sampleRate`) */
  customMusicLeft?: Float32Array;
  customMusicRight?: Float32Array;
  /** Optional decoded per-beat voiceover PCM clips */
  decodedVoiceovers?: Record<string, Float32Array>;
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
    if (maxVal > globalMax) globalMax = maxVal;
  }

  return raw.map((v) => Number(Math.max(0.05, Math.min(1, v / globalMax)).toFixed(3)));
}

export interface ProjectHarmonyProfile {
  keyLabel: string;
  chordRootsHz: [number, number, number, number];
  chordVoicing: [number, number, number, number];
  arpMultipliers: [number, number, number, number, number, number];
  chordChangeBeats: number;
}

function hashProjectAudioSeed(doc: MotionDoc): number {
  const raw = `${doc.title}|${doc.renderMode}|${doc.background.preset}|${doc.beats.length}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Resolves a project-unique harmonic scale, chord progression, and arpeggio contour
 * from `doc.background.stageMood` + deterministic project signature so no two projects
 * share a static stock loop when audio is enabled.
 */
export function resolveProjectHarmony(doc: MotionDoc): ProjectHarmonyProfile {
  const mood = doc.background.stageMood;
  const seed = hashProjectAudioSeed(doc);
  const semitoneOffset = (seed % 6) - 2; // -2 .. +3 semitones per project title/structure
  const transpose = Math.pow(2, semitoneOffset / 12);

  const baseProfiles: Record<
    string,
    {
      key: string;
      roots: [number, number, number, number];
      voicing: [number, number, number, number];
      arp: [number, number, number, number, number, number];
      beatsPerChord: number;
    }
  > = {
    obsidianCinema: {
      key: 'D Dorian Cinema',
      roots: [73.42, 65.41, 98.0, 110.0],
      voicing: [1, 1.1892, 1.4983, 2.2449],
      arp: [1, 1.4983, 2, 2.2449, 1.7818, 1.4983],
      beatsPerChord: 4,
    },
    midnightNavy: {
      key: 'F# Lydian Spatial',
      roots: [92.5, 103.83, 77.78, 138.59],
      voicing: [1, 1.3348, 1.4983, 1.8877],
      arp: [1, 1.3348, 1.4983, 2, 2.8284, 1.8877],
      beatsPerChord: 4,
    },
    crimsonNoir: {
      key: 'C Phrygian Noir',
      roots: [65.41, 69.3, 116.54, 98.0],
      voicing: [1, 1.1892, 1.4983, 1.7818],
      arp: [1, 1.1892, 1.4983, 1.7818, 2, 1.4983],
      beatsPerChord: 4,
    },
    cyberViolet: {
      key: 'E Synthwave Minor',
      roots: [82.41, 65.41, 98.0, 146.83],
      voicing: [1, 1.1892, 1.4983, 2.3784],
      arp: [1, 1.4983, 2, 2.3784, 2.9966, 2],
      beatsPerChord: 2,
    },
    emeraldMatrix: {
      key: 'G# Quartal Pulse',
      roots: [103.83, 82.41, 123.47, 92.5],
      voicing: [1, 1.3348, 1.7818, 2.6697],
      arp: [1, 1.3348, 1.7818, 2.6697, 2, 1.3348],
      beatsPerChord: 2,
    },
    espressoVelvet: {
      key: 'A Velvet Minor-7',
      roots: [110.0, 87.31, 73.42, 82.41],
      voicing: [1, 1.1892, 1.4983, 1.7818],
      arp: [1, 1.1892, 1.4983, 1.7818, 2.2449, 1.4983],
      beatsPerChord: 4,
    },
    editorialIvory: {
      key: 'F Chamber Maj7',
      roots: [87.31, 73.42, 116.54, 130.81],
      voicing: [1, 1.2599, 1.4983, 1.8877],
      arp: [1, 1.2599, 1.4983, 1.8877, 2.5198, 1.8877],
      beatsPerChord: 4,
    },
    warmPaper: {
      key: 'Bb Documentary Open-6',
      roots: [116.54, 77.78, 98.0, 87.31],
      voicing: [1, 1.2599, 1.6818, 2],
      arp: [1, 1.2599, 1.6818, 2, 1.6818, 1.2599],
      beatsPerChord: 4,
    },
    solarAmber: {
      key: 'G Mixolydian Uplift',
      roots: [98.0, 87.31, 130.81, 146.83],
      voicing: [1, 1.2599, 1.4983, 2.2449],
      arp: [1, 1.2599, 1.4983, 2, 2.2449, 1.4983],
      beatsPerChord: 2,
    },
    sageBotanical: {
      key: 'Eb Organic Maj9',
      roots: [77.78, 87.31, 130.81, 116.54],
      voicing: [1, 1.2599, 1.4983, 2.2449],
      arp: [1, 1.4983, 1.8877, 2.2449, 1.8877, 1.2599],
      beatsPerChord: 4,
    },
    alabasterGrid: {
      key: 'C Minimal Glass',
      roots: [130.81, 98.0, 110.0, 87.31],
      voicing: [1, 1.4983, 2, 2.2449],
      arp: [1, 1.4983, 2, 2.9966, 2.2449, 1.4983],
      beatsPerChord: 2,
    },
    studioCyclorama: {
      key: 'Db Neo-Soul 9th',
      roots: [69.3, 116.54, 92.5, 103.83],
      voicing: [1, 1.2599, 1.4983, 2.2449],
      arp: [1, 1.2599, 1.4983, 1.8877, 2.2449, 1.4983],
      beatsPerChord: 2,
    },
  };

  const chosen = baseProfiles[mood] ?? baseProfiles.obsidianCinema;
  // Rotate progression order slightly by project seed so same-mood projects still vary
  const rot = (seed >>> 3) % 4;
  const rotatedRoots: [number, number, number, number] = [
    Number((chosen.roots[rot % 4] * transpose).toFixed(3)),
    Number((chosen.roots[(rot + 1) % 4] * transpose).toFixed(3)),
    Number((chosen.roots[(rot + 2) % 4] * transpose).toFixed(3)),
    Number((chosen.roots[(rot + 3) % 4] * transpose).toFixed(3)),
  ];

  return {
    keyLabel: `${chosen.key} (${semitoneOffset >= 0 ? `+${semitoneOffset}` : semitoneOffset} st)`,
    chordRootsHz: rotatedRoots,
    chordVoicing: chosen.voicing,
    arpMultipliers: chosen.arp,
    chordChangeBeats: chosen.beatsPerChord,
  };
}

/**
 * Synthesizes Track 2 — Royalty-Free BPM-Locked Ambient Music Stem (`warmPulse`, `minimalPluck`,
 * `editorialDrone`, `lofiChord`) with per-mood/project harmonic keys, automatic `-8 dB` Voiceover
 * Sidechain Ducking, and `1.2s` CTA S-curve fade-out.
 */
export function renderBpmMusicStem(
  doc: MotionDoc,
  totalSamples: number,
  sampleRate: number,
  voActiveEnvelope: Float32Array,
  customLeft?: Float32Array,
  customRight?: Float32Array
): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const musicVol = doc.audio.musicVolume;

  if (musicVol <= 0.001 || (doc.audio.musicBed === 'none' && !customLeft)) {
    return { left, right };
  }

  const totalSec = totalSamples / sampleRate;
  const beatPeriodSec = 60 / doc.audio.bpm;
  const fadeOutWindowSec = Math.min(1.2, totalSec * 0.25);

  // Locate resolution/CTA lift timestamp
  let ctaStartSec = totalSec * 0.78;
  let acc = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    if (doc.beats[i].role === 'cta' || i === doc.beats.length - 1) {
      ctaStartSec = acc;
      break;
    }
    acc += doc.beats[i].durationSec;
  }

  const harmony = resolveProjectHarmony(doc);
  const chordRoots = harmony.chordRootsHz;
  const [v1, v2, v3, v4] = harmony.chordVoicing;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const fadeIn = smoothstep(0, 0.35, t);
    const fadeOut = 1 - smoothstep(totalSec - fadeOutWindowSec, totalSec, t);
    // -8 dB sidechain ducking (`0.398x`) whenever voiceover is active!
    const voStrength = voActiveEnvelope[i] ?? 0;
    const duckGain = 1 - voStrength * (1 - dbToLinear(-8));
    const revealLift = 1 + 0.14 * smoothstep(ctaStartSec - 0.3, ctaStartSec + 0.3, t);
    const masterGain = musicVol * fadeIn * fadeOut * duckGain * revealLift;

    if (customLeft && customLeft.length > 0) {
      const idx = i % customLeft.length;
      left[i] = customLeft[idx] * masterGain;
      right[i] = (customRight && customRight.length > 0 ? customRight[idx % customRight.length] : customLeft[idx]) * masterGain;
      continue;
    }

    const beatFloat = t / beatPeriodSec;
    const beatIdx = Math.floor(beatFloat);
    const beatPhase = beatFloat - beatIdx;
    const chordIdx = Math.floor(beatIdx / harmony.chordChangeBeats);
    const rootHz = chordRoots[chordIdx % chordRoots.length];

    let sigL = 0;
    let sigR = 0;

    if (doc.audio.musicBed === 'warmPulse') {
      const pulseEnv = Math.min(1, beatPhase / 0.04) * Math.exp(-beatPhase * 4.2);
      const sub = Math.sin(2 * Math.PI * rootHz * v1 * t) * 0.52 * pulseEnv;
      const mid = Math.sin(2 * Math.PI * rootHz * v3 * t + 0.3) * 0.18;
      const color = Math.sin(2 * Math.PI * rootHz * v4 * t - 0.25) * 0.12;
      sigL = (sub + mid + color) * 0.42;
      sigR = (sub + mid * 0.9 + Math.sin(2 * Math.PI * rootHz * v2 * 2 * t + 0.4) * 0.12) * 0.42;
    } else if (doc.audio.musicBed === 'minimalPluck') {
      // Eighth-note BPM polyrhythmic marimba/glass grid tailored to project scale
      const eighthFloat = beatFloat * 2;
      const eighthIdx = Math.floor(eighthFloat);
      const eighthPhase = eighthFloat - eighthIdx;
      const ratios = harmony.arpMultipliers;
      const noteHz = rootHz * 2 * ratios[eighthIdx % ratios.length];
      const pluckEnv = Math.min(1, eighthPhase / 0.015) * Math.exp(-eighthPhase * 7.5);
      const pan = eighthIdx % 2 === 0 ? -0.25 : 0.25;
      const tone = Math.sin(2 * Math.PI * noteHz * t) * pluckEnv * 0.34;
      sigL = tone * (1 - pan);
      sigR = tone * (1 + pan);
    } else if (doc.audio.musicBed === 'editorialDrone') {
      // Documentary warm analog drone with slow LFO filter shimmer
      const lfo = 0.78 + 0.22 * Math.sin(2 * Math.PI * 0.22 * t);
      const f1 = Math.sin(2 * Math.PI * rootHz * v1 * t) * 0.45;
      const f2 = Math.sin(2 * Math.PI * rootHz * v3 * t) * 0.26;
      const f3 = Math.sin(2 * Math.PI * rootHz * v4 * t) * 0.13 * lfo;
      sigL = (f1 + f2 + f3) * 0.36;
      sigR = (f1 + Math.sin(2 * Math.PI * (rootHz * v2 * 1.998) * t) * 0.24 + f3 * 0.9) * 0.36;
    } else if (doc.audio.musicBed === 'lofiChord') {
      // Electric piano Rhodes-style warm modal chords changing every 2 beats
      const halfBarFloat = beatFloat / 2;
      const halfPhase = halfBarFloat - Math.floor(halfBarFloat);
      const chordEnv = Math.min(1, halfPhase / 0.03) * Math.exp(-halfPhase * 2.1);
      const tremL = 0.85 + 0.15 * Math.sin(2 * Math.PI * 3.2 * t);
      const tremR = 0.85 + 0.15 * Math.cos(2 * Math.PI * 3.2 * t);
      const voice =
        (Math.sin(2 * Math.PI * rootHz * 2 * v1 * t) * 0.42 +
          Math.sin(2 * Math.PI * rootHz * 2 * v2 * t) * 0.28 +
          Math.sin(2 * Math.PI * rootHz * 2 * v3 * t) * 0.24 +
          Math.sin(2 * Math.PI * rootHz * 2 * v4 * t) * 0.14) *
        chordEnv *
        0.38;
      sigL = voice * tremL;
      sigR = voice * tremR;
    }

    left[i] = sigL * masterGain;
    right[i] = sigR * masterGain;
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
      // Smooth hyperbolic soft-knee asymptotic to `ceiling`
      const excess = absMax - kneeStart;
      const compressed = kneeStart + kneeSpan * Math.tanh(excess / Math.max(1e-6, kneeSpan));
      targetGain = Math.min(1.0, compressed / absMax);
    }

    // Fast attack (0.2ms), smooth release (35ms)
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
 * Renders the deterministic 4-Track Master Mix (`48,000 Hz` stereo `Float32Array`s):
 *  - Track 1: `window.EVENTS` Peak-Aligned Motion Foley (`warmTactile` | `cleanGlass` | `editorialAnalog`)
 *  - Track 2: BPM Ambient Stem or Uploaded Custom Track (with `-8 dB` VO sidechain ducking & `1.2s` CTA fade)
 *  - Track 3: Voiceover Stem (decoded mic/file/TTS clips + script sidechain envelope)
 *  - Track 4: Beat-Grid Metronome (`includeMetronome: true` ONLY in Studio preview, NEVER in MP4 export!)
 */
export function renderMasterMixBuffer(
  doc: MotionDoc,
  opts: MasterMixOptions = {}
): MasterMixResult {
  const sampleRate = opts.sampleRate ?? 48000;
  const durationSec = Math.max(
    0.5,
    doc.beats.reduce((sum, b) => sum + b.durationSec, 0)
  );
  const totalSamples = Math.max(1, Math.ceil(durationSec * sampleRate));

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const voEnvelope = new Float32Array(totalSamples);

  // 1. Track 3 — Voiceover Stem & Sidechain Ducking Envelope
  let beatStartCursor = 0;
  doc.beats.forEach((beat, bIdx) => {
    const isFinalCta = bIdx === doc.beats.length - 1 && beat.role === 'cta';
    const decodedVo = opts.decodedVoiceovers?.[beat.id];
    const hasScriptVo =
      doc.audio.voiceoverEnabled && Boolean(beat.voiceoverLine && beat.voiceoverLine.trim());

    if (decodedVo && decodedVo.length > 0) {
      const startSample = Math.round((beatStartCursor + 0.08) * sampleRate);
      const maxLen = Math.min(decodedVo.length, totalSamples - startSample);
      const voVol = doc.audio.voiceoverVolume ?? 0.95;
      for (let i = 0; i < maxLen; i++) {
        const idx = startSample + i;
        const s = decodedVo[i] * voVol;
        left[idx] += s;
        right[idx] += s;
        voEnvelope[idx] = 1.0;
      }
    } else if (hasScriptVo) {
      // Mark sidechain ducking window where live speech / narration sits (leaving 2.0s CTA tail clear!)
      const activeDur = Math.max(
        0.4,
        isFinalCta ? Math.max(0.5, beat.durationSec - 2.0) : beat.durationSec - 0.35
      );
      const s0 = Math.round((beatStartCursor + 0.08) * sampleRate);
      const s1 = Math.min(totalSamples, Math.round((beatStartCursor + 0.08 + activeDur) * sampleRate));
      for (let i = s0; i < s1; i++) {
        const u = (i - s0) / Math.max(1, s1 - s0);
        voEnvelope[i] = smoothstep(0, 0.08, u) * (1 - smoothstep(0.9, 1.0, u));
      }
    }
    beatStartCursor += beat.durationSec;
  });

  // 2. Track 2 — BPM Music Bed / Custom Audio Stem (sidechain-ducked under VO!)
  const music = renderBpmMusicStem(
    doc,
    totalSamples,
    sampleRate,
    voEnvelope,
    opts.customMusicLeft,
    opts.customMusicRight
  );
  for (let i = 0; i < totalSamples; i++) {
    left[i] += music.left[i];
    right[i] += music.right[i];
  }

  // 3. Track 1 — `window.EVENTS` Peak-Aligned Procedural Foley Stem
  const events = compileMotionEvents(doc);
  let worstSyncOffsetMs = 0;

  if (doc.audio.soundPack !== 'silent' && doc.audio.sfxVolume > 0.001) {
    const foleySeed = hashProjectAudioSeed(doc);
    const moodFoleyTranspose = Number(
      Math.pow(2, (((foleySeed >>> 5) % 5) - 2) / 12).toFixed(4)
    );
    events.forEach((evt, idx) => {
      const cue = synthesizeFoleyCue(
        doc.audio.soundPack,
        evt.name,
        evt.pitch * moodFoleyTranspose,
        sampleRate,
        (foleySeed % 8192) + idx * 37
      );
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

      const gain = doc.audio.sfxVolume * dbToLinear(evt.gainDb + 12);
      // Subtle stereo placement per beat index for wide cinema feel
      const pan = ((evt.beatIndex % 3) - 1) * 0.14;
      const gainL = gain * (1 - pan);
      const gainR = gain * (1 + pan);

      const skipInCue = clampedStart - startSample;
      for (let k = skipInCue; k < cue.samples.length; k++) {
        const dst = clampedStart + (k - skipInCue);
        if (dst < 0 || dst >= totalSamples) break;
        const v = cue.samples[k];
        left[dst] += v * gainL;
        right[dst] += v * gainR;
      }
    });
  }

  // 4. Track 4 — Beat-Grid Metronome (Studio Preview ONLY — NEVER exported!)
  if (opts.includeMetronome && doc.audio.metronomeEnabled) {
    const beatPeriod = 60 / doc.audio.bpm;
    const totalBeats = Math.floor(durationSec / beatPeriod);
    for (let b = 0; b <= totalBeats; b++) {
      const tBeat = b * beatPeriod;
      const start = Math.round(tBeat * sampleRate);
      const isDownbeat = b % 4 === 0;
      const freq = isDownbeat ? 1320 : 880;
      const clickLen = Math.round(0.022 * sampleRate);
      for (let k = 0; k < clickLen && start + k < totalSamples; k++) {
        const kt = k / sampleRate;
        const click =
          Math.sin(2 * Math.PI * freq * kt) * Math.exp(-kt * 160) * (isDownbeat ? 0.22 : 0.12);
        left[start + k] += click;
        right[start + k] += click;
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
  sampleRate = 48000
): {
  passed: boolean;
  frameBudgetMs: number;
  worstOffsetMs: number;
  peakDbfs: number;
  eventCount: number;
  diagnosticEntry: RenderDiagnosticEntry;
} {
  const started = Date.now();
  const mix = renderMasterMixBuffer(doc, { sampleRate, includeMetronome: false });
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
 * lands squarely on the film's Resolution / Hero Reveal beat (`plan.md` §5.2).
 */
export function generateBpmMusicPrompts(doc: MotionDoc): SunoPromptOption[] {
  const bpm = doc.audio.bpm;
  const totalSec = doc.beats.reduce((s, b) => s + b.durationSec, 0);

  let dropTimeSec = Number((totalSec * 0.55).toFixed(1));
  let outroTimeSec = Number(Math.max(0, totalSec - doc.beats[doc.beats.length - 1].durationSec).toFixed(1));
  let acc = 0;
  for (let i = 0; i < doc.beats.length; i++) {
    const role = doc.beats[i].role;
    if (role === 'mechanism' || role === 'rule' || (i === Math.floor(doc.beats.length * 0.6))) {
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
