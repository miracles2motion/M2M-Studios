import * as THREE from 'three';
import { createFoliageSSSMaterial } from './foliageSSS';
import { createFresnelGlassMaterial } from './fresnelGlass';
import type { EnvPreset, Material3DPreset, PbrOverrides } from '../../types/motionDoc';
import {
  getProceduralMaterialMaps,
  isProceduralPbrPreset,
  proceduralMapsToCanvas,
  type ProceduralPbrPreset,
} from '../../engine3d/proceduralMaterials';
import { createToonMaterial } from './toon3d';
import { applyZeroUvProceduralPbr, createPhysicalSkyMaterial, createStudioRig } from './proceduralPbr3d';

export type ReflectionEnvPreset = 'studio' | 'city' | 'sunset' | 'neon' | 'none' | EnvPreset;
export type ActiveReflectionEnvPreset = Exclude<ReflectionEnvPreset, 'none'>;

const cachedEnvTextures = new Map<string, THREE.DataTexture>();

export interface EnvBounceSettings { envBounceColor?: string; envBounceIntensity?: number }
const HEX_BOUNCE = /^#[0-9a-f]{6}$/i;
const clampBounce = (value: number) => Math.max(0, Math.min(2, value));

/** Field-wise precedence: layer > enabled beat override > document. Intensity is resolved only after color inheritance. */
export function resolveEnvBounce(background: EnvBounceSettings = {}, layer: EnvBounceSettings = {}): { envBounceColor?: string; envBounceIntensity: number } {
  const rawColor = layer.envBounceColor ?? background.envBounceColor;
  const rawIntensity = layer.envBounceIntensity ?? background.envBounceIntensity;
  const color = typeof rawColor === 'string' && HEX_BOUNCE.test(rawColor) ? rawColor.toUpperCase() : undefined;
  const intensity = typeof rawIntensity === 'number' && Number.isFinite(rawIntensity) ? clampBounce(rawIntensity) : 0.6;
  return { envBounceColor: color, envBounceIntensity: intensity };
}

export function reflectionEnvKey(preset: ReflectionEnvPreset, bounce: EnvBounceSettings = {}): string {
  const resolved = resolveEnvBounce(bounce);
  const active = preset === 'studioSoftbox' ? 'studio' : preset;
  return `${active}|${resolved.envBounceColor && resolved.envBounceIntensity > 0 ? `${resolved.envBounceColor}:${resolved.envBounceIntensity}` : ''}`;
}

export function layerReflectionPreset(layer: { envPreset?: EnvPreset; envIntensity?: number } & EnvBounceSettings, background: { envPreset?: EnvPreset; reflectionEnv?: ReflectionEnvPreset; envIntensity?: number } & EnvBounceSettings): ReflectionEnvPreset | undefined {
  if (layer.envPreset !== undefined) return layer.envPreset;
  if (layer.envIntensity !== undefined || layer.envBounceColor !== undefined || background.envPreset !== undefined || background.reflectionEnv !== undefined || background.envBounceColor !== undefined) return resolveReflectionEnv(background.envPreset, background.reflectionEnv);
  return undefined;
}

export function resolveReflectionEnv(preset?: EnvPreset, legacy?: ReflectionEnvPreset): ReflectionEnvPreset {
  if (preset) return preset;
  return legacy ?? 'studio';
}

export function envIntensityValue(value?: number): number { return value === undefined || !Number.isFinite(value) ? 1 : Math.max(0, Math.min(2, value)); }

/** Applies explicit layer/background environment without changing legacy material-specific reflection strengths. */
export function applyEnvironmentToGroup(group: THREE.Object3D, preset?: ReflectionEnvPreset, intensity?: number, bounce: EnvBounceSettings = {}): void {
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      if (preset === undefined && intensity === undefined && !material.userData.m2mEnvApplied) continue;
      if (!material.userData.m2mEnvApplied) {
        material.userData.m2mEnvApplied = true;
        material.userData.baseEnvIntensity = material.envMapIntensity;
        material.userData.baseEnvMap = material.envMap;
      }
      const nextMap = preset === undefined ? material.userData.baseEnvMap ?? null : preset === 'none' ? null : getProceduralStudioEnvMap(preset, bounce);
      if (material.envMap !== nextMap) { material.envMap = nextMap; material.needsUpdate = true; }
      const nextIntensity = intensity !== undefined && (preset !== undefined || material.envMap !== null)
        ? material.userData.baseEnvIntensity * envIntensityValue(intensity)
        : material.userData.baseEnvIntensity;
      if (material.envMapIntensity !== nextIntensity) material.envMapIntensity = nextIntensity;
    }
  });
}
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
 * Wave 3A §1.2 (W3-G1): a rectangular studio softbox with a feathered edge.
 *
 * `feather` is the fraction of the box taken by the falloff (15..30% per the
 * spec); the inner `1 - feather` region is full output and the outer ring
 * ramps `1 -> 0` on a raised cosine, so the box edge is a soft gradient
 * instead of the hard `if (u > a && u < b)` wall that used to clip specular
 * highlights into visible rectangles. Returns 0 outside the box.
 */
export function featheredSoftbox(
  u: number,
  v: number,
  opts: { centerU: number; centerV: number; halfU: number; halfV: number; feather?: number }
): number {
  const { centerU, centerV, halfU, halfV } = opts;
  const feather = Math.min(0.3, Math.max(0.15, opts.feather ?? 0.22));
  const du = Math.abs(u - centerU) / Math.max(1e-6, halfU);
  const dv = Math.abs(v - centerV) / Math.max(1e-6, halfV);
  const d = Math.max(du, dv);
  if (d >= 1) return 0;
  const inner = 1 - feather;
  if (d <= inner) return 1;
  const t = (d - inner) / feather;
  return 0.5 + 0.5 * Math.cos(Math.PI * t);
}

/**
 * Generates an offline, zero-network procedural HDR-range reflection map
 * for the selected 3D Reflection Environment (`studio | city | sunset | neon`),
 * decoupled from the 2D stage background so metallic, vinyl, and frosted-glass
 * 3D materials gleam cleanly in browser & offline MP4 export.
 */
export function getProceduralStudioEnvMap(
  preset: ActiveReflectionEnvPreset = 'studio',
  bounce: EnvBounceSettings = {}
): THREE.DataTexture {
  if (preset === 'studioSoftbox') preset = 'studio';
  const key = reflectionEnvKey(preset, bounce);
  const cached = cachedEnvTextures.get(key);
  if (cached) return cached;

  const width = 128;
  const height = 64;
  const data = new Float32Array(width * height * 4);
  const bounceSpec = resolveEnvBounce(bounce);
  const bounceColor = bounceSpec.envBounceColor && bounceSpec.envBounceIntensity > 0 ? new THREE.Color(bounceSpec.envBounceColor) : null;

  for (let y = 0; y < height; y++) {
    const v = 1 - y / (height - 1); // 1 = zenith, 0 = floor
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      let r = 0;
      let g = 0;
      let b = 0;

      if (preset === 'highContrastChrome') {
        r = g = b = 0.025 + v * 0.04;
        // Two feathered softboxes: a narrow vertical key strip and a broad rim.
        const strip = featheredSoftbox(u, v, { centerU: 0.2, centerV: 0.68, halfU: 0.075, halfV: 0.27, feather: 0.28 });
        const edge = featheredSoftbox(u, v, { centerU: 0.76, centerV: 0.48, halfU: 0.06, halfV: 0.45, feather: 0.3 });
        r += strip * 6 + edge * 3; g += strip * 6 + edge * 3.5; b += strip * 6 + edge * 4;
      } else if (preset === 'warmEditorial') {
        r = 0.16 + v * 0.24; g = 0.10 + v * 0.18; b = 0.08 + v * 0.12;
        const key = featheredSoftbox(u, v, { centerU: 0.3, centerV: 0.62, halfU: 0.24, halfV: 0.36, feather: 0.3 });
        const fill = featheredSoftbox(u, v, { centerU: 0.8, centerV: 0.4, halfU: 0.33, halfV: 0.33, feather: 0.3 });
        r += key * 3.7 + fill * 0.5; g += key * 2.7 + fill * 0.8; b += key * 1.4 + fill * 1.1;
      } else if (preset === 'darkNeon') {
        r = 0.012; g = 0.015; b = 0.035 + v * 0.05;
        const magenta = Math.exp(-(((u - 0.25) / 0.08) ** 2)) * Math.exp(-(((v - 0.52) / 0.18) ** 2));
        const cyan = Math.exp(-(((u - 0.78) / 0.06) ** 2)) * Math.exp(-(((v - 0.6) / 0.24) ** 2));
        r += magenta * 4.5 + cyan * 0.2; g += magenta * 0.25 + cyan * 3.8; b += magenta * 3.2 + cyan * 4.5;
      } else if (preset === 'luxuryStripStudio') {
        // Macro 3D (v0.13.5): neutral luxury studio — broad even softbox strips
        // with a satin floor bounce, tuned for anisotropic metal highlights.
        const floorBounce = (1 - v) * 0.34;
        r = 0.03 + v * 0.05 + floorBounce * 0.42;
        g = 0.03 + v * 0.05 + floorBounce * 0.4;
        b = 0.035 + v * 0.055 + floorBounce * 0.38;
        // Wave 3A §1.2: broad feathered softbox strips (22% cosine edge) with a
        // gentle along-length cosine so anisotropic metal highlights stay smooth.
        const strip = (centerV: number, widthV: number, gain: number): number => {
          const box = featheredSoftbox(u, v, { centerU: 0.5, centerV, halfU: 0.62, halfV: widthV, feather: 0.22 });
          const along = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
          return box * gain * along;
        };
        const key = strip(0.74, 0.1, 4.6);
        const fill = strip(0.56, 0.055, 2.1);
        const rim = strip(0.38, 0.04, 1.2);
        r += key + fill * 0.96 + rim * 0.9;
        g += key + fill + rim * 0.97;
        b += key * 1.02 + fill * 1.04 + rim * 1.06;
      } else if (preset === 'city') {
        // Cool urban overcast sky dome + concrete ground bounce
        r = 0.09 + v * 0.26 + (1 - v) * 0.08;
        g = 0.11 + v * 0.31 + (1 - v) * 0.08;
        b = 0.16 + v * 0.42 + (1 - v) * 0.09;

        // Bright architectural horizon band (glass skyline reflection)
        const horizonBand = Math.exp(-(((v - 0.5) / 0.09) ** 2));
        const skylineRipple = 0.65 + 0.35 * Math.sin(u * Math.PI * 14) * Math.cos(u * Math.PI * 6);
        r += horizonBand * skylineRipple * 1.45;
        g += horizonBand * skylineRipple * 1.55;
        b += horizonBand * skylineRipple * 1.85;

        // Warm street-level window cluster at u ~ 0.32
        const dWarm = Math.hypot(u - 0.32, v - 0.44);
        if (dWarm < 0.18) {
          const k = (1 - dWarm / 0.18) ** 2;
          r += k * 2.3;
          g += k * 1.65;
          b += k * 0.9;
        }
        // Cool steel tower glint at u ~ 0.72
        const dCool = Math.hypot(u - 0.72, v - 0.64);
        if (dCool < 0.2) {
          const k = (1 - dCool / 0.2) ** 2;
          r += k * 1.1;
          g += k * 1.75;
          b += k * 2.6;
        }
      } else if (preset === 'sunset') {
        // Deep violet zenith transitioning to fiery amber-coral horizon
        r = 0.14 + (1 - v) * 0.34 + v * 0.12;
        g = 0.07 + (1 - v) * 0.16 + v * 0.08;
        b = 0.16 + v * 0.32 + (1 - v) * 0.08;

        // Glowing golden-orange horizon band
        const horizonGlow = Math.exp(-(((v - 0.48) / 0.12) ** 2));
        r += horizonGlow * 2.4;
        g += horizonGlow * 1.15;
        b += horizonGlow * 0.45;

        // Low golden sun disc at u ~ 0.28, v ~ 0.52
        const dSun = Math.hypot(u - 0.28, v - 0.52);
        if (dSun < 0.16) {
          const k = (1 - dSun / 0.16) ** 2;
          r += k * 4.2;
          g += k * 2.55;
          b += k * 1.05;
        }
        // Soft magenta dusk bounce on opposite side
        const dDusk = Math.hypot(u - 0.78, v - 0.58);
        if (dDusk < 0.24) {
          const k = (1 - dDusk / 0.24) ** 2;
          r += k * 1.35;
          g += k * 0.48;
          b += k * 1.45;
        }
      } else if (preset === 'neon') {
        // Deep midnight studio dome
        r = 0.03 + v * 0.06;
        g = 0.03 + v * 0.05;
        b = 0.07 + v * 0.14;

        // Overhead ultraviolet strip — feathered (Wave 3A §1.2).
        const uvStrip = featheredSoftbox(u, v, { centerU: 0.5, centerV: 0.88, halfU: 0.35, halfV: 0.12, feather: 0.25 });
        r += uvStrip * 1.8;
        g += uvStrip * 0.55;
        b += uvStrip * 3.4;
        // Electric magenta panel at u ~ 0.24
        const dMag = Math.hypot(u - 0.24, v - 0.52);
        if (dMag < 0.22) {
          const k = (1 - dMag / 0.22) ** 2;
          r += k * 3.6;
          g += k * 0.4;
          b += k * 2.3;
        }
        // Electric cyan rim panel at u ~ 0.76
        const dCyan = Math.hypot(u - 0.76, v - 0.5);
        if (dCyan < 0.22) {
          const k = (1 - dCyan / 0.22) ** 2;
          r += k * 0.25;
          g += k * 2.85;
          b += k * 3.8;
        }
      } else if (preset === 'physicalSky') {
        // v0.14.4 (G7): Rayleigh-blue sky IBL — hazy horizon, deep zenith and a
        // Mie sun disc. Deliberately distinct from the default studio dome (the
        // old silent fall-through); pairs with createPhysicalSkyMaterial.
        const t = Math.pow(Math.min(1, Math.max(0, (v - 0.08) / 0.86)), 0.8);
        r = 0.66 + (0.13 - 0.66) * t;
        g = 0.74 + (0.31 - 0.74) * t;
        b = 0.86 + (0.72 - 0.86) * t;
        const dsun = Math.hypot(u - 0.62, v - 0.6);
        if (dsun < 0.1) {
          const sun = (1 - dsun / 0.1) ** 2;
          r += sun * 5.2;
          g += sun * 4.6;
          b += sun * 3.4;
        } else {
          const glow = Math.exp(-(((dsun - 0.1) / 0.16) ** 2)) * 0.5;
          r += glow;
          g += glow * 0.92;
          b += glow * 0.7;
        }
      } else {
        // Default 'studio': HDR studio dome gradient + warm floor bounce
        r = 0.08 + v * 0.24 + (1 - v) * 0.06;
        g = 0.09 + v * 0.27 + (1 - v) * 0.05;
        b = 0.14 + v * 0.36 + (1 - v) * 0.04;

        // High-intensity overhead softbox strip (HDR > 1.0 specular kick).
        // Wave 3A §1.2: feathered rectangle (25% cosine edge) — the old hard
        // `u > 0.18 && u < 0.82` test clipped the specular into a visible box.
        const overhead = featheredSoftbox(u, v, { centerU: 0.5, centerV: 0.86, halfU: 0.32, halfV: 0.14, feather: 0.25 });
        r += overhead * 3.4;
        g += overhead * 3.3;
        b += overhead * 3.15;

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
      }

      // Soft rear/lower bounce card. HDR radiance is linear; THREE.Color converts the authored sRGB hex.
      if (bounceColor) {
        const card = Math.exp(-(((u - 0.53) / 0.19) ** 2) - ((v - 0.28) / 0.16) ** 2);
        const gain = card * 4.5 * bounceSpec.envBounceIntensity;
        r += bounceColor.r * gain; g += bounceColor.g * gain; b += bounceColor.b * gain;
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
  cachedEnvTextures.set(key, tex);
  return tex;
}

/**
 * Wave 3A §1.2: the PMREM prefilter cache, shared by the Stage preview and the
 * MP4 export renderer — one bake per (renderer, preset + bounce) instead of a
 * per-frame `PMREMGenerator` in export. LRU-capped and released with the
 * renderer (context loss / engine dispose).
 */
const pmremByRenderer = new WeakMap<THREE.WebGLRenderer, Map<string, THREE.WebGLRenderTarget>>();
const PMREM_SHARED_MAX = 8;

export function acquireStudioEnvRT(
  renderer: THREE.WebGLRenderer,
  preset: ActiveReflectionEnvPreset,
  bounce: EnvBounceSettings = {}
): THREE.WebGLRenderTarget {
  const key = reflectionEnvKey(preset === 'studioSoftbox' ? 'studio' : preset, bounce);
  let map = pmremByRenderer.get(renderer);
  if (!map) {
    map = new Map<string, THREE.WebGLRenderTarget>();
    pmremByRenderer.set(renderer, map);
  }
  const hit = map.get(key);
  if (hit) {
    // LRU touch so hot environments survive eviction pressure.
    map.delete(key);
    map.set(key, hit);
    return hit;
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(getProceduralStudioEnvMap(preset, bounce));
  pmrem.dispose();
  map.set(key, rt);
  while (map.size > PMREM_SHARED_MAX) {
    const oldest = map.keys().next().value as string;
    map.get(oldest)?.dispose();
    map.delete(oldest);
  }
  return rt;
}

/** Drops every cached prefilter for one renderer (context loss / dispose). */
export function releaseStudioEnvRTs(renderer: THREE.WebGLRenderer): void {
  const map = pmremByRenderer.get(renderer);
  if (!map) return;
  for (const rt of map.values()) rt.dispose();
  pmremByRenderer.delete(renderer);
}

/** Context loss: drop the source equirect textures too (rebuilt on demand). */
export function disposeProceduralEnvMaps(): void {
  for (const tex of cachedEnvTextures.values()) tex.dispose();
  cachedEnvTextures.clear();
}

/** v0.14.4 (G7): marker names for the installed physical-sky nodes. */
export const PHYSICAL_SKY_DOME = 'm2mPhysicalSkyDome';
const PHYSICAL_SKY_RIG = 'm2mPhysicalSkyRig';

/**
 * Part 0.3 (W3-G0): the legacy default rig (`fillLight` / `keyLight` /
 * `rimLight` — direct children of the foreground scene) and the auto-scaled
 * `createStudioRig` point lights must NEVER light the same frame: together
 * they white the scene out to flat gray. While the physical-sky rig is
 * installed every other direct light of the foreground scene is parked at
 * intensity 0 (recorded once in `userData`) and restored on deactivation.
 * Called every frame, so a per-frame rig-preset write can never undo it.
 */
function parkLegacyRigLights(host: THREE.Object3D | null, park: boolean): void {
  if (!host) return;
  for (const child of host.children) {
    if (!child || !(child as THREE.Light).isLight) continue;
    if (child.name === PHYSICAL_SKY_RIG) continue;
    const light = child as THREE.Light;
    if (park) {
      // Record the authored intensity once, then re-zero EVERY frame: the rig
      // preset writes `fillLight.intensity` earlier in the same frame.
      if (light.userData.m2mSkyParked === undefined) light.userData.m2mSkyParked = light.intensity;
      light.intensity = 0;
    } else if (light.userData.m2mSkyParked !== undefined) {
      light.intensity = light.userData.m2mSkyParked as number;
      delete light.userData.m2mSkyParked;
    }
  }
}

function disposeSkyNodes(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
  });
}

export interface PhysicalSkyScenes {
  /** Scene rendered behind the foreground pass (the dome backdrop lives here). */
  background: THREE.Object3D | null;
  /** Foreground scene (the auto-scaled 3-point studio rig lives here). */
  foreground: THREE.Object3D | null;
}

/**
 * Installs or removes the physical-sky dome (background scene) + 3-point studio
 * rig (foreground scene) exactly when the effective envPreset is "physicalSky".
 * Idempotent per scene and side-effect-free when the state already matches, so
 * the Stage preview and the MP4 export renderer can call it every frame and
 * stay pixel-identical (G7).
 */
export function syncPhysicalSkyScenes(
  scenes: PhysicalSkyScenes,
  active: boolean,
  getBounds: () => THREE.Box3
): void {
  const domeHost = scenes.background;
  const rigHost = scenes.foreground;
  const existingDome = domeHost?.getObjectByName(PHYSICAL_SKY_DOME);
  const existingRig = rigHost?.getObjectByName(PHYSICAL_SKY_RIG);
  if (!active) {
    parkLegacyRigLights(rigHost, false);
    if (existingDome && domeHost) {
      domeHost.remove(existingDome);
      disposeSkyNodes(existingDome);
    }
    if (existingRig && rigHost) rigHost.remove(existingRig);
    return;
  }
  // Single-rig exposure (Part 0.3): park the legacy 3-point rig FIRST so the
  // already-installed early return below cannot leave both rigs lighting.
  parkLegacyRigLights(rigHost, true);
  if (existingDome && existingRig) return; // already installed — idempotent
  let bounds = getBounds();
  const finite =
    Number.isFinite(bounds.min.x) && Number.isFinite(bounds.min.y) && Number.isFinite(bounds.min.z) &&
    Number.isFinite(bounds.max.x) && Number.isFinite(bounds.max.y) && Number.isFinite(bounds.max.z);
  if (!finite || bounds.isEmpty()) {
    bounds = new THREE.Box3(new THREE.Vector3(-2, -2, -2), new THREE.Vector3(2, 2, 2));
  }
  if (!existingDome && domeHost) {
    const size = bounds.getSize(new THREE.Vector3());
    // The dome must enclose both cameras (far plane 60): clamp radius 20..40.
    const radius = Math.min(40, Math.max(20, Math.max(size.x, Math.max(size.y, size.z)) * 3));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), createPhysicalSkyMaterial());
    dome.name = PHYSICAL_SKY_DOME;
    dome.position.copy(bounds.getCenter(new THREE.Vector3()));
    dome.frustumCulled = false;
    // Part 0.3: the dome is the backdrop — draw it behind every other object
    // so no later pass can paint an opaque wall over the Rayleigh/Mie sky.
    dome.renderOrder = -1000;
    domeHost.add(dome);
  }
  if (!existingRig && rigHost) {
    const rigGroup = new THREE.Group();
    rigGroup.name = PHYSICAL_SKY_RIG;
    for (const light of createStudioRig(bounds).lights) rigGroup.add(light);
    rigHost.add(rigGroup);
  }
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

/**
 * Below this, `transmission` is a tint, not refraction — no transmission pass.
 *
 * v0.14.12 (Addendum 2): moved here from `proceduralForeground3d.ts` so the
 * ParametricScript3D material path (`parametric/sceneBridge.ts`) can share the
 * exact same router without importing a module that already imports it back.
 * `proceduralForeground3d` re-exports these three names, so every existing
 * importer keeps working.
 */
export const LOW_TRANSMISSION_MAX = 0.25;

/**
 * True when a material must opt into Three.js's transmission pass (a second
 * full-scene opaque render). Everything at or under `LOW_TRANSMISSION_MAX`
 * uses the cheap Fresnel/clearcoat stand-in instead.
 */
export function usesTransmissionPass(transmission: number): boolean {
  return Number.isFinite(transmission) && transmission > LOW_TRANSMISSION_MAX;
}

/**
 * v0.14.13: three builds the anisotropic tangent frame from screen derivatives
 * of `uv` (`getTangentFrame`). Parametric geometry carries no UV attribute, so
 * the frame comes back zero-length, `dotTH`/`dotBH` are identically zero and
 * `D_GGX_Anisotropic` reduces to `1 / (PI * a2 * dotNH^4)` — Inf/NaN pixels
 * that Android WebGL2 renders as the harsh 1-bit black/white static reported
 * on every `brushed_steel` part. Finishes without `anisotropy` (`gold`,
 * `fabric`) never enter that path, which is why they stayed clean.
 *
 * The satin look comes from the procedural `brush` grain instead, so anisotropy
 * is forced off wherever there is no usable tangent frame. Returns true when
 * the material was changed (the caller must treat that as a program rebuild).
 */
export function disableAnisotropyWithoutUv(
  mat: THREE.MeshPhysicalMaterial,
  geometry?: THREE.BufferGeometry | null
): boolean {
  if (!(mat.anisotropy > 0) || !geometry) return false;
  let usable = geometry.userData.m2mUvUsable as boolean | undefined;
  if (usable === undefined) {
    const uv = geometry.attributes.uv;
    if (uv && uv.count > 0) {
      const n = Math.min(uv.count, 256);
      let nonzero = false;
      for (let i = 0; i < n && !nonzero; i++) {
        if (uv.getX(i) !== 0 || uv.getY(i) !== 0) nonzero = true;
      }
      usable = nonzero;
    } else {
      usable = Boolean(geometry.attributes.tangent);
    }
    geometry.userData.m2mUvUsable = usable;
  }
  // A real tangent frame is fine — leave the authored anisotropy alone.
  if (usable) return false;
  mat.anisotropy = 0;
  mat.needsUpdate = true;
  return true;
}

/** Glassy jewel look without the transmission pass (v0.14.9 Fix 3). */
export function applyLowTransmissionGem(
  material: THREE.MeshPhysicalMaterial,
  transmission: number,
  opacity: number
): void {
  const t = Math.min(1, Math.max(0, transmission));
  material.transmission = 0;
  material.transparent = true;
  // Slightly see-through, but never fully clear — the authored colour reads
  // as a body tint instead of vanishing.
  material.opacity = Math.min(1, opacity * (0.55 + 0.45 * t));
  material.depthWrite = t < 0.5;
  material.roughness = Math.min(material.roughness, 0.08);
  material.clearcoat = 1;
  material.clearcoatRoughness = 0.04;
  material.ior = 1.77; // gem-grade Fresnel (ruby/sapphire)
  material.specularIntensity = 1;
  material.envMapIntensity = Math.max(material.envMapIntensity, 1.35);
}

/**
 * Route a material's `transmission` through the shared gem/hero split:
 * `<= LOW_TRANSMISSION_MAX` gets the cheap Fresnel/clearcoat stand-in, above it
 * opts into Three.js's refractive pass (docs: `pbr.transmission <= 0.25` gem
 * fast-path vs `> 0.25` refractive hero-glass).
 */
export function applyTransmissionRouting(
  mat: THREE.MeshPhysicalMaterial,
  transmission: number,
  opacity: number
): void {
  const t = Math.min(1, Math.max(0, transmission));
  if (!Number.isFinite(t) || t <= 0) {
    mat.transmission = 0;
    return;
  }
  if (usesTransmissionPass(t)) {
    mat.transmission = t;
    mat.transparent = true;
    mat.opacity = opacity;
    if (!(mat.thickness > 0)) mat.thickness = 0.7;
    if (!(mat.ior > 1)) mat.ior = 1.45;
  } else {
    applyLowTransmissionGem(mat, t, opacity);
  }
  mat.needsUpdate = true;
}

export function applyPbrOverridesAndDarkCalibration(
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
  // Zero-UV procedural PBR (spec 2.4 G7): preset table + 12 patterns.
  if (pbr) applyZeroUvProceduralPbr(mat, pbr);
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
  // Macro 3D (v0.13.5): advanced PBR knobs (three MeshPhysicalMaterial).
  if (pbr.anisotropy !== undefined) mat.anisotropy = pbr.anisotropy;
  if (pbr.anisotropyRotation !== undefined) mat.anisotropyRotation = pbr.anisotropyRotation;
  if (pbr.ior !== undefined) mat.ior = pbr.ior;
  if (pbr.thickness !== undefined) mat.thickness = pbr.thickness;
  if (pbr.attenuationColor !== undefined) mat.attenuationColor.set(pbr.attenuationColor);
  if (pbr.attenuationDistance !== undefined) mat.attenuationDistance = pbr.attenuationDistance;
  if (pbr.dispersion !== undefined) mat.dispersion = pbr.dispersion;
  // v0.14.12 (Addendum 2): `transmission` was absent from pbrOverridesSchema,
  // so import/export silently dropped it AND this function never applied it —
  // a node override could not make a part transmissive at all. Now it routes
  // through the same <= 0.25 gem fast-path / > 0.25 hero-glass split the rest
  // of the engine uses.
  if (pbr.transmission !== undefined) applyTransmissionRouting(mat, pbr.transmission, mat.opacity);
  // v0.14.12 (Addendum 1): anisotropy feeds tangent-space denominators in the
  // GGX term; keep it inside [0, 1] so a bad import cannot divide by zero.
  if (pbr.anisotropy !== undefined) mat.anisotropy = Math.min(1, Math.max(0, pbr.anisotropy));
  // v0.14.12 (Addendum 1): ior 0 (or a non-finite value) makes the Fresnel
  // term NaN and the part renders pure black.
  if (pbr.ior !== undefined) mat.ior = Number.isFinite(pbr.ior) ? Math.min(2.5, Math.max(1, pbr.ior)) : 1.5;
  return mat;
}

/**
 * Milestone C Slice C2b: deterministic seed for procedural PBR maps, derived from the
 * layer color so the same color + preset always resolves to the same cached maps in
 * both Stage and MP4 export (pure integer FNV-1a, no `Math.random`).
 */
function proceduralSeedForColor(colorHex: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < colorHex.length; i++) {
    h ^= colorHex.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const PROCEDURAL_BUMP_SCALE: Record<ProceduralPbrPreset, number> = {
  brushedMetal: 0.011,
  marble: 0.008,
  woodGrain: 0.012,
  concrete: 0.02,
  wovenFabric: 0.018,
  frostedCeramic: 0.005,
  anodizedNoise: 0.01,
};

/**
 * Attaches cached procedural albedo/roughness/bump maps (`Three.CanvasTexture`,
 * repeat wrapping) to a physical material. No-ops outside a DOM runtime
 * (`proceduralMapsToCanvas` returns null) so SSR/tests keep the base PBR params.
 */
interface ProceduralPbrTextureTrio {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * v0.14.11 (Fix E): ONE CanvasTexture trio per `(preset, seed, size)` instead
 * of one per MATERIAL.
 *
 * The pixel data was already LRU-cached by `getProceduralMaterialMaps`, but
 * every call still minted three fresh `THREE.CanvasTexture`. The Caliber 01
 * Watch's ~51 `brushedMetal` / `wovenFabric` / `anodizedNoise` parts therefore
 * uploaded **153** WebGL textures where ~15 suffice — every one of them visible
 * as `webgl3d_telemetry.textures`.
 */
const proceduralPbrTextureCache = new Map<string, ProceduralPbrTextureTrio>();

/** Drop every cached procedural-PBR texture (mirrors `releaseSurfaceTextureCache`). */
export function releaseProceduralPbrTextures(): void {
  for (const trio of proceduralPbrTextureCache.values()) {
    trio.map.dispose();
    trio.roughnessMap.dispose();
    trio.bumpMap.dispose();
  }
  proceduralPbrTextureCache.clear();
}

function attachProceduralPbrMaps(
  mat: THREE.MeshPhysicalMaterial,
  preset: ProceduralPbrPreset,
  colorHex: string,
  size: number,
): void {
  const seed = proceduralSeedForColor(colorHex);
  const key = `${preset}:${seed}:${size}`;
  const cached = proceduralPbrTextureCache.get(key);
  if (cached) {
    mat.map = cached.map;
    mat.roughnessMap = cached.roughnessMap;
    mat.bumpMap = cached.bumpMap;
    mat.bumpScale = PROCEDURAL_BUMP_SCALE[preset];
    return;
  }
  const maps = getProceduralMaterialMaps(preset, seed, size);
  const albedoCanvas = proceduralMapsToCanvas(maps.albedo, maps.size);
  const roughnessCanvas = proceduralMapsToCanvas(maps.roughness, maps.size);
  const bumpCanvas = proceduralMapsToCanvas(maps.bump, maps.size);
  if (!albedoCanvas || !roughnessCanvas || !bumpCanvas) return;
  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  const roughnessMap = new THREE.CanvasTexture(roughnessCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  // Shared across every material with this key — `disposeObject3dResources`
  // must not free them out from under their siblings (see dispose3d.ts).
  for (const tex of [map, roughnessMap, bumpMap]) tex.userData.m2mSharedProceduralPbr = true;
  proceduralPbrTextureCache.set(key, { map, roughnessMap, bumpMap });
  mat.map = map;
  mat.roughnessMap = roughnessMap;
  mat.bumpMap = bumpMap;
  mat.bumpScale = PROCEDURAL_BUMP_SCALE[preset];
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

    // Milestone C Slice C2b: procedural PBR presets. Base physical params below;
    // cached albedo/roughness/bump maps are attached after the switch so Stage and
    // export share the identical path (brushedMetal is upgraded in place — its base
    // params are unchanged and the procedural bump supersedes the micro streaks).
    case 'marble':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.3,
        metalness: opts.metalnessOverride ?? 0.02,
        clearcoat: 0.35,
        clearcoatRoughness: 0.25,
        envMap,
        envMapIntensity: 0.8,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'woodGrain':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.5,
        metalness: opts.metalnessOverride ?? 0.0,
        clearcoat: 0.12,
        clearcoatRoughness: 0.4,
        sheen: 0.3,
        sheenRoughness: 0.6,
        sheenColor,
        envMap,
        envMapIntensity: 0.55,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'concrete':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.85,
        metalness: opts.metalnessOverride ?? 0.0,
        envMap,
        envMapIntensity: 0.35,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'wovenFabric':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.9,
        metalness: opts.metalnessOverride ?? 0.0,
        sheen: 0.5,
        sheenRoughness: 0.7,
        sheenColor,
        envMap,
        envMapIntensity: 0.3,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'frostedCeramic':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.32,
        metalness: opts.metalnessOverride ?? 0.0,
        clearcoat: 0.6,
        clearcoatRoughness: 0.3,
        envMap,
        envMapIntensity: 0.9,
        transparent: opacity < 1,
        opacity,
      });
      break;

    case 'anodizedNoise':
      built = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        roughness: opts.roughnessOverride ?? 0.3,
        metalness: opts.metalnessOverride ?? 0.8,
        clearcoat: 0.25,
        clearcoatRoughness: 0.3,
        envMap,
        envMapIntensity: 1.2,
        transparent: opacity < 1,
        opacity,
      });
      break;
  }
  if (built instanceof THREE.MeshPhysicalMaterial && isProceduralPbrPreset(opts.preset)) {
    attachProceduralPbrMaps(built, opts.preset, opts.colorHex, (opts.tier ?? 'balanced') === 'low' ? 128 : 256);
  }
  return built instanceof THREE.MeshPhysicalMaterial
    ? applyPbrOverridesAndDarkCalibration(built, baseColor, opts.pbr)
    : built;
}
