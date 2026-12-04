/**
 * World engine V3: `fresnelGlass`, a translucent rim-lit glass/pearl surface for domes, lenses,
 * holographic UI shields, and bioluminescent shells.
 *
 * View-space Fresnel boosts grazing-edge luminance and modulates alpha so cores/organs inside
 * remain visible without depth-write occlusion. Chains cleanly with `deform3d.attachDeform`.
 */
import * as THREE from 'three';

export interface FresnelGlassOptions {
  colorHex: string;
  opacity: number;
  rimTintHex?: string;
  rimStrength?: number;
  envMap?: THREE.Texture | null;
}

const FRAG_HEAD = `#include <common>
uniform vec3 uFresnelRimColor;
uniform float uFresnelRimStrength;`;

const FRAG_FRESNEL = `{
    vec3 V = normalize(vViewPosition);
    float ndotv = clamp(abs(dot(normalize(normal), V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.5);
    outgoingLight += uFresnelRimColor * fresnel * uFresnelRimStrength;
    diffuseColor.a = clamp(diffuseColor.a * (0.24 + 0.76 * fresnel), 0.08, 0.94);
  }
#include <opaque_fragment>`;

/** Patches a physical fragment shader with Fresnel rim glow & edge alpha. Throws if a chunk is missing. */
export function patchFresnelGlassFragment(src: string): string {
  for (const chunk of ['#include <common>', '#include <opaque_fragment>']) {
    if (!src.includes(chunk)) throw new Error(`fresnelGlass: shader chunk ${chunk} not found`);
  }
  return src
    .replace('#include <common>', FRAG_HEAD)
    .replace('#include <opaque_fragment>', FRAG_FRESNEL);
}

export function createFresnelGlassMaterial(opts: FresnelGlassOptions): THREE.MeshPhysicalMaterial {
  const baseColor = new THREE.Color(opts.colorHex);
  const rimTint = opts.rimTintHex
    ? new THREE.Color(opts.rimTintHex)
    : baseColor.clone().lerp(new THREE.Color('#FFFFFF'), 0.55);
  const material = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    envMap: opts.envMap ?? null,
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    opacity: Math.max(0.05, Math.min(0.88, opts.opacity)),
  });
  const uniforms = {
    uFresnelRimColor: { value: rimTint },
    uFresnelRimStrength: { value: opts.rimStrength ?? 0.95 },
  };
  material.userData.fresnelUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = patchFresnelGlassFragment(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => 'fresnelGlass-v1';
  return material;
}
