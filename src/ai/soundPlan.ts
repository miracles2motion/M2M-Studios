import type { MotionDoc } from '../types/motionDoc';

export interface SoundPlanResult { doc: MotionDoc; notes: string[] }

/**
 * Sound-plan guarantee (owner-export fix): narration lines with voiceover
 * disabled is an inconsistent state the engine must never commit silently —
 * that is exactly how a film ships silent while looking "done". Voice is the
 * default for narrated films; deliberate silence is respected and disclosed.
 */
export function ensureSoundPlan(candidate: MotionDoc, base: MotionDoc): SoundPlanResult {
  const notes: string[] = [];
  const lines = candidate.beats.filter((beat) => beat.voiceoverLine?.trim()).length;
  let doc = candidate;

  if (lines > 0 && !candidate.audio.voiceoverEnabled && base.audio.voiceoverEnabled) {
    notes.push('Voiceover was turned off this turn; the narration lines are kept but will not be spoken unless you re-enable voice.');
  } else if (lines > 0 && !candidate.audio.voiceoverEnabled && !base.audio.voiceoverEnabled) {
    doc = { ...candidate, audio: { ...candidate.audio, voiceoverEnabled: true, selectionSource: candidate.audio.selectionSource === 'unset' ? 'agent' : candidate.audio.selectionSource } };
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
  const lines = doc.beats.filter((beat) => beat.voiceoverLine?.trim()).length;
  const clips = doc.beats.filter((beat) => beat.voiceoverLine?.trim() && beat.voiceoverAudioDataUrl).length;
  const voice = !doc.audio.voiceoverEnabled ? 'voice off' : lines === 0 ? 'voice on, no lines' : clips >= lines ? `voice ready (${clips}/${lines} clips)` : `voice pending (${clips}/${lines} clips synthesized)`;
  const music = doc.audio.musicEnabled || doc.audio.openverseMusicUrl || doc.audio.customMusicDataUrl ? 'music on' : 'no music';
  return `${voice}; ${music}`;
}
