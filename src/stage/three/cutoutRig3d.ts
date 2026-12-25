/**
 * 2D cut-out billboard rig for the lit 3D world (Ink-Story-Shorts Phase 2).
 *
 * A camera-facing, articulated flat character (torso / head / eyes / mouth /
 * arms / legs cards plus an overhead card and a flat cobalt ground shadow)
 * living inside the same Three.js scene as the toon-shaded 3D world. The rig
 * is strictly opt-in per layer (`layer.cutoutRig`); the procedural 3D rig
 * (`rigStage3d.ts`) is untouched.
 *
 * One renderer, three hosts: the live Stage (`ThreeVolumetricStage`), the
 * offscreen export rig (`OffscreenThreeExportRig`) and therefore the headless
 * `scripts/render.mjs` all build and pose the character through this exact
 * module — `createCutoutRig3d` + `handle.update(...)` — so a frame looks
 * identical in preview and export by construction.
 *
 * Determinism: `update(timeSec, camera, state)` is a pure function of its
 * arguments (plus the immutable authored spec). No `Math.random()`, no
 * `Date.now()`. Texture *loading* is the only async part; it settles through
 * `handle.ready`, which hosts await before Frame 0 so stills/exports never
 * race an unfinished decode. Until assets arrive, crisp procedural Canvas2D
 * ligne-claire parts are shown (when `proceduralFallback` is on).
 *
 * Colour fidelity: card materials are unlit `MeshBasicMaterial`s with
 * `toneMapped: false` while `preserveFlatColor` is active, so ACES Filmic
 * never washes the flat authored hexes, and every texture is tagged
 * `SRGBColorSpace`. SVG sources are rasterised onto a fixed-size canvas
 * (`spec.svgRasterSizePx` longest edge) instead of letting Chromium decode
 * them at its blurry 300×150 default.
 */
import * as THREE from 'three';
import type {
  CutoutPartMap,
  CutoutRigSpec,
  CutoutViewName,
  InkShortProfile,
  RigFaceConfig,
  StageLayer,
  VisemeShape,
} from '../../types/motionDoc';
import { buildMouthTrack, getBlinkStateAt, getMouthShapeAt } from '../../audio/lipSyncVisemes';
import { disposeObject3dResources } from './dispose3d';
import { resolveInkLookPalette, type InkLookPalette } from './inkLookPresets';

export type CutoutView = CutoutViewName;

/** Character width as a fraction of its height (arms included). */
export const CUTOUT_RIG_WIDTH_RATIO = 0.5;

const VIEWS: readonly CutoutView[] = ['front', 'threeQuarter', 'profile'];
type PartKey = keyof CutoutPartMap;

/** Per-frame state handed to `handle.update` by Stage/Export (pure inputs). */
export interface CutoutRigUpdateState {
  mouthShape: VisemeShape;
  /** 0..1 stride cycle; 0 = standing still. */
  walkPhase: number;
  blink: boolean;
  /** Accepted for parity with the spec signature; the flat graphic shadow is sun-independent. */
  sunDir?: THREE.Vector3;
  /** World-space facing; defaults to the authored `spec.facing`. */
  facing?: THREE.Vector3;
  /**
   * v0.14.19: per-frame layer opacity (0..1). Applied to the card materials
   * in `update` so an animated fade never churns the cached rig — the build
   * signature intentionally ignores opacity.
   */
  opacity?: number;
}

export interface CutoutRig3dHandle {
  /** Root group: hosts position/scale it exactly like a 3D rig group. */
  group: THREE.Group;
  /** Settles once manifest + part textures finish (never rejects). */
  ready: Promise<void>;
  /** The normalised authored spec this rig was built from. */
  spec: CutoutRigSpec;
  update: (timeSec: number, camera: THREE.Camera, state: CutoutRigUpdateState) => void;
  dispose: () => void;
}

export interface CreateCutoutRigOpts {
  /** Base for relative asset URLs; `/assets/…`, `blob:` and `data:` pass through. */
  assetBaseUrl?: string;
  /** Per-layer face track; drives `getCutoutFaceState` in the hosts. */
  faceRig?: RigFaceConfig;
  /** Document ligne-claire profile (palette + flat-colour preservation). */
  inkShortProfile?: InkShortProfile;
  /** Overrides `inkShortProfile.preserveFlatColor` when set. */
  preserveFlatColor?: boolean;
  /**
   * Initial layer opacity baked into the card materials. Hosts also pass the
   * evaluated opacity per frame via `update(state.opacity)`; the build
   * signature (v0.14.19) deliberately excludes it so fades reuse the rig.
   */
  opacity?: number;
}

/* ------------------------------------------------------------------ *
 * Turnaround + elevation (pure)
 * ------------------------------------------------------------------ */

const clampNum = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

/**
 * Automatic azimuth turnaround. Given the actor's world facing and the camera
 * position, picks the authored view card and whether it must be mirrored:
 *
 *   |Δazimuth| ≤ 22.5°  → front          ≤ 67.5°  → threeQuarter
 *   ≤ 112.5°            → profile        ≤ 157.5°  → threeQuarter (back)
 *   > 157.5°            → front (back view reuses the front card, mirrored)
 *
 * `flipX` mirrors the card when the camera sees the side for which the
 * authored (right-facing) profile would appear screen-left. `elevationDeg`
 * is the camera height angle above the actor (signed, −90…90); the overhead
 * swap in `update` triggers at `spec.overheadSwapDeg`.
 */
export function resolveTurnaroundView(
  actorFacing: THREE.Vector3,
  cameraPos: THREE.Vector3,
  actorPos: THREE.Vector3,
): { view: CutoutView; flipX: boolean; elevationDeg: number } {
  const facing = new THREE.Vector3(
    Number.isFinite(actorFacing?.x) ? actorFacing.x : 1,
    0,
    Number.isFinite(actorFacing?.z) ? actorFacing.z : 0,
  );
  if (facing.lengthSq() < 1e-8) facing.set(1, 0, 0);
  facing.normalize();

  const toCam = new THREE.Vector3(
    (Number.isFinite(cameraPos?.x) ? cameraPos.x : actorPos.x) - actorPos.x,
    (Number.isFinite(cameraPos?.y) ? cameraPos.y : actorPos.y) - actorPos.y,
    (Number.isFinite(cameraPos?.z) ? cameraPos.z : actorPos.z) - actorPos.z,
  );
  const horiz = Math.hypot(toCam.x, toCam.z);
  const elevationDeg = horiz > 1e-8
    ? clampNum(THREE.MathUtils.radToDeg(Math.atan2(toCam.y, horiz)), -90, 90)
    : (toCam.y >= 0 ? 90 : -90);
  if (horiz <= 1e-8) return { view: 'front', flipX: false, elevationDeg };

  const camDir = new THREE.Vector3(toCam.x / horiz, 0, toCam.z / horiz);
  const dot = clampNum(facing.dot(camDir), -1, 1);
  const deltaDeg = THREE.MathUtils.radToDeg(Math.acos(dot));
  // Signed azimuth of the camera around the actor (Y-up, right-handed).
  const crossY = facing.z * camDir.x - facing.x * camDir.z;
  const signedDeg = THREE.MathUtils.radToDeg(Math.atan2(crossY, dot));

  const view: CutoutView = deltaDeg <= 22.5
    ? 'front'
    : deltaDeg <= 67.5
      ? 'threeQuarter'
      : deltaDeg <= 112.5
        ? 'profile'
        : deltaDeg <= 157.5
          ? 'threeQuarter'
          : 'front';
  const flipX = deltaDeg > 157.5 ? true : signedDeg < 0;
  return { view, flipX, elevationDeg };
}

/* ------------------------------------------------------------------ *
 * Face state (pure, shared by Stage + Export)
 * ------------------------------------------------------------------ */

/**
 * Mouth shape + blink for a cut-out layer at `timeSec` (beat-local seconds,
 * the same clock `poseRigGroup3d` receives). `wordTimed` mode reads the
 * authored `mouthCues` first, else derives the track from `wordTimings` via
 * the Phase-1 viseme module; anything else falls back to the legacy
 * amplitude drive (audio level → mouth openness).
 */
export function getCutoutFaceState(
  faceRig: RigFaceConfig | undefined,
  timeSec: number,
  audioLevel = 0,
): { mouthShape: VisemeShape; blink: boolean } {
  const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const blink = getBlinkStateAt(t, faceRig?.blinkSeed ?? 0, faceRig?.blinkIntervalSec ?? 2.6);
  let mouthShape: VisemeShape;
  if (faceRig?.visemeMode === 'wordTimed') {
    const track = faceRig.mouthCues && faceRig.mouthCues.length > 0
      ? faceRig.mouthCues
      : faceRig.wordTimings && faceRig.wordTimings.length > 0
        ? buildMouthTrack(faceRig.wordTimings)
        : [];
    mouthShape = getMouthShapeAt(track, t);
  } else {
    const level = Number.isFinite(audioLevel) ? Math.max(0, audioLevel) : 0;
    mouthShape = level > 0.4 ? 'open' : level > 0.18 ? 'wide' : level > 0.05 ? 'closed' : 'rest';
  }
  return { mouthShape, blink };
}

/**
 * Stride-cycle phase (0..1) for a spec with `walkRange` at beat-local time.
 * One full cycle covers two strides of `0.42 × height`. No walk range → 0.
 */
export function cutoutWalkPhaseAt(spec: CutoutRigSpec, timeSec: number): number {
  const wr = spec.walkRange;
  if (!wr) return 0;
  const dist = Math.hypot(wr.endPos[0] - wr.startPos[0], wr.endPos[1] - wr.startPos[1], wr.endPos[2] - wr.startPos[2]);
  const speed = Number.isFinite(wr.speedMps) ? wr.speedMps : 0.75;
  if (!(dist > 1e-6) || !(speed > 0)) return 0;
  const stride = Math.max(0.05, (Number.isFinite(spec.height) ? spec.height : 1.75) * 0.42);
  const travelled = speed * Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  return (travelled / stride) % 1;
}

/**
 * Root scale for a cut-out layer, shared verbatim by Stage and Export:
 * `widthPct` is honoured literally — the rig (whose width is
 * `CUTOUT_RIG_WIDTH_RATIO × spec.height` world units before scaling) occupies
 * that percentage of the visible frustum width. `layerScale` clamps exactly
 * like `computeStage3dBaseScale` (0.35…1.65).
 */
export function computeCutoutRigScale(
  widthPct: number,
  layerScale: number,
  frustumHalfW: number,
  specHeight: number,
): number {
  const clampedScale = Number.isFinite(layerScale) ? Math.min(1.65, Math.max(0.35, layerScale)) : 1;
  const halfW = Number.isFinite(frustumHalfW) && frustumHalfW > 0 ? frustumHalfW : 1;
  const height = Number.isFinite(specHeight) && specHeight > 0 ? specHeight : 1.75;
  const rigWidth = Math.max(0.05, height * CUTOUT_RIG_WIDTH_RATIO);
  const pct = Number.isFinite(widthPct) ? Math.max(0, widthPct) : 0;
  return Math.max(0.001, ((pct / 100) * 2 * halfW) / rigWidth) * clampedScale;
}

/**
 * Cache signature for a cut-out layer (spec + face track + palette).
 *
 * v0.14.19 (Part 0.3): opacity is deliberately EXCLUDED — hosts must pass
 * the RAW (authored) layer so the signature is frame-stable; the evaluated
 * opacity rides `update(state.opacity)` instead. (Previously the evaluated
 * opacity was rounded into the key and every fade frame rebuilt the rig.)
 */
export function cutoutLayerSignature(layer: StageLayer, profile?: InkShortProfile): string {
  return [
    'cutout',
    JSON.stringify(layer.cutoutRig ?? {}),
    JSON.stringify(layer.faceRig ?? {}),
    profile ? JSON.stringify(profile) : '',
  ].join('|');
}

/* ------------------------------------------------------------------ *
 * Asset loading: manifest merge + crisp SVG rasterisation
 * ------------------------------------------------------------------ */

interface ResolvedCutoutSpec {
  spec: CutoutRigSpec;
  height: number;
  overheadSwapDeg: number;
  tiltStartDeg: number;
  svgRasterSizePx: number;
  proceduralFallback: boolean;
}

function resolveSpec(specInput: CutoutRigSpec): ResolvedCutoutSpec {
  const spec = specInput ?? ({} as CutoutRigSpec);
  const num = (v: number | undefined, fallback: number, lo: number, hi: number) =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
  const height = num(spec.height, 1.75, 0.2, 10);
  const overheadSwapDeg = num(spec.overheadSwapDeg, 52, 30, 85);
  const tiltStartDeg = num(spec.tiltStartDeg, 28, 10, 70);
  const svgRasterSizePx = Math.round(num(spec.svgRasterSizePx, 512, 128, 1024));
  const proceduralFallback = spec.proceduralFallback !== false;
  const normalised: CutoutRigSpec = {
    ...spec,
    height,
    overheadSwapDeg,
    tiltStartDeg,
    svgRasterSizePx,
    proceduralFallback,
    facing: spec.facing ?? [1, 0, 0],
    shadowColorHex: spec.shadowColorHex ?? '#263A7A',
    rimTintHex: spec.rimTintHex ?? '#F5D0B5',
  };
  return { spec: normalised, height, overheadSwapDeg, tiltStartDeg, svgRasterSizePx, proceduralFallback };
}

function resolveAssetUrl(url: string, assetBaseUrl?: string): string {
  if (/^(https?:|blob:|data:)/i.test(url) || url.startsWith('/')) return url;
  const rel = url.replace(/^\.\//, '');
  if (!assetBaseUrl) return url;
  const base = assetBaseUrl.endsWith('/') ? assetBaseUrl : `${assetBaseUrl}/`;
  if (/^https?:/i.test(base)) {
    try { return new URL(rel, base).href; } catch { return `${base}${rel}`; }
  }
  // Bare path base (e.g. "/assets/character/"): stay relative to the page origin.
  return `${base}${rel}`;
}

const isSvgSource = (url: string): boolean =>
  /\.svgz?($|[?#])/i.test(url) || /^data:image\/svg/i.test(url);

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  try {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    return canvas;
  } catch {
    return null;
  }
}

function canvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Longest-edge sizing so Chromium never decodes an SVG at 300×150. */
function rasterDims(planeW: number, planeH: number, rasterPx: number): [number, number] {
  const aspect = planeW > 0 && planeH > 0 ? planeH / planeW : 1;
  if (aspect >= 1) return [Math.max(1, Math.round(rasterPx / aspect)), rasterPx];
  return [rasterPx, Math.max(1, Math.round(rasterPx * aspect))];
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (img: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(img);
    };
    try {
      if (typeof Image === 'undefined') { done(null); return; }
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = src;
      // A hung decode must never hang `ready` (hosts await it before Frame 0).
      setTimeout(() => done(null), 8000);
    } catch {
      done(null);
    }
  });
}

/**
 * Loads one part asset onto a fixed-size canvas. SVGs are fetched as text and
 * drawn at the explicit raster size (never the browser default decode size);
 * `data:`/`blob:` SVGs take the same path. Returns null on any failure so the
 * caller can fall back to the procedural part.
 */
async function loadPartTexture(
  rawUrl: string,
  baseUrl: string | undefined,
  planeW: number,
  planeH: number,
  rasterPx: number,
): Promise<THREE.CanvasTexture | null> {
  try {
    const url = resolveAssetUrl(rawUrl, baseUrl);
    if (isSvgSource(url) && typeof fetch === 'function') {
      const res = await fetch(url);
      if (!res.ok) return null;
      const text = await res.text();
      const blob = new Blob([text], { type: 'image/svg+xml' });
      const objectUrl = URL.createObjectURL(blob);
      try {
        const img = await loadImage(objectUrl);
        if (!img) return null;
        const [w, h] = rasterDims(planeW, planeH, rasterPx);
        const canvas = makeCanvas(w, h);
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return null;
        ctx.drawImage(img, 0, 0, w, h);
        return canvasTexture(canvas);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }
    const img = await loadImage(url);
    if (!img || !(img.naturalWidth > 0) || !(img.naturalHeight > 0)) return null;
    const canvas = makeCanvas(img.naturalWidth, img.naturalHeight);
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvasTexture(canvas);
  } catch {
    return null;
  }
}

type ManifestShape = {
  views?: Partial<Record<CutoutView, Partial<CutoutPartMap>>>;
  parts?: Partial<CutoutPartMap>;
} & Partial<Record<CutoutView, Partial<CutoutPartMap>>>;

const PART_KEYS: readonly PartKey[] = [
  'torso', 'head', 'eyesOpen', 'eyesBlink',
  'mouthRest', 'mouthClosed', 'mouthOpen', 'mouthWide', 'mouthRound',
  'armLeft', 'armRight', 'legLeft', 'legRight', 'overheadCard',
];

/** Inline `spec.views` always win over the manifest; manifest `parts` fill gaps. */
function mergePartViews(
  inline: CutoutRigSpec['views'],
  manifest: ManifestShape | null,
): Record<CutoutView, Partial<CutoutPartMap>> {
  const out = {} as Record<CutoutView, Partial<CutoutPartMap>>;
  for (const view of VIEWS) {
    const merged: Partial<CutoutPartMap> = {};
    for (const key of PART_KEYS) {
      const value = inline?.[view]?.[key] ?? manifest?.views?.[view]?.[key] ?? manifest?.[view]?.[key] ?? manifest?.parts?.[key];
      if (typeof value === 'string' && value.length > 0) merged[key] = value;
    }
    out[view] = merged;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Procedural ligne-claire parts (Canvas2D, deterministic)
 * ------------------------------------------------------------------ */

interface PartGeom { w: number; h: number }

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

const SKIN = '#EFC39A';
const HAIR = '#33241B';

function drawProceduralPart(
  ctx: CanvasRenderingContext2D,
  part: PartKey,
  view: CutoutView,
  w: number,
  h: number,
  palette: InkLookPalette,
  spec: CutoutRigSpec,
): void {
  const ink = palette.inkHex;
  const lw = Math.max(2, w * 0.045);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const cx = w / 2;

  switch (part) {
    case 'torso': {
      const top = h * 0.06, bottom = h * 0.97;
      const shoulderW = view === 'profile' ? w * 0.62 : w * 0.96;
      const waistW = view === 'profile' ? w * 0.52 : w * 0.74;
      ctx.beginPath();
      ctx.moveTo(cx - shoulderW / 2, top + h * 0.05);
      ctx.quadraticCurveTo(cx, top - h * 0.02, cx + shoulderW / 2, top + h * 0.05);
      ctx.lineTo(cx + waistW / 2, bottom - h * 0.06);
      ctx.quadraticCurveTo(cx + waistW / 2, bottom, cx + waistW / 2 - w * 0.06, bottom);
      ctx.lineTo(cx - waistW / 2 + w * 0.06, bottom);
      ctx.quadraticCurveTo(cx - waistW / 2, bottom, cx - waistW / 2, bottom - h * 0.06);
      ctx.closePath();
      ctx.fillStyle = palette.shadowHex;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Rim stripe + accent hem band (flat ligne-claire graphic detail).
      ctx.fillStyle = spec.rimTintHex ?? palette.rimHex;
      ctx.fillRect(cx - waistW / 2 + lw, bottom - h * 0.2, waistW - lw * 2, h * 0.045);
      ctx.fillStyle = palette.accentHex;
      ctx.fillRect(cx - waistW / 2 + lw, bottom - h * 0.11, waistW - lw * 2, h * 0.06);
      if (view === 'threeQuarter') {
        ctx.fillStyle = palette.deepShadowHex;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(cx + waistW * 0.08, top + h * 0.08, waistW * 0.4, bottom - top - h * 0.16);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case 'head': {
      if (view === 'profile') {
        // Side silhouette: forehead → nose → lips → chin → jaw.
        ctx.beginPath();
        ctx.moveTo(cx - w * 0.28, h * 0.16);
        ctx.quadraticCurveTo(cx + w * 0.26, h * 0.08, cx + w * 0.3, h * 0.34);
        ctx.lineTo(cx + w * 0.42, h * 0.52);
        ctx.lineTo(cx + w * 0.3, h * 0.58);
        ctx.lineTo(cx + w * 0.36, h * 0.66);
        ctx.lineTo(cx + w * 0.26, h * 0.74);
        ctx.quadraticCurveTo(cx + w * 0.18, h * 0.9, cx - w * 0.05, h * 0.92);
        ctx.lineTo(cx - w * 0.3, h * 0.9);
        ctx.quadraticCurveTo(cx - w * 0.38, h * 0.5, cx - w * 0.28, h * 0.16);
        ctx.closePath();
        ctx.fillStyle = SKIN;
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx - w * 0.02, h * 0.3, w * 0.3, Math.PI * 1.05, Math.PI * 1.95);
        ctx.quadraticCurveTo(cx - w * 0.34, h * 0.52, cx - w * 0.28, h * 0.66);
        ctx.closePath();
        ctx.fillStyle = HAIR;
        ctx.fill();
      } else {
        const shift = view === 'threeQuarter' ? w * 0.07 : 0;
        // Ears
        ctx.fillStyle = SKIN;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(cx + shift + s * w * 0.38, h * 0.55, w * 0.09, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = ink;
          ctx.stroke();
        }
        // Face
        ctx.beginPath();
        ctx.ellipse(cx + shift, h * 0.52, w * 0.38, h * 0.44, 0, 0, Math.PI * 2);
        ctx.fillStyle = SKIN;
        ctx.fill();
        ctx.stroke();
        // Hair cap
        ctx.beginPath();
        ctx.ellipse(cx + shift, h * 0.34, w * 0.39, h * 0.3, 0, Math.PI * 1.08, Math.PI * 1.92);
        ctx.quadraticCurveTo(cx + shift, h * 0.52, cx + shift - w * 0.39, h * 0.3);
        ctx.closePath();
        ctx.fillStyle = HAIR;
        ctx.fill();
        // Cheek blush (rim tint)
        ctx.fillStyle = spec.rimTintHex ?? palette.rimHex;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.ellipse(cx + shift - w * 0.22, h * 0.66, w * 0.09, h * 0.06, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + shift + w * 0.22, h * 0.66, w * 0.09, h * 0.06, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      break;
    }
    case 'eyesOpen':
    case 'eyesBlink': {
      const blink = part === 'eyesBlink';
      const eye = (ex: number, ey: number, ew: number, eh: number) => {
        ctx.beginPath();
        if (blink) {
          ctx.moveTo(ex - ew / 2, ey);
          ctx.quadraticCurveTo(ex, ey + eh * 0.7, ex + ew / 2, ey);
          ctx.strokeStyle = ink;
          ctx.stroke();
        } else {
          ctx.ellipse(ex, ey, ew / 2, eh / 2, 0, 0, Math.PI * 2);
          ctx.fillStyle = ink;
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(ex + ew * 0.14, ey - eh * 0.16, Math.max(1, ew * 0.09), 0, Math.PI * 2);
          ctx.fill();
        }
      };
      if (view === 'profile') {
        eye(w * 0.66, h * 0.5, w * 0.2, h * 0.34);
      } else {
        const shift = view === 'threeQuarter' ? w * 0.06 : 0;
        eye(cx + shift - w * 0.19, h * 0.5, w * 0.17, h * 0.3);
        eye(cx + shift + w * 0.19, h * 0.5, w * 0.17, h * 0.3);
      }
      break;
    }
    case 'mouthRest':
    case 'mouthClosed':
    case 'mouthOpen':
    case 'mouthWide':
    case 'mouthRound': {
      const mx = view === 'profile' ? w * 0.74 : cx + (view === 'threeQuarter' ? w * 0.06 : 0);
      const my = h * 0.5;
      ctx.strokeStyle = ink;
      ctx.fillStyle = '#5C2320';
      if (part === 'mouthRest') {
        ctx.beginPath();
        ctx.moveTo(mx - w * 0.14, my);
        ctx.lineTo(mx + w * 0.14, my);
        ctx.stroke();
      } else if (part === 'mouthClosed') {
        ctx.lineWidth = lw * 1.5;
        ctx.beginPath();
        ctx.moveTo(mx - w * 0.17, my);
        ctx.lineTo(mx + w * 0.17, my);
        ctx.stroke();
      } else if (part === 'mouthWide') {
        ctx.lineWidth = lw * 1.4;
        ctx.beginPath();
        ctx.arc(mx, my - h * 0.12, w * 0.3, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      } else if (part === 'mouthRound') {
        ctx.beginPath();
        ctx.arc(mx, my, Math.min(w, h) * 0.26, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.ellipse(mx, my, w * 0.2, h * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#B45A4E';
        ctx.beginPath();
        ctx.ellipse(mx, my + h * 0.16, w * 0.12, h * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'armLeft':
    case 'armRight': {
      // Sleeve (accent) over forearm (skin), drawn hanging down the canvas.
      rr(ctx, w * 0.12, h * 0.03, w * 0.76, h * 0.42, w * 0.2);
      ctx.fillStyle = palette.accentHex;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.stroke();
      rr(ctx, w * 0.22, h * 0.42, w * 0.56, h * 0.52, w * 0.24);
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'legLeft':
    case 'legRight': {
      rr(ctx, w * 0.14, h * 0.02, w * 0.72, h * 0.8, w * 0.16);
      ctx.fillStyle = palette.deepShadowHex;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.stroke();
      // Shoe
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.88, w * 0.42, h * 0.09, 0, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
      break;
    }
    case 'overheadCard': {
      // Top-down: shoulders ellipse, hair circle, collar arc.
      ctx.beginPath();
      ctx.ellipse(cx, h * 0.62, w * 0.46, h * 0.3, 0, 0, Math.PI * 2);
      ctx.fillStyle = palette.shadowHex;
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, h * 0.42, Math.min(w, h) * 0.27, 0, Math.PI * 2);
      ctx.fillStyle = HAIR;
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, h * 0.42, Math.min(w, h) * 0.27, Math.PI * 0.2, Math.PI * 0.8);
      ctx.strokeStyle = palette.creamHex;
      ctx.lineWidth = lw * 1.6;
      ctx.stroke();
      break;
    }
  }
}

/* ------------------------------------------------------------------ *
 * Rig construction
 * ------------------------------------------------------------------ */

const mouthPartForShape = (shape: VisemeShape): PartKey => {
  switch (shape) {
    case 'closed': return 'mouthClosed';
    case 'open': return 'mouthOpen';
    case 'wide': return 'mouthWide';
    case 'round': return 'mouthRound';
    default: return 'mouthRest';
  }
};

export function createCutoutRig3d(specInput: CutoutRigSpec, opts: CreateCutoutRigOpts = {}): CutoutRig3dHandle {
  const resolved = resolveSpec(specInput ?? ({} as CutoutRigSpec));
  const spec = resolved.spec;
  const H = resolved.height;
  const rasterPx = resolved.svgRasterSizePx;
  const palette: InkLookPalette = resolveInkLookPalette(opts.inkShortProfile);
  const preserveFlat = opts.preserveFlatColor ?? opts.inkShortProfile?.preserveFlatColor ?? palette.preserveFlatColor;
  const opacity = typeof opts.opacity === 'number' && Number.isFinite(opts.opacity) ? Math.min(1, Math.max(0, opts.opacity)) : 1;

  // Layout in rig units (fractions of height; root origin at mid-height).
  const W = H * CUTOUT_RIG_WIDTH_RATIO;
  const legLen = H * 0.42, legW = H * 0.105, hipY = -H * 0.08, legX = H * 0.078;
  const torsoW = H * 0.36, torsoH = H * 0.34, torsoY = H * 0.08;
  const armLen = H * 0.44, armW = H * 0.095, shoulderY = H * 0.2, shoulderX = H * 0.205;
  const tuckZ = -0.03 * (H / 1.75); // shoulder-seam rule: arms tucked behind torso
  const headW = H * 0.27, headH = H * 0.32, neckY = H * 0.2;

  const group = new THREE.Group();
  group.name = 'cutout-rig';
  group.userData.cutoutRig = true;
  const walkGroup = new THREE.Group();
  walkGroup.name = 'cutout-walk';
  group.add(walkGroup);
  const billboard = new THREE.Group();
  billboard.name = 'cutout-billboard';
  walkGroup.add(billboard);
  const artGroup = new THREE.Group();
  artGroup.name = 'cutout-art';
  billboard.add(artGroup);

  const allTextures = new Set<THREE.Texture>();
  const proceduralCache = new Map<string, THREE.CanvasTexture>();
  const external = new Map<string, THREE.CanvasTexture>();
  const partViews = mergePartViews(spec.views, null);

  const planeDims: Record<PartKey, PartGeom> = {
    torso: { w: torsoW, h: torsoH },
    head: { w: headW, h: headH },
    eyesOpen: { w: H * 0.17, h: H * 0.075 },
    eyesBlink: { w: H * 0.17, h: H * 0.075 },
    mouthRest: { w: H * 0.13, h: H * 0.085 },
    mouthClosed: { w: H * 0.13, h: H * 0.085 },
    mouthOpen: { w: H * 0.13, h: H * 0.085 },
    mouthWide: { w: H * 0.13, h: H * 0.085 },
    mouthRound: { w: H * 0.13, h: H * 0.085 },
    armLeft: { w: armW, h: armLen },
    armRight: { w: armW, h: armLen },
    legLeft: { w: legW, h: legLen },
    legRight: { w: legW, h: legLen },
    overheadCard: { w: H * 0.36, h: H * 0.32 },
  };

  const proceduralTexture = (part: PartKey, view: CutoutView): THREE.CanvasTexture | null => {
    const key = `${view}:${part}`;
    const cached = proceduralCache.get(key);
    if (cached) return cached;
    if (!resolved.proceduralFallback) return null;
    const { w: pw, h: ph } = planeDims[part];
    const [cw, ch] = rasterDims(pw, ph, rasterPx);
    const canvas = makeCanvas(cw, ch);
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return null;
    drawProceduralPart(ctx, part, view, cw, ch, palette, spec);
    const tex = canvasTexture(canvas);
    proceduralCache.set(key, tex);
    allTextures.add(tex);
    return tex;
  };

  let blankTex: THREE.Texture | null = null;
  const blankTexture = (): THREE.Texture => {
    if (!blankTex) {
      const canvas = makeCanvas(1, 1);
      blankTex = canvas ? canvasTexture(canvas) : new THREE.Texture();
      allTextures.add(blankTex);
    }
    return blankTex;
  };

  const pickTexture = (part: PartKey, view: CutoutView): THREE.Texture =>
    external.get(`${view}:${part}`) ?? external.get(`front:${part}`) ?? proceduralTexture(part, view) ?? blankTexture();

  // v0.14.19: every card material is tracked so `update` can ride per-frame
  // opacity (fades) without rebuilding the rig or its GPU textures.
  const cardMaterials = new Set<THREE.MeshBasicMaterial>();
  let currentOpacity = opacity;
  const cardMaterial = (part: PartKey, view: CutoutView): THREE.MeshBasicMaterial => {
    const mat = new THREE.MeshBasicMaterial({
      map: pickTexture(part, view),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      toneMapped: !preserveFlat,
    });
    if (currentOpacity < 1) {
      mat.transparent = true;
      mat.opacity = currentOpacity;
      mat.depthWrite = false;
    }
    cardMaterials.add(mat);
    return mat;
  };

  const planeMesh = (name: string, part: PartKey, w: number, h: number, order: number, pivotTop = false): THREE.Mesh => {
    const geo = new THREE.PlaneGeometry(w, h);
    if (pivotTop) geo.translate(0, -h / 2, 0);
    const mesh = new THREE.Mesh(geo, cardMaterial(part, 'front'));
    mesh.name = name;
    mesh.renderOrder = order;
    mesh.userData.cutoutPart = part;
    return mesh;
  };

  // Legs (pivot at hip), arms (pivot at shoulder, tucked behind torso), torso.
  const legL = new THREE.Group(); legL.name = 'cutout-legLeft-pivot';
  legL.position.set(-legX, hipY, 0);
  const legLMesh = planeMesh('cutout-legLeft', 'legLeft', legW, legLen, 1, true);
  legL.add(legLMesh);
  const legR = new THREE.Group(); legR.name = 'cutout-legRight-pivot';
  legR.position.set(legX, hipY, 0);
  const legRMesh = planeMesh('cutout-legRight', 'legRight', legW, legLen, 1, true);
  legR.add(legRMesh);

  const armL = new THREE.Group(); armL.name = 'cutout-armLeft-pivot';
  armL.position.set(-shoulderX, shoulderY, tuckZ);
  const armLMesh = planeMesh('cutout-armLeft', 'armLeft', armW, armLen, 2, true);
  armL.add(armLMesh);
  const armR = new THREE.Group(); armR.name = 'cutout-armRight-pivot';
  armR.position.set(shoulderX, shoulderY, tuckZ);
  const armRMesh = planeMesh('cutout-armRight', 'armRight', armW, armLen, 2, true);
  armR.add(armRMesh);

  const torsoMesh = planeMesh('cutout-torso', 'torso', torsoW, torsoH, 3);
  torsoMesh.position.set(0, torsoY, 0);

  // Head pivot at the neck; face cards ride on it.
  const headPivot = new THREE.Group();
  headPivot.name = 'cutout-head-pivot';
  headPivot.position.set(0, neckY, 0);
  const headMesh = planeMesh('cutout-head', 'head', headW, headH, 4);
  headMesh.position.set(0, H * 0.12, 0);
  const eyesMesh = planeMesh('cutout-eyes', 'eyesOpen', H * 0.17, H * 0.075, 5);
  eyesMesh.position.set(0, H * 0.16, headH * 0.06);
  const mouthMesh = planeMesh('cutout-mouth', 'mouthRest', H * 0.13, H * 0.085, 6);
  mouthMesh.position.set(0, H * 0.08, headH * 0.06);
  headPivot.add(headMesh, eyesMesh, mouthMesh);

  artGroup.add(legL, legR, armL, armR, torsoMesh, headPivot);

  // Overhead card: flat, facing up, centred on the actor.
  const overheadMesh = planeMesh('cutout-overheadCard', 'overheadCard', H * 0.36, H * 0.32, 7);
  overheadMesh.rotation.x = -Math.PI / 2;
  overheadMesh.visible = false;
  billboard.add(overheadMesh);

  // Flat cobalt ground shadow (graphic disc, no gradient), follows the walk offset.
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 32),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(spec.shadowColorHex ?? palette.shadowHex),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: !preserveFlat,
    }),
  );
  shadowMesh.name = 'cutout-groundShadow';
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.scale.set(W * 0.95, H * 0.34, 1);
  shadowMesh.position.set(0, -H / 2 + 0.015 * H, 0);
  shadowMesh.renderOrder = 0;
  walkGroup.add(shadowMesh);

  const walkRange = spec.walkRange;
  const walkDist = walkRange
    ? Math.hypot(walkRange.endPos[0] - walkRange.startPos[0], walkRange.endPos[1] - walkRange.startPos[1], walkRange.endPos[2] - walkRange.startPos[2])
    : 0;
  const specFacing = new THREE.Vector3(spec.facing?.[0] ?? 1, spec.facing?.[1] ?? 0, spec.facing?.[2] ?? 0);
  if (specFacing.lengthSq() < 1e-8) specFacing.set(1, 0, 0);

  let disposed = false;
  let lastView: CutoutView | null = null;
  let lastMouthPart: PartKey | null = null;
  let lastEyesPart: PartKey | null = null;

  const applyTexture = (mesh: THREE.Mesh, part: PartKey, view: CutoutView): void => {
    const tex = pickTexture(part, view);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    if (tex && mat.map !== tex) {
      mat.map = tex;
      mat.needsUpdate = true;
    }
  };

  const applyAllForView = (view: CutoutView, mouthPart: PartKey, eyesPart: PartKey): void => {
    applyTexture(torsoMesh, 'torso', view);
    applyTexture(headMesh, 'head', view);
    applyTexture(armLMesh, 'armLeft', view);
    applyTexture(armRMesh, 'armRight', view);
    applyTexture(legLMesh, 'legLeft', view);
    applyTexture(legRMesh, 'legRight', view);
    applyTexture(overheadMesh, 'overheadCard', view);
    applyTexture(mouthMesh, mouthPart, view);
    applyTexture(eyesMesh, eyesPart, view);
  };

  /* ---------------- async asset readiness ---------------- */
  const ready: Promise<void> = (async () => {
    try {
      const manifestUrlRaw = typeof spec.manifestUrl === 'string' && spec.manifestUrl.length > 0 ? spec.manifestUrl : null;
      const manifestBase = opts.assetBaseUrl
        ?? (manifestUrlRaw ? manifestUrlRaw.slice(0, Math.max(0, manifestUrlRaw.lastIndexOf('/') + 1)) : undefined);
      let manifest: ManifestShape | null = null;
      if (manifestUrlRaw && typeof fetch === 'function') {
        try {
          const res = await fetch(resolveAssetUrl(manifestUrlRaw, opts.assetBaseUrl));
          if (res.ok) manifest = (await res.json()) as ManifestShape;
        } catch { manifest = null; }
      }
      const merged = mergePartViews(spec.views, manifest);
      for (const view of VIEWS) {
        for (const key of PART_KEYS) partViews[view][key] = merged[view][key];
      }
      const jobs: Promise<void>[] = [];
      for (const view of VIEWS) {
        for (const key of PART_KEYS) {
          const url = partViews[view][key];
          if (!url) continue;
          const { w: pw, h: ph } = planeDims[key];
          jobs.push((async () => {
            const tex = await loadPartTexture(url, manifestBase, pw, ph, rasterPx);
            if (tex && !disposed) {
              external.set(`${view}:${key}`, tex);
              allTextures.add(tex);
            } else if (tex) {
              // v0.14.19 (Part 0.3): a texture landing after dispose must be
              // freed immediately — orphaned uploads were part of the leak.
              try { tex.dispose(); } catch { /* already released */ }
            }
          })());
        }
      }
      await Promise.all(jobs);
      if (!disposed && lastView) {
        applyAllForView(lastView, lastMouthPart ?? 'mouthRest', lastEyesPart ?? 'eyesOpen');
      }
    } catch {
      // Readiness never rejects: hosts fall back to procedural parts.
    }
  })();

  /* ---------------- per-frame pure update ---------------- */
  const tmpActor = new THREE.Vector3();
  const tmpCam = new THREE.Vector3();
  const tmpY = new THREE.Vector3();

  const update = (timeSec: number, camera: THREE.Camera, state: CutoutRigUpdateState): void => {
    if (disposed) return;
    const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
    // v0.14.19 (Part 0.3): ride the evaluated layer opacity per frame so an
    // animated fade-in never rebuilds (and re-uploads) the rig.
    if (state?.opacity !== undefined && Number.isFinite(state.opacity)) {
      const next = Math.min(1, Math.max(0, state.opacity));
      if (next !== currentOpacity) {
        currentOpacity = next;
        for (const mat of cardMaterials) {
          if (next < 1) {
            if (!mat.transparent) { mat.transparent = true; mat.needsUpdate = true; }
            mat.opacity = next;
            mat.depthWrite = false;
          } else {
            mat.opacity = 1;
            if (mat.transparent) { mat.transparent = false; mat.needsUpdate = true; }
            mat.depthWrite = true;
          }
        }
      }
    }
    group.updateWorldMatrix(true, true);
    group.getWorldPosition(tmpActor);
    if (camera) camera.getWorldPosition(tmpCam);
    else tmpCam.copy(tmpActor).add(new THREE.Vector3(0, 0, 8));

    const facing = state?.facing ? state.facing.clone() : specFacing.clone();
    if (facing.lengthSq() < 1e-8) facing.set(1, 0, 0);
    const { view, flipX, elevationDeg } = resolveTurnaroundView(facing, tmpCam, tmpActor);

    // Walk-range travel (relative offset from the authored start anchor,
    // counter-scaled by the root scale the host applied).
    let walkX = 0, walkY = 0, walkZ = 0;
    if (walkRange && walkDist > 1e-6) {
      const speed = Number.isFinite(walkRange.speedMps) ? walkRange.speedMps : 0.75;
      const p = clampNum((speed * t) / walkDist, 0, 1);
      const sx = group.scale.x || 1, sy = group.scale.y || sx;
      walkX = ((walkRange.startPos[0] + (walkRange.endPos[0] - walkRange.startPos[0]) * p) - walkRange.startPos[0]) / sx;
      walkY = ((walkRange.startPos[1] + (walkRange.endPos[1] - walkRange.startPos[1]) * p) - walkRange.startPos[1]) / sy;
      walkZ = ((walkRange.startPos[2] + (walkRange.endPos[2] - walkRange.startPos[2]) * p) - walkRange.startPos[2]) / sx;
    }
    const phase = state?.walkPhase ?? 0;
    const walking = phase !== 0 || (walkRange != null && walkDist > 1e-6);
    const swing = Math.sin(phase * Math.PI * 2);
    const bob = walking ? Math.abs(Math.sin(phase * Math.PI * 2)) * H * 0.018 : 0;
    walkGroup.position.set(walkX, walkY + bob, walkZ);

    armL.rotation.z = swing * 0.55;
    armR.rotation.z = -swing * 0.55;
    legL.rotation.z = -swing * 0.5;
    legR.rotation.z = swing * 0.5;
    torsoMesh.scale.set(1, 1 + 0.008 * Math.sin(t * Math.PI * 2 * 0.22), 1);
    headPivot.rotation.z = 0.03 * Math.sin(t * 1.7) + (walking ? 0.04 * swing : 0);

    // Face cards for this instant.
    const mouthPart = mouthPartForShape(state?.mouthShape ?? 'rest');
    const eyesPart: PartKey = state?.blink ? 'eyesBlink' : 'eyesOpen';
    if (view !== lastView) {
      applyAllForView(view, mouthPart, eyesPart);
      lastView = view;
      lastMouthPart = mouthPart;
      lastEyesPart = eyesPart;
    } else {
      if (mouthPart !== lastMouthPart) { applyTexture(mouthMesh, mouthPart, view); lastMouthPart = mouthPart; }
      if (eyesPart !== lastEyesPart) { applyTexture(eyesMesh, eyesPart, view); lastEyesPart = eyesPart; }
    }

    // Billboard yaw (yaw-only lookAt), then the overhead pitch-tilt/swap.
    // A camera almost exactly overhead has no horizontal bearing: keep the
    // last yaw instead of feeding lookAt a degenerate direction.
    billboard.getWorldPosition(tmpY);
    if (Math.hypot(tmpCam.x - tmpY.x, tmpCam.z - tmpY.z) > 1e-4) {
      billboard.lookAt(tmpCam.x, tmpY.y, tmpCam.z);
    }
    const overhead = elevationDeg >= resolved.overheadSwapDeg;
    if (!overhead && elevationDeg > resolved.tiltStartDeg) {
      const span = Math.max(1e-6, resolved.overheadSwapDeg - resolved.tiltStartDeg);
      const k = clampNum((elevationDeg - resolved.tiltStartDeg) / span, 0, 1);
      billboard.rotateX(-THREE.MathUtils.degToRad(k * elevationDeg));
    }
    artGroup.visible = !overhead;
    overheadMesh.visible = overhead;
    artGroup.scale.x = flipX ? -1 : 1;
    overheadMesh.scale.x = flipX ? -1 : 1;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const tex of allTextures) {
      try { tex.dispose(); } catch { /* already released */ }
    }
    allTextures.clear();
    external.clear();
    proceduralCache.clear();
    cardMaterials.clear();
    disposeObject3dResources(group);
  };

  return { group, ready, spec, update, dispose };
}
