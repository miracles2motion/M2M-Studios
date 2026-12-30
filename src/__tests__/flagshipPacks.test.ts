// Pack v1 Phase 3 (v0.14.26): the four flagship starter packs are
// machine-validated exemplars — each `public/packs/*.pack.md` parses with
// zero error diagnostics, round-trips losslessly through the exporter,
// hydrates every asset against the real registry, and stays under the
// Lean Director budget. Across the set, all eight asset kinds appear.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stageLayerSchema } from '../types/motionDoc';
import { diffPacks, estimateTokens, exportPackMarkdown, parsePackMarkdown } from '../packs/packMarkdownIO';
import { createPackRegistry, hydrateAssetRef } from '../packs/hydrateAssetRef';
import { FLAGSHIP_PACKS } from '../packs/flagshipPacks';

const readFlagship = (file: string): string =>
  readFileSync(join(process.cwd(), 'public', 'packs', file), 'utf8');

describe('flagship starter packs', () => {
  it('ships exactly four exemplars whose metadata matches the files', () => {
    expect(FLAGSHIP_PACKS).toHaveLength(4);
    for (const meta of FLAGSHIP_PACKS) {
      const parsed = parsePackMarkdown(readFlagship(meta.file));
      expect(parsed.manifest, `${meta.file} must parse`).toBeTruthy();
      expect(parsed.manifest?.id).toBe(meta.id);
      expect(parsed.manifest?.name).toBe(meta.name);
      expect([...new Set(parsed.manifest?.assets.map((a) => a.kind))].sort()).toEqual([...meta.kinds].sort());
    }
  });

  it('covers every asset kind across the set', () => {
    const kinds = new Set<string>();
    for (const meta of FLAGSHIP_PACKS) for (const kind of meta.kinds) kinds.add(kind);
    expect([...kinds].sort()).toEqual(['char3d', 'component', 'cutout', 'environment', 'group3d', 'prop3d', 'rig2d', 'vector']);
  });

  for (const meta of FLAGSHIP_PACKS) {
    describe(meta.id, () => {
      it('parses with no error diagnostics and round-trips losslessly', () => {
        const parsed = parsePackMarkdown(readFlagship(meta.file));
        expect(parsed.issues.filter((i) => i.severity === 'error')).toEqual([]);
        const manifest = parsed.manifest!;
        const reparsed = parsePackMarkdown(exportPackMarkdown(manifest, 'full')).manifest!;
        const diff = diffPacks(manifest, reparsed);
        expect(diff.added).toEqual([]);
        expect(diff.edited).toEqual([]);
        expect(diff.skillChanged).toBe(false);
        expect(reparsed.assets).toHaveLength(manifest.assets.length);
      });

      it('keeps the Lean Director View under 1,800 tokens', () => {
        const manifest = parsePackMarkdown(readFlagship(meta.file)).manifest!;
        expect(estimateTokens(exportPackMarkdown(manifest, 'lean'))).toBeLessThan(1800);
      });

      it('hydrates every asset against the registry (vector/component expand to layers)', () => {
        const manifest = parsePackMarkdown(readFlagship(meta.file)).manifest!;
        const registry = createPackRegistry([manifest]);
        expect(manifest.assets.length).toBeGreaterThanOrEqual(3);
        for (const asset of manifest.assets) {
          const carrier = stageLayerSchema.parse({
            id: 'flagship-probe',
            kind: asset.kind === 'char3d' || asset.kind === 'cutout' ? 'rig_anchor' : 'model3d',
            x: 50, y: 55, widthPct: 50,
            assetRef: `${manifest.id}/${asset.kind}/${asset.id}`,
          });
          const hydrated = hydrateAssetRef(carrier, registry);
          expect(hydrated, `${asset.kind}/${asset.id} must hydrate`).toBeTruthy();
          if (asset.kind === 'vector' || asset.kind === 'component') {
            expect(hydrated!.extraLayers.length).toBeGreaterThan(0);
          }
          if (asset.kind === 'environment') {
            expect(hydrated!.background).toBeTruthy();
          }
        }
      });
    });
  }
});
