import svgpath from 'svgpath';

export interface VectorViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export function parseVectorViewBox(value?: string): VectorViewBox {
  const nums = (value ?? '0 0 100 100').trim().split(/[\s,]+/).map(Number);
  if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
    return { minX: nums[0], minY: nums[1], width: nums[2], height: nums[3] };
  }
  return { minX: 0, minY: 0, width: 100, height: 100 };
}

function finish(path: ReturnType<typeof svgpath>): string {
  return path.round(3).toString();
}

export function flipVectorPath(pathData: string, viewBox: string | undefined, axis: 'horizontal' | 'vertical'): string {
  if (!pathData.trim()) return pathData;
  const box = parseVectorViewBox(viewBox);
  const cx = box.minX + box.width / 2;
  const cy = box.minY + box.height / 2;
  const path = svgpath(pathData).translate(-cx, -cy).scale(axis === 'horizontal' ? -1 : 1, axis === 'vertical' ? -1 : 1).translate(cx, cy);
  return finish(path);
}

export function rotateVectorPath(pathData: string, viewBox: string | undefined, degrees: number): string {
  if (!pathData.trim()) return pathData;
  const box = parseVectorViewBox(viewBox);
  return finish(svgpath(pathData).rotate(degrees, box.minX + box.width / 2, box.minY + box.height / 2));
}

export function normalizeVectorPath(pathData: string, viewBox: string | undefined): { pathData: string; viewBox: string } {
  if (!pathData.trim()) return { pathData, viewBox: '0 0 100 100' };
  const box = parseVectorViewBox(viewBox);
  const sx = 100 / box.width;
  const sy = 100 / box.height;
  return {
    pathData: finish(svgpath(pathData).translate(-box.minX, -box.minY).scale(sx, sy)),
    viewBox: '0 0 100 100',
  };
}

export function countVectorAnchors(pathData: string): number {
  return (pathData.match(/[MLHVCSQTAZ]/gi) ?? []).filter((command) => command.toUpperCase() !== 'Z').length;
}
