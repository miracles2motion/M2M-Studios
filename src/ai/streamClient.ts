import type { ByokConfig } from '../store/studioStore';
import type { DiscoveredModel } from '../types/motionDoc';
import { lowerCacheForProvider, type PromptCacheBlock } from './cachePolicy';
import { markEndpointTextOnly, resolveModelVision } from './modelCapabilityCatalog';
import { classifyProviderError, isVisionInputRejection } from './providerErrors';
import { normalizeVisionImageDataUrl } from './visionNormalize';
import { parsePartialJson } from './partialJsonStream';

export const PROVIDER_WAIT_BUDGET = { firstProgressMs: 90_000, idleMs: 90_000, totalMs: 240_000 } as const;

export interface StreamOpenUIOptions {
  byok: ByokConfig;
  /** H8: strict structured-output contract for THIS call only (judge verdicts).
   * When set, the request carries the provider-native strict payload; the
   * caller is responsible for falling back on rejection (see
   * structuredOutput.ts noteStructuredOutputRejected). */
  structuredContract?: import('./structuredOutput').StructuredOutputContract;
  /** Native object mode for Build; the schema stays permissive so editable layer fields are not lost. */
  jsonMode?: boolean;
  /** Outcome annotation: 'structured' when the contract was sent and accepted. */
  structuredMode?: 'structured' | 'prompted-fallback';
  system: string;
  userPrompt: string;
  imageDataUrl?: string;
  /** Discovered provider metadata for non-catalog model IDs; never inferred from a manual toggle. */
  visionCapability?: Pick<DiscoveredModel, 'supportsVision' | 'visionSource'>;
  cacheBlocks?: PromptCacheBlock[];
  reasoningEffort?: 'low' | 'medium' | 'high';
  supportsReasoning?: boolean | null;
  temperature?: number;
  maxOutputTokens?: number | null;
  timeoutMs?: number;
  firstProgressTimeoutMs?: number;
  idleTimeoutMs?: number;
  signal?: AbortSignal;
  onText?: (accumulatedText: string) => void;
  onReasoning?: (totalReasoningChars: number) => void;
  onProgress?: (elapsedMs: number) => void;
  onPartialJson?: (parsed: unknown) => void;
}

export interface StreamOpenUIOutcome {
  ok: boolean;
  httpStatus: number | null;
  rawText: string;
  ttftMs: number | null;
  totalMs: number;
  streamChunks: number;
  aborted: boolean;
  completed: boolean;
  finishReason?: string;
  requestId: string;
  promptTokens?: number;
  completionTokens?: number;
  cachedPromptTokens?: number;
  reasoningCharsStripped: number;
  /** H8 evidence: which output contract this call actually used. */
  structuredMode?: 'structured' | 'prompted-fallback' | 'none';
  structuredContractName?: string;
  retryable?: boolean;
  isContextOverflow?: boolean;
  retryAfterMs?: number;
  /** Instrumentation-only: proxy census attached to the final done event. */
  proxyDebug?: Record<string, unknown>;
  /** Instrumentation-only request census (set by the caller; never alters behavior). */
  requestedMaxOutputTokens?: number | null;
  reasoningEffort?: string;
  userPromptChars?: number;
  transport?: 'proxy' | 'local-direct';
  error?: { code: string; message: string; upstreamBody?: string };
}

function openAiContentParts(content: unknown): { text: string; reasoning: string } {
  if (typeof content === 'string') return { text: content, reasoning: '' };
  if (!Array.isArray(content)) return { text: '', reasoning: '' };
  let text = ''; let reasoning = '';
  for (const part of content) {
    if (typeof part === 'string') { text += part; continue; }
    if (!part || typeof part !== 'object') continue;
    const value = typeof part.text === 'string' ? part.text : typeof part.text?.value === 'string' ? part.text.value : typeof part.content === 'string' ? part.content : '';
    if (part.type === 'reasoning' || part.type === 'thinking') reasoning += value;
    else if (part.type === 'text' || part.type === 'output_text' || part.type === 'input_text' || (!part.type && value)) text += value;
  }
  return { text, reasoning };
}

export async function streamByokOpenUI(opts: StreamOpenUIOptions): Promise<StreamOpenUIOutcome> {
  const started = performance.now();
  const requestId = crypto.randomUUID();
  if (opts.imageDataUrl && !resolveModelVision(opts.byok.providerId, opts.byok.model, opts.byok.visionPreference, opts.visionCapability, opts.byok.baseUrl).allowed) {
    return { ok: false, httpStatus: null, rawText: '', ttftMs: null, totalMs: 0, streamChunks: 0, aborted: false, completed: false, requestId, reasoningCharsStripped: 0, retryable: false, error: { code: 'vision_not_supported', message: `Image input is unavailable for ${opts.byok.model || 'the selected model'}. Select a vision model or refresh provider metadata in BYOK Vault. No image was sent.` } };
  }
  const root = opts.byok.baseUrl.trim().replace(/\/+$/, '');
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(root);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (opts.signal?.aborted) controller.abort();
  else opts.signal?.addEventListener('abort', abort, { once: true });
  const totalBudget = Math.max(1, Math.min(270_000, opts.timeoutMs ?? PROVIDER_WAIT_BUDGET.totalMs));
  const firstBudget = Math.max(1, Math.min(totalBudget, opts.firstProgressTimeoutMs ?? PROVIDER_WAIT_BUDGET.firstProgressMs));
  const idleBudget = Math.max(1, Math.min(totalBudget, opts.idleTimeoutMs ?? PROVIDER_WAIT_BUDGET.idleMs));
  let lastProgress = started;
  let providerProgress = false;
  let timeoutCode = '';
  let accumulated = '';
  let ttftMs: number | null = null;
  let httpStatus: number | null = null;
  let streamChunks = 0;
  let reasoningCharsStripped = 0;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  let cachedPromptTokens: number | undefined;
  let proxyDebug: Record<string, unknown> | undefined;
  let finishReason: string | undefined;
  let completed = false;
  let upstreamError: StreamOpenUIOutcome['error'];
  let retryable: boolean | undefined;
  let isContextOverflow: boolean | undefined;
  let retryAfterMs: number | undefined;
  let lastPartialParseAt = 0;
  let lastPartialParseLen = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const abortable = <T,>(operation: Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    const cancelled = () => { void reader?.cancel().catch(() => undefined); reject(new DOMException('Cancelled', 'AbortError')); };
    if (controller.signal.aborted) { operation.catch(() => undefined); cancelled(); return; }
    controller.signal.addEventListener('abort', cancelled, { once: true });
    operation.then((value) => { controller.signal.removeEventListener('abort', cancelled); resolve(value); }, (error) => { controller.signal.removeEventListener('abort', cancelled); reject(error); });
  });
  const timer = setInterval(() => {
    const now = performance.now();
    opts.onProgress?.(Math.round(now - started));
    if (now - started >= totalBudget) timeoutCode = 'overall_timeout';
    else if (!providerProgress && now - started >= firstBudget) timeoutCode = 'first_progress_timeout';
    else if (providerProgress && now - lastProgress >= idleBudget) timeoutCode = 'idle_timeout';
    if (timeoutCode) controller.abort();
  }, Math.min(1000, totalBudget, firstBudget, idleBudget));

  const progress = () => { providerProgress = true; lastProgress = performance.now(); };
  const maybeEmitPartialJson = (force = false) => {
    if (!opts.onPartialJson || !accumulated) return;
    const now = performance.now();
    if (!force && now - lastPartialParseAt < 60 && accumulated.length - lastPartialParseLen < 120) {
      return;
    }
    lastPartialParseAt = now;
    lastPartialParseLen = accumulated.length;
    const parsed = parsePartialJson(accumulated);
    if (parsed.ok) {
      opts.onPartialJson(parsed.value);
    }
  };
  const append = (text: unknown) => {
    if (typeof text !== 'string' || !text) return;
    progress();
    if (ttftMs === null) ttftMs = Math.round(performance.now() - started);
    accumulated += text; streamChunks++;
    if (accumulated.length > 1000000) { upstreamError = { code: 'output_too_large', message: 'The provider response exceeded the 1 MB text budget. No partial action was applied.' }; throw new Error(upstreamError.message); }
    opts.onText?.(accumulated);
    maybeEmitPartialJson(false);
  };
  const reasoning = (chars: number) => { progress(); reasoningCharsStripped += chars; opts.onReasoning?.(reasoningCharsStripped); };
  const consume = (item: Record<string, any>) => {
    if (item.type === 'heartbeat') return;
    if (item.type === 'delta') append(item.text);
    if (item.type === 'reasoning' && typeof item.chars === 'number') reasoning(item.chars);
    if (item.type === 'done') { completed = item.completed !== false; finishReason = item.finishReason ?? finishReason; if (item.proxyDebug && typeof item.proxyDebug === 'object') proxyDebug = item.proxyDebug as Record<string, unknown>; }
    if (item.type === 'content_block_delta') {
      if (item.delta?.type === 'text_delta') append(item.delta.text);
      if (item.delta?.type === 'input_json_delta') append(item.delta.partial_json);
      if (item.delta?.type === 'thinking_delta' && typeof item.delta.thinking === 'string') reasoning(item.delta.thinking.length);
    }
    if (item.type === 'message_start' && item.message?.usage) {
      promptTokens = item.message.usage.input_tokens ?? promptTokens;
      cachedPromptTokens = item.message.usage.cache_read_input_tokens ?? cachedPromptTokens;
    }
    if (item.type === 'message_delta') {
      completionTokens = item.usage?.output_tokens ?? completionTokens;
      if (item.delta?.stop_reason) finishReason = item.delta.stop_reason;
    }
    if (item.type === 'message_stop') completed = true;
    if (item.type === 'usage') {
      promptTokens = item.promptTokens ?? promptTokens;
      completionTokens = item.completionTokens ?? completionTokens;
      cachedPromptTokens = item.cachedPromptTokens ?? cachedPromptTokens;
      if (item.proxyDebug && typeof item.proxyDebug === 'object') proxyDebug = item.proxyDebug as Record<string, unknown>;
    }
    if (item.type === 'error' || item.error) {
      const code = String(item.code ?? item.error?.code ?? item.error?.type ?? (typeof item.error === 'string' ? item.error : 'provider_stream_error'));
      const message = String(item.message ?? item.error?.message ?? (typeof item.error === 'string' ? item.error : 'The provider returned a stream error.'));
      const status = typeof item.status === 'number' ? item.status : typeof item.error?.status === 'number' ? item.error.status : httpStatus;
      const classified = classifyProviderError({ status, code, bodyText: message });
      if (opts.imageDataUrl && isVisionInputRejection({ status, code, bodyText: message })) markEndpointTextOnly(opts.byok.providerId, opts.byok.model, opts.byok.baseUrl);
      retryable = opts.imageDataUrl && isVisionInputRejection({ status, code, bodyText: message }) ? false : classified.retryable;
      isContextOverflow = classified.isContextOverflow;
      retryAfterMs = classified.retryAfterMs;
      upstreamError = { code, message };
      throw new Error(upstreamError.message);
    }
    const choice = item.choices?.[0];
    if (choice?.delta?.reasoning_content) reasoning(String(choice.delta.reasoning_content).length);
    if (choice?.delta?.reasoning) reasoning(String(choice.delta.reasoning).length);
    const deltaContent = openAiContentParts(choice?.delta?.content);
    if (deltaContent.reasoning) reasoning(deltaContent.reasoning.length);
    append(deltaContent.text);
    const content = openAiContentParts(choice?.message?.content);
    if (content.reasoning) reasoning(content.reasoning.length);
    append(content.text);
    if (choice?.finish_reason) { completed = true; finishReason = choice.finish_reason; }
    if (item.usage) {
      promptTokens = item.usage.prompt_tokens ?? item.usage.input_tokens ?? promptTokens;
      completionTokens = item.usage.completion_tokens ?? item.usage.output_tokens ?? completionTokens;
      cachedPromptTokens =
        item.usage.prompt_tokens_details?.cached_tokens ??
        item.usage.cache_read_input_tokens ??
        item.usage.prompt_cache_hit_tokens ??
        cachedPromptTokens;
    }
    if (item.usageMetadata) {
      promptTokens = item.usageMetadata.promptTokenCount ?? promptTokens;
      completionTokens = item.usageMetadata.candidatesTokenCount ?? completionTokens;
      cachedPromptTokens = item.usageMetadata.cachedContentTokenCount ?? cachedPromptTokens;
    }
    if (Array.isArray(item.content)) for (const part of item.content) if (part.type === 'text') append(part.text);
    if (item.stop_reason) { completed = true; finishReason = item.stop_reason; }
    const candidate = item.candidates?.[0];
    for (const part of candidate?.content?.parts ?? []) part.thought ? reasoning(String(part.text ?? '').length) : append(part.text);
    if (candidate?.finishReason) { completed = true; finishReason = candidate.finishReason; }
  };
  const event = (block: string) => {
    const lines = block.split(/\r?\n/);
    const eventName = lines.find((line) => line.startsWith('event:'))?.slice(6).trim();
    const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n').trim();
    if (!data) return;
    if (data === '[DONE]') { completed = true; return; }
    let item: Record<string, any>;
    try { item = JSON.parse(data); } catch { return; }
    if (eventName === 'error' && !item.type && !item.error) item.type = 'error';
    consume(item);
  };

  try {
    if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const normalizedImageUrl = opts.imageDataUrl
      ? (await normalizeVisionImageDataUrl(opts.imageDataUrl)).dataUrl
      : undefined;
    const loweredCache =
      opts.cacheBlocks && opts.cacheBlocks.length > 0
        ? lowerCacheForProvider(opts.byok.providerId, opts.byok.model, opts.cacheBlocks)
        : undefined;
    const effectiveSystem = loweredCache?.systemText || opts.system;
    const reasoningEffort = opts.reasoningEffort ?? opts.byok.reasoningEffort;

    const content = normalizedImageUrl
      ? [{ type: 'image_url', image_url: { url: normalizedImageUrl } }, { type: 'text', text: opts.userPrompt }]
      : opts.userPrompt;
    const response = await abortable(fetch(local ? `${/\/v\d+$/.test(root) ? root : `${root}/v1`}/chat/completions` : '/api/ai/stream', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(opts.byok.apiKey.trim() ? local ? { Authorization: `Bearer ${opts.byok.apiKey.trim()}` } : { 'x-m2m-key': opts.byok.apiKey.trim() } : {}) },
      body: JSON.stringify(local ? { model: opts.byok.model, messages: [...(effectiveSystem ? [{ role: 'system', content: effectiveSystem }] : []), { role: 'user', content }], ...(opts.temperature === undefined ? {} : { temperature: opts.temperature }), ...(reasoningEffort && opts.supportsReasoning !== false && (opts.supportsReasoning === true || /(?:^|\/)(?:o\d|gpt-5)/i.test(opts.byok.model)) ? { reasoning_effort: reasoningEffort } : {}), ...(typeof opts.maxOutputTokens === 'number' ? { max_tokens: opts.maxOutputTokens } : {}), stream: true, ...(opts.structuredContract ? structuredDirectExtras(opts) : opts.jsonMode ? jsonModeDirectExtras(opts) : {}) }
        : {
            requestId,
            providerId: opts.byok.providerId,
            baseUrl: root,
            model: opts.byok.model,
            system: effectiveSystem,
            ...(loweredCache?.proxySystemBlocks ? { systemBlocks: loweredCache.proxySystemBlocks } : {}),
            ...(reasoningEffort ? { reasoningEffort } : {}),
            ...(typeof opts.supportsReasoning === 'boolean' ? { supportsReasoning: opts.supportsReasoning } : {}),
            userPrompt: opts.userPrompt,
            imageDataUrl: normalizedImageUrl,
            temperature: opts.temperature,
            ...(typeof opts.maxOutputTokens === 'number' ? { max_tokens: opts.maxOutputTokens } : {}),
            ...(opts.jsonMode ? { jsonMode: true } : {}),
            ...(opts.structuredContract ? { structuredContract: { name: opts.structuredContract.name, description: opts.structuredContract.description, schema: opts.structuredContract.schema } } : {}),
          }),
    }));
    httpStatus = response.status;
    if (!response.ok) {
      const body = await abortable(response.text());
      let detail: Record<string, any> = {};
      try { detail = JSON.parse(body); } catch { /* Preserve a bounded diagnostic, never request credentials. */ }
      const nested = detail.error && typeof detail.error === 'object' ? detail.error : {};
      const wireCode = detail.fault ?? detail.code ?? nested.code ?? nested.type;
      const wireMessage = String(detail.detail ?? detail.message ?? nested.message ?? (typeof detail.error === 'string' ? detail.error : body.slice(0, 800)));
      const classified = classifyProviderError({
        status: response.status,
        code: typeof wireCode === 'string' || typeof wireCode === 'number' ? wireCode : undefined,
        bodyText: wireMessage,
        retryAfterHeader: response.headers.get('retry-after'),
      });
      const rejectedVision = Boolean(opts.imageDataUrl && isVisionInputRejection({ status: response.status, code: wireCode, bodyText: wireMessage }));
      if (rejectedVision) markEndpointTextOnly(opts.byok.providerId, opts.byok.model, opts.byok.baseUrl);
      retryable = rejectedVision ? false : classified.retryable;
      isContextOverflow = classified.isContextOverflow;
      retryAfterMs =
        typeof detail.retryAfterMs === 'number' ? detail.retryAfterMs : classified.retryAfterMs;
      upstreamError = {
        code: String(wireCode ?? classified.fault ?? `HTTP_${response.status}`),
        message: wireMessage.slice(0, 800) || classified.userMessage,
      };
      throw new Error(upstreamError.message);
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) { const body = await abortable(response.json()); if (Array.isArray(body)) body.forEach(consume); else consume(body); completed = true; }
    else {
      if (!response.body) throw new Error('The provider returned no response body.');
      reader = response.body.getReader();
      const decoder = new TextDecoder(); let buffer = '';
      while (true) {
        const next = await abortable(reader.read());
        if (next.done) break;
        buffer += decoder.decode(next.value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/); buffer = blocks.pop() ?? '';
        for (const block of blocks) event(block);
      }
      buffer += decoder.decode();
      if (buffer.trim()) event(buffer);
    }
    if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    maybeEmitPartialJson(true);
    const truncated = /^(length|max_tokens|max_output_tokens|MAX_TOKENS)$/i.test(finishReason ?? '');
    const blocked = /content_filter|safety|blocked|refusal|recitation|prohibited_content|\bspii\b|blocklist|model_armor/i.test(finishReason ?? '');
    const error = truncated ? { code: 'output_truncated', message: 'The provider reached its output limit. The partial response was not applied.' }
      : blocked ? { code: 'provider_blocked', message: 'The provider did not complete this response. No changes were applied.' }
      : !completed ? { code: 'incomplete_stream', message: 'The provider stream ended without a completion marker. No partial changes were applied.' }
      : !accumulated.trim() ? { code: 'empty_stream', message: 'The provider completed without visible response text.' } : undefined;
    if (error && retryable === undefined) retryable = classifyProviderError({ status: httpStatus, code: error.code, bodyText: error.message }).retryable;
    return {
      ok: !error,
      httpStatus,
      rawText: accumulated,
      ttftMs,
      totalMs: Math.round(performance.now() - started),
      streamChunks,
      aborted: false,
      completed,
      finishReason,
      requestId,
      promptTokens,
      completionTokens,
      cachedPromptTokens,
      reasoningCharsStripped,
      retryable,
      isContextOverflow,
      retryAfterMs,
      error,
      proxyDebug,
      structuredMode: opts.structuredContract || opts.jsonMode ? 'structured' : 'none',
      structuredContractName: opts.structuredContract?.name,
    };
  } catch (error) {
    const cancelled = controller.signal.aborted && !timeoutCode && !upstreamError;
    return {
      ok: false,
      httpStatus,
      rawText: accumulated,
      ttftMs,
      totalMs: Math.round(performance.now() - started),
      streamChunks,
      aborted: cancelled,
      completed: false,
      finishReason,
      requestId,
      promptTokens,
      completionTokens,
      cachedPromptTokens,
      reasoningCharsStripped,
      retryable,
      isContextOverflow,
      retryAfterMs,
      proxyDebug,
      structuredMode: opts.structuredContract || opts.jsonMode ? 'structured' : 'none',
      structuredContractName: opts.structuredContract?.name,
      error: upstreamError ?? (cancelled ? undefined : timeoutCode ? { code: timeoutCode, message: `The provider exceeded the ${timeoutCode === 'overall_timeout' ? 'overall deployment' : timeoutCode === 'idle_timeout' ? 'idle progress' : 'initial progress'} budget. The response was cancelled without applying partial changes.` } : { code: 'stream_exception', message: error instanceof Error ? error.message : 'The stream was interrupted.' }),
    };
  } finally {
    clearInterval(timer); opts.signal?.removeEventListener('abort', abort);
    if (controller.signal.aborted || upstreamError) void reader?.cancel().catch(() => undefined);
    try { reader?.releaseLock(); } catch { /* Pending cancellation owns the reader until it settles. */ }
  }
}

/** H8 direct-endpoint extras: OpenAI json_schema, Anthropic forced tool, Gemini mime/schema.
 * Anthropic tool calls arrive as tool_use blocks; the consume() path appends
 * their input_json_delta text via the `content` array branch, so the verdict
 * JSON still lands in rawText for parseJudgeVerdict's tolerant ladder. */
function jsonModeDirectExtras(opts: StreamOpenUIOptions): Record<string, unknown> {
  const model = opts.byok.model.toLowerCase();
  if (opts.byok.providerId === 'anthropic' || /api\.anthropic\.com/i.test(opts.byok.baseUrl) || /^claude-/i.test(model.split('/').pop() ?? '')) return {};
  if (opts.byok.providerId === 'gemini' || /generativelanguage\.googleapis\.com/i.test(opts.byok.baseUrl) || /^gemini-/i.test(model.split('/').pop() ?? '')) return { generationConfig: { responseMimeType: 'application/json' } };
  return { response_format: { type: 'json_object' } };
}

function structuredDirectExtras(opts: StreamOpenUIOptions): Record<string, unknown> {
  const c = opts.structuredContract!;
  const provider = opts.byok.providerId;
  const model = opts.byok.model;
  const isAnthropic = provider === 'anthropic' || /api\.anthropic\.com/i.test(opts.byok.baseUrl) || /^claude-/i.test(model.replace(/^models\//i, '').split('/').pop() ?? '');
  if (isAnthropic) {
    return {
      tools: [{ name: c.name, description: c.description ?? 'Return the structured result.', input_schema: c.schema }],
      tool_choice: { type: 'tool', name: c.name },
    };
  }
  const isGemini = provider === 'gemini' || /generativelanguage\.googleapis\.com/i.test(opts.byok.baseUrl) || /^gemini-/i.test(model.replace(/^models\//i, '').split('/').pop() ?? '');
  if (isGemini) {
    return { generationConfig: { responseMimeType: 'application/json', responseSchema: c.schema } };
  }
  return {
    response_format: {
      type: 'json_schema',
      json_schema: { name: c.name, description: c.description, strict: true, schema: c.schema },
    },
  };
}
