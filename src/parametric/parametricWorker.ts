/**
 * Lazy parametric compile Worker (Wave 2 / spec §2.1): parses + evaluates a
 * ParametricScript3D source off the main thread and posts the EvalResult
 * parts (plain objects with typed arrays — structured-clone safe) back.
 * The client wrapper is `compileParametric` in sceneBridge.ts.
 */
import { parseParametricScript } from './parse';
import { evalScript } from './eval';

interface CompileRequest {
  script: string;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<CompileRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (e: MessageEvent<CompileRequest>): void => {
  const { script } = e.data;
  void (async () => {
    try {
      const parsed = parseParametricScript(script);
      if (parsed.errors.length > 0) {
        scope.postMessage({
          script,
          ok: false,
          errors: parsed.errors,
          parts: [],
          scene: { lights: [], groups: [] },
          warnings: [],
          issues: [],
          logs: [],
        });
        return;
      }
      const r = await evalScript(parsed.stmts);
      scope.postMessage({
        script,
        ok: r.ok,
        errors: r.errors,
        parts: r.parts,
        scene: r.scene,
        warnings: r.warnings,
        issues: r.issues,
        logs: r.logs,
      });
    } catch (err) {
      scope.postMessage({
        script,
        ok: false,
        errors: [{ message: err instanceof Error ? err.message : String(err), line: 1, col: 1 }],
        parts: [],
        scene: { lights: [], groups: [] },
        warnings: [],
        issues: [],
        logs: [],
      });
    }
  })();
};
