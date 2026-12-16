export const VECTOR_MACROS = ['exactRoundedCard', 'radialTicks', 'precisionGear', 'nodeConnectorArc', 'deviceFrame'] as const;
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
    const outer = number(params.outerR, 88, 1, 1000), inner = number(params.innerR, 72, 0, outer);
    const extent = Math.max(100, outer + Math.max(2, outer * 0.05));
    const majorExtension = Math.min(7, Math.max(0, inner - 0.001));
    const commands: string[] = [];
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2 - Math.PI / 2;
      const r = i % majorEvery === 0 ? Math.max(0, inner - majorExtension) : inner;
      commands.push(`M ${point(extent + Math.cos(a) * r, extent + Math.sin(a) * r)} L ${point(extent + Math.cos(a) * outer, extent + Math.sin(a) * outer)}`);
    }
    return { vectorPrimitive: 'path', vectorPathData: commands.join(' '), vectorViewBox: `0 0 ${n(extent * 2)} ${n(extent * 2)}`, heightScale: 1 };
  }
  if (macro === 'precisionGear') {
    const teeth = Math.round(number(params.teeth, 16, 4, 64)), hole = number(params.innerHoleRatio, 0.3, 0.05, 0.8);
    const commands: string[] = [];
    for (let i = 0; i < teeth * 4; i++) {
      const a = (i / (teeth * 4)) * Math.PI * 2 - Math.PI / 2;
      const r = i % 4 === 1 || i % 4 === 2 ? 92 : 74;
      commands.push(`${i === 0 ? 'M' : 'L'} ${point(100 + Math.cos(a) * r, 100 + Math.sin(a) * r)}`);
    }
    commands.push('Z');
    const r = 74 * hole;
    commands.push(`M ${point(100 + r, 100)} A ${point(r, r)} 0 1 0 ${point(100 - r, 100)} A ${point(r, r)} 0 1 0 ${point(100 + r, 100)} Z`);
    return { vectorPrimitive: 'path', vectorPathData: commands.join(' '), vectorViewBox: '0 0 200 200', heightScale: 1 };
  }
  if (macro === 'nodeConnectorArc') {
    const x1 = number(params.fromX, 10, 0, 400), y1 = number(params.fromY, 100, 0, 200), x2 = number(params.toX, 390, 0, 400), y2 = number(params.toY, 100, 0, 200), curve = number(params.curveHeight, 45, -200, 200);
    const mid = (x1 + x2) / 2;
    return { vectorPrimitive: 'path', vectorPathData: `M ${point(x1, y1)} Q ${point(mid, (y1 + y2) / 2 - curve)} ${point(x2, y2)}`, vectorViewBox: '0 0 400 200', heightScale: 1 };
  }
  if (macro === 'deviceFrame') {
    const device = params.device === 'browser' ? 'browser' : params.device === 'terminal' ? 'terminal' : 'phone';
    const w = device === 'phone' ? 140 : 320, h = device === 'phone' ? 260 : 190;
    const frame = rounded(w, h, device === 'phone' ? 18 : 10);
    const chrome = device === 'phone' ? `M 46 12 H 94 M 55 248 H 85` : `M 0 28 H ${w} M 14 14 h 1 M 24 14 h 1 M 34 14 h 1`;
    return { vectorPrimitive: 'path', vectorPathData: `${frame} ${chrome}`, vectorViewBox: `0 0 ${w} ${h}`, heightScale: 1 };
  }
  return null;
}

export function expandVectorMacro(raw: Record<string, unknown>): Record<string, unknown> {
  const macro = typeof raw.vectorMacro === 'string' ? raw.vectorMacro : '';
  if (!macro) return raw;
  const output = proceduralVectorPath(macro, raw);
  if (!output) throw new Error(`Unknown vectorMacro "${macro}"; use ${VECTOR_MACROS.join(', ')}.`);
  const rest = { ...raw };
  if (raw.kind === 'model3d' && macro === 'precisionGear') return { ...rest, kind: 'model3d', assembly3d: 'Extrude3D', geometryPathData: output.vectorPathData, heightScale: rest.heightScale ?? 1 };
  return { ...rest, kind: 'vector', ...output, heightScale: rest.heightScale ?? output.heightScale, ...(macro === 'radialTicks' || macro === 'nodeConnectorArc' || macro === 'deviceFrame' ? { vectorFill: rest.vectorFill ?? { kind: 'none' }, vectorStroke: rest.vectorStroke ?? { kind: 'solid', color: '{{palette.mutedInk}}', width: 2 } } : {}) };
}
