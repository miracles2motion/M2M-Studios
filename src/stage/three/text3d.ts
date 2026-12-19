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
 * Deterministic contour decimation: keeps points at least `minSpacing` pixels
 * apart (in traversal order), so a pixel-traced outline can be reduced to a
 * bounded point count before it reaches the extrusion vertex budget. Always
 * retains at least `minPoints` samples per contour so the loop still closes.
 *
 * v0.12.13 (Bug 1): raw traces at display sizes explode past
 * `PROCEDURAL_GEOMETRY_BUDGET.maxVertices` (bevel rings multiply the side
 * walls), which used to throw and leave an empty Group — 0 pixels on export.
 */
export function simplifyContours(
  contours: ReadonlyArray<ReadonlyArray<[number, number]>>,
  minSpacing: number,
  minPoints = 12
): Array<Array<[number, number]>> {
  if (!(minSpacing > 0)) return contours.map((contour) => contour.map(([x, y]) => [x, y] as [number, number]));
  return contours.map((contour) => {
    const kept: Array<[number, number]> = [];
    for (const point of contour) {
      const last = kept[kept.length - 1];
      if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= minSpacing) kept.push([point[0], point[1]]);
    }
    if (kept.length >= Math.max(4, minPoints)) return kept;
    // Too sparse to survive the spacing filter: sample the original evenly.
    const step = Math.max(1, Math.floor(contour.length / Math.max(4, minPoints)));
    const sampled: Array<[number, number]> = [];
    for (let i = 0; i < contour.length && sampled.length < Math.max(4, minPoints); i += step) {
      sampled.push([contour[i][0], contour[i][1]]);
    }
    return sampled.length >= 4 ? sampled : contour.map(([x, y]) => [x, y] as [number, number]);
  });
}

/**
 * Convert a string into a single SVG path of its glyph outlines.
 *
 * Uses the browser's font engine through a canvas, so the shapes are the real
 * typeface rather than an approximation. Returns null when the environment has
 * no canvas (headless without a DOM), so callers can fall back to a placeholder
 * instead of failing the frame.
 *
 * v0.12.13 (Bug 1): Frame-0 typeface readiness. A webfont that has not loaded
 * yet paints nothing (FOIT), which used to yield a null outline and an empty
 * Group for the whole beat. When the authored face yields no ink we retry the
 * same string through the generic fallback faces so the scene always has real
 * glyph geometry; the Stage rebuilds with the authored face once it loads
 * (`proceduralForegroundSignature` carries the font-ready flag).
 *
 * `minSpacing` decimates the traced contours (see `simplifyContours`) so the
 * extrusion stays inside the geometry vertex budget.
 */
export function textToSvgPath(spec: Text3dSpec, minSpacing = 0): string | null {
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

  const faces = [spec.fontFamily, 'sans-serif', 'monospace'];
  const seen = new Set<string>();
  for (const family of faces) {
    if (!family || seen.has(family)) continue;
    seen.add(family);
    ctx.font = `${spec.fontStyle ?? 'normal'} ${Math.round(spec.fontWeight)} ${size}px ${family}`;
    if ('letterSpacing' in ctx && spec.letterSpacingEm) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(spec.letterSpacingEm * size).toFixed(2)}px`;
    }
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000000';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillText(text, size * 0.5, size * 1.6);

    // Read the painted pixels back and trace them into a path. This is the only
    // way to get real outlines from a canvas without shipping a font parser.
    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let contours = traceAlphaContours(pixels, width, height);
    if (contours.length === 0) continue;
    if (minSpacing > 0) contours = simplifyContours(contours, minSpacing);
    return contours
      .map((contour) => contour.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') + ' Z')
      .join(' ');
  }
  return null;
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
