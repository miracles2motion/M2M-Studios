import * as THREE from 'three';
import { PackedSplats, SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import type { SplatBackground } from '../../types/motionDoc';
import { reportWasmFallback } from './wasmFallback';

/**
 * Blueprint R7 / Pillar 5: procedural Gaussian splat background, built on Spark (approved dependency).
 *
 * The cloud is generated from a seed, not loaded from a file. No network fetch and no bundled asset.
 * `splatBackgroundSpecs` is pure: Stage and export call it with the same config and get the same splats.
 * `createSplatBackground` wraps the specs in a Spark `SplatMesh`. Its `initialized` promise must resolve
 * before the first export frame.
 */
export interface SplatSpec {
  center: [number, number, number];
  scale: number;
  opacity: number;
  hue: number;
}

function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function splatBackgroundSpecs(cfg: SplatBackground): SplatSpec[] {
  const rnd = mulberry(cfg.seed);
  const out: SplatSpec[] = [];
  for (let i = 0; i < cfg.count; i++) {
    // Uniform inside a shell: radius from cube root keeps density even, and the shell keeps the centre clear.
    const u = rnd();
    const v = rnd() * 2 - 1;
    const theta = rnd() * Math.PI * 2;
    const r = cfg.spread * (0.35 + 0.65 * Math.cbrt(u));
    const ring = Math.sqrt(1 - v * v);
    out.push({
      center: [r * ring * Math.cos(theta), r * v * 0.6, r * ring * Math.sin(theta)],
      scale: 0.04 + rnd() * 0.12,
      opacity: cfg.opacity * (0.35 + rnd() * 0.65),
      hue: rnd(),
    });
  }
  return out;
}

/** Colour is a hue walk from a cool blue to a warm amber. Pure and deterministic. */
export function splatHueRgb(hue: number): [number, number, number] {
  const h = 0.6 - hue * 0.45;
  const c = new THREE.Color().setHSL(((h % 1) + 1) % 1, 0.6, 0.62);
  return [c.r, c.g, c.b];
}

export function createSplatBackground(cfg: SplatBackground): SplatMesh {
  const specs = splatBackgroundSpecs(cfg);
  const identity = new THREE.Quaternion();
  return new SplatMesh({
    maxSplats: specs.length,
    constructSplats: (packed: PackedSplats) => {
      for (const s of specs) {
        const [r, g, b] = splatHueRgb(s.hue);
        packed.pushSplat(
          new THREE.Vector3(...s.center),
          new THREE.Vector3(s.scale, s.scale, s.scale),
          identity,
          s.opacity,
          new THREE.Color(r, g, b),
        );
      }
    },
  });
}

/** One Spark renderer per WebGL renderer, attached to the background scene. */
const sparkByRenderer = new WeakMap<THREE.WebGLRenderer, SparkRenderer>();
export function attachSparkRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene): SparkRenderer {
  let spark = sparkByRenderer.get(renderer);
  if (!spark) {
    spark = new SparkRenderer({ renderer });
    sparkByRenderer.set(renderer, spark);
  }
  if (spark.parent !== scene) scene.add(spark);
  return spark;
}

export function disposeSplatMesh(obj: THREE.Object3D): void {
  const disposable = obj as THREE.Object3D & { dispose?: () => void };
  if (typeof disposable.dispose === 'function') {
    try { disposable.dispose(); } catch { /* ignore */ }
  }
}

export function disposeSplatRenderer(renderer: THREE.WebGLRenderer): void {
  const spark = sparkByRenderer.get(renderer);
  if (!spark) return;
  spark.removeFromParent();
  const disposable = spark as unknown as { dispose?: () => void };
  if (typeof disposable.dispose === 'function') {
    try { disposable.dispose(); } catch { /* ignore */ }
  }
  sparkByRenderer.delete(renderer);
}

/**
 * Safe initialization boundary (v0.12.12 Part 1.1) shared by Live Stage and
 * Canvas/Storyboard/MP4 export: attaches the Spark renderer, builds the seeded
 * mesh and awaits first initialization. Any WebAssembly/CSP failure (production
 * CSP without `'wasm-unsafe-eval'`, sandboxed webviews) is reported through the
 * shared fallback sink and resolved to `null` — callers skip the splat pass
 * instead of hard-crashing the whole frame or export.
 */
export async function initSplatBackgroundPass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  group: THREE.Object3D,
  cfg: SplatBackground
): Promise<SplatMesh | null> {
  let mesh: SplatMesh | null = null;
  try {
    attachSparkRenderer(renderer, scene);
    mesh = createSplatBackground(cfg);
    group.add(mesh);
    await mesh.initialized;
    return mesh;
  } catch (err) {
    if (mesh) {
      try {
        group.remove(mesh);
        disposeSplatMesh(mesh);
      } catch { /* best-effort cleanup of the half-built mesh */ }
    }
    reportWasmFallback('splatBackground', err);
    return null;
  }
}
