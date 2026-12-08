export type PromptCacheBlockKey = 'dsl' | 'taste-skill' | 'session-prefix' | 'turn-delta';

export interface PromptCacheBlock {
  key: PromptCacheBlockKey;
  text: string;
  stable: boolean;
}

export interface AnthropicSystemBlock {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

export interface ProxySystemBlock {
  text: string;
  cacheControl?: boolean;
}

export interface LoweredPromptCache {
  mode: 'anthropic-ephemeral' | 'prefix-ordered' | 'no-tail-write';
  systemText: string;
  breakpoints: number;
  anthropicBlocks?: AnthropicSystemBlock[];
  proxySystemBlocks?: ProxySystemBlock[];
}

const MAX_CACHE_BREAKPOINTS = 4;

/**
 * Compiles up to 4 ordered prompt blocks from most-stable prefix to per-turn delta
 * so cross-provider prompt caches achieve maximum prefix hit rates.
 */
export function buildCacheBlocks(opts: {
  engineDsl: string;
  tasteSkill?: string;
  sessionPrefix?: string;
  turnDelta?: string;
}): PromptCacheBlock[] {
  const blocks: PromptCacheBlock[] = [];

  if (opts.engineDsl && opts.engineDsl.trim().length > 0) {
    blocks.push({ key: 'dsl', text: opts.engineDsl, stable: true });
  }
  if (opts.tasteSkill && opts.tasteSkill.trim().length > 0) {
    blocks.push({ key: 'taste-skill', text: opts.tasteSkill, stable: true });
  }
  if (opts.sessionPrefix && opts.sessionPrefix.trim().length > 0) {
    blocks.push({ key: 'session-prefix', text: opts.sessionPrefix, stable: true });
  }
  if (opts.turnDelta && opts.turnDelta.trim().length > 0) {
    blocks.push({ key: 'turn-delta', text: opts.turnDelta, stable: false });
  }

  return blocks;
}

/**
 * Lowers canonical prompt cache blocks to the optimal wire representation for the
 * active provider and model:
 * - Anthropic & OpenRouter `anthropic/*` / `qwen/*`: explicit ephemeral cache_control breakpoints (max 4).
 * - Gemini: `no-tail-write` to avoid counterproductive per-step tail cache writes.
 * - OpenAI / DeepSeek / xAI / OpenAI-compatible: byte-identical ordered prefix string.
 */
export function lowerCacheForProvider(
  providerId: string,
  model: string,
  blocks: PromptCacheBlock[]
): LoweredPromptCache {
  const activeBlocks = blocks.filter((b) => typeof b.text === 'string' && b.text.length > 0);
  const systemText = activeBlocks.map((b) => b.text).join('\n\n');
  const pid = providerId.trim().toLowerCase();
  const normalizedModel = model.trim().toLowerCase();

  const usesAnthropicEphemeral =
    pid === 'anthropic' ||
    (pid === 'openrouter' && /^(anthropic|qwen)\//i.test(normalizedModel));

  if (usesAnthropicEphemeral) {
    let breakpoints = 0;
    const anthropicBlocks: AnthropicSystemBlock[] = [];
    const proxySystemBlocks: ProxySystemBlock[] = [];

    for (const block of activeBlocks) {
      const shouldMark = block.stable && breakpoints < MAX_CACHE_BREAKPOINTS;
      if (shouldMark) {
        breakpoints += 1;
        anthropicBlocks.push({
          type: 'text',
          text: block.text,
          cache_control: { type: 'ephemeral' },
        });
        proxySystemBlocks.push({ text: block.text, cacheControl: true });
      } else {
        anthropicBlocks.push({ type: 'text', text: block.text });
        proxySystemBlocks.push({ text: block.text });
      }
    }

    return {
      mode: 'anthropic-ephemeral',
      systemText,
      breakpoints,
      anthropicBlocks,
      proxySystemBlocks,
    };
  }

  if (pid === 'gemini' || (pid === 'openrouter' && /^google\/gemini/i.test(normalizedModel))) {
    return {
      mode: 'no-tail-write',
      systemText,
      breakpoints: 0,
    };
  }

  const stableCount = Math.min(
    MAX_CACHE_BREAKPOINTS,
    activeBlocks.filter((b) => b.stable).length
  );

  return {
    mode: 'prefix-ordered',
    systemText,
    breakpoints: stableCount,
  };
}
