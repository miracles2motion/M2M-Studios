import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sanitizeOwnerText } from '../ai/buildSalvage';
import { conversationOnlyReply, isConversationOnlyPrompt } from '../ai/coDirectorBrain';
import { activityForStreamText } from '../rail/agentActivity';
import { buildFirstBeatInstruction, expectedBeatCountForCompile, shouldAutoContinueChunks } from '../rail/AgentRailPanel';

/**
 * Owner-facing rail behaviour (v0.08.02):
 *  1. The purple status bar reports the agent's live activity in short
 *     phrases derived from the real stream (never a static sentence).
 *  2. Chat never shows raw errors or JSON; plain language only. Markdown
 *     the model wrote is preserved.
 */

describe('live activity labels (purple status bar)', () => {
  it('reads the current activity off the stream', () => {
    expect(activityForStreamText('root = MotionVideo(')).toBe('Building the film…');
    expect(activityForStreamText('here you go ```openui-inspect\n{"beatId":"b2"}')).toBe('Looking at the scene…');
    expect(activityForStreamText('```openui-storyboard\nStoryboardBlueprint(')).toBe('Sketching the plan…');
  });

  it('tracks the most recent operation as the stream grows', () => {
    const stream = [
      'edit = StudioEdit("createFilm", [], "{\\"beats\\":[]}")',
      'edit2 = StudioEdit("patchBeat", ["b1"], "{\\"camera\\":{\\"preset\\":\\"frontClean\\"}}")',
    ].join('\n');
    // The second op carries a nested camera object — the camera label wins.
    expect(activityForStreamText(stream)).toBe('Framing the camera…');
    const later = `${stream}\nedit3 = StudioEdit("setMotionKeyframes", ["art"], "{\\"keyframes\\":[]}")`;
    expect(activityForStreamText(later)).toBe('Directing the motion…');
    const cameraLater = `${later}\nedit4 = StudioEdit("patchBeat", ["b1"], "{\\"patch\\":{\\"camera\\":{\\"move\\":\\"pushIn\\"}}")`;
    expect(activityForStreamText(cameraLater)).toBe('Framing the camera…');
  });

  it('names characters, text, narration and components specifically', () => {
    expect(activityForStreamText('StudioEdit("setMascot", ["b1"], "{}")')).toBe('Casting the character…');
    expect(activityForStreamText('StudioEdit("setRigPose", ["rig"], "{}")')).toBe('Posing the character…');
    expect(activityForStreamText('layer = TextLayer("Hello")')).toBe('Writing text…');
    expect(activityForStreamText('StudioEdit("patchBeat", ["b1"], "{\\"voiceoverLine\\":\\"Meet Wisp.\\"}")')).toBe('Writing the narration…');
    expect(activityForStreamText('StudioEdit("stampComponent", ["b2"], "{}")')).toBe('Working with components…');
  });

  it('returns null for plain prose (nothing to report yet)', () => {
    expect(activityForStreamText('I will build a launch film for Wisp with twelve beats.')).toBeNull();
  });
});

describe('planned chunked builds (v0.08.05) — one beat at a time by default', () => {
  it('first-beat instruction scopes the response and promises continuation', () => {
    const text = buildFirstBeatInstruction('Build the lamp film', 8, 28);
    expect(text).toContain('ONE beat at a time');
    expect(text).toContain('FIRST beat');
    expect(text).toContain('about 8 beats');
    expect(text).toContain('28 seconds');
    expect(text).toContain('Build the lamp film');
  });

  it('chunked builds compile without the final beat-count gate (API flights)', () => {
    // The first chunk is instructed to contain ONE beat; handing the compiler
    // the final count rejected it ("Expected 6 complete beats; received 1").
    expect(expectedBeatCountForCompile({ chunked: true, expected: 6 })).toBeUndefined();
    expect(expectedBeatCountForCompile({ chunked: false, expected: 6 })).toBe(6);
    expect(expectedBeatCountForCompile({ chunked: false })).toBeUndefined();
  });

  it('continuation honors the planned chunk budget, not the legacy cap of 4', () => {
    const base = { chunked: true, committed: true, beatsNow: 5, beatsGrew: true, targetBeats: 8 };
    expect(shouldAutoContinueChunks({ ...base, chunksUsed: 5 })).toBe(false); // legacy default cap
    expect(shouldAutoContinueChunks({ ...base, chunksUsed: 5, maxChunks: 10 })).toBe(true);
    expect(shouldAutoContinueChunks({ ...base, chunksUsed: 10, maxChunks: 10 })).toBe(false);
    expect(shouldAutoContinueChunks({ ...base, chunksUsed: 0, maxChunks: 10, beatsNow: 8 })).toBe(false); // done
  });
});

describe('conversation gate (export 12) — “Hey” must never become a film', () => {
  it('treats greetings, small talk and meta-conversation as reply-only', () => {
    for (const text of [
      'Hey',
      'Hello',
      'He',
      'Thanks',
      "I didn't ask for anything I only said hey?",
      "So you don't know how to have a conversation?",
      'Can we just talk?',
      "Don't build anything",
    ]) expect(isConversationOnlyPrompt(text), text).toBe(true);
  });

  it('does not swallow real make/change requests', () => {
    for (const text of [
      'Hey, make a 30-second film about a desk lamp',
      'Change beat 2 to blue',
      "I didn't ask for this — delete beat 2",
      'Build the approved storyboard',
      'Turn off the music',
    ]) expect(isConversationOnlyPrompt(text), text).toBe(false);
  });

  it('answers the export-12 complaints like a conversation, not a build', () => {
    expect(conversationOnlyReply('Hey')).toMatch(/won't start a build/i);
    expect(conversationOnlyReply("I didn't ask for anything I only said hey?")).toMatch(/shouldn't have built anything/i);
    expect(conversationOnlyReply("So you don't know how to have a conversation?")).toMatch(/can have a conversation/i);
  });

  it('is wired before provider turns and suppresses provider actions as a safety net', () => {
    const source = readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
    expect(source).toContain('if (isConversationOnlyPrompt(text))');
    expect(source).toContain('provider action suppressed; document unchanged');
    expect(source).toContain('conversationOnly && parsed.actionKind');
  });
});

describe('mobile shell — every tab renders content in both phone layouts', () => {
  it('has a content branch per tab id (the Chars tab was silently empty on phones)', () => {
    const source = readFileSync('src/shell/StudioEditor.tsx', 'utf-8');
    for (const tab of ['add', 'properties', 'beats', 'director', 'characters', 'look', 'camera', 'format']) {
      const branches = source.split(`mobileActiveTab === '${tab}'`).length - 1;
      // One content branch per phone layout (Layout B + Layout C); the Chars
      // tab shipped with only one and rendered an empty sheet on phones.
      expect(branches, `tab '${tab}' needs a content branch in each phone layout`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('template gallery — owners see films, not lab fixtures or rejected rig showcases', () => {
  it('prunes the phase labs, the 18-second essay and all three v0.08.06 rig showcases', async () => {
    const starterProjects = await import('../data/starterProjects');
    const { GALLERY_TEMPLATES, STARTER_TEMPLATES } = starterProjects;
    const galleryIds = GALLERY_TEMPLATES.map((t) => t.id);
    for (const pruned of ['phase4-workbench-lab', 'phase5-motion-systems-lab', 'phase55-continuity-lab', 'phase6-creative-lab', 'editorial-pacing-9x16']) {
      expect(galleryIds).not.toContain(pruned);
      // …but the registry still carries the labs for tests and motion QA.
      expect(STARTER_TEMPLATES.map((t) => t.id)).toContain(pruned);
    }
    for (const removed of ['rig-mascot-welcome-2d', 'rig-lamp-story-2d', 'rig-product-hero-3d']) {
      expect(galleryIds).not.toContain(removed);
      expect(STARTER_TEMPLATES.map((t) => t.id)).not.toContain(removed);
    }
    expect((starterProjects as Record<string, unknown>).RIG_SHOWCASE_TEMPLATES).toBeUndefined();
  });

  it('every remaining gallery template still parses clean', async () => {
    const { GALLERY_TEMPLATES } = await import('../data/starterProjects');
    const { motionDocSchema } = await import('../types/motionDoc');
    expect(GALLERY_TEMPLATES.length).toBeGreaterThan(0);
    for (const template of GALLERY_TEMPLATES) {
      expect(motionDocSchema.parse(template.doc)).toBeTruthy();
    }
  });
});

describe('chat hygiene — no errors or JSON in chat', () => {
  it('replaces a whole-message JSON payload with plain language', () => {
    const out = sanitizeOwnerText('{"error":{"code":"503","message":"high demand"}}');
    expect(out).not.toContain('{');
    expect(out.length).toBeGreaterThan(10);
  });

  it('never leaks provider codes or nested JSON bodies into chat', () => {
    const raw = 'Provider response not applied (provider_rate_limited): {\n  "error": {\n    "code": 429,\n    "message": "You exceeded your current quota"\n  }\n}';
    const out = sanitizeOwnerText(raw);
    expect(out).not.toContain('{');
    expect(out).not.toContain('"error"');
    expect(out).not.toContain('429');
    expect(out).not.toContain('provider_rate_limited');
    expect(out).toMatch(/rate-limited/i);
  });

  it('translates Zod dumps without leaking braces or codes', () => {
    const zod = '[{"code":"too_small","minimum":0.5,"type":"number","path":["layers",0,"widthPct"],"message":"Number must be greater than or equal to 0.5"}]';
    const out = sanitizeOwnerText(`Edit rejected: ${zod}`);
    expect(out).not.toContain('"code"');
    expect(out).not.toContain('[{');
    expect(out).toMatch(/out of range|at least/i);
  });

  it('drops fenced JSON blocks and stack lines', () => {
    const out = sanitizeOwnerText('Something failed.\n```json\n{"a":1}\n```\n    at compile (src/x.ts:10:5)\nTry again.');
    expect(out).not.toContain('"a"');
    expect(out).not.toContain('at compile');
    expect(out).toContain('Try again.');
  });

  it('preserves model markdown verbatim', () => {
    const md = '## Plan\n\n- **Bold** opening hook\n- Soft *lavender* world\n\n| Beat | Seconds |\n| --- | --- |\n| Hook | 3 |';
    expect(sanitizeOwnerText(md)).toBe(md);
  });
});
