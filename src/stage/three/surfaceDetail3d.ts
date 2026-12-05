/**
 * World engine V4 (Phase C): Surface Detail, Alpha Masks, Procedural Relief,
 * Surface Color Gradients & Mesh-Attachable Custom GLSL Shaders.
 *
 * Composes cleanly inside `onBeforeCompile` alongside `attachDeform` and `foliageSSS`
 * so any procedural 3D mesh or `Group3D` part can combine deform, alpha masks, relief,
 * gradients, and custom vertex/fragment GLSL without shader chunk conflicts.
 */
import * as THREE from 'three';
import type { SurfaceGradient, SurfaceRelief } from '../../types/motionDoc';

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
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a deterministic procedural bump/relief DataTexture (`noise`, `ribbed`, or `stipple`).
 * Works identically in browser and headless/Vitest environments.
 */
export function createProceduralReliefTexture(relief: SurfaceRelief): THREE.DataTexture {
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
  tex.needsUpdate = true;
  return tex;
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
