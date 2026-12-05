import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { patchFoliageFragment } from '../foliageSSS';
import { attachDeform, geometryBox } from '../deform3d';
import {
  applySurfaceGradientToGeometry,
  attachCustomMeshShader,
  createProceduralReliefTexture,
} from '../surfaceDetail3d';

describe('Phase C: Surface Detail, Foliage SSS & Mesh-Attachable Custom Shaders', () => {
  it('patches foliageSSS with directional wrap-lighting and Fresnel rim contrast', () => {
    const src = `#include <common>\nvoid main() {\n#include <emissivemap_fragment>\n}`;
    const patched = patchFoliageFragment(src);
    expect(patched).toContain('wrapAway');
    expect(patched).toContain('float rim');
    expect(patched).toContain('uBackStrength');
  });

  it('generates deterministic procedural relief DataTextures', () => {
    for (const kind of ['noise', 'ribbed', 'stipple'] as const) {
      const a = createProceduralReliefTexture({ kind, strength: 0.5, scale: 10 });
      const b = createProceduralReliefTexture({ kind, strength: 0.5, scale: 10 });
      expect(a.image.width).toBe(128);
      expect(a.image.height).toBe(128);
      expect(Array.from(a.image.data as Uint8Array)).toEqual(Array.from(b.image.data as Uint8Array));
      a.dispose();
      b.dispose();
    }
  });

  it('applies multi-stop surface gradients to BufferGeometry vertex colors', () => {
    const geo = new THREE.BoxGeometry(1, 2, 1);
    applySurfaceGradientToGeometry(geo, { stops: ['#000000', '#FFFFFF'], axis: 'y' });
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute;
    expect(colorAttr).toBeDefined();
    expect(colorAttr.count).toBe(geo.getAttribute('position').count);
    let minC = 1;
    let maxC = 0;
    for (let i = 0; i < colorAttr.count; i++) {
      minC = Math.min(minC, colorAttr.getX(i));
      maxC = Math.max(maxC, colorAttr.getX(i));
    }
    expect(minC).toBeCloseTo(0, 3);
    expect(maxC).toBeCloseTo(1, 3);
    geo.dispose();
  });

  it('composes attachCustomMeshShader cleanly alongside attachDeform onBeforeCompile', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff' });
    const deform = attachDeform(mat, geometryBox(geo), { bend: 0.2, cup: 0, twist: 0, windStrength: 0.4, windSpeed: 1, anchor: 'bottom' });
    const custom = attachCustomMeshShader(mat, {
      customVertexShader: 'transformed.y += sin(uCustomTime) * 0.05;',
      customFragmentShader: 'totalEmissiveRadiance += vec3(0.1, 0.2, 0.3) * abs(vCustomLocalPos.y);',
    });
    expect(custom).not.toBeNull();

    const mockShader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n',
      fragmentShader: '#include <common>\n#include <emissivemap_fragment>\n',
    } as unknown as THREE.WebGLProgramParametersWithUniforms;

    mat.onBeforeCompile(mockShader, {} as THREE.WebGLRenderer);
    expect(mockShader.vertexShader).toContain('uCustomTime');
    expect(mockShader.vertexShader).toContain('transformed.y += sin(uCustomTime)');
    expect(mockShader.fragmentShader).toContain('totalEmissiveRadiance += vec3(0.1, 0.2, 0.3)');
    // Deform hook also ran!
    expect(mockShader.vertexShader).toContain('uDfBend');

    deform.update(1.5);
    custom!.update(2.5, 0.5);
    expect(mockShader.uniforms.uCustomTime.value).toBeCloseTo(2.5, 5);

    geo.dispose();
    mat.dispose();
  });
});
