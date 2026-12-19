/**
 * Phase 1 Gate 5 — Live "What's an API?" blind 10-beat 9:16 benchmark
 * (spec Part 10), using the obsidian-atelier-monograph skill:
 *
 *   0 duplicate labels · 0 sliced headlines · 0 empty boxes ·
 *   0 Plan-UI leaks · clean 1-click reflow to 16:9
 *
 * Raw (non-SceneTree) beats are never mutated by reflow: flipping there and
 * back must be a deep-equal no-op with every layer id preserved.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importProjectJson } from '../export/projectJson';
import { auditBeatGeometry } from '../layout/geometryAudit';
import { reflowFilmOrientation } from '../layout/reflow';
import { compileSceneTree } from '../layout/compiler';
import { enforceCameraSafe } from '../layout/cameraSafe';
import { findPlanUiCopyLeaks, losslessSanitizeDoc } from '../layout/sanitizer';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

const fixturePath = join(__dirname, 'fixtures', 'what-s-an-api.project.json');
const fixtureText = readFileSync(fixturePath, 'utf8');

/** obsidian-atelier-monograph isn't bundled — clone the swiss exemplar (as the app does). */
function obsidianSkill(): TasteSkillSpec {
  const existing = getSkillById('obsidian-atelier-monograph');
  if (existing) return existing;
  return {
    ...getSkillById('swiss-brutalist-grid')!,
    id: 'obsidian-atelier-monograph',
    name: 'Obsidian Atelier Monograph',
    dimensionProfile: '2d+3d',
  };
}

function loadSanitized(): { doc: MotionDoc; skill: TasteSkillSpec } {
  const project = importProjectJson(fixtureText);
  const skill = obsidianSkill();
  const { doc } = losslessSanitizeDoc(project.doc, { skill });
  return { doc, skill };
}

function allLayerIds(doc: MotionDoc): string[] {
  return doc.beats.flatMap((beat) => beat.layers.map((layer) => layer.id));
}

function planUiLeaksIn(doc: MotionDoc): string[] {
  const leaks: string[] = [];
  for (const beat of doc.beats) {
    for (const field of ['voiceoverLine', 'headline'] as const) {
      const leak = findPlanUiCopyLeaks(beat[field]);
      if (leak) leaks.push(`${beat.id}.${field}: ${leak}`);
    }
    for (const layer of beat.layers) {
      const leak = findPlanUiCopyLeaks(layer.text);
      if (leak) leaks.push(`${beat.id}.${layer.id}: ${leak}`);
    }
  }
  return leaks;
}

describe('Phase 1 Gate 5 — "What\'s an API?" live 9:16 benchmark', () => {
  it('sanitized film: 0 duplicate labels, 0 sliced headlines, 0 empty boxes, 0 Plan-UI leaks, 0 deletions', () => {
    const project = importProjectJson(fixtureText);
    const rawDoc = project.doc;
    const skill = obsidianSkill();
    expect(rawDoc.beats).toHaveLength(10);

    const { doc, notices } = losslessSanitizeDoc(rawDoc, { skill });

    // Zero silent deletions — every layer of the live film survives.
    expect(allLayerIds(doc)).toHaveLength(allLayerIds(rawDoc).length);
    expect(allLayerIds(doc)).toHaveLength(207);

    // 0 duplicate labels (layer ids unique across the whole film).
    const ids = allLayerIds(doc);
    expect(new Set(ids).size).toBe(ids.length);

    // 0 Plan-UI leaks anywhere in film copy (the fixture plants 4).
    expect(planUiLeaksIn(doc)).toEqual([]);
    expect(notices.filter((notice) => notice.kind === 'copyLeak').length).toBeGreaterThanOrEqual(4);

    // 0 sliced headlines (mid-word wraps) + 0 empty boxes across all 10 beats.
    const findings = doc.beats.flatMap((beat) =>
      auditBeatGeometry(beat, doc, { aspectRatio: '9:16', sceneTreeBacked: false }),
    );
    expect(findings.filter((finding) => finding.kind === 'midWordBreak')).toEqual([]);
    expect(findings.filter((finding) => finding.kind === 'emptyBox')).toEqual([]);

    // The active skill stamp resolves (obsidian plates/components from the clone).
    expect(skill.id).toBe('obsidian-atelier-monograph');
    expect(skill.plates?.length).toBeGreaterThan(0);
  });

  it('1-click reflow to 16:9 is clean: ids preserved, deterministic, and round-trips back', () => {
    const { doc, skill } = loadSanitized();

    const toLandscape = reflowFilmOrientation(doc, '16:9');
    expect(toLandscape.doc.format.aspectRatio).toBe('16:9');
    expect(toLandscape.diagnostics.filter((line) => /error|failed|invalid/i.test(line))).toEqual([]);
    // Raw beats are skipped (never mutated) — all 10 acknowledged.
    expect([...toLandscape.recompiled, ...toLandscape.skipped].sort()).toEqual(doc.beats.map((beat) => beat.id).sort());
    // Ids preserved exactly.
    expect(allLayerIds(toLandscape.doc)).toEqual(allLayerIds(doc));
    // Per-beat layer geometry untouched by the flip (raw beats adapt later via SceneTree).
    for (let i = 0; i < doc.beats.length; i += 1) {
      expect(JSON.stringify(toLandscape.doc.beats[i].layers)).toBe(JSON.stringify(doc.beats[i].layers));
    }

    // Deterministic: a second reflow produces the identical document.
    const again = reflowFilmOrientation(doc, '16:9');
    expect(JSON.stringify(again.doc)).toBe(JSON.stringify(toLandscape.doc));

    // Round-trip back to 9:16 = deep-equal no-op (zero drift).
    const back = reflowFilmOrientation(toLandscape.doc, '9:16');
    expect(back.doc.format.aspectRatio).toBe('9:16');
    expect(JSON.stringify(back.doc)).toBe(JSON.stringify(doc));
    expect(back.recompiled).toEqual([]);
    expect(planUiLeaksIn(back.doc)).toEqual([]);
    void skill;
  });

  it('SceneTree-backed beats recompile through reflow with text ids preserved', () => {
    const { doc } = loadSanitized();
    const tree = {
      node: 'StageRoot',
      flow: 'autoSplitToStack',
      gap: 'normal',
      children: [
        { node: 'Column', gap: 'normal', children: [
          { node: 'Text', id: 'rt-kicker', typeScale: 'caption', text: 'REFLOW TEST', align: 'left' },
          { node: 'Text', id: 'rt-headline', typeScale: 'headline', text: 'One tree, every orientation', align: 'left', maxLines: 3 },
          { node: 'Text', id: 'rt-body', typeScale: 'body', text: 'The compiler re-derives geometry from the same declarative source.', align: 'left' },
        ] },
        { node: 'HeroCanvas', id: 'rt-hero', minHeightPct: 24, artLayers: [
          { id: 'rt-art', kind: 'vector', name: 'glyph', vectorPrimitive: 'path', vectorPathData: 'M20 100 L180 100', vectorViewBox: '0 0 200 200', x: 500, y: 500, width: 420, z: 1 },
        ] },
      ],
    };
    const rawTree = JSON.parse(JSON.stringify(tree));
    // Pin the SAME resolvable skill the reflow will look up (registry id) so
    // initial compile and reflow recompiles are byte-comparable.
    const layoutSkill = getSkillById('swiss-brutalist-grid')!;
    const treeDoc: MotionDoc = { ...doc, tasteSkillId: 'swiss-brutalist-grid' };
    const compiled = compileSceneTree(rawTree, { aspectRatio: '9:16', doc: treeDoc, beatId: 'beat-1', beatNumber: 1, skill: layoutSkill });
    expect(compiled.layers.length).toBeGreaterThan(3);
    const locked = enforceCameraSafe({ ...doc.beats[0], layers: compiled.layers }, { aspectRatio: '9:16' });
    const withTree = motionDocSchema.parse({
      ...treeDoc,
      beats: doc.beats.map((beat, index) => (index === 0 ? { ...beat, sceneTree: rawTree, layers: locked.beat.layers } : beat)),
    }) as MotionDoc;

    const reflowed = reflowFilmOrientation(withTree, '16:9');
    expect(reflowed.recompiled).toEqual(['beat-1']);
    const landscapeIds = reflowed.doc.beats[0].layers.filter((layer) => layer.kind === 'text').map((layer) => layer.id);
    expect(landscapeIds).toContain('rt-kicker');
    expect(landscapeIds).toContain('rt-headline');
    expect(landscapeIds).toContain('rt-body');
    expect(reflowed.doc.beats[0].layers.some((layer) => layer.groupId === 'hero:beat-1:rt-hero')).toBe(true);

    // Back to 9:16: the recompile is deterministic (byte-identical layers).
    const back = reflowFilmOrientation(reflowed.doc, '9:16');
    expect(back.recompiled).toEqual(['beat-1']);
    expect(JSON.stringify(back.doc.beats[0].layers)).toBe(JSON.stringify(withTree.beats[0].layers));
    // Non-tree beats stayed raw through both flips.
    expect(JSON.stringify(back.doc.beats.slice(1))).toBe(JSON.stringify(withTree.beats.slice(1)));

    // Schema validity of the whole reflowed document.
    expect(() => motionDocSchema.parse(back.doc)).not.toThrow();
  });
});
