import type { ImplementationPlanBeat, MotionDoc } from '../types/motionDoc';
import { createParser } from '@openuidev/lang-core';
import { motionStageLibrary } from '../openui/motionStageLibrary';
import { compileOpenUILangToDoc, type OpenUICompileResult } from '../openui/motionStageLibrary';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { canonicalLayer } from './studioEdits';

const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

export function extractNativeBeat(raw: string): { payload?: Record<string, unknown>; error?: string } | null {
  if (!raw.trim()) return null;
  const clean = raw.trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = /```(?:json|jsonc)?\s*\n([\s\S]*?)```/i.exec(clean);
  const body = fence?.[1] ?? clean;
  if (!/^\s*\{/.test(body) && !/^[\s\S]*?\{\s*"(?:projectPatch|beat|id|layers)"/.test(body)) return null;
  try {
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    const candidate = JSON.parse(start >= 0 && end >= start ? body.slice(start, end + 1) : body);
    if (!object(candidate)) return { error: 'Expected one JSON object for this beat.' };
    if (object(candidate.beat)) return { payload: candidate };
    if (candidate.id || Array.isArray(candidate.layers)) return { payload: { beat: candidate } };
    return { error: 'Native beat JSON must contain a beat object.' };
  } catch (error) {
    return { error: `Invalid native beat JSON: ${error instanceof Error ? error.message : 'parse error'}` };
  }
}

/** Converts native model JSON into the existing transactional compiler without exposing escaped StudioEdit strings to the model. */
export function compileNativeBeat(raw: string, opts: { baseDoc: MotionDoc; targetId?: string; beatIndex: number; assetLibrary?: unknown; revision?: boolean; planBeat?: ImplementationPlanBeat }): OpenUICompileResult | null {
  const extracted = extractNativeBeat(raw);
  if (!extracted) return null;
  const fail = (message: string): OpenUICompileResult => ({ ok: false, mergedSource: '', doc: null, qa: null, parseResult: createParser(motionStageLibrary.toJSONSchema(), 'MotionVideo').parse(''), telemetry: { validStatements: 0, recoveredStatements: 0, syntaxWarnings: [message], unknownComponents: [], autoHealed: [], rejectedOps: [message], reasoningCharsStripped: 0 } });
  if (extracted.error || !extracted.payload) return fail(extracted.error ?? 'Missing beat object.');
  const payload = extracted.payload;
  const beat = object(payload.beat);
  if (!beat) return fail('Native beat JSON must include a beat object.');
  const suppliedId = typeof beat.id === 'string' ? beat.id : undefined;
  const targetId = opts.targetId ?? opts.baseDoc.beats[opts.beatIndex]?.id;
  const existing = targetId ? opts.baseDoc.beats.find((item) => item.id === targetId) : undefined;
  if (existing && suppliedId && suppliedId !== existing.id) return fail(`Beat ID mismatch: target ${existing.id}; received ${suppliedId}. Only the target beat may be revised.`);
  if (!existing && opts.revision) return fail('The target beat no longer exists; the committed work stands.');
  if (!existing && suppliedId && opts.baseDoc.beats.some((item) => item.id === suppliedId)) return fail(`Beat ${suppliedId} already exists; this turn targets plan beat ${opts.beatIndex + 1}.`);
  const id = existing?.id ?? suppliedId ?? `beat-${opts.beatIndex + 1}`;
  if (payload.beats !== undefined || payload.project !== undefined) return fail('Return only one beat; projectPatch is optional on beat 1.');
  if ((opts.beatIndex !== 0 || opts.revision) && payload.projectPatch !== undefined) return fail('projectPatch is allowed on beat 1 only; revisions may not patch project settings.');
  if (payload.projectPatch !== undefined && !object(payload.projectPatch)) return fail('projectPatch must be an object.');
  if (beat.layers !== undefined && !Array.isArray(beat.layers)) return fail('beat.layers must be an array.');
  let layers: Record<string, unknown>[] | undefined;
  try { layers = Array.isArray(beat.layers) ? beat.layers.map((raw, index) => {
    const layer = object(raw);
    if (!layer) throw new Error(`Layer ${index + 1} must be an object.`);
    const prior = typeof layer.id === 'string' ? existing?.layers.find((item) => item.id === layer.id) : undefined;
    const kind = typeof layer.kind === 'string' ? layer.kind : prior?.kind ?? (typeof layer.componentRef === 'string' ? 'shape' : layer.text !== undefined ? 'text' : layer.metricValue !== undefined ? 'metric' : layer.widgetKind !== undefined ? 'widget' : layer.vectorMacro !== undefined || layer.vectorPrimitive !== undefined || layer.vectorPathData !== undefined ? 'vector' : layer.assembly3d !== undefined ? 'model3d' : undefined);
    const lid = typeof layer.id === 'string' ? layer.id : typeof layer.componentRef === 'string' ? `${id}-${layer.componentRef}-${index + 1}` : `${id}-layer-${index + 1}`;
    if (!kind) throw new Error(`Layer ${index + 1} needs kind (or componentRef).`);
    return { ...(prior ? canonicalLayer(prior) : {}), ...layer, id: lid, kind };
  }) : undefined; } catch (error) { return fail(error instanceof Error ? error.message : 'Invalid native beat layer.'); }
  const { layers: _layers, projectPatch: _project, id: _beatId, deleteLayerIds, removedLayerIds, replaceLayers, ...fields } = beat;
  const requestedDeletes = deleteLayerIds ?? removedLayerIds;
  if (requestedDeletes !== undefined && (!Array.isArray(requestedDeletes) || requestedDeletes.some((value) => typeof value !== 'string'))) return fail('deleteLayerIds must be an array of layer IDs from this beat.');
  if (replaceLayers !== undefined && typeof replaceLayers !== 'boolean') return fail('replaceLayers must be true or false.');
  if (replaceLayers === true && !Array.isArray(layers)) return fail('replaceLayers requires a complete layers array.');
  const layerDeletes = new Set<string>();
  if (replaceLayers === true && existing) {
    const allowed = new Set(layers!.map((layer) => layer.id));
    const existingIds = existing.layers.map((layer) => layer.id);
    if (existing.layers.some((layer) => layer.locked && !allowed.has(layer.id))) return fail('replaceLayers cannot remove locked layers; preserve their IDs or explicitly unlock them.');
    for (const id of existingIds.filter((id) => !allowed.has(id))) layerDeletes.add(id);
  }
  if (Array.isArray(requestedDeletes)) {
    const ids = requestedDeletes as string[];
    if (!existing || ids.some((id) => !existing.layers.some((layer) => layer.id === id))) return fail('deleteLayerIds may name only existing layer IDs in the target beat.');
    if (ids.some((id) => layers?.some((layer) => layer.id === id))) return fail('A layer cannot be both patched and deleted in one beat.');
    for (const id of ids) layerDeletes.add(id);
  }
  const planned = opts.planBeat;
  if (planned && !opts.revision) {
    const skill = opts.baseDoc.tasteSkillId ? getSkillById(opts.baseDoc.tasteSkillId) : undefined;
    if (fields.role === undefined) fields.role = planned.role;
    if (fields.durationSec === undefined) fields.durationSec = planned.durationSec;
    if (fields.voiceoverLine === undefined && planned.voiceoverLine) fields.voiceoverLine = planned.voiceoverLine;
    if (fields.colorMode === undefined && planned.colorMode) fields.colorMode = planned.colorMode;
    if (fields.plateRef === undefined && planned.plateId) {
      if (skill?.plates?.some((plate) => plate.id === planned.plateId)) fields.plateRef = planned.plateId;
      else if (fields.layout === undefined) { const layouts: Record<string, string> = { split: 'split', solo: 'solo', stack: 'stack', warning: 'warning', cta: 'cta', autoReflow: 'autoReflow', '2.5dCards': 'split', fullBleed3D: 'solo', blueprint: 'split', console: 'split', statPunctuation: 'solo', colophon: 'cta' }; if (layouts[planned.plateId]) fields.layout = layouts[planned.plateId]; }
    }
    const bindings = object(fields.slotBindings) ?? {};
    const plate = skill?.plates?.find((item) => item.id === fields.plateRef);
    const boundRefs = new Set(Object.entries(bindings).flatMap(([slot, value]) => { const input = object(value); const ref = typeof input?.componentRef === 'string' ? input.componentRef : plate?.slots?.find((item) => item.slot === slot)?.componentId; return ref ? [ref] : []; }));
    const existingRefs = new Set((existing?.layers ?? []).flatMap((layer) => [layer.componentRef, layer.componentId, layer.groupId?.startsWith('skill:') ? skill?.components.find((recipe) => layer.groupId?.startsWith(`skill:${recipe.id}:`))?.id : undefined].filter((value): value is string => Boolean(value))));
    if (planned.componentRefs?.length && skill) for (const ref of planned.componentRefs) {
      if (!skill.components.some((item) => item.id === ref) || boundRefs.has(ref) || existingRefs.has(ref) || layers?.some((item) => item.componentRef === ref)) continue;
      layers ??= [];
      const slots = planned.componentSlots?.[ref];
      layers.push({ id: `${id}-${ref}`, kind: 'shape', componentRef: ref, x: 50, y: 55, ...(slots ? { slots } : {}) });
    }
    const recipeFor = (ref: unknown) => typeof ref === 'string' ? skill?.components.find((recipe) => recipe.id === ref) : undefined;
    const renderable3d = (layer: Record<string, unknown>) => { const assembly = typeof layer.assembly3d === 'string' ? layer.assembly3d : object(layer.assembly3d)?.kind; return Boolean(assembly && assembly !== 'CustomGlb' || layer.thingInstance || layer.glbDataUrl || layer.assetRef || layer.vectorMacro === 'precisionGear'); };
    const recipeHas = (ref: unknown, kind: string) => recipeFor(ref)?.layers.some((part) => part.kind === kind && (kind !== 'model3d' || renderable3d(part as Record<string, unknown>))) ?? false;
    const combined = [...(existing?.layers ?? []), ...(layers ?? [])];
    const plateHas = (kind: string) => Object.entries(bindings).some(([slot, value]) => {
      const input = object(value); const definition = plate?.slots?.find((item) => item.slot === slot);
      const ref = typeof input?.componentRef === 'string' ? input.componentRef : definition?.componentId;
      return input?.kind === kind && (kind !== 'model3d' || renderable3d(input)) || definition?.kind === kind && (kind !== 'model3d' || renderable3d(input ?? {})) || recipeHas(ref, kind);
    });
    const hasKind = (kind: string) => combined.some((layer) => layer.kind === kind && (kind !== 'model3d' || renderable3d(layer)) || recipeHas(layer.componentRef, kind) || layer.componentId && recipeHas(layer.componentId, kind)) || plateHas(kind);
    const plannedMedium = planned.heroMedium;
    const heroKind = plannedMedium?.startsWith('3d-') ? 'model3d' : plannedMedium === 'metric' || plannedMedium === 'widget' ? plannedMedium : undefined;
    if (heroKind && !hasKind(heroKind)) {
      const authored = skill?.components.find((recipe) => recipe.layers.some((part) => part.kind === heroKind));
      const used = new Set(combined.map((layer) => layer.id));
      let lid = `${id}-${heroKind === 'model3d' ? 'hero-3d' : heroKind}`; let suffix = 2; while (used.has(lid)) lid = `${id}-${heroKind}-${suffix++}`;
      layers ??= [];
      const base = { id: lid, name: (planned.title || (heroKind === 'model3d' ? 'Planned 3D specimen' : 'Planned metric')).slice(0, 120), x: opts.baseDoc.format.aspectRatio === '9:16' ? 50 : 67, y: heroKind === 'model3d' ? 58 : 64, widthPct: heroKind === 'model3d' ? 42 : 34, z: heroKind === 'model3d' ? 10 : 18 };
      if (authored) {
        const ref = authored.id;
        layers.push({ ...base, kind: 'shape', componentRef: ref, ...(planned.componentSlots?.[ref] ? { slots: planned.componentSlots[ref] } : {}) });
      } else if (heroKind === 'model3d') {
        const accent = skill?.palette.accent ?? opts.baseDoc.brandKit.accent;
        if (plannedMedium === '3d-swarm') layers.push({ ...base, kind: 'model3d', assembly3d: 'VoxelSwarm3D', particleCount: 160, particleShape3d: 'dot', particleSize: 0.025, swarmFormation: 'sphere', particlePalette: [accent], renderPlane: 'above2d' });
        else if (plannedMedium === '3d-group') layers.push({ ...base, kind: 'model3d', assembly3d: 'Group3D', parts3d: [{ id: 'core', kind: 'Primitive3D', primitiveShape: 'sphere', primitiveColor: accent, position: [0, 0, 0] }, { id: 'orbit', kind: 'Primitive3D', primitiveShape: 'torus', primitiveColor: accent, position: [0, 0, 0] }], renderPlane: 'above2d' });
        else layers.push({ ...base, kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus', primitiveColor: accent, renderPlane: 'above2d' });
      } else if (heroKind === 'metric') layers.push({ ...base, kind: 'metric', metricValue: String(planned.n), metricLabel: 'Step', countUp: true, rollStyle: 'slotBlur' });
      else layers.push({ ...base, kind: 'widget', widgetKind: 'NotificationToast', widgetTitle: (planned.headline || planned.title || 'Example').slice(0, 80), widgetData: { primaryText: 'Example', secondaryText: 'Illustrative step' } });
    }
    if (planned.componentSlots && layers) for (const layer of layers) {
      const ref = typeof layer.componentRef === 'string' ? layer.componentRef : '';
      const slots = planned.componentSlots[ref];
      if (slots) layer.slots = { ...slots, ...object(layer.slots), ...object(layer.componentSlots) };
    }
    if (planned.morphAnchors?.length && layers) for (const anchor of planned.morphAnchors) {
      const prior = opts.baseDoc.beats.slice(0, opts.beatIndex).flatMap((beat) => beat.layers);
      const same = layers.find((layer) => layer.morphId === anchor) ?? existing?.layers.find((layer) => layer.morphId === anchor);
      if (same) continue;
      const eligible = layers.filter((layer) => !layer.morphId && (prior.some((item) => item.morphId === anchor && item.id === layer.id) || layer.componentRef || layer.kind === 'model3d' || layer.kind === 'vector'));
      const tokens = anchor.toLowerCase().split(/[-_ ]+/).filter((token) => token.length > 2);
      const candidate = eligible.find((layer) => prior.some((item) => item.morphId === anchor && item.id === layer.id)) ?? eligible.find((layer) => tokens.some((token) => `${layer.id} ${layer.name ?? ''}`.toLowerCase().includes(token))) ?? eligible.find((layer) => /rule|line|meridian/.test(anchor) && layer.kind === 'vector') ?? eligible.find((layer) => /ring|hero|specimen/.test(anchor) && layer.kind === 'model3d') ?? eligible[0];
      if (candidate) candidate.morphId = anchor;
    }
  }
  const edit = (operation: string, targetIds: string[], options: Record<string, unknown>) => `e${operation} = StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targetIds)}, ${JSON.stringify(JSON.stringify(options))})`;
  const edits: string[] = [];
  if (opts.beatIndex === 0 && !opts.revision && object(payload.projectPatch)) edits.push(edit('patchProject', [], { patch: payload.projectPatch }));
  if (existing) edits.push(edit('patchBeat', [existing.id], { patch: { ...fields, ...(layers ? { layers } : {}) } }));
  else edits.push(edit('createBeat', [], { beat: { ...fields, id, ...(layers ? { layers } : {}) } }));
  if (layerDeletes.size) edits.push(edit('deleteLayer', [...layerDeletes], {}));
  const refs = edits.map((line) => line.split(' = ')[0]);
  const code = [...edits, `root = EditBatch([${refs.join(', ')}], 1)`].join('\n');
  return compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: opts.baseDoc, isPatch: true, assetLibrary: opts.assetLibrary, beatScope: { currentBeatId: existing?.id, allowCreateBeat: !existing, beatIndex: opts.beatIndex } });
}
