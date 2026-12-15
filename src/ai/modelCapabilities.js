/** Provider model metadata normalization shared by the cloud proxy and local discovery. */

const record = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const list = (value) => Array.isArray(value) ? value : [];
const key = (value) => typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';

function booleanValue(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = key(value);
    if (['true', 'yes', 'supported', 'enabled', 'available'].includes(normalized)) return true;
    if (['false', 'no', 'unsupported', 'disabled', 'unavailable', 'not_supported'].includes(normalized)) return false;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const nested = record(value);
    return booleanValue(nested.supported ?? nested.enabled ?? nested.input ?? nested.available);
  }
  return undefined;
}

function firstBoolean(...values) {
  const found = values.map(booleanValue).filter((value) => value !== undefined);
  // Conflicting explicit metadata is not evidence that this model can read images.
  if (found.includes(false)) return false;
  return found.includes(true) ? true : undefined;
}

const imageModality = (value) => ['image', 'images', 'vision', 'image_url', 'image_input', 'visual', 'multimodal_image'].includes(value);
const visionField = (value) => {
  const flag = booleanValue(value);
  if (flag !== undefined) return flag;
  if (typeof value === 'string' && ['none', 'text', 'text_only'].includes(key(value))) return false;
  return modalityList(value);
};

function modalityList(value, field = 'input') {
  if (Array.isArray(value)) {
    const entries = value.map((item) => typeof item === 'string' ? { name: key(item), supported: true } : { name: key(item?.type ?? item?.modality ?? item?.name), supported: booleanValue(item?.supported ?? item?.enabled) !== false }).filter((item) => item.name);
    if (!entries.length) return undefined;
    if (entries.some((item) => imageModality(item.name) && item.supported)) return true;
    if (entries.some((item) => ['text', 'text_only', 'audio', 'video', 'embedding', 'embeddings'].includes(item.name) && item.supported)) return false;
    if (entries.some((item) => imageModality(item.name) && !item.supported)) return false;
    return undefined;
  }
  if (typeof value === 'string') {
    const normalized = key(value);
    if (field === 'input' && (normalized === 'text_only' || normalized === 'text' || normalized === 'audio')) return false;
    if (field === 'input' && (imageModality(normalized) || ['text_image', 'text+image', 'image_text', 'image+text'].includes(normalized))) return true;
    if (field === 'input' && /[+,|]/.test(value)) return modalityList(value.split(/[+,|]/));
    if (field === 'output' && imageModality(normalized)) return true;
    if (field === 'output' && ['text', 'audio', 'video', 'embedding', 'embeddings'].includes(normalized)) return false;
  }
  if (value && typeof value === 'object') {
    const nested = record(value);
    if (nested.modalities !== undefined || nested.input_modalities !== undefined || nested.inputModalities !== undefined) return modalityList(nested.modalities ?? nested.input_modalities ?? nested.inputModalities, field);
    if (nested.type !== undefined || nested.modality !== undefined) return modalityList([nested], field);
  }
  return undefined;
}

function modalityDirection(value) {
  if (typeof value !== 'string') return undefined;
  const parts = value.split(/\s*(?:->|→)\s*/);
  if (parts.length !== 2) return undefined;
  const input = parts[0].split(/[+,|/\s]+/).map(key).filter(Boolean);
  if (input.some(imageModality)) return true;
  if (input.includes('text') || input.includes('audio') || input.includes('video')) return false;
  return undefined;
}

function capabilityList(value) {
  if (!Array.isArray(value)) return undefined;
  const entries = value.map((item) => typeof item === 'string' ? { name: key(item), supported: true } : { name: key(item?.name ?? item?.type), supported: booleanValue(item?.supported ?? item?.enabled) !== false }).filter((item) => item.name);
  if (entries.some((item) => imageModality(item.name) && item.supported)) return true;
  if (entries.some((item) => item.name === 'text_only' && item.supported)) return false;
  // Ollama's native /api/show capabilities are an explicit list including completion.
  if (entries.some((item) => item.name === 'completion' && item.supported)) return false;
  if (entries.some((item) => imageModality(item.name) && !item.supported)) return false;
  return undefined;
}

function positiveNumber(...values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.floor(value);
    if (typeof value === 'string') {
      const match = value.trim().match(/^(\d[\d,]*)(?:\.(\d+))?\s*([km])?$/i);
      if (!match) continue;
      const parsed = Number(`${match[1].replace(/,/g, '')}${match[2] ? `.${match[2]}` : ''}`) * (match[3]?.toLowerCase() === 'm' ? 1_000_000 : match[3]?.toLowerCase() === 'k' ? 1_000 : 1);
      if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
    }
  }
  return undefined;
}

/** @param {unknown} raw @param {string} [providerId] */
export function readProviderModelMetadata(raw, providerId = '') {
  const model = record(raw);
  const caps = record(model.capabilities);
  const architecture = record(model.architecture);
  const topLevel = record(model.top_provider);
  const modelInfo = record(model.model_info ?? model.modelInfo);
  const input = record(caps.input ?? model.input);
  const explicit = firstBoolean(
    model.supports_vision, model.supportsVision, visionField(model.vision), model.vision_supported, model.visionSupported, model.vision_enabled, model.visionEnabled,
    model.supports_image, model.supportsImage, model.supports_images, model.supportsImages, model.accepts_images, model.acceptsImages, model.image_capable, model.imageCapable,
    model.supports_image_input, model.supportsImageInput, model.supports_vision_input, model.supportsVisionInput, model.supports_visual_input, model.supportsVisualInput,
    model.image_input, model.imageInput, model.vision_input, model.visionInput, model.input_image, model.inputImage, model.visual_input, model.visualInput,
    visionField(caps.vision), caps.image, caps.images, caps.image_input, caps.imageInput, caps.supports_vision, caps.supportsVision,
    caps.supports_image, caps.supportsImage, caps.supports_images, caps.supportsImages, caps.supports_image_input, caps.supportsImageInput, caps.vision_enabled, caps.visionEnabled,
    input.vision, input.image, input.images, input.supports_vision, input.supportsVision, input.supports_image, input.supportsImage,
  );
  const lists = [
    architecture.input_modalities, architecture.inputModalities, architecture.input_modality, architecture.inputModality,
    model.input_modalities, model.inputModalities, model.input_modality, model.inputModality,
    model.supported_input_modalities, model.supportedInputModalities, model.input_types, model.inputTypes,
    caps.input_modalities, caps.inputModalities, caps.input_modality, caps.inputModality, caps.input, model.input,
  ].map((value) => modalityList(value));
  const modalities = [architecture.modality, model.modality, model.modalities, model.supported_modalities, model.supportedModalities].map(modalityDirection);
  const generic = [model.supported_modalities, model.supportedModalities, model.modalities].map((value) => modalityList(value));
  const capability = [model.capabilities, model.features, model.supported_features, model.supportedFeatures].map(capabilityList);
  const pick = (flags) => { const known = flags.filter((value) => value !== undefined); return known.includes(false) ? false : known.includes(true) ? true : undefined; };
  // A dedicated flag is stronger than generic completion/features; contradictory explicit input fields fail closed.
  const supportsVision = explicit ?? pick([...lists, ...modalities]) ?? pick([...generic, ...capability]);

  const contextLength = positiveNumber(
    model.contextLength, model.context_length, model.context_window, model.contextWindow, model.context_size, model.contextSize,
    model.max_context_length, model.maxContextLength, model.max_context_tokens, model.maxContextTokens,
    model.context_window_tokens, model.contextWindowTokens, model.inputTokenLimit, model.max_input_tokens, model.maxInputTokens, model.n_ctx,
    caps.context_length, caps.contextLength, topLevel.context_length, topLevel.contextLength,
    ...Object.entries(modelInfo).filter(([name]) => name.endsWith('.context_length')).map(([, value]) => value),
  );
  const maxOutputTokens = positiveNumber(
    model.maxOutputTokens, model.max_output_tokens, model.max_completion_tokens, model.maxCompletionTokens,
    model.output_tokens, model.outputTokenLimit, model.output_token_limit,
    providerId === 'anthropic' ? model.max_tokens : undefined, topLevel.max_output_tokens, topLevel.max_completion_tokens,
  );
  const supportedParameters = list(model.supported_parameters ?? model.supportedParameters).map(key);
  const supportsReasoning = firstBoolean(model.supports_reasoning, model.supportsReasoning, model.reasoning, caps.reasoning, supportedParameters.includes('reasoning') ? true : undefined);
  const supportsStructuredOutput = firstBoolean(model.supports_structured_output, model.supportsStructuredOutput, model.structured_output, caps.structured_output, caps.structuredOutput, supportedParameters.some((value) => ['structured_outputs', 'structured_output', 'response_format', 'json_schema'].includes(value)) ? true : undefined);
  const supportsImageGeneration = firstBoolean(model.supports_image_generation, model.supportsImageGeneration, model.image_generation, caps.image_generation, caps.imageGeneration, modalityList(architecture.output_modalities ?? model.output_modalities ?? model.outputModalities, 'output'));
  const supportsAudio = firstBoolean(model.supports_audio, model.supportsAudio, caps.audio, list(architecture.input_modalities ?? model.input_modalities ?? model.inputModalities).some((item) => key(item) === 'audio') ? true : undefined);
  const supportsVideo = firstBoolean(model.supports_video, model.supportsVideo, caps.video, list(architecture.input_modalities ?? model.input_modalities ?? model.inputModalities).some((item) => key(item) === 'video') ? true : undefined);
  const supportsPromptCache = firstBoolean(model.supports_prompt_cache, model.supportsPromptCache, model.prompt_cache, caps.prompt_cache, caps.promptCache);
  const ownedBy = typeof model.owned_by === 'string' ? model.owned_by : typeof model.ownedBy === 'string' ? model.ownedBy : typeof model.publisher === 'string' ? model.publisher : undefined;

  return {
    ...(supportsVision !== undefined ? { supportsVision } : {}),
    ...(contextLength !== undefined ? { contextLength } : {}),
    ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
    ...(supportsReasoning !== undefined ? { supportsReasoning } : {}),
    ...(supportsStructuredOutput !== undefined ? { supportsStructuredOutput } : {}),
    ...(supportsImageGeneration !== undefined ? { supportsImageGeneration } : {}),
    ...(supportsAudio !== undefined ? { supportsAudio } : {}),
    ...(supportsVideo !== undefined ? { supportsVideo } : {}),
    ...(supportsPromptCache !== undefined ? { supportsPromptCache } : {}),
    ...(ownedBy ? { ownedBy } : {}),
  };
}
