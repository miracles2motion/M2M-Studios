import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JUDGE_VERDICT_CONTRACT,
  anthropicToolFor,
  geminiGenerationConfig,
  noteStructuredOutputRejected,
  openAiResponseFormat,
  shouldAttemptStructuredOutput,
  structuredOutputRejected,
} from '../ai/structuredOutput';
import { streamByokOpenUI } from '../ai/streamClient';
import { parseJudgeVerdict } from '../ai/designJudge';
// @ts-expect-error Plain ESM serverless handler shares implementation with the dev proxy.
import { handleAiProxy } from '../../api/ai/[...path].js';

class MockServerResponse extends EventEmitter {
  statusCode = 200;
  writableEnded = false;
  destroyed = false;
  headersSent = false;
  chunks: string[] = [];
  headers = new Map<string, unknown>();
  setHeader(name: string, value: unknown) { this.headers.set(name.toLowerCase(), value); }
  write(value: string) { this.headersSent = true; this.chunks.push(value); return true; }
  flushHeaders() { this.headersSent = true; }
  end(value?: string) { if (value) this.chunks.push(value); this.writableEnded = true; }
}
const sse = (text: string) => new Response(text, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const byok = (providerId: string, baseUrl: string, model: string) => ({ providerId, baseUrl, model, apiKey: 'sk-test' }) as never;

describe('H8 contract translations', () => {
  it('OpenAI json_schema is strict and carries the verdict schema', () => {
    const fmt = openAiResponseFormat(JUDGE_VERDICT_CONTRACT) as unknown as { type: string; json_schema: { strict: boolean; name: string; schema: { required: string[] } } };
    expect(fmt.type).toBe('json_schema');
    expect(fmt.json_schema.strict).toBe(true);
    expect(fmt.json_schema.name).toBe('m2m_design_judge_verdict');
    expect(fmt.json_schema.schema.required).toEqual(['score', 'subjectGuess', 'issues']);
  });
  it('Anthropic forced tool and Gemini responseSchema reuse the same schema', () => {
    expect(anthropicToolFor(JUDGE_VERDICT_CONTRACT).input_schema).toEqual(JUDGE_VERDICT_CONTRACT.schema);
    expect(geminiGenerationConfig(JUDGE_VERDICT_CONTRACT)).toEqual({ responseMimeType: 'application/json', responseSchema: JUDGE_VERDICT_CONTRACT.schema });
  });
  it('capability gate: unknown models stay prompted; rejections demote for the session', () => {
    expect(shouldAttemptStructuredOutput({ byokProviderId: 'openai', model: 'mystery-1', baseUrl: 'https://api.openai.com/v1' })).toBe(false);
    expect(shouldAttemptStructuredOutput({ byokProviderId: 'openai', model: 'gpt-4o', discoveredSupports: true, baseUrl: 'https://api.openai.com/v1' })).toBe(true);
    noteStructuredOutputRejected('openai', 'gpt-4o');
    expect(structuredOutputRejected('openai', 'gpt-4o')).toBe(true);
    expect(shouldAttemptStructuredOutput({ byokProviderId: 'openai', model: 'gpt-4o', discoveredSupports: true, baseUrl: 'https://api.openai.com/v1' })).toBe(false);
  });
});

describe('H8 proxy translation per dialect', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); });

  const runProxy = async (providerId: string, baseUrl: string, model: string, contractOverride?: unknown) => {
    const captured: { url?: string; body?: Record<string, any> } = {};
    globalThis.fetch = vi.fn(async (url: string, init: RequestInit) => {
      captured.url = String(url);
      captured.body = JSON.parse(String(init.body));
      return sse('data: {"type":"delta","text":"{\"score\":8,\"subjectGuess\":\"x\",\"issues\":[]}"}\n\ndata: {"type":"done","finishReason":"stop"}\n\n');
    }) as never;
    const res = new MockServerResponse();
    const req = Object.assign(new EventEmitter(), {
      method: 'POST',
      url: '/api/ai/stream',
      headers: { 'x-m2m-key': 'fixture-key' },
      body: {
        providerId, baseUrl, model,
        system: 'S', userPrompt: 'U', max_tokens: 512,
        structuredContract: contractOverride !== undefined ? contractOverride : { name: JUDGE_VERDICT_CONTRACT.name, schema: JUDGE_VERDICT_CONTRACT.schema },
      },
    });
    await handleAiProxy(req, res);
    return captured;
  };

  it('OpenAI-compatible upstream receives response_format json_schema', async () => {
    const { body } = await runProxy('openai', 'https://api.openai.com/v1', 'gpt-4o');
    expect(body!.response_format).toMatchObject({ type: 'json_schema', json_schema: { strict: true, name: 'm2m_design_judge_verdict' } });
  });
  it('Anthropic upstream receives a forced tool', async () => {
    const { body } = await runProxy('anthropic', 'https://api.anthropic.com/v1', 'claude-sonnet-4-20250514');
    expect(body!.tool_choice).toEqual({ type: 'tool', name: 'm2m_design_judge_verdict' });
    expect(body!.tools?.[0]?.input_schema?.required).toEqual(['score', 'subjectGuess', 'issues']);
    expect(body!.thinking).toBeUndefined();
  });
  it('Gemini upstream receives responseMimeType + responseSchema', async () => {
    const { body } = await runProxy('gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-pro');
    expect(body!.generationConfig.responseMimeType).toBe('application/json');
    expect(body!.generationConfig.responseSchema.required).toEqual(['score', 'subjectGuess', 'issues']);
  });
  it('malformed contract is ignored (no upstream widening)', async () => {
    const { body } = await runProxy('openai', 'https://api.openai.com/v1', 'gpt-4o', { name: 'bad name!', schema: [] });
    expect(body!.response_format).toBeUndefined();
  });
});

describe('H8 client sends the contract and annotates the outcome', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = originalFetch; vi.restoreAllMocks(); });
  it('direct endpoint body carries response_format; outcome says structured', async () => {
    const captured: { body?: Record<string, any> } = {};
    globalThis.fetch = vi.fn(async (_u: string, init: RequestInit) => {
      captured.body = JSON.parse(String(init.body));
      return sse('data: {"choices":[{"delta":{"content":"{\\"score\\":7}"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }) as never;
    const outcome = await streamByokOpenUI({ byok: byok('openai', 'http://localhost:11434/v1', 'gpt-4o'), system: 'S', userPrompt: 'U', structuredContract: JUDGE_VERDICT_CONTRACT });
    expect(captured.body!.response_format.json_schema.name).toBe('m2m_design_judge_verdict');
    expect(outcome.structuredMode).toBe('structured');
    expect(parseJudgeVerdict(outcome.rawText)?.score).toBe(7);
  });
  it('without a contract the body is unchanged (builder path untouched)', async () => {
    const captured: { body?: Record<string, any> } = {};
    globalThis.fetch = vi.fn(async (_u: string, init: RequestInit) => { captured.body = JSON.parse(String(init.body)); return sse('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'); }) as never;
    const outcome = await streamByokOpenUI({ byok: byok('openai', 'http://localhost:11434/v1', 'gpt-4o'), system: 'S', userPrompt: 'U' });
    expect(captured.body!.response_format).toBeUndefined();
    expect(outcome.structuredMode).toBe('none');
  });
});
