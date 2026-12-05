import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../../ai/studioEdits';
import { docToOpenUILang } from '../../openui/motionStageLibrary';
import { analyzeDesignRichness } from '../layoutGuard';
import { layoutItemsInBox } from '../../types/layoutContainers';
import { motionDocSchema } from '../../types/motionDoc';

describe('Phase E: GlobalLayers Agent Scope, 3D QA Linter & AutoLayout Hug', () => {
  it('serializes globalLayers in docToOpenUILang and supports full CRUD in applyStudioEdits', () => {
    const base = motionDocSchema.parse({
      version: 1,
      title: 'Global Test',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [{ id: 't1', kind: 'text', text: 'Hi' }] }],
    });

    const created = applyStudioEdits(base, [
      {
        operation: 'createLayer',
        targetIds: ['__global__'],
        options: { scope: 'global', layer: { id: 'g-logo', kind: 'shape', shapeKind: 'pillLine', text: 'M2M', placement: 'aboveBeat' } },
      },
    ]);
    expect(created.globalLayers.length).toBe(1);
    expect(created.globalLayers[0].id).toBe('g-logo');

    const code = docToOpenUILang(created);
    expect(code).toContain('g-logo');

    const patched = applyStudioEdits(created, [
      { operation: 'patchLayer', targetIds: ['g-logo'], options: { opacity: 0.65 } },
    ]);
    expect(patched.globalLayers[0].opacity).toBeCloseTo(0.65, 3);

    const deleted = applyStudioEdits(patched, [
      { operation: 'deleteLayer', targetIds: ['g-logo'], options: {} },
    ]);
    expect(deleted.globalLayers.length).toBe(0);
  });

  it('recognizes model3d as primary artwork in analyzeDesignRichness', () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: '3D Film',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [
        {
          id: 'b1',
          durationSec: 2,
          layers: [
            { id: 'h1', kind: 'text', text: 'Hero 3D', fontSizeMu: 6 },
            { id: 'm1', kind: 'model3d', assembly3d: 'Primitive3D' },
          ],
        },
      ],
    });
    const richness = analyzeDesignRichness(doc);
    expect(richness.issues.some((i) => i.includes('no illustration'))).toBe(false);
    expect(richness.issues.some((i) => i.includes('no artwork'))).toBe(false);
  });

  it('returns computedBox for empty hug containers', () => {
    const res = layoutItemsInBox(
      { x: 50, y: 50, widthPct: 40, heightPct: 20 },
      { mode: 'row', gapPct: 2, paddingPct: 3, justify: 'center', align: 'center', columns: 2, fillWidth: false, sizing: 'hug' },
      [],
    );
    expect(res.computedBox).toEqual({ widthPct: 6, heightPct: 6 });
  });
});
