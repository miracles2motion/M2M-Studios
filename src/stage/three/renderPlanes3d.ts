import type { BeatNode, MotionDoc, StageLayer } from '../../types/motionDoc';

export type Model3dRenderPlane = 'behind2d' | 'above2d';
export type RenderPlanePass = Model3dRenderPlane | 'all';

/**
 * Lightweight editor check; the procedural renderer's assembly list is guarded
 * by parity tests (derived from assembly3dSchema.options). v0.14.6: this list
 * lagged the renderer and omitted ParametricScript3D, so parametric beats never
 * mounted the WebGL stage and every parametric layer fell into the
 * "UPLOAD A GLB MODEL" placeholder.
 */
export function isProceduralForegroundAssembly(assembly: StageLayer['assembly3d']): boolean {
  return assembly === 'Primitive3D' || assembly === 'VoxelSwarm3D' || assembly === 'Asset3D' || assembly === 'Scene3D' || assembly === 'Group3D' || assembly === 'ShaderStage3D' || assembly === 'ParametricScript3D' || assembly === 'Extrude3D' || assembly === 'Sheet3D' || assembly === 'Lathe3D' || assembly === 'Tube3D' || assembly === 'CSG3D' || assembly === 'Text3D';
}

/** A procedural assembly is authored artwork; a missing CustomGlb is not a substitute model. */
export function model3dHasRenderableSource(layer: Pick<StageLayer, 'assembly3d' | 'glbDataUrl'> & Partial<Pick<StageLayer, 'thingInstance'>>): boolean {
  return isProceduralForegroundAssembly(layer.assembly3d) || Boolean(layer.glbDataUrl || layer.thingInstance?.thingId);
}

/**
 * Volumetric 3D gate shared by the Stage camera plane (`cameraPlaneActive`) and
 * the Canvas export pass so the DOM and bitmap surfaces always agree.
 *
 * v0.12.12 Part 1.2 — STRICT per-beat classification: returns `true` only when
 * the ACTIVE beat itself carries 3D content or an effective 3D/silhouette
 * background. Document-level settings (`renderMode`, `dimensionProfile`,
 * `background.floorMode`, `postFx`, `splatBackground`, `envPreset`,
 * `lightingRig`, or a model3d layer on a different beat) must NEVER mark a
 * pure-2D beat volumetric — otherwise the 2D camera plane stays frozen on
 * pure-2D beats inside `hybridCinema` / mixed `2d+3d` documents.
 */
export function hasVolumetric3dBeat(_doc: MotionDoc, effectiveBeatDoc: MotionDoc, beat: BeatNode): boolean {
  // `effectiveBeatDoc` comes from resolveBeatEffectiveDoc — honors an enabled
  // beat.backgroundOverride.family and falls back to the document background.
  const bg = effectiveBeatDoc.background;
  return (
    bg.family === 'threeWorld' ||
    Boolean(bg.flatSilhouetteMode) ||
    (bg.silhouetteFlashAtPct ?? 0) > 0 ||
    beat.layers.some(
      (l) =>
        (l.kind === 'model3d' && model3dHasRenderableSource(l)) ||
        (l.kind === 'rig_anchor' && l.rig?.dimension === '3d') ||
        // v0.17 PR3: a worldPlane3d vector/rig2d layer hosts its artwork in
        // the WebGL pass — the beat is volumetric even with no model3d layer.
        ((l.kind === 'vector' || l.kind === 'rig2d') && Boolean(l.worldPlane3d?.enabled)),
    )
  );
}

/**
 * Whether the WebGL pass must run for this beat — separate from
 * `hasVolumetric3dBeat` so a document-level splat cloud (a background effect,
 * not beat 3D content) still renders on pure-2D beats without closing their
 * 2D camera plane. Stage canvas mount and export `renderPass` share this.
 */
export function wantsThreePassCanvas(doc: MotionDoc, effectiveBeatDoc: MotionDoc, beat: BeatNode): boolean {
  // v0.14.6: physicalSky is a background effect (same precedent as splat) — it
  // mounts the WebGL stage for its dome/IBL without closing the 2D camera
  // plane (hasVolumetric3dBeat stays false on pure-2D beats).
  return (
    hasVolumetric3dBeat(doc, effectiveBeatDoc, beat) ||
    Boolean(doc.background.splatBackground) ||
    effectiveBeatDoc.background.envPreset === 'physicalSky'
  );
}

/**
 * v0.14.9 (Fix 5): the Rayleigh/Mie dome owns the backdrop whenever the
 * EFFECTIVE envPreset is `physicalSky` — including a beat that reaches it
 * through `backgroundOverride.envPreset` while `family` stays `"solid"`.
 * Background passes must stay transparent in that case so no solid-colour
 * fill can paint an opaque wall over `bgScene`.
 */
export function physicalSkyOwnsBackdrop(
  background: Pick<MotionDoc['background'], 'envPreset'> | undefined
): boolean {
  return background?.envPreset === 'physicalSky';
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
