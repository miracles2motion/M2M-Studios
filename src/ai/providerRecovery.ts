import type { StreamOpenUIOutcome } from './streamClient';

/** A capacity failure is explicitly retryable once; never silently switch a provider. */
export function isProviderCapacityFailure(outcome: Pick<StreamOpenUIOutcome, 'httpStatus' | 'error'>): boolean {
  const code = Number(outcome.error?.code);
  const status = outcome.httpStatus && outcome.httpStatus >= 400 ? outcome.httpStatus : Number.isInteger(code) && code >= 400 ? code : outcome.httpStatus;
  const text = `${outcome.error?.code ?? ''} ${outcome.error?.message ?? ''}`;
  return status === 503 || status === 529 || Boolean(status && status >= 500 && /overload|queue.?limit|capacity|temporar(?:y|ily) unavailable/i.test(text)) || /overloaded_error|queue.?limit|temporar(?:y|ily) unavailable/i.test(text) && (!status || status < 400);
}

export const PROVIDER_CAPACITY_BACKOFF_MS = 3000;

export function providerRecoveryMessage(beatN?: number): string {
  return `503: the provider is temporarily overloaded${beatN ? ` on beat ${beatN}` : ''}. The app will retry once after 3 seconds; you can also switch provider and retry. Your work is safe.`;
}

export function isProviderRecoveryReason(reason?: string | null): boolean {
  return Boolean(reason && /503|overload|queue.?limit|temporar(?:y|ily) unavailable/i.test(reason));
}
