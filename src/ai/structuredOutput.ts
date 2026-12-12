/**
 * H8: provider-neutral strict JSON contract for small machine-read replies.
 *
 * The DSL builder remains free-form text by design. This module is only for
 * outputs the app must parse mechanically (the blind judge verdict). It gives
 * the stream client one canonical request shape and translates it to each
 * provider dialect at the transport boundary:
 *   - OpenAI-compatible:  response_format: { type: 'json_schema', ... }
 *   - Anthropic:          a forced single tool whose input IS the payload
 *   - Gemini:             generationConfig.responseMimeType/responseSchema
 *
 * Capability is opt-in evidence, never an assumption: callers pass
 * `supportsStructuredOutput` only when the enriched catalog (or a previous
 * successful probe in the same session) established it. Any rejection falls
 * back to the legacy prompted-JSON path, so a wrong guess costs one extra
 * cheap call on the judge only — never a lost build.
 */

export interface StructuredOutputContract {
  /** Stable machine name, e.g. 'm2m_design_judge_verdict'. */
  name: string;
  description?: string;
  /** JSON Schema (strict subset: no $ref/oneOf needed for verdict-sized payloads). */
  schema: Record<string, unknown>;
}

export const JUDGE_VERDICT_CONTRACT: StructuredOutputContract = {
  name: 'm2m_design_judge_verdict',
  description: 'Blind design-judge verdict for one built beat.',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['score', 'subjectGuess', 'issues'],
    properties: {
      score: { type: 'number', minimum: 0, maximum: 10 },
      subjectGuess: { type: 'string' },
      issues: { type: 'array', maxItems: 4, items: { type: 'string' } },
    },
  },
};

/**
 * Decide whether to attempt structured output for this call.
 * - Explicit `supportsStructuredOutput` on the enriched model record wins.
 * - `structuredOutputProbedOk` (set after a prior successful strict call this
 *   session) upgrades unknown models.
 * - A session rejection set (provider+model pairs that refused the contract)
 *   permanently demotes that pair for the session.
 */
const sessionRejected = new Set<string>();
export function noteStructuredOutputRejected(providerId: string, model: string): void {
  sessionRejected.add(`${providerId}::${model}`.toLowerCase());
}
export function structuredOutputRejected(providerId: string, model: string): boolean {
  return sessionRejected.has(`${providerId}::${model}`.toLowerCase());
}

export function shouldAttemptStructuredOutput(input: {
  byokProviderId: string;
  model: string;
  discoveredSupports?: boolean | null;
  explicitOptIn?: boolean;
  baseUrl: string;
}): boolean {
  if (structuredOutputRejected(input.byokProviderId, input.model)) return false;
  if (input.explicitOptIn) return true;
  if (input.discoveredSupports === true) return true;
  if (input.discoveredSupports === false) return false;
  return false; // unknown capability: stay on the proven prompted-JSON path
}

/** Anthropic: forced tool. The tool's input schema is our contract schema. */
export function anthropicToolFor(contract: StructuredOutputContract) {
  return {
    name: contract.name,
    description: contract.description ?? 'Return the structured result.',
    input_schema: contract.schema,
  };
}

/** OpenAI-compatible response_format for json_schema mode. */
export function openAiResponseFormat(contract: StructuredOutputContract) {
  return {
    type: 'json_schema',
    json_schema: {
      name: contract.name,
      description: contract.description,
      strict: true,
      schema: contract.schema,
    },
  };
}

/** Gemini generationConfig additions. */
export function geminiGenerationConfig(contract: StructuredOutputContract) {
  return {
    responseMimeType: 'application/json',
    responseSchema: contract.schema,
  };
}
