import { useEffect, useId, useState } from 'react';
import { useStudioStore } from '../store/studioStore';
import { vectorPaintSchema, type StageLayer, type VectorPaint } from '../types/motionDoc';
import { listVectorNodes, parseVectorViewBox } from './pathEditing';
import { vectorPathError } from './pathValidation';
import { vectorPath, vectorGradientPoints } from './vectorScene';
import type { VectorCommand } from './vectorCommands';

export function VectorNumber({
  label,
  value,
  min = -10000,
  max = 10000,
  step = 0.1,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const id = useId();
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (!draft.trim() || !Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    const next = Math.min(max, Math.max(min, n));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <label className="m2m-vector-field" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        className="m2m-input"
        type="number"
        inputMode="decimal"
        value={draft}
        min={min}
        max={max}
        step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(String(value));
            e.stopPropagation();
          }
        }}
      />
    </label>
  );
}

export function VectorPathField({ layer, mask = false }: { layer: StageLayer; mask?: boolean }) {
  const value = (mask ? layer.vectorClipPathData : layer.vectorPathData) ?? '';
  const [draft, setDraft] = useState(value);
  const update = useStudioStore((s) => s.updateSelectedLayer);
  useEffect(() => setDraft(value), [layer.id, value]);
  const error = vectorPathError(draft);
  return (
    <label className="m2m-vector-field">
      <span>{mask ? 'Mask Path Data' : 'SVG Path Data'}</span>
      <textarea
        aria-label={mask ? 'Mask Path Data' : 'SVG Path Data'}
        className="m2m-input m2m-mono"
        rows={3}
        value={draft}
        aria-invalid={Boolean(error)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (!error && draft !== value)
            update(
              'Edited validated vector path',
              mask
                ? { vectorClipPathData: draft }
                : { vectorPrimitive: 'path', vectorPathData: draft, vectorNodeTypes: {} }
            );
        }}
      />
      {error && <span role="alert">{error}</span>}
    </label>
  );
}

export function VectorViewBoxField({ layer }: { layer: StageLayer }) {
  const [draft, setDraft] = useState(layer.vectorViewBox);
  const update = useStudioStore((s) => s.updateSelectedLayer);
  useEffect(() => setDraft(layer.vectorViewBox), [layer.id, layer.vectorViewBox]);
  const n = draft
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const valid =
    n.length === 4 &&
    n.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6) &&
    n[2] > 0 &&
    n[3] > 0;
  return (
    <label className="m2m-vector-field">
      <span>SVG ViewBox</span>
      <input
        aria-label="SVG ViewBox"
        className="m2m-input m2m-mono"
        value={draft}
        aria-invalid={!valid}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (valid && draft !== layer.vectorViewBox)
            update('Changed validated vector viewBox', { vectorViewBox: draft });
        }}
      />
      {!valid && <span role="alert">Use minX minY width height with positive dimensions.</span>}
    </label>
  );
}

function PaintDetail({
  label,
  paint,
  onChange,
  showStops = true,
}: {
  label: string;
  paint: VectorPaint;
  onChange: (paint: VectorPaint) => void;
  showStops?: boolean;
}) {
  const gradient = paint.kind.endsWith('Gradient');
  const points = vectorGradientPoints(paint);
  const coordinates = {
    startX: points.x1 / 100,
    startY: points.y1 / 100,
    endX: points.x2 / 100,
    endY: points.y2 / 100,
  };
  const stops = paint.stops?.length
    ? paint.stops
    : [
        { offset: 0, color: paint.color, opacity: 1 },
        { offset: 1, color: paint.secondaryColor, opacity: 1 },
      ];
  const changeStop = (index: number, patch: Partial<(typeof stops)[number]>) =>
    onChange({
      ...paint,
      stops: stops.map((stop, i) => (i === index ? { ...stop, ...patch } : stop)),
    });
  return (
    <div className="m2m-vector-stack">
      <label className="m2m-vector-field">
        <span>{label} Base Color</span>
        <input
          aria-label={`${label} Base Color`}
          type="color"
          value={/^#[\da-f]{6}$/i.test(paint.color) ? paint.color : '#ffffff'}
          onChange={(e) => onChange({ ...paint, color: e.target.value })}
        />
      </label>
      <VectorNumber
        label={`${label} Opacity`}
        value={paint.opacity}
        min={0}
        max={1}
        step={0.01}
        onChange={(opacity) => onChange({ ...paint, opacity })}
      />
      {gradient && (
        <>
          <VectorNumber
            label={`${label} Gradient Angle`}
            value={paint.angleDeg}
            min={-360}
            max={360}
            onChange={(angleDeg) =>
              onChange({
                ...paint,
                angleDeg,
                startX: undefined,
                startY: undefined,
                endX: undefined,
                endY: undefined,
              })
            }
          />
          <div className="m2m-vector-grid">
            {(['startX', 'startY', 'endX', 'endY'] as const).map((key) => (
              <VectorNumber
                key={key}
                label={`${label} ${key}`}
                value={coordinates[key]}
                min={-4}
                max={4}
                step={0.01}
                onChange={(value) => onChange({ ...paint, ...coordinates, [key]: value })}
              />
            ))}
          </div>
          {showStops && (
            <>
              <div className="m2m-vector-section-title">
                <span>{label} Stops</span>
                <button
                  type="button"
                  className="m2m-btn"
                  disabled={stops.length >= 16}
                  onClick={() =>
                    onChange({
                      ...paint,
                      stops: [...stops, { offset: 0.5, color: paint.color, opacity: 1 }].sort(
                        (a, b) => a.offset - b.offset
                      ),
                    })
                  }
                >
                  Add Stop
                </button>
              </div>
              {stops.map((stop, i) => (
                <div className="m2m-vector-stop" key={i}>
                  <label>
                    <span className="m2m-sr-only">
                      {label} stop {i + 1} color
                    </span>
                    <input
                      aria-label={`${label} stop ${i + 1} color`}
                      type="color"
                      value={/^#[\da-f]{6}$/i.test(stop.color) ? stop.color : '#ffffff'}
                      onChange={(e) => changeStop(i, { color: e.target.value })}
                    />
                  </label>
                  <VectorNumber
                    label={`${label} Stop ${i + 1} Position`}
                    min={0}
                    max={1}
                    step={0.01}
                    value={stop.offset}
                    onChange={(offset) => changeStop(i, { offset })}
                  />
                  <VectorNumber
                    label={`${label} Stop ${i + 1} Alpha`}
                    min={0}
                    max={1}
                    step={0.01}
                    value={stop.opacity}
                    onChange={(opacity) => changeStop(i, { opacity })}
                  />
                  <button
                    type="button"
                    className="m2m-btn"
                    aria-label={`Remove ${label} stop ${i + 1}`}
                    disabled={stops.length <= 2}
                    onClick={() => onChange({ ...paint, stops: stops.filter((_, n) => n !== i) })}
                  >
                    x
                  </button>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}

export function VectorInspector({ layer }: { layer: StageLayer }) {
  const execute = useStudioStore((s) => s.executeVectorCommand);
  const selectedNodes = useStudioStore((s) => s.vectorSelectedNodes);
  const setNodes = useStudioStore((s) => s.setVectorSelectedNodes);
  const setTool = useStudioStore((s) => s.setVectorTool);
  const selectedIds = useStudioStore((s) => s.selectedLayerIds);
  const update = useStudioStore((s) => s.updateSelectedLayer);
  const target = useStudioStore((s) => s.vectorPaintTarget);
  const [radius, setRadius] = useState(4);
  const [tolerance, setTolerance] = useState(0.8);
  const [distance, setDistance] = useState(2);
  const nodes = listVectorNodes(vectorPath(layer));
  const indexes = selectedNodes.length ? selectedNodes.filter((i) => i < nodes.length) : [0];
  const run = (operation: VectorCommand['operation'], options: VectorCommand['options'] = {}) =>
    execute(operation, options);
  const paint = target === 'fill' ? layer.vectorFill : layer.vectorStroke;
  const box = parseVectorViewBox(layer.vectorViewBox);
  return (
    <section className="m2m-vector-panel" aria-label="Vector Authoring Workbench">
      <div className="m2m-vector-section-title">
        <strong>VECTOR WORKBENCH</strong>
        <button type="button" className="m2m-btn" onClick={() => setTool('node')}>
          Edit on Canvas
        </button>
      </div>
      <p className="m2m-vector-hint">
        Select base first, cutter second. Shift-click layers for multi-selection. Every operation is
        undoable.
      </p>
      <fieldset disabled={layer.locked} className="m2m-vector-stack">
        <details open>
          <summary>Geometry and Construction</summary>
          <div className="m2m-vector-grid">
            {(
              [
                'union',
                'subtract',
                'intersect',
                'exclude',
                'divide',
                'trim',
                'merge',
                'compound',
                'join',
              ] as const
            ).map((op) => (
              <button
                type="button"
                className="m2m-btn"
                key={op}
                disabled={selectedIds.length < 2}
                onClick={() => run(op)}
              >
                {op === 'exclude' ? 'Exclude / XOR' : op[0].toUpperCase() + op.slice(1)}
              </button>
            ))}
            <button type="button" className="m2m-btn" onClick={() => run('release')}>
              Release Compound
            </button>
            <button type="button" className="m2m-btn" onClick={() => run('outline')}>
              Outline Stroke
            </button>
            <button type="button" className="m2m-btn" onClick={() => run('repair')}>
              Repair Crossings
            </button>
          </div>
          <div className="m2m-vector-grid">
            <VectorNumber
              label="Offset Distance"
              value={distance}
              onChange={setDistance}
              min={-1000}
              max={1000}
            />
            <button type="button" className="m2m-btn" onClick={() => run('offset', { distance })}>
              Apply Offset
            </button>
          </div>
        </details>
        <details open>
          <summary>Selected Nodes</summary>
          <div className="m2m-vector-stack">
            <label className="m2m-vector-field">
              <span>Selected Node Indexes (0-based)</span>
              <input
                className="m2m-input"
                aria-label="Selected Node Indexes"
                value={selectedNodes.join(', ')}
                placeholder="Select or lasso anchors on canvas"
                onChange={(e) =>
                  setNodes(
                    e.target.value
                      .split(/[ ,]+/)
                      .filter(Boolean)
                      .map(Number)
                      .filter((n) => Number.isInteger(n) && n < nodes.length)
                  )
                }
              />
            </label>
            <div className="m2m-vector-grid">
              {(['corner', 'smooth', 'symmetric'] as const).map((nodeType) => (
                <button
                  type="button"
                  className="m2m-btn"
                  key={nodeType}
                  onClick={() => run('nodeType', { nodes: indexes, nodeType })}
                >
                  {nodeType}
                </button>
              ))}
              <button
                type="button"
                className="m2m-btn"
                onClick={() => run('insertNode', { node: indexes[0] })}
              >
                Insert on Curve
              </button>
              <button
                type="button"
                className="m2m-btn"
                onClick={() => run('split', { node: indexes[0] })}
              >
                Split at Node
              </button>
              <button
                type="button"
                className="m2m-btn"
                onClick={() => run('deleteNode', { nodes: indexes })}
              >
                Delete Nodes
              </button>
              {(['x', 'y', 'distributeX', 'distributeY'] as const).map((alignment) => (
                <button
                  type="button"
                  className="m2m-btn"
                  key={alignment}
                  disabled={indexes.length < (alignment.startsWith('distribute') ? 3 : 2)}
                  onClick={() => run('alignNodes', { nodes: indexes, alignment })}
                >
                  {alignment === 'x'
                    ? 'Align X'
                    : alignment === 'y'
                      ? 'Align Y'
                      : alignment === 'distributeX'
                        ? 'Distribute X'
                        : 'Distribute Y'}
                </button>
              ))}
            </div>
            <div className="m2m-vector-grid">
              <VectorNumber
                label="Node Corner Radius"
                value={radius}
                min={0}
                max={Math.max(box.width, box.height)}
                onChange={setRadius}
              />
              <button
                type="button"
                className="m2m-btn"
                onClick={() =>
                  run('round', { radius, nodes: selectedNodes.length ? indexes : undefined })
                }
              >
                Round Corners
              </button>
              <VectorNumber
                label="Simplification Tolerance"
                min={0.01}
                max={20}
                value={tolerance}
                onChange={setTolerance}
              />
              <button
                type="button"
                className="m2m-btn"
                onClick={() => run('simplify', { tolerance })}
              >
                Simplify Curves
              </button>
            </div>
          </div>
        </details>
        <details>
          <summary>Complete Primitive Controls</summary>
          <div className="m2m-vector-grid">
            <VectorNumber
              label="Outer Radius"
              value={layer.vectorOuterRadius}
              min={1}
              max={49}
              onChange={(vectorOuterRadius) =>
                update('Changed outer radius', { vectorOuterRadius, vectorPathData: '' })
              }
            />
            <VectorNumber
              label="Primitive Corner Radius"
              value={layer.vectorCornerRadius}
              min={0}
              max={50}
              onChange={(vectorCornerRadius) =>
                update('Changed corner radius', { vectorCornerRadius, vectorPathData: '' })
              }
            />
            {(
              [
                'vectorArcStart',
                'vectorArcEnd',
                'vectorTurns',
                'vectorWaves',
                'vectorAmplitude',
              ] as const
            ).map((key) => (
              <VectorNumber
                key={key}
                label={key.replace('vector', '').replace(/([a-z])([A-Z])/g, '$1 $2')}
                value={layer[key]}
                min={key.includes('Arc') ? -360 : key === 'vectorAmplitude' ? 0 : 0.25}
                max={key.includes('Arc') ? 360 : key === 'vectorAmplitude' ? 45 : 12}
                onChange={(value) =>
                  update('Changed primitive parameters', { [key]: value, vectorPathData: '' })
                }
              />
            ))}
            <VectorNumber
              label="Miter Limit"
              min={1}
              max={100}
              value={layer.vectorMiterLimit}
              onChange={(vectorMiterLimit) =>
                update('Changed stroke miter limit', { vectorMiterLimit })
              }
            />
            <VectorNumber
              label="Dash Offset"
              value={layer.vectorDashOffset}
              onChange={(vectorDashOffset) =>
                update('Changed stroke dash offset', { vectorDashOffset })
              }
            />
            <VectorNumber
              label="Repeater Scale"
              value={layer.vectorRepeaterScale}
              min={0.1}
              max={2}
              onChange={(vectorRepeaterScale) =>
                update('Changed repeater scale', { vectorRepeaterScale })
              }
            />
            <VectorNumber
              label="Repeater End Opacity"
              value={layer.vectorRepeaterOpacityEnd}
              min={0}
              max={1}
              step={0.01}
              onChange={(vectorRepeaterOpacityEnd) =>
                update('Changed repeater opacity', { vectorRepeaterOpacityEnd })
              }
            />
          </div>
          <label className="m2m-vector-field">
            <span>Fill Rule</span>
            <select
              className="m2m-select"
              aria-label="Vector Fill Rule"
              value={layer.vectorFillRule}
              onChange={(e) =>
                update('Changed fill rule', {
                  vectorFillRule: e.target.value as StageLayer['vectorFillRule'],
                })
              }
            >
              <option value="evenodd">Even-Odd (holes)</option>
              <option value="nonzero">Nonzero (winding)</option>
            </select>
          </label>
        </details>
        <details open>
          <summary>Gradient Geometry and Alpha</summary>
          <div className="m2m-vector-grid">
            <button
              type="button"
              className="m2m-btn"
              aria-pressed={target === 'fill'}
              onClick={() => useStudioStore.setState({ vectorPaintTarget: 'fill' })}
            >
              Fill Details
            </button>
            <button
              type="button"
              className="m2m-btn"
              aria-pressed={target === 'stroke'}
              onClick={() => useStudioStore.setState({ vectorPaintTarget: 'stroke' })}
            >
              Stroke Details
            </button>
          </div>
          <PaintDetail
            label={target === 'fill' ? 'Fill' : 'Stroke'}
            paint={paint}
            onChange={(next) =>
              update(
                'Edited vector paint details',
                target === 'fill' ? { vectorFill: next } : { vectorStroke: next }
              )
            }
          />
          <button
            type="button"
            className="m2m-btn"
            onClick={() => {
              if (!paint.kind.endsWith('Gradient'))
                update(
                  'Added editable gradient',
                  target === 'fill'
                    ? { vectorFill: { ...paint, kind: 'linearGradient' } }
                    : { vectorStroke: { ...paint, kind: 'linearGradient' } }
                );
              setTool('gradient');
            }}
          >
            Drag Gradient Handles
          </button>
        </details>
        <details open>
          <summary>Masks and Clipping</summary>
          <div className="m2m-vector-grid">
            {(['clip', 'alpha', 'luminance', 'inverted'] as const).map((maskMode) => (
              <button
                type="button"
                className="m2m-btn"
                key={maskMode}
                disabled={selectedIds.length !== 2}
                onClick={() => run('mask', { maskMode })}
              >
                {maskMode} Mask
              </button>
            ))}
            <button type="button" className="m2m-btn" onClick={() => run('unmask')}>
              Release Mask
            </button>
          </div>
          <label className="m2m-vector-field">
            <span>Mask Mode</span>
            <select
              aria-label="Mask Mode"
              className="m2m-select"
              value={layer.vectorMaskMode}
              onChange={(e) =>
                update('Changed mask mode', {
                  vectorMaskMode: e.target.value as StageLayer['vectorMaskMode'],
                })
              }
            >
              {['none', 'clip', 'alpha', 'luminance', 'inverted'].map((mode) => (
                <option key={mode}>{mode}</option>
              ))}
            </select>
          </label>
          <VectorNumber
            label="Mask Opacity"
            value={layer.vectorMaskOpacity}
            min={0}
            max={1}
            step={0.01}
            onChange={(vectorMaskOpacity) => update('Changed mask opacity', { vectorMaskOpacity })}
          />
          <VectorPathField layer={layer} mask />
          <label className="m2m-vector-field">
            <span>Mask Paint</span>
            <select
              aria-label="Mask Paint"
              className="m2m-select"
              value={layer.vectorMaskPaint.kind}
              onChange={(e) =>
                update('Changed mask paint', {
                  vectorMaskPaint: vectorPaintSchema.parse({
                    ...layer.vectorMaskPaint,
                    kind: e.target.value,
                  }),
                })
              }
            >
              {['solid', 'linearGradient', 'radialGradient'].map((mode) => (
                <option key={mode}>{mode}</option>
              ))}
            </select>
          </label>
          <PaintDetail
            label="Mask"
            paint={layer.vectorMaskPaint}
            onChange={(vectorMaskPaint) => update('Changed mask gradient', { vectorMaskPaint })}
          />
        </details>
        <details open>
          <summary>Reusable Symbols</summary>
          <p className="m2m-vector-hint">
            {layer.vectorSymbolSourceId
              ? `Instance of ${layer.vectorSymbolSourceId}. Geometry and paint edits update its master.`
              : layer.vectorSymbolId
                ? `Master: ${layer.vectorSymbolId}`
                : 'Turn a vector or compound path into a reusable master.'}
          </p>
          <div className="m2m-vector-grid">
            <button
              type="button"
              className="m2m-btn"
              disabled={Boolean(layer.vectorSymbolSourceId || layer.vectorSymbolId)}
              onClick={() => run('createSymbol')}
            >
              Create Symbol
            </button>
            <button
              type="button"
              className="m2m-btn"
              disabled={!layer.vectorSymbolSourceId && !layer.vectorSymbolId}
              onClick={() => run('createInstance')}
            >
              New Instance
            </button>
            <button
              type="button"
              className="m2m-btn"
              disabled={!layer.vectorSymbolSourceId && !layer.vectorSymbolId}
              onClick={() => run('detachSymbol')}
            >
              Detach Symbol
            </button>
            <button
              type="button"
              className="m2m-btn"
              disabled={!layer.vectorSymbolSourceId}
              onClick={() => {
                const state = useStudioStore.getState();
                const beat = state.activeProject?.doc.beats.find((b) =>
                  b.layers.some(
                    (l) =>
                      l.vectorSymbolId === layer.vectorSymbolSourceId && !l.vectorSymbolSourceId
                  )
                );
                const master = beat?.layers.find(
                  (l) => l.vectorSymbolId === layer.vectorSymbolSourceId && !l.vectorSymbolSourceId
                );
                if (beat && master) {
                  state.selectBeat(beat.id);
                  state.selectLayer(master.id);
                }
              }}
            >
              Select Master
            </button>
          </div>
        </details>
      </fieldset>
    </section>
  );
}
