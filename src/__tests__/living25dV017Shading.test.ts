import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyMaterialKeyframeState,
  applyShadingToMaterial,
  attachCreaseEdgePatch,
  beatShadingRung,
  blendMaterialKeyframeStates,
  buildCelMaterial,
  createEdgeHullMesh,
  evaluateMaterialKeyframes,
  evaluateTransitionMaterialKeyframes,
  hasMaterialKeyframes,
  layerHasShadingSurface,
  resolveScreenEdgeStyle,
  resolveShadingCascade,
  shadingNeedsMaterial,
  skillShadingRung,
  updateEdgeHull,
  type ResolvedShading,
} from '../stage/three/shading3d';
import {
  attachCutawayToMaterial,
  cutawayEnabled,
  cutawayTargetsPart,
  evaluateCutawayBoxCenter,
  evaluateCutawayOffset,
  evaluateCutawayPlane,
} from '../stage/three/cutaway3d';
import { screenEdgePlanFor } from '../stage/three/ssao3d';
import { proceduralForegroundSignature } from '../stage/three/proceduralForeground3d';
import { cssToOklab, mixOklab, oklabToSrgb, srgbToHex } from '../vector/oklab';
import { motionDocSchema } from '../types/motionDoc';
import { getSkillById, listAllSkills } from '../marketplace/tasteSkillsRegistry';

/** v0.17.02 Pillar 2: shading cascade, OKLab material keyframes, cutaway. */

const cel = (over: Partial<ResolvedShading['cel']> = {}): ResolvedShading['cel'] => ({ bands: 3, ...over });

describe('resolveShadingCascade', () => {
  it('defaults to pbr + no edge when nothing is authored', () => {
    const r = resolveShadingCascade({});
    expect(r.mode).toBe('pbr');
    expect(r.edge.mode).toBe('none');
    expect(r.cel.bands).toBe(3);
    expect(shadingNeedsMaterial(r)).toBe(false);
  });

  it('resolves field-wise part > layer > beat > skill', () => {
    const r = resolveShadingCascade({
      part: { celConfig: { bands: 5 } },
      layer: { shadingMode: 'matteClay', celConfig: { bands: 2, rimStrength: 0.9 } },
      beat: { shadingMode: 'technicalFlat', edgeStyle: { mode: 'crease' } },
      skill: { shadingMode: 'celQuantized', celConfig: { bands: 4, shadowTintHex: '#1B2A4A' } },
    });
    expect(r.mode).toBe('matteClay'); // layer beats beat+skill when part silent
    expect(r.cel.bands).toBe(5); // part wins bands
    expect(r.rimStrength).toBe(0.9); // layer rim (part celConfig lacks it — field-wise pick is whole-object: part celConfig wins entirely)
    expect(r.edge.mode).toBe('crease'); // beat rung
  });

  it('skill rung applies only above defaults', () => {
    const r = resolveShadingCascade({ skill: { shadingMode: 'celQuantized', celConfig: { bands: 4 } } });
    expect(r.mode).toBe('celQuantized');
    expect(r.cel.bands).toBe(4);
    expect(shadingNeedsMaterial(r)).toBe(true);
  });

  it('beatShadingRung nulls empty beats', () => {
    expect(beatShadingRung(null)).toBeNull();
    expect(beatShadingRung({})).toBeNull();
    expect(beatShadingRung({ shadingMode: 'matteClay' })?.shadingMode).toBe('matteClay');
  });
});

describe('evaluateMaterialKeyframes', () => {
  const kfs = [
    { atPct: 0, colorHex: '#FF0000', opacity: 0.2, roughness: 0.1 },
    { atPct: 1, colorHex: '#0000FF', opacity: 0.8, roughness: 0.9 },
  ];

  it('clamps outside the authored range', () => {
    expect(evaluateMaterialKeyframes(kfs, -1).opacity).toBe(0.2);
    expect(evaluateMaterialKeyframes(kfs, 2).opacity).toBe(0.8);
    expect(evaluateMaterialKeyframes(undefined, 0.5)).toEqual({});
    expect(evaluateMaterialKeyframes([], 0.5)).toEqual({});
  });

  it('interpolates numbers linearly and colours in OKLab (shared evaluator)', () => {
    const mid = evaluateMaterialKeyframes(kfs, 0.5);
    expect(mid.opacity).toBeCloseTo(0.5);
    expect(mid.roughness).toBeCloseTo(0.5);
    const expected = srgbToHex(oklabToSrgb(mixOklab(cssToOklab('#FF0000')!, cssToOklab('#0000FF')!, 0.5)));
    expect(mid.colorHex).toBe(expected);
    // OKLab midpoint is NOT the naive sRGB midpoint (#7F0080-ish lerp).
    expect(mid.colorHex).not.toBe('#800080');
  });

  it('is a pure function of progress (scrub-exact, no drift)', () => {
    const a = evaluateMaterialKeyframes(kfs, 0.37);
    evaluateMaterialKeyframes(kfs, 0.9);
    evaluateMaterialKeyframes(kfs, 0.1);
    expect(evaluateMaterialKeyframes(kfs, 0.37)).toEqual(a);
  });

  it('carries channels authored on only one side', () => {
    const local = [
      { atPct: 0, opacity: 0.4 },
      { atPct: 1, colorHex: '#00FF00' },
    ];
    const mid = evaluateMaterialKeyframes(local, 0.5);
    expect(mid.opacity).toBe(0.4);
    expect(mid.colorHex).toBe('#00FF00');
  });

  it('easing bends the segment', () => {
    const local = [
      { atPct: 0, opacity: 0, easing: 'easeIn' as const },
      { atPct: 1, opacity: 1 },
    ];
    expect(evaluateMaterialKeyframes(local, 0.5).opacity).toBeLessThan(0.3);
    expect(evaluateMaterialKeyframes(local, 0.5).opacity).toBeGreaterThan(0);
  });

  it('hasMaterialKeyframes gate', () => {
    expect(hasMaterialKeyframes(undefined)).toBe(false);
    expect(hasMaterialKeyframes([])).toBe(false);
    expect(hasMaterialKeyframes(kfs)).toBe(true);
  });
});

describe('material keyframe state application + transitions', () => {
  it('writes colour/opacity/roughness onto a standard material, then no-ops', () => {
    const mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.5 });
    const changed = applyMaterialKeyframeState(mat, {
      colorHex: '#112233',
      opacity: 0.25,
      roughness: 0.8,
      emissiveColorHex: '#FF8800',
      emissiveIntensity: 2,
    });
    expect(changed).toBe(true);
    expect(mat.color.getHexString()).toBe('112233');
    expect(mat.opacity).toBe(0.25);
    expect(mat.transparent).toBe(true);
    expect(mat.roughness).toBe(0.8);
    expect(mat.emissive.getHexString()).toBe('ff8800');
    expect(mat.emissiveIntensity).toBe(2);
    expect(applyMaterialKeyframeState(mat, { colorHex: '#112233', opacity: 0.25 })).toBe(false);
  });

  it('blends states field-wise across a beat transition', () => {
    const blended = blendMaterialKeyframeStates(
      { colorHex: '#000000', opacity: 0 },
      { colorHex: '#FFFFFF', opacity: 1 },
      0.5,
    );
    expect(blended.opacity).toBe(0.5);
    const expected = srgbToHex(oklabToSrgb(mixOklab(cssToOklab('#000000')!, cssToOklab('#FFFFFF')!, 0.5)));
    expect(blended.colorHex).toBe(expected);
    const via = evaluateTransitionMaterialKeyframes(
      [{ atPct: 0, opacity: 0.2 }],
      [{ atPct: 0, opacity: 0.8 }],
      0.5, 0.5, 0.25,
    );
    expect(via.opacity).toBeCloseTo(0.35);
  });
});

describe('cel / matte / technical materials + crease patch', () => {
  it('builds the three non-PBR material classes', () => {
    const toon = buildCelMaterial('celQuantized', { colorHex: '#FF0000', opacity: 1, cel: cel({ bands: 3 }), rimStrength: 0.2 });
    expect((toon as THREE.MeshToonMaterial).isMeshToonMaterial).toBe(true);
    expect((toon as THREE.MeshToonMaterial).gradientMap).toBeTruthy();
    expect(toon.customProgramCacheKey()).toContain('toon-cel-3');

    const clay = buildCelMaterial('matteClay', { colorHex: '#FF0000', opacity: 1, cel: cel(), rimStrength: 0 });
    expect((clay as THREE.MeshStandardMaterial).isMeshStandardMaterial).toBe(true);
    expect((clay as THREE.MeshStandardMaterial).roughness).toBe(0.92);
    expect((clay as THREE.MeshStandardMaterial).metalness).toBe(0);

    const flat = buildCelMaterial('technicalFlat', { colorHex: '#FF0000', opacity: 0.5, cel: cel(), rimStrength: 0 });
    expect((flat as THREE.MeshBasicMaterial).isMeshBasicMaterial).toBe(true);
    expect(flat.opacity).toBe(0.5);
  });

  it('applyShadingToMaterial swaps cel and chains the crease patch after prior hooks', () => {
    const resolved: ResolvedShading = {
      mode: 'celQuantized',
      cel: cel({ bands: 4 }),
      rimStrength: 0,
      edge: { mode: 'crease', colorHex: '#111318', lineWidthPx: 2, creaseAngleDeg: 28, opacity: 1 },
    };
    const base = new THREE.MeshStandardMaterial({ color: '#ABCDEF' });
    let priorRan = false;
    (base as THREE.Material).onBeforeCompile = () => { priorRan = true; };
    const { base: effective, creasePatched } = applyShadingToMaterial(base, resolved, (mode) =>
      buildCelMaterial(mode, { colorHex: '#ABCDEF', opacity: 1, cel: resolved.cel, rimStrength: 0 }),
    );
    expect(creasePatched).toBe(true);
    expect((effective as THREE.MeshToonMaterial).isMeshToonMaterial).toBe(true);
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: '',
      fragmentShader: '#include <common>\n#include <normal_fragment_maps>',
    };
    (effective as THREE.MeshStandardMaterial).onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('creaseMag');
    expect(shader.uniforms.uEdgeColor).toBeTruthy();
    for (const v of Object.values(shader.uniforms.uEdgeThreshold ? [shader.uniforms.uEdgeThreshold.value] : [])) {
      expect(Number.isFinite(v as number)).toBe(true);
    }
    expect(priorRan).toBe(false); // cel swap discarded the base (and its hook) by design
  });

  it('crease patch composes with a pre-existing chain and distinct cache key', () => {
    const mat = new THREE.MeshStandardMaterial();
    let prior = 0;
    mat.onBeforeCompile = () => { prior++; };
    attachCreaseEdgePatch(mat, { mode: 'crease', colorHex: '#000000', lineWidthPx: 3, creaseAngleDeg: 40, opacity: 0.8 });
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: '',
      fragmentShader: '#include <common>\n#include <normal_fragment_maps>',
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(prior).toBe(1);
    expect(shader.fragmentShader).toContain('uEdgeThreshold');
    expect(mat.customProgramCacheKey()).toContain('crease-');
  });

  it('hull mesh is a back-side shell that scales with camera distance', () => {
    const geo = new THREE.BoxGeometry(2, 1, 1);
    const hull = createEdgeHullMesh(geo, { mode: 'silhouetteHull', colorHex: '#111318', lineWidthPx: 2, creaseAngleDeg: 28, opacity: 1 }, 2);
    expect(hull.name).toBe('__m2m_edge_hull');
    expect((hull.material as THREE.MeshBasicMaterial).side).toBe(THREE.BackSide);
    updateEdgeHull(hull, 2, 2);
    const near = hull.scale.x;
    updateEdgeHull(hull, 12, 2);
    const mid = hull.scale.x;
    expect(mid).toBeGreaterThan(near);
    updateEdgeHull(hull, 500, 2);
    expect(hull.scale.x).toBe(mid); // distance factor clamps at 3x
  });
});

describe('cutaway3d evaluation + binding', () => {
  const cut = { enabled: true, mode: 'plane' as const, normal: [0, 0, 1] as [number, number, number], offsetStartM: 2, offsetEndM: 0, startPct: 0.25, endPct: 0.75 };

  it('sweeps the offset across the authored window and clamps outside', () => {
    expect(evaluateCutawayOffset(cut, 0)).toBe(2);
    expect(evaluateCutawayOffset(cut, 0.25)).toBe(2);
    expect(evaluateCutawayOffset(cut, 0.5)).toBe(1);
    expect(evaluateCutawayOffset(cut, 0.75)).toBe(0);
    expect(evaluateCutawayOffset(cut, 1)).toBe(0);
  });

  it('plane constant is -offset with a normalised normal; scrub is bit-identical', () => {
    const a = evaluateCutawayPlane(cut, 0.5);
    evaluateCutawayPlane(cut, 0.1);
    evaluateCutawayPlane(cut, 0.9);
    const b = evaluateCutawayPlane(cut, 0.5);
    expect(b.constant).toBe(a.constant);
    expect(b.normal.equals(a.normal)).toBe(true);
    expect(a.constant).toBe(-1);
    const degenerate = evaluateCutawayPlane({ ...cut, normal: [0, 0, 0] }, 0.5);
    expect(degenerate.normal.z).toBe(1);
  });

  it('box center travels the authored path piecewise-linearly', () => {
    const box = { ...cut, mode: 'boxCarve' as const, boxPath: [[0, 0, 0], [2, 0, 0], [2, 2, 0]] as Array<[number, number, number]> };
    const c0 = evaluateCutawayBoxCenter(box, 0);
    const cMid = evaluateCutawayBoxCenter(box, 0.25);
    const c1 = evaluateCutawayBoxCenter(box, 1);
    expect([c0.x, c0.y]).toEqual([0, 0]);
    expect([cMid.x, cMid.y]).toEqual([1, 0]);
    expect([c1.x, c1.y]).toEqual([2, 2]);
  });

  it('plane binding registers, advances, and restores clipping state', () => {
    const mat = new THREE.MeshStandardMaterial();
    const binding = attachCutawayToMaterial(mat, cut);
    expect(mat.clippingPlanes?.length).toBe(1);
    expect(mat.clipShadows).toBe(true);
    binding.setProgress(0.5);
    expect(binding.plane?.constant).toBe(-1);
    binding.setProgress(0);
    expect(binding.plane?.constant).toBe(-2);
    binding.dispose();
    expect(mat.clippingPlanes).toBeNull();
    expect(mat.clipShadows).toBe(false);
  });

  it('plane cap tint patches back faces and disposes cleanly', () => {
    const mat = new THREE.MeshStandardMaterial();
    const binding = attachCutawayToMaterial(mat, { ...cut, capColorHex: '#336699' });
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: '',
      fragmentShader: '#include <common>\n#include <opaque_fragment>',
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('uCutCapColor');
    expect(shader.fragmentShader).toContain('gl_FrontFacing');
    expect(mat.customProgramCacheKey()).toContain('cutcap');
    const patched = mat.onBeforeCompile;
    binding.dispose();
    expect(mat.onBeforeCompile).not.toBe(patched);
  });

  it('cel shadow tint reaches the shader as a uniform', () => {
    const mat = buildCelMaterial('celQuantized', {
      colorHex: '#FF0000', opacity: 1, cel: cel({ bands: 3 }), rimStrength: 0, shadowTintHex: '#1B2A4A',
    }) as THREE.MeshToonMaterial;
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: '',
      fragmentShader: '#include <common>\n#include <opaque_fragment>',
    };
    mat.onBeforeCompile!(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('uCelShadowTint');
    expect(shader.uniforms.uCelShadowTint.value.getHexString()).toBe('1b2a4a');
    expect(mat.customProgramCacheKey()).toContain('tint#1B2A4A');
  });

  it('box binding patches a world-space discard and moves its centre', () => {
    const mat = new THREE.MeshStandardMaterial();
    const binding = attachCutawayToMaterial(mat, {
      ...cut,
      mode: 'boxCarve' as const,
      boxSizeM: [1, 1, 1] as [number, number, number],
      boxPath: [[0, 0, 0], [4, 0, 0]] as Array<[number, number, number]>,
    });
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: '#include <common>\n#include <worldpos_vertex>',
      fragmentShader: '#include <common>\n#include <clipping_planes_fragment>',
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('discard');
    expect(shader.vertexShader).toContain('vCutWorldPos');
    const center = shader.uniforms.uCutBoxCenter.value as THREE.Vector3;
    expect(center.x).toBe(0);
    binding.setProgress(1);
    expect(center.x).toBe(4);
    binding.dispose();
  });

  it('part targeting honours targetPartIds and enabled', () => {
    expect(cutawayEnabled(cut)).toBe(true);
    expect(cutawayEnabled({ ...cut, enabled: false })).toBe(false);
    expect(cutawayTargetsPart(cut, 'anything')).toBe(true);
    expect(cutawayTargetsPart({ ...cut, targetPartIds: ['crank'] }, 'crank')).toBe(true);
    expect(cutawayTargetsPart({ ...cut, targetPartIds: ['crank'] }, 'dial')).toBe(false);
  });
});

describe('screen-edge resolution + plan gate', () => {
  it('first authored screenEdge wins with angle-mapped threshold', () => {
    const req = resolveScreenEdgeStyle([
      { edgeStyle: { mode: 'crease', creaseAngleDeg: 28 } },
      { edgeStyle: { mode: 'screenEdge', colorHex: '#FF0000', lineWidthPx: 3, creaseAngleDeg: 28, opacity: 0.9 } },
      { edgeStyle: { mode: 'screenEdge', colorHex: '#00FF00', creaseAngleDeg: 80 } },
    ]);
    expect(req?.colorHex).toBe('#FF0000');
    expect(req?.lineWidthPx).toBe(3);
    const narrow = resolveScreenEdgeStyle([{ edgeStyle: { mode: 'screenEdge', creaseAngleDeg: 5 } }]);
    const wide = resolveScreenEdgeStyle([{ edgeStyle: { mode: 'screenEdge', creaseAngleDeg: 85 } }]);
    expect(narrow!.threshold).toBeGreaterThan(wide!.threshold);
    expect(resolveScreenEdgeStyle([{ shadingMode: 'celQuantized' }])).toBeNull();
  });

  it('plan gate nulls absent/zero-opacity requests and clamps', () => {
    expect(screenEdgePlanFor(null)).toBeNull();
    expect(screenEdgePlanFor(undefined)).toBeNull();
    expect(screenEdgePlanFor({ colorHex: '#111318', lineWidthPx: 2, opacity: 0, threshold: 0.3 })).toBeNull();
    const plan = screenEdgePlanFor({ colorHex: '#111318', lineWidthPx: 99, opacity: 2, threshold: 5 });
    expect(plan?.lineWidthPx).toBe(8);
    expect(plan?.opacity).toBe(1);
    expect(plan?.threshold).toBe(0.6);
  });
});

describe('skill rung + signature sensitivity + additive schema', () => {
  it('skillShadingRung resolves nothing for missing docs/skills', () => {
    expect(skillShadingRung(null)).toBeNull();
    expect(skillShadingRung({})).toBeNull();
    expect(skillShadingRung({ skillId: 'no-such-skill-v017' })).toBeNull();
    const first = listAllSkills()[0];
    if (first) {
      const skill = getSkillById(first.id);
      const rung = skillShadingRung({ skillId: first.id });
      if (!skill?.lookDev3d?.shadingMode && !skill?.lookDev3d?.celConfig && !skill?.lookDev3d?.edgeStyle) {
        expect(rung).toBeNull();
      } else {
        expect(rung).toEqual(skill.lookDev3d);
      }
    }
  });

  it('procedural signature reacts to layer shading + cascade rungs only', () => {
    const base = { assembly3d: 'Primitive3D', primitiveShape: 'sphere', opacity: 1 } as never;
    const a = proceduralForegroundSignature(base);
    const b = proceduralForegroundSignature({ ...(base as object), shadingMode: 'celQuantized' } as never);
    const c = proceduralForegroundSignature(base, 'normal', undefined, undefined, { skill: { shadingMode: 'matteClay' } });
    expect(b).not.toBe(a);
    expect(c).not.toBe(a);
    expect(proceduralForegroundSignature(base)).toBe(a);
  });

  it('layerHasShadingSurface gate truth table', () => {
    expect(layerHasShadingSurface(null)).toBe(false);
    expect(layerHasShadingSurface({})).toBe(false);
    expect(layerHasShadingSurface({ shadingMode: 'pbr' })).toBe(false);
    expect(layerHasShadingSurface({ shadingMode: 'celQuantized' })).toBe(true);
    expect(layerHasShadingSurface({ edgeStyle: { mode: 'screenEdge' } })).toBe(true);
    expect(layerHasShadingSurface({ edgeStyle: { mode: 'none' } })).toBe(false);
    expect(layerHasShadingSurface({ materialKeyframes: [{ atPct: 0, opacity: 1 }] })).toBe(true);
    expect(layerHasShadingSurface({ cutaway3d: { enabled: true } })).toBe(true);
  });

  it('motion doc schema accepts the new fields and legacy docs unchanged', () => {
    const parsed = motionDocSchema.safeParse({
      version: '0.17.2',
      title: 'shading probe',
      format: { widthPx: 1080, heightPx: 1920, aspectRatio: '9:16', fps: 30 },
      beats: [
        {
          id: 'beat-1',
          name: 'Beat 1',
          durationSec: 2,
          shadingMode: 'celQuantized',
          celConfig: { bands: 4, rimStrength: 0.3 },
          edgeStyle: { mode: 'creaseAndHull', creaseAngleDeg: 30 },
          layers: [
            {
              id: 'layer-1',
              kind: 'model3d',
              name: 'Cube',
              assembly3d: 'Primitive3D',
              primitiveShape: 'roundedCube',
              shadingMode: 'matteClay',
              edgeStyle: { mode: 'silhouetteHull' },
              materialKeyframes: [{ atPct: 0, colorHex: '#FF0000' }, { atPct: 1, opacity: 0.5, easing: 'easeInOut' }],
              cutaway3d: { enabled: true, mode: 'plane', normal: [0, 1, 0], offsetStartM: 1, offsetEndM: -0.5, startPct: 0.2, endPct: 0.8 },
              x: 50, y: 50, z: 0, widthPct: 40, heightScale: 0.4, scale: 1, opacity: 1,
            },
          ],
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });
});
