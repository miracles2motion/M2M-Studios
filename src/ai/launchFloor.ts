import type { MotionDoc } from '../types/motionDoc';
import type { CreativeBrief } from '../types/motionDoc';
import { estimateWordTimings, splitNarrationWords } from './wordTiming';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';

/**
 * Launch-film floor (Phase 7): a deterministic guarantee applied at commit, in
 * the same spirit as the motion/sound floors. Narration-timed type: when a
 * beat's on-screen text carries its narration line, stamp estimated word
 * timings so the reveal sits on the voice (always labeled 'estimated').
 * Model-authored timings are never overwritten; everything is disclosed.
 *
 * Confetti is NOT dealt here (owner directive 2026-12-02): an earlier version
 * silently stamped a confetti burst onto the CTA beat of every film that had
 * none, so celebrations appeared at the end of videos nobody asked to
 * celebrate. Particle bursts exist only when the owner asks for one and the
 * agent authors it.
 */

export interface LaunchFloorResult {
  doc: MotionDoc;
  wordSyncedBeats: number;
}

const wordsOf = (text: string) => splitNarrationWords(text).map((word) => word.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);

export function applyLaunchFloor(doc: MotionDoc, brief: CreativeBrief | undefined): LaunchFloorResult {
  const result: LaunchFloorResult = { doc, wordSyncedBeats: 0 };
  if (!brief) return result;
  const next = structuredClone(doc);
  const skillLocked = Boolean(doc.tasteSkillId || doc.motionSignature);
  const signatureEntrance = doc.motionSignature?.entrance;

  for (const beat of next.beats) {
    const line = sanitizeNarrationLine(beat.voiceoverLine);
    if (!line) continue;
    const lineWords = new Set(wordsOf(line));
    if (!lineWords.size) continue;
    let best: (typeof beat.layers)[number] | null = null;
    let bestRatio = 0;
    for (const layer of beat.layers) {
      if (layer.kind !== 'text' || !layer.text?.trim() || layer.wordTimingsSec?.length) continue;
      if (skillLocked && signatureEntrance !== 'wordStagger' && layer.entrance !== 'wordStagger') continue;
      if (layer.entrance && layer.entrance !== 'wordBlurRise' && layer.entrance !== 'wordStagger') continue;
      const layerWords = wordsOf(layer.text);
      if (!layerWords.length) continue;
      const hits = layerWords.filter((word) => lineWords.has(word)).length;
      const ratio = hits / layerWords.length;
      if (ratio > bestRatio) { bestRatio = ratio; best = layer; }
    }
    if (!best || bestRatio < 0.5) continue;
    const layerWords = wordsOf(best.text ?? '').length || 1;
    const speakSec = (beat.voiceoverDurationSec ?? beat.durationSec * 0.9) * Math.min(1, Math.max(0.3, layerWords / Math.max(1, lineWords.size)));
    const timings = estimateWordTimings(best.text ?? '', Math.max(0.6, speakSec + 0.3));
    if (!timings.length) continue;
    best.wordTimingsSec = timings;
    best.wordTimingSource = 'estimated';
    best.entrance = 'wordStagger';
    best.entranceDurationSec = Math.min(3.5, Math.max(0.6, timings[timings.length - 1] + 0.7));
    result.wordSyncedBeats++;
  }

  return { ...result, doc: next };
}
