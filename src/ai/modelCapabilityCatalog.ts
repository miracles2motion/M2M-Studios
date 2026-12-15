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
  // Explicitly non-visual variants must precede broad family fallbacks.
  { pattern: /^gpt-(?:4o|5).*(?:audio|transcribe|tts|realtime|search)(?:\b|[-._])/i, supportsVision: false },
  { pattern: /^(?:o1-preview|o3-mini)(?:\b|[-._])/i, supportsVision: false, supportsReasoning: true },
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
  // GPT-4 Turbo / vision preview accept images; the plain GPT-4 endpoint does not.
  { pattern: /^gpt-4-(?:turbo|vision)(?:\b|[-._])/i, supportsVision: true, contextLength: 128_000 },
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
  // Image-generation endpoints are not chat vision endpoints.
  {
    pattern: /^(?:gpt-image|dall-e)/i,
    supportsImageGeneration: true,
    supportsVision: false,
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
  // Claude 3 Opus, Sonnet and Haiku are multimodal; newer variants are matched above.
  { pattern: /^claude-3-(?:opus|sonnet|haiku)(?:\b|[-._])/i, supportsVision: true, contextLength: 200_000 },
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
  // Gemini 1.5 Flash / Pro accept images; provider metadata still overrides.
  { pattern: /^gemini-1\.5-(?:flash|pro)(?:\b|[-._])/i, supportsVision: true, supportsAudio: true, supportsVideo: true, contextLength: 1_048_576 },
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
  // xAI Grok 3 mini is text-only unless the provider explicitly says otherwise.
  { pattern: /^grok-3-mini(?:\b|[-._])/i, supportsVision: false, supportsReasoning: true },
  // xAI Grok 3 variants without explicit provider vision metadata stay unverified.
  {
    pattern: /^grok-3(?:\b|[-._])/i,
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

  // Meta Llama 4 Scout / Maverick (and the bare family ID).
  {
    pattern: /^llama-?4(?:$|[-._](?:scout|maverick|behemoth)(?:\b|[-._]))/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 1_048_576,
    maxOutputTokens: 16_384,
  },
  // Meta Llama 3.2 Vision (Ollama uses llama3.2-vision).
  {
    pattern: /^llama-?3\.2.*vision/i,
    supportsVision: true,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 128_000,
    maxOutputTokens: 8_192,
  },
  // Vetted NVIDIA / Microsoft and local multimodal families; unknown names never qualify.
  { pattern: /^nemotron.*(?:-vl|vision)(?:\b|[-._])/i, supportsVision: true },
  { pattern: /^phi-(?:3(?:\.5)?-vision|4-multimodal)(?:\b|[-._])/i, supportsVision: true },
  { pattern: /^(?:llava|bakllava|moondream|internvl)(?:\b|[-._])/i, supportsVision: true },
  { pattern: /^kimi-k2\.5(?:\b|[-._])/i, supportsVision: true, supportsReasoning: true },
  // Meta Muse (api.meta.ai) - reasoning models whose hidden thinking
  // shares the output budget. Measured max_tokens=2048 burns entirely on
  // reasoning with zero visible text; the provider honours 8192+ (stop,
  // ~3.8k completion tokens on a 600-word prose reply via dev proxy).
  {
    pattern: /^muse-(?:ember|spark|wonder)(?:[-._]|$)/i,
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
  // Mistral Large variants vary; without explicit provider metadata, do not claim vision.
  {
    pattern: /^mistral-large(?:\b|[-._])/i,
    supportsReasoning: false,
    supportsStructuredOutput: true,
    contextLength: 128_000,
    maxOutputTokens: 8_192,
  },
];

const KNOWN_VENDORS = new Set([
  'openai', 'anthropic', 'google', 'deepseek', 'x-ai', 'meta', 'meta-llama', 'qwen', 'mistralai', 'mistral',
  'moonshotai', 'moonshot', 'nvidia', 'microsoft', 'llava-hf', 'openbmb', 'internvl', 'library',
]);

function stripVendorPrefix(providerId: string, modelId: string): string {
  const cleaned = modelId.trim().replace(/^models\//i, '');
  const slashIdx = cleaned.lastIndexOf('/');
  if (slashIdx >= 0) {
    const vendor = cleaned.slice(0, slashIdx).toLowerCase();
    if (!KNOWN_VENDORS.has(vendor) && vendor !== providerId.toLowerCase()) return '';
  }
  const bare = slashIdx >= 0 ? cleaned.slice(slashIdx + 1) : cleaned;
  // Strip OpenRouter suffixes like :free, :extended, :beta and Ollama quantization tags.
  return bare.replace(/:[a-z0-9._-]+$/i, '');
}

function knownProfile(providerId: string, modelId: string): ModelCapabilityProfile | undefined {
  const normalizedId = stripVendorPrefix(providerId, modelId);
  return normalizedId ? CAPABILITY_CATALOG.find((entry) => entry.pattern.test(normalizedId)) : undefined;
}

/** Explicit upstream metadata wins; vetted model-name defaults fill only gaps. */
export function enrichDiscoveredModel(
  providerId: string,
  model: DiscoveredModel
): DiscoveredModel {
  const profile = knownProfile(providerId, model.id);
  const explicitVision = typeof model.supportsVision === 'boolean' && model.visionSource !== 'catalog';
  const vision = explicitVision ? model.supportsVision : profile?.supportsVision;
  const next = { ...model };
  if (explicitVision) next.visionSource = 'provider';
  else if (typeof vision === 'boolean') next.visionSource = 'catalog';
  else delete next.visionSource;
  if (typeof vision === 'boolean') next.supportsVision = vision;
  else delete next.supportsVision;
  if (!profile) return next;

  return {
    ...next,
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

export const MODEL_CATALOG_VERSION = 2;
export type VisionPreference = 'auto' | 'enabled' | 'disabled';
export type ModelVisionReason = 'no-model' | 'provider' | 'catalog' | 'unsupported' | 'unknown' | 'disabled' | 'rejected';
export interface ModelVisionCapability {
  /** Whether the model itself is known to support image input, even if disabled by the owner. */
  supported: boolean;
  /** Whether M2M may actually send an image now. */
  allowed: boolean;
  reason: ModelVisionReason;
  source: 'provider' | 'catalog' | 'rejected' | 'unknown';
}

const rejectedVisionEndpoints = new Set<string>();
const listeners = new Set<() => void>();
let revision = 0;
const modelKey = (providerId: string, modelId: string) => `${providerId.trim()}::${modelId.trim()}`.toLowerCase();
const endpointKey = (providerId: string, modelId: string, baseUrl?: string) => `${modelKey(providerId, modelId)}::${baseUrl?.trim().replace(/\/+$/, '') ?? ''}`;
const notify = () => { revision++; for (const listener of listeners) listener(); };

export function markEndpointTextOnly(providerId: string, modelId: string, baseUrl?: string): void {
  const key = endpointKey(providerId, modelId, baseUrl);
  if (!modelId.trim() || rejectedVisionEndpoints.has(key)) return;
  rejectedVisionEndpoints.add(key);
  notify();
}

export function clearEndpointTextOnly(providerId: string, modelId: string, baseUrl?: string): void {
  const key = endpointKey(providerId, modelId, baseUrl);
  const prefix = `${modelKey(providerId, modelId)}::`;
  let changed = rejectedVisionEndpoints.delete(key);
  if (!baseUrl) for (const entry of rejectedVisionEndpoints) if (entry.startsWith(prefix)) changed = rejectedVisionEndpoints.delete(entry) || changed;
  if (changed) notify();
}

export function clearProviderVisionRejections(providerId: string): void {
  const prefix = `${providerId.trim().toLowerCase()}::`;
  let changed = false;
  for (const entry of rejectedVisionEndpoints) if (entry.startsWith(prefix)) changed = rejectedVisionEndpoints.delete(entry) || changed;
  if (changed) notify();
}

export function subscribeVisionCapabilities(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function visionCapabilityRevision(): number { return revision; }

/** Provider metadata wins, then vetted names; unknown and disabled models never receive images. */
export function resolveModelVision(
  providerId: string,
  modelId: string,
  preference: VisionPreference = 'auto',
  discovered?: Pick<DiscoveredModel, 'supportsVision' | 'visionSource'> | boolean,
  baseUrl?: string,
): ModelVisionCapability {
  const id = modelId.trim();
  if (!id) return { supported: false, allowed: false, reason: 'no-model', source: 'unknown' };
  const model = typeof discovered === 'boolean' ? { supportsVision: discovered } : discovered;
  const evidence = enrichDiscoveredModel(providerId, { id, label: id, ...model });
  const supported = evidence.supportsVision === true;
  const source = evidence.visionSource ?? 'unknown';
  if (rejectedVisionEndpoints.has(endpointKey(providerId, id)) || (baseUrl && rejectedVisionEndpoints.has(endpointKey(providerId, id, baseUrl)))) return { supported, allowed: false, reason: 'rejected', source: 'rejected' };
  if (evidence.supportsVision === false) return { supported: false, allowed: false, reason: 'unsupported', source };
  if (preference === 'disabled' && supported) return { supported, allowed: false, reason: 'disabled', source };
  if (supported) return { supported: true, allowed: true, reason: evidence.visionSource === 'catalog' ? 'catalog' : 'provider', source };
  return { supported: false, allowed: false, reason: preference === 'disabled' ? 'disabled' : 'unknown', source };
}

/** A legacy override is never evidence; it is migrated to Auto. */
export function normalizeVisionPreference(value: unknown): 'auto' | 'disabled' {
  return value === 'disabled' ? 'disabled' : 'auto';
}

/** Old caches mixed provider facts and M2M guesses. Keep context; re-prove vision on Refresh. */
export function restoreDiscoveredModelCatalog(models: unknown, version?: number): DiscoveredModel[] {
  if (!Array.isArray(models)) return [];
  return models.filter((item): item is DiscoveredModel => Boolean(item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim())).map((model) => {
    const { supportsVision, visionSource, ...rest } = model;
    const normalized = { ...rest, label: typeof model.label === 'string' && model.label.trim() ? model.label : model.id };
    if (version !== MODEL_CATALOG_VERSION) return normalized;
    return {
      ...normalized,
      ...(typeof supportsVision === 'boolean' ? { supportsVision } : {}),
      ...(typeof supportsVision === 'boolean' && (visionSource === 'provider' || visionSource === 'catalog') ? { visionSource } : {}),
    };
  });
}

export function cloneVisionGateMessage(capability: ModelVisionCapability, modelId: string): string {
  const model = modelId.trim();
  if (capability.reason === 'no-model') return 'Visual cloning is blocked: no model is selected. Open BYOK Vault and select a model with an eye icon, or use Analyze pacing only. The gallery was not opened.';
  if (capability.reason === 'disabled') return `Visual cloning is blocked: image input is disabled for this provider. Set Visual input capability to Auto in BYOK Vault, then Refresh or choose a model with an eye icon. The gallery was not opened.`;
  if (capability.reason === 'rejected') return `Visual cloning is blocked: ${model} rejected image input. Choose another model with an eye icon, or click Refresh in BYOK Vault to check again. The gallery was not opened.`;
  if (capability.reason === 'unsupported') return `Visual cloning is blocked: ${model} does not support image input. Choose a model with an eye icon in BYOK Vault, click Refresh to check again, or use Analyze pacing only. The gallery was not opened.`;
  return `Visual cloning is blocked: M2M cannot verify image input for ${model}. Click Refresh in BYOK Vault to check provider metadata, choose a model with an eye icon, or use Analyze pacing only. The gallery was not opened.`;
}
