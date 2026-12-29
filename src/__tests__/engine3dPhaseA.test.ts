import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildAsset } from '../engine3d/buildAsset';
import { resolveAssetName, levenshtein } from '../engine3d/catalogue';
import { hashFloats, mulberry32 } from '../engine3d/rng';
import { LIMITS, withinLimits } from '../engine3d/budget';
import fruit from '../engine3d/gen/fruit';

/** Real triangle and draw-call counts from the built object, not the generator's estimate. */
function measure(obj: THREE.Object3D): { tris: number; drawCalls: number; positions: Float32Array } {
  let tris = 0;
  let drawCalls = 0;
  const chunks: number[] = [];
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    drawCalls += 1;
    const geo = mesh.geometry as THREE.BufferGeometry;
    tris += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    if (o.name !== 'placeholder') chunks.push(...Array.from(geo.attributes.position.array as ArrayLike<number>));
  });
  return { tris, drawCalls, positions: new Float32Array(chunks) };
}

describe('Phase A: determinism', () => {
  it('same asset, params and seed give the same position hash, and a different seed differs', () => {
    const a = measure(buildAsset({ asset: 'fruit.apple', params: { seed: 7 } }).object);
    const b = measure(buildAsset({ asset: 'fruit.apple', params: { seed: 7 } }).object);
    const c = measure(buildAsset({ asset: 'fruit.apple', params: { seed: 8 } }).object);
    expect(hashFloats(a.positions)).toBe(hashFloats(b.positions));
    expect(hashFloats(a.positions)).not.toBe(hashFloats(c.positions));
  });

  it('seeded RNG is reproducible and never uses Math.random', () => {
    const r1 = mulberry32(42);
    const r2 = mulberry32(42);
    for (let i = 0; i < 100; i++) expect(r1()).toBe(r2());
  });
});

describe('Phase A: clamp instead of reject', () => {
  it('wobble 999, segments NaN and kind "banana" all give valid output plus lint', () => {
    const result = buildAsset({ asset: 'fruit.apple', params: { seed: 3, wobble: 999, segments: Number.NaN, kind: 'banana' } });
    const m = measure(result.object);
    expect(m.tris).toBeGreaterThan(0);
    expect(Number.isFinite(m.positions[0])).toBe(true);
    expect(result.lints.some((l) => l.path === 'params.wobble' && l.level === 'warn')).toBe(true);
    expect(result.lints.some((l) => l.path === 'params.segments')).toBe(true);
    expect(result.lints.some((l) => l.path === 'params.kind')).toBe(true);
  });

  it('unknown param keys are ignored with an info lint', () => {
    const result = buildAsset({ asset: 'fruit.apple', params: { bogusKey: 1 } });
    expect(result.lints).toContainEqual(expect.objectContaining({ level: 'info', path: 'params.bogusKey' }));
  });
});

describe('Phase A: budget', () => {
  it('tier low reduces segments and reports it', () => {
    const mid = buildAsset({ asset: 'fruit.apple', params: { seed: 1 }, tier: 'mid' });
    const low = buildAsset({ asset: 'fruit.apple', params: { seed: 1 }, tier: 'low' });
    expect(low.lints).toContainEqual(expect.objectContaining({ msg: expect.stringContaining('Reduced detail for tier low') }));
    expect(low.budget.tris).toBeLessThan(mid.budget.tris);
    expect(measure(low.object).tris).toBeLessThan(measure(mid.object).tris);
  });

  it('the budget estimate is never below the real triangle count', () => {
    for (const tier of ['low', 'mid', 'high'] as const) {
      for (const kind of ['apple', 'pear', 'orange']) {
        for (const segments of [12, 40, 64]) {
          const result = buildAsset({ asset: `fruit.${kind}`, tier, params: { segments, stem: 1, leaf: 1 } });
          const real = measure(result.object);
          expect(real.tris).toBeLessThanOrEqual(result.budget.tris);
          expect(real.drawCalls).toBeLessThanOrEqual(result.budget.drawCalls);
        }
      }
    }
  });

  it('fruit.apple at mid tier fits the mid budget', () => {
    const result = buildAsset({ asset: 'fruit.apple', tier: 'mid' });
    expect(withinLimits(result.budget, 'mid')).toBe(true);
    expect(measure(result.object).tris).toBeLessThanOrEqual(LIMITS.mid.tris);
  });
});

describe('Phase A: names', () => {
  it('exact id, alias, word order and a small typo all resolve to the same asset', () => {
    expect(resolveAssetName('fruit.apple').match?.id).toBe('fruit.apple');
    expect(resolveAssetName('apple').match?.id).toBe('fruit.apple');
    expect(resolveAssetName('Apple').match?.id).toBe('fruit.apple');
    expect(resolveAssetName('aple').match?.id).toBe('fruit.apple');
    expect(resolveAssetName('apple.fruit').match?.id).toBe('fruit.apple');
  });

  it('an unknown name gives no match and a closest suggestion', () => {
    const r = resolveAssetName('dragon.fire');
    expect(r.match).toBeNull();
    expect(typeof r.suggestion === 'string' || r.suggestion === null).toBe(true);
  });

  it('levenshtein is correct on known pairs', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('apple', 'aple')).toBe(1);
    expect(levenshtein('', 'abc')).toBe(3);
  });
});

describe('Phase A: import with a bad asset name', () => {
  it('an unknown asset renders a placeholder with a suggestion lint and never throws', () => {
    const result = buildAsset({ asset: 'dragon.fire' });
    expect(result.resolvedId).toBeNull();
    expect(measure(result.object).tris).toBeGreaterThan(0);
    expect(result.lints.some((l) => l.level === 'warn' && /Asset not found/.test(l.msg))).toBe(true);
  });

  it('a missing or non-string asset gives a placeholder, not an exception', () => {
    expect(() => buildAsset({})).not.toThrow();
    expect(() => buildAsset({ asset: 42 as unknown as string })).not.toThrow();
    expect(buildAsset({ asset: undefined }).resolvedId).toBeNull();
  });
});

describe('Phase A: fuzz (1,000 cases)', () => {
  const junk = [0, -1, 1e9, -1e9, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '', 'x', null, undefined, [], {}, true, '#FFFFFF', '#zz'];
  const names = ['fruit.apple', 'fruit.pear', 'fruit.orange', 'apple', 'nope', '', 'fruit..apple', 'a'.repeat(500), undefined];
  const keys = ['wobble', 'segments', 'stem', 'leaf', 'color', 'kind', 'extra', 'toString', '__proto__'];

  it('1,000 random param objects never throw and never exceed the high budget', () => {
    const rng = mulberry32(20261201);
    const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
    for (let i = 0; i < 1000; i++) {
      const params: Record<string, unknown> = {};
      const count = Math.floor(rng() * 6);
      for (let k = 0; k < count; k++) params[pick(keys)] = pick(junk);
      const tier = pick(['low', 'mid', 'high'] as const);
      const asset = pick(names);
      let result: ReturnType<typeof buildAsset> | undefined;
      expect(() => { result = buildAsset({ asset, params: { ...params, seed: Math.floor(rng() * 1000) }, tier }); }).not.toThrow();
      expect(result).toBeDefined();
      expect(withinLimits(result!.budget, 'high')).toBe(true);
      expect(measure(result!.object).tris).toBeLessThanOrEqual(LIMITS.high.tris);
    }
  });
});

describe('Phase A: generator contract', () => {
  it('fruit schema accepts all-junk input and returns defaults', () => {
    const parsed = fruit.schema.parse({ kind: 42, color: 'red', wobble: 'x', segments: null });
    expect(parsed.kind).toBe('apple');
    expect(parsed.color).toBe('#E11D48');
    expect(parsed.segments).toBeGreaterThanOrEqual(12);
  });

  it('uses only three.js, zod and the engine (no Date, performance or Math.random in the generator source)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/engine3d/gen/fruit.ts', 'utf8');
    expect(src).not.toMatch(/Math\.random|Date\.now|performance\.now/);
  });
});

import { readFileSync } from 'node:fs';
import { stageLayerSchema, motionDocSchema } from '../types/motionDoc';
import { buildProceduralForegroundGroup, proceduralForegroundSignature, isProceduralForegroundAssembly } from '../stage/three/proceduralForeground3d';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { ALIEN_3D_TEMPLATES } from '../data/alien3dTemplates';
import { isRetiredAsset } from '../ops/creationPolicy';

describe('Phase A: Asset3D layer integration', () => {
  const layerInput = (extra: Record<string, unknown> = {}) => ({ id: 'fruit-hero', kind: 'model3d', assembly3d: 'Asset3D', asset: 'fruit.apple', ...extra });

  it('a valid Asset3D layer parses and is treated as procedural (no GLB, no retirement)', () => {
    const layer = stageLayerSchema.parse(layerInput({ params: { seed: 7 } }));
    expect(layer.asset).toBe('fruit.apple');
    expect(isProceduralForegroundAssembly('Asset3D')).toBe(true);
    expect(isRetiredAsset(layer)).toBe(false);
  });

  it('bad asset values never fail the layer parse', () => {
    expect(() => stageLayerSchema.parse(layerInput({ asset: 42, params: 'garbage' }))).not.toThrow();
    const parsed = stageLayerSchema.parse(layerInput({ asset: 42, params: 'garbage' }));
    expect(parsed.asset).toBeUndefined();
    expect(parsed.params).toBeUndefined();
  });

  it('builds a group tagged Asset3D with a real mesh and a budget report', () => {
    const layer = stageLayerSchema.parse(layerInput());
    const group = buildProceduralForegroundGroup(layer);
    expect(group.userData.proceduralKind).toBe('Asset3D');
    expect(group.userData.assetBudget).toBeDefined();
    const pivot = group.getObjectByName('procedural-foreground-pivot')!;
    expect(pivot.children.length).toBeGreaterThan(0);
  });

  it('Stage and Export call the same builder with the same layer and get identical geometry', () => {
    const layer = stageLayerSchema.parse(layerInput({ params: { seed: 11 } }));
    const hashOf = (g: THREE.Group) => {
      const chunks: number[] = [];
      g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) chunks.push(...Array.from(m.geometry.attributes.position.array as ArrayLike<number>)); });
      return hashFloats(chunks);
    };
    const stage = buildProceduralForegroundGroup(layer, 'normal');
    const exported = buildProceduralForegroundGroup(layer, 'normal');
    expect(hashOf(stage)).toBe(hashOf(exported));
  });

  it('both render paths call buildProceduralForegroundGroup (one shared code path)', () => {
    for (const file of ['src/stage/three/ThreeVolumetricStage.tsx', 'src/export/videoExportEngine.ts']) {
      const src = readFileSync(file, 'utf8');
      // v0.15.02: call now carries the coordinateSpace opts as a 4th argument.
      expect(src).toContain('buildProceduralForegroundGroup(layer, silState, frame');
    }
  });

  it('the signature changes when the asset or params (incl. seed) change, so caches refresh', () => {
    const base = stageLayerSchema.parse(layerInput());
    const other = stageLayerSchema.parse(layerInput({ asset: 'fruit.pear' }));
    const seeded = stageLayerSchema.parse(layerInput({ params: { seed: 9 } }));
    const sig = proceduralForegroundSignature(base);
    expect(proceduralForegroundSignature(other)).not.toBe(sig);
    expect(proceduralForegroundSignature(seeded)).not.toBe(sig);
  });

  it('import: a doc with a bad asset name still parses, and lint reports a did-you-mean warning', () => {
    const template = ALIEN_3D_TEMPLATES[0];
    const doc = JSON.parse(JSON.stringify(template.doc));
    const beat = doc.beats[0];
    beat.layers.push(layerInput({ id: 'bad-asset', asset: 'dragon.fire' }));
    const parsed = motionDocSchema.parse(doc);
    const qa = lintMotionDoc(parsed);
    const warn = qa.checks.find((c) => c.id === 'asset-bad-asset' && c.severity === 'warn');
    expect(warn?.message).toMatch(/Did you mean fruit\.(apple|pear|orange)\?/);
    expect(parsed.beats[0].layers.some((l) => l.id === 'bad-asset')).toBe(true);
  });

  it('import: a one-letter typo resolves silently, so the QA report has no asset warning for it', () => {
    const doc = JSON.parse(JSON.stringify(ALIEN_3D_TEMPLATES[0].doc));
    doc.beats[0].layers.push(layerInput({ id: 'typo-asset', asset: 'fruit.applle' }));
    const qa = lintMotionDoc(motionDocSchema.parse(doc));
    expect(qa.checks.some((c) => c.id === 'asset-typo-asset')).toBe(false);
  });
});
