import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import * as THREE from 'three';
import { renderMotionDocSubframeToCtx } from '../export/videoExportEngine';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import { PassiveStageLayerView } from '../stage/StageViewport';
import { applyStudioEdit } from '../ai/studioEdits';
import {
  motionDocSchema,
  stageLayerSchema,
  normalizeMotionDoc,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import {
  buildProceduralForegroundGroup,
  proceduralForegroundSignature,
} from '../stage/three/proceduralForeground3d';
import { buildExtrudeGeometry } from '../stage/three/proceduralGeometry3d';
import { textToSvgPath, type Text3dSpec } from '../stage/three/text3d';
import { computeStage3dBaseScale, ORBIT_RADIUS } from '../stage/three/sceneRig3d';
import {
  foregroundSplitZ,
  hasVolumetric3dBeat,
  layerIn3dPass,
  model3dRenderPlane,
  wantsThreePassCanvas,
} from '../stage/three/renderPlanes3d';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import { vectorDash } from '../vector/vectorRendering';
import { revealEnvelopeProgress, revealEffectActive } from '../stage/revealOverlayPaint';
import { expandRigAnchors } from '../export/projectJson';

/**
 * v0.12.13 closeout gates — every gate runs against a FRESH raw import of the
 * torture fixture (JSON → Zod → normalizeMotionDoc), never a cached doc.
 *
 * G1 Text3D visibility · G2 thingInstance framing/albedo · G3 thermalDiffusion
 * settle + boxStyle · G4 vectorTrim + motionModifiers · G5 trackMatte coverage ·
 * G6 fresh-import hygiene · Part 2 (ikTargets / nested autoLayout heightScale /
 * fixture-settings parity).
 */

const FIXTURE = 'src/__tests__/fixtures/m2m-v01213-ultra-torture-test-9x16.json';

function loadFixture(): MotionDoc {
  const raw = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  return normalizeMotionDoc(motionDocSchema.parse(raw));
}

function findLayer(doc: MotionDoc, id: string): { beat: MotionDoc['beats'][number]; layer: StageLayer } {
  for (const beat of doc.beats) {
    const layer = beat.layers.find((candidate) => candidate.id === id);
    if (layer) return { beat, layer };
  }
  throw new Error(`fixture layer ${id} not found`);
}

function beatStartSec(doc: MotionDoc, beatId: string): number {
  let offset = 0;
  for (const beat of doc.beats) {
    if (beat.id === beatId) return offset;
    offset += beat.durationSec;
  }
  throw new Error(`beat ${beatId} not found`);
}

/* ------------------------------------------------------------------ */
/* Recording 2D context (export call-level assertions, no rasterizer)  */
/* ------------------------------------------------------------------ */

interface StrokeCall { style: string; width: number; alpha: number }

function recordingContext() {
  const texts: Array<{ text: string }> = [];
  const roundRects: Array<{ color: string; alpha: number }> = [];
  const fills: Array<{ style: string; alpha: number }> = [];
  const strokes: StrokeCall[] = [];
  let depth = 0;
  let underflow = 0;
  const state: Record<string, unknown> = {
    canvas: { width: 640, height: 1138 },
    font: '16px sans-serif',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    letterSpacing: '0px',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
  };
  const stack: Array<Record<string, unknown>> = [];
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === 'save') return () => { depth++; stack.push({ ...target }); };
      if (prop === 'restore') return () => { if (!stack.length) { underflow++; return; } depth--; Object.assign(target, stack.pop()); };
      if (prop === 'stroke') return () => {
        const value = target.strokeStyle;
        const style = typeof value === 'object' && value && 'addColorStop' in (value as { addColorStop?: unknown })
          ? `gradient:${((value as { stops?: string[] }).stops ?? []).join('|')}`
          : String(value);
        strokes.push({ style, width: Number(target.lineWidth), alpha: Number(target.globalAlpha) });
      };
      if (prop === 'fill') return () => { fills.push({ style: String(target.fillStyle), alpha: Number(target.globalAlpha) }); };
      if (prop === 'roundRect' || prop === 'fillRect') {
        return () => { roundRects.push({ color: String(target.fillStyle), alpha: Number(target.globalAlpha) }); };
      }
      if (prop === 'fillText') return (text: string) => { texts.push({ text }); };
      if (prop === 'measureText') return (text: string) => {
        const size = Number(String(target.font).match(/(\d+(?:\.\d+)?)px/)?.[1] ?? 16);
        return { width: String(text).length * size * 0.6 };
      };
      if (prop === 'getImageData') return (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) });
      if (prop === 'createImageData') return (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) });
      if (prop === 'putImageData' || prop === 'drawImage' || prop === 'translate' || prop === 'transform' || prop === 'scale' || prop === 'rotate' || prop === 'arc' || prop === 'beginPath' || prop === 'moveTo' || prop === 'lineTo' || prop === 'closePath' || prop === 'clip' || prop === 'rect') return () => {};
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => {
          const gradient: { stops: string[]; addColorStop: (offset: number, color: string) => void } = { stops: [], addColorStop: (_o, color) => { gradient.stops.push(String(color)); } };
          return gradient;
        };
      }
      if (prop in target) return target[prop as string];
      return () => {};
    },
    set(target, prop, value) { target[prop as string] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, roundRects, fills, strokes, depth: () => depth, underflow: () => underflow };
}

function renderExportFrame(doc: MotionDoc, beatId: string, localSec: number) {
  const rec = recordingContext();
  renderMotionDocSubframeToCtx({
    ctx: rec.ctx,
    doc,
    timeSec: beatStartSec(doc, beatId) + localSec,
    width: 640,
    height: 1138,
    skipBackground: true,
  });
  return rec;
}

function stageMarkup(doc: MotionDoc, layerId: string, localTimeSec: number, isPlaying = true) {
  const { beat, layer } = findLayer(doc, layerId);
  const palette = resolveAccessibleStagePalette(doc, beat);
  return renderToStaticMarkup(
    createElement(PassiveStageLayerView, {
      layer,
      beat,
      doc,
      siblings: beat.layers,
      palette,
      mu: 3.6,
      localTimeSec,
      localProgress: localTimeSec / beat.durationSec,
      isPlaying,
      audioLevel: 0,
    })
  );
}

/** Decode the Stage CSS mask data URL back into its SVG source. */
function maskSvg(markup: string): string {
  const match = markup.match(/mask-image:url\(&quot;data:image\/svg\+xml,([^&]+)&quot;\)/);
  expect(match, 'stage markup must carry a track-matte mask').toBeTruthy();
  return decodeURIComponent(match![1]);
}

/** The nested source <svg> placement inside the 200×200 content-box mask space. */
function maskSourceRect(svg: string): { x: number; y: number; width: number; height: number } {
  const match = svg.match(/<svg x="(-?[\d.]+)" y="(-?[\d.]+)" width="(-?[\d.]+)" height="(-?[\d.]+)"/);
  expect(match, 'mask must place the matte source rect').toBeTruthy();
  return { x: Number(match![1]), y: Number(match![2]), width: Number(match![3]), height: Number(match![4]) };
}

/* ------------------------------------------------------------------ */
/* G1 — synthetic glyph raster (frame-0 font / vertex-budget repro)    */
/* ------------------------------------------------------------------ */

/**
 * Mock 2d context that paints deterministic blocky "glyphs" into an alpha
 * buffer — enough boundary pixels that the un-decimated trace blows the
 * extrusion vertex budget (the v0.12.13 Bug 1 root cause).
 */
function installGlyphRaster(paintWhen: (font: string) => boolean) {
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const canvas = this;
    let pixels: Uint8ClampedArray | null = null;
    let fontStr = '16px sans-serif';
    const ensure = (): Uint8ClampedArray => {
      const w = Math.max(1, canvas.width);
      const h = Math.max(1, canvas.height);
      if (!pixels || pixels.length !== w * h * 4) pixels = new Uint8ClampedArray(w * h * 4);
      return pixels;
    };
    const ctx = {
      get font() { return fontStr; },
      set font(value: string) { fontStr = String(value); },
      fillStyle: '#000000',
      textBaseline: 'alphabetic',
      letterSpacing: '0px',
      globalAlpha: 1,
      clearRect: () => { ensure().fill(0); },
      fillText: (text: string, x: number, y: number) => {
        if (!paintWhen(fontStr)) return;
        const w = Math.max(1, canvas.width);
        const h = Math.max(1, canvas.height);
        const buffer = ensure();
        const count = Math.max(1, Math.min(text.length, 8));
        const gap = 10;
        const glyphW = Math.max(24, Math.floor((w - x - gap * (count + 1)) / count));
        const glyphH = Math.max(30, Math.floor(h * 0.55));
        for (let i = 0; i < count; i++) {
          const gx = Math.round(x + gap + i * (glyphW + gap));
          const gy = Math.round(y - glyphH);
          for (let yy = gy; yy < gy + glyphH; yy++) {
            if (yy < 0 || yy >= h) continue;
            for (let xx = gx; xx < gx + glyphW; xx++) {
              if (xx < 0 || xx >= w) continue;
              buffer[(yy * w + xx) * 4 + 3] = 255;
            }
          }
        }
      },
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const source = ensure();
        const w = Math.max(1, canvas.width);
        const out = new Uint8ClampedArray(Math.max(0, width) * Math.max(0, height) * 4);
        for (let row = 0; row < height; row++) {
          for (let col = 0; col < width; col++) {
            const from = (row * w + col) * 4;
            const to = (row * width + col) * 4;
            if (from + 3 < source.length && to + 3 < out.length) {
              out[to] = source[from];
              out[to + 1] = source[from + 1];
              out[to + 2] = source[from + 2];
              out[to + 3] = source[from + 3];
            }
          }
        }
        return { data: out };
      },
    };
    return ctx as unknown as CanvasRenderingContext2D;
  });
  return spy;
}

const TEXT3D_SPEC: Text3dSpec = { text: 'SPLIT-Z', fontFamily: '"Space Grotesk", sans-serif', fontSize: 130, fontWeight: 800 };

describe('G1 · Text3D renders real geometry at Frame 0 (never an empty Group)', () => {
  it('reproduces the raw vertex-budget explosion and recovers via contour decimation', () => {
    const spy = installGlyphRaster(() => true);
    try {
      const fullTrace = textToSvgPath(TEXT3D_SPEC, 0);
      expect(fullTrace, 'synthetic glyph raster must trace').toBeTruthy();
      // Root cause (v0.12.13 Bug 1): the un-decimated trace cannot extrude
      // inside the 60k vertex budget — this is what left an empty Group.
      expect(() => buildExtrudeGeometry(fullTrace!, 0.25, 32)).toThrow(/vertices|the limit is/i);
    } finally {
      spy.mockImplementation(() => null);
    }
  });

  it('builds a non-empty Text3D group with meshes and a fit-sized box', () => {
    const spy = installGlyphRaster(() => true);
    try {
      const layer = stageLayerSchema.parse({
        id: 'text3d-gate', kind: 'model3d', assembly3d: 'Text3D',
        text3dString: 'SPLIT-Z', text3dFontFamily: 'Space Grotesk', text3dFontSize: 130, fontWeight: 800,
        x: 50, y: 79, z: 26, widthPct: 58, entrance: 'scaleSnapLock',
      });
      const group = buildProceduralForegroundGroup(layer);
      expect(group.userData.geometryError, String(group.userData.geometryError)).toBeUndefined();
      let meshCount = 0;
      group.traverse((object) => { if ((object as THREE.Mesh).isMesh) meshCount++; });
      expect(meshCount).toBeGreaterThan(0);
      const box = new THREE.Box3().setFromObject(group);
      expect(box.isEmpty()).toBe(false);
      const size = box.getSize(new THREE.Vector3());
      const longest = Math.max(size.x, size.y, size.z);
      expect(longest).toBeCloseTo(1.6, 3); // fitGeometryToUnitBox target
      expect([size.x, size.y, size.z].every(Number.isFinite)).toBe(true);
    } finally {
      spy.mockImplementation(() => null);
    }
  });

  it('falls back to a generic face when the authored webfont paints nothing', () => {
    // Only generic faces paint: the authored family is still loading (FOIT).
    const spy = installGlyphRaster((font) => font.includes('sans-serif') || font.includes('monospace'));
    try {
      const outline = textToSvgPath({ ...TEXT3D_SPEC, fontFamily: '"Not Loaded Yet", serif' });
      expect(outline, 'fallback face must yield a real outline instead of an empty Group').toBeTruthy();
      expect(outline).toMatch(/M -?\d/);
    } finally {
      spy.mockImplementation(() => null);
    }
  });

  it('invalidates the Stage/export layer-cache signature when the webfont finishes loading', () => {
    const layer = stageLayerSchema.parse({
      id: 'text3d-sig', kind: 'model3d', assembly3d: 'Text3D',
      text3dString: 'SPLIT-Z', text3dFontFamily: 'Space Grotesk', text3dFontSize: 130, fontWeight: 800,
      x: 50, y: 50, widthPct: 58,
    });
    const doc = globalThis.document as unknown as { fonts?: { check: (font: string) => boolean } };
    const original = doc.fonts;
    try {
      doc.fonts = { check: () => false };
      const pending = proceduralForegroundSignature(layer);
      doc.fonts = { check: () => true };
      const ready = proceduralForegroundSignature(layer);
      expect(ready).not.toBe(pending);
      // Non-Text3D layers never depend on font readiness (no cache churn).
      doc.fonts = { check: () => false };
      const otherPending = proceduralForegroundSignature({ ...layer, assembly3d: 'Extrude3D', geometryPathData: 'M0 0 L10 0 L10 10 Z' });
      doc.fonts = { check: () => true };
      const otherReady = proceduralForegroundSignature({ ...layer, assembly3d: 'Extrude3D', geometryPathData: 'M0 0 L10 0 L10 10 Z' });
      expect(otherReady).toBe(otherPending);
    } finally {
      if (original === undefined) delete doc.fonts;
      else doc.fonts = original;
    }
  });

  it('routes the fixture Text3D layer to the above2d pass without an explicit renderPlane', () => {
    const doc = loadFixture();
    const { beat, layer } = findLayer(doc, 'b6-text3d');
    expect(layer.renderPlane).toBeUndefined();
    const split = foregroundSplitZ(doc, beat);
    expect(split).toBe(15);
    expect(model3dRenderPlane(layer, split)).toBe('above2d');
    expect(layerIn3dPass(layer, 'above2d', split)).toBe(true);
    expect(layerIn3dPass(layer, 'behind2d', split)).toBe(false);
    // z below the split still falls behind (implicit routing, both directions)
    expect(model3dRenderPlane({ renderPlane: undefined, z: 6 }, split)).toBe('behind2d');
    // explicit renderPlane always wins
    expect(model3dRenderPlane({ renderPlane: 'behind2d', z: 99 }, split)).toBe('behind2d');
  });
});

/* ------------------------------------------------------------------ */
/* G2 — dual radial thingInstance framing + obsidian vs cyan albedo    */
/* ------------------------------------------------------------------ */

/** Vertical-fov frustum the 3D stage/export share (fov 38, orbit radius 8.5). */
function screenFillRatio(sizeX: number, widthPct: number, layerScale: number, aspect: number): number {
  const halfH = Math.tan((38 * Math.PI) / 360) * ORBIT_RADIUS;
  const halfW = halfH * aspect;
  const base = computeStage3dBaseScale(widthPct, layerScale, aspect);
  return (sizeX * base) / (2 * halfW);
}

function rgbNear(data: Uint8ClampedArray, offset: number, rgb: [number, number, number], tolerance = 6): boolean {
  return Math.abs(data[offset] - rgb[0]) <= tolerance
    && Math.abs(data[offset + 1] - rgb[1]) <= tolerance
    && Math.abs(data[offset + 2] - rgb[2]) <= tolerance;
}

describe('G2 · thingInstance framing and slot albedo (obsidian vs cyan)', () => {
  it('both radial Sheet3D instances fill their authored widthPct without collapsing to a speck', () => {
    const doc = loadFixture();
    const aspect = 9 / 16;
    for (const id of ['b9-thing-a', 'b9-thing-b']) {
      const { layer } = findLayer(doc, id);
      const group = buildProceduralForegroundGroup(layer);
      expect(group.userData.geometryError, String(group.userData.geometryError)).toBeUndefined();
      const box = new THREE.Box3().setFromObject(group);
      expect(box.isEmpty()).toBe(false);
      const size = box.getSize(new THREE.Vector3());
      expect([size.x, size.y, size.z].every(Number.isFinite), `${id} union box must be finite`).toBe(true);
      // Union Box3 normalisation: the longest axis is fit-sized — no viewBox /
      // pivot inflation, no collapsed speck.
      expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(1.6, 3);
      // Framing: a substantial fraction of the authored widthPct survives the
      // stage base scale (the historic speck collapse measured ~0.05).
      const fill = screenFillRatio(size.x, layer.widthPct, layer.scale, aspect);
      expect(fill / (layer.widthPct / 100), `${id} screen fill vs authored widthPct`).toBeGreaterThanOrEqual(0.3);
      let meshes = 0;
      group.traverse((object) => { if ((object as THREE.Mesh).isMesh) meshes++; });
      expect(meshes, `${id} must build the full radial assembly`).toBeGreaterThanOrEqual(3);
    }
  });

  it('carries each instance slot colour into the core albedo and the fin scale pattern', () => {
    const doc = loadFixture();
    const slots: Record<string, { core: [number, number, number]; blade: [number, number, number] }> = {
      'b9-thing-a': { core: [244, 241, 234], blade: [9, 10, 13] },   // #F4F1EA / #090A0D
      'b9-thing-b': { core: [9, 10, 13], blade: [56, 189, 248] },    // #090A0D / #38BDF8
    };
    const averages: Record<string, [number, number, number]> = {};
    for (const [id, expect_] of Object.entries(slots)) {
      const { layer } = findLayer(doc, id);
      const group = buildProceduralForegroundGroup(layer);
      let coreColor: string | null = null;
      let finTexture: THREE.DataTexture | null = null;
      group.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (material.map && material.map.image && (material.map.image as { data?: Uint8ClampedArray }).data) {
          finTexture = material.map as THREE.DataTexture;
        } else if (!coreColor) {
          coreColor = `#${material.color.getHexString()}`;
        }
      });
      const expectedCore = `#${expect_.core.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      expect(coreColor, `${id} core albedo`).toBe(expectedCore);
      expect(finTexture, `${id} fin must keep its procedural scale pattern`).toBeTruthy();
      const data = (finTexture as unknown as THREE.DataTexture).image.data as Uint8ClampedArray;
      let slotHits = 0;
      let samples = 0;
      let sumR = 0, sumG = 0, sumB = 0;
      for (let i = 0; i + 3 < data.length; i += 4 * 37) { // deterministic stride
        samples++;
        sumR += data[i]; sumG += data[i + 1]; sumB += data[i + 2];
        if (rgbNear(data, i, expect_.blade)) slotHits++;
      }
      expect(samples).toBeGreaterThan(100);
      expect(slotHits, `${id} blade slot colour must reach the fin texture`).toBeGreaterThan(0);
      averages[id] = [sumR / samples, sumG / samples, sumB / samples];
    }
    // Obsidian vs cyan: the two fins must not average out to the same wash.
    const [ar, ag, ab] = averages['b9-thing-a'];
    const [br, bg, bb] = averages['b9-thing-b'];
    expect(ar + ag + ab, 'obsidian fin must read dark').toBeLessThan(br + bg + bb);
    expect(bb - br, 'cyan fin must read cyan').toBeGreaterThan(40);
  });
});

/* ------------------------------------------------------------------ */
/* G3 — thermalDiffusion settles; boxStyle fill + border keep painting */
/* ------------------------------------------------------------------ */

describe('G3 · thermalDiffusion reveal window + boxStyle composite', () => {
  it('export paints the box fill and border while the effect is active and after it settles', () => {
    const doc = loadFixture();
    const early = renderExportFrame(doc, 'beat-3', 0.7);   // inside entrance window
    const late = renderExportFrame(doc, 'beat-3', 3.7);    // 80%+ of the beat
    for (const [label, rec] of [['early', early], ['late', late]] as const) {
      expect(rec.roundRects.some((r) => r.color.toUpperCase() === '#13161E'), `${label} boxStyle fill`).toBe(true);
      expect(rec.strokes.some((s) => s.style.toUpperCase() === '#FF4D24' && s.width > 0), `${label} boxStyle border`).toBe(true);
    }
    const thermalDots = (rec: ReturnType<typeof renderExportFrame>) =>
      rec.fills.filter((f) => /^rgb\(\d+,\d+,\d+\)$/.test(f.style)).length;
    expect(thermalDots(early), 'diffusion dots must paint inside the window').toBeGreaterThan(0);
    expect(thermalDots(late), 'diffusion must settle to 0 past inSec + entranceDurationSec').toBe(0);
  });

  it('Stage DOM keeps the box and drops the overlay at the same stops', () => {
    const doc = loadFixture();
    const early = stageMarkup(doc, 'b3-thermal', 0.7);
    const late = stageMarkup(doc, 'b3-thermal', 3.7);
    expect(early).toContain('#13161E');
    expect(late).toContain('#13161E');
    expect(early, 'Stage must show the diffusion overlay early').toContain('<circle');
    expect(late, 'Stage overlay must be gone once settled').not.toContain('<circle');
    expect(late, 'settled card must not be clipped or scaled away').toContain('scale(1.000)');
  });

  it('the envelope starts at the canonical layerStartSec (inSec wins over delaySec)', () => {
    // v0.12.13 Bug 3: delaySec + inSec used to push the diffusion window past
    // the entrance, so the dots outlived the settled card.
    const both = { delaySec: 0.5, inSec: 0.42, entranceDurationSec: 0.55 };
    expect(revealEnvelopeProgress(both, 0.41)).toBe(0);
    expect(revealEnvelopeProgress(both, 0.42)).toBeCloseTo(0, 6);
    expect(revealEnvelopeProgress(both, 0.96)).toBeLessThan(1);
    expect(revealEnvelopeProgress(both, 0.97)).toBe(1);
    expect(revealEnvelopeProgress(both, 3.7)).toBe(1);
    expect(revealEffectActive({ ...both, revealEffect: 'thermalDiffusion' }, 3.7)).toBe(false);
    expect(revealEffectActive({ ...both, revealEffect: 'thermalDiffusion' }, 0.7)).toBe(true);
    // delay-only authors keep their legacy start
    const delayOnly = { delaySec: 0.5, inSec: undefined, entranceDurationSec: 0.55 };
    expect(revealEnvelopeProgress(delayOnly as never, 0.6)).toBeCloseTo(0.1818, 3);
    expect(revealEnvelopeProgress(delayOnly as never, 1.2)).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* G4 — vectorTrimAnimated + motionModifiers                          */
/* ------------------------------------------------------------------ */

describe('G4 · vectorTrim + motionModifiers never erase the stroke', () => {
  it('pulse/spin/oscillate modulate around the authored base pose', () => {
    const doc = loadFixture();
    const { beat, layer } = findLayer(doc, 'b10-emblem');
    for (const timeSec of [0, 0.08, 0.74, 1.4, 2.2, 3, 4.4]) {
      const evaluated = evaluateMotionLayer(layer, timeSec, [...beat.layers], new Set(), 9 / 16, 0, beat);
      // pulse amplitude 0.08: additive around base scale 1 — never replaced by 0.08
      expect(evaluated.scale, `scale at ${timeSec}`).toBeGreaterThanOrEqual(0.99);
      expect(evaluated.scale, `scale at ${timeSec}`).toBeLessThanOrEqual(1.09);
      // oscillate amplitude 1.8 on y: stays near the authored 30%
      expect(evaluated.y, `y at ${timeSec}`).toBeGreaterThan(30 - 1.85);
      expect(evaluated.y, `y at ${timeSec}`).toBeLessThan(30 + 1.85);
      // spin stays finite and bounded — no NaN, no runaway
      expect(Number.isFinite(evaluated.rotationDeg), `rotation at ${timeSec}`).toBe(true);
      expect(Math.abs(evaluated.rotationDeg!)).toBeLessThanOrEqual(360);
      // no opacity modifier authored: opacity must stay at the authored 1
      expect(evaluated.opacity, `opacity at ${timeSec}`).toBe(1);
    }
  });

  it('draws the full path once vectorTrimEnd reaches 1 (and nothing before it starts)', () => {
    const doc = loadFixture();
    const { beat, layer } = findLayer(doc, 'b10-emblem');
    const full = evaluateMotionLayer(layer, 2.2, [...beat.layers], new Set(), 9 / 16, 0, beat);
    expect(full.vectorTrimEnd).toBe(1);
    const dash = vectorDash(full, 0.48);
    const visible = dash.array.filter((_, index) => index % 2 === 0).reduce((sum, value) => sum + value, 0);
    const total = dash.array.reduce((sum, value) => sum + value, 0);
    expect(visible).toBeGreaterThanOrEqual(Math.max(0, total - 2e-5));
    expect(visible).toBeGreaterThan(0);
    // trim at 0: the stroke is fully hidden, not partially leaked
    const start = evaluateMotionLayer(layer, 0.0, [...beat.layers], new Set(), 9 / 16, 0, beat);
    expect(start.vectorTrimEnd).toBe(0);
    const hidden = vectorDash(start, 0);
    const hiddenVisible = hidden.array.filter((_, index) => index % 2 === 0).reduce((sum, value) => sum + value, 0);
    expect(hiddenVisible).toBeLessThan(1e-3);
  });

  it('export strokes the emblem with its authored gradient colour at the settled stop', () => {
    const doc = loadFixture();
    const rec = renderExportFrame(doc, 'beat-10', 2.2);
    // The emblem strokes in its authored lead colour (#FF4D24 — first stop of
    // the OKLab linearGradient), only while the path is trimmed in.
    const emblemStroke = rec.strokes.find((s) => s.style.toUpperCase().includes('#FF4D24') && !s.style.toUpperCase().includes('66'));
    expect(emblemStroke, `emblem gradient stroke must be painted (strokes=${JSON.stringify(rec.strokes.map((s) => s.style))})`).toBeTruthy();
    expect(emblemStroke!.width).toBeGreaterThan(0);
    expect(emblemStroke!.alpha).toBeGreaterThan(0);
    expect(rec.depth()).toBe(0);
    expect(rec.underflow()).toBe(0);
  });

  it('Stage keeps the emblem on-canvas at its modulated pose', () => {
    const doc = loadFixture();
    const markup = stageMarkup(doc, 'b10-emblem', 2.2);
    const scale = Number(markup.match(/scale\(([\d.]+)\)/)?.[1] ?? Number.NaN);
    const top = Number(markup.match(/top:([\d.]+)%/)?.[1] ?? Number.NaN);
    expect(Number.isFinite(scale)).toBe(true);
    expect(scale).toBeGreaterThan(0.9);           // never replaced by the 0.08 amplitude
    expect(scale).toBeLessThan(1.2);
    expect(Number.isFinite(top)).toBe(true);
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(100);
    expect(markup).toContain('opacity:1');
  });
});

/* ------------------------------------------------------------------ */
/* G5 — trackMatte: leading glyph covered, nothing leaks the pill      */
/* ------------------------------------------------------------------ */

describe('G5 · trackMatte mask tracks the matte source transform', () => {
  // Fixture geometry (stage-percent): source x50 w88 (→ 6..94), content x50 w86 (→ 7..93).
  // At scale 1.15 the source pill spans -0.6..100.6 of the frame.
  const EXPECTED_AT_115 = {
    x: ((50 + (6 - 50) * 1.15) - 7) / 86 * 200,   // ≈ -17.674
    width: 88 * 1.15 / 86 * 200,                   // ≈ 235.349
  };

  it('maps the animated source scale into mask space so the leading glyph stays covered', () => {
    const doc = loadFixture();
    const svg = maskSvg(stageMarkup(doc, 'b3-matted-hero', 3.7));
    const rect = maskSourceRect(svg);
    expect(rect.x).toBeCloseTo(EXPECTED_AT_115.x, 1);
    expect(rect.width).toBeCloseTo(EXPECTED_AT_115.width, 1);
    // Coverage: the content box starts at mask x = 0; the pill must reach left
    // of it (this was the leading-glyph clip when the mask ignored scale 1.15).
    expect(rect.x).toBeLessThan(0);
    expect(rect.x + rect.width).toBeGreaterThan(200);
    // Leak: nothing beyond the true scaled pill bounds.
    expect(rect.x).toBeGreaterThanOrEqual(EXPECTED_AT_115.x - 0.5);
    expect(rect.x + rect.width).toBeLessThanOrEqual(EXPECTED_AT_115.width + EXPECTED_AT_115.x + 0.5);
  });

  it('grows the mask with the source: early frames use the smaller authored scale', () => {
    const doc = loadFixture();
    const early = maskSourceRect(maskSvg(stageMarkup(doc, 'b3-matted-hero', 0.05)));
    const late = maskSourceRect(maskSvg(stageMarkup(doc, 'b3-matted-hero', 3.7)));
    expect(early.width).toBeGreaterThan(0);
    expect(early.width).toBeLessThan(late.width);
    // at scale 0.35 the pill is narrower than the content box → starts right of
    // the content's left edge (no coverage yet), unlike the settled 1.15 pose
    expect(early.x).toBeGreaterThan(40);
    expect(late.x).toBeLessThan(0);
  });

  it('keeps the hidden source out of normal rendering while feeding the mask', () => {
    const doc = loadFixture();
    const markup = stageMarkup(doc, 'b3-matte-src', 3.7, false);
    expect(markup, 'hideMatteSource must suppress the source layer').toBe('');
    const hero = stageMarkup(doc, 'b3-matted-hero', 3.7);
    expect(hero).toContain('mask-image');
  });
});

/* ------------------------------------------------------------------ */
/* G6 + Part 2 — fresh import hygiene and parity                       */
/* ------------------------------------------------------------------ */

describe('G6/Part 2 · fresh raw import hygiene', () => {
  it('preserves rig.ikTargets through Zod parse, normalization and rig stamping', () => {
    const raw = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    const parsed = motionDocSchema.parse(raw);
    const normalized = normalizeMotionDoc(parsed);
    const ikOf = (doc: MotionDoc) => findLayer(doc, 'b5-rig-2d').layer.rig?.ikTargets;
    expect(ikOf(parsed)).toHaveLength(1);
    expect(ikOf(normalized)).toEqual(ikOf(parsed));
    expect(ikOf(normalized)![0].targetX).toBe(22);
    expect(ikOf(normalized)![0].targetY).toBe(-34);
    // import stamping: un-stamped anchors expand without losing the IK state
    const stamped = expandRigAnchors(normalized);
    const stampedAnchor = stamped.beats
      .flatMap((beat) => beat.layers)
      .find((layer) => layer.kind === 'rig_anchor' && layer.rig?.rigId === 'ultra-arm-rig');
    expect(stampedAnchor, 'anchor must survive the stamp').toBeTruthy();
    expect(stampedAnchor!.rig!.ikTargets).toEqual(ikOf(parsed));
    const stampedParts = stamped.beats.flatMap((beat) => beat.layers)
      .filter((layer) => layer.kind === 'rig_part' || layer.kind === 'rig_joint');
    expect(stampedParts.length, 'stamp must emit the articulated layer set').toBeGreaterThan(0);
    expect(() => motionDocSchema.parse(stamped)).not.toThrow();
  });

  it('keeps authored text/metric heightScale through 4-level nested autoLayout', () => {
    const raw = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    const parsed = motionDocSchema.parse(raw);
    const normalized = normalizeMotionDoc(parsed);
    const ids = ['b1-l1', 'b1-l2-row', 'b1-l3-mid', 'b1-l4-stack', 'b1-l3-metric', 'b1-l4-txt', 'b1-l2-foot'];
    const heightScaleOf = (doc: MotionDoc, id: string): number | undefined => {
      for (const beat of doc.beats) {
        const layer = beat.layers.find((candidate) => candidate.id === id);
        if (layer) return layer.heightScale;
      }
      return undefined;
    };
    for (const id of ids) {
      const authored = heightScaleOf(parsed, id);
      const after = heightScaleOf(normalized, id);
      expect(Number.isFinite(after!), id).toBe(true);
      // The Part 2b defect: text/metric children were re-laid-out onto the
      // clamp boundaries (0.1 / 3.0) instead of keeping the authored scale.
      // Container children keep their measured-height sizing by design.
      const layer = findLayer(parsed, id).layer;
      if (layer.kind === 'text' || layer.kind === 'metric') {
        expect(after, `${id} (${layer.kind}) must keep its authored heightScale`).toBe(authored);
        expect(after, `${id} must not sit on a clamp boundary`).not.toBe(0.1);
        expect(after, `${id} must not sit on a clamp boundary`).not.toBe(3);
      }
    }
    // the nested chain really is nested (4 levels deep under b1-l1)
    const { layer: deepest } = findLayer(normalized, 'b1-l4-txt');
    expect(deepest.layoutParentId).toBe('b1-l4-stack');
  });

  it('round-trips every torture-fixture setting through parse + normalize', () => {
    const raw = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    const parsed = motionDocSchema.parse(raw);
    expect(parsed.renderMode).toBe('hybridCinema');
    expect(parsed.foregroundSplitZ).toBe(15);
    expect(parsed.motionBlur?.enabled).toBe(true);
    expect(parsed.background.postFx?.bloom).toBeGreaterThan(0);
    expect(parsed.background.splatBackground?.count).toBe(3200);
    expect(parsed.globalLayers).toHaveLength(5);
    expect(parsed.beats[0].camera.camera2dPath!.length).toBeGreaterThanOrEqual(2);
    expect(parsed.beats[3].camera.cursorFollowZoom?.enabled).toBe(true);
    const vectorModLayer = parsed.beats.flatMap((b) => b.layers).find((l) => (l.vectorModifiers?.length ?? 0) > 0);
    expect(vectorModLayer, 'fixture must exercise vectorModifiers[]').toBeTruthy();
    const autoLayoutCount = parsed.beats.flatMap((b) => b.layers).filter((l) => l.autoLayout).length;
    expect(autoLayoutCount).toBeGreaterThanOrEqual(4);
    const statesLayer = parsed.beats.flatMap((b) => b.layers).find((l) => (l.states?.length ?? 0) > 0);
    expect(statesLayer).toBeTruthy();
    expect(findLayer(parsed, 'b3-matted-hero').layer.trackMatte).toBeTruthy();
    expect(findLayer(parsed, 'b3-thermal').layer.revealEffect).toBe('thermalDiffusion');
    // normalization keeps every authored setting reachable + expands things
    const normalized = normalizeMotionDoc(parsed);
    expect(findLayer(normalized, 'b3-matted-hero').layer.trackMatte?.sourceLayerId).toBe('b3-matte-src');
    expect(findLayer(normalized, 'b9-thing-b').layer.thingInstance?.slots?.blade).toBe('#38BDF8');
    const parts = findLayer(normalized, 'b9-thing-a').layer.parts3d;
    expect(parts, 'thingInstance must expand into parts3d').toBeTruthy();
    expect(parts!.length).toBeGreaterThanOrEqual(2); // core + radial fin template
    const finPart = parts!.find((part) => part.id === 'prism-fin') as { radial?: { count?: number }; radialArray?: { count?: number } } | undefined;
    expect(finPart, 'radial fin part must survive expansion').toBeTruthy();
    expect(finPart!.radial?.count ?? finPart!.radialArray?.count).toBe(4);
    expect(parts!.find((part) => part.id === 'prism-core')?.pbr?.envMapIntensity).toBeCloseTo(1.8, 5);
    expect(parts!.find((part) => part.id.startsWith('prism-fin'))?.pbr?.sheen).toBeCloseTo(0.8, 5);
    // webgl3d telemetry: the document genuinely needs the WebGL pass
    expect(hasVolumetric3dBeat(normalized, normalized, normalized.beats[5])).toBe(true);
    expect(wantsThreePassCanvas(normalized, normalized, normalized.beats[5])).toBe(true);
  });

  it('Studio edit tools can drive the same settings the fixture authors (agent parity)', () => {
    const doc = loadFixture();
    const patched = applyStudioEdit(doc, {
      targetIds: [],
      operation: 'patchDocument',
      options: { patch: { foregroundSplitZ: 120, motionBlur: { enabled: false, shutterAngleDeg: 90, samples: 6 } } },
    });
    expect(patched.foregroundSplitZ).toBe(120);
    expect(patched.motionBlur?.enabled).toBe(false);
    expect(patched.motionBlur?.samples).toBe(6);
    expect(() => motionDocSchema.parse(patched)).not.toThrow();

    const layerPatched = applyStudioEdit(patched, {
      targetIds: ['b3-thermal'],
      operation: 'patchLayer',
      options: { patch: { revealEffect: 'convergeField', revealSeed: 99 } },
    });
    const thermal = findLayer(layerPatched, 'b3-thermal').layer;
    expect(thermal.revealEffect).toBe('convergeField');
    expect(thermal.revealSeed).toBe(99);
    expect(thermal.boxStyle?.fill).toBe('#13161E'); // untouched sibling fields survive
    expect(() => motionDocSchema.parse(layerPatched)).not.toThrow();

    const mattePatched = applyStudioEdit(layerPatched, {
      targetIds: ['b3-matted-hero'],
      operation: 'patchLayer',
      options: { patch: { hideMatteSource: false } },
    });
    expect(findLayer(mattePatched, 'b3-matted-hero').layer.hideMatteSource).toBe(false);
    expect(() => motionDocSchema.parse(mattePatched)).not.toThrow();
  });
});
