export type ChromePerfPreference = 'auto' | 'low' | 'balanced' | 'cinema';
export type ResolvedChromePerfTier = 'low' | 'balanced' | 'cinema';

export interface ChromeTierProfile {
  tier: ResolvedChromePerfTier;
  /** Macro 3D vertex budget for procedural geometry built under this tier. */
  maxVertices: number;
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  ssao: boolean;
  transmission: boolean;
  cssBloom: boolean;
  assetTier: 'low' | 'mid' | 'high';
  maxPreviewSwarmParticles: number;
  animateOceanNormals: boolean;
}

const STORAGE_KEY = 'm2m_chrome_perf_tier_v1';
const CHANGE_EVENT = 'm2m:chrome-perf-tier-change';

interface WebGlCapabilityProbe {
  softwareRenderer: boolean;
  maxTextureSize: number;
}

let cachedProbe: WebGlCapabilityProbe | null = null;

/**
 * Inspects a live WebGL context once to flag software rasterizers (e.g. SwiftShader)
 * or constrained mobile/integrated GPUs so Chrome low-end devices auto-step down cleanly.
 */
export function probeWebGlCapabilities(gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined): void {
  if (!gl || cachedProbe) return;
  try {
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    let rendererStr = '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    } else {
      rendererStr = String(gl.getParameter(gl.RENDERER) || '');
    }
    const softwareRenderer = /swiftshader|llvmpipe|software|microsoft basic render|warp/i.test(rendererStr);
    cachedProbe = { softwareRenderer, maxTextureSize };
  } catch {
    cachedProbe = { softwareRenderer: false, maxTextureSize: 4096 };
  }
}

export function resetWebGlProbeForTests(): void {
  cachedProbe = null;
}

export function getChromePerfPreference(): ChromePerfPreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'low' || raw === 'balanced' || raw === 'cinema' || raw === 'auto') {
      return raw;
    }
  } catch {
    // ignore storage access issues
  }
  return 'auto';
}

export function setChromePerfPreference(pref: ChromePerfPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, pref);
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: pref }));
  } catch {
    // ignore storage access issues
  }
}

export function onChromePerfPreferenceChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}

/**
 * Resolves the effective runtime quality tier for live preview / Stage rendering.
 * Keeps export deterministic and untouched while making low-end Chrome smooth.
 */
export function resolveChromePerfTier(preference: ChromePerfPreference = getChromePerfPreference()): ResolvedChromePerfTier {
  if (preference !== 'auto') return preference;
  if (typeof navigator === 'undefined') return 'balanced';

  if (cachedProbe?.softwareRenderer || (cachedProbe && cachedProbe.maxTextureSize <= 4096)) {
    return 'low';
  }

  const cores = Number(navigator.hardwareConcurrency || 0);
  const mem = Number((navigator as { deviceMemory?: number }).deviceMemory || 0);
  const isMobileUa = /Android|iPhone|iPad|Mobile|CrOS/i.test(navigator.userAgent || '');

  if ((cores > 0 && cores <= 4) || (mem > 0 && mem <= 4) || (isMobileUa && cores <= 6)) {
    return 'low';
  }
  if ((cores > 0 && cores <= 6) || (mem > 0 && mem <= 8) || isMobileUa) {
    return 'balanced';
  }
  return 'cinema';
}

export function getChromeTierProfile(tier: ResolvedChromePerfTier): ChromeTierProfile {
  switch (tier) {
    case 'low':
      return {
        tier: 'low',
        maxVertices: 60_000,
        maxDpr: 1,
        shadows: false,
        shadowMapSize: 512,
        ssao: false,
        transmission: false,
        cssBloom: false,
        assetTier: 'low',
        maxPreviewSwarmParticles: 1500,
        animateOceanNormals: false,
      };
    case 'balanced':
      return {
        tier: 'balanced',
        maxVertices: 120_000,
        maxDpr: 1.5,
        shadows: true,
        shadowMapSize: 512,
        ssao: true,
        transmission: true,
        cssBloom: true,
        assetTier: 'mid',
        maxPreviewSwarmParticles: 12000,
        animateOceanNormals: true,
      };
    case 'cinema':
      return {
        tier: 'cinema',
        maxVertices: 200_000,
        maxDpr: 2,
        shadows: true,
        shadowMapSize: 1024,
        ssao: true,
        transmission: true,
        cssBloom: true,
        assetTier: 'high',
        maxPreviewSwarmParticles: 100000,
        animateOceanNormals: true,
      };
  }
}
