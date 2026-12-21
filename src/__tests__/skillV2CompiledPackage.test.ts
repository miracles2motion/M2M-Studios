import { describe, expect, it } from 'vitest';
import { formatActiveTasteSkillLock } from '../ai/coDirectorBrain';
import { BUILTIN_TASTE_SKILLS, applySkillVariationSeed, applyTasteSkillToDoc, enforceSkillRulesOnDoc, getSkillById } from '../marketplace/tasteSkillsRegistry';
import { getSkillChromeLayers } from '../marketplace/skillChrome';
import { wcagContrastRatio } from '../marketplace/wcagContrast';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { motionDocSchema, stageLayerSchema, type StageLayer } from '../types/motionDoc';

function makeLayer(id: string, props: Partial<StageLayer> = {}): StageLayer {
  return stageLayerSchema.parse({
    id,
    kind: 'text',
    name: id,
    text: 'Archival ledger',
    x: 8,
    y: 30,
    widthPct: 41,
    entrance: 'editorialMaskSlide',
    ...props,
  });
}

describe('Skill v2 Compiled & Enforced Packages', () => {
  it('1. swiss-brutalist-grid ships full v2 package with zero glass, zero >4px radius, zero fake stats, and zero easing contradiction', () => {
    const swiss = getSkillById('swiss-brutalist-grid');
    expect(swiss).toBeDefined();
    expect(swiss!.skillVersion).toBe('2.0');

    // docPatch & beatDefaults
    expect(swiss!.docPatch?.renderMode).toBe('2dMinimal');
    expect(swiss!.docPatch?.background).toMatchObject({
      family: 'grid',
      preset: 'swissHairlineGrid',
      stageMood: 'warmPaper',
      lightingRig: 'flatCatalog',
      textZoneClearMask: true,
    });
    expect(swiss!.docPatch?.typography).toMatchObject({
      archetype: 'swissKinetic',
      entranceMode: 'editorialMaskSlide',
    });
    expect(swiss!.docPatch?.audio).toMatchObject({ soundPack: 'editorialAnalog' });
    expect(swiss!.beatDefaults).toMatchObject({
      childEntrance: 'editorialMaskSlide',
      transitionOut: 'splitColumnShutter',
      staggerMode: 'staggerCascade',
      staggerStepSec: 0.06,
      camera: { preset: 'frontClean', move: 'static', moveAmount: 0 },
    });

    // Easing / overshoot consistency
    expect(swiss!.motionSignature.easing).toBe('easeOut');
    expect(swiss!.motionDna.overshootRatio).toBe(0);

    // Hairline contrast >= 10:1 on warm paper
    expect(wcagContrastRatio(swiss!.palette.border, swiss!.palette.surface)).toBeGreaterThanOrEqual(10);

    // Chrome, 6-col grid, 6 plates, rules, copyRules, goldenExemplar, variationKnobs
    expect(getSkillChromeLayers(swiss!.chrome).length).toBeGreaterThanOrEqual(2);
    expect(getSkillChromeLayers(swiss!.chrome).some((c) => c.text === '{{beat.index}} · {{beat.total}}')).toBe(true);
    expect(swiss!.grid?.columns).toBe(6);
    expect(swiss!.grid?.columnStartsPct).toEqual([8, 22.3, 36.7, 51, 65.3, 79.7]);
    expect(swiss!.plates?.map((p) => p.id)).toEqual([
      'cover',
      'index',
      'specSheet',
      'dataPlate',
      'statement',
      'colophon',
    ]);
    expect(swiss!.rules?.glassmorphic).toBe('forbidden');
    expect(swiss!.rules?.maxRadiusPx).toBe(4);
    expect(swiss!.rules?.fontSizeMuScale).toEqual([2.8, 4.2, 6.6, 10.5]);
    expect(swiss!.copyRules?.requireBriefNumbersOnly).toBe(true);
    expect(swiss!.goldenExemplar?.slopSummary).toBeTruthy();
    expect(swiss!.variationKnobs).toBeDefined();

    // Component audit: zero glass, zero >4px radius, zero highlightBlock CTA, chromeless bar, zero fake stats
    for (const comp of swiss!.components) {
      expect(comp.previewRadiusPx ?? 0).toBeLessThanOrEqual(4);
      for (const layer of comp.layers) {
        expect(layer.fillMode).not.toBe('glass');
        expect(layer.shapeKind).not.toBe('highlightBlock');
        if (layer.boxStyle?.radiusPx !== undefined) {
          expect(layer.boxStyle.radiusPx).toBeLessThanOrEqual(4);
        }
        if (layer.widgetCornerRadius !== undefined) {
          expect(layer.widgetCornerRadius).toBeLessThanOrEqual(4);
        }
      }
    }

    const barComp = swiss!.components.find((c) => c.id === 'swiss-bar');
    expect(barComp?.layers[0].cardChrome).toBe('none');
    expect(barComp?.layers[0].widgetCornerRadius).toBe(0);

    const serialized = JSON.stringify(swiss!.components);
    expect(serialized).not.toContain('98.4%');
    expect(serialized).not.toContain('Verified fidelity');
    expect(serialized).not.toContain('Focused narrative beat');
  });

  it('2. rolls Skill v2 docPatch, beatDefaults, rules, copyRules, and placeholder defaults across all 10 built-in Skills', () => {
    expect(BUILTIN_TASTE_SKILLS).toHaveLength(10);
    for (const skill of BUILTIN_TASTE_SKILLS) {
      expect(skill.skillVersion).toBe('2.0');
      expect(skill.docPatch).toBeDefined();
      expect(skill.beatDefaults).toBeDefined();
      expect(skill.rules).toBeDefined();
      expect(skill.copyRules).toBeDefined();
      const serialized = JSON.stringify(skill.components);
      expect(serialized).not.toContain('98.4%');
      expect(serialized).not.toContain('Verified fidelity');
      expect(serialized).not.toContain('Focused narrative beat');
    }
  });

  it('3. applyTasteSkillToDoc applies docPatch, beatDefaults, and upserts chrome globalLayers without duplicating IDs', () => {
    const swiss = getSkillById('swiss-brutalist-grid')!;
    const raw = motionDocSchema.parse({
      title: 'Swiss Test',
      format: { aspectRatio: '16:9' },
      renderMode: 'hybridCinema',
      beats: [{ id: 'b1', role: 'hook', durationSec: 4, transitionOut: 'blurCrossfade', layers: [] }],
    });

    const appliedOnce = applyTasteSkillToDoc(raw, swiss);
    expect(appliedOnce.renderMode).toBe('2dMinimal');
    expect(appliedOnce.background.preset).toBe('swissHairlineGrid');
    expect(appliedOnce.background.stageMood).toBe('warmPaper');
    expect(appliedOnce.background.lightingRig).toBe('flatCatalog');
    expect(appliedOnce.typography.archetype).toBe('swissKinetic');
    expect(appliedOnce.audio.soundPack).toBe('editorialAnalog');
    expect(appliedOnce.beats[0].transitionOut).toBe('splitColumnShutter');
    expect(appliedOnce.beats[0].staggerStepSec).toBe(0.06);
    expect(appliedOnce.globalLayers.length).toBe(2);

    const appliedTwice = applyTasteSkillToDoc(appliedOnce, swiss);
    expect(appliedTwice.globalLayers.length).toBe(2);
  });

  it('4. enforceSkillRulesOnDoc repairs forbidden entrances, strips glass, clamps radii, and snaps fontSizeMu', () => {
    const swiss = getSkillById('swiss-brutalist-grid')!;
    const raw = motionDocSchema.parse({
      title: 'Violation Doc',
      tasteSkillId: 'swiss-brutalist-grid',
      renderMode: 'hybridCinema',
      format: { aspectRatio: '16:9' },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          transitionOut: 'whipPanDirectional',
          layers: [
            makeLayer('l-title', {
              kind: 'text',
              text: 'Swiss Grid',
              entrance: 'wordBlurRise',
              fontSizeMu: 5.9,
              boxStyle: { fill: '#E12D1E', radiusPx: 24 },
            }),
            makeLayer('l-card', {
              kind: 'shape',
              shapeKind: 'frameBox',
              fillMode: 'glass',
              entrance: 'popSpring',
            }),
            makeLayer('l-widget', {
              kind: 'widget',
              widgetKind: 'BarGrowth',
              widgetCornerRadius: 16,
              entrance: 'editorialMaskSlide',
            }),
          ],
        },
      ],
    });

    const { doc: enforced, fixes } = enforceSkillRulesOnDoc(raw, swiss);
    expect(fixes.length).toBeGreaterThanOrEqual(5);
    expect(enforced.renderMode).toBe('2dMinimal');
    expect(enforced.beats[0].transitionOut).toBe('splitColumnShutter');

    const lTitle = enforced.beats[0].layers.find((l) => l.id === 'l-title')!;
    const lCard = enforced.beats[0].layers.find((l) => l.id === 'l-card')!;
    const lWidget = enforced.beats[0].layers.find((l) => l.id === 'l-widget')!;

    expect(lTitle.entrance).toBe('editorialMaskSlide');
    expect(lTitle.boxStyle?.radiusPx).toBe(4);
    expect(lTitle.fontSizeMu).toBe(6.6);
    expect(lCard.entrance).toBe('editorialMaskSlide');
    expect(lCard.fillMode).toBe('solid');
    expect(lWidget.widgetCornerRadius).toBe(4);
  });

  it('5. lintMotionDoc flags banned copy phrases, forbidden entrances, disallowed transitions, excess radius, and forbidden glass', () => {
    const raw = motionDocSchema.parse({
      title: 'Lint Target',
      tasteSkillId: 'swiss-brutalist-grid',
      format: { aspectRatio: '16:9' },
      background: {
        family: 'grid',
        preset: 'swissHairlineGrid',
        stageMood: 'warmPaper',
      },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          transitionOut: 'blurCrossfade',
          layers: [
            makeLayer('l-copy', {
              kind: 'text',
              text: 'Unlock seamless workflows',
              entrance: 'wordBlurRise',
              boxStyle: { fill: '#E12D1E', radiusPx: 20 },
            }),
            makeLayer('l-glass', {
              kind: 'shape',
              shapeKind: 'frameBox',
              fillMode: 'glass',
              entrance: 'editorialMaskSlide',
            }),
          ],
        },
      ],
    });

    const report = lintMotionDoc(raw);
    const ids = report.checks.map((c) => c.id);
    expect(ids).toContain('skill-transition-b1');
    expect(ids).toContain('skill-entrance-b1-l-copy');
    expect(ids).toContain('skill-radius-b1-l-copy');
    expect(ids).toContain('skill-banned-copy-b1-l-copy');
    expect(ids).toContain('skill-glass-b1-l-glass');
  });

  it('6. applySkillVariationSeed produces deterministic variations across seeds and formatActiveTasteSkillLock injects grid & plates', () => {
    const swiss = getSkillById('swiss-brutalist-grid')!;
    const runA1 = applySkillVariationSeed(swiss, 42);
    const runA2 = applySkillVariationSeed(swiss, 42);
    expect(runA1.variationKnobs).toEqual(runA2.variationKnobs);

    const uniqueKnobs = new Set(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => JSON.stringify(applySkillVariationSeed(swiss, s).variationKnobs))
    );
    expect(uniqueKnobs.size).toBeGreaterThanOrEqual(4);

    const doc = applyTasteSkillToDoc(
      motionDocSchema.parse({
        title: 'Lock Prompt',
        format: { aspectRatio: '16:9' },
        beats: [{ id: 'b1', role: 'hook', durationSec: 4, layers: [] }],
      }),
      swiss
    );
    const lockText = formatActiveTasteSkillLock(doc);
    expect(lockText).toContain('staggerStepSec=0.06');
    expect(lockText).toContain('cover | index | specSheet | dataPlate | statement | colophon');
    expect(lockText).toContain('6-col starts=[8, 22.3, 36.7, 51, 65.3, 79.7]%');
  });
});


describe('Skill radius checks only inspect applicable native fields', () => {
  it('ignores default media radius on text/vector/widget and still flags real media and vector radii', () => {
    const skill = getSkillById('swiss-brutalist-grid')!;
    const doc = motionDocSchema.parse({ title: 'Radius', tasteSkillId: skill.id, beats: [{ id: 'radius', layers: [
      { id: 'text', kind: 'text', text: 'Title', x: 50, y: 30 },
      { id: 'vector', kind: 'vector', vectorPrimitive: 'rectangle', x: 50, y: 50, vectorCornerRadius: 0 },
      { id: 'media', kind: 'media', x: 50, y: 65, mediaCornerRadius: 16 },
    ] }] });
    const checks = lintMotionDoc(doc).checks.filter((item) => item.id.startsWith('skill-radius'));
    expect(checks.map((item) => item.id)).toEqual(['skill-radius-radius-media']);
    const fixed = enforceSkillRulesOnDoc(doc, skill).doc;
    expect(fixed.beats[0].layers.find((layer) => layer.id === 'media')?.mediaCornerRadius).toBe(4);
    expect(fixed.beats[0].layers.find((layer) => layer.id === 'text')?.mediaCornerRadius).toBe(16);
    expect(lintMotionDoc({ ...doc, beats: [{ ...doc.beats[0], layers: [{ ...doc.beats[0].layers[1], vectorCornerRadius: 12 }] }] }).checks.some((item) => item.id === 'skill-radius-radius-vector')).toBe(true);
  });
});
