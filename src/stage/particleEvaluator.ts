import type { StageLayer } from '../types/motionDoc';
import { hashSeed } from '../ai/designDealers';

/**
 * Deterministic particle bursts (Phase 7): a pure function of (layer, local time)
 * so Stage, showcase and the export engine render identical frames. Particles are
 * emitted from the layer's center in an upward cone, fall under gravity, flutter,
 * spin, and fade — confetti rectangles or sparkle diamonds in the given palette.
 */

export interface ParticleFrame {
  dxPct: number;
  dyPct: number;
  rotDeg: number;
  wPct: number;
  hPct: number;
  opacity: number;
  color: string;
}

const fract = (value: number) => value - Math.floor(value);

function rand(seed: number, salt: number): number {
  return fract(Math.sin(hashSeed(`${seed}:${salt}`) * 12.9898) * 43758.5453);
}

export function evaluateParticles(layer: StageLayer, localSec: number, colors: string[]): ParticleFrame[] {
  const burst = layer.particleBurst;
  if (!burst || !colors.length) return [];
  const t = localSec - burst.startSec;
  if (t < 0 || t > burst.durationSec + 1.2) return [];
  const frames: ParticleFrame[] = [];
  const spread = burst.spreadPct;
  for (let i = 0; i < burst.count; i++) {
    const r1 = rand(burst.seed, i * 4 + 1);
    const r2 = rand(burst.seed, i * 4 + 2);
    const r3 = rand(burst.seed, i * 4 + 3);
    const r4 = rand(burst.seed, i * 4 + 4);
    const delay = r4 * Math.min(0.35, burst.durationSec * 0.3);
    const age = t - delay;
    if (age < 0) continue;
    const life = burst.durationSec * (0.65 + r3 * 0.5);
    const u = age / life;
    if (u > 1) continue;
    const angle = (-90 + (r1 - 0.5) * 95) * (Math.PI / 180);
    const speed = (0.55 + r2 * 0.75) * spread * 1.9;
    const vx = Math.cos(angle) * speed;
    const vy0 = Math.sin(angle) * speed;
    const gravity = spread * 2.5;
    const dx = vx * age + Math.sin(age * (5 + r3 * 4) + i) * spread * 0.05 * age;
    const dy = vy0 * age + 0.5 * gravity * age * age;
    const fadeIn = Math.min(1, age / 0.08);
    const fadeOut = Math.min(1, (1 - u) / 0.25);
    frames.push({
      dxPct: Math.round(dx * 100) / 100,
      dyPct: Math.round(dy * 100) / 100,
      rotDeg: Math.round((r1 * 360 + age * (140 + r2 * 260) * (i % 2 ? 1 : -1)) * 10) / 10,
      wPct: burst.kind === 'confetti' ? 1.5 + r2 * 1.3 : 1.1 + r2 * 1.5,
      hPct: burst.kind === 'confetti' ? 0.8 + r3 * 0.7 : 1.1 + r2 * 1.5,
      opacity: Math.round(Math.max(0, Math.min(1, fadeIn * fadeOut)) * 100) / 100,
      color: colors[i % colors.length],
    });
  }
  return frames;
}
