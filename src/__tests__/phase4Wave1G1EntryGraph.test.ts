import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * v0.14.0 — Wave 1 Gate G1 (structural half): the /projects entry graph must
 * ship ZERO bytes of three/spark/rapier/trace/template JSON (and the other
 * heavy runtimes split out during the capability-split shell work) before the
 * first dashboard paint.
 *
 * Walks the STATIC import graph from `src/main.tsx` (type-only imports and
 * dynamic `import()` calls are not bundle edges) and asserts none of the
 * forbidden modules are reachable. The byte budget itself is verified against
 * the production build by the phase report (gzip of the entry chunk plus its
 * modulepreload graph must stay under 250 KB).
 */

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');

/** Node modules that must never be statically reachable from the dashboard entry. */
const FORBIDDEN: Array<{ match: RegExp; why: string }> = [
  { match: /^three$/, why: 'three (WebGL) loads with the stage chunk only' },
  { match: /^three\//, why: 'three examples load with the stage chunk only' },
  { match: /^@sparkjsdev\/spark/, why: 'spark splats are studio-only' },
  { match: /^@dimforge\/rapier/, why: 'rapier physics is studio-only' },
  { match: /^imagetracerjs$/, why: 'Vector Trace runtime is studio-only' },
  { match: /^paper$/, why: 'paper vector geometry is studio-only' },
  { match: /^js-yaml$/, why: 'skill import pipeline is an async chunk' },
  { match: /^fflate$/, why: 'skill codec is an async chunk' },
  { match: /^@openuidev\/lang-core$/, why: 'OpenUI plan parser is studio-only' },
  { match: /^@openuidev\/react-lang$/, why: 'OpenUI renderer is studio-only' },
];

/** Repo modules that must never be statically reachable from the dashboard entry. */
const FORBIDDEN_SRC: Array<{ match: RegExp; why: string }> = [
  { match: /\/data\/starterProjects(?:\.ts|\.tsx)$/, why: 'starter/lab film JSON is an async chunk' },
  { match: /\/data\/flagshipTemplates(?:\.ts|\.tsx)$/, why: 'flagship film JSON is an async chunk' },
  { match: /\/data\/alien3dTemplates(?:\.ts|\.tsx)$/, why: 'alien fixture JSON is an async chunk' },
  { match: /\/data\/nextGenShowcaseTemplates(?:\.ts|\.tsx)$/, why: 'showcase fixture JSON is an async chunk' },
  { match: /\/vector\/traceV2\//, why: 'Vector Trace engine is studio-only' },
  /* v0.16.0 Living 2.5D runtime: evaluators + pooled WebGL2 compositor are
     studio-only; the boot shell must never statically pull them in. */
  { match: /\/vector\/strokeProfileExpand(?:\.ts|\.tsx)$/, why: 'stroke-profile expander is studio-only' },
  { match: /\/vector\/meshGradientEval(?:\.ts|\.tsx)$/, why: 'mesh-gradient evaluator is studio-only' },
  { match: /\/vector\/vectorBrushPass(?:\.ts|\.tsx)$/, why: 'vector brush pass is studio-only' },
  { match: /\/stage\/camera2dParallax(?:\.ts|\.tsx)$/, why: '2.5D camera evaluator is studio-only' },
  { match: /\/stage\/compositor25d\//, why: 'pooled WebGL2 compositor is studio-only' },
  /* v0.16.1/v0.16.2 Living 2.5D Phases 2-3: rig evaluators, WebGL rig
     renderer and cel-lighting passes are studio-only runtime. */
  { match: /\/rig2d\//, why: 'rig2d evaluators are studio-only' },
  { match: /\/stage\/rig2d\//, why: 'WebGL rig2d renderer is studio-only' },
  { match: /\/stage\/lighting2d\//, why: 'lighting2d passes are studio-only' },
  { match: /\/ai\/studioEdits(?:\.ts|\.tsx)$/, why: 'studio edit registry (trace) is studio-only' },
  { match: /\/ai\/coDirectorBrain(?:\.ts|\.tsx)$/, why: 'Co-Director prompt brain is studio-only' },
  { match: /\/ai\/planParser(?:\.ts|\.tsx)$/, why: 'StoryboardBlueprint parser is studio-only' },
  { match: /\/openui\/motionStageLibrary(?:\.ts|\.tsx)$/, why: 'OpenUI compile stack is studio-only' },
  { match: /\/marketplace\/tasteSkillsRegistry(?:\.ts|\.tsx)$/, why: 'taste-skill data is bound at studio boot' },
  { match: /\/marketplace\/skillImport(?:\.ts|\.tsx)$/, why: 'skill import pipeline is an async chunk' },
  { match: /\/audio\/foleySynth(?:\.ts|\.tsx)$/, why: 'foley synth engine is studio-only' },
  { match: /\/audio\/voiceCatalog(?:\.ts|\.tsx)$/, why: 'voice recommendation engine is studio-only' },
  { match: /\/ai\/creativeBrief(?:\.ts|\.tsx)$/, why: 'creative brief drafting is bound at studio boot' },
  { match: /\/ops\/autoRepair(?:\.ts|\.tsx)$/, why: 'QA repair stack is bound at studio boot' },
  { match: /\/ops\/assetLints(?:\.ts|\.tsx)$/, why: 'Asset3D lints (three) register after mount' },
  { match: /\/export\/projectJson(?:\.ts|\.tsx)$/, why: 'rig expansion loads on import (async)' },
  { match: /\/stage\/widgets\/MotionWidgets(?:\.tsx|\.ts)$/, why: 'widget stage UI is studio-only' },
  { match: /\/vector\/pathEditing(?:\.ts|\.tsx)$/, why: 'paper/svgpath editing runtime is studio-only' },
  { match: /\/vector\/vectorScene(?:\.ts|\.tsx)$/, why: 'vector scene runtime is studio-only' },
  { match: /\/vector\/vectorCommands(?:\.ts|\.tsx)$/, why: 'vector command runtime binds at studio boot' },
  { match: /\/vector\/vectorBounds(?:\.ts|\.tsx)$/, why: 'paper ink measurement registers after mount' },
  { match: /shell\/LandingPage(?:\.tsx|\.ts)$/, why: 'landing page is a lazy route' },
  { match: /shell\/LlmGuideModal(?:\.tsx|\.ts)$/, why: 'guide modal is a lazy route' },
];

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/**
 * Minimal statement scanner: from each `import`/`export` keyword, read forward
 * to the first quoted specifier. Skips `import type` / `export type`, dynamic
 * `import(`, and `export` declarations whose first string literal is not
 * preceded by the `from` keyword.
 */
function staticSpecifiers(file: string): string[] {
  const src = stripComments(fs.readFileSync(file, 'utf8'));
  const specs: string[] = [];
  const re = /\b(import|export)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const kind = m[1];
    let i = m.index + kind.length;
    const skipWs = () => {
      while (i < src.length && /\s/.test(src[i])) i += 1;
    };
    skipWs();
    // type-only: `import type …` / `export type …`
    if (src.startsWith('type', i) && /[\s{]/.test(src[i + 4] ?? '')) continue;
    if (kind === 'import') {
      if (src[i] === '(') continue; // dynamic import()
      // read to first quote (side-effect import or from-clause)
      let sawFrom = false;
      while (i < src.length) {
        const ch = src[i];
        if (ch === "'" || ch === '"') {
          const end = src.indexOf(ch, i + 1);
          if (end < 0) break;
          specs.push(src.slice(i + 1, end));
          break;
        }
        if (ch === ';' && !sawFrom) break; // declaration without a specifier
        if (src.startsWith('from', i) && /[\s'"]/.test(src[i + 4] ?? '')) sawFrom = true;
        i += 1;
      }
    } else {
      // export: only `export … from '…'` / `export * from '…'` edges count
      let sawFrom = false;
      let quoteAt = -1;
      while (i < src.length) {
        const ch = src[i];
        if (ch === ';') break;
        if (ch === "'" || ch === '"') {
          quoteAt = i;
          break;
        }
        if (src.startsWith('from', i) && /[\s'"]/.test(src[i + 4] ?? '')) sawFrom = true;
        i += 1;
      }
      if (quoteAt >= 0 && sawFrom) {
        const ch = src[quoteAt];
        const end = src.indexOf(ch, quoteAt + 1);
        if (end > 0) specs.push(src.slice(quoteAt + 1, end));
      }
    }
    re.lastIndex = Math.max(re.lastIndex, i);
  }
  return specs;
}

function resolveImport(fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function walkEntryGraph(): { files: Set<string>; hits: string[] } {
  const entry = path.join(SRC, 'main.tsx');
  const seen = new Set<string>([entry]);
  const queue = [entry];
  const hits: string[] = [];
  while (queue.length) {
    const file = queue.pop()!;
    for (const spec of staticSpecifiers(file)) {
      if (!spec.startsWith('.')) {
        for (const f of FORBIDDEN) {
          if (f.match.test(spec)) hits.push(`${path.relative(ROOT, file)} -> ${spec} (${f.why})`);
        }
        continue;
      }
      const target = resolveImport(file, spec);
      if (!target) continue;
      const rel = path.relative(ROOT, target).replace(/\\/g, '/');
      if (rel.startsWith('src/')) {
        for (const f of FORBIDDEN_SRC) {
          if (f.match.test(rel)) hits.push(`${path.relative(ROOT, file)} -> ${rel} (${f.why})`);
        }
      }
      if (!seen.has(target)) {
        seen.add(target);
        queue.push(target);
      }
    }
  }
  return { files: seen, hits };
}

function walkAllSrc(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === '__tests__') continue;
        walk(p);
      } else if (/\.(ts|tsx)$/.test(e.name)) out.push(path.relative(ROOT, p).replace(/\\/g, '/'));
    }
  };
  walk(SRC);
  return out;
}

describe('Wave 1 · Gate G1 · capability-split entry graph', () => {
  const { files, hits } = walkEntryGraph();

  it('statically walks the dashboard entry graph', () => {
    expect(files.size).toBeGreaterThan(50);
    expect(files.has(path.join(SRC, 'main.tsx'))).toBe(true);
  });

  it('ships zero bytes of three/spark/rapier/trace/template JSON before first paint', () => {
    expect(hits, `forbidden static edges in entry graph:\n${hits.join('\n')}`).toEqual([]);
  });

  it('keeps every FORBIDDEN_SRC guard meaningful (files exist to guard)', () => {
    // Sanity: the guarded modules really exist — a rename must fail loudly here
    // so the guard list cannot silently rot.
    const all = walkAllSrc();
    for (const f of FORBIDDEN_SRC) {
      const anyFile = all.some((rel) => f.match.test(rel));
      expect(anyFile, `guard ${f.match} matches nothing in src/`).toBe(true);
    }
  });
});
