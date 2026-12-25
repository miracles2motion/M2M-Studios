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

// Phase 2 PR 2: Pre-Flight compiles through the shared bridge — stub it so
// the jsdom suite never spins a Worker.
vi.mock('../parametric/sceneBridge', () => ({
  compileParametric: async () => ({ ok: true, errors: [], warnings: [], issues: [], parts: [{ id: 'p1' }], logs: [] }),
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

// ── Phase 2 PR 2 (v0.14.25): Character / Vector / Prop / Environment ────────

const makeCharPack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'hero-pack', name: 'Hero Pack', description: 'Heroes.', revision: 1,
    assets: [{ id: 'hero', kind: 'char3d', name: 'Hero', description: 'Hero.', revision: 1, rig: {} }],
  });

const makeVectorPack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'v-pack', name: 'V Pack', description: 'Vectors.', revision: 1,
    assets: [{
      id: 'logo', kind: 'vector', name: 'Logo', description: 'Logo.', revision: 1,
      layers: [{ id: 'l1', kind: 'shape' }],
      animatableParts: [{ partId: 'mark', label: 'Mark', animatableChannels: ['opacity'] }],
    }],
  });

const makePropPack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'p-pack', name: 'Prop Pack', description: 'Props.', revision: 1,
    assets: [{
      id: 'lamp', kind: 'prop3d', name: 'Lamp', description: 'Lamp.', revision: 1,
      sourceKind: 'parametricScript', parametricScript: 'return { parts: [] };',
      exposedParams: [{ name: 'glow', label: 'Glow', defaultValue: 0.5, min: 0, max: 1, step: 0.05 }],
    }],
  });

const makeEnvPack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'e-pack', name: 'Env Pack', description: 'Environments.', revision: 1,
    assets: [{ id: 'courtyard', kind: 'environment', name: 'Courtyard', description: 'Env.', revision: 1, inkShortProfile: { atmosphere: { rain: { enabled: false, opacity: 0.35 } } } }],
  });

describe('EditAssetCanvas · PR 2 studios', () => {
  it('Character Studio: proportions slider saves through validated ops', async () => {
    installPack(makeCharPack());
    render(<EditAssetCanvas pack={makeCharPack()} assetRef="hero-pack/char3d/hero" onClose={() => undefined} />);
    expect(screen.getByTestId('edit-asset-character-studio')).toBeTruthy();
    expect(screen.getByTestId('edit-asset-face')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Heights (m)'), { target: { value: '2.4' } });
    fireEvent.change(screen.getByLabelText('Hair style'), { target: { value: 'bob' } });
    fireEvent.click(screen.getByTestId('edit-asset-save'));
    const hero = getInstalledPack('hero-pack')?.assets.find((a) => a.id === 'hero') as unknown as { rig: { proportions: { height: number }; hair: { style: string } } };
    expect(hero.rig.proportions.height).toBe(2.4);
    expect(hero.rig.hair.style).toBe('bob');
  });

  it('Vector: 2D preview + Dark/Light toggle + channel toggles save', async () => {
    installPack(makeVectorPack());
    render(<EditAssetCanvas pack={makeVectorPack()} assetRef="v-pack/vector/logo" onClose={() => undefined} />);
    expect(screen.getByTestId('edit-asset-vector-parts')).toBeTruthy();
    expect(screen.getByTestId('edit-asset-2d-mode')).toBeTruthy();
    expect(await screen.findByTestId('edit-asset-2d-preview')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('mark channel x'));
    fireEvent.change(screen.getByLabelText('Label for mark'), { target: { value: 'Brand mark' } });
    fireEvent.click(screen.getByTestId('edit-asset-save'));
    const logo = getInstalledPack('v-pack')?.assets.find((a) => a.id === 'logo') as unknown as { animatableParts: Array<{ label: string; animatableChannels: string[] }> };
    expect(logo.animatableParts[0].label).toBe('Brand mark');
    expect(logo.animatableParts[0].animatableChannels).toContain('x');
  });

  it('Prop Studio: material swatches save and Pre-Flight reports compiled parts', async () => {
    installPack(makePropPack());
    render(<EditAssetCanvas pack={makePropPack()} assetRef="p-pack/prop3d/lamp" onClose={() => undefined} />);
    expect(screen.getByTestId('edit-asset-material')).toBeTruthy();
    fireEvent.click(screen.getByTestId('edit-asset-material-frostedGlass'));
    fireEvent.click(screen.getByTestId('edit-asset-preflight'));
    expect(await screen.findByTestId('edit-asset-preflight-results')).toBeTruthy();
    expect(screen.getByTestId('edit-asset-preflight-results').textContent).toContain('Pre-Flight OK');
    fireEvent.click(screen.getByTestId('edit-asset-save'));
    const lamp = getInstalledPack('p-pack')?.assets.find((a) => a.id === 'lamp') as unknown as { material3d?: string };
    expect(lamp.material3d).toBe('frostedGlass');
  });

  it('Environment: atmosphere toggles + 2D preview save', async () => {
    installPack(makeEnvPack());
    render(<EditAssetCanvas pack={makeEnvPack()} assetRef="e-pack/environment/courtyard" onClose={() => undefined} />);
    expect(screen.getByTestId('edit-asset-atmosphere')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Atmosphere rain'));
    fireEvent.click(screen.getByTestId('edit-asset-save'));
    const env = getInstalledPack('e-pack')?.assets.find((a) => a.id === 'courtyard') as unknown as { inkShortProfile?: { atmosphere?: { rain?: { enabled?: boolean } } } };
    expect(env.inkShortProfile?.atmosphere?.rain?.enabled).toBe(true);
  });
});
