/**
 * Pack v1 `assetRef` hydration (v0.14.22) — the pure, renderer-agnostic core.
 *
 * `hydrateAssetRef(layer, registry, ctx)` deep-clones a Pack asset and merges
 * the layer's beat overrides into NATIVE layer fields (parts3d, char3dRig,
 * parametricScript3d, …) so Stage/Export/hosts downstream see ordinary
 * layers and cannot disagree. It never mutates Pack storage or the input
 * layer. Unresolved refs (pack not installed / asset absent) return `null`
 * — the caller renders a Smart Placeholder (PR 2 hosts) instead of failing.
 *
 * Colour discipline (§2.5): `pinned` slots keep their authored hex forever;
 * `paletteToken` slots (`{{palette.*}}`) resolve against the caller-supplied
 * beat token map and stay token strings when no map is provided (hosts that
 * cannot resolve them leave the part colour untouched).
 */
import {
  parsePackAssetRef,
  type AssetDefinition,
  type Char3dAsset,
  type CutoutAsset,
  type Group3dAsset,
  type PackManifest,
  type Prop3dAsset,
} from '../types/packSchema';
import {
  DEFAULT_MATERIAL3D_PRESET,
  group3dPartSchema,
  stageLayerSchema,
  type Group3DPart,
  type PackDependency,
  type StageLayer,
} from '../types/motionDoc';

export type PackRegistry = ReadonlyMap<string, PackManifest>;

export function createPackRegistry(packs: Iterable<PackManifest>): Map<string, PackManifest> {
  const registry = new Map<string, PackManifest>();
  for (const pack of packs) registry.set(pack.id, pack);
  return registry;
}

export interface HydrationContext {
  /** Resolved `{{palette.*}}` tokens for the active beat ground (key = token name without braces). */
  paletteTokens?: Record<string, string>;
  /** `.zip` binary payloads for the resolved pack (relativePath → data URL). */
  packBinaries?: Record<string, string>;
}

export interface HydrationResult {
  /** The carrier layer rewritten to native fields (assetRef stripped). */
  layer: StageLayer;
  /** Extra native layers materialized beside the carrier (vector/component/environment backdrops). */
  extraLayers: StageLayer[];
  /** Environment background record for the host to apply as a beat override. */
  background?: Record<string, unknown>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Declared dependencies (doc-level + any assetRef packs) not in the registry. */
export function missingPackDependencies(
  doc: { packDependencies?: PackDependency[]; beats: Array<{ layers: StageLayer[] }> },
  registry: PackRegistry,
): PackDependency[] {
  const missing = new Map<string, PackDependency>();
  const consider = (packId: string, minRevision?: number, packName?: string) => {
    const installed = registry.get(packId);
    if (!installed || (minRevision !== undefined && installed.revision < minRevision)) {
      if (!missing.has(packId)) missing.set(packId, { packId, minRevision, packName });
    }
  };
  for (const dep of doc.packDependencies ?? []) consider(dep.packId, dep.minRevision, dep.packName);
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.assetRef) {
        const parsed = parsePackAssetRef(layer.assetRef);
        if (parsed) consider(parsed.packId);
      }
    }
  }
  return [...missing.values()];
}

/** True when a layer references an asset that cannot currently hydrate. */
export function layerNeedsPlaceholder(layer: StageLayer, registry: PackRegistry): boolean {
  if (!layer.assetRef) return false;
  return resolveAsset(layer.assetRef, registry) === null;
}

export function resolveAsset(ref: string, registry: PackRegistry): { pack: PackManifest; asset: AssetDefinition } | null {
  const parsed = parsePackAssetRef(ref);
  if (!parsed) return null;
  const pack = registry.get(parsed.packId);
  if (!pack) return null;
  const asset = pack.assets.find((a) => a.kind === parsed.kind && a.id === parsed.assetId);
  return asset ? { pack, asset } : null;
}

/** FNV-1a hash over the variant-relevant inputs — the GPU pooling cache key (§5.2). */
export function surfaceVariantHash(ref: string, revision: number, overrides: StageLayer['assetOverrides']): string {
  const material = JSON.stringify({
    ref,
    revision,
    surfaceVariants: overrides?.surfaceVariants ?? null,
    colorSlots: overrides?.colorSlots ?? null,
    accessories: overrides?.accessories ?? null,
    pose: overrides?.pose ?? null,
    pivots: overrides?.pivots ?? null,
    paramValues: overrides?.paramValues ?? null,
    expression: overrides?.expression ?? null,
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < material.length; i++) {
    hash ^= material.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Project-level GPU cache key: `(assetRef, revision, variantHash)`. */
export function assetInjectionKey(ref: string, revision: number, overrides: StageLayer['assetOverrides']): string {
  return `${ref}@r${revision}#${surfaceVariantHash(ref, revision, overrides)}`;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const TOKEN_RE = /^\{\{palette\.([a-zA-Z0-9_-]+)\}\}$/;

function resolveSlotValue(slot: { mode: string; value: string }, overrideHex: string | undefined, ctx: HydrationContext): string | null {
  if (overrideHex && HEX_RE.test(overrideHex)) return overrideHex;
  if (slot.mode === 'pinned') return HEX_RE.test(slot.value) ? slot.value : null;
  const token = TOKEN_RE.exec(slot.value.trim());
  if (!token) return HEX_RE.test(slot.value) ? slot.value : null;
  const resolved = ctx.paletteTokens?.[token[1]];
  return resolved && HEX_RE.test(resolved) ? resolved : null;
}

function descendantPartIds(parts: Group3DPart[], rootIds: string[]): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const part of parts) {
    if (part.parentPartId) {
      const list = childrenByParent.get(part.parentPartId) ?? [];
      list.push(part.id);
      childrenByParent.set(part.parentPartId, list);
    }
  }
  const removed = new Set<string>();
  const queue = [...rootIds];
  while (queue.length > 0) {
    const id = queue.pop() as string;
    if (removed.has(id)) continue;
    removed.add(id);
    for (const child of childrenByParent.get(id) ?? []) queue.push(child);
  }
  return removed;
}

type MutablePart = Group3DPart & Record<string, unknown>;

function applyPartOverrides(parts: MutablePart[], layer: StageLayer): void {
  const overrides = layer.assetOverrides;
  const partOverrides = overrides?.partOverrides;
  if (!partOverrides) return;
  for (const part of parts) {
    const po = partOverrides[part.id];
    if (!po) continue;
    if (po.fillHex) part.primitiveColor = po.fillHex;
    if (po.opacity !== undefined) part.opacity = po.opacity;
    if (po.x !== undefined || po.y !== undefined) {
      const pos = (Array.isArray(part.position) ? [...part.position] : [0, 0, 0]) as number[];
      if (po.x !== undefined) pos[0] = pos[0] + po.x;
      if (po.y !== undefined) pos[1] = pos[1] + po.y;
      part.position = pos as [number, number, number];
    }
    if (po.rotationDeg !== undefined) {
      const rot = (Array.isArray(part.rotation) ? [...part.rotation] : [0, 0, 0]) as number[];
      rot[2] = rot[2] + po.rotationDeg;
      part.rotation = rot as [number, number, number];
    }
    if (po.scale !== undefined) {
      const scl = (Array.isArray(part.scale) ? [...part.scale] : [1, 1, 1]) as number[];
      part.scale = [scl[0] * po.scale, scl[1] * po.scale, scl[2] * po.scale] as [number, number, number];
    }
  }
}

/** Materialize a group3d asset (+overrides) into native parts. Shared by group3d/prop3d/environment. */
function materializeGroup3dParts(asset: Group3dAsset | Prop3dAsset, overrides: StageLayer['assetOverrides'], ctx: HydrationContext): Group3DPart[] {
  let parts: Group3DPart[];
  if (asset.kind === 'group3d') {
    parts = clone(asset.parts3d);
  } else {
    const rawParts = (asset.group3dPayload?.parts3d as unknown[] | undefined) ?? [];
    parts = rawParts
      .map((p) => group3dPartSchema.safeParse(p))
      .filter((r) => r.success)
      .map((r) => clone(r.data));
  }
  const mutable = parts as MutablePart[];
  const byId = new Map(mutable.map((p) => [p.id, p]));

  // Color slots (pinned vs paletteToken) onto target parts.
  for (const slot of asset.colorSlots ?? []) {
    const hex = resolveSlotValue(slot, overrides?.colorSlots?.[slot.slotId], ctx);
    if (!hex) continue;
    for (const partId of slot.targetPartIds ?? []) {
      const part = byId.get(partId);
      if (part) part.primitiveColor = hex;
    }
  }

  // Surface variants onto their target parts.
  if (asset.kind === 'group3d') {
    for (const group of asset.surfaceVariants ?? []) {
      const variantName = overrides?.surfaceVariants?.[group.variantGroupId] ?? group.defaultVariant;
      const variant = group.variants[variantName];
      const part = byId.get(group.targetPartId);
      if (!variant || !part) continue;
      const surfaceMap: Record<string, unknown> = { resolution: variant.resolution };
      if (variant.albedoSvg) surfaceMap.albedoSvg = variant.albedoSvg;
      if (variant.alphaSvg) surfaceMap.alphaSvg = variant.alphaSvg;
      if (variant.roughnessSvg) surfaceMap.roughnessSvg = variant.roughnessSvg;
      if (variant.bumpSvg) surfaceMap.bumpSvg = variant.bumpSvg;
      if (variant.emissiveSvg) surfaceMap.emissiveSvg = variant.emissiveSvg;
      part.surfaceMap = surfaceMap as never;
    }
  }

  // Pose preset pivots, then explicit pivot overrides (explicit wins).
  if (asset.kind === 'group3d' && overrides?.pose) {
    const preset = (asset.posePresets ?? []).find((p) => p.poseId === overrides.pose);
    if (preset) {
      for (const [partId, pivot] of Object.entries(preset.pivots)) {
        const part = byId.get(partId);
        if (!part) continue;
        if (pivot.rotation) part.rotation = [...pivot.rotation] as [number, number, number];
        if (pivot.positionOffset) {
          const pos = (Array.isArray(part.position) ? [...part.position] : [0, 0, 0]) as number[];
          part.position = [pos[0] + pivot.positionOffset[0], pos[1] + pivot.positionOffset[1], pos[2] + pivot.positionOffset[2]] as [number, number, number];
        }
      }
    }
  }
  if (overrides?.pivots) {
    for (const [partId, tuple] of Object.entries(overrides.pivots)) {
      const part = byId.get(partId);
      if (part) part.rotation = [...tuple] as [number, number, number];
    }
  }

  applyPartOverrides(mutable, { assetOverrides: overrides } as StageLayer);

  // Accessory pruning (root parts + their whole parentPartId sub-tree).
  if (asset.kind === 'group3d' && (asset.accessoryToggles ?? []).length > 0) {
    const removed = new Set<string>();
    for (const toggle of asset.accessoryToggles ?? []) {
      const visible = overrides?.accessories?.[toggle.accessoryId] ?? toggle.defaultVisible;
      if (!visible) for (const id of descendantPartIds(mutable, toggle.rootPartIds)) removed.add(id);
    }
    if (removed.size > 0) {
      return mutable.filter((p) => !removed.has(p.id)) as Group3DPart[];
    }
  }
  return mutable as Group3DPart[];
}

const CHAR3D_SLOT_FIELDS: Record<string, string> = {
  skinColor: 'skinColor',
  hairColor: 'hairColorHex',
  coatColor: 'coatColorHex',
  shirtColor: 'shirtColorHex',
  pantsColor: 'pantsColorHex',
  bootColor: 'bootColorHex',
  trimColor: 'trimColorHex',
};

function materializeChar3dCarrier(carrier: StageLayer, asset: Char3dAsset, ctx: HydrationContext, overrides: StageLayer['assetOverrides']): StageLayer {
  carrier.kind = 'rig_anchor';
  const rig = clone(asset.rig);
  // Color slots: pinned rig colors win over palette tokens; explicit
  // overrides.colorSlots always win. Known skin/garment slots map onto rig fields.
  for (const slot of asset.colorSlots ?? []) {
    const hex = resolveSlotValue(slot, overrides?.colorSlots?.[slot.slotId], ctx);
    if (!hex) continue;
    const rigField = CHAR3D_SLOT_FIELDS[slot.slotId];
    if (rigField === 'skinColor') {
      carrier.faceRig = { ...(carrier.faceRig ?? {}), skinColor: hex } as StageLayer['faceRig'];
    } else if (rigField === 'hairColorHex') {
      rig.hair = { ...rig.hair, colorHex: hex };
    } else if (rigField) {
      rig.outfit = { ...rig.outfit, [rigField]: hex };
    }
  }
  if (overrides?.locomotion) rig.locomotion = clone(overrides.locomotion);
  carrier.char3dRig = rig;
  const face = clone(asset.face ?? carrier.faceRig) as StageLayer['faceRig'];
  if (face) {
    if (overrides?.wordTimings) face.wordTimings = clone(overrides.wordTimings);
    if (overrides?.expression) face.defaultExpression = overrides.expression;
    carrier.faceRig = face;
  }
  return carrier;
}

function materializeCutoutCarrier(carrier: StageLayer, asset: CutoutAsset, overrides: StageLayer['assetOverrides']): StageLayer {
  carrier.kind = 'rig_anchor';
  carrier.cutoutRig = clone(asset.rig);
  const face = clone(asset.face ?? carrier.faceRig) as StageLayer['faceRig'];
  if (face) {
    if (overrides?.wordTimings) face.wordTimings = clone(overrides.wordTimings);
    if (overrides?.expression) face.defaultExpression = overrides.expression;
    carrier.faceRig = face;
  }
  return carrier;
}

/**
 * Substitute a `prop3d` parametric script exactly as hydration does
 * (`{{param}}` → number, `{{slotId}}` → resolved hex). Exported for the
 * Phase 2 Prop Studio Pre-Flight indicator so the checked script is the
 * same string the renderer will compile.
 */
export function substitutePropScript(asset: Prop3dAsset, overrides: StageLayer['assetOverrides'], ctx: HydrationContext): string {
  let script = asset.parametricScript ?? '';
  const values = overrides?.paramValues ?? {};
  for (const param of asset.exposedParams ?? []) {
    const value = values[param.name] ?? param.defaultValue;
    script = script.split(`{{${param.name}}}`).join(String(value));
  }
  for (const slot of asset.colorSlots ?? []) {
    const hex = resolveSlotValue(slot, overrides?.colorSlots?.[slot.slotId], ctx);
    if (hex) script = script.split(`{{${slot.slotId}}}`).join(hex);
  }
  return script;
}

/**
 * v0.14.29 §2: `stageLayerSchema` stamps `material3d: 'pixarSoftClay'` on
 * every parsed layer, so a naive `if (!carrier.material3d)` guard meant a
 * pack's authored material NEVER applied. The pack material wins unless
 * the beat explicitly pinned a NON-default material.
 */
function applyPackMaterial(carrier: StageLayer, packMaterial: string | undefined): void {
  if (!packMaterial) return;
  if (!carrier.material3d || carrier.material3d === DEFAULT_MATERIAL3D_PRESET) {
    carrier.material3d = packMaterial as StageLayer['material3d'];
  }
}

function materializeExtraLayers(carrier: StageLayer, rawLayers: unknown[], overrides: StageLayer['assetOverrides']): StageLayer[] {
  const out: StageLayer[] = [];
  // v0.14.29 §2: asset layers are authored in a 0–100 frame centred on
  // (50, 50); anchor the expansion at the carrier's (x, y, z) so moving the
  // carrier in the film moves the whole component (a (50,50) carrier is a
  // no-op offset, preserving every pre-existing flagship placement).
  const dx = (typeof carrier.x === 'number' ? carrier.x : 50) - 50;
  const dy = (typeof carrier.y === 'number' ? carrier.y : 50) - 50;
  const dz = typeof carrier.z === 'number' ? carrier.z : 0;
  rawLayers.forEach((raw, index) => {
    const parsed = stageLayerSchema.safeParse(clone(raw));
    if (!parsed.success) return;
    const layer = parsed.data as StageLayer;
    const sourceId = typeof (raw as { id?: unknown }).id === 'string' ? (raw as { id: string }).id : `part-${index + 1}`;
    layer.id = `${carrier.id}-${sourceId}`;
    layer.groupId = carrier.id;
    layer.x = layer.x + dx;
    layer.y = layer.y + dy;
    layer.z = (layer.z ?? 0) + dz;
    // Slot text substitution: slot name matches layer id tail, widgetTitle, or name.
    const slotValue = overrides?.slots?.[sourceId] ?? overrides?.slots?.[layer.name ?? ''] ?? overrides?.slots?.[carrier.id];
    if (slotValue !== undefined && typeof (layer as { text?: unknown }).text === 'string') {
      (layer as { text?: unknown }).text = slotValue;
    }
    const po = overrides?.partOverrides?.[sourceId];
    if (po) {
      if (po.x !== undefined) layer.x = layer.x + po.x;
      if (po.y !== undefined) layer.y = layer.y + po.y;
      if (po.scale !== undefined) layer.widthPct = layer.widthPct * po.scale;
      if (po.opacity !== undefined) layer.opacity = po.opacity;
      if (po.rotationDeg !== undefined) layer.rotationDeg = (layer.rotationDeg ?? 0) + po.rotationDeg;
      if (po.vectorTrimEnd !== undefined) (layer as { vectorTrimEnd?: number }).vectorTrimEnd = po.vectorTrimEnd;
      if (po.fillHex) (layer as { customColor?: string }).customColor = po.fillHex;
    }
    out.push(layer);
  });
  return out;
}

/**
 * Hydrate one layer's `assetRef` against the installed-pack registry.
 * Returns null when the pack/asset is missing (render a Smart Placeholder).
 * The result layer carries NO assetRef — it is a plain native layer whose
 * parts/rig/script were cloned from Pack storage; per-beat edits to it never
 * write back into the Pack.
 */
export function hydrateAssetRef(layer: StageLayer, registry: PackRegistry, ctx: HydrationContext = {}): HydrationResult | null {
  if (!layer.assetRef) return null;
  const resolved = resolveAsset(layer.assetRef, registry);
  if (!resolved) return null;
  const { asset } = resolved;
  const overrides = layer.assetOverrides;
  const carrier = clone(layer) as StageLayer;
  delete carrier.assetRef;
  delete carrier.assetOverrides;

  switch (asset.kind) {
    case 'group3d': {
      carrier.kind = 'model3d';
      carrier.assembly3d = 'Group3D';
      carrier.parts3d = materializeGroup3dParts(asset, overrides, ctx);
      applyPackMaterial(carrier, asset.defaultMaterial3d);
      if (overrides?.explodeProgress !== undefined) carrier.explodeProgress = overrides.explodeProgress;
      return { layer: carrier, extraLayers: [] };
    }
    case 'prop3d': {
      carrier.kind = 'model3d';
      if (asset.sourceKind === 'parametricScript') {
        carrier.assembly3d = 'ParametricScript3D';
        carrier.parametricScript3d = substitutePropScript(asset, overrides, ctx);
        applyPackMaterial(carrier, asset.material3d);
      } else if (asset.sourceKind === 'group3d') {
        carrier.assembly3d = 'Group3D';
        carrier.parts3d = materializeGroup3dParts(asset, overrides, ctx);
        applyPackMaterial(carrier, asset.material3d);
        if (overrides?.explodeProgress !== undefined) carrier.explodeProgress = overrides.explodeProgress;
      } else {
        carrier.assembly3d = 'CustomGlb';
        applyPackMaterial(carrier, asset.material3d);
        if (asset.gltfHeroRig) carrier.gltfHeroRig = clone(asset.gltfHeroRig);
        // glbDataUrl resolves from the Pack `.zip` binaries (v0.14.23);
        // without a payload the layer renders as an empty CustomGlb (placeholder-safe).
        const glbUrl = asset.glbRelativePath ? ctx.packBinaries?.[asset.glbRelativePath] : undefined;
        if (glbUrl) carrier.glbDataUrl = glbUrl;
      }
      return { layer: carrier, extraLayers: [] };
    }
    case 'char3d':
      return { layer: materializeChar3dCarrier(carrier, asset, ctx, overrides), extraLayers: [] };
    case 'cutout':
      return { layer: materializeCutoutCarrier(carrier, asset, overrides), extraLayers: [] };
    case 'vector':
    case 'component': {
      const extras = materializeExtraLayers(carrier, asset.layers, overrides);
      // Carrier becomes an invisible group anchor; extras carry the pixels.
      carrier.opacity = 0;
      const carrierOpacity = overrides?.partOverrides?.[carrier.id]?.opacity;
      if (carrierOpacity !== undefined) carrier.opacity = carrierOpacity;
      return { layer: carrier, extraLayers: extras };
    }
    case 'environment': {
      const containerAsset = asset as unknown as Group3dAsset;
      void containerAsset;
      if (asset.setGroup3dParts && asset.setGroup3dParts.length > 0) {
        carrier.kind = 'model3d';
        carrier.assembly3d = 'Group3D';
        const pseudo: Group3dAsset = {
          ...(asset as unknown as Group3dAsset),
          kind: 'group3d',
          parts3d: asset.setGroup3dParts,
          surfaceVariants: [],
          accessoryToggles: [],
          exposedPivots: [],
          posePresets: [],
        };
        carrier.parts3d = materializeGroup3dParts(pseudo, overrides, ctx);
        applyPackMaterial(
          carrier,
          (asset as unknown as { defaultMaterial3d?: string }).defaultMaterial3d
            ?? (asset as unknown as { material3d?: string }).material3d,
        );
      }
      const extras = asset.backdropLayers ? materializeExtraLayers(carrier, asset.backdropLayers, overrides) : [];
      return { layer: carrier, extraLayers: extras, background: asset.background ? clone(asset.background) : undefined };
    }
    default:
      return null;
  }
}

export interface OutdatedPackPin {
  packId: string;
  packName?: string;
  /** The pin currently declared by the project. */
  minRevision: number;
  /** The newer revision now installed in the library. */
  installedRevision: number;
}

/**
 * Phase 2 PR 2 (v0.14.25): declared `minRevision` pins that lag the
 * installed pack revision. Non-destructive sync candidates — the editor
 * offers to raise the pins; hydration itself never requires it (only
 * missing/too-old installs fall back to placeholders).
 */
export function outdatedPackPins(
  doc: { packDependencies?: PackDependency[] },
  registry: PackRegistry,
): OutdatedPackPin[] {
  const pins: OutdatedPackPin[] = [];
  for (const dep of doc.packDependencies ?? []) {
    if (dep.minRevision === undefined) continue;
    const installed = registry.get(dep.packId);
    if (installed && installed.revision > dep.minRevision) {
      pins.push({ packId: dep.packId, packName: dep.packName, minRevision: dep.minRevision, installedRevision: installed.revision });
    }
  }
  return pins;
}

/** All layers in a doc that reference a given pack (for the sync banner). */
export function layersReferencingPack(doc: { beats: Array<{ layers: StageLayer[] }> }, packId: string): StageLayer[] {
  const refs: StageLayer[] = [];
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      const parsed = layer.assetRef ? parsePackAssetRef(layer.assetRef) : null;
      if (parsed && parsed.packId === packId) refs.push(layer);
    }
  }
  return refs;
}
