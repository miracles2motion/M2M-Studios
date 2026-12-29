/**
 * v0.14.11 — live-Android-Chrome regression gates (Showcase 51.3 s wall-clock
 * for a 20.0 s film, Beat 1 titles blurred).
 *
 * (a) Beat 1 title crispness — a macro frustum must not defocus the
 *     screen-aligned 2D typography plane.
 * (b) per-window `frameMaxMs` reset — one 14.5 s hitch may not latch the
 *     beat-cut warning across every clean 2.2 ms frame that follows.
 * (c) envBounceColor PMREM pre-bake cache hits — the open-time key set must
 *     contain every key a cut can ask for (so `textureDelta === 0`).
 * (d) `cutBreakdownMs` emission — schema + the instrumented Stage source.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cameraFocusBlur,
  macroCircleOfConfusionPx,
  plane2dForegroundBlurPx,
} from '../stage/cameraEvaluator';
import {
  createFrameSampleWindow,
  frameBudgetWarnings,
  pushFrameSample,
  windowFrameMaxMs,
} from '../stage/frameBudget';
import { collectDocumentEnvPresets } from '../stage/three/ThreeVolumetricStage';
import { reflectionEnvKey, resolveReflectionEnv } from '../stage/three/materials3d';
import { importProjectJson } from '../export/projectJson';
import { renderDiagnosticEntrySchema } from '../types/motionDoc';

const FIXTURE = path.join(__dirname, 'fixtures/m2m-v01404-wave2-showcase-9x16.json');
const STAGE_SRC = readFileSync(path.join(__dirname, '../stage/three/ThreeVolumetricStage.tsx'), 'utf8');
const VIEWPORT_SRC = readFileSync(path.join(__dirname, '../stage/StageViewport.tsx'), 'utf8');

const doc = importProjectJson(readFileSync(FIXTURE, 'utf8')).doc;
const beat1 = doc.beats[0];

describe('v0.14.11 (a) Beat 1 title crispness', () => {
  it('the fixture really is the macro-frustum beat that blurred', () => {
    expect(beat1.id).toBe('beat-1-parametric-gears');
    expect(beat1.camera.nearPlane).toBe(0.01);
    expect(beat1.camera.farPlane).toBe(80);
    expect(beat1.layers.some((l) => l.id === 'b1-title')).toBe(true);
    expect(beat1.layers.some((l) => l.id === 'b1-kicker')).toBe(true);
  });

  it('the thin-lens foreground term is what blurred it (v0.14.09)', () => {
    const focus = cameraFocusBlur(
      { ...beat1, camera: { ...beat1.camera, focusDistance: 0.5, aperture: 8, dof: 0.2 } },
      { nearPlane: 0.01, farPlane: 80, viewportHeightPx: 1920 }
    );
    // Legacy planar estimate was 0.19 px (sharp); the macro CoC is huge.
    expect(focus.foregroundBlurPx).toBeGreaterThan(4);
    expect(macroCircleOfConfusionPx(
      { ...beat1.camera, focusDistance: 0.5, aperture: 8, dof: 0.2 },
      { nearPlane: 0.01, farPlane: 80, viewportHeightPx: 1920 }
    )).not.toBeNull();
  });

  it('the screen-aligned 2D typography plane stays razor sharp under a macro frustum', () => {
    const focus = cameraFocusBlur(
      { ...beat1, camera: { ...beat1.camera, focusDistance: 0.5, aperture: 8, dof: 0.2 } },
      { nearPlane: 0.01, farPlane: 80, viewportHeightPx: 1920 }
    );
    expect(plane2dForegroundBlurPx(beat1, focus)).toBe(0);
    // …unless the author explicitly racks focus onto a named layer.
    expect(
      plane2dForegroundBlurPx(
        { ...beat1, camera: { ...beat1.camera, focusAnchorA: 'b1-hero-gears', focusAnchorB: 'b1-title' } },
        focus
      )
    ).toBe(focus.foregroundBlurPx);
  });

  it('beats without a macro frustum keep their legacy foreground blur', () => {
    for (const beat of doc.beats.slice(1)) {
      expect(beat.camera.nearPlane).toBeUndefined();
      expect(beat.camera.farPlane).toBeUndefined();
      const focus = cameraFocusBlur({
        ...beat,
        camera: { ...beat.camera, focusDistance: 0.5, aperture: 8, dof: 0.2 },
      });
      expect(plane2dForegroundBlurPx(beat, focus)).toBe(focus.foregroundBlurPx);
    }
  });

  it('the Stage and the export both gate the plane through the shared helper', () => {
    expect(VIEWPORT_SRC).toContain('plane2dForegroundBlurPx(currentBeat, camFocus)');
    expect(VIEWPORT_SRC).not.toContain('isMotionActive && camFocus.foregroundBlurPx > 0.4');
    const exportSrc = readFileSync(path.join(__dirname, '../export/videoExportEngine.ts'), 'utf8');
    expect(exportSrc).toContain('plane2dForegroundBlurPx(currentBeat, camFocus)');
  });
});

describe('v0.14.11 (b) per-window frameMaxMs reset', () => {
  it('reports a hitch inside its own beat', () => {
    const win = createFrameSampleWindow();
    pushFrameSample(win, 'b1', 14475.7);
    expect(windowFrameMaxMs(win)).toBe(14475.7);
    expect(frameBudgetWarnings(30, 14475.7, windowFrameMaxMs(win))).toContain(
      '3D beat-cut hitch exceeded budget'
    );
  });

  it('never latches the hitch across a beat cut', () => {
    const win = createFrameSampleWindow();
    pushFrameSample(win, 'b1', 14475.7);
    pushFrameSample(win, 'b2', 2.2);
    expect(windowFrameMaxMs(win)).toBe(2.2);
    expect(frameBudgetWarnings(30, 2.2, windowFrameMaxMs(win))).not.toContain(
      '3D beat-cut hitch exceeded budget'
    );
    expect(frameBudgetWarnings(30, 2.2, windowFrameMaxMs(win))).toEqual([]);
  });

  it('scrolls a hitch out of the reporting window on clean frames', () => {
    const win = createFrameSampleWindow();
    pushFrameSample(win, 'b2', 14475.7);
    for (let i = 0; i < 200; i += 1) pushFrameSample(win, 'b2', 2.2);
    expect(win.samples.length).toBeLessThanOrEqual(120);
    expect(windowFrameMaxMs(win)).toBe(2.2);
    expect(frameBudgetWarnings(30, 2.2, windowFrameMaxMs(win))).toEqual([]);
  });

  it('the Stage feeds the windowed max into `webgl3d_telemetry`', () => {
    expect(STAGE_SRC).toContain('stats.beatId !== beat.id');
    expect(STAGE_SRC).toContain('frameMaxMs: sorted.length ? sorted[sorted.length - 1] : frameMs');
    expect(STAGE_SRC).not.toContain('Session-wide max');
    expect(VIEWPORT_SRC).toContain('cutBreakdownMs: telemetry?.cutBreakdownMs');
  });
});

describe('v0.14.11 (c) envBounceColor PMREM pre-bake cache hits', () => {
  it('Beat 2 overrides envBounceColor and the key set carries it', () => {
    const beat2 = doc.beats[1];
    expect(beat2.backgroundOverride?.enabled).toBe(true);
    expect(beat2.backgroundOverride?.envBounceColor).toBe('#E5B95C');

    const presets = collectDocumentEnvPresets(doc);
    const keys = presets.map((entry) => reflectionEnvKey(entry.preset, entry.background));
    expect(new Set(keys).size).toBe(keys.length); // no duplicate mipsets
    expect(keys.some((key) => key.includes('highContrastChrome') && key.includes('E5B95C'))).toBe(true);
  });

  it('every key a cut can ask for is already baked at open (textureDelta === 0)', () => {
    const keys = collectDocumentEnvPresets(doc).map((entry) =>
      reflectionEnvKey(entry.preset, entry.background)
    );
    for (const beat of doc.beats) {
      const override = beat.backgroundOverride;
      const bg = override && override.enabled ? { ...doc.background, ...override } : doc.background;
      const preset = resolveReflectionEnv(bg.envPreset, bg.reflectionEnv);
      if (preset === 'none') continue;
      expect(keys).toContain(reflectionEnvKey(preset, bg));
    }
  });

  it('the pre-bake effect runs AFTER the engine exists and dedupes on the key', () => {
    const engineInit = STAGE_SRC.indexOf('engineRef.current = {');
    const preBake = STAGE_SRC.indexOf('v0.14.11 (Fix A): open-time PMREM pre-bake');
    expect(engineInit).toBeGreaterThan(-1);
    expect(preBake).toBeGreaterThan(engineInit); // v0.14.9's copy was BEFORE it
    expect(STAGE_SRC).toContain('if (eng.bakedEnvKeys.has(key)) continue;');
    expect(STAGE_SRC).toContain('if (override && override.enabled) add(');
    expect(VIEWPORT_SRC).toContain('useMemo(() => resolveBeatEffectiveDoc(doc, currentBeat)');
  });
});

describe('v0.14.11 (d) cutBreakdownMs emission', () => {
  it('accepts a full breakdown on a webgl3d_telemetry entry', () => {
    const entry = renderDiagnosticEntrySchema.parse({
      at: Date.now(),
      kind: 'webgl3d_telemetry',
      fps: 30,
      resolution: '1080x1920',
      durationMs: 16.7,
      warnings: [],
      cutBreakdownMs: {
        workerWaitMs: 0,
        groupBuildMs: 12.5,
        pmremBakeMs: 0,
        compileAsyncMs: 41.2,
        firstRenderMs: 16.7,
        textureDelta: 0,
        envKey: 'highContrastChrome|#E5B95C:0.45',
      },
    });
    expect(entry.cutBreakdownMs?.textureDelta).toBe(0);
    expect(entry.cutBreakdownMs?.envKey).toContain('E5B95C');
  });

  it('still parses entries without a breakdown (v0.14.9 diagnostics)', () => {
    const entry = renderDiagnosticEntrySchema.parse({
      at: Date.now(),
      kind: 'webgl3d_telemetry',
      fps: 30,
      resolution: '1080x1920',
      durationMs: 16.7,
      warnings: [],
    });
    expect(entry.cutBreakdownMs).toBeUndefined();
  });

  it('the Stage measures every phase and emits on activation / >100 ms', () => {
    expect(STAGE_SRC).toContain('export interface CutBreakdownMs');
    expect(STAGE_SRC).toContain('workerWaitMs: round1(cut.workerWaitMs)');
    expect(STAGE_SRC).toContain('groupBuildMs: round1(cut.groupBuildMs)');
    expect(STAGE_SRC).toContain('pmremBakeMs: round1(cut.pmremBakeMs)');
    expect(STAGE_SRC).toContain('compileAsyncMs: round1(cut.compileAsyncMs)');
    expect(STAGE_SRC).toContain('firstRenderMs: round1(cut.firstRenderMs ?? frameMs)');
    expect(STAGE_SRC).toContain('textureDelta: renderer.info.memory.textures - cut.texturesAtCut');
    expect(STAGE_SRC).toContain('if (!cut.emitted)');
    expect(STAGE_SRC).toContain('!cut.emittedSlow && frameMs > 100');
    expect(STAGE_SRC).toContain('noteGroupBuild(cutStateRef.current');
  });
});

describe('v0.14.11 (e) no blocking first render / warm pass', () => {
  it('never draws a group whose program has not linked', () => {
    expect(STAGE_SRC).toContain('eng.uncompiled.add(built)');
    expect(STAGE_SRC).toContain('&& !eng.uncompiled.has(entry.group)');
    expect(STAGE_SRC).toContain('flushPendingRetention(eng, layerCache, layersGroup, eng.dormantGroup)');
    expect(STAGE_SRC).toContain('if (eng.uncompiled.size > 0 || eng.compileQueue.length > 0) return;');
  });

  it('compiles against the scene (real env/lights) from a0 ms macrotask', () => {
    expect(STAGE_SRC).toContain('renderer.compileAsync(eng.fgScene, eng.fgCamera)');
    expect(STAGE_SRC).toContain('setTimeout(run, 0)');
    expect(STAGE_SRC).not.toMatch(/ric\(run, \{ timeout: 500 \}\)/);
  });

  it('warms Beats 2..N one beat per macrotask with the real env/transmission state', () => {
    expect(STAGE_SRC).toContain('v0.14.11 (Fix C): open-time shader warm pass');
    expect(STAGE_SRC).toContain('renderer.compileAsync!(eng.fgScene, eng.fgCamera)');
    expect(STAGE_SRC).toContain('group.position.set(0, -500, 0)');
    expect(STAGE_SRC).toContain('eng.warmGroups.push(group)');
    expect(STAGE_SRC).toContain('frameStatsRef.current.frame0Ms === null');
  });
});

describe('v0.14.11 (f) procedural-PBR texture reuse (Watch 153 textures)', () => {
  it('one CanvasTexture trio per (preset, seed, size) instead of per material', () => {
    const materialsSrc = readFileSync(path.join(__dirname, '../stage/three/materials3d.ts'), 'utf8');
    expect(materialsSrc).toContain('const proceduralPbrTextureCache = new Map<string, ProceduralPbrTextureTrio>()');
    expect(materialsSrc).toContain('export function releaseProceduralPbrTextures');
    expect(materialsSrc).toContain('tex.userData.m2mSharedProceduralPbr = true');
    // Cache hit path assigns the shared trio instead of minting new textures.
    expect(materialsSrc).toContain('const cached = proceduralPbrTextureCache.get(key);');

    const disposeSrc = readFileSync(path.join(__dirname, '../stage/three/dispose3d.ts'), 'utf8');
    expect(disposeSrc).toContain('!tex.userData?.m2mSharedProceduralPbr');
    expect(STAGE_SRC).toContain('releaseProceduralPbrTextures();');
  });
});


describe('v0.15.01 — cold-open Frame 0 excluded from the rolling playback window', () => {
  it('a 3090 ms cold-open sample never poisons frameMaxMs for later steady frames', () => {
    const win = createFrameSampleWindow();
    pushFrameSample(win, 'b1', 3090.2, 120, { coldOpen: true });
    for (let i = 0; i < 10; i += 1) pushFrameSample(win, 'b1', 11.8);
    expect(windowFrameMaxMs(win)).toBe(11.8);
    // Steady 11.8 ms frames after a cold open must not fire the hitch warning.
    expect(frameBudgetWarnings(30, 11.8, windowFrameMaxMs(win))).not.toContain('3D beat-cut hitch exceeded budget');
    expect(frameBudgetWarnings(30, 11.8, windowFrameMaxMs(win))).toEqual([]);
  });

  it('non-cold-open samples still enter the window unchanged', () => {
    const win = createFrameSampleWindow();
    pushFrameSample(win, 'b1', 3090.2);
    expect(windowFrameMaxMs(win)).toBe(3090.2);
    pushFrameSample(win, 'b1', 11.8, 120, { coldOpen: true });
    expect(windowFrameMaxMs(win)).toBe(3090.2);
  });
});
