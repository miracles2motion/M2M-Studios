import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { importProjectJson } from '../export/projectJson';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { repairMotionDoc } from '../ops/autoRepair';

// The reported case: a headline with a lime highlight bar behind it, the bar authored at heightScale 0.23.
function docWith(layers: unknown[]) {
  return importProjectJson(JSON.stringify({
    title: 'highlight fit', format: { aspectRatio: '16:9' }, audio: { bpm: 120 },
    beats: [{ id: 'beat-3', role: 'premise', durationSec: 4, layers }],
  })).doc;
}
const headline = (over: Record<string, unknown> = {}) => ({
  id: 'b3-prize', kind: 'text', text: '$100,000+', textRole: 'title', x: 50, y: 50, widthPct: 70,
  align: 'center', fontSizeMu: 11.2, z: 2, ...over,
});
const bar = (over: Record<string, unknown> = {}) => ({
  id: 'b3-prize-bg', kind: 'shape', shapeKind: 'highlightBlock', x: 50, y: 50, widthPct: 76,
  heightScale: 0.23, fillMode: 'solid', colorTone: 'accent', z: 1, ...over,
});
const highlightFlags = (doc: ReturnType<typeof docWith>) =>
  lintMotionDoc(doc).checks.filter((c) => c.id.startsWith('highlight-') && c.severity !== 'pass');

describe('highlight bar thinner than the text it sits on (reported: $100,000+ crossed by a line)', () => {
  it('lint flags a 0.23 highlight bar behind an 11.2-size headline', () => {
    expect(highlightFlags(docWith([headline(), bar()]))).toHaveLength(1);
  });

  it('repair raises heightScale so the bar wraps the text, and reports what it changed', () => {
    const doc = docWith([headline(), bar()]);
    const { doc: fixed, notes } = repairMotionDoc(doc);
    const barAfter = fixed.beats[0].layers.find((l) => l.id === 'b3-prize-bg')!;
    expect(barAfter.heightScale).toBeGreaterThan(1);
    expect(notes.some((n) => n.kind === 'layout' && n.layerId === 'b3-prize-bg' && /heightScale/.test(n.message))).toBe(true);
    expect(highlightFlags(fixed)).toHaveLength(0);
  });

  it('repair is idempotent: a second run adds no notes', () => {
    const once = repairMotionDoc(docWith([headline(), bar()]));
    expect(repairMotionDoc(once.doc).notes).toEqual([]);
  });

  it('an outlined highlight behind the text (the reported screenshot) is flagged and repaired the same way', () => {
    const doc = docWith([headline(), bar({ fillMode: 'outline' })]);
    expect(highlightFlags(doc)).toHaveLength(1);
    const { doc: fixed } = repairMotionDoc(doc);
    expect(fixed.beats[0].layers.find((l) => l.id === 'b3-prize-bg')!.heightScale).toBeGreaterThan(1);
    expect(highlightFlags(fixed)).toHaveLength(0);
  });

  it('an underline below the text is not a backing bar and is left alone', () => {
    const underline = bar({ id: 'underline', y: 50 + 9, heightScale: 0.2 });
    const doc = docWith([headline(), underline]);
    expect(highlightFlags(doc)).toHaveLength(0);
    expect(repairMotionDoc(doc).doc.beats[0].layers.find((l) => l.id === 'underline')!.heightScale).toBe(0.2);
  });

  it('a bar that already covers the text is not changed', () => {
    const doc = docWith([headline(), bar({ heightScale: 1.6 })]);
    expect(highlightFlags(doc)).toHaveLength(0);
  });

  it('a bar in front of the text is not changed (its own problem; not this rule)', () => {
    const doc = docWith([headline({ z: 1 }), bar({ z: 2 })]);
    expect(highlightFlags(doc)).toHaveLength(0);
  });

  it('the bundled golden films and showcase examples are not changed by the new rule', () => {
    const dirs = ['public/docs/examples/golden', 'docs/examples'];
    for (const dir of dirs) {
      for (const f of fs.readdirSync(path.resolve(__dirname, '../..', dir)).filter((n) => n.endsWith('.json'))) {
        const doc = importProjectJson(fs.readFileSync(path.resolve(__dirname, '../..', dir, f), 'utf8')).doc;
        expect(highlightFlags(doc), f).toHaveLength(0);
      }
    }
  });

  it('the Stage and the box model use one native height for highlightBlock (no preview/export drift)', () => {
    const stage = fs.readFileSync(path.resolve(__dirname, '../stage/StageViewport.tsx'), 'utf8');
    expect(stage).toContain('SHAPE_NATIVE_MU');
    expect(stage).not.toMatch(/mu \* 14 \* hMul/);
  });
});
