#!/usr/bin/env node
/**
 * v0.14.15 — headless Playwright render check for WebGL shader health.
 *
 * Guards the exact regression that shipped in v0.14.13 and stayed until
 * v0.14.15: a procedural-PBR fragment shader referencing an undeclared uniform
 * (`uPbrSeed`) fails to compile, three reports `VALIDATE_STATUS false`, the
 * program never links and the mesh draws NOTHING — while `MeshPhysicalMaterial`
 * siblings in the same ParametricScript3D group render normally, so the loss
 * (case_barrel, both straps, the lugs, both bridges, the mainplate) looks like
 * an authoring problem rather than a shader one. jsdom cannot see it because no
 * GL context ever runs there.
 *
 * What it asserts, against the real Caliber 02 project:
 *   1. 0 shader compile failures, 0 program link failures, 0 GL errors.
 *   2. The authored baseline renders: `case_barrel`, `bridge_barrel`,
 *      `mainplate_disc` and `strap_bot` each contribute non-empty pixels.
 *   3. The `brush x pattern` matrix renders: every combination of
 *      brush {straight, spun, sunburst} x pattern {stripes, checker} applied
 *      as a per-node `pbr` override leaves every touched mesh non-empty.
 *
 * Usage:
 *   M2M_CHROMIUM_EXE=/tmp/chromium M2M_CHROMIUM_LIBS=/tmp/al2023/lib \
 *     node scripts/shaderCheck.mjs [project.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withAppPage } from './lib/browserHarness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectPath =
  process.argv[2] ??
  path.join(ROOT, '.m2m', 'v01415', 'caliber-02-v2.project.json');

if (!fs.existsSync(projectPath)) {
  console.error(`shaderCheck: project not found: ${projectPath}`);
  process.exit(2);
}

const raw = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
const docInput = raw.doc ?? raw;

/** The 3x2 matrix, mapped onto parts that are procedural-PBR in Caliber 02. */
const MATRIX = [
  { part: 'case_barrel', brush: 'straight', pattern: 'stripes' },
  { part: 'bezel_steel', brush: 'spun', pattern: 'stripes' },
  { part: 'bridge_train', brush: 'sunburst', pattern: 'stripes' },
  { part: 'bridge_barrel', brush: 'straight', pattern: 'checker' },
  { part: 'mainplate_disc', brush: 'spun', pattern: 'checker' },
  { part: 'strap_bot', brush: 'sunburst', pattern: 'checker' },
];
const REQUIRED = ['case_barrel', 'bridge_barrel', 'mainplate_disc', 'strap_bot'];

const consoleHits = [];
const result = await withAppPage(ROOT, async (page) => {
  page.on('console', (m) => {
    const t = m.text();
    if (/shader|undeclared|VALIDATE_STATUS|WebGLProgram|Program Info Log/i.test(t)) {
      consoleHits.push(`[${m.type()}] ${t.slice(0, 500)}`);
    }
  });
  page.on('pageerror', (e) => consoleHits.push(`[pageerror] ${String(e).slice(0, 500)}`));

  return page.evaluate(
    async ({ docInput, MATRIX, REQUIRED }) => {
      const engine = await import('/src/export/videoExportEngine.ts');
      const types = await import('/src/types/motionDoc.ts');
      const bridge = await import('/src/parametric/sceneBridge.ts');
      const doc = types.motionDocSchema.parse(docInput);
      await bridge.preloadParametricScripts(doc);
      const images = await engine.preloadDocImages(doc);

      // ---- hook every WebGL context: compile/link status + GL errors ----
      const glLog = { shaders: [], programs: [], glErrors: 0, contexts: 0 };
      const hookCtx = (ctx, type) => {
        if ((type === 'webgl2' || type === 'webgl') && ctx && !ctx.__m2mShaderCheck) {
          ctx.__m2mShaderCheck = true;
          glLog.contexts++;
          const origCompile = ctx.compileShader.bind(ctx);
          ctx.compileShader = (sh) => {
            origCompile(sh);
            if (!ctx.getShaderParameter(sh, ctx.COMPILE_STATUS)) {
              glLog.shaders.push({
                stage: ctx.getShaderParameter(sh, ctx.SHADER_TYPE) === ctx.VERTEX_SHADER ? 'vertex' : 'fragment',
                log: (ctx.getShaderInfoLog(sh) || '').slice(0, 800),
              });
            }
          };
          const origLink = ctx.linkProgram.bind(ctx);
          ctx.linkProgram = (p) => {
            origLink(p);
            if (!ctx.getProgramParameter(p, ctx.LINK_STATUS)) {
              glLog.programs.push({ log: (ctx.getProgramInfoLog(p) || '').slice(0, 800) });
            }
          };
          // Drain and record every non-NO_ERROR code (three's own calls flow
          // through here too, so nothing is missed or swallowed silently).
          const origGetError = ctx.getError.bind(ctx);
          ctx.getError = () => {
            let code = origGetError();
            let guard = 0;
            while (code !== ctx.NO_ERROR && guard++ < 32) {
              glLog.glErrors++;
              code = origGetError();
            }
            return code;
          };
        }
        return ctx;
      };
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return hookCtx(origGetContext.call(this, type, ...rest), type);
      };
      if (typeof OffscreenCanvas !== 'undefined') {
        const origOS = OffscreenCanvas.prototype.getContext;
        OffscreenCanvas.prototype.getContext = function (type, ...rest) {
          return hookCtx(origOS.call(this, type, ...rest), type);
        };
      }

      const W = 405;
      const H = 720;
      const mk = () => {
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        return { c, ctx: c.getContext('2d', { willReadFrequently: true }) };
      };
      const rig = new engine.OffscreenThreeExportRig(W, H);
      const one = (target, d) =>
        engine.renderMotionDocSubframeToCtx({ ctx: target.ctx, doc: d, timeSec: 26.4, width: W, height: H, threeRig: rig, loadedImages: images });
      /** Determinism: burn one render before every capture. */
      const render = (d) => {
        const t = mk();
        one(mk(), d);
        one(t, d);
        return t;
      };
      const diff = (a, b) => {
        let any = 0;
        for (let i = 0; i < a.length; i += 4) {
          const dd = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
          if (dd > 6) any++;
        }
        return +((any / (W * H)) * 100).toFixed(3);
      };
      const hideMany = (base, names) => {
        const clone = structuredClone(base);
        const list = clone.beats[0].layers[0].glbNodeOverrides;
        for (const name of names) {
          let ov = list.find((o) => o.nodeName === name);
          if (!ov) {
            ov = { nodeName: name };
            list.push(ov);
          }
          ov.visible = false;
        }
        return clone;
      };
      const probeAll = (d, names) => {
        const base = render(d);
        const basePx = base.ctx.getImageData(0, 0, W, H).data;
        const out = {};
        for (const name of names) {
          const t = render(hideMany(d, [name]));
          out[name] = diff(basePx, t.ctx.getImageData(0, 0, W, H).data);
        }
        return out;
      };

      // ---- Phase A: the authored project as shipped ---------------------
      const baseline = probeAll(doc, REQUIRED);

      // ---- Phase B: brush x pattern matrix as per-node pbr overrides ----
      const matrixDoc = structuredClone(docInput);
      const list = matrixDoc.beats[0].layers[0].glbNodeOverrides;
      for (const m of MATRIX) {
        let ov = list.find((o) => o.nodeName === m.part);
        if (!ov) {
          ov = { nodeName: m.part };
          list.push(ov);
        }
        ov.pbr = { ...(ov.pbr ?? {}), brush: m.brush, pattern: m.pattern };
      }
      const matrix = types.motionDocSchema.parse(matrixDoc);
      await bridge.preloadParametricScripts(matrix);
      const matrixProbes = probeAll(matrix, MATRIX.map((m) => m.part));

      rig.dispose();
      return { baseline, matrix: matrixProbes, glLog };
    },
    { docInput, MATRIX, REQUIRED }
  );
});

// ---- verdict ------------------------------------------------------------
const problems = [];
if (result.glLog.shaders.length) {
  problems.push(`${result.glLog.shaders.length} shader compile failure(s): ${JSON.stringify(result.glLog.shaders[0])}`);
}
if (result.glLog.programs.length) {
  problems.push(`${result.glLog.programs.length} program link failure(s): ${JSON.stringify(result.glLog.programs[0])}`);
}
if (result.glLog.glErrors > 0) problems.push(`${result.glLog.glErrors} GL error code(s) raised`);
const consoleErrors = consoleHits.filter((c) => /\[error\]|\[pageerror\]/i.test(c));
if (consoleErrors.length) problems.push(`${consoleErrors.length} console error(s): ${consoleErrors[0]}`);

const empty = [];
for (const [phase, probes] of [
  ['baseline', result.baseline],
  ['matrix', result.matrix],
]) {
  for (const [name, pct] of Object.entries(probes)) {
    if (!(pct > 0)) empty.push(`${phase}:${name}=${pct}%`);
  }
}
if (empty.length) problems.push(`mesh(es) rendered nothing: ${empty.join(', ')}`);

console.log(`shaderCheck contexts=${result.glLog.contexts} shadersFailed=${result.glLog.shaders.length} programsFailed=${result.glLog.programs.length} glErrors=${result.glLog.glErrors}`);
console.log('baseline (% changed when hidden):', JSON.stringify(result.baseline));
console.log('brush x pattern matrix:', JSON.stringify(result.matrix));

if (problems.length) {
  console.error('shaderCheck FAILED:');
  for (const p of problems) console.error(`  - ${p}`);
  if (consoleErrors.length) console.error('console:', consoleErrors.slice(0, 5).join('\n  '));
  process.exit(1);
}
console.log('shaderCheck PASSED: 0 WebGL shader/program errors, every required mesh non-empty.');
