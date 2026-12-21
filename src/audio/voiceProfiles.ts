import type { StageMood } from '../types/motionDoc';

/**
 * v0.14.0 (G1): the studio voice catalog (ids, profiles, groups, resolver)
 * splits out so voiceoverState (entry graph) can reach voice timing/signature
 * math without shipping the whole voice catalog + recommendation engine.
 * voiceCatalog re-exports every name for existing importers.
 */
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
