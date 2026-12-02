import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildSceneAwarenessSnapshot } from '../ai/coDirectorBrain';
import { AUTHORING_TEMPLATES } from '../data/starterProjects';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import {
  auditDocSafeZone,
  fitDocToSafeZone,
  getSafeZoneEnvelope,
  transformDocAspectRatio,
} from '../ops/safeZoneEngine';
import { useStudioStore } from '../store/studioStore';
import { aspectRatioSchema, stageLayerSchema } from '../types/motionDoc';

describe('Safe Zone Engine, Cross-Orientation Reflow, AI SafeZoneFit Tool & Template Original Brand Colours', () => {
  it('1. one-click Fit Safe Zone clamps AND resizes oversized/scaled/drifting elements into the active safe zone', async () => {
    const store = useStudioStore.getState();
    await store.createBlankProject({ aspectRatio: '9:16' });

    // Inject oversized & protruding elements on Beat 1 (widthPct=95 + scale=1.45 at x=92, y=93, plus tall widget)
    store.mutateDoc('seed_overflow', 'Seed protruding elements', (draft) => ({
      ...draft,
      beats: [
        {
          ...draft.beats[0],
          layers: [
            stageLayerSchema.parse({
              id: 'over_text',
              kind: 'text',
              name: 'Bleeding Headline',
              text: 'Oversized *Headline* Extending Past Safe Zone Margins',
              fontSizeMu: 9.5,
              widthPct: 95,
              scale: 1.4,
              x: 88,
              y: 8,
            }),
            stageLayerSchema.parse({
              id: 'over_widget',
              kind: 'widget',
              name: 'Bottom Bleeding Card',
              widgetKind: 'ProcessFlow',
              widthPct: 92,
              scale: 1.35,
              heightScale: 1.4,
              x: 12,
              y: 91,
              motionTarget: { dxPct: -18, dyPct: 14, dScale: 0.25, dRotDeg: 0 },
            }),
          ],
        },
      ],
    }));

    const beforeDoc = useStudioStore.getState().activeProject!.doc;
    const beforeAudit = auditDocSafeZone(beforeDoc);
    expect(beforeAudit.allSafe).toBe(false);
    expect(beforeAudit.violationCount).toBe(2);

    // Trigger 1-click Fit Safe Zone store action
    const res = useStudioStore.getState().fitSafeZone('all', true, 'user');
    expect(res.changedLayers).toBe(2);
    expect(res.resizedLayers).toBeGreaterThan(0);

    const afterDoc = useStudioStore.getState().activeProject!.doc;
    const afterAudit = auditDocSafeZone(afterDoc);
    expect(afterAudit.violationCount).toBe(0);
    expect(afterAudit.allSafe).toBe(true);
  });

  it('2. keeps 100% of elements inside Safe Zone when switching from 9:16 to 16:9, 1:1, 4:5, 5:4, and 4:3', async () => {
    const store = useStudioStore.getState();
    await store.createNewProject('editorial-pacing-9x16');

    // Also add a tricky single-element beat near the bottom of 9:16's safe zone (y=70%, scale=1.22)
    store.mutateDoc('add_edge_beat', 'Add edge-of-safe-zone beat', (draft) => ({
      ...draft,
      beats: [
        ...draft.beats,
        {
          ...draft.beats[0],
          id: 'single_tall_widget_beat',
          role: 'mechanism',
          layers: [
            stageLayerSchema.parse({
              id: 'tall_card_9x16',
              kind: 'widget',
              name: 'Tall Process Card',
              widgetKind: 'ProcessFlow',
              x: 50,
              y: 68,
              widthPct: 82,
              scale: 1.15,
              heightScale: 1.15,
            }),
          ],
        },
      ],
    }));

    // Fit 9:16 first, then run the creation-time reflow engine through EVERY
    // orientation and verify 0 safe-zone violations on each. (The engine is
    // exercised directly: the editor no longer exposes a switch action —
    // orientation is stamped at creation and locked.)
    useStudioStore.getState().fitSafeZone('all', true, 'user');
    expect(auditDocSafeZone(useStudioStore.getState().activeProject!.doc).allSafe).toBe(true);

    for (const targetAspect of aspectRatioSchema.options) {
      useStudioStore.getState().mutateDoc('test_creation_reflow', `Creation reflow to ${targetAspect}`, (d) => transformDocAspectRatio(d, targetAspect));
      const currentDoc = useStudioStore.getState().activeProject!.doc;
      expect(currentDoc.format.aspectRatio).toBe(targetAspect);

      const audit = auditDocSafeZone(currentDoc);
      expect(
        audit.violations.map((v) => `${targetAspect} Beat ${v.beatIndex + 1} ${v.layerName}: ${v.reasons.join(', ')}`)
      ).toEqual([]);
      expect(audit.allSafe).toBe(true);
    }
  });

  it('3. equips AI Co-Director with Safe Zone awareness, OpenUI SafeZoneFit tool, and a locked project orientation', async () => {
    const store = useStudioStore.getState();
    const proj = await store.createBlankProject({ aspectRatio: '9:16' });

    const overflowingDoc = {
      ...proj.doc,
      beats: [
        {
          ...proj.doc.beats[0],
          layers: [
            stageLayerSchema.parse({
              id: 'l_bleed',
              kind: 'widget',
              name: 'Hero Telemetry',
              widgetKind: 'SparklineTrend',
              x: 50,
              y: 88,
              widthPct: 90,
              scale: 1.25,
            }),
          ],
        },
      ],
    };

    // (a) Verify AI scene awareness explicitly surfaces Safe Zone envelope + violation diagnostic
    const snapshot = buildSceneAwarenessSnapshot(overflowingDoc, overflowingDoc.beats[0].id, null);
    const env916 = getSafeZoneEnvelope('9:16');
    const facts = JSON.parse(snapshot);
    expect(facts.project.safeZone.left).toBe(env916.left); expect(facts.project.safeZone.right).toBe(env916.right);
    expect(facts.beats[0].layers[0].bounds.bottom).toBeGreaterThan(env916.bottom);
    expect(snapshot).toContain('Hero Telemetry');

    // (b) Verify AI surgical OpenUI patch `sf = SafeZoneFit("all", true)` heals violations
    const compiledSafeFit = compileOpenUILangToDoc({
      rawModelOutput: 'sf = SafeZoneFit("all", true)',
      baseDoc: overflowingDoc,
      isPatch: true,
    });
    expect(compiledSafeFit.ok).toBe(true);
    expect(auditDocSafeZone(compiledSafeFit.doc!).allSafe).toBe(true);

    // (c) Orientation is locked at creation (owner directive): an agent
    // StageConfig "switch" no longer reflows anything — the project keeps
    // its created 9:16 orientation and its safe-zone-clean layout. The
    // reflow engine itself (used at creation) still works.
    const fitted916 = fitDocToSafeZone(overflowingDoc).doc;
    const compiled169 = compileOpenUILangToDoc({
      rawModelOutput:
        'cfg = StageConfig("16:9", "2.5dSpatial", "warmPaper", "grid", "swissHairlineGrid", "geometricModern", "silent", 120, false)',
      baseDoc: fitted916,
      isPatch: true,
    });
    expect(compiled169.ok).toBe(true);
    expect(compiled169.doc!.format.aspectRatio).toBe('9:16');
    expect(auditDocSafeZone(compiled169.doc!).allSafe).toBe(true);

    // Direct transformDocAspectRatio sanity check (creation-time engine)
    expect(auditDocSafeZone(transformDocAspectRatio(fitted916, '16:9')).allSafe).toBe(true);
  });

  it('4. preserves each template’s authentic curated brandKit colours by default instead of forcing global/M2 brand', async () => {
    const store = useStudioStore.getState();

    // Configure a custom user global brand so we prove templates do NOT inherit it unless explicitly requested!
    store.updateGlobalBrand({
      name: 'User Custom Global Brand',
      accent: '#FF0066',
      secondary: '#00FFAA',
    });
    expect(useStudioStore.getState().globalBrand.isConfigured).toBe(true);

    for (const tpl of AUTHORING_TEMPLATES) {
      const created = await useStudioStore.getState().createNewProject(tpl.id);
      expect(created.doc.brandKit.accent).toBe(tpl.doc.brandKit.accent);
      expect(created.doc.brandKit.secondary).toBe(tpl.doc.brandKit.secondary);
      expect(created.doc.brandKit.name).toBe(tpl.doc.brandKit.name);
      expect(created.doc.brandKit.accent).not.toBe('#FF0066');
    }

    // Also verify explicit 'inheritGlobal' still works when the user deliberately chooses it
    const explicitGlobal = await useStudioStore
      .getState()
      .createNewProject('phase4-workbench-lab', { brandChoice: 'inheritGlobal' });
    expect(explicitGlobal.doc.brandKit.accent).toBe('#FF0066');
    expect(explicitGlobal.doc.brandKit.secondary).toBe('#00FFAA');
  });
});
