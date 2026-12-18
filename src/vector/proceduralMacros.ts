export const VECTOR_MACROS = ['exactRoundedCard', 'radialTicks', 'nodeConnectorArc'] as const;
export type VectorMacro = typeof VECTOR_MACROS[number];

const number = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const n = (value: number) => Number(value.toFixed(3));
const point = (x: number, y: number) => `${n(x)} ${n(y)}`;

function rounded(w: number, h: number, r: number): string {
  r = Math.min(r, w / 2, h / 2);
  return `M ${point(r, 0)} H ${n(w - r)} Q ${point(w, 0)} ${point(w, r)} V ${n(h - r)} Q ${point(w, h)} ${point(w - r, h)} H ${n(r)} Q ${point(0, h)} ${point(0, h - r)} V ${n(r)} Q ${point(0, 0)} ${point(r, 0)} Z`;
}

export function proceduralVectorPath(macro: string, raw: Record<string, unknown>): { vectorPrimitive: 'path'; vectorPathData: string; vectorViewBox: string; heightScale: number } | null {
  const params = raw.vectorMacroParams && typeof raw.vectorMacroParams === 'object' && !Array.isArray(raw.vectorMacroParams) ? { ...raw, ...raw.vectorMacroParams as Record<string, unknown> } : raw;
  if (macro === 'exactRoundedCard') {
    const w = number(params.w, 320, 1, 2000), h = number(params.h, 180, 1, 2000), radius = number(params.radius, 12, 0, 1000);
    return { vectorPrimitive: 'path', vectorPathData: rounded(w, h, radius), vectorViewBox: `0 0 ${n(w)} ${n(h)}`, heightScale: 1 };
  }
  if (macro === 'radialTicks') {
    const count = Math.round(number(params.count, 60, 2, 180)), majorEvery = Math.round(number(params.majorEvery, 5, 1, 180));
    const requestedOuter = number(params.outerR, 88, 0, 1000), requestedInner = number(params.innerR, 72, 0, 1000);
    const requestedSize = typeof params.viewBoxSize === 'number' && Number.isFinite(params.viewBoxSize) && params.viewBoxSize > 0 ? params.viewBoxSize : undefined;
    const box = typeof params.vectorViewBox === 'string' ? params.vectorViewBox.trim().split(/[\s,]+/).map(Number) : [];
    // The stage schema defaults `vectorViewBox` to `0 0 100 100`, so a parsed
    // macro layer always carries that string even when the author never set a
    // box. Treat the default as absent so macro sizing params (viewBoxSize)
    // govern the expansion; an authored non-default box still wins.
    const isSchemaDefaultBox = box.length === 4 && box[0] === 0 && box[1] === 0 && box[2] === 100 && box[3] === 100;
    const explicitBox = !isSchemaDefaultBox && box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0 && box.slice(2).every((value) => value <= 2000) ? box : undefined;
    const size = Math.max(1, Math.min(2000, requestedSize ?? Math.max(200, Math.max(requestedInner, requestedOuter) * 2.1)));
    const width = explicitBox?.[2] ?? size, height = explicitBox?.[3] ?? size;
    const cx = (explicitBox?.[0] ?? 0) + width / 2, cy = (explicitBox?.[1] ?? 0) + height / 2;
    const extent = Math.min(width, height) / 2;
    const margin = Math.min(extent * 0.08, Math.max(0.01, extent * 0.05));
    const maxRadius = Math.max(requestedInner, requestedOuter);
    const factor = maxRadius > extent - margin ? (extent - margin) / maxRadius : 1;
    const innerRaw = requestedInner * factor, outerRaw = requestedOuter * factor;
    // Keep a visible minor stroke even when radii coincide or are clamped to the same boundary.
    const minorLength = Math.min(Math.max(1, extent * 0.02), extent * 0.1);
    const outer = Math.max(minorLength, innerRaw, outerRaw), inner = Math.min(innerRaw, outerRaw);
    const gap = outer - inner;
    const minorInner = gap < minorLength ? Math.max(0, outer - minorLength) : inner;
    const majorExtension = Math.min(7, minorInner);
    const commands: string[] = [];
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2 - Math.PI / 2;
      const r = i % majorEvery === 0 ? Math.max(0, minorInner - majorExtension) : minorInner;
      commands.push(`M ${point(cx + Math.cos(a) * r, cy + Math.sin(a) * r)} L ${point(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer)}`);
    }
    return { vectorPrimitive: 'path', vectorPathData: commands.join(' '), vectorViewBox: `${n(explicitBox?.[0] ?? 0)} ${n(explicitBox?.[1] ?? 0)} ${n(width)} ${n(height)}`, heightScale: 1 };
  }
  if (macro === 'nodeConnectorArc') {
    const x1 = number(params.fromX, 10, 0, 400), y1 = number(params.fromY, 100, 0, 200), x2 = number(params.toX, 390, 0, 400), y2 = number(params.toY, 100, 0, 200), curve = number(params.curveHeight, 45, -200, 200);
    const mid = (x1 + x2) / 2;
    return { vectorPrimitive: 'path', vectorPathData: `M ${point(x1, y1)} Q ${point(mid, (y1 + y2) / 2 - curve)} ${point(x2, y2)}`, vectorViewBox: '0 0 400 200', heightScale: 1 };
  }
  return null;
}

export function expandVectorMacro(raw: Record<string, unknown>): Record<string, unknown> {
  const macro = typeof raw.vectorMacro === 'string' ? raw.vectorMacro : '';
  if (!macro) return raw;
  const output = proceduralVectorPath(macro, raw);
  if (!output) throw new Error(`Unknown vectorMacro "${macro}"; use ${VECTOR_MACROS.join(', ')}.`);
  const rest = { ...raw };
  return { ...rest, kind: 'vector', ...output, heightScale: rest.heightScale ?? output.heightScale, ...(macro === 'radialTicks' || macro === 'nodeConnectorArc' ? { vectorFill: rest.vectorFill ?? { kind: 'none' }, vectorStroke: rest.vectorStroke ?? { kind: 'solid', color: 'var(--m2m-accent)' } } : {}) };
}
