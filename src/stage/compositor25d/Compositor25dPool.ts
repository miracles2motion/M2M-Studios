import type { MeshGradientGrid } from '../../vector/meshGradientEval';

/**
 * v0.16.0 (Living 2.5D Phase 1): the ONE pooled WebGL2 context for all 2.5D
 * GPU work (mesh gradients, brush grain, Phase-2 rig skinning, Phase-3
 * lighting). Guardrail: the app keeps <= 2 live WebGL contexts total (the
 * Three.js 3D pool + this compositor). The context is created lazily on
 * first acquire — importing this module allocates nothing — and every
 * caller must tolerate `null` (headless/no WebGL2) by falling back to the
 * deterministic Canvas2D evaluators in `src/vector/`.
 *
 * Textures are premultiplied-alpha RGBA8 uploads with linear mipmaps,
 * LRU-pooled by content key under a byte budget (96 MB coarse-pointer /
 * 256 MB fine-pointer). `webglcontextlost` drops all handles;
 * `webglcontextrestored` re-uploads lazily from stored upload closures.
 */

export interface Compositor25dStats {
  contextLive: boolean;
  contextLost: boolean;
  textures: number;
  gpuTextureMemMB: number;
  budgetMB: number;
}

interface TextureEntry {
  tex: WebGLTexture | null;
  bytes: number;
  upload: ((gl: WebGL2RenderingContext, tex: WebGLTexture) => void) | null;
}

const isCoarsePointer = (): boolean => {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
};

export class Compositor25dContext {
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private lost = false;
  private failed = false;
  private textures = new Map<string, TextureEntry>();
  private lru: string[] = [];
  private memBytes = 0;
  readonly budgetBytes: number;
  private gradientProgram: WebGLProgram | null = null;
  private quadBuffer: WebGLBuffer | null = null;

  constructor(budgetMB?: number) {
    const mb = budgetMB ?? (isCoarsePointer() ? 96 : 256);
    this.budgetBytes = Math.round(mb * 1024 * 1024);
  }

  /** Lazily create the underlying canvas + WebGL2 context. Null when unavailable. */
  acquire(): WebGL2RenderingContext | null {
    if (this.failed) return null;
    if (this.gl && !this.lost) return this.gl;
    if (this.lost || !this.canvas) {
      try {
        if (!this.canvas) this.canvas = document.createElement('canvas');
        const gl = this.canvas.getContext('webgl2', {
          alpha: true,
          antialias: false,
          depth: false,
          stencil: true,
          premultipliedAlpha: true,
          preserveDrawingBuffer: false,
          powerPreference: 'high-performance',
        }) as WebGL2RenderingContext | null;
        if (!gl) {
          this.failed = true;
          return null;
        }
        this.gl = gl;
        this.lost = false;
        this.wireContextLossEvents();
        this.rehydrateTextures();
        return gl;
      } catch {
        this.failed = true;
        this.gl = null;
        return null;
      }
    }
    return this.gl;
  }

  /**
   * v0.16.07: size the pooled canvas for a caller-owned draw + blit (the
   * rig renderer's final FBO pass). Resizing clears the canvas, which is
   * safe for sequential single-threaded use (mesh tiles resize per draw
   * the same way). Returns null when no context is available.
   */
  prepareCanvas(w: number, h: number): HTMLCanvasElement | null {
    const gl = this.acquire();
    if (!gl || this.lost || !this.canvas) return null;
    const W = Math.max(1, Math.round(w));
    const H = Math.max(1, Math.round(h));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    return this.canvas;
  }

  private wireContextLossEvents(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
      for (const entry of this.textures.values()) entry.tex = null;
      this.memBytes = 0;
      this.gradientProgram = null;
      this.quadBuffer = null;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      // The GL state was reset; re-acquiring the context object rebinds us,
      // and stored upload closures rebuild every texture on next use.
      this.gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
      this.rehydrateTextures();
    });
  }

  private rehydrateTextures(): void {
    const gl = this.gl;
    if (!gl || this.lost) return;
    this.memBytes = 0;
    for (const [key, entry] of this.textures) {
      void key;
      if (!entry.upload) continue;
      const tex = gl.createTexture();
      if (!tex) continue;
      entry.tex = tex;
      try {
        entry.upload(gl, tex);
        this.memBytes += entry.bytes;
      } catch {
        entry.tex = null;
      }
    }
  }

  private touch(key: string): void {
    const i = this.lru.indexOf(key);
    if (i >= 0) this.lru.splice(i, 1);
    this.lru.push(key);
  }

  private evictOverBudget(keepKey: string): void {
    while (this.memBytes > this.budgetBytes && this.lru.length > 1) {
      const oldest = this.lru[0];
      if (oldest === keepKey || oldest === undefined) break;
      this.lru.shift();
      const entry = this.textures.get(oldest);
      if (entry) {
        if (entry.tex && this.gl && !this.lost) {
          try { this.gl.deleteTexture(entry.tex); } catch { /* already gone */ }
        }
        this.memBytes -= entry.bytes;
        this.textures.delete(oldest);
      }
    }
  }

  /**
   * Get-or-upload a pooled texture. `upload` runs immediately (or after a
   * context restore) with premultiplied-alpha + mipmap parameters preset.
   * Returns null when no GL context is available.
   */
  acquireTexture(
    key: string,
    widthPx: number,
    heightPx: number,
    upload: ((gl: WebGL2RenderingContext, tex: WebGLTexture) => void) | null,
  ): WebGLTexture | null {
    const gl = this.acquire();
    if (!gl || this.lost) return null;
    const existing = this.textures.get(key);
    if (existing?.tex) {
      this.touch(key);
      return existing.tex;
    }
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const bytes = Math.max(4, Math.round(widthPx) * Math.max(1, Math.round(heightPx)) * 4 * 1.34);
    const entry: TextureEntry = { tex, bytes, upload };
    this.textures.set(key, entry);
    this.touch(key);
    if (upload) {
      try { upload(gl, tex); } catch { entry.tex = null; this.textures.delete(key); return null; }
    }
    this.memBytes += bytes;
    this.evictOverBudget(key);
    return entry.tex;
  }

  releaseTexture(key: string): void {
    const entry = this.textures.get(key);
    if (!entry) return;
    if (entry.tex && this.gl && !this.lost) {
      try { this.gl.deleteTexture(entry.tex); } catch { /* already gone */ }
    }
    this.memBytes -= entry.bytes;
    this.textures.delete(key);
    const i = this.lru.indexOf(key);
    if (i >= 0) this.lru.splice(i, 1);
  }

  clearTextures(): void {
    for (const key of [...this.textures.keys()]) this.releaseTexture(key);
  }

  stats(): Compositor25dStats {
    return {
      contextLive: this.gl !== null && !this.lost,
      contextLost: this.lost,
      textures: this.textures.size,
      gpuTextureMemMB: Math.round((this.memBytes / (1024 * 1024)) * 100) / 100,
      budgetMB: Math.round(this.budgetBytes / (1024 * 1024)),
    };
  }

  /** Release the context (test teardown / project switch). Safe to re-acquire. */
  destroy(): void {
    this.clearTextures();
    const gl = this.gl;
    if (gl) {
      try {
        const ext = gl.getExtension('WEBGL_lose_context');
        ext?.loseContext();
      } catch { /* noop */ }
    }
    this.gl = null;
    this.canvas = null;
    this.failed = false;
    this.lost = false;
    this.gradientProgram = null;
    this.quadBuffer = null;
  }

  private gradientGL(): { program: WebGLProgram; buffer: WebGLBuffer } | null {
    const gl = this.gl;
    if (!gl || this.lost) return null;
    if (this.gradientProgram && this.quadBuffer) return { program: this.gradientProgram, buffer: this.quadBuffer };
    try {
      const compile = (type: number, src: string): WebGLShader | null => {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      };
      const vs = compile(gl.VERTEX_SHADER, `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`);
      const fs = compile(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec4 uNodes[36];
uniform float uColU[6];
uniform float uRowV[6];
uniform int uCols;
uniform int uRows;
uniform int uColorSpace; // 0 = oklab, 1 = srgb
uniform int uBicubic;    // 1 = Catmull-Rom, 0 = bilinear
vec4 nodeAt(int cx, int cy){
  int x = clamp(cx, 0, uCols - 1);
  int y = clamp(cy, 0, uRows - 1);
  return uNodes[y * uCols + x];
}
vec2 cellOf(float centres[6], int count, float v){
  if (v <= centres[0]) return vec2(0.0, 0.0);
  if (v >= centres[count - 1]) return vec2(float(count - 2), 1.0);
  int i = 0;
  while (i < count - 2 && v > centres[i + 1]) i++;
  float span = max(1e-9, centres[i + 1] - centres[i]);
  return vec2(float(i), clamp((v - centres[i]) / span, 0.0, 1.0));
}
float cr(float p0, float p1, float p2, float p3, float t){
  float t2 = t * t; float t3 = t2 * t;
  return 0.5 * ((2.0 * p1) + (-p0 + p2) * t + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3);
}
vec4 sampleWorking(vec2 uv){
  vec2 fx = cellOf(uColU, uCols, uv.x);
  vec2 fy = cellOf(uRowV, uRows, uv.y);
  int ix = int(fx.x); int iy = int(fy.x);
  if (uBicubic == 0) {
    vec4 top = mix(nodeAt(ix, iy), nodeAt(ix + 1, iy), fx.y);
    vec4 bot = mix(nodeAt(ix, iy + 1), nodeAt(ix + 1, iy + 1), fx.y);
    return mix(top, bot, fy.y);
  }
  vec4 rows[4];
  for (int r = -1; r <= 2; r++) {
    rows[r + 1] = vec4(
      cr(nodeAt(ix - 1, iy + r).x, nodeAt(ix, iy + r).x, nodeAt(ix + 1, iy + r).x, nodeAt(ix + 2, iy + r).x, fx.y),
      cr(nodeAt(ix - 1, iy + r).y, nodeAt(ix, iy + r).y, nodeAt(ix + 1, iy + r).y, nodeAt(ix + 2, iy + r).y, fx.y),
      cr(nodeAt(ix - 1, iy + r).z, nodeAt(ix, iy + r).z, nodeAt(ix + 1, iy + r).z, nodeAt(ix + 2, iy + r).z, fx.y),
      cr(nodeAt(ix - 1, iy + r).w, nodeAt(ix, iy + r).w, nodeAt(ix + 1, iy + r).w, nodeAt(ix + 2, iy + r).w, fx.y));
  }
  return vec4(
    cr(rows[0].x, rows[1].x, rows[2].x, rows[3].x, fy.y),
    cr(rows[0].y, rows[1].y, rows[2].y, rows[3].y, fy.y),
    cr(rows[0].z, rows[1].z, rows[2].z, rows[3].z, fy.y),
    cr(rows[0].w, rows[1].w, rows[2].w, rows[3].w, fy.y));
}
float toLinear(float c){ return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4); }
float toSrgb1(float c){ return c <= 0.0031308 ? 12.92 * c : 1.055 * pow(max(c, 0.0), 1.0 / 2.4) - 0.055; }
vec3 oklabToSrgb(vec3 lab){
  vec3 lms = vec3(
    lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z,
    lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z,
    lab.x - 0.0894841775 * lab.y - 1.291485548 * lab.z);
  vec3 lin = lms * lms * lms;
  vec3 rgb = vec3(
    4.0767416621 * lin.x - 3.3077115913 * lin.y + 0.2309699292 * lin.z,
    -1.2684380046 * lin.x + 2.6097574011 * lin.y - 0.3413193965 * lin.z,
    -0.0041960863 * lin.x - 0.7034186147 * lin.y + 1.707614701 * lin.z);
  return clamp(vec3(toSrgb1(rgb.x), toSrgb1(rgb.y), toSrgb1(rgb.z)), 0.0, 1.0);
}
float bayer4(vec2 p){
  int x = int(mod(p.x, 4.0)); int y = int(mod(p.y, 4.0));
  int m[16] = int[16](0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5);
  return float(m[y * 4 + x]) / 16.0;
}
void main(){
  vec4 w = sampleWorking(vUv);
  vec3 rgb = uColorSpace == 0 ? oklabToSrgb(w.xyz) : clamp(w.xyz, 0.0, 1.0);
  float dither = (bayer4(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(clamp(rgb + dither, 0.0, 1.0), clamp(w.w, 0.0, 1.0));
}`);
      if (!vs || !fs) return null;
      const program = gl.createProgram();
      if (!program) return null;
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return null;
      }
      const buffer = gl.createBuffer();
      if (!buffer) { gl.deleteProgram(program); return null; }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      this.gradientProgram = program;
      this.quadBuffer = buffer;
      return { program, buffer };
    } catch {
      return null;
    }
  }

  /**
   * WebGL2 fast path for mesh-gradient tiles: renders the gradient into the
   * pooled canvas at `px` and blits into `out` (a 2D canvas). Returns false
   * when GL is unavailable — callers fall back to the Canvas2D tile, which
   * evaluates the identical math on CPU.
   */
  tryDrawMeshGradient(
    grid: MeshGradientGrid,
    interpolation: 'bicubic' | 'bilinear',
    px: number,
    out: HTMLCanvasElement,
  ): boolean {
    const gl = this.acquire();
    if (!gl || this.lost || !this.canvas) return false;
    const parts = this.gradientGL();
    if (!parts) return false;
    const size = Math.max(4, Math.min(1024, Math.round(px)));
    try {
      if (this.canvas.width !== size || this.canvas.height !== size) {
        this.canvas.width = size;
        this.canvas.height = size;
      }
      gl.viewport(0, 0, size, size);
      gl.disable(gl.BLEND);
      gl.useProgram(parts.program);
      const loc = (name: string) => gl.getUniformLocation(parts.program, name);
      gl.uniform1i(loc('uCols'), grid.cols);
      gl.uniform1i(loc('uRows'), grid.rows);
      gl.uniform1i(loc('uColorSpace'), grid.colorSpace === 'oklab' ? 0 : 1);
      gl.uniform1i(loc('uBicubic'), interpolation === 'bicubic' ? 1 : 0);
      const flat = new Float32Array(36 * 4);
      grid.nodes.forEach((node, i) => {
        flat[i * 4] = node.x; flat[i * 4 + 1] = node.y; flat[i * 4 + 2] = node.z; flat[i * 4 + 3] = node.a;
      });
      gl.uniform4fv(loc('uNodes[0]'), flat);
      const colU = new Float32Array(6).fill(1);
      grid.colU.forEach((v, i) => { colU[i] = v; });
      gl.uniform1fv(loc('uColU[0]'), colU);
      const rowV = new Float32Array(6).fill(1);
      grid.rowV.forEach((v, i) => { rowV[i] = v; });
      gl.uniform1fv(loc('uRowV[0]'), rowV);
      gl.bindBuffer(gl.ARRAY_BUFFER, parts.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(0);
      const outCtx = out.getContext('2d');
      if (!outCtx) return false;
      if (out.width !== size || out.height !== size) { out.width = size; out.height = size; }
      outCtx.clearRect(0, 0, size, size);
      outCtx.drawImage(this.canvas, 0, 0);
      return true;
    } catch {
      return false;
    }
  }
}

let sharedPool: Compositor25dContext | null = null;

/** Session singleton pool (created lazily; creation itself allocates no GL). */
export function getCompositor25dPool(): Compositor25dContext {
  if (!sharedPool) sharedPool = new Compositor25dContext();
  return sharedPool;
}

/** Existing pool without forcing creation (renderers that must stay lazy). */
export function peekCompositor25dPool(): Compositor25dContext | null {
  return sharedPool;
}

/** Test/project-switch teardown: releases the pooled context entirely. */
export function destroyCompositor25dPool(): void {
  sharedPool?.destroy();
  sharedPool = null;
}
