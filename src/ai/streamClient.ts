import type { ByokConfig } from '../store/studioStore';

export interface StreamOpenUIOptions {
  byok: ByokConfig;
  system: string;
  userPrompt: string;
  imageDataUrl?: string;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onText?: (accumulatedText: string) => void;
  onReasoning?: (totalReasoningChars: number) => void;
}

export interface StreamOpenUIOutcome {
  ok: boolean;
  httpStatus: number | null;
  rawText: string;
  ttftMs: number | null;
  totalMs: number;
  streamChunks: number;
  aborted: boolean;
  promptTokens?: number;
  completionTokens?: number;
  reasoningCharsStripped: number;
  error?: {
    code: string;
    message: string;
    upstreamBody?: string;
  };
}

/**
 * Streams OpenUI Lang tokens across all 12 BYOK providers:
 *  - Cloud HTTPS endpoints -> normalized `/api/ai/stream` SSE proxy
 *  - Local `localhost` / `127.0.0.1` endpoints -> direct OpenAI-compatible SSE fetch
 */
export async function streamByokOpenUI(opts: StreamOpenUIOptions): Promise<StreamOpenUIOutcome> {
  const started = performance.now();
  const trimmedUrl = opts.byok.baseUrl.trim().replace(/\/+$/, '');
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmedUrl);

  let ttftMs: number | null = null;
  let streamChunks = 0;
  let accumulated = '';
  let reasoningCharsStripped = 0;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  const requestController = new AbortController();
  let timedOut = false;
  const forwardAbort = () => requestController.abort();
  opts.signal?.addEventListener('abort', forwardAbort, { once: true });
  const timeoutMs = Math.max(5_000, Math.min(90_000, opts.timeoutMs ?? 45_000));
  const timeoutId = setTimeout(() => { timedOut = true; requestController.abort(); }, timeoutMs);

  try {
    let res: Response;

    if (isLocal) {
      const chatUrl = /\/v\d+$/.test(trimmedUrl)
        ? `${trimmedUrl}/chat/completions`
        : `${trimmedUrl}/v1/chat/completions`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (opts.byok.apiKey.trim()) {
        headers.Authorization = `Bearer ${opts.byok.apiKey.trim()}`;
      }
      const userContent = opts.imageDataUrl
        ? [
            { type: 'image_url', image_url: { url: opts.imageDataUrl } },
            { type: 'text', text: opts.userPrompt },
          ]
        : opts.userPrompt;

      res = await fetch(chatUrl, {
        method: 'POST',
        headers,
        signal: requestController.signal,
        body: JSON.stringify({
          model: opts.byok.model,
          messages: [
            ...(opts.system ? [{ role: 'system', content: opts.system }] : []),
            { role: 'user', content: userContent },
          ],
          temperature: opts.temperature ?? 0.3,
          stream: true,
        }),
      });
    } else {
      res = await fetch('/api/ai/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(opts.byok.apiKey.trim() ? { 'x-m2m-key': opts.byok.apiKey.trim() } : {}),
        },
        signal: requestController.signal,
        body: JSON.stringify({
          providerId: opts.byok.providerId,
          baseUrl: trimmedUrl,
          model: opts.byok.model,
          system: opts.system,
          userPrompt: opts.userPrompt,
          imageDataUrl: opts.imageDataUrl,
          temperature: opts.temperature ?? 0.3,
        }),
      });
    }

    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => '');
      let detail = errBody;
      let code = `HTTP_${res.status}`;
      try {
        const parsed = JSON.parse(errBody) as { code?: string; fault?: string; detail?: string };
        code = String(parsed.fault || parsed.code || code);
        detail = String(parsed.detail || errBody);
      } catch {
        // Keep raw body snippet
      }
      return {
        ok: false,
        httpStatus: res.status,
        rawText: accumulated,
        ttftMs,
        totalMs: Math.round(performance.now() - started),
        streamChunks,
        aborted: false,
        reasoningCharsStripped,
        error: {
          code,
          message: detail.slice(0, 400) || `HTTP ${res.status} error from provider.`,
          upstreamBody: errBody.slice(0, 500),
        },
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handleSseLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(payload) as Record<string, unknown>;
      } catch {
        return;
      }

      if (isLocal) {
        const choices = parsed.choices as Array<{ delta?: { content?: string; reasoning_content?: string } }> | undefined;
        const delta = choices?.[0]?.delta;
        if (delta?.reasoning_content) {
          reasoningCharsStripped += delta.reasoning_content.length;
          opts.onReasoning?.(reasoningCharsStripped);
        }
        if (delta?.content) {
          if (ttftMs === null) ttftMs = Math.round(performance.now() - started);
          streamChunks++;
          accumulated += delta.content;
          opts.onText?.(accumulated);
        }
        return;
      }

      // Normalized `/api/ai/stream` events
      if (parsed.type === 'delta' && typeof parsed.text === 'string') {
        if (ttftMs === null) ttftMs = Math.round(performance.now() - started);
        streamChunks++;
        accumulated += parsed.text;
        opts.onText?.(accumulated);
      } else if (parsed.type === 'reasoning' && typeof parsed.chars === 'number') {
        reasoningCharsStripped += parsed.chars;
        opts.onReasoning?.(reasoningCharsStripped);
      } else if (parsed.type === 'usage') {
        if (typeof parsed.promptTokens === 'number') promptTokens = parsed.promptTokens;
        if (typeof parsed.completionTokens === 'number') completionTokens = parsed.completionTokens;
      } else if (parsed.type === 'error') {
        throw new Error(String(parsed.message || 'Upstream stream error'));
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const l of lines) {
        handleSseLine(l);
      }
    }
    if (buffer.trim()) {
      handleSseLine(buffer);
    }

    return {
      ok: accumulated.trim().length > 0,
      httpStatus: res.status,
      rawText: accumulated,
      ttftMs,
      totalMs: Math.round(performance.now() - started),
      streamChunks,
      aborted: false,
      promptTokens,
      completionTokens,
      reasoningCharsStripped,
      error:
        accumulated.trim().length === 0
          ? { code: 'empty_stream', message: 'Model stream completed without emitting text.' }
          : undefined,
    };
  } catch (err) {
    const isAbort =
      (err instanceof DOMException && err.name === 'AbortError') || requestController.signal.aborted;
    return {
      ok: false,
      httpStatus: null,
      rawText: accumulated,
      ttftMs,
      totalMs: Math.round(performance.now() - started),
      streamChunks,
      aborted: isAbort && !timedOut,
      promptTokens,
      completionTokens,
      reasoningCharsStripped,
      error: timedOut
        ? { code: 'stream_timeout', message: `The Co-Director exceeded ${Math.round(timeoutMs / 1000)} seconds and was stopped safely.` }
        : isAbort
        ? undefined
        : {
            code: 'stream_exception',
            message: err instanceof Error ? err.message : 'Streaming connection interrupted.',
          },
    };
  } finally {
    clearTimeout(timeoutId);
    opts.signal?.removeEventListener('abort', forwardAbort);
  }
}
