/**
 * Phase 1 Gate 4 — Skill v2.0 compatibility & v2.1 round-trip (spec Part 10).
 *
 * - Legacy v2.0 packages auto-adapt for portrait (×1.75 band, clamped ≤84%,
 *   ≤2 portrait columns) with plate flow + byAspectRatio presets and a
 *   visualCriticRubric — non-destructively (skillVersion → "2.1").
 * - A v2.1 skill containing byAspectRatio, responsive and visualCriticRubric
 *   round-trips with ZERO loss and re-upgrades idempotently (deep-equal).
 */
import { describe, expect, it } from 'vitest';
import {
  adaptLegacyGridToPortrait,
  gridValueForAspect,
  upgradeSkillToV21,
} from '../layout/skillV21';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';

const legacy = getSkillById('swiss-brutalist-grid')!;
const legacyGrid = legacy.grid!;

describe('Phase 1 Gate 4 — Skill v2.0 → v2.1 compatibility', () => {
  it('legacy v2.0 package auto-adapts for9:16 without destroying anything', () => {
    expect(legacy.skillVersion ?? '2.0').toBe('2.0');
    const upgraded = upgradeSkillToV21(legacy);

    expect(upgraded.skillVersion).toBe('2.1');
    // Identity + authored content preserved (additive only).
    expect(upgraded.id).toBe(legacy.id);
    expect(upgraded.name).toBe(legacy.name);
    expect(upgraded.palette).toEqual(legacy.palette);
    expect(upgraded.grid!.marginPct).toBe(legacyGrid.marginPct);
    expect(upgraded.grid!.bands).toEqual(legacyGrid.bands);
    expect(upgraded.grid!.columnStartsPct).toEqual(legacyGrid.columnStartsPct);
    expect(upgraded.components?.map((component) => component.id)).toEqual(legacy.components?.map((component) => component.id));

    // Portrait grid adapter: ×1.75 content band clamped ≤84%, ≤2 columns.
    const portrait = upgraded.grid!.byAspectRatio?.['9:16'];
    expect(portrait).toBeDefined();
    const landscapeBand = 100 - legacyGrid.marginPct * 2;
    const portraitBand = 100 - (portrait!.marginPct ?? 0) * 2;
    expect(portraitBand).toBeLessThanOrEqual(84);
    expect(portraitBand).toBeGreaterThanOrEqual(Math.min(84, landscapeBand) - 0.01);
    expect(portrait!.columns).toBeLessThanOrEqual(2);
    expect(portrait!.bands).toEqual(legacyGrid.bands);
    // Landscape keeps the authored layout explicitly.
    expect(upgraded.grid!.byAspectRatio?.['16:9']?.marginPct).toBe(legacyGrid.marginPct);

    // Plates: flow default + orientation presets.
    expect(upgraded.plates?.length).toBe(legacy.plates?.length);
    for (const plate of upgraded.plates ?? []) {
      expect(plate.flow).toBeDefined();
      expect(plate.byAspectRatio?.['9:16']).toBeDefined();
      expect(plate.byAspectRatio?.['16:9']).toBeDefined();
    }

    // Components get responsive sizing hints.
    for (const component of upgraded.components ?? []) {
      expect(component.responsive).toBeDefined();
      expect(['hug', 'fill', 'fixed']).toContain(component.responsive!.sizing);
      expect(component.layers).toEqual(legacy.components!.find((c) => c.id === component.id)!.layers);
    }

    // Visual critic rubric + orientation headline budgets.
    expect(upgraded.visualCriticRubric?.length).toBeGreaterThanOrEqual(3);
    expect(upgraded.visualCriticRubric!.length).toBeLessThanOrEqual(5);
    expect(upgraded.copyRules?.maxHeadlineWordsByAspectRatio?.['9:16']).toBe(6);
    expect(upgraded.copyRules?.maxHeadlineWordsByAspectRatio?.['16:9']).toBe(10);
    // Legacy copy rules preserved.
    expect(upgraded.copyRules?.maxBodyChars).toBe(legacy.copyRules?.maxBodyChars);
    expect(upgraded.copyRules?.bannedPhrases).toEqual(legacy.copyRules?.bannedPhrases);
  });

  it('re-upgrading an upgraded skill is a deep-equal no-op (idempotent round-trip)', () => {
    const once = upgradeSkillToV21(legacy);
    const twice = upgradeSkillToV21(once);
    expect(JSON.stringify(twice)).toBe(JSON.stringify(once));
    expect(twice.skillVersion).toBe('2.1');
  });

  it('a fully-authored v2.1 skill round-trips with zero loss', () => {
    const v21 = upgradeSkillToV21({
      ...legacy,
      skillVersion: '2.1',
      visualCriticRubric: ['Rule A', 'Rule B', 'Rule C'],
      copyRules: {
        ...legacy.copyRules!,
        maxHeadlineWordsByAspectRatio: { '9:16': 5, '16:9': 9 },
      },
      grid: {
        ...legacyGrid,
        byAspectRatio: {
          '9:16': { columns: 2, marginPct: 8, bands: legacyGrid.bands },
          '16:9': { columns: legacyGrid.columns, marginPct: legacyGrid.marginPct, bands: legacyGrid.bands },
        },
      },
      components: (legacy.components ?? []).map((component) => ({
        ...component,
        responsive: { sizing: 'fixed' as const, widthPct: 38, minHeightPct: 16 },
      })),
      plates: (legacy.plates ?? []).map((plate) => ({
        ...plate,
        flow: 'heroBackdrop' as const,
        byAspectRatio: {
          '9:16': { headerAlign: 'left' as const, heroPlacement: 'belowHeader' as const, maxHeadlineWords: 5 },
          '16:9': { headerAlign: 'center' as const, heroPlacement: 'inline' as const, maxHeadlineWords: 9 },
        },
      })),
    }) as TasteSkillSpec;

    const roundTripped = upgradeSkillToV21(v21);
    expect(JSON.stringify(roundTripped)).toBe(JSON.stringify(v21));
    // Authored orientation fields survive untouched.
    expect(roundTripped.grid!.byAspectRatio?.['9:16']?.marginPct).toBe(8);
    expect(roundTripped.grid!.byAspectRatio?.['9:16']?.columns).toBe(2);
    expect(roundTripped.components?.[0].responsive).toEqual({ sizing: 'fixed', widthPct: 38, minHeightPct: 16 });
    expect(roundTripped.plates?.[0].byAspectRatio?.['9:16']?.headerAlign).toBe('left');
    expect(roundTripped.plates?.[0].flow).toBe('heroBackdrop');
    expect(roundTripped.visualCriticRubric).toEqual(['Rule A', 'Rule B', 'Rule C']);
    expect(roundTripped.copyRules?.maxHeadlineWordsByAspectRatio).toEqual({ '9:16': 5, '16:9': 9 });
  });

  it('gridValueForAspect resolves v2.1 overrides with v2.0 fallback', () => {
    const grid = {
      ...legacyGrid,
      byAspectRatio: {
        '9:16': { marginPct: 9, bands: { headerY: [7, 15] as [number, number], bodyY: [15, 85] as [number, number], footerY: [85, 93] as [number, number] } },
      },
    };
    const portrait = gridValueForAspect(grid, '9:16')!;
    expect(portrait.marginPct).toBe(9);
    expect(portrait.bands.headerY).toEqual([7, 15]);
    // Unspecified aspect falls back to the authored v2.0 values.
    const landscape = gridValueForAspect(grid, '16:9')!;
    expect(landscape.marginPct).toBe(legacyGrid.marginPct);
    expect(landscape.bands).toEqual(legacyGrid.bands);
    expect(gridValueForAspect(undefined, '16:9')).toBeUndefined();
  });

  it('adaptLegacyGridToPortrait clamps the band to ≤84% and columns to ≤2', () => {
    const wide = adaptLegacyGridToPortrait({ ...legacyGrid, marginPct: 2, columns: 6 });
    const portrait = wide['9:16']!;
    const band = 100 - (portrait.marginPct ?? 0) * 2;
    expect(band).toBeLessThanOrEqual(84);
    expect(portrait.columns).toBeLessThanOrEqual(2);
    expect(portrait.columns).toBeGreaterThanOrEqual(1);

    const alreadyTight = adaptLegacyGridToPortrait({ ...legacyGrid, marginPct: 20, columns: 1 });
    const tightBand = 100 - (alreadyTight['9:16']!.marginPct ?? 0) * 2;
    // ×1.75 of a 60% band = 105 → clamped to 84.
    expect(tightBand).toBeLessThanOrEqual(84);
    expect(alreadyTight['9:16']!.columns).toBe(1);
  });
});
