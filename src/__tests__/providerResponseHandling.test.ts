import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isConversationOnlyPrompt, isTechnicalExplanationRequest, parseCoDirectorStream, visibleConversationReply } from '../ai/coDirectorBrain';
import { humanizeRejection, sanitizeOwnerText } from '../ai/buildSalvage';
import { maskMarkdownFences, readMarkdownFences } from '../ai/markdownFences';
import { classifyProviderError } from '../ai/providerErrors';
import { extractOpenUICodeAndReasoning } from '../openui/motionStageLibrary';
import { ChatMarkdown } from '../rail/ChatMarkdown';

const edit = 'e = StudioEdit("patchProject", [], "{\\"patch\\":{\\"title\\":\\"Changed\\"}}")';
const root = `root = EditBatch([e])`;


describe('provider response boundaries', () => {
  it('recognizes explicit technical explanations and examples without swallowing actual edits', () => {
    for (const prompt of [
      'What exact props did the API reject?',
      'Show me the exact error and an example.',
      'Can you give me an example of patchLayer?',
      'Why did the provider reject that response?',
      'What went wrong?',
    ]) {
      expect(isTechnicalExplanationRequest(prompt), prompt).toBe(true);
      expect(isConversationOnlyPrompt(prompt), prompt).toBe(true);
    }
    expect(isConversationOnlyPrompt('Show me the exact syntax, then apply it to beat 2')).toBe(false);
    expect(isConversationOnlyPrompt('Change beat 2 to blue')).toBe(false);
  });

  it('treats ordinary JSON and JavaScript fences as examples, even when they mention action names', () => {
    for (const tag of ['json', 'js', 'javascript', 'text']) {
      const raw = `Here is an example.\n\n\`\`\`${tag}\n${edit}\n\`\`\`\n\nIt is illustrative.`;
      const parsed = parseCoDirectorStream(raw);
      expect(parsed.actionKind, tag).toBe('none');
      expect(parsed.openUiCode, tag).toBe('');
      expect(parsed.replyText, tag).toContain(edit);
      expect(extractOpenUICodeAndReasoning(raw).code, tag).toBe('');
    }
  });

  it('accepts explicit OpenUI and an untagged complete root, but not a bare edit statement', () => {
    const explicit = parseCoDirectorStream(`Before.\n\n\`\`\`openui-stage\n${edit}\n${root}\n\`\`\`\n\nAfter.`);
    expect(explicit.actionKind).toBe('stage');
    expect(explicit.openUiCode).toContain(root);
    expect(explicit.replyText).toContain('Before.');
    expect(explicit.replyText).toContain('After.');
    expect(explicit.replyText).not.toContain('StudioEdit');
    expect(parseCoDirectorStream(`\`\`\`\n${edit}\n${root}\n\`\`\``).actionKind).toBe('stage');
    expect(parseCoDirectorStream(`\`\`\`\n${edit}\n\`\`\``).actionKind).toBe('none');
  });

  it('preserves prose around actions and reports ambiguous multiple actions', () => {
    const raw = `Intro.\n\n\`\`\`openui-stage\n${edit}\n${root}\n\`\`\`\n\nMiddle.\n\n\`\`\`openui-stage\n${root}\n\`\`\`\n\nEnd.`;
    const parsed = parseCoDirectorStream(raw);
    expect(parsed.validationError).toMatch(/one complete action block/i);
    expect(parsed.replyText).toContain('Intro.');
    expect(parsed.replyText).toContain('Middle.');
    expect(parsed.replyText).toContain('End.');
    expect(parsed.openUiCode).toBe('');
  });

  it('keeps explicit examples and readable technical prose when requested', () => {
    const raw = `Here is the exact property.\n\n\`\`\`json\n{"vectorPoints":5}\n\`\`\`\n\nNumber must be at least 3.`;
    expect(sanitizeOwnerText(raw, true)).toBe(raw);
    const normal = sanitizeOwnerText(raw);
    expect(normal).not.toContain('vectorPoints');
    expect(normal).toContain('Number must be at least 3.');
    expect(sanitizeOwnerText('{"x":1}', true)).toContain('```json');
  });

  it('keeps partial conversation prose but never leaks hidden reasoning or unsolicited machine actions', () => {
    const raw = `<think>private</think>Here is what happened.\n\n\`\`\`openui-stage\n${edit}\n${root}\n\`\`\``;
    expect(visibleConversationReply(raw)).toBe('Here is what happened.');
    expect(visibleConversationReply(raw, true)).toContain('StudioEdit');
    expect(visibleConversationReply(raw, true)).not.toContain('private');
    expect(visibleConversationReply('<think>private</think>Visible partial reply.')).toBe('Visible partial reply.');
    expect(visibleConversationReply(`Visible partial reply.\n${edit}`)).toBe('Visible partial reply.');
    expect(visibleConversationReply(`Visible partial reply.\n${edit}`, true)).toContain('StudioEdit');
  });

  it('renders fenced examples as code and preserves ordinary Markdown', () => {
    const markup = renderToStaticMarkup(React.createElement(ChatMarkdown, { text: 'Example:\n\n```json\n{"vectorPoints":5}\n```\n\n**Done**' }));
    expect(markup).toMatch(/<pre[^>]*><code[^>]*class="language-json"/);
    expect(markup).toContain('vectorPoints');
    expect(markup).toContain('<strong');
    expect(markup).not.toContain('```');
  });

  it('handles backtick and tilde fences without mistaking closing markers for openings', () => {
    const raw = 'Before\n~~~json\n{"a":1}\n~~~\nBetween\n```js\nconst x = 1;\n```\nAfter';
    const fences = readMarkdownFences(raw);
    expect(fences).toHaveLength(2);
    expect(fences.map((fence) => fence.tag)).toEqual(['json', 'js']);
    expect(fences.every((fence) => fence.closed)).toBe(true);
    expect(maskMarkdownFences(raw, fences)).toContain('Before');
    expect(maskMarkdownFences(raw, fences)).not.toContain('const x');
    const cleaned = sanitizeOwnerText(raw);
    expect(cleaned).not.toContain('"a"');
    expect(cleaned).toContain('Before');
    expect(cleaned).toContain('After');
  });

  it('qualifies Zod paths and nulls instead of leaking a raw issue dump', () => {
    const issues = JSON.stringify([{ code: 'invalid_type', received: 'null', expected: 'number', path: ['layers', 0, 'vectorStrokeWidth'], message: 'Expected number, received null' }]);
    const output = humanizeRejection(issues);
    expect(output).toContain('layers.0.vectorStrokeWidth');
    expect(output).toContain('cannot be null');
    expect(output).not.toContain('"code"');
  });

  it('classifies HTTP and wire-code faults without confusing 503 overload with 429 rate limits', () => {
    expect(classifyProviderError({ status: 503, bodyText: 'high demand' }).fault).toBe('provider_upstream_5xx');
    expect(classifyProviderError({ status: 503, code: 'overloaded_error' }).fault).toBe('provider_upstream_5xx');
    expect(classifyProviderError({ status: 200, code: '503', bodyText: 'temporarily unavailable' }).fault).toBe('provider_upstream_5xx');
    expect(classifyProviderError({ status: 429, code: 'rate_limit_exceeded' }).fault).toBe('provider_rate_limited');
    expect(classifyProviderError({ status: 529, code: 'overloaded_error' }).fault).toBe('provider_rate_limited');
    expect(classifyProviderError({ status: 402, bodyText: 'insufficient credits' }).fault).toBe('provider_quota_exhausted');
    expect(classifyProviderError({ status: 429, code: 'provider_quota_exhausted' }).fault).toBe('provider_quota_exhausted');
    expect(classifyProviderError({ status: 200, code: 'context_budget_exceeded' }).fault).toBe('context_overflow');
    expect(classifyProviderError({ status: 200, code: 'incomplete_stream' }).retryable).toBe(true);
  });
});
