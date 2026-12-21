/**
 * v0.14.0 (G1): pure viewBox parsing with zero geometry deps. pathEditing
 * (paper/svgpath) re-exports it for compatibility; containerGeometry and the
 * lint/contrast entry graph import THIS leaf so paper never reaches entry JS.
 */
export interface VectorViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export function parseVectorViewBox(value?: string): VectorViewBox {
  const n = (value ?? '0 0 100 100')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0
    ? { minX: n[0], minY: n[1], width: n[2], height: n[3] }
    : { minX: 0, minY: 0, width: 100, height: 100 };
}
