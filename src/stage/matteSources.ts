import type { StageLayer } from '../types/motionDoc';

/**
 * v0.14.0 (G1): pure track-matte source resolution with zero rendering deps.
 * stageContrast imports THIS leaf instead of matteAdjustment, which pulls
 * vectorScene/vectorRendering (paper/svgpath) into the /projects entry graph.
 * matteAdjustment re-exports both functions for every existing importer.
 */
export function resolveTrackMatteSource(
  layers: readonly StageLayer[],
  layer: StageLayer
): StageLayer | undefined {
  const sourceId = layer.trackMatte?.sourceLayerId;
  if (!sourceId || sourceId === layer.id) return undefined;
  return layers.find((candidate) => candidate.id === sourceId);
}

export function hiddenMatteSourceIdsFor(layers: readonly StageLayer[]): Set<string> {
  const ids = new Set<string>();
  for (const candidate of layers) {
    if (!candidate.trackMatte) continue;
    const src = resolveTrackMatteSource(layers, candidate);
    if (src && (src.hideMatteSource || candidate.hideMatteSource) && src.kind !== 'model3d') ids.add(src.id);
  }
  return ids;
}
