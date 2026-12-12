import { describe, expect, it } from 'vitest';
import { FLAGSHIP_TEMPLATES } from '../data/flagshipTemplates';
import { GALLERY_TEMPLATES, CURATED_GALLERY_TEMPLATES, STARTER_TEMPLATES, createStarterProjectRecord } from '../data/starterProjects';
import { motionDocSchema, normalizeMotionDoc } from '../types/motionDoc';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { duplicatorPathContext } from '../stage/motionEvaluator';
import { duplicatorPoses } from '../stage/primitives';

const EXPECTED = [
  'flagship-stroke-and-stone',
  'flagship-click-to-climax',
  'flagship-glass-observatory',
  'flagship-route-of-light',
  'flagship-data-in-orbit',
  'flagship-neon-cartoon',
];

describe('Flagship gallery — six distinct engine-superpower films', () => {
  it('ships exactly the six flagships, registered once, gallery-facing, and creatable', () => {
    expect(FLAGSHIP_TEMPLATES.map((t) => t.id)).toEqual(EXPECTED);
    for (const t of FLAGSHIP_TEMPLATES) {
      expect(STARTER_TEMPLATES.filter((s) => s.id === t.id)).toHaveLength(1);
      expect(GALLERY_TEMPLATES.some((g) => g.id === t.id)).toBe(true);
      expect(createStarterProjectRecord(t.id).doc.templateId).toBe(t.id);
    }
    // No older example faces owners anywhere in either gallery section.
    expect(GALLERY_TEMPLATES.map((t) => t.id).sort()).toEqual([...EXPECTED].sort());
    expect(CURATED_GALLERY_TEMPLATES.map((t) => t.id).sort()).toEqual([...EXPECTED].sort());
    for (const retired of ['singularity-cognitive-spike', 'longest-war-335-years', 'showcase-kinetic-manifesto', 'showcase-saas-cursor-demo', 'showcase-hybrid-glass-sheet', 'aurora-path-duplicator-16x9', 'aurora-kinetic-type-lab-9x16', 'aurora-glass-observatory-1x1', 'saas-launch-16x9', 'alien-3d-next-gen-swarm-16x9', 'm2-vector-data-orbit-1x1']) {
      expect(GALLERY_TEMPLATES.some((t) => t.id === retired)).toBe(false);
    }
  });

  it('every flagship parses, has 6 beats with voiceover, and lints 100/100 with zero warnings', () => {
    for (const t of FLAGSHIP_TEMPLATES) {
      const doc = motionDocSchema.parse(t.doc);
      expect(doc.beats.length, t.id).toBe(6);
      expect(doc.beats.map((b) => b.role), t.id).toEqual(['hook', 'premise', 'mechanism', 'rule', 'consequence', 'cta']);
      for (const beat of doc.beats) expect((beat.voiceoverLine ?? '').trim().length, `${t.id}:${beat.id}`).toBeGreaterThanOrEqual(15);
      const qa = lintMotionDoc(doc);
      expect(qa.score, t.id).toBe(100);
      expect(qa.checks.filter((c) => c.severity !== 'pass'), t.id).toEqual([]);
    }
  });

  it('films are mutually distinct: aspects, skills, moods and signature features all differ', () => {
    const docs = FLAGSHIP_TEMPLATES.map((t) => normalizeMotionDoc(t.doc));
    expect(new Set(docs.map((d) => d.format.aspectRatio)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(docs.map((d) => d.tasteSkillId)).size).toBe(6);
    expect(new Set(docs.map((d) => d.background.stageMood)).size).toBe(6);
    const signatures = docs.map((d) => {
      const feats = new Set<string>();
      for (const b of d.beats) for (const l of b.layers) {
        if (l.textRangeAnimator) feats.add(`textRange:${l.textRangeAnimator.preset}`);
        if (l.trackMatte) feats.add('trackMatte');
        if (l.widgetKind && l.widgetKind !== 'none') feats.add(`widget:${l.widgetKind}`);
        if (l.assembly3d) feats.add(`assembly:${l.assembly3d}`);
        if (l.duplicatorDistribution && l.duplicatorDistribution !== 'grid') feats.add(`dup:${l.duplicatorDistribution}`);
        if (l.cursorChoreography) feats.add('cursorChoreo');
        if (l.particleConfig) feats.add('particles');
        if (l.isReplaceableSlot) feats.add('slot');
        if (l.connectorFromLayerId) feats.add('connector');
      }
      return [...feats].sort().join('|');
    });
    expect(new Set(signatures).size).toBe(6);
  });

  it('each film evidences its named superpower', () => {
    const byId = Object.fromEntries(FLAGSHIP_TEMPLATES.map((t) => [t.id, normalizeMotionDoc(t.doc)]));
    // 1 Stroke & Stone: masked risers + selection paint + trend widget.
    const ss = byId['flagship-stroke-and-stone'];
    expect(ss.beats.flatMap((b) => b.layers).some((l) => l.textRangeAnimator?.preset === 'baselineMaskRise')).toBe(true);
    expect(ss.beats.flatMap((b) => b.layers).some((l) => (l.text ?? '').includes('[['))).toBe(true);
    expect(ss.beats.flatMap((b) => b.layers).some((l) => l.widgetKind === 'SparklineTrend')).toBe(true);
    // 2 Click to Climax: cursor choreography + live frames + slots.
    const cc = byId['flagship-click-to-climax'];
    expect(cc.beats.flatMap((b) => b.layers).some((l) => Boolean(l.cursorChoreography))).toBe(true);
    expect(cc.beats.flatMap((b) => b.layers).some((l) => l.widgetKind === 'BrowserFrame')).toBe(true);
    expect(cc.beats.flatMap((b) => b.layers).some((l) => l.isReplaceableSlot)).toBe(true);
    // 3 Glass Observatory: Sheet3D + Group3D rig + film look.
    const go = byId['flagship-glass-observatory'];
    expect(go.beats.flatMap((b) => b.layers).some((l) => l.assembly3d === 'Sheet3D')).toBe(true);
    expect(go.beats.flatMap((b) => b.layers).some((l) => l.assembly3d === 'Group3D')).toBe(true);
    expect(go.background.postFx?.filmLook).toBe('kodak2383Warm');
    // 4 Route of Light: Phase H path duplicator on a real sibling spline.
    const rl = byId['flagship-route-of-light'];
    const dup = rl.beats[0].layers.find((l) => l.kind === 'duplicator')!;
    expect(dup.duplicatorDistribution).toBe('path');
    expect(dup.duplicatorPathLoop).toBe(true);
    expect(dup.duplicatorPathOrient).toBe(true);
    const ctx = duplicatorPathContext(dup, rl.beats[0].layers);
    expect(ctx).toBeDefined();
    expect(duplicatorPoses(dup, 0, ctx!.samples, ctx!.bounds).length).toBeGreaterThan(0);
    // 5 Data in Orbit: bespoke data widgets + sphere field.
    const dor = byId['flagship-data-in-orbit'];
    const widgets = new Set(dor.beats.flatMap((b) => b.layers).map((l) => l.widgetKind).filter(Boolean));
    for (const w of ['DonutRingChart', 'BarGrowth', 'CandlestickChart', 'OdometerStat'] as const) expect(widgets.has(w), w).toBe(true);
    expect(dor.beats.flatMap((b) => b.layers).some((l) => l.duplicatorDistribution === 'sphere3D')).toBe(true);
    // 6 Neon Cartoon: particle bursts + matte-masked hero + countdown.
    const nc = byId['flagship-neon-cartoon'];
    expect(nc.beats.flatMap((b) => b.layers).some((l) => Boolean(l.particleConfig))).toBe(true);
    expect(nc.beats.flatMap((b) => b.layers).some((l) => Boolean(l.trackMatte))).toBe(true);
    expect(nc.beats.flatMap((b) => b.layers).some((l) => l.widgetKind === 'CountdownTimer')).toBe(true);
  });
});
