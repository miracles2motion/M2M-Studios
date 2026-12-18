// v0.12.07 stress-test bug fixes (m2m-v01207-engine-stress-test-9x16.json repro brief).
// Covers each fix with a regression test:
//   BUG1 vectorPrimitive honors vectorViewBox (Stage + Canvas/MP4 share vectorPath()).
//   BUG2 single-plane 2.5D compositing for autoLayout containers (DOM preserve-3d parity),
//        including the already-evaluated morph pass.
//   BUG3 vectorMacro expands during normalizeDoc / Import JSON.
//   BUG4 autoLayout align:"stretch" on boxStyle text children (Stage fit-content + export).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createVectorGeometry, vectorPrimitiveToPath } from '../vector/pathEditing';
import { vectorLayerMatrix, vectorPath } from '../vector/vectorScene';
import { motionDocSchema, normalizeMotionDoc, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { importProjectJson } from '../export/projectJson';
import { renderMotionDocSubframeToCtx } from '../export/videoExportEngine';
import { StageLayerVisual } from '../stage/StageViewport';

const W = 1080;
const H = 1920;

function singleBeatDoc(layers: StageLayer[]): MotionDoc {
  return motionDocSchema.parse({
    formatVersion: 2,
    format: { kind: 'motionDoc', aspectRatio: '9:16', baseWidth: W, baseHeight: H, unit: 'px', fps: 30, audio: { enabled: false, source: 'none', volume: 0, fadeInSec: 0, fadeOutSec: 0 }, loop: { enabled: true, fadeInSec: 0.4, fadeOutSec: 0.6, mode: 'hold' } },
    palette: { tokens: [{ id: 'ink', hex: '#E9E7DE' }] }, typographyPresets: [], textPresets: [], backgroundLayers: [],
    beats: [{ id: 'beat-2', role: 'premise', order: 2, durationSec: 1.0, layers }],
    globalLayers: [], componentInstances: [],
  });
}

const DOC916 = () => singleBeatDoc([]);

// Apply a vectorLayerMatrix tuple to a viewBox point.
function mapPoint(m: readonly number[], px: number, py: number): { x: number; y: number } {
  return { x: m[0] * px + m[2] * py + m[4], y: m[1] * px + m[3] * py + m[5] };
}

// --- BUG 1 -------------------------------------------------------------------

describe('BUG1: vectorPrimitive honors vectorViewBox', () => {
  it('roundedRectangle in "0 0 320 220" fills 100% of its widthPct box', () => {
    // heightPct uses the doc's derived vector aspect (80% × 9:16 × 220/320)
    // so the uniform matrix maps the viewBox exactly onto the layer box.
    const heightPct = 80 * (1080 / 1920) * (220 / 320);
    const layer = { id: 'rect320', kind: 'vector', vectorPrimitive: 'roundedRectangle', vectorViewBox: '0 0 320 220', vectorCornerRadius: 8, x: 40, y: 50, widthPct: 80, heightPct, scale: 1, heightScale: 1, rotationDeg: 0, z: 10, entrance: 'none' } as unknown as StageLayer;
    const bounds = createVectorGeometry(vectorPath(layer)).bounds;
    expect(bounds.x).toBeCloseTo(0, 1); expect(bounds.y).toBeCloseTo(0, 1);
    expect(bounds.width).toBeCloseTo(320, 1); expect(bounds.height).toBeCloseTo(220, 1);
    // The shared Stage/Canvas transform maps the viewBox exactly onto the layer box.
    const m = vectorLayerMatrix(layer, DOC916());
    const boxW = (W * 80) / 100;
    const boxH = (H * heightPct) / 100;
    const boxX = (40 / 100) * W - boxW / 2;
    const boxY = (50 / 100) * H - boxH / 2;
    const c0 = mapPoint(m, 0, 0);
    const c1 = mapPoint(m, 320, 220);
    expect(c0.x).toBeCloseTo(boxX, 1); expect(c0.y).toBeCloseTo(boxY, 1);
    expect(c1.x).toBeCloseTo(boxX + boxW, 1); expect(c1.y).toBeCloseTo(boxY + boxH, 1);
  });

  it('circle in "0 0 200 200" at rotationDeg 90 orbits its own center (zero drift)', () => {
    const layer = { id: 'circle200', kind: 'vector', vectorPrimitive: 'circle', vectorViewBox: '0 0 200 200', x: 50, y: 64, widthPct: 40, scale: 1, heightScale: 1, rotationDeg: 90, z: 10, entrance: 'none' } as unknown as StageLayer;
    const bounds = createVectorGeometry(vectorPath(layer)).bounds;
    expect(bounds.width).toBeCloseTo(200, 1); expect(bounds.height).toBeCloseTo(200, 1);
    expect(bounds.x + bounds.width / 2).toBeCloseTo(100, 1); // viewBox center
    expect(bounds.y + bounds.height / 2).toBeCloseTo(100, 1);
    const at = (deg: number) => mapPoint(vectorLayerMatrix({ ...layer, rotationDeg: deg } as StageLayer, DOC916()), 100, 100);
    const p0 = at(0); const p90 = at(90);
    expect(p0.x).toBeCloseTo(0.5 * W, 1); expect(p0.y).toBeCloseTo(0.64 * H, 1);
    expect(p90.x).toBeCloseTo(p0.x, 1); expect(p90.y).toBeCloseTo(p0.y, 1); // no orbital drift
  });

  it('default 0 0 100 100 viewBox keeps legacy primitive geometry byte-identical', () => {
    const layer = { id: 'legacy', kind: 'vector', vectorPrimitive: 'roundedRectangle', vectorCornerRadius: 8, x: 50, y: 50, widthPct: 40, z: 10, entrance: 'none' } as unknown as StageLayer;
    const legacy = vectorPrimitiveToPath('roundedRectangle', undefined, undefined, 8);
    expect(vectorPath(layer)).toBe(legacy);
    const bounds = createVectorGeometry(vectorPath(layer)).bounds;
    expect(bounds.x).toBeCloseTo(10, 6); expect(bounds.y).toBeCloseTo(15, 6);
    expect(bounds.width).toBeCloseTo(80, 6); expect(bounds.height).toBeCloseTo(70, 6);
  });

  it('squircle (cornerSmoothing > 0) also fits the authored viewBox', () => {
    const layer = { id: 'sq', kind: 'vector', vectorPrimitive: 'roundedRectangle', vectorViewBox: '0 0 320 220', vectorCornerSmoothing: 0.6, x: 50, y: 50, widthPct: 60, z: 10, entrance: 'none' } as unknown as StageLayer;
    const bounds = createVectorGeometry(vectorPath(layer)).bounds;
    expect(bounds.x).toBeGreaterThanOrEqual(-1); expect(bounds.y).toBeGreaterThanOrEqual(-1);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(321); expect(bounds.y + bounds.height).toBeLessThanOrEqual(221);
    expect(bounds.width).toBeGreaterThan(300); expect(bounds.height).toBeGreaterThan(200);
  });
});

// --- BUG 3 -------------------------------------------------------------------

describe('BUG3: vectorMacro expands in normalizeDoc / Import JSON', () => {
  const macroDoc = () => singleBeatDoc([
    { id: 'b3-dial-ticks', kind: 'vector', vectorPrimitive: 'path', vectorMacro: 'radialTicks', vectorMacroParams: { count: 48, majorEvery: 4, innerR: 120, outerR: 80, viewBoxSize: 200 }, x: 50, y: 50, widthPct: 40, z: 10, entrance: 'none' } as unknown as StageLayer,
  ]);

  it('direct JSON import emits 48 visible, non-zero-length ticks', () => {
    const json = JSON.stringify({ format: 'm2m-studio/1', schemaVersion: 3, name: 'stress', doc: macroDoc(), rail: [], opLog: [], aiFlightLog: [], intentLedger: undefined, createdWith: { appVersion: 'x' }, projectCreatedAt: new Date().toISOString() });
    const rec = importProjectJson(json);
    const layer = rec.doc.beats[0].layers.find((l) => l.id === 'b3-dial-ticks')!;
    expect(layer.vectorPrimitive).toBe('path');
    expect(layer.vectorPathData ?? '').not.toBe('');
    expect(layer.vectorMacro).toBe('radialTicks');
    const subpaths = (layer.vectorPathData ?? '').split('M').length - 1;
    expect(subpaths).toBe(48);
    // viewBoxSize:200 governs the expansion (not the schema-default 100 box),
    // and every tick spans a real radius, so the geometry fills the box.
    expect(layer.vectorViewBox).toBe('0 0 200 200');
    const bounds = createVectorGeometry(layer.vectorPathData!).bounds;
    expect(bounds.width).toBeGreaterThan(150); expect(bounds.height).toBeGreaterThan(150);
  });

  it('normalizeMotionDoc expands when vectorPathData is empty (idempotent)', () => {
    const norm = normalizeMotionDoc(macroDoc());
    const layer = norm.beats[0].layers.find((l) => l.id === 'b3-dial-ticks')!;
    expect(layer.vectorPathData ?? '').not.toBe('');
    const again = normalizeMotionDoc(norm);
    const layer2 = again.beats[0].layers.find((l) => l.id === 'b3-dial-ticks')!;
    expect(layer2.vectorPathData).toBe(layer.vectorPathData); // no re-expansion churn
  });

  it('a macro layer that already has vectorPathData passes through untouched', () => {
    const doc = singleBeatDoc([
      { id: 'kept', kind: 'vector', vectorPrimitive: 'path', vectorMacro: 'radialTicks', vectorMacroParams: { count: 4 }, vectorPathData: 'M 10 10 L 20 20', x: 50, y: 50, widthPct: 40, z: 10, entrance: 'none' } as unknown as StageLayer,
    ]);
    const norm = normalizeMotionDoc(doc);
    expect(norm.beats[0].layers[0].vectorPathData).toBe('M 10 10 L 20 20');
  });
});

// --- BUG 4 -------------------------------------------------------------------

describe('BUG4: autoLayout align:"stretch" on boxStyle text children', () => {
  const AUTO = { mode: 'column', align: 'stretch', gapPct: 4 } as const;
  const consoleBox = (extra: Record<string, unknown> = {}) => ({
    id: 'b2-console', kind: 'vector', vectorPrimitive: 'roundedRectangle', vectorViewBox: '0 0 320 300',
    vectorFill: { kind: 'solid', color: '#101418' }, x: 50, y: 48, widthPct: 84, heightPct: 56,
    z: 10, entrance: 'none',
    autoLayout: { ...AUTO, padding: { left: 6, right: 6, top: 6, bottom: 6, unit: 'pct' as const } }, ...extra,
  }) as unknown as StageLayer;
  const box = (id: string, text: string, extra: Record<string, unknown> = {}) => ({
    id, kind: 'text', role: 'premise', text, textPreset: 'hook', morphId: 'm', x: 50, y: 20,
    widthPct: 38, heightScale: 1, rotationDeg: 0, opacity: 1, z: 20, entrance: 'none',
    fill: '#FFFFFF', textFill: '#E9E7DE', stroke: 'none', strokeWidth: 0, fontFamily: 'Inter',
    fontWeight: 400, fontSize: 15, align: 'left', lineHeight: 1.35,
    boxStyle: { fill: 'rgba(255,255,255,0.08)' }, ...extra,
  }) as unknown as StageLayer;

  // 84% container − 6% padding each side = 73.92% inner width.
  const INNER = 73.92;

  it('layoutParentId-linked children expand to the inner padded width and stop hugging', () => {
    const norm = normalizeMotionDoc(singleBeatDoc([consoleBox(), box('b2-box-1', 'LEFT ALIGNED', { layoutParentId: 'b2-console' }), box('b2-box-2', 'TELEMETRY', { layoutParentId: 'b2-console' })]));
    for (const id of ['b2-box-1', 'b2-box-2']) {
      const child = norm.beats[0].layers.find((l) => l.id === id)!;
      expect(child.widthPct).toBeCloseTo(INNER, 2);
      expect(child.boxStyle?.hugContent).toBe(false); // both renderers must paint the full width
    }
  });

  it('groupId/componentId-linked children also expand (containerParent parity)', () => {
    const norm = normalizeMotionDoc(singleBeatDoc([
      consoleBox({ groupId: 'console-grp', componentId: 'console' }),
      box('b2-box-1', 'LEFT ALIGNED', { groupId: 'console-grp', componentId: 'console' }),
    ]));
    const child = norm.beats[0].layers.find((l) => l.id === 'b2-box-1')!;
    expect(child.widthPct).toBeCloseTo(INNER, 2);
    expect(child.boxStyle?.hugContent).toBe(false);
  });

  it('explicit hugContent:true wins over stretch (width and hug preserved)', () => {
    const norm = normalizeMotionDoc(singleBeatDoc([
      consoleBox(),
      box('b2-box-1', 'HUG ME', { layoutParentId: 'b2-console', boxStyle: { fill: 'rgba(255,255,255,0.08)', hugContent: true } }),
    ]));
    const child = norm.beats[0].layers.find((l) => l.id === 'b2-box-1')!;
    expect(child.widthPct).toBe(38);
    expect(child.boxStyle?.hugContent).toBe(true);
  });

  const palette = { bg: '#000', fg: '#fff', fgSoft: '#aaa', fgAccent: '#f55', accent: '#f55', secondary: '#5de', isDarkStage: true } as never;

  it('Stage renders the stretched child at width:100% (not fit-content)', () => {
    const doc = normalizeMotionDoc(singleBeatDoc([consoleBox(), box('b2-box-1', 'STRETCHED', { layoutParentId: 'b2-console' })]));
    const child = doc.beats[0].layers.find((l) => l.id === 'b2-box-1')!;
    const markup = renderToStaticMarkup(
      <StageLayerVisual layer={child} doc={doc} palette={palette} mu={8} localTimeSec={1} localProgress={1} isPlaying={false} isEditing={false} siblings={doc.beats[0].layers} />
    );
    expect(markup).toMatch(/width:\s*100%/);
    expect(markup).not.toContain('fit-content');
    // Carve-out: an explicit hug child still renders fit-content.
    const hugDoc = normalizeMotionDoc(singleBeatDoc([
      consoleBox(),
      box('b2-hug', 'HUG', { layoutParentId: 'b2-console', boxStyle: { fill: 'rgba(255,255,255,0.08)', hugContent: true } }),
    ]));
    const hugChild = hugDoc.beats[0].layers.find((l) => l.id === 'b2-hug')!;
    const hugMarkup = renderToStaticMarkup(
      <StageLayerVisual layer={hugChild} doc={hugDoc} palette={palette} mu={8} localTimeSec={1} localProgress={1} isPlaying={false} isEditing={false} siblings={hugDoc.beats[0].layers} />
    );
    expect(hugMarkup).toContain('fit-content');
  });

  it('Canvas export paints the stretched box at the full inner width (798.336px)', async () => {
    const doc = normalizeMotionDoc(singleBeatDoc([consoleBox(), box('b2-box-1', 'STRETCHED CHILD TEXT', { layoutParentId: 'b2-console' })]));
    const main = newCanvasLog();
    await renderMotionDocSubframeToCtx({ ctx: makeCtx(main), doc, timeSec: 0.88, width: W, height: H });
    const all = [...pooledLogs, main];
    pooledLogs.length = 0;
    const innerPx = (INNER / 100) * W; // 798.336
    // The child rides the container's shared plane, so its box lands on the
    // group scratch — at the EXPANDED inner width, not the authored 38% wrap.
    expect(all.some((log) => log.rects.some((r) => Math.abs(r.w - innerPx) < 2))).toBe(true);
    expect(all.some((log) => log.texts.some((t) => t.text.includes('STRETCHED')))).toBe(true);
  });
});

// --- BUG 2 -------------------------------------------------------------------

interface CanvasLog {
  texts: Array<{ text: string; fillStyle: string }>;
  rects: Array<{ x: number; y: number; w: number; h: number }>;
  clips: number;
  drawImages: number;
  saves: number;
  transforms: number;
}

function newCanvasLog(): CanvasLog {
  return { texts: [], rects: [], clips: 0, drawImages: 0, saves: 0, transforms: 0 };
}

function makeCtx(log: CanvasLog): CanvasRenderingContext2D {
  const state: Record<string, unknown> = {
    fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over',
    lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic', letterSpacing: '0px',
    shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, filter: 'none',
    font: '10px sans-serif',
  };
  const stack: Array<Record<string, unknown>> = [];
  return new Proxy(state, {
    get(target, prop: string) {
      if (prop === 'canvas') return { width: W, height: H };
      if (prop === 'save') return () => { log.saves++; stack.push({ ...target }); };
      if (prop === 'restore') return () => { if (stack.length) Object.assign(target, stack.pop()!); };
      if (prop === 'translate' || prop === 'rotate' || prop === 'scale') return () => {};
      if (prop === 'transform' || prop === 'setTransform') return () => { log.transforms++; };
      if (prop === 'drawImage') return () => { log.drawImages++; };
      if (prop === 'fillText') return (text: string) => { log.texts.push({ text: String(text), fillStyle: String(target.fillStyle) }); };
      if (prop === 'measureText') return (text: string) => ({ width: String(text).length * 8 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop: () => {} });
      if (prop === 'roundRect' || prop === 'rect') return (x: number, y: number, w: number, h: number) => { log.rects.push({ x, y, w, h }); };
      if (prop === 'clip') return () => { log.clips++; };
      if (prop === 'beginPath' || prop === 'closePath' || prop === 'moveTo' || prop === 'lineTo' || prop === 'arc' || prop === 'fill' || prop === 'stroke' || prop === 'clearRect' || prop === 'fillRect' || prop === 'putImageData' || prop === 'setLineDash') return () => {};
      if (prop === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
      if (prop === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop: string, value) { target[prop] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

let originalGetContext: unknown;
const pooledLogs: CanvasLog[] = [];

beforeAll(() => {
  originalGetContext = (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext;
  // Fresh log per call: pooled group canvases are reused across draws/tests, so
  // caching would hide later paints from the registry.
  (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const log = newCanvasLog();
    pooledLogs.push(log);
    return makeCtx(log);
  };
});
afterEach(() => { pooledLogs.length = 0; });
afterAll(() => { (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext = originalGetContext; });

function planeDoc(beat1CardId: string, beat2CardId: string): MotionDoc {
  const mk = (id: string, morphId: string, extra: Record<string, unknown> = {}) => ({
    id, kind: 'text', role: 'premise', text: id.toUpperCase(), textPreset: 'hook', morphId,
    x: 50, y: 30, widthPct: 60, heightScale: 1, rotationDeg: 0, opacity: 1, z: 20, entrance: 'none',
    fill: '#FFFFFF', textFill: '#E9E7DE', stroke: 'none', strokeWidth: 0, fontFamily: 'Inter',
    fontWeight: 400, fontSize: 15, align: 'left', lineHeight: 1.35, ...extra,
  }) as unknown as StageLayer;
  const card = (id: string, rotY: number) => [
    {
      id, kind: 'vector', vectorPrimitive: 'roundedRectangle', vectorViewBox: '0 0 320 300',
      vectorFill: { kind: 'solid', color: '#101418' }, morphId: 'card', clipContent: true,
      x: 50, y: 30, widthPct: 60, heightPct: 30, z: 10, entrance: 'none',
      rot3dX: 5, rot3dY: rotY, perspectivePx: 1150,
      autoLayout: { mode: 'column', align: 'stretch', gapPct: 4, padding: { left: 6, right: 6, top: 6, bottom: 6, unit: 'pct' as const } },
    } as unknown as StageLayer,
    mk(`${id}-label`, 'label', { layoutParentId: id }),
    { ...mk(`${id}-alt`, 'alt'), x: 80, y: 80 } as StageLayer,
  ];
  return motionDocSchema.parse({
    formatVersion: 2,
    format: { kind: 'motionDoc', aspectRatio: '9:16', baseWidth: W, baseHeight: H, unit: 'px', fps: 30, audio: { enabled: false, source: 'none', volume: 0, fadeInSec: 0, fadeOutSec: 0 }, loop: { enabled: true, fadeInSec: 0.4, fadeOutSec: 0.6, mode: 'hold' } },
    palette: { tokens: [{ id: 'ink', hex: '#E9E7DE' }] }, typographyPresets: [], textPresets: [], backgroundLayers: [],
    beats: [
      { id: 'beat-1', role: 'hook', order: 1, durationSec: 1.5, layers: card(beat1CardId, 16) },
      { id: 'beat-2', role: 'premise', order: 2, durationSec: 1.5, layers: card(beat2CardId, -12) },
    ],
    globalLayers: [], componentInstances: [],
  });
}

async function renderPlane(doc: MotionDoc, timeSec: number): Promise<{ main: CanvasLog; pooled: CanvasLog[] }> {
  const main = newCanvasLog();
  await renderMotionDocSubframeToCtx({ ctx: makeCtx(main), doc, timeSec, width: W, height: H });
  const pooled = [...pooledLogs];
  pooledLogs.length = 0;
  return { main, pooled };
}

describe('BUG2: single-plane 2.5D compositing for autoLayout containers', () => {
  it('main pass: container + ALL descendants share one offscreen plane (never flat on main)', async () => {
    const doc = planeDoc('b1-card', 'b1-card');
    const { main, pooled } = await renderPlane(doc, 0.88); // settled pose of beat 1
    const mainTexts = main.texts.map((t) => t.text);
    expect(mainTexts.some((t) => t.includes('LABEL'))).toBe(false); // child never flat while the card tilts
    expect(mainTexts.some((t) => t.includes('-ALT'))).toBe(true); // control: ungrouped layer still paints
    const pooledTexts = pooled.flatMap((p) => p.texts.map((t) => t.text));
    expect(pooledTexts.some((t) => t.includes('LABEL'))).toBe(true);
    expect(pooled.some((p) => p.clips > 0)).toBe(true); // clipContent honored on the shared plane
  });

  it('morph pass (cross-beat ids): morphed descendants ride the morphed container plane', async () => {
    // Beat1 card id b1-card / beat2 card id b2-card, same morphId — the
    // reported cross-beat case where children used to paint flat on main.
    const doc = planeDoc('b1-card', 'b2-card');
    const { main, pooled } = await renderPlane(doc, 1.6); // inside beat 2's transition window
    expect(main.texts.map((t) => t.text).some((t) => t.includes('LABEL'))).toBe(false);
    const pooledTexts = pooled.flatMap((p) => p.texts.map((t) => t.text));
    expect(pooledTexts.some((t) => t.includes('LABEL'))).toBe(true);
    expect(pooledTexts.some((t) => t.includes('-ALT')) || main.texts.some((t) => t.text.includes('-ALT'))).toBe(true);
  });

  it('morph pass (shared ids): morphed descendants still paint (into the group plane)', async () => {
    const doc = planeDoc('b1-card', 'b1-card');
    const { main, pooled } = await renderPlane(doc, 1.6);
    expect(main.texts.map((t) => t.text).some((t) => t.includes('LABEL'))).toBe(false);
    const pooledTexts = pooled.flatMap((p) => p.texts.map((t) => t.text));
    expect(pooledTexts.some((t) => t.includes('LABEL'))).toBe(true);
  });
});
