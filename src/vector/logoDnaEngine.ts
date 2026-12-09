import ImageTracer from 'imagetracerjs';
import svgpath from 'svgpath';
import { vectorPathError } from './pathValidation';
export type LogoTraceMode = 'monochrome' | 'color';

export interface ConnectedTraceOptions {
  /** Opt-in: split each merged per-color path into its connected components.
   * Default false keeps the legacy one-merged-path-per-color output. */
  connectedComponents?: boolean;
  /** Cap on emitted component layers, clamped to 2..16. Default 16. */
  maxComponentLayers?: number;
  /** Subpaths smaller than this fraction of the trace area are dropped as
   * specks, clamped to 0..0.05. Default 0.0005. */
  minSpeckFraction?: number;
}

export interface LogoTraceOptions extends ConnectedTraceOptions {
  mode: LogoTraceMode;
  colors: number;
  fidelity: number;
  backgroundIsolation: boolean;
}

export interface LogoTracePath {
  pathData: string;
  color: string;
  pixelCount: number;
  semanticName: string;
}

export interface LogoTraceResult {
  width: number;
  height: number;
  paths: LogoTracePath[];
  palette: string[];
  similarity: number;
  complexity: number;
  removedBackground: string | null;
  primitiveHint: 'circle' | 'rectangle' | 'mark';
  heatmapDataUrl: string;
}

export const MIN_TRACE_COMPONENT_LAYERS = 2;
export const MAX_TRACE_COMPONENT_LAYERS = 16;
export const DEFAULT_TRACE_SPECK_FRACTION = 0.0005;

export interface TraceComponentSplitOptions {
  /** Cap on emitted components, clamped to 2..16. Default 16. */
  maxLayers?: number;
  /** Drop subpaths below this fraction of the reference area (0..0.05). Default 0.0005. */
  minSpeckFraction?: number;
  /** Reference area (trace pixels) for speck filtering. Defaults to the summed subpath area. */
  totalPixels?: number;
}

/** Split a compound SVG path into its connected subpaths (one per M moveto).
 * Pure and deterministic: no DOM or raster access, so it runs headlessly in tests. */
export function splitCompoundPathData(pathData: string): string[] {
  if (!pathData.trim()) return [];
  const parsed = svgpath(pathData).abs() as unknown as {
    segments: Array<Array<string | number>>;
  };
  const groups: string[][] = [];
  for (const segment of parsed.segments) {
    if (String(segment[0]) === 'M') groups.push([]);
    if (!groups.length) groups.push([]);
    groups[groups.length - 1].push(segment.map((value) => String(value)).join(' '));
  }
  return groups.map((group) => group.join(' ')).filter((part) => part.trim().length > 0);
}

/** Deterministic bounding-box area of a subpath in trace-pixel units,
 * used only for area-desc ordering and speck filtering. */
export function estimateSubpathArea(pathData: string): number {
  try {
    const parsed = svgpath(pathData).abs() as unknown as {
      segments: Array<Array<string | number>>;
    };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const dot = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };
    let cx = 0;
    let cy = 0;
    for (const segment of parsed.segments) {
      const command = String(segment[0]);
      const numbers = segment.slice(1).map(Number);
      if (command === 'Z') continue;
      if (command === 'H') {
        cx = numbers[0];
        dot(cx, cy);
      } else if (command === 'V') {
        cy = numbers[0];
        dot(cx, cy);
      } else if (command === 'A') {
        // Include the arc radii so bulging curves keep a fair area estimate.
        dot(numbers[5] - numbers[0], numbers[6] - numbers[1]);
        dot(numbers[5] + numbers[0], numbers[6] + numbers[1]);
        cx = numbers[5];
        cy = numbers[6];
      } else {
        for (let i = 0; i + 1 < numbers.length; i += 2) dot(numbers[i], numbers[i + 1]);
        cx = numbers[numbers.length - 2];
        cy = numbers[numbers.length - 1];
      }
    }
    if (!Number.isFinite(minX)) return 0;
    return Math.max(0, (maxX - minX) * (maxY - minY));
  } catch {
    return 0;
  }
}

/** Trim float precision (SVG-cleanup style) so a component fits the shared
 * 24k-char / 2048-node pathValidation caps. Returns null when still over budget. */
function fitComponentToCaps(pathData: string): string | null {
  if (!vectorPathError(pathData)) return pathData;
  for (const precision of [1, 0]) {
    try {
      const rounded = svgpath(pathData).round(precision).toString();
      if (!vectorPathError(rounded)) return rounded;
    } catch {
      // Fall through to dropping the component.
    }
  }
  return null;
}

/** Split merged per-color trace paths into connected-component layers.
 * Pure and deterministic: flattens every color path to subpaths, drops
 * specks below min-area, orders by area desc (ties: color order, then path
 * order), caps the layer count, and enforces the shared pathValidation caps
 * (over-budget components are dropped after decimal trimming). */
export function splitTracePathsToComponents(
  paths: LogoTracePath[],
  options?: TraceComponentSplitOptions
): LogoTracePath[] {
  const maxLayers = Math.min(
    MAX_TRACE_COMPONENT_LAYERS,
    Math.max(MIN_TRACE_COMPONENT_LAYERS, Math.round(options?.maxLayers ?? MAX_TRACE_COMPONENT_LAYERS))
  );
  const speckFraction = Math.min(
    0.05,
    Math.max(0, options?.minSpeckFraction ?? DEFAULT_TRACE_SPECK_FRACTION)
  );
  const candidates = paths.flatMap((path, colorIndex) =>
    splitCompoundPathData(path.pathData).map((data, subpathIndex) => ({
      data,
      color: path.color,
      baseName: path.semanticName,
      colorIndex,
      subpathIndex,
      area: estimateSubpathArea(data),
    }))
  );
  const referenceArea =
    options?.totalPixels && options.totalPixels > 0
      ? options.totalPixels
      : candidates.reduce((sum, candidate) => sum + candidate.area, 0);
  const minArea = speckFraction * Math.max(1, referenceArea);
  const kept = candidates
    .filter((candidate) => candidate.area > 0 && candidate.area >= minArea)
    .sort(
      (a, b) =>
        b.area - a.area || a.colorIndex - b.colorIndex || a.subpathIndex - b.subpathIndex
    )
    .slice(0, maxLayers);
  const layers: LogoTracePath[] = [];
  kept.forEach((candidate, rank) => {
    const fitted = fitComponentToCaps(candidate.data);
    if (!fitted) return;
    layers.push({
      pathData: fitted,
      color: candidate.color,
      pixelCount: Math.max(1, Math.round(candidate.area)),
      semanticName: `${candidate.baseName} region ${rank + 1}`,
    });
  });
  return layers;
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode logo image.'));
    image.src = dataUrl;
  });
}

/** Deterministic browser-native raster-to-vector tracer. It quantizes the logo,
 * isolates edge-connected background, and converts same-colour pixel runs into
 * editable SVG subpaths. Fidelity controls sampling resolution; complexity is
 * reported rather than hidden. */
export async function traceLogoDataUrl(dataUrl: string, options: LogoTraceOptions): Promise<LogoTraceResult> {
  const image = await loadImage(dataUrl);
  const sampleMax = Math.round(160 + Math.max(0, Math.min(1, options.fidelity)) * 352);
  const scale = Math.min(1, sampleMax / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(8, Math.round(image.naturalWidth * scale));
  const height = Math.max(8, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas tracing is unavailable in this browser.');
  ctx.clearRect(0, 0, width, height); ctx.drawImage(image, 0, 0, width, height);
  const source = ctx.getImageData(0, 0, width, height);
  const px = source.data;
  const cornerSamples = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]].map(([x, y]) => { const i = (y * width + x) * 4; return [px[i], px[i + 1], px[i + 2]]; });
  const background = cornerSamples.reduce((best, c) => cornerSamples.filter((x) => distance(x, c) < 24).length > cornerSamples.filter((x) => distance(x, best) < 24).length ? c : best, cornerSamples[0]);
  const bins = new Map<string, { rgb: number[]; count: number }>();
  const step = options.mode === 'monochrome' ? 255 : Math.max(18, Math.round(256 / Math.max(2, options.colors)));
  const keys: Array<string | null> = new Array(width * height).fill(null);
  for (let p = 0; p < width * height; p++) {
    const i = p * 4; const rgb = [px[i], px[i + 1], px[i + 2]];
    if (px[i + 3] < 24 || (options.backgroundIsolation && distance(rgb, background) < 30)) continue;
    const q = options.mode === 'monochrome' ? [0, 0, 0] : rgb.map((v) => Math.min(255, Math.round(v / step) * step));
    const key = q.join(','); keys[p] = key;
    const bin = bins.get(key) ?? { rgb: [0, 0, 0], count: 0 };
    bin.rgb[0] += rgb[0]; bin.rgb[1] += rgb[1]; bin.rgb[2] += rgb[2]; bin.count++; bins.set(key, bin);
  }
  const selected = [...bins.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, options.mode === 'monochrome' ? 1 : Math.max(2, options.colors));
  const selectedKeys = new Set(selected.map(([key]) => key));

  // Curve-fit the isolated raster into genuine SVG paths rather than retaining
  // one rectangle per sampled pixel. Fidelity controls curve tolerance and
  // speck omission while the palette control remains deterministic.
  const traceImage = new ImageData(new Uint8ClampedArray(source.data), width, height);
  for (let p = 0; p < width * height; p++) {
    if (keys[p] === null) traceImage.data[p * 4 + 3] = 0;
  }
  const svg = ImageTracer.imagedataToSVG(traceImage, {
    ltres: 1.6 - options.fidelity * 1.35,
    qtres: 1.8 - options.fidelity * 1.45,
    pathomit: Math.round(18 - options.fidelity * 16),
    colorsampling: 2,
    numberofcolors: options.mode === 'monochrome' ? 2 : Math.max(2, options.colors),
    mincolorratio: 0.01,
    colorquantcycles: 4,
    layering: 0,
    roundcoords: 2,
    viewbox: true,
    desc: false,
  });
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const grouped = new Map<string, string[]>();
  parsed.querySelectorAll('path').forEach((node) => {
    const d = node.getAttribute('d')?.trim();
    const fillRaw = node.getAttribute('fill') ?? node.getAttribute('style')?.match(/fill:\s*([^;]+)/)?.[1] ?? '';
    const nums = fillRaw.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const color = nums.length >= 3 ? hex(nums[0], nums[1], nums[2]) : fillRaw.toUpperCase();
    if (!d || !/^#[0-9A-F]{6}$/.test(color)) return;
    const rgb = nums.length >= 3 ? nums : [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
    if (options.backgroundIsolation && distance(rgb, background) < 30) return;
    grouped.set(color, [...(grouped.get(color) ?? []), d]);
  });
  const merged: LogoTracePath[] = [...grouped.entries()]
    .map(([color, segments], colorIndex) => ({ pathData: segments.join(' '), color, pixelCount: selected[colorIndex]?.[1].count ?? 0, semanticName: colorIndex === 0 ? 'Primary mark' : `Logo color ${colorIndex + 1}` }))
    .sort((a, b) => b.pixelCount - a.pixelCount)
    .slice(0, options.mode === 'monochrome' ? 1 : Math.max(2, options.colors));
  // Opt-in connected-component mode splits each merged color path into its
  // regions (2..16 layers, area-ordered). Default stays merged for back-compat.
  const paths = options.connectedComponents
    ? splitTracePathsToComponents(merged, {
        maxLayers: options.maxComponentLayers,
        minSpeckFraction: options.minSpeckFraction,
        totalPixels: width * height,
      })
    : merged;
  const heat = ctx.createImageData(width, height); let error = 0; let compared = 0;
  for (let p = 0; p < width * height; p++) {
    const i = p * 4; const key = keys[p]; const bin = key && selectedKeys.has(key) ? bins.get(key) : null;
    const reconstructed = bin ? bin.rgb.map((v) => v / bin.count) : background;
    const d = distance([px[i], px[i + 1], px[i + 2]], reconstructed) / 441.67; error += d; compared++;
    heat.data[i] = Math.round(255 * d); heat.data[i + 1] = Math.round(70 * (1 - d)); heat.data[i + 2] = 0; heat.data[i + 3] = 210;
  }
  ctx.putImageData(heat, 0, 0);
  const occupied = paths.reduce((sum, path) => sum + path.pixelCount, 0);
  const ratio = occupied / (width * height);
  return { width, height, paths, palette: paths.map((p) => p.color), similarity: Math.max(0, Math.round((1 - error / Math.max(1, compared)) * 1000) / 10), complexity: paths.reduce((sum, p) => sum + (p.pathData.match(/M /g)?.length ?? 0), 0), removedBackground: options.backgroundIsolation ? hex(...background as [number, number, number]) : null, primitiveHint: ratio > 0.68 ? 'rectangle' : ratio > 0.48 ? 'circle' : 'mark', heatmapDataUrl: canvas.toDataURL('image/png') };
}
