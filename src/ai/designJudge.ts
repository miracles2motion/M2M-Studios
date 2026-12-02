import type { CreativeBrief } from '../types/motionDoc';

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
  'Anchor: award 8+ only when every beat shows grouped illustration, clear type hierarchy and a coherent palette.',
  'Reply with strict JSON: {"score": number, "subjectGuess": string, "issues": string[] (max 4, concrete)}.',
].join('\n');

export function buildBlindJudgeRequest(frameDescriptions: string[], brief?: CreativeBrief): { system: string; user: string } {
  return {
    system: BLIND_JUDGE_RUBRIC,
    user: [
      brief ? `Intended subject kind (do not assume the frames achieve it): ${brief.subjectKind}. Illustration style: ${brief.illustrationStyle}.` : '',
      'Frames:',
      ...frameDescriptions.slice(0, 8).map((frame, i) => `Frame ${i + 1}: ${frame.slice(0, 600)}`),
      'Judge only what the frames show.',
    ].filter(Boolean).join('\n'),
  };
}

export interface JudgeVerdict { score: number; subjectGuess: string; issues: string[] }

export function parseJudgeVerdict(raw: string): JudgeVerdict | null {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as { score?: unknown; subjectGuess?: unknown; issues?: unknown };
    if (typeof parsed.score !== 'number') return null;
    return {
      score: Math.max(0, Math.min(10, parsed.score)),
      subjectGuess: typeof parsed.subjectGuess === 'string' ? parsed.subjectGuess : '',
      issues: Array.isArray(parsed.issues) ? parsed.issues.filter((i): i is string => typeof i === 'string').slice(0, 4) : [],
    };
  } catch { return null; }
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
};

export function judgePasses(verdict: JudgeVerdict, intendedKind: string, threshold = 8): boolean {
  if (verdict.score < threshold) return false;
  if (!intendedKind || intendedKind === 'general') return true;
  const guess = verdict.subjectGuess.toLowerCase();
  const aliases = KIND_ALIASES[intendedKind] ?? [intendedKind];
  return aliases.some((alias) => guess.includes(alias)) || intendedKind.split(/[- ]/).some((word) => word.length > 3 && guess.includes(word));
}

export type JudgeTransport = (system: string, user: string) => Promise<string>;

export async function runBlindJudge(transport: JudgeTransport, frameDescriptions: string[], brief?: CreativeBrief): Promise<JudgeVerdict | null> {
  const request = buildBlindJudgeRequest(frameDescriptions, brief);
  const raw = await transport(request.system, request.user);
  return parseJudgeVerdict(raw);
}

/** Bounded fix rounds: at most 2 revisions, then ask the owner — never loop forever. */
export function judgeFixPolicy(round: number, verdict: JudgeVerdict | null, intendedKind: string): 'accept' | 'revise' | 'ask-owner' {
  if (verdict && judgePasses(verdict, intendedKind)) return 'accept';
  return round >= 2 ? 'ask-owner' : 'revise';
}
