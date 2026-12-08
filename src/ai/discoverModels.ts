import type { DiscoveredModel } from '../types/motionDoc';
import { enrichDiscoveredModels } from './modelCapabilityCatalog';

export interface ModelDiscoveryResult {
  ok: boolean;
  models: DiscoveredModel[];
  ms: number;
  error?: string;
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
      const json = (await res.json()) as {
        data?: Array<{ id?: string; name?: string }>;
        models?: Array<{ name?: string; model?: string }>;
      };
      const raw = json.data ?? json.models ?? [];
      const models: DiscoveredModel[] = raw
        .map((m) => {
          const id = String(
            (m as { id?: string }).id ||
              (m as { name?: string }).name ||
              (m as { model?: string }).model ||
              ''
          ).trim();
          return { id, label: id };
        })
        .filter((m) => m.id.length > 0);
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
      models?: DiscoveredModel[];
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

    return {
      ok: true,
      models: enrichDiscoveredModels(opts.providerId, data.models ?? []),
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
