import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROVIDER_WAIT_BUDGET, streamByokOpenUI } from '../ai/streamClient';
// @ts-expect-error Plain ESM serverless handler shares implementation with the dev proxy.
import { handleAiProxy } from '../../api/ai/[...path].js';

const byok = { providerId: 'meta-ai', baseUrl: 'https://api.meta.ai/v1', model: 'transport-fixture', apiKey: 'fixture-not-a-real-key', rememberKeyLocally: false };
const options = { byok, system: 'Use the requested creative direction.', userPrompt: 'A fixture request.' };
const encode = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const sse = (text: string) => new Response(text, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Progress-aware provider client', () => {
  it('accepts normalized SSE only after a completion marker', async () => {
    vi.mocked(fetch).mockResolvedValue(sse(encode({ type: 'delta', text: 'Complete answer' }) + encode({ type: 'done', finishReason: 'stop' })));
    const result = await streamByokOpenUI(options);
    expect(result.ok).toBe(true); expect(result.completed).toBe(true); expect(result.finishReason).toBe('stop'); expect(result.requestId).toBeTruthy(); expect(result.rawText).toBe('Complete answer');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('does not call a useful JSON completion an empty stream', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'Useful JSON reply' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 4 } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const result = await streamByokOpenUI(options);
    expect(result.ok).toBe(true); expect(result.rawText).toBe('Useful JSON reply'); expect(result.promptTokens).toBe(12); expect(result.completionTokens).toBe(4);
  });
  it('supports ordinary Anthropic and Gemini JSON bodies', async () => {
    for (const body of [{ content: [{ type: 'text', text: 'Anthropic fixture' }], stop_reason: 'end_turn' }, { candidates: [{ content: { parts: [{ text: 'Gemini fixture' }] }, finishReason: 'STOP' }] }]) {
      vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
      expect((await streamByokOpenUI(options)).ok).toBe(true);
    }
  });
  it('rejects truncation, policy blocks and completion-free EOF without treating partial text as success', async () => {
    for (const [reason, code] of [['length', 'output_truncated'], ['MAX_TOKENS', 'output_truncated'], ['content_filter', 'provider_blocked'], ['SAFETY', 'provider_blocked']] as const) {
      vi.mocked(fetch).mockResolvedValue(sse(encode({ type: 'delta', text: 'Incomplete artifact' }) + encode({ type: 'done', finishReason: reason })));
      const result = await streamByokOpenUI(options); expect(result.ok).toBe(false); expect(result.error?.code).toBe(code); expect(result.rawText).toContain('Incomplete');
    }
    vi.mocked(fetch).mockResolvedValue(sse(encode({ type: 'delta', text: 'No finish marker' })));
    expect((await streamByokOpenUI(options)).error?.code).toBe('incomplete_stream');
  });
  it('preserves upstream error codes and HTTP status instead of reducing them to a generic exception', async () => {
    vi.mocked(fetch).mockResolvedValue(sse(encode({ type: 'error', code: 'context_length_exceeded', message: 'Context exceeds the model budget.' })));
    const result = await streamByokOpenUI(options); expect(result.httpStatus).toBe(200); expect(result.error?.code).toBe('context_length_exceeded');
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ fault: 'provider_rate_limited', detail: 'Try later.' }), { status: 429 }));
    const failed = await streamByokOpenUI(options); expect(failed.httpStatus).toBe(429); expect(failed.error?.code).toBe('provider_rate_limited');
  });
  it('accepts CRLF and multiline SSE JSON as complete events', async () => {
    vi.mocked(fetch).mockResolvedValue(sse('data: {"type":"delta",\r\ndata: "text":"Joined event"}\r\n\r\ndata: {"type":"done"}\r\n\r\n'));
    const result = await streamByokOpenUI(options); expect(result.ok).toBe(true); expect(result.rawText).toBe('Joined event');
  });
  it('waits beyond fifteen seconds and recognizes actual reasoning progress without forcing it off', async () => {
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    vi.mocked(fetch).mockResolvedValue(new Response(new ReadableStream<Uint8Array>({ start(controller) { feed = controller; } }), { headers: { 'Content-Type': 'text/event-stream' } }));
    const reasoning = vi.fn(); const pending = streamByokOpenUI({ ...options, onReasoning: reasoning });
    await vi.advanceTimersByTimeAsync(16000);
    const request = vi.mocked(fetch).mock.calls[0][1]!; expect(request.signal?.aborted).toBe(false);
    feed.enqueue(new TextEncoder().encode(encode({ type: 'reasoning', chars: 300 })));
    await vi.advanceTimersByTimeAsync(80000); expect(request.signal?.aborted).toBe(false);
    feed.enqueue(new TextEncoder().encode(encode({ type: 'delta', text: 'Deliberate answer' }) + encode({ type: 'done' }))); feed.close();
    const result = await pending; expect(result.ok).toBe(true); expect(reasoning).toHaveBeenCalledWith(300);
    expect(String(request.body)).not.toMatch(/detailed thinking off|think faster|under 80 words/); expect(PROVIDER_WAIT_BUDGET.totalMs).toBeGreaterThan(90000);
  });
  it('keeps first-progress and idle deadlines bounded without mistaking heartbeats for model progress', async () => {
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    const make = () => new Response(new ReadableStream<Uint8Array>({ start(controller) { feed = controller; } }), { headers: { 'Content-Type': 'text/event-stream' } });
    vi.mocked(fetch).mockResolvedValue(make());
    const first = streamByokOpenUI({ ...options, firstProgressTimeoutMs: 5000, timeoutMs: 30000 });
    await vi.advanceTimersByTimeAsync(2000); feed.enqueue(new TextEncoder().encode(encode({ type: 'heartbeat' })));
    await vi.advanceTimersByTimeAsync(3000); expect((await first).error?.code).toBe('first_progress_timeout');
    vi.mocked(fetch).mockResolvedValue(make()); const idle = streamByokOpenUI({ ...options, idleTimeoutMs: 5000, timeoutMs: 30000 });
    await vi.advanceTimersByTimeAsync(0); feed.enqueue(new TextEncoder().encode(encode({ type: 'reasoning', chars: 1 })));
    await vi.advanceTimersByTimeAsync(5000); expect((await idle).error?.code).toBe('idle_timeout');
  });
  it('stops an uncooperative pending fetch at the total deadline', async () => {
    vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
    const pending = streamByokOpenUI({ ...options, timeoutMs: 5000 }); await vi.advanceTimersByTimeAsync(5000);
    const result = await pending; expect(result.ok).toBe(false); expect(result.error?.code).toBe('overall_timeout'); expect(vi.getTimerCount()).toBe(0);
  });
  it('does not start already-cancelled requests and cancels a partial response without success', async () => {
    const before = new AbortController(); before.abort();
    expect((await streamByokOpenUI({ ...options, signal: before.signal })).aborted).toBe(true); expect(fetch).not.toHaveBeenCalled();
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    vi.mocked(fetch).mockResolvedValue(new Response(new ReadableStream<Uint8Array>({ start(controller) { feed = controller; } }), { headers: { 'Content-Type': 'text/event-stream' } }));
    const controller = new AbortController(); const pending = streamByokOpenUI({ ...options, signal: controller.signal });
    await vi.advanceTimersByTimeAsync(0); feed.enqueue(new TextEncoder().encode(encode({ type: 'delta', text: 'Partial response' }))); await vi.advanceTimersByTimeAsync(0); controller.abort();
    const result = await pending; expect(result.aborted).toBe(true); expect(result.ok).toBe(false); expect(result.rawText).toBe('Partial response'); expect(vi.getTimerCount()).toBe(0);
  });
});

class ServerResponse extends EventEmitter {
  statusCode = 200; writableEnded = false; destroyed = false; headersSent = false; chunks: string[] = []; headers = new Map<string, unknown>();
  setHeader(name: string, value: unknown) { this.headers.set(name.toLowerCase(), value); }
  write(value: string) { this.headersSent = true; this.chunks.push(value); return true; }
  flushHeaders() { this.headersSent = true; }
  end(value?: string) { if (value) this.chunks.push(value); this.writableEnded = true; }
}
const request = (providerId = 'meta-ai') => Object.assign(new EventEmitter(), { method: 'POST', url: '/api/ai/stream', headers: { 'x-m2m-key': 'fixture-only-not-a-secret' }, body: { providerId, baseUrl: providerId === 'anthropic' ? 'https://api.anthropic.com/v1' : providerId === 'nvidia' ? 'https://integrate.api.nvidia.com/v1' : 'https://api.meta.ai/v1', model: providerId === 'nvidia' ? 'nemotron-fixture' : 'transport-fixture', system: 'Preserve creative freedom.', userPrompt: 'Fixture request', max_tokens: 2048 } });
const events = (res: ServerResponse) => res.chunks.join('').split('\n\n').filter((value) => value.startsWith('data:')).map((value) => JSON.parse(value.slice(5)));

describe('Serverless and local proxy use the same provider transport', () => {
  it('does not inject a forced thinking mode and forwards output budgets', async () => {
    vi.mocked(fetch).mockResolvedValue(sse('data: {"choices":[{"delta":{"content":"Answer"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
    const res = new ServerResponse(); await handleAiProxy(request('nvidia'), res);
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]!.body)); expect(body.max_tokens).toBe(2048); expect(body.messages[0].content).toBe('Preserve creative freedom.'); expect(events(res).at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });
  });
  it('reports unfinished upstream EOF as an error, not done', async () => {
    vi.mocked(fetch).mockResolvedValue(sse('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n'));
    const res = new ServerResponse(); await handleAiProxy(request(), res);
    expect(events(res).at(-1)).toMatchObject({ type: 'error', code: 'incomplete_stream' }); expect(events(res).some((event) => event.type === 'done')).toBe(false);
  });
  it('preserves an Anthropic token-limit reason even without a usage delta', async () => {
    vi.mocked(fetch).mockResolvedValue(sse('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Partial"}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\ndata: {"type":"message_stop"}\n\n'));
    const res = new ServerResponse(); await handleAiProxy(request('anthropic'), res); expect(events(res).at(-1)).toMatchObject({ type: 'done', finishReason: 'max_tokens' });
  });
  it('forwards non-stream JSON bodies and discovers provider capabilities without model-name guessing', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'JSON answer' } }] }), { headers: { 'Content-Type': 'application/json' } }));
    const res = new ServerResponse(); await handleAiProxy(request(), res); expect(JSON.parse(res.chunks.join('')).choices[0].message.content).toBe('JSON answer');
  });
  it('propagates client disconnect upstream and handles rejected connections without unhandled promises', async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(fetch).mockImplementation((_url, init) => new Promise((_resolve, reject) => { signal = init!.signal as AbortSignal; signal.addEventListener('abort', () => reject(new DOMException('Disconnected', 'AbortError')), { once: true }); }));
    const res = new ServerResponse(); const pending = handleAiProxy(request(), res); await vi.advanceTimersByTimeAsync(0); res.destroyed = true; res.emit('close'); await pending; expect(signal!.aborted).toBe(true);
    vi.mocked(fetch).mockRejectedValue(new Error('Upstream unavailable'));
    const failed = new ServerResponse(); await handleAiProxy(request(), failed); expect(failed.statusCode).toBe(502); expect(JSON.parse(failed.chunks.join('')).code).toBe('provider_connection_error');
  });
});
