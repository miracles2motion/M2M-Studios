/**
 * Text on a path (Phase B / R2.4).
 *
 * Lays a string out along an SVG path, returning one positioned glyph per
 * character. Both renderers consume the same layout, so Stage and export agree
 * by construction rather than by two implementations happening to match.
 *
 * The layout is a pure function of the layer and the measured glyph widths:
 * same input, same positions, every frame. Glyph widths are measured by the
 * caller (DOM on Stage, Canvas 2D on export) because only the renderer knows
 * the real font metrics.
 */
import { createVectorGeometry } from '../vector/pathEditing';

export interface PathGlyph {
  char: string;
  /** Position along the path, in path units. */
  x: number;
  y: number;
  /** Tangent angle in degrees, so the glyph can rotate with the path. */
  angleDeg: number;
}

export interface TextOnPathOptions {
  /** Distance along the path where the first glyph starts, in path units. */
  startOffset?: number;
  /** Extra tracking between glyphs, in path units. */
  tracking?: number;
  /** `center` centres the whole run on the path's midpoint. */
  align?: 'start' | 'center' | 'end';
  /** Flip glyphs on the far side of the path so they stay upright. */
  flipUpsideDown?: boolean;
}

interface SampledPath {
  length: number;
  pointAt: (distance: number) => { x: number; y: number; angleDeg: number };
}

const sampleCache = new Map<string, SampledPath>();

/**
 * Build a distance-parameterised sampler for a path. Cached by path data, since
 * the same path is sampled once per glyph per frame.
 */
export function samplePath(pathData: string): SampledPath | null {
  const cached = sampleCache.get(pathData);
  if (cached) return cached;
  try {
    const geometry = createVectorGeometry(pathData);
    // paper's `getPointAt` returns a point with no tangent; the tangent comes
    // from a separate `getTangentAt` call at the same offset.
    const paths = geometry.children as unknown as Array<{
      length: number;
      getPointAt: (offset: number) => { x: number; y: number };
      getTangentAt: (offset: number) => { x: number; y: number };
    }>;
    if (paths.length === 0) return null;
    const total = paths.reduce((sum, path) => sum + path.length, 0);
    if (!(total > 0)) return null;
    const sampled: SampledPath = {
      length: total,
      pointAt: (distance: number) => {
        // Clamp into the path, then walk subpaths to find the one holding this distance.
        let remaining = Math.min(Math.max(0, distance), total);
        let path = paths[0];
        for (const candidate of paths) {
          if (remaining <= candidate.length) {
            path = candidate;
            break;
          }
          remaining -= candidate.length;
          path = candidate;
        }
        const offset = Math.min(remaining, path.length);
        const point = path.getPointAt(offset);
        const tangent = path.getTangentAt(offset);
        const angleDeg = (Math.atan2(tangent.y, tangent.x) * 180) / Math.PI;
        return { x: point.x, y: point.y, angleDeg };
      },
    };
    if (sampleCache.size >= 64) sampleCache.delete(sampleCache.keys().next().value!);
    sampleCache.set(pathData, sampled);
    return sampled;
  } catch {
    // A malformed path must never break a render; the caller falls back to flat text.
    return null;
  }
}

/**
 * Lay out a string along a path.
 *
 * `measure` returns the advance width of one character in path units. The
 * caller supplies it because font metrics live in the renderer.
 */
export function layoutTextOnPath(
  text: string,
  pathData: string,
  measure: (char: string) => number,
  options: TextOnPathOptions = {}
): PathGlyph[] {
  const sampled = samplePath(pathData);
  if (!sampled) return [];
  const chars = Array.from(text);
  if (chars.length === 0) return [];

  const tracking = options.tracking ?? 0;
  const widths = chars.map((char) => measure(char));
  const runLength = widths.reduce((sum, width) => sum + width, 0) + tracking * Math.max(0, chars.length - 1);

  const align = options.align ?? 'start';
  const baseOffset = options.startOffset ?? 0;
  let cursor =
    align === 'center'
      ? baseOffset + (sampled.length - runLength) / 2
      : align === 'end'
        ? baseOffset + sampled.length - runLength
        : baseOffset;

  const glyphs: PathGlyph[] = [];
  for (let i = 0; i < chars.length; i++) {
    const width = widths[i];
    // Place the glyph at the midpoint of its own advance so it sits centred on
    // the path rather than hanging off the start of its slot.
    const point = sampled.pointAt(cursor + width / 2);
    let angleDeg = point.angleDeg;
    // On the return half of a closed path the tangent points backwards; flip so
    // the text never renders upside down.
    if (options.flipUpsideDown !== false && (angleDeg > 90 || angleDeg < -90)) {
      angleDeg += 180;
    }
    glyphs.push({ char: chars[i], x: point.x, y: point.y, angleDeg });
    cursor += width + tracking;
  }
  return glyphs;
}

/** Total advance of a run, used to decide whether it fits the path. */
export function textOnPathRunLength(
  text: string,
  measure: (char: string) => number,
  tracking = 0
): number {
  const chars = Array.from(text);
  if (chars.length === 0) return 0;
  return chars.reduce((sum, char) => sum + measure(char), 0) + tracking * Math.max(0, chars.length - 1);
}
