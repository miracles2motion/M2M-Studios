import { describe, expect, it } from 'vitest';
import { parseJudgeVerdict } from '../ai/designJudge';
import { isConversationOnlyPrompt } from '../ai/coDirectorBrain';

describe('H6 tolerant judge parse ladder', () => {
  it('parses strict JSON', () => { expect(parseJudgeVerdict('{"score":8,"subjectGuess":"craft","issues":[]}'))!.toMatchObject({ score: 8 }); });
  it('parses fenced + prose-wrapped JSON', () => {
    expect(parseJudgeVerdict('Here is my verdict:\n```json\n{"score":7,"subjectGuess":"x","issues":["a"]}\n```\nDone.'))!.toMatchObject({ score: 7 });
    expect(parseJudgeVerdict('Verdict: {"score":6} overall okay'))!.toMatchObject({ score: 6 });
  });
  it('coerces string scores', () => { expect(parseJudgeVerdict('{"score":"9"}'))!.toMatchObject({ score: 9 }); });
  it('loose extraction fallback', () => { expect(parseJudgeVerdict('Score: 5/10, generic'))!.toMatchObject({ score: 5 }); });
  it('returns null on garbage (never throws)', () => { expect(parseJudgeVerdict('nope')).toBeNull(); expect(parseJudgeVerdict('')).toBeNull(); });
});

describe('H11 conversation gate', () => {
  it.each(['hey ember', 'hmm lets talk', "let's talk", 'hi there bot'])('conversation: %s', (p) => {
    expect(isConversationOnlyPrompt(p)).toBe(true);
  });
  it.each(['fix beat 2', 'delete beat 2', 'add a title layer', 'make a 9 second film about tea'])('build intent wins: %s', (p) => {
    expect(isConversationOnlyPrompt(p)).toBe(false);
  });
});
