import type { BeatNode, MotionDoc, StageLayer } from '../../types/motionDoc';

export type Model3dRenderPlane = 'behind2d' | 'above2d';
export type RenderPlanePass = Model3dRenderPlane | 'all';

/** Lightweight editor check; the procedural renderer's assembly list is guarded by parity tests. */
export function isProceduralForegroundAssembly(assembly: StageLayer['assembly3d']): boolean {
  return assembly === 'Primitive3D' || assembly === 'VoxelSwarm3D' || assembly === 'Asset3D' || assembly === 'Scene3D' || assembly === 'Group3D' || assembly === 'ShaderStage3D' || assembly === 'Extrude3D' || assembly === 'Sheet3D' || assembly === 'Lathe3D' || assembly === 'Tube3D' || assembly === 'CSG3D' || assembly === 'Text3D';
}

/** A procedural assembly is authored artwork; a missing CustomGlb is not a substitute model. */
export function model3dHasRenderableSource(layer: Pick<StageLayer, 'assembly3d' | 'glbDataUrl'> & Partial<Pick<StageLayer, 'thingInstance'>>): boolean {
  return isProceduralForegroundAssembly(layer.assembly3d) || Boolean(layer.glbDataUrl || layer.thingInstance?.thingId);
}

/**
 * Volumetric 3D gate shared by the Stage camera plane (`cameraPlaneActive`) and
 * the Canvas export pass so the DOM and bitmap surfaces always agree. A
 * model3d layer without a renderable source (e.g. a missing CustomGlb) must
 * not volumetric-ize the beat on either surface — otherwise Stage keeps its
 * 2D camera plane while export silently drops the authored camera transform.
 */
export function hasVolumetric3dBeat(doc: MotionDoc, effectiveBeatDoc: MotionDoc, beat: BeatNode): boolean {
  return (
    doc.renderMode === '3dTactileClay' ||
    doc.renderMode === 'hybridCinema' ||
    doc.background.family === 'threeWorld' ||
    effectiveBeatDoc.background.family === 'threeWorld' ||
    Boolean(doc.background.flatSilhouetteMode) ||
    (doc.background.silhouetteFlashAtPct ?? 0) > 0 ||
    beat.layers.some(
      (l) => (l.kind === 'model3d' && model3dHasRenderableSource(l)) || (l.kind === 'rig_anchor' && l.rig?.dimension === '3d'),
    )
  );
}

/** Beat override wins; a document value is a default for all beats. */
export function foregroundSplitZ(doc: Pick<MotionDoc, 'foregroundSplitZ'>, beat: Pick<BeatNode, 'foregroundSplitZ'>): number | undefined {
  return beat.foregroundSplitZ ?? doc.foregroundSplitZ;
}

/** Explicit planes win. Without an explicit plane, split by z when configured, otherwise preserve legacy behind2d. */
export function model3dRenderPlane(layer: Pick<StageLayer, 'renderPlane' | 'z'>, splitZ?: number): Model3dRenderPlane {
  if (layer.renderPlane) return layer.renderPlane;
  return splitZ !== undefined && layer.z > splitZ ? 'above2d' : 'behind2d';
}

export function hasAbove3dLayers(doc: Pick<MotionDoc, 'foregroundSplitZ'>, beat: Pick<BeatNode, 'foregroundSplitZ' | 'layers'>): boolean {
  const split = foregroundSplitZ(doc, beat);
  return beat.layers.some((layer) => layer.kind === 'model3d' && model3dRenderPlane(layer, split) === 'above2d');
}

export function layerIn3dPass(layer: Pick<StageLayer, 'renderPlane' | 'z'>, pass: RenderPlanePass, splitZ?: number): boolean {
  return pass === 'all' || model3dRenderPlane(layer, splitZ) === pass;
}

/** CSS stacking index for ordinary 2D beat layers. Preserve legacy integer indices when there is no split. */
export function beatLayerStackZ(layer: Pick<StageLayer, 'z'>, splitZ?: number): number {
  const z = layer.z ?? 0;
  return splitZ === undefined ? Math.max(2, Math.min(34, 18 + Math.round(z * 0.06))) : Math.max(2, Math.min(34, 18 + z * 0.06));
}

/** The 3D foreground sits between 2D layers at or below splitZ and layers strictly above it. */
export function above3dStackZ(splitZ?: number): number {
  return splitZ === undefined ? 35 : Math.max(2.001, Math.min(34.001, 18 + splitZ * 0.06 + 0.001));
}
