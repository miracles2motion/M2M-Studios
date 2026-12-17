import type { MotionDoc } from '../types/motionDoc';

export interface AgentChangeReceipt {
  status: 'committed' | 'no-op' | 'rejected' | 'pending-confirmation' | 'cancelled';
  message: string;
  changedLayerIds: string[];
  removedLayerIds: string[];
  removedBeatIds: string[];
  changedFields: string[];
}

export function describeDocChange(before: MotionDoc, after: MotionDoc): AgentChangeReceipt {
  const oldLayers = new Map([...before.beats.flatMap((beat) => beat.layers), ...(before.globalLayers ?? [])].map((layer) => [layer.id, layer]));
  const newLayers = new Map([...after.beats.flatMap((beat) => beat.layers), ...(after.globalLayers ?? [])].map((layer) => [layer.id, layer]));
  const changedLayerIds = [...newLayers].filter(([id, layer]) => JSON.stringify(layer) !== JSON.stringify(oldLayers.get(id))).map(([id]) => id);
  const removedLayerIds = [...oldLayers.keys()].filter((id) => !newLayers.has(id));
  const removedBeatIds = before.beats.filter((beat) => !after.beats.some((next) => next.id === beat.id)).map((beat) => beat.id);
  const changedFields = Object.keys(after).filter((key) => JSON.stringify(before[key as keyof MotionDoc]) !== JSON.stringify(after[key as keyof MotionDoc]));
  const assetReplacements = [...oldLayers].filter(([id, layer]) => {
    const next = newLayers.get(id);
    return next && ((layer.kind !== next.kind) || (layer.logoDataUrl && layer.logoDataUrl !== next.logoDataUrl) || (layer.glbDataUrl && layer.glbDataUrl !== next.glbDataUrl));
  });
  const emptyPlaceholder = before.beats.length === 1 && before.beats[0].layers.length === 0 && !before.beats[0].headline && !before.beats[0].voiceoverLine;
  const brandAssetReplaced = ['customLogoDataUrl', 'customBgPhotoDataUrl', 'customFontDataUrl'].some((key) => before.brandKit[key as keyof MotionDoc['brandKit']] && before.brandKit[key as keyof MotionDoc['brandKit']] !== after.brandKit[key as keyof MotionDoc['brandKit']]);
  const destructive = removedLayerIds.length > 0 || removedBeatIds.length > 0 && !emptyPlaceholder || assetReplacements.length > 0 || brandAssetReplaced;
  const changed = changedFields.length > 0;
  return { status: !changed ? 'no-op' : destructive ? 'pending-confirmation' : 'committed', message: !changed ? 'No document changes were produced.' : destructive ? `Replacement preview ready: ${removedLayerIds.length} layer(s) and ${removedBeatIds.length} beat(s) removed, ${assetReplacements.length} layer type/asset replacement(s). Confirm to apply.` : `Applied ${changedLayerIds.length} layer change(s); updated ${changedFields.join(', ')}.`, changedLayerIds, removedLayerIds, removedBeatIds, changedFields };
}

/** Preserve earlier committed beats even when global auto-floors ran on a scoped build. */
export function scopeDocToBeat(candidate: MotionDoc, base: MotionDoc, targetBeatId: string, preserveProject = false): MotionDoc {
  const target = candidate.beats.find((beat) => beat.id === targetBeatId);
  if (!target) return base;
  const project = preserveProject ? { ...base, audio: base.audio.selectionSource === 'user' ? base.audio : { ...base.audio, ...(candidate.audio.voiceoverEnabled !== base.audio.voiceoverEnabled ? { voiceoverEnabled: candidate.audio.voiceoverEnabled, ...(base.audio.selectionSource === 'unset' && candidate.audio.selectionSource === 'agent' ? { selectionSource: 'agent' as const } : {}) } : {}) } } : candidate;
  const existing = base.beats.some((beat) => beat.id === targetBeatId);
  if (existing) return { ...project, beats: base.beats.map((beat) => beat.id === targetBeatId ? target : beat) };
  const index = candidate.beats.findIndex((beat) => beat.id === targetBeatId);
  const insertion = index >= 0 ? Math.min(index, base.beats.length) : base.beats.length;
  return { ...project, beats: [...base.beats.slice(0, insertion), target, ...base.beats.slice(insertion)] };
}

export function assertDocumentLocks(before: MotionDoc, after: MotionDoc): void {
  for (const beat of before.beats) {
    const nextBeat = after.beats.find((next) => next.id === beat.id);
    if (beat.locked && JSON.stringify(nextBeat) !== JSON.stringify(beat)) throw new Error(`Beat "${beat.displayName || beat.id}" is locked.`);
    if (beat.visualDurationLocked && nextBeat && (nextBeat.durationSec !== beat.durationSec || nextBeat.visualDurationLocked === false)) throw new Error(`Timing on beat "${beat.displayName || beat.id}" is locked.`);
    if (beat.camera.locked && JSON.stringify(nextBeat?.camera) !== JSON.stringify(beat.camera)) throw new Error(`Camera on beat ${beat.id} is locked.`);
    for (const layer of beat.layers.filter((item) => item.locked)) {
      const nextOwner = after.beats.find((item) => item.layers.some((candidate) => candidate.id === layer.id));
      const next = nextOwner?.layers.find((item) => item.id === layer.id);
      if (nextOwner?.id !== beat.id) throw new Error(`Layer "${layer.name}" is locked and cannot be moved to another beat.`);
      if (JSON.stringify(next) === JSON.stringify(layer)) continue;
      if (next && next.locked === false && JSON.stringify({ ...next, locked: true }) === JSON.stringify(layer)) continue;
      throw new Error(`Layer "${layer.name}" is locked. Unlock it before changing it.`);
    }
  }
  for (const layer of before.globalLayers ?? []) {
    if (!layer.locked) continue;
    const next = (after.globalLayers ?? []).find((item) => item.id === layer.id);
    if (JSON.stringify(next) === JSON.stringify(layer)) continue;
    if (next && next.locked === false && JSON.stringify({ ...next, locked: true }) === JSON.stringify(layer)) continue;
    throw new Error(`Global layer "${layer.name}" is locked. Unlock it before changing it.`);
  }
  const valueAt = (doc: MotionDoc, key: string): unknown => key.split('.').reduce<unknown>((value, part) => value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined, doc);
  for (const [key, locked] of Object.entries(before.locks)) if (locked && JSON.stringify(valueAt(before, key)) !== JSON.stringify(valueAt(after, key))) throw new Error(`Document property "${key}" is locked.`);
}

const FRIENDLY_FIELDS: Record<string, string> = {
  title: 'the title',
  audio: 'the sound',
  background: 'the background',
  brandKit: 'the brand look',
  typography: 'the typography',
  renderMode: 'the render style',
  globalLayers: 'the overlays',
};

/**
 * The ONLY commit wording the owner sees in chat (owner directive
 * 2026-12-02: purge the jargon). Structured receipts, scores and field
 * names stay in the flight log / diagnostics; chat gets one short,
 * plain sentence about what changed on their canvas.
 */
export function plainCommitMessage(result: AgentChangeReceipt): string {
  if (result.status === 'no-op') return 'Nothing changed on the canvas.';
  if (result.status === 'pending-confirmation') return '**Preview ready — not applied yet.** It would rebuild work already on your canvas, so I held it back. Use **Apply Replacement** above only if you want that.';
  if (result.status === 'rejected') return 'That change could not be applied. Nothing was changed.';
  if (result.status === 'cancelled') return 'Stopped. Nothing was changed.';
  const named = [...new Set(result.changedFields.filter((field) => field !== 'beats').map((field) => FRIENDLY_FIELDS[field]).filter(Boolean))];
  if (named.length) return `**Done** — updated ${named.join(', ')}.`;
  return result.changedLayerIds.length ? '**Done** — the artwork on the canvas is updated.' : '**Done.**';
}

export function isPendingEditConfirmation(text: string): boolean {
  return /^(?:yes|yes please|apply|apply it|confirm|approved|do it|go ahead|yes do it|yes apply it)[.!\s]*$/i.test(text.trim());
}
