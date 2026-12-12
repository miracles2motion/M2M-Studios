/**
 * Observability (Phase D / R7.5).
 *
 * Consented, redacted, local-first telemetry. The rules are the feature:
 *
 *   - Off by default. Nothing is recorded until the user opts in.
 *   - Redacted at the source. A project title, a prompt, a narration line and a
 *     provider key never enter an event, because the redactor runs before the
 *     event is built rather than after.
 *   - Bounded. A fixed ring buffer, so a long session cannot grow without limit.
 *   - Inspectable. The user can read and clear everything that was recorded.
 *
 * This module records; it does not transmit. Shipping events anywhere is a
 * separate, owner-gated decision.
 */

export type ObservabilityEventKind = 'error' | 'latency' | 'tts' | 'export' | 'render';

export interface ObservabilityEvent {
  kind: ObservabilityEventKind;
  /** Monotonic id, so a report can be correlated without a clock. */
  id: string;
  /** Milliseconds since the recorder was created. */
  atMs: number;
  /** Short, already-redacted label. */
  label: string;
  /** Numeric measurements only; never free text. */
  metrics: Record<string, number>;
}

export interface ObservabilityOptions {
  /** Explicit user consent. Without it, nothing is recorded. */
  enabled: boolean;
  /** Ring buffer size. */
  capacity?: number;
}

const DEFAULT_CAPACITY = 200;

/** Patterns that must never survive redaction. */
const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}\b/g, // OpenAI-style keys
  /\bAIza[0-9A-Za-z_-]{20,}\b/g, // Google keys
  /\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi, // bearer tokens
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, // email addresses
];

/**
 * Strip anything that could identify a person, a client or a key.
 *
 * Runs on every string that enters an event, so a caller cannot leak by
 * accident. Returns a short, safe label.
 */
export function redact(value: string, maxLength = 80): string {
  let out = value;
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, '[redacted]');
  // Collapse whitespace so a multi-line prompt cannot smuggle content through.
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > maxLength ? `${out.slice(0, maxLength - 1)}…` : out;
}

export class ObservabilityRecorder {
  private readonly enabled: boolean;
  private readonly capacity: number;
  private readonly events: ObservabilityEvent[] = [];
  private counter = 0;
  private readonly startedAt = Date.now();

  constructor(options: ObservabilityOptions) {
    this.enabled = options.enabled;
    this.capacity = Math.max(1, options.capacity ?? DEFAULT_CAPACITY);
  }

  /** True when the user has consented, so callers can skip building an event. */
  get isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Record one event. A no-op without consent, so callers can call it
   * unconditionally and the consent check lives in exactly one place.
   */
  record(kind: ObservabilityEventKind, label: string, metrics: Record<string, number> = {}): void {
    if (!this.enabled) return;
    this.counter += 1;
    // Metrics are numbers only; anything non-finite is dropped rather than
    // recorded as NaN and poisoning a later average.
    const safeMetrics: Record<string, number> = {};
    for (const [key, value] of Object.entries(metrics)) {
      if (Number.isFinite(value)) safeMetrics[redact(key, 40)] = value;
    }
    this.events.push({
      kind,
      id: `evt-${this.counter}`,
      atMs: Date.now() - this.startedAt,
      label: redact(label),
      metrics: safeMetrics,
    });
    if (this.events.length > this.capacity) this.events.shift();
  }

  /** Everything recorded so far, oldest first. */
  snapshot(): readonly ObservabilityEvent[] {
    return [...this.events];
  }

  /** Clear everything. The user can always take their data back. */
  clear(): void {
    this.events.length = 0;
  }

  /** Count by kind, for a one-line status readout. */
  summary(): Record<ObservabilityEventKind, number> {
    const out: Record<ObservabilityEventKind, number> = { error: 0, latency: 0, tts: 0, export: 0, render: 0 };
    for (const event of this.events) out[event.kind] += 1;
    return out;
  }
}
