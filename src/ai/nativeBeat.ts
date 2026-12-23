import type { ImplementationPlanBeat, MotionDoc } from '../types/motionDoc';
import { createParser } from '@openuidev/lang-core';
import { motionStageLibrary } from '../openui/motionStageLibrary';
import { compileOpenUILangToDoc, type OpenUICompileResult } from '../openui/motionStageLibrary';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { canonicalLayer } from './studioEdits';
import { pacingForNarration } from './implementationPlan';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { fallbackTransition, plannedMorphContinuity, sharedMorphAnchors, withTransitionDefaults } from './transitionContract';
import { compileNativeSvgLayer, staleSvgContourIds } from '../vector/nativeSvgCompiler';
import { effectiveDimensionProfile, inheritSkill3dDna, mediumForSubject, recipeUses3d, threeDForbidden } from './subject3d';
import { globalChromeRole } from '../stage/globalLayers';
import { isBeatTimingFixed, synthesizedBeatDuration } from '../audio/voiceoverState';
import { compileSceneTree } from '../layout/compiler';
import { enforceCameraSafe } from '../layout/cameraSafe';
import { losslessSanitizeDoc, preSanitizeRawBeat, type SanitizeNotice } from '../layout/sanitizer';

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
export function compileNativeBeat(raw: string, opts: { baseDoc: MotionDoc; targetId?: string; beatIndex: number; assetLibrary?: unknown; revision?: boolean; rebuild?: boolean; planBeat?: ImplementationPlanBeat; nextPlanBeat?: ImplementationPlanBeat }): OpenUICompileResult | null {
  const extracted = extractNativeBeat(raw);
  if (!extracted) return null;
  if (extracted.error || !extracted.payload) return nativeBeatFail(extracted.error ?? 'Missing beat object.');
  return compileNativeBeatPayload(extracted.payload, opts);
}

const nativeBeatFail = (message: string): OpenUICompileResult => ({ ok: false, mergedSource: '', doc: null, qa: null, parseResult: createParser(motionStageLibrary.toJSONSchema(), 'MotionVideo').parse(''), telemetry: { validStatements: 0, recoveredStatements: 0, syntaxWarnings: [message], unknownComponents: [], autoHealed: [], rejectedOps: [message], reasoningCharsStripped: 0 } });

/** Payload-level native beat compile — shared by the single-beat and batched SceneTree build paths. */
export function compileNativeBeatPayload(payload: Record<string, unknown>, opts: { baseDoc: MotionDoc; targetId?: string; beatIndex: number; assetLibrary?: unknown; revision?: boolean; rebuild?: boolean; planBeat?: ImplementationPlanBeat; nextPlanBeat?: ImplementationPlanBeat }): OpenUICompileResult | null {
  const fail = nativeBeatFail;
  const beat = object(payload.beat);
  if (!beat) return fail('Native beat JSON must include a beat object.');
  const suppliedId = typeof beat.id === 'string' ? beat.id : undefined;
  const conventionalId = `beat-${opts.beatIndex + 1}`;
  const targetId = opts.targetId ?? (opts.baseDoc.beats.some((item) => item.id === conventionalId) ? conventionalId : opts.baseDoc.beats[opts.beatIndex]?.id);
  const existing = targetId ? opts.baseDoc.beats.find((item) => item.id === targetId) : undefined;
  if (existing && suppliedId && suppliedId !== existing.id) return fail(`Beat ID mismatch: target ${existing.id}; received ${suppliedId}. Only the target beat may be revised.`);
  if (!existing && opts.revision) return fail('The target beat no longer exists; the committed work stands.');
  if (!existing && suppliedId && opts.baseDoc.beats.some((item) => item.id === suppliedId)) return fail(`Beat ${suppliedId} already exists outside plan beat ${opts.beatIndex + 1}; keep target IDs scoped.`);
  const id = existing?.id ?? suppliedId ?? `beat-${opts.beatIndex + 1}`;
  if (payload.beats !== undefined || payload.project !== undefined) return fail('Return only one beat; projectPatch is optional on beat 1.');
  const healed: string[] = [];
  const strayPatch = (opts.beatIndex !== 0 || opts.revision) && payload.projectPatch !== undefined;
  if (strayPatch) healed.push('Auto-healed: stripped projectPatch outside beat 1 or on a revision; project settings were not changed.');
  if (opts.beatIndex === 0 && !opts.revision && payload.projectPatch !== undefined && !object(payload.projectPatch)) return fail('projectPatch must be an object.');
  if (beat.projectPatch !== undefined) healed.push('Auto-healed: stripped a stray beat.projectPatch; project settings were not changed.');
  if (beat.layers !== undefined && !Array.isArray(beat.layers)) return fail('beat.layers must be an array.');
  // ── v0.13 P0 cutover ────────────────────────────────────────────────
  // 1) PRE-PARSE lossless repair: clampables (fontSizeMu < 1.4, heightScale,
  //    vectorCornerRadius, lifetimes, unknown layout, one bad keyframe
  //    channel) are repaired here so Zod never rejects the whole beat.
  const preNotices: SanitizeNotice[] = [];
  const preBeat = preSanitizeRawBeat(beat, preNotices);
  for (const key of Object.keys(beat)) if (!(key in preBeat)) delete beat[key];
  Object.assign(beat, preBeat);
  for (const notice of preNotices) healed.push(`Auto-healed: ${notice.message}`);
  // 2) SceneTree authoring (preferred Build path): compile the compact
  //    semantic tree through the Semantic Layout Compiler (Optical Fitter
  //    included) — raw layers stay an explicit fallback.
  const rawSceneTree = object(beat.sceneTree);
  let sceneTreeLayers: Record<string, unknown>[] | undefined;
  if (rawSceneTree) {
    try {
      const treeSkill = opts.baseDoc.tasteSkillId ? getSkillById(opts.baseDoc.tasteSkillId) : undefined;
      const compiledTree = compileSceneTree(rawSceneTree, {
        aspectRatio: opts.baseDoc.format.aspectRatio,
        doc: opts.baseDoc,
        beatId: id,
        beatNumber: opts.beatIndex + 1,
        skill: treeSkill,
      });
      sceneTreeLayers = compiledTree.layers as unknown as Record<string, unknown>[];
      for (const line of compiledTree.diagnostics) healed.push(`SceneTree: ${line}`);
      if (!sceneTreeLayers.length) return fail('sceneTree compiled to zero layers — author a StageRoot with content children.');
    } catch (error) {
      return fail(`sceneTree: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const rebuild = Boolean(opts.rebuild || beat.replaceLayers === true || sceneTreeLayers !== undefined);
  if (rebuild && existing?.layers.length && !sceneTreeLayers && !Array.isArray(beat.layers)) return fail('A retry replacement requires a complete layers array; the saved beat was kept.');
  if (rebuild && existing?.layers.length && Array.isArray(beat.layers) && beat.layers.length === 0) return fail('A retry replacement must include complete artwork; an empty layer array would destroy the saved beat.');
  const svgStale = new Set<string>();
  let layers: Record<string, unknown>[] | undefined = sceneTreeLayers;
  try { layers = layers ?? (Array.isArray(beat.layers) ? beat.layers.flatMap((raw, index) => {
    const layer = object(raw);
    if (!layer) throw new Error(`Layer ${index + 1} must be an object.`);
    const prior = typeof layer.id === 'string' ? existing?.layers.find((item) => item.id === layer.id) : undefined;
    if (layer.svg !== undefined && (layer.kind === 'svg' || !layer.vectorPathData)) {
      const lid = typeof layer.id === 'string' ? layer.id : `${id}-svg-${index + 1}`;
      const compiled = compileNativeSvgLayer({ ...(prior && (!rebuild || prior.locked) ? canonicalLayer(prior) : {}), ...layer, id: lid }, healed);
      if (prior && existing) {
        const stale = staleSvgContourIds(prior.id, prior.groupId, existing.layers, new Set(compiled.map((entry) => String(entry.id))));
        if (stale.some((entry) => entry.locked)) throw new Error('A grouped SVG contour is locked. Unlock it before replacing its geometry.');
        stale.forEach((entry) => svgStale.add(entry.id));
      }
      return compiled;
    }
    if (layer.kind === 'svg') throw new Error('Raw svg needs an inline SVG string with viewBox.');
    if (layer.svg !== undefined) { delete layer.svg; healed.push('Auto-healed: ignored raw svg beside canonical vectorPathData.'); }
    const kind = typeof layer.kind === 'string' ? layer.kind : prior?.kind ?? (typeof layer.componentRef === 'string' ? 'shape' : layer.text !== undefined ? 'text' : layer.metricValue !== undefined ? 'metric' : layer.widgetKind !== undefined ? 'widget' : layer.vectorMacro !== undefined || layer.vectorPrimitive !== undefined || layer.vectorPathData !== undefined ? 'vector' : layer.assembly3d !== undefined ? 'model3d' : undefined);
    const lid = typeof layer.id === 'string' ? layer.id : typeof layer.componentRef === 'string' ? `${id}-${layer.componentRef}-${index + 1}` : `${id}-layer-${index + 1}`;
    if (!kind) throw new Error(`Layer ${index + 1} needs kind (or componentRef).`);
    const out = { ...(prior && (!rebuild || prior.locked) ? canonicalLayer(prior) : {}), ...layer, id: lid, kind };
    const skill = opts.baseDoc.tasteSkillId ? getSkillById(opts.baseDoc.tasteSkillId) : undefined;
    if (typeof layer.componentRef === 'string' && skill?.components.some((recipe) => recipe.id === layer.componentRef && recipeUses3d(recipe)) && threeDForbidden(effectiveDimensionProfile(opts.baseDoc, skill), opts.baseDoc.threeDMode)) throw new Error('3D is forbidden for this film (2d profile or 2d-only mode). Use editable vectors or 2.5D UI.');
    if (kind === 'model3d' && threeDForbidden(effectiveDimensionProfile(opts.baseDoc, skill), opts.baseDoc.threeDMode)) throw new Error('3D is forbidden for this film (2d profile or 2d-only mode). Use editable vectors or 2.5D UI.');
    if (kind === 'model3d' && opts.planBeat?.heroMedium && !opts.planBeat.heroMedium.startsWith('3d-')) healed.push('Auto-healed: explicit 3D artwork was kept, but it must directly serve this beat; the approved hero medium remains unchanged.');
    return [inheritSkill3dDna(out, skill)];
  }) : undefined); } catch (error) { return fail(error instanceof Error ? error.message : 'Invalid native beat layer.'); }
  const { layers: _layers, projectPatch: _project, id: _beatId, deleteLayerIds, removedLayerIds, replaceLayers: explicitReplace, ...fields } = beat;
  const replaceLayers = rebuild && Array.isArray(layers) ? true : explicitReplace;
  const requestedDeletes = deleteLayerIds ?? removedLayerIds;
  if (requestedDeletes !== undefined && (!Array.isArray(requestedDeletes) || requestedDeletes.some((value) => typeof value !== 'string'))) return fail('deleteLayerIds must be an array of layer IDs from this beat.');
  if (replaceLayers !== undefined && typeof replaceLayers !== 'boolean') return fail('replaceLayers must be true or false.');
  if (replaceLayers === true && !Array.isArray(layers)) return fail('replaceLayers requires a complete layers array.');
  if (replaceLayers === true && existing?.layers.length && layers?.length === 0) return fail('A retry replacement must include complete artwork; an empty layer array would destroy the saved beat.');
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
  for (const staleId of svgStale) if (!layers?.some((layer) => layer.id === staleId)) layerDeletes.add(staleId);
  const planned = opts.planBeat;
  if (opts.planBeat?.heroMedium?.startsWith('3d-') && !layers?.some((layer) => layer.kind === 'model3d' || typeof layer.componentRef === 'string' && getSkillById(opts.baseDoc.tasteSkillId ?? '')?.components.some((recipe) => recipe.id === layer.componentRef && recipeUses3d(recipe)))) healed.push('Auto-healed: no 3D was injected for a missing hero; subject-led geometry must be authored explicitly.');
  const plannedLine = planned?.voiceoverLine ? sanitizeNarrationLine(planned.voiceoverLine) : '';
  const authoredLine = typeof fields.voiceoverLine === 'string' ? sanitizeNarrationLine(fields.voiceoverLine) : '';
  const narration = !opts.revision && plannedLine && (fields.voiceoverLine === undefined || typeof fields.voiceoverLine === 'string' && !authoredLine) ? plannedLine : typeof fields.voiceoverLine === 'string' ? authoredLine : plannedLine || existing?.voiceoverLine;
  if (!opts.revision && plannedLine && (fields.voiceoverLine === undefined || typeof fields.voiceoverLine === 'string' && !authoredLine)) fields.voiceoverLine = plannedLine;
  const fixedTiming = isBeatTimingFixed(opts.baseDoc, existing ?? { id, locked: false, visualDurationLocked: false });
  const measuredTarget = existing?.voiceoverDurationSec && existing.voiceoverDurationSec > 0.2 && opts.baseDoc.audio.voiceoverEnabled ? synthesizedBeatDuration(existing.voiceoverDurationSec) : undefined;
  const committedFixed = existing && (existing.locked || existing.visualDurationLocked || existing.layers.length > 0 || existing.voiceoverLine.trim()) ? existing.durationSec : undefined;
  if (!opts.revision && planned?.durationSec !== undefined) {
    if (fixedTiming) {
      const baseline = committedFixed ?? planned.durationSec;
      if (fields.durationSec !== undefined && fields.durationSec !== baseline) healed.push(`Auto-healed: preserved the explicitly fixed ${committedFixed !== undefined ? 'beat' : 'plan'} duration of ${baseline}s for beat ${opts.beatIndex + 1}.`);
      if (fields.durationSec === undefined || fields.durationSec !== baseline) fields.durationSec = baseline;
    } else if (fields.durationSec === undefined) fields.durationSec = measuredTarget ?? planned.durationSec;
  } else if (!opts.revision && existing && (existing.locked || existing.visualDurationLocked) && fields.durationSec !== undefined && fields.durationSec !== existing.durationSec) {
    fields.durationSec = existing.durationSec; healed.push(`Auto-healed: preserved the explicitly fixed beat duration of ${existing.durationSec}s.`);
  } else if (!opts.revision && narration && pacingForNarration(narration) && !existing?.durationSec && fields.durationSec === undefined) fields.durationSec = pacingForNarration(narration);
  if (opts.revision && existing) {
    if (fields.durationSec !== undefined && fields.durationSec !== existing.durationSec) {
      if (fixedTiming || measuredTarget === undefined || typeof fields.durationSec !== 'number' || Math.abs(fields.durationSec - measuredTarget) > 0.01) { fields.durationSec = existing.durationSec; healed.push(`Auto-healed: Judge revision preserved the committed ${existing.durationSec}s beat duration.`); }
    }
  }
  if (planned && !opts.revision) {
    const skill = opts.baseDoc.tasteSkillId ? getSkillById(opts.baseDoc.tasteSkillId) : undefined;
    if (fields.role === undefined) fields.role = planned.role;
    if (fields.durationSec === undefined && !existing?.locked && !existing?.visualDurationLocked && (measuredTarget === undefined || fixedTiming)) fields.durationSec = committedFixed ?? planned.durationSec;
    if (fields.voiceoverLine === undefined && planned.voiceoverLine) fields.voiceoverLine = planned.voiceoverLine;
    if (fields.colorMode === undefined && planned.colorMode) fields.colorMode = planned.colorMode;
    if (fields.plateRef === undefined && planned.plateId) {
      if (skill?.plates?.some((plate) => plate.id === planned.plateId)) fields.plateRef = planned.plateId;
      else if (fields.layout === undefined) { const layouts: Record<string, string> = { split: 'split', solo: 'solo', stack: 'stack', warning: 'warning', cta: 'cta', autoReflow: 'autoReflow', '2.5dCards': 'split', fullBleed3D: 'solo', blueprint: 'split', console: 'split', statPunctuation: 'solo', colophon: 'cta' }; if (layouts[planned.plateId]) fields.layout = layouts[planned.plateId]; }
    }
    const bindings = object(fields.slotBindings) ?? {};
    const plate = skill?.plates?.find((item) => item.id === fields.plateRef);
    const boundRefs = new Set(Object.entries(bindings).flatMap(([slot, value]) => { const input = object(value); const ref = typeof input?.componentRef === 'string' ? input.componentRef : plate?.slots?.find((item) => item.slot === slot)?.componentId; return ref ? [ref] : []; }));
    const existingRefs = new Set((replaceLayers === true ? [] : existing?.layers ?? []).flatMap((layer) => [layer.componentRef, layer.componentId, layer.groupId?.startsWith('skill:') ? skill?.components.find((recipe) => layer.groupId?.startsWith(`skill:${recipe.id}:`))?.id : undefined].filter((value): value is string => Boolean(value))));
    if (planned.componentRefs?.length && skill) for (const ref of planned.componentRefs) {
      const recipe = skill.components.find((item) => item.id === ref);
      const role = globalChromeRole({ kind: 'text', id: ref, name: recipe?.name });
      const globalChrome = role && opts.baseDoc.globalLayers?.some((layer) => globalChromeRole(layer) === role);
      if (!recipe || recipeUses3d(recipe) || boundRefs.has(ref) || existingRefs.has(ref) || layers?.some((item) => item.componentRef === ref) || globalChrome) continue;
      layers ??= [];
      const slots = planned.componentSlots?.[ref];
      layers.push({ id: `${id}-${ref}`, kind: 'shape', componentRef: ref, x: 50, y: 55, ...(slots ? { slots } : {}) });
    }
    const recipeFor = (ref: unknown) => typeof ref === 'string' ? skill?.components.find((recipe) => recipe.id === ref) : undefined;
    const renderable3d = (layer: Record<string, unknown>) => { const nested = object(layer.assembly3d); const assembly = typeof layer.assembly3d === 'string' ? layer.assembly3d : nested?.kind; const nestedParts = nested?.parts3d; return Boolean(assembly && assembly !== 'CustomGlb' && (assembly !== 'Group3D' || Array.isArray(layer.parts3d) && layer.parts3d.length > 0 || Array.isArray(nestedParts) && nestedParts.length > 0) || layer.thingInstance || layer.glbDataUrl || layer.assetRef); };
    const recipeHas = (ref: unknown, kind: string) => recipeFor(ref)?.layers.some((part) => part.kind === kind && (kind !== 'model3d' || renderable3d(part as Record<string, unknown>))) ?? false;
    const combined = [...(replaceLayers === true ? [] : existing?.layers ?? []), ...(layers ?? [])];
    const plateHas = (kind: string) => Object.entries(bindings).some(([slot, value]) => {
      const input = object(value); const definition = plate?.slots?.find((item) => item.slot === slot);
      const ref = typeof input?.componentRef === 'string' ? input.componentRef : definition?.componentId;
      return input?.kind === kind && (kind !== 'model3d' || renderable3d(input)) || definition?.kind === kind && (kind !== 'model3d' || renderable3d(input ?? {})) || recipeHas(ref, kind);
    });
    const hasKind = (kind: string) => combined.some((layer) => layer.kind === kind && (kind !== 'model3d' || renderable3d(layer)) || recipeHas(layer.componentRef, kind) || layer.componentId && recipeHas(layer.componentId, kind)) || plateHas(kind);
    const plannedMedium = mediumForSubject(planned, effectiveDimensionProfile(opts.baseDoc, skill), opts.baseDoc.threeDMode);
    const heroKind = plannedMedium === 'metric' || plannedMedium === 'widget' ? plannedMedium : undefined;
    if (heroKind && !hasKind(heroKind)) healed.push(`Auto-healed: no generic ${heroKind} was injected; the subject-specific value or widget must be authored explicitly.`);
    if (planned.componentSlots && layers) for (const layer of layers) {
      const ref = typeof layer.componentRef === 'string' ? layer.componentRef : '';
      const slots = planned.componentSlots[ref];
      if (slots) layer.slots = { ...slots, ...object(layer.slots), ...object(layer.componentSlots) };
    }
    if (planned.morphAnchors?.length && layers) for (const anchor of planned.morphAnchors) {
      const prior = opts.baseDoc.beats.slice(0, opts.beatIndex).flatMap((beat) => beat.layers);
      if (!anchor?.trim()) continue;
      const same = layers.find((layer) => layer.morphId === anchor) ?? (replaceLayers === true ? undefined : existing?.layers.find((layer) => layer.morphId === anchor));
      if (same) continue;
      const eligible = layers.filter((layer) => !layer.morphId && (prior.some((item) => item.morphId === anchor && item.id === layer.id) || layer.componentRef || layer.kind === 'model3d' || layer.kind === 'vector'));
      const tokens = anchor.toLowerCase().split(/[-_ ]+/).filter((token) => token.length > 2);
      const priorAnchor = prior.some((item) => item.morphId === anchor);
      const candidate = eligible.find((layer) => prior.some((item) => item.morphId === anchor && item.id === layer.id)) ?? eligible.find((layer) => tokens.some((token) => `${layer.id} ${layer.name ?? ''}`.toLowerCase().includes(token))) ?? eligible.find((layer) => /rule|line/.test(anchor) && layer.kind === 'vector') ?? eligible.find((layer) => /ring|hero|specimen/.test(anchor) && layer.kind === 'model3d') ?? (priorAnchor || !/rule/.test(anchor) ? eligible[0] : undefined);
      if (candidate) candidate.morphId = anchor;
    }
  }
  if (Array.isArray(layers)) {
    const seenIds = new Set(opts.baseDoc.beats.filter((beat) => beat.id !== id).flatMap((beat) => beat.layers.map((layer) => layer.id)));
    for (const global of opts.baseDoc.globalLayers ?? []) seenIds.add(global.id);
    for (const layer of layers) {
      const lid = String(layer.id);
      if (seenIds.has(lid)) { let suffix = 2; while (seenIds.has(`${lid}-${suffix}`)) suffix++; layer.id = `${lid}-${suffix}`; healed.push(`Auto-healed: renamed duplicate layer ID "${lid}" to "${layer.id}"; artwork was kept.`); }
      seenIds.add(String(layer.id));
    }
    const seen = new Set<string>();
    for (const layer of layers) { if (typeof layer.morphId !== 'string' || !layer.morphId.trim() || /^(?:undefined|null)$/i.test(layer.morphId.trim())) { if (layer.morphId !== undefined) delete layer.morphId; continue; } if (seen.has(layer.morphId)) { const duplicate = layer.morphId; delete layer.morphId; healed.push(`Auto-healed: removed duplicate morphId "${duplicate}" within the beat.`); } else seen.add(layer.morphId); }
  }
  const skill = opts.baseDoc.tasteSkillId ? getSkillById(opts.baseDoc.tasteSkillId) : undefined;
  if (!opts.revision) {
    const defaulted = withTransitionDefaults(fields, skill);
    Object.assign(fields, defaulted);
    if (fields.transitionOut === undefined) fields.transitionOut = skill?.beatDefaults?.transitionOut ?? skill?.motionSignature.transitionOut ?? existing?.transitionOut ?? 'blurCrossfade';
  }
  if (fields.transitionOut === undefined && existing?.transitionOut === 'magicMoveMorph' && layers) fields.transitionOut = existing.transitionOut;
  if (fields.transitionOut === 'magicMoveMorph') {
    const next = opts.baseDoc.beats[opts.beatIndex + 1];
    const current = layers ?? existing?.layers ?? [];
    const shared = next ? sharedMorphAnchors(current, next.layers).length > 0 : false;
    const plannedNext = opts.nextPlanBeat;
    const plannedShared = !next?.layers.length && plannedNext && plannedMorphContinuity(planned, plannedNext);
    if (!shared && !plannedShared) { fields.transitionOut = fallbackTransition(skill); healed.push(`Auto-healed: magicMoveMorph requires a unique shared anchor with the adjacent beat; used ${fields.transitionOut}.`); }
  }
  const edit = (operation: string, targetIds: string[], options: Record<string, unknown>) => `e${operation} = StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targetIds)}, ${JSON.stringify(JSON.stringify(options))})`;
  const edits: string[] = [];
  if (opts.beatIndex === 0 && !opts.revision && object(payload.projectPatch)) { const patch = { ...object(payload.projectPatch)! }; if (object(patch.audio) && opts.baseDoc.audio.selectionSource === 'user') delete patch.audio; edits.push(edit('patchProject', [], { patch })); }
  if (existing) edits.push(edit('patchBeat', [existing.id], { patch: { ...fields, ...(layers ? { layers } : {}) }, ...(replaceLayers === true ? { replaceLayers: true } : {}) }));
  else edits.push(edit('createBeat', [], { beat: { ...fields, id, ...(layers ? { layers } : {}) } }));
  if (layerDeletes.size && replaceLayers !== true) edits.push(edit('deleteLayer', [...layerDeletes], {}));
  const refs = edits.map((line) => line.split(' = ')[0]);
  const code = [...edits, `root = EditBatch([${refs.join(', ')}], 1)`].join('\n');
  const result = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: opts.baseDoc, isPatch: true, assetLibrary: opts.assetLibrary, beatScope: { currentBeatId: existing?.id, allowCreateBeat: !existing, beatIndex: opts.beatIndex } });
  // ── v0.13 P0: Camera-Safe Framing Lock + Lossless Sanitizer on EVERY live
  // build/repair commit. Clampables are repaired with notices; a beat is never
  // rejected for a field we can clamp (FLIGHT[06] whole-beat reject fix).
  if (result.ok && result.doc) {
    const postSkill = opts.baseDoc.tasteSkillId ? getSkillById(opts.baseDoc.tasteSkillId) : undefined;
    const target = result.doc.beats.find((entry) => entry.id === id);
    if (target) {
      let safeBeat = target;
      try {
        safeBeat = enforceCameraSafe(target, { aspectRatio: opts.baseDoc.format.aspectRatio }).beat;
      } catch { /* advisory — keep the compiled beat if the lock cannot run */ }
      const sanitized = losslessSanitizeDoc({ ...result.doc, beats: [{ ...safeBeat }] }, { skill: postSkill });
      const finalBeat = sanitized.doc.beats[0];
      result.doc = { ...result.doc, beats: result.doc.beats.map((entry) => (entry.id === id ? finalBeat : entry)) };
      for (const notice of sanitized.notices) healed.push(`Auto-healed: ${notice.message}`);
    }
  }
  if (healed.length) result.telemetry = { ...result.telemetry, autoHealed: [...result.telemetry.autoHealed, ...healed] };
  return result;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Multi-Beat Batch Building — "Quota-Saver / Batch Mode" (proposal 0.5.2).
 * One model response carries 3–5 plan beats as {"beats":[{…},…]}; each entry
 * compiles through the exact same native path (SceneTree → compiler →
 * camera-safe → lossless sanitizer). Valid beats commit atomically; only the
 * missing/truncated entries come back as scoped failures — completed work is
 * never thrown away.
 * ───────────────────────────────────────────────────────────────────────── */

export interface NativeBeatsPayload {
  beats: Record<string, unknown>[];
  projectPatch?: unknown;
}

/** Extract a batched native build response. `null` = not our JSON shape (caller falls back to reply parsing). */
export function extractNativeBeats(raw: string): { payload?: NativeBeatsPayload; error?: string } | null {
  if (!raw.trim()) return null;
  const clean = raw.trim().replace(/<think[\s\S]*?<\/think>/gi, '').trim();
  const fence = /```(?:json|jsonc)?\s*\n([\s\S]*?)```/i.exec(clean);
  const body = fence?.[1] ?? clean;
  if (!/^\s*\{/.test(body) && !/^[\s\S]*\{\s*"(?:beats|projectPatch|beat|id)"/.test(body)) return null;
  try {
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    const candidate = JSON.parse(start >= 0 && end >= start ? body.slice(start, end + 1) : body);
    if (!object(candidate)) return { error: 'Expected one JSON object with a "beats" array.' };
    const withPatch = (beats: Record<string, unknown>[]): NativeBeatsPayload =>
      candidate.projectPatch !== undefined ? { beats, projectPatch: candidate.projectPatch } : { beats };
    if (Array.isArray(candidate.beats)) {
      if (!candidate.beats.length) return { error: 'The "beats" array was empty — return every requested plan beat.' };
      const entries = candidate.beats.map((entry: unknown) => object(entry));
      if (entries.some((entry: Record<string, unknown> | undefined) => !entry)) return { error: 'Every entry in "beats" must be a beat object.' };
      return { payload: withPatch(entries as Record<string, unknown>[]) };
    }
    const single = object(candidate.beat) ?? (candidate.id || Array.isArray(candidate.layers) ? candidate : undefined);
    if (single) return { payload: withPatch([single]) };
    return { error: 'Batch build expects {"beats":[…]} with one native beat object per requested plan beat.' };
  } catch (error) {
    return { error: `Invalid native beats JSON: ${error instanceof Error ? error.message : 'parse error'}` };
  }
}

export interface NativeBatchFailure {
  n: number;
  reason: string;
}

export interface NativeBatchResult {
  /** Doc after every successfully compiled beat in this batch (partial commits are real). */
  doc: MotionDoc;
  ok: { n: number; id: string }[];
  failed: NativeBatchFailure[];
  healed: string[];
}

/**
 * Compile a batched response against the plan. Matches each payload entry by
 * explicit beat `id`/`n` (positional only when neither is given — a mismatched
 * id fails cleanly inside the single-beat validator instead of mis-committing).
 */
export function compileNativeBeats(
  raw: string,
  opts: { baseDoc: MotionDoc; planBeats: ImplementationPlanBeat[]; assetLibrary?: unknown; rebuildNs?: number[] },
): NativeBatchResult | null {
  const extracted = extractNativeBeats(raw);
  if (!extracted) return null;
  const result: NativeBatchResult = { doc: opts.baseDoc, ok: [], failed: [], healed: [] };
  if (extracted.error || !extracted.payload) {
    result.failed.push({ n: 0, reason: extracted.error ?? 'Missing beats array.' });
    return result;
  }
  const payloads = extracted.payload.beats;
  const used = new Set<number>();
  for (let index = 0; index < payloads.length; index++) {
    const payload = payloads[index];
    const explicitId = typeof payload.id === 'string' ? payload.id : typeof payload.beatId === 'string' ? payload.beatId : undefined;
    const explicitN = typeof payload.n === 'number' && Number.isInteger(payload.n) ? payload.n : undefined;
    const planBeat =
      (explicitId ? opts.planBeats.find((row) => row.beatId === explicitId || `beat-${row.n}` === explicitId) : undefined) ??
      (explicitN !== undefined ? opts.planBeats.find((row) => row.n === explicitN) : undefined) ??
      (explicitId === undefined && explicitN === undefined ? opts.planBeats[index] : undefined);
    if (!planBeat) {
      result.failed.push({ n: explicitN ?? index + 1, reason: `Response entry ${index + 1} ("${explicitId ?? `#${index + 1}`}") does not match a requested plan beat.` });
      continue;
    }
    if (used.has(planBeat.n)) {
      result.failed.push({ n: planBeat.n, reason: `Plan beat ${planBeat.n} was returned twice in this batch.` });
      continue;
    }
    used.add(planBeat.n);
    const targetId = planBeat.beatId ?? result.doc.beats.find((entry) => entry.id === `beat-${planBeat.n}`)?.id ?? result.doc.beats[planBeat.n - 1]?.id;
    // Entries arrive FLAT ({id, sceneTree, …}); the single-beat validator
    // consumes the {"beat":{…}} envelope (extractNativeBeat normalizes the
    // same way for single responses).
    const normalized = object(payload.beat) ? payload : { beat: payload };
    const compiled = compileNativeBeatPayload(normalized, {
      baseDoc: result.doc,
      targetId,
      beatIndex: planBeat.n - 1,
      assetLibrary: opts.assetLibrary,
      planBeat,
      nextPlanBeat: opts.planBeats.find((row) => row.n === planBeat.n + 1),
      rebuild: opts.rebuildNs?.includes(planBeat.n),
    });
    if (compiled?.ok && compiled.doc) {
      result.doc = compiled.doc;
      result.ok.push({ n: planBeat.n, id: targetId ?? `beat-${planBeat.n}` });
      result.healed.push(...compiled.telemetry.autoHealed);
    } else {
      const reason = compiled
        ? (compiled.telemetry.syntaxWarnings[0] ?? compiled.telemetry.rejectedOps[0] ?? 'unreadable beat JSON')
        : 'no native beat JSON for this entry';
      result.failed.push({ n: planBeat.n, reason });
    }
  }
  // Strict 1:1 invariant (v0.14.05): every requested plan beat is accounted
  // for exactly once — `ok` ∪ `failed` == planBeats. A beat missing from the
  // response is a scoped failure, never a silent drop.
  for (const row of opts.planBeats) {
    if (used.has(row.n)) continue;
    if (result.failed.some((entry) => entry.n === row.n)) continue;
    result.failed.push({ n: row.n, reason: `Plan beat ${row.n} was absent from the batched response — re-emit it in full with its exact id "${row.beatId ?? `beat-${row.n}`}".` });
  }
  return result;
}
