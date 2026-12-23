/**
 * v0.14.12 — Hardening & Diagnostics Parity + the four live-WebGL2 addendum bugs.
 *
 * Original proposal (Workstreams 1–3):
 *  1. `loft()` 3D-ring tuple evaluation (§3.2b) — equal-length rings, any axis.
 *  2. `ParametricScript3D` compile failures reach `diagnostics.scriptErrors`,
 *     `diagnostics.warnings`, a `renderDiagnostics` `parametric_compile`
 *     warning and `opLog[].qaScoreAfter` (never a clean 100 on a broken doc).
 *  3. Project switch disposes the previous project's GPU resources.
 *
 * ADDENDUM (4 live mobile WebGL2 bugs, reproduced after the script compiled):
 *  A1. `mediump` precision overflow on procedural brushed metal.
 *  A2. `mat("glass")` / `pbr.transmission` / node `opacity` schema + material
 *      path (the `<= 0.25` gem fast-path vs `> 0.25` hero-glass pass).
 *  A3. `glbNodeOverrides[].explode` on `group(...)` container nodes.
 *  A4. `lagSec` preserved on `camera.splineStops[].focusTarget`/`lookAtTarget`.
 */
import fs from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';

import { parseParametricScript } from '../parametric/parse';
import { evalScript, type EvalResult } from '../parametric/eval';
import { buildParametricGroup, compileParametric } from '../parametric/sceneBridge';
import {
  clearParametricResults,
  collectParametricDiagnostics,
  recordParametricResult,
} from '../parametric/scriptDiagnostics';
import { buildProjectJsonExport, importProjectJson } from '../export/projectJson';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { createBlankProjectRecord } from '../data/starterProjects';
import {
  cameraStopSchema,
  m2mProjectExportSchema,
  pbrOverridesSchema,
  renderDiagnosticEntrySchema,
  stageLayerSchema,
  type StageLayer,
} from '../types/motionDoc';
import {
  LOW_TRANSMISSION_MAX,
  applyLowTransmissionGem,
  applyPbrOverridesAndDarkCalibration,
  applyTransmissionRouting,
  usesTransmissionPass,
} from '../stage/three/materials3d';
import { applyGlbNodeOverrides } from '../stage/three/glbNodes';
import {
  releaseSurfaceTextureCache,
  rememberSurfaceTexture,
  resetSurfaceTextureStats,
  surfaceTextureCacheSize,
} from '../stage/three/surfaceDetail3d';

async function run(src: string): Promise<EvalResult> {
  const parsed = parseParametricScript(src);
  expect(parsed.errors, JSON.stringify(parsed.errors)).toEqual([]);
  return evalScript(parsed.stmts);
}

function partByName(r: EvalResult, name: string) {
  const p = r.parts.find((q) => q.name === name);
  expect(p, `part '${name}' missing (got ${r.parts.map((q) => q.name).join(',')})`).toBeTruthy();
  return p!;
}

function makeLayer(patch: Record<string, unknown> = {}): StageLayer {
  return stageLayerSchema.parse({ id: 'v01412-layer', kind: 'model3d', ...patch });
}

const CIRCLE_2D = (r: number) =>
  `[(${r} * cos(a * 6.28318 / 16), ${r} * sin(a * 6.28318 / 16)) for a in range(16)]`;
/** 3D ring progressing along +Z. */
const CIRCLE3_Z = (r: number, z: number) =>
  `[(${r} * cos(a * 6.28318 / 16), ${r} * sin(a * 6.28318 / 16), ${z}) for a in range(16)]`;
/** 3D ring progressing along +Y (the axis the old guard could not reach). */
const CIRCLE3_Y = (r: number, y: number) =>
  `[(${r} * cos(a * 6.28318 / 16), ${y}, ${r} * sin(a * 6.28318 / 16)) for a in range(16)]`;

afterEach(() => {
  clearParametricResults();
  releaseSurfaceTextureCache();
  resetSurfaceTextureStats();
});

// ---------------------------------------------------------------------------
// Workstream 1 — loft() 3D rings
// ---------------------------------------------------------------------------
describe('v0.14.12 · Workstream 1 — loft() accepts equal-length 3D rings (§3.2b)', () => {
  it('skins Z-progression rings of (x, y, z) tuples into a watertight solid', async () => {
    const r = await run(`
r1 = ${CIRCLE3_Z(0.3, 0)}
r2 = ${CIRCLE3_Z(0.6, 1)}
r3 = ${CIRCLE3_Z(0.2, 2)}
L = loft([r1, r2, r3])`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    expect(r.errors).toEqual([]);
    const L = partByName(r, 'L');
    expect(L.faces).toBeGreaterThan(0);
    expect(L.watertight).toBe(true);
    expect(L.volume).toBeGreaterThan(0);
    expect(L.bboxMax[2] - L.bboxMin[2]).toBeCloseTo(2, 4);
  });

  it('skins Y-progression rings (the axis the old guard could not reach)', async () => {
    const r = await run(`
r1 = ${CIRCLE3_Y(0.3, 0)}
r2 = ${CIRCLE3_Y(0.6, 1)}
r3 = ${CIRCLE3_Y(0.2, 2)}
L = loft([r1, r2, r3])`);
    expect(r.ok, r.errors[0]?.message ?? '').toBe(true);
    expect(r.errors).toEqual([]);
    const L = partByName(r, 'L');
    expect(L.faces).toBeGreaterThan(0);
    expect(L.watertight).toBe(true);
    // `orient()` normalises the winding, so a non-Z progression still reports
    // a positive signed volume instead of rendering inside-out.
    expect(L.volume).toBeGreaterThan(0);
    expect(L.bboxMax[1] - L.bboxMin[1]).toBeCloseTo(2, 4);
  });

  it('still accepts the classic (z, profile) form and 2-tuple rings', async () => {
    const classic = await run(`
r1 = ${CIRCLE_2D(0.3)}
r2 = ${CIRCLE_2D(0.6)}
L = loft([(-0.6, r1), (0, r2), (0.6, r1)])`);
    expect(classic.ok, classic.errors[0]?.message ?? '').toBe(true);
    expect(partByName(classic, 'L').watertight).toBe(true);

    // 2-tuple rings are legal too: they are lifted to z = 0 instead of
    // producing NaN coordinates (the old `q[2]` read on a length-2 tuple).
    const flat = await run(`
r1 = ${CIRCLE_2D(0.3)}
r2 = ${CIRCLE_2D(0.5)}
L = loft([r1, r2])`);
    expect(flat.ok, flat.errors[0]?.message ?? '').toBe(true);
    const L = partByName(flat, 'L');
    expect(L.faces).toBeGreaterThan(0);
    expect(Number.isFinite(L.volume)).toBe(true);
    expect(Number.isFinite(L.bboxMin[0])).toBe(true);
  });

  it('rejects rings with mismatched point counts', async () => {
    const parsed = parseParametricScript(`
r1 = ${CIRCLE_2D(0.3)}
r2 = ${CIRCLE3_Z(0.5, 0).replace('range(16)', 'range(8)')}
L = loft([r1, r2])`);
    expect(parsed.errors).toEqual([]);
    const r = await evalScript(parsed.stmts);
    expect(r.ok).toBe(false);
    expect(r.errors[0]?.message).toMatch(/equal point counts/);
  });
});

// ---------------------------------------------------------------------------
// Workstream 2 — diagnostics + QA parity
// ---------------------------------------------------------------------------
describe('v0.14.12 · Workstream 2 — a failed ParametricScript3D compile is reported', () => {
  const BROKEN = 'box(1) |';

  it('registers the compile failure and exposes it beat/layer-scoped', async () => {
    const compiled = await compileParametric(BROKEN);
    expect(compiled.ok).toBe(false);

    const record = createBlankProjectRecord();
    record.doc.beats[0].layers.push(
      makeLayer({ id: 'broken-param', assembly3d: 'ParametricScript3D', parametricScript3d: BROKEN })
    );

    const report = collectParametricDiagnostics(record.doc);
    expect(report.scriptErrors.length).toBeGreaterThan(0);
    expect(report.scriptErrors[0].layerId).toBe('broken-param');
    expect(report.scriptErrors[0].beatId).toBe(record.doc.beats[0].id);
    expect(report.scriptErrors[0].message.length).toBeGreaterThan(0);
  });

  it('drops qaScoreAfter below 100 and populates diagnostics in the export', async () => {
    await compileParametric(BROKEN);

    const record = createBlankProjectRecord();
    record.doc.beats[0].layers.push(
      makeLayer({ id: 'broken-param', assembly3d: 'ParametricScript3D', parametricScript3d: BROKEN })
    );

    // The linter must not call a doc with a non-compiling script clean.
    expect(lintMotionDoc(record.doc).score).toBeLessThan(100);

    const exported = buildProjectJsonExport({
      project: record,
      includeDiagnostics: true,
      uiInteractionLog: [],
      renderDiagnostics: [],
    });
    expect(exported.diagnostics?.scriptErrors?.length ?? 0).toBeGreaterThan(0);
    expect(exported.diagnostics?.warnings?.length ?? 0).toBeGreaterThan(0);
    expect(
      exported.diagnostics!.warnings!.some((w) => w.includes('failed to compile'))
    ).toBe(true);
    // The exported opLog must never still claim a clean 100.
    const lastScore = exported.opLog[exported.opLog.length - 1]?.qaScoreAfter;
    expect(typeof lastScore).toBe('number');
    expect(lastScore!).toBeLessThan(100);
  });

  it('reports a clean doc as clean (no false positives)', async () => {
    const record = createBlankProjectRecord();
    expect(lintMotionDoc(record.doc).score).toBeGreaterThanOrEqual(90);
    const exported = buildProjectJsonExport({
      project: record,
      includeDiagnostics: true,
      uiInteractionLog: [],
      renderDiagnostics: [],
    });
    expect(exported.diagnostics?.scriptErrors ?? []).toEqual([]);
    expect(exported.diagnostics?.parametricPreFlight ?? []).toEqual([]);
  });

  it('carries the failure through an import round-trip', async () => {
    await compileParametric(BROKEN);
    const record = createBlankProjectRecord();
    record.doc.beats[0].layers.push(
      makeLayer({ id: 'broken-param', assembly3d: 'ParametricScript3D', parametricScript3d: BROKEN })
    );
    const text = JSON.stringify(
      buildProjectJsonExport({ project: record, includeDiagnostics: false, uiInteractionLog: [], renderDiagnostics: [] })
    );
    const reimported = importProjectJson(text);
    const last = reimported.opLog[reimported.opLog.length - 1];
    expect(typeof last?.qaScoreAfter).toBe('number');
    expect(last!.qaScoreAfter!).toBeLessThan(100);
  });

  it('accepts the `parametric_compile` renderDiagnostics kind and the Stage wires it', () => {
    const entry = renderDiagnosticEntrySchema.parse({
      projectId: 'p1',
      at: Date.now(),
      kind: 'parametric_compile',
      fps: 30,
      resolution: '1080x1920',
      durationMs: 0,
      warnings: ['ParametricScript3D broken-param (beat b1) compiled to 0 triangles'],
    });
    expect(entry.kind).toBe('parametric_compile');

    const stageSrc = fs.readFileSync('src/stage/three/ThreeVolumetricStage.tsx', 'utf8');
    expect(stageSrc).toContain('collectParametricDiagnostics(doc)');
    expect(stageSrc).toContain('parametricIssueRef.current?.(warnings)');
    const viewportSrc = fs.readFileSync('src/stage/StageViewport.tsx', 'utf8');
    expect(viewportSrc).toContain("kind: 'parametric_compile'");
    expect(viewportSrc).toContain('projectKey={activeProject?.id}');
  });

  it('surfaces pre-flight issues without failing the compile', () => {
    // A script that compiles cleanly but whose G6 pre-flight reports a
    // near-miss must land in `diagnostics.parametricPreFlight` (a warning),
    // never in `scriptErrors`.
    const script = 'A = box(1)';
    recordParametricResult(script, {
      ok: true,
      errors: [],
      issues: [{ kind: 'near_miss', message: 'parts gap 0.002 below 0.010', line: 4 }],
      triangles: 12,
    });
    const record = createBlankProjectRecord();
    record.doc.beats[0].layers.push(
      makeLayer({ id: 'tight-param', assembly3d: 'ParametricScript3D', parametricScript3d: script })
    );
    const report = collectParametricDiagnostics(record.doc);
    expect(report.scriptErrors).toEqual([]);
    expect(report.parametricPreFlight.length).toBe(1);
    expect(report.parametricPreFlight[0]).toMatchObject({
      beatId: record.doc.beats[0].id,
      layerId: 'tight-param',
      kind: 'near_miss',
      line: 4,
    });

    const exported = buildProjectJsonExport({
      project: record,
      includeDiagnostics: true,
      uiInteractionLog: [],
      renderDiagnostics: [],
    });
    expect(exported.diagnostics?.parametricPreFlight?.length ?? 0).toBe(1);
    expect(exported.diagnostics?.warnings?.some((w) => w.includes('pre-flight'))).toBe(true);
    // A warning alone must not fail the compile or blank the QA score out.
    expect(lintMotionDoc(record.doc).checks.some((c) => c.id === 'parametric-script-error')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Workstream 3 — GPU teardown on project switch
// ---------------------------------------------------------------------------
describe('v0.14.12 · Workstream 3 — project switch releases the prior project GPU caches', () => {
  it('drops module-level surface textures on release (the 110-texture leak)', () => {
    resetSurfaceTextureStats();
    releaseSurfaceTextureCache();
    for (let i = 0; i < 64; i++) rememberSurfaceTexture(`v01412/${i}`, new THREE.Texture());
    expect(surfaceTextureCacheSize()).toBe(64);
    releaseSurfaceTextureCache();
    expect(surfaceTextureCacheSize()).toBe(0);
  });

  it('keys the teardown on project identity and never between beats', () => {
    const src = fs.readFileSync('src/stage/three/ThreeVolumetricStage.tsx', 'utf8');
    // Module-scope owner so an unmount/remount across two different projects
    // still sees the previous key (a per-instance ref would forget it).
    expect(src).toContain('let liveProjectKey: string | undefined;');
    expect(src).toContain('const previous = liveProjectKey;');
    expect(src).toContain('if (previous === undefined || previous === projectKey) return;');
    // Both shared caches are released on a real change...
    const effect = src.slice(src.indexOf('const previous = liveProjectKey;'));
    expect(effect.indexOf('releaseSurfaceTextureCache()')).toBeGreaterThan(-1);
    expect(effect.indexOf('releaseProceduralPbrTextures()')).toBeGreaterThan(-1);
    expect(effect.indexOf('releaseSurfaceTextureCache()')).toBeLessThan(effect.indexOf('}, [projectKey]);'));
    // ...and the engine's built groups go with them.
    expect(effect).toContain('eng.layerCache.clear()');
    expect(effect).toContain('eng.dormantGroup');
    expect(effect).toContain('eng.warmGroups');
    expect(effect).toContain('eng.pendingDetach.clear()');
  });
});

// ---------------------------------------------------------------------------
// ADDENDUM A1 — mobile mediump precision
// ---------------------------------------------------------------------------
describe('v0.14.12 · Addendum A1 — procedural brushed metal survives mediump', () => {
  it('forces highp and clamps the derivative / gradient / normal path', () => {
    const src = fs.readFileSync('src/stage/three/proceduralPbr3d.ts', 'utf8');
    expect(src).toContain("'precision highp float;\\n' +");
    // finite-difference step can no longer underflow to 1e-6
    expect(src).toContain('clamp(0.5 / max(uPbrScale, 1e-3) * 0.05, 1e-3, 0.25)');
    // analytic gradient + screen derivatives are bounded
    expect(src).toContain('gPbr = clamp(gPbr, vec3(-64.0), vec3(64.0))');
    expect(src).toContain('dhx = clamp(dhx, -256.0, 256.0)');
    // degenerate footprints and NaN normals fall back to the shading normal
    expect(src).toContain('if (abs(det) > 1e-8)');
    expect(src).toContain('bumped.x == bumped.x');
    expect(src).toContain('dot(bumped, bumped) < 1e-8');
    // roughness keeps the GGX / anisotropy denominators off zero
    expect(src).toContain('roughnessFactor = clamp(roughnessFactor + vPbrRoughDelta, 0.02, 1.0)');
  });

  it('clamps a bad anisotropy / ior import instead of producing NaN', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    applyPbrOverridesAndDarkCalibration(mat, new THREE.Color(1, 1, 1), {
      anisotropy: 5,
      ior: 0,
    });
    expect(mat.anisotropy).toBe(1);
    expect(mat.ior).toBe(1);
    mat.dispose();
  });
});

// ---------------------------------------------------------------------------
// ADDENDUM A2 — glass / transmission schema + material path
// ---------------------------------------------------------------------------
describe('v0.14.12 · Addendum A2 — transmission survives the schema and renders', () => {
  it('pbrOverridesSchema keeps transmission (it used to be stripped)', () => {
    expect(pbrOverridesSchema.parse({ transmission: 0.9 }).transmission).toBeCloseTo(0.9, 6);
    expect(pbrOverridesSchema.parse({ transmission: 0 }).transmission).toBe(0);
    expect(() => pbrOverridesSchema.parse({ transmission: 2 })).toThrow();
    // The full export schema must round-trip it too.
    const r = createBlankProjectRecord();
    r.doc.beats[0].layers.push(makeLayer({ pbr: { transmission: 0.6 } }));
    const exported = buildProjectJsonExport({
      project: r,
      includeDiagnostics: false,
      uiInteractionLog: [],
      renderDiagnostics: [],
    });
    expect(m2mProjectExportSchema.safeParse(exported).success).toBe(true);
    expect(exported.doc.beats[0].layers[0].pbr?.transmission).toBeCloseTo(0.6, 6);
  });

  it('splits <= 0.25 into the gem fast-path and > 0.25 into the refractive pass', () => {
    expect(usesTransmissionPass(LOW_TRANSMISSION_MAX)).toBe(false);
    expect(usesTransmissionPass(0.26)).toBe(true);

    const gem = new THREE.MeshPhysicalMaterial({ roughness: 0.4, opacity: 1 });
    applyTransmissionRouting(gem, 0.2, 1);
    expect(gem.transmission).toBe(0); // no second scene pass
    expect(gem.clearcoat).toBe(1);
    expect(gem.transparent).toBe(true);
    expect(gem.opacity).toBeLessThan(1); // still reads as a translucent jewel
    gem.dispose();

    const hero = new THREE.MeshPhysicalMaterial({ roughness: 0.4, opacity: 1 });
    applyTransmissionRouting(hero, 0.9, 1);
    expect(hero.transmission).toBeCloseTo(0.9, 6);
    expect(hero.transparent).toBe(true);
    expect(hero.thickness).toBeGreaterThan(0);
    hero.dispose();
  });

  it('applyPbrOverridesAndDarkCalibration honours pbr.transmission', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    applyPbrOverridesAndDarkCalibration(mat, new THREE.Color(1, 1, 1), { transmission: 0.2 });
    expect(mat.transmission).toBe(0);
    expect(mat.clearcoat).toBe(1);
    mat.dispose();

    const hero = new THREE.MeshPhysicalMaterial();
    applyPbrOverridesAndDarkCalibration(hero, new THREE.Color(1, 1, 1), { transmission: 0.96 });
    expect(hero.transmission).toBeCloseTo(0.96, 6);
    hero.dispose();
  });

  it('mat("glass") on a parametric part routes through the transmission split', async () => {
    const compiled = await compileParametric('G = cyl(0.4, 0.8, segs=24) | mat("glass")');
    expect(compiled.ok, JSON.stringify(compiled.errors)).toBe(true);
    const group = buildParametricGroup(compiled, makeLayer());
    const meshes: THREE.Mesh[] = [];
    group.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) meshes.push(c as THREE.Mesh);
    });
    expect(meshes.length).toBeGreaterThan(0);
    const mat = meshes[0].material as THREE.MeshPhysicalMaterial;
    expect(mat.isMeshPhysicalMaterial).toBe(true);
    // hero glass keeps a real transmission value (or, when micro-parted, the
    // translucent gem stand-in) — never a flat opaque material.
    const translucent = mat.transmission > 0 || (mat.transparent && mat.opacity < 1);
    expect(translucent).toBe(true);
    group.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  });

  it('node opacity keeps the part translucent (depthWrite no longer sticks)', () => {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshPhysicalMaterial({ opacity: 1, transparent: false, depthWrite: true })
    );
    mesh.name = 'crystal';
    root.add(mesh);

    const mat = mesh.material as THREE.Material;
    applyGlbNodeOverrides(root, { glbNodeOverrides: [{ nodeName: 'crystal', opacity: 0.4 }] }, 0);
    expect(mat.opacity).toBeCloseTo(0.4, 6);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false); // was stuck `true` -> looked opaque

    applyGlbNodeOverrides(root, { glbNodeOverrides: [{ nodeName: 'crystal' }] }, 0);
    expect(mat.opacity).toBe(1);
    expect(mat.depthWrite).toBe(true);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it('still exports the gem helpers from proceduralForeground3d (v0.14.9 contract)', async () => {
    const mod = await import('../stage/three/proceduralForeground3d');
    expect(mod.LOW_TRANSMISSION_MAX).toBe(0.25);
    expect(typeof mod.usesTransmissionPass).toBe('function');
    expect(typeof mod.applyLowTransmissionGem).toBe('function');
    const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.5 });
    applyLowTransmissionGem(mat, 0.2, 1);
    expect(mat.transmission).toBe(0);
    expect(mat.ior).toBeCloseTo(1.77, 6);
    mat.dispose();
  });
});

// ---------------------------------------------------------------------------
// ADDENDUM A3 — glbNodeOverrides on group(...) containers
// ---------------------------------------------------------------------------
describe('v0.14.12 · Addendum A3 — group(...) containers are addressable', () => {
  const SCRIPT = `
a = box(0.3, 0.3, 0.3, at=(0, 0, 0))
b = box(0.3, 0.3, 0.3, at=(0.6, 0, 0))
c = box(0.3, 0.3, 0.3, at=(1.2, 0, 0))
d = box(0.3, 0.3, 0.3, at=(1.8, 0, 0))
group("drive", ["a", "b", "c", "d"], pivot=(0.9, 0, 0))`;

  it('creates a real THREE.Group named after the group() path', async () => {
    const compiled = await compileParametric(SCRIPT);
    expect(compiled.ok, JSON.stringify(compiled.errors)).toBe(true);
    expect(compiled.scene.groups.map((g) => g.path)).toContain('drive');

    const layer = makeLayer({
      assembly3d: 'ParametricScript3D',
      parametricScript3d: SCRIPT,
      glbNodeOverrides: [{ nodeName: 'drive', explode: { offset: [0, 2, 0] } }],
    });
    const group = buildParametricGroup(compiled, layer);

    const container = group.getObjectByName('drive');
    expect(container, 'group("drive", ...) container missing — overrides cannot bind').toBeTruthy();
    expect(container!.type).toBe('Group');
    // Members stay individually addressable (not swallowed by a BatchedMesh).
    expect(container!.children.length).toBe(4);
    // The authored pivot is carried (Z-up -> Y-up baked).
    const pivot = container!.userData.parametricGroupPivot as number[];
    expect(pivot[0]).toBeCloseTo(0.9, 6);
    expect(pivot[1]).toBeCloseTo(0, 6);
    expect(pivot[2]).toBeCloseTo(0, 6);
    group.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  });

  it('drives explodeProgress on the container, not just leaf meshes', async () => {
    const compiled = await compileParametric(SCRIPT);
    const layer = makeLayer({
      assembly3d: 'ParametricScript3D',
      parametricScript3d: SCRIPT,
      glbNodeOverrides: [{ nodeName: 'drive', explode: { offset: [0, 2, 0] } }],
    });
    const group = buildParametricGroup(compiled, layer);
    const container = group.getObjectByName('drive')!;
    expect(container.position.y).toBeCloseTo(0, 6);

    applyGlbNodeOverrides(group, { explodeProgress: 1, glbNodeOverrides: layer.glbNodeOverrides }, 0);
    expect(container.position.y).toBeCloseTo(2, 4);

    // Rest pose is recomputed from the cache every frame -> no cumulative drift.
    applyGlbNodeOverrides(group, { explodeProgress: 1, glbNodeOverrides: layer.glbNodeOverrides }, 0);
    expect(container.position.y).toBeCloseTo(2, 4);
    applyGlbNodeOverrides(group, { explodeProgress: 0, glbNodeOverrides: layer.glbNodeOverrides }, 0);
    expect(container.position.y).toBeCloseTo(0, 6);
    group.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  });

  it('leaves a doc without group() containers alone', async () => {
    const compiled = await compileParametric('A = box(0.4)');
    expect(compiled.ok).toBe(true);
    const group = buildParametricGroup(compiled, makeLayer());
    expect(group.children.every((c) => c.type === 'Mesh' || c.type === 'BatchedMesh')).toBe(true);
    group.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  });
});

// ---------------------------------------------------------------------------
// ADDENDUM A4 — lagSec on stop-level camera targets
// ---------------------------------------------------------------------------
describe('v0.14.12 · Addendum A4 — stop-level focusTarget/lookAtTarget keep lagSec', () => {
  it('parses lagSec on a spline stop target (it used to be stripped)', () => {
    const stop = cameraStopSchema.parse({
      atPct: 0.5,
      position: { x: 0, y: 0, z: 4 },
      focusTarget: { layerId: 'hero', partId: 'crystal', lagSec: 0.35 },
      lookAtTarget: { layerId: 'hero', lagSec: 0.5 },
    });
    expect(stop.focusTarget?.lagSec).toBeCloseTo(0.35, 6);
    expect(stop.lookAtTarget?.lagSec).toBeCloseTo(0.5, 6);
  });

  it('clamps lagSec to 0..0.5 and still accepts targets without it', () => {
    expect(() =>
      cameraStopSchema.parse({
        atPct: 0,
        position: { x: 0, y: 0, z: 4 },
        focusTarget: { layerId: 'hero', lagSec: 0.9 },
      })
    ).toThrow();
    const plain = cameraStopSchema.parse({
      atPct: 0,
      position: { x: 0, y: 0, z: 4 },
      focusTarget: { layerId: 'hero' },
    });
    expect(plain.focusTarget?.lagSec).toBeUndefined();
    expect(plain.focusTarget?.layerId).toBe('hero');
  });

  it('documents the stop-level target in the project-json spec', () => {
    const spec = fs.readFileSync('public/docs/m2m-project-json-spec.md', 'utf8');
    // §2.2 documents the causal lookback for the beat-level targets AND the
    // stop-level ones (the sentence added in v0.14.12).
    expect(spec).toContain('camera.splineStops[].lookAtTarget');
    expect(spec).toContain('the stop-level schema used to strip it on import');
  });
});
