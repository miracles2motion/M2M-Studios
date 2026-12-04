/**
 * World engine V3 / V3.5: `fresnelGlass`, a translucent rim-lit glass/pearl surface for domes, lenses,
 * holographic UI shields, ribbons, and bioluminescent shells.
 *
 * View-space Fresnel boosts grazing-edge luminance and modulates alpha so cores/organs inside
 * remain visible without depth-write occlusion. Optional `tipFade` fades alpha toward UV.y = 1.
 * Chains cleanly with `deform3d.attachDeform`.
 */
import * as THREE from 'three';

export interface FresnelGlassOptions {
  colorHex: string;
  opacity: number;
  rimTintHex?: string;
  rimStrength?: number;
  tipFade?: number;
  envMap?: THREE.Texture | null;
}

const VERT_HEAD = `#include <common>
varying vec2 vFresnelUv;`;

const VERT_UV = `#include <begin_vertex>
  vFresnelUv = uv;`;

const FRAG_HEAD = `#include <common>
uniform vec3 uFresnelRimColor;
uniform float uFresnelRimStrength;
uniform float uFresnelTipFade;
varying vec2 vFresnelUv;`;

const FRAG_FRESNEL = `{
    vec3 V = normalize(vViewPosition);
    float ndotv = clamp(abs(dot(normalize(normal), V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.5);
    outgoingLight += uFresnelRimColor * fresnel * uFresnelRimStrength;
    float tipMul = mix(1.0, smoothstep(1.0, 0.12, vFresnelUv.y), uFresnelTipFade);
    diffuseColor.a = clamp(diffuseColor.a * (0.24 + 0.76 * fresnel) * tipMul, 0.04, 0.94);
  }
#include <opaque_fragment>`;

export function patchFresnelGlassVertex(src: string): string {
  for (const chunk of ['#include <common>', '#include <begin_vertex>']) {
    if (!src.includes(chunk)) throw new Error(`fresnelGlass: vertex shader chunk ${chunk} not found`);
  }
  return src
    .replace('#include <common>', VERT_HEAD)
    .replace('#include <begin_vertex>', VERT_UV);
}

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
    uFresnelTipFade: { value: Math.max(0, Math.min(1, opts.tipFade ?? 0)) },
  };
  material.userData.fresnelUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patchFresnelGlassVertex(shader.vertexShader);
    shader.fragmentShader = patchFresnelGlassFragment(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => 'fresnelGlass-v2';
  return material;
}
