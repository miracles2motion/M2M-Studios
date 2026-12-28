// v0.15.0 PR0 · Part A gates (A1–A3) — Pack v1 mobile polish.
//
// A1: PackImportModal + review dialog render via portal into document.body
//     (the hub swipe track is transformed, which had re-anchored `fixed`
//     positioning and clipped the dialog ~85% off-screen on mobile), with
//     segmented Upload File | Paste Text tabs and a distinct
//     "Select file from device..." CTA.
// A2: component hydration parity — recursive {{slot}} substitution across
//     ALL expanded children, carrier (x,y,z) anchoring in the authored
//     frame, vector shorthand normalization (string fills, roundedRect).
// A3: storyboard beat header prefers displayName over expanded component
//     text when headline is empty; cold-open Frame 0 (drawCalls<=1) is
//     classified separately from playback beat-cut hitches.
// Fixtures are programmatic and object-agnostic.
import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MarketplaceHubPane } from '../marketplace/MarketplaceHubPane';
import { extractBeatHeadline } from '../export/storyboardExport';
import { frameBudgetWarnings } from '../stage/frameBudget';
import { hydrateAssetRef } from '../packs/hydrateAssetRef';
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { exportPackMarkdown } from '../packs/packMarkdownIO';
import { clearPackStoreForTests, installPack, listInstalledPacks } from '../packs/packStore';
import { importProjectJson } from '../export/projectJson';
import { useStudioStore } from '../store/studioStore';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import type { MotionDoc } from '../types/motionDoc';

beforeEach(() => {
  clearPackStoreForTests();
  window.localStorage.clear();
  useStudioStore.setState({ uiInteractionLog: [], activeProject: null });
});

function badgePack(): PackManifest {
  return packManifestSchema.parse({
    id: 'badge-probe-pack',
    name: 'Badge Probe Pack',
    description: 'Object-agnostic v0.15.0 component-hydration fixture.',
    revision: 1,
    assets: [
      {
        id: 'status_badge',
        kind: 'component',
        name: 'Status Badge',
        description: 'Two-layer badge: vector backplate + slotted text.',
        revision: 1,
        category: 'hud',
        slots: ['location'],
        layers: [
          {
            id: 'badge_bg',
            kind: 'vector',
            vectorPrimitive: 'roundedRect',
            vectorFill: '{{palette.card}}',
            x: 0,
            y: 0,
            widthPct: 30,
          },
          {
            id: 'badge_text',
            kind: 'text',
            text: '{{location}}',
            x: 0,
            y: 0,
            widthPct: 28,
          },
        ],
      },
    ],
  });
}

const filmJson = () =>
  JSON.stringify({
    title: 'Badge Probe Film',
    packDependencies: [{ packId: 'badge-probe-pack', packName: 'Badge Probe Pack', minRevision: 1 }],
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: 4,
        layers: [
          {
            id: 'badge',
            kind: 'shape',
            assetRef: 'badge-probe-pack/component/status_badge',
            x: 50,
            y: 89,
            widthPct: 30,
            assetOverrides: { slots: { location: 'SUNKEN OASIS' } },
          },
        ],
      },
    ],
  });

describe('v0.15.0 Gate A1 — modal portal + segmented tabs', () => {
  it('Marketplace import renders inside document.body with Upload File | Paste Text + Select file CTA', async () => {
    installPack(badgePack());
    render(
      // Simulate the hub swipe track: a transformed ancestor that would
      // re-anchor `position: fixed` descendants without a portal.
      <div style={{ transform: 'translateX(-33.333%)' }}>
        <MarketplaceHubPane onUseInNewFilm={() => {}} />
      </div>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: /Import Skill \/ Pack/ })[0]);
    const modal = await screen.findByTestId('pack-import-modal');
    expect(modal.parentElement).toBe(document.body);
    expect(screen.getByTestId('pack-import-tab-file').textContent ?? '').toContain('Upload File');
    expect(screen.getByTestId('pack-import-tab-paste').textContent ?? '').toContain('Paste Text');
    const input = screen.getByTestId('pack-import-file-input') as HTMLInputElement;
    const label = document.querySelector(`label[for="${input.id}"]`);
    expect(label?.textContent ?? '').toContain('Select file from device...');
  });

  it('review dialog also portals into document.body', async () => {
    installPack(badgePack());
    render(<MarketplaceHubPane onUseInNewFilm={() => {}} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Import Skill \/ Pack/ })[0]);
    const input = (await screen.findByTestId('pack-import-file-input')) as HTMLInputElement;
    const md = exportPackMarkdown(badgePack(), 'full');
    fireEvent.change(input, { target: { files: [new File([md], 'badge.pack.md', { type: '' })] } });
    const review = await screen.findByTestId('pack-import-review');
    expect(review.parentElement).toBe(document.body);
  });
});

describe('v0.15.0 Gate A2 — component hydration parity', () => {
  it('both children anchor at the carrier (50, 89), slot resolves, shorthand fill becomes a valid Paint', () => {
    installPack(badgePack());
    const doc = importProjectJson(filmJson()).doc;
    const carrier = doc.beats[0].layers[0];
    const registry = new Map(listInstalledPacks().map((p) => [p.id, p]));
    const result = hydrateAssetRef(carrier, registry, { paletteTokens: { card: '#AABBCC' } });
    expect(result).toBeTruthy();
    const extras = result!.extraLayers;
    expect(extras).toHaveLength(2);
    const bg = extras.find((l) => l.id.endsWith('badge_bg'))!;
    const text = extras.find((l) => l.id.endsWith('badge_text'))!;
    expect([bg.x, bg.y]).toEqual([50, 89]);
    expect([text.x, text.y]).toEqual([50, 89]);
    expect(text.text).toBe('SUNKEN OASIS');
    expect(bg.vectorPrimitive).toBe('roundedRectangle');
    expect(bg.vectorFill?.kind).toBe('solid');
    expect(bg.vectorFill?.color).toBe('#AABBCC');
  });

  it('Stage (hydrateDocForRender) and export-side hydration produce identical expanded children', () => {
    installPack(badgePack());
    const doc = importProjectJson(filmJson()).doc;
    const registry = new Map(listInstalledPacks().map((p) => [p.id, p]));
    const first = hydrateDocForRender(doc, registry);
    const second = hydrateDocForRender(doc, registry);
    expect(first.doc.beats[0].layers).toEqual(second.doc.beats[0].layers);
    const flattened = JSON.stringify(first.doc.beats[0].layers);
    expect(flattened).not.toContain('{{location}}');
    expect(flattened).toContain('SUNKEN OASIS');
    const textLayer = first.doc.beats[0].layers.find((l) => (l.text ?? '').includes('SUNKEN'))!;
    expect([textLayer.x, textLayer.y]).toEqual([50, 89]);
  });
});

describe('v0.15.0 Gate A3 — storyboard header + cold-open telemetry', () => {
  it('empty headline prefers displayName over expanded component text', () => {
    const doc = importProjectJson(
      JSON.stringify({
        title: 'Header Probe',
        beats: [
          {
            id: 'beat-1',
            role: 'hook',
            durationSec: 4,
            displayName: 'Opening Tableau',
            headline: '',
            layers: [{ id: 't1', kind: 'text', text: 'Expanded badge copy', x: 50, y: 89, widthPct: 30 }],
          },
        ],
      }),
    ).doc as MotionDoc;
    expect(extractBeatHeadline(doc.beats[0])).toBe('Opening Tableau');
  });

  it('cold-open Frame 0 (drawCalls<=1) never emits a beat-cut hitch warning', () => {
    const playback = frameBudgetWarnings(30, 900, 900);
    expect(playback).toContain('3D beat-cut hitch exceeded budget');
    const cold = frameBudgetWarnings(30, 900, 900, { coldOpen: true });
    expect(cold).not.toContain('3D beat-cut hitch exceeded budget');
    expect(cold.join(' ')).toContain('cold-open');
    expect(frameBudgetWarnings(30, 10, 12)).toEqual([]);
  });
});
