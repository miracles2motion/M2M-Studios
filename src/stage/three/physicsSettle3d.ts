import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { reportWasmFallback } from './wasmFallback';

/**
 * Rapier pre-bake (alien-3D roadmap, Phase 7 physics). A seeded voxel pile is simulated once with
 * Rapier at a fixed step, sampled to a compact trajectory table, and then only *read* during Stage
 * playback and MP4 export. Playback never steps physics, so seeks and exports are deterministic.
 *
 * The bake is prepared asynchronously (Rapier's WASM must initialise). Until a bake exists the
 * `physicsSettle` formation falls back to the `wave` formation, so nothing blocks the first frame.
 */

export const SETTLE_LIMITS = {
  minParticles: 2,
  maxParticles: 300,
  durationSec: 2.4,
  sampleHz: 30,
  stepHz: 240,
  solverIterations: 8,
  ballRadius: 0.06,
  groundY: -0.95,
} as const;

export interface SettleBake {
  key: string;
  particleCount: number;
  frameCount: number;
  /** frameCount × particleCount × 3 floats, row-major by frame. */
  positions: Float32Array;
}

const bakes = new Map<string, SettleBake>();
let rapierReady: Promise<typeof RAPIER_NS> | null = null;

export function settleBakeKey(particleCount: number, seed: number): string {
  return `${Math.round(particleCount)}:${Math.round(seed)}`;
}

/** Small seeded PRNG (mulberry32) so every bake with the same inputs is identical. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function ensureRapier(): Promise<typeof RAPIER_NS> {
  if (!rapierReady) {
    rapierReady = import('@dimforge/rapier3d-compat').then(async (mod) => {
      const rapier = mod.default;
      await rapier.init();
      return rapier;
    });
  }
  return rapierReady;
}

/** Simulates the pile and returns the bake. Pure given (particleCount, seed) and the Rapier build. */
export async function bakeSettle(particleCount: number, seed: number): Promise<SettleBake> {
  const count = Math.round(particleCount);
  if (!Number.isFinite(count) || count < SETTLE_LIMITS.minParticles || count > SETTLE_LIMITS.maxParticles) {
    throw new Error(`Physics settle needs between ${SETTLE_LIMITS.minParticles} and ${SETTLE_LIMITS.maxParticles} particles.`);
  }
  const RAPIER = await ensureRapier();
  const random = seededRandom(Math.round(seed) || 1);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / SETTLE_LIMITS.stepHz;
  world.numSolverIterations = SETTLE_LIMITS.solverIterations;

  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, SETTLE_LIMITS.groundY - 0.05, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.05, 2).setFriction(0.6).setRestitution(0.1), ground);

  // Spawn on a non-overlapping grid (spacing > ball diameter) with a small seeded jitter. Overlapping
  // spawns explode the pile and push particles through the floor, so spacing is a hard rule here.
  const spacing = SETTLE_LIMITS.ballRadius * 2 * 1.6;
  const perRow = 5;
  const perLayer = perRow * perRow;
  const bodies: RAPIER_NS.RigidBody[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % perRow;
    const row = Math.floor(i / perRow) % perRow;
    const layer = Math.floor(i / perLayer);
    const x = (col - (perRow - 1) / 2) * spacing + (random() - 0.5) * 0.02;
    const z = (row - (perRow - 1) / 2) * spacing + (random() - 0.5) * 0.02;
    const y = 0.3 + layer * 0.22;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinearDamping(0.4).setAngularDamping(0.6).setCcdEnabled(true)
    );
    world.createCollider(RAPIER.ColliderDesc.ball(SETTLE_LIMITS.ballRadius).setFriction(0.6).setRestitution(0.05).setDensity(1), body);
    bodies.push(body);
  }

  // Floor guard: a dense pile can still tunnel through a thin floor under contact-solver error. After
  // each step, a ball below the floor surface is lifted back to rest and its downward speed is zeroed.
  // It is deterministic (same inputs, same output) and only bounds the error; it is not a substitute
  // for a converged solver.
  const floorCentreY = SETTLE_LIMITS.groundY + SETTLE_LIMITS.ballRadius;
  const stepWorld = () => {
    world.step();
    for (const body of bodies) {
      const t = body.translation();
      if (t.y < floorCentreY) {
        body.setTranslation({ x: t.x, y: floorCentreY, z: t.z }, true);
        const v = body.linvel();
        if (v.y < 0) body.setLinvel({ x: v.x, y: 0, z: v.z }, true);
      }
    }
  };

  const frameCount = Math.round(SETTLE_LIMITS.durationSec * SETTLE_LIMITS.sampleHz) + 1;
  const stepsPerSample = Math.round(SETTLE_LIMITS.stepHz / SETTLE_LIMITS.sampleHz);
  const positions = new Float32Array(frameCount * count * 3);
  for (let frame = 0; frame < frameCount; frame++) {
    if (frame > 0) for (let s = 0; s < stepsPerSample; s++) stepWorld();
    for (let i = 0; i < count; i++) {
      const t = bodies[i].translation();
      const base = (frame * count + i) * 3;
      positions[base] = t.x;
      positions[base + 1] = t.y;
      positions[base + 2] = t.z;
    }
  }
  world.free();
  return { key: settleBakeKey(count, seed), particleCount: count, frameCount, positions };
}

/** Warms the cache. Stage and export call this before the first frame; repeat calls reuse the bake. */
export async function prepareSettleBake(particleCount: number, seed: number): Promise<SettleBake | null> {
  const key = settleBakeKey(particleCount, seed);
  const cached = bakes.get(key);
  if (cached) return cached;
  try {
    const bake = await bakeSettle(particleCount, seed);
    bakes.set(key, bake);
    return bake;
  } catch (err) {
    // v0.12.12 Part 1.1: a blocked/unavailable WASM build (CSP without
    // 'wasm-unsafe-eval', sandboxed webview) must never crash Stage or an
    // export. No bake is cached, so `getSettleBake` stays undefined and
    // `proceduralForeground3d` deterministically falls back to `wave`.
    reportWasmFallback('physicsSettle', err);
    return null;
  }
}

export function getSettleBake(particleCount: number, seed: number): SettleBake | undefined {
  return bakes.get(settleBakeKey(particleCount, seed));
}

/** Linear interpolation between sampled frames; time is clamped to the baked range. */
export function sampleSettlePosition(bake: SettleBake, index: number, timeSec: number): [number, number, number] {
  const i = Math.min(bake.particleCount - 1, Math.max(0, index));
  const t = Math.min(Math.max(0, Number.isFinite(timeSec) ? timeSec : 0), (bake.frameCount - 1) / SETTLE_LIMITS.sampleHz);
  const f = t * SETTLE_LIMITS.sampleHz;
  const f0 = Math.floor(f);
  const f1 = Math.min(bake.frameCount - 1, f0 + 1);
  const k = f - f0;
  const a = (f0 * bake.particleCount + i) * 3;
  const b = (f1 * bake.particleCount + i) * 3;
  return [
    bake.positions[a] + (bake.positions[b] - bake.positions[a]) * k,
    bake.positions[a + 1] + (bake.positions[b + 1] - bake.positions[a + 1]) * k,
    bake.positions[a + 2] + (bake.positions[b + 2] - bake.positions[a + 2]) * k,
  ];
}

/** True for a voxel swarm that uses the Rapier formation; used by Stage and export preload. */
export function isSettleSwarmLayer(layer: { assembly3d?: string; swarmFormation?: string }): boolean {
  return layer.assembly3d === 'VoxelSwarm3D' && layer.swarmFormation === 'physicsSettle';
}

/** Test and tooling helper. Never called during playback. */
export function clearSettleBakes(): void {
  bakes.clear();
}
