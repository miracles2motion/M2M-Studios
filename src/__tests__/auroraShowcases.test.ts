import { describe, expect, it } from 'vitest';
import { AURORA_SHOWCASE_TEMPLATES } from '../data/auroraShowcaseTemplates';
import { GALLERY_TEMPLATES, STARTER_TEMPLATES, CURATED_GALLERY_TEMPLATES, createStarterProjectRecord } from '../data/starterProjects';
import { motionDocSchema, normalizeMotionDoc } from '../types/motionDoc';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { duplicatorPathContext } from '../stage/motionEvaluator';
import { duplicatorPoses } from '../stage/primitives';

describe('Aurora flagship templates (owner gallery survivors)', () => {
  it('ships exactly the 3 aurora films, each registered once, in the gallery, and creatable', () => {
    expect(AURORA_SHOWCASE_TEMPLATES.map((t) => t.id)).toEqual([
      'aurora-path-duplicator-16x9',
      'aurora-kinetic-type-lab-9x16',
      'aurora-glass-observatory-1x1',
    ]);
    for (const t of AURORA_SHOWCASE_TEMPLATES) {
      expect(STARTER_TEMPLATES.filter((s) => s.id === t.id)).toHaveLength(1);
      expect(GALLERY_TEMPLATES.some((g) => g.id === t.id)).toBe(true);
      expect(createStarterProjectRecord(t.id).doc.templateId).toBe(t.id);
    }
  });

  it('every aurora film parses and lints 100/100 with zero warnings', () => {
    for (const t of AURORA_SHOWCASE_TEMPLATES) {
      expect(motionDocSchema.parse(t.doc).beats.length, t.id).toBeGreaterThanOrEqual(6);
      const qa = lintMotionDoc(t.doc);
      expect(qa.score, t.id).toBe(100);
      expect(qa.checks.filter((c) => c.severity !== 'pass'), t.id).toEqual([]);
    }
  });

  it('path film exercises the Phase H duplicator (loop + orient) on a real sibling route', () => {
    const doc = normalizeMotionDoc(AURORA_SHOWCASE_TEMPLATES[0].doc);
    for (const beat of doc.beats) {
      const dup = beat.layers.find((l) => l.kind === 'duplicator');
      expect(dup?.duplicatorDistribution).toBe('path');
      expect(dup?.duplicatorPathLoop).toBe(true);
      expect(dup?.duplicatorPathOrient).toBe(true);
      const ctx = duplicatorPathContext(dup!, beat.layers);
      expect(ctx).toBeDefined();
      const poses = duplicatorPoses(dup!, 0, ctx!.samples, ctx!.bounds);
      expect(poses.length).toBeGreaterThan(0);
      expect(poses[0].angleDeg).toBeTypeOf('number');
    }
  });

  it('kinetic lab covers all four textRangeAnimator presets', () => {
    const doc = normalizeMotionDoc(AURORA_SHOWCASE_TEMPLATES[1].doc);
    const presets = new Set(doc.beats.flatMap((b) => b.layers).map((l) => l.textRangeAnimator?.preset).filter(Boolean));
    expect(presets.has('baselineMaskRise')).toBe(true);
    expect(presets.has('trackingPull')).toBe(true);
    expect(presets.has('wordStagger')).toBe(true);
    expect(presets.has('charWave')).toBe(true);
  });

  it('owner gallery is the pruned flagship set (majority retired, registry intact)', () => {
    const galleryIds = GALLERY_TEMPLATES.map((t) => t.id);
    const survivors = ['singularity-cognitive-spike', 'longest-war-335-years', 'showcase-kinetic-manifesto', 'showcase-saas-cursor-demo', 'showcase-hybrid-glass-sheet', ...AURORA_SHOWCASE_TEMPLATES.map((t) => t.id)];
    expect(galleryIds.sort()).toEqual([...survivors].sort());
    expect(CURATED_GALLERY_TEMPLATES.map((t) => t.id).sort()).toEqual([...survivors].sort());
    // Retired majority remains in the registry for tests/QA/existing projects.
    for (const retired of ['saas-launch-16x9', 'tactile-clay-1x1', 'sdf-hardware-3d-9x16', 'swiss-metric-4x5', 'alien-3d-turned-form-16x9', 'm2-next-gen-showcase-16x9', 'm2-vector-data-orbit-1x1']) {
      expect(STARTER_TEMPLATES.some((t) => t.id === retired)).toBe(true);
      expect(galleryIds).not.toContain(retired);
    }
  });
});
