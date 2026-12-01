import 'fake-indexeddb/auto';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { compileOpenUILangToDoc, docToOpenUILang } from '../openui/motionStageLibrary';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { useStudioStore } from '../store/studioStore';
import {
  motionDocSchema,
  stageLayerSchema,
  vectorPrimitiveSchema,
  type MotionDoc,
} from '../types/motionDoc';
import { booleanVectorPaths, offsetVectorPath } from '../vector/booleanGeometry';
import {
  alignVectorNodes,
  convertVectorNodeType,
  createVectorGeometry,
  insertVectorNode,
  joinVectorPaths,
  listVectorNodes,
  moveVectorHandle,
  moveVectorNode,
  reverseVectorPath,
  simplifyVectorPath,
  splitVectorPathAtNode,
  transformVectorPath,
  vectorPrimitiveToPath,
} from '../vector/pathEditing';
import { createPhase4WorkbenchFixture } from '../vector/phase4Fixture';
import { importVectorSvg, exportVectorSvg } from '../vector/svgIO';
import { applyVectorCommand } from '../vector/vectorCommands';
import { vectorDash, vectorPathLength, vectorSvgMarkup } from '../vector/vectorRendering';
import {
  resolveVectorSymbol,
  synchronizeVectorSymbols,
  vectorGradientPoints,
  vectorLayerMatrix,
  vectorPath,
} from '../vector/vectorScene';
import { VectorInspector, VectorPathField, VectorViewBoxField } from '../vector/VectorInspector';
import { DraftNumberInput } from '../inspector/InspectorPanel';

const square = 'M 0 0 H 60 V 60 H 0 Z';
const other = 'M 40 40 H 100 V 100 H 40 Z';
const area = (data: string) => Math.abs(createVectorGeometry(data).area);
const layerById = (doc: MotionDoc, id: string) =>
  doc.beats.flatMap((b) => b.layers).find((layer) => layer.id === id)!;

describe('Phase 4 geometry correctness', () => {
  it('exposes every horizontal, vertical, quadratic and arc endpoint with correctly attached handles', () => {
    expect(listVectorNodes(square)).toHaveLength(4);
    const nodes = listVectorNodes('M 0 0 C 10 20 30 40 50 50 L 90 0');
    expect(nodes[0].outHandle).toEqual({ x: 10, y: 20 });
    expect(nodes[1].inHandle).toEqual({ x: 30, y: 40 });
    expect(nodes[1].outHandle).toBeUndefined();
    expect(listVectorNodes('M 0 0 Q 30 90 60 0')[0].outHandle).toBeDefined();
    expect(listVectorNodes(vectorPrimitiveToPath('circle')).length).toBeGreaterThanOrEqual(4);
  });

  it('moves an anchor together with its own handles, not the previous anchor controls', () => {
    const data = 'M 0 0 C 10 20 30 40 50 50 C 70 60 80 40 90 0';
    const moved = listVectorNodes(moveVectorNode(data, 1, 60, 70));
    expect(moved[0].outHandle).toEqual({ x: 10, y: 20 });
    expect(moved[1].inHandle).toEqual({ x: 40, y: 60 });
    expect(moved[1].outHandle).toEqual({ x: 80, y: 80 });
  });

  it('enforces symmetric and smooth handle constraints across adjacent curves', () => {
    const data = convertVectorNodeType('M 0 0 L 50 50 L 100 0', 1, 'symmetric');
    const symmetric = listVectorNodes(moveVectorHandle(data, 1, 'out', 75, 80, 'symmetric'))[1];
    expect(symmetric.inHandle).toEqual({ x: 25, y: 20 });
    expect(symmetric.outHandle).toEqual({ x: 75, y: 80 });
    const broken = listVectorNodes(moveVectorHandle(data, 1, 'out', 75, 80, 'corner'))[1];
    expect(broken.inHandle).not.toEqual(symmetric.inHandle);
  });

  it('inserts and splits cubic curves without changing their geometry or length', () => {
    const data = 'M 0 0 C 0 100 100 100 100 0';
    const inserted = insertVectorNode(data, 0);
    expect(listVectorNodes(inserted)).toHaveLength(3);
    expect(vectorPathLength(inserted)).toBeCloseTo(vectorPathLength(data), 2);
    const split = splitVectorPathAtNode(inserted, 1)!;
    expect(vectorPathLength(split[0]) + vectorPathLength(split[1])).toBeCloseTo(
      vectorPathLength(data),
      2
    );
    expect(vectorPathLength(joinVectorPaths(split[0], split[1]))).toBeCloseTo(
      vectorPathLength(data),
      2
    );
  });

  it('reverses Beziers and keeps separate subpaths separate during simplification', () => {
    const reversed = listVectorNodes(reverseVectorPath('M 0 0 C 0 100 100 100 100 0'));
    expect(reversed[0]).toMatchObject({ x: 100, y: 0, outHandle: { x: 100, y: 100 } });
    const data = simplifyVectorPath('M 0 0 L 10 0.01 L 20 0 Z M 70 0 L 80 0.01 L 90 0', 0.5);
    expect(createVectorGeometry(data).children).toHaveLength(2);
    expect((createVectorGeometry(data).children[0] as paper.Path).closed).toBe(true);
  });

  it('cuts a closed contour once without duplicating its geometry', () => {
    const cut = splitVectorPathAtNode(square, 1)!;
    expect(cut[1]).toBe('');
    expect(vectorPathLength(cut[0])).toBeCloseTo(vectorPathLength(square), 2);
    expect(listVectorNodes(cut[0]).every((node) => !node.closed)).toBe(true);
  });

  it.each([
    ['union', 6800],
    ['subtract', 3200],
    ['intersect', 400],
    ['exclude', 6400],
  ] as const)('computes %s with exact rectangle areas', (operation, expected) => {
    expect(area(booleanVectorPaths(square, other, operation))).toBeCloseTo(expected, 2);
  });

  it('keeps curved Boolean boundaries and permits legitimately empty intersections', () => {
    const circle = vectorPrimitiveToPath('circle');
    const result = booleanVectorPaths(circle, 'M 50 0 H 100 V 100 H 50 Z', 'intersect');
    expect(result).toContain('C');
    expect(area(result)).toBeCloseTo(area(circle) / 2, 1);
    expect(
      booleanVectorPaths('M 0 0 H 10 V 10 H 0 Z', 'M 80 80 H 90 V 90 H 80 Z', 'intersect')
    ).toBe('');
  });

  it('outlines open strokes and offsets closed shapes into editable curves', () => {
    const outline = offsetVectorPath('M 10 50 L 90 50', 5, true);
    expect(area(outline)).toBeGreaterThan(790);
    expect(listVectorNodes(outline).every((node) => node.closed)).toBe(true);
    expect(area(offsetVectorPath(square, 5))).toBeGreaterThan(area(square));
    expect(area(offsetVectorPath('M 10 50 L 90 50', 5, true, 'miter', 'square'))).toBeCloseTo(
      900,
      1
    );
    expect(
      area(
        offsetVectorPath('M 10 50 L 90 50', 5, true, 'miter', 'butt', {
          array: [10, 10],
          offset: 0,
        })
      )
    ).toBeCloseTo(400, 1);
  });

  it('aligns and distributes selected nodes without touching other nodes', () => {
    const data = 'M 0 0 L 20 40 L 100 80 L 120 90';
    const aligned = listVectorNodes(alignVectorNodes(data, [0, 1, 2], 'distributeX'));
    expect(aligned[1].x).toBe(50);
    expect(aligned[3]).toMatchObject({ x: 120, y: 90 });
  });

  it('implements every advertised primitive and keeps arc, pie, and polygon distinct', () => {
    for (const primitive of vectorPrimitiveSchema.options.filter((p) => p !== 'path'))
      expect(listVectorNodes(vectorPrimitiveToPath(primitive)).length, primitive).toBeGreaterThan(
        1
      );
    expect(vectorPrimitiveToPath('arc')).not.toBe(vectorPrimitiveToPath('polygon'));
    expect(vectorPrimitiveToPath('pie')).toMatch(/Z$/);
    expect(vectorPrimitiveToPath('star', 5, 0.5, 0)).not.toBe(
      vectorPrimitiveToPath('star', 5, 0.5, 5)
    );
  });
});

describe('Phase 4 shared user and Co-Director transactions', () => {
  it('normalizes non-square artwork, masks, strokes and dash units without changing their rendered geometry', () => {
    const doc = createPhase4WorkbenchFixture();
    const original = layerById(doc, 'p4-curve');
    Object.assign(original, {
      vectorViewBox: '10 20 200 80',
      vectorClipPathData: 'M 10 20 H 100 V 100 H 10 Z',
      vectorMaskMode: 'clip',
      vectorDashArray: '8 4',
      vectorDashOffset: 3,
    });
    const before = createVectorGeometry(
      transformVectorPath(vectorPath(original), vectorLayerMatrix(original, doc))
    ).bounds;
    const after = applyVectorCommand(doc, { operation: 'normalize', layerIds: ['p4-curve'] });
    const normalized = layerById(after, 'p4-curve');
    const bounds = createVectorGeometry(
      transformVectorPath(vectorPath(normalized), vectorLayerMatrix(normalized, after))
    ).bounds;
    expect(normalized.vectorViewBox).toBe('0 0 100 40');
    expect(bounds.x).toBeCloseTo(before.x, 2);
    expect(bounds.y).toBeCloseTo(before.y, 2);
    expect(bounds.width).toBeCloseTo(before.width, 2);
    expect(bounds.height).toBeCloseTo(before.height, 2);
    expect(normalized.vectorStrokeWidth).toBe(original.vectorStrokeWidth / 2);
    expect(normalized.vectorDashArray).toBe('4 2');
    expect(normalized.vectorDashOffset).toBe(1.5);
    expect(normalized.vectorClipPathData).not.toBe(original.vectorClipPathData);
  });
  it('merges nested paint patches without resetting gradient kinds, coordinates or stops', () => {
    const doc = createPhase4WorkbenchFixture();
    const before = layerById(doc, 'p4-gradient-fill').vectorFill;
    const after = applyVectorCommand(doc, {
      operation: 'set',
      layerIds: ['p4-gradient-fill'],
      options: { patch: { vectorFill: { opacity: 0.35 } } },
    });
    expect(layerById(after, 'p4-gradient-fill').vectorFill).toEqual({ ...before, opacity: 0.35 });
  });
  it('combines transformed layers atomically while preserving audio and unrelated beats', () => {
    const before = createPhase4WorkbenchFixture();
    const snapshot = JSON.stringify(before);
    const after = applyVectorCommand(before, {
      operation: 'union',
      layerIds: ['p4-square', 'p4-circle'],
    });
    expect(after.beats[0].layers.filter((l) => l.kind === 'vector')).toHaveLength(1);
    expect(layerById(after, 'p4-square').vectorPathData).toContain('C');
    expect(layerById(after, 'p4-square').vectorSourceIds).toContain('p4-circle');
    expect(after.beats.slice(1)).toEqual(before.beats.slice(1));
    expect(after.audio).toEqual(before.audio);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it('rejects locked, cross-beat, non-vector and invalid transactions without mutating input', () => {
    const doc = createPhase4WorkbenchFixture();
    const snapshot = JSON.stringify(doc);
    for (const layerIds of [
      ['p4-square', 'p4-curve'],
      ['p4-square', 'p4-construction-title'],
    ])
      expect(() => applyVectorCommand(doc, { operation: 'union', layerIds })).toThrow();
    layerById(doc, 'p4-square').locked = true;
    expect(() =>
      applyVectorCommand(doc, { operation: 'reverse', layerIds: ['p4-square'] })
    ).toThrow(/Unlock/);
    layerById(doc, 'p4-square').locked = false;
    expect(() =>
      applyVectorCommand(doc, {
        operation: 'set',
        layerIds: ['p4-square'],
        options: { patch: { vectorPathData: 'M NaN Infinity' } },
      })
    ).toThrow();
    expect(JSON.stringify(doc)).toBe(snapshot);
  });

  it('propagates master edits, supports instance editing and detachment, and retains geometry after deleting a master', () => {
    let doc = createPhase4WorkbenchFixture();
    doc = applyVectorCommand(doc, {
      operation: 'set',
      layerIds: ['p4-instance-a'],
      options: { patch: { vectorPoints: 11 } },
    });
    expect(layerById(doc, 'p4-master').vectorPoints).toBe(11);
    expect(layerById(doc, 'p4-instance-b').vectorPoints).toBe(11);
    expect(layerById(doc, 'p4-instance-a').rotationDeg).toBe(20);
    doc = applyVectorCommand(doc, { operation: 'detachSymbol', layerIds: ['p4-instance-b'] });
    doc = applyVectorCommand(doc, {
      operation: 'set',
      layerIds: ['p4-master'],
      options: { patch: { vectorPoints: 7 } },
    });
    expect(layerById(doc, 'p4-instance-a').vectorPoints).toBe(7);
    expect(layerById(doc, 'p4-instance-b').vectorPoints).toBe(11);
    const removed = synchronizeVectorSymbols(
      {
        ...doc,
        beats: doc.beats.map((b) => ({
          ...b,
          layers: b.layers.filter((l) => l.id !== 'p4-master'),
        })),
      },
      doc
    );
    expect(layerById(removed, 'p4-instance-a').vectorSymbolSourceId).toBeUndefined();
    expect(layerById(removed, 'p4-instance-a').vectorPoints).toBe(7);
  });

  it('creates instances with distinct persistent ids and rejects duplicate symbol masters', () => {
    let doc = applyVectorCommand(createPhase4WorkbenchFixture(), {
      operation: 'createInstance',
      layerIds: ['p4-master'],
    });
    expect(
      doc.beats[5].layers.filter((l) => l.vectorSymbolSourceId === 'p4-signal-symbol')
    ).toHaveLength(3);
    doc = applyVectorCommand(doc, { operation: 'createSymbol', layerIds: ['p4-curve'] });
    expect(layerById(doc, 'p4-curve').vectorSymbolId).toBe('symbol-p4-curve');
    expect(() =>
      applyVectorCommand(doc, {
        operation: 'createSymbol',
        layerIds: ['p4-star'],
        options: { symbolId: 'p4-signal-symbol' },
      })
    ).toThrow(/Duplicate/);
  });

  it('releases masks as editable geometry and preserves custom primitive parameters on conversion', () => {
    const doc = createPhase4WorkbenchFixture();
    const released = applyVectorCommand(doc, { operation: 'unmask', layerIds: ['p4-mask-alpha'] });
    expect(layerById(released, 'p4-mask-alpha').vectorMaskMode).toBe('none');
    expect(
      released.beats[3].layers.some(
        (layer) =>
          layer.id.includes('released-mask') &&
          layer.vectorPathData === layerById(doc, 'p4-mask-alpha').vectorClipPathData
      )
    ).toBe(true);
    const arc = applyVectorCommand(doc, {
      operation: 'set',
      layerIds: ['p4-star'],
      options: {
        patch: {
          vectorPrimitive: 'arc',
          vectorArcStart: 45,
          vectorArcEnd: 120,
          vectorOuterRadius: 30,
        },
      },
    });
    const converted = applyVectorCommand(arc, { operation: 'convert', layerIds: ['p4-star'] });
    expect(vectorPathLength(layerById(converted, 'p4-star').vectorPathData!)).toBeCloseTo(
      (30 * 75 * Math.PI) / 180,
      1
    );
  });

  it('requires an explicit unlock transaction and rejects settings-based lock bypasses', () => {
    const doc = createPhase4WorkbenchFixture();
    layerById(doc, 'p4-square').locked = true;
    const tampered = structuredClone(doc);
    layerById(tampered, 'p4-square').x = 44;
    expect(
      compileOpenUILangToDoc({
        rawModelOutput: docToOpenUILang(tampered),
        baseDoc: doc,
        isPatch: true,
      }).ok
    ).toBe(false);
    expect(
      applyVectorCommand(doc, {
        operation: 'set',
        layerIds: ['p4-square'],
        options: { patch: { locked: false } },
      }).beats[0].layers[0].locked
    ).toBe(false);
  });

  it('divides into independently editable pieces and trims without deleting the top artwork', () => {
    const make = (color: string) =>
      motionDocSchema.parse({
        beats: [
          {
            id: 'pieces',
            layers: [
              stageLayerSchema.parse({
                id: 'a',
                kind: 'vector',
                vectorPrimitive: 'path',
                vectorPathData: square,
                vectorFill: { color: '#FF0000' },
              }),
              stageLayerSchema.parse({
                id: 'b',
                kind: 'vector',
                vectorPrimitive: 'path',
                vectorPathData: other,
                vectorFill: { color },
              }),
            ],
          },
        ],
      });
    const doc = make('#00FF00');
    const divided = applyVectorCommand(doc, { operation: 'divide', layerIds: ['a', 'b'] });
    expect(divided.beats[0].layers).toHaveLength(3);
    expect(
      divided.beats[0].layers.reduce((sum, layer) => sum + area(layer.vectorPathData!), 0)
    ).toBeCloseTo(6800, 2);
    const trimmed = applyVectorCommand(doc, { operation: 'trim', layerIds: ['a', 'b'] });
    expect(trimmed.beats[0].layers).toHaveLength(2);
    expect(area(layerById(trimmed, 'b').vectorPathData!)).toBeCloseTo(3600, 2);
    expect(
      applyVectorCommand(doc, { operation: 'merge', layerIds: ['a', 'b'] }).beats[0].layers
    ).toHaveLength(2);
    expect(
      applyVectorCommand(make('#FF0000'), { operation: 'merge', layerIds: ['a', 'b'] }).beats[0]
        .layers
    ).toHaveLength(1);
  });

  it('preserves every vector property during a complete agent round-trip and an unrelated audio patch', () => {
    const doc = createPhase4WorkbenchFixture();
    Object.assign(layerById(doc, 'p4-gradient-fill'), {
      vectorViewBox: '10 20 100 80',
      vectorStrokeLinecap: 'square',
      vectorDashArray: '8 4',
      vectorTrimStart: 0.25,
      vectorTrimEnd: 0.75,
    });
    for (const rawModelOutput of [
      docToOpenUILang(doc),
      'audio = AudioMix("cleanGlass", "analogGroove")',
    ]) {
      const result = compileOpenUILangToDoc({ rawModelOutput, baseDoc: doc, isPatch: true });
      expect(result.ok, JSON.stringify(result.telemetry)).toBe(true);
      for (const layer of doc.beats.flatMap((b) => b.layers).filter((l) => l.kind === 'vector'))
        expect(layerById(result.doc!, layer.id), layer.id).toEqual(layer);
    }
  });

  it('executes the same Boolean and symbol operations through the validated agent grammar', () => {
    const base = createPhase4WorkbenchFixture();
    const source = `edit = VectorEdit("union", ["p4-square", "p4-circle"], "{}")\nnofit = SafeZoneFit("", false)\nroot = MotionVideo("Vector Workbench Lab", cfg, [b1, b2, b3, b4, b5, b6], palette, audio, nofit, voice, [edit])`;
    const result = compileOpenUILangToDoc({ rawModelOutput: source, baseDoc: base, isPatch: true });
    expect(result.ok, JSON.stringify(result.telemetry)).toBe(true);
    expect(layerById(result.doc!, 'p4-circle')).toBeUndefined();
    expect(layerById(result.doc!, 'p4-square').vectorPathData).toContain('C');
    const invalid = compileOpenUILangToDoc({
      rawModelOutput: source.replace('"union"', '"not-an-operation"'),
      baseDoc: base,
      isPatch: true,
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.doc).toBeNull();
    expect(layerById(base, 'p4-circle')).toBeDefined();
  });

  it('supports real persisted undo/redo and cancellation of live geometry edits', async () => {
    const record = await useStudioStore.getState().createNewProject('phase4-workbench-lab');
    const store = () => useStudioStore.getState();
    store().selectBeat('p4-construction');
    store().selectLayer('p4-square');
    const count = store().undoStack.length;
    expect(store().executeVectorCommand('union', {}, ['p4-square', 'p4-circle'])).toBe(true);
    expect(store().undoStack).toHaveLength(count + 1);
    store().undo();
    expect(layerById(store().activeProject!.doc, 'p4-circle')).toBeDefined();
    store().redo();
    expect(layerById(store().activeProject!.doc, 'p4-circle')).toBeUndefined();
    store().selectBeat('p4-nodes');
    store().selectLayer('p4-curve');
    const before = store().activeProject!.doc;
    store().beginLayerDrag();
    store().updateLayerLive('p4-nodes', 'p4-curve', { vectorPathData: 'M 0 0 L 30 30' });
    store().cancelLayerDrag();
    expect(store().activeProject!.doc).toEqual(before);
    expect(record.doc.templateId).toBe('phase4-workbench-lab');
  });
});

describe('Phase 4 SVG, paint, masking and acceptance fixture', () => {
  it('commits numeric Enter once and cancels Escape without an accidental undo transaction', () => {
    const values: number[] = [];
    const ui = render(
      <DraftNumberInput
        ariaLabel="Numeric transaction"
        value={5}
        onCommit={(value) => values.push(value)}
      />
    );
    const input = ui.getByLabelText('Numeric transaction');
    fireEvent.focus(input);
    (input as HTMLInputElement).focus();
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(values).toEqual([8]);
    (input as HTMLInputElement).focus();
    fireEvent.change(input, { target: { value: '12' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(values).toEqual([8]);
  });
  it('round-trips all vector properties, gradients, masks and symbols through editable SVG', () => {
    const doc = createPhase4WorkbenchFixture();
    for (const beat of doc.beats) {
      const imported = importVectorSvg(exportVectorSvg(doc, beat.id), doc);
      const source = beat.layers.filter((l) => l.kind === 'vector');
      expect(imported).toHaveLength(source.length);
      imported.forEach((layer, i) => {
        const original = resolveVectorSymbol(doc, source[i]);
        expect(layer.vectorPathData).toBe(original.vectorPathData);
        expect(layer.vectorFill).toEqual(original.vectorFill);
        expect(layer.vectorMaskMode).toBe(original.vectorMaskMode);
        expect(layer.vectorClipPathData).toBe(original.vectorClipPathData);
      });
    }
  });

  it('imports ordinary grouped SVG primitives as genuine transformed editable geometry', () => {
    const doc = createPhase4WorkbenchFixture();
    const imported = importVectorSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><g transform="translate(20 5)" fill="#123456"><rect id="box" width="60" height="40"/><circle cx="100" cy="40" r="20"/></g></svg>',
      doc
    );
    expect(imported).toHaveLength(2);
    expect(listVectorNodes(imported[0].vectorPathData!)[0].x).toBe(20);
    expect(imported[0].vectorFill.color).toBe('#123456');
    expect(imported.every((l) => l.kind === 'vector' && l.vectorPrimitive === 'path')).toBe(true);
  });

  it.each([
    '<svg><script>throw 1</script></svg>',
    '<svg><image href="https://example.invalid/image.png"/></svg>',
    '<!DOCTYPE svg [<!ENTITY x "test">]><svg/>',
    '<svg><path onload="test()" d="M0 0L1 1"/></svg>',
    '<svg><path fill="url(https://example.invalid/paint)" d="M0 0L1 1"/></svg>',
  ])('rejects active or external SVG content', (source) => {
    expect(() => importVectorSvg(source, createPhase4WorkbenchFixture())).toThrow();
  });

  it('escapes SVG text and metadata instead of introducing markup', () => {
    const doc = createPhase4WorkbenchFixture();
    doc.title = '<script>not markup</script>';
    layerById(doc, 'p4-square').name = '<image href="external"/>';
    const svg = exportVectorSvg(doc, 'p4-construction');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('<image');
    expect(svg).toContain('&lt;script&gt;');
  });

  it('uses distinct alpha, luminance, inverted, and clipping definitions', () => {
    const doc = createPhase4WorkbenchFixture();
    const markup = ['clip', 'alpha', 'luminance', 'inverted'].map((mode) =>
      vectorSvgMarkup(layerById(doc, `p4-mask-${mode}`))
    );
    expect(markup[0]).toContain('<clipPath');
    expect(markup[1]).toContain('mask-type:alpha');
    expect(markup[2]).toContain('mask-type:luminance');
    expect(markup[3]).toContain('fill="white"');
    expect(markup[3]).toContain('stop-color="#000000"');
    expect(new Set(markup).size).toBe(4);
  });

  it('computes identical normalized trim lengths and editable gradient coordinates', () => {
    const layer = stageLayerSchema.parse({
      id: 'paint',
      kind: 'vector',
      vectorPrimitive: 'path',
      vectorPathData: 'M0 0L300 0',
      vectorTrimStart: 0.25,
      vectorTrimEnd: 0.75,
      vectorFill: { kind: 'linearGradient', startX: 0.1, startY: 0.2, endX: 0.9, endY: 0.8 },
    });
    expect(vectorDash(layer, 1)).toEqual({ array: [150, 150], offset: -75 });
    expect(vectorGradientPoints(layer.vectorFill, '10 20 200 100')).toMatchObject({
      x1: 30,
      y1: 40,
      x2: 190,
      y2: 100,
    });
  });

  it('does not commit invalid or incomplete text drafts to the document', async () => {
    await useStudioStore.getState().createNewProject('phase4-workbench-lab');
    const state = useStudioStore.getState();
    state.selectBeat('p4-nodes');
    state.selectLayer('p4-curve');
    const layer = layerById(useStudioStore.getState().activeProject!.doc, 'p4-curve');
    const ui = render(
      <>
        <VectorPathField layer={layer} />
        <VectorViewBoxField layer={layer} />
      </>
    );
    fireEvent.change(ui.getByLabelText('SVG Path Data'), { target: { value: 'M invalid' } });
    fireEvent.blur(ui.getByLabelText('SVG Path Data'));
    fireEvent.change(ui.getByLabelText('SVG ViewBox'), { target: { value: '0 0 0 100' } });
    fireEvent.blur(ui.getByLabelText('SVG ViewBox'));
    expect(layerById(useStudioStore.getState().activeProject!.doc, layer.id)).toEqual(layer);
    expect(ui.getAllByRole('alert')).toHaveLength(2);
  });

  it('exposes the full construction, mask, gradient and symbol workflow in the inspector', async () => {
    await useStudioStore.getState().createNewProject('phase4-workbench-lab');
    const state = useStudioStore.getState();
    state.selectBeat('p4-nodes');
    state.selectLayer('p4-curve');
    const layer = layerById(useStudioStore.getState().activeProject!.doc, 'p4-curve');
    const ui = render(<VectorInspector layer={layer} />);
    for (const name of [
      'Union',
      'Outline Stroke',
      'Release Compound',
      'Split at Node',
      'Drag Gradient Handles',
      'Create Symbol',
      'New Instance',
      'Detach Symbol',
    ])
      expect(ui.getByRole('button', { name })).toBeTruthy();
    fireEvent.click(ui.getByRole('button', { name: 'Create Symbol' }));
    expect(layerById(useStudioStore.getState().activeProject!.doc, 'p4-curve').vectorSymbolId).toBe(
      'symbol-p4-curve'
    );
  });

  it('ships a schema-valid, 100/100 acceptance fixture covering every Phase 4 area', () => {
    const doc = createPhase4WorkbenchFixture();
    expect(() => motionDocSchema.parse(doc)).not.toThrow();
    expect(lintMotionDoc(doc).score).toBe(100);
    const layers = doc.beats.flatMap((b) => b.layers).filter((l) => l.kind === 'vector');
    expect(new Set(layers.map((l) => l.vectorMaskMode)).size).toBe(5);
    expect(layers.some((l) => l.vectorSymbolId)).toBe(true);
    expect(layers.some((l) => l.vectorFill.stops?.length === 3)).toBe(true);
  });
});
