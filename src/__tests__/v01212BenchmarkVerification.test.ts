import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  beatNodeSchema,
  motionDocSchema,
  stageLayerSchema,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import { hasVolumetric3dBeat, wantsThreePassCanvas } from '../stage/three/renderPlanes3d';
import { cameraWantsPlane2d, isIdentityCameraMoveFrame, type CameraMoveFrame } from '../stage/cameraEvaluator';
import { revealEffectActive, revealEnvelopeProgress } from '../stage/revealOverlayPaint';
import { hiddenMatteSourceIdsFor } from '../stage/matteAdjustment';
import { rigPartWithContrastStroke } from '../stage/rigPartContrast';
import { vectorDash } from '../vector/vectorRendering';
import { ensureDocTypeFontsLoaded } from '../fonts/fontRegistry';
import { peekWasmFallbackWarnings, reportWasmFallback, takeWasmFallbackWarnings } from '../stage/three/wasmFallback';

/**
 * v0.12.12 Part 4 — Tier 1 + Tier 2 automated verification against the real
 * ultra-torture benchmark fixture (the same document the human acceptance
 * pass reviews in the studio).
 *
 * Tier 3 (agent parity: patchDocument / upsertDefinition / prompts / read
 * scope) is covered end-to-end in `v01212AgentUiParity.test.ts`.
 */

const FIXTURE = resolve(process.cwd(), 'src/__tests__/fixtures/m2m-v01211-ultra-torture-nowasm-9x16.json');

function parseFixtureDoc(): MotionDoc {
  return motionDocSchema.parse(JSON.parse(readFileSync(FIXTURE, 'utf8')));
}

const IDENTITY_FRAME: CameraMoveFrame = { scaleMul: 1, txPct: 0, tyPct: 0, rotYAddDeg: 0, focalMul: 1 };

function cameraPlaneFor(doc: MotionDoc, beat: BeatNode): boolean {
  return cameraWantsPlane2d({
    renderMode: doc.renderMode,
    camera: beat.camera,
    camPitch: 0,
    camYaw: 0,
    camRoll: 0,
    camZoom: 1,
    camMoveFrame: IDENTITY_FRAME,
  });
}

const beatByRole = (doc: MotionDoc, predicate: (beat: BeatNode, index: number) => boolean): BeatNode => {
  const beat = doc.beats.find(predicate);
  if (!beat) throw new Error('Fixture beat not found for this assertion.');
  return beat;
};

describe('v0.12.12 Part 4 · Tier 1 — canvas/3D gate against the real fixture', () => {
  it('fixture parses through the canonical schema (ground truth document)', () => {
    const doc = parseFixtureDoc();
    expect(doc.beats.length).toBeGreaterThanOrEqual(10);
    expect(motionDocSchema.safeParse(doc).success).toBe(true);
    // Every beat and every layer of every beat round-trips too.
    for (const beat of doc.beats) {
      expect(beatNodeSchema.safeParse(beat).success, `beat ${beat.id}`).toBe(true);
      for (const layer of beat.layers) expect(stageLayerSchema.safeParse(layer).success, `layer ${layer.id}`).toBe(true);
    }
  });

  it('camera2dPath / pushIn / cursorFollow beats stay on the 2D canvas plane', () => {
    const doc = parseFixtureDoc();
    const b1 = beatByRole(doc, (_beat, index) => index === 0);
    expect(b1.camera.camera2dPath?.length).toBeGreaterThanOrEqual(2);
    expect(cameraPlaneFor(doc, b1)).toBe(true);
    expect(hasVolumetric3dBeat(doc, doc, b1)).toBe(false);
    expect(wantsThreePassCanvas(doc, doc, b1)).toBe(false);
    // The export engine imports this exact function — same gate, one truth.
    expect(wantsThreePassCanvas(doc, doc, b1)).toBe(false);

    const b2 = beatByRole(doc, (beat) => beat.camera.move === 'pushIn');
    expect(cameraPlaneFor(doc, b2)).toBe(true);

    const b4 = beatByRole(doc, (beat) => Boolean(beat.camera.cursorFollowZoom?.enabled));
    expect(cameraPlaneFor(doc, b4)).toBe(true);
  });

  it('3D-heavy beats (rig / shader / CSG / voxel / group) open the volumetric gate', () => {
    const doc = parseFixtureDoc();
    const volumetric = doc.beats.filter((beat) => hasVolumetric3dBeat(doc, doc, beat));
    // b5 rig, b6 shader/CSG/Text3D, b7 group, b8 voxels, b9 group — at least five.
    expect(volumetric.length).toBeGreaterThanOrEqual(5);
    for (const beat of volumetric) {
      expect(wantsThreePassCanvas(doc, doc, beat), `beat ${beat.id} must want the Three pass`).toBe(true);
      expect(wantsThreePassCanvas(doc, doc, beat), `export gate for ${beat.id}`).toBe(true);
    }
    // A pure vector beat never opens the gate just because the doc has 3D.
    const pureVector = doc.beats.find((beat) => !hasVolumetric3dBeat(doc, doc, beat));
    expect(pureVector).toBeTruthy();
    expect(wantsThreePassCanvas(doc, doc, pureVector!)).toBe(false);
  });

  it('static identity camera with no path stays off the plane', () => {
    const doc = parseFixtureDoc();
    const beat = beatByRole(doc, (candidate) => candidate.camera.move === 'static' && (candidate.camera.camera2dPath?.length ?? 0) < 2 && !candidate.camera.cursorFollowZoom?.enabled);
    expect(isIdentityCameraMoveFrame(IDENTITY_FRAME)).toBe(true);
    expect(cameraPlaneFor(doc, beat)).toBe(false);
  });

  it('wasm fallback reporting dedupes and drains into export warnings', () => {
    takeWasmFallbackWarnings();
    const first = reportWasmFallback('physicsSettle3d', new Error('no wasm'));
    expect(first.message).toContain('physicsSettle3d skipped');
    reportWasmFallback('physicsSettle3d', new Error('no wasm')); // identical message → deduped
    expect(peekWasmFallbackWarnings().length).toBe(1);
    const drained = takeWasmFallbackWarnings();
    expect(drained).toHaveLength(1);
    expect(drained[0]).toContain('WebAssembly unavailable or blocked');
    expect(peekWasmFallbackWarnings().length).toBe(0);
  });
});

describe('v0.12.12 Part 4 · Tier 1 — reveal envelopes, matte, rig contrast, trim dash', () => {
  it('reveal envelope hits 0 / mid / 1 around the fixture b3 timings', () => {
    const doc = parseFixtureDoc();
    const b3 = doc.beats.find((beat) => beat.layers.some((layer) => layer.revealEffect && layer.revealEffect !== 'none'));
    expect(b3, 'fixture must contain a reveal-effect layer').toBeTruthy();
    const layer = b3!.layers.find((candidate) => candidate.revealEffect && candidate.revealEffect !== 'none')!;
    const start = Math.max(0, layer.delaySec ?? 0) + Math.max(0, layer.inSec ?? 0);
    const dur = Math.max(0.12, layer.entranceDurationSec ?? 0.55);
    expect(revealEnvelopeProgress(layer, 0)).toBe(0);
    expect(revealEnvelopeProgress(layer, start)).toBe(0);
    expect(revealEnvelopeProgress(layer, start + dur / 2)).toBeCloseTo(0.5, 5);
    expect(revealEnvelopeProgress(layer, start + dur)).toBe(1);
    expect(revealEnvelopeProgress(layer, start + dur + 5)).toBe(1);
    expect(revealEffectActive(layer, 0)).toBe(true);
    expect(revealEffectActive(layer, start + dur)).toBe(false);
    // Layers with no reveal effect never paint the overlay.
    const plain = doc.beats[0].layers.find((candidate) => !candidate.revealEffect || candidate.revealEffect === 'none');
    if (plain) expect(revealEffectActive(plain, 0.01)).toBe(false);
  });

  it('matted hero hides its matte source (consumer OR source flag)', () => {
    const doc = parseFixtureDoc();
    const b3 = doc.beats.find((beat) => beat.layers.some((layer) => layer.trackMatte));
    expect(b3, 'fixture b3 must carry a trackMatte').toBeTruthy();
    const hidden = hiddenMatteSourceIdsFor(b3!.layers);
    expect(hidden.size).toBeGreaterThanOrEqual(1);
    const consumer = b3!.layers.find((layer) => layer.trackMatte)!;
    const source = b3!.layers.find((layer) => layer.id === consumer.trackMatte!.sourceLayerId);
    expect(source, 'matte source must exist').toBeTruthy();
    // The consumer sets hideMatteSource in this fixture — the source must be hidden.
    expect(hidden.has(source!.id)).toBe(true);
    // Exactly the matte source is hidden — every other layer stays visible.
    expect([...hidden]).toEqual([source!.id]);
    for (const layer of b3!.layers.filter((candidate) => !candidate.trackMatte && candidate.id !== source!.id)) {
      expect(hidden.has(layer.id)).toBe(false);
    }
  });

  it('rig parts get an ink/paper contrast stroke only when strokeless + solid fill', () => {
    const makeRigPart = (fill: string, stroke?: Record<string, unknown>): StageLayer =>
      {
        const layer = {
          id: 'rp-test',
          kind: 'rig_part',
          vectorFill: { kind: 'solid', color: fill },
          vectorStrokeWidth: 1,
          ...(stroke ? { vectorStroke: stroke } : {}),
        } as unknown as StageLayer;
        return stageLayerSchema.parse(layer);
      };
    // Light fill (luma >= 0.5) → ink stroke.
    const light = rigPartWithContrastStroke(makeRigPart('#F4F1EA'));
    expect(light.vectorStroke?.kind).toBe('solid');
    expect(light.vectorStroke?.color).toBe('#111318');
    expect(light.vectorStrokeWidth ?? 0).toBeGreaterThanOrEqual(3);
    // Dark fill → paper stroke.
    const dark = rigPartWithContrastStroke(makeRigPart('#13161E'));
    expect(dark.vectorStroke?.kind).toBe('solid');
    expect(dark.vectorStroke?.color).toBe('#F4F1EA');
    // An authored stroke is never replaced.
    const authored = makeRigPart('#F4F1EA', { kind: 'linearGradient', color: '#7BC5D8', secondaryColor: '#F4F1EA', angleDeg: 45, stops: [{ offset: 0, color: '#7BC5D8' }, { offset: 1, color: '#F4F1EA' }] });
    expect(rigPartWithContrastStroke(authored)).toBe(authored);
    // Non-rig kinds pass through untouched.
    const textLayer = stageLayerSchema.parse({ id: 't1', kind: 'text', text: 'x' } as unknown as StageLayer);
    expect(rigPartWithContrastStroke(textLayer)).toBe(textLayer);
  });

  it('keyframed vectorTrim never collapses to a zero-length dash (b10)', () => {
    const doc = parseFixtureDoc();
    const b10 = doc.beats[doc.beats.length - 1];
    const trimmed = b10.layers.find((layer) =>
      (layer.motionKeyframes ?? []).some((kf) => kf.channel === 'vectorTrimStart' || kf.channel === 'vectorTrimEnd')
    );
    expect(trimmed, 'final beat must carry keyframed trim channels').toBeTruthy();
    // Evaluate the trim channels the way the stage does, then assert a visible dash at every beat stop.
    const stops = [0.18, 0.55, 0.88];
    for (const stop of stops) {
      const localSec = stop * b10.durationSec;
      const evaluated = evaluateTrimAt(trimmed!, localSec);
      const dash = vectorDash(evaluated, stop);
      const visible = dash.array.filter((value, index) => index % 2 === 0 && value > 0).reduce((sum, value) => sum + value, 0);
      expect(visible, `dash visible length at stop ${stop}`).toBeGreaterThan(0);
      expect(dash.array.every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
    }
  });

  it('document typography fonts preload without throwing (node-safe)', async () => {
    const doc = parseFixtureDoc();
    await expect(ensureDocTypeFontsLoaded(doc)).resolves.toBeUndefined();
  });
});

/** Minimal local evaluation of vectorTrimStart/End keyframes (expoOut-ish fixture curves). */
function evaluateTrimAt(layer: StageLayer, localSec: number): StageLayer {
  const channels: Record<string, number> = {};
  for (const channel of ['vectorTrimStart', 'vectorTrimEnd'] as const) {
    const keys = (layer.motionKeyframes ?? []).filter((kf) => kf.channel === channel).sort((a, b) => a.timeSec - b.timeSec);
    if (!keys.length) continue;
    if (localSec <= keys[0].timeSec) channels[channel] = keys[0].value;
    else if (localSec >= keys[keys.length - 1].timeSec) channels[channel] = keys[keys.length - 1].value;
    else {
      const after = keys.find((kf) => kf.timeSec >= localSec)!;
      const before = [...keys].reverse().find((kf) => kf.timeSec <= localSec)!;
      const span = after.timeSec - before.timeSec || 1;
      const t = (localSec - before.timeSec) / span;
      // expoOut shape — the fixture uses expo curves; linear is enough to prove non-zero visibility.
      channels[channel] = before.value + (after.value - before.value) * (1 - Math.pow(1 - t, 2));
    }
  }
  return { ...layer, ...channels } as StageLayer;
}
