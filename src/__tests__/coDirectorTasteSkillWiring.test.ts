import { describe, expect, it } from 'vitest';
import {
  buildCoDirectorCacheBlocks,
  buildCoDirectorSystemPrompt,
} from '../ai/coDirectorBrain';
import { applyStudioEdits } from '../ai/studioEdits';
import {
  BUILTIN_TASTE_SKILLS,
  applyTasteSkillToDoc,
  getSkillById,
} from '../marketplace/tasteSkillsRegistry';
import { wcagContrastRatio } from '../marketplace/wcagContrast';
import { autoFixLowContrastText } from '../ops/hydrateSkillComponents';
import { analyzeDesignRichness } from '../ops/layoutGuard';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import {
  cardWidgetKindSchema,
  createEmptyIntentLedger,
  motionDocSchema,
  stageLayerSchema,
  type MotionDoc,
  type ProjectRecord,
  type StageLayer,
} from '../types/motionDoc';

function makeProject(doc: MotionDoc): ProjectRecord {
  return {
    id: 'test-taste-wiring',
    createdAt: 1,
    updatedAt: 1,
    doc,
    rail: [],
    opLog: [],
    aiFlightLog: [],
    intentLedger: createEmptyIntentLedger(),
  };
}

function makeLayer(id: string, props: Partial<StageLayer> = {}): StageLayer {
  return stageLayerSchema.parse({
    id,
    kind: 'text',
    name: id,
    text: 'Sample headline',
    x: 50,
    y: 50,
    widthPct: 50,
    entrance: 'editorialMaskSlide',
    ...props,
  });
}

describe('Co-Director Taste Skill Wiring & Live Production Fixes', () => {
  it('injects active Taste Skill name, palette, Motion Signature, and componentRef IDs under 35k chars', () => {
    const skill = getSkillById('swiss-brutalist-grid') ?? BUILTIN_TASTE_SKILLS[0];
    expect(skill).toBeDefined();

    const baseDoc = motionDocSchema.parse({
      title: 'The Singularity Is Here',
      format: { aspectRatio: '16:9' },
      beats: [
        {
          id: 'beat-1',
          role: 'hook',
          durationSec: 4,
          layers: [makeLayer('h1', { text: 'Singularity' })],
        },
      ],
    });
    const skilledDoc = applyTasteSkillToDoc(baseDoc, skill!);
    const project = makeProject(skilledDoc);

    const blocks = buildCoDirectorCacheBlocks({
      project,
      selectedBeatId: 'beat-1',
      selectedLayerId: 'h1',
      userPrompt: 'Build a 30-second editorial film',
    });
    const prompt = buildCoDirectorSystemPrompt({
      project,
      selectedBeatId: 'beat-1',
      selectedLayerId: 'h1',
      userPrompt: 'Build a 30-second editorial film',
    });

    expect(blocks.map((b) => b.text).join('\n\n')).toBe(prompt);
    expect(blocks.some((b) => b.key === 'dsl' && b.stable)).toBe(true);
    expect(blocks.some((b) => b.key === 'taste-skill' && b.stable)).toBe(true);

    expect(prompt).toContain(`ACTIVE TASTE SKILL LOCK: ${skill!.name}`);
    expect(prompt).toContain(skill!.backgroundPreset);
    expect(prompt).toContain(skill!.stageMood);
    expect(prompt).toContain(skill!.motionSignature.entrance);
    expect(prompt).toContain(skill!.motionSignature.easing);
    expect(prompt).toContain(skill!.motionSignature.transitionOut);
    expect(prompt).toContain(skill!.palette.accent);
    expect(prompt).toContain('Do NOT stamp an M2 Logo layer');
    expect(prompt).toContain('single Motion Signature curve');
    expect(prompt).not.toContain('Set per-layer entrance (never the uniform default on everything)');
    for (const comp of skill!.components.slice(0, 3)) {
      expect(prompt).toContain(comp.id);
    }
    expect(prompt.length).toBeLessThan(36_800); // re-baselined 35k→36k→36.5k (v0.13.0) →36.8k (v0.13.7 Phase 3.3 agent parity: inspectLayer + macro camera fields)
  });

  it('silences layoutGuard entrance-repetition nag when tasteSkillId or motionSignature is set', () => {
    const buildUniformDoc = (overrides: Partial<MotionDoc> = {}): MotionDoc =>
      motionDocSchema.parse({
        title: 'Uniform Signature Film',
        format: { aspectRatio: '16:9' },
        beats: Array.from({ length: 6 }, (_, bi) => ({
          id: `b${bi + 1}`,
          role: 'mechanism',
          durationSec: 4,
          layers: Array.from({ length: 5 }, (_, li) =>
            makeLayer(`b${bi + 1}-l${li + 1}`, {
              x: 20 + li * 15,
              y: 30 + (li % 2) * 25,
              entrance: 'wordBlurRise',
            })
          ),
        })),
        ...overrides,
      });

    const withSkill = analyzeDesignRichness(
      buildUniformDoc({ tasteSkillId: 'swiss-brutalist-grid' })
    );
    expect(
      withSkill.issues.some((msg) => msg.includes('Two entrances account for'))
    ).toBe(false);

    const withSignatureOnly = analyzeDesignRichness(
      buildUniformDoc({
        motionSignature: {
          entrance: 'wordBlurRise',
          easing: 'springGentle',
          transitionOut: 'blurCrossfade',
          staggerSec: 0.08,
        },
      })
    );
    expect(
      withSignatureOnly.issues.some((msg) => msg.includes('Two entrances account for'))
    ).toBe(false);

    const withoutSkillOrSig = analyzeDesignRichness(buildUniformDoc());
    expect(
      withoutSkillOrSig.issues.some((msg) => msg.includes('Two entrances account for'))
    ).toBe(true);
  });

  it('coerces numeric metricValue/text, aliases project.brand -> brandKit, and defaults missing widgetKind', () => {
    const base = motionDocSchema.parse({
      title: 'Base Film',
      format: { aspectRatio: '16:9' },
      beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers: [] }],
    });

    const created = applyStudioEdits(base, [
      {
        operation: 'createFilm',
        targetIds: [],
        options: {
          project: {
            title: 'Coerced Film',
            brand: {
              accent: '#FF4500',
              secondary: '#0EA5E9',
            },
          },
          beats: [
            {
              id: 'b1',
              role: 'hook',
              durationSec: 5,
              layers: [
                {
                  id: 'm1',
                  kind: 'metric',
                  name: 'Growth',
                  metricValue: 3.4,
                  metricLabel: 'x faster',
                },
                {
                  id: 't1',
                  kind: 'text',
                  name: 'Year',
                  text: 2026,
                },
                {
                  id: 'w-countdown',
                  kind: 'widget',
                  name: 'Launch Deadline Countdown',
                },
                {
                  id: 'w-toast',
                  kind: 'widget',
                  name: 'Live Alert Toast',
                },
                {
                  id: 'w-generic',
                  kind: 'widget',
                  name: 'Feature Highlight',
                },
              ],
            },
          ],
        },
      },
    ]);

    expect(created.brandKit.accent).toBe('#FF4500');
    expect(created.brandKit.secondary).toBe('#0EA5E9');

    const layers = created.beats[0].layers;
    expect(layers.find((l) => l.id === 'm1')?.metricValue).toBe('3.4');
    expect(layers.find((l) => l.id === 't1')?.text).toBe('2026');
    expect(layers.find((l) => l.id === 'w-countdown')?.widgetKind).toBe('CountdownTimer');
    expect(layers.find((l) => l.id === 'w-toast')?.widgetKind).toBe('NotificationToast');

    const genericWidgetKind = layers.find((l) => l.id === 'w-generic')?.widgetKind;
    expect(genericWidgetKind).toBeTruthy();
    expect(genericWidgetKind).not.toBe('none');
    expect((cardWidgetKindSchema.options as readonly string[]).includes(genericWidgetKind!)).toBe(true);

    // Also verify patchProject aliases brand -> brandKit
    const patched = applyStudioEdits(created, [
      {
        operation: 'patchProject',
        targetIds: [],
        options: {
          patch: {
            brand: {
              accent: '#10B981',
            },
          },
        },
      },
    ]);
    expect(patched.brandKit.accent).toBe('#10B981');
  });

  it('autoFixLowContrastText lifts #121212 and #1D4ED8 on obsidianInk to >= 4.5:1 WCAG AA contrast', () => {
    const doc = motionDocSchema.parse({
      title: 'Dark Stage Contrast Audit',
      format: { aspectRatio: '16:9' },
      background: {
        stageMood: 'obsidianInk',
        family: 'grid',
        preset: 'swissHairlineGrid',
      },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 5,
          layers: [
            makeLayer('invisible-black', {
              kind: 'text',
              text: 'Near-black on obsidian',
              colorTone: 'custom',
              customColor: '#121212',
            }),
            makeLayer('low-contrast-blue', {
              kind: 'metric',
              metricValue: '99%',
              metricLabel: 'Uptime',
              colorTone: 'custom',
              customColor: '#1D4ED8',
            }),
            makeLayer('already-readable', {
              kind: 'text',
              text: 'Crisp white',
              colorTone: 'custom',
              customColor: '#F8FAFC',
            }),
            makeLayer('dark-on-white-pill', {
              kind: 'text',
              text: 'Pill text',
              colorTone: 'custom',
              customColor: '#121212',
              boxStyle: { fill: '#FFFFFF', radiusPx: 999 },
            }),
          ],
        },
      ],
    });

    const bgHex = resolveAccessibleStagePalette(doc, doc.beats[0]).bgBaseHex;
    expect(wcagContrastRatio('#121212', bgHex)).toBeLessThan(4.5);
    expect(wcagContrastRatio('#1D4ED8', bgHex)).toBeLessThan(4.5);

    const { doc: fixed, fixedCount } = autoFixLowContrastText(doc);
    expect(fixedCount).toBe(2);

    const fixedBlack = fixed.beats[0].layers.find((l) => l.id === 'invisible-black')!;
    const fixedBlue = fixed.beats[0].layers.find((l) => l.id === 'low-contrast-blue')!;
    const unchangedWhite = fixed.beats[0].layers.find((l) => l.id === 'already-readable')!;
    const unchangedPill = fixed.beats[0].layers.find((l) => l.id === 'dark-on-white-pill')!;

    expect(wcagContrastRatio(fixedBlack.customColor!, bgHex)).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrastRatio(fixedBlue.customColor!, bgHex)).toBeGreaterThanOrEqual(4.5);
    expect(unchangedWhite.customColor).toBe('#F8FAFC');
    expect(unchangedPill.customColor).toBe('#121212');
  });
});
