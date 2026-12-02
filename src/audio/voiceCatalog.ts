import type { BeatNode, MotionDoc, StageMood } from '../types/motionDoc';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';

export const STUDIO_VOICE_IDS = [
  // Original 9 IDs (100% backward-compatible with saved projects, now mapped to distinct neural voices)
  'onyx',
  'nova',
  'alloy',
  'sage',
  'echo',
  'coral',
  'ash',
  'fable',
  'shimmer',
  // 7 Expanded Global & Documentary Studio Neural Voices
  'aria',
  'brian',
  'emma',
  'ryan',
  'sonia',
  'william',
  'ezinne',
] as const;

export type StudioVoiceId = (typeof STUDIO_VOICE_IDS)[number];

export type VoiceEngineMode = 'auto' | 'studioNeural' | 'browserSystem' | 'byokCloud';

export type VoiceDeliveryStyle = 'natural' | 'cinematic' | 'energetic' | 'calm' | 'documentary';

export interface StudioVoiceProfile {
  id: StudioVoiceId;
  name: string;
  label: string;
  group: 'Cinema & Documentary' | 'Founder & Tech' | 'Editorial & FinTech' | 'Global & Creator';
  gender: 'male' | 'female';
  accent: 'US' | 'UK' | 'AU' | 'NG';
  locale: string;
  tagline: string;
  /** Verified Microsoft Edge Read-Aloud v2 Neural ShortName (zero-key studio MP3 engine) */
  edgeVoice: string;
  /** Compatible OpenAI `/v1/audio/speech` voice name (BYOK Cloud engine) */
  openAiVoice: 'alloy' | 'ash' | 'coral' | 'echo' | 'fable' | 'nova' | 'onyx' | 'sage' | 'shimmer';
  /** Compatible CORS-native Weilnet Neural voice ID (serverless/static fallback engine) */
  weilnetVoice: string;
  /** Subtle default prosody character offset when `voiceStyle` is `'natural'` */
  naturalPitchHzOffset?: number;
  /** Hints for selecting genuinely distinct OS/Browser `speechSynthesis.getVoices()` voices */
  browserVoiceHints: readonly string[];
  /** Stage moods where the AI Co-Director prefers this narrator */
  recommendedMoods: readonly StageMood[];
  /** Topic regex for smart AI Co-Director voice casting */
  domainKeywords: RegExp;
}

export const STUDIO_VOICE_CATALOG: readonly StudioVoiceProfile[] = [
  // --- Group 1: Cinema & Documentary ---
  {
    id: 'onyx',
    name: 'Onyx',
    label: 'Onyx · Deep Cinema Baritone (US Male)',
    group: 'Cinema & Documentary',
    gender: 'male',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Deep, grounded trailer & product launch baritone',
    edgeVoice: 'en-US-ChristopherNeural',
    openAiVoice: 'onyx',
    weilnetVoice: 'en_male_narration',
    naturalPitchHzOffset: -3,
    browserVoiceHints: ['christopher', 'daniel', 'alex', 'david', 'aaron', 'google us english', 'male'],
    recommendedMoods: ['obsidianInk', 'midnightNavy'],
    domainKeywords: /\b(cinema|trailer|flagship|pro|security|enterprise|infrastructure|power|obsidian)\b/i,
  },
  {
    id: 'ryan',
    name: 'Ryan',
    label: 'Ryan · British Documentary (UK Male)',
    group: 'Cinema & Documentary',
    gender: 'male',
    accent: 'UK',
    locale: 'en-GB',
    tagline: 'Authoritative BBC-style documentary & historical narrator',
    edgeVoice: 'en-GB-RyanNeural',
    openAiVoice: 'fable',
    weilnetVoice: 'en_uk_001',
    naturalPitchHzOffset: -2,
    browserVoiceHints: ['ryan', 'daniel', 'arthur', 'oliver', 'google uk english male', 'en-gb'],
    recommendedMoods: ['espressoVelvet', 'editorialIvory'],
    domainKeywords: /\b(history|war|archive|documentary|century|empire|chronicle|film|story|museum|world)\b/i,
  },
  {
    id: 'fable',
    name: 'Fable',
    label: 'Fable · Warm Storyteller (UK Male)',
    group: 'Cinema & Documentary',
    gender: 'male',
    accent: 'UK',
    locale: 'en-GB',
    tagline: 'Warm narrative cadence for essays, books & brand stories',
    edgeVoice: 'en-GB-ThomasNeural',
    openAiVoice: 'fable',
    weilnetVoice: 'en_uk_003',
    browserVoiceHints: ['thomas', 'george', 'malcolm', 'jamie', 'google uk english male', 'en-gb'],
    recommendedMoods: ['warmPaper', 'espressoVelvet'],
    domainKeywords: /\b(book|essay|journal|craft|editorial|design|atelier|heritage|paper)\b/i,
  },
  {
    id: 'echo',
    name: 'Echo',
    label: 'Echo · Velvet Late-Night (US Male)',
    group: 'Cinema & Documentary',
    gender: 'male',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Smooth, intimate low-key studio narration',
    edgeVoice: 'en-US-EricNeural',
    openAiVoice: 'echo',
    weilnetVoice: 'en_male_cody',
    naturalPitchHzOffset: -2,
    browserVoiceHints: ['eric', 'fred', 'matthew', 'evan', 'nathan', 'male'],
    recommendedMoods: ['cyberViolet', 'obsidianInk'],
    domainKeywords: /\b(music|audio|night|sound|synth|gaming|cinema|ambient|mood)\b/i,
  },

  // --- Group 2: Founder & Tech ---
  {
    id: 'brian',
    name: 'Brian',
    label: 'Brian · Confident Tech Founder (US Male)',
    group: 'Founder & Tech',
    gender: 'male',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Crisp modern SaaS, AI & developer keynote voice',
    edgeVoice: 'en-US-AndrewMultilingualNeural',
    openAiVoice: 'ash',
    weilnetVoice: 'en_us_006',
    browserVoiceHints: ['andrew', 'brian', 'guy', 'reed', 'tom', 'google us english'],
    recommendedMoods: ['midnightNavy', 'alabasterGrid'],
    domainKeywords: /\b(saas|deploy|edge|cloud|api|developer|code|ship|launch|startup|ai|agent)\b/i,
  },
  {
    id: 'nova',
    name: 'Nova',
    label: 'Nova · Warm Product Lead (US Female)',
    group: 'Founder & Tech',
    gender: 'female',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Clear, modern Apple-keynote style product narrator',
    edgeVoice: 'en-US-AvaMultilingualNeural',
    openAiVoice: 'nova',
    weilnetVoice: 'en_us_001',
    browserVoiceHints: ['ava', 'samantha', 'allison', 'jenny', 'google us english', 'female'],
    recommendedMoods: ['brandWash', 'studioCyclorama'],
    domainKeywords: /\b(product|app|workflow|team|design|workspace|platform|modern|intuitive)\b/i,
  },
  {
    id: 'ash',
    name: 'Ash',
    label: 'Ash · Industrial Precision (US Male)',
    group: 'Founder & Tech',
    gender: 'male',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Direct, punchy engineering & hardware spec voice',
    edgeVoice: 'en-US-GuyNeural',
    openAiVoice: 'ash',
    weilnetVoice: 'en_us_009',
    browserVoiceHints: ['guy', 'steffan', 'roger', 'ralph', 'male'],
    recommendedMoods: ['mineralSlate', 'obsidianInk'],
    domainKeywords: /\b(hardware|titanium|chip|silicon|gpu|latency|benchmark|industrial|robotics|auto)\b/i,
  },
  {
    id: 'alloy',
    name: 'Alloy',
    label: 'Alloy · Crisp Systems Guide (US)',
    group: 'Founder & Tech',
    gender: 'male',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Balanced, articulate UI walkthrough & explainer voice',
    edgeVoice: 'en-US-BrianMultilingualNeural',
    openAiVoice: 'alloy',
    weilnetVoice: 'en_us_007',
    browserVoiceHints: ['brian', 'nicky', 'alex', 'flo', 'en-us'],
    recommendedMoods: ['alabasterGrid', 'mineralSlate'],
    domainKeywords: /\b(walkthrough|guide|demo|system|protocol|architecture|step|tutorial)\b/i,
  },

  // --- Group 3: Editorial & FinTech ---
  {
    id: 'sage',
    name: 'Sage',
    label: 'Sage · Calm FinTech Analyst (US Female)',
    group: 'Editorial & FinTech',
    gender: 'female',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Measured, trustworthy institutional & finance clarity',
    edgeVoice: 'en-US-JennyNeural',
    openAiVoice: 'sage',
    weilnetVoice: 'en_female_samc',
    browserVoiceHints: ['jenny', 'victoria', 'susan', 'karen', 'ava', 'female'],
    recommendedMoods: ['emeraldNocturne', 'editorialIvory'],
    domainKeywords: /\b(finance|fintech|wealth|capital|treasury|bank|revenue|yield|economy|report|metric)\b/i,
  },
  {
    id: 'emma',
    name: 'Emma',
    label: 'Emma · Crisp Studio Anchor (US Female)',
    group: 'Editorial & FinTech',
    gender: 'female',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Polished broadcast & data journalism delivery',
    edgeVoice: 'en-US-EmmaMultilingualNeural',
    openAiVoice: 'coral',
    weilnetVoice: 'en_us_002',
    browserVoiceHints: ['emma', 'zoe', 'samantha', 'aria', 'female'],
    recommendedMoods: ['alabasterGrid', 'warmPaper'],
    domainKeywords: /\b(news|briefing|insight|research|study|data|analytics|journalism|summary)\b/i,
  },
  {
    id: 'sonia',
    name: 'Sonia',
    label: 'Sonia · British Editorial (UK Female)',
    group: 'Editorial & FinTech',
    gender: 'female',
    accent: 'UK',
    locale: 'en-GB',
    tagline: 'Refined London editorial, luxury & cultural voice',
    edgeVoice: 'en-GB-SoniaNeural',
    openAiVoice: 'shimmer',
    weilnetVoice: 'en_au_001',
    browserVoiceHints: ['sonia', 'serena', 'kate', 'martha', 'libby', 'google uk english female', 'en-gb'],
    recommendedMoods: ['crimsonNoir', 'editorialIvory', 'emeraldNocturne'],
    domainKeywords: /\b(luxury|fashion|editorial|magazine|culture|art|london|architecture|atelier|curated)\b/i,
  },
  {
    id: 'shimmer',
    name: 'Shimmer',
    label: 'Shimmer · Velvet Atelier (US Female)',
    group: 'Editorial & FinTech',
    gender: 'female',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Silky, poised beauty, skincare & luxury brand voice',
    edgeVoice: 'en-US-MichelleNeural',
    openAiVoice: 'shimmer',
    weilnetVoice: 'en_female_emotional',
    browserVoiceHints: ['michelle', 'monica', 'allison', 'tessa', 'female'],
    recommendedMoods: ['crimsonNoir', 'studioCyclorama'],
    domainKeywords: /\b(beauty|skin|glow|cosmetic|perfume|velvet|silk|serum|jewelry|glamour|wellness)\b/i,
  },

  // --- Group 4: Global & Creator ---
  {
    id: 'coral',
    name: 'Coral',
    label: 'Coral · Energetic Creator (US Female)',
    group: 'Global & Creator',
    gender: 'female',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Upbeat, high-retention Reels, TikTok & social hook voice',
    edgeVoice: 'en-US-AriaNeural',
    openAiVoice: 'coral',
    weilnetVoice: 'en_us_001',
    naturalPitchHzOffset: 2,
    browserVoiceHints: ['aria', 'samantha', 'nicky', 'shelley', 'female'],
    recommendedMoods: ['brandWash', 'cyberViolet'],
    domainKeywords: /\b(reel|tiktok|creator|social|viral|hook|fast|energy|community|fitness|consumer)\b/i,
  },
  {
    id: 'aria',
    name: 'Aria',
    label: 'Aria · Expressive Keynote (US Female)',
    group: 'Global & Creator',
    gender: 'female',
    accent: 'US',
    locale: 'en-US',
    tagline: 'Dynamic, conversational storytelling & education voice',
    edgeVoice: 'en-US-AnaNeural',
    openAiVoice: 'nova',
    weilnetVoice: 'en_us_002',
    browserVoiceHints: ['ana', 'aria', 'samantha', 'kathy', 'female'],
    recommendedMoods: ['warmPaper', 'brandWash'],
    domainKeywords: /\b(learn|course|explain|story|human|education|friendly|onboarding)\b/i,
  },
  {
    id: 'william',
    name: 'William',
    label: 'William · Coastal Studio (AU Male)',
    group: 'Global & Creator',
    gender: 'male',
    accent: 'AU',
    locale: 'en-AU',
    tagline: 'Relaxed, confident Australian creative director voice',
    edgeVoice: 'en-AU-WilliamMultilingualNeural',
    openAiVoice: 'echo',
    weilnetVoice: 'en_au_002',
    browserVoiceHints: ['william', 'gordon', 'lee', 'james', 'en-au'],
    recommendedMoods: ['studioCyclorama', 'warmPaper'],
    domainKeywords: /\b(travel|outdoor|lifestyle|creative|studio|coast|climate|nature|brand)\b/i,
  },
  {
    id: 'ezinne',
    name: 'Ezinne',
    label: 'Ezinne · Warm Global Studio (NG Female)',
    group: 'Global & Creator',
    gender: 'female',
    accent: 'NG',
    locale: 'en-NG',
    tagline: 'Rich, articulate West African international broadcast voice',
    edgeVoice: 'en-NG-EzinneNeural',
    openAiVoice: 'nova',
    weilnetVoice: 'en_female_samc',
    browserVoiceHints: ['ezinne', 'abeo', 'asilia', 'tessa', 'en-ng', 'en-za', 'en-gb'],
    recommendedMoods: ['emeraldNocturne', 'brandWash', 'warmPaper'],
    domainKeywords: /\b(africa|global|lagos|nigeria|fintech|payment|international|commerce|community)\b/i,
  },
] as const;

export const STUDIO_VOICE_GROUPS = [
  'Cinema & Documentary',
  'Founder & Tech',
  'Editorial & FinTech',
  'Global & Creator',
] as const;

export function isStudioVoiceId(val: unknown): val is StudioVoiceId {
  return typeof val === 'string' && (STUDIO_VOICE_IDS as readonly string[]).includes(val);
}

export function resolveStudioVoiceProfile(voiceId?: string | null): StudioVoiceProfile {
  const normalized = String(voiceId || 'onyx').trim().toLowerCase();
  const exact = STUDIO_VOICE_CATALOG.find((v) => v.id === normalized);
  if (exact) return exact;

  // Fuzzy alias matching for natural AI Co-Director / user names ("british male" -> ryan, "australian" -> william, etc.)
  if (normalized.includes('nigeria') || normalized.includes('ezinne') || normalized.includes('lagos')) {
    return STUDIO_VOICE_CATALOG.find((v) => v.id === 'ezinne')!;
  }
  if (normalized.includes('australia') || normalized.includes('william')) {
    return STUDIO_VOICE_CATALOG.find((v) => v.id === 'william')!;
  }
  if (normalized.includes('sonia') || (normalized.includes('british') && normalized.includes('female'))) {
    return STUDIO_VOICE_CATALOG.find((v) => v.id === 'sonia')!;
  }
  if (normalized.includes('ryan') || normalized.includes('uk') || normalized.includes('british')) {
    return STUDIO_VOICE_CATALOG.find((v) => v.id === 'ryan')!;
  }
  if (normalized.includes('brian') || normalized.includes('andrew') || normalized.includes('founder')) {
    return STUDIO_VOICE_CATALOG.find((v) => v.id === 'brian')!;
  }
  if (normalized.includes('emma')) {
    return STUDIO_VOICE_CATALOG.find((v) => v.id === 'emma')!;
  }
  if (normalized.includes('aria')) {
    return STUDIO_VOICE_CATALOG.find((v) => v.id === 'aria')!;
  }
  return STUDIO_VOICE_CATALOG[0];
}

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

/**
 * Deterministic hash/signature of `(voice, rate, pitch, style, script)` so Studio & Export
 * automatically detect when a beat's cached `voiceoverAudioDataUrl` is stale (e.g. after the user
 * switches voice, changes speed/pitch/style, or edits the beat's script).
 */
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
    baseBreathAfter = 2.15 + unitJitter * 0.2;
  } else if (isFinalBeat) {
    baseBreathAfter = 1.85 + unitJitter * 0.2;
  } else {
    // Story beats: 0.62s .. 0.96s natural pause so sentences never collide back-to-back!
    baseBreathAfter = 0.62 + unitJitter * 0.26;
    if (endsWithQuestion) baseBreathAfter += 0.18; // let a question hang in the air
    else if (endsWithSuspension) baseBreathAfter += 0.16;
    if (beat.role === 'consequence') baseBreathAfter += 0.12;
  }

  const leadInSec = Number((baseLeadIn * (0.65 + 0.35 * scale)).toFixed(3));
  const breathAfterSec = Number(
    (isFinalBeat ? Math.max(1.65, baseBreathAfter * (0.75 + 0.25 * scale)) : baseBreathAfter * scale).toFixed(3)
  );

  return {
    leadInSec,
    breathAfterSec,
  };
}

