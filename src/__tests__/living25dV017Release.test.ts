/**
 * v0.17 PR5 (Final Release) — Skill v3.1 + Pack v1.2 + MCP topology + docs lockstep.
 *
 * Hostile-audit cover for the last slice: schema compat (every historical
 * skillVersion still parses), Pack v1.2 bounds, hydration auto-wires
 * (gait/clips/actions/material/cutaway/edge/sockets) exercised end-to-end,
 * Lean Director View token ceiling + ID-only lines, the two new MCP/agent
 * topology tools, Inspector/Canvas source pins, and the full §15/Appendix A
 * doc sweep (zero-drift: spec, guides, llms, buildContext). The two proof
 * fixtures themselves are gated in docExampleImportGate.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { motionDocSchema, assetOverridesSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { group3dAssetSchema, skillLookDev3dSchema, skillV3PayloadSchema, type PackManifest } from '../types/packSchema';
import { hydrateDocumentWithPacks } from '../packs/hydrateDocument';
import { exportPackMarkdown, estimateTokens } from '../packs/packMarkdownIO';
import { clearPackStoreForTests, installPack, listInstalledPacks } from '../packs/packStore';
import { inspectStageTopology, resolveSpatialAnchors } from '../stage/stageTopology';
import { CANONICAL_AGENT_TOOLS, callAgentTool } from '../ai/agentTools';
import { buildBeatUserContext } from '../ai/buildContext';
import { ADVANCED_FIELDS } from '../inspector/AdvancedEngineSection';

const readText = (...parts: string[]): string => readFileSync(join(process.cwd(), ...parts), 'utf8');
const asLayer = (v: unknown): StageLayer => v as StageLayer;

function makePack(): PackManifest {
  return {
    id: 'release-props',
    name: 'Release Props',
    description: 'PR5 proof pack.',
    revision: 2,
    assets: [
      {
        id: 'mule', kind: 'group3d', name: 'Mule', description: 'Quadruped mule.', revision: 1,
        gaitProfile: 'quadruped',
        walkJoints: { legL: 'leg_fl', legR: 'leg_fr', strideLengthM: 0.6 },
        actionClips: [
          { id: 'walk-cycle', durationSec: 1.2, pivotTracks: { leg_fl: [{ atPct: 0, rotDeg: [20, 0, 0] }, { atPct: 1, rotDeg: [-20, 0, 0] }] } },
          { id: 'graze', durationSec: 2.5, pivotTracks: { neck_pivot: [{ atPct: 0, rotDeg: [0, 0, 0] }, { atPct: 1, rotDeg: [30, 0, 0] }] } },
        ],
        attachSockets: [{ id: 'cradle', parentPartId: 'shell', localPosM: [0, 0.5, 0] }],
        cutawayTargets: ['shell'],
        parts3d: [
          { id: 'shell', kind: 'Primitive3D', primitiveShape: 'roundedCube', primitiveColor: '#7A8B5A' },
          { id: 'neck_pivot', kind: 'Pivot3D', parentPartId: 'shell', position: [0.4, 0.2, 0] },
          { id: 'leg_fl', kind: 'Primitive3D', primitiveShape: 'capsule', parentPartId: 'shell' },
          { id: 'leg_fr', kind: 'Primitive3D', primitiveShape: 'capsule', parentPartId: 'shell' },
          { id: 'bedroll_mesh', kind: 'Primitive3D', primitiveShape: 'cylinder', parentPartId: 'shell' },
        ],
        accessoryToggles: [{ accessoryId: 'bedroll', label: 'Bedroll', rootPartIds: ['bedroll_mesh'], defaultVisible: true }],
      },
      {
        id: 'walker-nojoints', kind: 'group3d', name: 'Walker', description: 'Gait profile without walkJoints.', revision: 1,
        gaitProfile: 'avianHop',
        parts3d: [{ id: 'body', kind: 'Primitive3D', primitiveShape: 'capsule', primitiveColor: '#888888' }],
      },
    ],
  } as unknown as PackManifest;
}

function carrierDoc(overrides: Record<string, unknown> = {}, assetId = 'mule'): MotionDoc {
  return motionDocSchema.parse({
    title: 'PR5 probe',
    beats: [{
      id: 'b1', role: 'hook', durationSec: 6, coordinateSpace: 'worldMeters',
      layers: [{
        id: 'actor', kind: 'model3d', assetRef: `release-props/group3d/${assetId}`,
        coordinateSpace: 'worldMeters', worldPosition: [0, 0, 0], ...overrides,
      }],
    }],
  });
}

beforeEach(() => clearPackStoreForTests());

describe('Skill v3.1 — lookDev3d completion + version compat', () => {
  it('parses the full v3.1 lookDev3d (shading/cel/edge/fx/callout/clock)', () => {
    const parsed = skillLookDev3dSchema.parse({
      shadingMode: 'celQuantized',
      celConfig: { bands: 4, rimStrength: 0.3 },
      edgeStyle: { mode: 'creaseAndHull' },
      fxStyleDefault: 'cel',
      calloutGrammar: { enabled: true, badgeBgHex: '#14161A', badgeTextHex: '#F4EBD9', borderHex: '#14161A', leaderColorHex: '#14161A', fontRole: 'mono' },
      worldLightClockDefaults: { atPct: 0, sunAzimuthDeg: 40, sunElevationDeg: 35 },
    });
    expect(parsed.calloutGrammar?.fontRole).toBe('mono');
    expect(parsed.shadingMode).toBe('celQuantized');
  });

  it('rejects out-of-enum callout fontRole and cel bands outside 2..5', () => {
    expect(skillLookDev3dSchema.safeParse({ calloutGrammar: { enabled: true, fontRole: 'comic' } }).success).toBe(false);
    expect(skillLookDev3dSchema.safeParse({ celConfig: { bands: 6 } }).success).toBe(false);
    expect(skillLookDev3dSchema.safeParse({ celConfig: { bands: 1 } }).success).toBe(false);
  });

  it('every historical skillVersion (2.0/2.1/3.0/3.1) stays valid; 3.2 is rejected', () => {
    // The manifest keeps `skill` as a loose record by design; the version
    // enum itself lives on skillV3PayloadSchema (validated when a skill
    // block is authored/installed).
    const versionSchema = skillV3PayloadSchema.shape.skillVersion;
    for (const v of ['2.0', '2.1', '3.0', '3.1']) {
      expect(versionSchema.safeParse(v).success, v).toBe(true);
    }
    expect(versionSchema.safeParse('3.2').success).toBe(false);
    expect(versionSchema.safeParse('1.0').success).toBe(false);
  });
});

describe('Pack v1.2 — group3d director fields + bounds', () => {
  it('parses actionClips/gaitProfile/attachSockets/cutawayTargets and enforces caps', () => {
    const asset = (makePack().assets[0] as unknown as Record<string, unknown>);
    expect(group3dAssetSchema.safeParse(asset).success).toBe(true);
    const clips = Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, durationSec: 1 }));
    expect(group3dAssetSchema.safeParse({ ...asset, actionClips: clips }).success).toBe(false);
    const sockets = Array.from({ length: 33 }, (_, i) => ({ id: `s${i}`, localPosM: [0, 0, 0] }));
    expect(group3dAssetSchema.safeParse({ ...asset, attachSockets: sockets }).success).toBe(false);
    expect(group3dAssetSchema.safeParse({ ...asset, gaitProfile: 'gallop' }).success).toBe(false);
    expect(group3dAssetSchema.safeParse({ ...asset, cutawayTargets: Array.from({ length: 65 }, (_, i) => `p${i}`) }).success).toBe(false);
  });

  it('assetOverrides gains actions/materialOverrides/cutaway/edgeStyleOverride (≤32 actions)', () => {
    const parsed = assetOverridesSchema.parse({
      actions: [{ clipId: 'walk-cycle', startSec: 0.5, blendSec: 0.2 }],
      materialOverrides: { shell: { colorHex: '#6E7F52', opacity: 0.8 } },
      cutaway: { enabled: true, mode: 'plane' },
      edgeStyleOverride: { mode: 'creaseAndHull' },
    });
    expect(parsed.actions?.[0].clipId).toBe('walk-cycle');
    expect(parsed.cutaway?.mode).toBe('plane');
    const many = Array.from({ length: 33 }, (_, i) => ({ clipId: `c${i}` }));
    expect(assetOverridesSchema.safeParse({ actions: many }).success).toBe(false);
  });
});

describe('Pack v1.2 hydration auto-wires (end-to-end)', () => {
  it('gaitProfile wires joints.gait; clips wire; actions append playClip with clip-duration fallback', () => {
    installPack(makePack());
    const doc = carrierDoc({
      assetOverrides: { actions: [{ clipId: 'walk-cycle', startSec: 0.4 }] },
      actionSequence: [{ kind: 'moveTo', startSec: 0, durationSec: 2, waypoints: [[1, 0, 0]] }],
    });
    const hydrated = hydrateDocumentWithPacks(doc, listInstalledPacks());
    const actor = asLayer(hydrated.beats[0].layers.find((l) => l.id === 'actor'));
    expect(actor.walkDriver3d?.joints?.gait).toBe('quadruped');
    expect(actor.actionClips?.map((c) => c.id)).toEqual(['walk-cycle', 'graze']);
    const play = actor.actionSequence?.find((s) => s.kind === 'playClip');
    expect(play).toMatchObject({ clipId: 'walk-cycle', durationSec: 1.2, blendSec: 0.15 });
    expect(actor.actionSequence?.some((s) => s.kind === 'moveTo')).toBe(true); // authored kept
  });

  it('explicit actions durationSec/blendSec win over clip defaults', () => {
    installPack(makePack());
    const doc = carrierDoc({ assetOverrides: { actions: [{ clipId: 'graze', startSec: 1, durationSec: 3, blendSec: 0.5, speed: 1.5 }] } });
    const actor = asLayer(hydrateDocumentWithPacks(doc, listInstalledPacks()).beats[0].layers[0]);
    expect(actor.actionSequence?.find((s) => s.kind === 'playClip')).toMatchObject({ clipId: 'graze', durationSec: 3, blendSec: 0.5, speed: 1.5 });
  });

  it('materialOverrides recolor + fade; edgeStyleOverride wins; cutaway targets default to asset cutawayTargets', () => {
    installPack(makePack());
    const doc = carrierDoc({
      assetOverrides: {
        materialOverrides: { shell: { colorHex: '#102030', opacity: 0.7 } },
        edgeStyleOverride: { mode: 'screenEdge' },
        cutaway: { enabled: true, mode: 'boxCarve', boxSizeM: [0.4, 0.4, 0.4] },
      },
    });
    const actor = asLayer(hydrateDocumentWithPacks(doc, listInstalledPacks()).beats[0].layers[0]);
    const shell = actor.parts3d?.find((p) => p.id === 'shell');
    expect(shell?.primitiveColor).toBe('#102030');
    expect(shell?.opacity).toBe(0.7);
    expect(actor.edgeStyle?.mode).toBe('screenEdge');
    expect(actor.cutaway3d?.mode).toBe('boxCarve');
    expect(actor.cutaway3d?.targetPartIds).toEqual(['shell']);
  });

  it('socket pivot materializes parented at localPosM; pruned with its accessory parent', () => {
    installPack(makePack());
    const on = asLayer(hydrateDocumentWithPacks(carrierDoc(), listInstalledPacks()).beats[0].layers[0]);
    const socket = on.parts3d?.find((p) => p.id === 'socket:cradle');
    expect(socket?.kind).toBe('Pivot3D');
    expect(socket?.parentPartId).toBe('shell');
    expect(socket?.position).toEqual([0, 0.5, 0]);

    const off = asLayer(hydrateDocumentWithPacks(
      carrierDoc({ assetOverrides: { accessories: { bedroll: false } } }),
      listInstalledPacks(),
    ).beats[0].layers[0]);
    // cradle parent is shell (kept) — socket survives; bedroll root itself is pruned.
    expect(off.parts3d?.some((p) => p.id === 'socket:cradle')).toBe(true);
    expect(off.parts3d?.some((p) => p.id === 'bedroll_mesh')).toBe(false);
  });

  it('gaitProfile without walkJoints creates no walkDriver (documented hook requirement)', () => {
    installPack(makePack());
    const actor = asLayer(hydrateDocumentWithPacks(carrierDoc({}, 'walker-nojoints'), listInstalledPacks()).beats[0].layers[0]);
    expect(actor.walkDriver3d).toBeUndefined();
  });

  it('hydration is deterministic: two runs are deep-equal', () => {
    installPack(makePack());
    const doc = carrierDoc({ assetOverrides: { actions: [{ clipId: 'walk-cycle' }], materialOverrides: { shell: { opacity: 0.5 } } } });
    const a = hydrateDocumentWithPacks(structuredClone(doc), listInstalledPacks());
    const b = hydrateDocumentWithPacks(structuredClone(doc), listInstalledPacks());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('Lean Director View — <1,800 tokens, IDs only', () => {
  it('emits actionClip/attachSocket/cutawayTarget/gaitProfile ID lines, never pivotTracks', () => {
    const lean = exportPackMarkdown(makePack(), 'lean');
    expect(estimateTokens(lean)).toBeLessThan(1800);
    expect(lean).toContain('`actionClips`: `walk-cycle`, `graze`');
    expect(lean).toContain('`attachSockets`: `cradle`');
    expect(lean).toContain('`cutawayTargets`: `shell`');
    expect(lean).toContain('`gaitProfile`: `quadruped`');
    expect(lean).not.toContain('pivotTracks');
    expect(lean).not.toContain('rotDeg');
  });
});

describe('Stage topology tools (pure + agent dispatch)', () => {
  const f1 = () => motionDocSchema.parse(JSON.parse(readText('docs', 'examples', 'v017-cutaway-mechanical-9x16.json')));

  it('inspectStageTopology resolves entities, beats, anchor flags and issues', () => {
    const report = inspectStageTopology(f1());
    expect(report.stageEntities.map((e) => e.id)).toEqual(['hero_assembly', 'spec_plane']);
    expect(report.beats).toHaveLength(3);
    expect(report.beats[0].layers.some((l) => l.id === 'hero_assembly' && l.hasSpatialAnchor === false)).toBe(true);
    expect(report.beats[0].layers.some((l) => l.id === 'anchor_note' && l.hasSpatialAnchor)).toBe(true);
    expect(Array.isArray(report.spatialIssues)).toBe(true);
  });

  it('resolveSpatialAnchors returns resolved positions for inline-part anchors', () => {
    const { anchors, issues } = resolveSpatialAnchors(f1());
    const note = anchors.find((a) => a.layerId === 'anchor_note');
    expect(note).toMatchObject({ align: 'flushRight', targetId: 'hero_assembly', targetPartId: 'casing' });
    expect(note?.resolvedPositionM).not.toBeNull();
    expect(issues.some((i) => i.kind === 'anchor_cycle')).toBe(false);
  });

  it('agent dispatchers mirror the MCP tools; registry advertises both', async () => {
    expect(CANONICAL_AGENT_TOOLS.map((t) => t.name)).toEqual(expect.arrayContaining(['inspectStageTopology', 'resolveSpatialAnchors']));
    const doc = f1();
    const topo = await callAgentTool('inspectStageTopology', {}, { doc });
    expect(topo.ok).toBe(true);
    const anch = await callAgentTool('resolveSpatialAnchors', {}, { doc });
    expect(anch.ok).toBe(true);
    const bad = await callAgentTool('noSuchTool', {}, { doc });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('inspectStageTopology');
  });
});

describe('Inspector + buildContext surfaces', () => {
  it('ADVANCED_FIELDS carries the v0.17 scalar rows (parity-tested in v01212 suite)', () => {
    const props = ADVANCED_FIELDS.props.map((f) => f.path.join('.'));
    expect(props).toEqual(expect.arrayContaining(['visible', 'shadingMode', 'edgeStyle.mode', 'celConfig.bands', 'cutaway3d.enabled', 'cutaway3d.mode']));
    const look = ADVANCED_FIELDS.look.map((f) => f.path.join('.'));
    expect(look).toEqual(expect.arrayContaining(['shadingMode', 'inheritStage']));
  });

  it('Co-Director build context teaches the v0.17 contract', () => {
    const doc = motionDocSchema.parse(JSON.parse(readText('docs', 'examples', 'v017-living-diorama-pbr-16x9.json')));
    const text = buildBeatUserContext({
      doc,
      plan: { beats: [{ n: 1, heroMedium: '3d-group' }] } as never,
      beat: { n: 1, heroMedium: '3d-group' } as never,
      tier: 'standard' as never,
    });
    for (const token of ['creaseAndHull', 'physicalSky', 'socket:<id>', 'stageDeltas', 'worldLightClock', 'inspectStageTopology', 'quadruped']) {
      expect(text, token).toContain(token);
    }
  });

  it('hostile source pins: canvas panel, inspector accordion, MCP registrations', () => {
    const canvas = readText('src', 'packs', 'EditAssetCanvas.tsx');
    expect(canvas).toContain('data-testid="edit-asset-v017"');
    expect(canvas).toContain('previewClipId');
    expect(canvas).toContain('Skill-preview override');
    const inspector = readText('src', 'inspector', 'AdvancedEngineSection.tsx');
    expect(inspector).toContain('V017StageSummary');
    expect(inspector).toContain('v0.17 — STAGE, PINS, ACTIONS');
    const server = readText('mcp-server', 'src', 'server.ts');
    expect(server).toContain("registerTool(\n    'inspectStageTopology'");
    expect(server).toContain("registerTool(\n    'resolveSpatialAnchors'");
    expect(server).toContain('23 tools');
  });
});

describe('Docs lockstep (zero drift)', () => {
  it('spec §15 documents every PR1–PR5 surface with bounds and rules', () => {
    const spec = readText('public', 'docs', 'm2m-project-json-spec.md');
    expect(spec).toContain('## 15. v0.17');
    for (const token of [
      'stageEntities', 'inheritStage', 'stageDeltas', 'setCutaway', 'queueActions',
      'shadingMode', 'celConfig', 'edgeStyle', 'creaseAndHull', 'materialKeyframes',
      'pinTo3d', 'leaderLine', 'worldPlane3d', 'surfaceMap.animated',
      'actionClips', 'actionSequence', 'moveTo', 'playClip', 'lookAt', 'attachTo', 'detach',
      'quadruped', 'avianHop', 'wheelTrack', 'walkDriver3d',
      'cutaway3d', 'boxCarve', 'worldLightClock', 'physicalSky',
      'fxEmitters3d', 'sparkBurst', 'surfaceDecals3d', 'spatialAnchor', 'near_miss',
      'calloutGrammar', 'fxStyleDefault', 'worldLightClockDefaults',
      'attachSockets', 'cutawayTargets', 'gaitProfile', 'edgeStyleOverride', 'materialOverrides',
      'inspectStageTopology', 'resolveSpatialAnchors', 'socket:<id>',
    ]) {
      expect(spec, token).toContain(token);
    }
    // authoring rules present
    expect(spec).toContain('Cascade, don\'t copy');
    expect(spec).toContain('moveTo` yaw is a delta');
  });

  it('Appendix A (generated) carries the v0.17 enums in llms-full', () => {
    const full = readText('public', 'llms-full.txt');
    for (const line of ['shadingMode (4)', 'edgeStyleMode (5)', 'gaitKind (4)', 'fxEmitter3dKind (8)', 'fxStyle (3)', 'spatialAlign (8)', 'actionStepKind (5)', 'stageDeltaOp (8)', 'skillVersion (4)']) {
      expect(full, line).toContain(line);
    }
    expect(full).toContain('`3.1`');
  });

  it('pack guide is Pack v1.2 + 23 MCP tools; skill guide is Skill v3.1 without the stale-only claim', () => {
    const pack = readText('public', 'docs', 'm2m-create-a-pack-guide.md');
    expect(pack).toContain('Pack v1.2');
    expect(pack).toContain('23 tools');
    expect(pack).toContain('attachSockets');
    const skill = readText('public', 'docs', 'm2m-create-a-skill-guide.md');
    expect(skill).toContain('Skill v3.1');
    expect(skill).toContain('"3.1"');
    expect(skill).not.toContain('`"2.0" | "2.1"` only');
    expect(skill).toContain('calloutGrammar');
    expect(skill).toContain('+ Import Skill / Pack');
  });

  it('both proof fixtures parse as full MotionDocs with contrasting shading (zero lock-in)', () => {
    const f1raw = readText('docs', 'examples', 'v017-cutaway-mechanical-9x16.json');
    const f2raw = readText('docs', 'examples', 'v017-living-diorama-pbr-16x9.json');
    expect(motionDocSchema.safeParse(JSON.parse(f1raw)).success).toBe(true);
    expect(motionDocSchema.safeParse(JSON.parse(f2raw)).success).toBe(true);
    expect(f1raw).toContain('celQuantized');
    expect(f2raw).not.toContain('celQuantized');
    expect(f2raw).toContain('matteClay');
  });
});
