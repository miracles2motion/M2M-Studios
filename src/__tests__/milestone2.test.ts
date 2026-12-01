import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createBlankProjectRecord, STARTER_TEMPLATES } from '../data/starterProjects';
import { resolveStageFontStack, TYPOGRAPHY_ARCHETYPES } from '../fonts/fontRegistry';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { monotoneSpline, posterizeTime, springEval } from '../stage/physics';
import { BACKGROUND_PRESETS_BY_FAMILY } from '../stage/StageBackgroundRenderer';
import { contrastRatio, resolveAccessibleStagePalette } from '../stage/stageContrast';
import { computeBeatTransitionStyle } from '../stage/transitions';
import { getDefaultWidgetData, WIDGET_FIELD_CONFIG } from '../stage/widgets/MotionWidgets';
import { useStudioStore } from '../store/studioStore';
import {
  backgroundPresetSchema,
  cardWidgetKindSchema,
  motionDocSchema,
  normalizeMotionDoc,
  stageMoodSchema,
  transitionPresetSchema,
  typographyArchetypeSchema,
} from '../types/motionDoc';

describe('Milestone 2 — Freeform Stage, WCAG Contrast, 32 Grounds, 13 Transitions & Direct Manipulation', () => {
  it('opens a 100% clean blank 1-beat canvas on + New Motion Film with free-tier M2 corner watermark only', async () => {
    const blank = createBlankProjectRecord();
    expect(blank.doc.beats.length).toBe(1);
    expect(blank.doc.beats[0].layers.length).toBe(0);
    expect(blank.doc.brandKit.origin).toBe('applicationDefault');
    expect(blank.doc.audio.musicBed).toBe('none');
    expect(blank.doc.watermark.enabled).toBe(true);
    expect(blank.doc.watermark.tier).toBe('free');
  });

  it('guarantees zero eyebrow-pill slop and zero hardcoded M2M Studio brand copy in starter templates', () => {
    for (const tpl of STARTER_TEMPLATES) {
      const serialized = JSON.stringify(tpl.doc);
      expect(serialized).not.toMatch(/M2M Studio/i);
      for (const beat of tpl.doc.beats) {
        expect(beat.calloutPill).toBeUndefined();
        expect(beat.layers.length).toBeGreaterThan(0);
      }
    }
  });

  it('prevents duplicate starter template clutter via claimOrOpenTemplate', async () => {
    const first = await useStudioStore.getState().claimOrOpenTemplate('phase4-workbench-lab');
    const countAfterFirst = useStudioStore.getState().projects.length;

    const second = await useStudioStore.getState().claimOrOpenTemplate('phase4-workbench-lab');
    const countAfterSecond = useStudioStore.getState().projects.length;

    expect(second.id).toBe(first.id);
    expect(countAfterSecond).toBe(countAfterFirst);
  });

  it('supports freeform StageLayer CRUD, anywhere-on-screen coordinates, and single-step drag Undo', async () => {
    await useStudioStore.getState().createBlankProject();
    const store = useStudioStore.getState();

    const added = store.addLayerToSelectedBeat({
      kind: 'text',
      name: 'Diagonal Top-Left Note',
      text: 'Freeform *spatial* autonomy',
      x: 24,
      y: 18,
      rotationDeg: -6,
      fontSizeMu: 5.8,
    });
    expect(added).not.toBeNull();

    const beatId = useStudioStore.getState().selectedBeatId!;
    const undoBeforeDrag = useStudioStore.getState().undoStack.length;

    // Simulate 10 live pointer-drag frames across the canvas
    useStudioStore.getState().beginLayerDrag();
    for (let i = 1; i <= 10; i++) {
      useStudioStore.getState().updateLayerLive(beatId, added!.id, { x: 24 + i * 4, y: 18 + i * 5 });
    }
    useStudioStore.getState().commitLayerDrag('Dragged text across stage');

    const afterDragBeat = useStudioStore.getState().activeProject!.doc.beats[0];
    expect(afterDragBeat.layers[0].x).toBe(64);
    expect(afterDragBeat.layers[0].y).toBe(68);
    // All 10 pointer frames collapsed into exactly 1 Undo step!
    expect(useStudioStore.getState().undoStack.length).toBe(undoBeforeDrag + 1);

    useStudioStore.getState().undo();
    const restoredBeat = useStudioStore.getState().activeProject!.doc.beats[0];
    expect(restoredBeat.layers[0].x).toBe(24);
    expect(restoredBeat.layers[0].y).toBe(18);
  });

  it('enforces WCAG AAA (>=7:1) primary ink and WCAG AA (>=4.5:1) secondary & accent ink across all 7 StageMoods', () => {
    const baseDoc = createBlankProjectRecord().doc;

    for (const mood of stageMoodSchema.options) {
      // Test with extreme adversarial user brand colors (bright yellow & near-black)
      for (const adversarialAccent of ['#FFFF00', '#050505', '#7C4DD4']) {
        const testDoc = {
          ...baseDoc,
          background: { ...baseDoc.background, stageMood: mood },
          brandKit: { ...baseDoc.brandKit, accent: adversarialAccent },
        };
        const pal = resolveAccessibleStagePalette(testDoc);
        expect(pal.primaryContrast).toBeGreaterThanOrEqual(7.0);
        expect(contrastRatio(pal.fgSecondary, pal.bgBaseHex)).toBeGreaterThanOrEqual(4.5);
        expect(pal.accentContrast).toBeGreaterThanOrEqual(4.5);

        const qa = lintMotionDoc(testDoc);
        const wcagCheck = qa.checks.find((c) => c.id === 'stage-wcag');
        expect(wcagCheck?.severity).toBe('pass');
      }
    }
  });

  it('maps 100% of all 32 BackgroundPreset options across the 5 Ground Families with zero missing presets', () => {
    const allMapped = Object.values(BACKGROUND_PRESETS_BY_FAMILY)
      .flat()
      .map((p) => p.id);
    for (const preset of backgroundPresetSchema.options) {
      expect(allMapped).toContain(preset);
    }
    expect(new Set(allMapped).size).toBe(backgroundPresetSchema.options.length);
  });

  it('resolves distinct bundled font stacks for all 6 TypographyArchetypes plus custom uploaded fonts', () => {
    const families = new Set<string>();
    for (const arch of typographyArchetypeSchema.options) {
      expect(TYPOGRAPHY_ARCHETYPES[arch]).toBeDefined();
      const stack = resolveStageFontStack(arch, 'display');
      families.add(stack.fontFamily);
    }
    // All 6 archetypes resolve to genuinely distinct primary font stacks!
    expect(families.size).toBe(6);

    const custom = resolveStageFontStack('precisionGrotesk', 'display', 'AcmeDisplay');
    expect(custom.fontFamily.startsWith('"AcmeDisplay"')).toBe(true);
  });

  it('computes closed-form spring physics, overshoot-free Fritsch-Carlson splines, posterizeTime & all 13 transitions', () => {
    expect(springEval(0)).toBeCloseTo(0, 5);
    expect(springEval(3.0)).toBeCloseTo(1, 3);

    // Monotone spline never overshoots flat segments
    const xs = [0, 1, 2, 3];
    const ys = [0, 10, 10, 10];
    for (let t = 1.0; t <= 3.0; t += 0.2) {
      expect(monotoneSpline(xs, ys, t)).toBeCloseTo(10, 5);
    }

    expect(posterizeTime(0.49, 12)).toBeCloseTo(5 / 12, 5);
    expect(posterizeTime(0.49, 0)).toBe(0.49);

    for (const tr of transitionPresetSchema.options) {
      const enterFrame = computeBeatTransitionStyle(tr, tr, 0.12, 3.0);
      const exitFrame = computeBeatTransitionStyle(tr, tr, 2.88, 3.0);
      expect(enterFrame).toBeDefined();
      expect(exitFrame).toBeDefined();
    }
  });

  it('auto-upgrades legacy M1 BeatNodes (no layers[]) into freeform M2 StageLayer[] via normalizeMotionDoc', () => {
    const legacyM1Doc = {
      ...createBlankProjectRecord().doc,
      schemaVersion: 1 as const,
      beats: [
        {
          id: 'legacy_b1',
          role: 'hook' as const,
          durationSec: 3.0,
          headline: 'Legacy *M1* Headline',
          calloutPill: '01 · OLD EYEBROW SLOP',
          metricValue: '10x',
          metricLabel: 'Faster',
          voiceoverLine: '',
          layout: 'stack' as const,
          cardWidget: 'SparklineTrend' as const,
          isHero: true,
          transitionOut: 'whipPanDirectional' as const,
          camera: {
            preset: 'frontClean' as const,
            pitchX: 0,
            yawY: 0,
            rollZ: 0,
            zoom: 1,
            dof: 0,
            shutterBlur: true,
            locked: false,
          },
          locked: false,
        },
      ],
    };

    const upgraded = normalizeMotionDoc(motionDocSchema.parse(legacyM1Doc));
    expect(upgraded.beats[0].layers.length).toBe(2);
    expect(upgraded.beats[0].calloutPill).toBeUndefined();
  });

  it('provides editable widgetData, 4-corner scale + 4-edge width/heightScale, and auto-activates Properties tab on selection', async () => {
    await useStudioStore.getState().createBlankProject();

    // Verify all 20 widget kinds expose editable field descriptors & defaults
    for (const wk of cardWidgetKindSchema.options) {
      if (wk === 'none') continue;
      expect(WIDGET_FIELD_CONFIG[wk]).toBeDefined();
      expect(getDefaultWidgetData(wk)).toBeDefined();
    }

    const widgetLayer = useStudioStore.getState().addLayerToSelectedBeat({
      kind: 'widget',
      name: 'Custom Code Diff',
      widgetKind: 'CodeDiffWindow',
    });
    expect(widgetLayer).not.toBeNull();
    expect(widgetLayer?.widgetData?.items?.length).toBeGreaterThan(0);

    // Switch away to 'beats' / 'look', then select the widget on canvas -> both desktop & mobile jump to 'properties'!
    useStudioStore.getState().setInspectorTab('look');
    useStudioStore.getState().setMobileTab('beats');
    useStudioStore.getState().selectLayer(widgetLayer!.id);

    expect(useStudioStore.getState().inspectorTab).toBe('properties');
    expect(useStudioStore.getState().mobileActiveTab).toBe('properties');

    // Update widget inner text, 4-corner scale, horizontal widthPct & vertical heightScale
    useStudioStore.getState().updateSelectedLayer('Customized widget text & 8-handle dimensions', {
      widgetTitle: 'billing-engine.ts',
      scale: 1.35,
      widthPct: 88,
      heightScale: 1.25,
      cardChrome: 'solid',
      widgetData: {
        items: ['- legacyInvoiceBatch()', '+ instantStripeWebhook()'],
      },
    });

    const updated = useStudioStore.getState().activeProject!.doc.beats[0].layers[0];
    expect(updated.widgetTitle).toBe('billing-engine.ts');
    expect(updated.scale).toBe(1.35);
    expect(updated.widthPct).toBe(88);
    expect(updated.heightScale).toBe(1.25);
    expect(updated.cardChrome).toBe('solid');
    expect(updated.widgetData?.items?.[1]).toBe('+ instantStripeWebhook()');
  });
});
