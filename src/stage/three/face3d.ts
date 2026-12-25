/**
 * Curved 3D face decal (Layer 2, v0.14.19).
 *
 * A `512×512` alpha-transparent `CanvasTexture` painted in two built-in
 * ligne-claire styles (`animeSharp`, `ligneClaire`) and mounted on a sphere
 * shell hugging the `+X` front of the head. The canvas redraws ONLY when
 * the spec state key changes, so a talking rig repaints at most on
 * mouth/blink/expression/gaze transitions — never per frame.
 *
 * Determinism: painting is a pure function of `Face3dState` (freckle scatter
 * uses a fixed-seed `mulberry32`), so identical states produce identical
 * pixels in Stage, export and CLI. Headless hosts (no `document`, or a
 * canvas implementation without 2D) fall back to a 1×1 transparent
 * `DataTexture` — a rig still builds and poses, it just shows no face paint.
 *
 * The decal mesh carries `userData.skipOutline = true` so neither
 * `addToonOutlines` nor `addInkOutlines` ever wraps the paper-thin shell in
 * an inverted hull.
 */
import * as THREE from 'three';
import { mulberry32 } from './seededRng';
import type { FaceExpression, MouthTrackCue, RigFaceConfig, VisemeShape } from '../../types/motionDoc';

export type Face3dStyle = 'animeSharp' | 'ligneClaire';

/** Everything the painter needs for one instant; colours ride along with the rig config. */
export interface Face3dState {
  style: Face3dStyle;
  mouthShape: VisemeShape;
  blink: boolean;
  expression: FaceExpression;
  /** Gaze offsets in `[-1, 1]` (x: right positive, y: up positive). */
  lookX: number;
  lookY: number;
  skinColor?: string;
  skinShadow?: string;
  eyeColor?: string;
  browColor?: string;
  scleraColor?: string;
  blush?: boolean;
  freckles?: boolean;
  hatching?: boolean;
}

/**
 * The redraw cache key (spec §4.4): redraws happen only when this changes.
 * Authored colours are fixed per rig instance (signature-cached), so they
 * deliberately stay out of the key.
 */
export function face3dStateKey(state: Face3dState): string {
  return `${state.style}|${state.mouthShape}|${state.blink ? 1 : 0}|${state.expression}|${state.lookX.toFixed(2)}|${state.lookY.toFixed(2)}`;
}

/** Expression/gaze carried by the mouth cue active at `t` (half-open windows). */
export interface FaceCueAt {
  expression: FaceExpression;
  blinkOverride?: boolean;
  lookX: number;
  lookY: number;
}

/**
 * Resolves the cue-driven face layers at beat-local `t`: the first cue whose
 * `[start, end)` window contains `t` wins; absent fields fall back to the
 * rig's `defaultExpression` / neutral gaze. Pure and scrub-exact.
 */
export function getFaceCueAt(faceRig: RigFaceConfig | undefined, t: number): FaceCueAt {
  const fallback: FaceCueAt = {
    expression: faceRig?.defaultExpression ?? 'neutral',
    lookX: 0,
    lookY: 0,
  };
  const cues = faceRig?.mouthCues;
  if (!cues || cues.length === 0) return fallback;
  const time = Number.isFinite(t) ? Math.max(0, t) : 0;
  for (const cue of cues as MouthTrackCue[]) {
    if (time >= cue.start && time < cue.end) {
      return {
        expression: cue.expression ?? fallback.expression,
        blinkOverride: cue.blink,
        lookX: cue.lookX ?? 0,
        lookY: cue.lookY ?? 0,
      };
    }
  }
  return fallback;
}

export interface Face3dHandle {
  texture: THREE.Texture;
  /** Redraws when the state key changed; returns whether it repainted. */
  update(state: Face3dState): boolean;
  dispose(): void;
}

const TEX_PX = 512;

interface FaceColors {
  ink: string;
  shadow: string;
  eye: string;
  sclera: string;
}

const resolveColors = (s: Face3dState): FaceColors => ({
  ink: s.browColor ?? '#17120E',
  shadow: s.skinShadow ?? '#8A5A44',
  eye: s.eyeColor ?? '#22304A',
  sclera: s.scleraColor ?? '#FFFFFF',
});

const clampLook = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0);

/* ---------------- shared feature geometry (512² canvas space) ---------------- */

const EYE_Y = 212;
const EYE_DX = 86;
const EYE_W = 30;
const EYE_H = 17;
const BROW_Y = 158;
const MOUTH_Y = 348;

/** Brow slant (radians, inner end down = positive pinch) per expression/style. */
function browSlant(expression: FaceExpression, style: Face3dStyle): number {
  if (style === 'ligneClaire') {
    switch (expression) {
      case 'focused': return 0.32;
      case 'glow': return 0.18;
      case 'smirk': return 0.1;
      default: return 0.05;
    }
  }
  switch (expression) {
    case 'focused': return 0.5;
    case 'glow': return 0.38;
    case 'smirk': return 0.16;
    default: return 0.12;
  }
}

function paintBrow(ctx: CanvasRenderingContext2D, cx: number, side: 1 | -1, slant: number, ink: string, chunky: boolean): void {
  const len = chunky ? 56 : 64;
  const innerX = cx - side * len * 0.5;
  const outerX = cx + side * len * 0.5;
  const innerY = BROW_Y + Math.sin(slant) * len * 0.5;
  const outerY = BROW_Y - Math.sin(slant) * len * 0.5;
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  if (chunky) {
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(innerX, innerY);
    ctx.lineTo(outerX, outerY);
    ctx.stroke();
  } else {
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(innerX, innerY);
    ctx.quadraticCurveTo(cx, BROW_Y - 5, outerX, outerY);
    ctx.stroke();
    // razor tip past the outer end
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(outerX, outerY);
    ctx.lineTo(outerX + side * 12, outerY - 6);
    ctx.stroke();
  }
  ctx.restore();
}

function paintMouth(ctx: CanvasRenderingContext2D, state: Face3dState, colors: FaceColors): void {
  const cx = 256;
  const cy = MOUTH_Y;
  const smirk = state.expression === 'smirk';
  ctx.save();
  ctx.lineCap = 'round';
  switch (state.mouthShape) {
    case 'closed': {
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = state.style === 'ligneClaire' ? 6 : 5;
      ctx.beginPath();
      ctx.moveTo(cx - 26, cy + (smirk ? 2 : 0));
      ctx.quadraticCurveTo(cx, cy + 5, cx + 26, cy - (smirk ? 9 : 0));
      ctx.stroke();
      break;
    }
    case 'open':
    case 'wide': {
      const w = state.mouthShape === 'wide' ? 52 : 38;
      const h = state.mouthShape === 'wide' ? 30 : 24;
      ctx.beginPath();
      if (state.style === 'animeSharp') {
        ctx.moveTo(cx - w, cy - h * 0.4);
        ctx.quadraticCurveTo(cx, cy - h, cx + w, cy - h * 0.4);
        ctx.quadraticCurveTo(cx + w * 0.7, cy + h, cx, cy + h);
        ctx.quadraticCurveTo(cx - w * 0.7, cy + h, cx - w, cy - h * 0.4);
      } else {
        ctx.ellipse(cx, cy, w, h * 0.62, 0, 0, Math.PI * 2);
      }
      ctx.closePath();
      ctx.fillStyle = '#401E28';
      ctx.fill();
      // teeth band (upper) + tongue (lower)
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx - w, cy - h, w * 2, h * 0.62);
      ctx.fillStyle = '#C95D6B';
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.95, w * 0.62, h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = 5;
      ctx.stroke();
      break;
    }
    case 'round': {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 21, 26, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#401E28';
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#8E3A47';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 15, 15, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = 5;
      ctx.stroke();
      break;
    }
    default: {
      // rest: short tapered curve; smirk lifts the trailing corner
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = state.style === 'ligneClaire' ? 6 : 5;
      ctx.beginPath();
      ctx.moveTo(cx - 28, cy + (smirk ? 1 : 0));
      ctx.quadraticCurveTo(cx - 2, cy + 7, cx + 24, cy + (smirk ? -10 : 2));
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintNoseAndCheeks(ctx: CanvasRenderingContext2D, state: Face3dState, colors: FaceColors): void {
  ctx.save();
  // minimalist nose shadow tick
  ctx.strokeStyle = colors.shadow;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(258, 258);
  ctx.quadraticCurveTo(266, 282, 254, 292);
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (state.blush) {
    if (state.style === 'ligneClaire') {
      ctx.fillStyle = 'rgba(244,129,148,0.75)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(256 + side * 118, 292, 30, 19, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(244,129,148,0.4)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(256 + side * 112, 290, 26, 15, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  if (state.freckles) {
    const rng = mulberry32(7101);
    ctx.fillStyle = colors.shadow;
    ctx.globalAlpha = 0.8;
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const fx = 256 + side * (34 + rng() * 70);
      const fy = 272 + rng() * 26;
      ctx.beginPath();
      ctx.arc(fx, fy, 1.8 + rng() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (state.hatching) {
    ctx.strokeStyle = colors.ink;
    ctx.globalAlpha = state.style === 'ligneClaire' ? 0.55 : 0.35;
    ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const hx = 256 + side * (118 + i * 9);
        const hy = 296 + i * 7;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(hx + side * 12, hy + 12);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function paintAnimeSharpEye(ctx: CanvasRenderingContext2D, cx: number, side: 1 | -1, state: Face3dState, colors: FaceColors): void {
  const lookX = clampLook(state.lookX) * 8;
  const lookY = clampLook(state.lookY) * -6;
  ctx.save();
  if (state.blink) {
    // clean lash-slash blink
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - EYE_W - 4, EYE_Y - 2);
    ctx.quadraticCurveTo(cx, EYE_Y + 8, cx + EYE_W + 4, EYE_Y - 3);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + side * (EYE_W + 2), EYE_Y - 4);
    ctx.lineTo(cx + side * (EYE_W + 12), EYE_Y - 12);
    ctx.stroke();
    ctx.restore();
    return;
  }
  // tapered upper lash arch
  ctx.beginPath();
  ctx.moveTo(cx - EYE_W - 7, EYE_Y + 2);
  ctx.quadraticCurveTo(cx, EYE_Y - EYE_H - 9, cx + EYE_W + 7, EYE_Y - 2);
  ctx.quadraticCurveTo(cx, EYE_Y - EYE_H + 3, cx - EYE_W - 7, EYE_Y + 2);
  ctx.closePath();
  ctx.fillStyle = colors.ink;
  ctx.fill();
  // iris clipped under the lash: dark upper, bright lower crescent
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, EYE_Y + 1, EYE_W - 3, EYE_H - 1, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = colors.sclera;
  ctx.fillRect(cx - EYE_W, EYE_Y - EYE_H, EYE_W * 2, EYE_H * 2);
  const ix = cx + lookX;
  const iy = EYE_Y + lookY;
  ctx.fillStyle = colors.eye;
  ctx.beginPath();
  ctx.arc(ix, iy, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.ellipse(ix, iy + 8, 10, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0B0B0B';
  ctx.beginPath();
  ctx.arc(ix + lookX * 0.3, iy + lookY * 0.3, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(ix + lookX * 0.3 - 2, iy + lookY * 0.3 - 2, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // lower lash ticks
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (const off of [-14, 0, 14]) {
    ctx.beginPath();
    ctx.moveTo(cx + off, EYE_Y + EYE_H - 4);
    ctx.lineTo(cx + off + side * 2, EYE_Y + EYE_H + 4);
    ctx.stroke();
  }
  ctx.restore();
}

function paintGlowHalo(ctx: CanvasRenderingContext2D, cx: number, color: string): void {
  const g = ctx.createRadialGradient(cx, EYE_Y, 4, cx, EYE_Y, 62);
  g.addColorStop(0, color);
  g.addColorStop(0.45, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = 0.32;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, EYE_Y, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintLigneClaireEye(ctx: CanvasRenderingContext2D, cx: number, state: Face3dState, colors: FaceColors): void {
  const lookX = clampLook(state.lookX) * 9;
  const lookY = clampLook(state.lookY) * -5;
  ctx.save();
  if (state.blink) {
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - EYE_W, EYE_Y);
    ctx.quadraticCurveTo(cx, EYE_Y + 7, cx + EYE_W, EYE_Y);
    ctx.stroke();
    ctx.restore();
    return;
  }
  // almond sclera + deadpan half-closed lid
  ctx.beginPath();
  ctx.ellipse(cx, EYE_Y + 2, EYE_W, EYE_H - 3, 0, 0, Math.PI * 2);
  ctx.fillStyle = colors.sclera;
  ctx.fill();
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = colors.ink;
  ctx.fillRect(cx - EYE_W, EYE_Y - EYE_H - 3, EYE_W * 2, EYE_H * 0.9);
  ctx.beginPath();
  ctx.ellipse(cx, EYE_Y - 2, EYE_W, EYE_H * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  // dot pupil
  ctx.fillStyle = colors.eye;
  ctx.beginPath();
  ctx.arc(cx + lookX, EYE_Y + 4 + lookY, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintFace(ctx: CanvasRenderingContext2D, state: Face3dState): void {
  const colors = resolveColors(state);
  ctx.clearRect(0, 0, TEX_PX, TEX_PX);
  const slant = browSlant(state.expression, state.style);
  if (state.style === 'animeSharp' && state.expression === 'glow') {
    paintGlowHalo(ctx, 256 - EYE_DX, colors.eye);
    paintGlowHalo(ctx, 256 + EYE_DX, colors.eye);
  }
  paintBrow(ctx, 256 - EYE_DX, -1, slant, colors.ink, state.style === 'ligneClaire');
  paintBrow(ctx, 256 + EYE_DX, 1, slant, colors.ink, state.style === 'ligneClaire');
  if (state.style === 'animeSharp') {
    paintAnimeSharpEye(ctx, 256 - EYE_DX, -1, state, colors);
    paintAnimeSharpEye(ctx, 256 + EYE_DX, 1, state, colors);
  } else {
    paintLigneClaireEye(ctx, 256 - EYE_DX, state, colors);
    paintLigneClaireEye(ctx, 256 + EYE_DX, state, colors);
  }
  paintNoseAndCheeks(ctx, state, colors);
  paintMouth(ctx, state, colors);
}

/* ---------------- handle + shell factory ---------------- */

function headlessHandle(): Face3dHandle {
  const data = new Uint8Array([0, 0, 0, 0]);
  const texture = new THREE.DataTexture(data, 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  let disposed = false;
  return {
    texture,
    update: () => false,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try { texture.dispose(); } catch { /* already released */ }
    },
  };
}

/**
 * Creates a face texture painted from `initial`. Falls back to a 1×1
 * transparent DataTexture whenever a 2D canvas is unavailable (headless
 * tests, SSR, canvas-less embeds) — the rig still builds and poses.
 */
export function createFace3dTexture(initial: Face3dState): Face3dHandle {
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = TEX_PX;
      canvas.height = TEX_PX;
      ctx = canvas.getContext('2d');
    }
  } catch {
    ctx = null;
  }
  if (!canvas || !ctx) return headlessHandle();
  paintFace(ctx, initial);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  let lastKey = face3dStateKey(initial);
  let disposed = false;
  return {
    texture,
    update: (state: Face3dState): boolean => {
      if (disposed || !ctx) return false;
      const key = face3dStateKey(state);
      if (key === lastKey) return false;
      lastKey = key;
      paintFace(ctx, state);
      texture.needsUpdate = true;
      return true;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try { texture.dispose(); } catch { /* already released */ }
    },
  };
}

/**
 * Curved decal shell hugging the front (`+X`, sphere `phi = π`) of a head of
 * the given radius. Doors are shut with `depthWrite: false` +
 * `polygonOffset`, and the mesh is flagged `skipOutline` for the toon passes.
 * The host scales/positions the shell with its head bone.
 */
export function createFace3dShell(radius: number, handle: Face3dHandle, opts: { preserveFlatColor?: boolean } = {}): THREE.Mesh {
  const r = Number.isFinite(radius) && radius > 0 ? radius : 0.12;
  const geometry = new THREE.SphereGeometry(r, 28, 20, Math.PI - 0.46, 0.92, Math.PI * 0.27, Math.PI * 0.46);
  const material = new THREE.MeshBasicMaterial({
    map: handle.texture,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    toneMapped: opts.preserveFlatColor === false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'face3d-shell';
  mesh.userData.skipOutline = true;
  mesh.renderOrder = 6;
  return mesh;
}
