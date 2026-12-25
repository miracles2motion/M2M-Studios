// Pack v1 Phase 1 PR 2 (v0.14.23): installed-pack library store —
// localStorage persistence, update/copy install semantics (revision
// strictly increases on update), `.zip` binary sidecar, corruption
// tolerance, and removal clearing both stores.
import { beforeEach, describe, expect, it } from 'vitest';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import {
  clearPackStoreForTests,
  getInstalledPack,
  getInstalledPackRegistry,
  getPackBinaries,
  installPack,
  listInstalledPacks,
  removePack,
} from '../packs/packStore';

const makePack = (patch: Record<string, unknown> = {}): PackManifest =>
  packManifestSchema.parse({
    id: 'deskbot-studio',
    name: 'Deskbot Studio',
    description: 'A friendly desk-robot universe.',
    revision: 1,
    assets: [
      {
        id: 'deskbot_mk1', kind: 'group3d', name: 'Deskbot Mk1', description: 'Robot.', revision: 1,
        parts3d: [
          { id: 'torso', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 16, primitiveColor: '#FF8A3D' },
        ],
      },
    ],
    ...patch,
  });

beforeEach(() => {
  clearPackStoreForTests();
});

describe('packStore · install / update / copy', () => {
  it('installs a new pack and exposes it via list + registry', () => {
    const outcome = installPack(makePack());
    expect(outcome.mode).toBe('installed');
    expect(listInstalledPacks().map((p) => p.id)).toEqual(['deskbot-studio']);
    expect(getInstalledPackRegistry().get('deskbot-studio')?.name).toBe('Deskbot Studio');
    expect(getInstalledPack('deskbot-studio')?.assets[0]?.id).toBe('deskbot_mk1');
  });

  it('update keeps the id and guarantees a strictly higher revision', () => {
    installPack(makePack({ revision: 3 }));
    const outcome = installPack(makePack({ revision: 3, name: 'Deskbot Studio II' }), { mode: 'update' });
    expect(outcome.mode).toBe('updated');
    expect(outcome.saved.id).toBe('deskbot-studio');
    expect(outcome.saved.revision).toBe(4); // same-revision incoming still bumps
    expect(outcome.saved.name).toBe('Deskbot Studio II');
    expect(listInstalledPacks()).toHaveLength(1);
  });

  it('copy installs under a fresh id without touching the original', () => {
    installPack(makePack({ revision: 2 }));
    const outcome = installPack(makePack({ revision: 2 }), { mode: 'copy' });
    expect(outcome.mode).toBe('copied');
    expect(outcome.saved.id).not.toBe('deskbot-studio');
    expect(outcome.saved.id).toContain('deskbot-studio');
    expect(getInstalledPack('deskbot-studio')?.revision).toBe(2);
    expect(listInstalledPacks()).toHaveLength(2);
  });
});

describe('packStore · binaries sidecar', () => {
  it('stores and merges zip payloads per pack', () => {
    installPack(makePack(), { binaries: { 'assets/bot.glb': 'data:model/gltf-binary;base64,AAA' } });
    expect(getPackBinaries('deskbot-studio')['assets/bot.glb']).toContain('base64,AAA');
    installPack(makePack({ revision: 2 }), { mode: 'update', binaries: { 'assets/hat.png': 'data:image/png;base64,BBB' } });
    const binaries = getPackBinaries('deskbot-studio');
    expect(Object.keys(binaries).sort()).toEqual(['assets/bot.glb', 'assets/hat.png']);
  });

  it('removePack clears the manifest and its binaries', () => {
    installPack(makePack(), { binaries: { 'assets/bot.glb': 'data:x' } });
    removePack('deskbot-studio');
    expect(listInstalledPacks()).toHaveLength(0);
    expect(getPackBinaries('deskbot-studio')).toEqual({});
  });
});

describe('packStore · corruption tolerance', () => {
  it('skips invalid stored entries instead of poisoning hydration', () => {
    installPack(makePack());
    const raw = JSON.parse(window.localStorage.getItem('m2m_pack_library_v1') ?? '[]') as unknown[];
    raw.push({ bogus: true }, null, 42);
    window.localStorage.setItem('m2m_pack_library_v1', JSON.stringify(raw));
    expect(listInstalledPacks().map((p) => p.id)).toEqual(['deskbot-studio']);
  });
});
