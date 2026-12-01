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
  const oldLayers = new Map(before.beats.flatMap((beat) => beat.layers).map((layer) => [layer.id, layer]));
  const newLayers = new Map(after.beats.flatMap((beat) => beat.layers).map((layer) => [layer.id, layer]));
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

export function assertDocumentLocks(before: MotionDoc, after: MotionDoc): void {
  for (const beat of before.beats) {
    const nextBeat = after.beats.find((next) => next.id === beat.id);
    if (beat.locked && JSON.stringify(nextBeat) !== JSON.stringify(beat)) throw new Error(`Beat "${beat.displayName || beat.id}" is locked.`);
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
  const valueAt = (doc: MotionDoc, key: string): unknown => key.split('.').reduce<unknown>((value, part) => value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined, doc);
  for (const [key, locked] of Object.entries(before.locks)) if (locked && JSON.stringify(valueAt(before, key)) !== JSON.stringify(valueAt(after, key))) throw new Error(`Document property "${key}" is locked.`);
}

export function isPendingEditConfirmation(text: string): boolean {
  return /^(?:yes|yes please|apply|apply it|confirm|approved|do it|go ahead|yes do it|yes apply it)[.!\s]*$/i.test(text.trim());
}
