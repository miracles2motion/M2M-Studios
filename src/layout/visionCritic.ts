/**
 * Phase 1 (v0.13) — Single-Shot Vision Storyboard Critic (proposal 4.3).
 *
 * Consumes the Settled contact sheet ONCE (≤1400px wide) and returns
 * ≤3 surgical findings. NEVER loops, never retries — regression repair
 * routes through `replaceBeatAtomic`.
 */
import { streamByokOpenUI, type StreamOpenUIOutcome } from '../ai/streamClient';
import type { ByokConfig } from '../store/studioStore';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { buildStoryboardContactSheet, type ContactSheetArtifact, type ContactSheetOptions } from './contactSheet';

export const VISION_CRITIC_MODEL = 'claude-sonnet-4-6';
export const VISION_CRITIC_MAX_FINDINGS = 3;

export type CriticSeverity = 'blocking' | 'major' | 'minor';

export interface VisionFinding {
  beatId: string;
  severity: CriticSeverity;
  visualDefect: string;
  repairDirective: string;
  layerId?: string;
}

export interface CriticPromptInput {
  beatIds: string[];
  aspectRatio: string;
  rubric?: string[];
  maxFindings?: number;
}

export function buildCriticSystemPrompt(): string {
  return [
    'You are the M2M Storyboard Vision Critic. You review ONE contact sheet image of a short film (cells labeled by beat id, left→right, top→bottom).',
    'Judge only what is visible in the rendered frames: text overlaps, text clipped outside the frame, low contrast, chrome collisions, empty areas, broken diagrams.',
    'Do NOT judge copywriting quality, story, or taste preferences beyond the supplied rubric.',
    'Return ONLY a JSON object: {"pass": boolean, "findings": [{"beatId": string, "severity": "blocking"|"major"|"minor", "visualDefect": string, "repairDirective": string, "layerId"?: string}]}.',
    'At most 3 findings — the most severe first. If the sheet is clean, return {"pass": true, "findings": []}. No prose outside the JSON.',
  ].join('\n');
}

export function buildCriticUserPrompt(input: CriticPromptInput): string {
  const lines: string[] = [];
  lines.push(`Storyboard contact sheet — aspect ${input.aspectRatio}, beats: ${input.beatIds.join(', ')}.`);
  if (input.rubric?.length) {
    lines.push('Skill visual rubric:');
    for (const rule of input.rubric.slice(0, 12)) lines.push(`- ${rule}`);
  }
  lines.push(`Review the image and return the JSON verdict with at most ${input.maxFindings ?? VISION_CRITIC_MAX_FINDINGS} findings.`);
  return lines.join('\n');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function coerceFinding(raw: unknown): VisionFinding | null {
  const record = asRecord(raw);
  if (!record) return null;
  const beatId = typeof record.beatId === 'string' ? record.beatId : '';
  const visualDefect = typeof record.visualDefect === 'string' ? record.visualDefect : '';
  const repairDirective = typeof record.repairDirective === 'string' ? record.repairDirective : '';
  if (!beatId || !visualDefect) return null;
  const severity = record.severity === 'blocking' || record.severity === 'major' ? record.severity : 'minor';
  return {
    beatId,
    severity,
    visualDefect,
    repairDirective: repairDirective || 'Review with the Co-Director.',
    ...(typeof record.layerId === 'string' ? { layerId: record.layerId } : {}),
  };
}

/** Extract ≤maxFindings from raw model text (JSON fence tolerant). */
export function parseVisionFindings(raw: string, maxFindings = VISION_CRITIC_MAX_FINDINGS): { pass: boolean; findings: VisionFinding[] } {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    const objectStart = candidate.indexOf('{');
    const objectEnd = candidate.lastIndexOf('}');
    if (objectStart >= 0 && objectEnd > objectStart) {
      try {
        parsed = JSON.parse(candidate.slice(objectStart, objectEnd + 1));
      } catch {
        return { pass: false, findings: [] };
      }
    } else {
      return { pass: false, findings: [] };
    }
  }
  const record = asRecord(parsed);
  if (!record || typeof record.pass !== 'boolean') return { pass: false, findings: [] };
  const list = Array.isArray(record.findings) ? record.findings : [];
  const findings: VisionFinding[] = [];
  for (const item of list) {
    if (findings.length >= maxFindings) break;
    const finding = coerceFinding(item);
    if (finding) findings.push(finding);
  }
  return {
    pass: record.pass && findings.filter((finding) => finding.severity === 'blocking').length === 0,
    findings,
  };
}

export interface CriticRunInput {
  doc: import('../types/motionDoc').MotionDoc;
  byok: ByokConfig;
  /** Pre-rendered PNG data URL of the contact sheet (browser raster). */
  imageDataUrl: string;
  aspectRatio?: string;
  skill?: TasteSkillSpec;
  sheet?: ContactSheetArtifact;
  sheetOptions?: ContactSheetOptions;
  signal?: AbortSignal;
  /**
   * Honest telemetry hook (proposal 0.5.4): the critic is ONE real upstream
   * request — the host folds its exact usage into `aiFlightLog`/spend HUD.
   */
  onOutcome?: (outcome: StreamOpenUIOutcome, system: string) => void;
}

export interface CriticRunResult {
  pass: boolean;
  findings: VisionFinding[];
  sheet: ContactSheetArtifact;
  raw: string;
  error?: string;
}

/**
 * The single multimodal pass: ONE sheet image → ONE verdict. Never loops,
 * never retries — regression repair routes through `replaceBeatAtomic`.
 */
export async function runVisionStoryboardCritic(input: CriticRunInput): Promise<CriticRunResult> {
  const aspectRatio = input.aspectRatio ?? input.doc.format?.aspectRatio ?? '16:9';
  const sheet = input.sheet ?? buildStoryboardContactSheet(input.doc, { aspectRatio, ...input.sheetOptions });
  const system = buildCriticSystemPrompt();
  const userPrompt = buildCriticUserPrompt({
    beatIds: sheet.beatIds,
    aspectRatio,
    rubric: input.skill?.visualCriticRubric,
  });
  try {
    const outcome = await streamByokOpenUI({
      byok: input.byok,
      system,
      userPrompt,
      imageDataUrl: input.imageDataUrl,
      temperature: 0.2,
      maxOutputTokens: 2000,
      signal: input.signal,
    });
    input.onOutcome?.(outcome, system);
    if (!outcome.ok) {
      return {
        pass: false,
        findings: [],
        sheet,
        raw: outcome.rawText,
        error: outcome.error?.message ?? `Critic call failed (HTTP ${outcome.httpStatus ?? 'n/a'}).`,
      };
    }
    const parsed = parseVisionFindings(outcome.rawText);
    return { ...parsed, sheet, raw: outcome.rawText };
  } catch (error) {
    return { pass: false, findings: [], sheet, raw: '', error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Browser-only rasterizer for the SVG sheet (OffscreenCanvas). Returns null
 * in non-browser runtimes — Gate tests feed a fixture PNG instead.
 */
export async function contactSheetToPngDataUrl(svg: string): Promise<string | null> {
  try {
    const canvasFactory = (globalThis as { OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas }).OffscreenCanvas;
    if (!canvasFactory) return null;
    const match = svg.match(/width="(\d+)" height="(\d+)"/);
    const width = match ? Number(match[1]) : 1400;
    const height = match ? Number(match[2]) : 800;
    const canvas = new canvasFactory(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const bitmap = await createImageBitmap(blob);
    ctx.drawImage(bitmap, 0, 0);
    const blobOut = await canvas.convertToBlob({ type: 'image/png' });
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blobOut);
    });
  } catch {
    return null;
  }
}
