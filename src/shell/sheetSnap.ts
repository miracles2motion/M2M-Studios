/**
 * Mobile bottom-sheet snap math (Layout B overlay drawer).
 * The sheet floats OVER a static canvas: peek reserves only the tab strip,
 * midway covers half the stage area, full covers all of it. Pure functions —
 * the component owns pointer events; these own the numbers.
 */
export type SheetSnap = 'peek' | 'half' | 'full';

/** Height of the minimised drawer (drag handle + tab bar). The stage frame is
 *  laid out above exactly this strip and never resizes when the sheet moves. */
export const SHEET_PEEK_PX = 104;

export function sheetSnapHeightPx(snap: SheetSnap, containerPx: number): number {
  if (snap === 'peek') return SHEET_PEEK_PX;
  if (snap === 'half') return Math.round(containerPx * 0.52);
  return Math.max(SHEET_PEEK_PX, Math.round(containerPx));
}

export function clampSheetHeight(px: number, containerPx: number): number {
  return Math.min(Math.max(px, SHEET_PEEK_PX), Math.max(SHEET_PEEK_PX, containerPx));
}

export function nearestSheetSnap(heightPx: number, containerPx: number): SheetSnap {
  const candidates: { snap: SheetSnap; px: number }[] = [
    { snap: 'peek', px: sheetSnapHeightPx('peek', containerPx) },
    { snap: 'half', px: sheetSnapHeightPx('half', containerPx) },
    { snap: 'full', px: sheetSnapHeightPx('full', containerPx) },
  ];
  return candidates.reduce((best, candidate) => (Math.abs(candidate.px - heightPx) < Math.abs(best.px - heightPx) ? candidate : best), candidates[0]).snap;
}
