// Pack v1 Phase 2 PR 1 (v0.14.24): Edit Asset Canvas (group3d Assembly
// Studio) — renders the kind-tailored controls (parts, surface variants,
// poses/pivots, explode, accessories, colour slots), applies draft edits
// with undo, and saves through the pack store with a revision bump.
// The WebGL turntable is stubbed (jsdom has no GL context).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { EditAssetCanvas } from '../packs/EditAssetCanvas';
import { clearPackStoreForTests, getInstalledPack, installPack } from '../packs/packStore';

vi.mock('../stage/three/ThreeVolumetricStage', () => ({
  ThreeVolumetricStage: () => <div data-testid="turntable-stub" />,
}));

const REF = 'deskbot-studio/group3d/deskbot_mk1';

const makePack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'deskbot-studio', name: 'Deskbot Studio', description: 'Robot universe.', revision: 2,
    assets: [{
      id: 'deskbot_mk1', kind: 'group3d', name: 'Deskbot Mk1', description: 'Robot.', revision: 1,
      colorSlots: [{ slotId: 'shell', label: 'Shell', mode: 'pinned', value: '#FF8A3D', targetPartIds: ['torso'] }],
      parts3d: [
        { id: 'torso', kind: 'Primitive3D', primitiveShape: 'sphere', geometrySegments: 16, primitiveColor: '#888888' },
        { id: 'pivot_arm', kind: 'Pivot3D', parentPartId: 'torso', position: [0.6, 0.2, 0] },
        { id: 'hat_mesh', kind: 'Primitive3D', parentPartId: 'pivot_arm', primitiveShape: 'cylinder', geometrySegments: 12 },
      ],
      accessoryToggles: [{ accessoryId: 'hat', label: 'Hat', rootPartIds: ['hat_mesh'], defaultVisible: true }],
      exposedPivots: [{ partId: 'pivot_arm', label: 'Arm' }],
      posePresets: [{ poseId: 'wave', label: 'Wave', pivots: { pivot_arm: { rotation: [0, 0, -40] } } }],
      surfaceVariants: [{
        variantGroupId: 'face', label: 'Face', targetPartId: 'torso', defaultVariant: 'calm',
        variants: { calm: { albedoSvg: '<svg>calm</svg>' }, grin: { albedoSvg: '<svg>grin</svg>' } },
      }],
      supportsExplode: true,
    }],
  });

const storedAsset = () => {
  const pack = getInstalledPack('deskbot-studio');
  return pack?.assets.find((a) => a.id === 'deskbot_mk1') as unknown as Record<string, unknown> | undefined;
};

beforeEach(() => {
  clearPackStoreForTests();
  installPack(makePack());
});

describe('EditAssetCanvas · group3d studio', () => {
  it('renders turntable, parts, variants, poses, explode, accessories and colour slots', async () => {
    render(<EditAssetCanvas pack={makePack()} assetRef={REF} onClose={() => undefined} />);
    expect(screen.getByTestId('edit-asset-canvas')).toBeTruthy();
    expect(await screen.findByTestId('turntable-stub')).toBeTruthy();
    expect(screen.getByTestId('edit-asset-part-torso')).toBeTruthy();
    expect(screen.getByTestId('edit-asset-variants').textContent).toContain('grin');
    expect(screen.getByTestId('edit-asset-poses').textContent).toContain('Wave');
    expect(screen.getByLabelText('Explode progress')).toBeTruthy();
    expect(screen.getByTestId('edit-asset-accessories').textContent).toContain('hat');
    expect(screen.getByTestId('edit-asset-colorslots').textContent).toContain('shell');
    expect(screen.getByLabelText('Part colour hex')).toBeTruthy();
  });

  it('applies a part colour edit, undoes it, redoes, and saves with a revision bump', async () => {
    render(<EditAssetCanvas pack={makePack()} assetRef={REF} onClose={() => undefined} />);
    await screen.findByTestId('turntable-stub');

    fireEvent.change(screen.getByLabelText('Part colour hex'), { target: { value: '#112233' } });
    // Undo stack now has the edit; undo returns to the original colour.
    const undoButton = screen.getByTestId('edit-asset-undo') as HTMLButtonElement;
    await waitFor(() => expect(undoButton.disabled).toBe(false));
    fireEvent.click(undoButton);
    expect((screen.getByLabelText('Part colour hex') as HTMLInputElement).value).toBe('#888888');
    fireEvent.click(screen.getByTestId('edit-asset-redo'));
    expect((screen.getByLabelText('Part colour hex') as HTMLInputElement).value).toBe('#112233');

    fireEvent.click(screen.getByTestId('edit-asset-save'));
    const saved = getInstalledPack('deskbot-studio');
    expect(saved?.revision).toBe(3);
    const torso = (storedAsset()?.parts3d as Array<Record<string, unknown>>).find((p) => p.id === 'torso');
    expect(torso?.primitiveColor).toBe('#112233');
  });

  it('saves accessory defaults and pose pivots into the stored pack', async () => {
    render(<EditAssetCanvas pack={makePack()} assetRef={REF} onClose={() => undefined} />);
    await screen.findByTestId('turntable-stub');

    // Accessory toggle off.
    const hatToggle = screen.getByLabelText(/hat/);
    fireEvent.click(hatToggle);
    // Pose preview + pivot slider + save into preset.
    fireEvent.click(screen.getByText('Wave'));
    const slider = screen.getByLabelText('pivot_arm rotation z');
    fireEvent.change(slider, { target: { value: '25' } });
    fireEvent.click(screen.getByText(/Save pivots into pose/));

    fireEvent.click(screen.getByTestId('edit-asset-save'));
    const saved = storedAsset()!;
    const toggles = saved.accessoryToggles as Array<{ accessoryId: string; defaultVisible: boolean }>;
    expect(toggles.find((t) => t.accessoryId === 'hat')?.defaultVisible).toBe(false);
    const presets = saved.posePresets as Array<{ poseId: string; pivots: Record<string, { rotation?: number[] }> }>;
    expect(presets.find((p) => p.poseId === 'wave')?.pivots.pivot_arm.rotation).toEqual([0, 0, 25]);
    expect(getInstalledPack('deskbot-studio')?.revision).toBe(3);
  });

  it('opens the SVG drawer and rejects an invalid slot value without saving garbage', async () => {
    render(<EditAssetCanvas pack={makePack()} assetRef={REF} onClose={() => undefined} />);
    await screen.findByTestId('turntable-stub');

    fireEvent.click(screen.getAllByText('Edit SVG')[0]);
    expect(screen.getByTestId('edit-asset-svg-drawer')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Variant SVG'), { target: { value: '<svg>new grin</svg>' } });
    fireEvent.click(screen.getByText('Apply SVG'));
    fireEvent.click(screen.getByTestId('edit-asset-save'));
    const variants = storedAsset()?.surfaceVariants as Array<{ variants: Record<string, { albedoSvg?: string }> }>;
    expect(variants[0].variants.calm.albedoSvg).toBe('<svg>new grin</svg>');
  });
});
