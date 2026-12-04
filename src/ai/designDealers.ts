import type { CreativeBrief, MotionDoc } from '../types/motionDoc';
import { lintCopy } from './copyLint';
import { healLayout } from './valueAliases';

/**
 * Phase 6 — deterministic design dealers + Creative Skills.
 * Templates look good because they are dealt, not improvised: same seed +
 * brief always deals the same shells, backgrounds, moments and illustration.
 * The model art-directs inside the deal; the engine owns the floor.
 */

export function hashSeed(text: string): number {
  let hash = 2166136261;
  for (const ch of text) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return Math.abs(hash >>> 0);
}

export function seededRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export interface CreativeSkillPack {
  id: string;
  kinds: string[];
  palette: CreativeBrief['palette'];
  /**
   * Foundation audit §5: one fixed palette per pack meant every film on a
   * subject — for every user — wore identical colors. Each pack now carries
   * palette variants inside its own art direction; the brief's per-project
   * seed chooses one. `palette` stays variant 0 for compatibility.
   */
  paletteVariants: CreativeBrief['palette'][];
  backgroundFamilies: string[];
  typePairing: { display: string; body: string };
  illustrationStyle: string;
  moments: string[];
  positiveRules: string[];
}

export const CREATIVE_SKILLS: CreativeSkillPack[] = [
  {
    id: 'explainer-diagram', kinds: ['explainer', 'technology', 'education'],
    palette: { accent: '#0E7C7B', secondary: '#FF6B4A', ink: '#1A2E35', paper: '#FFF8EC', stage: '#12262B' },
    paletteVariants: [
      { accent: '#0E7C7B', secondary: '#FF6B4A', ink: '#1A2E35', paper: '#FFF8EC', stage: '#12262B' },
      { accent: '#3B5BDB', secondary: '#FFB454', ink: '#141C2E', paper: '#F7F3E9', stage: '#10182B' },
      { accent: '#2F7D4F', secondary: '#F2C14E', ink: '#16241A', paper: '#FAF6EA', stage: '#0F1D13' },
    ],
    backgroundFamilies: ['editorialIvory', 'alabasterGrid', 'mineralSlate'],
    typePairing: { display: 'Friendly grotesque, big plain words', body: 'Short sans lines, one idea each' },
    illustrationStyle: 'flat-spot',
    moments: ['pathReveal', 'countSnap', 'pulseRing'],
    positiveRules: ['One concept per beat, shown as a labeled diagram (nodes + arrows + bound labels).', 'Use a real-world analogy object, drawn — not bare circles with text.'],
  },
  {
    id: 'clinic-calm', kinds: ['healthcare', 'clinic', 'care'],
    palette: { accent: '#0E7C86', secondary: '#7FC8BC', ink: '#10222B', paper: '#F4FAF9', stage: '#0C1B21' },
    paletteVariants: [
      { accent: '#0E7C86', secondary: '#7FC8BC', ink: '#10222B', paper: '#F4FAF9', stage: '#0C1B21' },
      { accent: '#2E6E8E', secondary: '#9FD4C5', ink: '#0F2432', paper: '#F2F8F7', stage: '#0B1C26' },
      { accent: '#6C5B9E', secondary: '#B8A9D9', ink: '#1E1A2E', paper: '#F7F4FA', stage: '#171226' },
    ],
    backgroundFamilies: ['alabasterGrid', 'mineralSlate', 'editorialIvory'],
    typePairing: { display: 'Humanist grotesque, sentence case', body: 'Plain-language sans, generous line height' },
    illustrationStyle: 'flat-spot',
    moments: ['pulseRing', 'pathReveal', 'gentleRise'],
    positiveRules: ['Name the care action concretely (book, visit, check).', 'One calm accent per beat; whitespace is a feature.'],
  },
  {
    id: 'ceramics-handmade', kinds: ['craft', 'ceramics', 'artisan'],
    palette: { accent: '#B4552D', secondary: '#D9A05B', ink: '#2B1A12', paper: '#F7EFE6', stage: '#1D130D' },
    paletteVariants: [
      { accent: '#B4552D', secondary: '#D9A05B', ink: '#2B1A12', paper: '#F7EFE6', stage: '#1D130D' },
      { accent: '#7A4E21', secondary: '#D9B380', ink: '#241407', paper: '#F9F1E3', stage: '#170D05' },
      { accent: '#5F7355', secondary: '#C4B393', ink: '#1E241A', paper: '#F6F3E8', stage: '#131810' },
    ],
    backgroundFamilies: ['warmPaper', 'espressoVelvet', 'editorialIvory'],
    typePairing: { display: 'Warm serif with irregular rhythm', body: 'Quiet sans, letterspaced labels' },
    illustrationStyle: 'ink-sketch',
    moments: ['morphClay', 'slowSpin', 'pathReveal'],
    positiveRules: ['Show the hand-made process (wheel, glaze, kiln), not generic pottery clip-art.', 'Earth tones only; no neon.'],
  },
  {
    id: 'agri-field', kinds: ['agriculture', 'farming'],
    palette: { accent: '#3E7C2B', secondary: '#E4C65B', ink: '#1C2A14', paper: '#F8F6EC', stage: '#14210F' },
    paletteVariants: [
      { accent: '#3E7C2B', secondary: '#E4C65B', ink: '#1C2A14', paper: '#F8F6EC', stage: '#14210F' },
      { accent: '#59751F', secondary: '#E0B13C', ink: '#1B2410', paper: '#F8F5E6', stage: '#111A0C' },
      { accent: '#2E6E6A', secondary: '#D9C25A', ink: '#122726', paper: '#F6F7EC', stage: '#0C1D1C' },
    ],
    backgroundFamilies: ['editorialIvory', 'warmPaper', 'emeraldNocturne'],
    typePairing: { display: 'Sturdy slab for headings', body: 'Clear instructional sans' },
    illustrationStyle: 'halftone-line',
    moments: ['growScale', 'pathReveal', 'sunArc'],
    positiveRules: ['Teach one field concept per beat with a labeled diagram.', 'Seasons and growth stages drive the sequence.'],
  },
  {
    id: 'memorial-quiet', kinds: ['memorial', 'remembrance', 'heritage'],
    palette: { accent: '#8A7B52', secondary: '#4C5A6A', ink: '#1A1D24', paper: '#F2EFE9', stage: '#10131A' },
    paletteVariants: [
      { accent: '#8A7B52', secondary: '#4C5A6A', ink: '#1A1D24', paper: '#F2EFE9', stage: '#10131A' },
      { accent: '#6E6250', secondary: '#7A8699', ink: '#191713', paper: '#F1EEE6', stage: '#12100D' },
      { accent: '#7C8DA6', secondary: '#565F52', ink: '#141A22', paper: '#EFF1F4', stage: '#0D1117' },
    ],
    backgroundFamilies: ['midnightNavy', 'mineralSlate', 'obsidianInk'],
    typePairing: { display: 'Classical serif, restrained sizes', body: 'Soft serif body, wide margins' },
    illustrationStyle: 'ink-sketch',
    moments: ['gentleRise', 'candleGlow', 'slowFade'],
    positiveRules: ['Restraint is the design: one motif, generous silence.', 'Names and dates are typography, not decoration.'],
  },
  {
    id: 'finance-clarity', kinds: ['finance', 'fintech', 'banking'],
    palette: { accent: '#2563EB', secondary: '#22C3AA', ink: '#0E1626', paper: '#F5F8FD', stage: '#0A1220' },
    paletteVariants: [
      { accent: '#2563EB', secondary: '#22C3AA', ink: '#0E1626', paper: '#F5F8FD', stage: '#0A1220' },
      { accent: '#0E7490', secondary: '#38BDF8', ink: '#0A1E2A', paper: '#F2F9FC', stage: '#071820' },
      { accent: '#6D4BD8', secondary: '#2BC8B0', ink: '#171233', paper: '#F6F3FD', stage: '#100C26' },
    ],
    backgroundFamilies: ['mineralSlate', 'midnightNavy', 'alabasterGrid'],
    typePairing: { display: 'Precise grotesque, tabular numerals', body: 'Neutral sans, short lines' },
    illustrationStyle: 'flat-spot',
    moments: ['barGrow', 'pathReveal', 'countSnap'],
    positiveRules: ['Every number earns its place; label axes and units.', 'No vague wealth promises — show the mechanism.'],
  },
  {
    id: 'music-expressive', kinds: ['music', 'concert', 'announcement'],
    palette: { accent: '#D63DD8', secondary: '#FFB454', ink: '#160A24', paper: '#FBF3FF', stage: '#12071F' },
    paletteVariants: [
      { accent: '#D63DD8', secondary: '#FFB454', ink: '#160A24', paper: '#FBF3FF', stage: '#12071F' },
      { accent: '#E04536', secondary: '#FFD23F', ink: '#220D0A', paper: '#FFF6EC', stage: '#1C0805' },
      { accent: '#2EC4B6', secondary: '#F15BB5', ink: '#0A2027', paper: '#F2FCFA', stage: '#061519' },
    ],
    backgroundFamilies: ['cyberViolet', 'crimsonNoir', 'obsidianInk'],
    typePairing: { display: 'Oversized expressive display type', body: 'Tight grotesque, high contrast' },
    illustrationStyle: 'flat-spot',
    moments: ['pulseRing', 'waveRide', 'springKey'],
    positiveRules: ['Rhythm drives layout: repeat motifs on the beat.', 'Date/venue typography is the hero.'],
  },
];

/**
 * The pack a brief uses. The brief stores the pack the model chose (`skillPackId`);
 * an unknown or empty id falls back to the general pack. No subject keywords are read here.
 */
export function packForBrief(brief: { skillPackId?: string; subjectKind?: string }): CreativeSkillPack {
  return CREATIVE_SKILLS.find((pack) => pack.id === brief.skillPackId) ?? skillForKind(brief.subjectKind ?? 'general');
}

export function skillForKind(kind: string): CreativeSkillPack {
  return CREATIVE_SKILLS.find((pack) => pack.kinds.includes(kind)) ?? {
    id: 'general-craft', kinds: ['general'],
    palette: { accent: '#6A3FD0', secondary: '#2BB8E6', ink: '#0B0D14', paper: '#F6F5F0', stage: '#090B12' },
    paletteVariants: [
      { accent: '#6A3FD0', secondary: '#2BB8E6', ink: '#0B0D14', paper: '#F6F5F0', stage: '#090B12' },
      { accent: '#B34700', secondary: '#E0A100', ink: '#26130A', paper: '#FBF3E4', stage: '#1C0E06' },
      { accent: '#1F6FEB', secondary: '#3FD08C', ink: '#0B1526', paper: '#F2F7FD', stage: '#080F1D' },
    ],
    backgroundFamilies: ['obsidianInk', 'mineralSlate', 'editorialIvory'],
    typePairing: { display: 'Confident grotesque', body: 'Readable sans' },
    illustrationStyle: 'flat-spot',
    moments: ['pathReveal', 'springKey', 'pulseRing'],
    positiveRules: ['One idea per beat, stated concretely.', 'Compound grouped illustration on every beat.'],
  };
}

const SHELLS: Record<string, string[]> = {
  hook: ['title-top/art-center/caption-bottom', 'art-left/title-right', 'oversize-type/art-anchor'],
  premise: ['title-top/art-center/caption-bottom', 'split-duo', 'art-right/text-stack-left'],
  mechanism: ['diagram-center/labels-bound', 'title-top/art-center/caption-bottom', 'three-step-band'],
  rule: ['diagram-center/labels-bound', 'split-duo', 'title-top/art-center/caption-bottom'],
  consequence: ['art-left/title-right', 'title-top/art-center/caption-bottom', 'oversize-type/art-anchor'],
  cta: ['oversize-type/art-anchor', 'title-top/art-center/caption-bottom', 'art-center/cta-band'],
};

export function dealCompositionShell(brief: CreativeBrief, role: string, beatIndex: number): string {
  const rng = seededRng(hashSeed(`${brief.seed}:${brief.subjectKind}:${role}:${beatIndex}`));
  const options = SHELLS[role] ?? SHELLS.premise;
  return options[Math.floor(rng() * options.length)];
}

/** Background dealer: family variation without identity loss (never 3 identical moods in a row). */
export function dealBackground(brief: CreativeBrief, beatIndex: number, previous: string[] = []): string {
  const pack = packForBrief(brief);
  const families = pack.backgroundFamilies.length ? pack.backgroundFamilies : [brief.backgroundFamily];
  const rng = seededRng(hashSeed(`${brief.seed}:bg:${beatIndex}`));
  let pick = families[Math.floor(rng() * families.length)];
  if (previous.length >= 2 && previous[previous.length - 1] === pick && previous[previous.length - 2] === pick) {
    pick = families.find((family) => family !== pick) ?? pick;
  }
  return pick;
}

export interface DealtMoment { kind: string; channel?: string; easing?: string; modifier?: string }

/** Moment dealer: one crafted highlight per beat from the Phase 5 motion vocabulary. */
export function dealMoment(brief: CreativeBrief, role: string, beatIndex: number): DealtMoment {
  const pack = packForBrief(brief);
  const rng = seededRng(hashSeed(`${brief.seed}:moment:${role}:${beatIndex}`));
  const kind = pack.moments[Math.floor(rng() * pack.moments.length)] ?? 'pathReveal';
  switch (kind) {
    case 'pulseRing': return { kind, channel: 'scale', modifier: 'pulse' };
    case 'springKey': return { kind, channel: 'scale', easing: 'springBouncy' };
    case 'pathReveal': return { kind, channel: 'vectorTrimEnd', easing: 'easeInOut' };
    case 'morphClay': case 'morph': return { kind: 'morph', channel: 'morphProgress', easing: 'easeInOut' };
    case 'growScale': case 'barGrow': return { kind, channel: 'scale', easing: 'easeOut' };
    case 'waveRide': return { kind, channel: 'y', modifier: 'oscillate' };
    case 'slowSpin': return { kind, channel: 'rotationDeg', modifier: 'spin' };
    default: return { kind, channel: 'opacity', easing: 'easeOut' };
  }
}

const STYLE_PAINT: Record<string, { fill: 'solid' | 'none'; strokeWidth: number }> = {
  'flat-spot': { fill: 'solid', strokeWidth: 0 },
  'ink-sketch': { fill: 'solid', strokeWidth: 2 },
  'halftone-line': { fill: 'none', strokeWidth: 2 },
  'isometric-mono': { fill: 'solid', strokeWidth: 1 },
};

/**
 * Compound illustration dealer: a grouped, labeled multi-part illustration in
 * the brief's named style using smooth Bezier paths + layered accents — never loose primitive soup.
 */
export function dealIllustration(brief: CreativeBrief, beatId: string, label: string, beatIndex: number): Record<string, unknown>[] {
  const pack = packForBrief(brief);
  const style = STYLE_PAINT[brief.illustrationStyle] ?? STYLE_PAINT['flat-spot'];
  const rng = seededRng(hashSeed(`${brief.seed}:illustration:${beatIndex}`));
  const groupId = `deal-${beatId}`;
  const curveVariants = [
    'M 12 72 C 28 24, 52 24, 88 52 C 70 78, 36 86, 12 72 Z',
    'M 16 64 C 24 20, 68 18, 84 48 C 72 78, 34 82, 16 64 Z',
    'M 18 52 C 30 16, 70 16, 82 52 C 70 86, 30 86, 18 52 Z',
  ];
  const sweepVariants = [
    'M 10 68 Q 48 16 90 36',
    'M 12 40 C 36 14, 64 82, 88 30',
    'M 14 74 Q 52 24 86 58',
  ];
  const organicPath = curveVariants[Math.floor(rng() * curveVariants.length)];
  const sweepPath = sweepVariants[Math.floor(rng() * sweepVariants.length)];
  const base = (
    id: string,
    name: string,
    vectorPrimitive: string,
    x: number,
    y: number,
    widthPct: number,
    color: string,
    z: number,
    stroke = false,
    vectorPathData?: string
  ) => ({
    id, kind: 'vector', name, vectorPrimitive, x, y, z, widthPct, groupId, entrance: 'none',
    ...(vectorPathData ? { vectorPathData } : {}),
    vectorFill: { kind: stroke ? 'none' : style.fill, color: style.fill === 'none' && !stroke ? 'none' : color },
    vectorStroke: { kind: stroke || style.strokeWidth ? 'solid' : 'none', color: brief.palette.ink },
    vectorStrokeWidth: stroke ? 2.4 : style.strokeWidth,
  });
  return [
    base(`${beatId}-art-main`, `${label} organic form`, 'path', 50, 46, 32, brief.palette.accent, 4, false, organicPath),
    base(`${beatId}-art-sweep`, `${label} motion arc`, 'path', 52, 44, 38, brief.palette.secondary, 5, true, sweepPath),
    base(`${beatId}-art-ring`, `${label} orbit ring`, 'ring', 38, 56, 18, brief.palette.secondary, 3, true),
    {
      id: `${beatId}-art-label`, kind: 'text', name: label, text: label.toUpperCase(), x: 50, y: 68, z: 6, widthPct: 40,
      fontSizeMu: 2.2, fontWeight: 600, colorTone: 'secondary', align: 'center', entrance: 'none', groupId,
    },
    ...(pack.id === 'ceramics-handmade' || brief.illustrationStyle === 'halftone-line'
      ? [0, 1, 2].map((i) => base(`${beatId}-art-dot-${i}`, `${label} tone dot`, 'circle', 34 + i * 6, 30 + (i % 2) * 4, 7, brief.palette.accent, 4))
      : []),
  ];
}

/** Dealt per-beat design guidance injected into every build turn (full system by default). */
export function formatDealtGuidance(brief: CreativeBrief, doc: MotionDoc): string {
  const lines = doc.beats.map((beat, index) => {
    const shell = dealCompositionShell(brief, beat.role, index);
    const moment = dealMoment(brief, beat.role, index);
    const momentText = moment.modifier ? `${moment.kind} (modifier ${moment.modifier} on ${moment.channel})` : moment.kind === 'morph' ? 'path morph (morphProgress keys)' : `${moment.kind} (${moment.channel} keys, ${moment.easing})`;
    return `- Beat ${index + 1} (${beat.role}): shell "${shell}" (write layout ${healLayout(shell).value}); illustration: grouped ${brief.illustrationStyle} compound (main motif + accent + bound label, one groupId); moment: ${momentText} via setMotionKeyframes/setMotionModifiers on the main art layer.`;
  });
  return [
    'DEALT DESIGN (engine-dealt from the Creative Brief — use this system by default, not only when asked):',
    ...lines,
    'Build artwork as kind=vector compound illustration with bound labels; bare shape primitives alone read as clip-art. Make an intentional sound plan: for a narrated film write one concrete speakable voiceoverLine per beat; for a music-only or silent film leave every voiceoverLine empty and keep voiceover disabled — never write production notes in a narration field and never leave a narrated film silent by accident.',
  ].join('\n');
}

export interface DesignScore {
  score: number;
  breakdown: Record<string, number>;
  notes: string[];
}

/** Design Verification 2.0 (deterministic layer): creative QA beside the technical lint. */
export function scoreDesign(doc: MotionDoc, brief?: CreativeBrief): DesignScore {
  const notes: string[] = [];
  const beats = doc.beats;
  if (!beats.length) return { score: 0, breakdown: {}, notes: ['No beats to score.'] };

  const shells = new Set<string>(); let illustrated = 0; let grouped = 0; let typeOk = 0; let motionBeats = 0;
  const moods = new Set<string>(); let copyIssues = 0;
  for (const [index, beat] of beats.entries()) {
    const vectors = beat.layers.filter((layer) => layer.kind === 'vector');
    const groups = new Set(beat.layers.map((layer) => layer.groupId).filter(Boolean));
    if (vectors.length >= 2) illustrated++;
    if (vectors.length >= 2 && groups.size >= 1) grouped++;
    const sizes = new Set(beat.layers.filter((layer) => layer.kind === 'text').map((layer) => Math.round((layer.fontSizeMu ?? 3) * 2) / 2));
    if (sizes.size >= 2) typeOk++;
    if (brief) shells.add(dealCompositionShell(brief, beat.role, index));
    moods.add(beat.backgroundOverride?.enabled ? `${beat.backgroundOverride.stageMood}:${beat.backgroundOverride.preset}` : `${doc.background.stageMood}:${doc.background.preset}`);
    if (beat.layers.some((layer) => layer.motionKeyframes?.length || layer.motionModifiers?.length || layer.pathMotion || layer.pathMorph)) motionBeats++;
    copyIssues += lintCopy([beat.headline ?? '', ...(beat.layers.filter((l) => l.kind === 'text').map((l) => l.text ?? ''))]).length;
  }
  const compositionVariety = beats.length > 1 ? Math.min(1, shells.size / Math.min(3, beats.length)) : 1;
  const illustration = illustrated / beats.length;
  const grouping = beats.length ? grouped / beats.length : 0;
  const typeHierarchy = typeOk / beats.length;
  const palette = brief ? tokenConformance(doc, brief) : 1;
  const copy = Math.max(0, 1 - copyIssues / (beats.length * 2));
  const backgroundRichness = beats.length > 2 ? Math.min(1, 0.55 + moods.size * 0.15) : 0.8;
  const motion = motionBeats / beats.length;
  const breakdown = {
    compositionVariety: Math.round(compositionVariety * 100),
    tokenConformance: Math.round(palette * 100),
    illustration: Math.round(illustration * 100),
    grouping: Math.round(grouping * 100),
    typeHierarchy: Math.round(typeHierarchy * 100),
    backgroundRichness: Math.round(backgroundRichness * 100),
    copy: Math.round(copy * 100),
    motion: Math.round(motion * 100),
  };
  const score = Math.round((compositionVariety * 0.13 + palette * 0.17 + illustration * 0.18 + grouping * 0.08 + typeHierarchy * 0.08 + backgroundRichness * 0.08 + copy * 0.13 + motion * 0.15) * 100);
  if (motion < 1) notes.push(`${beats.length - motionBeats} beat(s) have no motion moment (keyframes/modifiers/path).`);
  if (illustration < 1) notes.push(`${beats.length - illustrated} beat(s) lack compound illustration.`);
  if (palette < 0.85) notes.push('Palette drifts from the Creative Brief tokens.');
  if (copyIssues) notes.push(`${copyIssues} copy-lint issue(s).`);
  return { score, breakdown, notes };
}

/** Fraction of solid vector paints that spend brief palette tokens (or neutrals). */
export function tokenConformance(doc: MotionDoc, brief: CreativeBrief): number {
  const tokens = new Set([brief.palette.accent, brief.palette.secondary, brief.palette.ink, brief.palette.paper, brief.palette.stage].map((c) => c.toLowerCase()));
  let total = 0; let onToken = 0;
  for (const beat of doc.beats) for (const layer of beat.layers) {
    if (layer.kind === 'text') continue;
    const fill = (layer as { vectorFill?: { kind?: string; color?: string } }).vectorFill;
    if (fill?.kind === 'solid' && fill.color && fill.color !== 'none') {
      total++;
      if (tokens.has(fill.color.toLowerCase())) onToken++;
    }
  }
  return total ? onToken / total : 1;
}

const MOOD_GROUNDS: Record<string, [string, string]> = {
  warmPaper: ['materialStock', 'warmPaperClassic'],
  alabasterGrid: ['grid', 'swissHairlineGrid'],
  editorialIvory: ['grid', 'dotMatrixMargin'],
  mineralSlate: ['grid', 'crosshairLedger'],
  midnightNavy: ['shader', 'volumetricGodRays'],
  obsidianInk: ['shader', 'lineEngraving'],
  emeraldNocturne: ['shader', 'auroraCurtains'],
  espressoVelvet: ['materialStock', 'wovenBookcloth'],
  studioCyclorama: ['grid', 'concentricArcs'],
  brandWash: ['shader', 'silkFolds'],
  cyberViolet: ['shader', 'auroraCurtains'],
  crimsonNoir: ['shader', 'halftoneScreen'],
};

export interface BackgroundFloorResult { doc: MotionDoc; dealt: string | null }

/**
 * Background floor for fresh builds: if the draft kept the blank-canvas
 * background, deal the brief's world (mood + curated ground) instead.
 * Existing films and deliberate choices are never overridden.
 */
export function applyBackgroundFloor(candidate: MotionDoc, base: MotionDoc, brief: CreativeBrief | undefined): BackgroundFloorResult {
  if (!brief) return { doc: candidate, dealt: null };
  if (!base.beats.every((beat) => !beat.layers.length)) return { doc: candidate, dealt: null };
  if (candidate.background.stageMood !== base.background.stageMood || candidate.background.preset !== base.background.preset) return { doc: candidate, dealt: null };
  const pack = packForBrief(brief);
  const families = pack.backgroundFamilies.length ? pack.backgroundFamilies : [brief.backgroundFamily];
  let mood = dealBackground(brief, 0);
  if (mood === candidate.background.stageMood && families.length > 1) mood = families.find((family) => family !== mood) ?? mood;
  const [family, preset] = MOOD_GROUNDS[mood] ?? ['grid', 'dotMatrixMargin'];
  const doc = { ...candidate, background: { ...candidate.background, stageMood: mood as MotionDoc['background']['stageMood'], family: family as MotionDoc['background']['family'], preset: preset as MotionDoc['background']['preset'] } };
  return { doc, dealt: `${mood}/${preset}` };
}
