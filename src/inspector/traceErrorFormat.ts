/**
 * Trace panel error formatting (Vector Trace v2 hotfix v0.13.00).
 *
 * The Trace panel must NEVER render a raw Zod dump — no
 * `JSON.stringify(zodError.issues)`, no native `too_big: String must …`
 * pretty-printer output. Any unexpected error is normalized into one clean,
 * actionable sentence the user can act on (spec: human-readable error
 * handling in the Trace panel UI).
 */

/** Signatures of raw Zod issue dumps that must never reach the panel. */
const RAW_ZOD_PATTERNS: RegExp[] = [
  /"code"\s*:\s*"(?:invalid_type|too_small|too_big|invalid_enum_value|unrecognized_keys)"/,
  /"issues"\s*:/,
  /(?:^|\n)\s*(?:too_big|too_small|invalid_type|invalid_enum_value|unrecognized_keys)\s*:/,
  /at\s+beats\[\d+\]/,
  /\[{"path"/,
];

const BUDGET_MESSAGE =
  'The trace produced vectors that exceeded the schema budget and was not applied. ' +
  'Lower Fidelity or Max Colors, then trace again.';

const FALLBACK_MESSAGE = 'Something went wrong while applying the trace. Please try again.';

/**
 * Format any trace-related error for the Trace panel: raw Zod dumps become a
 * clean actionable message, everything else is kept but length-capped so a
 * wall of text can never spill across the mobile (≤520px) panel.
 */
export function formatTraceV2Error(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  if (!raw.trim()) return FALLBACK_MESSAGE;
  if (RAW_ZOD_PATTERNS.some((pattern) => pattern.test(raw))) {
    // Over-budget vector paths are the known cause — point at the fix.
    if (/24000|24,000|over-budget|vectorPathData|node indexes/i.test(raw)) return BUDGET_MESSAGE;
    return FALLBACK_MESSAGE;
  }
  return raw.length > 400 ? `${raw.slice(0, 400)}…` : raw;
}
