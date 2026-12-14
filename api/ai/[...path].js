/**
 * M2M Studio — Stateless Multi-Provider BYOK Serverless Proxy (api/ai/[...path].js)
 *
 * Pure BYOK policy:
 *  - ZERO server/house API keys.
 *  - ZERO artificial usage caps, spend limits, or throttling on user keys.
 *  - Never logs Authorization / x-api-key headers.
 *  - Supports Meta AI (api.meta.ai), Meta Llama Official API (api.llama.com),
 *    Anthropic, Google Gemini, OpenAI, NVIDIA NIM, OpenRouter, Groq, and Mistral.
 */

import {
  STUDIO_VOICE_SERVER_MAP,
  synthesizeEdgeNeuralMp3,
  synthesizeWeilnetFallbackMp3,
} from './edgeNeuralTts.js';

const ALLOWED_UPSTREAM_HOSTS = new Set([
  'api.meta.ai',
  'api.llama.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
  'api.openai.com',
  'integrate.api.nvidia.com',
  'openrouter.ai',
  'api.groq.com',
  'api.mistral.ai',
  'api.x.ai',
  'api.deepseek.com',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.cerebras.ai',
  'api.sambanova.ai',
  'api.elevenlabs.io',
]);

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req, limitBytes = 8 * 1024 * 1024) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string' && req.body.length > 0) {
    return Promise.resolve(JSON.parse(req.body));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function normalizeOpenAiRoot(baseUrl) {
  const trimmed = String(baseUrl || 'https://api.meta.ai/v1').replace(/\/+$/, '');
  return /\/v\d+(\.\d+)?$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

function extractUserKey(req, body) {
  const headerKey =
    req.headers['x-m2m-key'] || req.headers['x-m2m-api-key'] || req.headers['x-api-key'];
  const val = Array.isArray(headerKey) ? headerKey[0] : headerKey;
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (body && typeof body.apiKey === 'string' && body.apiKey.trim()) return body.apiKey.trim();
  return '';
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return undefined;
  const trimmed = String(headerVal).trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(120000, Math.max(250, Math.round(seconds * 1000)));
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const delta = parsedDate - Date.now();
    if (delta > 0) return Math.min(120000, Math.max(250, Math.round(delta)));
  }
  return undefined;
}

function classifyFault(status, detailText = '') {
  const detail = String(detailText || '');
  if (
    status === 413 ||
    /context_length_exceeded|context_window_exceeded|context_budget_exceeded|context exceeds|exceeds.*model budget|maximum context length|prompt is too long|prompt_too_long|input is too long|input_too_long|exceeds the maximum number of tokens|exceeds the context window|context window.*(?:exceeded|limit|too large|full|maximum)|too many tokens|max_tokens_exceeded|max_prompt_tokens|token limit.*(?:exceeded|reached|maximum)|request_too_large|payload too large|reduce the length of the messages|resource_exhausted.*(?:token|context|prompt|input|length)/i.test(
      detail
    )
  ) {
    return 'context_overflow';
  }
  if (
    status === 402 ||
    /insufficient_quota|provider_quota_exhausted|quota_exhausted|exceeded your current quota|credit balance is too low|insufficient[_\s]+credits?|out of credits|insufficient[_\s]+balance|insufficient[_\s]+funds|billing[_\s]+hard[_\s]+limit|payment required/i.test(
      detail
    )
  ) {
    return 'provider_quota_exhausted';
  }
  if (status === 401 || status === 403 || /invalid_api_key|key_rejected|authentication_error|api key not valid|incorrect api key|permission_denied|invalid x-api-key/i.test(detail)) return 'key_rejected';
  if (
    status === 429 ||
    status === 529 ||
    (status < 500 && /rate_limit_exceeded|too many requests|overloaded_error|temporarily overloaded|capacity exceeded/i.test(detail))
  ) {
    return 'provider_rate_limited';
  }
  if (status >= 500 || /high demand|temporarily unavailable|service[_ ]unavailable|try again later|\bUNAVAILABLE\b/i.test(detail)) return 'provider_upstream_5xx';
  if (status === 404 || /model_not_found|model.*does not exist|unknown model/i.test(detail)) return 'model_not_found';
  if (/content_filter|content_filtered|content_policy_violation|safety_block|provider_blocked|blocked by safety/i.test(detail)) return 'content_filtered';
  return 'request_error';
}

function validateAllowedUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_UPSTREAM_HOSTS.has(parsed.hostname)) {
    throw new Error(`Upstream host '${parsed.hostname}' is not in the allowed HTTPS AI provider list.`);
  }
  return parsed.toString();
}

function resolveRoute(req) {
  const rawUrl = req.url || '/';
  const pathname = rawUrl.split('?')[0];
  return pathname.replace(/^\/api\/ai/, '') || '/';
}

function splitDataUrl(dataUrl) {
  const match = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function writeSseEvent(res, obj) {
  res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

function openAiContentParts(content) {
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

async function pipeNormalizedProviderSse(upstreamRes, res, dialect, signal, upstreamParams) {
  if ((upstreamRes.headers.get('content-type') || '').includes('application/json')) return sendJson(res, 200, await upstreamRes.json());
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'keep-alive');

  const reader = upstreamRes.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder();
  let buffer = '';
  let promptTokens;
  let completionTokens;
  let cachedPromptTokens;
  let cacheCreationTokens;
  let completed = false;
  let finishReason;
  let failed = false;
  // Instrumentation-only OpenAI-compat census (logging-only; never alters
  // behavior and never records keys, headers, or prompt text).
  let rawFinishReason;
  let rawUpstreamUsage;
  const deltaFieldCounts = {};
  res.flushHeaders?.();
  const heartbeat = setInterval(() => { if (!res.destroyed && !res.writableEnded) writeSseEvent(res, { type: 'heartbeat' }); }, 10000);

  const processLine = (rawLine, eventName = '') => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    if (payload === '[DONE]') { completed = true; return; }

    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (parsed.error || eventName === 'error') { failed = true; writeSseEvent(res, { type: 'error', code: parsed.error?.code ?? parsed.error?.type ?? parsed.code ?? parsed.type ?? 'provider_stream_error', message: parsed.error?.message ?? parsed.message ?? 'Provider stream error' }); return; }

    if (dialect === 'anthropic') {
      if (parsed.type === 'message_start' && parsed.message?.usage) {
        promptTokens = parsed.message.usage.input_tokens;
        cachedPromptTokens = parsed.message.usage.cache_read_input_tokens ?? cachedPromptTokens;
        cacheCreationTokens = parsed.message.usage.cache_creation_input_tokens ?? cacheCreationTokens;
      } else if (parsed.type === 'content_block_delta') {
        if (parsed.delta?.type === 'text_delta' && parsed.delta.text) {
          writeSseEvent(res, { type: 'delta', text: parsed.delta.text });
        } else if (parsed.delta?.type === 'input_json_delta' && parsed.delta.partial_json) {
          // H8 Anthropic forced-tool verdicts stream as tool input fragments;
          // forward them as text so the client accumulates the JSON payload.
          writeSseEvent(res, { type: 'delta', text: parsed.delta.partial_json });
        } else if (parsed.delta?.type === 'thinking_delta' && parsed.delta.thinking) {
          writeSseEvent(res, { type: 'reasoning', chars: String(parsed.delta.thinking).length });
        }
      } else if (parsed.type === 'message_delta') {
        completionTokens = parsed.usage?.output_tokens ?? completionTokens;
        if (parsed.delta?.stop_reason) finishReason = parsed.delta.stop_reason;
      } else if (parsed.type === 'message_stop') {
        completed = true;
      } else if (parsed.type === 'error') {
        failed = true;
        writeSseEvent(res, {
          type: 'error',
          code: parsed.error?.type ?? parsed.error?.code ?? parsed.code ?? 'anthropic_stream_error',
          message: parsed.error?.message ?? parsed.message ?? 'Anthropic stream error',
        });
      }
      return;
    }

    if (dialect === 'gemini') {
      if (parsed.usageMetadata) {
        promptTokens = parsed.usageMetadata.promptTokenCount ?? promptTokens;
        completionTokens = parsed.usageMetadata.candidatesTokenCount ?? completionTokens;
        cachedPromptTokens = parsed.usageMetadata.cachedContentTokenCount ?? cachedPromptTokens;
      }
      if (parsed.candidates?.[0]?.finishReason) { completed = true; finishReason = parsed.candidates[0].finishReason; }
      if (parsed.promptFeedback?.blockReason) { failed = true; writeSseEvent(res, { type: 'error', code: 'provider_blocked', message: String(parsed.promptFeedback.blockReason) }); }
      const parts = parsed.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        for (const pt of parts) {
          if (pt?.thought && pt?.text) {
            writeSseEvent(res, { type: 'reasoning', chars: String(pt.text).length });
          } else if (typeof pt?.text === 'string' && pt.text.length > 0) {
            writeSseEvent(res, { type: 'delta', text: pt.text });
          }
        }
      }
      return;
    }

    // OpenAI-compatible SSE (OpenAI, OpenRouter, Groq, Meta Llama, Meta AI, DeepSeek, xAI, NVIDIA NIM, Mistral)
    if (parsed.usage) {
      rawUpstreamUsage = parsed.usage;
      promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
      completionTokens = parsed.usage.completion_tokens ?? completionTokens;
      cachedPromptTokens =
        parsed.usage.prompt_tokens_details?.cached_tokens ??
        parsed.usage.prompt_cache_hit_tokens ??
        parsed.usage.cache_read_input_tokens ??
        cachedPromptTokens;
      cacheCreationTokens = parsed.usage.cache_creation_input_tokens ?? cacheCreationTokens;
    }
    const choice = parsed.choices?.[0];
    if (choice?.finish_reason) { completed = true; finishReason = choice.finish_reason; rawFinishReason = choice.finish_reason; }
    if (choice?.delta && typeof choice.delta === 'object') {
      for (const key of Object.keys(choice.delta)) deltaFieldCounts[key] = (deltaFieldCounts[key] ?? 0) + 1;
      const reasoning = choice.delta.reasoning_content || choice.delta.reasoning;
      if (typeof reasoning === 'string' && reasoning.length > 0) {
        writeSseEvent(res, { type: 'reasoning', chars: reasoning.length });
      }
      const content = openAiContentParts(choice.delta.content);
      if (content.text) writeSseEvent(res, { type: 'delta', text: content.text });
      if (content.reasoning) writeSseEvent(res, { type: 'reasoning', chars: content.reasoning.length });
    } else if (choice?.message?.content) {
      // Some OpenAI-compatible providers return a single message or content-part arrays.
      const content = openAiContentParts(choice.message.content);
      if (content.text) writeSseEvent(res, { type: 'delta', text: content.text });
      if (content.reasoning) writeSseEvent(res, { type: 'reasoning', chars: content.reasoning.length });
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const lines = block.split(/\r?\n/);
        const eventName = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() ?? '';
        const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
        if (data) processLine(`data: ${data}`, eventName);
      }
    }
    if (buffer.trim()) {
      const lines = buffer.split(/\r?\n/);
      const eventName = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() ?? '';
      const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
      if (data) processLine(`data: ${data}`, eventName);
    }
    if (
      promptTokens !== undefined ||
      completionTokens !== undefined ||
      cachedPromptTokens !== undefined ||
      cacheCreationTokens !== undefined
    ) {
      writeSseEvent(res, {
        type: 'usage',
        promptTokens,
        completionTokens,
        ...(cachedPromptTokens !== undefined ? { cachedPromptTokens } : {}),
        ...(cacheCreationTokens !== undefined ? { cacheCreationTokens } : {}),
      });
    }
    if (!failed && !res.destroyed) {
      const doneEvent = completed ? { type: 'done', finishReason } : { type: 'error', code: 'incomplete_stream', message: 'The upstream stream closed without a completion marker.' };
      // Instrumentation-only: attach the OpenAI-compat census to the final
      // client-visible done event, before the stream closes.
      if (completed && dialect === 'openai' && upstreamParams) {
        doneEvent.proxyDebug = {
          upstreamParams,
          deltaFieldCounts,
          rawFinishReason,
          rawUsage: {
            prompt_tokens: rawUpstreamUsage?.prompt_tokens,
            promptTokens,
            completion_tokens: rawUpstreamUsage?.completion_tokens,
            completionTokens,
            cached: cachedPromptTokens,
          },
        };
      }
      writeSseEvent(res, doneEvent);
    }
  } catch (error) {
    if (!signal?.aborted && !res.destroyed) writeSseEvent(res, { type: 'error', code: 'provider_stream_error', message: error instanceof Error ? error.message.slice(0, 500) : 'The upstream stream was interrupted.' });
  } finally {
    clearInterval(heartbeat);
    signal?.removeEventListener('abort', cancel);
    try { reader.releaseLock(); } catch { /* A disconnected client may still own a pending read. */ }
    res.end();
  }
}

export async function handleAiProxy(req, res) {
  const route = resolveRoute(req);

  if (route === '/health' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      service: 'm2m-studio-byok-proxy',
      mode: 'pure-uncapped-byok',
      houseKeyPresent: false,
      usageCap: null,
      allowedHosts: Array.from(ALLOWED_UPSTREAM_HOSTS),
    });
  }

  // Live Dynamic Model Discovery across all supported BYOK providers (zero hardcoded stale lists!)
  if (route === '/models' && req.method === 'POST') {
    const started = Date.now();
    const body = await readBody(req);
    const key = extractUserKey(req, body);
    const providerId = String(body.providerId || 'openai');
    const baseUrl = String(body.baseUrl || 'https://api.openai.com/v1');
    const isPublicCatalog = providerId === 'openrouter' || baseUrl.includes('openrouter.ai');

    if (!key && !isPublicCatalog) {
      return sendJson(res, 401, {
        ok: false,
        code: 'missing_byok_key',
        detail: 'Enter this provider API key first to discover available models.',
      });
    }

    let targetUrl = '';
    let headers = { Accept: 'application/json' };

    if (providerId === 'anthropic' || baseUrl.includes('api.anthropic.com')) {
      const root = baseUrl.replace(/\/+$/, '');
      targetUrl = validateAllowedUrl(
        root.endsWith('/v1') ? `${root}/models?limit=100` : `${root}/v1/models?limit=100`
      );
      headers = {
        Accept: 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      };
    } else if (providerId === 'gemini' || baseUrl.includes('generativelanguage.googleapis.com')) {
      const root = baseUrl.replace(/\/openai\/?$/, '').replace(/\/+$/, '');
      targetUrl = validateAllowedUrl(`${root}/models?pageSize=100&key=${encodeURIComponent(key)}`);
    } else {
      const root = normalizeOpenAiRoot(baseUrl);
      targetUrl = validateAllowedUrl(`${root}/models`);
      if (key) {
        headers = {
          Accept: 'application/json',
          Authorization: `Bearer ${key}`,
        };
      }
    }

    const upstreamRes = await fetch(targetUrl, { method: 'GET', headers });
    const elapsedMs = Date.now() - started;

    if (!upstreamRes.ok) {
      const errSnippet = (await upstreamRes.text().catch(() => '')).slice(0, 400);
      const retryAfterMs = parseRetryAfterMs(upstreamRes.headers.get('retry-after'));
      return sendJson(res, upstreamRes.status, {
        ok: false,
        status: upstreamRes.status,
        fault: classifyFault(upstreamRes.status, errSnippet),
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        ms: elapsedMs,
        detail: errSnippet || `HTTP ${upstreamRes.status} while listing models.`,
      });
    }

    const rawJson = await upstreamRes.json();
    const rawList = Array.isArray(rawJson?.data)
      ? rawJson.data
      : Array.isArray(rawJson?.models)
      ? rawJson.models
      : Array.isArray(rawJson)
      ? rawJson
      : [];

    const nonChatNoise = /^(text-embedding|embedding-|omni-moderation|text-moderation|whisper-|tts-|dall-e-|davinci-|babbage-)/i;
    const models = [];
    const seen = new Set();

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;

      // Filter Gemini models that do not support generateContent
      if (
        Array.isArray(item.supportedGenerationMethods) &&
        !item.supportedGenerationMethods.includes('generateContent')
      ) {
        continue;
      }

      const rawId = String(item.id || item.name || '').trim();
      if (!rawId) continue;
      const cleanId =
        providerId === 'gemini' || baseUrl.includes('generativelanguage.googleapis.com')
          ? rawId.replace(/^models\//, '')
          : rawId;

      if (!cleanId || seen.has(cleanId) || nonChatNoise.test(cleanId)) continue;
      seen.add(cleanId);

      const label = String(item.display_name || item.displayName || item.name || cleanId).trim();
      const isAnthropicCatalog = providerId === 'anthropic' || baseUrl.includes('api.anthropic.com');
      const contextLength =
        typeof item.context_length === 'number'
          ? item.context_length
          : typeof item.context_window === 'number'
          ? item.context_window
          : typeof item.inputTokenLimit === 'number'
          ? item.inputTokenLimit
          : typeof item.max_input_tokens === 'number'
          ? item.max_input_tokens
          : undefined;

      models.push({
        id: cleanId,
        label: label.replace(/^models\//, ''),
        contextLength,
        ownedBy: typeof item.owned_by === 'string' ? item.owned_by : undefined,
        supportsVision: typeof item.supports_vision === 'boolean' ? item.supports_vision : typeof item.capabilities?.vision === 'boolean' ? item.capabilities.vision : Array.isArray(item.architecture?.input_modalities ?? item.input_modalities) ? (item.architecture?.input_modalities ?? item.input_modalities).includes('image') : undefined,
        supportsReasoning:
          typeof item.supports_reasoning === 'boolean'
            ? item.supports_reasoning
            : typeof item.capabilities?.reasoning === 'boolean'
            ? item.capabilities.reasoning
            : Array.isArray(item.supported_parameters) && item.supported_parameters.includes('reasoning')
            ? true
            : undefined,
        maxOutputTokens: typeof item.outputTokenLimit === 'number' ? item.outputTokenLimit : typeof item.max_output_tokens === 'number' ? item.max_output_tokens : isAnthropicCatalog && typeof item.max_tokens === 'number' ? item.max_tokens : undefined,
      });
    }

    models.sort((a, b) => a.id.localeCompare(b.id));

    return sendJson(res, 200, {
      ok: true,
      providerId,
      ms: elapsedMs,
      count: models.length,
      models,
    });
  }

  // Unified Normalized Multi-Provider OpenUI Streaming & Multimodal Vision Endpoint (`/api/ai/stream`)
  if (route === '/stream' && req.method === 'POST') {
    const started = Date.now();
    const body = await readBody(req);
    const key = extractUserKey(req, body);

    if (!key) {
      return sendJson(res, 401, {
        ok: false,
        code: 'missing_byok_key',
        detail: 'No API key supplied for this provider. Open BYOK Vault to paste your key.',
      });
    }

    const providerId = String(body.providerId || 'openai');
    const model = String(body.model || '').trim();
    const baseUrl = String(body.baseUrl || 'https://api.openai.com/v1');
    const systemPrompt = String(body.system || '');
    const userPrompt = String(body.userPrompt || '');
    const imageSpec = body.imageDataUrl ? splitDataUrl(body.imageDataUrl) : null;
    const systemBlocks = Array.isArray(body.systemBlocks)
      ? body.systemBlocks.filter((b) => b && typeof b.text === 'string' && b.text.length > 0)
      : [];
    const reasoningEffort =
      body.reasoningEffort === 'low' ||
      body.reasoningEffort === 'medium' ||
      body.reasoningEffort === 'high'
        ? body.reasoningEffort
        : undefined;
    // H8: strict structured-output contract (judge verdicts only). Sanitized:
    // name is a slug, schema must be a plain object; anything else is ignored
    // so a malformed client payload can never widen the upstream request.
    const structuredContract =
      body.structuredContract && typeof body.structuredContract === 'object' &&
      typeof body.structuredContract.name === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(body.structuredContract.name) &&
      body.structuredContract.schema && typeof body.structuredContract.schema === 'object' && !Array.isArray(body.structuredContract.schema)
        ? {
            name: body.structuredContract.name,
            description: typeof body.structuredContract.description === 'string' ? body.structuredContract.description.slice(0, 300) : undefined,
            schema: body.structuredContract.schema,
          }
        : undefined;

    if (!model) {
      return sendJson(res, 400, {
        ok: false,
        code: 'missing_model_id',
        detail: 'Select a model in BYOK Vault (Discover Models) before streaming.',
      });
    }

    let targetUrl = '';
    let headers = { 'Content-Type': 'application/json' };
    let upstreamPayload = {};
    let dialect = 'openai';
    // Instrumentation-only: OpenAI-compat upstream request census (no keys,
    // headers, or prompt text ever recorded).
    let proxyDebugUpstreamParams;

    if (providerId === 'anthropic' || baseUrl.includes('api.anthropic.com')) {
      dialect = 'anthropic';
      const root = baseUrl.replace(/\/+$/, '');
      targetUrl = validateAllowedUrl(root.endsWith('/v1') ? `${root}/messages` : `${root}/v1/messages`);
      const hasCacheControl = systemBlocks.some((b) => Boolean(b.cacheControl));
      headers = {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        ...(hasCacheControl ? { 'anthropic-beta': 'prompt-caching-2024-07-31' } : {}),
      };
      const userContent = imageSpec
        ? [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: imageSpec.mimeType,
                data: imageSpec.base64,
              },
            },
            { type: 'text', text: userPrompt },
          ]
        : userPrompt;

      const systemPayload =
        systemBlocks.length > 0
          ? systemBlocks.map((b) =>
              b.cacheControl
                ? { type: 'text', text: b.text, cache_control: { type: 'ephemeral' } }
                : { type: 'text', text: b.text }
            )
          : systemPrompt || undefined;

      const isAnthropicThinkingModel =
        /(claude-3[-.]7|claude-4|claude-sonnet-4|claude-opus-4|claude-haiku-4)/i.test(model);
      const thinkingBudget =
        reasoningEffort && isAnthropicThinkingModel
          ? reasoningEffort === 'high'
            ? 12288
            : reasoningEffort === 'medium'
            ? 6144
            : 2048
          : undefined;
      const requestedMaxTokens = typeof body.max_tokens === 'number' ? body.max_tokens : undefined;
      if (requestedMaxTokens === undefined) {
        return sendJson(res, 400, { ok: false, code: 'max_tokens_required_for_anthropic', detail: 'Anthropic requires max_tokens. The client must supply the provider model cap or the context-remaining budget; the proxy does not invent one.' });
      }
      const resolvedMaxTokens =
        thinkingBudget !== undefined
          ? Math.max(requestedMaxTokens, thinkingBudget + 2048)
          : requestedMaxTokens;

      upstreamPayload = {
        model,
        max_tokens: resolvedMaxTokens,
        ...(structuredContract
          ? { temperature: body.temperature ?? 0.3 }
          : thinkingBudget !== undefined
          ? { thinking: { type: 'enabled', budget_tokens: thinkingBudget } }
          : { temperature: body.temperature ?? 0.3 }),
        ...(systemPayload ? { system: systemPayload } : {}),
        messages: body.messages ?? [{ role: 'user', content: userContent }],
        ...(structuredContract
          ? {
              tools: [{ name: structuredContract.name, description: structuredContract.description || 'Return the structured result.', input_schema: structuredContract.schema }],
              tool_choice: { type: 'tool', name: structuredContract.name },
            }
          : {}),
        stream: true,
      };
    } else if (providerId === 'gemini' || baseUrl.includes('generativelanguage.googleapis.com')) {
      dialect = 'gemini';
      const root = baseUrl.replace(/\/openai\/?$/, '').replace(/\/+$/, '');
      const cleanModel = model.replace(/^models\//, '');
      targetUrl = validateAllowedUrl(
        `${root}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`
      );
      const parts = [];
      if (imageSpec) {
        parts.push({ inlineData: { mimeType: imageSpec.mimeType, data: imageSpec.base64 } });
      }
      parts.push({ text: userPrompt });

      const isGeminiThinkingModel = /gemini-(2\.5|3)/i.test(cleanModel);
      const geminiThinkingBudget =
        reasoningEffort && isGeminiThinkingModel
          ? reasoningEffort === 'high'
            ? 8192
            : reasoningEffort === 'medium'
            ? 4096
            : 1024
          : undefined;

      upstreamPayload = {
        ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
        contents: body.contents ?? [{ role: 'user', parts }],
        generationConfig: {
          temperature: body.temperature ?? 0.3,
          ...(typeof body.max_tokens === 'number' ? { maxOutputTokens: body.max_tokens } : {}),
          ...(structuredContract
            ? { responseMimeType: 'application/json', responseSchema: structuredContract.schema }
            : geminiThinkingBudget !== undefined
            ? { thinkingConfig: { thinkingBudget: geminiThinkingBudget } }
            : {}),
        },
      };
    } else {
      dialect = 'openai';
      const root = normalizeOpenAiRoot(baseUrl);
      targetUrl = validateAllowedUrl(`${root}/chat/completions`);
      headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      };
      const userContent = imageSpec
        ? [
            { type: 'image_url', image_url: { url: body.imageDataUrl } },
            { type: 'text', text: userPrompt },
          ]
        : userPrompt;

      const isOpenRouterCached =
        (providerId === 'openrouter' || baseUrl.includes('openrouter.ai')) &&
        /^(anthropic|qwen)\//i.test(model) &&
        systemBlocks.some((b) => Boolean(b.cacheControl));

      const systemMessage = isOpenRouterCached
        ? {
            role: 'system',
            content: systemBlocks.map((b) =>
              b.cacheControl
                ? { type: 'text', text: b.text, cache_control: { type: 'ephemeral' } }
                : { type: 'text', text: b.text }
            ),
          }
        : systemPrompt
        ? { role: 'system', content: systemPrompt }
        : null;

      const messages =
        body.messages ?? [...(systemMessage ? [systemMessage] : []), { role: 'user', content: userContent }];

      const isReasoningSeries = /^o\d|^gpt-5/i.test(model);
      const openAiMaxTokensField = typeof body.max_tokens === 'number' ? (isReasoningSeries ? 'max_completion_tokens' : 'max_tokens') : null;
      proxyDebugUpstreamParams = {
        model,
        maxTokensField: openAiMaxTokensField,
        maxTokensValue: typeof body.max_tokens === 'number' ? body.max_tokens : null,
        reasoningEffortPresent: Boolean(isReasoningSeries && reasoningEffort),
        ...(isReasoningSeries && reasoningEffort ? { reasoningEffortValue: reasoningEffort } : {}),
        temperaturePresent: !(isReasoningSeries || typeof body.temperature !== 'number'),
      };
      upstreamPayload = {
        model,
        messages,
        ...(isReasoningSeries || typeof body.temperature !== 'number' ? {} : { temperature: body.temperature }),
        ...(isReasoningSeries && reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        ...(typeof body.max_tokens === 'number'
          ? isReasoningSeries
            ? { max_completion_tokens: body.max_tokens }
            : { max_tokens: body.max_tokens }
          : {}),
        ...(structuredContract
          ? {
              response_format: {
                type: 'json_schema',
                json_schema: {
                  name: structuredContract.name,
                  description: structuredContract.description,
                  strict: true,
                  schema: structuredContract.schema,
                },
              },
            }
          : {}),
        stream: true,
      };
    }

    const controller = new AbortController();
    const disconnected = () => { if (!res.writableEnded) controller.abort(); };
    req.on?.('aborted', disconnected);
    res.on?.('close', disconnected);
    const deadline = setTimeout(() => controller.abort(), 270000);
    try {
    const requestBodyJson = JSON.stringify(upstreamPayload);
    let upstreamRes = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: requestBodyJson,
      signal: controller.signal,
    });

    // Automatic 1-shot retry on transient 502 / 503 / 504 gateway hiccups (e.g. NVIDIA NIM shard warmup)
    if (
      (upstreamRes.status === 502 || upstreamRes.status === 503 || upstreamRes.status === 504) &&
      !controller.signal.aborted && Date.now() - started < 240000
    ) {
      await upstreamRes.text().catch(() => '');
      await new Promise((resolve) => setTimeout(resolve, 900));
      upstreamRes = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: requestBodyJson,
        signal: controller.signal,
      });
    }

    if (!upstreamRes.ok || !upstreamRes.body) {
      const errText = (await upstreamRes.text().catch(() => '')).slice(0, 800);
      const retryAfterMs = parseRetryAfterMs(upstreamRes.headers.get('retry-after'));
      return sendJson(res, upstreamRes.status || 502, {
        ok: false,
        status: upstreamRes.status,
        fault: classifyFault(upstreamRes.status, errText),
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        providerId,
        model,
        ms: Date.now() - started,
        detail: errText || `HTTP ${upstreamRes.status} from ${providerId}`,
      });
    }

    await pipeNormalizedProviderSse(upstreamRes, res, dialect, controller.signal, proxyDebugUpstreamParams);
    return;
    } catch (error) {
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) { writeSseEvent(res, { type: 'error', code: controller.signal.aborted ? 'request_cancelled' : 'provider_connection_error', message: 'The provider connection ended without a complete response.' }); res.end(); return; }
      return sendJson(res, controller.signal.aborted ? 504 : 502, { ok: false, code: controller.signal.aborted ? 'provider_timeout' : 'provider_connection_error', detail: error instanceof Error ? error.message.slice(0, 500) : 'Could not complete the provider request.' });
    } finally {
      clearTimeout(deadline);
      req.off?.('aborted', disconnected);
      res.off?.('close', disconnected);
    }
  }

  // Optional BYOK AI Background Image Generator (`/api/ai/image`)
  if (route === '/image' && req.method === 'POST') {
    const started = Date.now();
    const body = await readBody(req);
    const key = extractUserKey(req, body);
    const providerId = String(body.providerId || 'openai');
    const baseUrl = String(body.baseUrl || 'https://api.openai.com/v1');
    const prompt = String(body.prompt || 'Minimalist studio architectural surface').slice(0, 800);

    if (!key) {
      return sendJson(res, 401, {
        ok: false,
        code: 'missing_byok_key',
        detail: 'No API key configured for image generation.',
      });
    }

    if (providerId === 'openai' || baseUrl.includes('api.openai.com')) {
      const root = normalizeOpenAiRoot(baseUrl);
      const targetUrl = validateAllowedUrl(`${root}/images/generations`);
      const imgRes = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: body.imageModel || 'dall-e-3',
          prompt: `${prompt}. Clean minimalist motion-graphics background plate, soft studio lighting, zero text or watermarks.`,
          n: 1,
          size: '1024x1024',
          response_format: 'b64_json',
        }),
      });
      if (!imgRes.ok) {
        const errText = (await imgRes.text().catch(() => '')).slice(0, 500);
        return sendJson(res, imgRes.status, {
          ok: false,
          status: imgRes.status,
          fault: classifyFault(imgRes.status),
          ms: Date.now() - started,
          detail: errText,
        });
      }
      const imgJson = await imgRes.json();
      const b64 = imgJson?.data?.[0]?.b64_json;
      if (!b64) {
        return sendJson(res, 502, { ok: false, detail: 'No b64_json image returned by provider.' });
      }
      return sendJson(res, 200, {
        ok: true,
        providerId,
        ms: Date.now() - started,
        dataUrl: `data:image/png;base64,${b64}`,
      });
    }

    return sendJson(res, 422, {
      ok: false,
      code: 'provider_no_image_endpoint',
      detail: 'Active provider uses procedural studio backdrop synthesis.',
    });
  }

  // Studio Multi-Voice Neural + BYOK AI Text-to-Speech Voiceover (`/api/ai/tts`)
  if (route === '/tts' && req.method === 'POST') {
    const started = Date.now();
    const body = await readBody(req);
    const key = extractUserKey(req, body);
    const providerId = String(body.providerId || 'openai');
    const baseUrl = String(body.baseUrl || 'https://api.openai.com/v1');
    const text = String(body.text || '').trim().slice(0, 1200);
    const voice = String(body.voice || 'onyx').trim().toLowerCase();
    const engine = String(body.engine || 'auto').trim();
    const rate = Math.max(0.65, Math.min(1.45, Number(body.rate ?? 1.0) || 1.0));
    const pitch = Math.max(-6, Math.min(6, Number(body.pitch ?? 0) || 0));
    const style = String(body.style || 'natural').trim();

    if (!text) {
      return sendJson(res, 400, {
        ok: false,
        code: 'empty_tts_text',
        detail: 'Voiceover script text is empty.',
      });
    }

    const OPENAI_NATIVE_VOICES = new Set([
      'alloy',
      'ash',
      'coral',
      'echo',
      'fable',
      'nova',
      'onyx',
      'sage',
      'shimmer',
    ]);
    const openAiVoiceFallbackMap = {
      ryan: 'fable',
      brian: 'ash',
      emma: 'coral',
      sonia: 'shimmer',
      aria: 'nova',
      william: 'echo',
      ezinne: 'nova',
    };

    const wantsByokCloud =
      engine === 'byokCloud' ||
      (engine === 'auto' &&
        Boolean(key) &&
        (providerId === 'openai' || baseUrl.includes('api.openai.com')) &&
        OPENAI_NATIVE_VOICES.has(voice) &&
        Math.abs(pitch) < 0.05);

    if (wantsByokCloud) {
      if (!key) {
        if (engine === 'byokCloud') {
          return sendJson(res, 401, {
            ok: false,
            code: 'missing_byok_key',
            detail: 'No OpenAI API key configured for BYOK Cloud TTS.',
          });
        }
      } else if (providerId === 'openai' || baseUrl.includes('api.openai.com')) {
        try {
          const root = normalizeOpenAiRoot(baseUrl);
          const targetUrl = validateAllowedUrl(`${root}/audio/speech`);
          const resolvedOpenAiVoice = OPENAI_NATIVE_VOICES.has(voice)
            ? voice
            : openAiVoiceFallbackMap[voice] || 'onyx';
          const ttsRes = await fetch(targetUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key}`,
            },
            body: JSON.stringify({
              model: body.ttsModel || 'tts-1',
              input: text,
              voice: resolvedOpenAiVoice,
              speed: rate,
              response_format: 'mp3',
            }),
          });

          if (ttsRes.ok) {
            const arrBuf = await ttsRes.arrayBuffer();
            const b64 = Buffer.from(arrBuf).toString('base64');
            return sendJson(res, 200, {
              ok: true,
              providerId,
              engineUsed: 'openai-byok',
              voiceResolved: resolvedOpenAiVoice,
              prosodyBaked: false,
              rateBaked: true,
              ms: Date.now() - started,
              dataUrl: `data:audio/mpeg;base64,${b64}`,
            });
          }

          if (engine === 'byokCloud') {
            const errText = (await ttsRes.text().catch(() => '')).slice(0, 500);
            return sendJson(res, ttsRes.status, {
              ok: false,
              status: ttsRes.status,
              fault: classifyFault(ttsRes.status),
              ms: Date.now() - started,
              detail: errText,
            });
          }
        } catch (byokErr) {
          if (engine === 'byokCloud') {
            return sendJson(res, 502, {
              ok: false,
              code: 'byok_tts_failed',
              detail: byokErr instanceof Error ? byokErr.message : String(byokErr),
            });
          }
        }
      } else if (engine === 'byokCloud') {
        return sendJson(res, 422, {
          ok: false,
          code: 'provider_no_tts_endpoint',
          detail: 'Active BYOK provider does not expose /v1/audio/speech — switch Voice Engine to Auto / Studio Neural.',
        });
      }
    }

    // Built-in Zero-Key Studio Neural TTS (Edge Read-Aloud v2 `Sec-MS-GEC` v2 -> Weilnet Multi-Voice Neural fallback)
    try {
      const edgeRes = await synthesizeEdgeNeuralMp3({
        text,
        voice: STUDIO_VOICE_SERVER_MAP[voice] ? voice : body.voice || 'onyx',
        rate,
        pitch,
        style,
      });
      return sendJson(res, 200, {
        ok: true,
        providerId: 'studio-neural',
        engineUsed: edgeRes.engineUsed,
        voiceResolved: edgeRes.voiceResolved,
        prosodyBaked: true,
        rateBaked: true,
        durationHintSec: edgeRes.durationSec,
        ms: Date.now() - started,
        dataUrl: `data:${edgeRes.mimeType};base64,${edgeRes.buffer.toString('base64')}`,
      });
    } catch (edgeErr) {
      try {
        const fallbackRes = await synthesizeWeilnetFallbackMp3({ text, voice });
        return sendJson(res, 200, {
          ok: true,
          providerId: 'studio-neural-fallback',
          engineUsed: fallbackRes.engineUsed,
          voiceResolved: fallbackRes.voiceResolved,
          prosodyBaked: false,
          rateBaked: false,
          ms: Date.now() - started,
          dataUrl: `data:${fallbackRes.mimeType};base64,${fallbackRes.buffer.toString('base64')}`,
        });
      } catch (fallbackErr) {
        return sendJson(res, 502, {
          ok: false,
          code: 'studio_neural_unavailable',
          detail: `Studio Neural TTS temporarily unavailable (${
            edgeErr instanceof Error ? edgeErr.message : 'edge_err'
          }; ${fallbackErr instanceof Error ? fallbackErr.message : 'fallback_err'}).`,
        });
      }
    }
  }

  if ((route === '/keytest' || route === '/chat') && req.method === 'POST') {
    const started = Date.now();
    const body = await readBody(req);
    let key = extractUserKey(req, body);

    if (!key) {
      const starterKey = (process.env.M2M_STARTER_AI_KEY || '').trim();
      if (starterKey) {
        const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'anon').split(',')[0].trim();
        const now = Date.now();
        globalThis.__m2mStarterQuota = globalThis.__m2mStarterQuota || new Map();
        const entry = globalThis.__m2mStarterQuota.get(ip) || { count: 0, resetAt: now + 3600000 };
        if (now > entry.resetAt) {
          entry.count = 0;
          entry.resetAt = now + 3600000;
        }
        if (entry.count < 10) {
          entry.count += 1;
          globalThis.__m2mStarterQuota.set(ip, entry);
          key = starterKey;
        }
      }
    }

    if (!key) {
      return sendJson(res, 401, {
        ok: false,
        code: 'missing_byok_key',
        detail: 'No API key supplied. Paste your provider API key in the M2M Studio AI Key settings.',
      });
    }

    const providerId = String(body.providerId || 'openai');
    const model = String(body.model || '').trim();
    const baseUrl = String(body.baseUrl || 'https://api.openai.com/v1');
    const isKeyTest = route === '/keytest';

    // If verifying a key before a model has been chosen, probe the provider's /models endpoint!
    if (isKeyTest && !model) {
      let modelsUrl = '';
      let modelsHeaders = { Accept: 'application/json' };
      if (providerId === 'anthropic' || baseUrl.includes('api.anthropic.com')) {
        const root = baseUrl.replace(/\/+$/, '');
        modelsUrl = validateAllowedUrl(root.endsWith('/v1') ? `${root}/models?limit=5` : `${root}/v1/models?limit=5`);
        modelsHeaders = { Accept: 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' };
      } else if (providerId === 'gemini' || baseUrl.includes('generativelanguage.googleapis.com')) {
        const root = baseUrl.replace(/\/openai\/?$/, '').replace(/\/+$/, '');
        modelsUrl = validateAllowedUrl(`${root}/models?pageSize=5&key=${encodeURIComponent(key)}`);
      } else {
        const root = normalizeOpenAiRoot(baseUrl);
        modelsUrl = validateAllowedUrl(`${root}/models`);
        modelsHeaders = { Accept: 'application/json', Authorization: `Bearer ${key}` };
      }
      const probeRes = await fetch(modelsUrl, { method: 'GET', headers: modelsHeaders });
      const snippet = probeRes.ok ? '' : (await probeRes.text().catch(() => '')).slice(0, 400);
      return sendJson(res, 200, {
        ok: probeRes.ok,
        status: probeRes.status,
        fault: probeRes.ok ? null : classifyFault(probeRes.status),
        providerId,
        model: '(catalog verified)',
        ms: Date.now() - started,
        detail: probeRes.ok ? 'Provider verified key cleanly.' : snippet,
      });
    }

    let targetUrl = '';
    let headers = { 'Content-Type': 'application/json' };
    let upstreamPayload = {};

    if (providerId === 'anthropic' || baseUrl.includes('api.anthropic.com')) {
      const root = baseUrl.replace(/\/+$/, '');
      targetUrl = validateAllowedUrl(root.endsWith('/v1') ? `${root}/messages` : `${root}/v1/messages`);
      headers = {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      };
      if (!isKeyTest && typeof body.max_tokens !== 'number') {
        return sendJson(res, 400, { ok: false, code: 'max_tokens_required_for_anthropic', detail: 'Anthropic requires max_tokens. The client must supply the provider model cap or the context-remaining budget; the proxy does not invent one.' });
      }
      upstreamPayload = isKeyTest
        ? { model, max_tokens: 4, messages: [{ role: 'user', content: 'ping' }] }
        : {
            model,
            max_tokens: body.max_tokens,
            system: body.system,
            messages: body.messages ?? [{ role: 'user', content: 'ping' }],
            stream: Boolean(body.stream),
          };
    } else if (providerId === 'gemini' || baseUrl.includes('generativelanguage.googleapis.com')) {
      const root = baseUrl.replace(/\/+$/, '');
      const action = body.stream && !isKeyTest ? 'streamGenerateContent?alt=sse&' : 'generateContent?';
      targetUrl = validateAllowedUrl(`${root}/models/${encodeURIComponent(model)}:${action}key=${encodeURIComponent(key)}`);
      upstreamPayload = isKeyTest
        ? { contents: [{ role: 'user', parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 4 } }
        : body.geminiPayload ?? {
            contents: body.contents ?? [{ role: 'user', parts: [{ text: 'ping' }] }],
          };
    } else {
      // Meta AI (api.meta.ai), Meta Llama (api.llama.com/compat/v1), OpenAI, NVIDIA NIM, OpenRouter, Groq, Mistral
      const root = normalizeOpenAiRoot(baseUrl);
      targetUrl = validateAllowedUrl(`${root}/chat/completions`);
      headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      };
      upstreamPayload = isKeyTest
        ? {
            model,
            messages: [{ role: 'user', content: 'ping' }],
            max_tokens: 4,
            stream: false,
          }
        : {
            model,
            messages: body.messages ?? [{ role: 'user', content: 'ping' }],
            temperature: body.temperature ?? 0.35,
            ...(typeof body.max_tokens === 'number' ? { max_tokens: body.max_tokens } : {}),
            stream: Boolean(body.stream),
          };
    }

    const upstreamRes = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(upstreamPayload),
    });

    const elapsedMs = Date.now() - started;

    if (isKeyTest) {
      const snippet = (await upstreamRes.text().catch(() => '')).slice(0, 400);
      return sendJson(res, 200, {
        ok: upstreamRes.ok,
        status: upstreamRes.status,
        fault: upstreamRes.ok ? null : classifyFault(upstreamRes.status),
        providerId,
        model,
        ms: elapsedMs,
        detail: upstreamRes.ok ? 'Provider verified key cleanly.' : snippet,
      });
    }

    if (!upstreamRes.ok) {
      const errText = (await upstreamRes.text().catch(() => '')).slice(0, 800);
      const retryAfterMs = parseRetryAfterMs(upstreamRes.headers.get('retry-after'));
      return sendJson(res, upstreamRes.status, {
        ok: false,
        status: upstreamRes.status,
        fault: classifyFault(upstreamRes.status, errText),
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        providerId,
        model,
        ms: elapsedMs,
        detail: errText,
      });
    }

    if (body.stream && upstreamRes.body) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Connection', 'keep-alive');
      const reader = upstreamRes.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
      } finally {
        res.end();
      }
      return;
    }

    const rawText = await upstreamRes.text();
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(rawText);
    return;
  }

  // Priority 4: URL-to-Brand Extractor (`/api/ai/brand-extract`)
  if (route === '/brand-extract' && req.method === 'POST') {
    const body = await readBody(req);
    const rawUrl = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(rawUrl)) {
      return sendJson(res, 400, { ok: false, detail: 'Provide a valid http:// or https:// URL.' });
    }
    const targetUrl = validateAllowedUrl(rawUrl);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 6500);
    try {
      const pageRes = await fetch(targetUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'M2M-Studio-BrandExtractor/1.0', Accept: 'text/html' },
        signal: ac.signal,
      });
      if (!pageRes.ok) {
        return sendJson(res, 502, { ok: false, status: pageRes.status, detail: `Upstream returned ${pageRes.status}` });
      }
      const html = (await pageRes.text()).slice(0, 120000);
      const pickMeta = (prop) => {
        const re = new RegExp(`<meta[^>]+(?:name|property)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
        const m = html.match(re);
        return m ? m[1].trim() : '';
      };
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const h1Matches = [...html.matchAll(/<h[12][^>]*>([^<]{3,100})<\/h[12]>/gi)]
        .map((m) => m[1].replace(/\s+/g, ' ').trim())
        .slice(0, 4);
      return sendJson(res, 200, {
        ok: true,
        brand: {
          name: (pickMeta('og:site_name') || (titleMatch ? titleMatch[1].trim() : '')).slice(0, 80),
          tagline: (pickMeta('og:description') || pickMeta('description')).slice(0, 200),
          themeColor: pickMeta('theme-color'),
          ogImage: pickMeta('og:image'),
          headings: h1Matches,
        },
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return sendJson(res, 404, { ok: false, error: 'not_found', route });
}

export default async function handler(req, res) {
  try {
    await handleAiProxy(req, res);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, {
        ok: false,
        error: 'proxy_failure',
        detail: err instanceof Error ? err.message : String(err),
      });
    } else {
      res.end();
    }
  }
}
