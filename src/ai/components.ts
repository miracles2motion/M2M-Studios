import { auditDocAssets, type ProjectAssetLibrary } from '../assets/projectAssetLibrary';
import { stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { layerAuthoringBounds } from '../types/layerBounds';

/**
 * Phase 10 — reusable composition components. A component definition is a
 * saved layer group (positions relative to the group's anchor). Instancing
 * stamps deep-copied layers tagged with componentId/componentSourceId, so a
 * later `replaceComponent` propagates the new artwork to every instance
 * non-destructively (ids stay stable; per-instance transform on the anchor —
 * x/y/widthPct of the first stamped layer — is preserved).
 */

export interface ComponentDefinition {
  id: string;
  name: string;
  layers: StageLayer[];
  updatedAt: number;
}

export function defineComponentFromGroup(doc: MotionDoc, beatId: string, groupId: string, componentId: string, name: string): ComponentDefinition {
  const beat = doc.beats.find((b) => b.id === beatId);
  if (!beat) throw new Error(`Beat ${beatId} does not exist.`);
  const members = beat.layers.filter((layer) => layer.groupId === groupId);
  if (!members.length) throw new Error(`No layer group "${groupId}" on beat ${beatId}. Group layers first, then save the group as a component.`);
  const anchor = members.reduce((best, layer) => (layer.z < best.z ? layer : best), members[0]);
  const layers = members.map((layer) => {
    const copy = structuredClone(layer);
    copy.x = layer.x - anchor.x;
    copy.y = layer.y - anchor.y;
    copy.parentLayerId = undefined;
    copy.pathMotion = undefined;
    return stageLayerSchema.parse(copy);
  });
  return { id: componentId, name: name || groupId, layers, updatedAt: Date.now() };
}

/** Stamp a component onto a beat at (x, y). Returns the new layers (stable ids). */
export function stampComponent(beatId: string, def: ComponentDefinition, at: { x?: number; y?: number; scale?: number } = {}): StageLayer[] {
  const x = at.x ?? 50;
  const y = at.y ?? 50;
  const scale = at.scale ?? 1;
  return def.layers.map((layer) => {
    const bounds = layerAuthoringBounds(layer);
    return stageLayerSchema.parse({
      ...structuredClone(layer),
      id: `${beatId}-cmp-${def.id}-${layer.id.replace(/^[^-]+-/, '')}`,
      x: Math.min(bounds.xMax, Math.max(bounds.xMin, x + layer.x * scale)),
      y: Math.min(bounds.yMax, Math.max(bounds.yMin, y + layer.y * scale)),
      widthPct: Math.min(bounds.widthMax, Math.max(0.5, layer.widthPct * scale)),
      groupId: `cmp:${def.id}`,
      componentId: def.id,
      componentSourceId: layer.id,
    });
  });
}

/** Replace a component's artwork everywhere, preserving each instance's anchor transform. */
export function replaceComponentEverywhere(doc: MotionDoc, def: ComponentDefinition): MotionDoc {
  const next = structuredClone(doc);
  for (const beat of next.beats) {
    const instances = beat.layers.filter((layer) => layer.componentId === def.id);
    if (!instances.length) continue;
    // Instance anchor = first stamped layer of the definition's first source layer.
    const anchorSource = def.layers[0];
    const kept: StageLayer[] = [];
    const seen = new Set<string>();
    for (const layer of instances) {
      if (layer.componentSourceId === anchorSource?.id && !seen.has(layer.id)) {
        seen.add(layer.id);
        const origin = { x: layer.x - (anchorSource?.x ?? 0), y: layer.y - (anchorSource?.y ?? 0) };
        kept.push(...stampComponentPreserving(beat.id, def, layer.id, origin));
      }
    }
    beat.layers = [...beat.layers.filter((layer) => layer.componentId !== def.id), ...kept];
  }
  next.componentDefinitions = [...(next.componentDefinitions ?? []).filter((c) => c.id !== def.id), def];
  return next;
}

function stampComponentPreserving(beatId: string, def: ComponentDefinition, anchorLayerId: string, origin: { x: number; y: number }): StageLayer[] {
  return def.layers.map((layer, index) => stageLayerSchema.parse({
    ...structuredClone(layer),
    id: index === 0 ? anchorLayerId : `${beatId}-cmp-${def.id}-${layer.id.replace(/^[^-]+-/, '')}`,
    x: origin.x + layer.x,
    y: origin.y + layer.y,
    groupId: `cmp:${def.id}`,
    componentId: def.id,
    componentSourceId: layer.id,
  }));
}

/**
 * Media & rig preflight: everything an export/render depends on, checked
 * before work starts. Missing assets produce explicit repair guidance —
 * never silent substitution.
 */
export interface PreflightIssue { code: string; message: string; beatId?: string; layerId?: string }

export function preflightDoc(doc: MotionDoc, assetLibrary?: ProjectAssetLibrary): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  const rigIds = new Set([...(doc.rigDefinitions ?? []).map((r) => r.id)]);
  // Built-in rig ids are resolved from code at render; only custom rigs must persist.
  const builtinRigIds = new Set(['soft-character', 'desk-lamp', 'robot-arm', 'quadruped', 'gloss-tile', 'gloss-coin', 'gloss-card', 'phone-hero', 'jelly-stack']);
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.kind === 'rig_anchor' && layer.rig?.rigId && !builtinRigIds.has(layer.rig.rigId) && !rigIds.has(layer.rig.rigId)) {
        issues.push({ code: 'missing-rig', message: `Layer "${layer.name}" references rig "${layer.rig.rigId}", which is not defined in this project. Re-define it with defineRig or remove the layer.`, beatId: beat.id, layerId: layer.id });
      }
      if (layer.kind === 'model3d' && layer.assembly3d === 'CustomGlb' && !layer.glbDataUrl) {
        issues.push({ code: 'missing-glb', message: `Layer "${layer.name}" is a custom GLB slot with no model uploaded. Upload a .glb or replace the layer.`, beatId: beat.id, layerId: layer.id });
      }
      if (layer.kind === 'logo' && !layer.logoDataUrl && !doc.brandKit?.customLogoDataUrl) {
        issues.push({ code: 'missing-logo', message: `Layer "${layer.name}" is an image/logo slot with no image. Upload an image or remove the layer.`, beatId: beat.id, layerId: layer.id });
      }
      if (layer.componentId && !(doc.componentDefinitions ?? []).some((c) => c.id === layer.componentId)) {
        issues.push({ code: 'missing-component', message: `Layer "${layer.name}" belongs to component "${layer.componentId}", whose definition is missing. Re-save the component or ungroup the layers.`, beatId: beat.id, layerId: layer.id });
      }
    }
    if (beat.camera?.focusAnchorA && !beat.layers.some((l) => l.id === beat.camera.focusAnchorA)) issues.push({ code: 'missing-focus-anchor', message: `Beat "${beat.displayName || beat.id}" rack-focus anchor A no longer exists; focus stays at the beat default.`, beatId: beat.id });
    if (beat.camera?.focusAnchorB && !beat.layers.some((l) => l.id === beat.camera.focusAnchorB)) issues.push({ code: 'missing-focus-anchor', message: `Beat "${beat.displayName || beat.id}" rack-focus anchor B no longer exists; focus stays at the beat default.`, beatId: beat.id });
  }
  if (assetLibrary) issues.push(...assetPreflightIssues(doc, assetLibrary));
  return issues;
}

/**
 * Blueprint R7 preflight. A reference the library does not know needs a repair; a trashed asset still in use is a
 * warning; an unused active asset is informational only. These are reported, not blocking, like the rest of preflight.
 */
export function assetPreflightIssues(doc: MotionDoc, library: ProjectAssetLibrary): PreflightIssue[] {
  const audit = auditDocAssets(doc, library);
  const out: PreflightIssue[] = [];
  for (const ref of audit.unknownReferences) {
    const where = ref.scope === 'layer' ? `layer \"${ref.layerId}\"` : 'project brand kit';
    out.push({ code: 'asset-unknown', message: `The ${ref.kind} in ${where} (${ref.field}) is not in the project asset library. Re-upload it so it is recorded and can be restored.`, beatId: ref.beatId, layerId: ref.layerId });
  }
  for (const id of audit.trashedReferencedAssetIds) {
    out.push({ code: 'asset-trashed-in-use', message: `Asset \"${id}\" is in the trash but the film still uses it. Restore it before export.` });
  }
  for (const id of audit.unusedAssetIds) {
    out.push({ code: 'asset-unused', message: `Asset \"${id}\" is active but not used by this film. Archive it or leave it for a later beat.` });
  }
  return out;
}
