import type { Mesh } from 'three';
import { buildAsset } from '../engine3d/buildAsset';
import { registerAssetDocLinter, type QACheckItem } from './lintMotionDoc';
import type { MotionDoc } from '../types/motionDoc';
// Side effect: registers the paper-backed vector ink measurement with layerBounds
// (v0.14.0 G1/G2 — same dynamic-import window as the Asset3D linter).
import '../vector/vectorBounds';

/**
 * Phase A asset lints (not found, clamped params, reduced detail, over budget)
 * computed from the exact same buildAsset the Stage and Export render with.
 *
 * v0.14.0 (G1): this module is the ONLY home of the buildAsset import for QA —
 * `lintMotionDoc` stays three-free so the /projects entry graph ships zero
 * bytes of three/spark/rapier. The studio registers the linter with a dynamic
 * import after mount; every lintMotionDoc call afterwards includes asset
 * warnings exactly as before the split.
 */
export function collectAssetDocLints(doc: MotionDoc): { checks: QACheckItem[]; penalty: number } {
  const checks: QACheckItem[] = [];
  let penalty = 0;
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.assembly3d !== 'Asset3D') continue;
      const built = buildAsset({ asset: layer.asset, params: layer.params, material3d: layer.material3d });
      built.object.traverse((o) => { const mesh = o as Mesh; if (mesh.isMesh) mesh.geometry.dispose(); });
      for (const lint of built.lints) {
        if (lint.level !== 'warn') continue;
        checks.push({ id: `asset-${layer.id}`, severity: 'warn', category: 'spatial', message: `Asset "${layer.asset ?? ''}": ${lint.msg}`, beatId: beat.id });
        penalty += 5;
      }
    }
  }
  return { checks, penalty };
}

registerAssetDocLinter(collectAssetDocLints);
