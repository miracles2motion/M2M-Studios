// v0.14.30 — ONE eager PackImportModal for every .pack.md entrypoint.
//
// On-device root cause (v0.14.29): the working Projects → Import JSON
// uses an always-mounted input triggered by a direct ref click, while
// the Marketplace pane owned a conditionally-rendered input and the
// Studio banner dispatched a CustomEvent into a React.lazy host — the
// picker opened, closed, and produced no event, modal, or error.
// These gates pin the unified contract: synchronous open from BOTH
// entrypoints, a no-`accept` label-driven input read BEFORE value
// reset (FileReader fallback), content-sniffed detection for renamed /
// type-less files (`document_9821`, mime ""), Paste-tab parity, a red
// in-modal error + `pack_import_failed` telemetry that never silently
// drops a file, the packs+skills Marketplace badge, and one-click
// "Use in New Film" (pin + lookDev3d + starter assetRef).
// Fixtures are programmatic and object-agnostic — no brand names.
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MarketplaceHubPane } from '../marketplace/MarketplaceHubPane';
import { MissingPackBanner } from '../packs/MissingPackBanner';
import { PackImportModal } from '../packs/PackImportModal';
import { openPackImportModal } from '../packs/packImportModalStore';
import { exportPackMarkdown } from '../packs/packMarkdownIO';
import { applyPackStarterToDoc, docReferencesPack, packStarterAsset } from '../packs/packStarter';
import { clearPackStoreForTests, installPack, listInstalledPacks } from '../packs/packStore';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { importProjectJson } from '../export/projectJson';
import { AppToastHost } from '../shell/appToast';
import { ProjectsHub } from '../shell/ProjectsHub';
import { useStudioStore } from '../store/studioStore';
import { packManifestSchema, type PackManifest } from '../types/packSchema';

const part = (i: number) => ({
  id: `part-${i}`,
  kind: 'Primitive3D',
  primitiveShape: 'sphere',
  primitiveColor: '#888888',
  geometrySegments: 12,
  position: [i * 0.01, 0, 0],
});

function probePack(): PackManifest {
  return packManifestSchema.parse({
    id: 'modal-probe-pack',
    name: 'Modal Probe Pack',
    description: 'Object-agnostic v0.14.30 import-modal fixture.',
    revision: 3,
    skill: { lookDev3d: { envPreset: 'warmEditorial', exposure: 1.1 } },
    assets: [
      {
        id: 'hero',
        kind: 'group3d',
        name: 'Probe Hero',
        description: 'Starter subject.',
        revision: 1,
        defaultMaterial3d: 'brushedMetal',
        parts3d: [part(0), part(1)],
      },
      {
        id: 'relic',
        kind: 'prop3d',
        name: 'Probe Relic',
        description: 'Secondary asset.',
        revision: 1,
        sourceKind: 'group3d',
        material3d: 'glossyVinylToy',
        group3dPayload: { parts3d: [part(0)] },
      },
    ],
  });
}

const PACK_MD = exportPackMarkdown(probePack(), 'full');
const HERO_REF = 'modal-probe-pack/group3d/hero';

const filmJson = (withDeps: boolean) =>
  JSON.stringify({
    title: 'Modal Probe Film',
    ...(withDeps
      ? { packDependencies: [{ packId: 'modal-probe-pack', packName: 'Modal Probe Pack', minRevision: 3 }] }
      : {}),
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: 4,
        layers: [{ id: 'hero', kind: 'model3d', assetRef: HERO_REF, x: 50, y: 55, widthPct: 50 }],
      },
    ],
  });

beforeEach(() => {
  clearPackStoreForTests();
  window.localStorage.clear();
  useStudioStore.setState({ uiInteractionLog: [], activeProject: null });
});

const uploadToModal = async (file: File) => {
  const input = (await screen.findByTestId('pack-import-file-input')) as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  return input;
};

describe('v0.14.30 shared PackImportModal — entrypoints', () => {
  it('Marketplace "+ Import Skill / Pack" opens the modal synchronously; input has no accept and is label-driven', async () => {
    render(<MarketplaceHubPane onUseInNewFilm={() => {}} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Import Skill \/ Pack/ })[0]);
    const input = (await screen.findByTestId('pack-import-file-input')) as HTMLInputElement;
    expect(screen.getByTestId('pack-import-modal')).toBeTruthy();
    expect(input.getAttribute('accept')).toBeNull();
    expect(input.style.display).not.toBe('none');
    expect(input.id).toBeTruthy();
    expect(document.querySelector(`label[for="${input.id}"]`)).toBeTruthy();
    expect((input as HTMLInputElement).multiple).toBe(true);
  });

  it('Studio banner button opens the same modal synchronously (no lazy host, no CustomEvent)', async () => {
    const doc = importProjectJson(filmJson(true)).doc;
    render(
      <>
        <MissingPackBanner doc={doc} />
        <PackImportModal />
      </>,
    );
    expect(screen.getByTestId('missing-pack-banner')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Import Pack to hydrate/ }));
    expect(await screen.findByTestId('pack-import-file-input')).toBeTruthy();
  });

  it('reads file bytes BEFORE resetting input.value (reset lands in finally)', async () => {
    render(<PackImportModal />);
    openPackImportModal('marketplace');
    const input = (await screen.findByTestId('pack-import-file-input')) as HTMLInputElement;
    // jsdom never synthesizes a fakepath value for file inputs, so probe
    // the ORDER instead: capture every `input.value` write and prove the
    // reset write lands only AFTER the deferred byte read resolves.
    const valueWrites: string[] = [];
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => '',
      set: (v: string) => {
        valueWrites.push(v);
      },
    });
    const bytes = new TextEncoder().encode(PACK_MD);
    let releaseRead: (buf: ArrayBuffer) => void = () => {};
    const pendingRead = new Promise<ArrayBuffer>((resolve) => {
      releaseRead = resolve;
    });
    const file = new File([PACK_MD], 'document_9821', { type: '' });
    Object.defineProperty(file, 'arrayBuffer', { value: () => pendingRead });
    fireEvent.change(input, { target: { files: [file] } });
    const writesAfterDispatch = valueWrites.length;
    expect(valueWrites.filter((v) => v === '')).toHaveLength(0);
    releaseRead(bytes.buffer.slice(0));
    await screen.findByText(/Detected format: Pack/);
    expect(valueWrites.length).toBeGreaterThan(writesAfterDispatch);
    expect(valueWrites[valueWrites.length - 1]).toBe('');
  });
});

describe('v0.14.30 shared PackImportModal — renamed / type-less uploads', () => {
  it('document_9821 with mime "" → live status lines → review → install → toast → banner dismisses → Stage hydrates', async () => {
    const doc = importProjectJson(filmJson(true)).doc;
    render(
      <>
        <MissingPackBanner doc={doc} />
        <PackImportModal />
        <AppToastHost />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Import Pack to hydrate/ }));
    await uploadToModal(new File([PACK_MD], 'document_9821', { type: '' }));

    const selectedLine = await screen.findByTestId('pack-import-status-selected');
    expect(selectedLine.textContent ?? '').toMatch(/document_9821/);
    expect(selectedLine.textContent ?? '').toMatch(/mime: ""/);
    expect(await screen.findByText(/Detected format: Pack \(modal-probe-pack r3\) · 2 assets · 0 skipped/)).toBeTruthy();

    fireEvent.click(await screen.findByTestId('pack-import-install'));
    await waitFor(() => expect(listInstalledPacks().map((p) => p.id)).toContain('modal-probe-pack'));
    expect(await screen.findByText(/Installed "Modal Probe Pack" r3/)).toBeTruthy();

    // Live re-hydration: banner dismisses without reload and the same doc
    // now hydrates through the render entrypoint.
    await waitFor(() => expect(screen.queryByTestId('missing-pack-banner')).toBeNull());
    const registry = new Map(listInstalledPacks().map((p) => [p.id, p]));
    const { hydratedRefs, missingRefs } = hydrateDocForRender(doc, registry);
    expect(hydratedRefs).toContain(HERO_REF);
    expect(missingRefs).toEqual([]);
  });

  it('application/octet-stream renamed blob installs identically (content sniffing, never filename/mime)', async () => {
    render(<PackImportModal />);
    openPackImportModal('marketplace');
    await uploadToModal(new File([PACK_MD], 'download.bin', { type: 'application/octet-stream' }));
    expect(await screen.findByText(/Detected format: Pack \(modal-probe-pack r3\)/)).toBeTruthy();
    fireEvent.click(await screen.findByTestId('pack-import-install'));
    await waitFor(() => expect(listInstalledPacks().map((p) => p.id)).toContain('modal-probe-pack'));
  });
});

describe('v0.14.30 PackImportModal — Paste tab parity', () => {
  it('pasted markdown runs the identical parse → review → install pipeline', async () => {
    render(<PackImportModal />);
    openPackImportModal('marketplace');
    fireEvent.click(await screen.findByTestId('pack-import-tab-paste'));
    fireEvent.change(screen.getByTestId('pack-import-paste-text'), { target: { value: PACK_MD } });
    fireEvent.click(screen.getByTestId('pack-import-paste-review'));
    expect(await screen.findByText(/Detected format: Pack \(modal-probe-pack r3\) · 2 assets/)).toBeTruthy();
    fireEvent.click(await screen.findByTestId('pack-import-install'));
    await waitFor(() => expect(listInstalledPacks().map((p) => p.id)).toContain('modal-probe-pack'));
    const events = useStudioStore.getState().uiInteractionLog.map((e) => e.event);
    expect(events).toContain('pack_import_started');
    expect(events).toContain('pack_import_committed');
  });
});

describe('v0.14.30 PackImportModal — failures stay visible', () => {
  it('malformed input → red in-modal error box, modal stays open, pack_import_failed telemetry', async () => {
    render(<PackImportModal />);
    openPackImportModal('studio_banner');
    await uploadToModal(new File(['{broken json'], 'broken.json', { type: 'application/json' }));
    const box = await screen.findByTestId('pack-import-error');
    expect(box.textContent?.length).toBeGreaterThan(0);
    expect(screen.getByTestId('pack-import-modal')).toBeTruthy();
    await waitFor(() =>
      expect(useStudioStore.getState().uiInteractionLog.some((e) => e.event === 'pack_import_failed')).toBe(true),
    );
  });

  it('unrelated markdown notes → in-modal explanation, never a silent drop', async () => {
    render(<PackImportModal />);
    openPackImportModal('studio_banner');
    await uploadToModal(new File(['# Release notes\nNothing pack-shaped here.'], 'notes.md', { type: 'text/markdown' }));
    const box = await screen.findByTestId('pack-import-error');
    expect(box.textContent?.length).toBeGreaterThan(0);
    expect(screen.getByTestId('pack-import-modal')).toBeTruthy();
  });
});

describe('v0.14.30 pack starter transforms (Use in New Film / Add to Current)', () => {
  it('pins packDependencies at installed revision, applies lookDev3d envPreset, seeds Beat 1 starter layer', () => {
    const pack = probePack();
    expect(packStarterAsset(pack)?.id).toBe('hero');
    const blank = importProjectJson(filmJson(false)).doc;
    const next = applyPackStarterToDoc(blank, pack);
    expect(next.packDependencies).toEqual([{ packId: 'modal-probe-pack', packName: 'Modal Probe Pack', minRevision: 3 }]);
    expect(next.background.envPreset).toBe('warmEditorial');
    const starter = next.beats[0].layers.find((l) => l.assetRef === HERO_REF);
    expect(starter).toBeTruthy();
    expect(starter?.kind).toBe('model3d');
    expect(docReferencesPack(next, pack.id)).toBe(true);
  });

  it('never lowers an existing pin and never duplicates the starter layer', () => {
    const pack = probePack();
    const pinned = importProjectJson(
      JSON.stringify({
        title: 'Pinned Film',
        packDependencies: [{ packId: 'modal-probe-pack', packName: 'Modal Probe Pack', minRevision: 5 }],
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 4,
            layers: [{ id: 'hero', kind: 'model3d', assetRef: HERO_REF, x: 50, y: 55, widthPct: 50 }],
          },
        ],
      }),
    ).doc;
    const next = applyPackStarterToDoc(pinned, pack);
    expect(next.packDependencies?.[0].minRevision).toBe(5);
    expect(next.beats[0].layers.filter((l) => l.assetRef === HERO_REF)).toHaveLength(1);
  });
});

describe('v0.14.30 ProjectsHub — badge + Use in New Film', () => {
  it('Marketplace badge counts installed packs (not just published skills)', async () => {
    installPack(probePack());
    render(
      <MemoryRouter initialEntries={['/projects']}>
        <ProjectsHub />
      </MemoryRouter>,
    );
    const tab = await waitFor(() => {
      const found = screen.getByRole('tab', { name: /Marketplace/ });
      expect(found.textContent ?? '').toMatch(/Marketplace\s*1/);
      return found;
    });
    expect(tab).toBeTruthy();
  });

  it('"Use in New Film" creates a pinned film with lookDev3d background and starter asset', async () => {
    installPack(probePack());
    const onNavigateSpy = vi.fn();
    render(
      <MemoryRouter initialEntries={['/projects']}>
        <ProjectsHub />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Marketplace/ }));
    fireEvent.click(await screen.findByRole('tab', { name: /Packs/ }));
    fireEvent.click(await screen.findByTestId('pack-use-new-film-modal-probe-pack'));
    await waitFor(() => {
      const active = useStudioStore.getState().activeProject;
      expect(active).toBeTruthy();
      expect(active!.doc.packDependencies).toEqual([
        { packId: 'modal-probe-pack', packName: 'Modal Probe Pack', minRevision: 3 },
      ]);
      expect(active!.doc.background.envPreset).toBe('warmEditorial');
      expect(active!.doc.beats[0].layers.some((l) => l.assetRef === HERO_REF)).toBe(true);
    });
    expect(onNavigateSpy).not.toHaveBeenCalled();
  });
});
