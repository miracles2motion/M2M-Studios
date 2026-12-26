// Pack v1 Phase 3 (v0.14.26): Co-Director Lean View injection — a project
// that pins an installed Pack gets its Lean AI Director View in the build
// context (assetRef casting without geometry duplication); pack-free docs
// stay byte-identical; pinned-but-missing packs degrade to a one-line note.
import { beforeEach, describe, expect, it } from 'vitest';
import { implementationPlanSchema, motionDocSchema } from '../types/motionDoc';
import { packManifestSchema } from '../types/packSchema';
import { buildBeatUserContext, packDirectorContextForDoc, type DirectorContextTier } from '../ai/buildContext';
import { clearPackStoreForTests, installPack } from '../packs/packStore';

const plan = () =>
  implementationPlanSchema.parse({
    id: 'plan-1', title: 'Pack film', createdAt: 1, updatedAt: 1,
    beats: [{ n: 1, title: 'Hero entrance', durationSec: 5, beatId: 'beat-1' }],
  });

const docWithPins = (pins: Array<Record<string, unknown>> | undefined) =>
  motionDocSchema.parse({
    title: 'Pack film',
    packDependencies: pins,
    beats: [{ id: 'beat-1', role: 'premise', durationSec: 5, layers: [
      { id: 'hero', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'sphere', assetRef: 'deskbot-studio/group3d/deskbot_mk1' },
    ] }],
  });

const installFlagship = () =>
  installPack(packManifestSchema.parse({
    id: 'deskbot-studio', name: 'Deskbot Studio', description: 'Robot universe.', revision: 2, dimensionProfile: '2d+3d',
    assets: [{
      id: 'deskbot_mk1', kind: 'group3d', name: 'Deskbot Mk1', description: 'A round desk robot.', revision: 1,
      parts3d: [{ id: 'torso', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 16, primitiveColor: '#FF8A3D' }],
      posePresets: [{ poseId: 'wave', label: 'Wave', pivots: {} }],
    }],
  }));

beforeEach(() => {
  clearPackStoreForTests();
});

describe('packDirectorContextForDoc', () => {
  it('returns empty for pack-free documents', () => {
    expect(packDirectorContextForDoc(docWithPins(undefined))).toBe('');
    expect(packDirectorContextForDoc(docWithPins([]))).toBe('');
  });

  it('injects the Lean Director View for installed pinned packs', () => {
    installFlagship();
    const block = packDirectorContextForDoc(docWithPins([{ packId: 'deskbot-studio', packName: 'Deskbot Studio', minRevision: 1 }]));
    expect(block).toContain('ACTIVE PACK — Deskbot Studio (deskbot-studio r2');
    expect(block).toContain('deskbot-studio/group3d/deskbot_mk1');
    // Lean view: catalog without geometry fences.
    expect(block).not.toContain('m2m-asset:');
    expect(block).not.toContain('"parts3d"');
  });

  it('degrades to a placeholder note for pinned-but-missing packs', () => {
    const block = packDirectorContextForDoc(docWithPins([{ packId: 'ghost-pack', packName: 'Ghost Pack', minRevision: 3 }]));
    expect(block).toContain('PACK PINNED BUT NOT INSTALLED: Ghost Pack (ghost-pack >= r3)');
    expect(block).toContain('Smart Placeholders');
  });
});

describe('buildBeatUserContext pack injection', () => {
  it('embeds the Lean view in single-beat contexts when a pack is active', () => {
    installFlagship();
    const doc = docWithPins([{ packId: 'deskbot-studio', minRevision: 1 }]);
    const context = buildBeatUserContext({ doc, plan: plan(), beat: plan().beats[0], tier: 'standard' as DirectorContextTier });
    expect(context).toContain('ACTIVE PACK — Deskbot Studio');
    expect(context).toContain('deskbot-studio/group3d/deskbot_mk1');
  });

  it('leaves pack-free contexts unchanged (no ACTIVE PACK block)', () => {
    const doc = docWithPins(undefined);
    const context = buildBeatUserContext({ doc, plan: plan(), beat: plan().beats[0], tier: 'standard' as DirectorContextTier });
    expect(context).not.toContain('ACTIVE PACK');
    expect(context).toContain('Build ONLY plan beat 1');
  });
});
