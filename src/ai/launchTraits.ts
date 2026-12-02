import type { MotionDoc } from '../types/motionDoc';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';

/**
 * Launch-film trait scoring (Phase 7): measures whether a film uses the systems
 * the Wisp-class reference wins with — a living mascot, narration-timed type,
 * device/UI scenes, celebration particles, varied color worlds, a real end card.
 * This is a trait gate, not a quality certificate: it complements Design
 * Verification (mechanics) the way the reference demands (character + sync).
 */

export interface LaunchTraits {
  score: number;
  mascotBeats: number;
  wordSyncBeats: number;
  deviceBeats: number;
  particleBeats: number;
  worlds: number;
  endCard: boolean;
  scenes: number;
}

export function scoreLaunchTraits(doc: MotionDoc): LaunchTraits {
  const beats = doc.beats;
  const total = Math.max(1, beats.length);
  const mascotBeats = beats.filter((beat) => beat.layers.some((layer) => layer.groupId === 'mascot' || layer.kind === 'rig_anchor' || (layer.groupId?.startsWith('rig:') ?? false))).length;
  const narrated = beats.filter((beat) => sanitizeNarrationLine(beat.voiceoverLine));
  const wordSyncBeats = beats.filter((beat) => beat.layers.some((layer) => (layer.wordTimingsSec?.length ?? 0) > 0)).length;
  const deviceBeats = beats.filter((beat) => beat.layers.some((layer) => layer.groupId === 'device' || layer.widgetKind === 'DeviceFrameCard')).length;
  const particleBeats = beats.filter((beat) => beat.layers.some((layer) => layer.particleBurst)).length;
  const worlds = new Set(beats.map((beat) => beat.backgroundOverride?.enabled ? `${beat.backgroundOverride.stageMood}/${beat.backgroundOverride.preset}` : `${doc.background.stageMood}/${doc.background.preset}`)).size;
  const last = beats[beats.length - 1];
  const endCard = Boolean(last && last.layers.length >= 4 && last.layers.some((layer) => layer.kind === 'text') && (last.layers.some((layer) => layer.kind === 'logo') || last.layers.some((layer) => layer.groupId === 'mascot') || last.layers.some((layer) => (layer.fontSizeMu ?? 0) >= 6)));

  let score = 0;
  score += Math.round((mascotBeats / total) * 25);
  score += narrated.length ? Math.round((wordSyncBeats / narrated.length) * 20) : (wordSyncBeats ? 10 : 0);
  score += deviceBeats >= 2 ? 15 : deviceBeats === 1 ? 11 : 0;
  score += particleBeats >= 1 ? 10 : 0;
  score += worlds >= 4 ? 10 : worlds === 3 ? 7 : worlds === 2 ? 3 : 0;
  score += endCard ? 10 : 0;
  score += beats.length >= 6 && beats.length <= 16 ? 10 : beats.length >= 4 ? 5 : 0;

  return { score: Math.min(100, score), mascotBeats, wordSyncBeats, deviceBeats, particleBeats, worlds, endCard, scenes: beats.length };
}
