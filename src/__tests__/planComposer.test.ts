import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  aspectFromOrientationText,
  classifyQueuedMessage,
  greetingForHour,
  greetingText,
  hasConversationEntries,
  isBareCreationIntent,
  isBuildProgressQuestion,
  isBuildStopWord,
  isExplicitPlanIntent,
  isHandoverIntent,
  isInterrogative,
  parseScopedBeat,
  shortModelLabel,
} from '../rail/planComposer';
import { isConversationOnlyPrompt } from '../ai/coDirectorBrain';

/**
 * Phase 2.5 Plan composer + status card + Option D (pure-helper units in the
 * existing style, plus source guards for the rail wiring).
 * Queue CONSUMPTION at beat boundaries is Phase 3 — not asserted here.
 */

describe('Option D classification', () => {
  it('stop-words fire; "don\'t stop" (incl. curly apostrophe) does not', () => {
    for (const t of ['stop', 'Please stop', 'HALT!', 'cancel this', 'abort', 'pause the build']) {
      expect(isBuildStopWord(t), t).toBe(true);
    }
    for (const t of ["don't stop", 'do not stop', 'don’t stop', 'don’t cancel it', 'unstoppable']) {
      expect(isBuildStopWord(t), t).toBe(false);
    }
  });

  it('progress questions are detected', () => {
    for (const t of ['how much left?', 'how long to go', 'what beat are we on', 'which beat is building', 'progress?', 'how far along']) {
      expect(isBuildProgressQuestion(t), t).toBe(true);
    }
    expect(isBuildProgressQuestion('make it red')).toBe(false);
  });

  it('cat4 structural > cat3 beat refs > cat2, with beatN tagging', () => {
    expect(classifyQueuedMessage('change the brand colour', 2)).toEqual({ category: 'cat4', beatN: 2 });
    expect(classifyQueuedMessage('restructure the plan', 2)).toEqual({ category: 'cat4', beatN: 2 });
    expect(classifyQueuedMessage('add a beat about pricing', 2)).toEqual({ category: 'cat4', beatN: 2 });
    expect(classifyQueuedMessage('use a different skill', 2)).toEqual({ category: 'cat4', beatN: 2 });
    expect(classifyQueuedMessage('slow down beat 3', 2)).toEqual({ category: 'cat3', beatN: 3 });
    expect(classifyQueuedMessage('fix this beat', 2)).toEqual({ category: 'cat3', beatN: 2 });
    expect(classifyQueuedMessage('the current beat feels slow', null)).toEqual({ category: 'cat3', beatN: null });
    expect(classifyQueuedMessage('make the logo bigger', 2)).toEqual({ category: 'cat2', beatN: 2 });
    expect(classifyQueuedMessage('make the logo bigger', null)).toEqual({ category: 'cat2', beatN: null });
  });
});

describe('shortModelLabel (composer pill)', () => {
  it('prettifies raw ids with dotted trailing versions', () => {
    expect(shortModelLabel('muse-ember-1.1')).toBe('Muse Ember 1.1');
    expect(shortModelLabel('meta/muse-ember-1.1')).toBe('Muse Ember 1.1');
    expect(shortModelLabel('gpt-5')).toBe('GPT-5');
    expect(shortModelLabel('claude-sonnet-4-5')).toBe('Claude Sonnet 4.5');
  });

  it('prefers a discovered label and strips its trailing (domain)', () => {
    expect(shortModelLabel('meta/muse-ember-1.1', 'Muse Ember 1.1 (api.meta.ai)')).toBe('Muse Ember 1.1');
    expect(shortModelLabel('gpt-5', 'GPT-5 (api.openai.com)')).toBe('GPT-5');
  });

  it('handles unknown custom ids without provider/domain noise', () => {
    expect(shortModelLabel('custom/my-cool_model-2')).toBe('My Cool Model 2');
    expect(shortModelLabel('')).toBe('AI Key');
  });
});

describe('Plan classification: conversation never auto-drafts', () => {
  it('casual questions and greetings are conversation (no draft intent, no brief gate)', () => {
    for (const t of ['so what are we building today?', 'hello', 'hey there', 'what can you do?', 'how does this work?']) {
      expect(isExplicitPlanIntent(t), t).toBe(false);
      expect(isInterrogative(t) || t.length < 12, t).toBeTruthy();
    }
    expect(isConversationOnlyPrompt('hello')).toBe(true);
  });

  it('explicit creation drafts, even as a question', () => {
    expect(isExplicitPlanIntent('Can you make a 30s ad for shoes?')).toBe(true);
    expect(isExplicitPlanIntent('make a launch film for Daily Grind coffee')).toBe(true);
    expect(isExplicitPlanIntent('draft a storyboard for a tea brand')).toBe(true);
    expect(isExplicitPlanIntent('build it')).toBe(false); // handover intent, not a draft
  });
});

describe('handover intent (chat can never build)', () => {
  it('matches short anchored intents only', () => {
    for (const t of ['approve', 'Approve the plan', 'handover', 'hand over', 'build it', 'go ahead', 'start building', 'Build it!']) {
      expect(isHandoverIntent(t), t).toBe(true);
    }
    for (const t of ['approve this but change beat 2 first', 'please build it tomorrow when ready', 'what does handover mean?', '']) {
      expect(isHandoverIntent(t), t).toBe(false);
    }
  });

  it('orientation words map for Plan setup', () => {
    expect(aspectFromOrientationText('make it vertical')).toBe('9:16');
    expect(aspectFromOrientationText('switch to 4:5')).toBe('4:5');
  });
});

describe('greeting visibility', () => {
  it('shows only before any user/agent entry (system seed ignored)', () => {
    expect(hasConversationEntries([])).toBe(false);
    expect(hasConversationEntries([{ role: 'system' }, { role: 'card' }])).toBe(false);
    expect(hasConversationEntries([{ role: 'system' }, { role: 'user' }])).toBe(true);
    expect(hasConversationEntries([{ role: 'agent' }])).toBe(true);
  });

  it('greets with the one static owner-chosen string at any hour', () => {
    expect(greetingText()).toBe("Let's create something");
    expect(greetingForHour(8)).toBe("Let's create something");
    expect(greetingForHour(13)).toBe("Let's create something");
    expect(greetingForHour(21)).toBe("Let's create something");
  });
});

describe('Phase 2.5 — rail source guards', () => {
  const source = () => readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');

  it('status card is absent from the Plan render', () => {
    const src = source();
    expect(src).not.toContain('plan-status-card');
    expect(src).not.toContain('const statusCard = planOnly');
    expect(src).not.toContain('{statusCard && (');
    expect(src).not.toContain('derivePlanStatusCard');
  });

  it('composer dock has the + menu, provider/effort button and honest placeholder', () => {
    const src = source();
    for (const label of ['Clone a video', 'From URL', 'Skills / Taste', 'Upload video/media', 'AI Backdrop', 'Draft implementation plan', 'Write a message…', 'More composer actions']) {
      expect(src, `composer missing '${label}'`).toContain(label);
    }
    expect(src).toContain('shortModelLabel(byok.model, discovered?.label)');
    expect(src).toContain('placeholder="Write a message…"');
    expect(src).not.toContain('Type / for ' + 'skills');
    expect(src).toContain('<button type="submit" className="m2m-btn m2m-composer-send"');
    expect(src).toContain('aria-label="Send direction"');
    expect(src).not.toContain("prompt.trim() !== '' && <button type=\"submit\"");
    expect(src).toContain('reasoningEffort ?? \'medium\'');
    expect(src).toContain('setProviderModalOpen(true)');
    expect(src).toContain('draftPlanFromComposer');
  });

  it('permanent chip row + Manual/Auto toggle are gone; actions live in the + menu', () => {
    const src = source();
    expect(src).not.toContain('m2m-agent-actions');
    expect(src).not.toContain('m2m-agent-modebar');
    expect(src).not.toContain('switchBuildMode');
    expect(src).not.toContain('Critique');
    expect(src).not.toContain('4 Takes');
    expect(src).not.toContain('Verify Sheet');
    expect(src).not.toContain('Style Ideas');
    expect(src).not.toContain('planInputMode');
    expect(src).toContain('Share Context');
    expect(src).toContain('Handover to Build');
  });

  it('clean chat classes: user bubble, assistant plain, system muted; auto-grow cap; microcopy row', () => {
    const src = source();
    expect(src).toContain('m2m-agent-user');
    expect(src).toContain('m2m-agent-plain');
    expect(src).toContain('m2m-agent-system');
    expect(src).toContain('m2m-agent-card');
    expect(src).toContain('Math.min(el.scrollHeight, 140)');
    expect(src).toContain('M2 Director can make mistakes');
    const css = readFileSync('src/design/shell.css', 'utf-8');
    expect(css).toContain('.m2m-agent-user { align-self: flex-end; max-width: 75%; background: var(--m2m-elevated);');
    expect(css).toContain('.m2m-composer-textarea { max-height: 140px; }');
  });

  it('waiting text purged, top banner gone, send morphs to stop, plan never renders in feed', () => {
    const src = source();
    expect(src).not.toContain('Waiting' + ' for');
    expect(src).not.toContain('Working…');
    expect(src).not.toContain('isStreaming || statusLabel');
    expect(src).not.toContain('m2m-agent-plan"');
    expect(src).not.toContain('showPlanPanel');
    expect(src).toContain('aria-label="Stop response"');
    expect(src).toContain("onClick={() => stop()}");
    expect(src).toContain('Plan drafted — review it in Agreements.');
    expect(src).toContain("mode !== 'conversation' || isExplicitPlanIntent(text)");
    expect(src).toContain('Subject backfill');
    expect(src).toContain('plan.promise || plan.title');
  });

  it('Option D intercept: stop/queue/progress wiring in the building path', () => {
    const src = source();
    expect(src).toContain('handleBuildingMessage');
    expect(src).toContain('isBuildStopWord');
    expect(src).toContain('queuePlanConcern');
    expect(src).toContain('Queued for next beat boundary.');
    expect(src).toContain('aria-label="Stop response"');
  });

  it('activity wiring points exist without clobbering builds', () => {
    const src = source();
    expect(src).toContain("setAgentActivity({ kind: 'building', beatN: n, beatM:");
    expect(src).toContain('clearLastStopReason');
    expect(src).toContain('setLastStopReason');
    expect(src).toContain('buildBeatRef');
  });
});

describe('isBareCreationIntent', () => {
  it('detects bare creation verbs with no subject as bare', () => {
    expect(isBareCreationIntent('build a film')).toBe(true);
    expect(isBareCreationIntent('make a film')).toBe(true);
    expect(isBareCreationIntent('create a film')).toBe(true);
    expect(isBareCreationIntent('generate a film')).toBe(true);
    expect(isBareCreationIntent('make a video')).toBe(true);
    expect(isBareCreationIntent('create a movie')).toBe(true);
  });

  it('does not flag bare creation when a topic is present', () => {
    expect(isBareCreationIntent('build a film about APIs')).toBe(false);
    expect(isBareCreationIntent('make a film for my brand')).toBe(false);
    expect(isBareCreationIntent('create a video on climate change')).toBe(false);
    expect(isBareCreationIntent('generate a movie inspired by space')).toBe(false);
    expect(isBareCreationIntent('build a film called Test Reel')).toBe(false);
    expect(isBareCreationIntent('make a film describing the water cycle')).toBe(false);
  });

  it('does not flag non-creation verbs', () => {
    expect(isBareCreationIntent('explain what an API is')).toBe(false);
    expect(isBareCreationIntent('hello')).toBe(false);
    expect(isBareCreationIntent('thanks')).toBe(false);
  });

  it('does not flag creation without a film noun', () => {
    expect(isBareCreationIntent('make something')).toBe(false);
    expect(isBareCreationIntent('build it')).toBe(false);
  });
});

describe('parseScopedBeat', () => {
  it('parses explicit beat numbers from scoped revision instructions', () => {
    expect(parseScopedBeat("change beat 8's narration to X")).toBe(8);
    expect(parseScopedBeat('change content of beat 1 only')).toBe(1);
    expect(parseScopedBeat('revise beat 3')).toBe(3);
    expect(parseScopedBeat('only beat 5')).toBe(5);
    expect(parseScopedBeat('just beat 2')).toBe(2);
  });

  it('returns null for unscoped or non-beat references', () => {
    expect(parseScopedBeat('revise the plan')).toBeNull();
    expect(parseScopedBeat('change the narration')).toBeNull();
    expect(parseScopedBeat('make it better')).toBeNull();
    expect(parseScopedBeat('')).toBeNull();
  });
});

describe('isConversationOnlyPrompt — scene questions', () => {
  it('treats observation questions as conversation-only (no build trigger)', () => {
    expect(isConversationOnlyPrompt('can you see the canvas?')).toBe(true);
    expect(isConversationOnlyPrompt('what is on the stage?')).toBe(true);
    expect(isConversationOnlyPrompt('what is currently on the canvas?')).toBe(true);
    expect(isConversationOnlyPrompt('what is on the beat?')).toBe(true);
  });
});
