/**
 * v0.14.14 — ParametricScript3D geometry/pose patch (verification gate).
 *
 * Two live-verified defects on the Caliber 02 ParametricScript3D project
 * (Android WebGL2), each reproduced first in headless Chromium with the
 * 3-frame Storyboard PNG harness (`scripts/storyboard.mjs`):
 *
 *  1. `revolve()` built SOLID DISCS where the script drew rings. An OPEN
 *     profile whose two ends both sit off the axis already describes a closed
 *     cross-section (a bezel ring, a case wall, a washer), but the historic
 *     end-caps closed both ends with an axis-fan, filling r>0 down to r=0.
 *     `bezel_gold = revolve([(17,6.48),(18.4,6.48),(18.4,6.96),(17,6.96)])`
 *     therefore painted an opaque gold plate over the sapphire crystal and the
 *     skeleton dial — the "100 % opaque tan glass" report.
 *
 *  2. `group()` assemblies never opened. `buildParametricGroup` fits the whole
 *     script to a 1-unit box by scaling its ROOT (`group.scale = 1/maxExtent`),
 *     and `applyGlbNodeOverrides` added an authored `explode.offset` straight
 *     into `node.position` — so `crystal_assy +0.88` reached the stage as
 *     ~1.6 % of the model and every stratum stayed sealed at
 *     `explodeProgress = 1`. The fit is now tagged `m2mUnitFitScale` and the
 *     frame-local translation deltas are divided back out on apply.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { makeRevolve } from '../parametric/primitives';
import { compileParametric } from '../parametric/sceneBridge';
import { clearParametricResults } from '../parametric/scriptDiagnostics';
import {
  buildProceduralForegroundGroup,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { releaseSurfaceTextureCache, resetSurfaceTextureStats } from '../stage/three/surfaceDetail3d';
import { stageLayerSchema, type StageLayer } from '../types/motionDoc';

afterEach(() => {
  clearParametricResults();
  releaseSurfaceTextureCache();
  resetSurfaceTextureStats();
});

function makeLayer(patch: Record<string, unknown> = {}): StageLayer {
  return stageLayerSchema.parse({
    id: 'v01414',
    kind: 'model3d',
    assembly3d: 'ParametricScript3D',
    ...patch,
  });
}

/** Minimum / maximum radius about the profile's revolve axis (script Z). */
function radialSpan(positions: Float32Array): { rmin: number; rmax: number } {
  let rmin = Infinity;
  let rmax = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const r = Math.hypot(positions[i], positions[i + 1]);
    if (r < rmin) rmin = r;
    if (r > rmax) rmax = r;
  }
  return { rmin: +rmin.toFixed(4), rmax: +rmax.toFixed(4) };
}

describe('v0.14.14 · 1. revolve() closes off-axis profiles into rings', () => {
  it('an open ring cross-section no longer fills to the axis', () => {
    // The exact Caliber 02 `bezel_gold` profile: a thin rectangle at r 17..18.4.
    const bezel = makeRevolve(
      [
        [17, 6.48],
        [18.4, 6.48],
        [18.4, 6.96],
        [17, 6.96],
      ],
      16,
    );
    const span = radialSpan(bezel.positions);
    expect(span.rmin, 'ring must keep its hole').toBeGreaterThanOrEqual(16.99);
    expect(span.rmax).toBeCloseTo(18.4, 2);
  });

  it('an open case-wall profile keeps its bore', () => {
    const wall = makeRevolve(
      [
        [16.2, -4.6],
        [19.4, -4.6],
        [20, -3.8],
        [20, 3.8],
        [19.5, 4.5],
        [18.8, 4.5],
        [18.8, 5.1],
        [17.2, 5.1],
        [17.2, 2.6],
        [16.2, 2.6],
      ],
      16,
    );
    expect(radialSpan(wall.positions).rmin).toBeGreaterThanOrEqual(16.19);
  });

  it('keeps the historic behaviour for pole and explicit-ring profiles', () => {
    // Flat disc: first point on the axis -> axis-fan is correct.
    expect(radialSpan(makeRevolve([[0, 0], [1, 0]], 16).positions).rmin).toBe(0);
    // Cup that starts on the axis (vase / sphere style).
    expect(
      radialSpan(
        makeRevolve(
          [
            [0, 0],
            [0.4, 0],
            [0.4, 1],
            [0, 1],
          ],
          16,
        ).positions,
      ).rmin,
    ).toBe(0);
    // Explicitly closed ring (first == last) already took the ring path.
    expect(
      radialSpan(
        makeRevolve(
          [
            [0.3, 0],
            [0.5, 0],
            [0.5, 0.2],
            [0.3, 0.2],
            [0.3, 0],
          ],
          16,
        ).positions,
      ).rmin,
    ).toBeGreaterThanOrEqual(0.3);
    // Two-point profiles keep the historic cap (they have no area to close).
    expect(radialSpan(makeRevolve([[17, 0], [18.4, 0]], 16).positions).rmin).toBe(0);
  });

  it('compiles through the script runtime end to end', async () => {
    const script =
      'ring = revolve([(17,0),(18.4,0),(18.4,0.5),(17,0.5)], segs=16) | mat("gold")\n' +
      'cup = revolve([(0,0),(1,0),(1,1)], segs=16) | mat("steel")';
    const compiled = await compileParametric(script);
    expect(compiled.ok, JSON.stringify(compiled.errors)).toBe(true);
    const ring = compiled.parts.find((p) => p.name === 'ring')!;
    expect(radialSpan(ring.mesh.positions).rmin).toBeGreaterThanOrEqual(16.99);
    const cup = compiled.parts.find((p) => p.name === 'cup')!;
    expect(radialSpan(cup.mesh.positions).rmin).toBe(0);
  });
});

describe('v0.14.14 · 2. authored part translations survive the unit fit', () => {
  const SCRIPT = [
    'a = box(2, 2, 2) | mat("steel")',
    'b = box(1, 1, 1) | move(0, 0, 3) | mat("gold")',
    'group("stratum", ["a", "b"], pivot=(0, 0, 0))',
  ].join('\n');

  it('tags the root with the fit it applied', async () => {
    const compiled = await compileParametric(SCRIPT);
    expect(compiled.ok, JSON.stringify(compiled.errors)).toBe(true);
    const layer = makeLayer({ parametricScript3d: SCRIPT });
    const group = buildProceduralForegroundGroup(layer, 'normal', undefined);
    const root = group.getObjectByName('parametric-script3d')!;
    const fit = root.userData.m2mUnitFitScale;
    expect(typeof fit).toBe('number');
    // Script spans z -1..3.5 (maxExtent 4.5) -> the root is scaled to 1/4.5.
    expect(fit).toBeCloseTo(1 / 4.5, 5);
    expect(root.scale.x).toBeCloseTo(fit, 6);
  });

  it('an authored explode.offset lands at full authored size in world space', async () => {
    const compiled = await compileParametric(SCRIPT);
    expect(compiled.ok, JSON.stringify(compiled.errors)).toBe(true);
    const layer = makeLayer({
      parametricScript3d: SCRIPT,
      explodeProgress: 1,
      glbNodeOverrides: [{ nodeName: 'stratum', explode: { offset: [0, 0, 1] } }],
    });
    const fg = buildProceduralForegroundGroup(layer, 'normal', undefined);
    const root = fg.getObjectByName('parametric-script3d')!;
    const fit = root.userData.m2mUnitFitScale as number;
    const stratum = root.getObjectByName('stratum')!;
    const restZ = stratum.position.z;
    const before = new THREE.Vector3();
    stratum.updateWorldMatrix(true, false);
    stratum.getWorldPosition(before);

    updateProceduralForegroundGroup(fg, layer, 16.5, { filmTimeSec: 16.5, bpm: 120 }, 0.55);
    stratum.updateWorldMatrix(true, false);

    // Local delta is the authored number divided back out of the fit …
    expect(stratum.position.z - restZ).toBeCloseTo(1 / fit, 5);
    // … so the stage-space DISPLACEMENT is the authored number itself. Before
    // this fix it was `1 * fit` = 1/4.5 of the model: visually sealed.
    const after = new THREE.Vector3();
    stratum.getWorldPosition(after);
    expect(after.z - before.z).toBeCloseTo(1, 5);
    expect(Math.abs(after.z - before.z)).toBeGreaterThan(Math.abs(fit));
  });
});
