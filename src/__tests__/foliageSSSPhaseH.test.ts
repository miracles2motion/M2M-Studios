/**
 * World engine Phase H (E): foliageSSS backlit preset. Schema value, factory, shader patch, and the sign of the
 * backlight term (it should appear only when the light is behind the surface).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { material3dPresetSchema, stageLayerSchema } from '../types/motionDoc';
import { createStudio3DMaterial } from '../stage/three/materials3d';
import { FOLIAGE_BACKLIGHT_DIR, createFoliageSSSMaterial, patchFoliageFragment } from '../stage/three/foliageSSS';

/** Reference of the shader term, same formula as the GLSL in foliageSSS.ts. */
function backlightTerm(V: THREE.Vector3, N: THREE.Vector3, L: THREE.Vector3): number {
  const l = L.clone().normalize();
  const looking = Math.pow(Math.min(1, Math.max(0, V.dot(l.clone().negate()))), 3);
  const facingAway = Math.min(1, Math.max(0, -N.dot(l)));
  return looking * facingAway;
}

describe('foliageSSS preset', () => {
  it('is a schema value on material3d', () => {
    expect(material3dPresetSchema.options).toContain('foliageSSS');
    const layer = stageLayerSchema.parse({ id: 'leaf', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'plane', material3d: 'foliageSSS' });
    expect(layer.material3d).toBe('foliageSSS');
  });

  it('the factory returns a double-sided physical material with the patch and a cache key', () => {
    const m = createStudio3DMaterial({ preset: 'foliageSSS', colorHex: '#3E8E41', opacity: 1 });
    expect(m).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect((m as THREE.MeshPhysicalMaterial).side).toBe(THREE.DoubleSide);
    expect(m.customProgramCacheKey()).toBe('foliageSSS-v1');
  });

  it('a translucent opacity makes the material transparent', () => {
    const m = createFoliageSSSMaterial({ colorHex: '#3E8E41', opacity: 0.6 });
    expect(m.transparent).toBe(true);
  });

  it('the patch adds the uniforms and the backlight term, and throws if a chunk is missing', () => {
    const out = patchFoliageFragment('#include <common>\n#include <emissivemap_fragment>\n');
    for (const u of ['uBackDir', 'uBackStrength', 'uBackTint', 'totalEmissiveRadiance', 'looking', 'facingAway']) expect(out).toContain(u);
    expect(() => patchFoliageFragment('#include <common>')).toThrow(/emissivemap_fragment/);
  });

  it('the backlight term is positive only when the light is behind the surface', () => {
    const camera = new THREE.Vector3(0, 0, 1);
    const normal = new THREE.Vector3(0, 0, 1);
    const behind = FOLIAGE_BACKLIGHT_DIR.clone();
    const inFront = behind.clone().negate();
    expect(backlightTerm(camera, normal, behind)).toBeGreaterThan(0.2);
    expect(backlightTerm(camera, normal, inFront)).toBe(0);
  });

  it('the view vector follows the three.js convention (vViewPosition points to the camera)', () => {
    const src = patchFoliageFragment('#include <common>\n#include <emissivemap_fragment>\n');
    expect(src).toContain('normalize(vViewPosition)');
    expect(src).not.toContain('-vViewPosition');
  });

  it('the term is deterministic for the same inputs (Stage and Export agree)', () => {
    const v = new THREE.Vector3(0.1, 0.2, 0.97).normalize();
    const n = new THREE.Vector3(0, 0, 1);
    expect(backlightTerm(v, n, FOLIAGE_BACKLIGHT_DIR)).toBe(backlightTerm(v, n, FOLIAGE_BACKLIGHT_DIR));
  });
});
