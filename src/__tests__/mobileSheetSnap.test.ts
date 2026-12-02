import { describe, expect, it } from 'vitest';
import { SHEET_PEEK_PX, clampSheetHeight, nearestSheetSnap, sheetSnapHeightPx } from '../shell/sheetSnap';

/**
 * Layout B overlay drawer: the canvas frame is static; the sheet floats over
 * it and snaps minimised (peek) / midway (half) / full.
 */
describe('mobile sheet snap math', () => {
  const container = 800;

  it('resolves the three snap heights against the stage container', () => {
    expect(sheetSnapHeightPx('peek', container)).toBe(SHEET_PEEK_PX);
    expect(sheetSnapHeightPx('half', container)).toBe(416);
    expect(sheetSnapHeightPx('full', container)).toBe(800);
  });

  it('clamps drags between minimised and full', () => {
    expect(clampSheetHeight(20, container)).toBe(SHEET_PEEK_PX);
    expect(clampSheetHeight(9999, container)).toBe(800);
    expect(clampSheetHeight(300, container)).toBe(300);
  });

  it('snaps a released drag to the nearest resting point', () => {
    expect(nearestSheetSnap(SHEET_PEEK_PX + 30, container)).toBe('peek');
    expect(nearestSheetSnap(390, container)).toBe('half');
    expect(nearestSheetSnap(760, container)).toBe('full');
    // Exactly midway between half and full tips to the closer one in px.
    expect(nearestSheetSnap(600, container)).toBe('half');
    expect(nearestSheetSnap(620, container)).toBe('full');
  });
});
