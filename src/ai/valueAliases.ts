/**
 * Near-miss values from the model, mapped to the nearest valid enum value (AI reliability, v0.8.44).
 *
 * Why this exists: the model copies internal design labels (a dealt "shell" such as
 * title-top/art-center/caption-bottom) into enum fields, and invents values such as "ambientPulse".
 * Each mapping is reported (autoHealed in the compile telemetry, and so in the flight log). Nothing is silent.
 * Unknown values fall back to the schema default. Valid values are never changed.
 */
import { beatLayoutSchema, musicBedSchema, type BeatLayout, type MusicBedPreset } from '../types/motionDoc';

export const LAYOUT_VALUES: readonly BeatLayout[] = beatLayoutSchema.options;
export const MUSIC_BED_VALUES: readonly MusicBedPreset[] = musicBedSchema.options;

/** Design shells from designDealers.ts, mapped to the layout that realises each one. */
const SHELL_LAYOUT: Record<string, BeatLayout> = {
  'title-top/art-center/caption-bottom': 'stack',
  'art-left/title-right': 'split',
  'art-right/text-stack-left': 'split',
  'split-duo': 'split',
  'oversize-type/art-anchor': 'solo',
  'diagram-center/labels-bound': 'stack',
  'three-step-band': 'stack',
  'art-center/cta-band': 'cta',
};

function layoutByKeyword(raw: string): BeatLayout {
  const s = raw.toLowerCase();
  if (s.includes('warn')) return 'warning';
  if (s.includes('cta') || s.includes('button')) return 'cta';
  if (s.includes('split') || s.includes('duo') || s.includes('left') || s.includes('right')) return 'split';
  if (s.includes('solo') || s.includes('oversize') || s.includes('hero') || s.includes('anchor')) return 'solo';
  if (s.includes('stack') || s.includes('band') || s.includes('center') || s.includes('top') || s.includes('caption')) return 'stack';
  return 'autoReflow';
}

/** The valid layout for a value the model wrote. `known` is true when no mapping was needed. */
export function healLayout(raw: string): { value: BeatLayout; known: boolean } {
  if ((LAYOUT_VALUES as readonly string[]).includes(raw)) return { value: raw as BeatLayout, known: true };
  const shell = SHELL_LAYOUT[raw.trim().toLowerCase()];
  return { value: shell ?? layoutByKeyword(raw), known: false };
}

/** Ordered keyword rules for a music bed the model invented. First match wins. Input is lowercase letters only. */
const MUSIC_KEYWORDS: Array<[RegExp, MusicBedPreset]> = [
  [/^(none|silent|silence|off|mute|nomusic)$/, 'none'],
  [/electric|chill/, 'electricChill'],
  [/marimba|acoustic/, 'acousticMarimba'],
  [/groove|analog/, 'analogGroove'],
  [/piano/, 'pianoChord'],
  [/lofi|chord/, 'lofiChord'],
  [/pulse|warm/, 'warmPulse'],
  [/drone|editorial|ambient/, 'editorialDrone'],
  [/pluck|minimal/, 'minimalPluck'],
];

/** The valid music bed for a value the model wrote. Unknown values fall back to the schema default, warmPulse. */
export function healMusicBed(raw: string): { value: MusicBedPreset; known: boolean } {
  if ((MUSIC_BED_VALUES as readonly string[]).includes(raw)) return { value: raw as MusicBedPreset, known: true };
  const s = raw.toLowerCase().replace(/[^a-z]/g, '');
  for (const [pattern, value] of MUSIC_KEYWORDS) if (pattern.test(s)) return { value, known: false };
  return { value: 'warmPulse', known: false };
}

export function layoutNote(beatId: string, raw: string, value: BeatLayout): string {
  return `[${beatId}] layout "${raw}" is not a layout value. Used "${value}". To avoid this, write one of ${LAYOUT_VALUES.join(', ')}.`;
}

export function musicBedNote(raw: string, value: MusicBedPreset): string {
  return `audio.musicBed "${raw}" is not a music bed. Used "${value}". To avoid this, write one of ${MUSIC_BED_VALUES.join(', ')}.`;
}

/** Prompt line with the exact enum spellings, so the model does not have to guess them. */
export function validValuesLine(): string {
  return `VALID VALUES: layout is one of ${LAYOUT_VALUES.join(', ')}; audio.musicBed is one of ${MUSIC_BED_VALUES.join(', ')}. Shell names describe composition, not values.`;
}
