export interface ProviderModelMetadata {
  supportsVision?: boolean;
  supportsAudio?: boolean;
  supportsVideo?: boolean;
  supportsReasoning?: boolean;
  supportsStructuredOutput?: boolean;
  supportsImageGeneration?: boolean;
  supportsPromptCache?: boolean;
  contextLength?: number;
  maxOutputTokens?: number;
  ownedBy?: string;
}

export function readProviderModelMetadata(raw: unknown, providerId?: string): ProviderModelMetadata;
