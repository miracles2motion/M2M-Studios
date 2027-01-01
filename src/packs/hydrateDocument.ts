/**
 * Pack v1 document hydration + Smart Placeholders (v0.14.23).
 *
 * `hydrateDocumentPacks(doc, registry)` is the single pure pass both render
 * hosts apply before drawing: every `assetRef` layer is replaced by its
 * hydrated native layer(s), and every UNRESOLVED ref (pack not installed,
 * revision too old, asset absent) becomes a deterministic **Smart
 * Placeholder** — a hash-coloured box plus a `[missing pack]` label naming
 * the exact `<packId>/<kind>/<assetId>` ref — instead of an import/render
 * failure. Graceful standalone import: a film referencing a missing pack
 * still opens, plays and exports.
 *
 * Fast path: documents without any `assetRef` return the SAME object
 * reference (zero behavior/perf change for every pre-Pack project).
 * Determinism: placeholder colour derives from an FNV-1a hash of the ref;
 * no `Math.random`, no clocks — Stage/Export produce identical pixels.
 */
import type { MotionDoc, StageLayer } from '../types/motionDoc';
import { stageLayerSchema } from '../types/motionDoc';
import { parsePackAssetRef, type PackManifest } from '../types/packSchema';
import {
  hydrateAssetRef,
  type HydrationContext,
  type PackRegistry,
} from './hydrateAssetRef';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** FNV-1a (same family as `surfaceVariantHash`) → unsigned 32-bit int. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const channel = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

/** Deterministic placeholder colour for a ref (stable across hosts/runs). */
export function placeholderColorForRef(ref: string): string {
  return hslToHex(fnv1a(ref) % 360, 0.62, 0.52);
}

/** `{{palette.*}}` token map derived from the document brand kit (§5.2). */
export function brandKitPaletteTokens(doc: MotionDoc): Record<string, string> {
  const kit = doc.brandKit;
  const tokens: Record<string, string> = {
    accent: kit.accent,
    secondary: kit.secondary,
    ink: kit.inkDark,
    inkDark: kit.inkDark,
    inkLight: kit.inkLight,
    surface: kit.paperWarm,
    paperWarm: kit.paperWarm,
    warning: kit.warningAmber,
    warningAmber: kit.warningAmber,
  };
  return tokens;
}

/** Strip every asset/rig payload a placeholder must never try to build. */
function stripAssetPayload(layer: StageLayer): StageLayer {
  const clean = clone(layer) as Record<string, unknown>;
  for (const key of [
    'assetRef', 'assetOverrides', 'char3dRig', 'cutoutRig', 'rig', 'faceRig',
    'parts3d', 'assembly3d', 'parametricScript3d', 'glbDataUrl', 'gltfHeroRig',
    'material3d', 'explodeProgress',
  ]) {
    delete clean[key];
  }
  return clean as unknown as StageLayer;
}

function tryParseLayer(candidate: unknown): StageLayer | null {
  const result = stageLayerSchema.safeParse(candidate);
  return result.success ? (result.data as StageLayer) : null;
}

/** Relative luminance of a `#RRGGBB` colour (for WCAG-ish ink choice). */
function hexLuminance(hex: string): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** 2D asset kinds whose placeholder is a vector frame instead of a 3D box. */
const PLACEHOLDER_2D_KINDS = new Set(['component', 'vector', 'cutout']);

/**
 * Deterministic Smart Placeholder layers for an unresolved carrier
 * (v0.14.29 §3 — materialized render layers, identical on Stage and every
 * export surface; there is no React-only DOM overlay anymore):
 * - 3D refs (group3d/char3d/prop3d/environment): FNV-1a hash-coloured
 *   Group3D box + `[missing pack] <ref>` text label.
 * - 2D refs (component/vector/cutout): FNV-1a hash-tinted `roundedRectangle`
 *   vector frame at the carrier footprint + the same text label with a
 *   luminance-checked ink, so 2D placeholders are visible in Storyboard
 *   PNG / MP4 export instead of vanishing.
 * The Zod-default `#6C4CF1` cube colour never survives: both shapes carry
 * the hash colour explicitly.
 */
export function makeSmartPlaceholderLayers(carrier: StageLayer): StageLayer[] {
  const ref = carrier.assetRef ?? '';
  const color = placeholderColorForRef(ref);
  const layers: StageLayer[] = [];
  const parsed = parsePackAssetRef(ref);
  const is2d = parsed ? PLACEHOLDER_2D_KINDS.has(parsed.kind) : carrier.kind !== 'model3d' && carrier.kind !== 'rig_anchor';

  if (is2d) {
    const frame = stripAssetPayload(carrier);
    frame.kind = 'vector';
    frame.name = `Missing pack: ${ref}`;
    // Overwrite the carrier's schema-stamped default clay colour too —
    // no `#6C4CF1` may survive on any placeholder shape (v0.14.29 §3).
    frame.primitiveColor = color;
    const frameRecord = frame as StageLayer & Record<string, unknown>;
    frameRecord.vectorPrimitive = 'roundedRectangle';
    frameRecord.vectorFill = { kind: 'solid', color, secondaryColor: color, angleDeg: 0, opacity: 0.38 };
    frameRecord.customColor = color;
    frameRecord.vectorCornerRadius = 4;
    frameRecord.vectorStrokeWidth = 0.35;
    const parsedFrame = tryParseLayer(frame);
    if (parsedFrame) layers.push(parsedFrame);
  } else {
    const box = stripAssetPayload(carrier);
    box.kind = 'model3d';
    box.assembly3d = 'Group3D';
    box.name = `Missing pack: ${ref}`;
    box.primitiveColor = color;
    (box as StageLayer & Record<string, unknown>).parts3d = [
      {
        id: 'placeholder_box',
        kind: 'Primitive3D',
        primitiveShape: 'roundedCube',
        geometrySegments: 8,
        primitiveColor: color,
        opacity: 0.85,
      },
    ];
    const parsedBox = tryParseLayer(box);
    if (parsedBox) layers.push(parsedBox);
  }

  const label = stripAssetPayload(carrier);
  label.id = `${carrier.id}-missing-label`;
  label.kind = 'text';
  label.primitiveColor = color;
  label.name = `Missing pack: ${ref}`;
  label.text = `[missing pack] ${ref}`;
  label.z = (carrier.z ?? 0) + 1;
  const labelRecord = label as StageLayer & Record<string, unknown>;
  labelRecord.fontSizePct = 3.2;
  labelRecord.align = 'center';
  // Ink contrast against the hash tint (frame fill for 2D, box for 3D).
  labelRecord.customColor = hexLuminance(color) > 0.35 ? '#1A1428' : '#FFFFFF';
  const parsedLabel = tryParseLayer(label);
  if (parsedLabel) layers.push(parsedLabel);

  if (layers.length === 0) {
    // Schema rejected both shapes — keep a stripped carrier so the beat
    // still renders deterministically instead of throwing.
    const fallback = stripAssetPayload(carrier);
    fallback.kind = 'text';
    fallback.text = `[missing pack] ${ref}`;
    layers.push(fallback);
  }
  return layers;
}

export interface HydrateDocumentOptions {
  /** Override the `{{palette.*}}` token map (default: document brand kit). */
  paletteTokens?: Record<string, string>;
  /** Resolve `.zip` binary payloads (relativePath → data URL) per pack id. */
  binariesForPack?: (packId: string) => Record<string, string> | undefined;
}

/** True when any layer in the document carries an `assetRef`. */
export function docHasAssetRefs(doc: MotionDoc): boolean {
  // v0.17 PR1: persistent stage entities can carry assetRefs too.
  return (
    doc.beats.some((beat) => beat.layers.some((layer) => Boolean(layer.assetRef))) ||
    (doc.stageEntities ?? []).some((entity) => Boolean(entity.layer.assetRef))
  );
}

export interface HydrateRenderResult {
  /** The render-ready document (assetRefs resolved or placeholdered). */
  doc: MotionDoc;
  /** Distinct refs that hydrated against the installed registry. */
  hydratedRefs: string[];
  /** Distinct refs left unresolved (Smart Placeholders emitted). */
  missingRefs: string[];
}

/**
 * v0.14.29 §2 — THE single hydration entrypoint every render surface must
 * use: Live Stage (2D + WebGL3D), Storyboard PNG, WebCodecs MP4 and the
 * headless CLI all route through here so pixels cannot diverge. Pure: the
 * stored/exported document is never mutated (`assetRef`/`assetOverrides`
 * stay intact on file; only this render copy is rewritten).
 *
 * Pin semantics (v0.14.29 §3): a pack installed BELOW a declared
 * `packDependencies[].minRevision` pin counts as missing — placeholders
 * render and the ref lands in `missingRefs`, matching the missing-pack
 * banner. Docs without assetRefs return the identical object.
 */
export function hydrateDocForRender(
  doc: MotionDoc,
  registry: PackRegistry,
  options: HydrateDocumentOptions = {},
): HydrateRenderResult {
  if (!docHasAssetRefs(doc)) return { doc, hydratedRefs: [], missingRefs: [] };
  const pins = new Map<string, number>();
  for (const dep of doc.packDependencies ?? []) {
    if (dep.minRevision !== undefined) pins.set(dep.packId, dep.minRevision);
  }
  const effective = new Map<string, PackManifest>();
  for (const [packId, pack] of registry) {
    const pin = pins.get(packId);
    if (pin === undefined || pack.revision >= pin) effective.set(packId, pack);
  }
  const paletteTokens = options.paletteTokens ?? brandKitPaletteTokens(doc);
  const next = clone(doc) as MotionDoc;
  const hydrated = new Set<string>();
  const missing = new Set<string>();

  for (const beat of next.beats) {
    const hydratedLayers: StageLayer[] = [];
    for (const layer of beat.layers) {
      if (!layer.assetRef) {
        hydratedLayers.push(layer);
        continue;
      }
      const parsed = parsePackAssetRef(layer.assetRef);
      const ctx: HydrationContext = {
        paletteTokens,
        packBinaries: parsed ? options.binariesForPack?.(parsed.packId) : undefined,
      };
      const result = hydrateAssetRef(layer, effective, ctx);
      if (!result) {
        missing.add(layer.assetRef);
        hydratedLayers.push(...makeSmartPlaceholderLayers(layer));
        continue;
      }
      hydrated.add(layer.assetRef);
      hydratedLayers.push(result.layer, ...result.extraLayers);
      // Environment assets may carry a beat background preset; an authored
      // enabled beat override always wins over the pack preset.
      if (result.background && !beat.backgroundOverride?.enabled) {
        beat.backgroundOverride = {
          ...(beat.backgroundOverride ?? {}),
          ...result.background,
          enabled: true,
        } as MotionDoc['beats'][number]['backgroundOverride'];
      }
    }
    beat.layers = hydratedLayers;
  }
  // v0.17 PR1: hydrate persistent stage entity layers through the same
  // single-entrypoint pass (entities render through the resolved beat, so
  // an unhydrated assetRef entity would placeholder on every beat).
  // Hydration extras become sibling entities with derived ids + same range.
  if (next.stageEntities && next.stageEntities.length > 0) {
    const nextEntities: MotionDoc['stageEntities'] = [];
    for (const entity of next.stageEntities) {
      const layer = entity.layer;
      if (!layer.assetRef) {
        nextEntities.push(entity);
        continue;
      }
      const parsed = parsePackAssetRef(layer.assetRef);
      const ctx: HydrationContext = {
        paletteTokens,
        packBinaries: parsed ? options.binariesForPack?.(parsed.packId) : undefined,
      };
      const result = hydrateAssetRef(layer, effective, ctx);
      if (!result) {
        missing.add(layer.assetRef);
        makeSmartPlaceholderLayers(layer).forEach((placeholder, n) => {
          nextEntities.push(
            n === 0
              ? { ...entity, layer: placeholder }
              : { id: `${entity.id}__extra${n}`, beatRange: entity.beatRange, layer: placeholder },
          );
        });
        continue;
      }
      hydrated.add(layer.assetRef);
      nextEntities.push({ ...entity, layer: result.layer });
      result.extraLayers.forEach((extra, n) => {
        nextEntities.push({ id: `${entity.id}__extra${n + 1}`, beatRange: entity.beatRange, layer: extra });
      });
    }
    next.stageEntities = nextEntities;
  }
  return { doc: next, hydratedRefs: [...hydrated], missingRefs: [...missing] };
}

/**
 * Replace every `assetRef` layer in the document with hydrated native
 * layer(s) (or Smart Placeholders when unresolved). Returns the original
 * document reference untouched when nothing references a pack.
 * Delegates to `hydrateDocForRender` (v0.14.29 single entrypoint).
 */
export function hydrateDocumentPacks(
  doc: MotionDoc,
  registry: PackRegistry,
  options: HydrateDocumentOptions = {},
): MotionDoc {
  return hydrateDocForRender(doc, registry, options).doc;
}

/** Convenience: hydrate against a plain list of installed manifests. */
export function hydrateDocumentWithPacks(
  doc: MotionDoc,
  packs: Iterable<PackManifest>,
  options: HydrateDocumentOptions = {},
): MotionDoc {
  const registry = new Map<string, PackManifest>();
  for (const pack of packs) registry.set(pack.id, pack);
  return hydrateDocumentPacks(doc, registry, options);
}
