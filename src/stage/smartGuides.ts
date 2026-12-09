/**
 * Milestone B (Phase 5 item 10): magnetic smart guides + Alt distance HUD.
 *
 * Pure geometry shared by the Stage drag handler (and unit tests). Given the
 * dragged layer's box and its siblings, it snaps the dragged box's
 * left/center/right (x) and top/center/bottom (y) edges to matching sibling
 * edges within `thresholdPct`, returning the snapped position, the guide
 * lines to paint, and the distances the Alt HUD displays. Preview-only
 * affordance: no document mutation, no export impact — the caller applies the
 * snapped position through the existing live-drag path.
 */

export interface SmartGuideBox {
  id: string;
  x: number;
  y: number;
  widthPct: number;
  heightScale?: number;
  /** Resolved box height in stage percent; falls back to widthPct when absent. */
  heightPct?: number;
}

export interface GuideLine {
  axis: 'v' | 'h';
  /** Stage-percent position of the guide line. */
  pos: number;
}

export interface GuideDistance {
  axis: 'x' | 'y';
  /** Signed gap in stage percent (0 when snapped flush). */
  value: number;
  label: string;
}

export interface SmartSnapResult {
  x: number;
  y: number;
  snappedX: boolean;
  snappedY: boolean;
  guides: GuideLine[];
  distances: GuideDistance[];
}

const GUIDE_SEEN_EPS = 1e-6;

function boxEdges(box: SmartGuideBox): { xs: number[]; ys: number[]; w: number; h: number } {
  const w = Math.max(0, box.widthPct);
  const h = Math.max(0, box.heightPct ?? box.widthPct * (box.heightScale ?? 1));
  return {
    xs: [box.x - w / 2, box.x, box.x + w / 2],
    ys: [box.y - h / 2, box.y, box.y + h / 2],
    w,
    h,
  };
}

export function computeSmartSnap(
  moving: SmartGuideBox,
  siblings: readonly SmartGuideBox[],
  thresholdPct = 1.2
): SmartSnapResult {
  const guides: GuideLine[] = [];
  const distances: GuideDistance[] = [];
  const self = boxEdges(moving);
  let bestDx = 0;
  let bestDy = 0;
  let bestAbsX = Math.max(0.05, thresholdPct);
  let bestAbsY = Math.max(0.05, thresholdPct);
  let snapXPos: number | undefined;
  let snapYPos: number | undefined;

  for (const sib of siblings) {
    if (sib.id === moving.id) continue;
    const other = boxEdges(sib);
    for (const sx of self.xs) {
      for (const ox of other.xs) {
        const dx = ox - sx;
        if (Math.abs(dx) < bestAbsX - GUIDE_SEEN_EPS) {
          bestAbsX = Math.abs(dx);
          bestDx = dx;
          snapXPos = ox;
        }
      }
    }
    for (const sy of self.ys) {
      for (const oy of other.ys) {
        const dy = oy - sy;
        if (Math.abs(dy) < bestAbsY - GUIDE_SEEN_EPS) {
          bestAbsY = Math.abs(dy);
          bestDy = dy;
          snapYPos = oy;
        }
      }
    }
  }

  const snappedX = snapXPos !== undefined;
  const snappedY = snapYPos !== undefined;
  const x = snappedX ? moving.x + bestDx : moving.x;
  const y = snappedY ? moving.y + bestDy : moving.y;
  if (snappedX && snapXPos !== undefined) {
    guides.push({ axis: 'v', pos: snapXPos });
    distances.push({ axis: 'x', value: 0, label: `x ${snapXPos.toFixed(1)}` });
  }
  if (snappedY && snapYPos !== undefined) {
    guides.push({ axis: 'h', pos: snapYPos });
    distances.push({ axis: 'y', value: 0, label: `y ${snapYPos.toFixed(1)}` });
  }
  /* Alt-HUD gap readout: nearest horizontal / vertical gap to any sibling
     edge, even when outside the snap threshold. */
  if (!snappedX || !snappedY) {
    let gapX = Number.POSITIVE_INFINITY;
    let gapY = Number.POSITIVE_INFINITY;
    for (const sib of siblings) {
      if (sib.id === moving.id) continue;
      const other = boxEdges(sib);
      const dx =
        Math.min(
          Math.abs(self.xs[0] - other.xs[2]),
          Math.abs(self.xs[2] - other.xs[0]),
          Math.abs(self.xs[1] - other.xs[1])
        ) * Math.sign(sib.x - moving.x || 1);
      const dy =
        Math.min(
          Math.abs(self.ys[0] - other.ys[2]),
          Math.abs(self.ys[2] - other.ys[0]),
          Math.abs(self.ys[1] - other.ys[1])
        ) * Math.sign(sib.y - moving.y || 1);
      if (Math.abs(dx) < Math.abs(gapX)) gapX = dx;
      if (Math.abs(dy) < Math.abs(gapY)) gapY = dy;
    }
    if (!snappedX && Number.isFinite(gapX)) distances.push({ axis: 'x', value: gapX, label: `Δx ${gapX.toFixed(1)}` });
    if (!snappedY && Number.isFinite(gapY)) distances.push({ axis: 'y', value: gapY, label: `Δy ${gapY.toFixed(1)}` });
  }
  return { x, y, snappedX, snappedY, guides, distances };
}
