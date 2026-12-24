/**
 * WebGL shader compile/link failure boundary (v0.14.15).
 *
 * A procedural-PBR program that fails to compile does not throw: three logs
 * `THREE.WebGLProgram: Shader Error … VALIDATE_STATUS false`, the program
 * never links, and every mesh bound to it draws NOTHING. That is a silent
 * invisible-mesh regression — Caliber 02 lost `case_barrel`, both straps, the
 * lugs, both bridges and the mainplate while plain `MeshPhysicalMaterial`
 * siblings in the same ParametricScript3D group rendered normally, and jsdom
 * tests cannot see it because no GL ever runs there.
 *
 * Every renderer installs `renderer.debug.onShaderError`, which reports here.
 * The buffer is drained into `diagnostics.renderDiagnostics[].warnings` so a
 * Flight Recorder export names the dead material instead of shipping blanks.
 *
 * Pure and dependency-free: no document/beat/layer knowledge lives here.
 */

export interface ShaderFailureReport {
  /** Material name from the program's compile-time define, or 'unknown'. */
  material: string;
  /** `vertex` / `fragment`, whichever failed to compile. */
  stage: 'vertex' | 'fragment' | 'link';
  /** First meaningful line of the driver info log. */
  message: string;
  at: number;
}

let pending: ShaderFailureReport[] = [];

/** Pull the first error line out of a raw GL info log. */
function firstErrorLine(log: string): string {
  const lines = log
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const err = lines.find((l) => /error|warning|undeclared|syntax/i.test(l));
  return (err ?? lines[0] ?? 'compile failed').slice(0, 300);
}

/**
 * `renderer.debug.onShaderError` implementation — attach it to every
 * `WebGLRenderer` right after construction. Never throws.
 */
export function installShaderFailureReporter(
  renderer: { debug?: { onShaderError?: unknown }; getContext?: () => WebGLRenderingContext | WebGL2RenderingContext | null }
): void {
  try {
    renderer.debug ??= {};
    renderer.debug.onShaderError = (
      gl: WebGLRenderingContext | WebGL2RenderingContext,
      program: WebGLProgram,
      glVertexShader: WebGLShader,
      glFragmentShader: WebGLShader
    ) => {
      const vertexOk = gl.getShaderParameter(glVertexShader, gl.COMPILE_STATUS);
      const fragmentOk = gl.getShaderParameter(glFragmentShader, gl.COMPILE_STATUS);
      const stage: ShaderFailureReport['stage'] = vertexOk ? (fragmentOk ? 'link' : 'fragment') : 'vertex';
      const log = stage === 'link' ? gl.getProgramInfoLog(program) || '' : gl.getShaderInfoLog(stage === 'vertex' ? glVertexShader : glFragmentShader) || '';
      // three names the material on the program; fall back to the define it
      // stamps as `#define MATERIAL_NAME …` when the driver does not expose it.
      const material = readMaterialName(gl, program) ?? 'unknown';
      const report: ShaderFailureReport = { material, stage, message: firstErrorLine(log), at: Date.now() };
      const duplicate = pending.some((e) => e.material === report.material && e.stage === report.stage && e.message === report.message);
      if (!duplicate) pending.push(report);
      console.error(
        `[m2m] WebGL ${stage} shader failed for material "${material}": ${report.message}` +
          (pending.length > 1 ? ` (+${pending.length - 1} earlier)` : '')
      );
    };
  } catch {
    /* renderer.debug is read-only on this three build — failures stay in console */
  }
}

/** Best-effort material name: three's own log line carries it, the define is the fallback. */
function readMaterialName(gl: WebGLRenderingContext | WebGL2RenderingContext, program: WebGLProgram): string | null {
  try {
    const source = gl.getAttachedShaders?.(program) ?? [];
    for (const shader of source) {
      const src = gl.getShaderSource(shader) || '';
      const m = src.match(/#define\s+MATERIAL_NAME\s+(\w+)/);
      if (m) return m[1];
      const n = src.match(/material\s+(\w+)\s*;/);
      if (n) return n[1];
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Drain the buffer (export outcomes splice the messages into their diagnostics warnings). */
export function takeShaderFailureWarnings(): string[] {
  if (pending.length === 0) return [];
  const out = pending.map(
    (e) =>
      `WebGL ${e.stage} shader failed to compile for material "${e.material}" (${e.message}); meshes using it render nothing.`
  );
  pending = [];
  return out;
}

/** Read without draining (tests / diagnostics panels). */
export function peekShaderFailures(): readonly ShaderFailureReport[] {
  return pending.map((e) => ({ ...e }));
}

/** Test helper: clear any un-drained reports between cases. */
export function resetShaderFailures(): void {
  pending = [];
}
