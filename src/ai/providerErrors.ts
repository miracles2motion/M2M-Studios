export type ProviderFault =
  | 'context_overflow'
  | 'provider_quota_exhausted'
  | 'provider_rate_limited'
  | 'key_rejected'
  | 'provider_upstream_5xx'
  | 'model_not_found'
  | 'content_filtered'
  | 'request_error';

export interface ClassifiedProviderError {
  fault: ProviderFault;
  retryable: boolean;
  isContextOverflow: boolean;
  isQuotaExhausted: boolean;
  isRateLimited: boolean;
  retryAfterMs?: number;
  userMessage: string;
}

// 20+ cross-provider context overflow patterns (OpenAI, Anthropic, Gemini, OpenRouter,
// Groq, DeepSeek, Mistral, Together, Fireworks, Ollama, vLLM, Bedrock, Azure).
const CONTEXT_OVERFLOW_PATTERNS: RegExp[] = [
  /context_length_exceeded/i,
  /context_window_exceeded/i,
  /context[_ ]budget[_ ]exceeded/i,
  /context exceeds/i,
  /exceeds.*model budget/i,
  /maximum context length/i,
  /model'?s maximum context/i,
  /prompt is too long/i,
  /prompt_too_long/i,
  /input is too long/i,
  /input_too_long/i,
  /exceeds the maximum number of tokens/i,
  /exceeds the context window/i,
  /context window.*(?:exceeded|limit|too large|full|maximum)/i,
  /context size.*exceeded/i,
  /(?:input|prompt|request)\s+token(?:s)?\s+(?:count\s+)?exceeds/i,
  /too many tokens/i,
  /max_prompt_tokens/i,
  /max_tokens_exceeded/i,
  /token limit.*(?:exceeded|reached|maximum)/i,
  /exceeded.*token limit/i,
  /request_too_large/i,
  /payload too large/i,
  /entity too large/i,
  /reduce the length of the messages/i,
  /please reduce your prompt/i,
  /sequence length.*exceeds/i,
  /maximum number of tokens allowed/i,
  /resource_exhausted.*(?:token|context|prompt|input|length)/i,
  /(?:token|context|prompt|input|length).*resource_exhausted/i,
];

// Hard billing / quota exhaustion patterns (non-retryable).
const QUOTA_EXHAUSTED_PATTERNS: RegExp[] = [
  /insufficient_quota/i,
  /provider_quota_exhausted/i,
  /quota_exhausted/i,
  /exceeded your current quota/i,
  /credit balance is too low/i,
  /insufficient[_\s]+credits?/i,
  /out of credits/i,
  /no credits remaining/i,
  /insufficient[_\s]+balance/i,
  /insufficient[_\s]+funds/i,
  /billing[_\s]+hard[_\s]+limit/i,
  /billing.*(?:not active|required|disabled|limit reached)/i,
  /payment required/i,
  /add credits/i,
  /top up your/i,
  /quota.*(?:exhausted|exceeded).*billing/i,
];

// Transient rate-limit / capacity patterns (retryable).
const RATE_LIMIT_PATTERNS: RegExp[] = [
  /rate_limit_exceeded/i,
  /rate[_\s-]?limit/i,
  /too many requests/i,
  /requests per minute/i,
  /tokens per minute/i,
  /throttlingexception/i,
  /overloaded_error/i,
  /overload(?:ed)?/i,
  /temporarily overloaded/i,
  /capacity exceeded/i,
  /server is overloaded/i,
];

// Auth / invalid key patterns.
const AUTH_ERROR_PATTERNS: RegExp[] = [
  /invalid_api_key/i,
  /key_rejected/i,
  /authentication_error/i,
  /api key not valid/i,
  /incorrect api key/i,
  /unauthorized/i,
  /permission_denied/i,
  /forbidden/i,
  /invalid x-api-key/i,
];

// Model not found patterns.
const MODEL_NOT_FOUND_PATTERNS: RegExp[] = [
  /model_not_found/i,
  /model.*does not exist/i,
  /not found for api version/i,
  /unknown model/i,
];

// Content policy / safety block patterns.
const CONTENT_FILTER_PATTERNS: RegExp[] = [
  /content_filter/i,
  /content_filtered/i,
  /content_policy_violation/i,
  /safety_block/i,
  /provider_blocked/i,
  /blocked by safety/i,
];

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text));
}

/** Only mark an endpoint text-only when the provider actually rejects image input. */
export function isVisionInputRejection(opts: { status?: number | null; code?: string | number; bodyText?: string }): boolean {
  const text = `${opts.code ?? ''} ${opts.bodyText ?? ''}`;
  const mediaConstraint = /(?:image|vision).{0,35}(?:format|mime|decode|corrupt|too large|dimension|resolution|size|\b(?:kb|mb|gb|pixels?|px|bytes?)\b)|(?:format|mime|decode|corrupt|dimension|resolution|size).{0,35}(?:image|vision)/i;
  if (/(?:model|endpoint).{0,60}(?:text.only|only supports text|only accepts text)|(?:i|assistant)\s+(?:am|am currently|only)\s+(?:a\s+)?(?:text.only|not (?:a\s+)?(?:vision|multimodal))|(?:i|model|assistant).{0,25}(?:don't|do not|doesn't|does not) have (?:any |access to )?(?:vision|image input|visual input) (?:capabilit|support)|(?:image|vision|multimodal|image[_ ]url|inline[_ ]?data).{0,90}(?:not supported|unsupported|does not support|not enabled|not available|not accepted|not allowed|not permitted|not a vision|not a multimodal)|(?:does not support|not supported|not allowed|not permitted).{0,90}(?:image|vision|multimodal|image[_ ]url|inline[_ ]?data)|(?:vision|image)[_ -]?(?:not[_ -]?supported|unsupported)|unsupported[_ -]?(?:image|vision)|does not support (?:input|content) (?:of )?type.{0,30}image/i.test(text)) {
    if (!mediaConstraint.test(text) || /(?:model|endpoint).{0,60}(?:text.only|only supports text|only accepts text)|(?:model|endpoint).{0,50}(?:does not support|not support).{0,20}(?:image|vision)/i.test(text)) return true;
  }
  if (mediaConstraint.test(text)) return false;
  if (opts.status === 415) return true;
  return /(?:unsupported|only supports|only accept|invalid content type|unrecognized content type).{0,90}(?:image|vision|multimodal|image[_ ]url|inline[_ ]?data)/i.test(text);
}

/** A model may report missing vision in prose even when HTTP succeeded. */
export function isVisionUnavailableReply(text: string): boolean {
  const normalized = text.replace(/[’‘]/g, "'");
  const cannot = "(?:can't|cannot|unable to|not able to)";
  const target = '(?:image|images|visual|picture|frame|attachment|input)';
  const direct = new RegExp(`${cannot}\\s+(?:see|view|analyze|analyse|process|access|inspect|read)\\s+(?:(?:the|an?|any|this|that|your|uploaded|attached|provided)\\s+){0,3}${target}|(?:don't|do not)\\s+see\\s+(?:(?:the|an?|any|this|that|your|uploaded|attached|provided)\\s+){0,3}${target}`, 'i');
  const noAttachment = /(?:^|[.!?]\s+)(?:there (?:is|was) )?(?:no|not any|not an?)\s+(?:image|visual|picture|frame|attachment).{0,30}(?:attached|provided|available)|(?:don't have|do not have|doesn't have|does not have)\s+(?:(?:access|the ability)\s+to\s+)?(?:images|image input|vision|visual input)|(?:i|model|assistant).{0,25}(?:text.only|not multimodal|not a vision model)/i;
  return direct.test(normalized) || noAttachment.test(normalized);
}

/**
 * Parses an HTTP `Retry-After` header (either integer/float seconds or HTTP-date)
 * into a bounded millisecond delay.
 */
export function parseRetryAfterMs(header?: string | null): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (!trimmed) return undefined;

  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(120_000, Math.max(250, Math.round(asSeconds * 1000)));
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const delta = parsedDate - Date.now();
    if (delta > 0) {
      return Math.min(120_000, Math.max(250, Math.round(delta)));
    }
  }

  return undefined;
}

/**
 * Computes a bounded retry delay with jitter for retryable provider faults.
 */
export function computeRetryDelayMs(attempt: number, retryAfterMs?: number): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    const jitter = Math.floor(Math.random() * 400);
    return Math.min(60_000, Math.max(250, Math.round(retryAfterMs) + jitter));
  }
  const base = Math.min(30_000, 1000 * 2 ** safeAttempt);
  const jitter = Math.floor(Math.random() * Math.max(100, Math.round(base * 0.25)));
  return Math.min(60_000, base + jitter);
}

/**
 * Cross-provider error and context-overflow classifier.
 */
export function classifyProviderError(opts: {
  status?: number | null;
  bodyText?: string;
  code?: string | number;
  retryAfterHeader?: string | null;
}): ClassifiedProviderError {
  const wireCode = Number(String(opts.code ?? '').trim());
  const status = opts.status && opts.status >= 400 ? opts.status : Number.isInteger(wireCode) && wireCode >= 400 && wireCode <= 599 ? wireCode : opts.status ?? null;
  const combined = `${opts.code ?? ''} ${opts.bodyText ?? ''}`.trim();
  const retryAfterMs = parseRetryAfterMs(opts.retryAfterHeader);

  // 1. Context overflow (check before generic 400/413/429)
  if (status === 413 || matchesAny(combined, CONTEXT_OVERFLOW_PATTERNS)) {
    return {
      fault: 'context_overflow',
      retryable: false,
      isContextOverflow: true,
      isQuotaExhausted: false,
      isRateLimited: false,
      userMessage:
        'Prompt or attached media exceeded the model context window. Shorten the prompt, trim history, or pick a larger-context model.',
    };
  }

  // 2. Hard billing / quota exhaustion (must NOT be misclassified as retryable 429)
  if (status === 402 || matchesAny(combined, QUOTA_EXHAUSTED_PATTERNS)) {
    return {
      fault: 'provider_quota_exhausted',
      retryable: false,
      isContextOverflow: false,
      isQuotaExhausted: true,
      isRateLimited: false,
      userMessage:
        'Your provider account has exhausted its quota or credit balance. Check billing in your provider dashboard.',
    };
  }

  // 3. Auth / API key rejected
  if (status === 401 || status === 403 || matchesAny(combined, AUTH_ERROR_PATTERNS)) {
    return {
      fault: 'key_rejected',
      retryable: false,
      isContextOverflow: false,
      isQuotaExhausted: false,
      isRateLimited: false,
      userMessage:
        'API key was rejected by the provider. Verify your key and permissions in BYOK Vault.',
    };
  }

  // 4. Retryable rate limit / transient overload
  if (status === 429 || status === 529 || (!(typeof status === 'number' && status >= 500) && (matchesAny(combined, RATE_LIMIT_PATTERNS) || /\bprovider_rate_limited\b/i.test(combined)))) {
    return {
      fault: 'provider_rate_limited',
      retryable: true,
      isContextOverflow: false,
      isQuotaExhausted: false,
      isRateLimited: true,
      retryAfterMs,
      userMessage: retryAfterMs
        ? `Provider rate limit reached. Retry in ~${Math.ceil(retryAfterMs / 1000)}s.`
        : 'Provider rate limit reached. Wait a moment and retry.',
    };
  }

  // 5. Upstream 5xx transient server failure
  if ((typeof status === 'number' && status >= 500) || /high demand|temporarily unavailable|service[_ ]unavailable|try again later|provider_upstream_5xx|\bUNAVAILABLE\b/i.test(combined)) {
    return {
      fault: 'provider_upstream_5xx',
      retryable: true,
      isContextOverflow: false,
      isQuotaExhausted: false,
      isRateLimited: false,
      retryAfterMs,
      userMessage: typeof status === 'number' && status >= 500 ? `Provider upstream error (HTTP ${status}). This is usually temporary — retry shortly.` : 'The provider is temporarily unavailable. This is usually temporary — retry shortly.',
    };
  }

  // 6. Model not found
  if (status === 404 || matchesAny(combined, MODEL_NOT_FOUND_PATTERNS)) {
    return {
      fault: 'model_not_found',
      retryable: false,
      isContextOverflow: false,
      isQuotaExhausted: false,
      isRateLimited: false,
      userMessage:
        'Selected model was not found on this provider. Run Discover Models in BYOK Vault to pick an active model.',
    };
  }

  // 7. Content safety / filter
  if (matchesAny(combined, CONTENT_FILTER_PATTERNS)) {
    return {
      fault: 'content_filtered',
      retryable: false,
      isContextOverflow: false,
      isQuotaExhausted: false,
      isRateLimited: false,
      userMessage: 'The provider blocked this response due to content safety filters.',
    };
  }

  const transientConnection = /\b(?:incomplete_stream|provider_stream_error|provider_connection_error|first_progress_timeout|idle_timeout)\b/i.test(combined);
  return {
    fault: 'request_error',
    retryable: transientConnection,
    isContextOverflow: false,
    isQuotaExhausted: false,
    isRateLimited: false,
    userMessage:
      status != null
        ? `Provider rejected the request (HTTP ${status}).`
        : 'The provider request failed.',
  };
}

// Daily request-per-day / billing quota exhaustion (proposal 0.5.4): these
// will NOT clear on a short backoff — firing the next beat's request would be
// doomed, so the build queue must halt immediately instead.
const DAILY_QUOTA_PATTERNS: RegExp[] = [
  /GenerateRequestsPerDay/i,
  /free_tier_requests/i,
  /requests?\s+per\s+day/i,
  /daily\s+(?:request|quota|limit)/i,
  /quota.*per\s+day/i,
  /retry\s+in\s+\d+\s*h/i,
  /retry in \d+:\d+:\d+/i,
  /limit:\s*\d+\s*\/\s*1\s*day/i,
  /provider_quota_exhausted/i,
  /insufficient_quota/i,
  /exceeded your current quota/i,
  /billing.*hard limit/i,
];

/**
 * Smart 429 classifier: returns a human reason when the provider reported
 * DAILY (RPD/billing) quota exhaustion — halt the queue, preserve committed
 * beats, never fire a doomed Beat N+1. Transient RPM/TPM limits return null
 * (the normal backoff path owns those).
 */
export function isDailyQuotaFailure(opts: {
  httpStatus?: number | null;
  error?: { code?: string; message?: string; upstreamBody?: string } | null;
}): string | null {
  const combined = `${opts.error?.code ?? ''} ${opts.error?.message ?? ''} ${opts.error?.upstreamBody ?? ''}`;
  if (!combined.trim()) return null;
  if (!matchesAny(combined, DAILY_QUOTA_PATTERNS)) return null;
  // Gemini-style reason extraction: surface the exact provider reason when present.
  const reason =
    /GenerateRequestsPerDay/i.test(combined)
      ? 'Daily free-tier request limit reached (GenerateRequestsPerDay).'
      : /free_tier_requests/i.test(combined)
        ? 'Daily free-tier request quota exhausted (free_tier_requests).'
        : /insufficient_quota|exceeded your current quota|billing/i.test(combined)
          ? 'Provider quota/billing limit reached.'
          : 'Daily request quota exhausted for this provider.';
  const reset = /retry in ([^."']+)/i.exec(combined)?.[1];
  return reset ? `${reason} Resets in ${reset}.` : `${reason} It resets after the provider's daily window.`;
}
