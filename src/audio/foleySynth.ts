import type { LayerSoundCue, SoundPack } from '../types/motionDoc';
import type { AudioCueAlign, MotionAudioEventKind } from './eventsBus';
import type { DecodedStereoClip } from './openverseAudioClient';

export interface SynthesizedCue {
  samples: Float32Array;
  rightSamples?: Float32Array;
  sampleRate: number;
  peakSample: number;
  onsetSample: number;
  tailSample: number;
}

export type SndSpriteSliceName =
  | 'button'
  | 'caution'
  | 'celebration'
  | 'disabled'
  | 'notification'
  | 'select'
  | 'swipe_01'
  | 'swipe_02'
  | 'swipe_03'
  | 'swipe_04'
  | 'swipe_05'
  | 'tap_01'
  | 'tap_02'
  | 'tap_03'
  | 'tap_04'
  | 'tap_05'
  | 'toggle_off'
  | 'toggle_on'
  | 'transition_down'
  | 'transition_up'
  | 'type_01'
  | 'type_02'
  | 'type_03'
  | 'type_04'
  | 'type_05';

/**
 * Exact slice boundaries (in seconds) from `snd-lib@1.2.4` (`SND01 Modern Tactile`, `SND02 Acoustic Piano`, `SND03 Industrial Analog`).
 * Zero synthetic oscillators — 100% real studio-mastered UX/motion sound recordings.
 */
export const SND_KIT_SPRITEMAPS: Record<
  '01' | '02' | '03',
  Record<SndSpriteSliceName, readonly [number, number]>
> = {
  '01': {
    button: [0, 0.1002],
    caution: [2, 2.1605],
    celebration: [4, 5.0],
    disabled: [6, 6.0701],
    notification: [8, 8.3003],
    select: [16, 16.1],
    swipe_01: [20, 20.15],
    swipe_02: [22, 22.1503],
    swipe_03: [24, 24.1503],
    swipe_04: [26, 26.15],
    swipe_05: [28, 28.15],
    tap_01: [30, 30.015],
    tap_02: [32, 32.015],
    tap_03: [34, 34.015],
    tap_04: [36, 36.015],
    tap_05: [38, 38.015],
    toggle_off: [40, 40.0997],
    toggle_on: [42, 42.0997],
    transition_down: [44, 44.1002],
    transition_up: [46, 46.1006],
    type_01: [48, 48.015],
    type_02: [50, 50.015],
    type_03: [52, 52.015],
    type_04: [54, 54.015],
    type_05: [56, 56.015],
  },
  '02': {
    button: [0, 0.5513],
    caution: [2, 2.4998],
    celebration: [4, 7.0012],
    disabled: [9, 9.4991],
    notification: [11, 14.0038],
    select: [22, 22.2606],
    swipe_01: [24, 24.2091],
    swipe_02: [26, 26.2306],
    swipe_03: [28, 28.2304],
    swipe_04: [30, 30.2396],
    swipe_05: [32, 32.1963],
    tap_01: [34, 34.1962],
    tap_02: [36, 36.214],
    tap_03: [38, 38.2344],
    tap_04: [40, 40.1918],
    tap_05: [42, 42.2199],
    toggle_off: [44, 44.55],
    toggle_on: [46, 46.5166],
    transition_down: [48, 48.7503],
    transition_up: [50, 50.7503],
    type_01: [52, 52.5014],
    type_02: [54, 54.5007],
    type_03: [56, 56.5001],
    type_04: [58, 58.5001],
    type_05: [60, 60.5],
  },
  '03': {
    button: [0, 0.4033],
    caution: [2, 2.2504],
    celebration: [4, 5.0561],
    disabled: [7, 7.1001],
    notification: [9, 9.7532],
    select: [18, 18.1999],
    swipe_01: [20, 20.1386],
    swipe_02: [22, 22.1428],
    swipe_03: [24, 24.1467],
    swipe_04: [26, 26.1588],
    swipe_05: [28, 28.1426],
    tap_01: [30, 30.03],
    tap_02: [32, 32.0306],
    tap_03: [34, 34.0302],
    tap_04: [36, 36.034],
    tap_05: [38, 38.0371],
    toggle_off: [40, 40.2246],
    toggle_on: [42, 42.2744],
    transition_down: [44, 44.6094],
    transition_up: [46, 46.625],
    type_01: [48, 48.0446],
    type_02: [50, 50.0387],
    type_03: [52, 52.07],
    type_04: [54, 54.047],
    type_05: [56, 56.045],
  },
};

export function mapSoundPackToSndKit(pack: SoundPack): '01' | '02' | '03' | null {
  if (pack === 'warmTactile') return '01';
  if (pack === 'cleanGlass') return '02';
  if (pack === 'editorialAnalog') return '03';
  return null;
}

export function mapMotionEventToSpriteSlice(
  eventKind: MotionAudioEventKind,
  variantIndex = 0
): SndSpriteSliceName {
  const v5 = ((variantIndex % 5) + 5) % 5;
  switch (eventKind) {
    case 'card.open': {
      const choices: SndSpriteSliceName[] = ['tap_01', 'tap_02', 'tap_03', 'tap_04', 'tap_05'];
      return choices[v5];
    }
    case 'metric.tick': {
      const choices: SndSpriteSliceName[] = ['type_01', 'type_02', 'type_03', 'type_04', 'type_05'];
      return choices[v5];
    }
    case 'type.reveal':
      return variantIndex % 2 === 0 ? 'select' : 'toggle_on';
    case 'transition.whoosh': {
      const choices: SndSpriteSliceName[] = ['swipe_01', 'swipe_02', 'swipe_03', 'swipe_04', 'swipe_05'];
      return choices[v5];
    }
    case 'transition.morphPop':
      return variantIndex % 2 === 0 ? 'transition_up' : 'transition_down';
    case 'beat.enter':
      return 'button';
    case 'beat.warning':
      return 'caution';
    case 'cta.resolve':
      return 'notification';
    default:
      return 'tap_01';
  }
}

export function mapLayerSoundCueToSpriteSlice(
  cue: Exclude<LayerSoundCue, 'auto' | 'none'>,
  variantIndex = 0
): SndSpriteSliceName {
  const v5 = ((variantIndex % 5) + 5) % 5;
  switch (cue) {
    case 'tactileTap':
      return (['tap_01', 'tap_02', 'tap_03', 'tap_04', 'tap_05'] as SndSpriteSliceName[])[v5];
    case 'glassSelect':
      return 'select';
    case 'mechanicalClick':
      return variantIndex % 2 === 0 ? 'toggle_on' : 'button';
    case 'counterTicks':
      return (['type_01', 'type_02', 'type_03', 'type_04', 'type_05'] as SndSpriteSliceName[])[v5];
    case 'softWhoosh':
      return (['swipe_01', 'swipe_02', 'swipe_03', 'swipe_04', 'swipe_05'] as SndSpriteSliceName[])[v5];
    case 'riserUp':
      return 'transition_up';
    case 'dropDown':
      return 'transition_down';
    case 'successChime':
      return 'celebration';
    case 'warningPulse':
      return 'caution';
    case 'notifyBell':
      return 'notification';
  }
}

/**
 * Computes a `10ms` smoothed amplitude envelope `env(s)` and locates:
 *  - `peakSample`: `argmax(env)` for `align: 'peak'`
 *  - `onsetSample`: first sample `env > 8%` of peak for `align: 'start'`
 *  - `tailSample`: last sample `env > 5%` of peak for `align: 'end'`
 */
export function computeSmoothedEnvelope10ms(
  samples: Float32Array,
  sampleRate: number
): { env: Float32Array; peakSample: number; onsetSample: number; tailSample: number } {
  const n = samples.length;
  const env = new Float32Array(n);
  if (n === 0) {
    return { env, peakSample: 0, onsetSample: 0, tailSample: 0 };
  }

  const win = Math.max(1, Math.round(sampleRate * 0.01));
  const half = Math.floor(win / 2);

  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + Math.abs(samples[i]);
  }

  let peakVal = -1;
  let peakSample = 0;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half + 1);
    const avg = (prefix[hi] - prefix[lo]) / (hi - lo);
    env[i] = avg;
    if (avg > peakVal) {
      peakVal = avg;
      peakSample = i;
    }
  }

  const onsetThresh = peakVal * 0.08;
  const tailThresh = peakVal * 0.05;
  let onsetSample = 0;
  for (let i = 0; i < n; i++) {
    if (env[i] >= onsetThresh) {
      onsetSample = i;
      break;
    }
  }

  let tailSample = n - 1;
  for (let i = n - 1; i >= 0; i--) {
    if (env[i] >= tailThresh) {
      tailSample = i;
      break;
    }
  }

  return { env, peakSample, onsetSample, tailSample };
}

/**
 * Resolves exact sample offset where `cue` should begin mixing so its `peak`, `start`, or `end`
 * lands squarely on `eventTimeSec`.
 */
export function resolveCueMixStartSample(
  cue: SynthesizedCue,
  eventTimeSec: number,
  align: AudioCueAlign
): { startSample: number; anchorSample: number; targetSample: number } {
  const targetSample = Math.round(eventTimeSec * cue.sampleRate);
  const anchorSample =
    align === 'peak' ? cue.peakSample : align === 'start' ? cue.onsetSample : cue.tailSample;
  return {
    startSample: targetSample - anchorSample,
    anchorSample,
    targetSample,
  };
}

function resampleChannelLinear(
  src: Float32Array,
  startIdx: number,
  endIdx: number,
  stepRatio: number
): Float32Array {
  const srcLen = Math.max(0, endIdx - startIdx);
  if (srcLen < 2 || stepRatio <= 0) return new Float32Array(0);
  const outLen = Math.max(1, Math.floor(srcLen / stepRatio));
  const out = new Float32Array(outLen);
  const edgeFade = Math.min(Math.floor(outLen * 0.15), 96); // ~2ms anti-click boundary micro-fade

  for (let i = 0; i < outLen; i++) {
    const pos = startIdx + i * stepRatio;
    const i0 = Math.min(endIdx - 1, Math.floor(pos));
    const i1 = Math.min(endIdx - 1, i0 + 1);
    const frac = pos - i0;
    let sample = src[i0] * (1 - frac) + src[i1] * frac;
    if (edgeFade > 1) {
      if (i < edgeFade) sample *= i / edgeFade;
      else if (i > outLen - edgeFade) sample *= (outLen - 1 - i) / edgeFade;
    }
    out[i] = sample;
  }
  return out;
}

/**
 * Extracts a real recorded cue slice from a decoded SND studio sprite (or custom CC0 transition clip)
 * and computes its `10ms` peak-aligned envelope. Never generates synthetic oscillator tones.
 */
export function extractRealCueFromSprite(opts: {
  pack: SoundPack;
  eventKind: MotionAudioEventKind;
  pitch?: number;
  targetSampleRate?: number;
  variantIndex?: number;
  spriteClip?: DecodedStereoClip | null;
  customTransitionClip?: DecodedStereoClip | null;
  spriteSliceOverride?: SndSpriteSliceName;
  explicitPitchVarispeed?: boolean;
}): SynthesizedCue {
  const targetSr = opts.targetSampleRate ?? 48000;
  const effectivePack: SoundPack =
    opts.pack === 'silent' && opts.spriteSliceOverride ? 'warmTactile' : opts.pack;
  const kit = mapSoundPackToSndKit(effectivePack);

  if (!kit) {
    return {
      samples: new Float32Array(0),
      sampleRate: targetSr,
      peakSample: 0,
      onsetSample: 0,
      tailSample: 0,
    };
  }

  // Gentle natural tape varispeed for automatic cues; full 0.65x..1.45x range when user explicitly tunes layer pitch
  const rawPitch = opts.pitch ?? 1.0;
  const naturalVarispeed = opts.explicitPitchVarispeed
    ? Math.max(0.65, Math.min(1.45, rawPitch))
    : 1 + Math.max(-0.07, Math.min(0.09, (rawPitch - 1) * 0.35));

  // If this is a spatial transition whoosh and a real CC0 whoosh clip is loaded, use it directly!
  if (
    !opts.spriteSliceOverride &&
    opts.eventKind === 'transition.whoosh' &&
    opts.customTransitionClip &&
    opts.customTransitionClip.left.length > 128
  ) {
    const clip = opts.customTransitionClip;
    const maxSliceSamples = Math.min(clip.left.length, Math.round(clip.sampleRate * 1.4));
    const stepRatio = (clip.sampleRate / targetSr) * naturalVarispeed;
    const left = resampleChannelLinear(clip.left, 0, maxSliceSamples, stepRatio);
    const right = resampleChannelLinear(clip.right, 0, maxSliceSamples, stepRatio);
    const env = computeSmoothedEnvelope10ms(left, targetSr);
    return {
      samples: left,
      rightSamples: right,
      sampleRate: targetSr,
      peakSample: env.peakSample,
      onsetSample: env.onsetSample,
      tailSample: env.tailSample,
    };
  }

  if (!opts.spriteClip || opts.spriteClip.left.length < 64) {
    return {
      samples: new Float32Array(0),
      sampleRate: targetSr,
      peakSample: 0,
      onsetSample: 0,
      tailSample: 0,
    };
  }

  const sliceName =
    opts.spriteSliceOverride ??
    mapMotionEventToSpriteSlice(opts.eventKind, opts.variantIndex ?? 0);
  const [tStart, tEnd] = SND_KIT_SPRITEMAPS[kit][sliceName];
  const srcSr = opts.spriteClip.sampleRate;
  const s0 = Math.max(0, Math.min(opts.spriteClip.left.length - 1, Math.floor(tStart * srcSr)));
  const s1 = Math.max(s0 + 1, Math.min(opts.spriteClip.left.length, Math.ceil(tEnd * srcSr)));

  const stepRatio = (srcSr / targetSr) * naturalVarispeed;
  const left = resampleChannelLinear(opts.spriteClip.left, s0, s1, stepRatio);
  const right = resampleChannelLinear(opts.spriteClip.right, s0, s1, stepRatio);
  const env = computeSmoothedEnvelope10ms(left, targetSr);

  return {
    samples: left,
    rightSamples: right,
    sampleRate: targetSr,
    peakSample: env.peakSample,
    onsetSample: env.onsetSample,
    tailSample: env.tailSample,
  };
}
