/**
 * Manual + scheduled PWA update check (Phase 0, v0.10.51).
 *
 * Root cause of "phone never updates": the generated service worker had no
 * `skipWaiting`/`clientsClaim`, so each new worker sat in `waiting` forever,
 * and `registerSW` was called without callbacks. This module:
 *  1. Fetches the deployed `/version.json` no-cache and compares semver.
 *  2. Asks the registration to `update()` so a waiting worker activates.
 *  3. On `controllerchange`, reloads once so the new shell runs.
 * Projects live in IndexedDB — a reload never loses work.
 */
import { M2M_RAW_VERSION, formatEngineVersionTag } from '../version';

export interface UpdateStatus {
  current: string;
  latest: string | null;
  updateAvailable: boolean;
  checkedAt: number | null;
}

export type UpdateCheckResult =
  | { kind: 'up-to-date'; latest: string }
  | { kind: 'update-available'; latest: string }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
  | { kind: 'no-sw' };

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

export function parseVersionJson(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const v = rec.appVersion ?? rec.version ?? rec.guideVersion;
  return typeof v === 'string' && v.trim() ? v.replace(/^v/i, '') : null;
}

let reloading = false;

/** Reload once when a new SW takes control. Guarded against loops. */
export function reloadOnControllerChange(): void {
  if (reloading || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  reloading = true;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) window.location.reload();
  });
}

/** Tell a waiting worker to activate now (skipWaiting fallback path). */
export function activateWaitingWorker(reg: ServiceWorkerRegistration): boolean {
  const waiting = reg.waiting;
  if (!waiting) return false;
  waiting.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

export async function checkForUpdate(opts?: {
  fetchImpl?: typeof fetch;
  currentVersion?: string;
}): Promise<UpdateCheckResult> {
  const doFetch = opts?.fetchImpl ?? fetch;
  const current = opts?.currentVersion ?? M2M_RAW_VERSION;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kind: 'offline' };
  try {
    const res = await doFetch(`/version.json?_=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'cache-control': 'no-cache' },
    });
    if (!res.ok) return { kind: 'error', message: `Version check failed (${res.status})` };
    const latest = parseVersionJson(await res.json());
    if (!latest) return { kind: 'error', message: 'Unrecognized version response' };
    // Nudge the SW so a waiting worker activates even before reload.
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
      if (reg) await reg.update().catch(() => undefined);
    }
    return compareSemver(latest, current) > 0
      ? { kind: 'update-available', latest }
      : { kind: 'up-to-date', latest };
  } catch {
    return { kind: 'offline' };
  }
}

/** Apply a staged update: activate waiting worker, else hard reload. */
export async function applyUpdate(): Promise<'activating' | 'reloading' | 'no-sw'> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    window.location.reload();
    return 'no-sw';
  }
  reloadOnControllerChange();
  const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (reg && (activateWaitingWorker(reg) || reg.installing || reg.waiting)) {
    // controllerchange handler reloads once the new worker controls the page.
    window.setTimeout(() => window.location.reload(), 3000);
    return 'activating';
  }
  window.location.reload();
  return 'reloading';
}

const HOURLY_MS = 60 * 60 * 1000;
let scheduled = false;

/** Hourly + on-focus/visibility auto-check. Callback fires only when newer. */
export function scheduleUpdateChecks(onNewer: (latest: string) => void): void {
  if (scheduled || typeof window === 'undefined') return;
  scheduled = true;
  const run = () => void checkForUpdate().then((r) => {
    if (r.kind === 'update-available') onNewer(r.latest);
  });
  window.setInterval(run, HOURLY_MS);
  window.addEventListener('focus', run);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') run();
  });
}

export function currentVersionLabel(): string {
  return formatEngineVersionTag(M2M_RAW_VERSION);
}
