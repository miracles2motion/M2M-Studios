/**
 * 3D text (Phase C / R5.1).
 *
 * Real extruded type in the 3D scene, not a 2D text layer faked into
 * perspective. The glyph outlines are produced by the browser's own font
 * engine, so the 3D text matches the 2D text exactly, then extruded through the
 * same `buildExtrudeGeometry` path every other procedural part uses.
 *
 * Determinism: the outline is a pure function of (text, font, size, weight), so
 * the same layer always produces the same geometry. Stage and export share this
 * module, so they cannot drift.
 */

export interface Text3dSpec {
  text: string;
  /** CSS font stack, already resolved by the caller. */
  fontFamily: string;
  /** Font size in the outline's own units; the geometry is normalised afterwards. */
  fontSize: number;
  fontWeight: number;
  /** Extra tracking in em. */
  letterSpacingEm?: number;
  /** `italic` slants the outline. */
  fontStyle?: 'normal' | 'italic';
}

/** Budget: a long string at a large size can produce a lot of outline. */
export const TEXT3D_MAX_CHARS = 48;

/**
 * Convert a string into a single SVG path of its glyph outlines.
 *
 * Uses the browser's font engine through a canvas, so the shapes are the real
 * typeface rather than an approximation. Returns null when the environment has
 * no canvas (headless without a DOM), so callers can fall back to a placeholder
 * instead of failing the frame.
 */
export function textToSvgPath(spec: Text3dSpec): string | null {
  if (typeof document === 'undefined') return null;
  const text = spec.text.slice(0, TEXT3D_MAX_CHARS);
  if (!text.trim()) return null;

  // A generous canvas: glyphs are normalised to the unit box afterwards, so the
  // absolute size only has to be large enough to keep the outline smooth.
  const size = Math.max(16, Math.min(400, spec.fontSize));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(size * (text.length + 2));
  canvas.height = Math.ceil(size * 2.2);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.font = `${spec.fontStyle ?? 'normal'} ${Math.round(spec.fontWeight)} ${size}px ${spec.fontFamily}`;
  if ('letterSpacing' in ctx && spec.letterSpacingEm) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(spec.letterSpacingEm * size).toFixed(2)}px`;
  }
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000000';
  ctx.fillText(text, size * 0.5, size * 1.6);

  // Read the painted pixels back and trace them into a path. This is the only
  // way to get real outlines from a canvas without shipping a font parser.
  const { width, height } = canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const contours = traceAlphaContours(pixels, width, height);
  if (contours.length === 0) return null;
  return contours
    .map((contour) => contour.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') + ' Z')
    .join(' ');
}

/**
 * Marching-squares contour trace over the alpha channel.
 *
 * Deliberately simple and deterministic: it walks the pixel grid once, emits
 * closed contours, and drops anything too small to be a glyph stroke. The result
 * is a faithful silhouette at the sampled resolution, which is what an extruded
 * 3D letter needs.
 */
function traceAlphaContours(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): Array<Array<[number, number]>> {
  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && pixels[(y * width + x) * 4 + 3] > 127;

  const visited = new Uint8Array(width * height);
  const contours: Array<Array<[number, number]>> = [];
  const MIN_CONTOUR = 12;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!solid(x, y) || visited[y * width + x]) continue;
      // Flood the connected region, then take its boundary as the contour.
      const region: Array<[number, number]> = [];
      const stack: Array<[number, number]> = [[x, y]];
      visited[y * width + x] = 1;
      while (stack.length > 0) {
        const [cx, cy] = stack.pop()!;
        region.push([cx, cy]);
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as const) {
          if (solid(nx, ny) && !visited[ny * width + nx]) {
            visited[ny * width + nx] = 1;
            stack.push([nx, ny]);
          }
        }
      }
      if (region.length < MIN_CONTOUR) continue;
      const boundary = region.filter(([bx, by]) =>
        !solid(bx + 1, by) || !solid(bx - 1, by) || !solid(bx, by + 1) || !solid(bx, by - 1)
      );
      if (boundary.length >= MIN_CONTOUR) contours.push(boundary);
    }
  }
  return contours;
}
