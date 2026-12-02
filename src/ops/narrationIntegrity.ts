import type { MotionDoc } from '../types/motionDoc';

/**
 * Narration integrity guard.
 *
 * `voiceoverLine` is a spoken script field, not a production-notes field.
 * Weak model turns sometimes write instructions such as
 * "Music only, no voiceover. On-screen text: ..." into that field. The sound
 * floor then quite reasonably treats the text as narration, enables the
 * voice, and the exported film reads the stage directions aloud. That is
 * the Long Tail failure. This module is the deterministic boundary: clear
 * production notes never become speech.
 */

const NO_VOICE_NOTE =
  /\b(?:music only|no voiceover|no narration|without (?:a )?voiceover|voiceover (?:is )?(?:off|disabled|none)|not narrated|soundtrack only)\b/i;

const META_SECTION =
  /\b(?:on[- ]screen text|visual direction|camera direction|stage direction|production note)\s*:/i;

const LEADING_DIRECTION =
  /^(?:visual|camera|scene|shot|action|note|direction|music|audio|sound|narration|voiceover|caption|on-screen text)\s*:/i;

const CAMERA_DIRECTION =
  /^(?:the\s+)?(?:camera|shot|scene|visual|frame)\b[^.!?]*\b(?:push(?:es|ing)?(?:\s+in)?|zoom(?:s|ing)?|pan(?:s|ning)?|tilt(?:s|ing)?|track(?:s|ing)?|dolly|cut(?:s|ting)?|fade(?:s|ing)?|move(?:s|ing)?|reveal(?:s|ing)?|focus(?:es|ing)?)\b/i;

/**
 * Return the speakable part of a narration field. Production notes return
 * an empty string; a real spoken sentence followed by a labelled production
 * section keeps only the spoken sentence.
 */
export function sanitizeNarrationLine(line: string | undefined): string {
  const text = String(line ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return '';
  if (NO_VOICE_NOTE.test(text)) return '';
  if (LEADING_DIRECTION.test(text)) return '';
  if (CAMERA_DIRECTION.test(text)) return '';
  if (/^\[[^\]]+\]\s*$/.test(text)) return '';

  const metaIndex = text.search(META_SECTION);
  if (metaIndex === 0) return '';
  if (metaIndex > 0) {
    const spoken = text.slice(0, metaIndex).trim().replace(/[\s;,]+$/, '');
    // Only preserve a prefix that already reads as a complete spoken line.
    return /[.!?]$/.test(spoken) && spoken.split(/\s+/).length >= 2 ? spoken : '';
  }
  return text;
}

export function isProductionNoteNarration(line: string | undefined): boolean {
  const original = String(line ?? '').trim();
  return Boolean(original) && sanitizeNarrationLine(original) !== original.replace(/\s+/g, ' ');
}

export interface NarrationSanitization {
  doc: MotionDoc;
  clearedBeatIds: string[];
}

/**
 * Remove production notes from every beat. If those notes were the only
 * supposed narration, voiceover is switched off rather than left armed with
 * nothing speakable. Stale clips attached to cleared lines are removed so
 * an old synthesis cannot keep playing after its script has been rejected.
 */
export function sanitizeNarrationDoc(candidate: MotionDoc): NarrationSanitization {
  const clearedBeatIds: string[] = [];
  let changed = false;

  const beats = candidate.beats.map((beat) => {
    const clean = sanitizeNarrationLine(beat.voiceoverLine);
    if (clean === (beat.voiceoverLine ?? '')) return beat;
    changed = true;
    if (beat.voiceoverLine?.trim()) clearedBeatIds.push(beat.id);
    return {
      ...beat,
      voiceoverLine: clean,
      ...(clean
        ? {}
        : {
            voiceoverAudioDataUrl: undefined,
            voiceoverDurationSec: undefined,
            voiceoverClipSig: undefined,
          }),
    };
  });

  if (!changed) return { doc: candidate, clearedBeatIds };

  const hasSpokenLines = beats.some((beat) => beat.voiceoverLine.trim().length > 0);
  return {
    doc: {
      ...candidate,
      beats,
      audio:
        !hasSpokenLines && clearedBeatIds.length > 0
          ? { ...candidate.audio, voiceoverEnabled: false }
          : candidate.audio,
    },
    clearedBeatIds,
  };
}
