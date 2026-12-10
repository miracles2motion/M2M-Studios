import { describe, expect, it } from 'vitest';
import { PHASE7_SHOWCASE_TEMPLATES } from '../data/phase7ShowcaseTemplates';
import {
  GALLERY_TEMPLATES,
  STARTER_TEMPLATES,
  createStarterProjectRecord,
} from '../data/starterProjects';
import { motionDocSchema, normalizeMotionDoc, type MotionDoc } from '../types/motionDoc';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { auditDocSafeZone } from '../ops/safeZoneEngine';

const byId = Object.fromEntries(PHASE7_SHOWCASE_TEMPLATES.map((t) => [t.id, t.doc]));
const allLayers = (doc: MotionDoc) => doc.beats.flatMap((b) => b.layers);

describe('Milestone C finale showcase films (C5b)', () => {
  it('ships exactly the 3 mandated showcases, each registered once and shown in the gallery', () => {
    expect(PHASE7_SHOWCASE_TEMPLATES.map((t) => t.id)).toEqual([
      'showcase-kinetic-manifesto',
      'showcase-saas-cursor-demo',
      'showcase-hybrid-glass-sheet',
    ]);
    for (const id of Object.keys(byId)) {
      expect(STARTER_TEMPLATES.filter((t) => t.id === id)).toHaveLength(1);
      expect(GALLERY_TEMPLATES.some((t) => t.id === id)).toBe(true);
      expect(createStarterProjectRecord(id).doc.templateId).toBe(id);
    }
  });

  it('every showcase parses, lints 100/100 with zero warnings, and fits the safe zone', () => {
    for (const t of PHASE7_SHOWCASE_TEMPLATES) {
      expect(motionDocSchema.parse(t.doc).beats.length, t.id).toBeGreaterThanOrEqual(6);
      const qa = lintMotionDoc(t.doc);
      expect(qa.score, t.id).toBe(100);
      expect(qa.checks.filter((c) => c.severity !== 'pass'), t.id).toEqual([]);
      const safe = auditDocSafeZone(t.doc);
      expect(safe.allSafe, t.id).toBe(true);
      expect(safe.violationCount, t.id).toBe(0);
    }
  });

  it('showcase 1 uses textRangeAnimator baseline risers, a OneTake camera glide, selection markup and the Swiss skill', () => {
    const doc = normalizeMotionDoc(byId['showcase-kinetic-manifesto']);
    // B3 masked baseline risers on text layers.
    const risers = allLayers(doc).filter(
      (l) => l.kind === 'text' && l.textRangeAnimator?.preset === 'baselineMaskRise'
    );
    expect(risers.length).toBeGreaterThanOrEqual(2);
    // OneTake B3 spline: film-wide continuous camera path.
    expect(doc.camera3dPath?.points.length ?? 0).toBeGreaterThanOrEqual(2);
    // Honest [[selection]] markup somewhere.
    expect(allLayers(doc).some((l) => l.kind === 'text' && (l.text ?? '').includes('[['))).toBe(true);
    // Taste Skill applied by construction: id + motion signature + skill doc fields.
    expect(doc.tasteSkillId).toBe('swiss-brutalist-grid');
    expect(doc.motionSignature).toMatchObject({
      entrance: 'editorialMaskSlide',
      easing: 'easeOut',
      transitionOut: 'splitColumnShutter',
    });
    expect(doc.typography.archetype).toBe('swissKinetic');
    expect(doc.typography.displayFont).toBe('Space Grotesk');
    expect(doc.typography.bodyFont).toBe('Inter');
    expect(doc.background.preset).toBe('swissHairlineGrid');
  });

  it('showcase 2 wires live BrowserFrames to same-beat media, choreographs the cursor, and ships a composer card', () => {
    const doc = normalizeMotionDoc(byId['showcase-saas-cursor-demo']);
    // Every BrowserFrame resolves its live asset to a same-beat media layer.
    const frames = allLayers(doc).filter((l) => l.widgetKind === 'BrowserFrame');
    expect(frames.length).toBeGreaterThanOrEqual(1);
    for (const beat of doc.beats) {
      for (const frame of beat.layers.filter((l) => l.widgetKind === 'BrowserFrame')) {
        const ref = frame.widgetData?.frameAssetLayerId;
        expect(ref, `${beat.id}/${frame.id}`).toBeTruthy();
        const target = beat.layers.find((l) => l.id === ref);
        expect(target, `${beat.id}/${frame.id} -> ${ref}`).toBeDefined();
        expect(target?.kind).toBe('media');
      }
    }
    // Cursor choreography: a layer with >= 3 waypoints including a click + labels.
    const cursors = allLayers(doc).filter((l) => l.kind === 'cursor' && l.cursorChoreography);
    expect(cursors.length).toBeGreaterThanOrEqual(1);
    expect(
      cursors.some(
        (c) =>
          (c.cursorChoreography?.waypoints.length ?? 0) >= 3 &&
          (c.cursorChoreography?.waypoints.some((w) => w.click) ?? false) &&
          (c.cursorChoreography?.waypoints.some((w) => (w.label ?? '').length > 0) ?? false)
      )
    ).toBe(true);
    // B2 cursor follow-zoom is switched on for the tour beats.
    expect(doc.beats.some((b) => b.camera.cursorFollowZoom?.enabled)).toBe(true);
    // B5 ComposerPromptCard widget.
    expect(
      allLayers(doc).some(
        (l) => l.kind === 'widget' && l.widgetKind === 'ComposerPromptCard' && (l.widgetData?.primaryText ?? '').length > 0
      )
    ).toBe(true);
    // Shot Recipe-derived structure: caption + frame + cursor tour cohabit the recipe beats.
    const recipeBeats = doc.beats.filter(
      (b) =>
        b.layers.some((l) => l.kind === 'widget' && (l.widgetKind === 'BrowserFrame' || l.widgetKind === 'DeviceFrameCard')) &&
        b.layers.some((l) => l.kind === 'cursor' && l.cursorChoreography)
    );
    expect(recipeBeats.length).toBeGreaterThanOrEqual(2);
    // bentoProof shape is represented by a DeviceFrameCard proof frame.
    expect(allLayers(doc).some((l) => l.widgetKind === 'DeviceFrameCard')).toBe(true);
  });

  it('showcase 3 floats an organic Sheet3D under Kodak warmth, halation and frosted ceramic', () => {
    const doc = normalizeMotionDoc(byId['showcase-hybrid-glass-sheet']);
    // Sheet3D geometry, direct or as a rig part.
    const directSheets = allLayers(doc).filter((l) => l.kind === 'model3d' && l.assembly3d === 'Sheet3D');
    const partSheets = allLayers(doc).flatMap((l) => l.parts3d ?? []).filter((p) => p.kind === 'Sheet3D');
    expect(directSheets.length + partSheets.length).toBeGreaterThanOrEqual(1);
    expect(directSheets.some((l) => l.surfaceMap?.proceduralPattern !== undefined)).toBe(true);
    // Pivot3D harmonic oscillate rigs.
    const oscillated = allLayers(doc).flatMap((l) => l.parts3d ?? []).filter((p) => p.oscillate !== undefined);
    expect(oscillated.some((p) => p.kind === 'Pivot3D')).toBe(true);
    // C3 film look + halation on the background.
    expect(doc.background.postFx?.filmLook).toBe('kodak2383Warm');
    expect(doc.background.postFx?.halation ?? 0).toBeGreaterThan(0);
    // C2b procedural PBR material on the 3D part(s).
    const materials = [
      ...allLayers(doc).filter((l) => l.kind === 'model3d').map((l) => l.material3d),
      ...allLayers(doc).flatMap((l) => l.parts3d ?? []).map((p) => p.material3d),
    ];
    expect(materials).toContain('frostedCeramic');
  });
});
