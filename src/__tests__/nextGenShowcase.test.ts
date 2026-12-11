import { describe, expect, it } from 'vitest';
import { ALIEN_3D_TEMPLATES } from '../data/alien3dTemplates';
import { GALLERY_TEMPLATES, STARTER_TEMPLATES, createStarterProjectRecord } from '../data/starterProjects';
import { NEXT_GEN_SHOWCASE_TEMPLATES } from '../data/nextGenShowcaseTemplates';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { measureLayerBox } from '../ops/layerBounds';
import { normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';

const NEW_IDS = [...ALIEN_3D_TEMPLATES, ...NEXT_GEN_SHOWCASE_TEMPLATES].map((t) => t.id);

const allLayers = (doc: MotionDoc) => doc.beats.flatMap((b) => b.layers);

describe('next-gen showcase templates (registered, lint and safe-zone checked)', () => {
  it('every fixture template is registered once, creatable, and retired from the owner gallery', () => {
    for (const id of NEW_IDS) {
      expect(STARTER_TEMPLATES.filter((t) => t.id === id)).toHaveLength(1);
      expect(GALLERY_TEMPLATES.some((t) => t.id === id)).toBe(false); // retired from owner gallery, registry-kept
      expect(createStarterProjectRecord(id).doc.templateId).toBe(id);
    }
  });

  it('each template lints with zero errors and zero warnings', () => {
    for (const t of [...ALIEN_3D_TEMPLATES, ...NEXT_GEN_SHOWCASE_TEMPLATES]) {
      const report = lintMotionDoc(t.doc);
      const problems = report.checks.filter((c) => c.severity !== 'pass');
      expect(problems.map((c) => `${c.id}: ${c.message}`), t.id).toEqual([]);
    }
  });

  it('every beat of every new template keeps reading layers on stage (Phase D: safe zone retired)', () => {
    for (const t of [...ALIEN_3D_TEMPLATES, ...NEXT_GEN_SHOWCASE_TEMPLATES]) {
      const doc = normalizeMotionDoc(t.doc);
      doc.beats.forEach((beat) => {
        const bad = beat.layers
          .filter((l) => (l.kind === 'text' || l.kind === 'metric') && measureLayerBox(l, doc.format.aspectRatio).isOutsideStage)
          .map((l) => `${beat.id}: ${l.id}`);
        expect(bad, t.id).toEqual([]);
      });
    }
  });

  it('the set showcases the capabilities shipped in this increment', () => {
    const all = [...ALIEN_3D_TEMPLATES, ...NEXT_GEN_SHOWCASE_TEMPLATES].map((t) => normalizeMotionDoc(t.doc));
    const layers = all.flatMap((d) => allLayers(d));
    const has = (pred: (l: (typeof layers)[number]) => boolean) => layers.some(pred);
    expect(has((l) => l.autoLayout !== undefined)).toBe(true);
    expect(has((l) => l.layoutParentId !== undefined)).toBe(true);
    expect(has((l) => l.layerRole === 'component')).toBe(true);
    expect(has((l) => l.text?.includes('==') ?? false)).toBe(true);
    expect(has((l) => l.audioReactive !== undefined)).toBe(true);
    expect(has((l) => l.particleTier === 'massive')).toBe(true);
    expect(has((l) => l.swarmFormation === 'spiral')).toBe(true);
    expect(has((l) => l.swarmFormation === 'lissajous')).toBe(true);
    expect(has((l) => l.duplicatorDistribution === 'sphere3D')).toBe(true);
    expect(has((l) => l.kind === 'cursor')).toBe(true);
    expect(has((l) => l.kind === 'connector')).toBe(true);
    expect(has((l) => l.delayBeats !== undefined)).toBe(true);
    expect(has((l) => l.shadow !== undefined)).toBe(true);
    expect(all.some((d) => (d.background.postFx?.bloom ?? 0) > 0)).toBe(true);
    expect(all.some((d) => (d.background.postFx?.ssao ?? 0) > 0)).toBe(true);
    expect(all.some((d) => d.background.splatBackground !== undefined)).toBe(true);
    expect(all.some((d) => (d.globalLayers ?? []).length > 0)).toBe(true);
    expect(all.some((d) => d.beats.some((b) => b.durationBeats !== undefined))).toBe(true);
  });

  it('the 2D showcase expands its nested component instances with the slot overrides applied', () => {
    const doc = normalizeMotionDoc(NEXT_GEN_SHOWCASE_TEMPLATES[0].doc);
    const beat = doc.beats.find((b) => b.id === 'ng-b2')!;
    const booked = beat.layers.find((l) => l.id === 'ng-b2-i1.pill-text')!;
    const approved = beat.layers.find((l) => l.id === 'ng-b2-i2.pill-text')!;
    expect(booked.text).toBe('Booked ✓');
    expect(booked.customColor).toBe('#FFFFFF');
    expect(approved.text).toBe('Approved');
    expect(approved.customColor).toBe('#7CFFB2');
  });

  it('the 2D showcase lays its card children out from the container', () => {
    const doc = normalizeMotionDoc(NEXT_GEN_SHOWCASE_TEMPLATES[0].doc);
    const beat = doc.beats.find((b) => b.id === 'ng-b1')!;
    const card = beat.layers.find((l) => l.id === 'show-card')!;
    const child = beat.layers.find((l) => l.id === 'ng-b1-c1')!;
    expect(Math.abs(child.x - card.x)).toBeLessThan(card.widthPct / 2);
  });

  it('the 3D swarm template keeps every swarm layer in the massive tier and the splat background on', () => {
    const swarm = NEXT_GEN_SHOWCASE_TEMPLATES[1].doc;
    expect(swarm.background.splatBackground).toBeDefined();
    for (const beat of swarm.beats) {
      const s = beat.layers.find((l) => l.assembly3d === 'VoxelSwarm3D')!;
      expect(s.particleTier).toBe('massive');
      expect(s.particleCount).toBeGreaterThan(300);
    }
  });
});
