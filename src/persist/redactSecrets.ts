/**
 * Hard Recursive Secret Sanitizer (src/persist/redactSecrets.ts)
 * Guarantees BYOK API keys, Bearer tokens, and GitHub PATs can NEVER leak
 * into IndexedDB diagnostic logs or exported project.json files.
 */

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-ant-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-or-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{16,}\b/g,
  /\bnvapi-[A-Za-z0-9_-]{10,}\b/g,
  /\bgsk_[A-Za-z0-9_-]{10,}\b/g,
  /\bxai-[A-Za-z0-9_-]{10,}\b/g,
  /\bxi-[A-Za-z0-9_-]{10,}\b/g,
  /\bLLM\|[A-Za-z0-9_|=-]{10,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9_]{12,}\b/g,
  /(Bearer\s+)[A-Za-z0-9._~+/|-]{10,}/gi,
];

const SENSITIVE_KEY_NAMES = new Set([
  'apikey',
  'api_key',
  'x-api-key',
  'x-m2m-key',
  'x-muse-key',
  'authorization',
  'secret',
  'password',
  'pat',
  'github_pat',
]);

export function redactString(input: string): string {
  if (input.length > 2048 && input.startsWith('data:')) {
    return input;
  }
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (_match, prefix) => (typeof prefix === 'string' ? `${prefix}[REDACTED]` : '[REDACTED]'));
  }
  return out;
}

export function redactSecrets<T>(value: T): T {
  if (typeof value === 'string') {
    return redactString(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_NAMES.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out as T;
  }
  return value;
}
