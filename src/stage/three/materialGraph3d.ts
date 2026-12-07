import * as THREE from 'three';
import type { MaterialGraphSpec, MaterialGraphRate } from '../../types/motionDoc';

/**
 * Alien-3D roadmap Phase 1: a bounded, allow-listed material graph driven by the musical grid.
 *
 * This is the deterministic evaluator used by both Stage and MP4 export. It takes film time and BPM
 * and returns concrete material values, so there is no wall-clock or per-renderer state. The same
 * function is what a TSL `time` uniform would feed once the WebGPU renderer lands, so behaviour is
 * defined here and shared with that future path.
 *
 * Only the named nodes in `MaterialGraphSpec` are accepted (schema is `.strict()`). A graph cannot
 * run arbitrary code, reference other layers, or read external data.
 */

export const MATERIAL_GRAPH_RATE_MULTIPLIER: Record<MaterialGraphRate, number> = {
  half: 0.5,
  beat: 1,
  bar: 0.25,
};

/** Pulse frequency in Hz for a musical rate. One beat = 60 / bpm seconds. */
export function materialGraphRateHz(rate: MaterialGraphRate, bpm: number): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  return (safeBpm / 60) * MATERIAL_GRAPH_RATE_MULTIPLIER[rate];
}

/** Smooth 0..1 pulse that peaks on the downbeat (t = 0, 1/f, 2/f ...). Deterministic. */
export function materialGraphPulse(timeSec: number, rate: MaterialGraphRate, bpm: number): number {
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  return 0.5 + 0.5 * Math.cos(2 * Math.PI * materialGraphRateHz(rate, bpm) * t);
}

export interface MaterialGraphValues {
  emissiveHex?: string;
  emissiveIntensity?: number;
  roughness?: number;
}

/** Concrete material values for one instant. Absent nodes leave the material untouched. */
export function evaluateMaterialGraph(graph: MaterialGraphSpec | undefined, timeSec: number, bpm: number): MaterialGraphValues {
  if (!graph) return {};
  const values: MaterialGraphValues = {};
  if (graph.emissive) {
    const pulse = materialGraphPulse(timeSec, graph.emissive.rate ?? 'beat', bpm);
    values.emissiveHex = graph.emissive.color;
    values.emissiveIntensity = graph.emissive.peak * pulse;
  }
  if (graph.roughness) {
    const pulse = materialGraphPulse(timeSec, graph.roughness.rate ?? 'beat', bpm);
    const depth = graph.roughness.depth ?? 0.2;
    values.roughness = Math.min(1, Math.max(0, graph.roughness.base + depth * (pulse - 0.5) * 2));
  }
  return values;
}

/** Writes evaluated values onto every lit (standard/physical) mesh material in a foreground group. */
export function applyMaterialGraphToGroup(group: THREE.Object3D, graph: MaterialGraphSpec | undefined, timeSec: number, bpm: number): void {
  if (!graph) return;
  const values = evaluateMaterialGraph(graph, timeSec, bpm);
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData?.isolatedMaterial === true) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue;
      if (values.emissiveHex !== undefined && values.emissiveIntensity !== undefined) {
        material.emissive.set(values.emissiveHex);
        material.emissiveIntensity = values.emissiveIntensity;
      }
      if (values.roughness !== undefined) material.roughness = values.roughness;
    }
  });
}
