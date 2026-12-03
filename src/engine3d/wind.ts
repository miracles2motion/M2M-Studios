import * as THREE from 'three';

/**
 * Wind in the vertex shader (Nature spec section 6). No CPU animation. Time comes from film time (uTime is set by
 * the caller), never the wall clock, so Export matches Stage. wind = 0 gives exactly zero motion.
 */
export interface WindUniforms {
  uTime: { value: number };
  uWind: { value: number };
}

export function createWindUniforms(wind: number): WindUniforms {
  return { uTime: { value: 0 }, uWind: { value: Math.min(1, Math.max(0, wind)) } };
}

const WIND_GLSL = `
#ifdef USE_INSTANCING
  vec3 windAnchor = instanceMatrix[3].xyz;
#else
  vec3 windAnchor = vec3(0.0);
#endif
float windSway = sin(uTime * 1.6 + windAnchor.x * 0.7 + windAnchor.z * 0.5) * uWind;
transformed.x += windSway * position.y * 0.08;
transformed.z += cos(uTime * 1.3 + windAnchor.z) * uWind * position.y * 0.05;
`;

/** Patches a material so its vertices sway with the shared wind uniforms. */
export function applyWind(material: THREE.Material, uniforms: WindUniforms): THREE.Material {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWind = uniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_GLSL}`);
  };
  material.customProgramCacheKey = () => 'wind-v1';
  return material;
}
