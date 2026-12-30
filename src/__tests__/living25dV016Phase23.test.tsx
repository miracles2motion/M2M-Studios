import { describe, expect, it, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { importLayeredSvgToRig2d, importPngStackToRig2d } from '../rig2d/importLayeredArtwork';
import { leanRig2dControlSurface } from '../rig2d/leanRig2d';
import { classifySemantic25d } from '../vector/traceV2/semantic25d';
import { meshRig2dSchema, renderDiagnosticEntrySchema } from '../types/motionDoc';
import { Compositor25dTelemetryAccumulator } from '../export/compositor25dTelemetry';
import { buildSceneAwarenessSnapshot, serializeDocForAi } from '../ai/coDirectorBrain';
import { NEXT_GEN_SHOWCASE_TEMPLATES } from '../data/nextGenShowcaseTemplates';
import { Rig2dLayerSection } from '../inspector/Rig2dLayerSection';
import type { TraceLayerPayload } from '../vector/traceV2/types';

/**
 * v0.16.1/v0.16.2 (Living 2.5D Phases 2–3): layered-artwork importer
 * heuristics, the Lean rig2d control surface, Co-Director wiring
 * (geometry never enters AI context), the `semantic25d` trace
 * classifier, and the Rig2d Inspector section.
 */

const LAYERED_SVG = `<svg viewBox="0 0 200 240" xmlns="http://www.w3.org/2000/svg">
  <g id="face"><path d="M100 30 C 130 30 148 60 146 100 C 144 140 124 160 100 160 C 76 160 56 140 54 100 C 52 60 70 30 100 30 Z" fill="#F2C9A0"/></g>
  <g id="eye_white_l"><ellipse cx="72" cy="96" rx="14" ry="8" fill="#FFFFFF"/></g>
  <g id="iris_l"><circle cx="72" cy="96" r="6" fill="#3A5A7C"/></g>
  <g id="eye_closed_l"><path d="M58 98 C 66 104 78 104 86 98" fill="none" stroke="#241426" stroke-width="3"/></g>
  <g id="eye_white_r"><ellipse cx="128" cy="96" rx="14" ry="8" fill="#FFFFFF"/></g>
  <g id="iris_r"><circle cx="128" cy="96" r="6" fill="#3A5A7C"/></g>
  <g id="earring_l"><circle cx="54" cy="132" r="5" fill="#E8B34B"/></g>
  <g id="hair_front_lock"><path d="M50 84 C 46 40 72 16 100 16 C 128 16 154 40 150 84 C 138 58 126 46 100 46 C 74 46 62 58 50 84 Z" fill="#2E1B33"/></g>
  <g id="empty_group"></g>
</svg>`;

describe('layered SVG importer (v0.16.1)', () => {
  it('produces a schema-valid meshRig2d with parts in document order', () => {
    const { meshRig2d, warnings } = importLayeredSvgToRig2d(LAYERED_SVG);
    expect(meshRig2dSchema.safeParse(meshRig2d).success).toBe(true);
    expect(meshRig2d.parts.map((p) => p.id)).toEqual([
      'face', 'eye_white_l', 'iris_l', 'eye_closed_l', 'eye_white_r', 'iris_r', 'earring_l', 'hair_front_lock',
    ]);
    expect(warnings.some((w) => w.includes('empty_group'))).toBe(true);
    expect(meshRig2d.viewBox).toEqual([200, 240]);
  });

  it('clips irises to their sclera sibling and swaps blink cels at 0.82', () => {
    const { meshRig2d } = importLayeredSvgToRig2d(LAYERED_SVG);
    const byId = new Map(meshRig2d.parts.map((p) => [p.id, p]));
    expect(byId.get('iris_l')?.clipMaskPartIds).toEqual(['eye_white_l']);
    expect(byId.get('iris_r')?.clipMaskPartIds).toEqual(['eye_white_r']);
    expect(byId.get('eye_closed_l')?.visibilityRanges).toEqual([
      { paramId: 'eyeBlinkL', min: 0.82, maxInclusive: true, feather: 0 },
    ]);
    expect(byId.get('eye_white_l')?.visibilityRanges).toEqual([
      { paramId: 'eyeBlinkL', max: 0.82, maxInclusive: false, feather: 0 },
    ]);
    expect(meshRig2d.params.map((p) => p.id)).toContain('eyeBlinkL');
    expect(meshRig2d.params.map((p) => p.id)).toContain('eyeBlinkR');
    expect(meshRig2d.faceRig?.blinkIntervalSec).toBe(2.6);
  });

  it('gives earrings and front hair pivot deformers driven by a physics2d chain', () => {
    const { meshRig2d } = importLayeredSvgToRig2d(LAYERED_SVG);
    const byId = new Map(meshRig2d.parts.map((p) => [p.id, p]));
    expect(byId.get('earring_l')?.deformerId).toBe('earring_l_swing');
    expect(byId.get('hair_front_lock')?.deformerId).toBe('hair_front_lock_swing');
    const chain = meshRig2d.physics2d?.[0];
    expect(chain).toBeDefined();
    expect(chain!.pendulums).toHaveLength(2);
    expect(chain!.outputs.map((o) => o.targetParamId).sort()).toEqual(['earringSwing', 'hairSway']);
    expect(meshRig2d.rotationDeformers).toHaveLength(2);
  });
});

describe('PNG stack importer (v0.16.1)', () => {
  it('alpha-trims bounds (alpha > 8) and reports transparent layers as skipped', () => {
    const rgba = new Uint8ClampedArray(4 * 3 * 4);
    const px = (x: number, y: number, a: number) => { rgba[(y * 4 + x) * 4 + 3] = a; };
    px(1, 0, 255); px(2, 0, 9); px(1, 1, 200); px(2, 1, 8); // alpha 8 is NOT > 8
    const { meshRig2d, skipped } = importPngStackToRig2d([
      { id: 'hero', width: 4, height: 3, rgba, imageUrl: 'data:image/png;base64,AAA' },
      { id: 'ghost', width: 4, height: 3, rgba: new Uint8ClampedArray(4 * 3 * 4), imageUrl: 'data:image/png;base64,BBB' },
    ]);
    expect(skipped).toEqual(['ghost']);
    expect(meshRig2d.parts).toHaveLength(1);
    expect(meshRig2d.parts[0].id).toBe('hero');
    expect(meshRig2d.parts[0].sourceKind).toBe('imageUrl');
    expect(meshRig2d.parts[0].bounds).toEqual([1, 0, 2, 2]);
    expect(meshRig2dSchema.safeParse(meshRig2d).success).toBe(true);
  });
});

const showcaseDoc = () => {
  const t = NEXT_GEN_SHOWCASE_TEMPLATES.find((x) => x.id === 'living-25d-showcase-16x9');
  if (!t) throw new Error('living-25d showcase missing');
  return t.doc;
};

describe('Lean rig2d control surface + Co-Director wiring (v0.16.1)', () => {
  it('exposes params/poses/parts topology with zero geometry', () => {
    const doc = showcaseDoc();
    const rig = doc.beats[0].layers.find((l) => l.kind === 'rig2d')!.meshRig2d!;
    const lean = leanRig2dControlSurface(rig);
    const json = JSON.stringify(lean);
    expect(json).not.toContain('vectorLayers');
    expect(json).not.toContain('controlPoints');
    expect(json).not.toContain('pathData');
    expect((lean.params as Array<{ id: string }>).map((p) => p.id)).toContain('eyeBlinkL');
    expect(lean.parts).toHaveLength(rig.parts.length);
    expect((lean.posePresets as unknown[]).length).toBeGreaterThan(0);
  });

  it('serializeDocForAi leases the Lean surface for rig2d layers and surfaces lighting2d', () => {
    const doc = showcaseDoc();
    const serialized = serializeDocForAi(doc) as { beats: Array<Record<string, unknown>> };
    const beat = serialized.beats.find((b) => b.id === 'living-b1')!;
    const layers = beat.layers as Array<Record<string, unknown>>;
    const rigLayer = layers.find((l) => l.id === 'baroque-sitter')!;
    const rigJson = JSON.stringify(rigLayer.meshRig2d);
    expect(rigJson).not.toContain('controlPoints');
    expect(rigJson).not.toContain('vectorLayers');
    expect(rigJson).toContain('eyeBlinkL');
    const lighting = beat.lighting2d as Array<Record<string, unknown>>;
    expect(lighting).toHaveLength(1);
    const keyLights = lighting[0].keyLights as Array<Record<string, unknown>>;
    expect(keyLights[0].kind).toBe('windowBeam');
    expect(JSON.stringify(beat)).not.toContain('goboPathData');
  });

  it('scene-awareness snapshot carries Living 2.5D guidance without warp geometry', () => {
    const snapshot = buildSceneAwarenessSnapshot(showcaseDoc(), 'living-b1', 'baroque-sitter');
    expect(snapshot).toContain('Living 2.5D');
    expect(snapshot).toContain('eyeBlinkL');
    expect(snapshot).not.toContain('controlPoints');
    expect(snapshot).not.toContain('"vectorLayers"');
  });
});

describe('semantic25d trace classifier (v0.16.2)', () => {
  const raster = {
    width: 100, height: 100,
    data: new Uint8ClampedArray(100 * 100 * 4).fill(128),
  };
  const payload = (over: Partial<TraceLayerPayload>): TraceLayerPayload => ({
    name: 'layer', role: 'region', color: '#C46A3A',
    fill: { kind: 'solid', color: '#C46A3A', secondaryColor: '#C46A3A', angleDeg: 0, opacity: 1 },
    pathData: 'M 10 10 L 90 10 L 90 90 L 10 90 Z',
    nodeTypes: {}, z: 0, pixelCount: 100, opacity: 1, blurPx: 0,
    ...over,
  });

  it('bands backdrop < subject < ink, marks ink barriers, and fits a 4x4 OKLab mesh on large subjects', () => {
    const layers = [
      payload({ name: 'ink', color: '#0B0614', role: 'detail', pixelCount: 400 }),
      payload({ name: 'subject', color: '#C46A3A', role: 'region', pixelCount: 4000 }),
      payload({ name: 'backdrop', color: '#2D1E4A', role: 'background', pixelCount: 6000 }),
    ];
    const { layers: out, diagnostics } = classifySemantic25d(layers, raster);
    const byName = new Map(out.map((l) => [l.name, l]));
    expect(byName.get('backdrop')!.z).toBeLessThan(byName.get('subject')!.z);
    expect(byName.get('subject')!.z).toBeLessThan(byName.get('ink')!.z);
    const ink = byName.get('ink')!;
    expect(ink.inkBarrier).toBe(true);
    expect(ink.role).toBe('detail');
    // 400 px over a 320-unit perimeter => below the 0.75px clamp floor... perimeter is 4*80=320 -> 1.25.
    expect(ink.strokeWidthEstimate).toBe(1.5);
    const subject = byName.get('subject')!;
    expect(subject.fill.kind).toBe('meshGradient');
    expect(subject.fill.meshGradient).toBeDefined();
    expect(subject.fill.meshGradient!.cols * subject.fill.meshGradient!.rows).toBe(subject.fill.meshGradient!.nodes.length);
    expect(subject.fill.meshGradient!.cols).toBe(4); // area 40% >= 8% => 4x4 grid
    expect(diagnostics.some((d) => d.includes('ink barrier'))).toBe(true);
  });

  it('is deterministic: identical input, identical classification', () => {
    const layers = [
      payload({ name: 'subject', pixelCount: 4000 }),
      payload({ name: 'ink', color: '#0B0614', pixelCount: 400 }),
    ];
    const a = classifySemantic25d(layers, raster);
    const b = classifySemantic25d(layers, raster);
    expect(a).toEqual(b);
  });
});

describe('Rig2dLayerSection (v0.16.1 Inspector UI)', () => {
  it('renders param sliders and writes rig2dParamValues through updateLayer', () => {
    const doc = showcaseDoc();
    const layer = doc.beats[0].layers.find((l) => l.kind === 'rig2d')!;
    const updateLayer = vi.fn();
    const { container, getByTestId } = render(<Rig2dLayerSection layer={layer} updateLayer={updateLayer} />);
    expect(getByTestId('rig2d-layer-inspector')).toBeTruthy();
    expect(container.textContent).toContain('RIG 2D');
    const ranges = container.querySelectorAll('input[type="range"]');
    expect(ranges.length).toBeGreaterThan(0);
    fireEvent.change(ranges[0], { target: { value: '0.5' } });
    expect(updateLayer).toHaveBeenCalled();
    const patch = updateLayer.mock.calls[0][1] as { rig2dParamValues?: Record<string, number> };
    expect(patch.rig2dParamValues).toBeDefined();
    expect(Object.keys(patch.rig2dParamValues!).length).toBeGreaterThan(0);
  });

  it('renders nothing for a layer without a rig', () => {
    const doc = showcaseDoc();
    const plain = doc.beats[0].layers.find((l) => l.kind === 'vector')!;
    const { container } = render(<Rig2dLayerSection layer={plain} updateLayer={vi.fn()} />);
    expect(container.querySelector('[data-testid="rig2d-layer-inspector"]')).toBeNull();
  });
});

describe('compositor25d telemetry accumulator (v0.16.03 Gate 13)', () => {
  it('snapshots to undefined when the export did no 2.5D work (legacy diagnostics byte-identical)', () => {
    const acc = new Compositor25dTelemetryAccumulator();
    acc.beginFrame();
    acc.beginFrame();
    expect(acc.snapshot(0)).toBeUndefined();
  });

  it('folds per-frame rig parts into the peak and averages frame25dMs', () => {
    const acc = new Compositor25dTelemetryAccumulator();
    acc.beginFrame();
    acc.addRigPaint(3, 6);
    acc.addLightingPass(4);
    acc.beginFrame();
    acc.addRigPaint(5, 12);
    acc.addRigPaint(2, 3);
    acc.beginFrame();
    acc.addRigPaint(1, 4);
    acc.noteLightingPasses(2);
    const snap = acc.snapshot(12.5);
    expect(snap).toEqual({
      rig2dParts: 7,
      gpuTextureMemMB: 12.5,
      lighting2dPasses: 2,
      frame25dMs: 9.67, // (6+4+12+3+4) / 3 frames
    });
  });

  it('renderDiagnosticEntrySchema round-trips compositor25d and tolerates its absence', () => {
    const base = { at: 1, kind: 'mp4_export', fps: 30, resolution: '1920x1080', durationMs: 100, warnings: [] } as const;
    const withTelemetry = renderDiagnosticEntrySchema.parse({
      ...base,
      compositor25d: { rig2dParts: 13, gpuTextureMemMB: 0, lighting2dPasses: 1, frame25dMs: 2.5 },
    });
    expect(withTelemetry.compositor25d).toEqual({ rig2dParts: 13, gpuTextureMemMB: 0, lighting2dPasses: 1, frame25dMs: 2.5 });
    const legacy = renderDiagnosticEntrySchema.parse({ ...base });
    expect(legacy.compositor25d).toBeUndefined();
  });
});
