import type { StageLayer } from '../types/motionDoc';

export type Particle2DPreset = 'dustPuff' | 'confettiPop' | 'sparkRing' | 'ambientMotes';

export interface Particle2DInstance {
  x: number;
  y: number;
  r: number;
  rotDeg: number;
  opacity: number;
  useAccent: boolean;
  glyph: 'circle' | 'rect' | 'streak';
}

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic 2D particle emitter shared 1:1 between Live Stage SVG and Canvas2D Export.
 * Coordinates are centered around (0, 0) within [-widthPx/2, widthPx/2] x [-heightPx/2, heightPx/2].
 */
export function computeParticles2D(
  layer: Pick<StageLayer, 'particleConfig'>,
  localSec: number,
  beatDurationSec: number,
  widthPx: number,
  heightPx: number
): Particle2DInstance[] {
  const cfg = layer.particleConfig;
  const preset: Particle2DPreset = cfg?.preset ?? 'confettiPop';
  const count = Math.max(4, Math.min(80, cfg?.count ?? 24));
  const seed = Math.max(0, Math.min(99999, cfg?.seed ?? 7));
  const spread = Math.max(0.2, Math.min(2.5, cfg?.spread ?? 1));
  const triggerAtPct = Math.max(0, Math.min(1, cfg?.triggerAtPct ?? 0.08));
  const gravity = Math.max(-1, Math.min(1, cfg?.gravity ?? 0.25));

  const duration = Math.max(0.25, beatDurationSec);
  const triggerSec = triggerAtPct * duration;
  const elapsed = localSec - triggerSec;
  if (preset !== 'ambientMotes' && elapsed < 0) return [];

  const rand = mulberry32(seed + 1337);
  const radiusBase = Math.min(widthPx, heightPx) * 0.42 * spread;
  const out: Particle2DInstance[] = [];

  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const speed = 0.35 + rand() * 0.75;
    const sizeNorm = 0.55 + rand() * 0.9;
    const phase = rand();
    const spin = (rand() - 0.5) * 320;
    const useAccent = i % 2 === 1;

    if (preset === 'ambientMotes') {
      const t = Math.max(0, localSec) * (0.28 + speed * 0.25) + phase * 10;
      const rx = (rand() - 0.5) * widthPx * spread * 0.9;
      const ry = (rand() - 0.5) * heightPx * spread * 0.9;
      const driftX = Math.sin(t * 1.4 + phase * 6.28) * widthPx * 0.06;
      const driftY = Math.cos(t * 1.1 + phase * 6.28) * heightPx * 0.06 - ((t * 18 * gravity) % (heightPx * 0.3));
      const twinkle = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.7 + phase * 12));
      out.push({
        x: rx + driftX,
        y: ry + driftY,
        r: Math.max(1.5, Math.min(widthPx, heightPx) * 0.014 * sizeNorm),
        rotDeg: 0,
        opacity: Math.max(0.1, Math.min(0.95, twinkle)),
        useAccent,
        glyph: 'circle',
      });
      continue;
    }

    const lifeSec = preset === 'dustPuff' ? 0.95 : preset === 'sparkRing' ? 0.75 : 1.35;
    const u = Math.max(0, Math.min(1, elapsed / lifeSec));
    if (u >= 1) continue;

    // Ease-out radial burst with optional gravity arc
    const easeOut = 1 - Math.pow(1 - u, 2.4);
    const dist =
      preset === 'sparkRing'
        ? radiusBase * (0.25 + 0.85 * easeOut)
        : radiusBase * speed * easeOut;

    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist + gravity * radiusBase * 0.55 * u * u;
    const fade = u < 0.15 ? u / 0.15 : Math.pow(1 - (u - 0.15) / 0.85, 1.35);

    out.push({
      x,
      y,
      r: Math.max(2, Math.min(widthPx, heightPx) * (preset === 'dustPuff' ? 0.036 : 0.022) * sizeNorm * (1 - 0.35 * u)),
      rotDeg: (angle * 180) / Math.PI + spin * u,
      opacity: Math.max(0, Math.min(1, fade)),
      useAccent,
      glyph: preset === 'confettiPop' ? (i % 3 === 0 ? 'circle' : 'rect') : preset === 'sparkRing' ? 'streak' : 'circle',
    });
  }

  return out;
}
