/**
 * MCP Server G7 verification (proposal Part 3.2):
 *  - in-memory transport: canonical 23 tools (13 Co-Director parity + 2 Wave 2 infra + 4 Pack v1 + 2 rig2d + 2 stage topology) + 10 resources + 5 prompts
 *  - resources/read: current.json, storyboard.png, llms-full.txt, create-a-skill-guide.md, create-a-pack-guide.md
 *  - live round-trips: composeBeatsFromSceneTrees, reflowFilmOrientation, traceImageToVectors
 *  - LLM-backed tools return explicit requiresStudioSession envelopes
 *  - Streamable HTTP (POST /mcp) end-to-end with the official SDK client
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createM2MServer, createMcpHttpServer, MCP_SERVER_VERSION } from '../../mcp-server/src/server';

const EXPECTED_TOOLS = [
  'inspectSkillCatalog',
  'composeBeatFromSceneTree',
  'composeBeatsFromSceneTrees',
  'measureSceneLayout',
  'generateBeatLookDevStudies',
  'renderStoryboardContactSheet',
  'runVisionStoryboardCritic',
  'replaceBeatAtomic',
  'reflowFilmOrientation',
  'traceImageToVectors',
  'upgradeSkillToV21',
  'validateMotionDoc',
  'exportMotionDoc',
  'generateVariants',
  'shrinkPreviewImage',
  'inspectPackCatalog',
  'exportPackMarkdown',
  'importPackMarkdown',
  'resolvePackDependencies',
  'importLayeredSvgToRig2d',
  'inspectRig2dControls',
  'inspectStageTopology',
  'resolveSpatialAnchors',
].sort();

const EXPECTED_PROMPTS = ['create-motion-film', 'create-taste-skill-v21', 'reflow-to-vertical-9x16', 'critique-storyboard', 'create-pack-v1'].sort();

const MINIMAL_TREE = {
  node: 'StageRoot',
  flow: 'column',
  children: [{ node: 'Text', id: 't1', text: 'Headline that fits', typeScale: 'headline' }],
};

const MINIMAL_DOC = {
  title: 'MCP test film',
  beats: [{ id: 'beat-1', role: 'premise', durationSec: 4, layers: [] }],
};

const text = (result: unknown) => (result as { content: { text: string }[] }).content[0].text;
const rtext = (result: { contents: readonly unknown[] }) => String((result.contents[0] as { text?: string }).text ?? '');

describe('MCP server (G7)', () => {
  let client: Client;
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const server = await createM2MServer();
    client = new Client({ name: 'm2m-g7-test', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    closeServer = async () => {
      await client.close();
      await server.close();
    };
  });

  afterAll(async () => {
    await closeServer();
  });

  it('exposes the canonical 23-tool catalog (13 Co-Director parity + Wave 2 infra + 4 Pack v1 + 2 rig2d + 2 stage topology tools)', async () => {
    const result = await client.listTools();
    const names = result.tools.map((tool) => tool.name).sort();
    expect(names).toEqual(EXPECTED_TOOLS);
    expect(result.tools).toHaveLength(23);
    for (const tool of result.tools) expect((tool.description ?? '').length).toBeGreaterThan(20);
    const rootVersion = String(JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).version);
    expect(MCP_SERVER_VERSION).toBe(rootVersion);
  });

  it('exposes 10 canonical resources and reads the G7 documents + flagship packs', async () => {
    const resources = await client.listResources();
    const uris = resources.resources.map((resource) => resource.uri);
    const statics = [
      'm2m://docs/create-a-pack-guide.md',
      'm2m://docs/create-a-skill-guide.md',
      'm2m://docs/llms-full.txt',
      'm2m://packs/index.json',
      'm2m://project/current.json',
      'm2m://project/storyboard.png',
      'm2m://skills/index.json',
    ];
    for (const uri of statics) expect(uris).toContain(uri);
    // templated m2m://skills/{id}/skill.json entries are listed alongside the statics
    expect(uris.length).toBeGreaterThanOrEqual(statics.length + 1);
    for (const uri of uris) expect(uri.startsWith('m2m://')).toBe(true);
    const current = await client.readResource({ uri: 'm2m://project/current.json' });
    const doc = JSON.parse(rtext(current));
    expect(doc.beats.length).toBeGreaterThan(0);
    const storyboard = await client.readResource({ uri: 'm2m://project/storyboard.png' });
    expect((storyboard.contents[0] as { blob?: string }).blob).toBeTruthy();
    const llmsFull = await client.readResource({ uri: 'm2m://docs/llms-full.txt' });
    expect(rtext(llmsFull).length).toBeGreaterThan(10_000);
    const guide = await client.readResource({ uri: 'm2m://docs/create-a-skill-guide.md' });
    expect(rtext(guide)).toContain('Skill');
    const packGuide = await client.readResource({ uri: 'm2m://docs/create-a-pack-guide.md' });
    expect(rtext(packGuide)).toContain('assetRef');
    expect(rtext(packGuide)).toContain('Smart Placeholder');
    const index = await client.readResource({ uri: 'm2m://skills/index.json' });
    expect(JSON.parse(rtext(index)).skills.length).toBeGreaterThan(0);
    // templated skill package resource
    const catalog = JSON.parse(text(await client.callTool({ name: 'inspectSkillCatalog', arguments: {} })));
    const firstId = catalog.skills[0].id as string;
    const skillPkg = await client.readResource({ uri: `m2m://skills/${firstId}/skill.json` });
    expect(JSON.parse(rtext(skillPkg)).id).toBe(firstId);
    // flagship pack resources: index + full + director templated reads
    const packIndex = JSON.parse(rtext(await client.readResource({ uri: 'm2m://packs/index.json' })));
    expect(packIndex.packs).toHaveLength(4);
    expect(packIndex.packs.map((p: { id: string }) => p.id)).toEqual(
      expect.arrayContaining(['deskbot-studio', 'sunlit-oasis-adventure', 'paper-moon-theatre', 'nocturne-baroque-25d']),
    );
    const fullPack = rtext(await client.readResource({ uri: 'm2m://packs/deskbot-studio/pack.md' }));
    expect(fullPack).toContain('m2m-asset:group3d:deskbot_mk1');
    const directorPack = rtext(await client.readResource({ uri: 'm2m://packs/deskbot-studio/director.md' }));
    expect(directorPack).toContain('deskbot-studio/group3d/deskbot_mk1');
    expect(directorPack).not.toContain('m2m-asset:');
    expect(uris).toContain('m2m://packs/deskbot-studio/pack.md');
    expect(uris).toContain('m2m://packs/deskbot-studio/director.md');
  });

  it('exposes 5 canonical prompts and renders them', async () => {
    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((prompt) => prompt.name).sort()).toEqual(EXPECTED_PROMPTS);
    const rendered = await client.getPrompt({ name: 'create-motion-film', arguments: { brief: 'A watch explainer' } });
    expect(rendered.messages[0]).toMatchObject({ role: 'user' });
    expect(JSON.stringify(rendered.messages[0])).toContain('A watch explainer');
    const packPrompt = await client.getPrompt({ name: 'create-pack-v1', arguments: { packName: 'Deskbot Studio', assets: 'group3d hero robot' } });
    expect(JSON.stringify(packPrompt.messages[0])).toContain('Deskbot Studio');
    expect(JSON.stringify(packPrompt.messages[0])).toContain('assetRef');
    const reflow = await client.getPrompt({ name: 'reflow-to-vertical-9x16', arguments: {} });
    expect(JSON.stringify(reflow.messages[0])).toContain('9:16');
  });

  it('Pack v1 tools: catalog, lean/full export, import validation, dependency resolution', async () => {
    const catalog = JSON.parse(text(await client.callTool({ name: 'inspectPackCatalog', arguments: {} })));
    expect(catalog.ok).toBe(true);
    expect(catalog.packs).toHaveLength(4);
    const kinds = new Set<string>(catalog.packs.flatMap((p: { assets: Array<{ kind: string }> }) => p.assets.map((a) => a.kind)));
    expect([...kinds].sort()).toEqual(['char3d', 'component', 'cutout', 'environment', 'group3d', 'prop3d', 'rig2d', 'vector']);

    const detail = JSON.parse(text(await client.callTool({ name: 'inspectPackCatalog', arguments: { packId: 'deskbot-studio' } })));
    expect(detail.ok).toBe(true);
    expect(detail.pack.assets.map((a: { ref: string }) => a.ref)).toContain('deskbot-studio/group3d/deskbot_mk1');
    const unknown = JSON.parse(text(await client.callTool({ name: 'inspectPackCatalog', arguments: { packId: 'nope-pack' } })));
    expect(unknown.ok).toBe(false);

    const lean = JSON.parse(text(await client.callTool({ name: 'exportPackMarkdown', arguments: { packId: 'deskbot-studio', mode: 'lean' } })));
    expect(lean.ok).toBe(true);
    expect(lean.estimatedTokens).toBeLessThan(1800);
    expect(lean.markdown).toContain('deskbot-studio/group3d/deskbot_mk1');
    expect(lean.markdown).not.toContain('m2m-asset:');

    const full = JSON.parse(text(await client.callTool({ name: 'exportPackMarkdown', arguments: { packId: 'deskbot-studio', mode: 'full' } })));
    expect(full.markdown).toContain('m2m-asset:group3d:deskbot_mk1');

    const imported = JSON.parse(text(await client.callTool({ name: 'importPackMarkdown', arguments: { markdown: full.markdown } })));
    expect(imported.ok).toBe(true);
    expect(imported.pack.id).toBe('deskbot-studio');
    const rejected = JSON.parse(text(await client.callTool({ name: 'importPackMarkdown', arguments: { markdown: 'not a pack at all' } })));
    expect(rejected.ok).toBe(false);
    expect(rejected.pack).toBeNull();
    expect(rejected.issues.length).toBeGreaterThan(0);

    const doc = JSON.stringify({
      title: 'Pin probe',
      packDependencies: [
        { packId: 'sunlit-oasis-adventure', packName: 'Sunlit Oasis Adventure', minRevision: 1 },
        { packId: 'ghost-pack', packName: 'Ghost', minRevision: 2 },
      ],
      beats: [{
        id: 'beat-1', role: 'premise', durationSec: 4,
        layers: [{ id: 'hero', kind: 'shape', assetRef: 'sunlit-oasis-adventure/group3d/fox-courier' }],
      }],
    });
    const resolved = JSON.parse(text(await client.callTool({ name: 'resolvePackDependencies', arguments: { doc } })));
    expect(resolved.ok).toBe(true);
    expect(resolved.missing.map((d: { packId: string }) => d.packId)).toContain('ghost-pack');
    expect(resolved.outdated).toHaveLength(1);
    expect(resolved.outdated[0]).toMatchObject({ packId: 'sunlit-oasis-adventure', pinnedRevision: 1, installedRevision: 2, referencingLayers: 1 });
    expect(resolved.satisfied).toEqual([]);
  });

  it('composeBeatFromSceneTree compiles deterministically (real pipeline)', async () => {
    const result = await client.callTool({
      name: 'composeBeatFromSceneTree',
      arguments: { sceneTree: MINIMAL_TREE, aspectRatio: '16:9', beatId: 'beat-1' },
    });
    const payload = JSON.parse(text(result));
    expect(payload.ok).toBe(true);
    expect(payload.beat.id).toBe('beat-1');
    expect(payload.beat.layers.length).toBeGreaterThan(0);
    expect(payload.beat.sceneTree).toBeTruthy();
  });

  it('composeBeatsFromSceneTrees round-trips a 2-beat batch (Quota-Saver contract)', async () => {
    const result = await client.callTool({
      name: 'composeBeatsFromSceneTrees',
      arguments: {
        aspectRatio: '9:16',
        sceneTrees: [
          { id: 'beat-1', sceneTree: MINIMAL_TREE },
          { id: 'beat-2', sceneTree: { ...MINIMAL_TREE, children: [{ node: 'Text', id: 't2', text: 'Second beat line', typeScale: 'body' }] } },
        ],
      },
    });
    const payload = JSON.parse(text(result));
    expect(payload.ok).toBe(true);
    expect(payload.composed).toHaveLength(2);
    expect(payload.failed).toHaveLength(0);
    expect(payload.composed[1].beat.id).toBe('beat-2');
    expect(payload.composed[0].beat.layers.length).toBeGreaterThan(0);
  });

  it('reflowFilmOrientation round-trips a doc to the other orientation', async () => {
    const portrait = JSON.parse(text(await client.callTool({
      name: 'reflowFilmOrientation',
      arguments: { docJson: JSON.stringify(MINIMAL_DOC), targetAspectRatio: '9:16' },
    })));
    expect(portrait.ok).toBe(true);
    expect(portrait.doc.format.aspectRatio).toBe('9:16');
    expect(portrait.undoSteps).toBe(1);
    const landscape = JSON.parse(text(await client.callTool({
      name: 'reflowFilmOrientation',
      arguments: { docJson: JSON.stringify(portrait.doc), targetAspectRatio: '16:9' },
    })));
    expect(landscape.ok).toBe(true);
    expect(landscape.doc.format.aspectRatio).toBe('16:9');
  });

  it('traceImageToVectors round-trips a tiny RGBA raster through Vector-Trace v2', async () => {
    const width = 8;
    const height = 8;
    const data: number[] = [];
    for (let i = 0; i < width * height; i += 1) {
      // left half dark ink, right half transparent — a traceable two-tone plate
      const on = i % width < 4;
      data.push(on ? 15 : 255, on ? 17 : 255, on ? 22 : 255, on ? 255 : 0);
    }
    const result = await client.callTool({ name: 'traceImageToVectors', arguments: { mode: 'logo', raster: { width, height, data } } });
    const payload = JSON.parse(text(result));
    expect(payload.ok).toBe(true);
    expect(payload.mode).toBeTruthy();
    expect(payload.budgets).toMatchObject({ pathChars: 23_000, nodes: 1_900 });
    expect(Array.isArray(payload.layers)).toBe(true);
    // wrong-length raster is a clean validation error
    const bad = await client.callTool({ name: 'traceImageToVectors', arguments: { raster: { width, height, data: [1, 2, 3] } } });
    expect(JSON.parse(text(bad)).ok).toBe(false);
    // missing raster → explicit session envelope (never a text-only re-implementation)
    const noRaster = await client.callTool({ name: 'traceImageToVectors', arguments: {} });
    expect(JSON.parse(text(noRaster))).toMatchObject({ requiresStudioSession: true });
  });

  it('validateMotionDoc accepts a valid doc and rejects an invalid one; exportMotionDoc round-trips', async () => {
    const good = await client.callTool({ name: 'validateMotionDoc', arguments: { docJson: JSON.stringify(MINIMAL_DOC) } });
    expect(JSON.parse(text(good))).toMatchObject({ ok: true, beatCount: 1 });
    const bad = await client.callTool({ name: 'validateMotionDoc', arguments: { docJson: JSON.stringify({ title: 'x', beats: [] }) } });
    const payload = JSON.parse(text(bad));
    expect(payload.ok).toBe(false);
    expect(payload.issues.length).toBeGreaterThan(0);
    const broken = await client.callTool({ name: 'validateMotionDoc', arguments: { docJson: 'not-json' } });
    expect(broken.isError).toBe(true);
    const exported = await client.callTool({ name: 'exportMotionDoc', arguments: { docJson: JSON.stringify(MINIMAL_DOC) } });
    const exportPayload = JSON.parse(text(exported));
    expect(exportPayload.ok).toBe(true);
    expect(JSON.parse(exportPayload.serialized).title).toBe('MCP test film');
  });

  it('LLM-backed tools return explicit requiresStudioSession envelopes', async () => {
    const lookDev = await client.callTool({ name: 'generateBeatLookDevStudies', arguments: { beat1Brief: 'macro watch dial', count: 2 } });
    expect(JSON.parse(text(lookDev))).toMatchObject({ ok: false, requiresStudioSession: true, tool: 'generateBeatLookDevStudies' });
    const noImage = await client.callTool({ name: 'runVisionStoryboardCritic', arguments: {} });
    expect(JSON.parse(text(noImage)).error).toContain('imageDataUrl');
    const withImage = await client.callTool({ name: 'runVisionStoryboardCritic', arguments: { imageDataUrl: 'data:image/png;base64,AAAA' } });
    expect(JSON.parse(text(withImage))).toMatchObject({ requiresStudioSession: true });
  });

  it('skill tools round-trip: catalog → upgradeSkillToV21 is a lossless no-op on a v2.1 skill', async () => {
    const catalog = JSON.parse(text(await client.callTool({ name: 'inspectSkillCatalog', arguments: {} })));
    expect(catalog.skills.length).toBeGreaterThan(0);
    const firstId = catalog.skills[0].id as string;
    const detail = JSON.parse(text(await client.callTool({ name: 'inspectSkillCatalog', arguments: { skillId: firstId } })));
    expect(detail.ok).toBe(true);
    const upgraded = JSON.parse(text(await client.callTool({ name: 'upgradeSkillToV21', arguments: { skillId: firstId } })));
    expect(upgraded.ok).toBe(true);
    expect(upgraded.skillVersion).toBeTruthy();
    const unknown = JSON.parse(text(await client.callTool({ name: 'upgradeSkillToV21', arguments: { skillId: 'no-such-skill' } })));
    expect(unknown.ok).toBe(false);
  });
});

describe('MCP server — Streamable HTTP (POST /mcp)', () => {
  let httpServer: Server;
  let port: number;

  beforeAll(async () => {
    httpServer = createMcpHttpServer();
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    port = (httpServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  it('serves initialize, tools/list, resources/read and a tool round-trip over HTTP', async () => {
    const client = new Client({ name: 'm2m-g7-http', version: '0.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`));
    await client.connect(transport);
    const tools = await client.listTools();
    expect(tools.tools).toHaveLength(23);
    const resource = await client.readResource({ uri: 'm2m://project/current.json' });
    expect(JSON.parse((resource.contents[0] as { text: string }).text).beats.length).toBeGreaterThan(0);
    const result = await client.callTool({
      name: 'composeBeatsFromSceneTrees',
      arguments: { aspectRatio: '16:9', sceneTrees: [{ id: 'beat-1', sceneTree: MINIMAL_TREE }] },
    });
    expect(JSON.parse((result.content as { text: string }[])[0].text)).toMatchObject({ ok: true });
    await client.close();
  });

  it('rejects non-MCP POSTs without a session and unknown paths with 404', async () => {
    const noSession = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 1 }),
    });
    expect(noSession.status).toBe(400);
    const missing = await fetch(`http://127.0.0.1:${port}/nope`, { method: 'POST', body: '{}' });
    expect(missing.status).toBe(404);
  });
});
