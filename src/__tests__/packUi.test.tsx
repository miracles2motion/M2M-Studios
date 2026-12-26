// Pack v1 Phase 1 PR 2 (v0.14.23): Marketplace pack UI surfaces —
// PackImportReviewModal (what's inside, field-level diff, update/copy
// affordances, skipped-block diagnostics) and MissingPackBanner
// (shows for uninstalled packs, silent once hydrated).
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { packManifestSchema } from '../types/packSchema';
import { brandKitSchema, type MotionDoc } from '../types/motionDoc';
import { PackImportReviewModal } from '../marketplace/PackImportReviewModal';
import { PackLibraryPane } from '../marketplace/PackLibraryPane';
import { MissingPackBanner } from '../packs/MissingPackBanner';
import { clearPackStoreForTests, installPack } from '../packs/packStore';

const installedPack = () =>
  packManifestSchema.parse({
    id: 'deskbot-studio', name: 'Deskbot Studio', description: 'Robot universe.', revision: 2,
    assets: [{
      id: 'deskbot_mk1', kind: 'group3d', name: 'Deskbot Mk1', description: 'Robot.', revision: 1,
      parts3d: [{ id: 'torso', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 16, primitiveColor: '#888888' }],
    }],
  });

const incomingPack = () =>
  packManifestSchema.parse({
    id: 'deskbot-studio', name: 'Deskbot Studio', description: 'Robot universe, expanded.', revision: 3,
    assets: [
      {
        id: 'deskbot_mk1', kind: 'group3d', name: 'Deskbot Mk1', description: 'Robot.', revision: 1,
        colorSlots: [{ slotId: 'shell', label: 'Shell', mode: 'pinned', value: '#FF8A3D', targetPartIds: ['torso'] }],
        parts3d: [{ id: 'torso', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 16, primitiveColor: '#FF8A3D' }],
      },
      {
        id: 'mug', kind: 'prop3d', name: 'Mug', description: 'Glb mug.', revision: 1, sourceKind: 'customGlb', glbRelativePath: 'assets/mug.glb',
      },
    ],
  });

beforeEach(() => {
  clearPackStoreForTests();
});

describe('PackImportReviewModal', () => {
  it('shows the field-level diff and fires update/copy confirmations', () => {
    const onConfirm = vi.fn();
    render(
      <PackImportReviewModal
        manifest={incomingPack()}
        issues={[{ severity: 'error', code: 'asset-schema', ref: 'vector/broken_logo', message: 'Asset vector/broken_logo layers: Required' }]}
        binariesCount={1}
        existing={installedPack()}
        sourceLabel="deskbot-studio.pack.md"
        onConfirm={onConfirm}
        onCancel={() => undefined}
      />,
    );
    expect(screen.getByTestId('pack-import-review')).toBeTruthy();
    const diff = screen.getByTestId('pack-import-diff');
    expect(diff.textContent).toContain('prop3d/mug'); // added (kind/id ref)
    expect(diff.textContent).toContain('group3d/deskbot_mk1'); // edited
    expect(diff.textContent).toContain('parts3d');
    expect(diff.textContent).toContain('Skill rules: unchanged');
    expect(screen.getByTestId('pack-import-issues').textContent).toContain('vector/broken_logo');
    fireEvent.click(screen.getByTestId('pack-import-update'));
    expect(onConfirm).toHaveBeenCalledWith('update');
    fireEvent.click(screen.getByTestId('pack-import-copy'));
    expect(onConfirm).toHaveBeenCalledWith('copy');
  });

  it('offers a plain Install action for a brand-new pack id', () => {
    const onConfirm = vi.fn();
    render(
      <PackImportReviewModal
        manifest={incomingPack()}
        issues={[]}
        binariesCount={0}
        existing={null}
        sourceLabel="new.pack.md"
        onConfirm={onConfirm}
        onCancel={() => undefined}
      />,
    );
    expect(screen.queryByTestId('pack-import-diff')).toBeNull();
    fireEvent.click(screen.getByTestId('pack-import-install'));
    expect(onConfirm).toHaveBeenCalledWith('install');
  });
});

describe('MissingPackBanner', () => {
  const filmDoc = (packId: string): MotionDoc => ({
    title: 'Film',
    brandKit: brandKitSchema.parse({}),
    packDependencies: [{ packId, minRevision: 2, packName: 'Deskbot Studio' }],
    beats: [{
      id: 'beat-1', durationSec: 4,
      layers: [{ id: 'hero', kind: 'model3d', assetRef: `${packId}/group3d/deskbot_mk1` }],
    }],
  }) as unknown as MotionDoc;

  it('renders nothing when the pack is installed at a sufficient revision', () => {
    installPack(installedPack());
    const { container } = render(<MissingPackBanner doc={filmDoc('deskbot-studio')} />);
    expect(container.querySelector('[data-testid="missing-pack-banner"]')).toBeNull();
  });

  it('names the missing pack and offers one-click hydration when absent', () => {
    const { container } = render(<MissingPackBanner doc={filmDoc('deskbot-studio')} />);
    const banner = container.querySelector('[data-testid="missing-pack-banner"]');
    expect(banner).toBeTruthy();
    expect(banner?.textContent).toContain('Deskbot Studio');
    expect(banner?.textContent).toContain('Import Pack to hydrate');
  });

  it('flags an installed-but-too-old pack against minRevision', () => {
    installPack(packManifestSchema.parse({
      ...installedPack(), revision: 1,
    }));
    const { container } = render(<MissingPackBanner doc={filmDoc('deskbot-studio')} />);
    const banner = container.querySelector('[data-testid="missing-pack-banner"]');
    expect(banner?.textContent).toContain('needs r2');
    expect(banner?.textContent).toContain('installed r1');
  });
});

// Phase 3 (v0.14.26): flagship starter packs in the Packs tab.
describe('PackLibraryPane flagship starter packs', () => {
  it('lists all three flagships with install + download actions in the empty state', () => {
    render(<PackLibraryPane packs={[]} onRemovePack={() => undefined} onImportClick={() => undefined} onNotice={() => undefined} />);
    expect(screen.getByTestId('flagship-packs-section')).toBeTruthy();
    for (const id of ['deskbot-studio', 'sunlit-oasis-adventure', 'paper-moon-theatre']) {
      expect(screen.getByTestId(`flagship-pack-${id}`)).toBeTruthy();
      expect(screen.getByTestId(`flagship-install-${id}`)).toBeTruthy();
      const download = screen.getByTestId(`flagship-download-${id}`) as HTMLAnchorElement;
      expect(download.getAttribute('href')).toBe(`/packs/${id}.pack.md`);
    }
    // Kind badges prove the exemplars cover the taxonomy.
    const section = screen.getByTestId('flagship-packs-section');
    for (const kind of ['group3d', 'char3d', 'cutout', 'prop3d', 'vector', 'component', 'environment']) {
      expect(section.textContent).toContain(kind);
    }
    expect(screen.getByText('No Packs installed yet')).toBeTruthy();
  });

  it('marks installed flagships and keeps the section above the library', () => {
    render(<PackLibraryPane packs={[installedPack()]} onRemovePack={() => undefined} onImportClick={() => undefined} onNotice={() => undefined} />);
    expect(screen.getByTestId('flagship-pack-deskbot-studio').textContent).toContain('installed');
    expect(screen.getByTestId('pack-card-deskbot-studio')).toBeTruthy();
  });
});
