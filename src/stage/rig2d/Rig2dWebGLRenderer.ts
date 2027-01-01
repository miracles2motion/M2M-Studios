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
uniform int uMaskMode;     // 1: stencil-silhouette pass (discard alpha <= 0.05)
uniform sampler2D uDst;
in vec2 vUV;
out vec4 fragColor;
vec4 blendOverlay(vec4 src, vec4 dst) {
  vec3 base = dst.rgb / max(dst.a, 1e-5);
  vec3 blend = src.rgb / max(src.a, 1e-5);
  vec3 result = mix(2.0 * base * blend, 1.0 - 2.0 * (1.0 - base) * (1.0 - blend), step(0.5, base));
  float a = src.a + dst.a * (1.0 - src.a);
  vec3 premult = result * src.a * dst.a + src.rgb * (1.0 - dst.a) + dst.rgb * (1.0 - src.a);
  // v0.16.04: stay premultiplied — FBO contents are consumed as premultiplied
  // destinations (composite reads + final blit), never unpremultiply.
  return vec4(premult, a);
}
void main() {
  vec4 tex = texture(uTex, vUV);
  if (uMaskMode == 1 && tex.a <= 0.05) discard;
  // v0.16.04 (W1 root cause): the sampled texture is premultiplied, so the
  // blended source must carry tex.rgb. The previous tint-only colour drew
  // white silhouettes (invisible against pale backdrops on mobile Stage)
  // and dropped every part's painted colour on the WebGL path.
  vec4 src = vec4(tex.rgb * uTint.rgb, tex.a * uTint.a);
  if (uComposite == 1) {
    vec4 dst = texture(uDst, gl_FragCoord.xy / vec2(textureSize(uDst, 0)));
    if (uBlendMode == 3) { fragColor = blendOverlay(src, dst); return; }
    if (uBlendMode == 4) { fragColor = vec4(clamp(dst.rgb + src.rgb, 0.0, 1.0), clamp(dst.a + src.a, 0.0, 1.0)); return; }
  }
  fragColor = src;
}`;

// v0.16.07: final blit pass. The part FBO (premultiplied contents) is
// drawn as a fullscreen triangle into the POOLED canvas's default
// framebuffer and handed to the caller's 2D canvas via drawImage — the
// same pattern Compositor25dPool.tryDrawMeshGradient uses. This replaces
// the v0.16.04 readPixels readback, which (a) stalled the pipeline per
// frame on mobile GPUs and (b) fed premultiplied bytes to putImageData
// (straight-alpha API), double-premultiplying every semi-transparent
// pixel. The pool canvas is created premultipliedAlpha:true, so the
// premultiplied FBO contents pass through correctly end-to-end.
const FINAL_VERT_SRC = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FINAL_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
in vec2 vUV;
out vec4 fragColor;
void main() {
  fragColor = texture(uSrc, vUV);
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
  uMaskMode: WebGLUniformLocation | null;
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
    uMaskMode: gl.getUniformLocation(program, 'uMaskMode'),
    uDst: gl.getUniformLocation(program, 'uDst'),
  };
}

interface FinalProgramBundle {
  program: WebGLProgram;
  uSrc: WebGLUniformLocation | null;
  buffer: WebGLBuffer;
}

function buildFinalProgram(gl: WebGL2RenderingContext): FinalProgramBundle {
  const vs = compile(gl, gl.VERTEX_SHADER, FINAL_VERT_SRC);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FINAL_FRAG_SRC);
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`rig2d final program link failed: ${gl.getProgramInfoLog(program)}`);
  }
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error('rig2d final quad buffer failed');
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  return { program, uSrc: gl.getUniformLocation(program, 'uSrc'), buffer };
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
  // v0.16.04: ping-pong twin. Overlay/add parts composite against the
  // destination frame; sampling the FBO being drawn into is a feedback loop
  // (undefined results on mobile drivers), so the current frame is blitted
  // into the twin and sampled from there instead.
  private fbo2: WebGLFramebuffer | null = null;
  private fboTex2: WebGLTexture | null = null;
  private depthStencil: WebGLRenderbuffer | null = null;
  private fboW = 0;
  private fboH = 0;
  // v0.16.07: final-blit program (pool-canvas passthrough, see
  // blitViaPoolCanvas) replacing the readPixels readback surfaces.
  private finalProg: FinalProgramBundle | null = null;
  private vbo: WebGLBuffer | null = null;
  private ibo: WebGLBuffer | null = null;

  // v0.16.07: context-loss generation tracking. After a loss+restore the
  // cached programs/textures/FBOs are dead handles even though the pooled
  // context object identity survives — reusing them blits blank frames
  // that report success. Poll the pool's (cheap, field-only) lost flag:
  // any observed lost episode forces a full rebuild below.
  private lastLostObserved = false;
  private contextWasLost = false;

  /** Acquire the pooled context + program. Returns false when unavailable. */
  ensureReady(): boolean {
    const pooled = getCompositor25dPool();
    const gl = pooled.acquire();
    if (!pooled || !gl) return false;
    const lostNow = pooled.stats().contextLost;
    if (lostNow || (this.lastLostObserved && !lostNow)) this.contextWasLost = true;
    this.lastLostObserved = lostNow;
    if (lostNow) return false;
    if (this.pooled === pooled && this.glCtx === gl && this.prog && this.finalProg && !this.contextWasLost) return true;
    this.contextWasLost = false;
    try {
      this.finalProg = buildFinalProgram(gl);
      this.prog = buildProgram(gl);
      this.pooled = pooled;
      this.glCtx = gl;
      this.textures.clear();
      this.fbo = null;
      this.fboTex = null;
      this.fbo2 = null;
      this.fboTex2 = null;
      this.depthStencil = null;
      this.fboW = 0;
      this.fboH = 0;
      return true;
    } catch {
      this.pooled = null;
      this.glCtx = null;
      this.prog = null;
      this.finalProg = null;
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

  private ensureFbos(w: number, h: number): boolean {
    const gl = this.glCtx;
    if (!gl) return false;
    if (this.fbo && this.fboTex && this.fbo2 && this.fboTex2 && this.fboW === w && this.fboH === h) return true;
    if (this.fboTex) gl.deleteTexture(this.fboTex);
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    if (this.fboTex2) gl.deleteTexture(this.fboTex2);
    if (this.fbo2) gl.deleteFramebuffer(this.fbo2);
    if (this.depthStencil) gl.deleteRenderbuffer(this.depthStencil);
    this.fboTex = null; this.fbo = null; this.fboTex2 = null; this.fbo2 = null; this.depthStencil = null;
    const makeAttachment = (): { tex: WebGLTexture; fbo: WebGLFramebuffer } | null => {
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    };
    const primary = makeAttachment();
    const twin = makeAttachment();
    if (!primary || !twin) {
      if (primary) { gl.deleteTexture(primary.tex); gl.deleteFramebuffer(primary.fbo); }
      if (twin) { gl.deleteTexture(twin.tex); gl.deleteFramebuffer(twin.fbo); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return false;
    }
    // v0.16.04 (W1): clip masks use stencil ops — the primary FBO needs a
    // real depth-stencil attachment or stencil clears/tests are undefined
    // (mobile drivers may then drop masked draws entirely).
    gl.bindFramebuffer(gl.FRAMEBUFFER, primary.fbo);
    const rb = gl.createRenderbuffer();
    if (rb) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, rb);
      this.depthStencil = rb;
    }
    // Completeness gate (W1.3): an incomplete FBO (oversized/unusual mobile
    // surfaces) must fail soft to the Canvas2D reference path, never blit a
    // blank frame as a successful WebGL paint.
    const complete =
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE &&
      (() => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, twin.fbo);
        return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      })();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) {
      gl.deleteTexture(primary.tex); gl.deleteFramebuffer(primary.fbo);
      gl.deleteTexture(twin.tex); gl.deleteFramebuffer(twin.fbo);
      if (this.depthStencil) { gl.deleteRenderbuffer(this.depthStencil); this.depthStencil = null; }
      return false;
    }
    this.fboTex = primary.tex;
    this.fbo = primary.fbo;
    this.fboTex2 = twin.tex;
    this.fbo2 = twin.fbo;
    this.fboW = w;
    this.fboH = h;
    return true;
  }

  /**
   * v0.16.07: blit the part FBO into the caller's 2D canvas via the pooled
   * canvas (premultipliedAlpha:true) + a passthrough final quad. Returns
   * false on any failure so the caller falls back to the Canvas2D
   * reference painter instead of showing a stale/blank scratch surface.
   * The drawImage happens synchronously in the same task as the GL draw,
   * so the pool canvas (preserveDrawingBuffer:false) is still valid.
   */
  private blitViaPoolCanvas(target: HTMLCanvasElement, destW: number, destH: number): boolean {
    const gl = this.glCtx;
    const fin = this.finalProg;
    if (!gl || !fin || !this.fboTex || !this.pooled) return false;
    const poolCanvas = this.pooled.prepareCanvas(destW, destH);
    if (!poolCanvas) return false;
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, destW, destH);
      gl.disable(gl.BLEND);
      gl.disable(gl.STENCIL_TEST);
      gl.useProgram(fin.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.uniform1i(fin.uSrc, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, fin.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(0);
    } catch {
      return false;
    }
    const ctx = target.getContext('2d');
    if (!ctx) return false;
    if (target.width !== destW || target.height !== destH) {
      target.width = destW;
      target.height = destH;
    }
    ctx.clearRect(0, 0, destW, destH);
    ctx.drawImage(poolCanvas, 0, 0);
    return true;
  }

  /**
   * v0.16.07: approximate GPU bytes held by this renderer (part textures +
   * ping-pong FBOs + depth-stencil), for Stage telemetry honesty — the
   * compositor pool's own counter never included rig textures, so Stage
   * rows read gpuTextureMemMB 0 even while WebGL painted every frame.
   */
  textureMemoryMB(): number {
    let bytes = 0;
    for (const entry of this.textures.values()) {
      bytes += Math.max(0, entry.canvas.width) * Math.max(0, entry.canvas.height) * 4;
    }
    bytes += this.fboW * this.fboH * 4 * 2;
    if (this.depthStencil) bytes += this.fboW * this.fboH * 4;
    return Math.round((bytes / (1024 * 1024)) * 100) / 100;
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
    // v0.16.04 (W1.3): a lost pooled context must route to the Canvas2D
    // reference path seamlessly instead of blitting an uninitialized frame.
    if (gl.isContextLost()) return info;
    if (!this.ensureFbos(Math.max(1, destW), Math.max(1, destH))) return info;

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
        // v0.16.07 (orientation root cause): mesh UVs are canvas-style
        // (v=0 at part top — see triangulatePartBounds), and the part
        // texture is uploaded with UNPACK_FLIP_Y_WEBGL=false, so texture
        // row 0 (canvas top) sits at v=0. Sampling v as-authored maps
        // part-top to texture-top, matching the Canvas2D reference
        // (drawImage at bounds origin). The previous `1 - uv.y` flipped
        // every part's texture inside its bounds — on large parts the
        // whole portrait rendered upside-down on Live Stage while
        // Export (Canvas2D painter) stayed correct.
        interleaved[i * 4 + 3] = mesh.uvs[i * 2 + 1];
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
      gl.uniform1i(prog.uMaskMode, pass === 'mask' ? 1 : 0);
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
        // overlay / add: composite in-shader against the current frame.
        // v0.16.04: snapshot the destination into the ping-pong twin first —
        // sampling the FBO being drawn into is a feedback loop.
        gl.blendFunc(gl.ONE, gl.ZERO);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo2);
        gl.blitFramebuffer(0, 0, destW, destH, 0, 0, destW, destH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.uniform1i(prog.uComposite, 1);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.fboTex2);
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
    // v0.16.07: usedWebGL only when the blit actually landed — a failed
    // blit must route the caller to the Canvas2D reference painter, not
    // present a stale scratch frame as a successful WebGL paint.
    info.usedWebGL = this.blitViaPoolCanvas(target, destW, destH);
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
      if (this.fboTex2) gl.deleteTexture(this.fboTex2);
      if (this.fbo2) gl.deleteFramebuffer(this.fbo2);
      if (this.depthStencil) gl.deleteRenderbuffer(this.depthStencil);
      if (this.vbo) gl.deleteBuffer(this.vbo);
      if (this.ibo) gl.deleteBuffer(this.ibo);
      if (this.prog) gl.deleteProgram(this.prog.program);
      if (this.finalProg) {
        gl.deleteBuffer(this.finalProg.buffer);
        gl.deleteProgram(this.finalProg.program);
      }
    }
    this.textures.clear();
    this.pooled = null;
    this.glCtx = null;
    this.prog = null;
    this.finalProg = null;
    this.fbo = null;
    this.fboTex = null;
    this.fbo2 = null;
    this.fboTex2 = null;
    this.depthStencil = null;
    this.vbo = null;
    this.ibo = null;
    this.fboW = 0;
    this.fboH = 0;
  }
}

let sharedRenderer: Rig2dWebGLRenderer | null = null;
/** Module singleton — one renderer per app (textures share the LRU). */
export function getRig2dWebGLRenderer(): Rig2dWebGLRenderer {
  if (!sharedRenderer) sharedRenderer = new Rig2dWebGLRenderer();
  return sharedRenderer;
}

/** Existing singleton without forcing creation (teardown paths). */
export function peekRig2dWebGLRenderer(): Rig2dWebGLRenderer | null {
  return sharedRenderer;
}

/** v0.16.04 (W6): release every GPU object the shared renderer owns. */
export function disposeSharedRig2dWebGLRenderer(): void {
  try {
    sharedRenderer?.dispose();
  } catch {
    /* context already gone — disposal stays best-effort */
  }
  sharedRenderer = null;
}
