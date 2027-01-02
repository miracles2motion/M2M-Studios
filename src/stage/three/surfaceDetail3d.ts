/**
 * World engine V4 (Phase C): Surface Detail, Alpha Masks, Procedural Relief,
 * Surface Color Gradients & Mesh-Attachable Custom GLSL Shaders.
 *
 * Composes cleanly inside `onBeforeCompile` alongside `attachDeform` and `foliageSSS`
 * so any procedural 3D mesh or `Group3D` part can combine deform, alpha masks, relief,
 * gradients, and custom vertex/fragment GLSL without shader chunk conflicts.
 */
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import type { ProceduralSurfacePattern, SurfaceGradient, SurfaceMap, SurfaceRelief } from '../../types/motionDoc';

export interface CustomMeshShaderOptions {
  customVertexShader?: string;
  customFragmentShader?: string;
  progress?: number;
}

export interface CustomMeshShaderHandle {
  update: (timeSec: number, progress?: number) => void;
}

function sanitizeGlslSnippet(raw: string | undefined): string {
  const src = (raw ?? '').trim().slice(0, 4000);
  if (!src) return '';
  if (/#version\b|#extension\b|\bgl_FragColor\b\s*=|\bdiscard\b\s*;/.test(src)) {
    // Allow `discard;` in fragment shaders, only strip `#version`/`#extension`
    return src.replace(/#(?:version|extension)[^\n]*\n?/gi, '');
  }
  return src;
}

/**
 * Generates a deterministic 512x512 alpha-cutout texture from an SVG path string.
 * Returns `null` in headless/jsdom environments without 2D canvas support.
 */
export function createAlphaMaskTexture(svgPath: string): THREE.CanvasTexture | null {
  if (!svgPath || typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return null;
  const alphaKey = `alphaMask:${svgPath}`;
  const alphaHit = peekSurfaceTexture<THREE.CanvasTexture>(alphaKey);
  if (alphaHit) return alphaHit;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 512);
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  try {
    const path = new Path2D(svgPath);
    // Normalize SVG coordinates assuming 0..100 or 0..512 viewBox; heuristic fit if <= 120
    const nums = svgPath.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const maxCoord = nums.length ? Math.max(...nums.map((n) => Math.abs(n))) : 100;
    const scale = maxCoord > 0 && maxCoord <= 120 ? 512 / 100 : maxCoord > 120 && maxCoord <= 260 ? 2 : 1;
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.fill(path, 'evenodd');
  } catch {
    ctx.restore();
    return null;
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  configureSurfaceSampler(tex, true);
  return rememberSurfaceTexture(alphaKey, tex);
}

/**
 * Generates a deterministic procedural bump/relief DataTexture (`noise`, `ribbed`, or `stipple`).
 * Works identically in browser and headless/Vitest environments.
 */
export function createProceduralReliefTexture(relief: SurfaceRelief): THREE.DataTexture {
  const reliefKey = `relief:${JSON.stringify(relief)}`;
  const reliefHit = peekSurfaceTexture<THREE.DataTexture>(reliefKey);
  if (reliefHit) return reliefHit;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const scale = Math.max(1, Math.min(64, relief.scale ?? 12));

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let val = 0.5;
      if (relief.kind === 'ribbed') {
        val = 0.5 + 0.5 * Math.sin((u + v * 0.15) * scale * Math.PI * 2);
      } else if (relief.kind === 'stipple') {
        const gx = Math.sin(u * scale * Math.PI * 2);
        const gy = Math.sin(v * scale * Math.PI * 2);
        val = 0.5 + 0.5 * Math.tanh((gx * gy) * 2.2);
      } else {
        // Deterministic value-noise / trigonometric fBm
        const n1 = Math.sin(u * scale * 6.2831 + Math.cos(v * scale * 4.7123) * 1.7);
        const n2 = Math.cos(v * scale * 9.4247 - Math.sin(u * scale * 7.8539) * 1.3);
        val = 0.5 + 0.25 * (n1 + n2);
      }
      const byte = Math.max(0, Math.min(255, Math.round(val * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = byte;
      data[idx + 1] = byte;
      data[idx + 2] = byte;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = surfaceTextureAnisotropy;
  tex.needsUpdate = true;
  return rememberSurfaceTexture(reliefKey, tex);
}

const surfaceTextureCache = new Map<string, THREE.Texture>();
/** Insertion-ordered so eviction drops the OLDEST entry, never the whole map. */
const SURFACE_TEXTURE_CACHE_CAP = 256;

/**
 * v0.17 PR3 (Pillar 3): byte budget for the shared texture LRU (surface maps,
 * animated surface ticks and worldPlane3d CanvasTextures). 64 MB of RGBA8 —
 * eviction is least-recently-used and disposes GPU copies; live materials
 * holding an evicted texture simply re-upload their retained CPU image.
 */
export const SURFACE_TEXTURE_CACHE_MAX_BYTES = 64 * 1024 * 1024;
let surfaceTextureCacheBytes = 0;

function surfaceTextureBytes(tex: THREE.Texture): number {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const w = Math.max(0, img?.width ?? 0);
  const h = Math.max(0, img?.height ?? 0);
  return w * h * 4;
}

/** Current byte total held by the shared surface/worldPlane texture LRU. */
export function surfaceTextureCacheByteSize(): number {
  return surfaceTextureCacheBytes;
}
/**
 * v0.14.9 (Fix 2/6): anisotropy handed over from
 * `renderer.capabilities.getMaxAnisotropy()` so beveled side walls stop
 * stair-stepping under macro magnification.
 */
let surfaceTextureAnisotropy = 1;
let surfaceTexturesCreated = 0;

export function setSurfaceTextureAnisotropy(value: number): void {
  if (Number.isFinite(value) && value >= 1) surfaceTextureAnisotropy = Math.min(16, value);
}
export function getSurfaceTextureAnisotropy(): number {
  return surfaceTextureAnisotropy;
}
/** How many unique surface textures are currently cached. */
export function surfaceTextureCacheSize(): number {
  return surfaceTextureCache.size;
}
/** How many surface textures have been created since the last reset. */
export function surfaceTexturesCreatedCount(): number {
  return surfaceTexturesCreated;
}
export function resetSurfaceTextureStats(): void {
  surfaceTexturesCreated = 0;
}

/**
 * Caches a generated texture under `key`, evicting (and disposing) the oldest
 * entry past the cap. Dedupe is by content key, so a second build of the same
 * Group3D assembly — or a project reopen — allocates ZERO new textures.
 */
export function rememberSurfaceTexture<T extends THREE.Texture>(key: string, tex: T): T {
  const hit = surfaceTextureCache.get(key);
  if (hit) {
    // v0.17 PR3: true LRU — a hit refreshes recency so byte-pressure
    // eviction reclaims cold animated ticks before live artwork.
    surfaceTextureCache.delete(key);
    surfaceTextureCache.set(key, hit);
    return hit as T;
  }
  const incoming = surfaceTextureBytes(tex);
  while (
    surfaceTextureCache.size > 0 &&
    (surfaceTextureCache.size >= SURFACE_TEXTURE_CACHE_CAP || surfaceTextureCacheBytes + incoming > SURFACE_TEXTURE_CACHE_MAX_BYTES)
  ) {
    const oldest = surfaceTextureCache.keys().next();
    if (oldest.done) break;
    const victim = surfaceTextureCache.get(oldest.value);
    surfaceTextureCache.delete(oldest.value);
    if (victim) surfaceTextureCacheBytes = Math.max(0, surfaceTextureCacheBytes - surfaceTextureBytes(victim));
    victim?.dispose();
  }
  // Cache-owned textures are reclaimed ONLY by this LRU (scene disposal
  // skips them via dispose3d) so a shared map never dies under a live mesh.
  tex.userData.m2mSurfaceCache = true;
  surfaceTextureCache.set(key, tex);
  surfaceTextureCacheBytes += incoming;
  surfaceTexturesCreated += 1;
  return tex;
}

/** True when this key already produced a texture (skip generation entirely). */
export function peekSurfaceTexture<T extends THREE.Texture>(key: string): T | undefined {
  const hit = surfaceTextureCache.get(key) as T | undefined;
  if (hit) {
    surfaceTextureCache.delete(key);
    surfaceTextureCache.set(key, hit);
  }
  return hit;
}

/**
 * Project close / switch: drop and dispose every cached surface texture so a
 * reopened project starts at zero and nothing leaks across sessions.
 */
export function releaseSurfaceTextureCache(): void {
  for (const tex of surfaceTextureCache.values()) tex.dispose();
  surfaceTextureCache.clear();
  surfaceTextureCacheBytes = 0;
}

/**
 * v0.17 PR3: acquire (or reuse) a painted CanvasTexture inside the shared
 * 64 MB LRU. `paint` runs only on a cache miss — callers encode their
 * animation tick into `key` so scrubbing revisits are free and advancing
 * time stays byte-bounded. Textures are marked `m2mBoundedLru` so scene
 * disposal never frees a texture another frame may still reference.
 */
export function acquireBoundedCanvasTexture(
  key: string,
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture | null {
  const hit = peekSurfaceTexture<THREE.CanvasTexture>(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    paint(ctx, canvas.width, canvas.height);
  } catch {
    return null;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  configureSurfaceSampler(tex, true);
  tex.userData.m2mBoundedLru = true;
  return rememberSurfaceTexture(key, tex);
}

/** Shared sampler settings: trilinear mipmaps + anisotropy (Fix 6a). */
function configureSurfaceSampler(tex: THREE.Texture, mipmap: boolean): void {
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  if (mipmap) {
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = surfaceTextureAnisotropy;
  } else {
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
  }
  tex.needsUpdate = true;
}

function hexToRgbBytes(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  if (!Number.isFinite(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Macro 3D (v0.13.5): machined pattern kinds that also emit paired roughness/bump maps. */
const MACHINED_PATTERN_KINDS = ['brushedLinear', 'brushedRadial', 'wovenCarbon', 'knurledDiamond', 'machinedStripes'] as const;

export function isMachinedPatternKind(kind: ProceduralSurfacePattern['kind']): boolean {
  return (MACHINED_PATTERN_KINDS as readonly string[]).includes(kind);
}

/**
 * Deterministic pattern field t in 0..1 (1 = feature/alloy line). Shared by the
 * albedo texture and the machined roughness/bump companions so all three maps
 * describe the SAME surface, identically in Stage and export.
 */
function patternFieldT(
  kind: ProceduralSurfacePattern['kind'],
  u: number,
  v: number,
  sc: number,
  seed: number,
  lineThr: number,
): number {
  const hash2 = (ix: number, iy: number): [number, number] => {
    let h1 = Math.imul(ix * 374761393 + iy * 668265263 + seed * 1442695041, 1274126177) >>> 0;
    h1 ^= h1 >>> 13;
    let h2 = Math.imul(ix * 2246822519 + iy * 3266489917 + seed * 97531, 668265263) >>> 0;
    h2 ^= h2 >>> 15;
    return [(h1 >>> 0) / 4294967296, (h2 >>> 0) / 4294967296];
  };
  if (kind === 'stripes') {
    const wave = Math.sin((u * sc + 0.08 * Math.sin(v * sc * 2 + seed)) * Math.PI * 2);
    return wave > 1 - lineThr * 2.2 ? 1 : 0;
  }
  if (kind === 'scales') {
    const row = Math.floor(v * sc * 1.5);
    const ux = fract(u * sc + (row % 2) * 0.5) - 0.5;
    const vy = fract(v * sc * 1.5);
    const d = Math.hypot(ux, vy * 0.85);
    return Math.abs(d - 0.48) < lineThr ? 1 : Math.max(0, 1 - d * 1.4) * 0.25;
  }
  if (kind === 'cells') {
    const gx = u * sc;
    const gy = v * sc;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    let d1 = 9;
    let d2 = 9;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [jx, jy] = hash2(ix + dx, iy + dy);
        const dist = Math.hypot(ix + dx + jx - gx, iy + dy + jy - gy);
        if (dist < d1) { d2 = d1; d1 = dist; } else if (dist < d2) { d2 = dist; }
      }
    }
    return d2 - d1 < lineThr ? 1 : 0;
  }
  if (kind === 'brushedLinear') {
    // Dense fine streaks along X (variation in v) with a slow deterministic wobble.
    const wob = Math.sin((u * 3.1 + seed * 0.01) * Math.PI) * 0.35;
    const fine = Math.sin((v * sc * 26 + wob + seed * 0.13) * Math.PI);
    return fine > 0.55 ? 1 : 0.12 + 0.1 * Math.abs(fine);
  }
  if (kind === 'brushedRadial') {
    // Circular brush around the centre (lathe/knurl faces).
    const cx = u - 0.5;
    const cy = v - 0.5;
    const ang = Math.atan2(cy, cx);
    const rad = Math.hypot(cx, cy);
    const fine = Math.sin((ang * (6 + sc) + rad * 4 + seed * 0.07) * Math.PI);
    return fine > 0.5 ? 1 : 0.14;
  }
  if (kind === 'wovenCarbon') {
    // Two-by-two twill weave: alternating warp/weft cells.
    const cell = (Math.floor(u * sc * 2) + Math.floor(v * sc * 2)) % 2;
    const warp = Math.sin((u * sc * 4 + seed * 0.05) * Math.PI);
    const weft = Math.sin((v * sc * 4 + seed * 0.09) * Math.PI);
    const dir = cell === 0 ? warp : weft;
    return dir > 0.15 ? (cell === 0 ? 0.95 : 0.8) : 0.18;
  }
  if (kind === 'knurledDiamond') {
    // Diamond knurl: crossed diagonal ridges with peaked intersections.
    const a = (u + v) * sc;
    const b = (u - v) * sc;
    const peak = Math.sin(a * Math.PI) * Math.sin(b * Math.PI);
    return peak > 0.32 ? 1 : 0.16;
  }
  if (kind === 'machinedStripes') {
    // Regular parallel machining grooves.
    const g = fract(u * sc + seed * 0.001);
    return Math.abs(g - 0.5) < Math.max(0.04, lineThr) ? 1 : 0.22;
  }
  // Branching organic veins: central rib + arched lateral ribs + secondary capillary fBm
  const spine = Math.abs(u - 0.5);
  const lateral = Math.abs(Math.sin((v * sc - Math.pow(spine * 1.4, 0.85) * sc * 0.65) * Math.PI));
  const fine = Math.abs(Math.sin((u * sc * 2.3 + Math.cos(v * sc * 2.7 + seed)) * Math.PI));
  const ribMask = spine < lineThr * 0.65 || lateral < lineThr * 1.15 || (fine < lineThr * 0.45 && spine < 0.46);
  return ribMask ? 1 : 0;
}

/**
 * Deterministic procedural pattern texture (organic `veins/stripes/scales/cells`
 * plus the macro machined kinds) — works identically in browser WebGL and
 * headless Vitest without requiring DOM Canvas2D.
 */
export function createProceduralPatternTexture(pattern: ProceduralSurfacePattern, size = 256): THREE.DataTexture {
  const key = `pat:${JSON.stringify(pattern)}:${size}`;
  const hit = surfaceTextureCache.get(key);
  if (hit instanceof THREE.DataTexture) return hit;
  const data = new Uint8Array(size * size * 4);
  const c1 = hexToRgbBytes(pattern.primaryColor);
  const c2 = hexToRgbBytes(pattern.secondaryColor);
  const sc = Math.max(1, pattern.scale ?? 6);
  const seed = pattern.seed ?? 1;
  const lineThr = Math.max(0.02, Math.min(0.45, (pattern.lineWidth ?? 2.5) * 0.025));

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const t = patternFieldT(pattern.kind, u, v, sc, seed, lineThr);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(c1[0] + (c2[0] - c1[0]) * t);
      data[idx + 1] = Math.round(c1[1] + (c2[1] - c1[1]) * t);
      data[idx + 2] = Math.round(c1[2] + (c2[2] - c1[2]) * t);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.anisotropy = surfaceTextureAnisotropy;
  tex.needsUpdate = true;
  return rememberSurfaceTexture(key, tex);
}

function fract(v: number): number {
  return v - Math.floor(v);
}

/**
 * Synchronous, deterministic SVG-to-CanvasTexture rasterizer (`SVGLoader` + `Path2D`).
 * Renders full `<svg viewBox="...">...</svg>` documents or bare SVG path strings synchronously
 * on Frame 0 so Stage preview and WebCodecs MP4 Export match 1:1 with zero async image flicker.
 */
export function rasterizeSvgToCanvasTexture(
  svgOrPath: string,
  resolution = 512,
  srgb = true,
  bgFill = '#000000',
  defaultFg = '#FFFFFF',
): THREE.CanvasTexture | null {
  if (!svgOrPath || typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return null;
  const key = `svg:${resolution}:${srgb}:${bgFill}:${svgOrPath}`;
  const hit = surfaceTextureCache.get(key);
  if (hit instanceof THREE.CanvasTexture) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = resolution;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const trimmed = svgOrPath.trim();
  const isFullSvg = /^<svg[\s>]/i.test(trimmed);
  const xml = isFullSvg
    ? trimmed
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${trimmed.replace(/"/g, '')}" fill="${defaultFg}"/></svg>`;

  let vbX = 0, vbY = 0, vbW = 100, vbH = 100;
  const vbMatch = xml.match(/viewBox=["']\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)\s*["']/i);
  if (vbMatch) {
    vbX = Number(vbMatch[1]);
    vbY = Number(vbMatch[2]);
    vbW = Math.max(1, Number(vbMatch[3]));
    vbH = Math.max(1, Number(vbMatch[4]));
  } else {
    const wM = xml.match(/\bwidth=["'](\d+(?:\.\d+)?)/i);
    const hM = xml.match(/\bheight=["'](\d+(?:\.\d+)?)/i);
    if (wM && hM) {
      vbW = Math.max(1, Number(wM[1]));
      vbH = Math.max(1, Number(hM[1]));
    }
  }

  if (bgFill !== 'transparent') {
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, resolution, resolution);
  } else {
    ctx.clearRect(0, 0, resolution, resolution);
  }

  try {
    const parsed = new SVGLoader().parse(xml);
    ctx.save();
    // Flip Y so UV v=1 (top of normalized 3D planar/lathe mesh) aligns with SVG top y=0
    ctx.translate(0, resolution);
    ctx.scale(resolution / vbW, -resolution / vbH);
    ctx.translate(-vbX, -vbY);

    for (const shapePath of parsed.paths) {
      const style = (shapePath.userData?.style ?? {}) as Record<string, any>;
      const fill = style.fill;
      const fillOpacity = style.fillOpacity !== undefined ? Number(style.fillOpacity) : 1;
      const stroke = style.stroke;
      const strokeOpacity = style.strokeOpacity !== undefined ? Number(style.strokeOpacity) : 1;
      const opacity = style.opacity !== undefined ? Number(style.opacity) : 1;

      // Reconstruct Canvas2D path from subPaths curves so holes, strokes, and open curves render cleanly
      ctx.beginPath();
      for (const sub of shapePath.subPaths) {
        const pts = sub.getPoints(32);
        pts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        if (sub.autoClose) ctx.closePath();
      }
      if (fill && fill !== 'none') {
        ctx.globalAlpha = Math.max(0, Math.min(1, opacity * fillOpacity));
        ctx.fillStyle = typeof fill === 'string' ? fill : `#${shapePath.color.getHexString()}`;
        ctx.fill(style.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
      }
      if (stroke && stroke !== 'none') {
        ctx.globalAlpha = Math.max(0, Math.min(1, opacity * strokeOpacity));
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Number(style.strokeWidth ?? 1);
        ctx.lineCap = style.strokeLinecap ?? 'round';
        ctx.lineJoin = style.strokeLinejoin ?? 'round';
        ctx.stroke();
      }
    }
    ctx.restore();
  } catch {
    return null;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.flipY = false;
  configureSurfaceSampler(tex, true);
  return rememberSurfaceTexture(key, tex);
}

/**
 * Macro 3D (v0.13.5): paired roughness/bump companions for machined pattern
 * kinds. Derived from the SAME `patternFieldT` as the albedo so groove lines
 * line up across maps. Linear (NoColorSpace) data textures; deterministic.
 */
export function createProceduralPatternAuxTexture(
  pattern: ProceduralSurfacePattern,
  size = 256,
  channel: 'roughness' | 'bump',
): THREE.DataTexture {
  const key = `patAux:${channel}:${JSON.stringify(pattern)}:${size}`;
  const hit = surfaceTextureCache.get(key);
  if (hit instanceof THREE.DataTexture) return hit;
  const data = new Uint8Array(size * size * 4);
  const sc = Math.max(1, pattern.scale ?? 6);
  const seed = pattern.seed ?? 1;
  const lineThr = Math.max(0.02, Math.min(0.45, (pattern.lineWidth ?? 2.5) * 0.025));
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const t = patternFieldT(pattern.kind, u, v, sc, seed, lineThr);
      // Grooves (t=0) stay rough/dark; raised alloy (t=1) polishes bright.
      const gray = channel === 'roughness'
        ? Math.round(Math.max(0, Math.min(1, 0.78 - 0.5 * t)) * 255)
        : Math.round(Math.max(0, Math.min(1, 0.3 + 0.7 * t)) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = gray;
      data[idx + 1] = gray;
      data[idx + 2] = gray;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.anisotropy = surfaceTextureAnisotropy;
  tex.needsUpdate = true;
  return rememberSurfaceTexture(key, tex);
}

export interface AnimatedSurfaceTick {
  frame: number;
  timeSec: number;
}

/**
 * v0.17 PR3: quantize an animated surfaceMap clock to
 * `min(fpsCap, docFps)` — deterministic under scrub (same timeSec always
 * lands in the same tick), and no faster than the document frame rate.
 */
export function quantizeAnimatedSurfaceTick(timeSec: number, fpsCap: number, docFps: number): AnimatedSurfaceTick {
  const cap = Number.isFinite(fpsCap) && fpsCap > 0 ? fpsCap : 15;
  const rate = Math.max(0.01, Math.min(cap, docFps > 0 ? docFps : cap));
  const frame = Math.max(0, Math.floor(Math.max(0, timeSec) * rate));
  return { frame, timeSec: frame / rate };
}

/**
 * v0.17 PR3: animated SVG channels may embed `{{t}}` (tick seconds) and
 * `{{frame}}` placeholders; substitution is what makes the re-raster
 * content-addressed per tick inside the shared LRU. SVGs without
 * placeholders pass through untouched (cache hit — zero re-raster cost).
 */
export function substituteAnimatedSvg(svg: string, tick: AnimatedSurfaceTick): string {
  if (!svg.includes('{{')) return svg;
  return svg.replaceAll('{{t}}', tick.timeSec.toFixed(3)).replaceAll('{{frame}}', String(tick.frame));
}

export interface AnimatedSurfaceStamp {
  surfaceMap: SurfaceMap;
  fallbackBaseHex: string;
  lastFrame: number;
}

/**
 * v0.17 PR3: advance every animated-surfaceMap material under `root` to the
 * fpsCap-quantized tick for `timeSec` (film time). Static materials (no
 * stamp) cost one userData check per unique material; a tick whose frame
 * did not change is a no-op — so `animated:false` surfaces pay zero
 * re-raster overhead, exactly like the Frame-0 static path.
 */
export function tickAnimatedSurfaceMaterials(root: THREE.Object3D, timeSec: number, docFps: number): void {
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      const stamp = mat.userData?.m2mAnimatedSurface as AnimatedSurfaceStamp | undefined;
      if (!stamp?.surfaceMap?.animated) continue;
      const tick = quantizeAnimatedSurfaceTick(timeSec, stamp.surfaceMap.fpsCap ?? 15, docFps);
      if (tick.frame === stamp.lastFrame) continue;
      stamp.lastFrame = tick.frame;
      applySurfaceMapToMaterial(mat as THREE.MeshStandardMaterial, stamp.surfaceMap, stamp.fallbackBaseHex, tick);
    }
  });
}

export function applySurfaceMapToMaterial(
  material: THREE.MeshStandardMaterial | THREE.MeshToonMaterial,
  surfaceMap: SurfaceMap,
  fallbackBaseHex: string,
  tick?: AnimatedSurfaceTick,
): void {
  const res = surfaceMap.resolution ?? 512;
  const sub = (svg?: string): string | undefined =>
    svg && tick && surfaceMap.animated ? substituteAnimatedSvg(svg, tick) : svg;
  const albedoSvg = sub(surfaceMap.albedoSvg);
  if (albedoSvg) {
    const mapTex = rasterizeSvgToCanvasTexture(albedoSvg, res, true, fallbackBaseHex, '#FFFFFF');
    if (mapTex) {
      material.map = mapTex;
      material.color.set('#FFFFFF');
    }
  } else if (surfaceMap.proceduralPattern) {
    const patternTex = createProceduralPatternTexture(surfaceMap.proceduralPattern, Math.min(512, res));
    // v0.12.13 (Bug 2): only neutralise the albedo when the pattern actually
    // rasterised. A failed texture creation (headless / low-tier canvas loss)
    // used to force `#FFFFFF`, erasing the authored slot colour — dark albedos
    // like `#090A0D` rendered as white fins instead of obsidian.
    if (patternTex) {
      material.map = patternTex;
      material.color.set('#FFFFFF');
    } else {
      material.color.set(fallbackBaseHex);
    }
    // Macro 3D (v0.13.5): machined patterns also emit paired roughness + bump
    // maps (same field, zero assets). An authored bumpSvg below still wins.
    if (isMachinedPatternKind(surfaceMap.proceduralPattern.kind) && material instanceof THREE.MeshStandardMaterial) {
      const auxSize = Math.min(512, res);
      material.roughnessMap = createProceduralPatternAuxTexture(surfaceMap.proceduralPattern, auxSize, 'roughness');
      material.bumpMap = createProceduralPatternAuxTexture(surfaceMap.proceduralPattern, auxSize, 'bump');
      material.bumpScale = surfaceMap.bumpScale ?? 0.04;
      material.needsUpdate = true;
    }
  }
  const alphaSvg = sub(surfaceMap.alphaSvg);
  if (alphaSvg) {
    const alphaTex = rasterizeSvgToCanvasTexture(alphaSvg, res, false, '#000000', '#FFFFFF');
    if (alphaTex) {
      material.alphaMap = alphaTex;
      material.alphaTest = 0.25;
      material.transparent = true;
    }
  }
  const bumpSvg = sub(surfaceMap.bumpSvg);
  if (bumpSvg) {
    const bumpTex = rasterizeSvgToCanvasTexture(bumpSvg, res, false, '#808080', '#FFFFFF');
    if (bumpTex) {
      material.bumpMap = bumpTex;
      material.bumpScale = surfaceMap.bumpScale ?? 0.04;
    }
  }
  const emissiveSvgSub = sub(surfaceMap.emissiveSvg);
  if (emissiveSvgSub) {
    const emTex = rasterizeSvgToCanvasTexture(emissiveSvgSub, res, true, '#000000', '#FFFFFF');
    if (emTex) {
      material.emissiveMap = emTex;
      if (material.emissive.getHex() === 0) material.emissive.set('#FFFFFF');
      if (material.emissiveIntensity <= 0) material.emissiveIntensity = 1;
    }
  }
  if (material instanceof THREE.MeshStandardMaterial) {
    const roughnessSvg = sub(surfaceMap.roughnessSvg);
    if (roughnessSvg) {
      const rTex = rasterizeSvgToCanvasTexture(roughnessSvg, res, false, '#808080', '#FFFFFF');
      if (rTex) material.roughnessMap = rTex;
    }
    const metalnessSvg = sub(surfaceMap.metalnessSvg);
    if (metalnessSvg) {
      const mTex = rasterizeSvgToCanvasTexture(metalnessSvg, res, false, '#000000', '#FFFFFF');
      if (mTex) material.metalnessMap = mTex;
    }
  }
  material.needsUpdate = true;
}

/** Applies a smooth multi-stop vertex color gradient to any BufferGeometry. */
export function applySurfaceGradientToGeometry(geo: THREE.BufferGeometry, gradient: SurfaceGradient): void {
  const pos = geo.getAttribute('position');
  if (!pos || pos.count === 0 || gradient.stops.length < 2) return;
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  if (!box) return;
  const spanX = Math.max(1e-5, box.max.x - box.min.x);
  const spanY = Math.max(1e-5, box.max.y - box.min.y);
  const spanZ = Math.max(1e-5, box.max.z - box.min.z);
  const cx = (box.min.x + box.max.x) * 0.5;
  const cy = (box.min.y + box.max.y) * 0.5;
  const cz = (box.min.z + box.max.z) * 0.5;
  const maxR = Math.max(1e-5, Math.hypot(spanX, spanY, spanZ) * 0.5);

  const stops = gradient.stops.map((hex) => new THREE.Color(hex));
  const colors = new Float32Array(pos.count * 3);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let t = 0.5;
    if (gradient.axis === 'x') t = (x - box.min.x) / spanX;
    else if (gradient.axis === 'y') t = (y - box.min.y) / spanY;
    else if (gradient.axis === 'z') t = (z - box.min.z) / spanZ;
    else t = Math.hypot(x - cx, y - cy, z - cz) / maxR;

    t = Math.max(0, Math.min(1, t));
    const scaled = t * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(scaled));
    const frac = scaled - idx;
    tmp.copy(stops[idx]).lerp(stops[idx + 1], frac);
    const o = i * 3;
    colors[o] = tmp.r;
    colors[o + 1] = tmp.g;
    colors[o + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Patches vertex and/or fragment shaders of a MeshPhysicalMaterial / MeshToonMaterial
 * while preserving any existing `onBeforeCompile` hook (such as `attachDeform` or `foliageSSS`).
 */
export function attachCustomMeshShader(
  material: THREE.Material,
  opts: CustomMeshShaderOptions,
): CustomMeshShaderHandle | null {
  const vertBody = sanitizeGlslSnippet(opts.customVertexShader);
  const fragBody = sanitizeGlslSnippet(opts.customFragmentShader);
  if (!vertBody && !fragBody) return null;

  const uniforms = {
    uCustomTime: { value: 0 },
    uCustomProgress: { value: opts.progress ?? 0 },
  };
  const prevOnBeforeCompile = material.onBeforeCompile;
  const prevCacheKey = material.customProgramCacheKey;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevOnBeforeCompile) {
      prevOnBeforeCompile.call(material, shader, renderer);
    }
    Object.assign(shader.uniforms, uniforms);
    if (vertBody) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uCustomTime;\nuniform float uCustomProgress;\nvarying vec3 vCustomLocalPos;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCustomLocalPos = position;\n{\n${vertBody}\n}`);
    } else if (fragBody) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCustomLocalPos;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCustomLocalPos = position;`);
    }
    if (fragBody) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uCustomTime;\nuniform float uCustomProgress;\nvarying vec3 vCustomLocalPos;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n{\n${fragBody}\n}`);
    }
  };
  material.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey.call(material) : '';
    return `${base}|custom:${vertBody.length}:${fragBody.length}`;
  };
  material.needsUpdate = true;

  return {
    update: (timeSec: number, progress = 0) => {
      uniforms.uCustomTime.value = timeSec;
      uniforms.uCustomProgress.value = progress;
    },
  };
}
