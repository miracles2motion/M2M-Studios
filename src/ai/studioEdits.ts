import { z } from 'zod/v3';
import { beatNodeSchema, motionDocSchema, stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { applyVectorCommand, type VectorCommand } from '../vector/vectorCommands';
import { assertDocumentLocks } from './changeReceipt';
import { validateNewAuthoring } from '../ops/creationPolicy';

export function mergeProperties<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch as T;
  const result = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Invalid property name.');
    result[key] = value && typeof value === 'object' && !Array.isArray(value) ? mergeProperties(result[key] ?? {}, value) : value;
  }
  return result as T;
}

export function compactProperties(value: unknown, defaults: unknown = {}): any {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const fallback = (defaults as Record<string, unknown> | undefined)?.[key];
    if (JSON.stringify(item) === JSON.stringify(fallback) || item === undefined) return [];
    return [[key, item && typeof item === 'object' && !Array.isArray(item) ? compactProperties(item, fallback) : item]];
  }));
}

const layerPatchSchema = stageLayerSchema.omit({ id: true, kind: true, logoDataUrl: true, glbDataUrl: true });
const projectPatchSchema = motionDocSchema.omit({ beats: true, locks: true });
const beatPatchSchema = beatNodeSchema.omit({ id: true, layers: true });

/** Parse only supplied fields. Zod object defaults must not turn a nested patch into a reset. */
function parsePatch(schema: z.AnyZodObject, value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Supply a property patch object.');
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (!Object.hasOwn(schema.shape, key) || ['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error(`Unsupported property: ${key}`);
    const field = schema.shape[key] as z.ZodTypeAny;
    let inner = field;
    while (inner instanceof z.ZodOptional || inner instanceof z.ZodNullable || inner instanceof z.ZodDefault || inner instanceof z.ZodCatch) inner = inner instanceof z.ZodDefault ? inner.removeDefault() : inner instanceof z.ZodCatch ? inner.removeCatch() : inner.unwrap();
    return [key, inner instanceof z.ZodObject && item && typeof item === 'object' && !Array.isArray(item) ? parsePatch(inner, item) : item == null ? field.parse(item) : inner.parse(item)];
  }));
}

export interface StudioEditRequest { operation: string; targetIds: string[]; options: Record<string, any> }

export function applyStudioEdits(base: MotionDoc, operations: StudioEditRequest[], expectedBeatCount?: number): MotionDoc {
  if (operations.length > 128) throw new Error('Apply at most 128 explicit operations in one transaction.');
  if (expectedBeatCount !== undefined && (!Number.isInteger(expectedBeatCount) || expectedBeatCount < 1 || expectedBeatCount > 128)) throw new Error('Expected beat count must be an integer within 1..128.');
  let doc: MotionDoc = structuredClone(base);
  const findLayer = (id: string) => {
    const beat = doc.beats.find((item) => item.layers.some((layer) => layer.id === id));
    const layer = beat?.layers.find((item) => item.id === id);
    if (!beat || !layer) throw new Error(`Layer ${id} does not exist.`);
    return { beat, layer };
  };
  for (const { operation, targetIds, options } of operations) {
    if (!Array.isArray(targetIds) || targetIds.length > 128 || new Set(targetIds).size !== targetIds.length) throw new Error('Use distinct persistent target IDs.');
    if (operation === 'createFilm') {
      if (!Array.isArray(options.beats) || !options.beats.length || options.beats.length > 128) throw new Error('Create a complete film with 1..128 beats.');
      const beats = options.beats.map((beat: Record<string, any>) => beatNodeSchema.parse({ ...beat, layers: (beat.layers ?? []).map((layer: unknown) => decodeCanonicalLayer(layer, base)) }));
      doc = motionDocSchema.parse({ ...mergeProperties(doc, parsePatch(projectPatchSchema, options.project ?? {})), beats });
    } else if (operation.startsWith('vector:')) {
      doc = applyVectorCommand(doc, { operation: operation.slice(7) as VectorCommand['operation'], layerIds: targetIds, options });
    } else if (operation === 'patchProject') {
      doc = mergeProperties(doc, parsePatch(projectPatchSchema, options.patch));
    } else if (operation === 'rejectCurrentAudio') {
      doc.audio.usageHistory = [...(doc.audio.usageHistory ?? []), { ...(doc.audio.openverseMusicUrl ? { url: doc.audio.openverseMusicUrl } : { preset: doc.audio.musicBed }), rejected: true }].slice(-80);
    } else if (operation === 'patchBeat') {
      const patch = parsePatch(beatPatchSchema, options.patch);
      for (const id of targetIds) { const beat = doc.beats.find((item) => item.id === id); if (!beat) throw new Error(`Beat ${id} does not exist.`); Object.assign(beat, mergeProperties(beat, patch)); }
    } else if (operation === 'createBeat') {
      const beat = beatNodeSchema.parse({ ...options.beat, layers: (options.beat?.layers ?? []).map((layer: unknown) => decodeCanonicalLayer(layer, base)) });
      if (doc.beats.some((item) => item.id === beat.id)) throw new Error(`Beat ${beat.id} already exists. Use patchBeat.`);
      const after = options.afterId ? doc.beats.findIndex((item) => item.id === options.afterId) : doc.beats.length - 1;
      if (options.afterId && after < 0) throw new Error('The insertion beat no longer exists.');
      doc.beats.splice(after + 1, 0, beat);
    } else if (operation === 'deleteBeat') {
      for (const id of targetIds) if (!doc.beats.some((beat) => beat.id === id)) throw new Error(`Beat ${id} does not exist.`);
      doc.beats = doc.beats.filter((beat) => !targetIds.includes(beat.id));
    } else if (operation === 'reorderBeats') {
      if (targetIds.length !== doc.beats.length || targetIds.some((id) => !doc.beats.some((beat) => beat.id === id))) throw new Error('Reorder must list every beat exactly once.');
      doc.beats = targetIds.map((id) => doc.beats.find((beat) => beat.id === id)!);
    } else if (operation === 'patchLayer') {
      const patch = parsePatch(layerPatchSchema, options.patch);
      for (const id of targetIds) {
        const { beat, layer } = findLayer(id);
        beat.layers = beat.layers.map((item) => item.id === layer.id ? stageLayerSchema.parse(mergeProperties(layer, patch)) : item);
      }
    } else if (operation === 'createLayer' || operation === 'useUploadedModel') {
      const beat = doc.beats.find((item) => item.id === targetIds[0]);
      if (!beat) throw new Error('Select an existing destination beat.');
      let properties = options.layer;
      if (operation === 'useUploadedModel') {
        const asset = base.beats.flatMap((item) => item.layers).find((layer) => layer.id === options.assetLayerId && layer.assembly3d === 'CustomGlb' && layer.glbDataUrl);
        if (!asset) throw new Error('Upload a GLB model first, then reference its persistent asset-layer ID.');
        properties = { ...properties, kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: asset.glbDataUrl };
      }
      const layer = operation === 'useUploadedModel' ? stageLayerSchema.parse(properties) : decodeCanonicalLayer(properties, base);
      if (doc.beats.some((item) => item.layers.some((candidate) => candidate.id === layer.id))) throw new Error(`Layer ${layer.id} already exists. Use patchLayer.`);
      beat.layers.push(layer);
    } else if (operation === 'replaceLayer') {
      const { beat, layer } = findLayer(targetIds[0]);
      const replacement = decodeCanonicalLayer({ ...options.layer, id: layer.id }, base);
      beat.layers = beat.layers.map((item) => item.id === layer.id ? replacement : item);
    } else if (operation === 'deleteLayer') {
      for (const id of targetIds) findLayer(id);
      doc.beats.forEach((beat) => { beat.layers = beat.layers.filter((layer) => !targetIds.includes(layer.id)); });
    } else throw new Error(`Unknown studio operation: ${operation}`);
  }
  doc = motionDocSchema.parse(doc);
  if (expectedBeatCount !== undefined && doc.beats.length !== expectedBeatCount) throw new Error(`Expected ${expectedBeatCount} complete beats; received ${doc.beats.length}. No partial film was applied.`);
  assertDocumentLocks(base, doc);
  validateNewAuthoring(doc, base);
  return doc;
}

export function canonicalLayer(layer: StageLayer): Record<string, unknown> {
  const properties = compactProperties(layer, stageLayerSchema.parse({ id: layer.id, kind: layer.kind }));
  const { logoDataUrl, glbDataUrl, ...safe } = properties;
  return { id: layer.id, kind: layer.kind, ...safe, ...(logoDataUrl === '' ? { logoDataUrl: '' } : {}), ...(glbDataUrl === '' ? { glbDataUrl: '' } : {}), ...(logoDataUrl || glbDataUrl ? { assetRef: layer.id } : {}) };
}

export function decodeCanonicalLayer(value: unknown, base: MotionDoc): StageLayer {
  const { assetRef, ...properties } = z.record(z.unknown()).parse(value);
  if (properties.logoDataUrl || properties.glbDataUrl) throw new Error('Use assetRef for existing uploaded media; do not supply model-authored asset bytes or URLs.');
  if (assetRef !== undefined && typeof assetRef !== 'string') throw new Error('Use a persistent uploaded asset reference.');
  const asset = assetRef ? base.beats.flatMap((beat) => beat.layers).find((layer) => layer.id === assetRef) : undefined;
  if (assetRef && !asset) throw new Error(`Uploaded asset ${assetRef} does not exist in this project.`);
  return stageLayerSchema.parse({ ...(asset ? { logoDataUrl: asset.logoDataUrl, glbDataUrl: asset.glbDataUrl } : {}), ...properties });
}
