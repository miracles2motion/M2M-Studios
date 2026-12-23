/**
 * Phase 1 Gate 1 — Responsive Compiler & HeroCanvas (spec Part 10).
 *
 * A 10-beat SceneTree film (including HeroCanvas vector + 3D beats) compiles
 * to 9:16, 16:9 and 1:1 with:
 *   - 0 sibling text overlaps
 *   - 0 mid-word wraps
 *   - 0 chrome/watermark collisions
 *   - 0 post-camera text clips even at camera.zoom 1.35
 *
 * Deterministic: same tree + same doc → identical layers on recompile.
 */
import { describe, expect, it } from 'vitest';
import { compileSceneTree, fitText, resolveTypeScaleMu, safeChromeInsets } from '../layout/compiler';
import { enforceCameraSafe } from '../layout/cameraSafe';
import { auditBeatGeometry } from '../layout/geometryAudit';
import { parseSceneTree, type SceneArtLayer, type SceneStageRoot } from '../layout/sceneTree';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { motionDocSchema, type AspectRatio, type BeatNode } from '../types/motionDoc';

const skill = getSkillById('swiss-brutalist-grid')!;
const ASPECTS: AspectRatio[] = ['9:16', '16:9', '1:1'];

function longHeadline(): string {
  return 'An application programming interface is a contract between two pieces of software';
}

/** 10 declarative beats: text, hero vector, hero 3D, metric, widget, skill component, grid, row, stack, footer. */
function buildTrees(): Array<{ id: string; tree: SceneStageRoot }> {
  const componentId = skill.components?.[0]?.id ?? 'swiss-hero-title';
  const artboard = (id: string, art: SceneArtLayer[]): SceneStageRoot => ({
    node: 'StageRoot',
    flow: 'autoSplitToStack',
    gap: 'normal',
    children: [
      { node: 'Column', gap: 'normal', children: [
        { node: 'Text', id: `${id}-kicker`, typeScale: 'caption', text: 'M2M FIELD NOTE', align: 'left' },
        { node: 'Text', id: `${id}-headline`, typeScale: 'headline', text: longHeadline(), align: 'left', maxLines: 3 },
        { node: 'Text', id: `${id}-body`, typeScale: 'body', text: 'Software talks through typed requests and typed responses; neither side trusts the other to guess.', align: 'left' },
      ] },
      { node: 'HeroCanvas', id: `${id}-hero`, minHeightPct: 26, artLayers: art },
    ],
  });

  return [
    { id: 'b1', tree: { node: 'StageRoot', flow: 'centeredStatement', gap: 'normal', children: [
      { node: 'Text', id: 'b1-kicker', typeScale: 'caption', text: 'CHAPTER ONE', align: 'center' },
      { node: 'Text', id: 'b1-display', typeScale: 'display', text: 'What’s an API?', align: 'center' },
      { node: 'Text', id: 'b1-sub', typeScale: 'subtitle', text: 'A two-minute field guide for people who build things.', align: 'center' },
    ] } },
    { id: 'b2', tree: { node: 'StageRoot', flow: 'column', gap: 'normal', children: [
      { node: 'Text', id: 'b2-headline', typeScale: 'headline', text: 'Two programs, one agreement', align: 'left' },
      { node: 'Text', id: 'b2-body', typeScale: 'body', text: 'An API defines what you may ask, what you get back, and what happens when you ask for too much.', align: 'left' },
    ] } },
    { id: 'b3', tree: artboard('b3', [
      { id: 'b3-vector', kind: 'vector', name: 'contract glyph', vectorPrimitive: 'path', vectorPathData: 'M100 40 L180 160 L20 160 Z', vectorViewBox: '0 0 200 200', x: 500, y: 500, width: 520, z: 1 },
      { id: 'b3-mark', kind: 'shape', shapeKind: 'circleOrb', name: 'seal', x: 780, y: 250, width: 160, z: 2 },
    ]) },
    { id: 'b4', tree: artboard('b4', [
      { id: 'b4-model', kind: 'model3d', name: 'device', modelId: 'phone-modern-glass', x: 500, y: 480, width: 560, z: 1 },
    ]) },
    { id: 'b5', tree: { node: 'StageRoot', flow: 'column', gap: 'normal', children: [
      { node: 'Text', id: 'b5-headline', typeScale: 'headline', text: 'Latency is a design material', align: 'left' },
      { node: 'Metric', id: 'b5-metric', value: '42ms', label: 'median round trip', align: 'center' },
      { node: 'Text', id: 'b5-body', typeScale: 'body', text: 'Every hop you add is time a person spends waiting for your interface to answer.', align: 'left' },
    ] } },
    { id: 'b6', tree: { node: 'StageRoot', flow: 'column', gap: 'normal', children: [
      { node: 'Text', id: 'b6-headline', typeScale: 'headline', text: 'Read the contract, not the hype', align: 'left' },
      { node: 'Widget', id: 'b6-widget', widgetKind: 'OdometerStat', widgetTitle: 'Requests today', widgetData: { primaryText: '18,402', secondaryText: '+12% vs yesterday' }, minHeightPct: 18 },
    ] } },
    { id: 'b7', tree: { node: 'StageRoot', flow: 'column', gap: 'normal', children: [
      { node: 'Text', id: 'b7-headline', typeScale: 'headline', text: 'The skill stamps the surface', align: 'left' },
      { node: 'SkillComponent', id: 'b7-comp', componentRef: componentId, minHeightPct: 20 },
      { node: 'Text', id: 'b7-body', typeScale: 'body', text: 'Component references resolve against the active skill catalog — never against guessed ids.', align: 'left' },
    ] } },
    { id: 'b8', tree: { node: 'StageRoot', flow: 'column', gap: 'normal', children: [
      { node: 'Text', id: 'b8-headline', typeScale: 'headline', text: 'Three rules that survive review', align: 'left' },
      { node: 'Grid', id: 'b8-grid', columns: 2, gap: 'tight', children: [
        { node: 'Text', id: 'b8-a', typeScale: 'body', text: 'Name the resource.', align: 'left' },
        { node: 'Text', id: 'b8-b', typeScale: 'body', text: 'Expect failure.', align: 'left' },
        { node: 'Text', id: 'b8-c', typeScale: 'body', text: 'Version everything.', align: 'left' },
        { node: 'Text', id: 'b8-d', typeScale: 'body', text: 'Paginate by default.', align: 'left' },
      ] },
    ] } },
    { id: 'b9', tree: { node: 'StageRoot', flow: 'autoSplitToStack', gap: 'normal', children: [
      { node: 'Text', id: 'b9-headline', typeScale: 'headline', text: 'Ship the smallest honest contract', align: 'left' },
      { node: 'HeroCanvas', id: 'b9-hero', minHeightPct: 24, artLayers: [
        { id: 'b9-vector', kind: 'vector', name: 'arrow', vectorPrimitive: 'path', vectorPathData: 'M20 100 L180 100 L120 40 M120 160 L180 100', vectorViewBox: '0 0 200 200', x: 500, y: 500, width: 480, z: 1 },
      ] },
      { node: 'Text', id: 'b9-body', typeScale: 'body', text: 'A narrow endpoint that does one thing beats a sprawling surface nobody can safely call.', align: 'left' },
    ] } },
    { id: 'b10', tree: { node: 'StageRoot', flow: 'column', gap: 'normal', children: [
      { node: 'Text', id: 'b10-headline', typeScale: 'title', text: 'Now you can read the docs on purpose', align: 'left' },
      { node: 'Text', id: 'b10-caption', typeScale: 'caption', text: 'M2M Studios · Field Notes · 010', align: 'left' },
    ] } },
  ];
}

function baseRawDoc(aspect: string): Record<string, unknown> {
  return {
    title: 'Gate 1 — What’s an API?',
    format: { aspectRatio: aspect },
    tasteSkillId: skill.id,
    watermark: { enabled: true, position: 'bottomRight' },
    globalLayers: [
      { id: 'g-folio', kind: 'text', name: 'folio', text: 'FIELD NOTES · 001', x: 84, y: 91, widthPct: 16, fontSizeMu: 2.4, align: 'right', z: 40 },
      { id: 'g-telemetry', kind: 'text', name: 'telemetry', text: 'API-101 · REC', x: 12, y: 91, widthPct: 18, fontSizeMu: 2.4, align: 'left', z: 40 },
    ],
    beats: buildTrees().map(({ id, tree }) => ({
      id,
      displayName: id,
      sceneTree: tree,
      camera: { zoom: 1.35, move: 'pushIn', moveAmount: 1 },
      layers: [],
    })),
  };
}

describe('Phase 1 Gate 1 — responsive SceneTree compiler + HeroCanvas', () => {
  for (const aspect of ASPECTS) {
    it(`compiles the 10-beat film to ${aspect} with zero overlaps, wraps, chrome collisions and post-camera clips`, () => {
      const raw = baseRawDoc(aspect);
      const doc = motionDocSchema.parse(raw);
      const diagnostics: string[] = [];
      const cameraNotes: string[] = [];

      const beats: BeatNode[] = doc.beats.map((beat, index) => {
        const compiled = compileSceneTree(beat.sceneTree, {
          aspectRatio: aspect,
          doc,
          beatId: beat.id,
          beatNumber: index + 1,
          skill,
        });
        diagnostics.push(...compiled.diagnostics);
        const candidate: BeatNode = { ...beat, layers: compiled.layers };
        const locked = enforceCameraSafe(candidate, { aspectRatio: aspect });
        cameraNotes.push(...locked.notes);
        return locked.beat;
      });

      const finalDoc = motionDocSchema.parse({ ...doc, beats });

      // Every beat compiled to native layers.
      expect(finalDoc.beats).toHaveLength(10);
      for (const beat of finalDoc.beats) {
        expect(beat.layers.length, `beat ${beat.id} produced no layers`).toBeGreaterThan(0);
        expect(beat.layers.some((layer) => layer.kind === 'text')).toBe(true);
      }

      // HeroCanvas beats carry grouped vector/3D layers under hero:<beat>:<canvas>.
      const b3 = finalDoc.beats.find((beat) => beat.id === 'b3')!;
      expect(b3.layers.some((layer) => layer.groupId === 'hero:b3:b3-hero' && layer.kind === 'vector')).toBe(true);
      // v0.14.05 (3B): the HeroCanvas is an INVISIBLE bounds box — no stroked
      // `frameBox` artboard layer is emitted; `hero:<beat>:<canvas>` carries it.
      expect(b3.layers.some((layer) => layer.shapeKind === 'frameBox' && /^hero:/.test(layer.groupId ?? ''))).toBe(false);
      const b4 = finalDoc.beats.find((beat) => beat.id === 'b4')!;
      expect(b4.layers.some((layer) => layer.kind === 'model3d' && layer.groupId === 'hero:b4:b4-hero')).toBe(true);
      const b6 = finalDoc.beats.find((beat) => beat.id === 'b6')!;
      expect(b6.layers.some((layer) => layer.kind === 'widget')).toBe(true);
      expect(b6.layers.some((layer) => layer.name === 'b6-widget plate')).toBe(true);
      const b7 = finalDoc.beats.find((beat) => beat.id === 'b7')!;
      const componentLayer = b7.layers.find((layer) => layer.componentRef);
      expect(componentLayer).toBeDefined();
      expect(skill.components?.map((component) => component.id)).toContain(componentLayer!.componentRef);

      // Deterministic recompile — same tree + doc → identical layers.
      const again = compileSceneTree(buildTrees()[0].tree, { aspectRatio: aspect, doc, beatId: 'b1', beatNumber: 1, skill });
      const firstB1 = compileSceneTree(buildTrees()[0].tree, { aspectRatio: aspect, doc, beatId: 'b1', beatNumber: 1, skill });
      expect(JSON.stringify(again.layers)).toBe(JSON.stringify(firstB1.layers));

      // Geometry audit: 0 overlaps / mid-word wraps / chrome collisions / camera clips.
      const findings = finalDoc.beats.flatMap((beat) =>
        auditBeatGeometry(beat, finalDoc, { aspectRatio: aspect, sceneTreeBacked: true }),
      );
      expect(findings.filter((finding) => finding.kind === 'textOverlap')).toEqual([]);
      expect(findings.filter((finding) => finding.kind === 'midWordBreak')).toEqual([]);
      expect(findings.filter((finding) => finding.kind === 'chromeCollision')).toEqual([]);
      expect(findings.filter((finding) => finding.kind === 'cameraClip')).toEqual([]);
      expect(findings.filter((finding) => finding.kind === 'emptyBox')).toEqual([]);

      // Diagnostics stay clean — no error/failed/invalid chatter (e.g. hallucinated componentRefs).
      expect(diagnostics.filter((line) => /error|failed|invalid/i.test(line))).toEqual([]);

      // The lock engaged on zoom 1.35 (clamped ≤1.35) and produced zero residuals.
      expect(cameraNotes.length).toBeGreaterThan(0);
      for (const beat of finalDoc.beats) {
        expect(beat.camera.zoom).toBeLessThanOrEqual(1.35);
        expect(beat.camera.zoom).toBeGreaterThanOrEqual(0.6);
      }
    });
  }

  it('safeChromeInsets keeps content clear of skill bands, side rails and the watermark', () => {
    const doc = motionDocSchema.parse(baseRawDoc('9:16'));
    const rect = safeChromeInsets({ aspectRatio: '9:16', doc, beatId: 'b1', beatNumber: 1, skill });
    expect(rect.x0).toBeGreaterThanOrEqual(4);
    expect(rect.y0).toBeGreaterThanOrEqual(4);
    expect(rect.x1).toBeLessThanOrEqual(96);
    expect(rect.y1).toBeLessThanOrEqual(96);
    // Footer chrome at y91 pulls the content bottom above the folio band.
    expect(rect.y1).toBeLessThan(89);
    // Left rail telemetry (x12, y91) must NOT squeeze the horizontal band.
    expect(rect.x0).toBeLessThanOrEqual(8);
  });

  it('optical fitter never breaks mid-word and shrinks to the floor before failing', () => {
    const fit = fitText({
      text: 'uncharacteristicallylongword plus a sentence that must wrap across several lines without ever slicing a token',
      fontSizeMu: 12,
      widthPct: 28,
      orientation: '9:16',
      maxLines: 4,
    });
    expect(fit.midWordBreak).toBe(false);
    expect(fit.lineCount).toBeGreaterThanOrEqual(1);
    expect(fit.fontSizeMu).toBeLessThanOrEqual(12);
    expect(fit.fontSizeMu).toBeGreaterThanOrEqual(1.4);

    // Portrait display type steps down vs landscape (optical sizing).
    expect(resolveTypeScaleMu('display', '9:16')).toBeLessThan(resolveTypeScaleMu('display', '16:9'));
    expect(resolveTypeScaleMu('body', '9:16')).toBeCloseTo(resolveTypeScaleMu('body', '16:9'), 5);
  });

  it('sceneTree round-trips through parseSceneTree (schema-valid AST)', () => {
    const { tree } = buildTrees()[2];
    const parsed = parseSceneTree(JSON.parse(JSON.stringify(tree)));
    expect(parsed.node).toBe('StageRoot');
    expect(() => parseSceneTree({ node: 'Nope' })).toThrow();
  });
});
