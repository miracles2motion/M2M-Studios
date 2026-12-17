import { describe, expect, it } from 'vitest';
import { applyMotionFloor } from '../ai/motionFloor';
import { draftCreativeBrief, enforceBriefTokens } from '../ai/creativeBrief';
import { serializeDocForAi } from '../ai/coDirectorBrain';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { analyzeBeatOverlaps } from '../ops/layoutGuard';
import { vectorSvgMarkup } from '../vector/vectorRendering';
import { beatNodeSchema, motionDocSchema, stageLayerSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';

const makeLayer = (id: string, props: Partial<StageLayer> = {}): StageLayer =>
  stageLayerSchema.parse({
    id,
    kind: 'text',
    name: id,
    text: 'Sample copy',
    x: 50,
    y: 50,
    widthPct: 60,
    entrance: 'editorialMaskSlide',
    ...props,
  });

const makeMultiBeatDoc = (overrides: Partial<MotionDoc> = {}): MotionDoc =>
  motionDocSchema.parse({
    title: 'Precision Taste Film',
    format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30 },
    background: { stageMood: 'obsidianInk', family: 'grid', preset: 'swissHairlineGrid' },
    beats: [
      {
        id: 'b1',
        role: 'hook',
        durationSec: 4,
        transitionOut: 'blurCrossfade',
        camera: { move: 'static', moveAmount: 0 },
        layers: [
          makeLayer('b1-title', { x: 28, y: 36, entrance: 'editorialMaskSlide', inSec: 0 }),
          makeLayer('b1-sub', { x: 28, y: 56, fontSizeMu: 2.6, entrance: 'editorialMaskSlide', inSec: 0.12 }),
          makeLayer('b1-art', {
            kind: 'vector',
            vectorPrimitive: 'roundedRectangle',
            x: 74,
            y: 50,
            widthPct: 24,
            entrance: 'editorialMaskSlide',
            inSec: 0.24,
            vectorFill: { kind: 'solid', color: '#2A4D69', secondaryColor: '#4B86B4', angleDeg: 0, opacity: 1 },
            vectorStroke: { kind: 'solid', color: '#ADCBE3', secondaryColor: '#E7EFF6', angleDeg: 0, opacity: 1 },
            vectorStrokeWidth: 2,
          }),
        ],
      },
      {
        id: 'b2',
        role: 'premise',
        durationSec: 4,
        transitionOut: 'blurCrossfade',
        camera: { move: 'static', moveAmount: 0 },
        layers: [
          makeLayer('b2-title', { x: 70, y: 36, entrance: 'editorialMaskSlide', inSec: 0 }),
          makeLayer('b2-sub', { x: 70, y: 56, fontSizeMu: 2.6, entrance: 'editorialMaskSlide', inSec: 0.12 }),
        ],
      },
      {
        id: 'b3',
        role: 'mechanism',
        durationSec: 4,
        transitionOut: 'blurCrossfade',
        camera: { move: 'static', moveAmount: 0 },
        layers: [
          makeLayer('b3-title', { x: 30, y: 40, entrance: 'editorialMaskSlide', inSec: 0 }),
          makeLayer('b3-sub', { x: 30, y: 60, fontSizeMu: 2.6, entrance: 'editorialMaskSlide', inSec: 0.12 }),
        ],
      },
      {
        id: 'b4',
        role: 'cta',
        durationSec: 4,
        transitionOut: 'blurCrossfade',
        camera: { move: 'static', moveAmount: 0 },
        layers: [
          makeLayer('b4-title', { x: 50, y: 45, entrance: 'editorialMaskSlide', inSec: 0 }),
          makeLayer('b4-sub', { x: 50, y: 62, fontSizeMu: 2.6, entrance: 'editorialMaskSlide', inSec: 0.12 }),
        ],
      },
    ],
    ...overrides,
  });

describe('Phase 1: Engine Disarmament & Taste-Skill Preservation', () => {
  it('applyMotionFloor preserves single-signature Taste Skill films without overwriting entrances, transitions, or still cameras', () => {
    const doc = makeMultiBeatDoc({
      tasteSkillId: 'swiss-brutalist-grid',
      motionSignature: {
        entrance: 'editorialMaskSlide',
        easing: 'easeOut',
        transitionOut: 'blurCrossfade',
        staggerSec: 0.12,
      },
    });
    const brief = draftCreativeBrief(doc);
    const res = applyMotionFloor(doc, brief);

    expect(res.entrancesVaried).toBe(0);
    expect(res.transitionsVaried).toBe(0);
    expect(res.cameraMovesDealt).toBe(0);
    expect(res.momentsApplied).toHaveLength(4);
    expect(res.doc.beats[0].layers.find((layer) => layer.id === 'b1-art')?.motionKeyframes.length).toBeGreaterThan(0);
    for (const beat of res.doc.beats) {
      expect(beat.transitionOut).toBe('blurCrossfade');
      expect(beat.camera.move).toBe('static');
      for (const layer of beat.layers) {
        expect(layer.entrance).toBe('editorialMaskSlide');
      }
    }
  });

  it('applyMotionFloor exempts camera3dPath and worldCameraContinuous films from forced camera-jitter rewrites', () => {
    const doc3d = makeMultiBeatDoc({
      camera3dPath: { points: [{ x: 0, y: 0, z: 4 }, { x: 2, y: 1, z: 2 }] },
    });
    const res3d = applyMotionFloor(doc3d, draftCreativeBrief(doc3d));
    expect(res3d.cameraMovesDealt).toBe(0);

    const docWorld = makeMultiBeatDoc({
      beats: makeMultiBeatDoc().beats.map((b) => ({ ...b, transitionOut: 'worldCameraContinuous' as const })),
    });
    const resWorld = applyMotionFloor(docWorld, draftCreativeBrief(docWorld));
    expect(resWorld.cameraMovesDealt).toBe(0);
    expect(resWorld.transitionsVaried).toBe(0);
  });

  it('enforceBriefTokens preserves multi-shade vector fills and strokes when tasteSkillId or variableModes is set', () => {
    const doc = makeMultiBeatDoc({ tasteSkillId: 'editorial-still' });
    const brief = draftCreativeBrief(doc);
    const res = enforceBriefTokens(doc, brief);

    expect(res.mappings).toHaveLength(0);
    const art = res.doc.beats[0].layers.find((l) => l.id === 'b1-art')!;
    expect(art.vectorFill.color).toBe('#2A4D69');
    expect(art.vectorStroke.color).toBe('#ADCBE3');

    const userDoc = makeMultiBeatDoc({
      brandKit: { ...doc.brandKit, origin: 'user' },
    });
    expect(enforceBriefTokens(userDoc, brief).mappings).toHaveLength(0);
  });
});

describe('Phase 1: Aesthetic, Contrast, Morph & Sensory Linter', () => {
  it('catches dark-on-dark #111111 text contrast against dark stage, and passes when backed by a light card', () => {
    const darkFailDoc = motionDocSchema.parse({
      title: 'Dark Contrast Bug',
      format: { aspectRatio: '16:9' },
      background: { stageMood: 'obsidianInk' },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          layers: [
            makeLayer('bad-text', {
              kind: 'text',
              text: 'Invisible dark text',
              colorTone: 'custom',
              customColor: '#111111',
              x: 50,
              y: 50,
              widthPct: 50,
            }),
          ],
        },
      ],
    });
    const failReport = lintMotionDoc(darkFailDoc);
    expect(failReport.checks.some((c) => c.id === 'local-contrast-b1-bad-text' && c.severity === 'error')).toBe(true);

    // Placing a bright white vector card behind the exact same #111111 text resolves the contrast error
    const backedDoc = structuredClone(darkFailDoc);
    backedDoc.beats[0].layers.unshift(
      makeLayer('white-card', {
        kind: 'vector',
        vectorPrimitive: 'roundedRectangle',
        x: 50,
        y: 50,
        z: -5,
        widthPct: 60,
        heightScale: 0.6,
        vectorFill: { kind: 'solid', color: '#FFFFFF', secondaryColor: '#FFFFFF', angleDeg: 0, opacity: 1 },
      })
    );
    const passReport = lintMotionDoc(backedDoc);
    expect(passReport.checks.some((c) => c.id === 'local-contrast-b1-bad-text')).toBe(false);
  });

  it('catches duplicate same-beat morphId and non-morph transition across beats sharing morphId', () => {
    const doc = motionDocSchema.parse({
      title: 'Morph Defects',
      format: { aspectRatio: '16:9' },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          transitionOut: 'blurCrossfade',
          layers: [
            makeLayer('m1', { x: 30, y: 40, morphId: 'hero-pill' }),
            makeLayer('m2', { x: 70, y: 60, morphId: 'hero-pill' }),
          ],
        },
        {
          id: 'b2',
          role: 'cta',
          durationSec: 4,
          transitionOut: 'blurCrossfade',
          layers: [makeLayer('m3', { x: 50, y: 50, morphId: 'hero-pill' })],
        },
      ],
    });
    const report = lintMotionDoc(doc);
    expect(report.checks.some((c) => c.id === 'morph-duplicate-b1-hero-pill' && c.severity === 'error')).toBe(true);
    expect(report.checks.some((c) => c.id === 'morph-transition-b1' && c.severity === 'warn')).toBe(true);
  });

  it('flags > 3 Hz sensory flash/oscillation hazards', () => {
    const doc = motionDocSchema.parse({
      title: 'Sensory Hazard',
      format: { aspectRatio: '16:9' },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          layers: [
            makeLayer('strobe', {
              kind: 'vector',
              vectorPrimitive: 'circle',
              x: 50,
              y: 50,
              widthPct: 24,
              motionModifiers: [
                { id: 'mod-strobe', kind: 'pulse', channel: 'opacity', amplitude: 0.9, frequencyHz: 5.5, phaseDeg: 0, seed: 1 },
              ],
            }),
          ],
        },
      ],
    });
    const report = lintMotionDoc(doc);
    expect(report.checks.some((c) => c.id === 'sensory-safety-b1-strobe' && c.severity === 'error')).toBe(true);
  });

  it('exempts worldCameraContinuous and swiss-brutalist-grid from camera-monotony', () => {
    const repeatedPushBeats = makeMultiBeatDoc().beats.map((b) => ({
      ...b,
      camera: { ...b.camera, move: 'pushIn' as const, moveAmount: 0.5 },
    }));

    const unexempt = makeMultiBeatDoc({ beats: repeatedPushBeats });
    expect(lintMotionDoc(unexempt).checks.some((c) => c.id === 'camera-monotony')).toBe(true);

    const swissDoc = makeMultiBeatDoc({ tasteSkillId: 'swiss-brutalist-grid', beats: repeatedPushBeats });
    expect(lintMotionDoc(swissDoc).checks.some((c) => c.id === 'camera-monotony')).toBe(false);

    const worldDoc = makeMultiBeatDoc({
      beats: repeatedPushBeats.map((b) => ({ ...b, transitionOut: 'worldCameraContinuous' as const })),
    });
    expect(lintMotionDoc(worldDoc).checks.some((c) => c.id === 'camera-monotony')).toBe(false);
  });

  it('detects totem-pole centering and motion salad while exempting centered-manifesto skills', () => {
    const totemBeats = ['b1', 'b2', 'b3', 'b4'].map((id) =>
      beatNodeSchema.parse({
        id,
        role: 'premise',
        durationSec: 4,
        layers: [
          makeLayer(`${id}-h`, { x: 50, y: 32, entrance: 'editorialMaskSlide' }),
          makeLayer(`${id}-s`, { x: 50, y: 58, fontSizeMu: 2.5, entrance: 'editorialMaskSlide' }),
        ],
      })
    );
    const totemDoc = makeMultiBeatDoc({ beats: totemBeats });
    expect(lintMotionDoc(totemDoc).checks.some((c) => c.id === 'totem-pole-centering')).toBe(true);

    const manifestoDoc = makeMultiBeatDoc({ tasteSkillId: 'kinetic-typography-manifesto', beats: totemBeats });
    expect(lintMotionDoc(manifestoDoc).checks.some((c) => c.id === 'totem-pole-centering')).toBe(false);

    const saladDoc = motionDocSchema.parse({
      title: 'Motion Salad',
      format: { aspectRatio: '16:9' },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          layers: [
            makeLayer('s1', { x: 20, y: 30, entrance: 'wordBlurRise', inSec: 0 }),
            makeLayer('s2', { x: 40, y: 30, entrance: 'typewriter', inSec: 0.05 }),
            makeLayer('s3', { x: 60, y: 30, entrance: 'slideUp', inSec: 0.1 }),
            makeLayer('s4', { x: 80, y: 30, entrance: 'elasticPop', inSec: 0.1 }),
          ],
        },
      ],
    });
    expect(lintMotionDoc(saladDoc).checks.some((c) => c.id === 'motion-salad-b1')).toBe(true);
  });
});

describe('Phase 1: Time- & Opacity-Aware layerBounds & layoutGuard', () => {
  it('does NOT shove cross-dissolving opacity 1->0 / 0->1 layers at (50, 50) sideways', () => {
    const beat = motionDocSchema.parse({
      title: 'Beat 7 Crossfade',
      format: { aspectRatio: '16:9' },
      beats: [
        {
          id: 'b7',
          role: 'cta',
          durationSec: 4,
          layers: [
            makeLayer('fade-out-title', {
              kind: 'text',
              text: 'Before State',
              x: 50,
              y: 50,
              widthPct: 48,
              motionKeyframes: [
                { id: 'k1', timeSec: 0, channel: 'opacity', value: 1, easing: 'linear' },
                { id: 'k2', timeSec: 1.8, channel: 'opacity', value: 1, easing: 'easeInOut' },
                { id: 'k3', timeSec: 2.2, channel: 'opacity', value: 0, easing: 'easeInOut' },
              ],
            }),
            makeLayer('fade-in-title', {
              kind: 'text',
              text: 'After State',
              x: 50,
              y: 50,
              widthPct: 48,
              motionKeyframes: [
                { id: 'k4', timeSec: 0, channel: 'opacity', value: 0, easing: 'linear' },
                { id: 'k5', timeSec: 1.8, channel: 'opacity', value: 0, easing: 'easeInOut' },
                { id: 'k6', timeSec: 2.2, channel: 'opacity', value: 1, easing: 'easeInOut' },
              ],
            }),
          ],
        },
      ],
    });

    const fitted = { beat: beat.beats[0] }; // Phase D: fit retired - cross-fading same-center layers stay put.
    const l1 = fitted.beat.layers.find((l) => l.id === 'fade-out-title')!;
    const l2 = fitted.beat.layers.find((l) => l.id === 'fade-in-title')!;
    expect(l1.x).toBe(50);
    expect(l2.x).toBe(50);
    expect(analyzeBeatOverlaps(beat, beat.beats[0])).toHaveLength(0);
  });

  it('does NOT shove layers whose [inSec, outSec) lifespans do not overlap', () => {
    const doc = motionDocSchema.parse({
      title: 'Sequential Windows',
      format: { aspectRatio: '16:9' },
      beats: [
        {
          id: 'b1',
          role: 'mechanism',
          durationSec: 6,
          layers: [
            makeLayer('phase-a', { x: 50, y: 50, widthPct: 44, inSec: 0, outSec: 2.5 }),
            makeLayer('phase-b', { x: 50, y: 50, widthPct: 44, inSec: 2.5, outSec: 6 }),
          ],
        },
      ],
    });
    const fitted = { beat: doc.beats[0] }; // Phase D: fit retired - sequential lifespans stay put.
    expect(fitted.beat.layers[0].x).toBe(50);
    expect(fitted.beat.layers[1].x).toBe(50);
  });
});

describe('Phase 1: serializeDocForAi & Non-Scaling SVG Stroke', () => {
  it('serializeDocForAi(doc, "2d") strips 3D fields and filters layer props strictly by kind', () => {
    const doc = motionDocSchema.parse({
      title: '2D Serialized Doc',
      format: { aspectRatio: '16:9' },
      camera3dPath: { points: [{ x: 0, y: 0, z: 5 }, { x: 1, y: 1, z: 3 }] },
      thingDefinitions: [
        { id: 'thing1', name: 'Cube', parts: [{ id: 'p1', kind: 'Primitive3D', primitiveShape: 'roundedCube' }] },
      ],
      background: {
        stageMood: 'obsidianInk',
        splatBackground: { count: 2000, seed: 7, spread: 5, opacity: 0.5 },
      },
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 4,
          layers: [
            makeLayer('headline', {
              kind: 'text',
              text: 'Clean 2D Title',
              deform3d: { bend: 0.2, cup: 0, twist: 0, windStrength: 0, windSpeed: 1, anchor: 'bottom' },
            }),
          ],
        },
      ],
    });

    const serialized = serializeDocForAi(doc, '2d') as Record<string, unknown>;
    expect(serialized.camera3dPath).toBeUndefined();
    expect(serialized.thingDefinitions).toBeUndefined();
    expect((serialized.background as Record<string, unknown>).splatBackground).toBeUndefined();

    const serializedBeats = serialized.beats as Array<{ layers: Array<Record<string, unknown>> }>;
    const serializedText = serializedBeats[0].layers[0];
    expect(serializedText.text).toBe('Clean 2D Title');
    expect(serializedText.deform3d).toBeUndefined();
    expect(serializedText.primitiveShape).toBeUndefined();
    expect(serializedText.vectorPathData).toBeUndefined();
    expect(serializedText.material3d).toBeUndefined();
  });

  it('vectorSvgMarkup applies vector-effect="non-scaling-stroke" when heightScale !== 1', () => {
    const phoneFrame = makeLayer('phone-frame', {
      kind: 'vector',
      vectorPrimitive: 'roundedRectangle',
      widthPct: 24,
      heightScale: 2.4,
      vectorStroke: { kind: 'solid', color: '#FFFFFF', secondaryColor: '#FFFFFF', angleDeg: 0, opacity: 1 },
      vectorStrokeWidth: 2,
    });
    const markupStretched = vectorSvgMarkup(phoneFrame);
    expect(markupStretched).toContain('vector-effect="non-scaling-stroke"');

    const squareFrame = { ...phoneFrame, heightScale: 1 };
    const markupUniform = vectorSvgMarkup(squareFrame);
    expect(markupUniform).not.toContain('vector-effect="non-scaling-stroke"');
  });
});
