import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createStarterProjectRecord, STARTER_TEMPLATES } from '../data/starterProjects';
import { estimateLayerBoxPct, healAndLintAIDoc, lintMotionDoc } from '../ops/lintMotionDoc';
import { buildDioramaAssemblyGroup, evaluateDioramaPose } from '../stage/three/dioramaAssemblies';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import { motionDocSchema } from '../types/motionDoc';

describe('Milestone 5.3 — "The Longest War in Human History" Starter Template & 2D/3D Spatial Anti-Overlap Engine', () => {
  it('ships redesigned "The Longest War in Human History" template with 100/100 QA, 12 complete 2-tier beats, silent defaults, and zero overlaps', () => {
    const tpl = STARTER_TEMPLATES.find((t) => t.id === 'longest-war-335-years');
    expect(tpl).toBeDefined();
    expect(tpl!.label).toBe('The Longest War in Human History');

    const doc = tpl!.doc;
    expect(doc.beats.length).toBe(12);
    expect(doc.audio.soundPack).toBe('editorialAnalog');
    expect(doc.audio.musicBed).toBe('editorialDrone');
    expect(doc.background.stageMood).toBe('espressoVelvet');
    expect(doc.background.preset).toBe('lineEngraving');
    expect(doc.brandKit.accent).toBe('#E0B45C');
    expect(doc.brandKit.secondary).toBe('#7BC5D8');

    // Every single beat (1..12) has both a headline and an explanatory subtitle + voiceoverLine
    for (const beat of doc.beats) {
      const textLayers = beat.layers.filter((l) => l.kind === 'text');
      expect(textLayers.length).toBeGreaterThanOrEqual(2);
      expect(textLayers.some((l) => l.textRole === 'subtitle')).toBe(true);
      expect(beat.voiceoverLine.length).toBeGreaterThan(20);
    }

    const qa = lintMotionDoc(doc);
    expect(qa.score).toBe(100);
    expect(qa.totalDurationSec).toBeGreaterThanOrEqual(55);
    expect(qa.totalDurationSec).toBeLessThanOrEqual(62);
    expect(qa.checks.filter((c) => c.severity !== 'pass')).toEqual([]);

    const rec = createStarterProjectRecord('longest-war-335-years');
    expect(rec.doc.title).toBe('The Longest War in Human History');
  });

  it('auto-heals left/right column collisions, right-edge bleeds, oversized 36-word subtitles, and scale=3.2 3D toys from AI sessions', () => {
    const brokenDoc = motionDocSchema.parse({
      title: 'Broken Session Fixture',
      renderMode: 'hybridCinema',
      format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
      beats: [
        {
          id: 'b-collide',
          role: 'premise',
          durationSec: 6.5,
          layers: [
            {
              id: 'l-head',
              kind: 'text',
              name: 'Headline',
              text: '1651: Royalist raiders strike *Dutch merchant shipping* across the channel.',
              textRole: 'title',
              x: 30,
              y: 38,
              widthPct: 44,
              align: 'left',
              fontSizeMu: 6.2,
            },
            {
              id: 'l-sub',
              kind: 'text',
              name: 'Oversized Subtitle',
              text: 'During the English Civil War, Royalist privateers retreated to the Isles of Scilly off Cornwall and repeatedly raided Dutch merchant vessels, prompting Admiral Maarten Tromp to sail twelve warships to demand immediate reparations.',
              textRole: 'subtitle',
              colorTone: 'secondary',
              x: 30,
              y: 54,
              widthPct: 44,
              align: 'left',
              fontSizeMu: 3.6,
            },
            {
              id: 'l-right-bleed',
              kind: 'widget',
              name: 'Overflowing Right Card',
              widgetKind: 'ProcessFlow',
              widgetData: {
                primaryText: 'Escalation',
                secondaryText: '1651',
                items: ['Royalist Retreat', 'Dutch Ships Seized', 'Tromp Arrives'],
                values: [],
              },
              x: 73.8,
              y: 50,
              widthPct: 47.7, // right edge = 97.65% (bleeds!) & left edge = 49.95% (collides with left column 52%!)
            },
          ],
        },
        {
          id: 'b-3d',
          role: 'rule',
          durationSec: 5.5,
          layers: [
            {
              id: 'l-3d-head',
              kind: 'text',
              name: 'Vault Title',
              text: 'Locked inside *The Hague* diplomatic vaults.',
              textRole: 'title',
              x: 30,
              y: 48,
              widthPct: 44,
              align: 'left',
              fontSizeMu: 5.8,
            },
            {
              id: 'l-3d-giant',
              kind: 'model3d',
              name: 'Runaway Safe',
              assembly3d: 'Vault3DSafe',
              material3d: 'glossyVinylToy',
              colorTone: 'accent',
              x: 74,
              y: 50,
              widthPct: 42,
              scale: 3.2,
            },
          ],
        },
      ],
    });

    // Before healing: linter catches overlap and bleed
    const beforeQa = lintMotionDoc(brokenDoc);
    expect(beforeQa.checks.some((c) => c.category === 'spatial' && c.severity === 'warn')).toBe(true);

    // Run healAndLintAIDoc
    const { doc: healed, qa: afterQa, autoHealed } = healAndLintAIDoc(brokenDoc);
    expect(autoHealed.length).toBeGreaterThan(0);

    const b1 = healed.beats[0];
    const headBox = estimateLayerBoxPct(b1.layers[0], '16:9');
    const subLayer = b1.layers[1];
    const subBox = estimateLayerBoxPct(subLayer, '16:9');
    const rightBox = estimateLayerBoxPct(b1.layers[2], '16:9');

    // Subtitle fontSizeMu scaled down to crisp editorial range
    expect(subLayer.fontSizeMu).toBeLessThanOrEqual(2.45);
    // Clean >= 6% center gutter between left column and right widget, plus safe outer right margin <= 95%
    expect(headBox.right).toBeLessThanOrEqual(48);
    expect(rightBox.left).toBeGreaterThanOrEqual(53);
    expect(rightBox.right).toBeLessThanOrEqual(95);
    // Zero vertical collision between headline and subtitle
    expect(subBox.top).toBeGreaterThan(headBox.bottom);

    // Runaway 3D scale clamped from 3.2 -> 1.15
    expect(healed.beats[1].layers[1].scale).toBeLessThanOrEqual(1.45);

    // Zero spatial warnings remain after healing!
    expect(afterQa.checks.filter((c) => c.category === 'spatial' && c.severity !== 'pass')).toEqual([]);
  });

  it('constructs upgraded sculptural Vault3DSafe, BalanceScale3D, and spoked ClockworkGears3D meshes cleanly', () => {
    const tpl = STARTER_TEMPLATES[0];
    const palette = resolveAccessibleStagePalette(tpl.doc);

    for (const assembly of ['Vault3DSafe', 'BalanceScale3D', 'ClockworkGears3D'] as const) {
      const group = buildDioramaAssemblyGroup({
        assembly,
        materialPreset: 'brushedMetal',
        primaryHex: palette.fgAccent,
        secondaryHex: palette.fgSecondary,
        silhouetteState: 'normal',
      });
      expect(group.children.length).toBeGreaterThanOrEqual(2);
      evaluateDioramaPose(group, assembly, 1.4, 0.5, 0.6, 0.5);
      expect(Number.isFinite(group.rotation.y)).toBe(true);
    }
  });
});
