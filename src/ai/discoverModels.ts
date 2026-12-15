import type { DiscoveredModel } from '../types/motionDoc';
import { readProviderModelMetadata } from './modelCapabilities.js';
import { enrichDiscoveredModels } from './modelCapabilityCatalog';

export interface ModelDiscoveryResult {
  ok: boolean;
  models: DiscoveredModel[];
  ms: number;
  error?: string;
}

function normalizeModel(providerId: string, raw: unknown): DiscoveredModel | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const item = raw as Record<string, unknown>;
  const id = String(item.id || item.name || item.model || '').trim();
  if (!id) return undefined;
  const cleanId = providerId === 'gemini' ? id.replace(/^models\//i, '') : id;
  const label = String(item.display_name || item.displayName || item.label || item.name || cleanId).trim().replace(/^models\//i, '');
  const metadata = readProviderModelMetadata(item, providerId);
  const source = item.visionSource === 'catalog' ? 'catalog' : typeof metadata.supportsVision === 'boolean' ? 'provider' : undefined;
  return { id: cleanId, label, ...metadata, ...(source ? { visionSource: source } : {}) };
}

/**
 * Dynamically discovers live available models for a specific AI provider & key:
 *  - Local endpoints (`localhost`, `127.0.0.1`, `ollama`): queries local `/v1/models` or `/api/tags` directly.
 *  - Cloud HTTPS endpoints: queries stateless `/api/ai/models` proxy so CORS never blocks discovery.
 */
export async function discoverProviderModels(opts: {
  providerId: string;
  baseUrl: string;
  apiKey: string;
}): Promise<ModelDiscoveryResult> {
  const started = performance.now();
  const trimmedUrl = opts.baseUrl.trim().replace(/\/+$/, '');
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmedUrl);

  if (isLocal) {
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (opts.apiKey.trim()) {
        headers.Authorization = `Bearer ${opts.apiKey.trim()}`;
      }
      const modelsUrl = /\/v\d+$/.test(trimmedUrl) ? `${trimmedUrl}/models` : `${trimmedUrl}/v1/models`;
      let res = await fetch(modelsUrl, { headers });
      if (!res.ok) {
        // Fallback to native Ollama `/api/tags`
        const originOnly = trimmedUrl.replace(/\/v\d+$/, '');
        res = await fetch(`${originOnly}/api/tags`, { headers });
      }
      if (!res.ok) {
        return {
          ok: false,
          models: [],
          ms: Math.round(performance.now() - started),
          error: `Local server returned HTTP ${res.status}. Ensure Ollama or LM Studio is running.`,
        };
      }
      const json = (await res.json()) as { data?: unknown[]; models?: unknown[] };
      const raw = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
      const models = raw.map((item) => normalizeModel(opts.providerId, item)).filter((item): item is DiscoveredModel => Boolean(item));
      // Native Ollama /api/show is the authoritative source when /v1/models or /api/tags omits capabilities.
      if (opts.providerId === 'ollama' && (trimmedUrl.includes(':11434') || res.url?.includes('/api/tags'))) {
        const origin = trimmedUrl.replace(/\/v\d+$/, '');
        const unknown = models.filter((model) => model.supportsVision === undefined);
        for (let i = 0; i < unknown.length; i += 4) {
          await Promise.all(unknown.slice(i, i + 4).map(async (model) => {
            try {
              const shown = await fetch(`${origin}/api/show`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: model.id }), signal: AbortSignal.timeout(1800) });
              if (!shown.ok) return;
              const data = await shown.json();
              const metadata = readProviderModelMetadata(data, opts.providerId);
              if (typeof metadata.supportsVision === 'boolean') {
                model.supportsVision = metadata.supportsVision;
                model.visionSource = 'provider';
              }
              if (metadata.contextLength && !model.contextLength) model.contextLength = metadata.contextLength;
            } catch { /* The basic catalog still works; unknown remains unverified. */ }
          }));
        }
      }
      return {
        ok: true,
        models: enrichDiscoveredModels(opts.providerId, models),
        ms: Math.round(performance.now() - started),
      };
    } catch (err) {
      return {
        ok: false,
        models: [],
        ms: Math.round(performance.now() - started),
        error: err instanceof Error ? err.message : 'Could not reach local model server.',
      };
    }
  }

  try {
    const r = await fetch('/api/ai/models', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.apiKey.trim() ? { 'x-m2m-key': opts.apiKey.trim() } : {}),
      },
      body: JSON.stringify({
        providerId: opts.providerId,
        baseUrl: trimmedUrl,
      }),
    });

    const data = (await r.json()) as {
      ok?: boolean;
      models?: unknown[];
      ms?: number;
      detail?: string;
    };

    if (!r.ok || !data.ok) {
      return {
        ok: false,
        models: [],
        ms: data.ms ?? Math.round(performance.now() - started),
        error: data.detail || `HTTP ${r.status} while discovering models.`,
      };
    }

    const models = (Array.isArray(data.models) ? data.models : []).map((item) => normalizeModel(opts.providerId, item)).filter((item): item is DiscoveredModel => Boolean(item));
    return {
      ok: true,
      models: enrichDiscoveredModels(opts.providerId, models),
      ms: data.ms ?? Math.round(performance.now() - started),
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      ms: Math.round(performance.now() - started),
      error: err instanceof Error ? err.message : 'Network error during model discovery.',
    };
  }
}
