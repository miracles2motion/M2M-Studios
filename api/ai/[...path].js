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
  const headerKey = req.headers['x-m2m-key'] || req.headers['x-api-key'];
  const val = Array.isArray(headerKey) ? headerKey[0] : headerKey;
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (body && typeof body.apiKey === 'string' && body.apiKey.trim()) return body.apiKey.trim();
  return '';
}

function classifyFault(status) {
  if (status === 401 || status === 403) return 'key_rejected';
  if (status === 402) return 'provider_quota_exhausted';
  if (status === 429) return 'provider_rate_limited';
  if (status >= 500) return 'provider_upstream_5xx';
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

  if ((route === '/keytest' || route === '/chat') && req.method === 'POST') {
    const started = Date.now();
    const body = await readBody(req);
    const key = extractUserKey(req, body);

    if (!key) {
      return sendJson(res, 401, {
        ok: false,
        code: 'missing_byok_key',
        detail: 'No API key supplied. Paste your provider API key in the M2M Studio BYOK Vault.',
      });
    }

    const providerId = String(body.providerId || 'meta-ai');
    const model = String(body.model || 'muse-spark-1.3');
    const baseUrl = String(body.baseUrl || 'https://api.meta.ai/v1');
    const isKeyTest = route === '/keytest';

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
      upstreamPayload = isKeyTest
        ? { model, max_tokens: 4, messages: [{ role: 'user', content: 'ping' }] }
        : {
            model,
            max_tokens: body.max_tokens ?? 4096,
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
            max_tokens: body.max_tokens ?? 4096,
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
      return sendJson(res, upstreamRes.status, {
        ok: false,
        status: upstreamRes.status,
        fault: classifyFault(upstreamRes.status),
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
