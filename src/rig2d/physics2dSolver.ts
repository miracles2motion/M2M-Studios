import type { Rig2dPhysicsChain } from '../types/motionDoc';

/**
 * v0.16.1 (Living 2.5D Phase 2): deterministic fixed-60Hz pendulum solver.
 *
 * Scrub-exact contract: integrating semi-implicit Euler at DT = 1/60 from a
 * fixed initial state at t = -preRollSec is a pure function of (chain,
 * drive curve, tSec). Checkpoint snapshots every 0.5s are stored per
 * (cacheKey) in an LRU map; evaluating at t resumes from the nearest
 * snapshot <= t and re-integrates the identical step sequence, so random
 * access scrubbing produces bit-identical angles to continuous playback
 * (diff === 0.0). The drive derivative is sampled directly from the drive
 * curve at (t, t - DT), never carried as mutable state, which keeps resume
 * exact. Zero Math.random / Date.now — wind is seeded 2-octave value noise.
 */

export const PHYSICS_DT = 1 / 60;
const SNAP_EVERY_STEPS = 30; // 0.5s at 60Hz
const MAX_CHAINS = 8;

export type Rig2dDriveAt = (paramId: string, timeSec: number) => number;

interface PendulumState {
  theta: number; // radians
  omega: number; // radians / second
}
type ChainState = PendulumState[];

interface CacheEntry {
  snaps: Map<number, ChainState>;
  lastUsed: number;
}
const caches = new Map<string, CacheEntry>();
let useClock = 0;

function hash01(n: number): number {
  let x = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Deterministic 1D value noise in [0, 1] (smoothstep-interpolated lattice). */
export function valueNoise1d(seed: number, t: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  const base = Math.imul(Math.trunc(seed) + 1, 374761393);
  const a = hash01(base + Math.imul(i, 668265263));
  const b = hash01(base + Math.imul(i + 1, 668265263));
  return a + (b - a) * u;
}

function windForce(chain: Rig2dPhysicsChain, tSec: number): number {
  const wind = chain.wind;
  if (!wind || wind.amplitude <= 0) return 0;
  const f = Math.max(0.001, wind.frequencyHz);
  const n = valueNoise1d(wind.gustSeed, tSec * f) * 0.7 + valueNoise1d(wind.gustSeed + 777, tSec * f * 2.3) * 0.3;
  return (n - 0.5) * 2 * wind.amplitude;
}

function stepChain(
  chain: Rig2dPhysicsChain,
  state: ChainState,
  stepIndex: number,
  preRollSteps: number,
  driveAt: Rig2dDriveAt,
): ChainState {
  const tSec = (stepIndex - preRollSteps) * PHYSICS_DT;
  let tiltDeg = 0;
  let impulse = 0;
  for (const input of chain.inputs) {
    const v = driveAt(input.paramId, tSec);
    if (input.kind === 'angle') {
      tiltDeg += input.weight * v;
    } else {
      const pv = driveAt(input.paramId, tSec - PHYSICS_DT);
      impulse += (input.weight * (v - pv)) / PHYSICS_DT;
    }
  }
  const tiltRad = (tiltDeg * Math.PI) / 180;
  const wind = windForce(chain, tSec);
  return state.map((p, i) => {
    const pend = chain.pendulums[i];
    const k = pend.stiffness / pend.mass;
    const c = (1 - pend.damping) * 10;
    const alpha = -k * Math.sin(p.theta - tiltRad) - c * p.omega + impulse * 0.01 + wind * pend.stiffness * 0.05;
    let omega = p.omega + alpha * PHYSICS_DT;
    let theta = p.theta + omega * PHYSICS_DT;
    const maxRad = (pend.maxAngleDeg * Math.PI) / 180;
    if (theta > maxRad) {
      theta = maxRad;
      omega *= 0.4;
    } else if (theta < -maxRad) {
      theta = -maxRad;
      omega *= 0.4;
    }
    return { theta, omega };
  });
}

function evictIfNeeded(): void {
  while (caches.size > MAX_CHAINS) {
    let oldestKey: string | null = null;
    let oldest = Infinity;
    for (const [key, entry] of caches) {
      if (entry.lastUsed < oldest) {
        oldest = entry.lastUsed;
        oldestKey = key;
      }
    }
    if (!oldestKey) return;
    caches.delete(oldestKey);
  }
}

/**
 * Evaluate one physics chain at tSec. Returns additive param deltas
 * (pendulum angle in degrees * output scale, summed per target param).
 * `cacheKey` must change whenever the chain or its drive curves change
 * (the rig evaluator derives it from a content hash).
 */
export function evaluatePhysics2dChain(
  chain: Rig2dPhysicsChain,
  driveAt: Rig2dDriveAt,
  tSec: number,
  cacheKey: string,
): Map<string, number> {
  const preRollSteps = Math.round(chain.preRollSec / PHYSICS_DT);
  const sFloat = Math.max(0, (tSec + chain.preRollSec) / PHYSICS_DT);
  const s0 = Math.floor(sFloat);
  const frac = sFloat - s0;

  let entry = caches.get(cacheKey);
  if (!entry) {
    entry = { snaps: new Map(), lastUsed: ++useClock };
    caches.set(cacheKey, entry);
    evictIfNeeded();
  }
  entry.lastUsed = ++useClock;

  const zeroState: ChainState = chain.pendulums.map(() => ({ theta: 0, omega: 0 }));
  if (!entry.snaps.has(0)) entry.snaps.set(0, zeroState.map((s) => ({ ...s })));

  let snapStep = 0;
  let state: ChainState = entry.snaps.get(0)!;
  for (const [step, snap] of entry.snaps) {
    if (step <= s0 && step > snapStep) {
      snapStep = step;
      state = snap;
    }
  }

  // Integrate from the snapshot to s0 (inclusive), then one extra step for
  // the sub-step interpolation endpoint. Snapshots are pure: stepChain
  // never mutates its input state.
  let cursor = state;
  for (let s = snapStep; s <= s0; s++) {
    if (s > snapStep && s % SNAP_EVERY_STEPS === 0 && !entry.snaps.has(s)) {
      entry.snaps.set(s, cursor.map((p) => ({ ...p })));
    }
    const next = stepChain(chain, cursor, s, preRollSteps, driveAt);
    if (s === s0) {
      const theta0 = cursor.map((p) => p.theta);
      const theta1 = next.map((p) => p.theta);
      const out = new Map<string, number>();
      for (const output of chain.outputs) {
        const pend = chain.pendulums[output.pendulumIndex];
        if (!pend) continue;
        const a0 = theta0[output.pendulumIndex] ?? 0;
        const a1 = theta1[output.pendulumIndex] ?? 0;
        const deg = ((a0 + (a1 - a0) * frac) * 180) / Math.PI;
        out.set(output.targetParamId, (out.get(output.targetParamId) ?? 0) + deg * output.scale);
      }
      return out;
    }
    cursor = next;
  }
  return new Map();
}

/** Test/maintenance helpers. */
export function clearPhysics2dCaches(): void {
  caches.clear();
}
export function physics2dCacheSize(): number {
  return caches.size;
}
