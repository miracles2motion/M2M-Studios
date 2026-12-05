/**
 * M2M Studio — Free-Tier Cloudflare Worker (Workers + KV + CORS Media Proxy)
 *
 * Endpoints:
 *   POST /share          -> stores a MotionDoc JSON (<= 2 MB) in M2M_SHARES KV, returns { id }
 *   GET  /share/:id      -> retrieves stored MotionDoc JSON
 *   GET  /proxy?url=...  -> CORS-safe image/video proxy for MP4 export (image/*, video/* only)
 */

const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const DEFAULT_TTL_SEC = 60 * 60 * 24 * 90; // 90 days

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...extra,
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
  });
}

function generateId(len = 8) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

function isBlockedHost(hostname) {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h === '0.0.0.0') return true;
  if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(h)) return true;
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  return false;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // 1. POST /share -> store MotionDoc JSON in KV
    if (request.method === 'POST' && path === '/share') {
      if (!env.M2M_SHARES) {
        return jsonResponse({ error: 'M2M_SHARES KV namespace is not bound.' }, 500);
      }
      const raw = await request.text();
      if (!raw || raw.length > MAX_JSON_BYTES) {
        return jsonResponse({ error: 'Project JSON must be between 1 byte and 2 MB.' }, 413);
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload.' }, 400);
      }
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.beats)) {
        return jsonResponse({ error: 'Payload must be a valid M2M MotionDoc JSON.' }, 400);
      }

      const id = generateId(8);
      await env.M2M_SHARES.put(id, raw, { expirationTtl: DEFAULT_TTL_SEC });
      return jsonResponse({ id }, 201);
    }

    // 2. GET /share/:id -> read MotionDoc JSON from KV
    if (request.method === 'GET' && path.startsWith('/share/')) {
      if (!env.M2M_SHARES) {
        return jsonResponse({ error: 'M2M_SHARES KV namespace is not bound.' }, 500);
      }
      const id = path.slice('/share/'.length).trim();
      if (!/^[a-zA-Z0-9_-]{4,24}$/.test(id)) {
        return jsonResponse({ error: 'Invalid share ID.' }, 400);
      }
      const stored = await env.M2M_SHARES.get(id);
      if (!stored) {
        return jsonResponse({ error: 'Share not found or expired.' }, 404);
      }
      return new Response(stored, {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        }),
      });
    }

    // 3. GET /proxy?url=... -> CORS-safe image/video proxy for MP4 export
    if (request.method === 'GET' && path === '/proxy') {
      const target = url.searchParams.get('url');
      if (!target) return jsonResponse({ error: 'Missing url query parameter.' }, 400);
      let targetUrl;
      try {
        targetUrl = new URL(target);
      } catch {
        return jsonResponse({ error: 'Invalid target URL.' }, 400);
      }
      if ((targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') || isBlockedHost(targetUrl.hostname)) {
        return jsonResponse({ error: 'Blocked or unsupported URL.' }, 403);
      }

      const upstream = await fetch(targetUrl.toString(), {
        headers: { 'User-Agent': 'M2M-Studio-Media-Proxy/1.0' },
      });
      if (!upstream.ok) {
        return jsonResponse({ error: `Upstream returned ${upstream.status}` }, 502);
      }
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/') && !ct.startsWith('video/')) {
        return jsonResponse({ error: 'Only image/* and video/* MIME types are allowed.' }, 415);
      }
      return new Response(upstream.body, {
        status: 200,
        headers: corsHeaders({
          'Content-Type': ct,
          'Cache-Control': 'public, max-age=86400',
        }),
      });
    }

    return jsonResponse({ ok: true, service: 'm2m-share-worker' });
  },
};
