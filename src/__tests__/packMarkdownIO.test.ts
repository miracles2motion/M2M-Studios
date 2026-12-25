// Pack v1 (v0.14.22): .pack.md round-trip — Full export parses back losslessly,
// Lean export strips fences and stays under the 1,800-token Director budget,
// diffs are field-level, merges bump revisions deterministically, and the
// legacy Skill adapter projects components into component assets.
import { describe, expect, it } from 'vitest';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import {
  detectImportFormat,
  diffPacks,
  estimateTokens,
  exportPackMarkdown,
  isPackMarkdown,
  mergePackUpdate,
  parsePackMarkdown,
  skillToPackManifest,
} from '../packs/packMarkdownIO';

const fixturePack = (): PackManifest =>
  packManifestSchema.parse({
    id: 'sunlit-oasis-adventure',
    name: 'Sunlit Oasis Adventure',
    description: 'Sunlit low-poly adventure universe.',
    revision: 2,
    dimensionProfile: '2d+3d',
    skill: {
      skillVersion: '3.0',
      id: 'sunlit-oasis-adventure',
      palette: { surface: '#F5F2EB', accent: '#C9463E' },
      antiSlopBans: ['Never enable legacy SSAO over matte faces'],
      lookDev3d: { toneMapping: 'neutral', lightingRig: 'macroKeyLight', envPreset: 'warmEditorial', floorMode: 'shadowCatcher', postFxDefaults: { ssao: 0 } },
      cameraGrammar: { allowedMovePresets: ['ORBIT', 'LOW_HERO_SYMMETRIC'], focalLengthRangeMm: [32, 54] },
    },
    assets: [
      {
        id: 'fox-courier', kind: 'group3d', name: 'Fox Courier', description: 'Hooded fox courier.', revision: 1,
        colorSlots: [{ slotId: 'cloakColor', label: 'Cloak', mode: 'pinned', value: '#C9463E', targetPartIds: ['torso_core'] }],
        parts3d: [
          { id: 'torso_core', kind: 'Primitive3D', primitiveShape: 'capsule', geometrySegments: 16, primitiveColor: '#C9463E' },
        ],
        surfaceVariants: [{
          variantGroupId: 'face', label: 'Face', targetPartId: 'torso_core', defaultVariant: 'determined',
          variants: { determined: { albedoSvg: '<svg/>' }, smirk: { albedoSvg: '<svg>s</svg>' } },
        }],
      },
      {
        id: 'lead-hunter', kind: 'char3d', name: 'Lead Hunter', description: 'Anime hunter lead.', revision: 1,
        rig: { seed: 77, outfit: { style: 'trenchCoat' } },
        face: { style: 'animeSharp', defaultExpression: 'focused' },
      },
    ],
  });

describe('exportPackMarkdown / parsePackMarkdown round-trip', () => {
  it('Full mode is lossless: fences parse back to the same manifest', () => {
    const manifest = fixturePack();
    const markdown = exportPackMarkdown(manifest, 'full');
    expect(isPackMarkdown(markdown)).toBe(true);
    const parsed = parsePackMarkdown(markdown);
    expect(parsed.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(parsed.manifest).not.toBeNull();
    expect(parsed.manifest?.id).toBe('sunlit-oasis-adventure');
    expect(parsed.manifest?.revision).toBe(2);
    expect(parsed.manifest?.assets).toHaveLength(2);
    expect(parsed.manifest?.assets.map((a) => `${a.kind}/${a.id}`)).toEqual(['group3d/fox-courier', 'char3d/lead-hunter']);
    expect(parsed.manifest?.skill).toMatchObject({ skillVersion: '3.0' });
    const group = parsed.manifest?.assets.find((a) => a.kind === 'group3d');
    if (group?.kind === 'group3d') {
      expect(group.surfaceVariants[0].variants.smirk.albedoSvg).toContain('s');
      expect(group.colorSlots?.[0].value).toBe('#C9463E');
    }
  });

  it('Lean mode strips fences, keeps the catalog, and stays under 1,800 tokens', () => {
    const markdown = exportPackMarkdown(fixturePack(), 'lean');
    expect(markdown).not.toContain('m2m-asset:');
    expect(markdown).not.toContain('m2m-skill');
    expect(markdown).toContain('sunlit-oasis-adventure/group3d/fox-courier');
    expect(markdown).toContain('surfaceVariants');
    expect(markdown).toContain('assetRef');
    expect(estimateTokens(markdown)).toBeLessThan(1800);
  });

  it('collects per-fence diagnostics instead of throwing on bad JSON', () => {
    const bad = [
      '---',
      'packVersion: "1.0"',
      'id: broken-pack',
      'name: Broken',
      'description: Broken pack.',
      'revision: 1',
      '---',
      '',
      '```json m2m-asset:group3d:bad-one',
      '{not json',
      '```',
      '',
      '```json m2m-asset:group3d:bad-two',
      '{ "kind": "group3d", "id": "wrong-id", "name": "X", "description": "Y", "parts3d": [] }',
      '```',
    ].join('\n');
    const parsed = parsePackMarkdown(bad);
    expect(parsed.issues.some((i) => i.code === 'asset-fence-json')).toBe(true);
    expect(parsed.issues.some((i) => i.code === 'asset-schema' || i.code === 'asset-fence-mismatch')).toBe(true);
    expect(parsed.manifest?.assets).toHaveLength(0);
  });

  it('detects import formats for the unified entrypoint', () => {
    expect(detectImportFormat(exportPackMarkdown(fixturePack(), 'full'))).toBe('pack-markdown');
    expect(detectImportFormat('---\nskillVersion: "2.1"\nname: Old Skill\n---\n# Skill')).toBe('skill-markdown');
    expect(detectImportFormat(JSON.stringify({ title: 'Film', beats: [] }))).toBe('project-json');
    expect(detectImportFormat(JSON.stringify({ skillVersion: '2.1', palette: {} }))).toBe('skill-json');
    expect(detectImportFormat('plain prose with no structure at all')).toBe('unknown');
  });
});

describe('diffPacks / mergePackUpdate', () => {
  it('reports added, field-edited, and unchanged assets plus skill change', () => {
    const existing = fixturePack();
    const incoming = fixturePack();
    incoming.revision = 3;
    const char = incoming.assets.find((a) => a.kind === 'char3d');
    if (char?.kind === 'char3d') char.description = 'Updated hunter lead.';
    incoming.assets.push({
      id: 'crystal-compass', kind: 'prop3d', name: 'Crystal Compass', description: 'A compass.', revision: 1,
      sourceKind: 'parametricScript', parametricScript: 'gear(1)',
    } as PackManifest['assets'][number]);
    const skill = incoming.skill as Record<string, unknown>;
    skill.lookDev3d = { ...(skill.lookDev3d as Record<string, unknown>), exposure: 1.2 };

    const diff = diffPacks(existing, incoming);
    expect(diff.added).toEqual(['prop3d/crystal-compass']);
    expect(diff.edited).toEqual([{ ref: 'char3d/lead-hunter', changedFields: ['description'] }]);
    expect(diff.unchanged).toEqual(['group3d/fox-courier']);
    expect(diff.skillChanged).toBe(true);
    expect(diff.incomingRevision).toBe(3);
  });

  it('update mode guarantees a strictly higher revision; copy mode renames', () => {
    const existing = fixturePack();
    const incoming = fixturePack(); // same revision 2
    const updated = mergePackUpdate(existing, incoming, 'update');
    expect(updated.revision).toBe(3);
    expect(updated.id).toBe(existing.id);
    const copied = mergePackUpdate(existing, incoming, 'copy', 'sunlit-oasis-remix');
    expect(copied.id).toBe('sunlit-oasis-remix');
    expect(copied.revision).toBe(2);
    // Originals untouched.
    expect(existing.revision).toBe(2);
  });
});

describe('skillToPackManifest (legacy adapter)', () => {
  it('projects Skill v2.1 components into component assets', () => {
    const manifest = skillToPackManifest({
      id: 'Editorial Daily',
      name: 'Editorial Daily',
      tagline: 'Swiss editorial',
      dimensionProfile: '2d',
      category: 'editorial',
      autoinvoke: false,
      keywords: [],
      fontPairing: { display: 'Inter', body: 'Inter' },
      motionSignature: { entrance: 'riseIn', easing: 'expoOut', transitionOut: 'blurCrossfade', staggerSec: 0.08 },
      motionDna: { easingFamily: 'expo', staggerCadenceMs: 80, overshootRatio: 0, velocityPeak: 1, spatialAxes: ['y'] },
      tasteDials: { motionIntensity: 0.5, visualDensity: 0.5, spatialVariance: 0.5 },
      palette: { surface: '#FFFFFF', card: '#FAFAFA', ink: '#111111', mutedInk: '#666666', accent: '#0055FF', secondary: '#FF5500', border: '#DDDDDD' },
      backgroundPreset: 'swissHairlineGrid',
      stageMood: 'editorial',
      antiSlopBans: [],
      components: [
        { id: 'hero-card', name: 'Hero Card', category: 'card', description: 'Big card.', slots: ['title'], layers: [{ id: 'card-bg', kind: 'vector' } as never] },
        { id: 'broken-comp', name: 'Broken', category: 'card', description: '', layers: [] },
      ],
      skillMarkdown: '',
      source: 'imported-md',
    } as never);
    expect(manifest.id).toBe('editorial-daily');
    expect(manifest.skill).toMatchObject({ skillVersion: '2.1' });
    const componentAssets = manifest.assets.filter((a) => a.kind === 'component');
    expect(componentAssets).toHaveLength(1);
    expect(componentAssets[0].id).toBe('hero-card');
  });
});
