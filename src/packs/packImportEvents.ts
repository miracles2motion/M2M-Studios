/**
 * Pack v1 (v0.14.29): dependency-free request channel for the app-level
 * `PackImportHost`. The Studio missing-pack banner and any other surface
 * dispatch `m2m:import-pack` instead of owning a file input / review
 * modal themselves — the host's `<input type="file">` stays mounted at
 * shell level (never inside a conditional banner/popover that Android
 * Chrome can unmount when the OS picker opens), and the review modal
 * mounts on every route, including `/studio/:projectId`.
 */

export const PACK_IMPORT_EVENT = 'm2m:import-pack';

export interface PackImportRequestDetail {
  /** Telemetry origin: `studio_banner` | `marketplace` | … */
  source?: string;
}

/** Ask the mounted PackImportHost to open the pack file picker. */
export function requestPackImport(source: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<PackImportRequestDetail>(PACK_IMPORT_EVENT, { detail: { source } }));
  } catch {
    /* non-DOM environments */
  }
}
