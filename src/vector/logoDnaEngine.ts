export type LogoTraceMode = 'monochrome' | 'color';

export interface LogoTraceOptions {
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
  const sampleMax = Math.round(28 + Math.max(0, Math.min(1, options.fidelity)) * 100);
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
  const paths: LogoTracePath[] = [];
  selected.forEach(([key, bin], colorIndex) => {
    const commands: string[] = []; let pixels = 0;
    for (let y = 0; y < height; y++) {
      let x = 0;
      while (x < width) {
        while (x < width && keys[y * width + x] !== key) x++;
        const start = x;
        while (x < width && keys[y * width + x] === key) { x++; pixels++; }
        if (x > start) commands.push(`M ${start} ${y} H ${x} V ${y + 1} H ${start} Z`);
      }
    }
    if (commands.length) paths.push({ pathData: commands.join(' '), color: hex(bin.rgb[0] / bin.count, bin.rgb[1] / bin.count, bin.rgb[2] / bin.count), pixelCount: pixels, semanticName: colorIndex === 0 ? 'Primary mark' : `Logo color ${colorIndex + 1}` });
  });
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
