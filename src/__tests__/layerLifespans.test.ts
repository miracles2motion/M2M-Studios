import { describe, expect, it } from 'vitest';
import { compileMotionEvents } from '../audio/eventsBus';
import { BUILTIN_RIGS, buildRigLayers } from '../ai/rigLibrary';
import { computeLayerEntranceTransform } from '../stage/StageViewport';
import { importProjectJson } from '../export/projectJson';
import { renderMotionDocSubframeToCtx } from '../export/videoExportEngine';
import { compileOpenUILangToDoc, docToOpenUILang } from '../openui/motionStageLibrary';
import { isLayerActiveAt, layerStartSec, resolveLayerTimeWindow } from '../stage/layerTiming';
import { LAYER_LIFESPAN_DEMO_DOC } from '../stage/layerLifespanFixture';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';

function createRecordingCanvasCtx() {
  const texts: string[] = [];
  const noop = () => {};
  const ctxState = {
    font: '16px sans-serif',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    save: noop,
    restore: noop,
    fillText: (text: string) => texts.push(String(text)),
    measureText: (text: string) => ({ width: String(text).length * 7 }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
  } as Record<string, unknown>;
  const ctx = new Proxy(ctxState, {
    get(target, key) {
      return key in target ? target[key as string] : noop;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

describe('MotionDoc layer lifespans', () => {
  it('ships a deterministic fixture with a clean handoff at the shared half-open boundary', () => {
    const beat = LAYER_LIFESPAN_DEMO_DOC.beats[0];
    const first = beat.layers.find((layer) => layer.id === 'lifespan-first')!;
    const second = beat.layers.find((layer) => layer.id === 'lifespan-second')!;
    expect(isLayerActiveAt(first, 2.499, beat.durationSec)).toBe(true);
    expect(isLayerActiveAt(first, 2.5, beat.durationSec)).toBe(false);
    expect(isLayerActiveAt(second, 2.5, beat.durationSec)).toBe(true);
  });

  it('keeps delaySec as a backwards-compatible start and lets inSec take precedence', () => {
    const legacy = stageLayerSchema.parse({ id: 'legacy', kind: 'text', delaySec: 1.25 });
    expect(layerStartSec(legacy)).toBe(1.25);

    const canonical = stageLayerSchema.parse({ id: 'canonical', kind: 'text', delaySec: 2, inSec: 0.75, outSec: 3 });
    expect(layerStartSec(canonical)).toBe(0.75);
    expect(resolveLayerTimeWindow(canonical, 4)).toEqual({
      startSec: 0.75,
      endSec: 3,
      durationSec: 2.25,
      exitDurationSec: 0.42,
    });
  });

  it('uses a half-open active interval and defaults the end to the beat boundary', () => {
    const layer = stageLayerSchema.parse({ id: 'window', kind: 'vector', inSec: 1, outSec: 2.5 });
    expect(isLayerActiveAt(layer, 0.999, 4)).toBe(false);
    expect(isLayerActiveAt(layer, 1, 4)).toBe(true);
    expect(isLayerActiveAt(layer, 2.499, 4)).toBe(true);
    expect(isLayerActiveAt(layer, 2.5, 4)).toBe(false);

    const legacy = stageLayerSchema.parse({ id: 'legacy-window', kind: 'text', delaySec: 0.5 });
    expect(isLayerActiveAt(legacy, 3.999, 4)).toBe(true);
    expect(isLayerActiveAt(legacy, 4, 4)).toBe(false);
  });

  it('hides outside the lifetime and times the exit against outSec in the stage evaluator', () => {
    const layer = stageLayerSchema.parse({
      id: 'visual-window',
      kind: 'text',
      entrance: 'none',
      exitAnimation: 'fadeOut',
      inSec: 1,
      outSec: 2,
    });
    expect(computeLayerEntranceTransform(layer, 0.999, true, 4).opacity).toBe(0);
    expect(computeLayerEntranceTransform(layer, 1, true, 4).opacity).toBe(1);
    expect(computeLayerEntranceTransform(layer, 1.79, true, 4).opacity).toBeCloseTo(0.5, 2);
    expect(computeLayerEntranceTransform(layer, 2, true, 4).opacity).toBe(0);
  });

  it('uses the half-open lifetime at exact Canvas export boundaries', () => {
    const doc = motionDocSchema.parse({
      title: 'Canvas timing',
      format: { aspectRatio: '16:9' },
      beats: [{
        id: 'b1',
        role: 'hook',
        durationSec: 4,
        layers: [{
          id: 'canvas-window',
          kind: 'text',
          text: 'LIFETIME_TOKEN',
          x: 50,
          y: 50,
          widthPct: 60,
          entrance: 'none',
          inSec: 1,
          outSec: 2,
        }],
      }],
    });
    const textAt = (timeSec: number) => {
      const record = createRecordingCanvasCtx();
      renderMotionDocSubframeToCtx({ ctx: record.ctx, doc, timeSec, width: 640, height: 360 });
      return record.texts.join(' ');
    };

    expect(textAt(0.999)).not.toContain('LIFETIME_TOKEN');
    expect(textAt(1)).toContain('LIFETIME_TOKEN');
    expect(textAt(1.999)).toContain('LIFETIME_TOKEN');
    expect(textAt(2)).not.toContain('LIFETIME_TOKEN');
  });

  it('rejects an empty, inverted, or beat-overflowing layer lifetime', () => {
    const parseBeat = (layer: Record<string, unknown>) => motionDocSchema.safeParse({
      title: 'Timing validation',
      beats: [{ id: 'b1', durationSec: 4, layers: [layer] }],
    });

    expect(parseBeat({ id: 'empty', kind: 'text', inSec: 2, outSec: 2 }).success).toBe(false);
    expect(parseBeat({ id: 'inverted', kind: 'text', inSec: 3, outSec: 2 }).success).toBe(false);
    expect(parseBeat({ id: 'overflow', kind: 'text', inSec: 1, outSec: 4.1 }).success).toBe(false);
    expect(parseBeat({ id: 'starts-too-late', kind: 'text', inSec: 4 }).success).toBe(false);
    expect(parseBeat({ id: 'valid', kind: 'text', inSec: 1, outSec: 3 }).success).toBe(true);
    // Existing documents without explicit lifetimes retain their legacy timing behavior.
    expect(parseBeat({ id: 'legacy-late', kind: 'text', delaySec: 5 }).success).toBe(true);
  });

  it('accepts explicit inSec/outSec on the high-level TextLayer authoring component', () => {
    const base = motionDocSchema.parse({ title: 'OpenUI timing', beats: [{ id: 'b1', durationSec: 4, layers: [] }] });
    const source = [
      'cfg = StageConfig("9:16", "2.5dSpatial", "warmPaper", "grid", "crosshairLedger", "geometricModern")',
      'l1 = TextLayer("Timed", "hero", 50, 40, 80, "center", 6, "primary", "none", 0.2, 800, "", "auto", "none", "fadeOut", 0.55, 1, 1, 3)',
      'b1 = Beat("hook", 4, [l1])',
      'root = MotionVideo("OpenUI timing", cfg, [b1])',
    ].join('\n');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: source, baseDoc: base });
    expect(compiled.ok, JSON.stringify(compiled.telemetry)).toBe(true);
    expect(compiled.doc?.beats[0].layers[0]).toMatchObject({ inSec: 1, outSec: 3 });
  });

  it('preserves explicit timing through canonical OpenUI authoring round-trips', () => {
    const doc = motionDocSchema.parse({
      title: 'OpenUI timing',
      beats: [{ id: 'b1', durationSec: 4, layers: [{ id: 'canonical-layer', kind: 'text', text: 'Timed', inSec: 0.75, outSec: 3.25 }] }],
    });
    const compiled = compileOpenUILangToDoc({ rawModelOutput: docToOpenUILang(doc), baseDoc: doc });
    expect(compiled.ok, JSON.stringify(compiled.telemetry)).toBe(true);
    expect(compiled.doc?.beats[0].layers[0].inSec).toBe(0.75);
    expect(compiled.doc?.beats[0].layers[0].outSec).toBe(3.25);
  });

  it('preserves explicit timing on JSON import and heals outSec to the beat boundary', () => {
    const imported = importProjectJson(JSON.stringify({
      title: 'Round-trip timing',
      beats: [{ id: 'b1', durationSec: 4, layers: [{ id: 'timed', kind: 'text', inSec: 1.25, outSec: 3.5 }] }],
    }));
    const layer = imported.doc.beats[0].layers[0];
    expect(layer.inSec).toBe(1.25);
    expect(layer.outSec).toBe(3.5);

    const healed = importProjectJson(JSON.stringify({
      title: 'Clamp timing',
      beats: [{ id: 'b1', durationSec: 4, layers: [{ id: 'timed', kind: 'text', inSec: 1, outSec: 4.1 }] }],
    }));
    expect(healed.doc.beats[0].layers[0].outSec).toBe(4);
  });

  it('schedules layer audio only inside an explicit lifetime', () => {
    const makeDoc = (outSec: number) => motionDocSchema.parse({
      title: 'Audio timing',
      audio: { sfxEnabled: true, autoLayerSfxEnabled: true },
      beats: [{
        id: 'b1',
        durationSec: 4,
        layers: [{ id: 'timed-card', kind: 'widget', widgetKind: 'ProcessFlow', delaySec: 0.2, inSec: 1, outSec }],
      }],
    });

    const events = compileMotionEvents(makeDoc(1.2)).filter((event) => event.layerId === 'timed-card');
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.t >= 1 && event.t < 1.2)).toBe(true);
    expect(compileMotionEvents(makeDoc(1.1)).filter((event) => event.layerId === 'timed-card')).toHaveLength(0);
  });

  it('propagates a rig anchor lifetime to every stamped 2D rig part and a 3D anchor', () => {
    const layers = buildRigLayers('b1', BUILTIN_RIGS[0], { inSec: 0.8, outSec: 2.4 });
    expect(layers.length).toBeGreaterThan(1);
    expect(layers.every((layer) => layer.inSec === 0.8 && layer.outSec === 2.4)).toBe(true);

    const glbStyle = buildRigLayers('b1', BUILTIN_RIGS[0], { dimension: '3d', inSec: 0.8, outSec: 2.4 });
    expect(glbStyle).toHaveLength(1);
    expect(glbStyle[0].inSec).toBe(0.8);
    expect(glbStyle[0].outSec).toBe(2.4);
  });

  it('materializes imported bare rig anchors without losing the lifetime', () => {
    const anchor = buildRigLayers('b1', BUILTIN_RIGS[0], { inSec: 0.8, outSec: 2.4 })[0];
    const imported = importProjectJson(JSON.stringify({
      title: 'Imported timed rig',
      beats: [{ id: 'b1', durationSec: 4, layers: [anchor] }],
    }));
    const rigLayers = imported.doc.beats[0].layers.filter((layer) => layer.groupId === anchor.groupId);
    expect(rigLayers.length).toBeGreaterThan(1);
    expect(rigLayers.every((layer) => layer.inSec === 0.8 && layer.outSec === 2.4)).toBe(true);
  });
});
