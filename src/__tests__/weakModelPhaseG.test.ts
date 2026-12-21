import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { importProjectJson } from '../export/projectJson';
import { createEmptyIntentLedger, type MotionDoc, type ProjectRecord } from '../types/motionDoc';
import { useStudioStore } from '../store/studioStore';
import { countFixableIssues } from '../ops/autoRepair';
import { bindRepairMotionDoc } from '../store/studioStore';
// v0.14.0: repairMotionDoc is late-bound in the store; the studio binds it —
// bind it here so fixQaIssues() keeps exercising the real repair.
import { repairMotionDoc as repairMotionDocImpl } from '../ops/autoRepair';
bindRepairMotionDoc(repairMotionDocImpl);
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { repairMotionDoc, fixPromptFor, lintLinesFromQa, CAMERA_ROTATION } from '../ops/autoRepair';
import { ASSETS } from '../engine3d/catalogue';
import { buildAsset } from '../engine3d/buildAsset';
import { SCENES } from '../engine3d/buildScene';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { dryRunFixtures, evaluateOutput, CSV_HEADER } from '../../evals/run';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const GOLDEN = path.join(ROOT, 'public/docs/examples/golden');
const FIXTURES = path.join(ROOT, 'evals/fixtures');
/** Fixtures load through the real import path, so they carry the same defaults a user's import would. */
const loadDoc = (file: string): MotionDoc => importProjectJson(read(file)).doc;

describe('small-model guide (weak-model section 1)', () => {
  const guide = read('public/docs/m2m-small-model-guide.txt');

  it('fits the weak-model budget: under 1,500 tokens by a chars/4 estimate', () => {
    expect(Math.ceil(guide.length / 4)).toBeLessThan(1500);
  });

  it('names every shipped asset and only shipped assets', () => {
    for (const id of Object.keys(ASSETS)) expect(guide, id).toContain(id);
    // Names the design doc lists that do not ship must not appear as usable names.
    for (const notShipped of ['game.platformer', 'game.coin', 'organ.brain', 'animal.cat', 'city.block', 'cactus']) {
      expect(guide, notShipped).not.toContain(notShipped);
    }
  });

  it('lists exactly the shipped scenes', () => {
    for (const s of SCENES) expect(guide, s).toContain(s);
  });

  it('documents only camera moves the schema accepts', () => {
    const moves = guide.match(/static, pushIn[^.]*\./)?.[0] ?? '';
    expect(moves.length).toBeGreaterThan(0);
    for (const m of ['static', 'pushIn', 'pullOut', 'panLeft', 'panRight', 'tiltUp', 'tiltDown', 'orbitLeft', 'orbitRight']) expect(moves).toContain(m);
    for (const m of CAMERA_ROTATION) expect(moves).toContain(m);
  });

  it('keeps reading text inside the safe band that every aspect ratio uses (y 14 to 78)', () => {
    expect(guide).toContain('y 14 to 78');
    expect(guide).not.toMatch(/\b8 to 92\b/);
  });

  it('claims color only on assets that accept it without an unknown-param note', () => {
    for (const id of ['fruit.apple', 'tree.pine', 'car.coupe', 'bus', 'van', 'building.tower', 'character.chibi', 'organ.heart', 'vessels.tree']) {
      const built = buildAsset({ asset: id, params: { color: '#123456' }, tier: 'low' });
      expect(built.lints.some((l) => /Unknown param "color"/.test(l.msg)), id).toBe(false);
    }
    expect(guide).toContain('"color": "#RRGGBB" on fruit.*');
  });
});

describe('golden examples (weak-model section 2)', () => {
  const files = fs.readdirSync(GOLDEN).filter((f) => f.endsWith('.json')).sort();

  it('ships ten examples, one per beat category', () => {
    expect(files).toHaveLength(10);
  });

  for (const file of files) {
    it(`${file}: imports, lints at 100, and needs no repair`, () => {
      const rec = importProjectJson(fs.readFileSync(path.join(GOLDEN, file), 'utf8'));
      expect(lintMotionDoc(rec.doc).score).toBe(100);
      expect(repairMotionDoc(rec.doc).notes).toEqual([]);
      expect(fs.readFileSync(path.join(GOLDEN, file), 'utf8').split('\n').length).toBeLessThan(80);
    });
  }

  it('every 3D layer in the examples resolves with no warning-level asset lint', () => {
    for (const file of files) {
      const doc = importProjectJson(fs.readFileSync(path.join(GOLDEN, file), 'utf8')).doc;
      for (const beat of doc.beats) for (const layer of beat.layers) {
        if (layer.assembly3d !== 'Asset3D') continue;
        const built = buildAsset({ asset: layer.asset, params: layer.params, tier: 'mid' });
        expect(built.lints.filter((l) => l.level === 'warn'), `${file} ${layer.id}`).toEqual([]);
      }
    }
  });
});

describe('auto-repair pipeline (weak-model section 3)', () => {
  it('resolves an alias to the catalogue id and says so in lint form', () => {
    const r = repairMotionDoc(loadDoc('evals/fixtures/seed-asset-alias.json'));
    const layer = r.doc.beats[0].layers.find((l) => l.id === 'b1-tree')!;
    expect(layer.asset).toBe('tree.oak');
    expect(r.notes.map((n) => n.message).join('\n')).toContain('asset "oak tree" resolved to "tree.oak". To avoid this, write "tree.oak".');
  });

  it('breaks a three-beat camera run and keeps the neighbours', () => {
    const doc = loadDoc('evals/fixtures/seed-camera-run.json');
    const r = repairMotionDoc(doc);
    const moves = r.doc.beats.map((b) => b.camera.move);
    expect(moves[0]).toBe('pushIn');
    expect(moves[1]).not.toBe('pushIn');
    expect(moves[2]).toBe('pushIn');
    expect(moves[3]).toBe('panLeft');
    expect(lintMotionDoc(r.doc).checks.some((c) => c.id === 'camera-monotony')).toBe(false);
  });

  it('leaves an off-stage caption at its authored position (safe-zone fit retired, Phase D)', () => {
    const r = repairMotionDoc(loadDoc('evals/fixtures/seed-safe-zone.json'));
    const cap = r.doc.beats[0].layers.find((l) => l.id === 'b1-cap')!;
    expect(cap.y).toBe(96);
    expect(lintMotionDoc(r.doc).checks.some((c) => c.id.startsWith('safe-'))).toBe(false);
  });

  it('raises a short beat to its reading floor', () => {
    const doc = loadDoc('evals/fixtures/seed-short-beat.json');
    const r = repairMotionDoc(doc);
    expect(r.doc.beats[0].durationSec).toBeGreaterThan(doc.beats[0].durationSec);
    expect(r.notes.some((n) => n.kind === 'timing' && n.beatId === 'beat-1')).toBe(true);
  });

  it('separates two texts stacked in one place', () => {
    const doc = loadDoc('evals/fixtures/seed-overlap.json');
    const r = repairMotionDoc(doc);
    expect(r.notes.some((n) => n.kind === 'layout')).toBe(true);
    expect(lintMotionDoc(r.doc).score).toBeGreaterThan(lintMotionDoc(doc).score);
  });

  it('leaves an unknown name in place with its lint, never swaps it for a guess', () => {
    const doc = loadDoc('evals/fixtures/seed-unknown-asset.json');
    const r = repairMotionDoc(doc);
    expect(r.doc.beats[0].layers.find((l) => l.id === 'b1-dragon')!.asset).toBe('dragon.fire');
    expect(r.notes.some((n) => n.kind === 'asset')).toBe(false);
    expect(buildAsset({ asset: 'dragon.fire' }).lints.some((l) => /Asset not found/.test(l.msg))).toBe(true);
  });

  it('is idempotent: a second pass adds no notes and changes nothing', () => {
    for (const f of fs.readdirSync(FIXTURES)) {
      const once = repairMotionDoc(loadDoc(`evals/fixtures/${f}`));
      const twice = repairMotionDoc(once.doc);
      expect(twice.notes, f).toEqual([]);
      expect(JSON.stringify(twice.doc), f).toBe(JSON.stringify(once.doc));
    }
  });

  it('never mutates its input', () => {
    const doc = loadDoc('evals/fixtures/seed-camera-run.json');
    const snapshot = JSON.stringify(doc);
    repairMotionDoc(doc);
    expect(JSON.stringify(doc)).toBe(snapshot);
  });

  it('leaves clean starter films unchanged (no approved artwork is touched)', () => {
    for (const t of STARTER_TEMPLATES) {
      const doc = (t as unknown as { doc?: MotionDoc }).doc;
      if (!doc) continue;
      const clean = lintMotionDoc(doc).score === 100;
      if (!clean) continue;
      expect(repairMotionDoc(doc).notes, t.id).toEqual([]);
    }
  });

  it('keeps a locked beat timing even when it is short', () => {
    const doc = loadDoc('evals/fixtures/seed-short-beat.json');
    doc.beats[0].locked = true;
    const r = repairMotionDoc(doc);
    expect(r.doc.beats[0].durationSec).toBe(doc.beats[0].durationSec);
  });

  it('a fixed film length wins over reading floors, and says so', () => {
    const doc = loadDoc('evals/fixtures/seed-short-beat.json');
    const total = doc.beats.reduce((s, b) => s + b.durationSec, 0);
    doc.constraints = { durationSec: total, toleranceSec: 0.1 };
    const r = repairMotionDoc(doc);
    expect(r.doc.beats[0].durationSec).toBe(doc.beats[0].durationSec);
    expect(r.notes.some((n) => /fixed film length/.test(n.message))).toBe(true);
  });
});

describe('Fix N issues loop and copy-fix prompt (weak-model section 4)', () => {
  it('Fix N issues applies one undoable edit, leaves nothing to fix, and undo restores the film', () => {
    const doc = importProjectJson(read('evals/fixtures/seed-asset-alias.json')).doc;
    const record: ProjectRecord = { id: 'phase-g-fix', createdAt: 1, updatedAt: 1, doc, rail: [], opLog: [], aiFlightLog: [], intentLedger: createEmptyIntentLedger() };
    useStudioStore.setState({ activeProject: record, selectedBeatId: doc.beats[0].id, selectedLayerId: null, selectedLayerIds: [], undoStack: [], redoStack: [] });
    expect(countFixableIssues(doc)).toBeGreaterThan(0);
    useStudioStore.getState().fixQaIssues();
    const fixed = useStudioStore.getState().activeProject!.doc;
    expect(fixed.beats[0].layers.find((l) => l.id === 'b1-tree')!.asset).toBe('tree.oak');
    expect(useStudioStore.getState().undoStack).toHaveLength(1);
    expect(countFixableIssues(fixed)).toBe(0);
    useStudioStore.getState().undo();
    expect(useStudioStore.getState().activeProject!.doc.beats[0].layers.find((l) => l.id === 'b1-tree')!.asset).toBe('oak tree');
  });

  it('builds the prompt exactly as the guide writes it', () => {
    const prompt = fixPromptFor(['[beat-3 / b3-tree] asset "oak tree" not found.']);
    expect(prompt.split('\n')[0]).toBe('M2M import produced these notes. Fix ONLY these items and return the complete corrected JSON file only:');
    expect(prompt.split('\n')[1]).toBe('[beat-3 / b3-tree] asset "oak tree" not found.');
  });

  it('lint lines come from warnings and errors only', () => {
    const doc = loadDoc('evals/fixtures/seed-camera-run.json');
    const lines = lintLinesFromQa(lintMotionDoc(doc));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => !/ pass /.test(l))).toBe(true);
  });
});

describe('color alias (one name for authors)', () => {
  it('color drives the car paint, the building facade and the character outfit', () => {
    const car = buildAsset({ asset: 'car.coupe', params: { color: '#F43F5E' }, tier: 'low' });
    const explicit = buildAsset({ asset: 'car.coupe', params: { color: '#000000', paint: '#F43F5E' }, tier: 'low' });
    const paintOf = (o: ReturnType<typeof buildAsset>['object']) => {
      let hex = '';
      o.traverse((x) => { const m = x as unknown as { name?: string; material?: { color?: { getHexString(): string } } }; if (m.name === 'car-body' && m.material?.color) hex = m.material.color.getHexString(); });
      return hex;
    };
    expect(paintOf(car.object)).toBe('f43f5e');
    expect(paintOf(explicit.object)).toBe('f43f5e'); // explicit paint wins over color
    expect(buildAsset({ asset: 'building.tower', params: { color: '#112233' }, tier: 'low' }).lints.some((l) => /Unknown param/.test(l.msg))).toBe(false);
  });

  it('organ and vessels read color now, with no colour spelling left', () => {
    expect(buildAsset({ asset: 'organ.heart', params: { color: '#112233' }, tier: 'low' }).lints.some((l) => /color/.test(l.msg))).toBe(false);
  });
});

describe('eval harness (weak-model section 5), dry run only', () => {
  it('prompts: 30 prompts, five per category, six categories', () => {
    const data = JSON.parse(read('evals/prompts.json')) as { prompts: Array<{ category: string; id: string }> };
    expect(data.prompts).toHaveLength(30);
    const counts = new Map<string, number>();
    for (const p of data.prompts) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual(['characters', 'data', 'games', 'nature', 'objects', 'systems']);
    for (const n of counts.values()) expect(n).toBe(5);
  });

  it('results.csv has the header and no rows until a real model run', () => {
    const lines = read('evals/results.csv').trim().split('\n');
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines).toHaveLength(1);
  });

  it('dry run imports every fixture and repairs the seeds that have a fixable problem', () => {
    const rows = dryRunFixtures();
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (const row of rows) expect(row.import_ok, row.prompt_id).toBe(true);
    const byId = Object.fromEntries(rows.map((r) => [r.prompt_id, r]));
    // repaired_layers counts layers (guide 5.3). A camera change is beat-level, so that seed is checked by its lint.
    expect(byId['seed-camera-run.json'].lint_count).toBeGreaterThan(0);
    expect(byId['seed-safe-zone.json'].repaired_layers).toBe(0); // Phase D: safe-zone fit retired - caption is authored intent
    expect(byId['seed-asset-alias.json'].repaired_layers).toBeGreaterThan(0);
    // An unknown name is not fixable by design: nothing is repaired, and the lint stays.
    expect(byId['seed-unknown-asset.json'].repaired_layers).toBe(0);
    expect(byId['seed-unknown-asset.json'].lint_count).toBeGreaterThan(0);
  });

  it('evaluateOutput rejects invalid JSON without throwing', () => {
    const row = evaluateOutput('not json', { prompt_id: 'x', category: 'x', model: 'x' });
    expect(row.import_ok).toBe(false);
  });
});
