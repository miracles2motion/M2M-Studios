import { creativeBriefSchema, type CreativeBrief, type MotionDoc } from '../types/motionDoc';
import { hashSeed, skillForKind } from './designDealers';
import { lintCopy } from './copyLint';

/**
 * Phase 6 — Creative Brief artifact: subject classification, locked tokens
 * honoring brand origin, ban list + positive rules. The agent spends tokens;
 * the executor maps or rejects off-brief values with a readable reason.
 */

const KIND_KEYWORDS: [string, string[]][] = [
  ['explainer', ['api', 'app ', 'software', 'code', 'coding', 'data', 'server', 'database', 'explain', 'what is', 'how does', 'newbie', 'beginner', 'guide', 'tutorial', 'intro to']],
  ['healthcare', ['clinic', 'health', 'doctor', 'patient', 'dental', 'therapy', 'hospital', 'care home']],
  ['craft', ['ceramic', 'pottery', 'handmade', 'hand-built', 'artisan', 'kiln', 'glaze', 'weaver', 'woodwork']],
  ['agriculture', ['farm', 'agricultur', 'crop', 'soil', 'harvest', 'livestock', 'seed']],
  ['memorial', ['memorial', 'remembrance', 'in memory', 'funeral', 'cemetery', 'tribute', 'war dead']],
  ['finance', ['financ', 'bank', 'invest', 'budget', 'savings', 'loan', 'pension', 'money']],
  ['music', ['music', 'concert', 'album', 'band', 'festival', 'song', 'choir', 'orchestra']],
  ['education', ['school', 'learn', 'course', 'lesson', 'student', 'teach', 'tutorial']],
];

export function classifySubjectKind(text: string): string {
  const haystack = text.toLowerCase();
  let best = 'general'; let bestHits = 0;
  for (const [kind, words] of KIND_KEYWORDS) {
    const hits = words.filter((word) => haystack.includes(word)).length;
    if (hits > bestHits) { bestHits = hits; best = kind; }
  }
  return best;
}

const DEFAULT_BAN_LIST = ['buckle up', "let's dive in", 'game-changer', "in today's fast-paced world", 'unlock the power', 'revolutionize', 'stay tuned', 'amazing new features'];

/**
 * Draft a brief from project facts. Authored brand (user/template/imported)
 * is preserved exactly; only applicationDefault brands take the dealt palette.
 */
/** Dominant paints of an already-built doc (backdrops excluded) so a late-drafted brief never recolors existing work. */
export function deriveDocPalette(doc: MotionDoc): { accent: string; secondary: string } | null {
  const counts = new Map<string, number>();
  for (const beat of doc.beats) for (const layer of beat.layers) {
    if (layer.kind === 'text' || (layer.widthPct ?? 0) >= 80) continue;
    const fill = (layer as { vectorFill?: { kind?: string; color?: string } }).vectorFill;
    if (fill?.kind === 'solid' && fill.color && fill.color !== 'none') counts.set(fill.color, (counts.get(fill.color) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([color]) => color);
  return ranked.length ? { accent: ranked[0], secondary: ranked[1] ?? ranked[0] } : null;
}

export function draftCreativeBrief(doc: MotionDoc, ownerText = '', entropy = ''): CreativeBrief {
  const subjectText = `${doc.title} ${ownerText} ${doc.beats.map((beat) => beat.headline ?? '').join(' ')}`;
  const kind = classifySubjectKind(subjectText);
  const pack = skillForKind(kind);
  const authored = doc.brandKit.origin === 'user' || doc.brandKit.origin === 'template' || doc.brandKit.origin === 'imported';
  const docPalette = !authored && doc.beats.some((beat) => beat.layers.length) ? deriveDocPalette(doc) : null;
  // Foundation audit §5: the seed used to be hash(title + kind) only, so every
  // user asking the same question on an untitled canvas received the identical
  // deal — same palette, shells, backgrounds, moments. Callers pass per-project
  // entropy (the project ID) so identical prompts deal differently across
  // projects while staying fully deterministic inside one project.
  const seed = hashSeed(`${doc.title}:${kind}:${entropy}`) % 100000;
  const variants = pack.paletteVariants?.length ? pack.paletteVariants : [pack.palette];
  const palette = authored
    ? { accent: doc.brandKit.accent, secondary: doc.brandKit.secondary, ink: doc.brandKit.inkDark, paper: doc.brandKit.paperWarm, stage: doc.brandKit.stageDark }
    : docPalette
      ? { ...pack.palette, accent: docPalette.accent, secondary: docPalette.secondary, ink: doc.brandKit.inkDark, paper: doc.brandKit.paperWarm, stage: doc.brandKit.stageDark }
      : variants[seed % variants.length];
  return creativeBriefSchema.parse({
    subjectKind: kind,
    audience: '',
    visualThesis: `${pack.id} treatment for ${kind}: ${pack.positiveRules[0] ?? 'One idea per beat.'}`,
    skillPackId: pack.id,
    palette,
    backgroundFamily: pack.backgroundFamilies[0],
    typePairing: pack.typePairing,
    illustrationStyle: pack.illustrationStyle,
    seed,
    mascot: dealBriefMascot(subjectText, palette, doc.title),
    banList: DEFAULT_BAN_LIST,
    positiveRules: pack.positiveRules,
    updatedAt: Date.now(),
  });
}

/**
 * Deal a mascot identity ONLY when the owner explicitly asks for a mascot /
 * named character, or the subject is unmistakably character-led (Phase 8 owner
 * rule: mascots are cast deliberately, never dealt as garnish). A product
 * being an "AI assistant/agent" is NOT by itself a character request.
 */
export function dealBriefMascot(subjectText: string, palette: CreativeBrief['palette'], docTitle = ''): CreativeBrief['mascot'] {
  const explicit = /\bmascot\b|\bcharacter\b|\bnamed character\b|\bmeet\s+[A-Z][a-z]+\b|\bour (?:hero|guide|host)\s+(?:is|called)\b/i.test(subjectText);
  const characterLed = /\b(?:companion|sidekick|buddy|pocket pal|mascot-led|character-led|starring|protagonist)\b/i.test(subjectText);
  if (!explicit && !characterLed) return undefined;
  // Never name the mascot after a placeholder document title ("Untitled…",
  // export 9): an untitled project deals the neutral fallback instead.
  const nameMatch = /untitled/i.test(docTitle) ? null : docTitle.match(/[A-Z][a-zA-Z]{2,}/);
  return { name: nameMatch?.[0] ?? 'Buddy', body: palette.accent, belly: palette.paper, accent: palette.secondary, style: 'soft-blob' };
}

export function formatCreativeBrief(brief: CreativeBrief): string {
  return [
    `CREATIVE BRIEF (locked design system — spend these tokens, do not invent new ones): subject=${brief.subjectKind}, skill pack=${brief.skillPackId || 'general'}, illustration style=${brief.illustrationStyle}, background family=${brief.backgroundFamily}.`,
    `Palette tokens: accent ${brief.palette.accent}, secondary ${brief.palette.secondary}, ink ${brief.palette.ink}, paper ${brief.palette.paper}, stage ${brief.palette.stage}. Type: display — ${brief.typePairing.display}; body — ${brief.typePairing.body}.`,
    `Visual thesis: ${brief.visualThesis}`,
    `Positive rules: ${brief.positiveRules.join(' ')}`,
    `Copy ban list (never use): ${brief.banList.join('; ')}. One concrete idea per beat; name real actions, objects and numbers.`,
    ...(brief.mascot ? [`Mascot (cast by owner request): ${brief.mascot.name} (body ${brief.mascot.body}, belly ${brief.mascot.belly}, accent ${brief.mascot.accent}). Prefer a rig: StudioEdit setRig with rigId soft-character (dimension 2d or 3d) and VARY pose/clip per beat (poses idle|wave|celebrate|point|hold|lookUp; clips sway|wave-loop|nod); setRigPose re-poses in place. Legacy setMascot (2D blob compound) remains available. Never introduce a mascot the owner did not ask for.`] : []),
  ].join('\n');
}

function rgb(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function nearestTokenColor(color: string, brief: CreativeBrief): string {
  const target = rgb(color);
  const tokens = [brief.palette.accent, brief.palette.secondary, brief.palette.ink, brief.palette.paper, brief.palette.stage];
  if (!target) return tokens[0];
  let best = tokens[0]; let bestDist = Infinity;
  for (const token of tokens) {
    const value = rgb(token);
    if (!value) continue;
    const dist = (value[0] - target[0]) ** 2 + (value[1] - target[1]) ** 2 + (value[2] - target[2]) ** 2;
    if (dist < bestDist) { bestDist = dist; best = token; }
  }
  return best;
}

export interface TokenEnforcement { doc: MotionDoc; mappings: string[] }

/**
 * Executor-boundary token enforcement: off-brief solid paints are mapped to
 * the nearest brief token (deterministic) and every mapping is disclosed.
 * Neutrals ('none', gradients, images) are untouched.
 */
export function enforceBriefTokens(doc: MotionDoc, brief: CreativeBrief | undefined): TokenEnforcement {
  if (!brief) return { doc, mappings: [] };
  const tokens = new Set([brief.palette.accent, brief.palette.secondary, brief.palette.ink, brief.palette.paper, brief.palette.stage].map((c) => c.toLowerCase()));
  const mappings: string[] = [];
  const next = structuredClone(doc);
  for (const beat of next.beats) for (const layer of beat.layers) {
    if (layer.kind === 'text') continue; // text spends colorTone roles, not paint tokens
    const paint = layer as { vectorFill?: { kind?: string; color?: string }; vectorStroke?: { kind?: string; color?: string } };
    for (const key of ['vectorFill', 'vectorStroke'] as const) {
      const p = paint[key];
      if (p?.kind === 'solid' && p.color && p.color !== 'none' && rgb(p.color) && !tokens.has(p.color.toLowerCase())) {
        const mapped = nearestTokenColor(p.color, brief);
        mappings.push(`${layer.id} ${key} ${p.color} → ${mapped}`);
        p.color = mapped;
      }
    }
  }
  return { doc: next, mappings: mappings.slice(0, 12) };
}

export function briefCopyIssues(doc: MotionDoc): string[] {
  return lintCopy(doc.beats.flatMap((beat) => [beat.headline ?? '', beat.voiceoverLine ?? '', ...beat.layers.filter((l) => l.kind === 'text').map((l) => l.text ?? '')])).map((issue) => `${issue.reason}: "${issue.text}"`);
}
