/**
 * Phase 1 (v0.13) — Skill v2.1 adapter (proposal 4.1, additive).
 *
 * v2.1 is strictly additive: `skillVersion: "2.1"` adds orientation-aware
 * grids (`grid.byAspectRatio`), per-plate `flow` + orientation overrides,
 * component `responsive{}` sizing, `visualCriticRubric` and
 * `copyRules.maxHeadlineWordsByAspectRatio`. Everything a v2.0 package
 * declared remains valid — legacy v2.0 skills get an auto-orientation
 * adapter (portrait band ×1.75 clamped ≤84%, ≤2 portrait columns).
 */
import type {
  SkillGridSpec,
  SkillPlateSpec,
  SkillComponentRecipe,
  TasteSkillSpec,
} from '../marketplace/tasteSkillTypes';

/** The two skill package versions (proposal 4.1). */
export type TasteSkillVersion = '2.0' | '2.1';

const V21: TasteSkillVersion = '2.1';
const PORTRAIT = '9:16';
const LANDSCAPE = '16:9';
/** Legacy single-grid → portrait content band ×1.75, clamped ≤84%. */
const LEGACY_BAND_FACTOR = 1.75;
const LEGACY_BAND_MAX = 84;
/** Portrait headline budgets when the package doesn't declare its own. */
const PORTRAIT_HEADLINE_WORDS = 6;
const LANDSCAPE_HEADLINE_WORDS = 10;

/** Resolve effective grid settings for an aspect (v2.1 override → v2.0 fallback). */
export function gridValueForAspect(
  spec: SkillGridSpec | undefined,
  aspectRatio: string,
): Pick<SkillGridSpec, 'marginPct' | 'bands'> | undefined {
  if (!spec) return undefined;
  const perAspect = spec.byAspectRatio?.[aspectRatio as keyof NonNullable<SkillGridSpec['byAspectRatio']>];
  return {
    marginPct: perAspect?.marginPct ?? spec.marginPct,
    bands: perAspect?.bands ?? spec.bands,
  };
}

/**
 * Legacy single-grid → portrait multi-column layout: portrait content band =
 * min(84%, landscape band × 1.75), ≤2 columns (proposal 4.1 adapter).
 */
export function adaptLegacyGridToPortrait(grid: SkillGridSpec): NonNullable<SkillGridSpec['byAspectRatio']> {
  const landscapeBand = 100 - grid.marginPct * 2;
  const portraitBand = Math.min(LEGACY_BAND_MAX, Math.round(landscapeBand * LEGACY_BAND_FACTOR * 10) / 10);
  const portraitMarginPct = Math.round(((100 - portraitBand) / 2) * 10) / 10;
  const portraitColumns = Math.max(1, Math.min(2, grid.columns));
  return {
    [PORTRAIT]: {
      columns: portraitColumns,
      marginPct: portraitMarginPct,
      gutterPct: grid.gutterPct,
      columnStartsPct: grid.columnStartsPct,
      spanWidthsPct: grid.spanWidthsPct,
      bands: grid.bands,
    },
    [LANDSCAPE]: {
      columns: grid.columns,
      marginPct: grid.marginPct,
      gutterPct: grid.gutterPct,
      columnStartsPct: grid.columnStartsPct,
      spanWidthsPct: grid.spanWidthsPct,
      bands: grid.bands,
    },
  };
}

/**
 * Upgrade a raw (v2.0 or v2.1) skill package to v2.1. Pure, deterministic,
 * idempotent — re-running on an upgraded skill returns it unchanged.
 */
export function upgradeSkillToV21(raw: unknown): TasteSkillSpec {
  const base = (raw ?? {}) as Partial<TasteSkillSpec> & Record<string, unknown>;

  const grid: SkillGridSpec | undefined = base.grid
    ? base.grid.byAspectRatio?.[PORTRAIT]
      ? base.grid // already orientation-aware — unchanged (idempotent)
      : { ...base.grid, byAspectRatio: adaptLegacyGridToPortrait(base.grid) }
    : undefined;

  const plates: SkillPlateSpec[] | undefined = base.plates?.map((plate) => ({
    ...plate,
    flow: plate.flow ?? 'column',
    byAspectRatio: plate.byAspectRatio ?? { [PORTRAIT]: {}, [LANDSCAPE]: {} },
  }));

  const components: SkillComponentRecipe[] | undefined = base.components?.map((component) => ({
    ...component,
    responsive: component.responsive ?? { sizing: 'fill' as const },
  }));

  const copyRules = base.copyRules
    ? {
        ...base.copyRules,
        maxHeadlineWordsByAspectRatio: {
          [PORTRAIT]: PORTRAIT_HEADLINE_WORDS,
          [LANDSCAPE]: LANDSCAPE_HEADLINE_WORDS,
          ...base.copyRules.maxHeadlineWordsByAspectRatio,
        },
      }
    : undefined;

  const visualCriticRubric =
    base.visualCriticRubric ??
    [
      'Grid margins respected — no reading text enters the skill margins.',
      'Headlines fit their column with no mid-word breaks.',
      'Global chrome (folio/telemetry) never overlaps beat text.',
      'Reading text keeps ≥4.5:1 contrast against its backdrop.',
    ];

  return {
    ...(base as TasteSkillSpec),
    skillVersion: V21,
    ...(grid ? { grid } : {}),
    ...(plates ? { plates } : {}),
    ...(components ? { components } : {}),
    ...(copyRules ? { copyRules } : {}),
    visualCriticRubric,
  };
}
