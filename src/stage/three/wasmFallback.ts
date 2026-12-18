/**
 * Graceful WebAssembly degradation boundary (v0.12.12 Part 1.1).
 *
 * Optional runtime WASM subsystems — Spark Gaussian splats (`background.splatBackground`)
 * and Rapier rigid-body baking (`swarmFormation: "physicsSettle"`) — must never hard-crash
 * a Stage session or a Storyboard/MP4 export when `WebAssembly.instantiate` is blocked
 * (production CSP without `'wasm-unsafe-eval'`, sandboxed webviews, offline workers).
 *
 * Every failure is reported through this single module so all callers share one sink:
 *  - a drained warning buffer that export outcome builders fold into
 *    `diagnostics.renderDiagnostics[].warnings` (flight-recorder visibility), and
 *  - a `console.warn` line for the developer console.
 *
 * Pure, dependency-free and object-agnostic: no document/beat/layer knowledge lives here.
 */

export interface WasmFallbackReport {
  /** Subsystem identifier, e.g. `splatBackground` / `physicsSettle`. */
  subsystem: string;
  message: string;
  at: number;
}

let pending: WasmFallbackReport[] = [];

/** Record a non-fatal WASM fallback. Never throws; deduplicates identical in-flight reports. */
export function reportWasmFallback(subsystem: string, err: unknown): WasmFallbackReport {
  const detail = err instanceof Error ? err.message : String(err);
  const message = `${subsystem} skipped: WebAssembly unavailable or blocked (${detail})`;
  const report: WasmFallbackReport = { subsystem, message, at: Date.now() };
  const duplicate = pending.some((entry) => entry.message === message);
  if (!duplicate) {
    pending.push(report);
    console.warn(`[m2m] ${message}`);
  }
  return report;
}

/** Drain the buffer (export outcomes splice the messages into their diagnostics warnings). */
export function takeWasmFallbackWarnings(): string[] {
  if (pending.length === 0) return [];
  const out = pending.map((entry) => entry.message);
  pending = [];
  return out;
}

/** Read without draining (tests / diagnostics panels). */
export function peekWasmFallbackWarnings(): readonly string[] {
  return pending.map((entry) => entry.message);
}

/** Test helper: clear any un-drained reports between cases. */
export function resetWasmFallbackWarnings(): void {
  pending = [];
}
