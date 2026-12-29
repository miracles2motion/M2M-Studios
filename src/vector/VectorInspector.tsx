import { useEffect, useId, useState } from 'react';
import { useStudioStore } from '../store/studioStore';
import { vectorPaintSchema, type MeshGradientSpec, type StageLayer, type VectorBrush, type VectorPaint, type VectorStrokeProfile } from '../types/motionDoc';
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

/* v0.16.0: Coons mesh-gradient paint controls. Resizing resamples node
   colours by nearest node so authored colours survive grid changes. */
function defaultMeshSpec(cols: number, rows: number, from: string, to: string): MeshGradientSpec {
  const nodes: MeshGradientSpec['nodes'] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const u = cols === 1 ? 0.5 : c / (cols - 1);
      const v = rows === 1 ? 0.5 : r / (rows - 1);
      nodes.push({ u, v, color: u + v < 1 ? from : to, opacity: 1 });
    }
  return { cols, rows, nodes, colorSpace: 'oklab', interpolation: 'bicubic' };
}

function MeshPaintControls({
  label,
  paint,
  onChange,
}: {
  label: string;
  paint: VectorPaint;
  onChange: (paint: VectorPaint) => void;
}) {
  const spec = paint.meshGradient;
  if (!spec) return null;
  const setSpec = (next: MeshGradientSpec) => onChange({ ...paint, kind: 'meshGradient', meshGradient: next });
  const resize = (cols: number, rows: number) => {
    const nodes: MeshGradientSpec['nodes'] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const u = cols === 1 ? 0.5 : c / (cols - 1);
        const v = rows === 1 ? 0.5 : r / (rows - 1);
        let best = spec.nodes[0] ?? { u, v, color: paint.color, opacity: 1 };
        let bd = Infinity;
        for (const n of spec.nodes) {
          const d = (n.u - u) ** 2 + (n.v - v) ** 2;
          if (d < bd) { bd = d; best = n; }
        }
        nodes.push({ u, v, color: best.color, opacity: best.opacity });
      }
    setSpec({ ...spec, cols, rows, nodes });
  };
  return (
    <div className="m2m-vector-stack">
      <div className="m2m-vector-grid">
        <label className="m2m-vector-field">
          <span>{label} Mesh Columns</span>
          <select className="m2m-input" aria-label={`${label} Mesh Columns`} value={spec.cols} onChange={(e) => resize(Number(e.target.value), spec.rows)}>
            {[2, 3, 4, 5, 6].map((n) => (<option key={n} value={n}>{n}</option>))}
          </select>
        </label>
        <label className="m2m-vector-field">
          <span>{label} Mesh Rows</span>
          <select className="m2m-input" aria-label={`${label} Mesh Rows`} value={spec.rows} onChange={(e) => resize(spec.cols, Number(e.target.value))}>
            {[2, 3, 4, 5, 6].map((n) => (<option key={n} value={n}>{n}</option>))}
          </select>
        </label>
        <label className="m2m-vector-field">
          <span>{label} Mesh Colour Space</span>
          <select className="m2m-input" aria-label={`${label} Mesh Colour Space`} value={spec.colorSpace} onChange={(e) => setSpec({ ...spec, colorSpace: e.target.value as MeshGradientSpec['colorSpace'] })}>
            <option value="oklab">OKLab</option>
            <option value="srgb">sRGB</option>
          </select>
        </label>
        <label className="m2m-vector-field">
          <span>{label} Mesh Interpolation</span>
          <select className="m2m-input" aria-label={`${label} Mesh Interpolation`} value={spec.interpolation} onChange={(e) => setSpec({ ...spec, interpolation: e.target.value as MeshGradientSpec['interpolation'] })}>
            <option value="bicubic">Bicubic</option>
            <option value="bilinear">Bilinear</option>
          </select>
        </label>
      </div>
      <div className="m2m-vector-grid" style={{ gridTemplateColumns: `repeat(${spec.cols}, 1fr)` }}>
        {spec.nodes.map((node, i) => (
          <label key={i} className="m2m-vector-field">
            <span className="m2m-sr-only">
              {label} mesh node {i + 1} colour
            </span>
            <input
              aria-label={`${label} mesh node ${i + 1} colour`}
              type="color"
              value={/^#[\da-f]{6}$/i.test(node.color) ? node.color : '#ffffff'}
              onChange={(e) => setSpec({ ...spec, nodes: spec.nodes.map((n, j) => (j === i ? { ...n, color: e.target.value } : n)) })}
            />
          </label>
        ))}
      </div>
    </div>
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
      {gradient && paint.kind === 'meshGradient' && paint.meshGradient ? (
        <MeshPaintControls label={label} paint={paint} onChange={onChange} />
      ) : gradient && (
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
  /* v0.16.0 Living Ink: stroke-profile + brush authoring helpers. */
  const strokeProfile = layer.vectorStrokeProfile;
  const setStrokeProfile = (patch: Partial<VectorStrokeProfile>) =>
    update('Edited stroke profile', { vectorStrokeProfile: { ...strokeProfile!, ...patch } });
  const vectorBrush = layer.vectorBrush;
  const setVectorBrush = (patch: Partial<VectorBrush>) =>
    update('Edited vector brush', { vectorBrush: { ...vectorBrush!, ...patch } });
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
          <button
            type="button"
            className="m2m-btn"
            aria-pressed={paint.kind === 'meshGradient'}
            onClick={() =>
              update(
                'Set mesh gradient',
                target === 'fill'
                  ? { vectorFill: { ...paint, kind: 'meshGradient', meshGradient: defaultMeshSpec(3, 3, paint.color, paint.secondaryColor) } }
                  : { vectorStroke: { ...paint, kind: 'meshGradient', meshGradient: defaultMeshSpec(3, 3, paint.color, paint.secondaryColor) } },
              )
            }
          >
            Use Mesh Gradient Grid
          </button>
        </details>
        <details>
          <summary>Stroke Profile &amp; Brush (Living Ink)</summary>
          <div className="m2m-vector-stack">
            <label className="m2m-vector-field">
              <span>Stroke Width Profile</span>
              <select
                className="m2m-input"
                aria-label="Stroke Width Profile"
                value={strokeProfile?.kind ?? ''}
                onChange={(e) => {
                  const kind = e.target.value;
                  if (!kind) update('Cleared stroke profile', { vectorStrokeProfile: undefined });
                  else
                    update('Set stroke profile', {
                      vectorStrokeProfile: {
                        kind: kind as VectorStrokeProfile['kind'],
                        minWidthRatio: 0.08,
                        maxWidthRatio: 1,
                        taperPower: 1.2,
                        nibAngleDeg: 35,
                        samplesPerSegment: 12,
                        miterLimitRatio: 2.5,
                        trimRemapPressure: true,
                        pressureStops:
                          kind === 'pressureCurve'
                            ? [
                                { t: 0, widthRatio: 0.25 },
                                { t: 0.5, widthRatio: 1 },
                                { t: 1, widthRatio: 0.25 },
                              ]
                            : strokeProfile?.pressureStops,
                      },
                    });
                }}
              >
                <option value="">Legacy constant width</option>
                <option value="taperBoth">Taper both ends</option>
                <option value="taperStart">Taper start</option>
                <option value="taperEnd">Taper end</option>
                <option value="calligraphic">Calligraphic nib</option>
                <option value="pressureCurve">Pressure curve</option>
              </select>
            </label>
            {strokeProfile && strokeProfile.kind !== 'uniform' && (
              <>
                <div className="m2m-vector-grid">
                  <VectorNumber label="Min Width Ratio" value={strokeProfile.minWidthRatio} min={0} max={1} step={0.01} onChange={(v) => setStrokeProfile({ minWidthRatio: v })} />
                  <VectorNumber label="Max Width Ratio" value={strokeProfile.maxWidthRatio} min={0.1} max={4} step={0.05} onChange={(v) => setStrokeProfile({ maxWidthRatio: v })} />
                  <VectorNumber label="Taper Power" value={strokeProfile.taperPower} min={0.3} max={4} step={0.05} onChange={(v) => setStrokeProfile({ taperPower: v })} />
                  <VectorNumber label="Samples / Segment" value={strokeProfile.samplesPerSegment} min={4} max={32} step={1} onChange={(v) => setStrokeProfile({ samplesPerSegment: Math.round(v) })} />
                  <VectorNumber label="Miter Limit Ratio" value={strokeProfile.miterLimitRatio} min={1} max={6} step={0.1} onChange={(v) => setStrokeProfile({ miterLimitRatio: v })} />
                  {strokeProfile.kind === 'calligraphic' && (
                    <VectorNumber label="Nib Angle (deg)" value={strokeProfile.nibAngleDeg} min={-180} max={180} step={1} onChange={(v) => setStrokeProfile({ nibAngleDeg: v })} />
                  )}
                </div>
                <label className="m2m-vector-field">
                  <span>Remap Pressure Across Trim</span>
                  <input
                    aria-label="Remap Pressure Across Trim"
                    type="checkbox"
                    checked={strokeProfile.trimRemapPressure}
                    onChange={(e) => setStrokeProfile({ trimRemapPressure: e.target.checked })}
                  />
                </label>
                {strokeProfile.kind === 'pressureCurve' && (
                  <>
                    {(strokeProfile.pressureStops ?? []).map((stop, i) => (
                      <div className="m2m-vector-stop" key={i}>
                        <VectorNumber
                          label={`Pressure Stop ${i + 1} At`}
                          value={stop.t}
                          min={0}
                          max={1}
                          step={0.01}
                          onChange={(t) => setStrokeProfile({ pressureStops: (strokeProfile.pressureStops ?? []).map((s, j) => (j === i ? { ...s, t } : s)) })}
                        />
                        <VectorNumber
                          label={`Pressure Stop ${i + 1} Width`}
                          value={stop.widthRatio}
                          min={0}
                          max={4}
                          step={0.05}
                          onChange={(widthRatio) => setStrokeProfile({ pressureStops: (strokeProfile.pressureStops ?? []).map((s, j) => (j === i ? { ...s, widthRatio } : s)) })}
                        />
                        <button
                          type="button"
                          className="m2m-btn"
                          aria-label={`Remove pressure stop ${i + 1}`}
                          disabled={(strokeProfile.pressureStops?.length ?? 0) <= 2}
                          onClick={() => setStrokeProfile({ pressureStops: (strokeProfile.pressureStops ?? []).filter((_, j) => j !== i) })}
                        >
                          x
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="m2m-btn"
                      disabled={(strokeProfile.pressureStops?.length ?? 0) >= 24}
                      onClick={() =>
                        setStrokeProfile({
                          pressureStops: [...(strokeProfile.pressureStops ?? []), { t: 0.5, widthRatio: 0.6 }].sort((a, b) => a.t - b.t),
                        })
                      }
                    >
                      Add Pressure Stop
                    </button>
                  </>
                )}
              </>
            )}
            <label className="m2m-vector-field">
              <span>Brush Texture</span>
              <select
                className="m2m-input"
                aria-label="Brush Texture"
                value={vectorBrush?.kind ?? ''}
                onChange={(e) => {
                  const kind = e.target.value;
                  if (!kind) update('Cleared vector brush', { vectorBrush: undefined });
                  else update('Set vector brush', { vectorBrush: { kind: kind as VectorBrush['kind'], grainAmount: 0.35, grainScale: 2, edgeFeatherPx: 0, grainSeed: 1, boilFps: 0 } });
                }}
              >
                <option value="">Legacy clean ink</option>
                <option value="dryCharcoal">Dry charcoal</option>
                <option value="softAirbrush">Soft airbrush</option>
                <option value="risographEdge">Risograph edge</option>
              </select>
            </label>
            {vectorBrush && vectorBrush.kind !== 'cleanInk' && (
              <div className="m2m-vector-grid">
                <VectorNumber label="Grain Amount" value={vectorBrush.grainAmount} min={0} max={1} step={0.01} onChange={(v) => setVectorBrush({ grainAmount: v })} />
                <VectorNumber label="Grain Scale" value={vectorBrush.grainScale} min={0.5} max={8} step={0.1} onChange={(v) => setVectorBrush({ grainScale: v })} />
                <VectorNumber label="Edge Feather (px)" value={vectorBrush.edgeFeatherPx} min={0} max={12} step={0.5} onChange={(v) => setVectorBrush({ edgeFeatherPx: v })} />
                <VectorNumber label="Grain Seed" value={vectorBrush.grainSeed} min={0} max={999999} step={1} onChange={(v) => setVectorBrush({ grainSeed: Math.round(v) })} />
                <VectorNumber label="Boil FPS (0=static)" value={vectorBrush.boilFps} min={0} max={24} step={0.5} onChange={(v) => setVectorBrush({ boilFps: v })} />
              </div>
            )}
          </div>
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
