import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * v0.14.0 — Wave 1 Gate G3 (structural half): "Zero Canvas & Cut Freezes".
 *
 * Asserts the three structural mechanisms the gate depends on:
 *  1. WebGL context reused across mounts/project switches (module-level pool);
 *  2. PMREM environment bakes cached per reflectionKey (no re-bake per mount);
 *  3. Beat N+1 lookahead: the transport dispatches `m2m:prewarm-beat` 250 ms
 *     before a cut and the stage pre-builds groups + compiles before the cut.
 *
 * Timing halves of the gate (frame-0 < 16 ms, cut hitch < 4 ms, ≥ 55 fps)
 * need a real browser benchmark and are recorded in the phase report.
 */
const stageSrc = readFileSync('src/stage/three/ThreeVolumetricStage.tsx', 'utf8');
const storeSrc = readFileSync('src/store/studioStore.ts', 'utf8');
const materialsSrc = readFileSync('src/stage/three/materials3d.ts', 'utf8');

describe('Wave 1 · Gate G3 · pooled WebGL + PMREM + lookahead (structural)', () => {
  it('pools one WebGL context across mounts instead of creating/disposing per mount', () => {
    expect(stageSrc).toContain('let pooledGl: PooledGl | null = null;');
    // adopt-when-idle + keep-alive on cleanup (no unconditional renderer.dispose)
    expect(stageSrc).toMatch(/idlePooled\s*&&|const idlePooled =/);
    expect(stageSrc).toContain('keep the live context + compiled programs for the next mount');
    // creation only happens when there is no idle pooled context
    expect(stageSrc).toContain('new THREE.WebGLRenderer({');
  });

  it('caches PMREM bakes per reflectionKey and invalidates on context loss', () => {
    // Wave 3A §1.2: the bake cache moved into materials3d so Stage AND MP4
    // export share one (renderer, preset + bounce) entry — still one cache,
    // still no re-bake per mount, and the Stage keeps its acquireEnvRT seam.
    expect(materialsSrc).toContain('const pmremByRenderer = new WeakMap<THREE.WebGLRenderer, Map<string, THREE.WebGLRenderTarget>>();');
    expect(materialsSrc).toContain('export function acquireStudioEnvRT(');
    expect(materialsSrc).toContain('export function releaseStudioEnvRTs(');
    expect(stageSrc).toContain('function acquireEnvRT(');
    expect(stageSrc).toContain('function invalidatePmremCache(');
    // the only bake site is the shared cache (no direct PMREMGenerator in the Stage)
    expect((stageSrc.match(/new THREE\.PMREMGenerator\(/g) ?? []).length).toBe(0);
    expect((materialsSrc.match(/new THREE\.PMREMGenerator\(/g) ?? []).length).toBe(1);
    expect(stageSrc).toContain('acquireEnvRT(renderer, reflectionEnvKey(initialEnv, doc.background)');
    expect(stageSrc).toContain('acquireEnvRT(eng.renderer, reflectionKey, reflectionEnv, doc.background)');
    // context loss / pool replacement releases the cached render targets
    expect(stageSrc).toContain('releaseStudioEnvRTs(renderer)');
  });

  it('dispatches Beat N+1 prewarm 250 ms before the cut', () => {
    expect(storeSrc).toContain('const PREWARM_LEAD_SEC = 0.25;');
    expect(storeSrc).toContain("window.dispatchEvent(new CustomEvent('m2m:prewarm-beat'");
    expect(storeSrc).toMatch(/remaining <= PREWARM_LEAD_SEC/);
    // scrub/pause re-arm the lookahead
    expect(storeSrc).toContain('prewarmTargetId = null; // G3: a scrub re-enters the lookahead window fresh');
    expect(storeSrc).toContain('if (!playing) prewarmTargetId = null;');
  });

  it('stage pre-builds the next beat, preloads GLBs and compiles before the cut', () => {
    expect(stageSrc).toContain("window.addEventListener('m2m:prewarm-beat', onPrewarm)");
    // v0.15.03: prewarm entries carry poolable so retired groups feed the
    // cross-beat procedural pool instead of being disposed.
    expect(stageSrc).toContain('eng.prewarmCache.set(layer.id, { sig, group: built, poolable: true });');
    expect(stageSrc).toContain('eng.renderer.compile(eng.fgScene, eng.fgCamera);');
    expect(stageSrc).toContain('void preloadUserGlb(rawLayer.glbDataUrl)');
    // the cut consumes pre-built groups on a signature match
    expect(stageSrc).toMatch(/const prewarm = eng\.prewarmCache\.get\(layer\.id\);[\s\S]{0,200}built = prewarm\.group;/);
  });
});
