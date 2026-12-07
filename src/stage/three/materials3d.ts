import * as THREE from 'three';
import { createFoliageSSSMaterial } from './foliageSSS';
import { createFresnelGlassMaterial } from './fresnelGlass';
import type { Material3DPreset, PbrOverrides } from '../../types/motionDoc';
import { createToonMaterial } from './toon3d';

let cachedStudioEnvTexture: THREE.DataTexture | null = null;
const microTextureCache = new Map<'clay' | 'metal' | 'paper', THREE.DataTexture>();

function createMicroTexture(kind: 'clay' | 'metal' | 'paper'): THREE.DataTexture {
  const cached = microTextureCache.get(kind);
  if (cached) return cached;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  let seed = kind === 'clay' ? 104729 : kind === 'metal' ? 224737 : 350377;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < size; y++) {
    const rowStreak = kind === 'metal' ? (rand() - 0.5) * 44 : 0;
    for (let x = 0; x < size; x++) {
      let v = 128;
      if (kind === 'clay') {
        const wave = Math.sin(x * 0.45) * Math.cos(y * 0.45) * 14;
        v = 128 + wave + (rand() - 0.5) * 26;
      } else if (kind === 'metal') {
        v = 128 + rowStreak + Math.sin(x * 0.25) * 8 + (rand() - 0.5) * 18;
      } else {
        const fiber = Math.sin((x + y) * 0.6) * 10;
        v = 128 + fiber + (rand() - 0.5) * 42;
      }
      const clamped = Math.max(0, Math.min(255, Math.round(v)));
      const idx = (y * size + x) * 4;
      data[idx] = clamped;
      data[idx + 1] = clamped;
      data[idx + 2] = clamped;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  microTextureCache.set(kind, tex);
  return tex;
}

/**
 * Generates an offline, zero-network procedural HDR-range softbox studio reflection map
 * (warm key softbox + cool sky fill + crisp overhead highlight band) so metallic,
 * vinyl, and frosted-glass 3D materials gleam cleanly in browser & offline MP4 export.
 */
export function getProceduralStudioEnvMap(): THREE.DataTexture {
  if (cachedStudioEnvTexture) return cachedStudioEnvTexture;

  const width = 128;
  const height = 64;
  const data = new Float32Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const v = 1 - y / (height - 1); // 1 = zenith, 0 = floor
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      // Base HDR studio dome gradient + warm floor bounce
      let r = 0.08 + v * 0.24 + (1 - v) * 0.06;
      let g = 0.09 + v * 0.27 + (1 - v) * 0.05;
      let b = 0.14 + v * 0.36 + (1 - v) * 0.04;

      // High-intensity overhead softbox strip (HDR > 1.0 specular kick)
      if (v > 0.72 && u > 0.18 && u < 0.82) {
        const soft = Math.sin(((u - 0.18) / 0.64) * Math.PI) * ((v - 0.72) / 0.28);
        r += soft * 3.4;
        g += soft * 3.3;
        b += soft * 3.15;
      }

      // Warm key window at u ~ 0.25
      const dKey = Math.hypot(u - 0.25, v - 0.54);
      if (dKey < 0.22) {
        const k = (1 - dKey / 0.22) ** 2;
        r += k * 2.4;
        g += k * 2.05;
        b += k * 1.65;
      }

      // Cool cyan rim panel at u ~ 0.78
      const dRim = Math.hypot(u - 0.78, v - 0.5);
      if (dRim < 0.2) {
        const k = (1 - dRim / 0.2) ** 2;
        r += k * 0.85;
        g += k * 1.9;
        b += k * 2.8;
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  cachedStudioEnvTexture = tex;
  return tex;
}

export interface MaterialBuildOptions {
  preset: Material3DPreset;
  colorHex: string;
  roughnessOverride?: number;
  metalnessOverride?: number;
  pbr?: PbrOverrides;
  rimTintHex?: string;
  opacity?: number;
  tipFade?: number;
  silhouetteState?: 'normal' | 'flashNegative' | 'flatSilhouette';
  isAccentSubpart?: boolean;
  tier?: 'low' | 'balanced' | 'cinema';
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

function applyPbrOverridesAndDarkCalibration(
  mat: THREE.MeshPhysicalMaterial,
  baseColor: THREE.Color,
  pbr?: PbrOverrides,
): THREE.MeshPhysicalMaterial {
  // Deep dark albedo contrast calibration: damp default white sheen & high ambient env lift on near-black colors (< 6% luma)
  // so dark obsidian/chitin/anodized surfaces stay rich deep black instead of milky mid-grey plastic.
  const luma = 0.2126 * baseColor.r + 0.7152 * baseColor.g + 0.0722 * baseColor.b;
  if (luma < 0.06) {
    if (pbr?.sheen === undefined) mat.sheen = Math.min(mat.sheen, 0.12);
    if (pbr?.envMapIntensity === undefined) mat.envMapIntensity = Math.min(mat.envMapIntensity, 0.42);
  }
  if (!pbr) return mat;
  if (pbr.roughness !== undefined) mat.roughness = pbr.roughness;
  if (pbr.metalness !== undefined) mat.metalness = pbr.metalness;
  if (pbr.clearcoat !== undefined) mat.clearcoat = pbr.clearcoat;
  if (pbr.clearcoatRoughness !== undefined) mat.clearcoatRoughness = pbr.clearcoatRoughness;
  if (pbr.sheen !== undefined) mat.sheen = pbr.sheen;
  if (pbr.sheenColor !== undefined) mat.sheenColor.set(pbr.sheenColor);
  if (pbr.sheenRoughness !== undefined) mat.sheenRoughness = pbr.sheenRoughness;
  if (pbr.iridescence !== undefined) mat.iridescence = pbr.iridescence;
  if (pbr.iridescenceIOR !== undefined) mat.iridescenceIOR = pbr.iridescenceIOR;
  if (pbr.envMapIntensity !== undefined) mat.envMapIntensity = pbr.envMapIntensity;
  if (pbr.specularIntensity !== undefined) mat.specularIntensity = pbr.specularIntensity;
  return mat;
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
  const useMicro = (opts.tier ?? 'balanced') !== 'low';

  let built: THREE.Material;
  switch (opts.preset) {
    case 'pixarSoftClay':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.48,
        metalness: opts.metalnessOverride ?? 0.04,
        sheen: 0.72,
        sheenRoughness: 0.55,
        sheenColor,
        clearcoat: 0.08,
        bumpMap: useMicro ? createMicroTexture('clay') : null,
        bumpScale: useMicro ? 0.006 : 0,
        envMap,
        envMapIntensity: 0.65,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'glossyVinylToy':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.16,
        metalness: opts.metalnessOverride ?? 0.06,
        clearcoat: 0.92,
        clearcoatRoughness: 0.1,
        sheen: 0.25,
        sheenColor,
        envMap,
        envMapIntensity: 1.15,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'brushedMetal':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.26,
        metalness: opts.metalnessOverride ?? 0.86,
        clearcoat: 0.3,
        clearcoatRoughness: 0.25,
        bumpMap: useMicro ? createMicroTexture('metal') : null,
        bumpScale: useMicro ? 0.011 : 0,
        envMap,
        envMapIntensity: 1.45,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'frostedGlass':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor.clone().lerp(new THREE.Color('#FFFFFF'), 0.45),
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
      break;

    case 'fresnelGlass':
      built = createFresnelGlassMaterial({
        colorHex: opts.colorHex,
        opacity,
        rimTintHex: opts.rimTintHex,
        tipFade: opts.tipFade,
        envMap,
      });
      break;

    case 'foliageSSS':
      built = createFoliageSSSMaterial({ colorHex: opts.colorHex, opacity });
      break;

    case 'toonCel':
    case 'toonInk':
      built = withOpacity(createToonMaterial(opts.colorHex), opacity);
      break;

    case 'anime':
      built = withOpacity(createToonMaterial(opts.colorHex, { rim: true, rimColor: opts.rimTintHex, rimStrength: 0.6 }), opacity);
      break;

    case 'mattePaperCraft':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.88,
        metalness: 0.0,
        sheen: 0.2,
        sheenColor,
        bumpMap: useMicro ? createMicroTexture('paper') : null,
        bumpScale: useMicro ? 0.015 : 0,
        envMap,
        envMapIntensity: 0.3,
        transparent: opacity < 1,
        opacity,
      });
      break;
  }
  return built instanceof THREE.MeshPhysicalMaterial
    ? applyPbrOverridesAndDarkCalibration(built, baseColor, opts.pbr)
    : built;
}
