/**
 * World engine Phase H (E): `foliageSSS`, a backlit surface for leaves, petals and flags.
 *
 * This is an approximation, not subsurface scattering. A view-dependent term adds the surface colour where the
 * viewer looks toward a light behind the surface (a thin-surface transmission). Light direction is fixed in view
 * space, so the look is the same in Stage and Export. Judge it by render; it is stylised, not measured.
 */
import * as THREE from 'three';

/** View-space direction from the surface toward a light behind it (negative z points away from the camera). */
export const FOLIAGE_BACKLIGHT_DIR = new THREE.Vector3(0.35, 0.55, -0.75).normalize();

export interface FoliageSSSOptions {
  colorHex: string;
  opacity: number;
  backlightStrength?: number;
  backlightTintHex?: string;
}

const FRAG_HEAD = `#include <common>
uniform vec3 uBackDir;
uniform float uBackStrength;
uniform vec3 uBackTint;`;

const FRAG_BACKLIGHT = `#include <emissivemap_fragment>
  {
    vec3 L = normalize(uBackDir);
    vec3 V = normalize(vViewPosition);   // three.js: vViewPosition already points from the surface to the camera
    float looking = pow(saturate(dot(V, -L)), 2.4);
    float wrap = 0.45;
    float wrapAway = saturate((-dot(normal, L) + wrap) / (1.0 + wrap));
    float rim = pow(1.0 - saturate(abs(dot(normal, V))), 2.1);
    float sssTerm = wrapAway * (0.35 + 0.65 * looking) + rim * 0.42;
    totalEmissiveRadiance += diffuseColor.rgb * uBackTint * uBackStrength * sssTerm;
  }`;

/** Patches a fragment shader with the backlight term. Throws if a chunk is missing (checked in tests). */
export function patchFoliageFragment(src: string): string {
  for (const chunk of ['#include <common>', '#include <emissivemap_fragment>']) {
    if (!src.includes(chunk)) throw new Error(`foliageSSS: shader chunk ${chunk} not found`);
  }
  return src.replace('#include <common>', FRAG_HEAD).replace('#include <emissivemap_fragment>', FRAG_BACKLIGHT);
}

export function createFoliageSSSMaterial(opts: FoliageSSSOptions): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(opts.colorHex),
    roughness: 0.62,
    metalness: 0,
    side: THREE.DoubleSide,
    transparent: opts.opacity < 1,
    opacity: opts.opacity,
  });
  const uniforms = {
    uBackDir: { value: FOLIAGE_BACKLIGHT_DIR.clone() },
    uBackStrength: { value: opts.backlightStrength ?? 0.9 },
    uBackTint: { value: new THREE.Color(opts.backlightTintHex ?? '#E8F5A0') },
  };
  // The uniform object is shared with the shader, so tests and tools can read or tune it through userData.
  material.userData.foliageUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = patchFoliageFragment(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => 'foliageSSS-v1';
  return material;
}
