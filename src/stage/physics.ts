/**
 * Deterministic Closed-Form Motion Physics & Splines (src/stage/physics.ts)
 * Pure functions of `t` (seconds): seeking to any arbitrary timestamp yields
 * the exact same pose with zero frame-accumulation drift.
 */

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

export function easeOutQuint(u: number): number {
  const c = clamp(u, 0, 1);
  return 1 - Math.pow(1 - c, 5);
}

export function easeInOutCubic(u: number): number {
  const c = clamp(u, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Analytical damped harmonic oscillator from 0 -> 1 at elapsed time `t` seconds.
 */
export function springEval(
  t: number,
  opts: { stiffness?: number; damping?: number; mass?: number; initialVelocity?: number } = {}
): number {
  if (t <= 0) return 0;
  const k = opts.stiffness ?? 220;
  const c = opts.damping ?? 21;
  const m = opts.mass ?? 1;
  const v0 = opts.initialVelocity ?? 0;

  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  if (zeta < 1) {
    // Underdamped spring
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const env = Math.exp(-zeta * omega0 * t);
    const cosTerm = Math.cos(omegaD * t);
    const sinTerm = ((zeta * omega0 - v0) / omegaD) * Math.sin(omegaD * t);
    return 1 - env * (cosTerm + sinTerm);
  }

  if (Math.abs(zeta - 1) < 1e-4) {
    // Critically damped
    const env = Math.exp(-omega0 * t);
    return 1 - env * (1 + (omega0 - v0) * t);
  }

  // Overdamped
  const s = Math.sqrt(zeta * zeta - 1);
  const r1 = -omega0 * (zeta - s);
  const r2 = -omega0 * (zeta + s);
  const c2 = (v0 + r1) / (r1 - r2);
  const c1 = -1 - c2;
  return 1 + c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t);
}

/**
 * Fritsch–Carlson Monotone Cubic Hermite Interpolation:
 * Guarantees smooth C1 curves that NEVER overshoot past control points.
 */
export function monotoneSpline(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 0) return 0;
  if (n === 1 || x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];

  const dx: number[] = [];
  const dy: number[] = [];
  const ms: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1e-6, xs[i + 1] - xs[i]);
    const d = ys[i + 1] - ys[i];
    dx.push(h);
    dy.push(d);
    ms.push(d / h);
  }

  const c1s: number[] = [ms[0]];
  for (let i = 0; i < dx.length - 1; i++) {
    const m = ms[i];
    const mNext = ms[i + 1];
    if (m * mNext <= 0) {
      c1s.push(0);
    } else {
      const common = dx[i] + dx[i + 1];
      c1s.push((3 * common) / ((common + dx[i + 1]) / m + (common + dx[i]) / mNext));
    }
  }
  c1s.push(ms[ms.length - 1]);

  // Locate interval
  let idx = n - 2;
  for (let i = 0; i < n - 1; i++) {
    if (x >= xs[i] && x <= xs[i + 1]) {
      idx = i;
      break;
    }
  }

  const h = dx[idx];
  const u = (x - xs[idx]) / h;
  const u2 = u * u;
  const u3 = u2 * u;

  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  return h00 * ys[idx] + h10 * h * c1s[idx] + h01 * ys[idx + 1] + h11 * h * c1s[idx + 1];
}

export function posterizeTime(t: number, posterizeFps: 0 | 8 | 12): number {
  if (!posterizeFps || posterizeFps <= 0) return t;
  return Math.floor(t * posterizeFps) / posterizeFps;
}

/**
 * Evaluates all 9 studio easing / bounce curves deterministically at relative elapsed time `tRel` (seconds)
 * over `durationSec` (seconds). May slightly exceed `1.0` for spring / overshoot / elastic presets.
 */
/**
 * CSS-style cubic-bezier easing: solve x(t)=u for the curve parameter, then return y(t).
 * Pure and deterministic, so Stage, export and thumbnails agree at every frame.
 */
export function cubicBezierEase(
  control: readonly [number, number, number, number],
  u: number
): number {
  const x = clamp(u, 0, 1);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const [x1, y1, x2, y2] = control;
  const bx = (t: number) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const by = (t: number) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 40; i++) {
    const err = bx(t) - x;
    if (Math.abs(err) < 1e-7) break;
    if (err > 0) hi = t;
    else lo = t;
    t = (lo + hi) / 2;
  }
  return by(t);
}

export function evaluateLayerEasingCurve(
  easing:
    | 'auto'
    | 'linear'
    | 'easeIn'
    | 'easeOut'
    | 'easeInOut'
    | 'springGentle'
    | 'springBouncy'
    | 'overshootSnap'
    | 'elasticBounce'
    | 'expoOut'
    | 'expoInOut'
    | 'quintOut'
    | 'quintInOut'
    | 'hold'
    | 'step'
    | 'stepEnd'
    | undefined,
  tRel: number,
  durationSec = 0.55,
  fallbackSpring = false,
  bezier?: readonly [number, number, number, number],
  spring?: { stiffness?: number; damping?: number; mass?: number; initialVelocity?: number }
): number {
  if (tRel <= 0) return 0;
  if (easing === 'hold') return tRel >= Math.max(0.1, durationSec) ? 1 : 0;
  const dur = Math.max(0.1, durationSec);
  const u = clamp(tRel / dur, 0, 1);
  if (spring) return springEval(tRel, spring);
  if (bezier) return cubicBezierEase(bezier, u);
  // Cinema speed-graph presets (Phase 2a): steep commercial whip-and-glide.
  if (easing === 'expoOut') return cubicBezierEase([0.16, 1, 0.3, 1], u);
  if (easing === 'expoInOut') return cubicBezierEase([0.87, 0, 0.13, 1], u);
  if (easing === 'quintOut') return cubicBezierEase([0.22, 1, 0.36, 1], u);
  if (easing === 'quintInOut') return cubicBezierEase([0.83, 0, 0.17, 1], u);
  const scaledT = tRel * (0.55 / dur);

  switch (easing) {
    case 'linear':
      return u;
    case 'easeIn':
      return u * u * u;
    case 'easeOut':
      return easeOutQuint(u);
    case 'easeInOut':
      return easeInOutCubic(u);
    case 'springGentle':
      return clamp(springEval(scaledT, { stiffness: 215, damping: 20.5 }), 0, 1.12);
    case 'springBouncy':
      return clamp(springEval(scaledT, { stiffness: 255, damping: 12.2 }), 0, 1.28);
    case 'overshootSnap': {
      const c1 = 1.95;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
    }
    case 'elasticBounce': {
      if (u === 0 || u === 1) return u;
      const c4 = (2 * Math.PI) / 3.1;
      return Math.pow(2, -9.5 * u) * Math.sin((u * 9.5 - 0.75) * c4) + 1;
    }
    case 'step':
      // Discrete hold-until-next: jumps at the segment start (t > 0).
      return u > 0 ? 1 : 0;
    case 'stepEnd':
      // Discrete hold-until-end: stays at 0 until the segment completes.
      return u >= 1 ? 1 : 0;
    case 'auto':
    default:
      return fallbackSpring
        ? clamp(springEval(scaledT, { stiffness: 230, damping: 19 }), 0, 1.15)
        : easeOutQuint(u);
  }
}


/* ==========================================================================
   Phase 2a — 2D velocity motion blur (deterministic, Stage = Export)
   ========================================================================== */

export interface MotionBlurSpec {
  enabled: boolean;
  shutterAngleDeg?: number;
  samples?: number;
}

export interface LayerPose2D {
  xPx: number;
  yPx: number;
  scale: number;
  rotDeg: number;
}

/**
 * Finite-difference velocity of a pose sampler over one shutter window.
 * Pure function of the sampler — identical in Stage and Export.
 */
export function estimateVelocity2D(
  poseAt: (t: number) => LayerPose2D,
  t: number,
  shutterSec: number,
): { dxPxPerSec: number; dyPxPerSec: number; dScalePerSec: number; dRotDegPerSec: number } {
  const h = Math.max(1e-4, shutterSec);
  const a = poseAt(Math.max(0, t - h / 2));
  const b = poseAt(t + h / 2);
  return {
    dxPxPerSec: (b.xPx - a.xPx) / h,
    dyPxPerSec: (b.yPx - a.yPx) / h,
    dScalePerSec: (b.scale - a.scale) / h,
    dRotDegPerSec: (b.rotDeg - a.rotDeg) / h,
  };
}

/**
 * Ghost offsets for shutter samples: N poses spread across the shutter window
 * centered on `t`, weighted by a trapezoidal shutter (center-heavy).
 * Returns [] when blur is disabled or the layer is effectively still.
 */
export function motionBlurGhostOffsets(
  poseAt: (t: number) => LayerPose2D,
  t: number,
  spec: MotionBlurSpec | undefined,
  fps = 30,
): Array<{ dtSec: number; weight: number }> {
  if (!spec?.enabled) return [];
  const angle = clamp(spec.shutterAngleDeg ?? 180, 0, 360);
  if (angle <= 0) return [];
  const shutterSec = (angle / 360) * (1 / Math.max(1, fps));
  const samples = Math.round(clamp(spec.samples ?? 8, 4, 12));
  const v = estimateVelocity2D(poseAt, t, shutterSec);
  const speed = Math.hypot(v.dxPxPerSec, v.dyPxPerSec);
  if (speed < 1 && Math.abs(v.dScalePerSec) < 0.005 && Math.abs(v.dRotDegPerSec) < 0.5) return [];
  const out: Array<{ dtSec: number; weight: number }> = [];
  for (let i = 0; i < samples; i++) {
    const f = samples === 1 ? 0 : i / (samples - 1) - 0.5;
    const dtSec = f * shutterSec;
    const weight = 1 - Math.abs(f) * 1.2;
    if (weight > 0.05) out.push({ dtSec, weight });
  }
  return out;
}

/**
 * Directional blur magnitude (px) from a velocity estimate.
 * Speed → px along the motion direction, capped so text stays legible.
 * Stage maps this to CSS `filter: blur()`; Export maps it to ctx.filter
 * with the identical value — same number, both renderers.
 */
export function motionBlurAmountPx(
  spec: MotionBlurSpec | undefined,
  velocity: { dxPxPerSec: number; dyPxPerSec: number; dScalePerSec: number; dRotDegPerSec: number },
  capPx = 9,
  fps = 30,
  scaleSizePx = 0,
): number {
  if (!spec?.enabled) return 0;
  const angle = clamp(spec.shutterAngleDeg ?? 180, 0, 360);
  if (angle <= 0) return 0;
  const speed = Math.hypot(velocity.dxPxPerSec, velocity.dyPxPerSec);
  const rotSpeed = Math.abs(velocity.dRotDegPerSec);
  const raw = (angle / 360) * (speed / Math.max(1, fps) + rotSpeed * 0.35 + Math.abs(velocity.dScalePerSec) * scaleSizePx / Math.max(1, fps));
  return clamp(raw * 0.45, 0, capPx);
}

/** Resolve layer spec over document default; undefined when both absent/off. */
export function resolveMotionBlurSpec(
  layerSpec: MotionBlurSpec | undefined,
  docSpec: MotionBlurSpec | undefined,
): MotionBlurSpec | undefined {
  if (layerSpec) return layerSpec.enabled ? layerSpec : undefined;
  return docSpec?.enabled ? docSpec : undefined;
}

/** Phase 2c: deterministic analytic 2D physics for one layer pose (identical in Stage & Export).
 * Semi-implicit Euler at fixed 240Hz substeps internally, sampled at `tSec` from the layer's
 * authored x/y. Floor bounce with restitution + friction; settles (velocity zeroed) below epsilon. */
export interface Physics2DConfig {
  gravityPctPerSec2: number; bounce: number; friction: number; floorYPct: number;
  initialVxPctPerSec: number; initialVyPctPerSec: number; collideFloor: boolean; settleEpsilonPctPerSec: number;
}
export interface Physics2DPose { xPct: number; yPct: number; vxPctPerSec: number; vyPctPerSec: number; settled: boolean }
export function evaluatePhysics2D(start: { xPct: number; yPct: number }, cfg: Physics2DConfig, tSec: number): Physics2DPose {
  const t = Math.max(0, tSec);
  let x = start.xPct, y = start.yPct, vx = cfg.initialVxPctPerSec, vy = cfg.initialVyPctPerSec;
  const h = 1 / 240;
  const steps = Math.min(240 * 30, Math.floor(t / h));
  let settled = false;
  for (let i = 0; i < steps; i++) {
    vy += cfg.gravityPctPerSec2 * h;
    const drag = Math.pow(Math.max(0, 1 - cfg.friction), h); // friction = per-second velocity retention
    vx *= drag; vy *= drag;
    x += vx * h; y += vy * h;
    if (cfg.collideFloor && y >= cfg.floorYPct) {
      y = cfg.floorYPct;
      vy = Math.abs(vy) >= cfg.settleEpsilonPctPerSec ? -vy * cfg.bounce : 0;
      vx *= Math.pow(Math.max(0, 1 - cfg.friction), h * 60);
      if (vy === 0 && Math.abs(vx) < cfg.settleEpsilonPctPerSec) { vx = 0; settled = true; break; }
    }
  }
  if (steps === 0 && cfg.collideFloor && y >= cfg.floorYPct && Math.abs(vy) < cfg.settleEpsilonPctPerSec) settled = true;
  return { xPct: x, yPct: y, vxPctPerSec: vx, vyPctPerSec: vy, settled };
}


/** Phase 4: seeded generative scatter (pure/deterministic — same seed+index = same point everywhere). */
export function seededScatterPoint(seed: number, index: number, spreadPct: number): { xPct: number; yPct: number; angleDeg: number; scale: number } {
  const h1 = hashSeeded(seed, index * 3 + 1), h2 = hashSeeded(seed, index * 3 + 2), h3 = hashSeeded(seed, index * 3 + 3), h4 = hashSeeded(seed, index * 3 + 4);
  const ang = h1 * Math.PI * 2;
  const rad = Math.sqrt(Math.abs(h2)) * spreadPct;
  return { xPct: Math.cos(ang) * rad, yPct: Math.sin(ang) * rad, angleDeg: h3 * 180, scale: 0.5 + Math.abs(h4) * 0.9 };
}
function hashSeeded(seed: number, n: number): number {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 2147483647.5 - 1;
}
