import { describe, expect, it } from 'vitest';
import { motionDocSchema, stageLayerSchema, type MotionDoc } from '../types/motionDoc';
import {
  StudioCommandRegistry,
  studioCommandRegistry,
} from '../ops/studioCommandRegistry';
import {
  applyLayoutBentoGrid,
  applyLayoutFan,
  applyLayoutRing,
  measureBeatTelemetry,
} from '../ai/layoutMacros';
import { SceneInstructionDeltaTracker } from '../ai/sceneInstructionDelta';
import {
  AGENT_PERSONAS,
  getPersonaConfig,
  resolvePersonaRequestOptions,
} from '../ai/agentPersonas';
import { applyStudioEdit, applyStudioEdits } from '../ai/studioEdits';
import type { ByokConfig } from '../store/studioStore';

function createTestDoc(overrides?: {
  stageMood?: MotionDoc['background']['stageMood'];
  aspectRatio?: MotionDoc['format']['aspectRatio'];
}): MotionDoc {
  return motionDocSchema.parse({
    id: 'test-phase05-doc',
    title: 'Phase 0.5 Test Film',
    format: {
      aspectRatio: overrides?.aspectRatio ?? '16:9',
      resolutionTier: '1080p',
      fps: 30,
    },
    background: {
      stageMood: overrides?.stageMood ?? 'obsidianInk',
      family: 'grid',
      preset: 'swissHairlineGrid',
    },
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        displayName: 'Hook Beat',
        durationSec: 4,
        layers: [
          stageLayerSchema.parse({
            id: 'card-1',
            kind: 'shape',
            name: 'Card 1',
            x: 50,
            y: 50,
            widthPct: 18,
            customColor: '#1E2436',
          }),
          stageLayerSchema.parse({
            id: 'card-2',
            kind: 'shape',
            name: 'Card 2',
            x: 50,
            y: 50,
            widthPct: 18,
            customColor: '#1E2436',
          }),
          stageLayerSchema.parse({
            id: 'card-3',
            kind: 'shape',
            name: 'Card 3',
            x: 50,
            y: 50,
            widthPct: 18,
            customColor: '#1E2436',
          }),
          stageLayerSchema.parse({
            id: 'card-4',
            kind: 'shape',
            name: 'Card 4',
            x: 50,
            y: 50,
            widthPct: 18,
            customColor: '#1E2436',
          }),
        ],
      },
      {
        id: 'beat-2',
        role: 'mechanism',
        displayName: 'Second Beat',
        durationSec: 5,
        layers: [
          stageLayerSchema.parse({
            id: 'headline-2',
            kind: 'text',
            name: 'Headline 2',
            text: 'Crystal Clear Contrast',
            x: 50,
            y: 30,
            widthPct: 60,
            colorTone: 'primary',
          }),
        ],
      },
    ],
  });
}

describe('Phase 0.5 Unified Command Registry', () => {
  it('supports register, get, list filtering, search, dispatch, and AI tool index', () => {
    const registry = new StudioCommandRegistry();
    registry.register({
      id: 'custom.echo',
      title: 'Echo Document',
      description: 'Returns document unchanged with echo note.',
      category: 'qa',
      keywords: ['inspect', 'ping', 'diagnostic'],
      aiCallable: true,
      execute: (doc, args) => ({
        doc,
        summary: `echo:${(args.targetIds ?? []).join(',')}`,
        telemetry: { count: doc.beats.length },
      }),
    });
    registry.register({
      id: 'view.toggleGuides',
      title: 'Toggle Safe Zone Guides',
      description: 'UI-only viewport guide toggle.',
      category: 'view',
      keywords: ['guides', 'overlay'],
      aiCallable: false,
      execute: (doc) => ({ doc, summary: 'toggled' }),
    });

    expect(registry.get('custom.echo')?.title).toBe('Echo Document');
    expect(registry.list()).toHaveLength(2);
    expect(registry.list({ category: 'qa' })).toHaveLength(1);
    expect(registry.list({ aiCallableOnly: true }).map((c) => c.id)).toEqual(['custom.echo']);

    // Search across id, title, description, keywords
    expect(registry.search('diagnostic').map((c) => c.id)).toEqual(['custom.echo']);
    expect(registry.search('safe guides').map((c) => c.id)).toEqual(['view.toggleGuides']);
    expect(registry.search('')).toHaveLength(2);

    const doc = createTestDoc();
    const res = registry.dispatch('custom.echo', doc, { targetIds: ['beat-1'] });
    expect(res.summary).toBe('echo:beat-1');
    expect(res.telemetry).toEqual({ count: 2 });

    expect(() => registry.dispatch('missing.cmd', doc)).toThrow(/Unknown studio command/);

    const index = registry.formatAiToolIndex();
    expect(index).toContain('- custom.echo [qa]: Returns document unchanged with echo note.');
    expect(index).not.toContain('view.toggleGuides');
  });

  it('pre-populates default studioCommandRegistry with core studioEdits and layout macros', () => {
    const expectedIds = [
      'patchProject',
      'patchBeat',
      'patchLayer',
      'addLayer',
      'deleteLayer',
      'layoutRing',
      'layoutFan',
      'layoutBentoGrid',
      'measureBeatTelemetry',
    ];
    for (const id of expectedIds) {
      expect(studioCommandRegistry.get(id)).toBeDefined();
    }

    const aiIndex = studioCommandRegistry.formatAiToolIndex();
    expect(aiIndex).toContain('layoutRing [layout]');
    expect(aiIndex).toContain('layoutFan [layout]');
    expect(aiIndex).toContain('layoutBentoGrid [layout]');
    expect(aiIndex).toContain('measureBeatTelemetry [qa]');

    const doc = createTestDoc();
    const result = studioCommandRegistry.dispatch('layoutFan', doc, {
      targetIds: ['card-1', 'card-2', 'card-3'],
      options: { maxTiltDeg: 12 },
    });
    expect(result.summary).toContain('layoutFan');
    const c1 = result.doc.beats[0].layers.find((l) => l.id === 'card-1')!;
    const c3 = result.doc.beats[0].layers.find((l) => l.id === 'card-3')!;
    expect(c1.rotationDeg).toBe(-12);
    expect(c3.rotationDeg).toBe(12);
  });
});

describe('Phase 0.5 Deterministic CodeMode Layout Macros', () => {
  it('applyLayoutRing places layers on an ellipse with optional depth scale and tangent rotation', () => {
    const doc = createTestDoc();
    const res = applyLayoutRing(doc, 'beat-1', ['card-1', 'card-2', 'card-3', 'card-4'], {
      centerX: 50,
      centerY: 50,
      radiusXPct: 20,
      radiusYPct: 20,
      startAngleDeg: -90,
      scaleByDepth: true,
      rotateToTangent: true,
    });

    expect(res.placedCount).toBe(4);
    // Input doc is not mutated
    expect(doc.beats[0].layers[0].x).toBe(50);
    expect(doc.beats[0].layers[0].y).toBe(50);

    const [top, right, bottom, left] = res.doc.beats[0].layers;
    // -90 deg = top (50, 30), 0 deg = right (70, 50), 90 deg = bottom (50, 70), 180 deg = left (30, 50)
    expect(top.x).toBe(50);
    expect(top.y).toBe(30);
    expect(right.x).toBe(70);
    expect(right.y).toBe(50);
    expect(bottom.x).toBe(50);
    expect(bottom.y).toBe(70);
    expect(left.x).toBe(30);
    expect(left.y).toBe(50);

    // Depth scale: bottom closer (larger scale & z) than top
    expect(bottom.scale).toBeGreaterThan(top.scale);
    expect(bottom.z).toBeGreaterThan(top.z);

    // Tangent rotation: top (-90 + 90 = 0), right (0 + 90 = 90)
    expect(top.rotationDeg).toBe(0);
    expect(right.rotationDeg).toBe(90);

    expect(res.bounds).toEqual({ minX: 30, maxX: 70, minY: 30, maxY: 70 });
  });

  it('applyLayoutFan fans cards symmetrically with ±12° tilt, arc lift, and clean z-order', () => {
    const doc = createTestDoc();
    const res = applyLayoutFan(doc, 'beat-1', ['card-1', 'card-2', 'card-3'], {
      centerX: 50,
      centerY: 56,
      spreadXPct: 40,
      arcLiftPct: 6,
      maxTiltDeg: 12,
    });

    expect(res.placedCount).toBe(3);
    const [leftCard, centerCard, rightCard] = res.doc.beats[0].layers;

    expect(leftCard.x).toBe(30);
    expect(centerCard.x).toBe(50);
    expect(rightCard.x).toBe(70);

    // Center card lifted higher (smaller y) than outer wings
    expect(centerCard.y).toBe(50);
    expect(leftCard.y).toBe(56);
    expect(rightCard.y).toBe(56);

    // Symmetric tilt
    expect(leftCard.rotationDeg).toBe(-12);
    expect(centerCard.rotationDeg).toBe(0);
    expect(rightCard.rotationDeg).toBe(12);

    // Clean z-order: center card on top
    expect(centerCard.z).toBeGreaterThan(leftCard.z);
    expect(leftCard.z).toBe(rightCard.z);
  });

  it('applyLayoutBentoGrid computes exact non-overlapping tiles inside safe zones', () => {
    const doc = createTestDoc({ aspectRatio: '16:9' });
    const res = applyLayoutBentoGrid(doc, 'beat-1', ['card-1', 'card-2', 'card-3', 'card-4'], {
      columns: 2,
      gapPct: 4,
    });

    expect(res.placedCount).toBe(4);
    expect(res.columns).toBe(2);
    expect(res.rows).toBe(2);
    // 16:9 safe zone is left=7, right=93 -> availW=86; (86 - 4)/2 = 41
    expect(res.cellWidthPct).toBe(41);

    const [c1, c2, c3, c4] = res.doc.beats[0].layers;
    expect(c1.widthPct).toBe(41);
    expect(c2.widthPct).toBe(41);
    // Non-overlapping horizontal gap between column 0 and column 1
    expect(c2.x - c1.x).toBeCloseTo(45, 1);
    expect(c1.y).toBe(c2.y);
    expect(c3.y).toBe(c4.y);
    expect(c3.y).toBeGreaterThan(c1.y);
  });

  it('measureBeatTelemetry detects overlaps, safe-zone overflows, and WCAG contrast violations', () => {
    const doc = motionDocSchema.parse({
      id: 'telemetry-test',
      title: 'Telemetry Test',
      format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30 },
      background: {
        stageMood: 'obsidianInk', // dark stage (#0A0C14)
        family: 'grid',
        preset: 'swissHairlineGrid',
      },
      beats: [
        {
          id: 'beat-qa',
          role: 'hook',
          displayName: 'QA Beat',
          durationSec: 4,
          layers: [
            // Dark text on dark stage -> guaranteed WCAG contrast warning
            stageLayerSchema.parse({
              id: 'dark-text-on-dark',
              kind: 'text',
              name: 'Dark Text',
              text: 'Invisible dark text',
              x: 50,
              y: 45,
              widthPct: 40,
              colorTone: 'custom',
              customColor: '#111520',
            }),
            // Overlapping text at same center -> triggers overlappingPairs
            stageLayerSchema.parse({
              id: 'bright-text-overlapping',
              kind: 'text',
              name: 'Bright Text',
              text: 'Readable bright text',
              x: 50,
              y: 45,
              widthPct: 40,
              colorTone: 'custom',
              customColor: '#FFFFFF',
            }),
            // Light card with dark text on top -> good local contrast, no warning!
            stageLayerSchema.parse({
              id: 'light-card',
              kind: 'shape',
              name: 'Light Card',
              x: 50,
              y: 80,
              z: 0,
              widthPct: 30,
              fillMode: 'solid',
              customColor: '#FFFFFF',
            }),
            stageLayerSchema.parse({
              id: 'dark-text-on-light-card',
              kind: 'text',
              name: 'Card Label',
              text: 'Dark ink on white card',
              x: 50,
              y: 80,
              z: 5,
              widthPct: 24,
              colorTone: 'custom',
              customColor: '#0B0D14',
            }),
            // Out of safe zone layer near top-left edge
            stageLayerSchema.parse({
              id: 'edge-overflow',
              kind: 'shape',
              name: 'Edge Overflow',
              x: 2,
              y: 2,
              widthPct: 20,
            }),
          ],
        },
      ],
    });

    const report = measureBeatTelemetry(doc, 'beat-qa');
    expect(report.beatId).toBe('beat-qa');
    expect(report.durationSec).toBe(4);
    expect(report.layerCount).toBe(5);
    expect(report.backgroundHex).toBe('#0A0C14');

    // Dark text on dark stage flagged
    const darkWarning = report.contrastWarnings.find((w) => w.layerId === 'dark-text-on-dark');
    expect(darkWarning).toBeDefined();
    expect(darkWarning!.bgHex).toBe('#0A0C14');
    expect(darkWarning!.ratio).toBeLessThan(4.5);

    // Bright text on dark stage & dark text on white card NOT flagged
    expect(report.contrastWarnings.some((w) => w.layerId === 'bright-text-overlapping')).toBe(false);
    expect(report.contrastWarnings.some((w) => w.layerId === 'dark-text-on-light-card')).toBe(false);

    // Overlapping pair detected
    expect(
      report.overlappingPairs.some(
        ([a, b]) =>
          (a === 'dark-text-on-dark' && b === 'bright-text-overlapping') ||
          (b === 'dark-text-on-dark' && a === 'bright-text-overlapping')
      )
    ).toBe(true);

    // Edge overflow flagged as outOfSafeZone
    const overflowBox = report.boxes.find((b) => b.id === 'edge-overflow');
    expect(overflowBox?.outOfSafeZone).toBe(true);
  });
});

describe('Phase 0.5 SceneInstructionDeltaTracker', () => {
  it('emits full initial snapshot, empty delta when unchanged, and minimal keyed diff on mutation', () => {
    const tracker = new SceneInstructionDeltaTracker();
    const doc = createTestDoc();

    const first = tracker.buildDelta(doc, { activeBeatId: 'beat-1', dimensionProfile: '2d+3d' });
    expect(first.isInitial).toBe(true);
    expect(first.changedKeys).toEqual([
      'm2m/format',
      'm2m/taste-skill',
      'm2m/assets',
      'm2m/beat:beat-1',
      'm2m/beat:beat-2',
    ]);
    expect(first.turnDelta).toContain('+format');
    expect(first.turnDelta).toContain('+beat beat-1');
    expect(first.turnDelta).toContain('+beat beat-2');

    // Second call with unchanged doc: byte-identical stablePrefix, zero changed keys
    const second = tracker.buildDelta(doc, { activeBeatId: 'beat-2', dimensionProfile: '2d+3d' });
    expect(second.isInitial).toBe(false);
    expect(second.stablePrefix).toBe(first.stablePrefix);
    expect(second.changedKeys).toEqual([]);
    expect(second.turnDelta).toBe('');

    // Mutate only beat-2
    const mutated = structuredClone(doc);
    mutated.beats[1].layers[0].text = 'Updated Headline';
    const third = tracker.buildDelta(mutated, { activeBeatId: 'beat-2', dimensionProfile: '2d+3d' });
    expect(third.isInitial).toBe(false);
    expect(third.stablePrefix).toBe(first.stablePrefix);
    expect(third.changedKeys).toEqual(['m2m/beat:beat-2']);
    expect(third.turnDelta).toContain('~beat beat-2');
    expect(third.turnDelta).not.toContain('beat-1');

    // Change format & taste-skill profile
    mutated.title = 'Renamed Film';
    const fourth = tracker.buildDelta(mutated, { dimensionProfile: '3d' });
    expect(fourth.changedKeys).toEqual(['m2m/format', 'm2m/taste-skill']);
    expect(fourth.turnDelta).toContain('~format');
    expect(fourth.turnDelta).toContain('~taste-skill');

    // Reset returns to initial mode
    tracker.reset();
    const afterReset = tracker.buildDelta(mutated);
    expect(afterReset.isInitial).toBe(true);
    expect(afterReset.changedKeys.length).toBeGreaterThanOrEqual(5);
  });
});

describe('Phase 0.5 Agent Personas', () => {
  it('exposes calibrated director, animator, and critic personas and resolves BYOK request options', () => {
    expect(AGENT_PERSONAS.director.temperature).toBe(0.35);
    expect(AGENT_PERSONAS.director.reasoningEffort).toBe('high');
    expect(AGENT_PERSONAS.director.maxOutputTokens).toBe(8192);

    expect(AGENT_PERSONAS.animator.temperature).toBe(0.25);
    expect(AGENT_PERSONAS.animator.reasoningEffort).toBe('low');
    expect(AGENT_PERSONAS.animator.maxOutputTokens).toBe(16384);

    expect(AGENT_PERSONAS.critic.temperature).toBe(0.15);
    expect(AGENT_PERSONAS.critic.reasoningEffort).toBe('medium');
    expect(AGENT_PERSONAS.critic.maxOutputTokens).toBe(4096);

    expect(getPersonaConfig('critic')).toEqual(AGENT_PERSONAS.critic);

    const baseByok: ByokConfig = {
      providerId: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5',
      rememberKeyLocally: false,
      apiKey: 'sk-test',
    };

    const resolvedDirector = resolvePersonaRequestOptions('director', baseByok);
    expect(resolvedDirector.temperature).toBe(0.35);
    expect(resolvedDirector.reasoningEffort).toBe('high');
    expect(resolvedDirector.maxOutputTokens).toBe(8192);
    expect(resolvedDirector.byok.reasoningEffort).toBe('high');
    // Does not mutate input byok
    expect(baseByok.reasoningEffort).toBeUndefined();
  });
});

describe('Phase 0.5 studioEdits integration for layout macros & telemetry', () => {
  it('executes layoutRing, layoutFan, layoutBentoGrid, and measureBeatTelemetry via applyStudioEdit', () => {
    const doc = createTestDoc();

    const ringNotes: string[] = [];
    const ringed = applyStudioEdit(
      doc,
      {
        operation: 'layoutRing',
        targetIds: ['card-1', 'card-2', 'card-3', 'card-4'],
        options: { radiusXPct: 22, radiusYPct: 22, startAngleDeg: -90 },
      },
      ringNotes
    );
    expect(ringNotes[0]).toContain('layoutRing placed 4 layer(s)');
    expect(ringed.beats[0].layers[0].y).toBe(28);

    const fanNotes: string[] = [];
    const fanned = applyStudioEdit(
      doc,
      {
        operation: 'layoutFan',
        targetIds: ['beat-1'],
        options: { layerIds: ['card-1', 'card-2', 'card-3'], maxTiltDeg: 10 },
      },
      fanNotes
    );
    expect(fanNotes[0]).toContain('layoutFan placed 3 layer(s)');
    expect(fanned.beats[0].layers[0].rotationDeg).toBe(-10);
    expect(fanned.beats[0].layers[2].rotationDeg).toBe(10);

    const bentoNotes: string[] = [];
    const bento = applyStudioEdit(
      doc,
      {
        operation: 'layoutBentoGrid',
        targetIds: ['card-1', 'card-2', 'card-3', 'card-4'],
        options: { columns: 2, gapPct: 2 },
      },
      bentoNotes
    );
    expect(bentoNotes[0]).toContain('layoutBentoGrid placed 4 layer(s)');
    expect(bento.beats[0].layers[0].widthPct).toBe(42);

    const telemetryNotes: string[] = [];
    const inspected = applyStudioEdits(
      bento,
      [{ operation: 'measureBeatTelemetry', targetIds: ['beat-1'], options: {} }],
      undefined,
      telemetryNotes
    );
    // Does not mutate doc
    expect(inspected).toEqual(bento);
    expect(telemetryNotes[0]).toContain('measureBeatTelemetry(beat-1): 4 layers');
  });
});
