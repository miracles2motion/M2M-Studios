/**
 * v0.14.12 (Workstream 2) — ParametricScript3D diagnostics registry.
 *
 * The problem this module exists to solve: an exported `.project.json` for a
 * doc whose `ParametricScript3D` layers failed to compile reported
 * `diagnostics.warnings: []` and `opLog[].qaScoreAfter: 100`, i.e. a broken
 * scene was recorded as a perfectly clean one.
 *
 * Why it is its own module: `src/parametric/sceneBridge.ts` imports `three`
 * (it builds a `Group`), so `src/export/projectJson.ts` — which must never
 * pull three into the `/projects` entry graph — cannot read compile results
 * from it. This registry is three-free: it only depends on `../types/motionDoc`
 * and `./parse`, so the export graph can read it safely.
 *
 * Two producers write it:
 *   - `compileParametric()` (the Stage / export preflight) records full
 *     results — errors, pre-flight issues and the compiled triangle count;
 *   - `collectParametricDiagnostics()` itself runs a synchronous
 *     `parseParametricScript()` probe for sources that have never been
 *     compiled, so a pure syntax error is reported even when no Stage ever
 *     mounted.
 */
import type { MotionDoc } from '../types/motionDoc';
import { parseParametricScript } from './parse';

/** Raw compile result for one script source, independent of any beat/layer. */
export interface RecordedParametricResult {
  ok: boolean;
  errors: Array<{ message: string; line: number; col: number }>;
  issues: Array<{ kind: string; message: string; line: number }>;
  /** Sum of `EvalPartReport.faces` — a successful-but-empty script is 0. */
  triangles: number;
}

export interface ParametricScriptErrorEntry {
  beatId: string;
  layerId: string;
  line?: number;
  message: string;
}

export interface ParametricPreFlightEntry {
  beatId: string;
  layerId: string;
  kind: string;
  line?: number;
  message: string;
}

export interface ParametricZeroTriangleEntry {
  beatId: string;
  layerId: string;
  script: string;
}

export interface CollectedParametricDiagnostics {
  scriptErrors: ParametricScriptErrorEntry[];
  parametricPreFlight: ParametricPreFlightEntry[];
  zeroTriangleLayers: ParametricZeroTriangleEntry[];
}

const byScript = new Map<string, RecordedParametricResult>();
/** Syntax-only failures we learned without a compile — never cached as OK. */
const parseFailures = new Map<string, RecordedParametricResult>();

/** Record a full compile result (called by `compileParametric`). */
export function recordParametricResult(
  script: string,
  result: Omit<RecordedParametricResult, 'triangles'> & { triangles?: number }
): void {
  byScript.set(script, {
    ok: result.ok,
    errors: result.errors,
    issues: result.issues,
    triangles: result.triangles ?? 0,
  });
  if (result.ok) parseFailures.delete(script);
}

/** Sync lookup — the Stage placeholder chip and the QA lint both use this. */
export function peekParametricResult(script: string): RecordedParametricResult | undefined {
  return byScript.get(script) ?? parseFailures.get(script);
}

/** Test helper: forget every recorded compile. */
export function clearParametricResults(): void {
  byScript.clear();
  parseFailures.clear();
  parseOk.clear();
}

/**
 * Synchronous, three-free syntax probe for sources nothing has compiled yet.
 *
 * Failures are cached (so a broken script is reported without a Stage ever
 * mounting) and successes are cached too — the map is keyed by the full
 * source text, so an edited script is a different key and gets re-probed.
 * A parse success deliberately reports nothing: "it parses" says nothing
 * about whether it evaluates, and the full result arrives from
 * `compileParametric` once the Stage (or the export preflight) runs it.
 */
const parseOk = new Set<string>();

function probeSyntax(script: string): RecordedParametricResult | undefined {
  const known = byScript.get(script) ?? parseFailures.get(script);
  if (known) return known;
  if (parseOk.has(script)) return undefined;
  let parsed: { errors: Array<{ message: string; line: number; col: number }> };
  try {
    parsed = parseParametricScript(script);
  } catch (err) {
    const failure: RecordedParametricResult = {
      ok: false,
      errors: [{ message: err instanceof Error ? err.message : String(err), line: 0, col: 0 }],
      issues: [],
      triangles: 0,
    };
    parseFailures.set(script, failure);
    return failure;
  }
  if (parsed.errors.length > 0) {
    const failure: RecordedParametricResult = {
      ok: false,
      errors: parsed.errors,
      issues: [],
      triangles: 0,
    };
    parseFailures.set(script, failure);
    return failure;
  }
  parseOk.add(script);
  return undefined;
}

function iterLayers(doc: Pick<MotionDoc, 'beats'>): Array<{
  beatId: string;
  layerId: string;
  script: string;
}> {
  const out: Array<{ beatId: string; layerId: string; script: string }> = [];
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.assembly3d === 'ParametricScript3D' && layer.parametricScript3d) {
        out.push({ beatId: beat.id, layerId: layer.id, script: layer.parametricScript3d });
      }
    }
  }
  return out;
}

/**
 * Walk every `ParametricScript3D` layer in the doc and turn compile results
 * into beat/layer-scoped entries for `diagnostics.scriptErrors` and
 * `diagnostics.parametricPreFlight`.
 */
export function collectParametricDiagnostics(
  doc: Pick<MotionDoc, 'beats'>
): CollectedParametricDiagnostics {
  const scriptErrors: ParametricScriptErrorEntry[] = [];
  const parametricPreFlight: ParametricPreFlightEntry[] = [];
  const zeroTriangleLayers: ParametricZeroTriangleEntry[] = [];

  for (const { beatId, layerId, script } of iterLayers(doc)) {
    const result = byScript.get(script) ?? probeSyntax(script);
    if (!result) continue; // never compiled and parses cleanly — nothing to report
    if (!result.ok) {
      if (result.errors.length > 0) {
        for (const err of result.errors) {
          scriptErrors.push({ beatId, layerId, line: err.line, message: err.message });
        }
      } else {
        scriptErrors.push({ beatId, layerId, message: 'ParametricScript3D compile failed' });
      }
      continue;
    }
    for (const issue of result.issues) {
      parametricPreFlight.push({
        beatId,
        layerId,
        kind: issue.kind,
        line: issue.line,
        message: issue.message,
      });
    }
    if (result.triangles === 0) zeroTriangleLayers.push({ beatId, layerId, script });
  }

  return { scriptErrors, parametricPreFlight, zeroTriangleLayers };
}
