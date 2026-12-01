import { describe, expect, it } from 'vitest';
import { addLineNodeAfter, closeVectorPath, compoundVectorPaths, convertVectorNodeType, countVectorAnchors, deleteVectorNode, flipVectorPath, joinVectorPaths, listVectorNodes, moveVectorHandle, moveVectorNode, normalizeVectorPath, openVectorPath, pencilPointsToPath, reverseVectorPath, setSymmetricVectorHandle, simplifyVectorPath, splitVectorPathAtNode, parseVectorViewBox, rotateVectorPath, vectorPrimitiveToPath } from '../vector/pathEditing';

describe('Phase 4 — Vector Path Workbench foundation', () => {
  const square = 'M 10 20 L 30 20 L 30 40 L 10 40 Z';

  it('parses safe viewBoxes and falls back deterministically', () => {
    expect(parseVectorViewBox('10 20 40 80')).toEqual({ minX: 10, minY: 20, width: 40, height: 80 });
    expect(parseVectorViewBox('broken')).toEqual({ minX: 0, minY: 0, width: 100, height: 100 });
  });

  it('flips editable paths around the real viewBox center', () => {
    expect(flipVectorPath(square, '0 0 100 100', 'horizontal')).toContain('M90 20');
    expect(flipVectorPath(square, '0 0 100 100', 'vertical')).toContain('M10 80');
  });

  it('rotates path geometry without converting it to raster content', () => {
    const rotated = rotateVectorPath(square, '0 0 100 100', 90);
    expect(rotated).toContain('M80 10');
    expect(rotated).toContain('Z');
  });

  it('converts parametric primitives into genuine editable path geometry', () => {
    expect(vectorPrimitiveToPath('star', 5, 0.48)).toMatch(/^M/);
    expect(countVectorAnchors(vectorPrimitiveToPath('star', 5, 0.48))).toBeGreaterThanOrEqual(10);
    expect(vectorPrimitiveToPath('roundedRectangle')).toContain('Q');
    expect(vectorPrimitiveToPath('spiral')).toContain(' L ');
  });

  it('edits anchors, Bezier handles, closure, and node deletion without rasterizing', () => {
    const curve = 'M 10 10 C 20 0 80 100 90 90 Z';
    const nodes = listVectorNodes(curve);
    expect(nodes).toHaveLength(2);
    expect(nodes[0].outHandle).toEqual({ x: 20, y: 0 });
    expect(nodes[1].inHandle).toEqual({ x: 80, y: 100 });
    expect(moveVectorNode(curve, nodes[1].index, 75, 65)).toContain('75 65');
    expect(moveVectorHandle(curve, nodes[0].index, 'out', 25, 5)).toContain('C25 5');
    expect(openVectorPath(curve)).not.toMatch(/Z$/i);
    expect(closeVectorPath(openVectorPath(curve))).toMatch(/Z$/i);
    expect(listVectorNodes(deleteVectorNode(curve, nodes[1].index))).toHaveLength(1);
  });

  it('creates, simplifies, and reverses pencil paths deterministically', () => {
    const pencil = pencilPointsToPath([{ x: 0, y: 0 }, { x: 25, y: 0.1 }, { x: 50, y: 0 }, { x: 100, y: 100 }], 0.5);
    expect(listVectorNodes(pencil).length).toBe(3);
    const simplified = simplifyVectorPath('M 0 0 L 25 0.1 L 50 0 L 100 100', 0.5);
    expect(listVectorNodes(simplified).length).toBe(3);
    const reversed = reverseVectorPath('M 0 0 L 50 0 L 100 100 Z');
    expect(listVectorNodes(reversed)[0]).toMatchObject({ x: 100, y: 100 });
    expect(reversed).toMatch(/Z$/i);
  });

  it('adds, splits, joins, and compounds path structures', () => {
    const base = 'M 0 0 L 50 0 L 100 100';
    expect(listVectorNodes(addLineNodeAfter(base, 1, 75, 50))).toHaveLength(4);
    const split = splitVectorPathAtNode(base, 1);
    expect(split).not.toBeNull();
    expect(listVectorNodes(split![0])).toHaveLength(2);
    expect(listVectorNodes(split![1])).toHaveLength(2);
    expect(listVectorNodes(joinVectorPaths(split![0], split![1]))).toHaveLength(3);
    const compound = compoundVectorPaths(['M 0 0 L 100 0 L 100 100 Z', 'M 25 25 L 25 75 L 75 75 Z']);
    expect((compound.match(/M/g) ?? [])).toHaveLength(2);
  });

  it('converts corner, smooth, and symmetric nodes with paired handles', () => {
    const line = 'M 0 0 L 50 50 L 100 0';
    const smooth = convertVectorNodeType(line, 1, 'smooth');
    expect(listVectorNodes(smooth)[1].command).toBe('C');
    const symmetric = setSymmetricVectorHandle(smooth, 1, 'out', 40, 40);
    const node = listVectorNodes(symmetric)[1];
    expect(node.outHandle).toEqual({ x: 40, y: 40 });
    expect(node.inHandle).toEqual({ x: 60, y: 60 });
    expect(listVectorNodes(convertVectorNodeType(smooth, 1, 'corner'))[1].command).toBe('L');
  });

  it('normalizes arbitrary viewBox geometry into editable 0–100 coordinates', () => {
    const normalized = normalizeVectorPath(square, '10 20 20 20');
    expect(normalized.viewBox).toBe('0 0 100 100');
    expect(normalized.pathData).toContain('M0 0');
    expect(normalized.pathData).toContain('100 100');
    expect(countVectorAnchors(square)).toBe(4);
  });
});
