import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyStudioEdit } from '../ai/studioEdits';
import { buildCoDirectorSystemPrompt, serializeDocForAi } from '../ai/coDirectorBrain';
import { buildMotionStageSystemPrompt } from '../openui/motionStageLibrary';
import { beatNodeSchema, motionDocSchema, stageLayerSchema, type BeatNode, type MotionDoc } from '../types/motionDoc';
import {
  ADVANCED_FIELDS,
  collectOverridePills,
  defaultCamera2dStop,
  getPath,
  setPath,
  validateScopedJson,
  type AdvancedFieldSpec,
} from '../inspector/AdvancedEngineSection';

/**
 * v0.12.12 Part 3 acceptance: Agent↔UI Engine Parity.
 *
 * The real torture-benchmark fixture (same file the Tier 3 verification
 * suite uses) is the ground truth — every promise the agent prompt makes
 * must be executable against this document, and every Inspector advanced
 * field must exist in the canonical Zod schemas (schema-driven, not
 * hard-coded to one document shape).
 */

const FIXTURE = resolve(process.cwd(), 'src/__tests__/fixtures/m2m-v01211-ultra-torture-nowasm-9x16.json');

function parseFixtureDoc(): MotionDoc {
  return motionDocSchema.parse(JSON.parse(readFileSync(FIXTURE, 'utf8')));
}

const fixtureProject = () =>
  ({
    doc: parseFixtureDoc(),
    rail: [],
    opLog: [],
    aiFlightLog: [],
    intentLedger: { goal: '', beats: [], decisions: [], openQuestions: [], updatedAt: 0 },
  }) as unknown as Parameters<typeof buildCoDirectorSystemPrompt>[0]['project'];

describe('v0.12.12 · patchDocument (document root via one op)', () => {
  it('patches root fields through the canonical parse and keeps beats intact', () => {
    const doc = parseFixtureDoc();
    const beatIds = doc.beats.map((beat) => beat.id);
    const next = applyStudioEdit(doc, {
      targetIds: [],
      operation: 'patchDocument',
      options: { patch: { renderMode: '2.5dSpatial', foregroundSplitZ: 200, motionBlur: { enabled: true, shutterAngleDeg: 90 } } },
    });
    expect(next.renderMode).toBe('2.5dSpatial');
    expect(next.foregroundSplitZ).toBe(200);
    expect(next.motionBlur?.enabled).toBe(true);
    expect(next.motionBlur?.shutterAngleDeg).toBe(90);
    expect(next.motionBlur?.samples).toBe(doc.motionBlur?.samples);
    expect(next.beats.map((beat) => beat.id)).toEqual(beatIds);
    expect(motionDocSchema.parse(next).renderMode).toBe('2.5dSpatial');
  });

  it('deep-patches nested root objects (background) without dropping siblings', () => {
    const doc = parseFixtureDoc();
    const next = applyStudioEdit(doc, {
      targetIds: [],
      operation: 'patchDocument',
      options: { patch: { background: { envPreset: 'darkNeon', lightingRig: 'neonEdge' } } },
    });
    expect(next.background.envPreset).toBe('darkNeon');
    expect(next.background.lightingRig).toBe('neonEdge');
    expect(next.background.family).toBe(doc.background.family);
    expect(next.background.postFx?.ssao).toBe(doc.background.postFx?.ssao);
  });

  it('refuses invalid root values and never mutates beats', () => {
    const doc = parseFixtureDoc();
    expect(() => applyStudioEdit(doc, { targetIds: [], operation: 'patchDocument', options: { patch: { renderMode: 'nope' } } })).toThrow();
    expect(() => applyStudioEdit(doc, { targetIds: [], operation: 'patchDocument', options: { patch: { foregroundSplitZ: 9999 } } })).toThrow();
    expect(doc.renderMode).toBe('hybridCinema');
    const beatsAttempt = applyStudioEdit(doc, { targetIds: [], operation: 'patchDocument', options: { patch: { beats: [] } } });
    expect(beatsAttempt.beats.length).toBe(doc.beats.length);
  });
});

describe('v0.12.12 · upsertDefinition (component/thing/rig replace-or-insert)', () => {
  it('upserts a thing definition by id through thingDefinitionSchema', () => {
    const doc = parseFixtureDoc();
    const original = doc.thingDefinitions?.[0];
    expect(original?.id).toBe('orbital-prism-blade');
    const next = applyStudioEdit(doc, {
      targetIds: [],
      operation: 'upsertDefinition',
      options: { definitionType: 'thing', definition: { ...original, name: 'Renamed Prism Blade' } },
    });
    expect(next.thingDefinitions).toHaveLength(1);
    expect(next.thingDefinitions?.[0].name).toBe('Renamed Prism Blade');
    expect(motionDocSchema.parse(next).thingDefinitions?.[0].name).toBe('Renamed Prism Blade');
  });

  it('rejects unknown definition types and malformed definitions', () => {
    const doc = parseFixtureDoc();
    expect(() => applyStudioEdit(doc, { targetIds: [], operation: 'upsertDefinition', options: { definitionType: 'widget', definition: { id: 'x' } } })).toThrow();
    expect(() => applyStudioEdit(doc, { targetIds: [], operation: 'upsertDefinition', options: { definitionType: 'thing', definition: { nope: true } } })).toThrow();
  });
});

describe('v0.12.12 · Agent read scope sees everything patchDocument can touch', () => {
  it('serializeDocForAi exposes renderMode, dimensionProfile, foregroundSplitZ, motionBlur, definitions and globals', () => {
    const doc = parseFixtureDoc();
    const serialized = serializeDocForAi(doc);
    expect(serialized.renderMode).toBe(doc.renderMode);
    expect(serialized.dimensionProfile).toBe('2d+3d');
    expect(serialized.foregroundSplitZ).toBe(15);
    expect((serialized.motionBlur as { enabled?: boolean })?.enabled).toBe(true);
    expect(Array.isArray(serialized.globalLayers)).toBe(true);
    expect((serialized.globalLayers as unknown[]).length).toBe(5);
    expect(Array.isArray(serialized.componentDefinitions)).toBe(true);
    expect((serialized.componentDefinitions as Array<{ id: string }>).length).toBe(2);
    expect(Array.isArray(serialized.rigDefinitions)).toBe(true);
    expect((serialized.rigDefinitions as unknown[]).length).toBe(1);
    expect(Array.isArray(serialized.thingDefinitions)).toBe(true);
    expect((serialized.thingDefinitions as Array<{ id: string }>).some((def) => def.id === 'orbital-prism-blade')).toBe(true);
  });

  it('both agent prompts document patchDocument / upsertDefinition / global layer ops', () => {
    const coDirector = buildCoDirectorSystemPrompt({ project: fixtureProject(), selectedBeatId: null, selectedLayerId: null });
    expect(coDirector).toContain('DOCUMENT ROOT');
    expect(coDirector).toContain('patchDocument');
    expect(coDirector).toContain('upsertDefinition');
    expect(coDirector).toContain('__global__');
    const motionStage = buildMotionStageSystemPrompt({
      editMode: true,
      currentOpenUiProgram: '',
      lockedSummary: [],
    });
    expect(motionStage).toContain('DOCUMENT ROOT');
    expect(motionStage).toContain('patchDocument');
    expect(motionStage).toContain('upsertDefinition');
  });
});

/* ------------------------------------------------------------------ */
/* Inspector advanced fields are schema-driven                         */
/* ------------------------------------------------------------------ */

/** Parents that are optional objects with required children — seed before setPath. */
const PARENT_SEEDS: Record<string, Record<string, unknown>> = {
  motionSignature: { entrance: 'riseIn', easing: 'expoOut', transitionOut: 'blurCrossfade' },
  motionBlur: { enabled: true, shutterAngleDeg: 180 },
  backgroundOverride: { enabled: true, family: 'solid' },
  cursorFollowZoom: { enabled: true, amount: 0.2 },
  postFx: {},
};

function sampleFor(spec: AdvancedFieldSpec): unknown {
  if (spec.type === 'checkbox') return true;
  if (spec.type === 'select') return spec.options?.[0];
  if (spec.type === 'text') return 'sample';
  const min = spec.min ?? 0;
  const max = spec.max ?? 1;
  const mid = (min + max) / 2;
  // v0.17 (PR5): integer-step fields (e.g. celConfig.bands 2..5 step 1) must
  // sample integers — the schema rejects float band counts.
  const sampled = spec.step !== undefined && Number.isInteger(spec.step) && spec.step >= 1 ? Math.round(mid) : mid;
  return Math.round(sampled * 100) / 100;
}

function seedParent(scope: Record<string, unknown>, path: string[]): Record<string, unknown> {
  const rootKey = path[0];
  if (path.length > 1 && (scope[rootKey] === undefined || scope[rootKey] === null) && PARENT_SEEDS[rootKey]) {
    return setPath(scope, [rootKey], PARENT_SEEDS[rootKey]);
  }
  return scope;
}

describe('v0.12.12 · AdvancedEngineSection fields validate against canonical schemas', () => {
  it('every ADVANCED_FIELDS path exists and accepts its sample through the real Zod schema', () => {
    const doc = parseFixtureDoc();
    const beat = doc.beats[0];
    const layer = beat.layers[0];
    for (const [tab, specs] of Object.entries(ADVANCED_FIELDS)) {
      for (const spec of specs) {
        const scopeName = `${tab}:${spec.scope}:${spec.path.join('.')}`;
        if (spec.scope === 'doc') {
          const seeded = seedParent(doc as unknown as Record<string, unknown>, spec.path);
          const patched = setPath(seeded, spec.path, sampleFor(spec));
          const result = motionDocSchema.safeParse(patched);
          expect(result.success, `${scopeName} → ${result.success ? '' : JSON.stringify(result.error?.issues?.slice(0, 2))}`).toBe(true);
        } else if (spec.scope === 'beat') {
          const seeded = seedParent(beat as unknown as Record<string, unknown>, spec.path);
          const patched = setPath(seeded, spec.path, sampleFor(spec));
          const result = beatNodeSchema.safeParse(patched);
          expect(result.success, `${scopeName} → ${result.success ? '' : JSON.stringify(result.error?.issues?.slice(0, 2))}`).toBe(true);
        } else {
          const seeded = seedParent(layer as unknown as Record<string, unknown>, spec.path);
          const patched = setPath(seeded, spec.path, sampleFor(spec));
          const result = stageLayerSchema.safeParse(patched);
          expect(result.success, `${scopeName} → ${result.success ? '' : JSON.stringify(result.error?.issues?.slice(0, 2))}`).toBe(true);
        }
      }
    }
  });

  it('getPath/setPath round-trip without mutating the source', () => {
    const doc = parseFixtureDoc();
    const next = setPath(doc, ['renderMode'], '2dMinimal');
    expect(getPath(next, ['renderMode'])).toBe('2dMinimal');
    expect(doc.renderMode).toBe('hybridCinema');
    expect(getPath(next, ['background', 'family'])).toBe(doc.background.family);
    expect(getPath(next, ['missing', 'deep'])).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* Override pills reflect the real fixture                             */
/* ------------------------------------------------------------------ */

describe('v0.12.12 · override pills track document/beat engine state', () => {
  it('pill list mirrors fixture document + selected beat', () => {
    const doc = parseFixtureDoc();
    const b1 = doc.beats[0];
    const b1Pills = collectOverridePills(doc, b1);
    expect(b1Pills).toContain('hybridCinema');
    expect(b1Pills).toContain('profile 2d+3d');
    expect(b1Pills).toContain('floor shadowCatcher');
    expect(b1Pills).toContain('splitZ 15');
    expect(b1Pills).toContain('2dPath 4');
    expect(b1Pills).toContain('globals 5');
    expect(b1Pills).toContain(`defs ${2 + 1 + 1}`);
    const b4 = doc.beats.find((beat) => beat.camera.cursorFollowZoom?.enabled);
    expect(b4, 'fixture must contain a cursor-follow beat').toBeTruthy();
    expect(collectOverridePills(doc, b4)).toContain('cursorZoom');
    expect(collectOverridePills(doc, b4)).not.toContain('2dPath 4');
    const staticPill = collectOverridePills(doc, doc.beats.find((beat) => beat.camera.move !== 'static'));
    expect(staticPill.length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* Raw JSON Inspector validation (same canonical schemas)              */
/* ------------------------------------------------------------------ */

describe('v0.12.12 · Raw JSON Inspector validates scoped JSON', () => {
  it('accepts valid document/beat/layer JSON through the canonical schemas', () => {
    const doc = parseFixtureDoc();
    expect(validateScopedJson('document', JSON.stringify(doc)).ok).toBe(true);
    expect(validateScopedJson('beat', JSON.stringify(doc.beats[0])).ok).toBe(true);
    expect(validateScopedJson('layer', JSON.stringify(doc.beats[0].layers[0])).ok).toBe(true);
  });

  it('rejects malformed JSON and scope mismatches with a readable error', () => {
    const doc = parseFixtureDoc();
    const bad = validateScopedJson('document', '{not json');
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('Invalid JSON');
    // A beat is not a document.
    const mismatch = validateScopedJson('document', JSON.stringify(doc.beats[0]));
    expect(mismatch.ok).toBe(false);
    expect(mismatch.error).toBeTruthy();
    const notObject = validateScopedJson('beat', '[1,2,3]');
    expect(notObject.ok).toBe(false);
    // An invalid enum value is caught by the schema, not silently accepted.
    const badEnum = validateScopedJson('document', JSON.stringify({ ...doc, renderMode: 'vhs' }));
    expect(badEnum.ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* camera2dPath editor (2..8 stops)                                    */
/* ------------------------------------------------------------------ */

describe('v0.12.12 · camera2dPath editor bounds', () => {
  it('adds stops within the 2..8 schema window', () => {
    const doc = parseFixtureDoc();
    const beat = doc.beats[0];
    expect(beat.camera.camera2dPath?.length).toBe(4);
    const withFifth = [...(beat.camera.camera2dPath ?? []), defaultCamera2dStop(0.5)] as BeatNode['camera']['camera2dPath'];
    expect(() => beatNodeSchema.parse({ ...beat, camera: { ...beat.camera, camera2dPath: withFifth } })).not.toThrow();
    const tooMany = Array.from({ length: 9 }, (_, index) => defaultCamera2dStop(index / 8)) as BeatNode['camera']['camera2dPath'];
    expect(() => beatNodeSchema.parse({ ...beat, camera: { ...beat.camera, camera2dPath: tooMany } })).toThrow();
    const single = [defaultCamera2dStop(0)] as BeatNode['camera']['camera2dPath'];
    expect(() => beatNodeSchema.parse({ ...beat, camera: { ...beat.camera, camera2dPath: single } })).toThrow();
    // Clearing (undefined) is valid — static moves take over.
    expect(() => beatNodeSchema.parse({ ...beat, camera: { ...beat.camera, camera2dPath: undefined } })).not.toThrow();
  });

  it('default stops are schema-valid', () => {
    const stop = defaultCamera2dStop(0.35);
    const doc = parseFixtureDoc();
    const beat = doc.beats[0];
    const parsed = beatNodeSchema.parse({ ...beat, camera: { ...beat.camera, camera2dPath: [stop, defaultCamera2dStop(1)] } });
    expect(parsed.camera.camera2dPath?.[0].atPct).toBe(0.35);
    expect(parsed.camera.camera2dPath?.[0].easing).toBe('easeInOut');
  });
});

/* ------------------------------------------------------------------ */
/* Layer ops target persistent global IDs (no scope flag needed)       */
/* ------------------------------------------------------------------ */

describe('v0.12.12 · global layer ops resolve through findLayer', () => {
  it('patchLayer edits a persistent global-layer id in place', () => {
    const doc = parseFixtureDoc();
    const global = doc.globalLayers?.[0];
    expect(global).toBeTruthy();
    const next = applyStudioEdit(doc, {
      operation: 'patchLayer',
      targetIds: [global!.id],
      options: { patch: { x: 42 } },
    });
    const patched = next.globalLayers?.find((layer) => layer.id === global!.id);
    expect(patched?.x).toBe(42);
    expect(next.globalLayers).toHaveLength(doc.globalLayers?.length);
    expect(() => motionDocSchema.parse(next)).not.toThrow();
  });
});

/* ------------------------------------------------------------------ */
/* Mobile CSS guard                                                    */
/* ------------------------------------------------------------------ */

describe('v0.12.12 · advanced inspector stays within 520px viewports', () => {
  it('shell.css ships the <=520px stacking rules for advanced rows', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/design/shell.css'), 'utf8');
    expect(css).toContain('@media (max-width: 520px)');
    expect(css).toContain('.m2m-adv-row');
    expect(css).toContain('.m2m-adv-stop');
    expect(css).toContain('max-width: 100%');
  });
});
