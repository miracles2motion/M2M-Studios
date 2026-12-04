/**
 * Self-check pass. After a committed build, the rendered beat is shown back to the model once. It judges the
 * still against the owner's own request and either confirms it or returns one revision batch. Nothing here
 * names subjects or styles: the judgement comes from the request and the statement the model made.
 */
export const REVIEW_SYSTEM_PROMPT = [
  'You are reviewing one beat of a motion film that was just built. You see a still render of that beat.',
  'Judge the still against what the owner asked for. Fix only what the request calls for; leave everything else as it is.',
].join(' ');

export function buildReviewInstruction(opts: { request: string; subject: string; visualPlan: string; beatId: string }): string {
  return [
    `Owner request: ${opts.request}`,
    `Film subject: ${opts.subject || 'not stated'}. Visual plan: ${opts.visualPlan || 'not stated'}.`,
    `Beat under review: ${opts.beatId}.`,
    'Reply in one of two ways.',
    '1. The still clearly shows what was asked and looks finished. Reply with the single word OK and no code.',
    `2. Something asked for is missing, unclear or flat. Reply with ONE StudioEdit batch (root = EditBatch([...], 1)) that revises only beat ${opts.beatId}. Keep existing layer IDs. Do not add beats or change other beats.`,
    'Do not restate the request. Keep any explanation to one sentence.',
  ].join('\n');
}

/** A review reply is a revision only when it contains a batch. Anything else confirms the beat. */
export function reviewVerdict(openUiCode: string): 'ok' | 'revise' {
  return /EditBatch\s*\(/.test(openUiCode) ? 'revise' : 'ok';
}
