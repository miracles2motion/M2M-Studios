import { creativeBriefSchema, type CreativeBrief, type MotionDoc } from '../types/motionDoc';
import { CREATIVE_SKILLS, hashSeed, packForBrief, skillForKind, type CreativeSkillPack } from './designDealers';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { lintCopy } from './copyLint';

/**
 * Creative brief artifact: palette, type, style, ban list and positive rules for one film.
 *
 * Nothing here reads the owner's words to choose a style. A new brief starts on the general
 * pack. The model then states its own subject, skill pack and visual plan with a `setBrief`
 * statement, which `applyModelBrief` applies (see modelBrief.ts). Authored brand kits are kept.
 */

function skillIllustration(skill: TasteSkillSpec): string {
  return skill.dimensionProfile === '2d+3d' ? skill.id.includes('monograph') ? 'hybrid-2d-3d-monograph' : 'hybrid-2d-3d' : skill.dimensionProfile === '3d' ? '3d-procedural' : '2d-editorial';
}

const DEFAULT_BAN_LIST = ['buckle up', "let's dive in", 'game-changer', "in today's fast-paced world", 'unlock the power', 'revolutionize', 'stay tuned', 'amazing new features'];

export interface ModelBriefStatement { subject?: string; skillPack?: string; visualPlan?: string }

function briefIsAuthored(doc: MotionDoc): boolean {
  return doc.brandKit.origin === 'user' || doc.brandKit.origin === 'template' || doc.brandKit.origin === 'imported';
}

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

/** Palette for a pack. An authored brand kit wins, then an existing film's dominant paints, then a seeded variant. */
export function dealPalette(doc: MotionDoc, pack: CreativeSkillPack, seed: number): CreativeBrief['palette'] {
  if (briefIsAuthored(doc)) {
    return { accent: doc.brandKit.accent, secondary: doc.brandKit.secondary, ink: doc.brandKit.inkDark, paper: doc.brandKit.paperWarm, stage: doc.brandKit.stageDark };
  }
  const docPalette = doc.beats.some((beat) => beat.layers.length) ? deriveDocPalette(doc) : null;
  if (docPalette) return { ...pack.palette, accent: docPalette.accent, secondary: docPalette.secondary, ink: doc.brandKit.inkDark, paper: doc.brandKit.paperWarm, stage: doc.brandKit.stageDark };
  const variants = pack.paletteVariants?.length ? pack.paletteVariants : [pack.palette];
  return { ...variants[seed % variants.length] };
}

function buildBrief(doc: MotionDoc, pack: CreativeSkillPack, seed: number, stated: { subject: string; visualThesis: string }, subjectText: string): CreativeBrief {
  const palette = dealPalette(doc, pack, seed);
  return creativeBriefSchema.parse({
    subjectKind: pack.kinds[0] ?? 'general',
    subject: stated.subject,
    audience: '',
    visualThesis: stated.visualThesis,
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

/** A new brief on the general pack. The subject and visual plan stay empty until the model states them. */
export function draftCreativeBrief(doc: MotionDoc, ownerText = '', entropy = ''): CreativeBrief {
  const subjectText = `${doc.title} ${ownerText} ${doc.beats.map((beat) => beat.headline ?? '').join(' ')}`;
  // H5: the chosen taste skill seeds the brief — its pack (matched deterministically)
  // and a visual-thesis seed from its tagline — instead of always starting on general-craft.
  const tasteSkill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
  let pack = skillForKind('general');
  let thesisSeed = '';
  if (tasteSkill) {
    const byId = CREATIVE_SKILLS.find((p) => p.id === tasteSkill.id);
    if (byId) pack = byId;
    else {
      const hay = `${tasteSkill.id} ${tasteSkill.name} ${(tasteSkill.keywords ?? []).join(' ')}`.toLowerCase();
      const scored = CREATIVE_SKILLS.map((p) => ({ p, score: p.kinds.filter((k) => hay.includes(k)).length + (hay.includes(p.id.split('-')[0]) ? 1 : 0) }))
        .sort((a, b) => b.score - a.score);
      if (scored[0] && scored[0].score > 0) pack = scored[0].p;
    }
    thesisSeed = tasteSkill.visualThesis ?? (tasteSkill.tagline ? `Skill direction (${tasteSkill.name}): ${tasteSkill.tagline}` : '');
  }
  const seed = hashSeed(`${doc.title}:${pack.id}:${entropy}`) % 100000;
  const base = buildBrief(doc, pack, seed, { subject: '', visualThesis: thesisSeed }, subjectText);
  return tasteSkill ? { ...base, skillPackId: tasteSkill.id.slice(0, 60), typePairing: { display: tasteSkill.fontPairing.display, body: tasteSkill.fontPairing.body, ...(tasteSkill.fontPairing.mono ? { mono: tasteSkill.fontPairing.mono } : {}) }, illustrationStyle: skillIllustration(tasteSkill) } : base;
}

/**
 * Apply the model's own brief statement. An unknown skill pack is reported and the current style kept,
 * never silently replaced. A new pack re-deals the palette, type, background and rules from that pack.
 */
export function applyModelBrief(brief: CreativeBrief, doc: MotionDoc, statement: ModelBriefStatement, notes: string[]): CreativeBrief {
  const activeSkill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
  let pack = packForBrief(brief);
  let packChanged = false;
  if (statement.skillPack && activeSkill) {
    if (statement.skillPack !== activeSkill.id && statement.skillPack !== brief.skillPackId) notes.push(`Active Taste Skill ${activeSkill.id} remains locked; the requested ${statement.skillPack} was not applied.`);
  } else if (statement.skillPack) {
    const chosen = CREATIVE_SKILLS.find((candidate) => candidate.id === statement.skillPack);
    if (!chosen) notes.push(`Skill pack "${statement.skillPack}" is not one of ${CREATIVE_SKILLS.map((candidate) => candidate.id).join(', ')}. Kept ${brief.skillPackId || 'the general style'}.`);
    else if (chosen.id !== brief.skillPackId) { pack = chosen; packChanged = true; }
  }
  const subject = (statement.subject ?? brief.subject).slice(0, 160);
  const visualThesis = (statement.visualPlan ?? brief.visualThesis).slice(0, 500);
  if (!packChanged) return creativeBriefSchema.parse({ ...brief, ...(activeSkill ? { skillPackId: activeSkill.id.slice(0, 60), illustrationStyle: skillIllustration(activeSkill), typePairing: { display: activeSkill.fontPairing.display, body: activeSkill.fontPairing.body, ...(activeSkill.fontPairing.mono ? { mono: activeSkill.fontPairing.mono } : {}) } } : {}), subject, visualThesis, updatedAt: Date.now() });
  return creativeBriefSchema.parse({
    ...brief,
    subjectKind: pack.kinds[0] ?? brief.subjectKind,
    subject,
    visualThesis,
    skillPackId: pack.id,
    palette: dealPalette(doc, pack, brief.seed),
    backgroundFamily: pack.backgroundFamilies[0] ?? brief.backgroundFamily,
    typePairing: pack.typePairing,
    illustrationStyle: pack.illustrationStyle,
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
    ...(brief.subject
      ? [`Film subject: ${brief.subject}. Visual plan: ${brief.visualThesis}.`]
      : [`Brief first: StudioEdit("setBrief", [], "{\\"subject\\":\\"…\\",\\"visualPlan\\":\\"…\\",\\"skillPack\\":\\"<${CREATIVE_SKILLS.map((pack) => pack.id).join('|')}>\\"}"). Omit skillPack to keep the style.`]),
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
  if (doc.tasteSkillId || doc.brandKit?.origin === 'user' || doc.brandKit?.variableModes) {
    return { doc, mappings: [] };
  }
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
