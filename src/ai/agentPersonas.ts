import type { ByokConfig } from '../store/studioStore';

export type AgentPersonaRole = 'director' | 'animator' | 'critic';
export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface AgentPersonaConfig {
  role: AgentPersonaRole;
  label: string;
  description: string;
  temperature: number;
  reasoningEffort: ReasoningEffort;
  maxOutputTokens: number;
  systemDirective: string;
}

export const AGENT_PERSONAS: Record<AgentPersonaRole, AgentPersonaConfig> = {
  director: {
    role: 'director',
    label: 'Director',
    description: 'Plan & Film Bible architect — defines narrative arc, pacing, visual language, and beat structure.',
    temperature: 0.35,
    reasoningEffort: 'high',
    maxOutputTokens: 8192,
    systemDirective:
      'Operate as Creative Director: establish a cohesive film bible, clear narrative beat arc, strong visual polarity, and unambiguous per-beat layout intent.',
  },
  animator: {
    role: 'animator',
    label: 'Animator',
    description: 'Fast cache-warmed JSON/edit builder — executes schema-valid studio operations and layout macros.',
    temperature: 0.25,
    reasoningEffort: 'low',
    maxOutputTokens: 16384,
    systemDirective:
      'Operate as Production Animator: emit crisp, deterministic, schema-valid studio operations and use host layout macros for spatial geometry.',
  },
  critic: {
    role: 'critic',
    label: 'Critic',
    description: 'Calibrated blind art-director rubric evaluator — audits contrast, stage bounds, hierarchy, and polish.',
    temperature: 0.15,
    reasoningEffort: 'medium',
    maxOutputTokens: 4096,
    systemDirective:
      'Operate as Blind Art-Director Critic: score strictly against visual clarity, WCAG contrast, stage-bound discipline, motion pacing, and zero-overlap craft.',
  },
};

export function getPersonaConfig(role: AgentPersonaRole): AgentPersonaConfig {
  return AGENT_PERSONAS[role];
}

export interface ResolvedPersonaRequestOptions {
  role: AgentPersonaRole;
  byok: ByokConfig;
  temperature: number;
  reasoningEffort: ReasoningEffort;
  maxOutputTokens: number;
}

export function resolvePersonaRequestOptions(
  role: AgentPersonaRole,
  byok: ByokConfig
): ResolvedPersonaRequestOptions {
  const persona = getPersonaConfig(role);
  return {
    role,
    byok: {
      ...byok,
      reasoningEffort: persona.reasoningEffort,
    },
    temperature: persona.temperature,
    reasoningEffort: persona.reasoningEffort,
    maxOutputTokens: persona.maxOutputTokens,
  };
}
