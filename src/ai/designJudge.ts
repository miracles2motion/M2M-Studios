import type { CreativeBrief, ImplementationPlanBeat, MotionDoc, ThreeDMode } from '../types/motionDoc';
import type { DimensionProfile, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { effectiveDimensionProfile } from './subject3d';
import { foregroundSplitZ, model3dRenderPlane } from '../stage/three/renderPlanes3d';

/**
 * Phase 6 — Design Verification 2.0 blind judging (closes audit F20).
 * The builder never grades itself: a separate judge call sees rendered-frame
 * descriptions WITHOUT the project title or the builder's claims, scores
 * against a rubric with anchor descriptions, and must guess the subject —
 * a high score with a wrong subject guess cannot pass. Transport is injected
 * so the harness is testable with mocked providers.
 */

export const BLIND_JUDGE_RUBRIC = [
  'You are a blind design judge. You did not build this and you are not told its title or intent.',
  'Score the described frames 0-10: 10 = dealt, template-grade composition with a clear subject and confident typography; 8 = strong, minor flaws; 6 = readable but generic; 4 = primitive shapes with weak hierarchy; 2 = confusing or empty.',
  'Anchor: award 8+ only when every beat shows grouped illustration, a deliberate hero specimen, or intentional typography composition, clear type hierarchy and a coherent palette. Judge only requirements relevant to the active Skill and the described beat: intentional stillness and 2D-only work are not defects. Never deduct for missing model3d on a beat whose approved heroMedium is not 3d-*. Never demand both Light and Dark grounds in one frame; polarity is cross-beat. Actively penalize semantically irrelevant 3D ornaments and above2d meshes overlapping readable typography or cards.' ,
  'Reply with strict JSON: {"score": number, "subjectGuess": string, "issues": string[] (max 4, concrete)}.',
].join('\n');

export interface JudgeDimensionContext { dimensionProfile?: DimensionProfile; threeDMode?: ThreeDMode }

export function buildBlindJudgeRequest(frameDescriptions: string[], brief?: CreativeBrief, skill?: TasteSkillSpec, planBeat?: Pick<ImplementationPlanBeat, 'n' | 'heroMedium' | 'colorMode'>, context?: JudgeDimensionContext): { system: string; user: string } {
  const profile = effectiveDimensionProfile({ dimensionProfile: context?.dimensionProfile }, skill);
  const mode = context?.threeDMode ?? 'auto';
  const dimension = profile === '2d' || mode === '2d-only' ? '3D is forbidden for this film: do not penalize the absence of 3D.' : mode === '3d-featured' ? '3D Mode: 3d-featured; prefer subject-matched 3D, never invent props or use irrelevant ornaments.' : profile === '3d' ? '3D profile: expect subject-matched 3D heroes across most beats; never infer a prop from an abstract topic.' : '3D Mode: auto, subject-led. Hybrid 3D is unlocked, never mandatory; pure 2D vectors, typography, 2.5D cards, widgets and metrics are valid (0% 3D).';
  return {
    system: BLIND_JUDGE_RUBRIC,
    user: [
      brief ? `Intended subject kind (do not assume the frames achieve it): ${brief.subjectKind}. Illustration style: ${brief.illustrationStyle}.` : '',
      skill ? `Skill rubric (not the project title): ${skill.visualThesis ?? skill.tagline}. Dimension profile: ${skill.dimensionProfile}. Palette: ${JSON.stringify(skill.palette)}; modes: ${skill.variableModes ? `light=${skill.variableModes.light.surface}, dark=${skill.variableModes.dark.surface}` : 'none'}. Bans: ${skill.antiSlopBans.join('; ')}. ${skill.radiusPx !== undefined ? `Expected radius: ${skill.radiusPx}px.` : ''} ${profile === '2d' ? (skill.dimensionProfile === '2d' ? 'This Skill is 2D: do not penalize the absence of 3D.' : 'This document is 2D: do not penalize the absence of 3D.') : skill.dimensionProfile === '2d+3d' ? 'Subject-led hybrid: 3D is unlocked, never mandatory. Pure 2D vectors, typography, 2.5D cards, widgets and metrics are valid (0% 3D); judge subject fit and coverage across the film rather than on each beat.' : 'Judge 3D subject/material quality.'} ${skill.variableModes ? 'Polarity should be deliberate across the film, not mandatory on every beat.' : 'No polarity requirement.'} Penalize off-skill rendering and sharp corners only when rounded geometry was authored.` : '',
      context || !skill ? dimension : '',
      planBeat ? `Approved plan beat ${planBeat.n}: heroMedium=${planBeat.heroMedium ?? 'unspecified'}; colorMode=${planBeat.colorMode ?? 'unspecified'}. ${planBeat.heroMedium && !planBeat.heroMedium.startsWith('3d-') ? 'Do not deduct for missing model3d on this beat.' : '3D is only relevant when it directly serves the subject.'} ${planBeat.colorMode ? `The approved ground is ${planBeat.colorMode}; do not demand the opposite ground in this same frame.` : ''}` : '',
      'Frames:',
      ...frameDescriptions.slice(0, 8).map((frame, i) => `Frame ${i + 1}: ${frame.slice(0, 600)}`),
      'Judge only what the frames show. A narrated beat needs safe text and space for artwork; never label intentional text-over-card or grouped UI as overlap.',
    ].filter(Boolean).join('\n'),
  };
}

export interface JudgeVerdict { score: number; subjectGuess: string; issues: string[] }

function coerceScore(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const n = Number(v.replace(/[^0-9.]/g, '')); return Number.isFinite(n) && v.trim() !== '' ? n : null; }
  return null;
}

/** Tolerant ladder (H6): strip fences -> balanced {...} -> loose key extraction. Never throws. */
export function parseJudgeVerdict(raw: string): JudgeVerdict | null {
  if (!raw || typeof raw !== 'string') return null;
  const unfenced = raw.replace(/```(?:json)?/gi, '');
  const candidates: string[] = [];
  const greedy = /\{[\s\S]*\}/.exec(unfenced);
  if (greedy) candidates.push(greedy[0]);
  // First balanced object (handles trailing prose with braces better than greedy).
  const start = unfenced.indexOf('{');
  if (start >= 0) {
    let depth = 0; let inStr = false; let esc = false;
    for (let i = start; i < unfenced.length; i++) {
      const c = unfenced[i];
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === '"') inStr = !inStr;
      if (inStr) continue;
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { candidates.push(unfenced.slice(start, i + 1)); break; }
    }
  }
  for (const text of candidates) {
    try {
      const parsed = JSON.parse(text) as { score?: unknown; subjectGuess?: unknown; issues?: unknown };
      const score = coerceScore(parsed.score);
      if (score === null) continue;
      return {
        score: Math.max(0, Math.min(10, score)),
        subjectGuess: typeof parsed.subjectGuess === 'string' ? parsed.subjectGuess : '',
        issues: Array.isArray(parsed.issues) ? parsed.issues.filter((i): i is string => typeof i === 'string').slice(0, 4) : [],
      };
    } catch { /* try next candidate */ }
  }
  // Last resort: loose score extraction ("score: 8", "8/10").
  const loose = /(?:score\D{0,8})(\d+(?:\.\d+)?)|"score"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)|\b(\d+(?:\.\d+)?)\s*\/\s*10\b/i.exec(unfenced);
  if (loose) {
    const n = Number(loose[1] ?? loose[2] ?? loose[3]);
    if (Number.isFinite(n)) return { score: Math.max(0, Math.min(10, n)), subjectGuess: '', issues: [] };
  }
  return null;
}

/** Pass requires BOTH score ≥ threshold AND the judge recognizing the intended subject. */
const KIND_ALIASES: Record<string, string[]> = {
  craft: ['craft', 'ceramic', 'pottery', 'clay', 'handmade', 'artisan'],
  healthcare: ['health', 'clinic', 'care', 'medical', 'doctor'],
  agriculture: ['agri', 'farm', 'crop', 'field'],
  memorial: ['memorial', 'remembrance', 'tribute', 'funeral'],
  finance: ['financ', 'bank', 'money', 'savings', 'invest'],
  music: ['music', 'concert', 'band', 'song', 'festival'],
  education: ['education', 'school', 'learn', 'teach', 'class'],
  explainer: ['explain', 'tutorial', 'guide', 'api', 'software', 'technology'],
  technology: ['tech', 'software', 'api', 'digital', 'computer', 'internet'],
  ceramics: ['ceramic', 'pottery', 'clay', 'handmade', 'artisan'],
  farming: ['farm', 'agri', 'crop', 'field'],
};

export function judgePasses(verdict: JudgeVerdict, intendedKind: string, threshold = 7.5): boolean {
  if (verdict.score < threshold) return false;
  if (!intendedKind || intendedKind === 'general') return true;
  const guess = verdict.subjectGuess.toLowerCase();
  const aliases = KIND_ALIASES[intendedKind] ?? [intendedKind];
  return aliases.some((alias) => guess.includes(alias)) || intendedKind.split(/[- ]/).some((word) => word.length > 3 && guess.includes(word));
}

export type JudgeTransport = (system: string, user: string, imageDataUrl?: string) => Promise<string>;

export async function runBlindJudge(transport: JudgeTransport, frameDescriptions: string[], brief?: CreativeBrief, skill?: TasteSkillSpec, imageDataUrl?: string, planBeat?: Pick<ImplementationPlanBeat, 'n' | 'heroMedium' | 'colorMode'>, context?: JudgeDimensionContext): Promise<JudgeVerdict | null> {
  const request = buildBlindJudgeRequest(frameDescriptions, brief, skill, planBeat, context);
  const raw = await transport(request.system, request.user, imageDataUrl);
  return parseJudgeVerdict(raw);
}

/** Bounded fix rounds: at most 2 revisions, then ask the owner — never loop forever. */
export function judgeFixPolicy(round: number, verdict: JudgeVerdict | null, intendedKind: string): 'accept' | 'revise' | 'ask-owner' {
  if (verdict && judgePasses(verdict, intendedKind)) return 'accept';
  return round >= 2 ? 'ask-owner' : 'revise';
}

/* ==========================================================================
   Auto judge-gate on commit (fix 2)
   ========================================================================== */

export interface JudgeRevisionRequest {
  /** Concrete judge issues + score context, fed back to the builder model. */
  instruction: string;
  subjectGuess: string;
  score: number;
}

/**
 * Describe only the beats that changed (by layer-id overlap) for the blind
 * judge. No project title and no builder claims leak in — same blindness
 * contract as the manual critique, but scoped to what was just committed.
 */
export function describeChangedBeatsForJudge(doc: MotionDoc, changedLayerIds: string[], targetBeatId?: string): string[] {
  const changed = new Set(changedLayerIds);
  return doc.beats
    .flatMap((beat, index) => targetBeatId ? beat.id === targetBeatId ? [{ beat, index }] : [] : beat.layers.some((layer) => changed.has(layer.id)) ? [{ beat, index }] : [])
    .map(({ beat, index: i }) => {
      const mood = beat.backgroundOverride?.enabled ? beat.backgroundOverride.stageMood : doc.background.stageMood;
      const layerDesc = beat.layers
        .slice(0, 12)
        .map((layer) => {
          const geo = `@x${Math.round(layer.x)},y${Math.round(layer.y)} w${Math.round(layer.widthPct)} z${layer.z ?? 0}`;
          const tone = layer.colorTone === 'custom' && layer.customColor ? ` ${layer.customColor}` : layer.colorTone === 'accent' ? ' ACCENT' : '';
          const model = layer.kind === 'model3d' ? ` ${model3dRenderPlane(layer, foregroundSplitZ(doc, beat))} ${layer.assembly3d ?? 'model'} ${layer.primitiveShape ?? ''}` : '';
          return layer.kind === 'text' && layer.text ? `text("${layer.text.slice(0, 48)}" ${geo}${tone})` : `${layer.kind}(${layer.name || layer.id} ${geo}${tone}${model})`;
        })
        .join(', ');
      return `Beat ${i + 1} (${beat.role}, ${beat.durationSec}s, mood: ${mood}): ${layerDesc || 'empty canvas'}`;
    });
}

/** Turn a failing verdict into one concrete revision instruction for the builder. */
export function buildJudgeRevisionInstruction(verdict: JudgeVerdict, beatId: string): JudgeRevisionRequest {
  const issues = verdict.issues.length ? verdict.issues : ['The composition reads as generic — strengthen hierarchy, grouping and subject clarity.'];
  return {
    subjectGuess: verdict.subjectGuess,
    score: verdict.score,
    instruction: [
      `A blind design judge scored the beat you just built ${verdict.score}/10 and guessed the subject was "${verdict.subjectGuess || 'unclear'}".`,
      `Fix these concrete issues on beat ${beatId} only, keeping existing layer IDs:`,
      ...issues.map((issue) => `- ${issue}`),
      'Return only one native JSON beat object for that target (preferred); legacy surgical EditBatch is accepted only for patch-mode fallback. Do not add beats or touch other beats.',
    ].join('\n'),
  };
}
