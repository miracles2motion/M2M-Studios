import svgpath from 'svgpath';

export const MAX_VECTOR_NODES = 2048;
export const MAX_VECTOR_PATH_LENGTH = 24000;

export function vectorPathError(value: string): string | null {
  if (!value.trim()) return null;
  if (value.length > MAX_VECTOR_PATH_LENGTH) return 'A path may contain at most 24,000 characters.';
  if (!/^[\sMmLlHhVvCcSsQqTtAaZz0-9.,+eE-]+$/.test(value))
    return 'Only SVG path commands and finite coordinates are allowed.';
  const path = svgpath(value) as ReturnType<typeof svgpath> & {
    err: string;
    segments: Array<Array<string | number>>;
  };
  if (path.err) return path.err;
  const segments = path.segments;
  if (segments.length > MAX_VECTOR_NODES)
    return `A path may contain at most ${MAX_VECTOR_NODES} segments.`;
  if (
    segments.some((segment) =>
      segment
        .slice(1)
        .some((n) => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e6)
    )
  )
    return 'Path coordinates must be finite and within 1,000,000 units.';
  return null;
}

/** Geometry-only SVG wrapper: safe static contours, no external paint, scripts or linked assets. */
export function geometryPathError(value: string): string | null {
  if (!value.trim().startsWith('<svg')) return vectorPathError(value);
  if (value.length > MAX_VECTOR_PATH_LENGTH) return 'A geometry SVG may contain at most 24,000 characters.';
  if (/<\/?(?:script|style|image|use|foreignObject|defs|pattern|filter|linearGradient|radialGradient|text|a)\b/i.test(value) || /\bon[a-z]+\s*=|\b(?:href|xlink:href)\s*=|url\s*\(/i.test(value.replace(/xmlns\s*=\s*["'][^"']+["']/gi, ''))) return 'Geometry SVG accepts static path contours only; no scripts, links or external paint.';
  if (!/<(?:path|rect|circle|ellipse|polygon|polyline)\b/i.test(value)) return 'Geometry SVG needs at least one static path contour.';
  if (/<\/?([a-z][\w:-]*)\b[^>]*>/gi.test(value)) {
    const tags = [...value.matchAll(/<\/?([a-z][\w:-]*)\b[^>]*>/gi)].map((m) => m[1].toLowerCase());
    if (tags.some((tag) => !['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'].includes(tag))) return 'Geometry SVG supports svg, g and static contour elements only.';
  }
  return null;
}

export function assertVectorPath(value: string): void {
  const error = vectorPathError(value);
  if (error) throw new Error(error);
}

export function isSafeVectorColor(value: string): boolean {
  return (
    value.length <= 120 &&
    /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|rgba|hsl|hsla)\([\d\s.,%+/-]+\)|var\(--m2m-[a-z-]+\))$/i.test(
      value
    )
  );
}
