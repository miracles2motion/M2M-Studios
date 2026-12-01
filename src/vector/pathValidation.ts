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
