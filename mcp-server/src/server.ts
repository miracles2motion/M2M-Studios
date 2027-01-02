/**
 * @m2m-studio/mcp-server — official MCP surface for M2M Studio (proposal Part 3.2).
 *
 * Canonical catalog (1:1 parity with the in-app Co-Director tools):
 *   23 tools · 10 resources · 5 prompts
 * Dual transports: stdio (default) and Streamable HTTP (POST /mcp, session-aware).
 *
 * Zero dependencies beyond the official Model Context Protocol SDK: the server
 * reuses the app's real deterministic modules (Semantic Layout Compiler,
 * Lossless Sanitizer, contact-sheet builder, reflow engine, Vector-Trace v2
 * engine, skill registry, Zod contracts). The three LLM-backed tools return
 * explicit `requiresStudioSession` envelopes — an MCP process never holds an
 * API key.
 */
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { meshRig2dSchema, motionDocSchema, type MeshRig2d, type MotionDoc } from '../../src/types/motionDoc';
import { importLayeredSvgToRig2d } from '../../src/rig2d/importLayeredArtwork';
import { leanRig2dControlSurface } from '../../src/rig2d/leanRig2d';
import { lintDocActorCollisionsHydrated } from '../../src/stage/three/actorCollision3d';
import { compileSceneTree } from '../../src/layout/compiler';
import { enforceCameraSafe } from '../../src/layout/cameraSafe';
import { losslessSanitizeDoc } from '../../src/layout/sanitizer';
import { buildStoryboardContactSheet } from '../../src/layout/contactSheet';
import { reflowFilmOrientation, type ReflowTarget } from '../../src/layout/reflow';
import { upgradeSkillToV21 } from '../../src/layout/skillV21';
import { measureLayerBox } from '../../src/ops/layerBounds';
import { measureTextBox } from '../../src/stage/textMeasure';
import { traceRasterToVectors } from '../../src/vector/traceV2/engine';
import type { TraceImageToVectorsOptions } from '../../src/vector/traceV2/types';
import { SCHEMA_NODE_BUDGET, SCHEMA_PATH_BUDGET } from '../../src/vector/traceV2/stage6';
import { getSkillById, listAllSkills } from '../../src/marketplace/tasteSkillsRegistry';
import { compileParametric } from '../../src/parametric/sceneBridge';
import { inspectStageTopology, resolveSpatialAnchors } from '../../src/stage/stageTopology';
import { estimateTokens, exportPackMarkdown, parsePackMarkdown } from '../../src/packs/packMarkdownIO';
import { createPackRegistry, layersReferencingPack, missingPackDependencies, outdatedPackPins, type PackRegistry } from '../../src/packs/hydrateAssetRef';
import { FLAGSHIP_PACKS } from '../../src/packs/flagshipPacks';
import type { PackManifest, Rig2dAsset } from '../../src/types/packSchema';
import { generateVariantBatch, shrinkPreviewPng, withHeartbeat, CancelledError } from './g8';

/** Server version tracks the repo root package.json (never drifts from releases). */
function rootPackageVersion(): string {
  const candidates = [resolve(process.cwd(), 'package.json'), resolve(process.cwd(), '..', 'package.json')];
  try { candidates.push(fileURLToPath(new URL('../../package.json', import.meta.url))); } catch { /* non-file module URL */ }
  for (const candidate of candidates) {
    try { return String(JSON.parse(readFileSync(candidate, 'utf8')).version); } catch { /* try next */ }
  }
  return '0.0.0';
}
export const MCP_SERVER_VERSION = rootPackageVersion();

/** Tools that need a live model + BYOK key (never available inside MCP). */
const LLM_BACKED = new Set(['generateBeatLookDevStudies', 'runVisionStoryboardCritic']);
const MAX_BATCH = 5;

const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });
const requiresSession = (tool: string, reason: string) => json({ ok: false, requiresStudioSession: true, tool, reason });

/** notifications/progress sender bound to the current request's progressToken (G8 heartbeats). */
function progressSender(server: McpServer, extra: { _meta?: { progressToken?: string | number } } | undefined) {
  return {
    progressToken: extra?._meta?.progressToken,
    send: (n: { progressToken: string | number; progress: number; total?: number; message?: string }) =>
      server.server.notification({ method: 'notifications/progress', params: { ...n } }),
  };
}

function parseDoc(raw: string): MotionDoc {
  return motionDocSchema.parse(JSON.parse(raw));
}

/** Minimal valid MotionDoc for deterministic tool probes (all schema defaults). */
function probeDoc(overrides: Record<string, unknown> = {}): MotionDoc {
  return motionDocSchema.parse({
    title: 'MCP probe',
    beats: [{ id: 'beat-1', role: 'premise', durationSec: 4, layers: [] }],
    ...overrides,
  });
}

function readWorkspaceFile(relative: string): string {
  const candidates = [resolve(process.cwd(), relative), resolve(process.cwd(), '..', relative)];
  try { candidates.push(fileURLToPath(new URL(`../../${relative}`, import.meta.url))); } catch { /* non-file module URL */ }
  for (const candidate of candidates) {
    try { return readFileSync(candidate, 'utf8'); } catch { /* try next */ }
  }
  throw new Error(`${relative} not found — run the MCP server from the M2M Studio repo root.`);
}

/**
 * Flagship starter packs (Phase 3, v0.14.26) — parsed once from
 * `public/packs/*.pack.md` (the same files the Marketplace ships). The MCP
 * server is stateless, so pack tools/resources serve this built-in catalog.
 */
let flagshipCache: { registry: PackRegistry; byId: Map<string, PackManifest> } | null = null;
function loadFlagshipPacks(): { registry: PackRegistry; byId: Map<string, PackManifest> } {
  if (flagshipCache) return flagshipCache;
  const byId = new Map<string, PackManifest>();
  for (const meta of FLAGSHIP_PACKS) {
    try {
      const parsed = parsePackMarkdown(readWorkspaceFile(`public/packs/${meta.file}`));
      if (parsed.manifest) byId.set(parsed.manifest.id, parsed.manifest);
    } catch { /* flagship file missing in this deployment — catalog shrinks */ }
  }
  flagshipCache = { registry: createPackRegistry([...byId.values()]), byId };
  return flagshipCache;
}

function packCatalogEntry(manifest: PackManifest) {
  return {
    id: manifest.id,
    name: manifest.name,
    revision: manifest.revision,
    dimensionProfile: manifest.dimensionProfile,
    description: manifest.description ?? '',
    hasSkill: Boolean(manifest.skill),
    assetCount: manifest.assets.length,
    assets: manifest.assets.map((asset) => ({
      ref: `${manifest.id}/${asset.kind}/${asset.id}`,
      kind: asset.kind,
      id: asset.id,
      name: asset.name,
      description: asset.description,
      revision: asset.revision,
    })),
  };
}

/** 1×1 transparent PNG (deterministic placeholder for m2m://project/storyboard.png). */
const PLACEHOLDER_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function compileOne(sceneTree: unknown, aspectRatio: string, beatId: string, base: MotionDoc) {
  const compiled = compileSceneTree(sceneTree, { aspectRatio, doc: base, beatId, beatNumber: 1 });
  if (!compiled.layers.length) return { error: `SceneTree "${beatId}" compiled to zero layers.`, diagnostics: compiled.diagnostics };
  const locked = enforceCameraSafe({ ...base.beats[0], id: beatId, layers: compiled.layers }, { aspectRatio });
  const withTree = { ...locked.beat, id: beatId, sceneTree };
  const sanitized = losslessSanitizeDoc({ ...base, beats: [withTree] });
  return { beat: sanitized.doc.beats[0], diagnostics: compiled.diagnostics, cameraNotes: [...locked.notes, ...locked.residual] };
}

/** Build a fully configured, transport-ready MCP server (fresh per session). */
export async function createM2MServer(): Promise<McpServer> {
  const server = new McpServer({ name: 'm2m-studio', version: MCP_SERVER_VERSION });

  // ── 13 canonical tools ───────────────────────────────────────────────
  server.registerTool(
    'inspectSkillCatalog',
    {
      title: 'Inspect skill catalog',
      description: 'List installed Taste Skills, or inspect one skill in detail (palette, grid, components, plates, critic rubric).',
      inputSchema: {
        skillId: z.string().optional().describe('Installed skill id; omit to list the whole catalog.'),
        aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5', '5:4']).optional(),
      },
    },
    async ({ skillId }) => {
      if (!skillId) {
        return json({
          ok: true,
          skills: listAllSkills().map((skill) => ({ id: skill.id, name: skill.name, skillVersion: skill.skillVersion ?? '2.0' })),
        });
      }
      const skill = getSkillById(skillId);
      if (!skill) return json({ ok: false, error: `Unknown skill "${skillId}" — pass a skillId from the catalog.` });
      return json({
        ok: true,
        skillId: skill.id,
        skillVersion: skill.skillVersion ?? '2.0',
        name: skill.name,
        palette: skill.palette,
        grid: skill.grid,
        components: (skill.components ?? []).map((component) => ({ id: component.id, name: component.name, category: component.category })),
        plates: (skill.plates ?? []).map((plate) => ({ id: plate.id, name: plate.name, flow: plate.flow })),
        visualCriticRubric: skill.visualCriticRubric,
      });
    },
  );

  server.registerTool(
    'composeBeatFromSceneTree',
    {
      title: 'Compile a SceneTree into a beat',
      description:
        'Deterministic compile pipeline: SceneTree JSON → Semantic Layout Compiler → Optical Type Fitter → Camera-Safe Lock → Lossless Sanitizer → beat.',
      inputSchema: {
        sceneTree: z.record(z.string(), z.unknown()).describe('SceneTree root (StageRoot grammar).'),
        aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5', '5:4']).default('16:9'),
        beatId: z.string().default('beat-1'),
      },
    },
    async ({ sceneTree, aspectRatio, beatId }) => {
      const base = probeDoc({ format: { aspectRatio }, beats: [{ id: beatId, role: 'premise', durationSec: 4, layers: [] }] });
      const result = compileOne(sceneTree, aspectRatio, beatId, base);
      if ('error' in result) return json({ ok: false, error: result.error, diagnostics: result.diagnostics });
      return json({ ok: true, beat: result.beat, diagnostics: result.diagnostics, cameraNotes: result.cameraNotes });
    },
  );

  server.registerTool(
    'composeBeatsFromSceneTrees',
    {
      title: 'Multi-Beat Batch Build (Quota-Saver)',
      description:
        'Batched atomic compile of up to 5 SceneTree beats in ONE deterministic pass (Multi-Beat Batch Build / Quota-Saver Mode). Returns per-beat composed/failed results.',
      inputSchema: {
        sceneTrees: z.array(z.object({ id: z.string(), sceneTree: z.record(z.string(), z.unknown()) })).min(1).max(5)
          .describe('1–5 {id, sceneTree} entries — the same shape the batched Build driver sends.'),
        aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5', '5:4']).default('16:9'),
      },
    },
    async ({ sceneTrees, aspectRatio }) => {
      if (sceneTrees.length > MAX_BATCH) return json({ ok: false, error: `Batch limit is ${MAX_BATCH} beats per call.` });
      const base = probeDoc({ format: { aspectRatio } });
      const composed: unknown[] = [];
      const failed: { id: string; error: string }[] = [];
      for (const entry of sceneTrees) {
        const result = compileOne(entry.sceneTree, aspectRatio, entry.id, base);
        if ('error' in result) failed.push({ id: entry.id, error: result.error ?? 'compile failed' });
        else composed.push({ id: entry.id, beat: result.beat });
      }
      return json({ ok: failed.length === 0, composed, failed, partial: failed.length > 0 && composed.length > 0 });
    },
  );

  server.registerTool(
    'measureSceneLayout',
    {
      title: 'Measure scene layout',
      description: 'Dry-run measurement of a SceneTree (or an existing beat): per-layer bounds, text line counts and mid-word-break risk.',
      inputSchema: {
        sceneTree: z.record(z.string(), z.unknown()).optional(),
        docJson: z.string().optional().describe('Full MotionDoc JSON when measuring an existing beatId.'),
        beatId: z.string().optional(),
        aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5', '5:4']).default('16:9'),
      },
    },
    async ({ sceneTree, docJson, beatId, aspectRatio }) => {
      let layers;
      if (sceneTree) {
        const base = probeDoc({ format: { aspectRatio } });
        const compiled = compileSceneTree(sceneTree, { aspectRatio, doc: base, beatId: beatId ?? 'measure-dry-run', beatNumber: 1 });
        layers = compiled.layers;
      } else if (docJson && beatId) {
        const doc = parseDoc(docJson);
        const beat = doc.beats.find((candidate) => candidate.id === beatId);
        if (!beat) return json({ ok: false, error: `Unknown beat "${beatId}".` });
        layers = beat.layers;
      } else {
        return json({ ok: false, error: 'Provide sceneTree (dry-run) or docJson + beatId (existing beat).' });
      }
      const boxes = layers.map((layer) => {
        const bounds = measureLayerBox(layer, aspectRatio as never);
        let lineCount: number | undefined;
        let midWordBreak: boolean | undefined;
        if (layer.kind === 'text' && layer.text) {
          const measured = measureTextBox({
            text: layer.text,
            fontSizePx: (layer.fontSizeMu ?? 5.4) * 10.8,
            lineHeight: layer.lineHeight ?? 1.12,
            maxWidthPx: ((layer.widthPct ?? 50) / 100) * 1920,
            mu: 10.8,
            hugContent: false,
          });
          lineCount = measured.lineCount;
          midWordBreak = measured.midWordBreak;
        }
        return { id: layer.id, kind: layer.kind, bounds: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom }, ...(lineCount !== undefined ? { lineCount, midWordBreak } : {}) };
      });
      return json({ ok: true, layers: boxes });
    },
  );

  server.registerTool(
    'generateBeatLookDevStudies',
    {
      title: 'Beat-1 look-dev studies',
      description: 'Single-call gate: 2–3 distinct Beat-1 SceneTree studies in ONE LLM request. Requires a live model — returns a requiresStudioSession envelope from the MCP process.',
      inputSchema: {
        beat1Brief: z.string().min(1),
        count: z.union([z.literal(2), z.literal(3)]).default(2),
      },
    },
    async ({ count }) => requiresSession('generateBeatLookDevStudies', `Look-Dev generation (count=${count}) runs inside M2M Studio where the BYOK key lives.`),
  );

  server.registerTool(
    'renderStoryboardContactSheet',
    {
      title: 'Storyboard contact-sheet metadata',
      description: 'Deterministic contact-sheet artifact metadata (beat ids, grid, pixel size) for the vision critic and storyboards.',
      inputSchema: {
        docJson: z.string(),
        phase: z.enum(['intro', 'mid', 'settled']).default('mid'),
        pngBase64: z.string().optional().describe('Optional full-res sheet PNG — MCP returns an alpha-safe shrunk copy (≤800 px, ≤700 KB) for vision critics.'),
      },
    },
    async ({ docJson, phase, pngBase64 }) => {
      const doc = parseDoc(docJson);
      const sheet = buildStoryboardContactSheet(doc, { aspectRatio: doc.format.aspectRatio });
      const meta = { beatIds: sheet.beatIds, width: sheet.width, height: sheet.height, phase };
      if (!pngBase64) return json({ ok: true, sheet: meta });
      const shrunk = shrinkPreviewPng(Buffer.from(pngBase64.replace(/^data:image\/png;base64,/, ''), 'base64'), {});
      return {
        content: [
          { type: 'image' as const, data: shrunk.png.toString('base64'), mimeType: 'image/png' },
          { type: 'text' as const, text: JSON.stringify({ ok: true, sheet: meta, preview: { width: shrunk.width, height: shrunk.height, bytes: shrunk.bytes, alphaWeighted: shrunk.alphaWeighted } }) },
        ],
      };
    },
  );

  server.registerTool(
    'runVisionStoryboardCritic',
    {
      title: 'Single-shot vision storyboard critic',
      description: 'ONE vision pass over the whole-film contact sheet, ≤3 beat-scoped fixes. Requires a live model — returns a requiresStudioSession envelope from the MCP process.',
      inputSchema: {
        imageDataUrl: z.string().optional().describe('Contact-sheet PNG as a data URL.'),
        rubric: z.array(z.string()).max(8).optional(),
      },
    },
    async ({ imageDataUrl }) => {
      if (!imageDataUrl) return json({ ok: false, error: 'imageDataUrl is required (renderStoryboardContactSheet first).' });
      return requiresSession('runVisionStoryboardCritic', 'Vision review runs inside M2M Studio where the BYOK key lives.');
    },
  );

  server.registerTool(
    'replaceBeatAtomic',
    {
      title: 'Replace one beat atomically',
      description: 'Lossless-Sanitized atomic beat replacement: the new beat is sanitized (clamped, never rejected) and every other beat stays byte-identical.',
      inputSchema: {
        docJson: z.string().describe('Full MotionDoc JSON.'),
        beatJson: z.string().describe('Replacement beat JSON (must carry the target id).'),
        beatId: z.string(),
      },
    },
    async ({ docJson, beatJson, beatId }) => {
      const rawDoc = JSON.parse(docJson) as { beats?: { id?: string }[] };
      const rawBeat = JSON.parse(beatJson) as { id?: string };
      if (rawBeat.id !== beatId) return json({ ok: false, error: `Beat id mismatch: ${rawBeat.id} ≠ ${beatId}.` });
      const rawNext = { ...rawDoc, beats: (rawDoc.beats ?? []).map((item) => (item.id === beatId ? rawBeat : item)) };
      const sanitized = losslessSanitizeDoc(motionDocSchema.parse(rawNext));
      const original = motionDocSchema.parse(rawDoc);
      const untouched = sanitized.doc.beats
        .filter((item) => item.id !== beatId)
        .every((item, i) => JSON.stringify(item) === JSON.stringify(original.beats.filter((b) => b.id !== beatId)[i]));
      return json({ ok: true, doc: sanitized.doc, untouched });
    },
  );

  server.registerTool(
    'reflowFilmOrientation',
    {
      title: 'Reflow film orientation',
      description: 'Deterministic 1-click orientation reflow (16:9 ⇄ 9:16, plus 1:1 / 4:5) with full recompile, clamp reports and a single undo step.',
      inputSchema: {
        docJson: z.string(),
        targetAspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5']),
      },
    },
    async ({ docJson, targetAspectRatio }) => {
      const doc = parseDoc(docJson);
      const result = reflowFilmOrientation(doc, targetAspectRatio as ReflowTarget);
      const invalid = result.diagnostics.find((line) => line.startsWith('reflow produced an invalid'));
      if (invalid) return json({ ok: false, error: invalid, diagnostics: result.diagnostics });
      return json({
        ok: true,
        doc: result.doc,
        targetAspectRatio,
        recompiled: result.recompiled,
        skipped: result.skipped,
        clamped: result.clamped,
        diagnostics: result.diagnostics,
        undoSteps: 1,
      });
    },
  );

  server.registerTool(
    'traceImageToVectors',
    {
      title: 'Vector-Trace v2 raster → vectors',
      description:
        'Client-side Worker Vector-Trace v2 engine: RGBA raster → grouped vector layers with auto-budgeting (≤23,000 path chars / ≤1,900 nodes). Requires raster pixels — returns a requiresStudioSession envelope when no raster is supplied (never a text-only re-implementation).',
      inputSchema: {
        raster: z.object({
          width: z.number().int().min(1).max(4096),
          height: z.number().int().min(1).max(4096),
          data: z.array(z.number().int().min(0).max(255)).describe('RGBA8 pixel data (length = width×height×4).'),
        }).optional(),
        mode: z.enum(['auto', 'celArt', 'logo', 'silhouette']).default('auto'),
      },
    },
    async ({ raster, mode }) => {
      if (!raster) return requiresSession('traceImageToVectors', 'Supply raster pixels (width, height, RGBA data) or run inside M2M Studio where the source media is decoded.');
      if (raster.data.length !== raster.width * raster.height * 4) {
        return json({ ok: false, error: `RGBA length ${raster.data.length} ≠ width×height×4 (${raster.width * raster.height * 4}).` });
      }
      const options: TraceImageToVectorsOptions = { mode };
      const result = traceRasterToVectors({ width: raster.width, height: raster.height, data: new Uint8ClampedArray(raster.data) }, options);
      return json({
        ok: true,
        mode: result.mode,
        viewBox: result.viewBox,
        palette: result.palette,
        layerCount: result.layers.length,
        layers: result.layers,
        budgets: { pathChars: SCHEMA_PATH_BUDGET, nodes: SCHEMA_NODE_BUDGET },
      });
    },
  );

  server.registerTool(
    'upgradeSkillToV21',
    {
      title: 'Upgrade a skill to v2.1',
      description: 'Losslessly upgrades a skill package to Skill v2.1 (responsive grid, plate flows, aspect copy rules); re-running is a deep-equal no-op.',
      inputSchema: { skillId: z.string().min(1) },
    },
    async ({ skillId }) => {
      const skill = getSkillById(skillId);
      if (!skill) return json({ ok: false, error: `Unknown skill "${skillId}".` });
      const upgraded = upgradeSkillToV21(skill);
      return json({ ok: true, skillId: upgraded.id, skillVersion: upgraded.skillVersion, changed: JSON.stringify(upgraded) !== JSON.stringify(skill), skill: upgraded });
    },
  );

  server.registerTool(
    'validateMotionDoc',
    {
      title: 'Validate a MotionDoc',
      description: 'Full Zod validation of a MotionDoc against the canonical M2M contract.',
      inputSchema: { docJson: z.string() },
    },
    async ({ docJson }) => {
      const parsed = motionDocSchema.safeParse(JSON.parse(docJson));
      if (!parsed.success) return json({ ok: false, issues: parsed.error.issues.slice(0, 20) });
      // v0.15.0 (B.3): surface pre-flight actor-collision lint alongside validation.
      return json({
        ok: true,
        beatCount: parsed.data.beats.length,
        title: parsed.data.title,
        // v0.15.02: hydrate Pack assetRefs first so Pack colliders evaluate.
        actorCollisions: lintDocActorCollisionsHydrated(parsed.data, loadFlagshipPacks().registry),
      });
    },
  );

  server.registerTool(
    'exportMotionDoc',
    {
      title: 'Export a MotionDoc',
      description: 'Canonical, deterministic MotionDoc export (normalized JSON round-trip) for external agents and version control.',
      inputSchema: { docJson: z.string() },
    },
    async ({ docJson }, extra) => {
      const progress = progressSender(server, extra);
      return withHeartbeat(
        { signal: extra?.signal, progressToken: progress.progressToken, message: 'exporting MotionDoc', send: progress.send },
        async (ctl) => {
          const doc = parseDoc(docJson);
          ctl.report(1, 'validated');
          if (ctl.signal?.aborted) throw new CancelledError();
          return json({ ok: true, motionDoc: doc, serialized: JSON.stringify(doc) });
        },
      );
    },
  );

  server.registerTool(
    'generateVariants',
    {
      title: 'Batch parametric variants (sets/variants)',
      description:
        'ONE call builds N variants of a MotionDoc or ParametricScript3D (params/aspect/color/overrides) — the G8 sets/variants batcher (~70% fewer round trips than N calls). Emits notifications/progress per variant and honors notifications/cancelled.',
      inputSchema: {
        base: z.object({
          motionDocJson: z.string().optional().describe('Base MotionDoc JSON (motionDoc variants).'),
          scriptTemplate: z.string().optional().describe('ParametricScript3D source with {{param}} placeholders (parametric variants).'),
        }),
        variants: z
          .array(
            z.object({
              id: z.string(),
              kind: z.enum(['motionDoc', 'parametric']).optional(),
              aspectRatio: z.string().optional(),
              params: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
              overrides: z.record(z.string(), z.unknown()).optional(),
              script: z.string().optional().describe('Full parametric source for this variant (else template + params).'),
            }),
          )
          .min(1)
          .max(12),
      },
    },
    async ({ base, variants }, extra) => {
      const progress = progressSender(server, extra);
      return withHeartbeat(
        { signal: extra?.signal, progressToken: progress.progressToken, total: variants.length, message: 'generating variants', send: progress.send },
        async (ctl) => {
          const summary = await generateVariantBatch(
            base,
            variants,
            async (source) => {
              const res = await compileParametric(source);
              if (!res.ok) {
                const detail = res.errors.join('; ') || res.issues.map((i) => i.message).join('; ') || 'compile failed';
                return { ok: false, error: detail };
              }
              return { ok: true, summary: `${res.parts.length} parts` };
            },
            (done, id) => ctl.report(done, `variant ${id}`),
            ctl.signal,
          );
          return json(summary);
        },
      );
    },
  );

  server.registerTool(
    'shrinkPreviewImage',
    {
      title: 'Alpha-safe preview shrink',
      description:
        'Box-filters a Stage/Contact-Sheet preview PNG to ≤800 px wide and ≤700 KB with straight-alpha-weighted averaging (transparent texels never bleed black). Returns the shrunk image; the full-resolution original stays on disk at the caller.',
      inputSchema: {
        pngBase64: z.string().describe('PNG bytes as base64 (optionally a data: URL).'),
        maxWidth: z.number().int().min(64).max(4096).default(800),
        maxBytes: z.number().int().min(1024).default(700 * 1024),
      },
    },
    async ({ pngBase64, maxWidth, maxBytes }) => {
      const buf = Buffer.from(pngBase64.replace(/^data:image\/png;base64,/, ''), 'base64');
      const shrunk = shrinkPreviewPng(buf, { maxWidth, maxBytes });
      return {
        content: [
          { type: 'image' as const, data: shrunk.png.toString('base64'), mimeType: 'image/png' },
          {
            type: 'text' as const,
            text: JSON.stringify({
              ok: true,
              width: shrunk.width,
              height: shrunk.height,
              bytes: shrunk.bytes,
              alphaWeighted: shrunk.alphaWeighted,
              maxWidth,
              maxBytes,
              note: 'full-resolution PNG remains on disk at the caller',
            }),
          },
        ],
      };
    },
  );

  // ── Pack v1 tools (Phase 3, v0.14.26) ────────────────────────────────
  server.registerTool(
    'inspectPackCatalog',
    {
      title: 'Inspect pack catalog',
      description: 'List the built-in flagship Universe Packs, or inspect one pack in detail (asset refs by kind, Skill presence, revision).',
      inputSchema: {
        packId: z.string().optional().describe('Flagship pack id; omit to list the whole catalog.'),
      },
    },
    async ({ packId }) => {
      const { byId } = loadFlagshipPacks();
      if (!packId) {
        return json({ ok: true, packs: [...byId.values()].map(packCatalogEntry) });
      }
      const manifest = byId.get(packId);
      if (!manifest) return json({ ok: false, error: `Unknown flagship pack "${packId}" — pass a packId from the catalog.` });
      return json({ ok: true, pack: packCatalogEntry(manifest) });
    },
  );

  server.registerTool(
    'exportPackMarkdown',
    {
      title: 'Export pack markdown',
      description: 'Render a flagship pack as `.pack.md` text. mode "lean" is the <1,800-token Director View (paste into any LLM to direct with assetRefs); mode "full" is the lossless machine source.',
      inputSchema: {
        packId: z.string().describe('Flagship pack id from inspectPackCatalog.'),
        mode: z.enum(['lean', 'full']).default('lean'),
      },
    },
    async ({ packId, mode }) => {
      const { byId } = loadFlagshipPacks();
      const manifest = byId.get(packId);
      if (!manifest) return json({ ok: false, error: `Unknown flagship pack "${packId}" — pass a packId from the catalog.` });
      const markdown = exportPackMarkdown(manifest, mode);
      return json({ ok: true, packId, mode, estimatedTokens: estimateTokens(markdown), markdown });
    },
  );

  server.registerTool(
    'importPackMarkdown',
    {
      title: 'Validate pack markdown',
      description: 'Parse + validate a `.pack.md` document (frontmatter, m2m-skill and m2m-asset fences) with field-level diagnostics. Stateless: returns the parsed manifest summary; install it in M2M Studio via + Import Skill / Pack.',
      inputSchema: {
        markdown: z.string().describe('Full `.pack.md` text to validate.'),
      },
    },
    async ({ markdown }) => {
      const parsed = parsePackMarkdown(markdown);
      const errors = parsed.issues.filter((issue) => issue.severity === 'error');
      return json({
        ok: Boolean(parsed.manifest) && errors.length === 0,
        issues: parsed.issues,
        pack: parsed.manifest ? packCatalogEntry(parsed.manifest) : null,
      });
    },
  );

  server.registerTool(
    'resolvePackDependencies',
    {
      title: 'Resolve pack dependencies',
      description: 'Check a MotionDoc JSON document against the flagship pack catalog: which pinned packs are missing (Smart Placeholders would render), which pins lag the installed revision, and how many layers reference each pack.',
      inputSchema: {
        doc: z.string().describe('Canonical MotionDoc JSON (with packDependencies pins + assetRef layers).'),
      },
    },
    async ({ doc: rawDoc }) => {
      let doc: MotionDoc;
      try {
        doc = parseDoc(rawDoc);
      } catch (error) {
        return json({ ok: false, error: `Invalid MotionDoc JSON: ${error instanceof Error ? error.message : String(error)}` });
      }
      const { registry } = loadFlagshipPacks();
      const missing = missingPackDependencies(doc, registry);
      const missingIds = new Set(missing.map((dep) => dep.packId));
      const outdated = outdatedPackPins(doc, registry).map((pin) => ({
        packId: pin.packId,
        packName: pin.packName ?? pin.packId,
        pinnedRevision: pin.minRevision,
        installedRevision: pin.installedRevision,
        referencingLayers: layersReferencingPack(doc, pin.packId).length,
      }));
      const outdatedIds = new Set(outdated.map((pin) => pin.packId));
      const satisfied = (doc.packDependencies ?? []).map((dep) => dep.packId).filter((id) => !missingIds.has(id) && !outdatedIds.has(id));
      return json({ ok: true, missing, outdated, satisfied });
    },
  );

  server.registerTool(
    'importLayeredSvgToRig2d',
    {
      title: 'Import layered SVG to rig2d',
      description: 'Convert a layered SVG (named <g id> groups) into a validated meshRig2d payload: iris groups clip to their sclera, *_closed eye groups become blink>=0.82 visibility swaps, and earring_*/hair_front_* groups gain pivot rotation deformers driven by a physics2d pendulum chain. Returns the rig plus warnings; author it as a Pack v1.1 rig2d asset fence (kind rig2d) or inline layer.meshRig2d.',
      inputSchema: {
        svgText: z.string().describe('Full layered SVG source text (named <g id> groups).'),
        idPrefix: z.string().optional().describe('Optional id prefix for generated parts/deformers.'),
      },
    },
    async ({ svgText, idPrefix }) => {
      const { meshRig2d, warnings } = importLayeredSvgToRig2d(svgText, { idPrefix });
      const parsed = meshRig2dSchema.safeParse(meshRig2d);
      return json({
        ok: parsed.success,
        issues: parsed.success ? [] : parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        warnings,
        meshRig2d,
        lean: leanRig2dControlSurface(meshRig2d),
      });
    },
  );

  server.registerTool(
    'inspectRig2dControls',
    {
      title: 'Inspect rig2d controls',
      description: 'Return the Lean control surface (params, pose presets, part topology, deformers, physics chains — no geometry) for a rig2d asset in the flagship pack catalog. Use it to drive rig2dParamValues / rig2dParamKeyframes from an agent without downloading part paths.',
      inputSchema: {
        packId: z.string().describe('Flagship pack id, e.g. nocturne-baroque-25d.'),
        assetId: z.string().describe('Rig2d asset id, e.g. baroque-portrait.'),
      },
    },
    async ({ packId, assetId }) => {
      const { byId } = loadFlagshipPacks();
      const pack = byId.get(packId);
      if (!pack) return json({ ok: false, error: `Unknown flagship pack "${packId}".` });
      const asset = pack.assets.find((a) => a.kind === 'rig2d' && a.id === assetId) as Rig2dAsset | undefined;
      if (!asset) return json({ ok: false, error: `Pack "${packId}" has no rig2d asset "${assetId}".` });
      const rig: MeshRig2d = {
        viewBox: asset.viewBox,
        params: asset.params,
        warpDeformers: asset.warpDeformers,
        rotationDeformers: asset.rotationDeformers,
        parts: asset.parts,
        physics2d: asset.physics2d,
        faceRig: asset.faceRigDefaults,
        posePresets: asset.posePresets,
      };
      return json({
        ok: true,
        ref: `${packId}/rig2d/${assetId}`,
        revision: asset.revision,
        name: asset.name,
        description: asset.description,
        controls: leanRig2dControlSurface(rig),
      });
    },
  );
  // ── v0.17 PR5: persistent-stage topology (23-tool catalog) ─────────────
  server.registerTool(
    'inspectStageTopology',
    {
      title: 'Inspect stage topology',
      description: 'Resolve the persistent stage for a MotionDoc: per-beat resolved layers (stageEntities + stageDeltas + inheritStage applied through the same compiler Stage/Export render with), spatial-anchor flags, and near_miss/overlap/anchor diagnostics. Pure read — use before authoring anchors or deltas against a persistent stage.',
      inputSchema: {
        docJson: z.string().describe('Full MotionDoc JSON (full document).'),
      },
    },
    async ({ docJson }) => {
      let doc: MotionDoc;
      try {
        doc = parseDoc(docJson);
      } catch (error) {
        return json({ ok: false, error: `Invalid MotionDoc JSON: ${error instanceof Error ? error.message : String(error)}` });
      }
      return json({ ok: true, topology: inspectStageTopology(doc) });
    },
  );

  server.registerTool(
    'resolveSpatialAnchors',
    {
      title: 'Resolve spatial anchors',
      description: 'Return every spatialAnchor in the resolved stage with its resolved world position (metres) plus anchor cycle/missing diagnostics. Use to verify anchored layouts before rendering.',
      inputSchema: {
        docJson: z.string().describe('Full MotionDoc JSON (full document).'),
      },
    },
    async ({ docJson }) => {
      let doc: MotionDoc;
      try {
        doc = parseDoc(docJson);
      } catch (error) {
        return json({ ok: false, error: `Invalid MotionDoc JSON: ${error instanceof Error ? error.message : String(error)}` });
      }
      return json({ ok: true, ...resolveSpatialAnchors(doc) });
    },
  );


  // ── 10 canonical resources ───────────────────────────────────────────
  server.registerResource(
    'project-current',
    'm2m://project/current.json',
    { title: 'Current project document', description: 'The active MotionDoc as canonical JSON (placeholder sample until a Studio session mounts).', mimeType: 'application/json' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(probeDoc({ title: 'MCP sample project' })) }] }),
  );

  server.registerResource(
    'project-storyboard',
    'm2m://project/storyboard.png',
    { title: 'Current storyboard PNG', description: 'Rendered storyboard contact-sheet PNG (placeholder frame until a Studio session mounts).', mimeType: 'image/png' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'image/png', blob: PLACEHOLDER_PNG_BASE64 }] }),
  );

  server.registerResource(
    'docs-llms-full',
    'm2m://docs/llms-full.txt',
    { title: 'llms-full.txt', description: 'The canonical full LLM capability document served by M2M Studio.', mimeType: 'text/plain' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: readWorkspaceFile('public/llms-full.txt') }] }),
  );

  server.registerResource(
    'docs-skill-guide',
    'm2m://docs/create-a-skill-guide.md',
    { title: 'Create-a-skill guide', description: 'The official Skill authoring guide (versioned with the release).', mimeType: 'text/markdown' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: readWorkspaceFile('public/docs/m2m-create-a-skill-guide.md') }] }),
  );

  server.registerResource(
    'docs-pack-guide',
    'm2m://docs/create-a-pack-guide.md',
    { title: 'Create-a-pack guide', description: 'The official Pack v1 + Skill v3 authoring guide: assetRef contracts, colour slots, .pack.md/.zip bundles (versioned with the release).', mimeType: 'text/markdown' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: readWorkspaceFile('public/docs/m2m-create-a-pack-guide.md') }] }),
  );

  server.registerResource(
    'skills-index',
    'm2m://skills/index.json',
    { title: 'Skill index', description: 'All installed Taste Skills (id, name, version).', mimeType: 'application/json' },
    async (uri) => ({
      contents: [{
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify({ skills: listAllSkills().map((skill) => ({ id: skill.id, name: skill.name, skillVersion: skill.skillVersion ?? '2.0' })) }),
      }],
    }),
  );

  server.registerResource(
    'skill-detail',
    new ResourceTemplate('m2m://skills/{id}/skill.json', {
      list: async () => ({ resources: listAllSkills().map((skill) => ({ uri: `m2m://skills/${skill.id}/skill.json`, name: skill.name, mimeType: 'application/json' })) }),
    }),
    { title: 'Skill package', description: 'One installed Taste Skill as canonical JSON.', mimeType: 'application/json' },
    async (uri, variables) => {
      const id = String(variables?.id ?? '');
      const skill = getSkillById(id);
      if (!skill) throw new Error(`Unknown skill "${id}".`);
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(skill) }] };
    },
  );

  server.registerResource(
    'packs-index',
    'm2m://packs/index.json',
    { title: 'Pack index', description: 'All built-in flagship Universe Packs (id, name, revision, asset refs).', mimeType: 'application/json' },
    async (uri) => ({
      contents: [{
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify({ packs: [...loadFlagshipPacks().byId.values()].map(packCatalogEntry) }),
      }],
    }),
  );

  server.registerResource(
    'pack-full',
    new ResourceTemplate('m2m://packs/{id}/pack.md', {
      list: async () => ({ resources: [...loadFlagshipPacks().byId.values()].map((pack) => ({ uri: `m2m://packs/${pack.id}/pack.md`, name: pack.name, mimeType: 'text/markdown' })) }),
    }),
    { title: 'Flagship pack (full)', description: 'One flagship Universe Pack as a lossless full `.pack.md` (import it via + Import Skill / Pack).', mimeType: 'text/markdown' },
    async (uri, variables) => {
      const id = String(variables?.id ?? '');
      const manifest = loadFlagshipPacks().byId.get(id);
      if (!manifest) throw new Error(`Unknown flagship pack "${id}".`);
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: exportPackMarkdown(manifest, 'full') }] };
    },
  );

  server.registerResource(
    'pack-director',
    new ResourceTemplate('m2m://packs/{id}/director.md', {
      list: async () => ({ resources: [...loadFlagshipPacks().byId.values()].map((pack) => ({ uri: `m2m://packs/${pack.id}/director.md`, name: `${pack.name} (director view)`, mimeType: 'text/markdown' })) }),
    }),
    { title: 'Flagship pack (director view)', description: 'The Lean AI Director View (<1,800 tokens) for one flagship pack: skill rules + assetRef catalog, no geometry fences.', mimeType: 'text/markdown' },
    async (uri, variables) => {
      const id = String(variables?.id ?? '');
      const manifest = loadFlagshipPacks().byId.get(id);
      if (!manifest) throw new Error(`Unknown flagship pack "${id}".`);
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: exportPackMarkdown(manifest, 'lean') }] };
    },
  );

  // ── 5 canonical prompts ──────────────────────────────────────────────
  server.registerPrompt(
    'create-motion-film',
    { title: 'Create a motion film', description: 'Draft a full implementation plan for an object-agnostic motion film.', argsSchema: { brief: z.string().describe('Subject + visual thesis'), filmLength: z.string().default('30 seconds') } },
    ({ brief, filmLength }) => ({
      messages: [{
        role: 'user' as const,
        content: { type: 'text' as const, text: `You are the M2M Director. Draft an implementation plan for a ${filmLength} object-agnostic film.\n\nBrief: ${brief.trim() || '(no brief provided)'}\n\nRules: 100% object-agnostic, SceneTree beats only, cache-stable Build prefix, Quota-Saver batching (≤5 beats per call), Look-Dev gate optional (+1 call).` },
      }],
    }),
  );

  server.registerPrompt(
    'create-taste-skill-v21',
    { title: 'Create a Taste Skill (v2.1)', description: 'Author or upgrade a Skill package to Skill v2.1.', argsSchema: { skillName: z.string(), skillId: z.string().default('') } },
    ({ skillName, skillId }) => ({
      messages: [{
        role: 'user' as const,
        content: { type: 'text' as const, text: `Author Taste Skill "${skillName}"${skillId ? ` (id: ${skillId})` : ''} at Skill v2.1: palette ramp, type ramp, motion signature, grid.byAspectRatio, plates with flow, components with responsive hints, copyRules and visualCriticRubric. Object-agnostic; deterministic; lossless upgrade from v2.0.` },
      }],
    }),
  );

  server.registerPrompt(
    'reflow-to-vertical-9x16',
    { title: 'Reflow to vertical 9:16', description: 'Reflow a finished film to vertical 9:16 with one undo step.', argsSchema: { note: z.string().default('') } },
    ({ note }) => ({
      messages: [{
        role: 'user' as const,
        content: { type: 'text' as const, text: `Reflow the current film to 9:16 using reflowFilmOrientation (single undo step, full recompile, clamp reports). Preserve every beat's meaning, narration and skill DNA.${note ? ` Owner note: ${note}` : ''}` },
      }],
    }),
  );

  server.registerPrompt(
    'create-pack-v1',
    { title: 'Create a Pack (Pack v1)', description: 'Author a portable Pack bundle: 0..1 Skill (v3 look-dev/camera/audio) + reusable assets referenced by assetRef.', argsSchema: { packName: z.string().describe('Universe name, e.g. Deskbot Studio'), assets: z.string().default('').describe('Comma-separated asset ideas with kinds, e.g. "group3d hero robot, prop3d coffee mug"') } },
    ({ packName, assets }) => ({
      messages: [{
        role: 'user' as const,
        content: { type: 'text' as const, text: `Author Pack "${packName.trim() || '(unnamed pack)'}" at Pack v1${assets.trim() ? ` with assets: ${assets.trim()}` : ''}. Read m2m://docs/create-a-pack-guide.md first. Rules: one m2m-asset:<kind>:<id> fence per asset (kinds: group3d, char3d, vector, prop3d, component, cutout, environment); geometrySegments >= 8 on every 3D part; pinned identity hex vs {{palette.*}} tokens in colorSlots; films reference assets by assetRef (<packId>/<kind>/<assetId>) + assetOverrides only — never duplicate geometry; binaries travel in a .zip as relative paths, never base64 in Markdown; deterministic (no Math.random/Date.now).` },
      }],
    }),
  );

  server.registerPrompt(
    'critique-storyboard',
    { title: 'Critique a storyboard', description: 'Single-shot vision critique of the rendered contact sheet.', argsSchema: { focus: z.string().default('composition, contrast, caption legibility') } },
    ({ focus }) => ({
      messages: [{
        role: 'user' as const,
        content: { type: 'text' as const, text: `Run the Single-Shot Vision Storyboard Critic over the current contact sheet. Focus: ${focus}. Return at most 3 beat-scoped findings with visualDefect + repairDirective — never a whole-film rewrite, never a text-only judge.` },
      }],
    }),
  );

  return server;
}

/** stdio transport entry (default). */
export async function startStdioServer(): Promise<void> {
  const server = await createM2MServer();
  await server.connect(new StdioServerTransport());
}

/**
 * Streamable HTTP: POST /mcp (JSON-RPC), GET /mcp (SSE stream per session),
 * DELETE /mcp (session termination). One McpServer per MCP session-id.
 */
export function createMcpHttpServer(): Server {
  const transports = new Map<string, StreamableHTTPServerTransport>();
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/mcp', 'http://localhost');
    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Not found. MCP endpoint: POST /mcp' }));
      return;
    }
    const headerId = req.headers['mcp-session-id'];
    const sessionId = typeof headerId === 'string' ? headerId : undefined;
    try {
      if (req.method === 'POST') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        let body: unknown = {};
        const raw = Buffer.concat(chunks).toString('utf8');
        if (raw) body = JSON.parse(raw);
        let transport = sessionId ? transports.get(sessionId) : undefined;
        if (!transport) {
          if (!isInitializeRequest(body)) {
            res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Bad Request: no valid MCP session' }, id: null }));
            return;
          }
          const mcpServer = await createM2MServer();
          const created: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (id) => { transports.set(id, created); },
          });
          transport = created;
          await mcpServer.connect(created);
        }
        await transport.handleRequest(req, res, body);
        return;
      }
      if ((req.method === 'GET' || req.method === 'DELETE') && sessionId && transports.has(sessionId)) {
        await transports.get(sessionId)!.handleRequest(req, res);
        return;
      }
      res.writeHead(405, { 'content-type': 'application/json', allow: 'POST' }).end(JSON.stringify({ error: 'Method not allowed' }));
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: error instanceof Error ? error.message : 'Internal error' }, id: null }));
      }
    }
  });
}

export { LLM_BACKED };
