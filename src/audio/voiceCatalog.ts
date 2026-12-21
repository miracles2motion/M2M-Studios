import type { MotionDoc } from '../types/motionDoc';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { STUDIO_VOICE_CATALOG, type StudioVoiceProfile, type VoiceDeliveryStyle } from './voiceProfiles';
export { measureScriptSpeechTiming, computeBeatVoiceCadence, computeVoiceClipSignature, type BeatVoiceCadence } from './voiceTiming';
export {
  STUDIO_VOICE_IDS,
  STUDIO_VOICE_CATALOG,
  STUDIO_VOICE_GROUPS,
  isStudioVoiceId,
  resolveStudioVoiceProfile,
  type StudioVoiceId,
  type StudioVoiceProfile,
  type VoiceDeliveryStyle,
} from './voiceProfiles';

/**
 * Recommends the best Studio Voice + subtle speed/pitch tuning for a film's mood, topic, and pacing.
 * Used by both the AI Co-Director and the 1-click "Match Film Mood" studio button.
 */
export function recommendStudioVoiceForDoc(
  doc: Pick<MotionDoc, 'title' | 'background' | 'typography' | 'beats'>,
  userPrompt = '',
  excludeVoiceId?: string
): {
  voice: StudioVoiceProfile;
  voiceRate: number;
  voicePitch: number;
  voiceStyle: VoiceDeliveryStyle;
  reason: string;
} {
  const corpus = [
    userPrompt,
    doc.title,
    ...doc.beats.slice(0, 6).map((b) => `${sanitizeNarrationLine(b.voiceoverLine)} ${b.layers.map((l) => l.text ?? '').join(' ')}`),
  ]
    .join(' ')
    .toLowerCase();

  const mood = doc.background.stageMood;
  const promptLower = userPrompt.toLowerCase();

  // Explicit gender / accent preferences in user prompt win immediately
  const wantsFemale = /\b(female|woman|girl|her|she|lady|soprano|alto)\b/.test(promptLower);
  const wantsMale = /\b(male|man|guy|baritone|bass|deep voice|his|he)\b/.test(promptLower);
  const wantsUk = /\b(british|uk|london|english accent|bbc)\b/.test(promptLower);
  const wantsAu = /\b(australian|aussie)\b/.test(promptLower);
  const wantsNg = /\b(nigerian|african|lagos|west african)\b/.test(promptLower);

  let best = STUDIO_VOICE_CATALOG[0];
  let bestScore = -999;

  for (const candidate of STUDIO_VOICE_CATALOG) {
    if (excludeVoiceId && candidate.id === excludeVoiceId) continue;
    let score = 0;

    if (wantsFemale && candidate.gender === 'female') score += 30;
    if (wantsFemale && candidate.gender !== 'female') score -= 25;
    if (wantsMale && candidate.gender === 'male') score += 30;
    if (wantsMale && candidate.gender !== 'male') score -= 25;

    if (wantsUk && candidate.accent === 'UK') score += 35;
    if (wantsAu && candidate.accent === 'AU') score += 35;
    if (wantsNg && candidate.accent === 'NG') score += 35;

    if (candidate.recommendedMoods.includes(mood)) score += 14;
    if (candidate.domainKeywords.test(corpus)) score += 18;

    if (doc.typography.archetype === 'editorialAuthority' && candidate.group === 'Cinema & Documentary') {
      score += 8;
    }
    if (doc.typography.archetype === 'systemsMono' && candidate.group === 'Founder & Tech') {
      score += 8;
    }
    if (doc.typography.archetype === 'humanistCreator' && candidate.group === 'Global & Creator') {
      score += 8;
    }

    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  // Derive natural speed & pitch character from film style / prompt cues
  let voiceRate = 1.0;
  let voicePitch = 0;
  let voiceStyle: VoiceDeliveryStyle = 'natural';

  if (/\b(slow|slower|calm|measured|cinematic|grave|documentary|archive|war|history)\b/.test(corpus)) {
    voiceRate = 0.94;
    voicePitch = best.gender === 'male' ? -1.0 : -0.5;
    voiceStyle = best.accent === 'UK' ? 'documentary' : 'cinematic';
  } else if (/\b(fast|faster|snappy|energetic|punchy|reel|tiktok|launch|ship)\b/.test(corpus)) {
    voiceRate = 1.06;
    voicePitch = 0.5;
    voiceStyle = 'energetic';
  } else if (/\b(luxury|velvet|beauty|calm|wealth|fintech|zen)\b/.test(corpus)) {
    voiceRate = 0.97;
    voicePitch = 0;
    voiceStyle = 'calm';
  }

  return {
    voice: best,
    voiceRate: Number(voiceRate.toFixed(2)),
    voicePitch: Number(voicePitch.toFixed(1)),
    voiceStyle,
    reason: `${best.name} (${best.accent} ${best.gender === 'female' ? 'Female' : 'Male'} — ${best.tagline.toLowerCase()})`,
  };
}

/**
 * Converts studio `voiceRate` (0.65..1.45), `voicePitch` (-6..+6 semitones), and `voiceVolume` (0..1)
 * into verified Edge Neural SSML `<prosody>` strings.
 */
export function formatEdgeSsmlProsody(opts: {
  voiceRate?: number;
  voicePitch?: number;
  voiceStyle?: VoiceDeliveryStyle;
  naturalPitchHzOffset?: number;
}): { rate: string; pitch: string; volume: string } {
  const baseRate = Math.max(0.65, Math.min(1.45, Number(opts.voiceRate ?? 1.0) || 1.0));
  const styleRateAdjust =
    opts.voiceStyle === 'energetic'
      ? 0.04
      : opts.voiceStyle === 'cinematic' || opts.voiceStyle === 'documentary'
      ? -0.03
      : opts.voiceStyle === 'calm'
      ? -0.02
      : 0;
  const effectiveRate = Math.max(0.65, Math.min(1.45, baseRate + styleRateAdjust));
  const ratePct = Math.round((effectiveRate - 1.0) * 100);
  const rate = `${ratePct >= 0 ? '+' : ''}${ratePct}%`;

  const semitones = Math.max(-6, Math.min(6, Number(opts.voicePitch ?? 0) || 0));
  const styleHz =
    opts.voiceStyle === 'cinematic'
      ? -3
      : opts.voiceStyle === 'energetic'
      ? 2
      : 0;
  const pitchHz = Math.round(semitones * 3.5 + (opts.naturalPitchHzOffset ?? 0) + styleHz);
  const pitch = `${pitchHz >= 0 ? '+' : ''}${pitchHz}Hz`;

  return { rate, pitch, volume: '+0%' };
}

/**
 * Converts studio `voicePitch` (-6..+6 semitones) into Web Speech API `utterance.pitch` (0.5..1.6).
 */
export function semitonesToWebSpeechPitch(semitones = 0): number {
  const clamped = Math.max(-6, Math.min(6, Number(semitones) || 0));
  return Number(Math.max(0.5, Math.min(1.65, Math.pow(2, clamped / 12))).toFixed(3));
}

/**
 * Selects the best matching distinct OS/Browser `SpeechSynthesisVoice` for a `StudioVoiceProfile`
 * so even 100% offline Web Speech gives genuinely different voices across catalog profiles.
 */
export function pickBestBrowserSpeechVoice(
  availableVoices: readonly SpeechSynthesisVoice[],
  profile: StudioVoiceProfile
): SpeechSynthesisVoice | null {
  if (!availableVoices || availableVoices.length === 0) return null;

  const englishVoices = availableVoices.filter((v) => /^en([-_]|$)/i.test(v.lang));
  const pool = englishVoices.length > 0 ? englishVoices : availableVoices;

  let bestVoice = pool[0];
  let bestScore = -999;

  for (const v of pool) {
    let score = 0;
    const nameLower = `${v.name} ${v.voiceURI}`.toLowerCase();
    const langLower = v.lang.toLowerCase().replace('_', '-');

    // Exact locale match (en-gb, en-au, en-ng, en-us)
    if (langLower === profile.locale.toLowerCase()) score += 26;
    else if (langLower.startsWith('en-')) score += 8;

    // Prefer neural / natural / premium system voices over robotic compact voices
    if (/\b(natural|neural|online|premium|enhanced|siri|google)\b/.test(nameLower)) {
      score += 14;
    }

    // Hint matches (ordered by priority)
    profile.browserVoiceHints.forEach((hint, idx) => {
      if (nameLower.includes(hint) || langLower.includes(hint)) {
        score += Math.max(6, 28 - idx * 3);
      }
    });

    // Gender heuristics on common OS voice names
    const looksFemale =
      /\b(female|samantha|ava|allison|victoria|karen|tessa|serena|sonia|jenny|aria|emma|michelle|zoe|susan|kate|libby|ezinne|zira|hazel)\b/.test(
        nameLower
      );
    const looksMale =
      /\b(male|daniel|alex|tom|fred|david|mark|ryan|thomas|george|william|gordon|christopher|andrew|brian|guy|eric|arthur|oliver|reed|aaron)\b/.test(
        nameLower
      );

    if (profile.gender === 'female') {
      if (looksFemale) score += 18;
      if (looksMale) score -= 18;
    } else {
      if (looksMale) score += 18;
      if (looksFemale) score -= 18;
    }

    if (score > bestScore) {
      bestScore = score;
      bestVoice = v;
    }
  }

  return bestVoice ?? null;
}

/**
 * Counts realistic spoken word equivalents & prosodic punctuation pauses in a voiceover line.
 * Fixes under-estimation on numbers/metrics like `"99.99%"` (6 spoken words, not 1!) or `"24/7"` / `"$1.2M"`.
 */

/**
 * Deterministic hash/signature of `(voice, rate, pitch, style, script)` so Studio & Export
 * automatically detect when a beat's cached `voiceoverAudioDataUrl` is stale (e.g. after the user
 * switches voice, changes speed/pitch/style, or edits the beat's script).
 */
