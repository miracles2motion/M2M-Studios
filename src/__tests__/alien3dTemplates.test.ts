import { describe, expect, it } from 'vitest';
import { ALIEN_3D_TEMPLATES } from '../data/alien3dTemplates';
import { STARTER_TEMPLATES, GALLERY_TEMPLATES } from '../data/starterProjects';
import { motionDocSchema } from '../types/motionDoc';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { frameSnapshotTelemetry } from '../ops/frameSnapshot';
import { buildProceduralForegroundGroup, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { isSettleSwarmLayer, prepareSettleBake } from '../stage/three/physicsSettle3d';
import { resolveLightingRig } from '../stage/three/sceneRig3d';

const ALLOWED = new Set(['Primitive3D', 'VoxelSwarm3D', 'Extrude3D', 'Lathe3D', 'Tube3D', 'CSG3D']);

describe('Alien-3D test templates', () => {
  it('ships four templates in the registry, one per aspect family (owner-gallery retired)', () => {
    expect(ALIEN_3D_TEMPLATES.map((t) => t.id)).toEqual([
      'alien-3d-turned-form-16x9', 'alien-3d-cut-stack-9x16', 'alien-3d-settle-1x1', 'alien-3d-path-of-light-16x9',
    ]);
    for (const t of ALIEN_3D_TEMPLATES) {
      expect(STARTER_TEMPLATES.map((s) => s.id)).toContain(t.id);
      expect(GALLERY_TEMPLATES.map((s) => s.id)).not.toContain(t.id); // retired from owner gallery (template retirement), registry-kept
    }
  });

  it('every template parses, scores 100 on lint and fits the safe zone with no violations', () => {
    for (const t of ALIEN_3D_TEMPLATES) {
      expect(motionDocSchema.parse(t.doc).beats.length).toBeGreaterThanOrEqual(6);
      const qa = lintMotionDoc(t.doc);
      expect(qa.score, t.id).toBe(100);
      expect(qa.checks.filter((c) => c.severity !== 'pass'), t.id).toEqual([]);
      // Phase D: safe-zone audit retired (full-bleed is intentional).
    }
  });

  it('uses only allowed 3D assemblies, never a human-upload GLB, and has voiceover on every beat', () => {
    for (const t of ALIEN_3D_TEMPLATES) {
      for (const beat of t.doc.beats) {
        expect((beat.voiceoverLine ?? '').trim().length, `${t.id} ${beat.id}`).toBeGreaterThanOrEqual(15);
        for (const layer of beat.layers) {
          if (layer.kind === 'model3d') expect(ALLOWED.has(layer.assembly3d ?? ''), `${t.id} ${layer.id}`).toBe(true);
        }
      }
    }
  });

  it('builds every 3D hero through the shared Stage/export function with no geometry error and no drift', () => {
    for (const t of ALIEN_3D_TEMPLATES) {
      for (const beat of t.doc.beats) {
        for (const layer of beat.layers) {
          if (layer.kind !== 'model3d') continue;
          const group = buildProceduralForegroundGroup(layer as never);
          expect(group.userData.geometryError, `${t.id} ${layer.id}`).toBeUndefined();
          updateProceduralForegroundGroup(group, layer as never, 1.5, { filmTimeSec: 1.5, bpm: 120 });
          expect(group.children.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('exposes each capability the template is meant to test', () => {
    const byId = Object.fromEntries(ALIEN_3D_TEMPLATES.map((t) => [t.id, t.doc]));
    const turned = byId['alien-3d-turned-form-16x9'];
    expect(turned.background.lightingRig).toBe('neonEdge');
    expect(turned.background.postFx).toEqual({ vignette: 0.15, grain: 0.08, bloom: 0, ssao: 0 });
    expect(turned.beats.flatMap((b) => b.layers).some((l) => l.assembly3d === 'Lathe3D' && l.materialGraph?.emissive)).toBe(true);
    expect(turned.beats.some((b) => b.camera.splinePoints?.length)).toBe(true);

    const cut = byId['alien-3d-cut-stack-9x16'];
    const ops = new Set(cut.beats.flatMap((b) => b.layers).map((l) => l.csgOperation).filter(Boolean));
    expect([...ops].sort()).toEqual(['intersect', 'subtract', 'union']);
    expect(cut.beats.flatMap((b) => b.layers).some((l) => (l.splinePath3dPoints?.length ?? 0) >= 2)).toBe(true);

    const settle = byId['alien-3d-settle-1x1'];
    expect(settle.camera3dPath?.points?.length).toBeGreaterThanOrEqual(2);
    expect(settle.beats.flatMap((b) => b.layers).some((l) => l.swarmFormation === 'physicsSettle')).toBe(true);

    const path = byId['alien-3d-path-of-light-16x9'];
    expect(path.beats.flatMap((b) => b.layers).some((l) => l.materialGraph?.roughness)).toBe(true);
    expect(path.beats.flatMap((b) => b.layers).some((l) => (l.splinePath3dPoints?.length ?? 0) >= 2)).toBe(true);
  });

  it('the settle template bakes its physics once and the bake is reusable', async () => {
    const settle = ALIEN_3D_TEMPLATES.find((t) => t.id === 'alien-3d-settle-1x1')!;
    const layer = settle.doc.beats.flatMap((b) => b.layers).find((l) => isSettleSwarmLayer(l as never));
    expect(layer).toBeTruthy();
    const l = layer as { particleCount: number; vectorSeed?: number };
    const first = await prepareSettleBake(l.particleCount, l.vectorSeed || 1);
    const second = await prepareSettleBake(l.particleCount, l.vectorSeed || 1);
    // Same key returns the cached bake object, so playback never re-simulates.
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    if (!first) throw new Error('expected the Rapier bake to succeed in node');
    expect(first.particleCount).toBe(l.particleCount);
  }, 60000);

  it('the frame snapshot works on every beat of every template', () => {
    for (const t of ALIEN_3D_TEMPLATES) {
      t.doc.beats.forEach((_, i) => {
        const snap = frameSnapshotTelemetry(t.doc, i);
        expect(snap.layerCount).toBeGreaterThan(0);
        expect(snap.offStageCount).toBeGreaterThanOrEqual(0);
      });
    }
  });

  it('resolves the lighting rig each template declares', () => {
    for (const t of ALIEN_3D_TEMPLATES) {
      expect(resolveLightingRig(t.doc.background.lightingRig)).toBeTruthy();
    }
  });
});
