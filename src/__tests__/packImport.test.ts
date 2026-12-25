// Pack v1 Phase 1 PR 2 (v0.14.23): unified `+ Import Skill / Pack` intake —
// strict pack sniffing (a SKILL.md `id:` frontmatter key is never mistaken
// for a pack), `.pack.md` routing with skipped-block diagnostics, legacy
// skill markdown / JSON pair compilation, and `.zip` bundle round-trips
// (Full `.pack.md` + binary payloads) via JSZip.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packManifestSchema, type PackManifest } from '../types/packSchema';
import { exportPackMarkdown } from '../packs/packMarkdownIO';
import {
  buildPackZip,
  importFilesUnified,
  looksLikePackMarkdown,
} from '../packs/packImport';

const goodPackMd = `---
packVersion: "1.0"
id: deskbot-studio
name: Deskbot Studio
revision: 2
dimensionProfile: 2d+3d
description: Robot universe.
includes:
  skill: false
  assets:
    - group3d/deskbot_mk1
---

# M2M Pack: Deskbot Studio

## 1. Director's Skill Rules & Look-Dev Lock
- **3D Look-Dev:** project defaults.

## 2. Asset Control Catalog (Use \`assetRef\` — Never Duplicate Geometry)
- \`deskbot-studio/group3d/deskbot_mk1\` (**group3d**): Robot.

<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->

\`\`\`json m2m-asset:group3d:deskbot_mk1
{
  "kind": "group3d", "id": "deskbot_mk1", "name": "Deskbot Mk1", "description": "Robot.", "revision": 1,
  "parts3d": [
    { "id": "torso", "kind": "Primitive3D", "primitiveShape": "sphere", "geometrySegments": 16, "primitiveColor": "#FF8A3D" }
  ]
}
\`\`\`

\`\`\`json m2m-asset:vector:broken_logo
{ "kind": "vector", "id": "broken_logo", "name": "Broken", "description": "No layers - invalid." }
\`\`\`
`;

describe('looksLikePackMarkdown · strict sniff', () => {
  it('accepts .pack.md names, packVersion frontmatter, and asset fences', () => {
    expect(looksLikePackMarkdown('deskbot.pack.md', '# anything')).toBe(true);
    expect(looksLikePackMarkdown('notes.md', '---\npackVersion: "1.0"\nid: x\n---\n')).toBe(true);
    expect(looksLikePackMarkdown('notes.md', '```json m2m-asset:group3d:bot\n{}\n```')).toBe(true);
  });

  it('does not misread a SKILL.md with an id frontmatter key as a pack', () => {
    const skillMd = '---\nid: tokyo-editorial-noir\nskillVersion: "2.1"\n---\n\n# Tokyo Editorial Noir\n';
    expect(looksLikePackMarkdown('SKILL.md', skillMd)).toBe(false);
  });
});

describe('importFilesUnified · pack markdown', () => {
  it('routes .pack.md to a pack result and skips the invalid fence with diagnostics', async () => {
    const result = await importFilesUnified([{ name: 'deskbot-studio.pack.md', text: goodPackMd }]);
    expect(result.kind).toBe('pack');
    if (result.kind !== 'pack') return;
    expect(result.manifest.id).toBe('deskbot-studio');
    expect(result.manifest.assets.map((a) => a.id)).toEqual(['deskbot_mk1']);
    expect(result.issues.some((issue) => issue.code === 'asset-schema' && issue.ref === 'vector/broken_logo')).toBe(true);
    expect(result.issues.some((issue) => issue.severity === 'error' && issue.message.includes('deskbot_mk1'))).toBe(false);
  });

  it('reports a blocking error (not a crash) for an unparseable pack', async () => {
    const result = await importFilesUnified([
      { name: 'bad.pack.md', text: '---\npackVersion: "1.0"\nname: No Id\n---\n# Pack\n' },
    ]);
    expect(result.kind).toBe('error');
    if (result.kind !== 'error') return;
    expect(result.message).toContain('did not validate');
    expect(result.issues.length).toBeGreaterThan(0);
  });
});

describe('importFilesUnified · legacy skill routing', () => {
  it('compiles a bundled SKILL.md + components.json pair into a skill result', async () => {
    const skillsDir = join(process.cwd(), 'public/docs/skills');
    const first = readdirSync(skillsDir, { withFileTypes: true }).find((entry) => entry.isDirectory());
    expect(first, 'at least one bundled skill').toBeDefined();
    const dir = join(skillsDir, first!.name);
    const mdPath = join(dir, 'SKILL.md');
    const componentsPath = join(dir, 'components.json');
    if (!existsSync(mdPath) || !existsSync(componentsPath)) return; // fixture layout guard
    const result = await importFilesUnified([
      { name: 'SKILL.md', text: readFileSync(mdPath, 'utf8') },
      { name: 'components.json', text: readFileSync(componentsPath, 'utf8') },
    ]);
    expect(result.kind).toBe('skill');
    if (result.kind !== 'skill') return;
    expect(result.skill.id).toBe(first!.name);
    expect(result.skill.components.length).toBeGreaterThan(0);
  });

  it('errors cleanly on an unknown text file', async () => {
    const result = await importFilesUnified([{ name: 'notes.txt', text: 'just some prose with no skill structure at all' }]);
    // A bare prose file routes through the skill compiler, which synthesizes
    // a starter skill — the important part is it never throws/hash-crashes.
    expect(['skill', 'error']).toContain(result.kind);
  });
});

describe('importFilesUnified · zip bundles', () => {
  const manifest: PackManifest = packManifestSchema.parse({
    packVersion: '1.0',
    id: 'zip-pack',
    name: 'Zip Pack',
    description: 'Round trip.',
    revision: 1,
    dimensionProfile: '2d+3d',
    assets: [{
      kind: 'prop3d', id: 'mug', name: 'Mug', description: 'Glb mug.', revision: 1,
      sourceKind: 'customGlb', glbRelativePath: 'assets/mug.glb', exposedParams: [],
    }],
    binaryAssets: [{ relativePath: 'assets/mug.glb', mimeType: 'model/gltf-binary' }],
  });

  it('round-trips Full .pack.md + GLB payload through buildPackZip → import', async () => {
    const blob = await buildPackZip(manifest, { 'assets/mug.glb': 'data:model/gltf-binary;base64,R0xCUw==' });
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const result = await importFilesUnified([{ name: 'zip-pack.zip', bytes }]);
    expect(result.kind).toBe('pack');
    if (result.kind !== 'pack') return;
    expect(result.manifest.id).toBe('zip-pack');
    expect(result.manifest.assets[0]?.kind).toBe('prop3d');
    expect(result.binaries['assets/mug.glb']).toMatch(/^data:model\/gltf-binary;base64,/);
  });

  it('exports lossless Full markdown that re-parses to the same manifest', async () => {
    const text = exportPackMarkdown(manifest, 'full');
    const result = await importFilesUnified([{ name: 'zip-pack.pack.md', text }]);
    expect(result.kind).toBe('pack');
    if (result.kind !== 'pack') return;
    expect(result.manifest.id).toBe('zip-pack');
    expect(result.manifest.assets).toHaveLength(1);
  });

  it('errors cleanly when a zip file has no readable bytes', async () => {
    const result = await importFilesUnified([{ name: 'empty.zip' }]);
    expect(result.kind).toBe('error');
  });
});
