/** Import-only compatibility for projects saved before the public vector macro set was narrowed. */
const number = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const n = (value: number) => Number(value.toFixed(3));
const point = (x: number, y: number) => `${n(x)} ${n(y)}`;

function rounded(w: number, h: number, radius: number): string {
  const r = Math.min(radius, w / 2, h / 2);
  return `M ${point(r, 0)} H ${n(w - r)} Q ${point(w, 0)} ${point(w, r)} V ${n(h - r)} Q ${point(w, h)} ${point(w - r, h)} H ${n(r)} Q ${point(0, h)} ${point(0, h - r)} V ${n(r)} Q ${point(0, 0)} ${point(r, 0)} Z`;
}

function legacyGeometry(macro: string, params: Record<string, unknown>): { path: string; viewBox: string } | undefined {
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
    return { path: commands.join(' '), viewBox: '0 0 200 200' };
  }
  if (macro === 'deviceFrame') {
    const device = params.device === 'browser' ? 'browser' : params.device === 'terminal' ? 'terminal' : 'phone';
    const w = device === 'phone' ? 140 : 320, h = device === 'phone' ? 260 : 190;
    const frame = rounded(w, h, device === 'phone' ? 18 : 10);
    const chrome = device === 'phone' ? `M 46 12 H 94 M 55 248 H 85` : `M 0 28 H ${w} M 14 14 h 1 M 24 14 h 1 M 34 14 h 1`;
    return { path: `${frame} ${chrome}`, viewBox: `0 0 ${w} ${h}` };
  }
  return undefined;
}

/** Rewrites only legacy layer macros; unrelated IDs, names and user-authored geometry stay untouched. */
export function migrateLegacyVectorMacros(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(migrateLegacyVectorMacros);
    return items.some((item, index) => item !== value[index]) ? items : value;
  }
  if (!value || typeof value !== 'object') return value;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  const record = value as Record<string, unknown>;
  let changed = false;
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    const next = migrateLegacyVectorMacros(item);
    if (next !== item) changed = true;
    Object.defineProperty(output, key, { value: next, enumerable: true, configurable: true, writable: true });
  }
  if (typeof record.vectorMacro !== 'string') return changed ? output : value;
  const params = record.vectorMacroParams && typeof record.vectorMacroParams === 'object' && !Array.isArray(record.vectorMacroParams) ? { ...record, ...record.vectorMacroParams as Record<string, unknown> } : record;
  const geometry = legacyGeometry(record.vectorMacro, params);
  if (!geometry) return changed ? output : value;
  delete output.vectorMacro;
  delete output.vectorMacroParams;
  if (record.kind === 'model3d' && record.vectorMacro === 'precisionGear') {
    return { ...output, assembly3d: 'Extrude3D', geometryPathData: output.geometryPathData ?? geometry.path, heightScale: output.heightScale ?? 1 };
  }
  return { ...output, kind: 'vector', vectorPrimitive: 'path', vectorPathData: output.vectorPathData ?? geometry.path, vectorViewBox: output.vectorPathData ? output.vectorViewBox ?? geometry.viewBox : geometry.viewBox, heightScale: output.heightScale ?? 1, ...(record.vectorMacro === 'deviceFrame' ? { vectorFill: output.vectorFill ?? { kind: 'none' }, vectorStroke: output.vectorStroke ?? { kind: 'solid', color: 'var(--m2m-accent)' } } : {}) };
}
