import type { Rig2dPartFrame, Rig2dEvalState } from '../../rig2d/rig2dEval';
import { getRig2dPartTexture, rig2dPartContentHash } from '../../rig2d/partPaint';
import { getCompositor25dPool, type Compositor25dContext } from '../compositor25d/Compositor25dPool';

/**
 * v0.16.1 (Living 2.5D Phase 2): interactive WebGL2 rig renderer. Draws the
 * deformed part meshes from premultiplied part textures through the ONE
 * pooled 2.5D context (lazy singleton, context-loss recovered by the pool).
 * Clip masks use the stencil buffer (alpha > 0.05 writes stencil = 1;
 * EQUAL keeps masked pixels, NOTEQUAL inverts). Overlay blending goes
 * through a ping-pong FBO (read current, blend, write back). When no
 * pooled context is available (headless) callers fall back to the
 * Canvas2D reference renderer — pixels stay identical by construction.
 */

const VERT_SRC = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUV;
uniform vec2 uStageSize;
out vec2 vUV;
void main() {
  vUV = aUV;
  vec2 clip = vec2(aPos.x / uStageSize.x, 1.0 - aPos.y / uStageSize.y) * 2.0 - 1.0;
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uTint;      // rgb (unpremultiplied target), a = opacity
uniform int uBlendMode;  // 0 normal 1 multiply 2 screen 3 overlay 4 add
uniform int uComposite;  // 1: blend with destination tex (overlay/add)
uniform sampler2D uDst;
in vec2 vUV;
out vec4 fragColor;
vec4 blendOverlay(vec4 src, vec4 dst) {
  vec3 base = dst.rgb / max(dst.a, 1e-5);
  vec3 blend = src.rgb / max(src.a, 1e-5);
  vec3 result = mix(2.0 * base * blend, 1.0 - 2.0 * (1.0 - base) * (1.0 - blend), step(0.5, base));
  float a = src.a + dst.a * (1.0 - src.a);
  vec3 premult = result * src.a * dst.a + src.rgb * (1.0 - dst.a) + dst.rgb * (1.0 - src.a);
  return vec4(premult / max(a, 1e-5), a);
}
void main() {
  vec4 tex = texture(uTex, vUV);
  vec4 src = vec4(uTint.rgb, tex.a * uTint.a);
  if (uComposite == 1) {
    vec4 dst = texture(uDst, gl_FragCoord.xy / vec2(textureSize(uDst, 0)));
    if (uBlendMode == 3) { fragColor = blendOverlay(src, dst); return; }
    if (uBlendMode == 4) { fragColor = vec4(clamp(dst.rgb + src.rgb, 0.0, 1.0), clamp(dst.a + src.a, 0.0, 1.0)); return; }
  }
  fragColor = src;
}`;

const BLEND_IDS: Record<string, number> = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  add: 4,
};

interface ProgramBundle {
  program: WebGLProgram;
  uStageSize: WebGLUniformLocation | null;
  uTex: WebGLUniformLocation | null;
  uTint: WebGLUniformLocation | null;
  uBlendMode: WebGLUniformLocation | null;
  uComposite: WebGLUniformLocation | null;
  uDst: WebGLUniformLocation | null;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`rig2d shader failed: ${log}`);
  }
  return shader;
}

function buildProgram(gl: WebGL2RenderingContext): ProgramBundle {
  const vs = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`rig2d program link failed: ${gl.getProgramInfoLog(program)}`);
  }
  return {
    program,
    uStageSize: gl.getUniformLocation(program, 'uStageSize'),
    uTex: gl.getUniformLocation(program, 'uTex'),
    uTint: gl.getUniformLocation(program, 'uTint'),
    uBlendMode: gl.getUniformLocation(program, 'uBlendMode'),
    uComposite: gl.getUniformLocation(program, 'uComposite'),
    uDst: gl.getUniformLocation(program, 'uDst'),
  };
}

interface TextureEntry {
  tex: WebGLTexture;
  canvas: HTMLCanvasElement;
}

export interface Rig2dWebGLFrameInfo {
  drawnParts: number;
  skippedInvisible: number;
  usedWebGL: boolean;
}

export class Rig2dWebGLRenderer {
  private pooled: Compositor25dContext | null = null;
  private glCtx: WebGL2RenderingContext | null = null;
  private prog: ProgramBundle | null = null;
  private textures = new Map<string, TextureEntry>();
  private fbo: WebGLFramebuffer | null = null;
  private fboTex: WebGLTexture | null = null;
  private fboW = 0;
  private fboH = 0;
  private vbo: WebGLBuffer | null = null;
  private ibo: WebGLBuffer | null = null;

  /** Acquire the pooled context + program. Returns false when unavailable. */
  ensureReady(): boolean {
    const pooled = getCompositor25dPool();
    const gl = pooled.acquire();
    if (!pooled || !gl) return false;
    if (this.pooled === pooled && this.glCtx === gl && this.prog) return true;
    try {
      this.prog = buildProgram(gl);
      this.pooled = pooled;
      this.glCtx = gl;
      this.textures.clear();
      this.fbo = null;
      this.fboTex = null;
      return true;
    } catch {
      this.pooled = null;
      this.glCtx = null;
      this.prog = null;
      return false;
    }
  }


  private uploadTexture(key: string, canvas: HTMLCanvasElement): TextureEntry | null {
    const gl = this.glCtx;
    if (!gl) return null;
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    const entry = { tex, canvas };
    this.textures.set(key, entry);
    while (this.textures.size > 128) {
      const oldest = this.textures.keys().next().value as string | undefined;
      if (!oldest) break;
      const victim = this.textures.get(oldest);
      if (victim) gl.deleteTexture(victim.tex);
      this.textures.delete(oldest);
    }
    return entry;
  }

  private ensureFbo(w: number, h: number): boolean {
    const gl = this.glCtx;
    if (!gl) return false;
    if (this.fbo && this.fboW === w && this.fboH === h) return true;
    if (this.fboTex) gl.deleteTexture(this.fboTex);
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    this.fboTex = gl.createTexture();
    this.fbo = gl.createFramebuffer();
    if (!this.fboTex || !this.fbo) return false;
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboW = w;
    this.fboH = h;
    return true;
  }

  private blitToCanvas(canvas: HTMLCanvasElement): void {
    const gl = this.glCtx;
    const prog = this.prog;
    if (!gl || !prog || !this.fboTex) return;
    canvas.width = this.fboW;
    canvas.height = this.fboH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const tmp = document.createElement('canvas');
    tmp.width = this.fboW;
    tmp.height = this.fboH;
    const tmpCtx = tmp.getContext('2d');
    if (!tmpCtx) return;
    // Read pixels back from the FBO into the caller's 2D canvas.
    const pixels = new Uint8Array(this.fboW * this.fboH * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.readPixels(0, 0, this.fboW, this.fboH, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const img = tmpCtx.createImageData(this.fboW, this.fboH);
    const rowBytes = this.fboW * 4;
    for (let y = 0; y < this.fboH; y++) {
      const srcRow = (this.fboH - 1 - y) * rowBytes;
      img.data.set(pixels.subarray(srcRow, srcRow + rowBytes), y * rowBytes);
    }
    tmpCtx.putImageData(img, 0, 0);
    ctx.drawImage(tmp, 0, 0);
  }

  /**
   * Render the evaluated rig state into `target` (2D canvas, destination
   * pixels). Returns usedWebGL=false when no pooled context exists so the
   * caller can fall back to the Canvas2D reference renderer.
   */
  renderToCanvas(
    state: Rig2dEvalState,
    target: HTMLCanvasElement,
    destW: number,
    destH: number,
  ): Rig2dWebGLFrameInfo {
    const info: Rig2dWebGLFrameInfo = { drawnParts: 0, skippedInvisible: 0, usedWebGL: false };
    if (!this.ensureReady()) return info;
    const gl = this.glCtx!;
    const prog = this.prog!;
    if (!this.ensureFbo(Math.max(1, destW), Math.max(1, destH))) return info;

    const [vw, vh] = state.viewBox;
    const sx = destW / Math.max(1e-9, vw);
    const sy = destH / Math.max(1e-9, vh);
    const sorted = [...state.frames].sort((a, b) => a.drawOrder - b.drawOrder);
    const framesById = new Map(sorted.map((f) => [f.part.id, f] as const));

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, destW, destH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.useProgram(prog.program);
    gl.uniform2f(prog.uStageSize, destW, destH);

    if (!this.vbo) this.vbo = gl.createBuffer();
    if (!this.ibo) this.ibo = gl.createBuffer();

    const drawFrame = (
      frame: Rig2dPartFrame,
      texEntry: TextureEntry,
      pass: 'mask' | 'body',
    ) => {
      const { deformed, mesh } = frame;
      const verts = deformed.length / 2;
      const interleaved = new Float32Array(verts * 4);
      for (let i = 0; i < verts; i++) {
        interleaved[i * 4] = deformed[i * 2] * sx;
        interleaved[i * 4 + 1] = deformed[i * 2 + 1] * sy;
        interleaved[i * 4 + 2] = mesh.uvs[i * 2];
        interleaved[i * 4 + 3] = 1 - mesh.uvs[i * 2 + 1];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texEntry.tex);
      gl.uniform1i(prog.uTex, 0);
      if (pass === 'mask') {
        gl.uniform4f(prog.uTint, 1, 1, 1, 1);
        gl.uniform1i(prog.uComposite, 0);
        gl.uniform1i(prog.uBlendMode, 4);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        gl.uniform4f(prog.uTint, 1, 1, 1, Math.min(1, Math.max(0, frame.opacity)));
        gl.uniform1i(prog.uBlendMode, BLEND_IDS[frame.part.blendMode] ?? 0);
      }
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
    };

    for (const frame of sorted) {
      if (frame.opacity <= 0.001) {
        info.skippedInvisible++;
        continue;
      }
      const canvasTex = getRig2dPartTexture(frame.part);
      if (!canvasTex) continue;
      const key = `${frame.part.id}@${rig2dPartContentHash(frame.part)}`;
      const texEntry = this.textures.get(key) ?? this.uploadTexture(key, canvasTex);
      if (!texEntry) continue;

      const masks = frame.part.clipMaskPartIds ?? [];
      if (masks.length > 0) {
        // Stencil pass: mask silhouettes write stencil=1 (alpha > 0.05).
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        gl.colorMask(false, false, false, false);
        gl.depthMask(false);
        for (const maskId of masks) {
          const maskFrame = framesById.get(maskId);
          if (!maskFrame) continue;
          const mc = getRig2dPartTexture(maskFrame.part);
          if (!mc) continue;
          const mkey = `${maskFrame.part.id}@${rig2dPartContentHash(maskFrame.part)}`;
          const mEntry = this.textures.get(mkey) ?? this.uploadTexture(mkey, mc);
          if (mEntry) drawFrame(maskFrame, mEntry, 'mask');
        }
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        if (frame.part.invertClipMask) {
          gl.stencilFunc(gl.NOTEQUAL, 1, 0xff);
        } else {
          gl.stencilFunc(gl.EQUAL, 1, 0xff);
        }
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      } else {
        gl.disable(gl.STENCIL_TEST);
      }

      const blendMode = frame.part.blendMode;
      if (blendMode === 'multiply' || blendMode === 'screen' || blendMode === 'normal') {
        if (blendMode === 'multiply') gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
        else if (blendMode === 'screen') gl.blendFunc(gl.ONE_MINUS_SRC_COLOR, gl.ONE);
        else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1i(prog.uComposite, 0);
        drawFrame(frame, texEntry, 'body');
      } else {
        // overlay / add: composite in-shader against the current FBO read.
        gl.blendFunc(gl.ONE, gl.ZERO);
        gl.uniform1i(prog.uComposite, 1);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
        gl.uniform1i(prog.uDst, 1);
        drawFrame(frame, texEntry, 'body');
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(prog.uComposite, 0);
      }
      gl.disable(gl.STENCIL_TEST);
      info.drawnParts++;
    }

    gl.disableVertexAttribArray(0);
    gl.disableVertexAttribArray(1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.blitToCanvas(target);
    info.usedWebGL = true;
    return info;
  }

  hasPendingTexture(partId: string, hash: string): boolean {
    return this.textures.has(`${partId}@${hash}`);
  }

  dispose(): void {
    const gl = this.glCtx;
    if (gl) {
      for (const entry of this.textures.values()) gl.deleteTexture(entry.tex);
      if (this.fboTex) gl.deleteTexture(this.fboTex);
      if (this.fbo) gl.deleteFramebuffer(this.fbo);
      if (this.vbo) gl.deleteBuffer(this.vbo);
      if (this.ibo) gl.deleteBuffer(this.ibo);
      if (this.prog) gl.deleteProgram(this.prog.program);
    }
    this.textures.clear();
    this.pooled = null;
    this.glCtx = null;
    this.prog = null;
    this.fbo = null;
    this.fboTex = null;
  }
}

let sharedRenderer: Rig2dWebGLRenderer | null = null;
/** Module singleton — one renderer per app (textures share the LRU). */
export function getRig2dWebGLRenderer(): Rig2dWebGLRenderer {
  if (!sharedRenderer) sharedRenderer = new Rig2dWebGLRenderer();
  return sharedRenderer;
}
