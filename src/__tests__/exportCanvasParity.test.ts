import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { renderMotionDocSubframeToCtx } from '../export/videoExportEngine';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import { PassiveStageLayerView } from '../stage/StageViewport';
import * as matteAdjustment from '../stage/matteAdjustment';
import { MotionWidgetCard } from '../stage/widgets/MotionWidgets';
import { barGrowthProgress } from '../stage/widgets/chartModel';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

interface TextCall { text: string; x: number; y: number; maxWidth?: number; font: string; align: string }

function recordingContext() {
  const texts: TextCall[] = [];
  const translations: Array<[number, number]> = [];
  const transforms: number[][] = [];
  const arcs: number[][] = [];
  const roundRects: Array<{ x: number; y: number; width: number; height: number; radius: number; color: string; alpha: number }> = [];
  const images: Array<{ source: unknown; composite: string }> = [];
  let imageWrites = 0;
  let depth = 0;
  let underflow = 0;
  const state: Record<string, unknown> = {
    canvas: { width: 640, height: 360 }, font: '16px sans-serif', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over', textAlign: 'left', textBaseline: 'alphabetic',
    letterSpacing: '0px', shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
  };
  const stack: Array<Record<string, unknown>> = [];
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === 'save') return () => { depth++; stack.push({ ...target }); };
      if (prop === 'restore') return () => { if (!stack.length) { underflow++; return; } depth--; Object.assign(target, stack.pop()); };
      if (prop === 'translate') return (x: number, y: number) => { translations.push([x, y]); };
      if (prop === 'transform') return (...args: number[]) => { transforms.push(args); };
      if (prop === 'arc') return (...args: number[]) => { arcs.push(args); };
      if (prop === 'drawImage') return (source: unknown) => { images.push({ source, composite: String(target.globalCompositeOperation) }); };
      if (prop === 'getImageData') return (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) });
      if (prop === 'createImageData') return (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) });
      if (prop === 'putImageData') return () => { imageWrites++; };
      if (prop === 'roundRect') return (x: number, y: number, width: number, height: number, radius: number) => { roundRects.push({ x, y, width, height, radius, color: String(target.fillStyle), alpha: Number(target.globalAlpha) }); };
      if (prop === 'fillText') return (text: string, x: number, y: number, maxWidth?: number) => {
        texts.push({ text, x, y, maxWidth, font: String(target.font), align: String(target.textAlign) });
      };
      if (prop === 'measureText') return (text: string) => {
        const size = Number(String(target.font).match(/(\d+(?:\.\d+)?)px/)?.[1] ?? 16);
        return { width: String(text).length * size * 0.6 };
      };
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop: () => {} });
      if (prop in target) return target[prop as string];
      return () => {};
    },
    set(target, prop, value) { target[prop as string] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, translations, transforms, arcs, roundRects, images, imageWrites: () => imageWrites, depth: () => depth, underflow: () => underflow };
}

function docWith(layers: unknown[]): MotionDoc {
  return motionDocSchema.parse({
    title: 'Canvas export parity', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 60 },
    watermark: { enabled: false }, motionBlur: { enabled: false },
    background: { family: 'solid', preset: 'solidColor', customBgColor: '#090A0D', postFx: { vignette: 0, grain: 0, bloom: 0, ssao: 0 } },
    beats: [{ id: 'b1', role: 'hook', durationSec: 4, camera: { move: 'static', focalLengthMm: 35, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1 }, layers }],
  });
}

function render(doc: MotionDoc, timeSec = 2) {
  const rec = recordingContext();
  renderMotionDocSubframeToCtx({ ctx: rec.ctx, doc, timeSec, width: 640, height: 360, skipBackground: true });
  return rec;
}

function textWidth(call: TextCall): number {
  const size = Number(call.font.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? 16);
  return call.text.length * size * 0.6;
}

describe('export canvas layer parity', () => {
  it('restores text-on-path state and continues painting later layers in the same pass', () => {
    const rec = render(docWith([
      { id: 'path', kind: 'text', text: 'PATH', textPathData: 'M 0 50 L 100 50', vectorViewBox: '0 0 100 100', x: 50, y: 35, widthPct: 40, z: 10, entrance: 'none' },
      { id: 'after', kind: 'text', text: 'AFTER', x: 50, y: 70, widthPct: 40, z: 20, entrance: 'none' },
    ]));
    expect(rec.texts.map((call) => call.text)).toEqual(expect.arrayContaining(['P', 'A', 'T', 'H', 'AFTER']));
    expect(rec.depth()).toBe(0);
    expect(rec.underflow()).toBe(0);
  });

  it('reserves a separate toast metric column and wraps its caption without overlap', () => {
    const rec = render(docWith([
      { id: 'toast', kind: 'widget', widgetKind: 'NotificationToast', widgetTitle: 'SYNC STATUS', widgetData: { primaryText: 'STAGE-TO-EXPORT LOCKED', secondaryText: '0.000 ms', items: ['Deterministic 60 fps clock verified'] }, cardChrome: 'solid', x: 50, y: 50, widthPct: 28, z: 10, entrance: 'none' },
    ]));
    const title = rec.texts.find((call) => call.text.startsWith('STAGE-TO'))!;
    const metric = rec.texts.find((call) => call.text === '0.000 ms')!;
    const caption = rec.texts.filter((call) => /Deterministic|60 fps|clock|verified/.test(call.text));
    expect(title.text).toMatch(/…$/);
    expect(metric.align).toBe('right');
    expect(title.x + textWidth(title)).toBeLessThan(metric.x - textWidth(metric));
    expect(caption.length).toBeGreaterThan(1);
    expect(caption.map((call) => call.text).join(' ')).toBe('Deterministic 60 fps clock verified');
    expect(caption.every((call) => call.x === title.x && call.x + textWidth(call) <= metric.x - textWidth(metric))).toBe(true);
    expect(caption[1].y).toBeGreaterThan(caption[0].y);
  });

  it('does not truncate a toast caption to four lines', () => {
    const rec = render(docWith([
      { id: 'toast', kind: 'widget', widgetKind: 'NotificationToast', widgetTitle: 'SYNC STATUS', widgetData: { primaryText: 'STATUS', items: ['one two three four five six seven eight nine ten eleven twelve'] }, cardChrome: 'solid', x: 50, y: 50, widthPct: 10, z: 10, entrance: 'none' },
    ]));
    const caption = rec.texts.filter((call) => /one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve/.test(call.text));
    expect(caption.length).toBeGreaterThan(4);
    expect(caption.map((call) => call.text).join(' ')).toBe('one two three four five six seven eight nine ten eleven twelve');
  });

  it('keeps inherited stacking/roll flat but preserves explicitly authored perspective', () => {
    const parent = { id: 'parent', kind: 'vector', vectorPrimitive: 'rectangle', vectorFill: { kind: 'none' }, vectorStroke: { kind: 'none' }, x: 50, y: 50, widthPct: 1, z: 80, entrance: 'none', motionKeyframes: [{ id: 'r0', channel: 'rotationDeg', timeSec: 0, value: 0 }, { id: 'r1', channel: 'rotationDeg', timeSec: 4, value: 20 }] };
    const child = { id: 'child', kind: 'text', text: 'CHILD', parentLayerId: 'parent', x: 50, y: 50, widthPct: 20, z: 20, rot3dX: 6, rot3dY: -14, entrance: 'none' };
    const flat = render(docWith([parent, child]));
    expect(flat.transforms).toHaveLength(0);
    expect(flat.texts.some((call) => call.text === 'CHILD')).toBe(true);
    const authored = render(docWith([parent, { ...child, perspectivePx: 420 }]));
    expect(authored.transforms.length).toBeGreaterThan(0);
  });

  it('keeps small authored text proportional to the frame instead of forcing an 11px export floor', () => {
    const rec = render(docWith([{ id: 'folio', kind: 'text', text: 'FOLIO', textRole: 'monoLabel', fontSizeMu: 1.45, x: 50, y: 50, widthPct: 40, z: 10, entrance: 'none' }]));
    const call = rec.texts.find((text) => text.text === 'FOLIO')!;
    expect(call).toBeTruthy();
    expect(Number(call.font.match(/(\d+(?:\.\d+)?)px/)?.[1])).toBe(5);
  });

  it('honors authored bar colors and timed stagger on both Stage and Canvas without changing legacy timing', () => {
    const widgetData = { items: ['TITANIUM', 'SAPPHIRE', 'RUBY'], values: [84, 93, 99], itemColors: ['#94A3B8', '#F4F1EA', '#FF4D24'], revealStartSec: 0.35, revealDurationSec: 1.4, itemStaggerSec: 0.16 };
    expect(barGrowthProgress(0, 0.5, 0.35, widgetData)).toBe(0);
    expect(barGrowthProgress(1, 0.5, 0.45, widgetData)).toBe(0);
    expect(barGrowthProgress(0, 0.5, 2, widgetData)).toBe(1);
    expect(barGrowthProgress(1, 0.5, 2, widgetData)).toBeCloseTo(1, 2);
    expect(barGrowthProgress(2, 0.5, 2)).toBeCloseTo(barGrowthProgress(2, 0.5, 0));
    const doc = docWith([{ id: 'bars', kind: 'widget', widgetKind: 'BarGrowth', cardChrome: 'minimal', widgetData, x: 50, y: 50, widthPct: 38, z: 10, entrance: 'none' }]);
    const rec = render(doc, 2);
    const bars = rec.roundRects.filter((rect) => widgetData.itemColors.includes(rect.color));
    expect(bars.map((rect) => rect.color)).toEqual(widgetData.itemColors);
    expect(bars.every((rect) => rect.alpha === 1)).toBe(true);
    expect(bars[0].height).toBeCloseTo(0.84 * (3.6 * 11.5 * 0.8 - 3.6), 4);
    const markup = renderToStaticMarkup(createElement(MotionWidgetCard, { kind: 'BarGrowth', widgetData, cardChrome: 'minimal', palette: resolveAccessibleStagePalette(doc, doc.beats[0]), mu: 3.6, aspectRatio: '16:9', widthPct: 38, localProgress: 0.5, localTimeSec: 2 }));
    for (const color of widgetData.itemColors) expect(markup).toContain(`background:${color}`);
  });

  it('renders the cursor label and keystroke separately in the Stage HUD', () => {
    const rec = render(docWith([
      { id: 'cursor', kind: 'cursor', x: 50, y: 50, widthPct: 5.5, z: 10, entrance: 'none', cursorChoreography: { style: 'arrow', labelVisible: true, waypoints: [{ tSec: 1.8, xPct: 50, yPct: 50, label: 'LOCK CLOCK', keys: 'Enter' }] } },
    ]));
    const label = rec.texts.find((call) => call.text === 'LOCK CLOCK')!;
    const key = rec.texts.find((call) => call.text === 'Enter')!;
    expect(label).toBeTruthy();
    expect(key).toBeTruthy();
    expect(rec.texts.some((call) => call.text.includes('[Enter]'))).toBe(false);
    expect(key.x).toBeGreaterThan(label.x + textWidth(label));
    expect(key.y).toBeCloseTo(label.y, 1);
    expect(rec.depth()).toBe(0);
  });

  it('composites a hidden grouped matte source and keeps nested Canvas/Stage stacking in parent order', () => {
    const pools = new Map<string, ReturnType<typeof recordingContext>>();
    const spy = vi.spyOn(matteAdjustment, 'getPooledCanvas').mockImplementation((tag, width, height) => {
      let record = pools.get(tag);
      if (!record) { record = recordingContext(); (record.ctx.canvas as HTMLCanvasElement).width = width; (record.ctx.canvas as HTMLCanvasElement).height = height; pools.set(tag, record); }
      const rec = record;
      return { width, height, getContext: () => rec.ctx } as unknown as HTMLCanvasElement;
    });
    try {
      const parent = { id: 'parent', kind: 'text', text: 'PARENT', x: 50, y: 50, widthPct: 60, z: 1, entrance: 'none' };
      const source = { id: 'source', kind: 'text', text: 'SOURCE', parentLayerId: 'parent', containerCoordinates: 'local', x: 50, y: 50, widthPct: 50, z: 2, hideMatteSource: true, entrance: 'none' };
      const grandchild = { id: 'grand', kind: 'text', text: 'GRAND', parentLayerId: 'source', containerCoordinates: 'local', x: 50, y: 50, widthPct: 50, z: 3, entrance: 'none' };
      const content = { id: 'content', kind: 'text', text: 'CONTENT', parentLayerId: 'parent', containerCoordinates: 'local', x: 50, y: 50, widthPct: 50, z: 4, entrance: 'none', trackMatte: { sourceLayerId: 'source', mode: 'alpha' } };
      const doc = docWith([parent, source, grandchild, content]);
      const main = render(doc);
      expect(pools.has('container-parent')).toBe(true);
      expect(pools.has('container-source')).toBe(true);
      expect(pools.has('c2a-matte-content:content:source')).toBe(true);
      expect(pools.has('c2a-matte-source:content:source')).toBe(true);
      expect(pools.has('c2a-matte-mask:content:source')).toBe(true);
      expect(pools.get('c2a-matte-content:content:source')?.texts.map((call) => call.text)).toContain('CONTENT');
      expect(pools.get('container-source')?.texts.map((call) => call.text)).toEqual(expect.arrayContaining(['SOURCE', 'GRAND']));
      expect(pools.get('c2a-matte-mask:content:source')?.imageWrites()).toBe(1);
      expect(pools.get('c2a-matte-content:content:source')?.images.some((image) => image.composite === 'destination-in')).toBe(true);
      expect(main.texts.map((call) => call.text)).not.toContain('SOURCE');
      expect(main.depth()).toBe(0);
      expect(main.underflow()).toBe(0);
      const markup = renderToStaticMarkup(createElement(PassiveStageLayerView, { layer: doc.beats[0].layers[0], beat: doc.beats[0], doc, siblings: doc.beats[0].layers, palette: resolveAccessibleStagePalette(doc, doc.beats[0]), mu: 3.6, localTimeSec: 2, localProgress: 0.5, isPlaying: false, audioLevel: 0 }));
      expect(markup.indexOf('PARENT')).toBeGreaterThanOrEqual(0);
      expect(markup.indexOf('PARENT')).toBeLessThan(markup.indexOf('CONTENT'));
      expect(markup).not.toContain('>SOURCE</div>');
      expect(markup).toContain('SOURCE%3C%2Ftext');
      expect(markup).not.toContain('>GRAND</div>');
      expect(markup).toContain('GRAND%3C%2Ftext');
    } finally { spy.mockRestore(); }
  });

  it('resolves a matte source outside the foreground split and hides it only in the normal pass', () => {
    const pools = new Map<string, ReturnType<typeof recordingContext>>();
    const spy = vi.spyOn(matteAdjustment, 'getPooledCanvas').mockImplementation((tag, width, height) => {
      let rec = pools.get(tag); if (!rec) { rec = recordingContext(); (rec.ctx.canvas as HTMLCanvasElement).width = width; (rec.ctx.canvas as HTMLCanvasElement).height = height; pools.set(tag, rec); } const current = rec; return { width, height, getContext: () => current.ctx } as unknown as HTMLCanvasElement;
    });
    try {
      const doc = docWith([
        { id: 'source', kind: 'text', text: 'MASK', x: 50, y: 50, widthPct: 30, z: 1, hideMatteSource: true, entrance: 'none' },
        { id: 'content', kind: 'text', text: 'INK', x: 50, y: 50, widthPct: 40, z: 15, entrance: 'none', trackMatte: { sourceLayerId: 'source', mode: 'luma' } },
      ]);
      const main = render(doc);
      expect(pools.get('c2a-matte-source:content:source')?.texts.map((call) => call.text)).toContain('MASK');
      expect(pools.get('c2a-matte-content:content:source')?.texts.map((call) => call.text)).toContain('INK');
      expect(main.texts.map((call) => call.text)).not.toContain('MASK');
    } finally { spy.mockRestore(); }
  });

  it('wraps rich and character-animated text by words without breaking a token mid-word', () => {
    const doc = docWith([
      { id: 'rich', kind: 'text', text: '*ALPHA* BETA GAMMA', x: 50, y: 35, widthPct: 14, fontSizeMu: 7, entrance: 'none' },
      { id: 'range', kind: 'text', text: 'ALPHA BETA GAMMA', x: 50, y: 75, widthPct: 14, fontSizeMu: 7, entrance: 'none', textRangeAnimator: { unit: 'character' } },
    ]);
    const rec = render(doc);
    const rich = rec.texts.filter((call) => call.text === 'ALPHA' || call.text === 'BETA' || call.text === 'GAMMA');
    expect(rich.map((call) => call.text)).toEqual(['ALPHA', 'BETA', 'GAMMA']);
    const animated = rec.texts.filter((call) => call.text.length === 1 && call.text !== ' ');
    expect(animated.map((call) => call.text).join('')).toBe('ALPHABETAGAMMA');
    expect(new Set(animated.slice(0, 5).map((call) => call.y)).size).toBe(1);
    expect(new Set(animated.slice(5, 9).map((call) => call.y)).size).toBe(1);
    expect(new Set(animated.slice(9).map((call) => call.y)).size).toBe(1);
    expect(animated[5].y).toBeGreaterThan(animated[0].y);
    expect(animated[9].y).toBeGreaterThan(animated[5].y);
  });

  it('keeps unfilled slots invisible and repairs a split pill word identically in Stage and Canvas', () => {
    const doc = docWith([
      { id: 'empty', kind: 'text', text: '', x: 50, y: 30, widthPct: 40, z: 1, entrance: 'none', boxStyle: { fill: '#FF4D24' } },
      { id: 'pill', kind: 'text', text: 'EVERYWHE / RE', x: 50, y: 60, widthPct: 50, z: 2, entrance: 'none', boxStyle: { fill: '#FF4D24', radiusPx: 999, paddingXMu: 2.2, paddingYMu: 1.1 } },
    ]);
    const empty = doc.beats[0].layers[0], pill = doc.beats[0].layers[1];
    const renderStage = (layer: typeof empty) => renderToStaticMarkup(createElement(PassiveStageLayerView, { layer, beat: doc.beats[0], doc, siblings: doc.beats[0].layers, palette: resolveAccessibleStagePalette(doc, doc.beats[0]), mu: 3.6, localTimeSec: 2, localProgress: 0.5, isPlaying: false, audioLevel: 0 }));
    expect(renderStage(empty)).toBe('');
    expect(renderStage(pill)).toContain('EVERYWHERE');
    expect(renderStage(pill)).not.toContain('<br');
    const padding = renderStage(pill).match(/padding:([\d.]+)px ([\d.]+)px/)!.slice(1).map(Number);
    expect(padding[0]).toBeCloseTo(3.96, 3); expect(padding[1]).toBeCloseTo(7.92, 3);
    const rec = render(doc);
    expect(rec.texts.some((call) => call.text === 'Tap Edit to change text' || call.text === 'Title')).toBe(false);
    expect(rec.texts.some((call) => call.text === 'EVERYWHERE')).toBe(true);
    expect(rec.roundRects.some((rect) => rect.color === '#FF4D24')).toBe(true);
  });

  it('matches the Stage cursor glyph anchor inside the authored width', () => {
    const rec = render(docWith([
      { id: 'cursor', kind: 'cursor', x: 50, y: 50, widthPct: 10, z: 10, entrance: 'none', cursorChoreography: { style: 'dot', waypoints: [{ tSec: 0, xPct: 50, yPct: 50 }] } },
    ]));
    expect(rec.translations.some(([x, y]) => Math.abs(x - (3.6 * 4 - 64) / 2) < 0.001 && y === 0)).toBe(true);
    expect(rec.arcs.some((args) => args[0] === 0 && args[1] === 0 && Math.abs(args[2] - 3.6) < 0.001)).toBe(true);
  });
});
