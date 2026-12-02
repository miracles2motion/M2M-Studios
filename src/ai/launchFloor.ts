import type { MotionDoc } from '../types/motionDoc';
import type { CreativeBrief } from '../types/motionDoc';
import { estimateWordTimings, splitNarrationWords } from './wordTiming';
import { hashSeed } from './designDealers';

/**
 * Launch-film floor (Phase 7): deterministic guarantees applied at commit, in the
 * same spirit as the motion/sound floors. (1) Narration-timed type: when a beat's
 * on-screen text carries its narration line, stamp estimated word timings so the
 * reveal sits on the voice (always labeled 'estimated'). (2) Celebration: a CTA
 * beat in a film with no particle burst anywhere gets one dealt confetti burst.
 * Model-authored timings/bursts are never overwritten; everything is disclosed.
 */

export interface LaunchFloorResult {
  doc: MotionDoc;
  wordSyncedBeats: number;
  particlesDealt: number;
}

const wordsOf = (text: string) => splitNarrationWords(text).map((word) => word.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);

export function applyLaunchFloor(doc: MotionDoc, brief: CreativeBrief | undefined): LaunchFloorResult {
  const result: LaunchFloorResult = { doc, wordSyncedBeats: 0, particlesDealt: 0 };
  if (!brief) return result;
  const next = structuredClone(doc);

  for (const beat of next.beats) {
    const line = beat.voiceoverLine?.trim();
    if (!line) continue;
    const lineWords = new Set(wordsOf(line));
    if (!lineWords.size) continue;
    let best: (typeof beat.layers)[number] | null = null;
    let bestRatio = 0;
    for (const layer of beat.layers) {
      if (layer.kind !== 'text' || !layer.text?.trim() || layer.wordTimingsSec?.length) continue;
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

  const anyBurst = next.beats.some((beat) => beat.layers.some((layer) => layer.particleBurst));
  if (!anyBurst) {
    const cta = [...next.beats].reverse().find((beat) => beat.role === 'cta');
    if (cta?.layers.length) {
      const target = [...cta.layers].filter((layer) => layer.kind !== 'text').sort((a, b) => (b.widthPct ?? 0) - (a.widthPct ?? 0))[0] ?? cta.layers[0];
      target.particleBurst = {
        kind: 'confetti', count: 72,
        startSec: Math.round(cta.durationSec * 0.3 * 100) / 100,
        durationSec: 1.9, spreadPct: 30, seed: hashSeed(cta.id) % 99999,
      };
      result.particlesDealt = 1;
    }
  }
  return { ...result, doc: next };
}
