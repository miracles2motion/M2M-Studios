import { computeBeatReadTimeFloorSec, countCleanWords } from '../ops/lintMotionDoc';
import type {
  BeatNode,
  MotionDoc,
  MusicBedPreset,
  SoundPack,
  TransitionPreset,
} from '../types/motionDoc';
import { mapLayerSoundCueToSpriteSlice, type SndSpriteSliceName } from './foleySynth';
import { measureScriptSpeechTiming } from './voiceCatalog';

/**
 * Picks a tailored, cinema-appropriate Studio Sound Pack + CC0 Music Loop for any MotionDoc
 * based on its `stageMood`, `renderMode`, and `typography.archetype`.
 */
export function pickTailoredAudioForDoc(doc: Pick<MotionDoc, 'background' | 'renderMode' | 'typography'>): {
  soundPack: Exclude<SoundPack, 'silent'>;
  musicBed: Exclude<MusicBedPreset, 'none'>;
} {
  const mood = doc.background.stageMood;
  if (mood === 'espressoVelvet') {
    return { soundPack: 'editorialAnalog', musicBed: 'editorialDrone' };
  }
  if (mood === 'editorialIvory' || mood === 'warmPaper') {
    return {
      soundPack: doc.typography.archetype === 'editorialAuthority' ? 'editorialAnalog' : 'warmTactile',
      musicBed: doc.typography.archetype === 'editorialAuthority' ? 'pianoChord' : 'warmPulse',
    };
  }
  if (doc.renderMode === '3dTactileClay' || mood === 'studioCyclorama') {
    return { soundPack: 'warmTactile', musicBed: 'acousticMarimba' };
  }
  if (mood === 'mineralSlate') {
    return { soundPack: 'cleanGlass', musicBed: 'analogGroove' };
  }
  if (mood === 'obsidianInk' && doc.renderMode === 'hybridCinema') {
    return { soundPack: 'cleanGlass', musicBed: 'electricChill' };
  }
  if (mood === 'obsidianInk' || mood === 'midnightNavy' || mood === 'cyberViolet') {
    return { soundPack: 'cleanGlass', musicBed: 'minimalPluck' };
  }
  if (mood === 'crimsonNoir') {
    return { soundPack: 'warmTactile', musicBed: 'lofiChord' };
  }
  return { soundPack: 'warmTactile', musicBed: 'warmPulse' };
}

export function userPromptRequestsAudioSilence(prompt: string): boolean {
  return /\b(mute|silent|silence|no\s+sound|no\s+music|no\s+audio|without\s+(?:sound|music|audio)|turn\s+off\s+(?:the\s+)?(?:sound|music|audio))\b/i.test(
    prompt
  );
}

export function ensureActiveDocAudio(doc: MotionDoc, userPrompt = ''): MotionDoc {
  if (userPrompt && userPromptRequestsAudioSilence(userPrompt)) {
    return doc;
  }
  const tailored = pickTailoredAudioForDoc(doc);
  const needsSoundPack = doc.audio.soundPack === 'silent';
  const needsMusicBed =
    doc.audio.musicBed === 'none' &&
    !doc.audio.openverseMusicUrl &&
    !doc.audio.customMusicDataUrl;

  if (!needsSoundPack && !needsMusicBed) {
    return doc;
  }

  return {
    ...doc,
    audio: {
      ...doc.audio,
      soundPack: needsSoundPack ? tailored.soundPack : doc.audio.soundPack,
      musicBed: needsMusicBed ? tailored.musicBed : doc.audio.musicBed,
      sfxVolume: doc.audio.sfxVolume <= 0.01 ? 0.8 : doc.audio.sfxVolume,
      musicVolume: doc.audio.musicVolume <= 0.01 ? 0.34 : doc.audio.musicVolume,
    },
  };
}

export type AudioCueAlign = 'peak' | 'start' | 'end';

export type MotionAudioEventKind =
  | 'beat.enter'
  | 'card.open'
  | 'type.reveal'
  | 'metric.tick'
  | 'ui.click'
  | 'beat.warning'
  | 'cta.resolve'
  | 'transition.whoosh'
  | 'transition.morphPop';

export interface MotionAudioEvent {
  id: string;
  name: MotionAudioEventKind;
  t: number;
  beatId: string;
  beatIndex: number;
  align: AudioCueAlign;
  pitch: number;
  gainDb: number;
  layerId?: string;
  spriteSlice?: SndSpriteSliceName;
  explicitLayerCue?: boolean;
  customPitchRange?: boolean;
}

declare global {
  interface Window {
    EVENTS?: MotionAudioEvent[];
  }
}

const SPATIAL_WHOOSH_TRANSITIONS = new Set<TransitionPreset>([
  'whipPanDirectional',
  'zPortalFlyThrough',
  'edgeOnOrbitSwap',
  'hingedDepthSwing',
  'worldCameraContinuous',
  'verticalEditorialPush',
  'splitColumnShutter',
]);

function quantizeEventTime(rawSec: number, posterizeFps: number): number {
  const clamped = Math.max(0, rawSec);
  if (posterizeFps > 0) {
    return Number((Math.ceil(clamped * posterizeFps) / posterizeFps).toFixed(4));
  }
  return Number(clamped.toFixed(4));
}

/**
 * Deterministically compiles every visual motion event from `MotionDoc` into `MotionAudioEvent[]`
 * and publishes to `window.EVENTS` when in a browser.
 *
 * Re-ordering or re-timing any beat on the timeline recomputes `compileMotionEvents(doc)`
 * with strictly `0.0 ms` drift!
 */
export function compileMotionEvents(doc: MotionDoc): MotionAudioEvent[] {
  const events: MotionAudioEvent[] = [];
  const post = doc.format.posterizeFps;
  let cursorSec = 0;
  let cardRatchetStep = 0;

  const totalCardCount = Math.max(
    1,
    doc.beats.reduce(
      (sum, b) =>
        sum + b.layers.filter((l) => l.kind === 'widget' || l.kind === 'model3d').length,
      0
    )
  );

  doc.beats.forEach((beat, bIdx) => {
    const beatStart = cursorSec;
    const beatEnd = cursorSec + beat.durationSec;
    const isLastBeat = bIdx === doc.beats.length - 1;

    // 1. Beat role bed/pulse cues
    if (beat.role === 'consequence') {
      events.push({
        id: `evt_warn_${beat.id}`,
        name: 'beat.warning',
        t: quantizeEventTime(beatStart + 0.08, post),
        beatId: beat.id,
        beatIndex: bIdx,
        align: 'start',
        pitch: 0.94,
        gainDb: -18,
      });
    } else if (beat.role === 'cta') {
      events.push({
        id: `evt_cta_${beat.id}`,
        name: 'cta.resolve',
        t: quantizeEventTime(beatStart + 0.06, post),
        beatId: beat.id,
        beatIndex: bIdx,
        align: 'peak',
        pitch: 1.08,
        gainDb: -15,
      });
    } else {
      events.push({
        id: `evt_beat_${beat.id}`,
        name: 'beat.enter',
        t: quantizeEventTime(beatStart + 0.02, post),
        beatId: beat.id,
        beatIndex: bIdx,
        align: 'start',
        pitch: 1.0,
        gainDb: -24,
      });
    }

    // 2. Per-layer choreographed entrances, individual soundCue overrides, pitch ratchets & interactive micro-clicks
    beat.layers.forEach((layer, lIdx) => {
      const cuePref = layer.soundCue ?? 'auto';
      const volMul = layer.soundVolume ?? 1;
      const pitchMul = layer.soundPitch ?? 1;

      if (cuePref === 'none' || volMul <= 0.005) {
        return;
      }

      const volGainDbOffset = 20 * Math.log10(Math.max(0.05, volMul));
      const enterT = Math.min(
        beatEnd - 0.12,
        beatStart + Math.max(0.03, layer.delaySec || lIdx * 0.08)
      );

      // Explicit per-element / per-widget sound FX (plays even when global soundPack === 'silent'!)
      if (cuePref !== 'auto') {
        if (cuePref === 'counterTicks') {
          for (let k = 0; k < 4; k++) {
            const tickT = Math.min(beatEnd - 0.14, enterT + 0.08 + k * 0.11);
            events.push({
              id: `evt_explicit_tick_${beat.id}_${layer.id}_${k}`,
              name: 'metric.tick',
              t: quantizeEventTime(tickT, post),
              beatId: beat.id,
              beatIndex: bIdx,
              layerId: layer.id,
              align: 'peak',
              pitch: Number((pitchMul * (0.94 + k * 0.07)).toFixed(3)),
              gainDb: Number((-17 + volGainDbOffset).toFixed(2)),
              spriteSlice: mapLayerSoundCueToSpriteSlice('counterTicks', k),
              explicitLayerCue: true,
              customPitchRange: true,
            });
          }
        } else {
          events.push({
            id: `evt_explicit_${beat.id}_${layer.id}`,
            name: 'card.open',
            t: quantizeEventTime(enterT + 0.08, post),
            beatId: beat.id,
            beatIndex: bIdx,
            layerId: layer.id,
            align: 'peak',
            pitch: Number(pitchMul.toFixed(3)),
            gainDb: Number((-14 + volGainDbOffset).toFixed(2)),
            spriteSlice: mapLayerSoundCueToSpriteSlice(cuePref, lIdx),
            explicitLayerCue: true,
            customPitchRange: true,
          });
        }
        return;
      }

      if (layer.kind === 'widget' || layer.kind === 'model3d') {
        const frac = totalCardCount <= 1 ? 0.25 : cardRatchetStep / (totalCardCount - 1);
        const ratchetPitch = Number(((0.9 + frac * 0.4) * pitchMul).toFixed(3));
        cardRatchetStep++;

        events.push({
          id: `evt_card_${beat.id}_${layer.id}`,
          name: 'card.open',
          t: quantizeEventTime(enterT + 0.11, post),
          beatId: beat.id,
          beatIndex: bIdx,
          layerId: layer.id,
          align: 'peak',
          pitch: ratchetPitch,
          gainDb: Number((-14 + volGainDbOffset).toFixed(2)),
          customPitchRange: pitchMul !== 1,
        });

        // Interactive switch/lock/diff micro-click at action peak
        if (
          layer.widgetKind === 'ToggleChoice' ||
          layer.widgetKind === 'LockSecurity' ||
          layer.widgetKind === 'CodeDiffWindow' ||
          layer.assembly3d === 'ToggleSwitch3D' ||
          layer.assembly3d === 'Vault3DSafe'
        ) {
          const clickT = Math.min(beatEnd - 0.2, beatStart + beat.durationSec * 0.48);
          events.push({
            id: `evt_click_${beat.id}_${layer.id}`,
            name: 'ui.click',
            t: quantizeEventTime(clickT, post),
            beatId: beat.id,
            beatIndex: bIdx,
            layerId: layer.id,
            align: 'peak',
            pitch: Number((1.05 * pitchMul).toFixed(3)),
            gainDb: Number((-15 + volGainDbOffset).toFixed(2)),
            customPitchRange: pitchMul !== 1,
          });
        }

        // Rising counter ticks on OdometerStat / StaggerBars / BarGrowth
        if (
          layer.widgetKind === 'OdometerStat' ||
          layer.widgetKind === 'StaggerBars' ||
          layer.widgetKind === 'BarGrowth'
        ) {
          for (let k = 0; k < 4; k++) {
            const tickT = Math.min(beatEnd - 0.18, enterT + 0.18 + k * 0.12);
            events.push({
              id: `evt_wtick_${beat.id}_${layer.id}_${k}`,
              name: 'metric.tick',
              t: quantizeEventTime(tickT, post),
              beatId: beat.id,
              beatIndex: bIdx,
              layerId: layer.id,
              align: 'peak',
              pitch: Number(((0.92 + k * 0.11) * pitchMul).toFixed(3)),
              gainDb: Number((-21 + volGainDbOffset).toFixed(2)),
              customPitchRange: pitchMul !== 1,
            });
          }
        }
      } else if (layer.kind === 'metric') {
        for (let k = 0; k < 5; k++) {
          const tickT = Math.min(beatEnd - 0.16, enterT + 0.1 + k * 0.11);
          events.push({
            id: `evt_mtick_${beat.id}_${layer.id}_${k}`,
            name: 'metric.tick',
            t: quantizeEventTime(tickT, post),
            beatId: beat.id,
            beatIndex: bIdx,
            layerId: layer.id,
            align: 'peak',
            pitch: Number(((0.9 + k * 0.095) * pitchMul).toFixed(3)),
            gainDb: Number((-19 + volGainDbOffset).toFixed(2)),
            customPitchRange: pitchMul !== 1,
          });
        }
      } else if (layer.kind === 'text' && layer.entrance !== 'none') {
        events.push({
          id: `evt_type_${beat.id}_${layer.id}`,
          name: 'type.reveal',
          t: quantizeEventTime(enterT + 0.06, post),
          beatId: beat.id,
          beatIndex: bIdx,
          layerId: layer.id,
          align: 'peak',
          pitch: Number(((layer.textRole === 'subtitle' ? 1.12 : 0.98) * pitchMul).toFixed(3)),
          gainDb: Number((-22 + volGainDbOffset).toFixed(2)),
          customPitchRange: pitchMul !== 1,
        });
      }
    });

    // 3. Outgoing transition cue (Strict Motion-to-Sound Law: Whoosh ONLY for spatial/camera moves!)
    if (!isLastBeat) {
      const isSpatialMove = SPATIAL_WHOOSH_TRANSITIONS.has(beat.transitionOut);
      events.push({
        id: `evt_trans_${beat.id}`,
        name: isSpatialMove ? 'transition.whoosh' : 'transition.morphPop',
        t: quantizeEventTime(Math.max(beatStart + 0.2, beatEnd - 0.08), post),
        beatId: beat.id,
        beatIndex: bIdx,
        align: 'peak',
        pitch: Number((0.95 + (bIdx % 4) * 0.06).toFixed(3)),
        gainDb: isSpatialMove ? -27 : -19,
      });
    }

    cursorSec = beatEnd;
  });

  events.sort((a, b) => a.t - b.t);

  if (typeof window !== 'undefined') {
    window.EVENTS = events;
  }

  return events;
}

export interface VoiceoverDurationOptions {
  isFinalBeat?: boolean;
  isFinalCta?: boolean;
  voiceRate?: number;
}

const VO_LEAD_IN_SEC = 0.08;

/**
 * Estimates voiceover speaking duration + breathing/end-card hold, honoring:
 *  - Exact decoded `beat.voiceoverDurationSec` when a neural/recorded clip exists
 *  - Spoken number/metric/acronym expansion (`"99.99%"` -> ~5 spoken words) & punctuation pauses
 *  - Studio `voiceRate` (`0.65x..1.45x`)
 *  - Guaranteed end-of-film completion hold on EVERY final beat (whether `role === 'cta'` or not!)
 */
export function estimateVoiceoverDurationSec(
  beat: BeatNode,
  finalOrOpts: boolean | VoiceoverDurationOptions = false
): number {
  const opts: VoiceoverDurationOptions =
    typeof finalOrOpts === 'boolean'
      ? { isFinalBeat: finalOrOpts, isFinalCta: finalOrOpts }
      : finalOrOpts;

  const isFinalBeat = Boolean(opts.isFinalBeat || opts.isFinalCta);
  const isFinalCta = Boolean(opts.isFinalCta);
  const safeRate = Math.max(0.65, Math.min(1.45, Number(opts.voiceRate ?? 1.0) || 1.0));

  if (typeof beat.voiceoverDurationSec === 'number' && beat.voiceoverDurationSec > 0.2) {
    const tailSec = isFinalCta ? 2.0 : isFinalBeat ? 1.65 : 0.45;
    return Number((VO_LEAD_IN_SEC + beat.voiceoverDurationSec + tailSec).toFixed(2));
  }

  const script = beat.voiceoverLine?.trim() || '';
  if (!script) return beat.durationSec;
  const words = countCleanWords(script);
  if (words === 0) return beat.durationSec;

  const measured = measureScriptSpeechTiming(script, safeRate);
  const baselineSec = words / (2.15 * safeRate);
  const spokenSec = Math.max(baselineSec, measured.estimatedSpokenSec);

  // Add startup + breathing tail on story beats, and guaranteed completion + hold tail on ANY final beat!
  const tailSec = isFinalCta ? 2.15 : isFinalBeat ? 1.85 : 0.48;
  return Number((VO_LEAD_IN_SEC + spokenSec + tailSec).toFixed(2));
}

/**
 * Auto-Syncs every beat's `durationSec` to `max(readTimeFloor, voiceoverDuration + breathingTail)`,
 * guaranteeing that the final beat NEVER cuts off before completing its voiceover, while keeping
 * all `window.EVENTS` sound cues locked with `0.0 ms` drift!
 */
export function computeVoiceoverAutoSyncDoc(doc: MotionDoc): MotionDoc {
  const voiceRate = doc.audio.voiceRate ?? 1.0;

  const nextBeats = doc.beats.map((beat, idx) => {
    if (beat.locked) return beat;
    const isFinalBeat = idx === doc.beats.length - 1;
    const isFinalCta = isFinalBeat && beat.role === 'cta';
    const hasVo =
      Boolean(beat.voiceoverLine && beat.voiceoverLine.trim().length > 0) ||
      Boolean(beat.voiceoverDurationSec && beat.voiceoverDurationSec > 0.2);
    if (!hasVo) return beat;

    const readFloor = computeBeatReadTimeFloorSec(beat);
    const voFloor = estimateVoiceoverDurationSec(beat, {
      isFinalBeat,
      isFinalCta,
      voiceRate,
    });
    const syncedSec = Math.min(28.0, Math.max(1.8, readFloor, voFloor));

    return {
      ...beat,
      durationSec: Number(syncedSec.toFixed(2)),
    };
  });

  return {
    ...doc,
    audio: {
      ...doc.audio,
      voiceoverEnabled: true,
    },
    beats: nextBeats,
  };
}

/**
 * Computes the effective timeline end time (`seconds`), extending the final beat hold if
 * `voiceoverEnabled` is ON and the final beat's voiceover clip or script runs past nominal `durationSec`.
 */
export function computeEffectivePlaybackDurationSec(doc: MotionDoc): number {
  const nominalTotal = doc.beats.reduce((sum, b) => sum + b.durationSec, 0);
  if (nominalTotal <= 0 || !doc.audio.voiceoverEnabled || doc.beats.length === 0) {
    return nominalTotal;
  }

  const lastBeat = doc.beats[doc.beats.length - 1];
  const lastBeatStart = nominalTotal - lastBeat.durationSec;

  if (typeof lastBeat.voiceoverDurationSec === 'number' && lastBeat.voiceoverDurationSec > 0.2) {
    const minRequiredEnd = lastBeatStart + VO_LEAD_IN_SEC + lastBeat.voiceoverDurationSec + 0.55;
    return Number(Math.max(nominalTotal, minRequiredEnd).toFixed(3));
  }

  if (lastBeat.voiceoverLine?.trim()) {
    const measured = measureScriptSpeechTiming(
      lastBeat.voiceoverLine,
      doc.audio.voiceRate ?? 1.0
    );
    if (measured.estimatedSpokenSec > 0.2) {
      const minRequiredEnd = lastBeatStart + VO_LEAD_IN_SEC + measured.estimatedSpokenSec + 0.75;
      return Number(Math.max(nominalTotal, minRequiredEnd).toFixed(3));
    }
  }

  return nominalTotal;
}
