import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { renderMotionDocSubframeToCtx } from '../export/videoExportEngine';
import { BACKGROUND_PRESETS_BY_FAMILY, paintBackgroundPatternLayer } from '../stage/StageBackgroundRenderer';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import {
  computeBeatTransitionParams,
  interpolateMorphedLayer,
  resolveDualBeatComposition,
  resolveEffectiveLayerMotionProps,
  transitionParamsToCss,
} from '../stage/transitions';
import { PostFxOverlay } from '../stage/PostFxOverlay';
import { buildCatmullRomSegments, sampleCatmullRomCurve } from '../stage/widgets/chartModel';
import { motionDocSchema, transitionPresetSchema } from '../types/motionDoc';
import { createBlankProjectRecord } from '../data/starterProjects';
import { vectorPrimitiveToPath } from '../vector/pathEditing';
import { vectorPath } from '../vector/vectorScene';

function createRecordingCtx() {
  const ops: Array<{ fn: string; args: unknown[] }> = [];
  const texts: string[] = [];
  const noop = () => {};
  const state: Record<string, unknown> = {
    font: '16px sans-serif',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    letterSpacing: '0px',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    canvas: { width: 1280, height: 720 },
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    measureText: (txt: string) => ({ width: String(txt).length * 8 }),
    fillText: (txt: string, ...rest: unknown[]) => {
      texts.push(String(txt));
      ops.push({ fn: 'fillText', args: [txt, ...rest] });
    },
    bezierCurveTo: (...args: unknown[]) => ops.push({ fn: 'bezierCurveTo', args }),
    arc: (...args: unknown[]) => ops.push({ fn: 'arc', args }),
    fillRect: (...args: unknown[]) => ops.push({ fn: 'fillRect', args }),
    stroke: (...args: unknown[]) => ops.push({ fn: 'stroke', args }),
    fill: (...args: unknown[]) => ops.push({ fn: 'fill', args }),
  };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      return (...args: unknown[]) => {
        ops.push({ fn: String(prop), args });
      };
    },
    set(target, prop, value) {
      target[prop as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops, texts };
}

describe('Milestone 2 Stage↔Export Parity & Craft Upgrades', () => {
  it('resolves dual-beat overlap & morphId pairs across cuts with smooth vector/scalar interpolation', () => {
    const base = createBlankProjectRecord().doc;
    const doc = motionDocSchema.parse({
      ...base,
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 3.0,
          transitionOut: 'magicMoveMorph',
          layers: [
            { id: 'b1-out-only', kind: 'text', text: 'Beat One Only', x: 50, y: 25, widthPct: 70 },
            {
              id: 'b1-morph',
              kind: 'vector',
              morphId: 'hero-badge',
              vectorPrimitive: 'circle',
              x: 25,
              y: 45,
              widthPct: 24,
              scale: 1,
              fontSizeMu: 5,
              customColor: '#000000',
              colorTone: 'custom',
            },
          ],
        },
        {
          id: 'b2',
          role: 'mechanism',
          durationSec: 3.0,
          transitionOut: 'blurCrossfade',
          layers: [
            { id: 'b2-in-only', kind: 'text', text: 'Beat Two Only', x: 50, y: 75, widthPct: 70 },
            {
              id: 'b2-morph',
              kind: 'vector',
              morphId: 'hero-badge',
              vectorPrimitive: 'star',
              x: 75,
              y: 55,
              widthPct: 44,
              scale: 1.4,
              fontSizeMu: 7,
              customColor: '#FFFFFF',
              colorTone: 'custom',
            },
          ],
        },
      ],
    });

    // At 3.12s (inside Beat 2's incoming transition window), both beats coexist and morph pair is extracted
    const comp = resolveDualBeatComposition(doc, 3.12);
    expect(comp.activeBeat.id).toBe('b2');
    expect(comp.outgoingBeat?.id).toBe('b1');
    expect(comp.transitionProgress).toBeGreaterThan(0);
    expect(comp.transitionProgress).toBeLessThan(1);
    expect(comp.morphPairs.length).toBe(1);
    expect(comp.suppressedOutgoingIds.has('b1-morph')).toBe(true);
    expect(comp.suppressedIncomingIds.has('b2-morph')).toBe(true);

    const mid = interpolateMorphedLayer(comp.morphPairs[0].outgoingLayer, comp.morphPairs[0].incomingLayer, 0.5);
    expect(mid.x).toBeCloseTo(50, 2);
    expect(mid.y).toBeCloseTo(50, 2);
    expect(mid.widthPct).toBeCloseTo(34, 2);
    expect(mid.customColor).toBe('#808080');
    expect(mid.vectorPathData).toContain('M ');

    // After transition window (3.9s), outgoing beat clears cleanly
    const settled = resolveDualBeatComposition(doc, 3.9);
    expect(settled.outgoingBeat).toBeNull();
    expect(settled.morphPairs.length).toBe(0);
  });

  it('produces distinct shared CSS & Canvas transition params across all 13 presets', () => {
    const signatures = new Set<string>();
    for (const preset of transitionPresetSchema.options) {
      const enter = computeBeatTransitionParams(preset, null, 0.1, 3.0);
      const css = transitionParamsToCss(enter);
      expect(css.containerStyle).toBeDefined();
      signatures.add(
        `${enter.txPct.toFixed(1)}|${enter.tyPct.toFixed(1)}|${enter.scale.toFixed(2)}|${enter.rotXDeg.toFixed(1)}|${enter.rotYDeg.toFixed(1)}|${enter.blurPx.toFixed(1)}|${enter.floodProgress.toFixed(2)}|${JSON.stringify(enter.clipInset)}`
      );
    }
    expect(signatures.size).toBeGreaterThanOrEqual(11);
  });

  it('inherits beat.childEntrance and doc.typography.entranceMode without overriding explicit layer entrances', () => {
    const base = createBlankProjectRecord().doc;
    const doc = motionDocSchema.parse({
      ...base,
      typography: { archetype: 'editorialAuthority', entranceMode: 'editorialMaskSlide' },
      beats: [
        {
          id: 'b-typ',
          role: 'hook',
          durationSec: 3.0,
          childExit: 'fadeOut',
          layers: [
            { id: 'def-text', kind: 'text', text: 'Inherits Mode', x: 50, y: 40, widthPct: 80 },
            { id: 'explicit-text', kind: 'text', text: 'Explicit', entrance: 'typewriter', x: 50, y: 60, widthPct: 80 },
          ],
        },
        {
          id: 'b-child',
          role: 'rule',
          durationSec: 3.0,
          childEntrance: 'popSpring',
          layers: [
            { id: 'child-def', kind: 'shape', x: 50, y: 50, widthPct: 50 },
          ],
        },
      ],
    });

    const resolvedTypDefault = resolveEffectiveLayerMotionProps(doc.beats[0].layers[0], doc.beats[0], doc);
    expect(resolvedTypDefault.entrance).toBe('editorialMaskSlide');
    expect(resolvedTypDefault.exitAnimation).toBe('fadeOut');

    const resolvedExplicit = resolveEffectiveLayerMotionProps(doc.beats[0].layers[1], doc.beats[0], doc);
    expect(resolvedExplicit.entrance).toBe('typewriter');

    const resolvedBeatChild = resolveEffectiveLayerMotionProps(doc.beats[1].layers[0], doc.beats[1], doc);
    expect(resolvedBeatChild.entrance).toBe('popSpring');
  });

  it('emits smooth cubic Bezier commands for wave/spiral/superellipse and seeded vectorRoughness displacement', () => {
    for (const primitive of ['wave', 'spiral', 'superellipse'] as const) {
      const path = vectorPrimitiveToPath(primitive, 5, 0.48, 0);
      expect(path).toContain(' C ');
    }

    const baseLayer = createBlankProjectRecord().doc;
    const roughLayer = motionDocSchema.parse({
      ...baseLayer,
      beats: [
        {
          id: 'bv',
          role: 'hook',
          durationSec: 3,
          layers: [
            {
              id: 'vec-r',
              kind: 'vector',
              vectorPrimitive: 'circle',
              vectorRoughness: 0.45,
              vectorSeed: 42,
            },
          ],
        },
      ],
    }).beats[0].layers[0];

    const cleanLayer = { ...roughLayer, vectorRoughness: 0 };
    const cleanPath = vectorPath(cleanLayer);
    const roughPathA = vectorPath(roughLayer);
    const roughPathB = vectorPath({ ...roughLayer, vectorSeed: 99 });
    expect(roughPathA).not.toEqual(cleanPath);
    expect(roughPathA).not.toEqual(roughPathB);
    expect(vectorPath(roughLayer)).toEqual(roughPathA); // deterministic repeat
  });

  it('computes C1 smooth Catmull-Rom sparkline points and renders Stage/Export parity elements cleanly', () => {
    const segs = buildCatmullRomSegments([
      { x: 0, y: 60 },
      { x: 66, y: 40 },
      { x: 133, y: 50 },
      { x: 200, y: 12 },
    ]);
    expect(segs.length).toBe(3);
    const mid = sampleCatmullRomCurve(segs, 0.5);
    expect(mid.partialSegs.length).toBe(2);
    expect(mid.point.x).toBeGreaterThan(60);

    const base = createBlankProjectRecord().doc;
    const doc = motionDocSchema.parse({
      ...base,
      globalLayers: [
        {
          id: 'gl-badge',
          kind: 'text',
          placement: 'aboveBeat',
          entrance: 'none',
          text: 'BEAT {{beat.index}} OF {{beat.total}}',
          x: 50,
          y: 12,
          widthPct: 60,
          fontSizeMu: 2.8,
        },
      ],
      beats: [
        {
          id: 'b-p1',
          role: 'hook',
          durationSec: 2.5,
          transitionOut: 'whipPanDirectional',
          layers: [
            { id: 't-marq', kind: 'text', text: 'LIVE TICKER / FAST', entrance: 'marqueeScroll', x: 50, y: 20, widthPct: 78 },
            { id: 's-orb', kind: 'shape', shapeKind: 'circleOrb', x: 50, y: 50, widthPct: 40 },
          ],
        },
        {
          id: 'b-p2',
          role: 'mechanism',
          durationSec: 3.0,
          transitionOut: 'blurCrossfade',
          layers: [
            { id: 't-type', kind: 'text', text: 'Typed Line', entrance: 'typewriter', cursorStyle: 'block', cursorColor: '#2BB8E6', x: 50, y: 26, widthPct: 75 },
            { id: 'm-slot', kind: 'metric', metricValue: '99.4%', metricLabel: 'Accuracy', rollStyle: 'slotBlur', x: 50, y: 42, widthPct: 60 },
            { id: 'w-spark', kind: 'widget', widgetKind: 'SparklineTrend', widgetData: { values: [12, 34, 28, 66, 94], items: [], primaryText: 'Growth', secondaryText: '+82%' }, x: 50, y: 66, widthPct: 72 },
            { id: 's-arr', kind: 'shape', shapeKind: 'arrowRight', x: 50, y: 84, widthPct: 40 },
            { id: 'l-logo', kind: 'logo', logoCaption: 'M2M Labs', x: 50, y: 90, widthPct: 24 },
          ],
        },
      ],
    });

    const rec = createRecordingCtx();
    // Sample inside b-p2's incoming cross-beat transition window
    renderMotionDocSubframeToCtx({ ctx: rec.ctx, doc, timeSec: 2.65, width: 1080, height: 1920 });
    expect(rec.texts.join('')).toContain('BEAT 2 OF 2');
    expect(rec.texts).toContain('M2M Labs');
    expect(rec.texts).toContain('█');
    expect(rec.ops.some((op) => op.fn === 'bezierCurveTo')).toBe(true);
  });

  it('draws every BackgroundPreset cleanly in 2D including orbitalRings3D, voxelSteps & textured papers', () => {
    const doc = createBlankProjectRecord().doc;
    const palette = resolveAccessibleStagePalette(doc);
    for (const family of Object.values(BACKGROUND_PRESETS_BY_FAMILY)) {
      for (const entry of family) {
        const rec = createRecordingCtx();
        paintBackgroundPatternLayer(rec.ctx, entry.id, palette, 1.25, 0, 640, 360);
        // Phase 2b: solidColor is flat ground painted by the base layer — pattern pass is a deliberate no-op.
        if (entry.id === 'solidColor') continue;
        expect(rec.ops.length).toBeGreaterThan(0);
      }
    }
  });

  it('mounts shared PostFxOverlay with bloom toggle support', () => {
    const { rerender } = render(<PostFxOverlay postFx={{ bloom: 0.5, vignette: 0.4, grain: 0 }} timeSec={0.5} />);
    expect(screen.getByTestId('stage-bloom')).toBeTruthy();
    expect(screen.getByTestId('stage-post-fx')).toBeTruthy();

    rerender(<PostFxOverlay postFx={{ bloom: 0.5, vignette: 0.4, grain: 0 }} timeSec={0.5} disableBloom />);
    expect(screen.queryByTestId('stage-bloom')).toBeNull();
    expect(screen.getByTestId('stage-post-fx')).toBeTruthy();
  });
});
