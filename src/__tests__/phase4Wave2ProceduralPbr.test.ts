import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { stageLayerSchema } from '../types/motionDoc';
import {
  PATTERN_IDS,
  PROCEDURAL_PATTERNS,
  PROCEDURAL_PBR_PRESETS,
  applyProceduralPreset,
  applyZeroUvProceduralPbr,
  PBR_PROGRAM_KEY_GLASS, PBR_PROGRAM_KEY_OPAQUE, attachProceduralPbr,
  createPhysicalSkyMaterial,
  createStudioRig,
  updateProceduralPbrBounds,
} from '../stage/three/proceduralPbr3d';

function mockShader(): { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string } {
  return {
    uniforms: {},
    vertexShader: ['#include <common>', '#include <begin_vertex>', 'void main() {}'].join('\n'),
    fragmentShader: [
      '#include <common>',
      '#include <color_fragment>',
      '#include <roughnessmap_fragment>',
      '#include <normal_fragment_maps>',
      '#include <emissivemap_fragment>',
      'void main() {}',
    ].join('\n'),
  };
}

describe('G7 zero-UV procedural PBR (spec 2.4)', () => {
  it('ships all 24 named presets with the measured conductor/dielectric data', () => {
    const names = Object.keys(PROCEDURAL_PBR_PRESETS);
    expect(names.length).toBe(24);
    for (const n of [
      'steel', 'brushed_steel', 'chrome', 'aluminum', 'gold', 'brass', 'copper',
      'glass', 'water', 'plastic', 'rubber', 'ceramic', 'wood', 'oak', 'walnut',
      'marble', 'concrete', 'fabric', 'alpine', 'windows', 'neon',
      // Wave 3A §1.4: faceted-gem optical model (corundum IOR 1.77).
      'gemstone', 'ruby', 'sapphire',
    ]) {
      expect(names, `preset ${n}`).toContain(n);
    }
    // Gulbrandsen 2014 edge tints on every conductor
    for (const m of ['steel', 'brushed_steel', 'chrome', 'aluminum', 'gold', 'brass', 'copper']) {
      const p = PROCEDURAL_PBR_PRESETS[m];
      expect(p.metallic, m).toBe(1);
      expect(p.edgeTint?.length, m).toBe(3);
    }
    expect(PROCEDURAL_PBR_PRESETS.brushed_steel.anisotropy).toBe(0.8);
    // Beer's law media
    expect(PROCEDURAL_PBR_PRESETS.glass.transmission).toBe(1);
    expect(PROCEDURAL_PBR_PRESETS.glass.ior).toBe(1.5);
    expect(PROCEDURAL_PBR_PRESETS.water.ior).toBe(1.33);
    expect(PROCEDURAL_PBR_PRESETS.water.depth).toBe(1);
    // pattern presets
    expect(PROCEDURAL_PBR_PRESETS.marble.pattern).toBe(PATTERN_IDS.marble);
    expect(PROCEDURAL_PBR_PRESETS.wood.pattern).toBe(PATTERN_IDS.wood);
    expect(PROCEDURAL_PBR_PRESETS.alpine.pattern).toBe(PATTERN_IDS.alpine);
    expect(PROCEDURAL_PBR_PRESETS.windows.emissionStrength).toBe(2.5);
    expect(PROCEDURAL_PBR_PRESETS.neon.emissionStrength).toBe(5);
    // Wave 3A §1.4: gem presets are dielectric + transmitting with a short
    // Beer's-law absorption depth and the corundum IOR.
    for (const g of ['gemstone', 'ruby', 'sapphire'] as const) {
      const p = PROCEDURAL_PBR_PRESETS[g];
      expect(p.metallic, g).toBe(0);
      expect(p.clearcoat, g).toBe(1);
      expect(p.transmission, g).toBeCloseTo(0.9, 6);
      expect(p.ior, g).toBe(1.77);
      expect(p.depth, g).toBeCloseTo(0.02, 6);
    }
  });

  it('exposes exactly the 12 spec patterns with bob shader-kind ids', () => {
    expect([...PROCEDURAL_PATTERNS]).toEqual([
      'checker', 'noise', 'marble', 'wood', 'gradient', 'brick', 'voronoi',
      'wave', 'stripes', 'alpine', 'windows', 'ripple',
    ]);
    expect(PATTERN_IDS).toEqual({
      checker: 1, noise: 2, marble: 3, wood: 4, gradient: 5, brick: 6,
      voronoi: 7, wave: 8, stripes: 9, alpine: 10, windows: 11, ripple: 12,
    });
  });

  it('injects the GLSL library through onBeforeCompile with all 12 branches', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    attachProceduralPbr(mat, { pattern: 'checker', wear: 0.5, dirt: 0.25, roughVar: 0.4, brush: 'spun', plank: 0.5, bump: 0.3 });
    const shader = mockShader();
    mat.onBeforeCompile!(shader as never, {} as never);
    // vertex: object-space position + normal varyings
    expect(shader.vertexShader).toContain('varying vec3 vPbrObjPos;');
    expect(shader.vertexShader).toContain('vPbrObjPos = position;');
    expect(shader.vertexShader).toContain('vPbrObjNormal = normal;');
    // fragment: q-space offset + hash/noise/fbm + every pattern branch
    expect(shader.fragmentShader).toContain('1.234e-4');
    expect(shader.fragmentShader).toContain('pbrFbm');
    expect(shader.fragmentShader).toContain('pbrValueNoise');
    for (let k = 1; k <= 12; k++) {
      expect(shader.fragmentShader, `pattern id ${k}`).toContain(`k == ${k}`);
    }
    // realism stack + bump + emissive hooks
    expect(shader.fragmentShader).toContain('uPbrWear');
    expect(shader.fragmentShader).toContain('uPbrDirt');
    expect(shader.fragmentShader).toContain('uPbrRoughVar');
    expect(shader.fragmentShader).toContain('uPbrBrush');
    expect(shader.fragmentShader).toContain('dFdx');
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance');
    // uniform wiring
    expect(shader.uniforms.uPbrPattern).toBeTruthy();
    expect(shader.uniforms.uPbrWear.value).toBe(0.5);
    expect(shader.uniforms.uPbrDirt.value).toBe(0.25);
    expect(shader.uniforms.uPbrRoughVar.value).toBe(0.4);
    expect(shader.uniforms.uPbrBrush.value).toBe(1); // spun
    expect(shader.uniforms.uPbrPlank.value).toBe(0.5);
    // v0.14.9 (Fix 2): every knob is a UNIFORM, so distinct pattern configs
    // must share ONE compiled program instead of recompiling per preset.
    const key = mat.customProgramCacheKey!();
    const mat2 = new THREE.MeshPhysicalMaterial();
    attachProceduralPbr(mat2, { pattern: 'brick' });
    expect(mat2.customProgramCacheKey!()).toBe(key);
    // Transmissive glass is the second (and last) shader class.
    const glass = new THREE.MeshPhysicalMaterial();
    glass.transmission = 0.9;
    attachProceduralPbr(glass, { pattern: 'checker' });
    expect(glass.customProgramCacheKey!()).not.toBe(key);
    expect(glass.customProgramCacheKey!()).toBe(PBR_PROGRAM_KEY_GLASS);
    expect(key).toBe(PBR_PROGRAM_KEY_OPAQUE);
    // zero textures: nothing to download, no UVs read
    expect(mat.map).toBeNull();
    expect(mat.roughnessMap).toBeNull();
    expect(mat.normalMap).toBeNull();
    expect(mat.emissiveMap).toBeNull();
  });

  it('applies presets (conductor colour, Beer law, anisotropy) to physical materials', () => {
    const gold = new THREE.MeshPhysicalMaterial();
    applyProceduralPreset(gold, 'gold');
    expect(gold.color.r).toBeCloseTo(1, 5);
    expect(gold.color.g).toBeCloseTo(0.78, 5);
    expect(gold.metalness).toBe(1);
    expect(gold.roughness).toBe(0.2);
    expect(gold.userData.gulbrandsenEdge).toEqual([0.998, 0.981, 0.751]);

    const water = new THREE.MeshPhysicalMaterial();
    applyProceduralPreset(water, 'water');
    expect(water.transmission).toBe(1);
    expect(water.ior).toBe(1.33);
    expect(water.attenuationDistance).toBe(1); // Beer's law depth

    const steel = new THREE.MeshPhysicalMaterial();
    applyProceduralPreset(steel, 'brushed_steel');
    expect(steel.anisotropy).toBe(0.8);
    expect(steel.roughness).toBe(0.35);

    const marble = new THREE.MeshPhysicalMaterial();
    applyProceduralPreset(marble, 'marble');
    expect(marble.clearcoat).toBe(0.6);
    expect(marble.clearcoatRoughness).toBe(0.05); // spec fixed coat roughness

    const fabric = new THREE.MeshPhysicalMaterial();
    applyProceduralPreset(fabric, 'fabric');
    expect(fabric.sheen).toBe(1);
    expect(fabric.sheenRoughness).toBe(0.5); // spec fixed sheen roughness
  });

  it('pushes the geometry bbox into the q-space uniforms', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    attachProceduralPbr(mat, { pattern: 'gradient' });
    const geo = new THREE.BoxGeometry(2, 4, 6);
    updateProceduralPbrBounds(mat, geo);
    const u = mat.userData.m2mProceduralPbr;
    expect(u.uPbrBBoxCenter.value.toArray()).toEqual([0, 0, 0]);
    expect(u.uPbrBBoxSize.value.toArray()).toEqual([2, 4, 6]);
    expect(u.uPbrHalfH.value).toBe(2);
    // no-op without the injection (no uniforms)
    const plain = new THREE.MeshPhysicalMaterial();
    expect(() => updateProceduralPbrBounds(plain, geo)).not.toThrow();
  });

  it('the stage layer schema accepts the new pbr fields and rejects junk', () => {
    const ok = stageLayerSchema.safeParse({
      id: 'g7',
      kind: 'model3d',
      assembly3d: 'Primitive3D',
      pbr: {
        preset: 'steel',
        pattern: 'checker',
        patternScale: 2.5,
        wear: 0.6,
        dirt: 0.3,
        roughVar: 0.5,
        brush: 'sunburst',
        plank: 0.4,
        bump: 0.3,
        depth: 0.5,
      },
    });
    expect(ok.success).toBe(true);
    const bad = stageLayerSchema.safeParse({
      id: 'g7b',
      kind: 'model3d',
      assembly3d: 'Primitive3D',
      pbr: { pattern: 'plaid' },
    });
    expect(bad.success).toBe(false);
    const badPreset = stageLayerSchema.safeParse({
      id: 'g7c',
      kind: 'model3d',
      assembly3d: 'Primitive3D',
      pbr: { preset: 'unobtainium' },
    });
    expect(badPreset.success).toBe(false);
  });

  it('physical sky carries the exact Rayleigh/Mie/Kasten-Young constants', () => {
    const sky = createPhysicalSkyMaterial({ haze: 5, sunDir: [0.3, 0.1, 0.9] });
    expect(sky.isShaderMaterial).toBe(true);
    const u = sky.uniforms;
    expect(u.uRayleigh.value.toArray()).toEqual([0.046, 0.108, 0.265]);
    expect(u.uMieG.value).toBe(0.76);
    expect(u.uMie.value).toBeCloseTo(0.021 * 5, 6);
    expect(u.uHaze.value).toBe(5);
    // Kasten-Young air mass + Henyey-Greenstein g=0.76 live in the source
    expect(sky.fragmentShader).toContain('1601.0');
    expect(sky.fragmentShader).toContain('1.5776 - 1.52');
    expect(sky.fragmentShader).toContain('0.0337');
    expect(sky.vertexShader).toContain('normalize(position)');
    // zero textures: no samplers anywhere in the sky shader
    expect(sky.fragmentShader).not.toContain('texture2D');
    expect(sky.fragmentShader).not.toContain('sampler');
    expect(sky.uniforms.map).toBeUndefined();
  });

  it('studio_rig auto-scales from the bounding radius with bob exact numbers', () => {
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const { radius, rig, lights } = createStudioRig(box);
    expect(radius).toBe(1);
    expect(rig.length).toBe(3);
    expect(rig[0].power).toBe(100);
    expect(rig[1].power).toBe(25);
    expect(rig[2].power).toBe(60);
    expect(rig[0].position).toEqual([-2.2, -2.6, 2.8]);
    expect(rig[1].position).toEqual([3.0, -1.6, 1.2]);
    expect(rig[2].position).toEqual([0.6, 3.0, 2.4]);
    expect(rig[0].color).toEqual([1, 0.96, 0.9]);
    expect(rig[1].color).toEqual([0.85, 0.9, 1]);
    expect(lights.length).toBe(3);
    expect((lights[0] as THREE.PointLight).position.toArray()).toEqual([-2.2, -2.6, 2.8]);
    // radius floors at 0.1 and scales powers by r^2
    const tiny = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.04, 0.04, 0.04));
    const small = createStudioRig(tiny);
    expect(small.radius).toBe(0.1);
    expect(small.rig[0].power).toBeCloseTo(1, 6); // 100 * 0.1^2
  });

  it('applyZeroUvProceduralPbr wires preset + pattern + Beer depth in one call', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    applyZeroUvProceduralPbr(mat, {
      preset: 'wood',
      pattern: 'wood',
      wear: 0.3,
      dirt: 0.1,
      depth: 2,
    });
    expect(mat.userData.m2mProceduralPbr).toBeTruthy();
    expect(mat.userData.m2mProceduralPbr.uPbrPattern.value).toBe(PATTERN_IDS.wood);
    expect(mat.userData.m2mProceduralPbr.uPbrWear.value).toBe(0.3);
    expect(mat.userData.m2mProceduralPbr.uPbrDirt.value).toBe(0.1);
    expect(mat.color.r).toBeCloseTo(0.62, 5); // wood preset colour
    expect(mat.transmission).toBeGreaterThan(0); // depth implies transmission
    expect(mat.attenuationDistance).toBe(2);
    // idempotent: a second call does not double-inject
    const before = mat.onBeforeCompile;
    applyZeroUvProceduralPbr(mat, { preset: 'wood', pattern: 'wood' });
    expect(mat.onBeforeCompile).toBe(before);
  });
});
