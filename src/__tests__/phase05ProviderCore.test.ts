import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCacheBlocks, lowerCacheForProvider } from '../ai/cachePolicy';
import { enrichDiscoveredModel, enrichDiscoveredModels } from '../ai/modelCapabilityCatalog';
import {
  classifyProviderError,
  computeRetryDelayMs,
  parseRetryAfterMs,
} from '../ai/providerErrors';
import { normalizeVisionImageDataUrl } from '../ai/visionNormalize';
import { parsePartialJson } from '../ai/partialJsonStream';
import { discoverProviderModels } from '../ai/discoverModels';
import { streamByokOpenUI } from '../ai/streamClient';
// @ts-expect-error Plain ESM serverless handler shares implementation with the dev proxy.
import { handleAiProxy } from '../../api/ai/[...path].js';

class MockServerResponse extends EventEmitter {
  statusCode = 200;
  writableEnded = false;
  destroyed = false;
  headersSent = false;
  chunks: string[] = [];
  headers = new Map<string, unknown>();
  setHeader(name: string, value: unknown) {
    this.headers.set(name.toLowerCase(), value);
  }
  write(value: string) {
    this.headersSent = true;
    this.chunks.push(value);
    return true;
  }
  flushHeaders() {
    this.headersSent = true;
  }
  end(value?: string) {
    if (value) this.chunks.push(value);
    this.writableEnded = true;
  }
}

const sseResponse = (text: string) =>
  new Response(text, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

describe('Phase 0.5 — cachePolicy.ts', () => {
  it('builds up to 4 ordered cache blocks and omits empty sections', () => {
    const blocks = buildCacheBlocks({
      engineDsl: 'ENGINE_DSL_V6',
      tasteSkill: 'TASTE_SKILL_MOTION',
      sessionPrefix: '   ',
      turnDelta: 'TURN_DELTA_42',
    });

    expect(blocks).toHaveLength(3);
    expect(blocks.map((b) => [b.key, b.stable])).toEqual([
      ['dsl', true],
      ['taste-skill', true],
      ['turn-delta', false],
    ]);
  });

  it('lowers Anthropic & OpenRouter anthropic/qwen models to ephemeral breakpoints (capped at 4)', () => {
    const blocks = [
      { key: 'dsl' as const, text: 'DSL', stable: true },
      { key: 'taste-skill' as const, text: 'TASTE', stable: true },
      { key: 'session-prefix' as const, text: 'SESSION', stable: true },
      { key: 'turn-delta' as const, text: 'DELTA', stable: false },
    ];

    const anthropic = lowerCacheForProvider('anthropic', 'claude-sonnet-4-20250514', blocks);
    expect(anthropic.mode).toBe('anthropic-ephemeral');
    expect(anthropic.breakpoints).toBe(3);
    expect(anthropic.anthropicBlocks).toEqual([
      { type: 'text', text: 'DSL', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'TASTE', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'SESSION', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'DELTA' },
    ]);

    const openrouterQwen = lowerCacheForProvider('openrouter', 'qwen/qwen3-235b', blocks);
    expect(openrouterQwen.mode).toBe('anthropic-ephemeral');
    expect(openrouterQwen.breakpoints).toBe(3);
    expect(openrouterQwen.proxySystemBlocks?.[0]).toEqual({ text: 'DSL', cacheControl: true });
    expect(openrouterQwen.proxySystemBlocks?.[3]).toEqual({ text: 'DELTA' });
  });

  it('lowers OpenAI/DeepSeek/xAI to byte-identical prefix-ordered text and Gemini to no-tail-write', () => {
    const blocks = buildCacheBlocks({
      engineDsl: 'DSL_BLOCK',
      tasteSkill: 'SKILL_BLOCK',
      sessionPrefix: 'SESSION_BLOCK',
      turnDelta: 'TURN_BLOCK',
    });

    for (const [provider, model] of [
      ['openai', 'gpt-5'],
      ['deepseek', 'deepseek-reasoner'],
      ['xai', 'grok-4'],
    ] as const) {
      const lowered = lowerCacheForProvider(provider, model, blocks);
      expect(lowered.mode).toBe('prefix-ordered');
      expect(lowered.breakpoints).toBe(3);
      expect(lowered.systemText).toBe('DSL_BLOCK\n\nSKILL_BLOCK\n\nSESSION_BLOCK\n\nTURN_BLOCK');
    }

    const gemini = lowerCacheForProvider('gemini', 'gemini-2.5-pro', blocks);
    expect(gemini.mode).toBe('no-tail-write');
    expect(gemini.breakpoints).toBe(0);
    expect(gemini.systemText).toContain('DSL_BLOCK');
  });
});

describe('Phase 0.5 — modelCapabilityCatalog.ts', () => {
  it('enriches major model families across providers', () => {
    const models = enrichDiscoveredModels('openrouter', [
      { id: 'openai/gpt-5', label: 'GPT-5' },
      { id: 'anthropic/claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
      { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'deepseek/deepseek-r1', label: 'DeepSeek R1' },
      { id: 'x-ai/grok-4', label: 'Grok 4' },
      { id: 'meta-llama/llama-4-maverick', label: 'Llama 4' },
      { id: 'qwen/qwen2.5-vl-72b-instruct', label: 'Qwen2.5-VL' },
      { id: 'mistralai/pixtral-large-latest', label: 'Pixtral Large' },
    ]);

    const byId = Object.fromEntries(models.map((m) => [m.id, m]));
    expect(byId['openai/gpt-5']).toMatchObject({
      supportsVision: true,
      supportsReasoning: true,
      supportsPromptCache: true,
    });
    expect(byId['anthropic/claude-sonnet-4-20250514']).toMatchObject({
      supportsVision: true,
      supportsReasoning: true,
      supportsPromptCache: true,
    });
    expect(byId['google/gemini-2.5-pro']).toMatchObject({
      supportsVision: true,
      supportsAudio: true,
      supportsVideo: true,
      supportsReasoning: true,
    });
    expect(byId['deepseek/deepseek-r1']).toMatchObject({
      supportsReasoning: true,
      supportsVision: false,
    });
    expect(byId['x-ai/grok-4']).toMatchObject({
      supportsVision: true,
      supportsReasoning: true,
    });
    expect(byId['meta-llama/llama-4-maverick']).toMatchObject({
      supportsVision: true,
      contextLength: 1_048_576,
    });
    expect(byId['qwen/qwen2.5-vl-72b-instruct']).toMatchObject({
      supportsVision: true,
      supportsVideo: true,
    });
    expect(byId['mistralai/pixtral-large-latest']).toMatchObject({
      supportsVision: true,
    });
  });

  it('enriches Meta Muse models with the shared reasoning budget profile', () => {
    expect(enrichDiscoveredModel('meta-ai', { id: 'muse-spark-1.1', label: 'muse-spark-1.1' })).toMatchObject({ contextLength: 256000, maxOutputTokens: 16384, supportsReasoning: true });
  });

  it('never overwrites explicit upstream metadata when already defined', () => {
    const enriched = enrichDiscoveredModel('openai', {
      id: 'gpt-4o',
      label: 'GPT-4o Custom',
      supportsVision: false,
      contextLength: 64_000,
      maxOutputTokens: 4_096,
    });

    expect(enriched.supportsVision).toBe(false);
    expect(enriched.contextLength).toBe(64_000);
    expect(enriched.maxOutputTokens).toBe(4_096);
    expect(enriched.supportsPromptCache).toBe(true);
    expect(enriched.supportsStructuredOutput).toBe(true);
  });
});

describe('Phase 0.5 — providerErrors.ts', () => {
  it('detects context overflow across providers and HTTP 413', () => {
    const samples = [
      { status: 400, bodyText: 'This model maximum context length is 128000 tokens.' },
      { status: 400, code: 'context_length_exceeded', bodyText: 'Please reduce the length of the messages.' },
      { status: 400, bodyText: 'prompt is too long: 215000 tokens > 200000 maximum' },
      { status: 400, bodyText: 'RESOURCE_EXHAUSTED: input token count exceeds the maximum number of tokens' },
      { status: 413, bodyText: 'Payload Too Large' },
      { status: 400, bodyText: 'Input is too long for requested model on Bedrock' },
    ];

    for (const sample of samples) {
      const classified = classifyProviderError(sample);
      expect(classified.fault).toBe('context_overflow');
      expect(classified.isContextOverflow).toBe(true);
      expect(classified.retryable).toBe(false);
    }
  });

  it('distinguishes retryable 429 rate limits from hard billing/quota exhaustion', () => {
    const quota429 = classifyProviderError({
      status: 429,
      bodyText: 'You exceeded your current quota, please check your plan and billing details (insufficient_quota).',
    });
    expect(quota429.fault).toBe('provider_quota_exhausted');
    expect(quota429.isQuotaExhausted).toBe(true);
    expect(quota429.retryable).toBe(false);

    const quota402 = classifyProviderError({
      status: 402,
      bodyText: 'Your credit balance is too low to access the API.',
    });
    expect(quota402.fault).toBe('provider_quota_exhausted');
    expect(quota402.retryable).toBe(false);

    const rate429 = classifyProviderError({
      status: 429,
      bodyText: 'Rate limit reached for requests per minute.',
      retryAfterHeader: '5',
    });
    expect(rate429.fault).toBe('provider_rate_limited');
    expect(rate429.isRateLimited).toBe(true);
    expect(rate429.retryable).toBe(true);
    expect(rate429.retryAfterMs).toBe(5000);
  });

  it('parses Retry-After HTTP-date headers and computes bounded retry delays', () => {
    const futureDate = new Date(Date.now() + 8000).toUTCString();
    const parsed = parseRetryAfterMs(futureDate);
    expect(parsed).toBeDefined();
    expect(parsed!).toBeGreaterThanOrEqual(5000);
    expect(parsed!).toBeLessThanOrEqual(12000);

    const delayWithHeader = computeRetryDelayMs(0, 3000);
    expect(delayWithHeader).toBeGreaterThanOrEqual(3000);
    expect(delayWithHeader).toBeLessThanOrEqual(3500);

    const backoff = computeRetryDelayMs(2);
    expect(backoff).toBeGreaterThanOrEqual(4000);
    expect(backoff).toBeLessThanOrEqual(5500);
  });
});

describe('Phase 0.5 — visionNormalize.ts', () => {
  it('safely passes through non-image URLs and image data URLs in non-canvas environments', async () => {
    const nonImage = await normalizeVisionImageDataUrl('https://example.com/frame.png');
    expect(nonImage.wasResized).toBe(false);
    expect(nonImage.dataUrl).toBe('https://example.com/frame.png');

    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const result = await normalizeVisionImageDataUrl(tinyPng);
    expect(result.dataUrl).toBe(tinyPng);
    expect(result.wasResized).toBe(false);
    expect(result.estimatedBytes).toBeGreaterThan(0);
  });
});

describe('Phase 0.5 — partialJsonStream.ts', () => {
  it('parses complete JSON, fenced JSON, and leading prose', () => {
    const fenced = parsePartialJson<{ scene: string }>('Here is the update:\n```json\n{"scene":"hero"}\n```');
    expect(fenced).toEqual({ ok: true, value: { scene: 'hero' }, isComplete: true });
  });

  it('repairs truncated strings, trailing escapes, dangling keys/colons/commas, and unclosed containers', () => {
    const truncatedString = parsePartialJson<{ title: string; items: number[] }>(
      '{"title":"Hello worl'
    );
    expect(truncatedString.ok).toBe(true);
    expect(truncatedString.isComplete).toBe(false);
    expect(truncatedString.value).toEqual({ title: 'Hello worl' });

    const trailingEscape = parsePartialJson<{ msg: string }>('{"msg":"line\\');
    expect(trailingEscape.ok).toBe(true);
    expect(trailingEscape.value).toEqual({ msg: 'line' });

    const danglingColon = parsePartialJson<{ a: number }>('{"a": 1, "b": ');
    expect(danglingColon.ok).toBe(true);
    expect(danglingColon.value).toEqual({ a: 1 });

    const danglingKey = parsePartialJson<{ a: number }>('{"a": 1, "partialKe');
    expect(danglingKey.ok).toBe(true);
    expect(danglingKey.value).toEqual({ a: 1 });

    const nestedArray = parsePartialJson<{ layers: Array<{ id: string }> }>(
      '```json\n{"layers":[{"id":"bg"},{"id":"hero"'
    );
    expect(nestedArray.ok).toBe(true);
    expect(nestedArray.isComplete).toBe(false);
    expect(nestedArray.value).toEqual({ layers: [{ id: 'bg' }, { id: 'hero' }] });
  });

  it('returns { ok: false } without throwing on non-JSON prose', () => {
    expect(parsePartialJson('Thinking about layout...')).toEqual({ ok: false, isComplete: false });
  });
});

describe('Phase 0.5 — discoverModels, proxy & streamClient integration', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enriches both local and cloud discovered models', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: 'qwen3:32b' }, { id: 'llama-4-scout' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const localRes = await discoverProviderModels({
      providerId: 'ollama',
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
    });
    expect(localRes.ok).toBe(true);
    expect(localRes.models.find((m) => m.id === 'qwen3:32b')?.supportsReasoning).toBe(true);
    expect(localRes.models.find((m) => m.id === 'llama-4-scout')?.supportsVision).toBe(true);

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          ms: 42,
          models: [{ id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const cloudRes = await discoverProviderModels({
      providerId: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'fixture-key',
    });
    expect(cloudRes.ok).toBe(true);
    expect(cloudRes.models[0].supportsPromptCache).toBe(true);
    expect(cloudRes.models[0].supportsReasoning).toBe(true);
  });

  it('wires Anthropic prompt caching, thinking budgets (omitting temperature), and cached usage tokens in proxy', async () => {
    vi.mocked(fetch).mockResolvedValue(
      sseResponse(
        'data: {"type":"message_start","message":{"usage":{"input_tokens":500,"cache_read_input_tokens":420,"cache_creation_input_tokens":80}}}\n\n' +
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"{\\"ok\\":true}"}}\n\n' +
          'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":12}}\n\n' +
          'data: {"type":"message_stop"}\n\n'
      )
    );

    const req = Object.assign(new EventEmitter(), {
      method: 'POST',
      url: '/api/ai/stream',
      headers: { 'x-m2m-key': 'fixture-key' },
      body: {
        providerId: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-4-20250514',
        systemBlocks: [
          { text: 'DSL_CORE', cacheControl: true },
          { text: 'TURN_DELTA' },
        ],
        reasoningEffort: 'medium',
        max_tokens: 4096,
        userPrompt: 'Build title card',
      },
    });
    const res = new MockServerResponse();
    await handleAiProxy(req, res);

    const [, init] = vi.mocked(fetch).mock.calls[0];
    const sentHeaders = init!.headers as Record<string, string>;
    const sentBody = JSON.parse(String(init!.body));

    expect(sentHeaders['anthropic-beta']).toBe('prompt-caching-2024-07-31');
    expect(sentBody.system).toEqual([
      { type: 'text', text: 'DSL_CORE', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'TURN_DELTA' },
    ]);
    expect(sentBody.thinking).toEqual({ type: 'enabled', budget_tokens: 6144 });
    expect(sentBody.max_tokens).toBeGreaterThan(6144);
    expect(sentBody.temperature).toBeUndefined();

    const events = res.chunks
      .join('')
      .split('\n\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5)));
    const usageEvt = events.find((e) => e.type === 'usage');
    expect(usageEvt).toMatchObject({
      promptTokens: 500,
      completionTokens: 12,
      cachedPromptTokens: 420,
      cacheCreationTokens: 80,
    });
  });

  it('streams partial JSON callbacks, cacheBlocks, reasoningEffort, and cachedPromptTokens in streamByokOpenUI', async () => {
    vi.mocked(fetch).mockResolvedValue(
      sseResponse(
        `data: ${JSON.stringify({ type: 'delta', text: '{"scene":"intro","beats":[' })}\n\n` +
          `data: ${JSON.stringify({ type: 'delta', text: '{"id":"b1"}]}' })}\n\n` +
          `data: ${JSON.stringify({ type: 'usage', promptTokens: 1000, completionTokens: 40, cachedPromptTokens: 850 })}\n\n` +
          `data: ${JSON.stringify({ type: 'done', finishReason: 'stop' })}\n\n`
      )
    );

    const partials: unknown[] = [];
    const result = await streamByokOpenUI({
      byok: {
        providerId: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-4-20250514',
        apiKey: 'fixture-key',
        rememberKeyLocally: false,
      },
      system: 'fallback',
      cacheBlocks: buildCacheBlocks({ engineDsl: 'ENGINE_DSL', turnDelta: 'DELTA' }),
      reasoningEffort: 'low',
      userPrompt: 'Make intro',
      onPartialJson: (val) => partials.push(val),
    });

    expect(result.ok).toBe(true);
    expect(result.cachedPromptTokens).toBe(850);
    expect(partials.length).toBeGreaterThanOrEqual(1);
    expect(partials.at(-1)).toEqual({ scene: 'intro', beats: [{ id: 'b1' }] });

    const reqBody = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]!.body));
    expect(reqBody.systemBlocks).toEqual([
      { text: 'ENGINE_DSL', cacheControl: true },
      { text: 'DELTA' },
    ]);
    expect(reqBody.reasoningEffort).toBe('low');
  });
});
