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

/**
 * Deterministic Smart Placeholder layers for an unresolved carrier:
 * `[3D hash-coloured box, DOM text label]`. The text label always renders
 * (DOM pass); the box renders whenever the beat has a 3D pass.
 */
export function makeSmartPlaceholderLayers(carrier: StageLayer): StageLayer[] {
  const ref = carrier.assetRef ?? '';
  const color = placeholderColorForRef(ref);
  const layers: StageLayer[] = [];

  const box = stripAssetPayload(carrier);
  box.kind = 'model3d';
  box.assembly3d = 'Group3D';
  box.name = `Missing pack: ${ref}`;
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

  const label = stripAssetPayload(carrier);
  label.id = `${carrier.id}-missing-label`;
  label.kind = 'text';
  label.name = `Missing pack: ${ref}`;
  label.text = `[missing pack] ${ref}`;
  label.z = (carrier.z ?? 0) + 1;
  const labelRecord = label as StageLayer & Record<string, unknown>;
  labelRecord.fontSizePct = 3.2;
  labelRecord.align = 'center';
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
  return doc.beats.some((beat) => beat.layers.some((layer) => Boolean(layer.assetRef)));
}

/**
 * Replace every `assetRef` layer in the document with hydrated native
 * layer(s) (or Smart Placeholders when unresolved). Returns the original
 * document reference untouched when nothing references a pack.
 */
export function hydrateDocumentPacks(
  doc: MotionDoc,
  registry: PackRegistry,
  options: HydrateDocumentOptions = {},
): MotionDoc {
  if (!docHasAssetRefs(doc)) return doc;
  const paletteTokens = options.paletteTokens ?? brandKitPaletteTokens(doc);
  const next = clone(doc) as MotionDoc;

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
      const result = hydrateAssetRef(layer, registry, ctx);
      if (!result) {
        hydratedLayers.push(...makeSmartPlaceholderLayers(layer));
        continue;
      }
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
  return next;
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
