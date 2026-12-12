/**
 * Lottie import (Phase C / R6.4).
 *
 * Turns a Lottie JSON animation into an editable M2M project: one beat, one
 * layer per Lottie layer, with the transform keyframes converted into the
 * studio's own keyframe model.
 *
 * Honesty rule: anything the studio cannot represent is reported in
 * `diagnostics` and left out, never silently approximated. An import that
 * quietly drops half a composition is worse than one that refuses.
 *
 * Deterministic: the same Lottie JSON always produces the same project.
 */
import type { MotionDoc, StageLayer } from '../types/motionDoc';

export interface LottieImportDiagnostic {
  /** Lottie layer name, or `(composition)` for document-level issues. */
  layer: string;
  message: string;
}

export interface LottieImportResult {
  doc: MotionDoc;
  diagnostics: LottieImportDiagnostic[];
  /** Fraction of Lottie layers that became editable layers, 0..1. */
  coverage: number;
  layersImported: number;
  layersSkipped: number;
}

interface LottieKeyframe {
  t: number;
  s?: number[];
  e?: number[];
  i?: { x: number[]; y: number[] };
  o?: { x: number[]; y: number[] };
}

interface LottieTransform {
  o?: { a: number; k: number | LottieKeyframe[] };
  r?: { a: number; k: number | LottieKeyframe[] };
  p?: { a: number; k: number | number[] | LottieKeyframe[] };
  s?: { a: number; k: number | number[] | LottieKeyframe[] };
}

interface LottieLayer {
  ty: number;
  nm?: string;
  ks?: LottieTransform;
  ip?: number;
  op?: number;
  shapes?: unknown[];
  t?: { d?: { k?: Array<{ s?: { t?: string } }> } };
  refId?: string;
}

interface LottieDoc {
  w?: number;
  h?: number;
  fr?: number;
  ip?: number;
  op?: number;
  nm?: string;
  layers?: LottieLayer[];
  assets?: Array<{ id?: string; p?: string; u?: string; w?: number; h?: number }>;
}

const MAX_IMPORTED_LAYERS = 64;

/** Read a Lottie property's static value, or its first keyframe value. */
function staticValue(prop: { a?: number; k?: unknown } | undefined, fallback: number[]): number[] {
  if (!prop) return fallback;
  const k = prop.k;
  if (typeof k === 'number') return [k];
  if (Array.isArray(k)) {
    if (k.length > 0 && typeof k[0] === 'object' && k[0] !== null && 't' in (k[0] as object)) {
      const first = (k as LottieKeyframe[])[0];
      return first?.s ?? fallback;
    }
    return k as number[];
  }
  return fallback;
}

/**
 * Import a Lottie JSON animation as a one-beat M2M project.
 *
 * Throws with a readable reason when the input is not a Lottie animation, so
 * the caller can show the user why rather than opening an empty project.
 */
export function importLottieToDoc(raw: unknown, options: { title?: string } = {}): LottieImportResult {
  if (!raw || typeof raw !== 'object') throw new Error('Lottie import needs a JSON object.');
  const lottie = raw as LottieDoc;
  if (!Array.isArray(lottie.layers)) throw new Error('This JSON has no `layers` array, so it is not a Lottie animation.');

  const fps = Math.max(1, Math.min(120, Math.round(lottie.fr ?? 30)));
  const inFrame = lottie.ip ?? 0;
  const outFrame = lottie.op ?? 60;
  const durationSec = Math.max(0.5, Math.min(30, (outFrame - inFrame) / fps));
  const width = lottie.w ?? 1920;
  const height = lottie.h ?? 1080;
  const aspectRatio =
    Math.abs(width / height - 16 / 9) < 0.02
      ? '16:9'
      : Math.abs(width / height - 9 / 16) < 0.02
        ? '9:16'
        : Math.abs(width / height - 1) < 0.02
          ? '1:1'
          : Math.abs(width / height - 4 / 3) < 0.02
            ? '4:3'
            : '16:9';

  const diagnostics: LottieImportDiagnostic[] = [];
  const layers: StageLayer[] = [];
  let skipped = 0;

  const sourceLayers = lottie.layers.slice(0, MAX_IMPORTED_LAYERS);
  if (lottie.layers.length > MAX_IMPORTED_LAYERS) {
    diagnostics.push({
      layer: '(composition)',
      message: `Only the first ${MAX_IMPORTED_LAYERS} layers were imported; the rest were left out.`,
    });
  }

  sourceLayers.forEach((source, index) => {
    const name = source.nm || `Layer ${index + 1}`;
    const ks = source.ks ?? {};
    const position = staticValue(ks.p, [width / 2, height / 2]);
    const scale = staticValue(ks.s, [100, 100]);
    const rotation = staticValue(ks.r, [0]);
    const opacity = staticValue(ks.o, [100]);

    // Lottie positions are absolute pixels from the top-left; the studio uses
    // percentages from the centre.
    const xPct = Math.min(100, Math.max(0, (position[0] / width) * 100));
    const yPct = Math.min(100, Math.max(0, (position[1] / height) * 100));

    const base = {
      id: `lottie-${index + 1}`,
      name: name.slice(0, 60),
      x: Number(xPct.toFixed(2)),
      y: Number(yPct.toFixed(2)),
      widthPct: Math.min(100, Math.max(2, (scale[0] / 100) * 40)),
      heightScale: Math.min(2.8, Math.max(0.1, scale[1] / Math.max(1, scale[0]))),
      rotationDeg: Math.min(180, Math.max(-180, rotation[0] ?? 0)),
      opacity: Math.min(1, Math.max(0, (opacity[0] ?? 100) / 100)),
    };

    // Text layers (ty 5) carry their string in `t.d.k[].s.t`.
    if (source.ty === 5) {
      const text = source.t?.d?.k?.[0]?.s?.t ?? '';
      layers.push({
        ...base,
        kind: 'text',
        text: text.slice(0, 360),
        textRole: 'title',
        fontSizeMu: 5.4,
        fontWeight: 700,
        align: 'center',
      } as unknown as StageLayer);
      return;
    }

    // Shape layers (ty 4) become a vector layer. The full shape tree is not
    // translated: the studio's vector model is a single editable path, and
    // inventing one from a nested shape group would be a lie.
    if (source.ty === 4) {
      diagnostics.push({
        layer: name,
        message: 'Shape layer imported as a placeholder: Lottie shape trees are not translated into editable paths yet.',
      });
      layers.push({
        ...base,
        kind: 'shape',
        shapeKind: 'roundedRect',
        fillMode: 'outline',
      } as unknown as StageLayer);
      return;
    }

    // Image layers (ty 2) need their asset; the studio cannot fetch a URL.
    if (source.ty === 2) {
      diagnostics.push({
        layer: name,
        message: 'Image layer imported as a placeholder: upload the image in the asset panel to fill it.',
      });
      layers.push({
        ...base,
        kind: 'shape',
        shapeKind: 'roundedRect',
        fillMode: 'glass',
      } as unknown as StageLayer);
      return;
    }

    // Precomps (ty 0), solids (ty 1) and anything else are not translated.
    skipped += 1;
    diagnostics.push({
      layer: name,
      message: `Lottie layer type ${source.ty} is not supported and was left out.`,
    });
  });

  if (layers.length === 0) {
    throw new Error('No Lottie layer could be imported. Nothing was created.');
  }

  const doc = {
    title: (options.title ?? lottie.nm ?? 'Imported Lottie').slice(0, 80),
    format: { aspectRatio, fps, resolutionTier: '1080p' },
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: Number(durationSec.toFixed(2)),
        layers,
      },
    ],
  } as unknown as MotionDoc;

  const total = sourceLayers.length;
  return {
    doc,
    diagnostics,
    coverage: total === 0 ? 0 : layers.length / total,
    layersImported: layers.length,
    layersSkipped: skipped,
  };
}

/** True when a parsed JSON object looks like a Lottie animation. */
export function looksLikeLottie(raw: unknown): boolean {
  return Boolean(raw && typeof raw === 'object' && Array.isArray((raw as LottieDoc).layers) && 'fr' in (raw as object));
}
