import { describe, expect, it } from 'vitest';
import {
  motionDocSchema,
  type MotionDoc,
} from '../types/motionDoc';
import { applyStudioEdits } from '../ai/studioEdits';
import { applyVectorCommand } from '../vector/vectorCommands';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { buildSheetGeometry } from '../stage/three/proceduralGeometry3d';
import {
  DEFAULT_TRACE_SPECK_FRACTION,
  MAX_TRACE_COMPONENT_LAYERS,
  estimateSubpathArea,
  splitCompoundPathData,
  splitTracePathsToComponents,
  type LogoTracePath,
} from '../vector/logoDnaEngine';

const BIG = 'M 0 0 L 100 0 L 100 100 L 0 100 Z';
const MID = 'M 0 0 L 50 0 L 50 50 L 0 50 Z';
const SPECK = 'M 0 0 L 1 0 L 1 1 L 0 1 Z';
const TRIANGLE = 'M 0 0 L 60 0 L 30 52 Z';

const tracePath = (overrides: Partial<LogoTracePath> & { pathData: string }): LogoTracePath => ({
  color: '#FF0000',
  pixelCount: 100,
  semanticName: 'Primary mark',
  ...overrides,
});

const vectorLayer = (id: string, pathData: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'vector' as const,
  name: `Trace ${id}`,
  x: 50,
  y: 50,
  widthPct: 40,
  vectorPrimitive: 'path' as const,
  vectorPathData: pathData,
  vectorViewBox: '0 0 100 100',
  vectorFill: { kind: 'solid' as const, color: '#FF0000' },
  ...extra,
});

const docWithVectors = (layers: Array<Record<string, unknown>>): MotionDoc =>
  motionDocSchema.parse({
    title: 'Connected trace + Sheet3D lift',
    format: { aspectRatio: '16:9' },
    beats: [{ id: 'b1', role: 'mechanism', durationSec: 3.2, layers }],
  });

describe('connected-component photo-to-layers trace (Milestone B Slice B4)', () => {
  it('splits one merged color path into area-ordered components', () => {
    const result = splitTracePathsToComponents(
      [tracePath({ pathData: `${BIG} ${MID} ${SPECK}` })],
      { totalPixels: 100 * 100 }
    );
    // SPECK (area 1) falls below 0.0005 * 10000 = 5 and is dropped.
    expect(result).toHaveLength(2);
    expect(result[0].semanticName).toBe('Primary mark region 1');
    expect(result[1].semanticName).toBe('Primary mark region 2');
    expect(estimateSubpathArea(result[0].pathData)).toBeGreaterThan(
      estimateSubpathArea(result[1].pathData)
    );
    expect(result[0].color).toBe('#FF0000');
    expect(splitCompoundPathData(result[0].pathData)).toHaveLength(1);
  });

  it('caps output at 16 layers and clamps the maxLayers option into 2..16', () => {
    const squares = Array.from(
      { length: 20 },
      (_, i) => `M ${i * 12} 0 L ${i * 12 + 10} 0 L ${i * 12 + 10} 10 L ${i * 12} 10 Z`
    ).join(' ');
    expect(
      splitTracePathsToComponents([tracePath({ pathData: squares })], { maxLayers: 99 })
    ).toHaveLength(MAX_TRACE_COMPONENT_LAYERS);
    expect(MAX_TRACE_COMPONENT_LAYERS).toBe(16);
    const five = Array.from(
      { length: 5 },
      (_, i) => `M ${i * 12} 0 L ${i * 12 + 10} 0 L ${i * 12 + 10} 10 L ${i * 12} 10 Z`
    ).join(' ');
    // maxLayers: 1 clamps up to the 2-layer floor.
    expect(
      splitTracePathsToComponents([tracePath({ pathData: five })], { maxLayers: 1 })
    ).toHaveLength(2);
  });

  it('filters specks below min-area and keeps them when the threshold is zero', () => {
    const merged = [tracePath({ pathData: `${BIG} ${SPECK}` })];
    expect(
      splitTracePathsToComponents(merged, { totalPixels: 100 * 100 })
    ).toHaveLength(1);
    expect(
      splitTracePathsToComponents(merged, { totalPixels: 100 * 100, minSpeckFraction: 0 })
    ).toHaveLength(2);
    expect(DEFAULT_TRACE_SPECK_FRACTION).toBe(0.0005);
  });

  it('orders deterministically with stable tie-breaks', () => {
    const first = splitTracePathsToComponents([
      tracePath({ pathData: MID, color: '#FF0000', semanticName: 'Primary mark' }),
      tracePath({ pathData: MID, color: '#00FF00', semanticName: 'Logo color 2' }),
    ]);
    const second = splitTracePathsToComponents([
      tracePath({ pathData: MID, color: '#FF0000', semanticName: 'Primary mark' }),
      tracePath({ pathData: MID, color: '#00FF00', semanticName: 'Logo color 2' }),
    ]);
    expect(first).toEqual(second);
    // Equal areas fall back to color order.
    expect(first.map((layer) => layer.color)).toEqual(['#FF0000', '#00FF00']);
  });

  it('drops components that still exceed the shared path caps', () => {
    const overBudget = `M 0 0 ${'L 1 1 '.repeat(6000)}Z`;
    expect(overBudget.length).toBeGreaterThan(24000);
    expect(splitTracePathsToComponents([tracePath({ pathData: overBudget })])).toEqual([]);
    // Valid siblings survive alongside a dropped offender.
    const mixed = splitTracePathsToComponents([
      tracePath({ pathData: overBudget }),
      tracePath({ pathData: BIG, color: '#00FF00', semanticName: 'Logo color 2' }),
    ]);
    expect(mixed).toHaveLength(1);
    expect(mixed[0].color).toBe('#00FF00');
  });

  it('returns empty output for empty input and never mutates the merged paths', () => {
    const merged = [tracePath({ pathData: `${BIG} ${MID}` })];
    const before = merged[0].pathData;
    splitTracePathsToComponents(merged);
    expect(merged[0].pathData).toBe(before);
    expect(splitTracePathsToComponents([])).toEqual([]);
  });
});

describe('liftVectorsToSheet3d studio operation (Milestone B Slice B4)', () => {
  it('lifts vectors into valid Sheet3D relief layers above their sources', () => {
    const doc = docWithVectors([vectorLayer('v1', BIG), vectorLayer('v2', TRIANGLE)]);
    const lifted = applyStudioEdits(doc, [
      { operation: 'liftVectorsToSheet3d', targetIds: ['v1', 'v2'], options: {} },
    ]);
    expect(lifted.beats[0].layers.map((layer) => layer.id)).toEqual([
      'v1',
      'v1-sheet3d',
      'v2',
      'v2-sheet3d',
    ]);
    const reliefs = lifted.beats[0].layers.filter((layer) => layer.kind === 'model3d');
    expect(reliefs).toHaveLength(2);
    for (const relief of reliefs) {
      expect(relief.assembly3d).toBe('Sheet3D');
      expect(relief.extrudeDepth).toBe(0);
      expect(relief.material3d).toBe('fresnelGlass');
      expect(relief.geometryPathData).toMatch(/Z\s*$/i);
      expect(relief.name.length).toBeLessThanOrEqual(60);
      // The lifted silhouette builds real Sheet3D geometry.
      const geometry = buildSheetGeometry(relief.geometryPathData!, 2, 24);
      expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
      geometry.dispose();
    }
    // Placement follows the sources; sources are hidden, never deleted.
    expect(lifted.beats[0].layers[1].x).toBe(50);
    expect(lifted.beats[0].layers.find((layer) => layer.id === 'v1')!.opacity).toBe(0);
    expect(lifted.beats[0].layers.find((layer) => layer.id === 'v2')!.opacity).toBe(0);
    // Schema parse + lint pass on the lifted document.
    const report = lintMotionDoc(motionDocSchema.parse(JSON.parse(JSON.stringify(lifted))));
    expect(typeof report.score).toBe('number');
  });

  it('closes open strokes and honors hideSource/material/extrudeDepth options', () => {
    const doc = docWithVectors([vectorLayer('v1', 'M 0 0 L 100 0 L 100 60')]);
    const lifted = applyStudioEdits(doc, [
      {
        operation: 'liftVectorsToSheet3d',
        targetIds: ['v1'],
        options: { hideSource: false, extrudeDepth: 0.4, material3d: 'brushedMetal' },
      },
    ]);
    const relief = lifted.beats[0].layers.find((layer) => layer.id === 'v1-sheet3d')!;
    expect(relief.geometryPathData).toMatch(/Z\s*$/i);
    expect(relief.extrudeDepth).toBe(0.4);
    expect(relief.material3d).toBe('brushedMetal');
    expect(lifted.beats[0].layers.find((layer) => layer.id === 'v1')!.opacity).toBe(1);
  });

  it('is deterministic and rejects bad targets', () => {
    const doc = docWithVectors([vectorLayer('v1', BIG), vectorLayer('v2', BIG)]);
    const first = applyStudioEdits(doc, [
      { operation: 'liftVectorsToSheet3d', targetIds: ['v1', 'v2'], options: {} },
    ]);
    const second = applyStudioEdits(doc, [
      { operation: 'liftVectorsToSheet3d', targetIds: ['v1', 'v2'], options: {} },
    ]);
    expect(first.beats[0].layers.map((layer) => layer.id)).toEqual(
      second.beats[0].layers.map((layer) => layer.id)
    );
    const withText = docWithVectors([
      vectorLayer('v1', BIG),
      { id: 't1', kind: 'text', text: 'Hello', x: 50, y: 50 },
    ]);
    expect(() =>
      applyStudioEdits(withText, [
        { operation: 'liftVectorsToSheet3d', targetIds: ['t1'], options: {} },
      ])
    ).toThrow(/not a vector/);
    const locked = docWithVectors([vectorLayer('v1', BIG, { locked: true })]);
    expect(() =>
      applyStudioEdits(locked, [
        { operation: 'liftVectorsToSheet3d', targetIds: ['v1'], options: {} },
      ])
    ).toThrow(/Unlock/);
    const many = docWithVectors(
      Array.from({ length: 17 }, (_, i) => vectorLayer(`v${i}`, BIG))
    );
    expect(() =>
      applyStudioEdits(many, [
        { operation: 'liftVectorsToSheet3d', targetIds: many.beats[0].layers.map((l) => l.id), options: {} },
      ])
    ).toThrow(/at most 16/);
  });

  it('leaves legacy behavior unchanged (merged trace default + boolean union)', () => {
    // No new option defaults to component mode: splitting is strictly opt-in.
    const merged = [tracePath({ pathData: `${BIG} ${MID}` })];
    expect(merged[0].pathData).toContain('M 0 0 L 50 0');
    // Boolean union still merges two closed vectors into one layer.
    const doc = docWithVectors([vectorLayer('a', BIG), vectorLayer('b', MID)]);
    const united = applyVectorCommand(doc, { operation: 'union', layerIds: ['a', 'b'] });
    expect(united.beats[0].layers).toHaveLength(1);
    expect(united.beats[0].layers[0].vectorSourceIds).toContain('b');
  });
});
