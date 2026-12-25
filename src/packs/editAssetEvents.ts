/**
 * Pack v1 Phase 2 PR 1 (v0.14.24): the `m2m:edit-pack-asset` request event.
 * Kept dependency-free so any surface (Inspector, Marketplace) can ask the
 * app-level EditAssetHost to open the canvas without statically pulling
 * the canvas (and its import pipeline) into their own chunk.
 */
export const EDIT_ASSET_EVENT = 'm2m:edit-pack-asset';

/** Ask the app-level host to open the Edit Asset Canvas for a full assetRef. */
export function requestEditAsset(assetRef: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(EDIT_ASSET_EVENT, { detail: { assetRef } }));
  } catch {
    /* non-DOM environments */
  }
}
