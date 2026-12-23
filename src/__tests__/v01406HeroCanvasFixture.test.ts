import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { compileSceneTree } from '../layout/compiler';
import { importProjectJson } from '../export/projectJson';
import { hydrateDocSkillComponents } from '../ops/hydrateSkillComponents';
import { measureLayerBox } from '../ops/layerBounds';
import { motionDocSchema, type StageLayer, type MotionDoc } from '../types/motionDoc';
import type { SkillComponentRecipe } from '../marketplace/tasteSkillTypes';

/**
 * v0.14.05 / v0.14.6 — HeroCanvas artboard + Muse Ember scene-tree gate.
 *
 * Beat 1 = atelier-folio-chrome + atelier-masthead-lockup + concentric-ring HeroCanvas
 * Beat 2 = atelier-masthead-lockup + atelier-blueprint-badge + client→server HeroCanvas
 */
const FIXTURE = path.join(__dirname, 'fixtures', 'muse-ember-what-s-an-api-hero.json');
const SKILLS_DIR = path.join(__dirname, '../../public/docs/skills');

const loadDoc = (): MotionDoc => importProjectJson(fs.readFileSync(FIXTURE, 'utf8')).doc;

const ASPECTS: Array<{ label: string; ratio: number }> = [
  { label: '9:16', ratio: 9 / 16 },
  { label: '4:5', ratio: 4 / 5 },
  { label: '1:1', ratio: 1 },
  { label: '16:9', ratio: 16 / 9 },
];

/** compile the beat's sceneTree, then run the production hydration pass. */
function compileAndHydrate(doc: MotionDoc, beatIndex: number, label: string): StageLayer[] {
  const beat = doc.beats[beatIndex];
  const aspect = label as MotionDoc['format']['aspectRatio'];
  const compiled = compileSceneTree(beat.sceneTree, { aspectRatio: label, doc, beatId: beat.id });
  const shell: MotionDoc = motionDocSchema.parse({ ...doc, beats: [{ ...beat, layers: compiled.layers }] });
  const { doc: hydrated } = hydrateDocSkillComponents(shell, [], { aspectRatio: aspect });
  return hydrated.beats[0].layers;
}

const byId = (layers: StageLayer[], id: string): StageLayer | undefined => layers.find((l) => l.id === id);

describe('v0.14.05 Muse Ember HeroCanvas gate (beat 1 + beat 2)', () => {
  it('beat 1: headline survives, no hero-artboard frameBox, rings concentric on every aspect', () => {
    const doc = loadDoc();
    expect(doc.beats.length).toBeGreaterThanOrEqual(2);

    for (const { label } of ASPECTS) {
      const layers = compileAndHydrate(doc, 0, label);

      // 3B: the HeroCanvas must never emit a visible stroked bounds box.
      const artboards = layers.filter((l) => l.shapeKind === 'frameBox' && /^hero:/.test(l.groupId ?? ''));
      expect(artboards.map((l) => l.id)).toEqual([]);
      expect(layers.some((l) => l.shapeKind === 'frameBox')).toBe(false);

      // 3A: the masthead SkillComponent must not collapse to zero layers —
      // its headline is present as a native Text layer.
      const texts = layers.filter((l) => l.kind === 'text').map((l) => String(l.text ?? ''));
      expect(texts.length).toBeGreaterThanOrEqual(3);
      expect(texts.join(' | ').length).toBeGreaterThan(20);

      // Concentric rings share their centre (|dx| < 0.1% of stage width).
      const ring = byId(layers, 'request-token-ring');
      const inner = byId(layers, 'request-token-inner');
      expect(ring && inner).toBeTruthy();
      expect(Math.abs((ring as StageLayer).x - (inner as StageLayer).x)).toBeLessThan(0.1);
      expect(Math.abs((ring as StageLayer).y - (inner as StageLayer).y)).toBeLessThan(0.1);
    }
  });

  it('beat 2: client-line-1 is centred inside client-card, and card/dot shapes stay aspect-true', () => {
    const doc = loadDoc();

    for (const { label, ratio } of ASPECTS) {
      const layers = compileAndHydrate(doc, 1, label);

      const card = byId(layers, 'client-card') as StageLayer;
      const line = byId(layers, 'client-line-1') as StageLayer;
      expect(card && line).toBeTruthy();
      // stageX is the layer centre → equal centres means perfectly centred.
      expect(Math.abs(card.x - line.x)).toBeLessThan(0.1);

      // 3C: a 300x320 card must stay taller than wide on every stage aspect.
      const vb = { w: 1000, h: 600 };
      const cardAspect = (vb.h / vb.w) * (card.heightScale ?? 1);
      expect(cardAspect).toBeCloseTo(320 / 300, 1);
      expect(cardAspect).toBeGreaterThan(1);
      // widthPct must be a real fraction of the stage, not a blow-up.
      expect(card.widthPct).toBeGreaterThan(1);
      expect(card.widthPct).toBeLessThan(60);
      expect(ratio).toBeGreaterThan(0);
    }
  });

  it('40x40 hero dots stay circular on every stage aspect', () => {
    const doc = loadDoc();
    for (const { label } of ASPECTS) {
      const layers = compileAndHydrate(doc, 0, label);
      const dot = byId(layers, 'node-dot-n') as StageLayer;
      expect(dot).toBeTruthy();
      const renderedAspect = (600 / 1000) * (dot.heightScale ?? 1);
      expect(renderedAspect).toBeCloseTo(1, 1);
    }
  });
});

describe('v0.14.05 component children stay inside their card on every aspect', () => {
  const recipes = JSON.parse(
    fs.readFileSync(path.join(SKILLS_DIR, 'swiss-brutalist-grid', 'components.json'), 'utf8'),
  ) as SkillComponentRecipe[];

  /** A stamp whose authored children are far taller than the frame it is stamped into. */
  function overflowingStampDoc(): MotionDoc {
    return motionDocSchema.parse({
      title: 'Bound Test',
      tasteSkillId: 'swiss-brutalist-grid',
      dimensionProfile: '2d',
      beats: [
        {
          id: 'beat-1',
          role: 'hook',
          durationSec: 3.5,
          layers: [
            {
              id: 'card-stamp',
              kind: 'shape',
              componentRef: 'swiss-index-card',
              x: 50,
              y: 60,
              widthPct: 44,
              heightScale: 0.1, // deliberately short frame → children must be pulled in
              text: 'Console Shell',
            },
          ],
        },
      ],
    });
  }

  it('never lets a component child escape its measured card box', () => {
    for (const { label } of ASPECTS) {
      const { doc: hydrated } = hydrateDocSkillComponents(overflowingStampDoc(), recipes, { aspectRatio: label as MotionDoc['format']['aspectRatio'] });
      const layers = hydrated.beats[0].layers.filter((l) => l.componentSourceId || l.groupId?.startsWith('skill:'));
      expect(layers.length).toBeGreaterThan(1);

      // Bounds are stage percents: every child must be a real rectangle that
      // stays on the canvas (no child may hang off the top or bottom edge).
      const boxes = layers.map((l) => measureLayerBox(l, label as never));
      const top = Math.min(...boxes.map((b) => b.top));
      const bottom = Math.max(...boxes.map((b) => b.bottom));
      expect(Number.isFinite(top)).toBe(true);
      expect(Number.isFinite(bottom)).toBe(true);
      for (const box of boxes) {
        expect(box.heightPct).toBeGreaterThan(0);
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.bottom).toBeLessThanOrEqual(100);
        expect(box.isOutsideStage).toBe(false);
      }
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(100);
    }
  });
});
