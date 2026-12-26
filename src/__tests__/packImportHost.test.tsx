// v0.14.29 §§1/4/5.1+5.3 — Studio banner file-picker → review modal →
// commit → live re-hydration, reproduced deterministically in jsdom.
//
// The v0.14.28 mobile failure: tapping "Import Pack to hydrate" opened
// the Android picker; selecting the .pack.md closed it and NOTHING
// happened — no modal, no toast, no telemetry. Root causes fixed here:
// the banner-owned `<input accept=".pack.md">` (compound-extension accept
// mishandled by Android pickers + input unmountable with banner state)
// is replaced by the persistent shell-level PackImportHost input with a
// permissive accept + content sniffing; results surface as modal/toast/
// flight-recorder events, never silence. The synthetic pack is generated
// programmatically (52-part group3d + prop3d + environment + component,
// ~95 KB class) and the File carries `type: ""` like an Android
// `content://` picker result.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { importProjectJson } from '../export/projectJson';
import { AppToastHost } from '../shell/appToast';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { MissingPackBanner } from '../packs/MissingPackBanner';
import { PackImportHost } from '../packs/PackImportHost';
import { exportPackMarkdown } from '../packs/packMarkdownIO';
import { clearPackStoreForTests, listInstalledPacks } from '../packs/packStore';
import { packManifestSchema } from '../types/packSchema';
import { useStudioStore } from '../store/studioStore';
import type { MotionDoc } from '../types/motionDoc';

const part = (i: number) => ({
  id: `part-${i}`,
  kind: 'Primitive3D',
  primitiveShape: 'sphere',
  primitiveColor: '#888888',
  geometrySegments: 12,
  position: [i * 0.01, 0, 0],
});

function syntheticPackMarkdown(): string {
  const manifesto = packManifestSchema.parse({
    id: 'synthetic-pack',
    name: 'Synthetic Pack',
    description: 'Programmatic host-flow fixture (v0.14.29).',
    revision: 1,
    assets: [
      {
        id: 'courier',
        kind: 'group3d',
        name: 'Synthetic Courier',
        description: '52-part generated character.',
        revision: 1,
        defaultMaterial3d: 'brushedMetal',
        parts3d: Array.from({ length: 52 }, (_, i) => part(i)),
        surfaceVariants: [
          {
            variantGroupId: 'finish',
            label: 'Finish',
            targetPartId: 'part-1',
            defaultVariant: 'matte',
            variants: {
              matte: { resolution: 512, albedoSvg: `<svg>${'<path d="M0 0h10v10z"/>'.repeat(1300)}</svg>` },
            },
          },
        ],
      },
      {
        id: 'relic',
        kind: 'prop3d',
        name: 'Synthetic Relic',
        description: 'group3d-sourced prop.',
        revision: 1,
        sourceKind: 'group3d',
        group3dPayload: { parts3d: Array.from({ length: 8 }, (_, i) => part(i)) },
      },
      {
        id: 'courtyard',
        kind: 'environment',
        name: 'Synthetic Courtyard',
        description: '26-part set.',
        revision: 1,
        setGroup3dParts: Array.from({ length: 26 }, (_, i) => part(i)),
      },
      {
        id: 'badge',
        kind: 'component',
        name: 'Synthetic Badge',
        description: '2-layer badge.',
        revision: 1,
        category: 'card',
        slots: [],
        layers: [{ id: 'badge_frame', kind: 'vector', vectorPrimitive: 'roundedRectangle', x: 62, y: 24, widthPct: 24 }],
      },
    ],
  });
  return exportPackMarkdown(manifesto, 'full');
}

function missingPackDoc(): MotionDoc {
  return importProjectJson(
    JSON.stringify({
      title: 'Host Flow Probe',
      packDependencies: [{ packId: 'synthetic-pack', minRevision: 1 }],
      beats: [
        {
          id: 'beat-1',
          role: 'hook',
          durationSec: 4,
          layers: [
            { id: 'courier', kind: 'model3d', assetRef: 'synthetic-pack/group3d/courier', x: 50, y: 55, widthPct: 50 },
            { id: 'badge', kind: 'shape', assetRef: 'synthetic-pack/component/badge', x: 62, y: 24, widthPct: 24 },
          ],
        },
      ],
    }),
  ).doc;
}

const packEvents = () =>
  useStudioStore.getState().uiInteractionLog.filter((e) => e.event.startsWith('pack_import_'));

function renderStudioSurface(doc: MotionDoc) {
  return render(
    <>
      <MissingPackBanner doc={doc} />
      <PackImportHost />
      <AppToastHost />
    </>,
  );
}

beforeEach(() => {
  clearPackStoreForTests();
  useStudioStore.setState({ uiInteractionLog: [] });
});

describe('v0.14.29 PackImportHost (Studio banner flow)', () => {
  it('file picker → review modal → install → live re-hydration, with telemetry and no silent drop', async () => {
    const doc = missingPackDoc();
    const { container } = renderStudioSurface(doc);

    // Banner visible; the file input lives at SHELL level, outside the banner.
    const banner = screen.getByTestId('missing-pack-banner');
    const input = container.querySelector<HTMLInputElement>('[data-testid="pack-import-input"]');
    expect(input, 'persistent shell-level pack input must be mounted').toBeTruthy();
    expect(banner.contains(input)).toBe(false);

    const markdown = syntheticPackMarkdown();
    const file = new File([markdown], 'synthetic chronicles.pack.md (1).txt', { type: '' });
    expect(file.size).toBeGreaterThan(40_000); // multi-asset ~95 KB-class payload

    fireEvent.click(screen.getByRole('button', { name: /Import Pack to hydrate/i }));
    fireEvent.change(input!, { target: { files: [file] } });

    // The review modal opens (no silent no-op despite type:"" + odd name).
    const modal = await screen.findByTestId('pack-import-review');
    expect(modal).toBeTruthy();
    // Input value reset so re-selecting the same file re-fires change.
    expect(input!.value).toBe('');

    const started = packEvents().find((e) => e.event === 'pack_import_started');
    expect(started?.detail?.source).toBe('studio_banner');
    expect(String(started?.detail?.filename)).toContain('synthetic');
    expect(Number(started?.detail?.sizeBytes)).toBe(file.size);
    const parsed = packEvents().find((e) => e.event === 'pack_import_parsed');
    expect(parsed?.detail?.packId).toBe('synthetic-pack');
    expect(parsed?.detail?.assetCount).toBe(4);
    expect(parsed?.detail?.skippedBlocks).toBe(0);

    fireEvent.click(screen.getByTestId('pack-import-install'));

    await waitFor(() => {
      expect(listInstalledPacks().map((p) => p.id)).toContain('synthetic-pack');
    });
    // Banner dismisses itself once the registry satisfies the film.
    await waitFor(() => {
      expect(screen.queryByTestId('missing-pack-banner')).toBeNull();
    });
    // Confirmation toast is unmistakable.
    const toast = await screen.findByTestId('app-toast');
    expect(toast.textContent).toContain('Installed');
    expect(toast.textContent).toContain('Synthetic Pack');

    const committed = packEvents().find((e) => e.event === 'pack_import_committed');
    expect(committed?.detail?.packId).toBe('synthetic-pack');
    expect(committed?.detail?.mode).toBe('installed');

    // Live re-hydration: the same doc now resolves against the store.
    const registry = new Map(listInstalledPacks().map((p) => [p.id, p] as const));
    const { missingRefs, hydratedRefs } = hydrateDocForRender(doc, registry);
    expect(missingRefs).toEqual([]);
    expect(hydratedRefs).toContain('synthetic-pack/group3d/courier');
  });

  it('re-selecting the same file fires the flow again (input.value reset)', async () => {
    const doc = missingPackDoc();
    const { container } = renderStudioSurface(doc);
    const input = container.querySelector<HTMLInputElement>('[data-testid="pack-import-input"]')!;
    const file = new File([syntheticPackMarkdown()], 'synthetic.pack.md', { type: 'text/markdown' });

    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByTestId('pack-import-review');
    expect(input.value).toBe('');
    // Cancel via backdrop, then select the SAME File object again.
    fireEvent.click(screen.getByTestId('pack-import-review'));
    await waitFor(() => expect(screen.queryByTestId('pack-import-review')).toBeNull());

    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByTestId('pack-import-review');
  });

  it('storage failure surfaces an explicit error (toast + pack_import_failed), never a silent drop', async () => {
    const doc = missingPackDoc();
    const { container } = renderStudioSurface(doc);
    const input = container.querySelector<HTMLInputElement>('[data-testid="pack-import-input"]')!;
    const file = new File([syntheticPackMarkdown()], 'synthetic.pack.md', { type: '' });

    // jsdom Storage instances ignore instance-level spies/shadows — patch the prototype.
    const storageProto = Object.getPrototypeOf(window.localStorage) as Storage;
    const originalSetItem = storageProto.setItem;
    Object.defineProperty(storageProto, 'setItem', {
      configurable: true,
      writable: true,
      value: () => {
        throw new Error('QuotaExceededError');
      },
    });
    try {
      fireEvent.change(input, { target: { files: [file] } });
      await screen.findByTestId('pack-import-review');
      fireEvent.click(screen.getByTestId('pack-import-install'));

      const toast = await screen.findByTestId('app-toast');
      expect(toast.textContent).toContain('Could not save');
      expect(listInstalledPacks()).toEqual([]);
      const failed = packEvents().find((e) => e.event === 'pack_import_failed');
      expect(failed?.detail?.stage).toBe('persist');
      expect(String(failed?.detail?.reason)).toContain('Could not save');
    } finally {
      Object.defineProperty(storageProto, 'setItem', { configurable: true, writable: true, value: originalSetItem });
    }
  });
});
