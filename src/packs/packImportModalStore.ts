/**
 * v0.14.30 (§1/§2): open-state channel for the ONE eager `PackImportModal`.
 *
 * The v0.14.29 banner flow dispatched a `CustomEvent` into a `React.lazy`
 * host — on Android Chrome the user-gesture chain (tap → event → lazy
 * chunk → input.click()) is exactly what silently dropped the picker.
 * This store (the proven `appToast` pub/sub pattern) is a direct,
 * synchronous function call: tapping "Import Pack to hydrate" (Studio
 * banner) or "+ Import Skill / Pack" (Marketplace) opens the modal
 * IMMEDIATELY, and the modal's own native `<label>` triggers the picker
 * from inside a visible, eagerly-mounted surface. No accept attribute,
 * no display:none input, no event dispatch.
 */

export interface PackImportModalRequest {
  /** Telemetry origin: `studio_banner` | `marketplace`. */
  source: string;
}

type Listener = (request: PackImportModalRequest | null) => void;

let currentRequest: PackImportModalRequest | null = null;
const listeners = new Set<Listener>();

function emit(): void {
  listeners.forEach((fn) => fn(currentRequest));
}

/** Open the import modal now (synchronous — call directly from onClick). */
export function openPackImportModal(source: string): void {
  currentRequest = { source };
  emit();
}

/** Close the import modal (success, cancel, or skill delegation). */
export function closePackImportModal(): void {
  if (!currentRequest) return;
  currentRequest = null;
  emit();
}

export function getPackImportModalRequest(): PackImportModalRequest | null {
  return currentRequest;
}

export function subscribePackImportModal(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
