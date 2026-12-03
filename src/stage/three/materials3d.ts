import * as THREE from 'three';
import { createFoliageSSSMaterial } from './foliageSSS';
import type { Material3DPreset } from '../../types/motionDoc';
import { createToonMaterial } from './toon3d';

let cachedStudioEnvTexture: THREE.DataTexture | null = null;

/**
 * Generates an offline, zero-network procedural softbox studio reflection map
 * (warm key softbox + cool sky fill + crisp overhead highlight band) so metallic,
 * vinyl, and frosted-glass 3D materials gleam cleanly in browser & offline MP4 export.
 */
export function getProceduralStudioEnvMap(): THREE.DataTexture {
  if (cachedStudioEnvTexture) return cachedStudioEnvTexture;

  const width = 128;
  const height = 64;
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const v = 1 - y / (height - 1); // 1 = zenith, 0 = floor
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      // Base studio gradient
      let r = 24 + v * 46;
      let g = 26 + v * 50;
      let b = 36 + v * 68;

      // Overhead softbox strip
      if (v > 0.72 && u > 0.18 && u < 0.82) {
        const soft = Math.sin(((u - 0.18) / 0.64) * Math.PI) * ((v - 0.72) / 0.28);
        r += soft * 210;
        g += soft * 206;
        b += soft * 200;
      }

      // Warm key window at u ~ 0.25
      const dKey = Math.hypot(u - 0.25, v - 0.54);
      if (dKey < 0.22) {
        const k = (1 - dKey / 0.22) ** 2;
        r += k * 175;
        g += k * 155;
        b += k * 130;
      }

      // Cool cyan rim panel at u ~ 0.78
      const dRim = Math.hypot(u - 0.78, v - 0.5);
      if (dRim < 0.2) {
        const k = (1 - dRim / 0.2) ** 2;
        r += k * 85;
        g += k * 165;
        b += k * 215;
      }

      const idx = (y * width + x) * 4;
      data[idx] = Math.min(255, Math.round(r));
      data[idx + 1] = Math.min(255, Math.round(g));
      data[idx + 2] = Math.min(255, Math.round(b));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedStudioEnvTexture = tex;
  return tex;
}

export interface MaterialBuildOptions {
  preset: Material3DPreset;
  colorHex: string;
  roughnessOverride?: number;
  metalnessOverride?: number;
  rimTintHex?: string;
  opacity?: number;
  silhouetteState?: 'normal' | 'flashNegative' | 'flatSilhouette';
  isAccentSubpart?: boolean;
}

/**
 * Evaluates iPod/Hardware Silhouette + 1-Frame Negative Shutter Flash state (`kit.py` / `blender.md`):
 * - `flatSilhouetteMode === true && silhouetteFlashAtPct === 0` -> `'flatSilhouette'` throughout
 * - `silhouetteFlashAtPct > 0`:
 *    - before `flashPct`: `'normal'` shaded PBR
 *    - `[flashPct, flashPct + 0.04]`: `'flashNegative'` (1-frame inverted high-contrast shutter flash!)
 *    - after `flashPct + 0.04`: `'flatSilhouette'`
 */
export function resolveSilhouetteState(
  flatSilhouetteMode: boolean,
  silhouetteFlashAtPct: number,
  localProgress: number
): 'normal' | 'flashNegative' | 'flatSilhouette' {
  if (silhouetteFlashAtPct > 0.01) {
    if (localProgress < silhouetteFlashAtPct) return 'normal';
    if (localProgress < silhouetteFlashAtPct + 0.045) return 'flashNegative';
    return 'flatSilhouette';
  }
  return flatSilhouetteMode ? 'flatSilhouette' : 'normal';
}

function withOpacity<T extends THREE.Material>(material: T, opacity: number): T {
  material.transparent = opacity < 1;
  material.opacity = opacity;
  return material;
}

export function createStudio3DMaterial(opts: MaterialBuildOptions): THREE.Material {
  const sil = opts.silhouetteState ?? 'normal';
  if (sil === 'flashNegative') {
    return new THREE.MeshBasicMaterial({
      color: opts.isAccentSubpart ? '#FFFFFF' : '#06070B',
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
    });
  }
  if (sil === 'flatSilhouette') {
    return new THREE.MeshBasicMaterial({
      color: opts.isAccentSubpart ? '#07080D' : '#FFFFFF',
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
    });
  }

  const baseColor = new THREE.Color(opts.colorHex);
  const sheenColor = new THREE.Color(opts.rimTintHex || '#FFFFFF');
  const envMap = getProceduralStudioEnvMap();
  const opacity = opts.opacity ?? 1;

  switch (opts.preset) {
    case 'pixarSoftClay':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.48,
        metalness: opts.metalnessOverride ?? 0.04,
        sheen: 0.72,
        sheenRoughness: 0.55,
        sheenColor,
        clearcoat: 0.08,
        envMap,
        envMapIntensity: 0.55,
        transparent: opacity < 1,
        opacity,
      });

    case 'glossyVinylToy':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.16,
        metalness: opts.metalnessOverride ?? 0.06,
        clearcoat: 0.92,
        clearcoatRoughness: 0.1,
        sheen: 0.25,
        sheenColor,
        envMap,
        envMapIntensity: 1.05,
        transparent: opacity < 1,
        opacity,
      });

    case 'brushedMetal':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.26,
        metalness: opts.metalnessOverride ?? 0.86,
        clearcoat: 0.3,
        clearcoatRoughness: 0.25,
        envMap,
        envMapIntensity: 1.35,
        transparent: opacity < 1,
        opacity,
      });

    case 'frostedGlass':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor.lerp(new THREE.Color('#FFFFFF'), 0.45),
        roughness: opts.roughnessOverride ?? 0.18,
        metalness: 0.0,
        transmission: 0.72,
        thickness: 0.85,
        ior: 1.45,
        clearcoat: 0.8,
        envMap,
        envMapIntensity: 1.2,
        transparent: true,
        opacity: Math.min(opacity, 0.86),
      });

    case 'foliageSSS':
      return createFoliageSSSMaterial({ colorHex: opts.colorHex, opacity });

    case 'toonCel':
    case 'toonInk':
      return withOpacity(createToonMaterial(opts.colorHex), opacity);

    case 'anime':
      return withOpacity(createToonMaterial(opts.colorHex, { rim: true, rimColor: opts.rimTintHex, rimStrength: 0.6 }), opacity);

    case 'mattePaperCraft':
      return new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.88,
        metalness: 0.0,
        sheen: 0.2,
        sheenColor,
        envMap,
        envMapIntensity: 0.25,
        transparent: opacity < 1,
        opacity,
      });
  }
}
