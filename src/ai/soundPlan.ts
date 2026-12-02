import type { MotionDoc } from '../types/motionDoc';
import { sanitizeNarrationDoc, sanitizeNarrationLine } from '../ops/narrationIntegrity';

export interface SoundPlanResult { doc: MotionDoc; notes: string[] }

/**
 * Sound-plan guarantee (owner-export fix): narration lines with voiceover
 * disabled is an inconsistent state the engine must never commit silently —
 * that is exactly how a film ships silent while looking "done". Voice is the
 * default for narrated films; deliberate silence is respected and disclosed.
 */
export function ensureSoundPlan(candidate: MotionDoc, base: MotionDoc): SoundPlanResult {
  const notes: string[] = [];
  const sanitized = sanitizeNarrationDoc(candidate);
  let doc = sanitized.doc;
  if (sanitized.clearedBeatIds.length) {
    notes.push(
      `Removed production notes from ${sanitized.clearedBeatIds.length} narration field(s); those words were directions, not speech, so they will not be read aloud.`
    );
  }
  const lines = doc.beats.filter((beat) => beat.voiceoverLine?.trim()).length;

  if (lines > 0 && !doc.audio.voiceoverEnabled && base.audio.voiceoverEnabled) {
    notes.push('Voiceover was turned off this turn; the narration lines are kept but will not be spoken unless you re-enable voice.');
  } else if (lines > 0 && !doc.audio.voiceoverEnabled && !base.audio.voiceoverEnabled) {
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
