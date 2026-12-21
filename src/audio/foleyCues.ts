import type { LayerSoundCue } from '../types/motionDoc';

/**
 * v0.14.0 (G1): sound-cue → snd-lib sprite mapping with zero synthesis deps.
 * eventsBus imports THIS leaf instead of foleySynth (the full synth engine),
 * keeping the /projects entry graph free of the foley runtime.
 * foleySynth re-exports both names for every existing importer.
 */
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
