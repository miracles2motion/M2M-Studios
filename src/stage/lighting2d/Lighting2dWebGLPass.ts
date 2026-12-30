import type { SceneLighting2dPass } from '../../types/motionDoc';
import type { Camera25dState } from '../camera2dParallax';
import { getCompositor25dPool } from '../compositor25d/Compositor25dPool';
import { goboLitFactor, goboPolygon, goboSignedDistance, resolveGoboAt } from './lighting2dEval';

/**
 * v0.16.2 (Living 2.5D Phase 3): WebGL2 cel-lighting pass. Mirrors the
 * Canvas2D reference math (`Lighting2dPass.ts`) in GLSL through the one
 * pooled 2.5D context: ambient shadow blocked by the key punch
 * (`punch = max_i lit_i * shadowPunch_i`, lit = 1 - smoothstep(-f, f, d)),
 * ink-protected key tint, SDF rim from alpha shifts, inner occlusion from
 * 8-tap min alpha. Analytic gobos compute their signed distance in-shader;
 * path gobos sample a CPU-computed lit texture (identical by construction).
 * Returns false when no pooled context exists (headless) — callers fall
 * back to the Canvas2D reference pass.
 */

const QUAD_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const LIGHT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uGroup;
uniform vec2 uStageSize;
uniform vec2 uPan;                 // camera pan fraction
uniform float uAmbientOpacity;
uniform vec3 uAmbientColor;
uniform int uAmbientMultiply;      // 1 multiply, 0 normal
uniform float uExcludeLuma;
struct Gobo {
  int kind;        // 0 windowBeam 1 halfPlane 2 spotCone 3 pathTex
  float angleCos;
  float angleSin;
  vec2 posPct;     // percent of stage
  float widthPct;
  float featherPx;
  float intensity;
  float shadowPunch;
  float parallaxDepth;
  vec3 color;
  int useTex;
};
uniform Gobo uGobos[4];
uniform int uGoboCount;
uniform sampler2D uPathLit[4];
uniform vec4 uRimColor;            // rgb + opacity (0 = disabled)
uniform vec2 uRimDir;
uniform float uRimWidthPx;
uniform float uRimBlurAmt;
uniform vec4 uOcclColor;           // rgb + opacity (a=0 disabled)
uniform float uOcclRadiusPx;
in vec2 vUV;
out vec4 fragColor;

float smooth01(float t) {
  t = clamp(t, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
float goboDist(Gobo g, vec2 px) {
  vec2 uv = px / uStageSize;
  vec2 c = g.posPct * 0.01;
  vec2 dxy = uv - c;
  float lx = dxy.x * g.angleCos + dxy.y * g.angleSin;
  float ly = -dxy.x * g.angleSin + dxy.y * g.angleCos;
  float u = min(uStageSize.x, uStageSize.y);
  float halfW = g.widthPct * 0.01 * 0.5;
  if (g.kind == 0) {
    float dEdge = abs(lx) - halfW * 0.5;
    return (max(ly - dEdge, 0.0) + max(abs(lx) - 1.5, 0.0)) * u;
  }
  if (g.kind == 1) {
    return ly * u;
  }
  if (g.kind == 2) {
    float coneHalf = tan((g.widthPct * 0.01) * 0.78539816339);
    return (abs(ly) - lx * coneHalf) * u;
  }
  return 0.0;
}
float lumaOf(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
void main() {
  vec2 px = vUV * uStageSize;
  vec4 group = texture(uGroup, vUV);
  // group tex is premultiplied (UNPACK_PREMULTIPLY_ALPHA on upload).
  float alpha = clamp(group.a, 0.0, 1.0);
  vec3 col = group.rgb / max(alpha, 1e-5);
  float luma = lumaOf(col);
  float punch = 0.0;
  vec3 keyColor = vec3(0.0);
  float keyW = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uGoboCount) break;
    Gobo g = uGobos[i];
    vec2 samplePx = px - g.parallaxDepth * uPan * uStageSize;
    float lit;
    if (g.useTex == 1) {
      lit = texture(uPathLit[i], samplePx / uStageSize).r;
    } else {
      float d = goboDist(g, samplePx);
      float f = max(g.featherPx, 0.01);
      lit = 1.0 - smooth01((d + f) / (2.0 * f));
    }
    punch = max(punch, lit * g.shadowPunch);
    float w = lit * g.intensity;
    if (w > keyW) { keyW = w; keyColor = g.color; }
  }
  float inkP = smooth01((luma - uExcludeLuma * 0.5) / max(uExcludeLuma * 1.1, 1e-5));
  vec3 outCol = col;
  if (uAmbientOpacity > 0.001) {
    float amt = uAmbientOpacity * (1.0 - punch) * alpha;
    if (uAmbientMultiply == 1) {
      outCol *= (1.0 - amt) + amt * uAmbientColor;
    } else {
      outCol = mix(outCol, uAmbientColor, amt);
    }
  }
  float kw = clamp(keyW, 0.0, 1.0) * inkP * alpha * 0.85;
  if (kw > 0.001) outCol = mix(outCol, keyColor, kw);
  if (uOcclColor.a > 0.001) {
    float minA = 1.0;
    for (int k = 0; k < 8; k++) {
      float ang = float(k) * 0.78539816339;
      vec2 off = vec2(cos(ang), sin(ang)) * uOcclRadiusPx;
      minA = min(minA, texture(uGroup, (px + off) / uStageSize).a);
    }
    float interior = minA > 0.85 ? uOcclColor.a : 0.0;
    outCol = mix(outCol, uOcclColor.rgb, interior * alpha);
  }
  if (uRimColor.a > 0.001 && uRimWidthPx > 0.5) {
    float outside = 0.0;
    for (int k = 0; k < 5; k++) {
      float t = (float(k) / 4.0 - 0.5) * 2.0;
      vec2 bp = px + uRimDir * uRimWidthPx * t;
      float here = texture(uGroup, bp / uStageSize).a;
      float ahead = texture(uGroup, (bp + uRimDir * uRimWidthPx) / uStageSize).a;
      if (here < 0.5 && ahead >= 0.5) outside = max(outside, 1.0 - here);
    }
    float rimAmt = outside * uRimColor.a * inkP;
    rimAmt *= (1.0 - min(uRimBlurAmt, 0.6));
    outCol = mix(outCol, uRimColor.rgb, clamp(rimAmt, 0.0, 1.0));
  }
  fragColor = vec4(outCol * alpha, alpha);
}`;

interface LightingProgram {
  program: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`lighting2d shader failed: ${log}`);
  }
  return sh;
}

let cachedProgram: { gl: WebGL2RenderingContext; prog: LightingProgram } | null = null;

function getProgram(gl: WebGL2RenderingContext): LightingProgram | null {
  if (cachedProgram && cachedProgram.gl === gl) return cachedProgram.prog;
  try {
    const vs = compileShader(gl, gl.VERTEX_SHADER, QUAD_VERT);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, LIGHT_FRAG);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    const names = [
      'uGroup', 'uStageSize', 'uPan', 'uAmbientOpacity', 'uAmbientColor', 'uAmbientMultiply',
      'uExcludeLuma', 'uGoboCount', 'uRimColor', 'uRimDir', 'uRimWidthPx', 'uRimBlurAmt',
      'uOcclColor', 'uOcclRadiusPx',
    ];
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) u[name] = gl.getUniformLocation(program, name);
    for (let i = 0; i < 4; i++) {
      for (const field of ['kind', 'angleCos', 'angleSin', 'posPct', 'widthPct', 'featherPx', 'intensity', 'shadowPunch', 'parallaxDepth', 'color', 'useTex']) {
        u[`uGobos[${i}].${field}`] = gl.getUniformLocation(program, `uGobos[${i}].${field}`);
      }
      u[`uPathLit[${i}]`] = gl.getUniformLocation(program, `uPathLit[${i}]`);
    }
    const prog = { program, u };
    cachedProgram = { gl, prog };
    return prog;
  } catch {
    return null;
  }
}

function hexToRgbF(hex: string): [number, number, number] {
  const m = /^#?([0-9A-Fa-f]{6})$/.exec(hex.trim());
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const KIND_IDS: Record<string, number> = {
  windowBeam: 0,
  directionalHalfPlane: 1,
  spotCone: 2,
  pathGobo: 3,
};

export interface Lighting2dWebGLOptions {
  cameraState?: Camera25dState;
  cacheKey?: string;
}

/**
 * CPU lit-field texture for a pathGobo (identical math to the reference
 * pass). `baseRes` samples per axis — stage resolution for parity.
 */
function buildPathLitTexture(
  gl: WebGL2RenderingContext,
  resolved: ReturnType<typeof resolveGoboAt>,
  gobo: SceneLighting2dPass['keyLights'][number],
  stageW: number,
  stageH: number,
  cacheKey: string,
  panX: number,
  panY: number,
): WebGLTexture | null {
  const poly = goboPolygon(gobo, cacheKey);
  const data = new Uint8Array(stageW * stageH * 4);
  for (let y = 0; y < stageH; y++) {
    for (let x = 0; x < stageW; x++) {
      const sx = x - resolved.parallaxDepth * panX * stageW;
      const sy = y - resolved.parallaxDepth * panY * stageH;
      const d = goboSignedDistance(resolved, gobo, sx, sy, stageW, stageH, poly);
      const lit = goboLitFactor(d, resolved.featherPx) * resolved.shadowPunch;
      const idx = (y * stageW + x) * 4;
      data[idx] = Math.round(Math.min(1, lit) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, stageW, stageH, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

/**
 * Apply one lighting pass via WebGL2: uploads the premultiplied group
 * canvas, shades ambient/key/rim/occlusion, reads back into `target`.
 * Returns false when no pooled context is available.
 */
export function applyLighting2dWebGL(
  groupCanvas: HTMLCanvasElement,
  pass: SceneLighting2dPass,
  stageW: number,
  stageH: number,
  tSec: number,
  target: HTMLCanvasElement,
  opts: Lighting2dWebGLOptions = {},
): boolean {
  if (!pass.enabled || stageW <= 0 || stageH <= 0) return false;
  const pooled = getCompositor25dPool();
  const gl = pooled.acquire();
  if (!gl) return false;
  const prog = getProgram(gl);
  if (!prog) return false;
  const u = prog.u;
  const panX = (opts.cameraState?.panXPct ?? 0) / 100;
  const panY = (opts.cameraState?.panYPct ?? 0) / 100;
  const cacheKey = opts.cacheKey ?? pass.id;

  const groupTex = gl.createTexture();
  if (!groupTex) return false;
  gl.bindTexture(gl.TEXTURE_2D, groupTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, groupCanvas);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);

  const fbo = gl.createFramebuffer();
  const fboTex = gl.createTexture();
  const pathTextures: Array<WebGLTexture | null> = [null, null, null, null];
  const cleanup = () => {
    gl.deleteTexture(groupTex);
    if (fboTex) gl.deleteTexture(fboTex);
    if (fbo) gl.deleteFramebuffer(fbo);
    for (const t of pathTextures) if (t) gl.deleteTexture(t);
  };
  if (!fbo || !fboTex) {
    cleanup();
    return false;
  }
  gl.bindTexture(gl.TEXTURE_2D, fboTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, stageW, stageH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  gl.useProgram(prog.program);
  gl.uniform2f(u.uStageSize, stageW, stageH);
  gl.uniform2f(u.uPan, panX, panY);
  const ambient = pass.ambientShadow;
  const [ar, ag, ab] = ambient ? hexToRgbF(ambient.color) : [45 / 255, 30 / 255, 74 / 255];
  gl.uniform1f(u.uAmbientOpacity, ambient ? ambient.opacity : 0);
  gl.uniform3f(u.uAmbientColor, ar, ag, ab);
  gl.uniform1i(u.uAmbientMultiply, ambient && ambient.blendMode === 'multiply' ? 1 : 0);
  gl.uniform1f(u.uExcludeLuma, pass.excludeDarkInkLuma ?? 0.06);
  gl.uniform1i(u.uGoboCount, Math.min(4, pass.keyLights.length));

  pass.keyLights.slice(0, 4).forEach((gobo, i) => {
    const resolved = resolveGoboAt(gobo, tSec);
    const theta = (resolved.angleDeg * Math.PI) / 180;
    gl.uniform1i(u[`uGobos[${i}].kind`], KIND_IDS[gobo.kind] ?? 0);
    gl.uniform1f(u[`uGobos[${i}].angleCos`], Math.cos(theta));
    gl.uniform1f(u[`uGobos[${i}].angleSin`], Math.sin(theta));
    gl.uniform2f(u[`uGobos[${i}].posPct`], resolved.posXPct, resolved.posYPct);
    gl.uniform1f(u[`uGobos[${i}].widthPct`], resolved.widthPct);
    gl.uniform1f(u[`uGobos[${i}].featherPx`], resolved.featherPx);
    gl.uniform1f(u[`uGobos[${i}].intensity`], resolved.intensity);
    gl.uniform1f(u[`uGobos[${i}].shadowPunch`], resolved.shadowPunch);
    gl.uniform1f(u[`uGobos[${i}].parallaxDepth`], resolved.parallaxDepth);
    const [kr, kg, kb] = hexToRgbF(resolved.color);
    gl.uniform3f(u[`uGobos[${i}].color`], kr, kg, kb);
    const useTex = gobo.kind === 'pathGobo' ? 1 : 0;
    gl.uniform1i(u[`uGobos[${i}].useTex`], useTex);
    if (useTex) {
      pathTextures[i] = buildPathLitTexture(gl, resolved, gobo, stageW, stageH, cacheKey, panX, panY);
    }
  });

  const rim = pass.rimLight;
  if (rim?.enabled) {
    const [rr, rg, rb] = hexToRgbF(rim.color);
    gl.uniform4f(u.uRimColor, rr, rg, rb, rim.opacity);
    const rimRad = ((rim.angleDeg + 90) * Math.PI) / 180;
    gl.uniform2f(u.uRimDir, Math.cos(rimRad), Math.sin(rimRad));
    gl.uniform1f(u.uRimWidthPx, rim.widthPx);
    gl.uniform1f(u.uRimBlurAmt, Math.min(0.6, Math.max(1, Math.round((rim.blurPx ?? 1.5) / 2)) * 0.08));
  } else {
    gl.uniform4f(u.uRimColor, 1, 1, 1, 0);
  }
  const occl = pass.innerOcclusion;
  if (occl?.enabled) {
    const [or_, og, ob] = hexToRgbF(occl.color);
    gl.uniform4f(u.uOcclColor, or_, og, ob, occl.opacity);
    gl.uniform1f(u.uOcclRadiusPx, occl.radiusPx);
  } else {
    gl.uniform4f(u.uOcclColor, 0, 0, 0, 0);
  }

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, groupTex);
  gl.uniform1i(u.uGroup, 0);
  for (let i = 0; i < 4; i++) {
    gl.activeTexture(gl.TEXTURE1 + i);
    if (pathTextures[i]) gl.bindTexture(gl.TEXTURE_2D, pathTextures[i]);
    gl.uniform1i(u[`uPathLit[${i}]`], 1 + i);
  }
  gl.activeTexture(gl.TEXTURE0);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.viewport(0, 0, stageW, stageH);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);

  const pixels = new Uint8Array(stageW * stageH * 4);
  gl.readPixels(0, 0, stageW, stageH, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  target.width = stageW;
  target.height = stageH;
  const tctx = target.getContext('2d');
  if (!tctx) {
    cleanup();
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(vbo);
    return false;
  }
  const img = tctx.createImageData(stageW, stageH);
  const rowBytes = stageW * 4;
  for (let y = 0; y < stageH; y++) {
    const srcRow = (stageH - 1 - y) * rowBytes;
    img.data.set(pixels.subarray(srcRow, srcRow + rowBytes), y * rowBytes);
  }
  // FBO stores premultiplied RGB; unpremultiply for the 2D canvas.
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    if (a > 0 && a < 255) {
      const inv = 255 / a;
      img.data[i] = Math.min(255, Math.round(img.data[i] * inv));
      img.data[i + 1] = Math.min(255, Math.round(img.data[i + 1] * inv));
      img.data[i + 2] = Math.min(255, Math.round(img.data[i + 2] * inv));
    }
  }
  tctx.putImageData(img, 0, 0);
  cleanup();
  gl.deleteVertexArray(vao);
  gl.deleteBuffer(vbo);
  return true;
}
