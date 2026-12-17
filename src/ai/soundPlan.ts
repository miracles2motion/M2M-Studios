import { musicBedSchema, soundPackSchema, type MotionDoc } from '../types/motionDoc';
import { sanitizeNarrationDoc, sanitizeNarrationLine } from '../ops/narrationIntegrity';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';

export interface SoundPlanResult { doc: MotionDoc; notes: string[] }

/**
 * Sound-plan guarantee (owner-export fix): narration lines with voiceover
 * disabled is an inconsistent state the engine must never commit silently —
 * that is exactly how a film ships silent while looking "done". Voice is the
 * default for narrated films; deliberate silence is respected and disclosed.
 */
const localSound = /\b(?:under|beneath|at|during|for|on|in|before|after)\s+(?:(?:the|a|an|this|that|final|closing|last|end|opening|first|recap|outro|intro)\s+)*(?:beat|recap|line|ending|end|outro|intro|pause|moment|scene|shot|chapter)\b/;
const silentSound = (text: string) => {
  const value = text.trim().toLowerCase();
  if (/^(?:silent|silence|muted|mute|no audio|no sound|without audio|without sound)[.!]?$/.test(value)) return true;
  return /\b(?:completely|entirely|fully|totally)\s+(?:silent|muted)\b|\b(?:silent|muted)\s+(?:film|video|project)\b|\b(?:film|video|project)\s+(?:is|will be|should be)?\s*(?:silent|muted)\b|\b(?:no|without)\s+(?:audio|sound)\s+(?:for|throughout|across)\s+(?:the\s+)?(?:whole\s+|entire\s+)?(?:film|video|project)\b|\b(?:whole|entire|film-wide|all)\s+(?:film|video|project|beats)\s+(?:is\s+)?(?:silent|muted)\b/.test(value) && !localSound.test(value);
};
const noTrack = (text: string, track: 'music' | 'voice' | 'sfx') => {
  const pattern = track === 'music' ? /\b(no|without|disable|off)\s+(?:background\s+)?music\b|\bmusic\s*(?:off|disabled|none)\b/g : track === 'voice' ? /\b(no|without|disable|off)\s+(?:voiceover|voice|narration)\b|\b(?:voiceover|voice|narration)\s*(?:off|disabled|none)\b/g : /\b(no|without|disable|off)\s+(?:sound effects|sfx|foley)\b|\b(?:sound effects|sfx|foley)\s*(?:off|disabled|none)\b/g;
  return [...text.matchAll(pattern)].some((match) => !localSound.test(text.slice(match.index).split(/[,;.!?]/)[0]));
};
const noMusicSound = (text: string) => noTrack(text, 'music');
const noVoiceSound = (text: string) => noTrack(text, 'voice');
const noSfxSound = (text: string) => noTrack(text, 'sfx');

/** Interpret a Storyboard sound-plan without inventing a music URL or overriding owner silence. */
export function inferStoryboardSoundPlan(audio: MotionDoc['audio'], soundPlan?: string): MotionDoc['audio'] {
  if (!soundPlan?.trim() || audio.selectionSource === 'user') return audio;
  const text = soundPlan.trim().toLowerCase();
  const silent = silentSound(text);
  const noMusic = noMusicSound(text);
  const noVoice = noVoiceSound(text);
  const noSfx = noSfxSound(text);
  const normalized = text.replace(/[^a-z0-9]/g, '');
  const namedBed = musicBedSchema.options.find((value) => value !== 'none' && normalized.includes(value.toLowerCase()));
  const bed = namedBed ?? (/\blofi|lo-fi\b/.test(text) ? 'lofiChord' : /\bpiano\b/.test(text) ? 'pianoChord' : /\belectronic|drone\b/.test(text) ? 'editorialDrone' : /\bpulse\b/.test(text) ? 'warmPulse' : undefined);
  const namedPack = soundPackSchema.options.find((value) => value !== 'silent' && normalized.includes(value.toLowerCase()));
  const pack = namedPack ?? (/\b(?:click|tick|glass)\b/.test(text) ? /warm|tactile|analog/.test(text) ? 'warmTactile' : 'cleanGlass' : /\btactile\b/.test(text) ? 'warmTactile' : undefined);
  const musicIntent = /music|score|soundtrack|bed|ambient|drone|piano|pluck|marimba|groove|pulse|chill|lofi/.test(text);
  const sfxIntent = /sfx|foley|sound effects|whoosh|click|chime|impact|tactile|glass|analog|transition sound/.test(text);
  const out = { ...audio };
  if (silent || noMusic) { out.musicEnabled = false; out.musicBed = 'none'; }
  else if (bed || musicIntent) { out.musicEnabled = true; out.musicBed = bed ?? (audio.musicBed !== 'none' ? audio.musicBed : 'warmPulse'); }
  if (silent || noSfx) { out.sfxEnabled = false; out.soundPack = 'silent'; }
  else if (pack || sfxIntent) { out.sfxEnabled = true; out.soundPack = pack ?? (audio.soundPack !== 'silent' ? audio.soundPack : 'warmTactile'); }
  if (silent || noVoice) out.voiceoverEnabled = false;
  else if (/\b(?:spoken|narration|voiceover|voice)\b/.test(text)) out.voiceoverEnabled = true;
  return out;
}

export function ensureSoundPlan(candidate: MotionDoc, base: MotionDoc, storyboardSoundPlan?: string, skill?: TasteSkillSpec): SoundPlanResult {
  const notes: string[] = [];
  const sanitized = sanitizeNarrationDoc(candidate);
  let doc = sanitized.doc;
  if (sanitized.clearedBeatIds.length) {
    notes.push(
      `Removed production notes from ${sanitized.clearedBeatIds.length} narration field(s); those words were directions, not speech, so they will not be read aloud.`
    );
  }
  let defaults = { ...(base.audio.selectionSource === 'user' && doc.audio.selectionSource !== 'user' ? base.audio : doc.audio) };
  if (defaults.selectionSource !== 'user') {
    const patch = skill?.docPatch?.audio as Partial<MotionDoc['audio']> | undefined;
    const sound = (storyboardSoundPlan ?? '').toLowerCase();
    const silent = silentSound(sound);
    const clean = /clean|glass|tech|digital|software|api|modern|precision/.test(`${sound} ${skill?.keywords.join(' ') ?? ''}`);
    const musicIntent = /music|score|soundtrack|bed|ambient|drone|piano|pluck|marimba|groove|pulse|chill|lofi/.test(sound);
    const sfxIntent = /sfx|foley|sound effects|whoosh|click|chime|impact|tactile|glass|analog|transition sound/.test(sound);
    if (!silent && (patch?.musicEnabled ?? (patch?.musicBed !== undefined ? patch.musicBed !== 'none' : musicIntent || defaults.selectionSource === 'unset'))) {
      defaults = { ...defaults, musicEnabled: patch?.musicEnabled ?? true, ...(patch?.musicBed ? { musicBed: patch.musicBed } : defaults.musicBed === 'none' ? { musicBed: 'warmPulse' } : {}) };
    } else if (!silent && patch?.musicBed === 'none' && patch.musicEnabled === undefined) defaults = { ...defaults, musicEnabled: false, musicBed: 'none' };
    if (!silent && (patch?.sfxEnabled ?? (patch?.soundPack !== undefined ? patch.soundPack !== 'silent' : sfxIntent || defaults.selectionSource === 'unset'))) {
      defaults = { ...defaults, sfxEnabled: patch?.sfxEnabled ?? true, ...(patch?.soundPack ? { soundPack: patch.soundPack } : defaults.soundPack === 'silent' ? { soundPack: clean ? 'cleanGlass' : 'editorialAnalog' } : {}) };
    } else if (!silent && patch?.soundPack === 'silent' && patch.sfxEnabled === undefined) defaults = { ...defaults, sfxEnabled: false, soundPack: 'silent' };
    if (patch?.musicVolume !== undefined) defaults.musicVolume = patch.musicVolume;
    else if (defaults.musicVolume === 0 || defaults.selectionSource === 'unset') defaults.musicVolume = 0.26;
    if (patch?.voiceBreathPause !== undefined) defaults.voiceBreathPause = patch.voiceBreathPause;
    else if (defaults.selectionSource === 'unset' || defaults.voiceBreathPause > 0.5) defaults.voiceBreathPause = 0.45;
    if (defaults.selectionSource === 'unset' && (defaults.musicEnabled || defaults.sfxEnabled)) defaults = { ...defaults, selectionSource: 'agent' };
  }
  let inferred = inferStoryboardSoundPlan(defaults, storyboardSoundPlan);
  const patch = skill?.docPatch?.audio as Partial<MotionDoc['audio']> | undefined;
  if (patch && defaults.selectionSource !== 'user') {
    const sound = (storyboardSoundPlan ?? '').toLowerCase();
    const normalized = sound.replace(/[^a-z0-9]/g, '');
    const silent = silentSound(sound);
    const noMusic = noMusicSound(sound);
    const noSfx = noSfxSound(sound);
    const namedBed = musicBedSchema.options.some((bed) => bed !== 'none' && normalized.includes(bed.toLowerCase())) || /piano|pulse|electronic|drone|lofi/.test(sound);
    const namedPack = soundPackSchema.options.some((pack) => pack !== 'silent' && normalized.includes(pack.toLowerCase())) || /click|tick|tactile/.test(sound);
    if (!silent && !noMusic && !namedBed && patch.musicEnabled !== undefined) inferred = { ...inferred, musicEnabled: patch.musicEnabled };
    if (!silent && !noMusic && !namedBed && patch.musicBed !== undefined) inferred = { ...inferred, musicBed: patch.musicBed, ...(patch.musicEnabled === undefined ? { musicEnabled: patch.musicBed !== 'none' } : {}) };
    if (!silent && !noSfx && !namedPack && patch.sfxEnabled !== undefined) inferred = { ...inferred, sfxEnabled: patch.sfxEnabled };
    if (!silent && !noSfx && !namedPack && patch.soundPack !== undefined) inferred = { ...inferred, soundPack: patch.soundPack, ...(patch.sfxEnabled === undefined ? { sfxEnabled: patch.soundPack !== 'silent' } : {}) };
  }
  if (storyboardSoundPlan?.trim() && (musicIntentFromPlan(storyboardSoundPlan) || sfxIntentFromPlan(storyboardSoundPlan))) inferred = { ...inferred, selectionSource: inferred.selectionSource === 'unset' ? 'agent' : inferred.selectionSource };
  if (JSON.stringify(inferred) !== JSON.stringify(doc.audio)) { doc = { ...doc, audio: inferred }; notes.push('Applied the Storyboard sound plan to valid Studio music and SFX presets.'); }
  const lines = doc.beats.filter((beat) => beat.voiceoverLine?.trim()).length;

  if (lines > 0 && !doc.audio.voiceoverEnabled && (silentSound((storyboardSoundPlan ?? '').toLowerCase()) || noVoiceSound((storyboardSoundPlan ?? '').toLowerCase()) || base.audio.voiceoverEnabled || base.audio.selectionSource === 'user' || doc.audio.selectionSource === 'user')) {
    notes.push('Voiceover stays off: the narration lines are kept but will not be spoken unless you re-enable voice.');
  } else if (lines > 0 && !doc.audio.voiceoverEnabled) {
    doc = { ...doc, audio: { ...doc.audio, voiceoverEnabled: true, selectionSource: doc.audio.selectionSource === 'unset' ? 'agent' : doc.audio.selectionSource } };
    notes.push(`Narration was written for ${lines} beat(s) but voiceover was off — Studio Neural voice is now enabled and clips will synthesize automatically (playback stays silent until they land, rather than mixing voices).`);
  }

  const silent = !doc.audio.voiceoverEnabled && !doc.audio.musicEnabled && (doc.audio.musicBed === 'none' || !doc.audio.musicBed) && !doc.audio.openverseMusicUrl && !doc.audio.customMusicDataUrl;
  if (silent && lines === 0) {
    notes.push('Sound plan: this film is currently silent — no narration lines, voiceover or music. Say "add a voiceover" or "add music" if you want sound; silence was not chosen for you, it is simply the current state.');
  }
  return { doc, notes };
}

/** One-line truthful sound summary for receipts. */
export function describeSoundPlan(doc: MotionDoc): string {
  const lines = doc.beats.filter((beat) => sanitizeNarrationLine(beat.voiceoverLine)).length;
  const clips = doc.beats.filter((beat) => sanitizeNarrationLine(beat.voiceoverLine) && beat.voiceoverAudioDataUrl).length;
  const voice = !doc.audio.voiceoverEnabled ? 'voice off' : lines === 0 ? 'voice on, no lines' : clips >= lines ? `voice ready (${clips}/${lines} clips)` : `voice pending (${clips}/${lines} clips synthesized)`;
  const music = doc.audio.musicEnabled || doc.audio.openverseMusicUrl || doc.audio.customMusicDataUrl ? 'music on' : 'no music';
  return `${voice}; ${music}`;
}

const musicIntentFromPlan = (text: string) => /music|score|soundtrack|bed|ambient|drone|piano|pluck|marimba|groove|pulse|chill|lofi/i.test(text);
const sfxIntentFromPlan = (text: string) => /sfx|foley|sound effects|whoosh|click|tick|chime|impact|tactile|glass|analog|transition sound/i.test(text);

const KIND_BEDS: Record<string, string[]> = {
  explainer: ['acousticMarimba', 'minimalPluck', 'pianoChord', 'warmPulse'],
  healthcare: ['pianoChord', 'warmPulse', 'acousticMarimba', 'lofiChord'],
  craft: ['acousticMarimba', 'lofiChord', 'pianoChord', 'warmPulse'],
  agriculture: ['acousticMarimba', 'warmPulse', 'lofiChord', 'pianoChord'],
  memorial: ['pianoChord', 'editorialDrone', 'warmPulse'],
  finance: ['electricChill', 'minimalPluck', 'analogGroove', 'warmPulse'],
  music: ['analogGroove', 'electricChill', 'warmPulse', 'lofiChord'],
  general: ['warmPulse', 'pianoChord', 'acousticMarimba', 'lofiChord'],
};

/**
 * Music dealer: the catalog has 8 beds + live CC0 search, yet weak models
 * anchor on the first name they remember (minimalPluck, every time). For a
 * newly-set preset bed, deal from the subject-kind rotation (seeded,
 * excluding this project's usage history) and disclose. Owner choices,
 * searched tracks and deliberate silence are never overridden.
 */
export function dealMusicBed(candidate: MotionDoc, base: MotionDoc, brief: { subjectKind: string; seed: number } | undefined): SoundPlanResult {
  const audio = candidate.audio;
  if (!brief || !audio.musicEnabled || !audio.musicBed || audio.musicBed === 'none') return { doc: candidate, notes: [] };
  if (audio.selectionSource === 'user' || audio.musicSearchQuery?.trim() || audio.openverseMusicUrl || audio.customMusicDataUrl) return { doc: candidate, notes: [] };
  const freshBuild = base.beats.every((beat) => !beat.layers.length);
  if (!freshBuild && audio.musicBed === base.audio.musicBed) return { doc: candidate, notes: [] };
  const rotation = KIND_BEDS[brief.subjectKind] ?? KIND_BEDS.general;
  const used = new Set((candidate.audio.usageHistory ?? []).filter((item) => !item.rejected).map((item) => item.preset).filter(Boolean));
  const start = Math.abs(brief.seed) % rotation.length;
  for (let step = 0; step < rotation.length; step++) {
    const pick = rotation[(start + step) % rotation.length];
    if (pick === audio.musicBed) return { doc: candidate, notes: [] }; // model happened to pick the dealt bed
    if (!used.has(pick)) {
      const doc = { ...candidate, audio: { ...audio, musicBed: pick as MotionDoc['audio']['musicBed'], selectionSource: 'agent' as const, usageHistory: [...(audio.usageHistory ?? []), { preset: pick as never, rejected: false }].slice(-80) } };
      return { doc, notes: [`Music: dealt "${pick}" from the ${brief.subjectKind} rotation (8 preset beds + live CC0 search exist — the dealt rotation keeps films from all sounding alike). Say "different music", name a style, or ask for a searched track to override.`] };
    }
  }
  return { doc: candidate, notes: [] };
}
