/**
 * Weak-model eval harness (weak-model guide, section 5). Two modes:
 *  - runEval: sends each prompt to each model with the core guide and examples, then imports, repairs, lints and
 *    records one row per run. Needs a model adapter (`ask`). The sandbox has none, so this mode cannot run here.
 *  - dryRunFixtures: imports, repairs and lints saved JSON in evals/fixtures without a model. It writes nothing to
 *    results.csv, so the leaderboard only holds real model runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { importProjectJson } from '../src/export/projectJson';
import { lintMotionDoc } from '../src/ops/lintMotionDoc';
import { repairMotionDoc } from '../src/ops/autoRepair';
import { measureLayerBox } from '../src/ops/layerBounds';
import { buildAsset } from '../src/engine3d/buildAsset';
import { buildScene } from '../src/engine3d/buildScene';
import { withinLimits } from '../src/engine3d/budget';
import type { MotionDoc } from '../src/types/motionDoc';

export interface EvalRow {
  run_date: string;
  prompt_id: string;
  category: string;
  model: string;
  import_ok: boolean;
  lint_count: number;
  repaired_layers: number;
  telemetry_violations: number;
  budget_pass: boolean;
  look_score: string; // human 1 to 5, blank until a person scores the frames
  asset_usage: number;
  error?: string;
}

export type Ask = (model: string, system: string, examples: string[], prompt: string) => Promise<string>;

export interface EvalPrompt { id: string; category: string; prompt: string }

const ROOT = path.resolve(__dirname);
export const CSV_HEADER = 'run_date,prompt_id,category,model,import_ok,lint_count,repaired_layers,telemetry_violations,budget_pass,look_score,asset_usage';

/** Import, repair and lint one model output. Pure apart from reading nothing: no file or network access. */
export function evaluateOutput(raw: string, meta: { prompt_id: string; category: string; model: string }): EvalRow {
  const base = { run_date: new Date().toISOString().slice(0, 10), ...meta, look_score: '', asset_usage: 0 };
  let doc: MotionDoc;
  try {
    doc = importProjectJson(raw).doc;
  } catch (error) {
    return { ...base, import_ok: false, lint_count: 0, repaired_layers: 0, telemetry_violations: 0, budget_pass: false, error: String(error).slice(0, 200) };
  }
  const before = lintMotionDoc(doc);
  const repaired = repairMotionDoc(doc);
  const changed = countChangedLayers(doc, repaired.doc);
  const after = repaired.doc.beats.flatMap((b) => b.layers).filter((l) => measureLayerBox(l, repaired.doc.format.aspectRatio).isOutsideStage).length;
  return {
    ...base,
    import_ok: true,
    lint_count: before.checks.filter((c) => c.severity !== 'pass').length,
    repaired_layers: changed,
    telemetry_violations: after,
    budget_pass: budgetPasses(repaired.doc),
    asset_usage: assetUsage(repaired.doc),
  };
}

function countChangedLayers(a: MotionDoc, b: MotionDoc): number {
  let n = 0;
  for (const beatB of b.beats) {
    const beatA = a.beats.find((x) => x.id === beatB.id);
    for (const layer of beatB.layers) {
      const old = beatA?.layers.find((l) => l.id === layer.id);
      if (!old || JSON.stringify(old) !== JSON.stringify(layer)) n++;
    }
  }
  return n;
}

function budgetPasses(doc: MotionDoc): boolean {
  for (const beat of doc.beats) for (const layer of beat.layers) {
    if (layer.kind !== 'model3d') continue;
    const built = layer.assembly3d === 'Scene3D'
      ? buildScene({ scene: layer.scene, params: layer.params, tier: 'mid' })
      : buildAsset({ asset: layer.asset, params: layer.params, tier: 'mid' });
    if (!withinLimits(built.budget, 'mid')) return false;
  }
  return true;
}

/** Share of 3D layers that are catalogue assets (Asset3D) rather than raw parametric or scene layers. */
function assetUsage(doc: MotionDoc): number {
  const three = doc.beats.flatMap((b) => b.layers).filter((l) => l.kind === 'model3d');
  if (!three.length) return 0;
  return Number((three.filter((l) => l.assembly3d === 'Asset3D').length / three.length).toFixed(2));
}

export function toCsvLine(row: EvalRow): string {
  return [row.run_date, row.prompt_id, row.category, row.model, row.import_ok, row.lint_count, row.repaired_layers,
    row.telemetry_violations, row.budget_pass, row.look_score, row.asset_usage].join(',');
}

/** Dry run over saved fixtures (no model). Returns rows; does not touch results.csv. */
export function dryRunFixtures(dir = path.join(ROOT, 'fixtures')): EvalRow[] {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) =>
    evaluateOutput(fs.readFileSync(path.join(dir, f), 'utf8'), { prompt_id: f, category: 'fixture', model: 'none' }));
}

/** Full run. Requires a model adapter. Appends one CSV row per run to results.csv. */
export async function runEval(opts: { ask?: Ask; models: string[]; prompts: EvalPrompt[]; system: string; examples: string[]; csvPath?: string }): Promise<EvalRow[]> {
  if (!opts.ask) throw new Error('No model adapter. Pass `ask`; this sandbox has no model access, so the weak-model run cannot be measured here.');
  const rows: EvalRow[] = [];
  for (const prompt of opts.prompts) for (const model of opts.models) {
    let raw = '';
    try { raw = await opts.ask(model, opts.system, opts.examples, prompt.prompt); } catch (error) {
      rows.push({ ...evaluateOutput('', { prompt_id: prompt.id, category: prompt.category, model }), error: String(error).slice(0, 200) });
      continue;
    }
    rows.push(evaluateOutput(raw, { prompt_id: prompt.id, category: prompt.category, model }));
  }
  if (opts.csvPath) {
    const exists = fs.existsSync(opts.csvPath);
    fs.appendFileSync(opts.csvPath, (exists ? '' : `${CSV_HEADER}\n`) + rows.map(toCsvLine).join('\n') + '\n');
  }
  return rows;
}
