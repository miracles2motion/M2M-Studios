/**
 * v0.14.13 — ParametricScript3D renderer patch (verification gate).
 *
 * Three live-verified defects on Android WebGL2 (Adreno/Mali) plus the
 * regression net that must pass before the release merges:
 *
 *  1. `brushed_steel` painted harsh black/white pixel static. Two real causes:
 *     (a) parametric geometry carries NO `uv`, so three's `getTangentFrame`
 *         returned a zero-length frame and `D_GGX_Anisotropic` divided by
 *         `a2 * dotNH^4` -> Inf/NaN pixels. Finishes without `anisotropy`
 *         (gold, fabric) never enter that path, which is why they were clean;
 *     (b) `uPbrBrush` was declared and populated but never read by any GLSL
 *         chunk, so the brush knob did nothing at all.
 *  2. `mat("glass")` / `preset: "glass"` read as a solid opaque disc hiding
 *     the dial.
 *  3. `glbNodeOverrides` naming a `group(path, …)` assembly did not translate
 *     its children, so the watch stayed sealed at `explodeProgress = 1`.
 *
 * WebGL cannot run in jsdom, so the shader half of gate (1) is asserted on the
 * EXACT source `onBeforeCompile` injects (captured by invoking it), plus a
 * numeric witness for the division that used to blow up.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildParametricGroup,
  compileParametric,
} from '../parametric/sceneBridge';
import { clearParametricResults } from '../parametric/scriptDiagnostics';
import {
  buildProceduralForegroundGroup,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { disableAnisotropyWithoutUv, LOW_TRANSMISSION_MAX } from '../stage/three/materials3d';
import { releaseSurfaceTextureCache, resetSurfaceTextureStats } from '../stage/three/surfaceDetail3d';
import { stageLayerSchema, type StageLayer } from '../types/motionDoc';

afterEach(() => {
  clearParametricResults();
  releaseSurfaceTextureCache();
  resetSurfaceTextureStats();
});

function makeLayer(patch: Record<string, unknown> = {}): StageLayer {
  return stageLayerSchema.parse({
    id: 'v01413',
    kind: 'model3d',
    assembly3d: 'ParametricScript3D',
    ...patch,
  });
}

/**
 * `buildProceduralForegroundGroup` returns a pending (empty) group when the
 * script is not in the compile cache yet — pre-compile first, exactly like the
 * Stage does after its lazy compile resolves.
 */
async function foreground(script: string, patch: Record<string, unknown> = {}) {
  await compileParametric(script);
  const layer = makeLayer({ parametricScript3d: script, ...patch });
  return { layer, fg: buildProceduralForegroundGroup(layer, 'normal', undefined) };
}

async function build(script: string, patch: Record<string, unknown> = {}) {
  const compiled = await compileParametric(script);
  expect(compiled.ok, JSON.stringify(compiled.errors)).toBe(true);
  const layer = makeLayer({ parametricScript3d: script, ...patch });
  const group = buildParametricGroup(compiled, layer);
  return { compiled, layer, group };
}

/** The parametric root nested inside `buildProceduralForegroundGroup`'s pivot. */
function paramRoot(group: THREE.Group): THREE.Object3D {
  const root = group.getObjectByName('parametric-script3d');
  expect(root, 'parametric-script3d root missing').toBeTruthy();
  return root!;
}

function physical(obj: THREE.Object3D | undefined, name: string): THREE.MeshPhysicalMaterial {
  const mesh = obj?.getObjectByName(name) as THREE.Mesh | undefined;
  expect(mesh, `${name} missing`).toBeTruthy();
  const mat = mesh!.material as THREE.MeshPhysicalMaterial;
  expect(mat.isMeshPhysicalMaterial).toBe(true);
  return mat;
}

/**
 * Capture the fragment source `attachProceduralPbr` injects by invoking
 * `onBeforeCompile` with the include placeholders three feeds it.
 */
function fragmentSourceOf(mat: THREE.MeshPhysicalMaterial): string {
  expect(typeof mat.onBeforeCompile).toBe('function');
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader:
      '#include <common>\n#include <begin_vertex>\n',
    fragmentShader: [
      '#include <common>',
      '#include <color_fragment>',
      '#include <roughnessmap_fragment>',
      '#include <metalnessmap_fragment>',
      '#include <normal_fragment_maps>',
      '#include <emissivemap_fragment>',
      '',
    ].join('\n'),
  };
  mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as never);
  return shader.fragmentShader;
}

const BRUSHED_SCRIPT = `
case_barrel = box(4, 4, 6, z0=0) | mat("brushed_steel")
bezel = box(6, 6, 1, z0=6) | mat("brushed_steel")
`;

const ASSEMBLY_SCRIPT = `
crystal = box(4, 4, 0.4, z0=5) | mat("glass")
bezel = box(6, 6, 1, z0=4) | mat("brushed_steel")
gear = box(1, 1, 1, z0=2) | mat("steel")
group("crystal_assy", ["crystal"], pivot=(0, 0, 5))
group("bezel_assy", ["bezel"], pivot=(0, 0, 4))
group("gear_assy", ["gear"], pivot=(0, 0, 2))
`;

// --------------------------------------------------------------------------- //
// Gate 1 — brushed_steel: finite, non-NaN output on mobile WebGL2
// --------------------------------------------------------------------------- //

describe('v0.14.13 · 1. brushed_steel renders satin, never 1-bit static', () => {
  it('disables three anisotropy where there is no tangent frame to build', async () => {
    const { group } = await build(BRUSHED_SCRIPT);
    const barrel = group.getObjectByName('case_barrel') as THREE.Mesh;
    // The exact precondition of the bug: no UVs -> `getTangentFrame` returns
    // a zero-length frame -> `dotTH`/`dotBH` are identically 0.
    expect(barrel.geometry.attributes.uv).toBeUndefined();
    expect(barrel.geometry.attributes.tangent).toBeUndefined();
    expect((barrel.material as THREE.MeshPhysicalMaterial).anisotropy).toBe(0);
    // Same finish, same preset — nothing else about the material changed.
    expect((barrel.material as THREE.MeshPhysicalMaterial).name).toBe('brushed_steel');
  });

  it('the guard is geometry-scoped: real UVs keep the authored anisotropy', () => {
    const withUv = new THREE.BoxGeometry(1, 1, 1); // ships a non-degenerate uv set
    const kept = new THREE.MeshPhysicalMaterial({ anisotropy: 0.8 });
    const keptVersion = kept.version;
    expect(disableAnisotropyWithoutUv(kept, withUv)).toBe(false);
    expect(kept.anisotropy).toBeCloseTo(0.8);
    // `Material.needsUpdate` is setter-only in three; the version bump is the
    // observable signal that a program rebuild was requested.
    expect(kept.version).toBe(keptVersion);

    // A constant (all-zero) uv attribute gives `dFdx(uv) == 0` just like a
    // missing one, so it must be treated as unusable too.
    const flatUv = new THREE.BufferGeometry().setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(12), 2),
    );
    const stripped = new THREE.MeshPhysicalMaterial({ anisotropy: 0.8 });
    const strippedVersion = stripped.version;
    expect(disableAnisotropyWithoutUv(stripped, flatUv)).toBe(true);
    expect(stripped.anisotropy).toBe(0);
    expect(stripped.version).toBeGreaterThan(strippedVersion);
    // Second pass is a no-op (memoised on the geometry).
    expect(disableAnisotropyWithoutUv(stripped, flatUv)).toBe(false);
  });

  it('attaches the procedural program with a live, finite brush knob', async () => {
    const { group } = await build(BRUSHED_SCRIPT);
    const mat = physical(group, 'case_barrel');
    const uniforms = mat.userData.m2mProceduralPbr as Record<string, THREE.IUniform> | undefined;
    expect(uniforms, 'preset-only brushed_steel never reached attachProceduralPbr').toBeTruthy();
    expect(uniforms!.uPbrBrushOn.value).toBe(1);
    expect(uniforms!.uPbrBrushAmt.value).toBeGreaterThan(0);
    expect(Number.isFinite(uniforms!.uPbrBrushAmt.value)).toBe(true);
    expect([0, 1, 2]).toContain(uniforms!.uPbrBrush.value);
    // The authored preset strength rides through.
    expect(uniforms!.uPbrBrushAmt.value).toBeCloseTo(0.8, 5);
  });

  it('the injected fragment source is highp and every hot path is guarded', async () => {
    const { group } = await build(BRUSHED_SCRIPT);
    const src = fragmentSourceOf(physical(group, 'case_barrel'));
    // highp for hash/FBM/derivative math (v0.14.12) still present.
    expect(src).toContain('precision highp float;');
    // v0.14.13 guards.
    expect(src).toContain('pbrSafeNormalize');
    expect(src).toContain('pbrAABinary1');
    expect(src).toContain('pbrAABinary3');
    expect(src).toContain('pbrPow(');
    expect(src).toContain('pbrBrushStreak');
    // The bump path must not call a bare `normalize(...)` on a possibly
    // zero-length gradient.
    expect(src).toContain('cand * inversesqrt(lcand)');
    // No unguarded atan anywhere in the injected procedural chunks.
    expect(src).not.toMatch(/\batan\s*\(/);
    // Hard band patterns go through analytic AA instead of `mod(floor(...))`.
    expect(src).toContain('pbrAABinary1(mod(floor(q.z), 2.0), q.z)');
    // `pow` bases are clamped.
    expect(src).not.toMatch(/\bpow\s*\(\s*1\.0\s*-\s*abs\s*\(\s*sin/);
  });

  it('the brushed grain is wired for straight / spun / sunburst', async () => {
    const script = 'part = box(4, 4, 6, z0=0) | mat("steel")';
    for (const [brush, id] of [
      ['straight', 0],
      ['spun', 1],
      ['sunburst', 2],
    ] as const) {
      // Node pbr is applied by the runtime applicator (collectMaterials), not
      // by the builder — drive one frame so it lands.
      const { layer, fg } = await foreground(script, {
        glbNodeOverrides: [{ nodeName: 'part', pbr: { preset: 'brushed_steel', brush } }],
      });
      updateProceduralForegroundGroup(fg, layer, 0, { filmTimeSec: 0, bpm: 120 }, 0);
      const mat = physical(paramRoot(fg), 'part');
      const u = mat.userData.m2mProceduralPbr as Record<string, THREE.IUniform> | undefined;
      expect(u, `brush=${brush} did not attach the procedural program`).toBeTruthy();
      expect(u!.uPbrBrush.value).toBe(id);
      expect(u!.uPbrBrushOn.value).toBe(1);
      expect(Number.isFinite(u!.uPbrBrushAmt.value)).toBe(true);
      // A preset-only brushed node must not keep three's NaN-prone anisotropy.
      expect(mat.anisotropy).toBe(0);
    }
  });

  it('numeric witness: the anisotropic D term is what used to blow up', () => {
    // Verbatim port of three's `D_GGX_Anisotropic`.
    const dAniso = (alphaT: number, alphaB: number, dotNH: number, dotTH: number, dotBH: number) => {
      const a2 = alphaT * alphaB;
      const v = [alphaB * dotTH, alphaT * dotBH, a2 * dotNH];
      const v2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
      const w2 = a2 / v2;
      return (1 / Math.PI) * a2 * w2 * w2;
    };
    // Degenerate (UV-less) frame: dotTH = dotBH = 0, so v2 = (a2*dotNH)^2 and
    // the term divides by zero as soon as dotNH touches 0.
    expect(Number.isFinite(dAniso(0.68, 0.35, 0, 0, 0))).toBe(false);
    // The isotropic term three falls back to once `anisotropy` is 0 stays
    // finite across the whole half-vector sweep.
    const dIso = (alpha: number, dotNH: number) => {
      const a2 = alpha * alpha;
      const denom = dotNH * dotNH * (a2 - 1) + 1;
      return a2 / (Math.PI * denom * denom);
    };
    for (let i = 0; i <= 100; i++) {
      expect(Number.isFinite(dIso(0.35, i / 100))).toBe(true);
    }
  });
});

// --------------------------------------------------------------------------- //
// Gate 2 — glass stays transmissive and blends over the dial
// --------------------------------------------------------------------------- //

describe('v0.14.13 · 2. mat("glass") / preset:"glass" is see-through', () => {
  it('script mat("glass") routes above the hero-glass threshold', async () => {
    const script = 'crystal = box(4, 4, 0.4, z0=5) | mat("glass")';
    const { group } = await build(script);
    const mat = physical(group, 'crystal');
    expect(mat.transmission).toBeGreaterThan(LOW_TRANSMISSION_MAX);
    expect(mat.transmission).toBeGreaterThan(0.25);
    expect(mat.transparent).toBe(true);
    // three's own `opaque` program parameter — `#define OPAQUE` forces
    // `diffuseColor.a = 1.0` and is exactly what made the crystal solid.
    const opaqueParam =
      mat.transparent === false &&
      mat.blending === THREE.NormalBlending &&
      (mat as THREE.Material).alphaToCoverage === false;
    expect(opaqueParam).toBe(false);
  });

  it('preset:"glass" without pbr.transmission still lands >= 0.92', async () => {
    const script = 'crystal = box(4, 4, 0.4, z0=5) | mat("steel")';
    // Node pbr is applied by the runtime applicator, not the builder.
    const { layer, fg } = await foreground(script, {
      glbNodeOverrides: [{ nodeName: 'crystal', pbr: { preset: 'glass' } }],
    });
    updateProceduralForegroundGroup(fg, layer, 0, { filmTimeSec: 0, bpm: 120 }, 0);
    const mat = physical(paramRoot(fg), 'crystal');
    expect(mat.transmission).toBeGreaterThanOrEqual(0.92);
    expect(mat.transmission).toBeGreaterThan(LOW_TRANSMISSION_MAX);
    expect(mat.transparent).toBe(true);
  });

  it('glbNodeOverrides[].opacity drives a blended, non-depth-writing node', async () => {
    const script = 'crystal = box(4, 4, 0.4, z0=5) | mat("glass")';
    const { layer, fg } = await foreground(script, {
      glbNodeOverrides: [{ nodeName: 'crystal', opacity: 0.26 }],
    });
    updateProceduralForegroundGroup(fg, layer, 0, { filmTimeSec: 0, bpm: 120 }, 0);
    const root = paramRoot(fg);
    const mat = physical(root, 'crystal');
    // Authored opacity is honoured, and the node actually blends.
    expect(mat.opacity).toBeCloseTo(0.26, 5);
    expect(mat.transparent).toBe(true);
    expect(mat.transmission).toBeGreaterThan(LOW_TRANSMISSION_MAX);
    // three's `opaque` program parameter (see the source in three.module.js):
    // false means `#define OPAQUE` is absent, so `diffuseColor.a` survives to
    // the framebuffer instead of being forced to 1.0.
    const opaqueParam =
      mat.transparent === false &&
      mat.blending === THREE.NormalBlending &&
      (mat as THREE.Material).alphaToCoverage === false;
    expect(opaqueParam).toBe(false);
    // Hero glass (transmission > 0.25) keeps the authored depth write so the
    // closed shell does not self-sort, and is lifted above other transparent
    // shells in the frame so it blends after the opaque pass.
    expect(mat.depthWrite).toBe(true);
    expect(root.getObjectByName('crystal')!.renderOrder).toBeGreaterThanOrEqual(1);
  });

  it('a low-transmission node at partial opacity keeps the gem fast path', async () => {
    const script = 'gem = box(1, 1, 1, z0=1) | mat("steel")';
    const { layer, fg } = await foreground(script, {
      glbNodeOverrides: [{ nodeName: 'gem', opacity: 0.5, pbr: { transmission: 0.2 } }],
    });
    updateProceduralForegroundGroup(fg, layer, 0, { filmTimeSec: 0, bpm: 120 }, 0);
    const mat = physical(paramRoot(fg), 'gem');
    // `opacity < 1 && transmission <= 0.25` -> blend, never depth-write.
    expect(mat.transmission).toBeLessThanOrEqual(LOW_TRANSMISSION_MAX);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.opacity).toBeLessThan(1);
    expect(mat.opacity).toBeGreaterThan(0);
  });
});

// --------------------------------------------------------------------------- //
// Gate 3 — group(path, …) assemblies honour glbNodeOverrides
// --------------------------------------------------------------------------- //

describe('v0.14.13 · 3. glbNodeOverrides drive group() nodes', () => {
  const OVERRIDES = [
    {
      nodeName: 'crystal_assy',
      explode: { offset: [0, 0, 3] as [number, number, number], startPct: 0, endPct: 1 },
    },
    {
      nodeName: 'bezel_assy',
      explode: { offset: [0, 0, 1.5] as [number, number, number], startPct: 0, endPct: 1 },
      oscillate: { ampX: 0.6, speed: 2 },
      motionKeyframes: [
        // `samplePartTrack` holds the FIRST value before its timeSec, so the
        // track has to start at 0 for the uncoupled pose to be observable.
        { id: 'b0', timeSec: 0, channel: 'rotY' as const, value: 0 },
        { id: 'bz', timeSec: 2, channel: 'rotY' as const, value: 90 },
      ],
    },
    {
      nodeName: 'gear_assy',
      coupledToPartId: 'bezel_assy',
      gearRatio: 2,
    },
  ];

  async function buildAssembly() {
    const { compiled } = await build(ASSEMBLY_SCRIPT, { glbNodeOverrides: OVERRIDES });
    const layer = makeLayer({
      parametricScript3d: ASSEMBLY_SCRIPT,
      glbNodeOverrides: OVERRIDES,
      motionKeyframes: [
        { id: 'e0', timeSec: 0, channel: 'explodeProgress', value: 0 },
        { id: 'e1', timeSec: 8.8, channel: 'explodeProgress', value: 1 },
      ],
    });
    const fg = buildProceduralForegroundGroup(layer, 'normal', undefined);
    return { compiled, layer, fg };
  }

  it('registers the group() containers as real THREE.Group nodes', async () => {
    const { group } = await build(ASSEMBLY_SCRIPT, { glbNodeOverrides: OVERRIDES });
    for (const name of ['crystal_assy', 'bezel_assy', 'gear_assy']) {
      const node = group.getObjectByName(name);
      expect(node, `${name} not registered`).toBeTruthy();
      expect(node!.type).toBe('Group');
      expect(node!.children.length).toBeGreaterThan(0);
    }
    // Explicit node-override lookup map covers meshes AND group containers.
    const index = group.userData.m2mNodeIndex as Map<string, THREE.Object3D>;
    expect(index).toBeInstanceOf(Map);
    expect(index.has('crystal_assy')).toBe(true);
    expect(index.has('bezel_assy')).toBe(true);
    expect(index.has('gear_assy')).toBe(true);
    expect(index.has('crystal')).toBe(true);
    expect(index.get('crystal_assy')).toBe(group.getObjectByName('crystal_assy'));
  });

  it('caches the rest pose once, after the Z-up -> Y-up bake and unit fit', async () => {
    const { group } = await build(ASSEMBLY_SCRIPT, { glbNodeOverrides: OVERRIDES });
    // Primed at BUILD time — before any frame has run — so a Stage that mounts
    // on a frame where explodeProgress is already 1 cannot freeze the
    // exploded pose as "rest".
    const cache = group.userData.glbRestCache as Map<string, unknown> | undefined;
    expect(cache, 'rest cache not primed at build time').toBeInstanceOf(Map);
    expect(cache!.has('crystal_assy')).toBe(true);
    expect(cache!.has('bezel_assy')).toBe(true);
    expect(cache!.has('gear_assy')).toBe(true);
    const entry = cache!.get('crystal_assy') as { position: THREE.Vector3; materials: unknown[] };
    // Rest pose is the authored (identity) pose: bake + fit leave it at 0.
    expect(entry.position.x).toBeCloseTo(0, 6);
    expect(entry.position.y).toBeCloseTo(0, 6);
    expect(entry.position.z).toBeCloseTo(0, 6);
  });

  it('translates the container (and its children) by explode.offset at progress 1', async () => {
    const { layer, fg } = await buildAssembly();
    const root = paramRoot(fg);

    // The channel is wired end to end: keyframe -> evaluateMotionLayer.
    expect(evaluateMotionLayer(layer, 0).explodeProgress).toBe(0);
    expect(evaluateMotionLayer(layer, 16.5).explodeProgress).toBe(1);

    updateProceduralForegroundGroup(fg, layer, 0, { filmTimeSec: 0, bpm: 120 }, 0);
    const crystal0 = root.getObjectByName('crystal_assy')!;
    const child0 = crystal0.children[0];
    const world0 = new THREE.Vector3();
    child0.getWorldPosition(world0);
    expect(crystal0.position.y).toBeCloseTo(0, 6);

    // First frame already at explodeProgress = 1 (seek to t = 16.5s).
    const exploded = { ...layer, explodeProgress: 1 } as StageLayer;
    updateProceduralForegroundGroup(fg, exploded, 16.5, { filmTimeSec: 16.5, bpm: 120 }, 0.55);
    // v0.14.14: `explode.offset` is authored against the fitted unit-box the
    // layer promises ("authored part coordinates/scale remain relative to one
    // another"). `buildParametricGroup` scales the root by 1 / maxExtent, so the
    // authored number is divided back out on apply — it lands at full authored
    // size in the layer frame instead of being shrunk by the fit. (Before this
    // the Caliber 02 `crystal_assy = +0.88` reached the stage as 1.6 % of the
    // model and the watch never opened.)
    const fit = (root.userData.m2mUnitFitScale as number | undefined) ?? 1;
    expect(crystal0.position.x).toBeCloseTo(0, 5);
    expect(crystal0.position.y).toBeCloseTo(0, 5);
    expect(crystal0.position.z).toBeCloseTo(3 / fit, 5);

    // Its children ride along — that is what unseals the watch.
    const world1 = new THREE.Vector3();
    crystal0.children[0].getWorldPosition(world1);
    expect(world1.distanceTo(world0)).toBeGreaterThan(1e-3);

    // Zero per-frame drift: identical inputs produce the identical pose.
    updateProceduralForegroundGroup(fg, exploded, 16.5, { filmTimeSec: 16.5, bpm: 120 }, 0.55);
    expect(crystal0.position.z).toBeCloseTo(3 / fit, 5);
    updateProceduralForegroundGroup(fg, exploded, 16.5, { filmTimeSec: 16.5, bpm: 120 }, 0.55);
    expect(crystal0.position.z).toBeCloseTo(3 / fit, 5);

    // The other assemblies move too, each by its own authored offset.
    expect(root.getObjectByName('bezel_assy')!.position.z).toBeCloseTo(1.5 / fit, 5);
  });

  it('oscillate drives a group() node', async () => {
    const { layer, fg } = await buildAssembly();
    const root = paramRoot(fg);
    updateProceduralForegroundGroup(fg, layer, 0, { filmTimeSec: 0, bpm: 120 }, 0);
    const bezel = root.getObjectByName('bezel_assy')!;
    const restX = bezel.position.x;
    // speed 2 rad/s, no phase offset -> sin(2 * 0.75) != 0 at t = 0.75s.
    updateProceduralForegroundGroup(fg, layer, 0.75, { filmTimeSec: 0.75, bpm: 120 }, 0.02);
    expect(Math.abs(bezel.position.x - restX)).toBeGreaterThan(1e-4);
    // Amplitude is bounded by ampX = 0.6 in the authored (unit-box) frame —
    // the local delta is ampX / fit, exactly like an explode offset.
    const fit = (root.userData.m2mUnitFitScale as number | undefined) ?? 1;
    expect(Math.abs(bezel.position.x - restX)).toBeLessThanOrEqual(0.6 / fit + 1e-6);
  });

  it('coupledToPartId drives a group() node from a sibling group', async () => {
    const { layer, fg } = await buildAssembly();
    const root = paramRoot(fg);
    updateProceduralForegroundGroup(fg, layer, 0, { filmTimeSec: 0, bpm: 120 }, 0);
    const gear = root.getObjectByName('gear_assy')!;
    expect(new THREE.Vector3(1, 0, 0).applyQuaternion(gear.quaternion).x).toBeCloseTo(1, 6);

    // Parent (`bezel_assy`) rotY keyframe hits 90 deg at t = 2s; gearRatio 2
    // => the coupled child turns 180 deg about its own Y axis. Read the
    // result through the quaternion: a 180 deg Y turn is (pi, 0, pi) in three's
    // default XYZ Euler order, so `rotation.y` alone is not the invariant.
    updateProceduralForegroundGroup(fg, layer, 3, { filmTimeSec: 3, bpm: 120 }, 0.1);
    const turned = new THREE.Vector3(1, 0, 0).applyQuaternion(gear.quaternion);
    expect(turned.x).toBeCloseTo(-1, 5);
    expect(turned.y).toBeCloseTo(0, 5);
    expect(turned.z).toBeCloseTo(0, 5);
  });
});
