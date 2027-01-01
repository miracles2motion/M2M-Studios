import { buildRigLayers, resolveRigDefinition } from '../ai/rigLibrary';
import { isRetiredAsset } from '../ops/creationPolicy';
import { M2M_UI_TOKENS } from '../design/m2mTokens';
import { redactSecrets } from '../persist/redactSecrets';
import { M2M_ENGINE_VERSION, M2M_GIT_SHA, M2M_BUILD_ISO } from '../version';
import {
  createEmptyIntentLedger,
  creativeBriefSchema,
  createdWithSchema,
  implementationPlanSchema,
  intentLedgerSchema,
  m2mProjectExportSchema,
  motionDocSchema,
  normalizeMotionDoc,
  type M2MProjectExport,
  type MotionDoc,
  type ProjectRecord,
  type RenderDiagnosticEntry,
  type UIInteractionEvent,
} from '../types/motionDoc';
import { parseAssetLibrary } from '../assets/projectAssetLibrary';
import { layerAuthoringBounds } from '../types/layerBounds';
import { migrateLegacyVectorMacros } from './legacyVectorMacros';
import { collectParametricDiagnostics } from '../parametric/scriptDiagnostics';
import { lintDocActorCollisionsHydrated } from '../stage/three/actorCollision3d';
import { lintSpatialPreflight } from '../stage/stageEntities';
import { getInstalledPackRegistry } from '../packs/packStore';
import { lintMotionDoc } from '../ops/lintMotionDoc';

export interface BuildExportOptions {
  project: ProjectRecord;
  includeDiagnostics: boolean;
  uiInteractionLog: UIInteractionEvent[];
  renderDiagnostics: RenderDiagnosticEntry[];
  appMilestone?: string;
}

function detectEnvironment() {
  const isBrowser = typeof window !== 'undefined';
  const width = isBrowser ? window.innerWidth : 1440;
  const height = isBrowser ? window.innerHeight : 900;
  const userAgent = isBrowser && typeof navigator !== 'undefined' ? navigator.userAgent : 'vitest-node';
  let webgl2Available = false;
  if (isBrowser && typeof document !== 'undefined' && !/jsdom/i.test(userAgent)) {
    try {
      const c = document.createElement('canvas');
      webgl2Available = Boolean(c.getContext('webgl2'));
    } catch {
      webgl2Available = false;
    }
  }
  const webCodecsSupported = isBrowser && 'VideoEncoder' in window;
  return {
    viewport: {
      width,
      height,
      layoutMode: (width >= 900 ? 'desktop' : 'mobile') as 'desktop' | 'mobile',
    },
    userAgent,
    webgl2Available,
    webCodecsSupported,
  };
}

export function buildProjectJsonExport(opts: BuildExportOptions): M2MProjectExport {
  const normalizedDoc = normalizeMotionDoc(opts.project.doc);
  const rawPayload: M2MProjectExport = {
    format: 'm2m-studio/1',
    schemaVersion: 3,
    appVersion: M2M_ENGINE_VERSION,
    gitSha: M2M_GIT_SHA,
    buildIso: M2M_BUILD_ISO,
    exportedAt: new Date().toISOString(),
    appMilestone:
      opts.appMilestone ?? `M5-Audio-Sync-Engine (${M2M_ENGINE_VERSION} · ${M2M_GIT_SHA})`,
    projectId: opts.project.id,
    name: normalizedDoc.title,
    doc: normalizedDoc,
    tokens: M2M_UI_TOKENS as unknown as Record<string, unknown>,
    blueprint: opts.project.blueprint,
    rail: opts.project.rail,
    // v0.14.12 (Workstream 2): the exported file must never claim a clean QA
    // score for a doc that lints as broken. `opLog` is copied from the store,
    // so its last `qaScoreAfter` can be stale (it was recorded before the
    // ParametricScript3D layer failed to compile) — stamp the score the doc
    // actually has at export time when it differs.
    opLog: (() => {
      const exportQaScore = lintMotionDoc(normalizedDoc).score;
      const last = opts.project.opLog[opts.project.opLog.length - 1];
      if (last && last.qaScoreAfter === exportQaScore) return opts.project.opLog;
      return [
        ...opts.project.opLog,
        {
          id: `op_export_qa_${Date.now()}`,
          at: Date.now(),
          source: 'user',
          action: 'export_qa',
          summary: `QA at export: ${exportQaScore}`,
          qaScoreAfter: exportQaScore,
        },
      ];
    })(),
    intentLedger: opts.project.intentLedger,
    creativeBrief: opts.project.creativeBrief,
    implementationPlan: opts.project.implementationPlan,
    createdWith: opts.project.createdWith,
    ...(opts.project.assetLibrary !== undefined ? { assetLibrary: opts.project.assetLibrary } : {}),
    projectCreatedAt: new Date(opts.project.createdAt).toISOString(),
    diagnostics: opts.includeDiagnostics
      ? (() => {
          // v0.14.12 (Workstream 2): a failed ParametricScript3D compile must
          // be visible in the exported report. Previously this object only
          // carried the three logs, so a scene whose parametric layers had not
          // produced a single triangle still exported as `warnings: []`.
          const parametric = collectParametricDiagnostics(normalizedDoc);
          const scriptErrorWarnings = parametric.scriptErrors.map(
            (e) =>
              `ParametricScript3D ${e.layerId} (beat ${e.beatId}) failed to compile` +
              (e.line !== undefined ? ` at line ${e.line}` : '') +
              `: ${e.message}`
          );
          const preFlightWarnings = parametric.parametricPreFlight.map(
            (e) =>
              `ParametricScript3D ${e.layerId} (beat ${e.beatId}) pre-flight ${e.kind}` +
              (e.line !== undefined ? ` at line ${e.line}` : '') +
              `: ${e.message}`
          );
          const zeroTriangleWarnings = parametric.zeroTriangleLayers.map(
            (e) =>
              `ParametricScript3D ${e.layerId} (beat ${e.beatId}) compiled to 0 triangles`
          );
          // v0.17 PR1 (Pillar 6): spatial pre-flight over the resolved stage.
          const spatialPreflight = lintSpatialPreflight(normalizedDoc);
          const spatialWarnings = spatialPreflight.map(
            (e) => `Spatial pre-flight ${e.kind} on layer ${e.layerId} (beat ${e.beatId}): ${e.message}`
          );
          return {
            environment: detectEnvironment(),
            uiInteractionLog: opts.uiInteractionLog.filter((entry) => entry.projectId === opts.project.id || !entry.projectId && entry.route === `/studio/${opts.project.id}` && (!entry.detail?.projectId || entry.detail.projectId === opts.project.id)).slice(-150),
            aiFlightLog: opts.project.aiFlightLog.slice(-50),
            renderDiagnostics: opts.renderDiagnostics.filter((entry) => entry.projectId === opts.project.id).slice(-30),
            // Workstream 2 — new (optional on the schema so older docs parse).
            scriptErrors: parametric.scriptErrors,
            // v0.15.0 (B.3): <2 ms pre-flight actor path lint over authored data.
            // v0.15.02: lint the HYDRATED doc so Pack environment/actor colliders evaluate.
            actorCollisions: lintDocActorCollisionsHydrated(normalizedDoc, getInstalledPackRegistry()),
            parametricPreFlight: parametric.parametricPreFlight,
            spatialPreflight,
            warnings: [...scriptErrorWarnings, ...preFlightWarnings, ...zeroTriangleWarnings, ...spatialWarnings],
          };
        })()
      : undefined,
  };

  // Hard recursive secret scrub so zero API keys, PATs, or Bearer tokens can EVER exit; keep base64 assetLibrary untouched.
  const { assetLibrary, ...restPayload } = rawPayload;
  const scrubbed = {
    ...redactSecrets(restPayload),
    ...(assetLibrary !== undefined ? { assetLibrary: parseAssetLibrary(assetLibrary) } : {}),
  };
  return m2mProjectExportSchema.parse(scrubbed);
}

export function serializeProjectJson(opts: BuildExportOptions): string {
  return JSON.stringify(buildProjectJsonExport(opts), null, 2);
}

/**
 * External-author access to rigs: an imported doc may carry a bare
 * `rig_anchor` layer (e.g. authored by an external LLM from the public
 * guide). Anchors render nothing until their joint/part layers are stamped,
 * so expand any un-stamped anchor whose rig resolves (built-in family or a
 * doc-level `rigDefinitions` entry) into the full stamped layer set at
 * import. One instance per rig per beat (mirrors the studio's own setRig
 * replace semantics); already-stamped beats pass through untouched.
 */
export function expandRigAnchors(doc: MotionDoc): MotionDoc {
  let changed = false;
  const beats = doc.beats.map((beat) => {
    const anchors = beat.layers.filter((l) => l.kind === 'rig_anchor' && l.rig?.rigId);
    if (anchors.length === 0) return beat;
    let layers = [...beat.layers];
    for (const anchor of anchors) {
      const rigId = anchor.rig!.rigId;
      const prefix = `${beat.id}-rig-${rigId}`;
      if (layers.some((l) => l.id.startsWith(prefix) && l.id !== anchor.id)) continue; // already stamped
      const def = resolveRigDefinition(doc, rigId);
      if (!def) continue; // unknown rig: leave for preflight to report
      const stamped = buildRigLayers(beat.id, def, {
        name: anchor.name,
        x: anchor.x,
        y: anchor.y,
        widthPct: anchor.widthPct,
        aspectRatio: doc.format.aspectRatio,
        z: anchor.z,
        delaySec: anchor.delaySec,
        inSec: anchor.inSec,
        outSec: anchor.outSec,
        dimension: anchor.rig!.dimension ?? '2d',
        poseId: anchor.rig!.poseId,
        clipId: anchor.rig!.clipId,
        jointAngles: anchor.rig!.jointAngles ?? {},
        // v0.12.12 Part 2.5: authored IK/3D articulation must survive import
        // expansion — the re-stamped anchor keeps the exact authored rig state.
        ikTargets: anchor.rig!.ikTargets,
        jointAngles3d: anchor.rig!.jointAngles3d,
      });
      const idx = layers.findIndex((l) => l.id === anchor.id);
      layers = [...layers.slice(0, idx), ...stamped, ...layers.slice(idx + 1)];
      changed = true;
    }
    return layers === beat.layers ? beat : { ...beat, layers };
  });
  return changed ? { ...doc, beats } : doc;
}

/**
 * Import healing for hand/AI-authored files: near-miss numbers (a 112%-wide
 * bleed background, a 6% connector dot) used to reject the WHOLE film at
 * schema parse. Clamp the prone numeric fields into their schema ranges
 * instead — geometry intent survives (dots at 0.5%; role/world bleed keeps
 * authored width, ordinary content heals to 96). Enums/structure stay hard errors.
 */
const LAYER_NUMERIC_CLAMPS: ReadonlyArray<readonly [string, number, number]> = [
  ['heightScale', 0.1, 3],
  ['scale', 0.25, 3.5],
  ['opacity', 0, 1],
  ['z', -240, 240],
  ['rotationDeg', -180, 180],
  ['delaySec', 0, 8],
  ['inSec', 0, 30],
  ['outSec', 0, 30],
  ['entranceDurationSec', 0.1, 3.5],
  ['exitDurationSec', 0.1, 2.5],
  ['fontSizeMu', 1.4, 18],
];

function clampFinite(value: unknown, min: number, max: number): unknown {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : value;
}

/**
 * v0.14.27 hotfix §3 — near-miss healing record. `healImportCandidate`
 * mutates the parsed candidate in place, so instead of threading a
 * collector through every import caller we keep an append-only audit
 * surface: healers push a plain-language warning per healed field, and
 * `drainImportHealWarnings` surfaces + clears the batch for the import
 * summary (UI) and for tests. Apply-heal still never rejects.
 */
const importHealWarnings: string[] = [];

export function peekImportHealWarnings(): string[] {
  return [...importHealWarnings];
}

export function drainImportHealWarnings(): string[] {
  return importHealWarnings.splice(0, importHealWarnings.length);
}

/** Numeric clamp that also records a visible warning when it changed the value. */
function clampWithWarning(value: unknown, min: number, max: number, label: string): unknown {
  const clamped = clampFinite(value, min, max);
  if (typeof value === 'number' && Number.isFinite(value) && clamped !== value) {
    importHealWarnings.push(`${label} clamped from ${value} to ${clamped} (schema range ${min}..${max}).`);
  }
  return clamped;
}

/** v0.14.27 §3: `watermark.opacity` bounded 0.2..1 — disabled watermarks often carry 0. */
function healWatermark(doc: Record<string, unknown>): void {
  const wm = doc.watermark;
  if (!wm || typeof wm !== 'object') return;
  const w = wm as Record<string, unknown>;
  if ('opacity' in w) w.opacity = clampWithWarning(w.opacity, 0.2, 1, 'watermark.opacity');
}

/**
 * v0.14.27 §3: legacy rig `shape2d: "roundedRect"` — the canonical enum
 * value is `roundedRectangle`. Rewrite the alias wherever it appears in
 * rigDefinitions parts (and defensively, any part-like nested `parts`).
 */
function healRigShapeAlias(value: unknown, inParts: boolean): void {
  if (!value || typeof value !== 'object') return;
  const rec = value as Record<string, unknown>;
  if (inParts && rec.shape2d === 'roundedRect') {
    rec.shape2d = 'roundedRectangle';
    importHealWarnings.push('rigDefinitions part shape2d "roundedRect" healed to "roundedRectangle".');
  }
  for (const [key, child] of Object.entries(rec)) {
    healRigShapeAlias(child, inParts || key === 'parts');
  }
}

/** v0.14.27 §3: Group3D part `scale` tuple components must be 0.01..10; tiny positive noise heals UP to the floor. */
function healParts3dScale(part: Record<string, unknown>, layerId: string): void {
  if (!Array.isArray(part.scale)) return;
  part.scale = part.scale.map((component, index) => clampWithWarning(component, 0.01, 10, `parts3d scale[${index}] on layer "${layerId}"`));
}

/**
 * v0.14.27 §3: Group3D `explode.endPct` floor is 0.05. A value just below
 * the floor is harmless when it still leaves `endPct > startPct` (the
 * superRefine contract) — raise ONLY then; otherwise leave untouched and
 * let the schema reject loudly (start >= end is a real authoring error).
 */
function healExplodeEndPct(explode: Record<string, unknown>, layerId: string): void {
  const end = explode.endPct;
  if (typeof end !== 'number' || !Number.isFinite(end) || end >= 0.05) return;
  const start = explode.startPct;
  const startPct = typeof start === 'number' && Number.isFinite(start) ? start : 0;
  if (0.05 > startPct) {
    explode.endPct = 0.05;
    importHealWarnings.push(`explode.endPct on layer "${layerId}" clamped from ${end} to 0.05 (schema floor; still after startPct).`);
  }
}

/** Rewrites the documented [x, y, z] stop shorthand into canonical {x, y, z}. */
function healVec3(value: unknown): unknown {
  return Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? { x: value[0], y: value[1], z: value[2] }
    : value;
}

/** Heals cameraStopSchema position/lookAt written as [x, y, z] arrays (v0.14.5). */
function healVec3Stops(stops: unknown): void {
  if (!Array.isArray(stops)) return;
  for (const stop of stops) {
    if (!stop || typeof stop !== 'object') continue;
    const s = stop as Record<string, unknown>;
    if ('position' in s) s.position = healVec3(s.position);
    if ('lookAt' in s) s.lookAt = healVec3(s.lookAt);
  }
}

export function healImportCandidate(candidate: unknown): unknown {
  if (!candidate || typeof candidate !== 'object') return candidate;
  const root = migrateLegacyVectorMacros(candidate) as Record<string, unknown>;
  const doc = (root.doc && typeof root.doc === 'object' ? root.doc : root) as Record<string, unknown>;
  const beats = Array.isArray(doc.beats) ? doc.beats : [];
  for (const beat of beats) {
    if (!beat || typeof beat !== 'object') continue;
    const b = beat as Record<string, unknown>;
    b.durationSec = clampFinite(b.durationSec, 1, 30);
    const beatDurationSec = typeof b.durationSec === 'number' && Number.isFinite(b.durationSec) ? b.durationSec : 3.2;
    const layers = Array.isArray(b.layers) ? b.layers : [];
    for (const layer of layers) {
      if (!layer || typeof layer !== 'object') continue;
      const l = layer as Record<string, unknown>;
      const bounds = layerAuthoringBounds(l, b as { camera?: { camera2dPath?: readonly unknown[] } });
      if ('widthPct' in l) l.widthPct = clampFinite(l.widthPct, 0.5, bounds.widthMax);
      if ('x' in l) l.x = clampFinite(l.x, bounds.xMin, bounds.xMax);
      if ('y' in l) l.y = clampFinite(l.y, bounds.yMin, bounds.yMax);
      for (const [key, min, max] of LAYER_NUMERIC_CLAMPS) {
        if (key in l) l[key] = clampFinite(l[key], min, max);
      }
      if (typeof l.inSec === 'number' && Number.isFinite(l.inSec)) l.inSec = Math.min(beatDurationSec, l.inSec);
      if (typeof l.outSec === 'number' && Number.isFinite(l.outSec)) l.outSec = Math.min(beatDurationSec, l.outSec);
      // v0.14.27 §3: Group3D part scale floors + explode endPct floor.
      const layerId = typeof l.id === 'string' ? l.id : 'unnamed layer';
      if (Array.isArray(l.parts3d)) {
        for (const part of l.parts3d) {
          if (!part || typeof part !== 'object') continue;
          const p = part as Record<string, unknown>;
          healParts3dScale(p, layerId);
          if (p.explode && typeof p.explode === 'object') healExplodeEndPct(p.explode as Record<string, unknown>, layerId);
        }
      }
      if (l.partTemplates3d && typeof l.partTemplates3d === 'object') {
        for (const template of Object.values(l.partTemplates3d as Record<string, unknown>)) {
          if (!template || typeof template !== 'object') continue;
          const t = template as Record<string, unknown>;
          healParts3dScale(t, layerId);
          if (t.explode && typeof t.explode === 'object') healExplodeEndPct(t.explode as Record<string, unknown>, layerId);
        }
      }
    }
    // Macro camera stops: spec documents stop-level lookAt/position as the
    // [x, y, z] shorthand; heal into canonical objects before the Zod parse.
    const beatCamera = b.camera && typeof b.camera === 'object' ? b.camera as Record<string, unknown> : null;
    healVec3Stops(beatCamera?.splineStops);
  }
  const cameraPath = doc.camera3dPath && typeof doc.camera3dPath === 'object' ? doc.camera3dPath as Record<string, unknown> : null;
  healVec3Stops(cameraPath?.stops);
  // v0.14.27 §3: document-level near-miss healing.
  healWatermark(doc);
  healRigShapeAlias(doc, false);
  return root;
}

function friendlyImportError(error: unknown): Error {
  const issues = (error as { issues?: Array<{ path?: Array<string | number>; message?: string }> })?.issues;
  if (Array.isArray(issues) && issues.length > 0) {
    const lines = issues.slice(0, 6).map((i) => `${(i.path ?? []).join('.') || '(root)'} — ${i.message ?? 'invalid'}`);
    const extra = issues.length > 6 ? `\n…and ${issues.length - 6} more` : '';
    return new Error(`This file does not match the M2M project format yet:\n${lines.join('\n')}${extra}\nFix those fields (see the JSON spec at /docs/m2m-project-json-spec.txt) and import again.`);
  }
  return error instanceof Error ? error : new Error('Import failed.');
}

function rejectRetiredBuiltIn3D(candidate: Record<string, unknown>): void {
  const doc = (candidate.doc && typeof candidate.doc === 'object' ? candidate.doc : candidate) as Record<string, unknown>;
  const beats = Array.isArray(doc.beats) ? doc.beats : [];
  const retired: string[] = [];
  const typography = doc.typography && typeof doc.typography === 'object'
    ? doc.typography as Record<string, unknown>
    : null;
  if (typography?.enableText3DHero === true) retired.push('typography.enableText3DHero');

  for (const beat of beats) {
    if (!beat || typeof beat !== 'object') continue;
    const layers = (beat as Record<string, unknown>).layers;
    if (!Array.isArray(layers)) continue;
    for (const layer of layers) {
      if (!layer || typeof layer !== 'object') continue;
      const value = layer as Record<string, unknown>;
      if (!isRetiredAsset(value as Parameters<typeof isRetiredAsset>[0], doc.thingDefinitions)) continue;
      const id = typeof value.id === 'string' ? value.id : 'unnamed layer';
      const preset = value.assembly3d ?? value.widgetKind ?? '3D preset';
      retired.push(`${id} (${String(preset)})`);
    }
  }

  if (retired.length > 0) {
    throw new Error(
      `This file uses unsupported retired presets: ${retired.join(', ')}. Remove the legacy catalog preset or beveled 3D-text toggle. Supported foreground choices are bounded procedural primitives, voxel swarms, rigs, or a real GLB uploaded by the human; arbitrary generated mesh bytes are not accepted.`
    );
  }
}

export function importProjectJson(jsonText: string): ProjectRecord {
  let parsed: Record<string, unknown>;
  try {
    parsed = migrateLegacyVectorMacros(JSON.parse(jsonText)) as Record<string, unknown>;
  } catch {
    throw new Error('That file is not valid JSON. Make sure it contains only the JSON object (starts with { and ends with }) and import again.');
  }
  rejectRetiredBuiltIn3D(parsed);
  const strict = m2mProjectExportSchema.safeParse(parsed);
  const now = Date.now();
  const newId = `proj_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  if (strict.success) {
    const data = strict.data;
    const normalizedDoc = normalizeMotionDoc(expandRigAnchors(normalizeMotionDoc(data.doc)));
    const { assetLibrary, ...restData } = data;
    return {
      ...redactSecrets({
        id: newId,
        createdAt: now,
        updatedAt: now,
        doc: normalizedDoc,
        blueprint: restData.blueprint,
        rail: [
          ...restData.rail,
          {
            id: `rail_imp_${now}`,
            at: now,
            role: 'system',
            text: `Imported "${restData.name}" from project.json (${restData.appMilestone}).`,
          },
        ],
        opLog: [
          ...restData.opLog,
          {
            id: `op_imp_${now}`,
            at: now,
            source: 'user',
            action: 'import_project_json',
            summary: `Imported project.json (${restData.projectId})`,
            // v0.14.12 (Workstream 2): was a hardcoded `100`, which reported a
            // broken scene as perfectly clean. Lint the doc we just imported.
            qaScoreAfter: lintMotionDoc(normalizedDoc).score,
          },
        ],
        aiFlightLog: restData.diagnostics?.aiFlightLog ?? [],
        intentLedger: restData.intentLedger ?? createEmptyIntentLedger(),
        creativeBrief: restData.creativeBrief,
        implementationPlan: restData.implementationPlan,
        createdWith: restData.createdWith ?? { appVersion: 'unknown (source export predates creation versioning)' },
      }),
      ...(assetLibrary !== undefined ? { assetLibrary: parseAssetLibrary(assetLibrary) } : {}),
    };
  }

  // Fallback recovery if someone imports a raw MotionDoc JSON
  const docCandidate = healImportCandidate(parsed.doc ?? parsed);
  let parsedDoc: MotionDoc;
  try {
    parsedDoc = motionDocSchema.parse(docCandidate);
  } catch (error) {
    throw friendlyImportError(error);
  }
  const doc = normalizeMotionDoc(expandRigAnchors(normalizeMotionDoc(parsedDoc)));
  const safeBlueprint =
    parsed.blueprint &&
    typeof parsed.blueprint === 'object' &&
    typeof (parsed.blueprint as { shotsSummary?: unknown }).shotsSummary === 'string' &&
    typeof (parsed.blueprint as { approved?: unknown }).approved === 'boolean' &&
    typeof (parsed.blueprint as { updatedAt?: unknown }).updatedAt === 'number'
      ? (parsed.blueprint as ProjectRecord['blueprint'])
      : undefined;
  return {
    ...redactSecrets({
      id: newId,
      createdAt: now,
      updatedAt: now,
      doc,
      blueprint: safeBlueprint,
      rail: [
        ...(Array.isArray(parsed.rail) ? (parsed.rail as ProjectRecord['rail']) : []),
        {
          id: `rail_imp_${now}`,
          at: now,
          role: 'system',
          text: `Recovered MotionDoc "${doc.title}" from imported JSON.`,
        },
      ],
      opLog: [
        ...(Array.isArray(parsed.opLog) ? (parsed.opLog as ProjectRecord['opLog']) : []),
        {
          id: `op_imp_${now}`,
          at: now,
          source: 'user',
          action: 'import_raw_doc',
          summary: `Recovered raw MotionDoc "${doc.title}"`,
          // v0.14.12 (Workstream 2): see the `import_project_json` entry above.
          qaScoreAfter: lintMotionDoc(doc).score,
        },
      ],
      aiFlightLog: [],
      intentLedger: intentLedgerSchema.safeParse(parsed.intentLedger).success
        ? intentLedgerSchema.parse(parsed.intentLedger)
        : createEmptyIntentLedger(),
      creativeBrief: creativeBriefSchema.safeParse(parsed.creativeBrief).success
        ? creativeBriefSchema.parse(parsed.creativeBrief)
        : undefined,
      implementationPlan: implementationPlanSchema.safeParse(parsed.implementationPlan).success
        ? implementationPlanSchema.parse(parsed.implementationPlan)
        : undefined,
      createdWith: createdWithSchema.safeParse(parsed.createdWith).success
        ? createdWithSchema.parse(parsed.createdWith)
        : undefined,
    }),
    ...(parsed.assetLibrary !== undefined ? { assetLibrary: parseAssetLibrary(parsed.assetLibrary) } : {}),
  };
}

export function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
