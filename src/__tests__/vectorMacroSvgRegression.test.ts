import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileNativeSvgLayer } from '../vector/nativeSvgCompiler';
import { expandVectorMacro, proceduralVectorPath, VECTOR_MACROS } from '../vector/proceduralMacros';
import { paintVectorCanvas, vectorSvgMarkup } from '../vector/vectorRendering';
import { importProjectJson } from '../export/projectJson';
import { recoverProjectRecord } from '../persist/db';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';

const ticks = (params: Record<string, unknown>) => proceduralVectorPath('radialTicks', { vectorMacroParams: params })!;
const segments = (path: string) => [...path.matchAll(/M ([\d.-]+) ([\d.-]+) L ([\d.-]+) ([\d.-]+)/g)].map((match) => match.slice(1).map(Number));
const svg = (body: string) => `<svg viewBox="0 0 100 100">${body}</svg>`;

afterEach(() => vi.unstubAllGlobals());

describe('public vector macros and native SVG transforms', () => {
  it('exposes only generic macros and silently migrates retired saved-project names at import boundaries', () => {
    expect(VECTOR_MACROS).toEqual(['exactRoundedCard', 'radialTicks', 'nodeConnectorArc']);
    for (const name of ['precisionGear', 'deviceFrame', 'concentricGauge']) {
      expect(stageLayerSchema.safeParse({ id: 'legacy', kind: 'vector', vectorMacro: name }).success).toBe(false);
      expect(() => expandVectorMacro({ id: 'legacy', kind: 'vector', vectorMacro: name })).toThrow(/Unknown vectorMacro/);
    }
    const raw = { title: 'Legacy film', beats: [{ id: 'b1', layers: [
      { id: 'gear', kind: 'model3d', vectorMacro: 'precisionGear', vectorMacroParams: { teeth: 12 } },
      { id: 'frame', kind: 'vector', vectorMacro: 'deviceFrame', vectorMacroParams: { device: 'browser' } },
    ] }] };
    const imported = importProjectJson(JSON.stringify(raw)).doc;
    expect(imported.beats[0].layers[0]).toMatchObject({ kind: 'model3d', assembly3d: 'Extrude3D' });
    expect(imported.beats[0].layers[0].geometryPathData?.match(/Z/g)).toHaveLength(2);
    expect(imported.beats[0].layers[1]).toMatchObject({ kind: 'vector', vectorPrimitive: 'path', vectorViewBox: '0 0 320 190' });
    expect(imported.beats[0].layers.every((layer) => layer.vectorMacro === undefined)).toBe(true);
    const recovered = recoverProjectRecord({ id: 'saved', createdAt: 1, updatedAt: 1, doc: raw });
    expect(recovered?.doc.beats[0].layers[0]).toMatchObject({ kind: 'model3d', assembly3d: 'Extrude3D' });
    expect(recovered?.doc.beats[0].layers[1].vectorMacro).toBeUndefined();
  });

  it('orders inverted radii, fits oversized radii inside the viewBox and keeps every minor tick visible', () => {
    const inverted = ticks({ count: 12, majorEvery: 4, innerR: 120, outerR: 80, viewBoxSize: 200 });
    expect(inverted.vectorViewBox).toBe('0 0 200 200');
    const lines = segments(inverted.vectorPathData);
    expect(lines).toHaveLength(12);
    for (const [i, [x1, y1, x2, y2]] of lines.entries()) {
      const inner = Math.hypot(x1 - 100, y1 - 100), outer = Math.hypot(x2 - 100, y2 - 100);
      expect(inner).toBeLessThan(outer);
      expect(outer).toBeLessThan(100);
      if (i % 4 !== 0) expect(outer - inner).toBeGreaterThan(1);
    }
    const proportional = segments(ticks({ count: 4, majorEvery: 100, innerR: 90, outerR: 95, viewBoxSize: 100 }).vectorPathData);
    for (const [index, [x1, y1, x2, y2]] of proportional.entries()) {
      const inner = Math.hypot(x1 - 50, y1 - 50), outer = Math.hypot(x2 - 50, y2 - 50);
      expect(outer).toBeCloseTo(47.5, 2);
      expect(inner / outer).toBeCloseTo(index === 0 ? 0.8 : 90 / 95, 2);
      expect(outer - inner).toBeGreaterThan(2);
    }
    const same = ticks({ count: 8, majorEvery: 3, innerR: 1000, outerR: 1000, viewBoxSize: 200 });
    for (const [i, [x1, y1, x2, y2]] of segments(same.vectorPathData).entries()) {
      if (i % 3 !== 0) expect(Math.hypot(x2 - x1, y2 - y1)).toBeGreaterThan(1);
    }
    const zero = ticks({ count: 4, majorEvery: 2, innerR: 0, outerR: 0, viewBoxSize: 200 });
    expect(segments(zero.vectorPathData).every(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1) > 0)).toBe(true);
    const rectangular = proceduralVectorPath('radialTicks', { vectorViewBox: '10 20 200 100', vectorMacroParams: { count: 4, innerR: 80, outerR: 90, viewBoxSize: 400 } })!;
    expect(rectangular.vectorViewBox).toBe('10 20 200 100');
    for (const [, , x2, y2] of segments(rectangular.vectorPathData)) expect(Math.hypot(x2 - 110, y2 - 70)).toBeLessThan(50);
  });

  it('accumulates nested CTM scales, translation and rotation without losing editable stroke width', () => {
    const nested = compileNativeSvgLayer({ id: 'stroke', kind: 'svg', svg: svg('<g transform="scale(2)"><g transform="translate(1 1) scale(3)"><path d="M1 1 L10 10" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-dasharray="2 4"/></g></g>') })[0];
    expect(nested).toMatchObject({ kind: 'vector', vectorPathData: 'M8 8L62 62', vectorStrokeWidth: 12, vectorDashArray: '12 24' });
    const nonuniform = compileNativeSvgLayer({ id: 'stroke', kind: 'svg', svg: svg('<g transform="scale(2 8)"><path d="M1 1 L10 10" stroke="#FFFFFF" stroke-width="2"/></g>') })[0];
    expect(nonuniform.vectorStrokeWidth).toBe(8);
    const rotated = compileNativeSvgLayer({ id: 'stroke', kind: 'svg', svg: svg('<g transform="rotate(45) scale(2)"><path d="M1 1 L10 10" stroke="#FFFFFF" stroke-width="2"/></g>') })[0];
    expect(rotated.vectorStrokeWidth).toBeCloseTo(4, 8);
    const large = compileNativeSvgLayer({ id: 'stroke', kind: 'svg', svg: svg('<g transform="scale(20)"><path d="M1 1 L10 10" stroke="#FFFFFF" stroke-width="2"/></g>') })[0];
    expect(stageLayerSchema.parse(large).vectorStrokeWidth).toBe(40);
  });

  it('honors vector-effect on a path or group and emits matching Stage/Canvas non-scaling strokes', () => {
    const compiled = compileNativeSvgLayer({ id: 'stroke', kind: 'svg', svg: svg('<g transform="scale(3)" vector-effect="non-scaling-stroke"><path d="M1 1 L10 10" stroke="#FFFFFF" stroke-width="2"/><path d="M2 2 L8 8" stroke="#FFFFFF" stroke-width="2" vector-effect="none"/></g>') });
    expect(compiled[0]).toMatchObject({ vectorStrokeWidth: 2, vectorNonScalingStroke: true });
    expect(compiled[1].vectorStrokeWidth).toBe(6);
    expect(compiled[1].vectorNonScalingStroke).toBe(false);
    const layer = stageLayerSchema.parse(compiled[0]);
    expect(vectorSvgMarkup(layer, 1, 'stroke')).toContain('vector-effect="non-scaling-stroke"');
    expect(vectorSvgMarkup({ ...layer, vectorNonScalingStroke: false }, 1, 'stroke')).not.toContain('vector-effect="non-scaling-stroke"');
    expect(() => compileNativeSvgLayer({ id: 'bad', svg: svg('<path d="M1 1 L10 10" vector-effect="invalid"/>') })).toThrow(/vector-effect/);
    vi.stubGlobal('Path2D', class { constructor(public data: string) {} });
    const widths: number[] = [];
    const dash: number[][] = [];
    const paths: string[] = [];
    const stack: number[][] = [];
    let scale = [2, 2];
    const ctx = { globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, save() { stack.push([...scale]); }, restore() { scale = stack.pop()!; }, rotate() {}, scale(x: number, y: number) { scale = [scale[0] * x, scale[1] * y]; }, translate() {}, setLineDash(value: number[]) { dash.push(value); }, fill() {}, stroke(this: { lineWidth: number }, path: { data: string }) { widths.push(this.lineWidth * scale[0]); paths.push(path.data); } } as unknown as CanvasRenderingContext2D;
    paintVectorCanvas(ctx, layer, 200, 200, 1);
    paintVectorCanvas(ctx, { ...layer, vectorNonScalingStroke: false }, 200, 200, 1);
    expect(widths).toEqual([4, 8]);
    expect(paths[0]).toBe('M-94-94L-40-40');
    expect(paths[1]).toBe('M3 3L30 30');
    expect(dash).toEqual([[], []]);
    const implicit = stageLayerSchema.parse({ ...compiled[0], vectorNonScalingStroke: undefined, heightScale: 2, vectorDashArray: '4 4' });
    expect(vectorSvgMarkup(implicit, 1, 'stroke')).toContain('vector-effect="non-scaling-stroke"');
    expect(vectorSvgMarkup({ ...implicit, vectorNonScalingStroke: false }, 1, 'stroke')).not.toContain('vector-effect="non-scaling-stroke"');
    paintVectorCanvas(ctx, implicit, 200, 400, 1);
    expect(dash.at(-1)).toEqual([4, 4]);
    expect(widths.at(-1)).toBe(4);
  });

  it('keeps generic editable macro geometry in a valid MotionDoc', () => {
    const doc = motionDocSchema.parse({ title: 'Generic', beats: [{ id: 'b1', layers: [expandVectorMacro({ id: 'ticks', kind: 'vector', vectorMacro: 'radialTicks', vectorMacroParams: { count: 8 } })] }] });
    expect(doc.beats[0].layers[0]).toMatchObject({ kind: 'vector', vectorMacro: 'radialTicks', vectorPrimitive: 'path' });
    expect(doc.beats[0].layers[0].vectorPathData).toContain('M ');
  });
});
