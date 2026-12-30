import { z } from 'zod/v3';
import { aspectRatioValue, beatNodeObjectSchema, beatNodeSchema, beatRoleSchema, cardWidgetKindSchema, componentDefinitionSchema, globalLayerMetadataSchema, layerEntranceSchema, motionDocSchema, normalizeSolidGroundInput, stageLayerSchema, thingDefinitionSchema, vectorPrimitiveSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { inferMediaKindFromUrl } from '../media/mediaUrlLoader';
import { parseAssetLibrary, resolveProjectAsset } from '../assets/projectAssetLibrary';
import { applyVectorCommand, type VectorCommand } from '../vector/vectorCommands';
import { closeVectorPath } from '../vector/pathEditing';
import { vectorPathError } from '../vector/pathValidation';
import { assertDocumentLocks } from './changeReceipt';
import { buildDeviceSceneLayers, buildMascotLayers } from './compounds';
import { buildRigLayers, resolveRigDefinition, validateRigDefinition } from './rigLibrary';
import { defineComponentFromGroup, replaceComponentEverywhere, stampComponent } from './components';
import { validateNewAuthoring } from '../ops/creationPolicy';
import { studioCommandRegistry } from '../ops/studioCommandRegistry';
import { applyLayoutBentoGrid, applyLayoutFan, applyLayoutRing, measureBeatTelemetry } from './layoutMacros';
import { getShotRecipe, SHOT_GROUP_ID } from './shotRecipes';
import { readGlbMetadata } from './glbMetadata';
import { healLayout, healMusicBed, layoutNote, musicBedNote } from './valueAliases';
import { layerAuthoringBounds, motionChannelValueIssue } from '../types/layerBounds';
import { applySkillBeatDefaults, getSkillById } from '../marketplace/tasteSkillsRegistry';
import { expandVectorMacro } from '../vector/proceduralMacros';
import { applySkillBeatPolarity, expandSkillPlate } from '../marketplace/skillPlates';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { compileNativeSvgLayer, staleSvgContourIds } from '../vector/nativeSvgCompiler';
import { traceRasterToVectors, applyTraceRemaps } from '../vector/traceV2/engine';
import type { TraceImageToVectorsOptions, TraceLayerPayload, VectorTraceResult } from '../vector/traceV2/types';
import { effectiveDimensionProfile, inheritSkill3dDna, recipeUses3d, threeDForbidden } from './subject3d';

/**
 * Read-only layer summary for the in-app agent (`inspectLayer`, Macro 3D
 * Phase 3): kind/assembly, part ids, keyframe channels, explode state and —
 * for CustomGlb — the REAL node + clip names parsed from the uploaded model
 * so the agent never guesses node names (proposal Phase 3.3).
 */
export function inspectLayerSummary(layer: StageLayer, beatId?: string): Record<string, unknown> {
  const summary: Record<string, unknown> = {
    id: layer.id,
    beatId,
    kind: layer.kind,
    assembly3d: layer.assembly3d,
    name: layer.name,
    thingInstance: layer.thingInstance ?? undefined,
    partIds: layer.parts3d?.map((part) => part.id),
    motionKeyframeChannels: [...new Set((layer.motionKeyframes ?? []).map((key) => key.channel))],
    explodeProgress: layer.explodeProgress,
  };
  if (layer.glbDataUrl) {
    const meta = readGlbMetadata(layer.glbDataUrl);
    summary.glb = {
      metadataReadable: meta !== null,
      nodeNames: meta?.nodeNames ?? [],
      clipNames: meta?.clipNames ?? [],
      clipName: layer.glbClipName,
      clipIndex: layer.glbClipIndex,
      clipMode: layer.glbClipMode,
      clipSpeed: layer.glbClipSpeed,
      clipProgress: layer.glbClipProgress,
      nodeOverrides: (layer.glbNodeOverrides ?? []).map((override) => ({
        nodeName: override.nodeName,
        explode: override.explode !== undefined,
        keyframes: override.motionKeyframes?.length ?? 0,
        coupledToPartId: override.coupledToPartId,
        gearRatio: override.gearRatio,
        spinSpeed: override.spinSpeed,
        opacity: override.opacity,
        visible: override.visible,
        pbr: override.pbr !== undefined,
      })),
    };
  }
  return summary;
}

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
const globalLayerPatchSchema = layerPatchSchema.extend(globalLayerMetadataSchema.shape);
const projectPatchSchema = motionDocSchema.omit({ beats: true, locks: true });
const beatPatchSchema = beatNodeObjectSchema.omit({ id: true, layers: true });

/** Parse only supplied fields. Zod object defaults must not turn a nested patch into a reset. */
function parsePatch(schema: z.AnyZodObject, value: unknown, notes?: string[], label = 'patch'): Record<string, unknown> {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { /* handled below */ }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Supply a property patch object, e.g. {"patch":{"audio":{"musicVolume":0.2}}}.');
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    // Prototype keys are never data: reject them outright.
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error(`Unsupported property: ${key}`);
    // Any other unknown key (the model's "id" or "locks") is ignored and reported, so the rest of the batch still applies.
    if (!Object.hasOwn(schema.shape, key)) {
      notes?.push(`${label}: \"${key}\" is not a property and was ignored. To avoid this, leave it out.`);
      return [];
    }
    const field = schema.shape[key] as z.ZodTypeAny;
    let inner = field;
    while (inner instanceof z.ZodOptional || inner instanceof z.ZodNullable || inner instanceof z.ZodDefault || inner instanceof z.ZodCatch || inner instanceof z.ZodEffects) inner = inner instanceof z.ZodDefault ? inner.removeDefault() : inner instanceof z.ZodCatch ? inner.removeCatch() : inner instanceof z.ZodEffects ? inner.innerType() : inner.unwrap();
    const property = `${label}.${key}`;
    // Object-valued unions (e.g. shadow = preset | object) must preserve omitted fields.
    const objectSchema = inner instanceof z.ZodObject ? inner : inner instanceof z.ZodUnion ? inner.options.find((option: z.ZodTypeAny) => option instanceof z.ZodObject) : undefined;
    if (objectSchema instanceof z.ZodObject && item && typeof item === 'object' && !Array.isArray(item)) return [[key, parsePatch(objectSchema, item, notes, property)]];
    return [[key, parseOrDescribe(property, () => item == null ? field.parse(item) : inner.parse(item))]];
  }));
}

export interface StudioEditRequest { operation: string; targetIds: string[]; options: Record<string, any> }

const isPlainObject = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const clampNumber = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/**
 * Patch operations accept both the canonical wrapped shape `{"patch": {...}}` and the bare
 * patch object `{...}` that models naturally emit for `StudioEdit("patchProject", [], "...")`.
 * No canonical project/beat/layer schema field is named `patch`, so this is unambiguous.
 * (Regression: v0.07.83 rejected every real provider patch with "Supply a property patch object.")
 */
/** When `patch` is used, any sibling keys beside it are not applied. Report them rather than drop them silently. */
function reportSiblingKeys(options: Record<string, any>, notes: string[] | undefined, label: string): void {
  if (!isPlainObject(options) || !isPlainObject(options.patch)) return;
  for (const key of Object.keys(options)) {
    if (key !== 'patch') notes?.push(`${label}: "${key}" sits beside "patch" and was ignored. To avoid this, put every property inside "patch".`);
  }
}

export function resolvePatchArgument(options: Record<string, any>): unknown {
  if (typeof options === 'string') {
    try { const parsed = JSON.parse(options); if (isPlainObject(parsed)) return resolvePatchArgument(parsed); } catch { /* fall through */ }
  }
  if (isPlainObject(options) && isPlainObject(options.patch)) return options.patch;
  if (isPlainObject(options) && typeof options.patch === 'string') {
    try { const parsed = JSON.parse(options.patch); if (isPlainObject(parsed)) return parsed; } catch { /* fall through */ }
  }
  return options;
}

/** Unwrap a color given as "#hex", {"color":"#hex"}, {"hex":"#hex"}, {"value":"#hex"},
 * or the export-(9) dialect {"colorTone":"custom","customHex":"#hex"} / {"colorHex":"#hex"}. */
function unwrapColorString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value;
  if (isPlainObject(value)) {
    for (const key of ['color', 'hex', 'customHex', 'colorHex', 'value']) if (typeof value[key] === 'string' && value[key].trim()) return value[key];
  }
  return undefined;
}

function normalizePaintDialect(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const color = value.trim();
  if (!color || color.toLowerCase() === 'none') return { kind: 'none' };
  return { kind: 'solid', color };
}

/**
 * Translate the layer dialect real models emit (bare hex paints, `fontSize`/`color`/`textAlign`/
 * `rotation`/`heightPct`, full-bleed `widthPct: 100`, spring entrance nicknames) into canonical
 * StageLayer properties instead of rejecting the whole transaction on the first near-miss field.
 * Canonical input (e.g. from `docToOpenUILang`) passes through unchanged.
 */
function clampField(obj: Record<string, any>, key: string, min: number, max: number, integer = false): void {
  const v = obj[key];
  if (typeof v === 'number' && Number.isFinite(v)) {
    const clamped = clampNumber(v, min, max);
    obj[key] = integer ? Math.round(clamped) : clamped;
  }
}

function normalizeDeform3dDialect(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const d: Record<string, any> = { ...raw };
  for (const k of ['bend', 'cup', 'twist', 'windStrength', 'radialPulse', 'travelingWave']) clampField(d, k, 0, 1);
  clampField(d, 'windSpeed', 0.2, 3);
  clampField(d, 'phaseOffset', -6.2832, 6.2832);
  return d;
}

function normalizeGroup3dPartDialect(rawPart: unknown, idx: number): unknown {
  if (!isPlainObject(rawPart)) return rawPart;
  const p: Record<string, any> = { ...rawPart };
  if (typeof p.id !== 'string' || !p.id.trim()) p.id = `part-${idx + 1}`;
  for (const field of ['position', 'rotation', 'scale']) if (isPlainObject(p[field]) && ['x', 'y', 'z'].every((axis) => typeof p[field][axis] === 'number')) p[field] = [p[field].x, p[field].y, p[field].z];
  if (p.primitiveColor === undefined && typeof p.color === 'string') p.primitiveColor = p.color;
  delete p.color;
  clampField(p, 'emissiveIntensity', 0, 2);
  for (const k of ['opacity', 'tipFade', 'tubeTaper', 'transmission']) clampField(p, k, 0, 1);
  // Legacy spline tubes clamp at 0.3; primitive knots share the wider 0.5 schema range.
  const tube = p.kind === 'Tube3D' || (p.kind === undefined && !p.latheProfile && Array.isArray(p.tubePoints));
  clampField(p, 'tubeRadius', 0.005, tube ? 0.3 : 0.5);
  clampField(p, 'pointWeight', 0, 1);
  clampField(p, 'renderOrder', -10, 50, true);
  clampField(p, 'geometrySegments', 8, 96, true);
  if (isPlainObject(p.radialArray)) {
    const ra: Record<string, any> = { ...p.radialArray };
    clampField(ra, 'count', 2, 48, true);
    clampField(ra, 'radius', 0, 3);
    if (typeof ra.phaseStep === 'number' && Number.isFinite(ra.phaseStep)) {
      if (Math.abs(ra.phaseStep) > 6.2832) ra.phaseStep = clampNumber((ra.phaseStep * Math.PI) / 180, -6.2832, 6.2832);
      else ra.phaseStep = clampNumber(ra.phaseStep, -6.2832, 6.2832);
    }
    clampField(ra, 'yOffset', -2, 2);
    clampField(ra, 'tiltOutDeg', -90, 90);
    clampField(ra, 'jitterSeed', 0, 9999, true);
    p.radialArray = ra;
  }
  if (isPlainObject(p.oscillate)) {
    const osc: Record<string, any> = { ...p.oscillate };
    clampField(osc, 'ampY', -1, 1);
    clampField(osc, 'ampScale', 0, 0.5);
    clampField(osc, 'speed', 0.1, 4);
    clampField(osc, 'phaseOffset', -6.2832, 6.2832);
    p.oscillate = osc;
  }
  if (p.deform3d !== undefined) p.deform3d = normalizeDeform3dDialect(p.deform3d);
  return p;
}

export function normalizeLayerDialect(value: unknown, stageAspectWH = 16 / 9, context?: { layer?: { kind?: unknown; layerRole?: unknown; assembly3d?: unknown; widgetKind?: unknown; widthPct?: number; vectorViewBox?: string }; beat?: { camera?: { camera2dPath?: readonly unknown[] } | null } }, notes?: string[]): unknown {
  if (!isPlainObject(value)) return value;
  const layer: Record<string, any> = expandVectorMacro(value);
  const noteClamp = (key: string, value: number, min: number, max: number) => { const next = clampNumber(value, min, max); if (next !== value) notes?.push(`layer.${key}: ${value} was clamped to ${next} (allowed ${min}..${max}).`); return next; };
  const effectiveKind = layer.kind ?? context?.layer?.kind;
  if (typeof layer.left === 'number' && Number.isFinite(layer.left) && layer.x === undefined) { layer.x = layer.left + (typeof layer.widthPct === 'number' ? layer.widthPct : context?.layer?.widthPct ?? 50) / 2; notes?.push('layer.left was converted to center x = left + widthPct/2.'); }
  delete layer.left;
  if (layer.kind === 'svg' || layer.svg !== undefined && !layer.vectorPathData) throw new Error('Raw SVG must be expanded at the beat/layer boundary.');
  if (layer.svg !== undefined) { delete layer.svg; notes?.push('layer.svg was ignored beside canonical vectorPathData.'); }
  if (effectiveKind === 'shape' && !layer.shapeKind && !layer.componentRef) {
    const style = isPlainObject(layer.boxStyle) ? layer.boxStyle : undefined;
    if (style) {
      layer.kind = 'vector'; layer.vectorPrimitive ??= 'roundedRectangle';
      if (style.fill && !layer.vectorFill) layer.vectorFill = { kind: 'solid', color: style.fill };
      if (style.borderColor && !layer.vectorStroke) layer.vectorStroke = { kind: 'solid', color: style.borderColor };
      if (typeof style.borderWidthPx === 'number' && layer.vectorStrokeWidth === undefined) layer.vectorStrokeWidth = style.borderWidthPx;
      if (typeof style.radiusPx === 'number' && layer.vectorCornerRadius === undefined) layer.vectorCornerRadius = clampNumber(style.radiusPx, 0, 35);
      notes?.push('shape.boxStyle was auto-healed into a rounded vector with canonical fill/stroke/radius.');
    } else if (!layer.vectorPrimitive && !layer.vectorPathData) {
      const thin = /line|rule|divider|hairline|bar|underline|arrow|connector|rail|curve|path/i.test(`${layer.id ?? ''} ${layer.name ?? ''}`);
      if (thin) { layer.kind = 'vector'; layer.vectorPrimitive = 'line'; layer.heightScale ??= 0.1; }
      else { layer.shapeKind = 'highlightBlock'; layer.heightScale ??= 0.1; }
      notes?.push('shape without shapeKind was auto-healed into thin native geometry.');
    }
  }
  if ((layer.kind ?? effectiveKind) === 'vector' && !layer.vectorPrimitive && !layer.vectorMacro && !layer.vectorSymbolId && !layer.vectorSymbolSourceId && (!context?.layer || layer.vectorPrimitive !== undefined || layer.vectorPathData !== undefined || layer.vectorMacro !== undefined || layer.vectorSymbolId !== undefined || layer.vectorSymbolSourceId !== undefined)) {
    if (typeof layer.vectorPathData === 'string' && layer.vectorPathData.trim()) layer.vectorPrimitive = 'path';
    else { const thin = /line|rule|divider|hairline|bar|underline|arrow|connector|rail|curve|path/i.test(`${layer.id ?? ''} ${layer.name ?? ''}`); layer.vectorPrimitive = thin ? 'line' : 'roundedRectangle'; if (thin) { layer.vectorFill ??= { kind: 'none' }; layer.vectorStroke ??= { kind: 'solid', color: typeof layer.customColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(layer.customColor) ? layer.customColor : 'var(--m2m-accent)' }; layer.heightScale ??= 0.1; } notes?.push(`Empty vector was auto-healed to ${layer.vectorPrimitive}.`); }
  }
  if (effectiveKind === 'vector' && (layer.vectorPrimitive === 'roundedRectangle' || layer.vectorPrimitive === 'roundedrectangle') && (layer.vectorCornerRadius === undefined || layer.vectorCornerRadius === 0)) {
    const radius = layer.mediaCornerRadius ?? layer.cornerRadiusPx;
    if (typeof radius === 'number' && Number.isFinite(radius)) { layer.vectorCornerRadius = noteClamp('vectorCornerRadius', radius, 0, 35); notes?.push('layer.mediaCornerRadius/cornerRadiusPx was mapped to vectorCornerRadius on a roundedRectangle vector.'); }
  }
  if (effectiveKind === 'vector') { if (typeof layer.vectorPathData === 'string' && layer.vectorPathData.trim() && /line|rule|divider|hairline|bar|underline|arrow|connector|rail|curve|path/i.test(`${layer.id ?? ''} ${layer.name ?? ''}`) && !layer.vectorStroke && !layer.vectorFill) { layer.vectorFill = { kind: 'none' }; layer.vectorStroke = { kind: 'solid', color: typeof layer.customColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(layer.customColor) ? layer.customColor : 'var(--m2m-accent)' }; } delete layer.mediaCornerRadius; delete layer.cornerRadiusPx; }
  if (layer.componentRef) for (const field of ['componentSlots', 'slots', 'slotValues']) {
    const values = layer[field];
    if (isPlainObject(values) && isPlainObject(values[layer.componentRef])) layer[field] = values[layer.componentRef];
  }
  if (layer.componentRef && layer.colorMode === 'accent') { layer.colorMode = 'auto'; notes?.push('component colorMode accent was mapped to auto; use beat.colorMode accent for a full-stage punctuation beat.'); }
  if (typeof layer.heightScale === 'number' && Number.isFinite(layer.heightScale) && layer.heightScale < 0.1 && layer.heightScale >= 0.05) layer.heightScale = noteClamp('heightScale', layer.heightScale, 0.1, 3);
  // Coerce numeric text / metricValue (e.g. metricValue: 3.4 -> "3.4") so a generation is never rejected for type mismatch.
  if (typeof layer.metricValue === 'number' && Number.isFinite(layer.metricValue)) layer.metricValue = String(layer.metricValue);
  if (typeof layer.text === 'number' && Number.isFinite(layer.text)) layer.text = String(layer.text);
  // Default missing or unrecognized widgetKind on kind='widget' layers so we never leave an unstyled broken widget.
  if (effectiveKind === 'widget') {
    if (isPlainObject(layer.widgetData)) {
      const data = { ...layer.widgetData };
      if (typeof data.title === 'string' && layer.widgetTitle === undefined) layer.widgetTitle = data.title;
      if (typeof data.code === 'string' && data.items === undefined) data.items = data.code.split(/\r?\n/);
      if (Array.isArray(data.lines) && data.items === undefined) data.items = data.lines;
      if (typeof data.subtitle === 'string' && data.secondaryText === undefined) data.secondaryText = data.subtitle;
      if (typeof data.text === 'string' && data.primaryText === undefined) data.primaryText = data.text;
      delete data.title; delete data.code; delete data.lines; delete data.subtitle; delete data.text;
      layer.widgetData = data;
    }
    const validWidgets = cardWidgetKindSchema.options as readonly string[];
    const currentKind = typeof layer.widgetKind === 'string' ? layer.widgetKind.trim() : '';
    if ((layer.widgetKind !== undefined || context?.layer?.widgetKind === undefined) && (!currentKind || !validWidgets.includes(currentKind))) {
      const hint = `${String(layer.name ?? '')} ${String(layer.id ?? '')} ${String(layer.widgetTitle ?? '')}`.toLowerCase();
      if (/countdown|deadline|timer/.test(hint)) layer.widgetKind = 'CountdownTimer';
      else if (/toast|alert|notif/.test(hint)) layer.widgetKind = 'NotificationToast';
      else if (/odometer|stat|counter|metric/.test(hint)) layer.widgetKind = 'OdometerStat';
      else if (Array.isArray(layer.widgetData?.items) && layer.widgetData.items.length >= 2) layer.widgetKind = 'BentoRevealGrid';
      else layer.widgetKind = 'FocusSpotlight';
    }
  }
  for (const key of ['vectorFill', 'vectorStroke', 'vectorMaskPaint']) if (key in layer) layer[key] = normalizePaintDialect(layer[key]);
  if (typeof layer.opacity === 'number' && Number.isFinite(layer.opacity)) layer.opacity = clampNumber(layer.opacity, 0, 1);
  for (const k of ['tipFade', 'tubeTaper', 'transmission', 'depthFade', 'backfaceOpacity', 'pointOpacity', 'edgeEmphasis']) clampField(layer, k, 0, 1);
  clampField(layer, 'pointFresnelBoost', 0, 2);
  if (typeof layer.voxelSize === 'number' && layer.particleSize === undefined) layer.particleSize = layer.voxelSize;
  if (typeof layer.swarmCount === 'number' && layer.particleCount === undefined) layer.particleCount = Math.round(clampNumber(layer.swarmCount, 1, layer.particleTier === 'massive' ? 100000 : 300));
  if (typeof layer.swarmSeed === 'number' && layer.vectorSeed === undefined) layer.vectorSeed = Math.round(clampNumber(layer.swarmSeed, 0, 999999));
  if (typeof layer.swarmShape === 'string' && layer.swarmFormation === undefined) { const shapes: Record<string, string> = { sphere: 'sphere', cube: 'grid', grid: 'grid', torus: 'vortex', ring: 'vortex', wave: 'wave', spiral: 'spiral' }; if (shapes[layer.swarmShape]) layer.swarmFormation = shapes[layer.swarmShape]; }
  delete layer.voxelSize; delete layer.swarmCount; delete layer.swarmSeed; delete layer.swarmShape;
  if (typeof layer.primitiveRoughness === 'number' && !isPlainObject(layer.pbr)) layer.pbr = { roughness: clampNumber(layer.primitiveRoughness, 0, 1) };
  delete layer.primitiveRoughness;
  clampField(layer, 'particleSize', 0.004, 0.15);
  clampField(layer, 'emissiveIntensity', 0, 2);
  const assemblyValue = layer.assembly3d ?? context?.layer?.assembly3d;
  const assembly = isPlainObject(assemblyValue) ? assemblyValue.kind : assemblyValue;
  clampField(layer, 'tubeRadius', 0.005, assembly === 'Tube3D' ? 0.3 : 0.5);
  if (layer.deform3d !== undefined) layer.deform3d = normalizeDeform3dDialect(layer.deform3d);
  // Models sometimes nest parts3d inside assembly3d: { kind: "Group3D", parts3d: [...] } or omit part id / use degrees for phaseStep.
  if (isPlainObject(layer.assembly3d)) {
    const wrapped = layer.assembly3d;
    if (layer.parts3d === undefined && Array.isArray(wrapped.parts3d)) layer.parts3d = wrapped.parts3d;
    if (layer.partTemplates3d === undefined && isPlainObject(wrapped.partTemplates3d)) layer.partTemplates3d = wrapped.partTemplates3d;
    layer.assembly3d = typeof wrapped.kind === 'string' ? wrapped.kind : 'Group3D';
  }
  if (Array.isArray(layer.parts3d)) {
    layer.parts3d = layer.parts3d.map((rawPart: unknown, idx: number) => normalizeGroup3dPartDialect(rawPart, idx));
  }
  if (effectiveKind === 'model3d' && layer.assembly3d === 'Group3D' && (!Array.isArray(layer.parts3d) || !layer.parts3d.length) && !layer.thingInstance && !(layer.parts3d === undefined && Array.isArray((context?.layer as Record<string, unknown> | undefined)?.parts3d) && ((context?.layer as Record<string, unknown> | undefined)?.parts3d as unknown[]).length > 0)) throw new Error('Group3D requires non-empty parts3d (or a valid thingInstance); do not emit a bare Group3D.');
  // Models wrap text colors as objects: customColor: {"color":"#hex"} or {"colorTone":"custom","color":"#hex"}.
  if (isPlainObject(layer.customColor) && typeof layer.customColor.colorTone === 'string' && ['primary', 'secondary', 'accent', 'custom'].includes(layer.customColor.colorTone) && layer.colorTone === undefined) layer.colorTone = layer.customColor.colorTone;
  if (layer.customColor !== undefined && typeof layer.customColor !== 'string' && layer.colorTone === undefined && unwrapColorString(layer.customColor) !== undefined) layer.colorTone = 'custom';
  const wrappedCustom = unwrapColorString(layer.customColor);
  if (wrappedCustom !== undefined) layer.customColor = wrappedCustom;
  else if (layer.customColor !== undefined) delete layer.customColor;
  if (layer.customColor === undefined) {
    const fromColor = unwrapColorString(layer.color);
    if (fromColor !== undefined) { layer.customColor = fromColor; layer.colorTone = 'custom'; }
  }
  delete layer.color;
  if (typeof layer.fontSize === 'number' && Number.isFinite(layer.fontSize) && layer.fontSizeMu === undefined) layer.fontSizeMu = clampNumber(layer.fontSize / 5, 1.4, 18);
  delete layer.fontSize;
  if (typeof layer.textAlign === 'string' && layer.align === undefined && ['left', 'center', 'right'].includes(layer.textAlign)) layer.align = layer.textAlign;
  delete layer.textAlign;
  if (typeof layer.rotation === 'number' && Number.isFinite(layer.rotation) && layer.rotationDeg === undefined) layer.rotationDeg = clampNumber(layer.rotation, -180, 180);
  delete layer.rotation;
  // H1+H3: models express vertical size as heightPct (% of stage HEIGHT) beside widthPct (% of stage WIDTH).
  // Rendered height differs per kind (box model src/types/layerBoxModel.ts):
  //  - vector: heightPx = widthPx * (vbH/vbW) * heightScale  =>  heightScale = (heightPct/100*H) / (widthPx * vbH/vbW)
  //  - shape (generic): heightPx = 14.5 * mu * heightScale, mu = min(W,H)/100
  //  - text/metric/widget/model3d/logo: height is font/content-driven; heightScale is a multiplier —
  //    map heightPct onto the same generic-mu branch so the authored share is honored approximately.
  // Always clamped into the STRICT schema range 0.1..3.0 (H1: was 0.06..4, below floor → whole-beat reject).
  if (layer.heightPct !== undefined && layer.heightScale !== undefined) notes?.push('layer.heightPct is a compatibility alias; canonical layer.heightScale takes precedence.');
  if (layer.heightPct !== undefined && layer.heightScale === undefined && (typeof layer.heightPct !== 'number' || !Number.isFinite(layer.heightPct) || layer.heightPct <= 0)) throw new Error('layer.heightPct: must be greater than 0 when supplied; use canonical heightScale 0.1..3.');
  if (typeof layer.heightPct === 'number' && Number.isFinite(layer.heightPct) && layer.heightPct > 0 && layer.heightScale === undefined) {
    const width = typeof layer.widthPct === 'number' && Number.isFinite(layer.widthPct) && layer.widthPct > 0 ? layer.widthPct : context?.layer?.widthPct;
    const wPct = typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : 50;
    const aspectWH = stageAspectWH > 0 ? stageAspectWH : 16 / 9; // W/H
    let hs: number;
    if (effectiveKind === 'vector') {
      const vb = String(layer.vectorViewBox ?? context?.layer?.vectorViewBox ?? '0 0 100 100').trim().split(/[\s,]+/).map(Number);
      const vbW = vb.length >= 4 && vb[2] > 0 ? vb[2] : 100;
      const vbH = vb.length >= 4 && vb[3] > 0 ? vb[3] : 100;
      // heightPct% of H = heightScale * (widthPct% of W) * (vbH/vbW)  =>  hs = heightPct/widthPct * (H/W) * (vbW/vbH)
      hs = (layer.heightPct / wPct) * (1 / aspectWH) * (vbW / vbH);
    } else if (effectiveKind === 'pillLine-group') {
      hs = layer.heightPct / wPct;
    } else {
      // Generic mu branch: target heightPx = heightPct% of H; native = 14.5*mu.
      // mu = min(W,H)/100; with H=100 units: W = aspectWH*100, mu = min(aspectWH,1)*100/100 = min(aspectWH,1).
      // heightPct% of H(=100) = heightPct px-units; hs = heightPct / (14.5 * min(1, aspectWH)).
      // For vector-like full-bleed shapes this matches H3's aspect correction on square-ish boxes.
      const muUnits = Math.min(1, aspectWH);
      // Square-ish authored boxes (heightPct ≈ widthPct) should keep hs ≈ heightPct/widthPct on 1:1;
      // the mu formula gives hs=heightPct/14.5 at 1:1 which is wrong for wide boxes — blend by using
      // the vector formula with square viewBox for non-text kinds, mu formula only for pillLine-scale shapes.
      const isThinShape = effectiveKind === 'shape' && layer.heightPct < 12;
      hs = isThinShape ? layer.heightPct / (14.5 * muUnits) : (layer.heightPct / wPct) * (1 / aspectWH);
    }
    layer.heightScale = noteClamp('heightScale', hs, 0.1, 3.0);
  }
  delete layer.heightPct;
  if (typeof layer.entrance === 'string' && !(layerEntranceSchema.options as readonly string[]).includes(layer.entrance)) {
    if (/spring/i.test(layer.entrance)) layer.entrance = 'popSpring';
    else delete layer.entrance;
  }
  // Export (1) / API flights: weaker models invent shape names ("hexagon") or
  // use the subject noun as the primitive ("restaurant", "smartphone"). One
  // invented enum value must not discard a whole film — map it to the nearest
  // canonical primitive and let the bound label carry the meaning.
  if (typeof layer.vectorPrimitive === 'string' && !(vectorPrimitiveSchema.options as readonly string[]).includes(layer.vectorPrimitive)) {
    const primitive = layer.vectorPrimitive.trim().toLowerCase();
    if (primitive === 'hexagon' || primitive === 'pentagon' || primitive === 'octagon') layer.vectorPrimitive = 'polygon';
    else if (primitive === 'square') layer.vectorPrimitive = 'rectangle';
    else if (primitive === 'roundedrectangle' || primitive === 'roundrect') layer.vectorPrimitive = 'roundedRectangle';
    else if (primitive === 'oval') layer.vectorPrimitive = 'ellipse';
    else layer.vectorPrimitive = 'roundedRectangle';
  }
  // Models frequently emit kind: "shape" with vectorPrimitive / vectorPathData and no shapeKind;
  // StageViewport defaults missing shapeKind to a thin pillLine, destroying cards & bars.
  if (layer.kind === 'shape' && !layer.shapeKind && (layer.vectorPrimitive || layer.vectorPathData)) {
    layer.kind = 'vector';
  }
  // Same story for layerRole: "readingArea" and friends are intents, not enums.
  if (typeof layer.layerRole === 'string' && !['content', 'background', 'decoration', 'component'].includes(layer.layerRole)) {
    const role = layer.layerRole.trim().toLowerCase();
    if (/back|plate|wallpaper/.test(role)) layer.layerRole = 'background';
    else if (/decor|accent|ornament/.test(role)) layer.layerRole = 'decoration';
    else if (/read|text|title|body|content|caption/.test(role)) layer.layerRole = 'content';
    else layer.layerRole = layer.kind === 'text' || layer.kind === 'metric' ? 'content' : 'component';
  }
  const bounds = layerAuthoringBounds({ layerRole: layer.layerRole ?? context?.layer?.layerRole }, context?.beat);
  if (typeof layer.widthPct === 'number' && Number.isFinite(layer.widthPct)) layer.widthPct = noteClamp('widthPct', layer.widthPct, 0.5, bounds.widthMax);
  if (typeof layer.x === 'number' && Number.isFinite(layer.x)) layer.x = noteClamp('x', layer.x, bounds.xMin, bounds.xMax);
  if (typeof layer.y === 'number' && Number.isFinite(layer.y)) layer.y = noteClamp('y', layer.y, bounds.yMin, bounds.yMax);
  // Full-bleed background plates are authored top-left (0,0) by models; canonical coordinates are centre-based.
  if (layer.layerRole === 'background' && typeof layer.widthPct === 'number' && layer.widthPct >= 90) {
    if (layer.x === 0) layer.x = 50;
    if (layer.y === 0) layer.y = 50;
  }
  return layer;
}

const BEAT_ROLE_ALIASES: Record<string, string> = {
  intro: 'hook', opening: 'hook', problem: 'premise', challenge: 'premise',
  material: 'mechanism', materials: 'mechanism', light: 'mechanism', lighting: 'mechanism',
  feature: 'mechanism', features: 'mechanism', demo: 'mechanism', demonstration: 'mechanism',
  how: 'mechanism', request: 'mechanism', server: 'mechanism',
  response: 'consequence', result: 'consequence', recap: 'consequence', summary: 'consequence',
  close: 'cta', closing: 'cta', outro: 'cta', ending: 'cta', end: 'cta',
};

const CAMERA_PRESETS: readonly string[] = ['frontClean', 'gentleDrift', 'isometricLeft', 'isometricRight', 'heroTiltReveal', 'dutchEditorial', 'macroCursorZoom', 'topDownTabletop', 'orbitSweep'];

function cameraPresetForMove(move: string): string | undefined {
  const text = move.toLowerCase();
  if (/orbit/.test(text)) return 'orbitSweep';
  if (/top|overhead|tabletop/.test(text)) return 'topDownTabletop';
  if (/dutch/.test(text)) return 'dutchEditorial';
  if (/tilt/.test(text)) return 'heroTiltReveal';
  if (/macro|close/.test(text)) return 'macroCursorZoom';
  if (/static|fixed|lock/.test(text)) return 'frontClean';
  if (/push|zoom|dolly|drift|pan|track/.test(text)) return 'gentleDrift';
  return undefined;
}

const CANONICAL_CAMERA_MOVES: readonly string[] = ['static', 'pushIn', 'pullOut', 'panLeft', 'panRight', 'tiltUp', 'tiltDown', 'orbitLeft', 'orbitRight', 'handheld', 'dollyZoom'];

function canonicalMoveForDialect(move: string): string | undefined {
  const text = move.toLowerCase();
  if (/dolly\s?zoom|vertigo/.test(text)) return 'dollyZoom';
  if (/handheld|shake|hand\s?held/.test(text)) return 'handheld';
  if (/orbit.*left|counter/.test(text)) return 'orbitLeft';
  if (/orbit|sweep/.test(text)) return 'orbitRight';
  if (/pull|zoom\s?out|dolly\s?out/.test(text)) return 'pullOut';
  if (/push|dolly\s?in|zoom\s?in|track\s?in/.test(text)) return 'pushIn';
  if (/pan.*left/.test(text)) return 'panLeft';
  if (/pan|track/.test(text)) return 'panRight';
  if (/tilt.*down/.test(text)) return 'tiltDown';
  if (/tilt/.test(text)) return 'tiltUp';
  if (/static|fixed|lock/.test(text)) return 'static';
  return undefined;
}

/** Translate `camera: {move: "slowPushIn", intensity: 0.35}` style dialect into the canonical rig.
 *  Canonical Camera 2.0 moves pass through untouched (never silently deleted or re-zoomed). */
function normalizeCameraDialect(value: unknown): unknown {
  if (!isPlainObject(value)) return value;
  const camera: Record<string, any> = { ...value };
  if (Array.isArray(camera.camera2dPath)) camera.camera2dPath = camera.camera2dPath.map((raw: unknown, index: number, all: unknown[]) => {
    if (!isPlainObject(raw)) return raw;
    const at = raw.atPct ?? raw.t;
    const stop = { ...raw, atPct: typeof at === 'number' && Number.isFinite(at) ? clampNumber(at > 1 && at <= 100 ? at / 100 : at, 0, 1) : all.length > 1 ? index / (all.length - 1) : 0 };
    if ('t' in stop) delete stop.t;
    return stop;
  });
  const intensity = typeof camera.intensity === 'number' && Number.isFinite(camera.intensity) ? camera.intensity : undefined;
  if (typeof camera.move === 'string' && CANONICAL_CAMERA_MOVES.includes(camera.move)) {
    if (typeof camera.moveAmount !== 'number' && intensity !== undefined) camera.moveAmount = clampNumber(intensity, 0, 1);
    delete camera.intensity;
  } else if (typeof camera.move === 'string') {
    const canonical = canonicalMoveForDialect(camera.move);
    if (camera.preset === undefined) {
      const preset = cameraPresetForMove(camera.move);
      if (preset) camera.preset = preset;
    }
    if (canonical) camera.move = canonical; else delete camera.move;
    if (typeof camera.moveAmount !== 'number' && intensity !== undefined) camera.moveAmount = clampNumber(intensity, 0, 1);
    delete camera.intensity;
  }
  if (typeof camera.preset === 'string' && !CAMERA_PRESETS.includes(camera.preset)) {
    const mapped = cameraPresetForMove(camera.preset);
    if (mapped) camera.preset = mapped; else delete camera.preset;
  }
  return camera;
}

/** Map model beat dialect (`name`, free-form roles such as "material"/"close", over-long durations) to canonical BeatNode fields. */
export function normalizeBeatDialect(value: unknown, notes?: string[], context?: { skill?: TasteSkillSpec; layers?: readonly unknown[] }): unknown {
  if (!isPlainObject(value)) return value;
  const beat: Record<string, any> = { ...value };
  if (typeof beat.name === 'string' && beat.displayName === undefined) beat.displayName = beat.name.slice(0, 120);
  delete beat.name;
  if (typeof beat.role === 'string' && !(beatRoleSchema.options as readonly string[]).includes(beat.role)) beat.role = BEAT_ROLE_ALIASES[beat.role.trim().toLowerCase()] ?? 'premise';
  if (typeof beat.durationSec === 'number' && Number.isFinite(beat.durationSec)) beat.durationSec = clampNumber(beat.durationSec, 1, 30);
  if (typeof beat.layout === 'string') {
    const healed = healLayout(beat.layout);
    if (!healed.known) notes?.push(layoutNote(String(beat.id ?? 'beat'), beat.layout, healed.value));
    beat.layout = healed.value;
  }
  // Export (9), entry 3: models put camera intent in flat keys
  // ("cameraPreset":"frontClean","cameraMove":"pushIn","focalLengthMm":35).
  // Fold them into the canonical camera object instead of rejecting.
  {
    const flatCamera: Record<string, unknown> = {};
    if (!isPlainObject(beat.camera) && typeof beat.cameraPreset === 'string') flatCamera.preset = beat.cameraPreset;
    if (typeof beat.cameraMove === 'string') flatCamera.move = beat.cameraMove;
    if (typeof beat.cameraZoom === 'number') flatCamera.zoom = beat.cameraZoom;
    if (typeof beat.cameraPitch === 'number') flatCamera.pitchX = beat.cameraPitch;
    if (typeof beat.cameraYaw === 'number') flatCamera.yawY = beat.cameraYaw;
    if (typeof beat.focalLengthMm === 'number') flatCamera.focalLengthMm = clampNumber(beat.focalLengthMm, 16, 200);
    delete beat.cameraPreset; delete beat.cameraMove; delete beat.cameraZoom; delete beat.cameraPitch; delete beat.cameraYaw; delete beat.focalLengthMm;
    if (Object.keys(flatCamera).length) beat.camera = { ...(isPlainObject(beat.camera) ? beat.camera : {}), ...flatCamera };
  }
  if ('camera' in beat) beat.camera = normalizeCameraDialect(beat.camera);
  const layers = context?.layers ?? (Array.isArray(beat.layers) ? beat.layers : []);
  const has3d = layers.some((layer) => isPlainObject(layer) && (layer.kind === 'model3d' || layer.componentRef && context?.skill?.components.some((recipe) => recipe.id === layer.componentRef && recipe.layers.some((part) => part.kind === 'model3d'))));
  if (isPlainObject(beat.camera) && ['orbitLeft', 'orbitRight'].includes(beat.camera.move) && !has3d && !beat.camera.camera2dPath?.length && !beat.camera.camera3dPath?.length) { beat.camera = { ...beat.camera, move: 'static' }; notes?.push('camera orbit without 3D artwork was downgraded to static.'); }
  if (isPlainObject(beat.backgroundOverride)) beat.backgroundOverride = normalizeSolidGroundInput(beat.backgroundOverride);
  return beat;
}

const BPM_CHOICES = [97, 110, 120, 128];

/** Snap a free-form BPM (e.g. 92 for a calm film) to the nearest supported tempo instead of rejecting the patch. */
export function normalizeProjectPatchDialect(value: unknown, notes?: string[]): unknown {
  if (!isPlainObject(value)) return value;
  const patch: Record<string, any> = { ...value };
  if (isPlainObject(patch.brand) && patch.brandKit === undefined) {
    patch.brandKit = patch.brand;
    delete patch.brand;
  }
  if (isPlainObject(patch.audio) && typeof patch.audio.bpm === 'number' && Number.isFinite(patch.audio.bpm) && !BPM_CHOICES.includes(patch.audio.bpm)) {
    const requested = patch.audio.bpm;
    patch.audio = { ...patch.audio, bpm: BPM_CHOICES.reduce((best, candidate) => (Math.abs(candidate - requested) < Math.abs(best - requested) ? candidate : best), BPM_CHOICES[0]) };
  }
  // Mood-name-in-family-slot heal (flight replay export (8) attempt 1): models
  // emit background.family="obsidianInk" (a stageMood) and the whole batch died
  // on the enum. Map moods to their curated [family, preset] ground instead.
  const MOOD_GROUND_HEAL: Record<string, [string, string]> = { warmPaper: ['materialStock', 'warmPaperClassic'], alabasterGrid: ['grid', 'swissHairlineGrid'], editorialIvory: ['grid', 'dotMatrixMargin'], mineralSlate: ['grid', 'crosshairLedger'], midnightNavy: ['shader', 'volumetricGodRays'], obsidianInk: ['shader', 'lineEngraving'], emeraldNocturne: ['shader', 'auroraCurtains'], espressoVelvet: ['materialStock', 'wovenBookcloth'], studioCyclorama: ['grid', 'concentricArcs'], studioCycloramaWhite: ['grid', 'concentricArcs'], studioCycloramaDark: ['shader', 'halftoneScreen'], brandWash: ['shader', 'silkFolds'], cyberViolet: ['shader', 'auroraCurtains'], crimsonNoir: ['shader', 'halftoneScreen'] };
  const healBg = (bg: Record<string, any>) => {
    const fam = typeof bg.family === 'string' ? bg.family : '';
    const ground = MOOD_GROUND_HEAL[fam];
    if (ground) { bg.family = ground[0]; if (typeof bg.preset !== 'string' || MOOD_GROUND_HEAL[bg.preset]) bg.preset = ground[1]; if (typeof bg.stageMood !== 'string') bg.stageMood = fam; notes?.push(`background.family "${fam}" is a stage mood, not a ground family — mapped to ${ground[0]}/${ground[1]}.`); }
    return bg;
  };
  if (typeof patch.background === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(patch.background.trim())) { patch.background = { family: 'solid', preset: 'solidColor', customBgColor: patch.background.trim() }; notes?.push(`Auto-healed: project.background ${patch.background.customBgColor} was coerced to a solid ground.`); }
  if (isPlainObject(patch.background)) patch.background = healBg({ ...(normalizeSolidGroundInput(patch.background) as Record<string, any>) });
  if (isPlainObject(patch.beatBackground)) patch.beatBackground = healBg({ ...patch.beatBackground });
  if (isPlainObject(patch.audio) && typeof patch.audio.musicBed === 'string') {
    const healed = healMusicBed(patch.audio.musicBed);
    if (!healed.known) notes?.push(musicBedNote(patch.audio.musicBed, healed.value));
    patch.audio = { ...patch.audio, musicBed: healed.value };
  }
  return patch;
}

function describeSchemaIssues(error: unknown, prefix = ''): string | null {
  const issues = (error as { issues?: Array<{ path?: unknown[]; message?: string; code?: string; type?: string; expected?: string; received?: string; minimum?: number; maximum?: number; inclusive?: boolean }> } | null)?.issues;
  if (!Array.isArray(issues) || !issues.length) return null;
  return issues.slice(0, 5).map((issue) => {
    const path = [prefix, ...(issue.path ?? []).map(String)].filter(Boolean).join('.');
    if (issue.code === 'invalid_type' && issue.received === 'null') return `${path ? `${path}: ` : ''}null is not allowed; expected ${issue.expected ?? 'a valid value'}. Omit this property to keep its current value.`;
    if (issue.code === 'too_small' && issue.type === 'number' && typeof issue.minimum === 'number') return `${path ? `${path}: ` : ''}must be ${issue.inclusive === false ? 'greater than' : 'at least'} ${issue.minimum}.`;
    if (issue.code === 'too_big' && issue.type === 'number' && typeof issue.maximum === 'number') return `${path ? `${path}: ` : ''}must be ${issue.inclusive === false ? 'less than' : 'at most'} ${issue.maximum}.`;
    if (issue.code === 'too_big' && issue.type === 'string' && typeof issue.maximum === 'number') return `${path ? `${path}: ` : ''}must be at most ${issue.maximum} characters.`;
    if (issue.code === 'too_small' && issue.type === 'string' && typeof issue.minimum === 'number') return `${path ? `${path}: ` : ''}must be at least ${issue.minimum} characters.`;
    return `${path ? `${path}: ` : ''}${issue.message ?? 'invalid value'}`;
  }).join('; ');
}

function parseOrDescribe<T>(label: string, parse: () => T): T {
  try { return parse(); } catch (error) {
    const propertyLabel = /^(?:layer|beat|project|global layer|patch)\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/.test(label) ? label : '';
    const described = describeSchemaIssues(error, propertyLabel);
    throw new Error(described ? propertyLabel ? described : `${label}: ${described}` : error instanceof Error ? error.message : label);
  }
}

/**
 * Layer IDs must be unique across a film. A repeated ID is kept as a second layer with a numeric suffix, and the
 * rename is reported. Nothing is deleted, so the model's artwork survives.
 */
function dedupeLayerIds<T extends { id: string; layers: Array<{ id: string }> }>(beats: T[], notes?: string[]): T[] {
  const seen = new Set<string>();
  return beats.map((beat) => ({
    ...beat,
    layers: beat.layers.map((layer) => {
      if (!seen.has(layer.id)) { seen.add(layer.id); return layer; }
      let n = 2;
      while (seen.has(`${layer.id}-${n}`)) n += 1;
      const next = `${layer.id}-${n}`;
      seen.add(next);
      notes?.push(`[${beat.id} / ${layer.id}] layer ID "${layer.id}" was used twice. The second layer was renamed "${next}" and kept. To avoid this, give each layer its own ID.`);
      return { ...layer, id: next };
    }),
  }));
}

export function applyStudioEdits(base: MotionDoc, operations: StudioEditRequest[], expectedBeatCount?: number, notes?: string[], assetLibrary?: unknown): MotionDoc {
  if (operations.length > 128) throw new Error('Apply at most 128 explicit operations in one transaction.');
  if (expectedBeatCount !== undefined && (!Number.isInteger(expectedBeatCount) || expectedBeatCount < 1 || expectedBeatCount > 128)) throw new Error('Expected beat count must be an integer within 1..128.');
  let doc: MotionDoc = structuredClone(base);
  const parsedLibrary = assetLibrary ? parseAssetLibrary(assetLibrary) : null;
  let usedLibraryGlb = false;
  const expandBeat = (raw: Record<string, unknown>, activeSkill?: TasteSkillSpec, svgReplacements?: Map<string, Set<string>>): Record<string, unknown> => {
    const skill = activeSkill ?? (doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined);
    if (Array.isArray(raw.layers)) raw = { ...raw, layers: raw.layers.flatMap((entry, index) => {
      if (!isPlainObject(entry) || typeof entry.svg !== 'string' || entry.kind !== 'svg' && entry.vectorPathData) return [entry];
      const prior = typeof entry.id === 'string' ? doc.beats.find((beat) => beat.id === raw.id)?.layers.find((layer) => layer.id === entry.id) : undefined;
      const compiled = compileNativeSvgLayer({ ...(prior && (raw.replaceLayers !== true || prior.locked) ? canonicalLayer(prior) : {}), ...entry, id: entry.id ?? `${String(raw.id ?? 'beat')}-svg-${index + 1}` }, notes);
      if (prior) svgReplacements?.set(prior.id, new Set(compiled.map((item) => String(item.id))));
      return compiled;
    }) };
    const expanded = expandSkillPlate(raw, skill, doc.format.aspectRatio);
    if (Array.isArray(expanded.layers)) expanded.layers = expanded.layers.map((entry) => {
      if (!isPlainObject(entry)) return entry;
      if (entry.componentRef && skill?.components.some((recipe) => recipe.id === entry.componentRef && recipeUses3d(recipe)) && threeDForbidden(effectiveDimensionProfile(doc, skill), doc.threeDMode)) throw new Error('3D is forbidden for this film (2d profile or 2d-only mode). Use editable vectors or 2.5D UI.');
      if (entry.kind === 'model3d' && threeDForbidden(effectiveDimensionProfile(doc, skill), doc.threeDMode)) throw new Error('3D is forbidden for this film (2d profile or 2d-only mode). Use editable vectors or 2.5D UI.');
      if (!skill || entry.componentRef) return entry;
      const next = inheritSkill3dDna(entry, skill);
      const entrance = skill.beatDefaults?.childEntrance ?? skill.motionSignature.entrance;
      if (next.entrance === undefined && layerEntranceSchema.options.includes(entrance as never)) next.entrance = entrance;
      if (typeof skill.radiusPx === 'number' && next.vectorPrimitive === 'roundedRectangle' && next.vectorCornerRadius === undefined && next.mediaCornerRadius === undefined && next.cornerRadiusPx === undefined) next.vectorCornerRadius = Math.max(0, Math.min(35, skill.radiusPx));
      if (typeof skill.radiusPx === 'number' && next.vectorMacro === 'exactRoundedCard') { const params = isPlainObject(next.vectorMacroParams) ? next.vectorMacroParams : {}; if (params.radius === undefined) next.vectorMacroParams = { ...params, radius: Math.max(0, Math.min(35, skill.radiusPx)) }; }
      return next;
    });
    if (!expanded.colorMode && Array.isArray(expanded.layers) && expanded.layers.some((layer) => isPlainObject(layer) && layer.componentRef && layer.colorMode === 'accent')) expanded.colorMode = 'accent';
    return applySkillBeatPolarity(expanded, skill);
  };
  const resolveLayerAssetFields = (raw: Record<string, any>, fallbackKind?: StageLayer['kind'], resolveLayerRef = false): Record<string, any> => {
    if (!isPlainObject(raw)) return raw;
    const out = { ...raw };
    for (const key of ['logoDataUrl', 'glbDataUrl'] as const) {
      const value = raw[key];
      if (value === undefined || value === '') continue;
      if (typeof value !== 'string') throw new Error(`layer.${key}: expected a persistent asset reference or an empty string to clear it.`);
      const known = [...base.beats.flatMap((beat) => beat.layers), ...(base.globalLayers ?? [])].some((layer) => layer[key] === value)
        || parsedLibrary?.assets.some((asset) => Object.values(asset.dataUrls).includes(value));
      if (!known) throw new Error('Use assetRef for existing uploaded media or assetId from Project Assets; do not supply model-authored asset bytes or URLs.');
      if (key === 'glbDataUrl' && parsedLibrary?.assets.some((asset) => asset.kind === 'glb' && Object.values(asset.dataUrls).includes(value))) usedLibraryGlb = true;
    }
    const explicitRef = typeof out.assetId === 'string' && out.assetId.trim() ? out.assetId.trim() : typeof out.mediaAssetId === 'string' && out.mediaAssetId.trim() ? out.mediaAssetId.trim() : typeof out.mediaUrl === 'string' && !/^(https?:\/\/|data:|blob:|\/)/i.test(out.mediaUrl.trim()) && parsedLibrary ? out.mediaUrl.trim() : '';
    const requestedKind = fallbackKind ?? (typeof out.kind === 'string' ? out.kind as StageLayer['kind'] : undefined);
    const persistentRef = resolveLayerRef && typeof out.assetRef === 'string' ? out.assetRef.trim() : '';
    if (resolveLayerRef && out.assetRef !== undefined) {
      if (typeof out.assetRef !== 'string' || !persistentRef) throw new Error('Use a persistent uploaded asset reference.');
      delete out.assetRef;
    }
    if (parsedLibrary || explicitRef) { delete out.assetId; delete out.mediaAssetId; }
    if (persistentRef) {
      const source = [...base.beats.flatMap((beat) => beat.layers), ...(base.globalLayers ?? [])].find((layer) => layer.id === persistentRef);
      if (source?.glbDataUrl || source?.logoDataUrl) {
        if (source.glbDataUrl && requestedKind !== 'model3d') throw new Error('A GLB asset reference must target a model3d layer.');
        if (source.logoDataUrl && requestedKind !== 'logo') throw new Error('A logo asset reference must target a logo layer.');
        if (source.glbDataUrl) { out.glbDataUrl = source.glbDataUrl; out.assembly3d = 'CustomGlb'; }
        if (source.logoDataUrl) out.logoDataUrl = source.logoDataUrl;
        return out;
      }
    }
    const ref = persistentRef || explicitRef;
    if (!ref) return out;
    const resolved = parsedLibrary ? resolveProjectAsset(parsedLibrary, ref) : null;
    if (!resolved) throw new Error(persistentRef ? `Uploaded asset ${persistentRef} does not exist in this project.` : `Asset "${ref}" was not found in Project Assets. Check uploadedAssets for the exact assetId or filename.`);
    const effectiveKind = fallbackKind ?? (out.kind as StageLayer['kind'] | undefined) ?? (resolved.asset.kind === 'glb' ? 'model3d' : 'media');
    if (effectiveKind === 'model3d' || resolved.asset.kind === 'glb') {
      if (fallbackKind && fallbackKind !== 'model3d') throw new Error('A GLB asset reference must target a model3d layer.');
      if (!fallbackKind) out.kind = 'model3d';
      out.assembly3d = 'CustomGlb'; out.glbDataUrl = resolved.dataUrl; usedLibraryGlb = true;
    } else if (effectiveKind === 'logo') out.logoDataUrl = resolved.dataUrl;
    else { out.mediaUrl = resolved.dataUrl; out.mediaKind = inferMediaKindFromUrl(resolved.dataUrl); }
    if (!out.name && !fallbackKind) out.name = resolved.asset.name.slice(0, 32);
    return out;
  };
  type GlobalLayer = MotionDoc['globalLayers'][number];
  const toGlobalLayer = (baseLayer: StageLayer, raw: Record<string, unknown>, prev?: GlobalLayer): GlobalLayer => {
    const metadata = parsePatch(globalLayerMetadataSchema, Object.fromEntries(Object.entries(raw).filter(([key]) => key === 'placement' || key === 'beatRange')), notes, 'global layer');
    if (Array.isArray(metadata.beatRange) && metadata.beatRange[0] > metadata.beatRange[1]) throw new Error('global layer.beatRange: the starting beat must not exceed the ending beat.');
    return { ...baseLayer, placement: (metadata.placement as GlobalLayer['placement'] | undefined) ?? prev?.placement ?? 'aboveBeat', ...(metadata.beatRange !== undefined ? { beatRange: metadata.beatRange as GlobalLayer['beatRange'] } : prev?.beatRange ? { beatRange: prev.beatRange } : {}) };
  };
  const assertLayerMotionBounds = (layer: StageLayer, beat?: MotionDoc['beats'][number]) => {
    for (const [index, key] of layer.motionKeyframes.entries()) {
      const issue = motionChannelValueIssue(key.channel, key.value, layer, beat);
      if (issue) throw new Error(`layer.motionKeyframes.${index}.value: ${issue}`);
    }
  };
  const findLayer = (id: string): { beat?: MotionDoc['beats'][number]; layer: StageLayer; globalLayer?: GlobalLayer; isGlobal: boolean } => {
    const beat = doc.beats.find((item) => item.layers.some((layer) => layer.id === id));
    const beatLayer = beat?.layers.find((item) => item.id === id);
    if (beat && beatLayer) return { beat, layer: beatLayer, isGlobal: false };
    const globalLayer = (doc.globalLayers ?? []).find((item) => item.id === id);
    if (globalLayer) return { layer: globalLayer, globalLayer, isGlobal: true };
    throw new Error(`Layer ${id} does not exist.`);
  };
  const applyCompiledSvg = (target: ReturnType<typeof findLayer>, raw: Record<string, unknown>, patch: boolean): void => {
    const { beat, layer, globalLayer, isGlobal } = target;
    const input = patch ? { ...canonicalLayer(layer), ...raw, id: layer.id, kind: 'svg' } : { ...raw, id: layer.id, kind: 'svg' };
    const compiled = compileNativeSvgLayer(input, notes).map((entry) => decodeCanonicalLayer(entry, base, beat, notes));
    const occupied = new Set([...doc.beats.flatMap((item) => item.layers), ...(doc.globalLayers ?? [])].map((item) => item.id));
    occupied.delete(layer.id);
    const first = compiled[0];
    if (layer.locked && raw.locked !== false) throw new Error(`Layer ${layer.id} is locked. Unlock it before replacing its geometry.`);
    if (raw.groupId === undefined || raw.groupId === '') { const groupId = layer.groupId ?? (compiled.length > 1 ? `${layer.id}-svg` : first.groupId); compiled.forEach((entry) => { entry.groupId = groupId; }); }
    const replace = (items: StageLayer[], global = false): StageLayer[] => {
      const newIds = new Set(compiled.map((item) => item.id));
      const stale = staleSvgContourIds(layer.id, layer.groupId, items, newIds);
      if (stale.some((item) => item.locked)) throw new Error('A grouped SVG contour is locked. Unlock it before replacing its geometry.');
      const staleIds = new Set(stale.map((item) => item.id));
      const out = items.filter((item) => !staleIds.has(item.id)); const position = out.findIndex((item) => item.id === layer.id);
      if (position < 0) return out;
      const firstItem = global ? toGlobalLayer(first, raw, globalLayer) : first;
      out[position] = firstItem;
      for (const [index, child] of compiled.slice(1).entries()) {
        let id = child.id; let suffix = 2;
        while (occupied.has(id) && !out.some((item) => item.id === id && item.groupId === first.groupId)) id = `${child.id.slice(0, 110)}-${suffix++}`;
        const existing = out.findIndex((item) => item.id === id);
        const item = { ...child, id };
        if (existing >= 0) { if (out[existing].locked) throw new Error(`Layer ${id} is locked. Unlock it before replacing its geometry.`); out[existing] = global ? toGlobalLayer(item, raw, globalLayer) : item; }
        else { out.splice(position + 1 + index, 0, global ? toGlobalLayer(item, raw, globalLayer) : item); occupied.add(id); }
      }
      return out;
    };
    if (isGlobal) doc.globalLayers = replace(doc.globalLayers ?? [], true) as typeof doc.globalLayers;
    else if (beat) beat.layers = replace(beat.layers);
  };
  for (const rawOperation of operations) {
    const { operation, targetIds } = rawOperation;
    let options = rawOperation.options as Record<string, any>;
    if (typeof options === 'string') {
      try { options = JSON.parse(options); } catch { throw new Error(`Operation ${operation} needs a JSON options object.`); }
    }
    if (!isPlainObject(options)) options = {};
    if (!Array.isArray(targetIds) || targetIds.length > 128 || new Set(targetIds).size !== targetIds.length) throw new Error('Use distinct persistent target IDs.');
    if (operation === 'createFilm') {
      if (!Array.isArray(options.beats) || !options.beats.length || options.beats.length > 128) throw new Error('Create a complete film with 1..128 beats.');
      const project = parsePatch(projectPatchSchema, normalizeProjectPatchDialect(options.project ?? {}, notes), notes, 'project');
      const skill = getSkillById(String(project.tasteSkillId ?? doc.tasteSkillId ?? ''));
      const beats = dedupeLayerIds(options.beats.map((raw: Record<string, any>) => { const beat = expandBeat(raw, skill); return parseOrDescribe(`Invalid beat ${String(beat?.id ?? '')}`.trim(), () => beatNodeSchema.parse({ ...applySkillBeatDefaults(normalizeBeatDialect(beat, notes, { skill }) as Record<string, any>, skill, true), layers: (Array.isArray(beat.layers) ? beat.layers : []).map((layer: unknown) => decodeCanonicalLayer(layer, base, beat, notes)) })); }), notes);
      doc = parseOrDescribe('Invalid film', () => motionDocSchema.parse({ ...mergeProperties(doc, project), beats }));
    } else if (operation.startsWith('vector:')) {
      doc = applyVectorCommand(doc, { operation: operation.slice(7) as VectorCommand['operation'], layerIds: targetIds, options });
    } else if (operation === 'patchProject') {
      doc = mergeProperties(doc, (reportSiblingKeys(options, notes, 'project'), parsePatch(projectPatchSchema, normalizeProjectPatchDialect(resolvePatchArgument(options), notes), notes, 'project')));
    } else if (operation === 'patchDocument') {
      // v0.12.12 Part 3.3: canonical document-root patch (renderMode,
      // dimensionProfile, foregroundSplitZ, motionSignature, motionBlur,
      // background/postFx/floorMode/splatBackground/envPreset/lightingRig,
      // camera3dPath, typography, globalLayers, ...). Deep-partial like every
      // other patch op; the merged doc re-enters the SAME Zod parse +
      // normalizer, so validation/normalization/undo parity is automatic.
      // Beat bodies are NEVER replaced here — patchBeat/createBeat own them.
      const resolvedRoot = resolvePatchArgument(options);
      if (!isPlainObject(resolvedRoot)) throw new Error('Supply a document property patch object.');
      reportSiblingKeys(resolvedRoot, notes, 'document');
      if (Object.hasOwn(resolvedRoot, 'beats')) notes?.push('patchDocument: \"beats\" is not a root patch field and was ignored. Use patchBeat/createBeat for beat bodies.');
      const { beats: _patchDocBeats, ...rootPatch } = resolvedRoot;
      doc = parseOrDescribe('Invalid document patch', () => motionDocSchema.parse(mergeProperties(doc, rootPatch)));
    } else if (operation === 'setBrief') {
      // The creative brief lives on the project, not the film. The rail applies the statement (modelBrief.ts); the film is unchanged here.
      notes?.push('setBrief updates the creative brief, not the film. The brief is applied separately.');
    } else if (operation === 'rejectCurrentAudio') {
      doc.audio.usageHistory = [...(doc.audio.usageHistory ?? []), { ...(doc.audio.openverseMusicUrl ? { url: doc.audio.openverseMusicUrl } : { preset: doc.audio.musicBed }), rejected: true }].slice(-80);
    } else if (operation === 'patchBeat') {
      const resolved = resolvePatchArgument(options);
      if (!isPlainObject(resolved)) throw new Error('Supply a property patch object.');
      if (Object.hasOwn(resolved, 'id')) notes?.push('beat: "id" is not a property and was ignored. To avoid this, leave it out.');
      const svgReplacements = new Map<string, Set<string>>();
      const expanded = expandBeat({ ...resolved, id: targetIds[0] }, undefined, svgReplacements);
      const { layers: inlineLayers, id: _id, replaceLayers: inlineReplace, ...beatFields } = expanded;
      const replaceLayers = options.replaceLayers === true || resolved.replaceLayers === true || inlineReplace === true;
      const upsertLayers = Array.isArray(inlineLayers) ? inlineLayers : resolved !== options && Array.isArray(options.layers) ? options.layers : undefined;
      const existingBeat = doc.beats.find((item) => item.id === targetIds[0]);
      const skill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
      const patch = parsePatch(beatPatchSchema, normalizeBeatDialect(beatFields, notes, { skill, layers: upsertLayers ?? existingBeat?.layers }), notes, 'beat');
      for (const id of targetIds) {
        const beat = doc.beats.find((item) => item.id === id); if (!beat) throw new Error(`Beat ${id} does not exist. Use createBeat to add it.`);
        if (skill && !beat.layers.length) Object.assign(beat, applySkillBeatDefaults(beat, skill, true));
        Object.assign(beat, mergeProperties(beat, patch));
        if (replaceLayers && !Array.isArray(upsertLayers)) throw new Error('replaceLayers requires a complete layers array.');
        if (replaceLayers && beat.layers.length && Array.isArray(upsertLayers) && upsertLayers.length === 0) throw new Error('A retry replacement must include complete artwork; an empty layer array would destroy the saved beat.');
        if (!replaceLayers) for (const [rootId, ids] of svgReplacements) {
          const prior = beat.layers.find((item) => item.id === rootId); if (!prior) continue;
          const stale = staleSvgContourIds(rootId, prior.groupId, beat.layers, ids);
          if (stale.some((item) => item.locked)) throw new Error('A grouped SVG contour is locked. Unlock it before replacing its geometry.');
          const removed = new Set(stale.map((item) => item.id)); beat.layers = beat.layers.filter((item) => !removed.has(item.id));
        }
        const replacement: StageLayer[] = [];
        if (replaceLayers && Array.isArray(upsertLayers)) {
          const ids = new Set(upsertLayers.filter(isPlainObject).map((item) => item.id));
          const locked = beat.layers.filter((layer) => layer.locked && !ids.has(layer.id));
          if (locked.length) throw new Error(`replaceLayers cannot remove locked layer(s): ${locked.map((layer) => layer.id).join(', ')}.`);
        }
        // Models commonly attach a beat's full layer list to patchBeat; upsert those layers by persistent ID.
        if (upsertLayers) for (const rawLayer of upsertLayers) {
          let layer: StageLayer;
          try {
            const prior = isPlainObject(rawLayer) && typeof rawLayer.id === 'string' ? beat.layers.find((item) => item.id === rawLayer.id) : undefined;
            layer = decodeCanonicalLayer(prior && (!replaceLayers || prior.locked) && isPlainObject(rawLayer) ? { ...canonicalLayer(prior), ...rawLayer } : rawLayer, base, beat, notes);
          } catch (err) {
            // H7 per-layer salvage: one unfixable layer must not reject the whole beat.
            // Strictness kept for enums/structure (decode already healed near-miss numerics);
            // the drop is disclosed in notes so nothing vanishes silently.
            const lid = isPlainObject(rawLayer) && typeof rawLayer.id === 'string' ? rawLayer.id : '(unknown id)';
            if (replaceLayers) throw new Error(`Replacement layer "${lid}" is invalid: ${err instanceof Error ? err.message : 'invalid layer'}. The previous beat was kept.`);
            notes?.push(`Dropped invalid layer "${lid}" in beat ${beat.id} (${err instanceof Error ? err.message : 'invalid layer'}). The rest of the beat was kept — re-send this layer corrected if it is still wanted.`);
            continue;
          }
          if (replaceLayers) { const index = replacement.findIndex((item) => item.id === layer.id); if (index >= 0) replacement[index] = layer; else replacement.push(layer); }
          else { const index = beat.layers.findIndex((item) => item.id === layer.id); if (index >= 0) beat.layers[index] = layer; else beat.layers.push(layer); }
        }
        if (replaceLayers) beat.layers = replacement;
      }
    } else if (operation === 'createBeat') {
      const rawBeat = isPlainObject(options.beat) ? options.beat : isPlainObject(options) && typeof options.id === 'string' ? options : undefined;
      const beatInput = rawBeat ? expandBeat(rawBeat) : undefined;
      if (!beatInput) throw new Error('Supply the new beat object as {beat: {...}, afterId?}.');
      const skill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
      const decodedLayers: StageLayer[] = [];
      for (const rawLayer of Array.isArray(beatInput.layers) ? beatInput.layers : []) {
        try { decodedLayers.push(decodeCanonicalLayer(rawLayer, base, beatInput, notes)); } catch (error) {
          const lid = isPlainObject(rawLayer) && typeof rawLayer.id === 'string' ? rawLayer.id : '(unknown id)';
          notes?.push(`Dropped invalid layer "${lid}" in beat ${String(beatInput.id ?? '')} (${error instanceof Error ? error.message : 'invalid layer'}). The rest of the beat was kept — re-send this layer corrected if it is still wanted.`);
        }
      }
      const beat = parseOrDescribe(`Invalid beat ${String(beatInput.id ?? '')}`.trim(), () => beatNodeSchema.parse({ ...applySkillBeatDefaults(normalizeBeatDialect(beatInput, notes, { skill }) as Record<string, any>, skill, true), layers: decodedLayers }));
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
    } else if (operation === 'setMotionKeyframes' || operation === 'setMotionParent' || operation === 'setPathMotion' || operation === 'setMotionModifiers' || operation === 'setPathMorph') {
      // Phase 5 explicit motion operations: stable layer IDs, validated fields, unrelated properties preserved.
      for (const id of targetIds) {
        const { beat, layer, globalLayer, isGlobal } = findLayer(id);
        let next: Record<string, unknown> = { ...layer };
        if (operation === 'setMotionKeyframes') {
          if (!Array.isArray(options.keyframes)) throw new Error('Supply a keyframes array.');
          next = { ...next, motionKeyframes: options.keyframes };
        } else if (operation === 'setMotionParent') next = { ...next, parentLayerId: options.parentLayerId ?? undefined, ...(options.parentFollow !== undefined ? { parentFollow: options.parentFollow } : {}) };
        else if (operation === 'setPathMotion') next = { ...next, pathMotion: options.pathMotion ?? undefined };
        else if (operation === 'setMotionModifiers') {
          if (!Array.isArray(options.modifiers)) throw new Error('Supply a modifiers array.');
          next = { ...next, motionModifiers: options.modifiers };
        } else next = { ...next, pathMorph: options.pathMorph ?? undefined };
        const parsed = parseOrDescribe(`Invalid motion edit for layer ${layer.id}`, () => stageLayerSchema.parse(next));
        if (operation === 'setMotionKeyframes') assertLayerMotionBounds(parsed, beat);
        if (isGlobal) doc.globalLayers = (doc.globalLayers ?? []).map((item) => (item.id === layer.id ? toGlobalLayer(parsed, next, globalLayer) : item));
        else if (beat) beat.layers = beat.layers.map((item) => (item.id === layer.id ? parsed : item));
      }
    } else if (operation === 'patchLayer') {
      reportSiblingKeys(options, notes, 'layer');
      const rawPatchObj = resolvePatchArgument(options);
      for (const id of targetIds) {
        const { beat, layer, globalLayer, isGlobal } = findLayer(id);
        const withAsset = isPlainObject(rawPatchObj) ? resolveLayerAssetFields(rawPatchObj, layer.kind, true) : rawPatchObj;
        if (isPlainObject(withAsset) && typeof withAsset.svg === 'string' && (withAsset.kind === 'svg' || !withAsset.vectorPathData)) { applyCompiledSvg(findLayer(id), withAsset, true); continue; }
        const directDataPatch: Record<string, unknown> = {};
        if (isPlainObject(withAsset) && typeof withAsset.logoDataUrl === 'string') {
          directDataPatch.logoDataUrl = withAsset.logoDataUrl;
        }
        if (isPlainObject(withAsset) && typeof withAsset.glbDataUrl === 'string') {
          directDataPatch.glbDataUrl = withAsset.glbDataUrl;
        }
        const patchFields = isPlainObject(withAsset) ? { ...withAsset } : withAsset;
        if (isPlainObject(patchFields)) { delete patchFields.logoDataUrl; delete patchFields.glbDataUrl; }
        const patch = parsePatch(isGlobal ? globalLayerPatchSchema : layerPatchSchema, normalizeLayerDialect(patchFields, aspectRatioValue(doc.format.aspectRatio), { layer, beat }, notes), notes, isGlobal ? 'global layer' : 'layer');
        const merged = mergeProperties(layer, patch);
        const geometry = merged.vectorMacro && (patch.vectorMacro !== undefined || patch.vectorMacroParams !== undefined) ? normalizeLayerDialect(merged, aspectRatioValue(doc.format.aspectRatio), { layer, beat }, notes) as Record<string, unknown> : merged;
        const updated = parseOrDescribe(`Invalid layer ${layer.id}`, () => stageLayerSchema.parse({ ...geometry, ...directDataPatch }));
        if (patch.motionKeyframes !== undefined || patch.layerRole !== undefined) assertLayerMotionBounds(updated, beat);
        if (isGlobal) doc.globalLayers = (doc.globalLayers ?? []).map((item) => (item.id === layer.id ? toGlobalLayer(updated, patch, globalLayer) : item));
        else if (beat) beat.layers = beat.layers.map((item) => (item.id === layer.id ? updated : item));
      }
    } else if (operation === 'createLayer' || operation === 'useUploadedModel') {
      const targetGlobal = targetIds[0] === '__global__' || options.scope === 'global';
      const beat = targetGlobal ? undefined : doc.beats.find((item) => item.id === targetIds[0]);
      if (!targetGlobal && !beat) throw new Error('Select an existing destination beat.');
      let properties = isPlainObject(options.layer) ? options.layer : isPlainObject(options) && typeof options.id === 'string' ? options : undefined;
      if (operation === 'useUploadedModel') {
        const asset = [...base.beats.flatMap((item) => item.layers), ...(base.globalLayers ?? [])].find((layer) => layer.id === options.assetLayerId && layer.assembly3d === 'CustomGlb' && layer.glbDataUrl);
        if (asset) {
          properties = { ...properties, kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: asset.glbDataUrl };
        } else if (parsedLibrary && typeof options.assetId === 'string') {
          properties = resolveLayerAssetFields({ ...properties, kind: 'model3d', assetId: options.assetId }, 'model3d');
        } else {
          throw new Error('Upload a GLB model first, then reference its persistent asset-layer ID or Project Asset ID.');
        }
      }
      if (!isPlainObject(properties)) throw new Error('Supply the new layer object as {layer: {...}}.');
      if (properties.kind === 'model3d' && threeDForbidden(effectiveDimensionProfile(doc, doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined), doc.threeDMode)) throw new Error('3D is forbidden for this film (2d profile or 2d-only mode). Use editable vectors or 2.5D UI.');
      const hadAssetId = typeof properties.assetId === 'string' && properties.assetId.trim().length > 0;
      properties = resolveLayerAssetFields(properties);
      if (typeof properties.svg === 'string' && (properties.kind === 'svg' || !properties.vectorPathData)) {
        const compiled = compileNativeSvgLayer(properties, notes);
        const output = compiled.map((entry) => decodeCanonicalLayer(entry, base, beat, notes));
        for (const item of output) { if (doc.beats.some((itemBeat) => itemBeat.layers.some((candidate) => candidate.id === item.id)) || (doc.globalLayers ?? []).some((candidate) => candidate.id === item.id)) throw new Error(`Layer ${item.id} already exists. Use patchLayer.`); if (targetGlobal || properties.placement !== undefined) doc.globalLayers = [...(doc.globalLayers ?? []), toGlobalLayer(item, properties)]; else beat!.layers.push(item); }
        continue;
      }
      const layer =
        operation === 'useUploadedModel' || (hadAssetId && (properties.glbDataUrl || properties.logoDataUrl || properties.mediaUrl))
          ? parseOrDescribe('Invalid layer', () => stageLayerSchema.parse(normalizeLayerDialect(properties, aspectRatioValue(doc.format.aspectRatio), { beat }, notes)))
          : decodeCanonicalLayer(properties, base, beat, notes);
      if (doc.beats.some((item) => item.layers.some((candidate) => candidate.id === layer.id)) || (doc.globalLayers ?? []).some((candidate) => candidate.id === layer.id)) {
        throw new Error(`Layer ${layer.id} already exists. Use patchLayer.`);
      }
      assertLayerMotionBounds(layer, beat);
      if (targetGlobal || properties.placement !== undefined) doc.globalLayers = [...(doc.globalLayers ?? []), toGlobalLayer(layer, properties)];
      else beat!.layers.push(layer);
    } else if (operation === 'duplicateLayer') {
      const count = Math.max(1, Math.min(48, Number(options.count ?? 1) || 1));
      const patches = Array.isArray(options.patches) ? options.patches : [];
      for (const id of targetIds) {
        const { beat, layer, globalLayer, isGlobal } = findLayer(id);
        for (let c = 0; c < count; c++) {
          const requestedId = Array.isArray(options.newIds) && typeof options.newIds[c] === 'string' ? options.newIds[c] : `${layer.id}_copy_${c + 1}`;
          let nextId = requestedId;
          let suffix = 1;
          while (
            doc.beats.some((b) => b.layers.some((l) => l.id === nextId)) ||
            (doc.globalLayers ?? []).some((l) => l.id === nextId)
          ) {
            nextId = `${requestedId}_${suffix++}`;
          }
          const rawCopyPatch = isPlainObject(patches[c]) ? resolveLayerAssetFields(patches[c], layer.kind, true) : {};
          const copyFields = { ...rawCopyPatch }; delete copyFields.logoDataUrl; delete copyFields.glbDataUrl;
          const parsedPatch = Object.keys(copyFields).length > 0 ? parsePatch(isGlobal ? globalLayerPatchSchema : layerPatchSchema, normalizeLayerDialect(copyFields, aspectRatioValue(doc.format.aspectRatio), { layer, beat }, notes), notes, isGlobal ? 'global layer' : 'layer') : {};
          const cloned = stageLayerSchema.parse({
            ...structuredClone(layer),
            ...parsedPatch,
            ...(typeof rawCopyPatch.logoDataUrl === 'string' ? { logoDataUrl: rawCopyPatch.logoDataUrl } : {}),
            ...(typeof rawCopyPatch.glbDataUrl === 'string' ? { glbDataUrl: rawCopyPatch.glbDataUrl } : {}),
            id: nextId,
          });
          assertLayerMotionBounds(cloned, beat);
          if (isGlobal) doc.globalLayers = [...(doc.globalLayers ?? []), toGlobalLayer(cloned, parsedPatch, globalLayer)];
          else if (beat) beat.layers.push(cloned);
        }
      }
    } else if (operation === 'arrangeCircular') {
      if (!targetIds.length) throw new Error('Supply at least one seed layer ID to arrangeCircular.');
      const first = findLayer(targetIds[0]);
      if (!first.beat) throw new Error('arrangeCircular operates on beat layers.');
      const beat = first.beat;
      const cx = typeof options.cx === 'number' ? clampNumber(options.cx, 5, 95) : 50;
      const cy = typeof options.cy === 'number' ? clampNumber(options.cy, 5, 95) : 50;
      const radiusPct = typeof options.radiusPct === 'number' ? clampNumber(options.radiusPct, 3, 46) : 22;
      const startDeg = typeof options.startAngleDeg === 'number' ? options.startAngleDeg : -90;
      const touching = options.touching !== false;
      const autoFill = options.autoFillCount !== false;
      const trimExtras = options.trimExtras !== false;
      const aspect = aspectRatioValue(doc.format.aspectRatio);
      let workingLayers = targetIds
        .map((tid) => beat.layers.find((l) => l.id === tid))
        .filter((l): l is StageLayer => Boolean(l));
      if (!workingLayers.length) throw new Error('No matching layers found on the beat for arrangeCircular.');
      const seed = workingLayers[0];
      const seedDiam = Math.max(2, seed.widthPct * (seed.scale ?? 1));
      const explicitCount = typeof options.count === 'number' && options.count >= 2 ? Math.min(48, Math.round(options.count)) : undefined;
      const targetCount = explicitCount
        ?? (autoFill
          ? Math.max(3, Math.min(40, Math.round(Math.PI / Math.asin(Math.min(0.92, seedDiam / (2 * Math.max(2, radiusPct)))))))
          : workingLayers.length);
      if (workingLayers.length < targetCount) {
        const needed = targetCount - workingLayers.length;
        for (let k = 0; k < needed; k++) {
          const template = workingLayers[k % workingLayers.length];
          let nextId = `${template.id}_ring_${k + 1}`;
          let s = 1;
          while (doc.beats.some((b) => b.layers.some((l) => l.id === nextId))) nextId = `${template.id}_ring_${k + 1}_${s++}`;
          const copy = stageLayerSchema.parse({ ...structuredClone(template), id: nextId });
          beat.layers.push(copy);
          workingLayers.push(copy);
        }
      } else if (workingLayers.length > targetCount && trimExtras) {
        const dropIds = new Set(workingLayers.slice(targetCount).map((l) => l.id));
        beat.layers = beat.layers.filter((l) => !dropIds.has(l.id));
        workingLayers = workingLayers.slice(0, targetCount);
      }
      const n = workingLayers.length;
      const chordWidthPct = touching && n >= 3 ? clampNumber(Number((2 * radiusPct * Math.sin(Math.PI / n)).toFixed(2)), 1.5, 48) : undefined;
      workingLayers.forEach((item, idx) => {
        const theta = ((startDeg + (360 * idx) / n) * Math.PI) / 180;
        item.x = Number(clampNumber(cx + radiusPct * Math.cos(theta), -10, 110).toFixed(2));
        item.y = Number(clampNumber(cy + radiusPct * aspect * Math.sin(theta), -10, 110).toFixed(2));
        if (chordWidthPct !== undefined) {
          item.widthPct = chordWidthPct;
          item.scale = 1;
        }
        if (options.groupId && typeof options.groupId === 'string') {
          item.groupId = options.groupId;
        }
      });
    } else if (operation === 'groupLayers') {
      const groupId = typeof options.groupId === 'string' && options.groupId.trim() ? options.groupId.trim().slice(0, 60) : `grp_${targetIds[0] ?? 'set'}`;
      const parentId = typeof options.parentLayerId === 'string' && options.parentLayerId.trim() ? options.parentLayerId.trim() : undefined;
      for (const id of targetIds) {
        const { layer } = findLayer(id);
        layer.groupId = groupId;
        if (parentId && id !== parentId) {
          layer.parentLayerId = parentId;
        }
      }
    } else if (operation === 'deleteAsset') {
      notes?.push('deleteAsset updates the project asset library.');
    } else if (operation === 'replaceLayer') {
      const target = findLayer(targetIds[0]); const { beat, layer, globalLayer, isGlobal } = target;
      const replacementInput = isPlainObject(options.layer) ? options.layer : options;
      if (typeof replacementInput.svg === 'string' && !replacementInput.vectorPathData) { applyCompiledSvg(target, replacementInput, false); continue; }
      const replacementKind = typeof replacementInput.kind === 'string' ? replacementInput.kind as StageLayer['kind'] : layer.kind;
      if (replacementKind === 'model3d' && layer.kind !== 'model3d' && threeDForbidden(effectiveDimensionProfile(doc, doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined), doc.threeDMode)) throw new Error('3D is forbidden for this film (2d profile or 2d-only mode). Use editable vectors or 2.5D UI.');
      const rawRep = resolveLayerAssetFields({ ...replacementInput, kind: replacementKind, ...(replacementInput.name === undefined ? { name: layer.name } : {}) }, replacementKind, true);
      const replacement =
        rawRep.glbDataUrl || rawRep.logoDataUrl || rawRep.mediaUrl
          ? parseOrDescribe('Invalid replacement layer', () => stageLayerSchema.parse(normalizeLayerDialect({ ...rawRep, id: layer.id }, aspectRatioValue(doc.format.aspectRatio), { layer, beat }, notes)))
          : decodeCanonicalLayer({ ...rawRep, id: layer.id }, base, beat, notes);
      assertLayerMotionBounds(replacement, beat);
      if (isGlobal) doc.globalLayers = (doc.globalLayers ?? []).map((item) => (item.id === layer.id ? toGlobalLayer(replacement, rawRep, globalLayer) : item));
      else if (beat) beat.layers = beat.layers.map((item) => (item.id === layer.id ? replacement : item));
    } else if (operation === 'deleteLayer') {
      for (const id of targetIds) findLayer(id);
      doc.beats.forEach((beat) => { beat.layers = beat.layers.filter((layer) => !targetIds.includes(layer.id)); });
      if (doc.globalLayers?.length) doc.globalLayers = doc.globalLayers.filter((layer) => !targetIds.includes(layer.id));
    } else if (operation === 'defineComponent') {
      // Phase 10: save a beat's layer group as a reusable component definition.
      const compOpts = isPlainObject(options.component) ? options.component : options;
      const def = defineComponentFromGroup(doc, targetIds[0], String(compOpts.groupId ?? ''), String(compOpts.id ?? ''), String(compOpts.name ?? compOpts.groupId ?? 'Component'));
      doc.componentDefinitions = [...(doc.componentDefinitions ?? []).filter((c) => c.id !== def.id), def];
    } else if (operation === 'stampComponent') {
      // Phase 10: instance a component on a beat (stable ids, live link kept).
      const beat = doc.beats.find((item) => item.id === targetIds[0]);
      if (!beat) throw new Error('Select an existing destination beat.');
      const compOpts = isPlainObject(options.component) ? options.component : options;
      const def = (doc.componentDefinitions ?? []).find((c) => c.id === String(compOpts.id ?? ''));
      if (!def) throw new Error(`Unknown component "${String(compOpts.id ?? '')}". Define it with defineComponent first.`);
      const stamped = stampComponent(beat.id, def, { x: compOpts.x, y: compOpts.y, scale: compOpts.scale });
      beat.layers = [...beat.layers.filter((layer) => layer.groupId !== `cmp:${def.id}`), ...stamped];
    } else if (operation === 'replaceComponent') {
      // Phase 10: non-destructive replacement — new artwork propagates to all instances.
      const compOpts = isPlainObject(options.component) ? options.component : options;
      const def = defineComponentFromGroup(doc, targetIds[0], String(compOpts.groupId ?? ''), String(compOpts.id ?? ''), String(compOpts.name ?? compOpts.id ?? 'Component'));
      doc = replaceComponentEverywhere(doc, def);
    } else if (operation === 'defineRig') {
      // Phase 8: author a new skeleton (validated: cross-refs + acyclic hierarchy).
      const def = validateRigDefinition(isPlainObject(options.rig) ? options.rig : options);
      if (resolveRigDefinition(base, def.id) && !base.rigDefinitions?.some((rig) => rig.id === def.id)) throw new Error(`Rig id ${def.id} is built in; choose a new id for a custom rig.`);
      doc.rigDefinitions = [...(doc.rigDefinitions ?? []).filter((rig) => rig.id !== def.id), def];
    } else if (operation === 'upsertDefinition') {
      // v0.12.12 Part 3.3: replace-or-insert for doc-level definitions
      // (component / thing / rig) validated through their canonical Zod schemas.
      const definitionType = String(options.definitionType ?? options.type ?? '').toLowerCase();
      const resolvedDefArg = resolvePatchArgument(options);
      const rawDefinition =
        isPlainObject(resolvedDefArg) && isPlainObject((resolvedDefArg as Record<string, unknown>).definition)
          ? ((resolvedDefArg as Record<string, unknown>).definition as Record<string, unknown>)
          : isPlainObject(resolvedDefArg) && typeof (resolvedDefArg as Record<string, unknown>).id === 'string'
            ? (resolvedDefArg as Record<string, unknown>)
            : isPlainObject(options.definition)
              ? options.definition
              : undefined;
      if (!rawDefinition) throw new Error('upsertDefinition needs { definitionType: \"component\"|\"thing\"|\"rig\", definition: { id, ... } }.');
      if (definitionType === 'component') {
        const def = parseOrDescribe('Invalid component definition', () => componentDefinitionSchema.parse(rawDefinition));
        doc.componentDefinitions = [...(doc.componentDefinitions ?? []).filter((c) => c.id !== def.id), def];
      } else if (definitionType === 'thing') {
        const def = parseOrDescribe('Invalid thing definition', () => thingDefinitionSchema.parse(rawDefinition));
        doc.thingDefinitions = [...(doc.thingDefinitions ?? []).filter((d) => d.id !== def.id), def];
      } else if (definitionType === 'rig') {
        const def = validateRigDefinition(rawDefinition);
        if (resolveRigDefinition(base, def.id) && !base.rigDefinitions?.some((rig) => rig.id === def.id)) throw new Error(`Rig id ${def.id} is built in; choose a new id for a custom rig.`);
        doc.rigDefinitions = [...(doc.rigDefinitions ?? []).filter((rig) => rig.id !== def.id), def];
      } else {
        throw new Error('upsertDefinition definitionType must be \"component\", \"thing\" or \"rig\".');
      }
    } else if (operation === 'setRig') {
      // Phase 8: stamp (or re-stamp) a rig instance on a beat. Re-stamping the
      // same rig replaces its group — never duplicates. Characters AND objects.
      const beat = doc.beats.find((item) => item.id === targetIds[0]);
      if (!beat) throw new Error('Select an existing destination beat.');
      const rigOpts = isPlainObject(options.rig) ? options.rig : options;
      const def = resolveRigDefinition(doc, String(rigOpts.rigId ?? ''));
      if (!def) throw new Error(`Unknown rig "${String(rigOpts.rigId ?? '')}". Use a built-in family (soft-character, desk-lamp, robot-arm, quadruped) or defineRig first.`);
      const generated = buildRigLayers(beat.id, def, { ...rigOpts, aspectRatio: doc.format.aspectRatio });
      const groupId = `rig:${def.id}`;
      beat.layers = [...beat.layers.filter((layer) => layer.groupId !== groupId), ...generated];
    } else if (operation === 'setRigPose') {
      // Phase 8: re-pose an existing rig instance in place (anchor carries the
      // instance; 2D groups are rebuilt from the definition so joint keyframes
      // and FK stay consistent).
      const allLayers = doc.beats.flatMap((beat) => beat.layers.map((layer) => ({ beat, layer })));
      let anchorLayer = allLayers.find(({ layer }) => layer.id === targetIds[0] && layer.kind === 'rig_anchor');
      if (!anchorLayer) {
        // F9 (export 10, entry 0): models guess anchor ids ("beat-1-rig-anchor")
        // instead of the generated "<beat>-rig-<rigId>-root". A complete 8-beat
        // build died on that guess. Resolve deterministically: the anchor on
        // the beat the target names, else the anchor on the beat owning the
        // named layer, else the document's only anchor.
        const anchors = allLayers.filter(({ layer }) => layer.kind === 'rig_anchor');
        const namedBeat = doc.beats.find((beat) => targetIds[0] === beat.id || String(targetIds[0]).startsWith(`${beat.id}-`));
        const owningBeat = allLayers.find(({ layer }) => layer.id === targetIds[0])?.beat;
        const beatAnchors = anchors.filter(({ beat }) => beat.id === (namedBeat?.id ?? owningBeat?.id));
        anchorLayer = beatAnchors.length === 1 ? beatAnchors[0] : anchors.length === 1 ? anchors[0] : undefined;
      }
      if (!anchorLayer) throw new Error('Target a rig anchor layer (kind rig_anchor) to re-pose it.');
      const { beat, layer: anchor } = anchorLayer;
      const def = resolveRigDefinition(doc, anchor.rig?.rigId ?? '');
      if (!def) throw new Error('The rig definition for this instance no longer exists.');
      const poseOpts = isPlainObject(options.rig) ? options.rig : options;
      const generated = buildRigLayers(beat.id, def, {
        name: anchor.name, x: anchor.x, y: anchor.y, widthPct: anchor.widthPct, aspectRatio: doc.format.aspectRatio, z: anchor.z,
        dimension: anchor.rig?.dimension ?? '2d',
        poseId: poseOpts.poseId ?? anchor.rig?.poseId,
        clipId: poseOpts.clipId !== undefined ? poseOpts.clipId : anchor.rig?.clipId,
        jointAngles: { ...(anchor.rig?.jointAngles ?? {}), ...(isPlainObject(poseOpts.jointAngles) ? poseOpts.jointAngles : {}) },
        delaySec: anchor.delaySec,
        inSec: anchor.inSec,
        outSec: anchor.outSec,
      });
      const groupId = `rig:${def.id}`;
      beat.layers = [...beat.layers.filter((item) => item.groupId !== groupId), ...generated];
    } else if (operation === 'layoutRing' || operation === 'layoutFan' || operation === 'layoutBentoGrid') {
      let beatId = typeof options.beatId === 'string' && options.beatId.trim() ? options.beatId.trim() : '';
      let layerIds: string[] = Array.isArray(options.layerIds) ? options.layerIds.map(String) : [];
      if (beatId) {
        const beat = doc.beats.find((b) => b.id === beatId);
        if (!beat) throw new Error(`Beat ${beatId} does not exist.`);
        if (!layerIds.length) {
          const filtered = targetIds.filter((id) => id !== beat.id);
          layerIds = filtered.length ? filtered : beat.layers.map((l) => l.id);
        }
      } else if (targetIds.length > 0) {
        const directBeat = doc.beats.find((b) => b.id === targetIds[0]);
        if (directBeat) {
          beatId = directBeat.id;
          if (!layerIds.length) {
            layerIds = targetIds.length > 1 ? targetIds.slice(1) : directBeat.layers.map((l) => l.id);
          }
        } else {
          const first = findLayer(targetIds[0]);
          if (!first.beat) throw new Error(`${operation} operates on beat layers.`);
          beatId = first.beat.id;
          if (!layerIds.length) layerIds = targetIds;
        }
      } else {
        throw new Error(`Supply target layer IDs or a beatId for ${operation}.`);
      }

      if (operation === 'layoutRing') {
        const res = applyLayoutRing(doc, beatId, layerIds, options);
        doc = res.doc;
        notes?.push(`layoutRing placed ${res.placedCount} layer(s) on ${beatId} (bounds x:${res.bounds.minX}..${res.bounds.maxX}, y:${res.bounds.minY}..${res.bounds.maxY}).`);
      } else if (operation === 'layoutFan') {
        const res = applyLayoutFan(doc, beatId, layerIds, options);
        doc = res.doc;
        notes?.push(`layoutFan placed ${res.placedCount} layer(s) on ${beatId} (bounds x:${res.bounds.minX}..${res.bounds.maxX}, y:${res.bounds.minY}..${res.bounds.maxY}).`);
      } else {
        const res = applyLayoutBentoGrid(doc, beatId, layerIds, options);
        doc = res.doc;
        notes?.push(`layoutBentoGrid placed ${res.placedCount} layer(s) on ${beatId} in ${res.columns}x${res.rows} grid (cell ${res.cellWidthPct}%x${res.cellHeightPct}%).`);
      }
    } else if (operation === 'inspectLayer') {
      const layerId = (typeof options.layerId === 'string' && options.layerId.trim()) || targetIds[0];
      if (!layerId) throw new Error('Supply a layerId to inspectLayer.');
      const { beat, layer } = findLayer(layerId);
      const summary = inspectLayerSummary(layer, beat?.id);
      notes?.push(`inspectLayer(${layerId}): ${JSON.stringify(summary)}`);
    } else if (operation === 'measureBeatTelemetry') {
      const beatId =
        (typeof options.beatId === 'string' && options.beatId.trim()) ||
        targetIds[0] ||
        doc.beats[0]?.id;
      if (!beatId) throw new Error('Supply a beatId to measureBeatTelemetry.');
      const report = measureBeatTelemetry(doc, beatId);
      const outsideStageCount = report.boxes.filter((b) => b.outsideStage).length;
      notes?.push(
        `measureBeatTelemetry(${report.beatId}): ${report.layerCount} layers, ${outsideStageCount} outsideStage, ${report.overlappingPairs.length} overlappingPairs, ${report.contrastWarnings.length} contrastWarnings | ${JSON.stringify(report)}`
      );
    } else if (operation === 'setMascot' || operation === 'setDeviceScene') {
      const beat = doc.beats.find((item) => item.id === targetIds[0]);
      if (!beat) throw new Error('Select an existing destination beat.');
      const groupId = operation === 'setMascot' ? 'mascot' : 'device';
      const generated = operation === 'setMascot'
        ? buildMascotLayers(beat.id, isPlainObject(options.mascot) ? options.mascot : options)
        : buildDeviceSceneLayers(beat.id, isPlainObject(options.device) ? options.device : options);
      beat.layers = [...beat.layers.filter((layer) => layer.groupId !== groupId), ...generated];
    } else if (operation === 'stampShotRecipe') {
      const beat = doc.beats.find((item) => item.id === targetIds[0]);
      if (!beat) throw new Error('Select an existing destination beat.');
      const rawRecipe =
        (typeof options.recipeId === 'string' && options.recipeId.trim()) ||
        (typeof options.recipe === 'string' && options.recipe.trim()) ||
        'hookReveal';
      const recipe = getShotRecipe(rawRecipe);
      const stamp = recipe.build(beat.id, beat.durationSec);
      beat.layers = [...beat.layers.filter((layer) => layer.groupId !== SHOT_GROUP_ID), ...stamp.layers];
      if (stamp.cameraPatch) beat.camera = { ...beat.camera, ...stamp.cameraPatch };
      notes?.push(`stampShotRecipe ${recipe.id} on ${beat.id}: ${stamp.summary}`);
    } else if (operation === 'liftVectorsToSheet3d') {
      // Milestone B (Phase 5 item 8): lift 1..16 vector layers into Sheet3D
      // relief model3d layers placed directly above their sources on the same
      // beat. Sources are hidden (opacity 0), never deleted.
      const first = targetIds.length ? findLayer(targetIds[0]) : undefined;
      if (!first || first.isGlobal || !first.beat) throw new Error('liftVectorsToSheet3d targets vector layers on one beat.');
      const beat = first.beat;
      if (!targetIds.length) throw new Error('Select at least one vector layer to lift.');
      if (targetIds.length > 16) throw new Error('Lift at most 16 vector layers at once.');
      const sources = targetIds.map((id) => {
        if (first.beat && !first.beat.layers.some((layer) => layer.id === id)) throw new Error(`Layer ${id} is not on beat ${beat.id}. Lift vectors from one beat at a time.`);
        const { layer } = findLayer(id);
        if (layer.kind !== 'vector') throw new Error(`Layer ${id} is not a vector. Trace or draw a vector first.`);
        if (layer.locked) throw new Error(`Unlock ${layer.name} before lifting it to Sheet3D.`);
        return layer;
      });
      const hideSource = options.hideSource !== false;
      const extrudeDepth = clampNumber(Number(options.extrudeDepth ?? 0), 0, 2);
      const material3d = typeof options.material3d === 'string' && options.material3d ? options.material3d : 'fresnelGlass';
      const taken = new Set(doc.beats.flatMap((item) => item.layers.map((layer) => layer.id)));
      const freshId = (stem: string): string => {
        let id = stem;
        let n = 2;
        while (taken.has(id)) id = `${stem}-${n++}`;
        taken.add(id);
        return id;
      };
      const reliefBySource = new Map<string, StageLayer>();
      for (const source of sources) {
        const raw = (source.vectorPathData ?? '').trim();
        if (!raw) throw new Error(`Layer ${source.id} has no path data to lift.`);
        const pathError = vectorPathError(raw);
        if (pathError) throw new Error(`Layer ${source.id} cannot lift to Sheet3D: ${pathError}`);
        const closed = /Z\s*$/i.test(raw) ? raw : closeVectorPath(raw);
        const closedError = vectorPathError(closed);
        if (closedError) throw new Error(`Layer ${source.id} cannot lift to Sheet3D: ${closedError}`);
        const fill = source.vectorFill;
        const primitiveColor =
          fill?.kind === 'solid' && typeof fill.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(fill.color)
            ? fill.color.toUpperCase()
            : doc.brandKit.accent;
        reliefBySource.set(
          source.id,
          parseOrDescribe(`Invalid Sheet3D relief for ${source.id}`, () =>
            stageLayerSchema.parse({
              id: freshId(`${source.id}-sheet3d`),
              kind: 'model3d',
              name: `${source.name.slice(0, 44)} Sheet3D Relief`,
              assembly3d: 'Sheet3D',
              geometryPathData: closed,
              extrudeDepth,
              material3d,
              primitiveColor,
              x: source.x,
              y: source.y,
              widthPct: source.widthPct,
              heightScale: source.heightScale,
              scale: source.scale,
              rotationDeg: source.rotationDeg,
              opacity: source.opacity,
              ...(source.inSec !== undefined ? { inSec: source.inSec } : {}),
              ...(source.outSec !== undefined ? { outSec: source.outSec } : {}),
              ...(source.groupId ? { groupId: source.groupId } : {}),
              entrance: 'none',
            })
          )
        );
      }
      beat.layers = beat.layers.flatMap((layer) => {
        const relief = reliefBySource.get(layer.id);
        if (!relief) return [layer];
        const kept = hideSource ? stageLayerSchema.parse({ ...layer, opacity: 0 }) : layer;
        return [kept, relief];
      });
      notes?.push(`liftVectorsToSheet3d lifted ${reliefBySource.size} vector(s) to Sheet3D relief on ${beat.id}: ${[...reliefBySource.values()].map((layer) => layer.id).join(', ')}.`);
    } else if (operation === 'traceImageToVectors') {
      // Vector Trace Engine v2 (proposal §4): raster → grouped, z-ordered,
      // native MotionDoc `kind:'vector'` layers in ONE atomic edit.
      // Payload contract (the §4 semantic fields + the pixel/result vehicle):
      //   • options.result — precomputed VectorTraceResult (studio panel ran
      //     the 8-stage pipeline in the Web Worker off-thread), or
      //   • options.raster  — {width,height,base64} run synchronously
      //     here through the same engine (rail/tests; small images only).
      //   • options.excludeColors / mergeColors — palette chips (§3),
      //     applied via applyTraceRemaps before the layers are inserted.
      const first = targetIds.length ? findLayer(targetIds[0]) : undefined;
      if (!first || first.isGlobal || !first.beat) throw new Error('traceImageToVectors targets a raster layer on a beat (sourceLayerId).');
      const beat = first.beat;
      const source = first.layer;
      const opts: TraceImageToVectorsOptions = {
        mode: options.mode === 'logo' || options.mode === 'silhouette' || options.mode === 'celArt' || options.mode === 'semantic25d' ? options.mode : 'celArt',
        maxColors: Math.round(clampNumber(Number(options.maxColors ?? 8), 2, 16)),
        fidelity: Math.round(clampNumber(Number(options.fidelity ?? 70), 0, 100)),
        backgroundMode:
          options.backgroundMode === 'isolated' || options.backgroundMode === 'keepAsLayer' || options.backgroundMode === 'transparent'
            ? options.backgroundMode
            : 'auto',
        fitGradients: options.fitGradients !== false,
        detectHighlights: options.detectHighlights === true,
        stackingMode: options.stackingMode === 'cutout' ? 'cutout' : 'paintersOverlap',
        cornerThresholdDeg: clampNumber(Number(options.cornerThresholdDeg ?? 130), 90, 165),
        despeckle: Math.round(clampNumber(Number(options.despeckle ?? 24), 0, 100)),
        splitMode: options.splitMode === 'byColor' ? 'byColor' : 'parts',
      };
      let result: VectorTraceResult;
      if (isPlainObject(options.result)) {
        result = options.result as unknown as VectorTraceResult;
        if (!Array.isArray(result.layers) || !result.layers.length) throw new Error('traceImageToVectors: options.result has no trace layers.');
      } else if (isPlainObject(options.raster) && typeof options.raster.base64 === 'string') {
        const width = Math.round(Number(options.raster.width));
        const height = Math.round(Number(options.raster.height));
        if (!(width > 0 && height > 0 && width * height <= 4096 * 4096)) throw new Error('traceImageToVectors: invalid raster dimensions.');
        const binary = typeof atob === 'function' ? atob(options.raster.base64) : Buffer.from(options.raster.base64, 'base64').toString('binary');
        if (binary.length !== width * height * 4) throw new Error('traceImageToVectors: raster bytes do not match width×height×4.');
        const bytes = new Uint8ClampedArray(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        result = traceRasterToVectors({ width, height, data: bytes }, opts);
      } else {
        throw new Error('traceImageToVectors requires options.result (precomputed) or options.raster {width,height,base64}.');
      }
      // Palette chips (§3): merge = recolor onto the kept swatch; exclude =
      // drop that swatch's layer entirely (an explicit user action).
      const excludeColors = (Array.isArray(options.excludeColors) ? options.excludeColors : [])
        .filter((c: unknown): c is string => typeof c === 'string')
        .map((c) => c.toUpperCase());
      const mergeColors = (Array.isArray(options.mergeColors) ? options.mergeColors : [])
        .filter((pair: unknown): pair is [string, string] => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && typeof pair[1] === 'string')
        .map(([from, to]) => ({ from: from.toUpperCase(), to: to.toUpperCase() }));
      if (mergeColors.length) {
        const remapped = applyTraceRemaps(result.layers, mergeColors);
        result = { ...result, layers: remapped, palette: [...new Set(remapped.map((layer) => layer.color))] };
      }
      if (excludeColors.length) {
        const kept = result.layers.filter((layer) => !excludeColors.includes(layer.color.toUpperCase()));
        if (!kept.length) throw new Error('traceImageToVectors: excluding every traced color would leave no layers.');
        result = { ...result, layers: kept, palette: [...new Set(kept.map((layer) => layer.color))] };
      }
      const hideSource = options.hideSource !== false;
      const zBase = clampNumber(Math.round(source.z ?? 0) + 1, -240, 240);
      const taken = new Set(doc.beats.flatMap((item) => item.layers.map((layer) => layer.id)));
      const freshId = (stem: string): string => {
        let id = stem;
        let n = 2;
        while (taken.has(id)) id = `${stem}-${n++}`;
        taken.add(id);
        return id;
      };
      const slug = (s: string): string => s.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'layer';
      // Shared group for the whole trace: `trace:<shortId>` (native grouping).
      const existingGroups = new Set(doc.beats.flatMap((item) => item.layers.map((layer) => layer.groupId).filter((g): g is string => Boolean(g))));
      const groupStem = `trace-${slug(source.id)}`;
      let traceGroupId = groupStem;
      let groupN = 1;
      while (existingGroups.has(traceGroupId)) traceGroupId = `${groupStem}-${++groupN}`;
      const traceLayers: StageLayer[] = result.layers.map((tl: TraceLayerPayload, index: number) =>
        parseOrDescribe(`Invalid traced vector layer ${index + 1}`, () =>
          stageLayerSchema.parse({
            ...source,
            id: freshId(`trace-${slug(source.id)}-${index + 1}`),
            kind: 'vector',
            name: tl.name.slice(0, 60),
            groupId: traceGroupId,
            logoDataUrl: '',
            mediaUrl: undefined,
            opacity: tl.opacity,
            ...(tl.blurPx ? { blurPx: tl.blurPx } : {}),
            z: clampNumber(zBase + tl.z, -240, 240),
            vectorPrimitive: 'path',
            vectorPathData: tl.pathData,
            vectorViewBox: result.viewBox,
            vectorFill: tl.fill,
            vectorStroke: { kind: 'none', color: 'none', secondaryColor: 'none', angleDeg: 0, opacity: 1 },
            vectorStrokeWidth: 0,
            vectorNodeTypes: tl.nodeTypes ?? {},
            vectorSemanticParts: [tl.role],
            entrance: source.entrance ?? 'none',
          })
        )
      );
      beat.layers = beat.layers.flatMap((layer) => {
        if (layer.id !== source.id) return [layer];
        const kept = hideSource ? stageLayerSchema.parse({ ...layer, opacity: 0 }) : layer;
        return [kept, ...traceLayers];
      });
      notes?.push(
        `traceImageToVectors traced ${source.name} → ${traceLayers.length} vector layer(s) (${result.mode}, ${Math.round(result.score.composite * 100)}% honest match${hideSource ? '; source hidden' : ''}).`
      );
      for (const line of result.diagnostics ?? []) notes?.push(line);
    } else throw new Error(`Unknown studio operation: ${operation}`);
  }
  doc = parseOrDescribe('Edited document is invalid', () => motionDocSchema.parse(doc));
  if (expectedBeatCount !== undefined && doc.beats.length !== expectedBeatCount) throw new Error(`Expected ${expectedBeatCount} complete beats; received ${doc.beats.length}. No partial film was applied.`);
  assertDocumentLocks(base, doc);
  validateNewAuthoring(doc, base, usedLibraryGlb);
  return doc;
}

export function applyStudioEdit(base: MotionDoc, request: StudioEditRequest, notes?: string[], assetLibrary?: unknown): MotionDoc {
  return applyStudioEdits(base, [request], undefined, notes, assetLibrary);
}

export interface BeatScope {
  /** Doc beat ID the current plan beat maps to, when it already exists. */
  currentBeatId?: string;
  /** True when the plan beat has no doc beat yet and one createBeat is allowed. */
  allowCreateBeat: boolean;
}

export interface BeatScopeFilterResult {
  operations: StudioEditRequest[];
  filtered: { operation: string; reason: string }[];
}

const BEAT_TARGET_OPS = new Set(['patchBeat', 'createLayer', 'useUploadedModel', 'setRig', 'setMascot', 'setDeviceScene', 'stampComponent', 'defineComponent', 'replaceComponent', 'measureBeatTelemetry', 'stampShotRecipe']);
const LAYER_TARGET_OPS = new Set(['patchLayer', 'replaceLayer', 'deleteLayer', 'duplicateLayer', 'arrangeCircular', 'groupLayers', 'setMotionKeyframes', 'setMotionParent', 'setPathMotion', 'setMotionModifiers', 'setPathMorph', 'setRigPose', 'liftVectorsToSheet3d', 'traceImageToVectors', 'inspectLayer']);
const HYBRID_LAYOUT_OPS = new Set(['layoutRing', 'layoutFan', 'layoutBentoGrid']);
const PROJECT_OPS = new Set(['patchProject', 'rejectCurrentAudio', 'defineRig', 'setBrief', 'deleteAsset']);

/**
 * Plan-first enforcement (owner directive 2026-12-02): during an
 * Implementation Plan build, a provider turn may only touch the CURRENT plan
 * beat. Models that build ahead despite instructions have the ahead work
 * filtered out here — in app code, not by asking nicely — and every filtered
 * operation is reported so the rail can disclose it in plain language.
 * Project-level setup (patchProject, defineRig) is always allowed; plan
 * structure operations (createFilm/deleteBeat/reorderBeats) never are.
 */
export function filterStudioEditsToBeatScope(operations: StudioEditRequest[], baseDoc: MotionDoc, scope: BeatScope): BeatScopeFilterResult {
  const layerBeat = new Map<string, string>();
  for (const beat of baseDoc.beats) for (const layer of beat.layers) layerBeat.set(layer.id, beat.id);
  let currentBeatId = scope.currentBeatId;
  let createBeatUsed = false;
  const kept: StudioEditRequest[] = [];
  const filtered: { operation: string; reason: string }[] = [];
  const drop = (operation: string, reason: string) => filtered.push({ operation, reason });

  for (const op of operations) {
    const { operation, targetIds } = op;
    const options = isPlainObject(op.options) ? op.options : {};
    if (PROJECT_OPS.has(operation)) { kept.push(op); continue; }
    if (operation === 'createFilm' || operation === 'deleteBeat' || operation === 'reorderBeats') {
      drop(operation, 'the plan owns film structure — only the current beat may be built');
      continue;
    }
    if (operation === 'createBeat') {
      if (!scope.allowCreateBeat || createBeatUsed || currentBeatId) { drop(operation, 'only the current plan beat may be created in this turn'); continue; }
      createBeatUsed = true;
      kept.push(op);
      const beatInput = isPlainObject(options.beat) ? options.beat : options;
      if (typeof beatInput?.id === 'string') {
        currentBeatId = beatInput.id;
        const layers = Array.isArray(beatInput.layers) ? beatInput.layers : [];
        for (const layer of layers) if (isPlainObject(layer) && typeof layer.id === 'string') layerBeat.set(layer.id, currentBeatId);
      }
      continue;
    }
    if (BEAT_TARGET_OPS.has(operation)) {
      if (!currentBeatId) { drop(operation, 'targets a beat outside the current plan beat'); continue; }
      if (!targetIds.length || targetIds.some((id) => id !== currentBeatId)) { drop(operation, 'targets a beat outside the current plan beat'); continue; }
      kept.push(op);
      if (operation === 'createLayer') {
        const layer = isPlainObject(options.layer) ? options.layer : undefined;
        if (layer && typeof layer.id === 'string') layerBeat.set(layer.id, currentBeatId);
      }
      continue;
    }
    if (HYBRID_LAYOUT_OPS.has(operation)) {
      if (!currentBeatId) { drop(operation, 'targets a beat or layer outside the current plan beat'); continue; }
      const beatOpt = typeof options.beatId === 'string' ? options.beatId : undefined;
      if (beatOpt && beatOpt !== currentBeatId) { drop(operation, 'targets a beat outside the current plan beat'); continue; }
      const targetOk =
        (targetIds.length === 1 && targetIds[0] === currentBeatId) ||
        (targetIds.length > 0 && targetIds.every((id) => id === currentBeatId || layerBeat.get(id) === currentBeatId)) ||
        (targetIds.length === 0 && beatOpt === currentBeatId);
      if (!targetOk) { drop(operation, 'targets a layer outside the current plan beat'); continue; }
      kept.push(op);
      continue;
    }
    if (LAYER_TARGET_OPS.has(operation) || operation.startsWith('vector:')) {
      if (!currentBeatId) { drop(operation, 'targets a layer outside the current plan beat'); continue; }
      const outside = targetIds.filter((id) => layerBeat.get(id) !== currentBeatId);
      if (outside.length) { drop(operation, 'targets a layer outside the current plan beat'); continue; }
      kept.push(op);
      continue;
    }
    drop(operation, 'not allowed during a plan build');
  }
  return { operations: kept, filtered };
}

export function canonicalLayer(layer: StageLayer): Record<string, unknown> {
  const properties = compactProperties(layer, stageLayerSchema.parse({ id: layer.id, kind: layer.kind }));
  const { logoDataUrl, glbDataUrl, ...safe } = properties;
  const global = layer as StageLayer & { placement?: 'belowBeat' | 'aboveBeat'; beatRange?: [number, number] };
  return { id: layer.id, kind: layer.kind, ...safe, ...(global.placement ? { placement: global.placement } : {}), ...(global.beatRange ? { beatRange: global.beatRange } : {}), ...(logoDataUrl === '' ? { logoDataUrl: '' } : {}), ...(glbDataUrl === '' ? { glbDataUrl: '' } : {}), ...(logoDataUrl || glbDataUrl ? { assetRef: layer.id } : {}) };
}

export function decodeCanonicalLayer(value: unknown, base: MotionDoc, beat?: { camera?: { camera2dPath?: readonly unknown[] } | null }, notes?: string[]): StageLayer {
  if (!isPlainObject(value)) throw new Error('Supply a layer object with a persistent id and kind.');
  const { assetRef, ...properties } = value;
  if (properties.logoDataUrl || properties.glbDataUrl) throw new Error('Use assetRef for existing uploaded media; do not supply model-authored asset bytes or URLs.');
  if (assetRef !== undefined && (typeof assetRef !== 'string' || !assetRef.trim())) throw new Error('Use a persistent uploaded asset reference.');
  const asset = assetRef ? [...base.beats.flatMap((beat) => beat.layers), ...(base.globalLayers ?? [])].find((layer) => layer.id === assetRef) : undefined;
  if (assetRef && !asset) throw new Error(`Uploaded asset ${assetRef} does not exist in this project.`);
  if (asset?.glbDataUrl && properties.kind !== 'model3d') throw new Error('A GLB asset reference must target a model3d layer.');
  if (asset?.logoDataUrl && properties.kind !== 'logo') throw new Error('A logo asset reference must target a logo layer.');
  const normalized = normalizeLayerDialect(properties, aspectRatioValue(base.format.aspectRatio), { beat }, notes) as Record<string, unknown>;
  return parseOrDescribe(`Invalid layer ${String(normalized.id ?? '')}`.trim(), () => stageLayerSchema.parse({ ...(asset ? { logoDataUrl: asset.logoDataUrl, glbDataUrl: asset.glbDataUrl } : {}), ...normalized }));
}

/**
 * Export (9), entry 0 (F4): a complete 12-beat createFilm was discarded
 * because the options JSON contained one doubled quote
 * ("text":"…",""fontSizeMu":4.2). Model JSON syntax slips are healed before
 * the batch is thrown away: strict parse first, then repair, then parse
 * again. Healing is deterministic and conservative — it only collapses
 * doubled quotes outside strings, drops trailing commas, and closes a
 * truncated options object — and it is disclosed via `healed: true`.
 */
export function healOptionsJsonText(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      // A doubled quote right before a key ("…",""key":) collapses to one.
      if (text[i + 1] === '"' && /[A-Za-z_]/.test(text[i + 2] ?? '')) { inString = true; out += '"'; i += 1; continue; }
      inString = true; out += ch; continue;
    }
    if (ch === ',') {
      const ahead = text.slice(i + 1).match(/^\s*([}\]])/);
      if (ahead) continue; // trailing comma
      out += ch; continue;
    }
    out += ch;
  }
  // Close a truncated object/array so a cut-off batch still applies.
  const stack: string[] = [];
  inString = false; escaped = false;
  for (const ch of out) {
    if (inString) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') inString = false; continue; }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') stack.pop();
  }
  if (inString) out += '"';
  while (stack.length) out += stack.pop() === '{' ? '}' : ']';
  return out;
}

/** First balanced {...} span of a text (string-aware), or null. */
export function jsonBalancedPrefix(text: string): string | null {
  let depth = 0; let inString = false; let escaped = false; let started = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') inString = false; continue; }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{' || ch === '[') { depth += 1; started = true; } else if (ch === '}' || ch === ']') { depth -= 1; if (started && depth === 0) return text.slice(0, i + 1); }
  }
  return null;
}

/**
 * A stray `}` or `]` before a sibling key: `"width":2}},"groupId":…` closes the layer one brace early, so
 * `groupId` lands outside it. The parser reports the position of the key. The closer nearest that position is
 * removed, and only when exactly `,"key"` sits between the closer and the colon. Bounded; the count is returned.
 */
export function repairStrayClosers(text: string, maxRemovals = 40): { text: string; removed: number } | null {
  let current = text;
  let removed = 0;
  for (;;) {
    try {
      JSON.parse(current);
      return removed ? { text: current, removed } : null;
    } catch (error) {
      if (removed >= maxRemovals) return null;
      const match = (error instanceof Error ? error.message : '').match(/position (\d+)/);
      if (!match) return null;
      const pos = Number(match[1]);
      if (current[pos] !== ':') return null;
      let k = pos - 1;
      while (k >= 0 && current[k] !== '}' && current[k] !== ']') k -= 1;
      if (k < 0) return null;
      if (!/^\s*,\s*"[^"]*"\s*$/.test(current.slice(k + 1, pos))) return null;
      current = current.slice(0, k) + current.slice(k + 1);
      removed += 1;
    }
  }
}

export function parseStudioEditOptions(raw: string): { options: Record<string, any>; healed: boolean; strayClosers?: number } {
  const text = String(raw ?? '').trim();
  if (!text) return { options: {}, healed: false };
  try {
    const parsed = JSON.parse(text);
    if (isPlainObject(parsed)) return { options: parsed as Record<string, any>, healed: false };
  } catch { /* fall through to healing */ }
  const healedText = healOptionsJsonText(text);
  try {
    const parsed = JSON.parse(healedText);
    if (isPlainObject(parsed)) return { options: parsed as Record<string, any>, healed: true };
  } catch { /* fall through to prefix salvage */ }
  for (const candidate of [text, healedText]) {
    const stray = repairStrayClosers(candidate);
    if (!stray) continue;
    try {
      const parsed = JSON.parse(stray.text);
      if (isPlainObject(parsed)) return { options: parsed as Record<string, any>, healed: true, strayClosers: stray.removed };
    } catch { /* not repairable this way */ }
  }
  // Export (10), entry 3: the model stapled ',"expectedBeatCount":9' AFTER the
  // options object's closing brace ("Extra data"). The first balanced object
  // is the real payload — take it and drop the stapled tail.
  for (const candidate of [text, healedText]) {
    const prefix = jsonBalancedPrefix(candidate);
    if (prefix && prefix.length < candidate.length) {
      try {
        const parsed = JSON.parse(prefix);
        if (isPlainObject(parsed)) return { options: parsed as Record<string, any>, healed: true };
      } catch { /* genuinely unparseable */ }
    }
  }
  throw new Error('The film batch contained malformed JSON that could not be repaired automatically.');
}

/** Register core studioEdits & deterministic CodeMode layout/QA macros into the unified command registry. */
function registerCoreStudioCommands(): void {
  studioCommandRegistry.register({
    id: 'patchProject',
    title: 'Patch Project Settings',
    description: 'Update project-level format, brand kit, background, typography, or audio settings.',
    category: 'document',
    keywords: ['project', 'format', 'brand', 'background', 'audio', 'theme'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const next = applyStudioEdit(doc, { operation: 'patchProject', targetIds: args.targetIds ?? [], options: args.options ?? {} }, notes);
      return { doc: next, summary: 'Updated project settings.', notes: notes.length ? notes : undefined };
    },
  });

  studioCommandRegistry.register({
    id: 'patchBeat',
    title: 'Patch Beat Properties',
    description: 'Update beat duration, role, layout, camera, background override, or inline layers.',
    category: 'beat',
    keywords: ['beat', 'scene', 'duration', 'camera', 'transition'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const next = applyStudioEdit(doc, { operation: 'patchBeat', targetIds, options: args.options ?? {} }, notes);
      return { doc: next, summary: `Updated ${targetIds.length} beat(s).`, notes: notes.length ? notes : undefined };
    },
  });

  studioCommandRegistry.register({
    id: 'patchLayer',
    title: 'Patch Layer Properties',
    description: 'Update position, typography, paint, animation, or widget properties on one or more layers.',
    category: 'layer',
    keywords: ['layer', 'edit', 'style', 'position', 'text', 'color'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const next = applyStudioEdit(doc, { operation: 'patchLayer', targetIds, options: args.options ?? {} }, notes);
      return { doc: next, summary: `Updated ${targetIds.length} layer(s).`, notes: notes.length ? notes : undefined };
    },
  });

  studioCommandRegistry.register({
    id: 'addLayer',
    title: 'Add Layer to Beat',
    description: 'Create and insert a new schema-validated layer onto a destination beat or global stage.',
    category: 'layer',
    keywords: ['add', 'create', 'insert', 'layer', 'new'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const next = applyStudioEdit(doc, { operation: 'createLayer', targetIds, options: args.options ?? {} }, notes);
      return { doc: next, summary: `Added layer to ${targetIds[0] ?? 'beat'}.`, notes: notes.length ? notes : undefined };
    },
  });

  studioCommandRegistry.register({
    id: 'deleteLayer',
    title: 'Delete Layer',
    description: 'Remove one or more layers by persistent ID from their owning beat or global layers.',
    category: 'layer',
    keywords: ['delete', 'remove', 'layer'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const next = applyStudioEdit(doc, { operation: 'deleteLayer', targetIds, options: args.options ?? {} }, notes);
      return { doc: next, summary: `Deleted ${targetIds.length} layer(s).`, notes: notes.length ? notes : undefined };
    },
  });

  studioCommandRegistry.register({
    id: 'layoutRing',
    title: 'Arrange Layers in Ring',
    description: 'Deterministically arrange target layers on a circle or ellipse with optional depth scale and tangent rotation.',
    category: 'layout',
    keywords: ['ring', 'circle', 'orbit', 'ellipse', 'radial', 'layout', 'macro'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const options = args.options ?? {};
      const next = applyStudioEdit(doc, { operation: 'layoutRing', targetIds, options }, notes);
      return { doc: next, summary: notes[0] ?? 'Arranged layers in ring.', notes };
    },
  });

  studioCommandRegistry.register({
    id: 'layoutFan',
    title: 'Fan Layers Symmetrically',
    description: 'Deterministically fan 2-9 cards symmetrically with arc lift, tilt angle, and clean z-order.',
    category: 'layout',
    keywords: ['fan', 'cards', 'deck', 'tilt', 'arc', 'layout', 'macro'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const options = args.options ?? {};
      const next = applyStudioEdit(doc, { operation: 'layoutFan', targetIds, options }, notes);
      return { doc: next, summary: notes[0] ?? 'Fanned layers symmetrically.', notes };
    },
  });

  studioCommandRegistry.register({
    id: 'layoutBentoGrid',
    title: 'Arrange Bento Grid',
    description: 'Compute exact non-overlapping bento tile positions and widths inside the stage frame.',
    category: 'layout',
    keywords: ['bento', 'grid', 'tiles', 'columns', 'layout', 'macro'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const options = args.options ?? {};
      const next = applyStudioEdit(doc, { operation: 'layoutBentoGrid', targetIds, options }, notes);
      return { doc: next, summary: notes[0] ?? 'Arranged layers in bento grid.', notes };
    },
  });

  studioCommandRegistry.register({
    id: 'stampShotRecipe',
    title: 'Stamp Shot Recipe Preset',
    description: 'Stamp a 1-click choreographed demo sequence (frame + cursor choreography + labels) onto a beat. Re-stamping replaces the previous recipe.',
    category: 'beat',
    keywords: ['shot', 'recipe', 'preset', 'demo', 'cursor', 'choreography', 'hook', 'bento', 'tour', 'logo', 'clickthrough'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const options = args.options ?? {};
      const next = applyStudioEdit(doc, { operation: 'stampShotRecipe', targetIds, options }, notes);
      return { doc: next, summary: notes[0] ?? 'Stamped Shot Recipe preset.', notes };
    },
  });

  studioCommandRegistry.register({
    id: 'traceImageToVectors',
    title: 'Trace Image to Vectors',
    description: 'Run the client-side Vector Trace Engine v2 on a raster layer and insert grouped native vector layers above it (atomic, undoable).',
    category: 'layer',
    keywords: ['trace', 'vector', 'vectorize', 'image', 'raster', 'cel', 'logo', 'silhouette', 'outline'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const next = applyStudioEdit(doc, { operation: 'traceImageToVectors', targetIds, options: args.options ?? {} }, notes);
      return { doc: next, summary: `Traced ${targetIds[0] ?? 'raster'} into vector layer(s).`, notes: notes.length ? notes : undefined };
    },
  });

  studioCommandRegistry.register({
    id: 'liftVectorsToSheet3d',
    title: 'Lift Vectors to Sheet3D Relief',
    description: 'Lift 1-16 vector layers into Sheet3D relief model3d layers placed above their sources on the same beat. Sources are hidden, never deleted.',
    category: 'layer',
    keywords: ['vector', 'sheet3d', 'relief', 'lift', 'extrude', '3d', 'trace'],
    aiCallable: true,
    execute: (doc, args) => {
      const notes: string[] = [];
      const targetIds = args.targetIds ?? [];
      const next = applyStudioEdit(doc, { operation: 'liftVectorsToSheet3d', targetIds, options: args.options ?? {} }, notes);
      return { doc: next, summary: notes[0] ?? 'Lifted vectors to Sheet3D relief.', notes };
    },
  });

  studioCommandRegistry.register({
    id: 'inspectLayer',
    title: 'Inspect Layer',
    description: 'Read-only layer summary: kind/assembly, part ids, keyframe channels, and real CustomGlb node + clip names from the uploaded model.',
    category: 'qa',
    keywords: ['inspect', 'layer', 'glb', 'nodes', 'clips'],
    aiCallable: true,
    execute: (doc, args) => {
      const layerId = (typeof args.options?.layerId === 'string' && args.options.layerId.trim()) || args.targetIds?.[0];
      if (!layerId) throw new Error('Supply a layerId to inspectLayer.');
      const beat = doc.beats.find((item) => item.layers.some((layer) => layer.id === layerId));
      const layer = beat?.layers.find((item) => item.id === layerId)
        ?? (doc.globalLayers ?? []).find((item) => item.id === layerId);
      if (!layer) throw new Error(`Layer ${layerId} does not exist.`);
      const summary = inspectLayerSummary(layer, beat?.id);
      const summaryText = `inspectLayer(${layerId}): ${JSON.stringify(summary)}`;
      return { doc, summary: summaryText, telemetry: summary, notes: [summaryText] };
    },
  });

  studioCommandRegistry.register({
    id: 'measureBeatTelemetry',
    title: 'Measure Beat Telemetry',
    description: 'Inspect beat bounding boxes, stage bounds, overlapping pairs, and WCAG text contrast without mutating the document.',
    category: 'qa',
    keywords: ['measure', 'telemetry', 'inspect', 'contrast', 'wcag', 'overlap', 'qa'],
    aiCallable: true,
    execute: (doc, args) => {
      const beatId =
        (typeof args.options?.beatId === 'string' && args.options.beatId.trim()) ||
        args.targetIds?.[0] ||
        doc.beats[0]?.id;
      if (!beatId) throw new Error('Supply a beatId to measureBeatTelemetry.');
      const report = measureBeatTelemetry(doc, beatId);
      const outsideStageCount = report.boxes.filter((b) => b.outsideStage).length;
      const summary = `Measured ${report.beatId}: ${report.layerCount} layers, ${outsideStageCount} off stage, ${report.overlappingPairs.length} overlaps, ${report.contrastWarnings.length} contrast warnings.`;
      return {
        doc,
        summary,
        telemetry: report as unknown as Record<string, unknown>,
        notes: [summary],
      };
    },
  });
}

registerCoreStudioCommands();
