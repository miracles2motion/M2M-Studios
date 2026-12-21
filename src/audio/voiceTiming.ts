import type { BeatNode } from '../types/motionDoc';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { resolveStudioVoiceProfile } from './voiceProfiles';

/**
 * v0.14.0 (G1): voice timing math (speech estimate + beat cadence) with zero
 * catalog-data deps. eventsBus imports THIS leaf instead of voiceCatalog,
 * keeping the /projects entry graph free of the studio voice catalog.
 * voiceCatalog re-exports both for every existing importer.
 */
export function measureScriptSpeechTiming(
  rawScript: string,
  voiceRate = 1.0
): {
  cleanWords: number;
  spokenWordUnits: number;
  punctuationPauseSec: number;
  estimatedSpokenSec: number;
} {
  const cleaned = (rawScript || '')
    .replace(/[*~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { cleanWords: 0, spokenWordUnits: 0, punctuationPauseSec: 0, estimatedSpokenSec: 0 };
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const cleanWords = tokens.length;

  let spokenWordUnits = 0;
  for (const tok of tokens) {
    const bare = tok.replace(/^[^a-zA-Z0-9$%+-]+|[^a-zA-Z0-9%xX+]+$/g, '');
    if (!bare) continue;

    if (/\d/.test(bare)) {
      // Each digit group, decimal point, %, $, /, x adds spoken words ("99.99%" -> ~5.2 spoken word units)
      const digitGroups = bare.match(/\d+/g) ?? [];
      let units = 0;
      for (const dg of digitGroups) {
        units += dg.length <= 2 ? 1.6 : dg.length === 3 ? 2.4 : Math.min(4.2, dg.length * 0.9);
      }
      if (bare.includes('.')) units += 0.9; // "point"
      if (bare.includes('%')) units += 1.1; // "percent"
      if (/[$€£₦]/.test(bare)) units += 1.0; // currency unit
      if (bare.includes('/')) units += 0.9; // "per" / "seven"
      if (/[xX]$/.test(bare)) units += 0.8; // "times"
      spokenWordUnits += Math.max(1.4, units);
    } else if (bare.length >= 11) {
      // Multi-syllable technical words ("infrastructure", "deterministic", "cryptographic") take longer than "ship"
      spokenWordUnits += 1.35;
    } else if (/^[A-Z]{2,5}$/.test(bare)) {
      // Acronyms ("API", "GPU", "SDK", "SLA") are spelled letter-by-letter!
      spokenWordUnits += bare.length * 0.65;
    } else {
      spokenWordUnits += 1.0;
    }
  }

  const majorPauses = (cleaned.match(/[.!?—;:]/g) ?? []).length;
  const minorPauses = (cleaned.match(/[,]/g) ?? []).length;
  // Don't double-count the final trailing period as a mid-sentence pause
  const midSentenceMajor = Math.max(0, majorPauses - (/[.!?]$/.test(cleaned) ? 1 : 0));
  const punctuationPauseSec = midSentenceMajor * 0.24 + minorPauses * 0.14;

  const safeRate = Math.max(0.65, Math.min(1.45, Number(voiceRate) || 1.0));
  // Studio narration averages ~2.05 spoken-word-units/sec at 1.0x rate once multi-syllables & numbers are normalized
  const rawSpokenSec = (spokenWordUnits / 2.04 + punctuationPauseSec) / safeRate;

  return {
    cleanWords,
    spokenWordUnits: Number(spokenWordUnits.toFixed(2)),
    punctuationPauseSec: Number(punctuationPauseSec.toFixed(2)),
    estimatedSpokenSec: Number(rawSpokenSec.toFixed(2)),
  };
}

export interface BeatVoiceCadence {
  /** Visual settle + natural breath intake BEFORE the narrator begins speaking on this beat */
  leadInSec: number;
  /** Natural breathing & comprehension gap AFTER the narrator finishes speaking before the next beat cuts */
  breathAfterSec: number;
}

/**
 * Computes human-feeling, non-robotic pre-speech visual settle (`leadInSec`) and post-speech
 * breathing/comprehension air (`breathAfterSec`) for each beat in a film.
 *
 * Uses deterministic per-beat micro-variation (derived from `beat.id` + `beatIdx`), rhetorical
 * punctuation (`?`, `...`, `—`), and narrative `beat.role` so the narrator breathes naturally
 * between beats instead of rushing like a marathon, and ALWAYS holds the final beat cleanly.
 */
export function computeBeatVoiceCadence(
  beat: Pick<BeatNode, 'id' | 'role' | 'voiceoverLine'>,
  beatIdx: number,
  totalBeats: number,
  breathScale = 1.0
): BeatVoiceCadence {
  const scale = Math.max(0.4, Math.min(1.8, Number(breathScale) || 1.0));
  const isFirstBeat = beatIdx === 0;
  const isFinalBeat = beatIdx >= Math.max(0, totalBeats - 1);
  const isFinalCta = isFinalBeat && beat.role === 'cta';

  // Deterministic [0..1] micro-variation per beat so gaps never feel mechanically identical
  let seed = (beatIdx + 1) * 2654435761;
  const idStr = String(beat.id || '');
  for (let i = 0; i < idStr.length; i++) {
    seed = Math.imul(seed ^ idStr.charCodeAt(i), 1597334677);
  }
  const unitJitter = ((seed >>> 0) % 1000) / 1000; // 0.000 .. 0.999

  const script = sanitizeNarrationLine(beat.voiceoverLine);
  const endsWithQuestion = /\?\s*$/.test(script);
  const endsWithSuspension = /(?:\.\.\.|…|—)\s*$/.test(script);

  // 1. Pre-speech visual settle & inhale (`leadInSec`):
  // Let the viewer's eye register the new visual scene for ~0.28s–0.44s before the voice enters!
  let baseLeadIn = isFirstBeat
    ? 0.32 + unitJitter * 0.06
    : isFinalBeat
    ? 0.30 + unitJitter * 0.08
    : 0.26 + unitJitter * 0.16; // 0.26s .. 0.42s organic variation across middle cuts

  if (beat.role === 'consequence' || beat.role === 'premise') {
    baseLeadIn += 0.04;
  }

  // 2. Post-speech breathing & comprehension pause (`breathAfterSec`):
  let baseBreathAfter: number;
  if (isFinalCta) {
    baseBreathAfter = 0.62 + unitJitter * 0.13;
  } else if (isFinalBeat) {
    baseBreathAfter = 0.55 + unitJitter * 0.12;
  } else {
    // Tight middle cuts: a short breath, with only rhetorical punctuation earning extra air.
    baseBreathAfter = 0.35 + unitJitter * 0.16;
    if (endsWithQuestion) baseBreathAfter += 0.12;
    else if (endsWithSuspension) baseBreathAfter += 0.10;
    if (beat.role === 'consequence') baseBreathAfter += 0.06;
  }

  const leadInSec = Number((baseLeadIn * (0.65 + 0.35 * scale)).toFixed(3));
  const breathAfterSec = Number(
    (isFinalBeat ? Math.max(0.35, baseBreathAfter * (0.75 + 0.25 * scale)) : Math.max(0.2, baseBreathAfter * scale)).toFixed(3)
  );

  return {
    leadInSec,
    breathAfterSec,
  };
}

export function computeVoiceClipSignature(opts: {
  voice?: string | null;
  rate?: number;
  pitch?: number;
  style?: string | null;
  text?: string | null;
}): string {
  const v = resolveStudioVoiceProfile(opts.voice).id;
  const r = Math.max(0.65, Math.min(1.45, Number(opts.rate ?? 1.0) || 1.0)).toFixed(2);
  const p = Math.max(-6, Math.min(6, Number(opts.pitch ?? 0) || 0)).toFixed(1);
  const st = String(opts.style || 'natural').trim();
  const cleanText = String(opts.text || '')
    .replace(/\s+/g, ' ')
    .trim();

  // FNV-1a 32-bit hash of normalized script text
  let h = 0x811c9dc5;
  for (let i = 0; i < cleanText.length; i++) {
    h ^= cleanText.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return `${v}|r${r}|p${p}|${st}|${cleanText.length}:${hex}`;
}
