import type { DiscoveredModel } from '../types/motionDoc';

interface ModelCapabilityProfile {
  pattern: RegExp;
  supportsVision?: boolean;
  supportsAudio?: boolean;
  supportsVideo?: boolean;
  supportsReasoning?: boolean;
  supportsStructuredOutput?: boolean;
  supportsImageGeneration?: boolean;
  supportsPromptCache?: boolean;
  contextLength?: number;
  maxOutputTokens?: number;
}

const CAPABILITY_CATALOG: ModelCapabilityProfile[] = [
  // OpenAI GPT-5 family
  {
    pattern: /^gpt-5(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 400_000,
    maxOutputTokens: 128_000,
  },
  // OpenAI GPT-4.1 family
  {
    pattern: /^gpt-4\.1(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 1_047_576,
    maxOutputTokens: 32_768,
  },
  // OpenAI GPT-4o audio variants
  {
    pattern: /^gpt-4o.*audio/i,
    supportsVision: false,
    supportsAudio: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 128_000,
    maxOutputTokens: 16_384,
  },
  // OpenAI GPT-4o family
  {
    pattern: /^gpt-4o(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 128_000,
    maxOutputTokens: 16_384,
  },
  // OpenAI o1-mini (text-only reasoning)
  {
    pattern: /^o1-mini(?:\b|[-._])/i,
    supportsVision: false,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 128_000,
    maxOutputTokens: 65_536,
  },
  // OpenAI o1 / o3 / o4-mini reasoning series
  {
    pattern: /^(?:o1|o3|o4-mini)(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 200_000,
    maxOutputTokens: 100_000,
  },
  // OpenAI image generation models
  {
    pattern: /^(?:gpt-image|dall-e)/i,
    supportsImageGeneration: true,
    supportsVision: true,
  },

  // Anthropic Claude 4 / Sonnet 4 / Opus 4 / Haiku 4
  {
    pattern: /^claude-(?:4|sonnet-4|opus-4|haiku-4)(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 200_000,
    maxOutputTokens: 64_000,
  },
  // Anthropic Claude 3.7 Sonnet
  {
    pattern: /^claude-3[.-]7(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 200_000,
    maxOutputTokens: 64_000,
  },
  // Anthropic Claude 3.5 family
  {
    pattern: /^claude-3[.-]5(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 200_000,
    maxOutputTokens: 8_192,
  },

  // Google Gemini 3 family
  {
    pattern: /^gemini-3(?:\b|[-._])/i,
    supportsVision: true,
    supportsAudio: true,
    supportsVideo: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 1_048_576,
    maxOutputTokens: 65_536,
  },
  // Google Gemini 2.5 family
  {
    pattern: /^gemini-2\.5(?:\b|[-._])/i,
    supportsVision: true,
    supportsAudio: true,
    supportsVideo: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 1_048_576,
    maxOutputTokens: 65_536,
  },
  // Google Gemini 2.0 image generation
  {
    pattern: /^gemini-2\.0.*image/i,
    supportsVision: true,
    supportsImageGeneration: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 1_048_576,
    maxOutputTokens: 8_192,
  },
  // Google Gemini 2.0 thinking
  {
    pattern: /^gemini-2\.0.*thinking/i,
    supportsVision: true,
    supportsAudio: true,
    supportsVideo: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 1_048_576,
    maxOutputTokens: 65_536,
  },
  // Google Gemini 2.0 family
  {
    pattern: /^gemini-2\.0(?:\b|[-._])/i,
    supportsVision: true,
    supportsAudio: true,
    supportsVideo: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 1_048_576,
    maxOutputTokens: 8_192,
  },

  // DeepSeek R1 / Reasoner
  {
    pattern: /^deepseek-(?:r1|reasoner)(?:\b|[-._])/i,
    supportsVision: false,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 128_000,
    maxOutputTokens: 64_000,
  },
  // DeepSeek Chat / V3
  {
    pattern: /^deepseek-(?:chat|v3)(?:\b|[-._])/i,
    supportsVision: false,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 128_000,
    maxOutputTokens: 8_192,
  },

  // xAI Grok 4
  {
    pattern: /^grok-4(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 256_000,
    maxOutputTokens: 32_768,
  },
  // xAI Grok 3
  {
    pattern: /^grok-3(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 131_072,
    maxOutputTokens: 16_384,
  },
  // xAI Grok 2 vision
  {
    pattern: /^grok-2.*vision/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 131_072,
    maxOutputTokens: 8_192,
  },
  // xAI Grok 2
  {
    pattern: /^grok-2(?:\b|[-._])/i,
    supportsVision: false,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 131_072,
    maxOutputTokens: 8_192,
  },

  // Meta Llama 4
  {
    pattern: /^llama-4(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 1_048_576,
    maxOutputTokens: 16_384,
  },
  // Meta Llama 3.2 Vision
  {
    pattern: /^llama-3\.2.*vision/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 128_000,
    maxOutputTokens: 8_192,
  },
  // Meta Muse (api.meta.ai) - reasoning models whose hidden thinking
  // shares the output budget. Measured max_tokens=2048 burns entirely on
  // reasoning with zero visible text; the provider honours 8192+ (stop,
  // ~3.8k completion tokens on a 600-word prose reply via dev proxy).
  {
    pattern: /^muse-(?:ember|spark|wonder)(?:[-._]|$)/i,
    supportsVision: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    contextLength: 256_000,
    maxOutputTokens: 16_384,
  },

  // Qwen 2.5 VL
  {
    pattern: /^qwen-?2\.5-vl(?:\b|[-._])/i,
    supportsVision: true,
    supportsVideo: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 128_000,
    maxOutputTokens: 8_192,
  },
  // Qwen 3 (with VL variant)
  {
    pattern: /^qwen-?3.*vl/i,
    supportsVision: true,
    supportsVideo: true,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 131_072,
    maxOutputTokens: 32_768,
  },
  // Qwen 3
  {
    pattern: /^qwen-?3(?:\b|[-._])/i,
    supportsVision: false,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    supportsPromptCache: true,
    contextLength: 131_072,
    maxOutputTokens: 32_768,
  },
  // QwQ reasoning
  {
    pattern: /^qwq(?:\b|[-._])/i,
    supportsVision: false,
    supportsReasoning: true,
    supportsStructuredOutput: true,
    contextLength: 131_072,
    maxOutputTokens: 32_768,
  },

  // Mistral Pixtral
  {
    pattern: /^pixtral(?:\b|[-._])/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 128_000,
    maxOutputTokens: 8_192,
  },
  // Mistral Large
  {
    pattern: /^mistral-large(?:\b|[-._])/i,
    supportsVision: false,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 128_000,
    maxOutputTokens: 8_192,
  },
];

function stripVendorPrefix(modelId: string): string {
  const cleaned = modelId.trim().replace(/^models\//i, '');
  const slashIdx = cleaned.lastIndexOf('/');
  const bare = slashIdx >= 0 ? cleaned.slice(slashIdx + 1) : cleaned;
  // Strip OpenRouter suffixes like :free, :extended, :beta
  return bare.replace(/:[a-z0-9._-]+$/i, '');
}

/**
 * Enriches a discovered model with known capability defaults without overwriting
 * any explicit metadata already supplied by the upstream provider.
 */
export function enrichDiscoveredModel(
  _providerId: string,
  model: DiscoveredModel
): DiscoveredModel {
  const normalizedId = stripVendorPrefix(model.id);
  const profile = CAPABILITY_CATALOG.find((entry) => entry.pattern.test(normalizedId));
  if (!profile) return model;

  return {
    ...model,
    supportsVision: model.supportsVision ?? profile.supportsVision,
    supportsAudio: model.supportsAudio ?? profile.supportsAudio,
    supportsVideo: model.supportsVideo ?? profile.supportsVideo,
    supportsReasoning: model.supportsReasoning ?? profile.supportsReasoning,
    supportsStructuredOutput: model.supportsStructuredOutput ?? profile.supportsStructuredOutput,
    supportsImageGeneration: model.supportsImageGeneration ?? profile.supportsImageGeneration,
    supportsPromptCache: model.supportsPromptCache ?? profile.supportsPromptCache,
    contextLength: model.contextLength ?? profile.contextLength,
    maxOutputTokens: model.maxOutputTokens ?? profile.maxOutputTokens,
  };
}

/**
 * Batch-enriches an array of discovered models for a provider.
 */
export function enrichDiscoveredModels(
  providerId: string,
  models: DiscoveredModel[]
): DiscoveredModel[] {
  return models.map((model) => enrichDiscoveredModel(providerId, model));
}
