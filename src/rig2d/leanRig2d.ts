import type { MeshRig2d } from '../types/motionDoc';

/**
 * v0.16.1 (Living 2.5D Phase 2): Lean Director control surface for a
 * meshRig2d — params, poses, part/deformer/physics topology with NO
 * geometry (no part vectorLayers, no warp controlPoints). Shared by the
 * Co-Director context serializer and the MCP `inspectRig2dControls`
 * tool so both stay in lockstep; stays well under the 1,800-token Lean
 * budget for any schema-valid rig.
 */
export function leanRig2dControlSurface(rig: MeshRig2d): Record<string, unknown> {
  return {
    viewBox: rig.viewBox,
    params: rig.params.map((p) => ({ id: p.id, label: p.label, min: p.min, defaultValue: p.defaultValue, max: p.max })),
    posePresets: (rig.posePresets ?? []).map((p) => ({ id: p.id, label: p.label, values: p.values })),
    parts: rig.parts.map((part) => ({
      id: part.id,
      drawOrder: part.drawOrder,
      bounds: part.bounds,
      deformerId: part.deformerId,
      clipMaskPartIds: part.clipMaskPartIds,
      visibilityRanges: part.visibilityRanges,
      blendMode: part.blendMode,
      opacity: part.opacity,
      colorSlot: part.colorSlot,
    })),
    warpDeformers: (rig.warpDeformers ?? []).map((d) => ({
      id: d.id,
      parentDeformerId: d.parentDeformerId,
      cols: d.cols,
      rows: d.rows,
      bounds: d.bounds,
      paramIds: d.paramIds,
      keyformCount: d.keyforms.length,
    })),
    rotationDeformers: (rig.rotationDeformers ?? []).map((d) => ({
      id: d.id,
      parentDeformerId: d.parentDeformerId,
      pivot: d.pivot,
      paramIds: d.paramIds,
      keyformCount: d.keyforms.length,
    })),
    physics2d: (rig.physics2d ?? []).map((chain) => ({
      id: chain.id,
      preRollSec: chain.preRollSec,
      inputs: chain.inputs,
      pendulumCount: chain.pendulums.length,
      outputs: chain.outputs,
    })),
    faceRig: rig.faceRig ?? null,
  };
}
