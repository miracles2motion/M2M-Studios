import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useStudioStore } from '../store/studioStore';
import { resolvePixelDimensions, type MotionDoc, type StageLayer } from '../types/motionDoc';
import {
  createVectorGeometry,
  listVectorNodes,
  moveVectorHandle,
  moveVectorNode,
  parseVectorViewBox,
  pencilPointsToPath,
  transformVectorPath,
  type VectorPoint,
} from './pathEditing';
import {
  inverseVectorMatrix,
  vectorGradientPoints,
  vectorLayerMatrix,
  vectorPath,
} from './vectorScene';

function pointerPoint(event: ReactPointerEvent, svg: SVGSVGElement): VectorPoint {
  const matrix = svg.getScreenCTM();
  if (matrix) {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }
  const rect = svg.getBoundingClientRect();
  const box = svg.viewBox.baseVal;
  return {
    x: box.x + ((event.clientX - rect.left) / Math.max(1, rect.width)) * box.width,
    y: box.y + ((event.clientY - rect.top) / Math.max(1, rect.height)) * box.height,
  };
}

export function VectorToolbar() {
  const state = useStudioStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const doc = state.activeProject?.doc;
  const selected = doc?.beats.flatMap((b) => b.layers).find((l) => l.id === state.selectedLayerId);
  const allLayers = doc?.beats.flatMap((b) => b.layers) ?? [];
  const booleanIds = allLayers
    .filter((l) => state.selectedLayerIds.includes(l.id) && l.kind === 'vector' && !l.locked)
    .map((l) => l.id);
  const booleanReady = booleanIds.length >= 2;
  if (!state.vectorMode) return null;
  return (
    <div className="m2m-vector-toolbar" aria-label="Vector tools">
      <button
        type="button"
        className="m2m-btn"
        aria-pressed={state.vectorMode}
        onClick={() => state.setVectorMode(!state.vectorMode)}
      >
        Vector Studio
      </button>
      {state.vectorMode && (
        <>
          <div className="m2m-vector-toolgroup" role="group" aria-label="Drawing tools">
            {(['select', 'node', 'pen', 'pencil', 'gradient'] as const).map((tool) => (
              <button
                type="button"
                className="m2m-btn"
                key={tool}
                aria-pressed={state.vectorTool === tool}
                onClick={() => {
                  if (tool === 'pen' || tool === 'pencil') state.selectLayer(null);
                  state.setVectorTool(tool);
                }}
              >
                {tool[0].toUpperCase() + tool.slice(1)}
              </button>
            ))}
          </div>
          <label className="m2m-vector-snap">
            <input
              type="checkbox"
              checked={state.vectorSnap}
              onChange={(e) => useStudioStore.setState({ vectorSnap: e.target.checked })}
            />
            Snap
          </label>
          <button
            type="button"
            className="m2m-btn"
            disabled={
              selected?.kind !== 'vector' ||
              selected.locked ||
              listVectorNodes(selected ? vectorPath(selected) : '').some((n) => n.closed)
            }
            onClick={() => state.setVectorTool('pen', selected?.id)}
          >
            Continue Path
          </button>
          {(state.vectorTool === 'pen' || state.vectorTool === 'pencil') && (
            <>
              <button
                type="button"
                className="m2m-btn"
                onClick={() => window.dispatchEvent(new Event('m2m:vector-finish'))}
              >
                Finish Path
              </button>
              <button
                type="button"
                className="m2m-btn"
                onClick={() => window.dispatchEvent(new Event('m2m:vector-cancel'))}
              >
                Cancel
              </button>
            </>
          )}
          <div className="m2m-vector-toolgroup" role="group" aria-label="Boolean operations">
            {(
              [
                { op: 'union', label: 'Unite', hint: 'Merge every selected vector into one path' },
                { op: 'subtract', label: 'Subtract', hint: 'Cut every other selected vector out of the first' },
                { op: 'intersect', label: 'Intersect', hint: 'Keep only the overlap shared by every selected vector' },
                { op: 'exclude', label: 'Exclude', hint: 'Exclusive-or (XOR): keep the non-overlapping regions' },
              ] as const
            ).map(({ op, label, hint }) => (
              <button
                key={op}
                type="button"
                className="m2m-btn"
                title={booleanReady ? hint : 'Select at least two unlocked vector layers'}
                aria-label={`Boolean ${label}`}
                disabled={!booleanReady}
                onClick={() => state.executeVectorCommand(op, {}, booleanIds)}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="m2m-btn" onClick={() => fileRef.current?.click()}>
            Import SVG
          </button>
          <input
            type="file"
            accept="image/svg+xml,.svg"
            ref={fileRef}
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file || !doc) return;
              const projectId = state.activeProject?.id;
              const beatId = state.selectedBeatId;
              try {
                if (file.size > 1000000) throw new Error('SVG imports are limited to 1 MB.');
                const { importVectorSvg } = await import('./svgIO');
                const layers = importVectorSvg(await file.text(), doc);
                if (useStudioStore.getState().activeProject?.id !== projectId)
                  throw new Error('Project changed. The SVG import was cancelled.');
                state.mutateDoc(
                  'import_vector_svg',
                  `Imported ${layers.length} editable SVG paths`,
                  (draft) => ({
                    ...draft,
                    beats: draft.beats.map((beat) =>
                      beat.id === beatId ? { ...beat, layers: [...beat.layers, ...layers] } : beat
                    ),
                  })
                );
                if (beatId) state.selectBeat(beatId);
                state.selectLayer(layers[0]?.id ?? null);
                useStudioStore.setState({ vectorError: '' });
              } catch (error) {
                useStudioStore.setState({
                  vectorError: error instanceof Error ? error.message : 'SVG import failed.',
                });
              }
            }}
          />
          <button
            type="button"
            className="m2m-btn"
            disabled={!doc}
            onClick={async () => {
              if (!doc) return;
              try {
                const { exportVectorSvg } = await import('./svgIO');
                const content = exportVectorSvg(doc, state.selectedBeatId!, state.selectedLayerIds);
                const url = URL.createObjectURL(new Blob([content], { type: 'image/svg+xml' }));
                const link = document.createElement('a');
                link.href = url;
                link.download = 'm2-vector.svg';
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                useStudioStore.setState({ vectorError: '' });
              } catch (error) {
                useStudioStore.setState({
                  vectorError: error instanceof Error ? error.message : 'SVG export failed.',
                });
              }
            }}
          >
            Export SVG
          </button>
          <span className="m2m-vector-hint">
            {state.vectorTool === 'pen'
              ? 'Click corners. Drag curves. Click first point to close. Enter finishes; Esc cancels.'
              : state.vectorTool === 'node'
                ? 'Drag anchors or handles. Shift selects or constrains; Alt breaks handles. Drag empty space to lasso.'
                : state.vectorTool === 'gradient'
                  ? 'Drag the start and end handles. Select Fill or Stroke in Props.'
                  : 'Vectors stay editable and share the Co-Director tool contract.'}
          </span>
        </>
      )}
      {state.vectorError && (
        <div role="alert" className="m2m-vector-error">
          {state.vectorError}
        </div>
      )}
    </div>
  );
}

export function VectorNodeOverlay({ layer, beatId }: { layer: StageLayer; beatId: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const state = useStudioStore();
  const [lasso, setLasso] = useState<{ start: VectorPoint; end: VectorPoint } | null>(null);
  const drag = useRef<{
    data: string;
    start: VectorPoint;
    node: number;
    handle?: 'in' | 'out';
    gradient?: 'start' | 'end';
    ids: number[];
  } | null>(null);
  const data = vectorPath(layer);
  const nodes = listVectorNodes(data);
  const box = parseVectorViewBox(layer.vectorViewBox);
  const [unit, setUnit] = useState(box.width / 40);
  const paint = state.vectorPaintTarget === 'fill' ? layer.vectorFill : layer.vectorStroke;
  const gradient = vectorGradientPoints(paint, layer.vectorViewBox);
  useEffect(() => {
    useStudioStore.getState().setVectorSelectedNodes([]);
  }, [layer.id]);
  useEffect(() => {
    const measure = () => {
      const matrix = svgRef.current?.getScreenCTM();
      if (matrix) setUnit(5 / Math.max(0.001, Math.hypot(matrix.a, matrix.b)));
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (svgRef.current) observer?.observe(svgRef.current);
    return () => observer?.disconnect();
  }, [layer.vectorViewBox]);
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      const s = useStudioStore.getState();
      if (e.key === 'Escape' && (drag.current || s.dragStartDocSnapshot)) {
        e.preventDefault();
        e.stopPropagation();
        drag.current = null;
        s.cancelLayerDrag();
        setLasso(null);
      }
    };
    window.addEventListener('keydown', cancel, true);
    return () => {
      window.removeEventListener('keydown', cancel, true);
      if (drag.current) {
        drag.current = null;
        useStudioStore.getState().cancelLayerDrag();
      }
    };
  }, []);
  const begin = (
    event: ReactPointerEvent,
    node: number,
    handle?: 'in' | 'out',
    gradientHandle?: 'start' | 'end'
  ) => {
    event.stopPropagation();
    event.preventDefault();
    const svg = svgRef.current;
    if (!svg || layer.locked) return;
    const ids =
      event.shiftKey && !handle
        ? state.vectorSelectedNodes.includes(node)
          ? state.vectorSelectedNodes.filter((i) => i !== node)
          : [...state.vectorSelectedNodes, node]
        : state.vectorSelectedNodes.includes(node) && !handle
          ? state.vectorSelectedNodes
          : [node];
    state.setVectorSelectedNodes(ids);
    state.beginLayerDrag();
    svg.setPointerCapture(event.pointerId);
    drag.current = {
      data,
      start: pointerPoint(event, svg),
      node,
      handle,
      ids,
      gradient: gradientHandle,
    };
  };
  return (
    <svg
      ref={svgRef}
      className="m2m-vector-node-overlay"
      preserveAspectRatio="none"
      data-m2m-editor-only="true"
      aria-label={state.vectorTool === 'gradient' ? 'Gradient editor' : 'Vector node editor'}
      viewBox={layer.vectorViewBox}
      onPointerDown={(event) => {
        event.stopPropagation();
        if (!svgRef.current) return;
        const p = pointerPoint(event, svgRef.current);
        svgRef.current.setPointerCapture(event.pointerId);
        setLasso({ start: p, end: p });
        if (!event.shiftKey) state.setVectorSelectedNodes([]);
      }}
      onPointerMove={(event) => {
        if (!svgRef.current) return;
        let p = pointerPoint(event, svgRef.current);
        const active = drag.current;
        if (!active) {
          if (lasso) setLasso({ ...lasso, end: p });
          return;
        }
        if (active.gradient) {
          const next = {
            ...paint,
            startX: (gradient.x1 - box.minX) / box.width,
            startY: (gradient.y1 - box.minY) / box.height,
            endX: (gradient.x2 - box.minX) / box.width,
            endY: (gradient.y2 - box.minY) / box.height,
            [active.gradient === 'start' ? 'startX' : 'endX']: Math.max(
              -4,
              Math.min(4, (p.x - box.minX) / box.width)
            ),
            [active.gradient === 'start' ? 'startY' : 'endY']: Math.max(
              -4,
              Math.min(4, (p.y - box.minY) / box.height)
            ),
          };
          state.updateLayerLive(
            beatId,
            layer.id,
            state.vectorPaintTarget === 'fill' ? { vectorFill: next } : { vectorStroke: next }
          );
          return;
        }
        const original = listVectorNodes(active.data);
        const node = original.find((n) => n.index === active.node);
        if (!node) return;
        if (state.vectorSnap && !event.altKey) {
          const step = box.width / 100;
          p = { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
        }
        let next: string;
        if (active.handle) {
          if (event.shiftKey) {
            const angle =
              (Math.round(Math.atan2(p.y - node.y, p.x - node.x) / (Math.PI / 4)) * Math.PI) / 4;
            const distance = Math.hypot(p.x - node.x, p.y - node.y);
            p = { x: node.x + Math.cos(angle) * distance, y: node.y + Math.sin(angle) * distance };
          }
          const inVector = node.inHandle && {
            x: node.inHandle.x - node.x,
            y: node.inHandle.y - node.y,
          };
          const outVector = node.outHandle && {
            x: node.outHandle.x - node.x,
            y: node.outHandle.y - node.y,
          };
          const inferred =
            inVector &&
            outVector &&
            Math.abs(inVector.x * outVector.y - inVector.y * outVector.x) < 0.01
              ? Math.abs(
                  Math.hypot(inVector.x, inVector.y) - Math.hypot(outVector.x, outVector.y)
                ) < 0.01
                ? 'symmetric'
                : 'smooth'
              : 'corner';
          next = moveVectorHandle(
            active.data,
            active.node,
            active.handle,
            p.x,
            p.y,
            event.altKey ? 'corner' : (layer.vectorNodeTypes[String(active.node)] ?? inferred)
          );
        } else {
          let dx = p.x - active.start.x;
          let dy = p.y - active.start.y;
          if (event.shiftKey && active.ids.length === 1) {
            if (Math.abs(dx) > Math.abs(dy)) dy = 0;
            else dx = 0;
          }
          next = active.data;
          for (const id of active.ids) {
            const n = original.find((candidate) => candidate.index === id);
            if (n) next = moveVectorNode(next, id, n.x + dx, n.y + dy);
          }
        }
        state.updateLayerLive(beatId, layer.id, {
          vectorPrimitive: 'path',
          vectorPathData: next,
          ...(event.altKey
            ? { vectorNodeTypes: { ...layer.vectorNodeTypes, [active.node]: 'corner' } }
            : {}),
        });
      }}
      onPointerUp={(event) => {
        event.stopPropagation();
        if (drag.current) {
          state.commitLayerDrag('Edited vector geometry on canvas');
          drag.current = null;
        } else if (lasso) {
          const found = nodes
            .filter(
              (n) =>
                n.x >= Math.min(lasso.start.x, lasso.end.x) &&
                n.x <= Math.max(lasso.start.x, lasso.end.x) &&
                n.y >= Math.min(lasso.start.y, lasso.end.y) &&
                n.y <= Math.max(lasso.start.y, lasso.end.y)
            )
            .map((n) => n.index);
          state.setVectorSelectedNodes(
            event.shiftKey ? [...state.vectorSelectedNodes, ...found] : found
          );
          setLasso(null);
        }
      }}
      onPointerCancel={() => {
        state.cancelLayerDrag();
        drag.current = null;
        setLasso(null);
      }}
    >
      <rect x={box.minX} y={box.minY} width={box.width} height={box.height} fill="transparent" />
      {state.vectorTool === 'gradient' ? (
        <>
          <line
            x1={gradient.x1}
            y1={gradient.y1}
            x2={gradient.x2}
            y2={gradient.y2}
            stroke="var(--m2m-accent)"
            strokeWidth={unit / 3}
          />
          {(['start', 'end'] as const).map((handle) => (
            <circle
              key={handle}
              aria-label={`Gradient ${handle}`}
              role="button"
              tabIndex={0}
              cx={handle === 'start' ? gradient.x1 : gradient.x2}
              cy={handle === 'start' ? gradient.y1 : gradient.y2}
              r={unit}
              fill="var(--m2m-bg-surface)"
              stroke="var(--m2m-accent)"
              strokeWidth={unit / 3}
              onPointerDown={(e) => begin(e, 0, undefined, handle)}
            />
          ))}
        </>
      ) : (
        nodes.map((node) => (
          <g key={node.index}>
            {(['in', 'out'] as const).map((handle) => {
              const p = handle === 'in' ? node.inHandle : node.outHandle;
              return p ? (
                <g key={handle}>
                  <line
                    x1={node.x}
                    y1={node.y}
                    x2={p.x}
                    y2={p.y}
                    stroke="var(--m2m-accent)"
                    strokeWidth={unit / 5}
                  />
                  <circle
                    role="button"
                    tabIndex={0}
                    aria-label={`Node ${node.index} ${handle} handle`}
                    cx={p.x}
                    cy={p.y}
                    r={unit * 0.7}
                    fill="var(--m2m-bg-surface)"
                    stroke="var(--m2m-accent)"
                    strokeWidth={unit / 4}
                    onPointerDown={(e) => begin(e, node.index, handle)}
                  />
                </g>
              ) : null;
            })}
            <circle
              role="button"
              tabIndex={0}
              aria-label={`Anchor ${node.index}`}
              aria-pressed={state.vectorSelectedNodes.includes(node.index)}
              cx={node.x}
              cy={node.y}
              r={unit}
              fill={
                state.vectorSelectedNodes.includes(node.index)
                  ? 'var(--m2m-accent)'
                  : 'var(--m2m-bg-surface)'
              }
              stroke="var(--m2m-accent)"
              strokeWidth={unit / 3}
              onPointerDown={(e) => begin(e, node.index)}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 10 : 1;
                const delta = {
                  ArrowLeft: [-step, 0],
                  ArrowRight: [step, 0],
                  ArrowUp: [0, -step],
                  ArrowDown: [0, step],
                }[e.key];
                if (delta) {
                  e.preventDefault();
                  e.stopPropagation();
                  state.executeVectorCommand(
                    'moveNode',
                    { node: node.index, x: node.x + delta[0], y: node.y + delta[1] },
                    [layer.id]
                  );
                }
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  state.setVectorSelectedNodes([node.index]);
                }
              }}
            />
          </g>
        ))
      )}
      {lasso && (
        <rect
          x={Math.min(lasso.start.x, lasso.end.x)}
          y={Math.min(lasso.start.y, lasso.end.y)}
          width={Math.abs(lasso.end.x - lasso.start.x)}
          height={Math.abs(lasso.end.y - lasso.start.y)}
          fill="var(--m2m-accent-soft)"
          stroke="var(--m2m-accent)"
          strokeWidth={unit / 5}
          pointerEvents="none"
        />
      )}
    </svg>
  );
}

interface PenPoint extends VectorPoint {
  inHandle?: VectorPoint;
  outHandle?: VectorPoint;
}
function penPath(points: PenPoint[], close = false): string {
  if (!points.length) return '';
  const xy = (p: VectorPoint) => `${Number(p.x.toFixed(3))} ${Number(p.y.toFixed(3))}`;
  let result = `M ${xy(points[0])}`;
  const segment = (previous: PenPoint, next: PenPoint) =>
    previous.outHandle || next.inHandle
      ? ` C ${xy(previous.outHandle ?? previous)} ${xy(next.inHandle ?? next)} ${xy(next)}`
      : ` L ${xy(next)}`;
  for (let i = 1; i < points.length; i++) result += segment(points[i - 1], points[i]);
  return close ? result + segment(points.at(-1)!, points[0]) + ' Z' : result;
}

export function VectorDrawingOverlay({ doc, beatId }: { doc: MotionDoc; beatId: string }) {
  const state = useStudioStore();
  const svgRef = useRef<SVGSVGElement>(null);
  const source = doc.beats
    .flatMap((beat) => beat.layers)
    .find((layer) => layer.id === state.vectorContinueLayerId);
  const initial = source
    ? listVectorNodes(transformVectorPath(vectorPath(source), vectorLayerMatrix(source, doc))).map(
        (node) => ({ x: node.x, y: node.y, inHandle: node.inHandle, outHandle: node.outHandle })
      )
    : [];
  const points = useRef<PenPoint[]>(initial);
  const active = useRef(false);
  const [preview, setPreview] = useState(penPath(initial));
  const dims = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const finish = (close = false) => {
    if (points.current.length < 2) return;
    try {
      const data =
        state.vectorTool === 'pencil'
          ? pencilPointsToPath(points.current, Math.min(dims.width, dims.height) / 700)
          : penPath(points.current, close);
      if (source) {
        if (
          !state.executeVectorCommand(
            'set',
            {
              patch: {
                vectorPrimitive: 'path',
                vectorPathData: transformVectorPath(
                  data,
                  inverseVectorMatrix(vectorLayerMatrix(source, doc))
                ),
                vectorNodeTypes: {},
              },
            },
            [source.id]
          )
        )
          return;
      } else {
        const bounds = createVectorGeometry(data).bounds;
        const width = Math.max(dims.width * 0.08, bounds.width + 8);
        const height = Math.max(dims.width * 0.01, bounds.height + 8);
        const widthPct = Math.min(96, (width / dims.width) * 100);
        state.addLayerToSelectedBeat({
          kind: 'vector',
          name: state.vectorTool === 'pencil' ? 'Pencil Drawing' : 'Pen Drawing',
          x: (bounds.center.x / dims.width) * 100,
          y: (bounds.center.y / dims.height) * 100,
          widthPct,
          scale: width / ((dims.width * widthPct) / 100),
          heightScale: 1,
          vectorPrimitive: 'path',
          vectorPathData: data,
          vectorViewBox: `${bounds.center.x - width / 2} ${bounds.center.y - height / 2} ${width} ${height}`,
          vectorFill: {
            ...doc.beats[0]?.layers[0]?.vectorFill,
            kind: close ? 'solid' : 'none',
            color: doc.brandKit.accent,
          } as StageLayer['vectorFill'],
          vectorStroke: { kind: 'solid', color: doc.brandKit.accent } as StageLayer['vectorStroke'],
          vectorStrokeWidth: Math.max(1, dims.width / 400),
          entrance: 'none',
          vectorTrimAnimated: false,
        });
      }
      points.current = [];
      active.current = false;
      setPreview('');
      state.setVectorTool('node');
    } catch (error) {
      useStudioStore.setState({
        vectorError: error instanceof Error ? error.message : 'The path could not be created.',
      });
    }
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    const finishEvent = () => finishRef.current();
    const cancel = () => {
      points.current = [];
      active.current = false;
      setPreview('');
      useStudioStore.getState().setVectorTool('select');
    };
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.matches('input, textarea, select')) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        finishRef.current();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener('m2m:vector-finish', finishEvent);
    window.addEventListener('m2m:vector-cancel', cancel);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('m2m:vector-finish', finishEvent);
      window.removeEventListener('m2m:vector-cancel', cancel);
      window.removeEventListener('keydown', key);
    };
  }, []);
  const point = (e: ReactPointerEvent): VectorPoint => {
    let p = pointerPoint(e, svgRef.current!);
    const last = points.current.at(-1);
    if (state.vectorSnap && state.vectorTool === 'pen') {
      const step = dims.width / 100;
      p = { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
    }
    if (e.shiftKey && last && !active.current) {
      const angle =
        (Math.round(Math.atan2(p.y - last.y, p.x - last.x) / (Math.PI / 4)) * Math.PI) / 4;
      const distance = Math.hypot(p.x - last.x, p.y - last.y);
      p = { x: last.x + Math.cos(angle) * distance, y: last.y + Math.sin(angle) * distance };
    }
    return p;
  };
  return (
    <svg
      ref={svgRef}
      data-m2m-editor-only="true"
      data-vector-drawing={beatId}
      className="m2m-vector-drawing-overlay"
      aria-label={`${state.vectorTool} drawing canvas`}
      viewBox={`0 0 ${dims.width} ${dims.height}`}
      onDoubleClick={(e) => {
        e.preventDefault();
        finish();
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!svgRef.current) return;
        const p = point(e);
        if (
          state.vectorTool === 'pen' &&
          points.current.length >= 3 &&
          Math.hypot(p.x - points.current[0].x, p.y - points.current[0].y) < dims.width / 50
        ) {
          finish(true);
          return;
        }
        if (points.current.length >= 256) {
          useStudioStore.setState({
            vectorError: 'Finish this path before adding more than 256 anchors.',
          });
          return;
        }
        if (state.vectorTool === 'pencil') points.current = [];
        points.current.push(p);
        active.current = true;
        svgRef.current.setPointerCapture(e.pointerId);
        setPreview(penPath(points.current));
      }}
      onPointerMove={(e) => {
        if (!active.current) return;
        const p = point(e);
        if (state.vectorTool === 'pencil') {
          if (
            points.current.length < 500 &&
            Math.hypot(p.x - points.current.at(-1)!.x, p.y - points.current.at(-1)!.y) >
              dims.width / 1500
          )
            points.current.push(p);
        } else {
          const anchor = points.current.at(-1)!;
          anchor.inHandle = { x: anchor.x * 2 - p.x, y: anchor.y * 2 - p.y };
          anchor.outHandle = e.altKey ? undefined : p;
        }
        setPreview(penPath(points.current));
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        active.current = false;
        if (state.vectorTool === 'pencil') finish();
      }}
      onPointerCancel={() => {
        points.current = [];
        active.current = false;
        setPreview('');
      }}
    >
      <rect width={dims.width} height={dims.height} fill="transparent" />
      <path
        d={preview}
        fill="none"
        stroke={doc.brandKit.accent}
        strokeWidth={dims.width / 350}
        pointerEvents="none"
      />
      {points.current.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={dims.width / 150}
          fill="var(--m2m-bg-surface)"
          stroke={doc.brandKit.accent}
          strokeWidth={dims.width / 600}
          pointerEvents="none"
        />
      ))}
    </svg>
  );
}
