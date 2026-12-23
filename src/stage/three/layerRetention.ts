/**
 * v0.14.9 (Fix 1) — beat-cut layer retention policy.
 *
 * Live verification of v0.14.08 showed the stage `.dispose()`ing every outgoing
 * beat group on each cut: `geometries` fell 13 → 10 → 9 → 6 and rebound on
 * Loop 2, and the B1 → B2 cut stalled 13,482 ms (L1) / 3,689 ms (L2) while
 * WebAudio kept playing — the renderer was re-uploading geometry and
 * re-linking shaders in the middle of the cut.
 *
 * Within an open project a cut must therefore only DETACH (retain) the
 * outgoing group. A group is disposed only when it is genuinely going away:
 * the stage unmounts (project close / switch) or its content signature
 * changed (mutation / deletion).
 */
export interface BeatCutOptions {
  /** The whole stage is being torn down — nothing survives. */
  unmounting?: boolean;
  /** The layer's content hash changed — the old build is stale by definition. */
  mutated?: boolean;
}

export type BeatCutAction = 'keep' | 'detach' | 'dispose';

/**
 * What to do with a cached layer group when the active set changes.
 *
 * - `keep`    — the layer is on screen this beat: leave it in the scene.
 * - `detach`  — the layer left the beat: park it outside the scene, keep every
 *               geometry/material/program so the return trip is a re-parent.
 * - `dispose` — only on unmount or mutation, never on a plain beat cut.
 */
export function beatCutAction(active: boolean, options: BeatCutOptions = {}): BeatCutAction {
  if (active) return 'keep';
  if (options.unmounting || options.mutated) return 'dispose';
  return 'detach';
}

/**
 * Plan the whole cache in one pass. `dispose` is empty for a plain cut — the
 * regression gate (a) asserts exactly that across Loop 2.
 */
export function planBeatCutRetention(
  cachedIds: Iterable<string>,
  activeIds: ReadonlySet<string>,
  options: BeatCutOptions = {}
): { keep: string[]; detach: string[]; dispose: string[] } {
  const plan = { keep: [] as string[], detach: [] as string[], dispose: [] as string[] };
  for (const id of cachedIds) {
    plan[beatCutAction(activeIds.has(id), options)].push(id);
  }
  return plan;
}
