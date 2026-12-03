import { buildRigLayers, resolveRigDefinition } from '../ai/rigLibrary';
import { M2M_UI_TOKENS } from '../design/m2mTokens';
import { redactSecrets } from '../persist/redactSecrets';
import { M2M_ENGINE_VERSION, M2M_GIT_SHA, M2M_BUILD_ISO } from '../version';
import {
  createEmptyIntentLedger,
  m2mProjectExportSchema,
  motionDocSchema,
  normalizeMotionDoc,
  type M2MProjectExport,
  type MotionDoc,
  type ProjectRecord,
  type RenderDiagnosticEntry,
  type UIInteractionEvent,
} from '../types/motionDoc';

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
    opLog: opts.project.opLog,
    intentLedger: opts.project.intentLedger,
    creativeBrief: opts.project.creativeBrief,
    implementationPlan: opts.project.implementationPlan,
    buildMode: opts.project.buildMode,
    createdWith: opts.project.createdWith,
    projectCreatedAt: new Date(opts.project.createdAt).toISOString(),
    diagnostics: opts.includeDiagnostics
      ? {
          environment: detectEnvironment(),
          uiInteractionLog: opts.uiInteractionLog.filter((entry) => entry.projectId === opts.project.id || !entry.projectId && entry.route === `/studio/${opts.project.id}` && (!entry.detail?.projectId || entry.detail.projectId === opts.project.id)).slice(-150),
          aiFlightLog: opts.project.aiFlightLog.slice(-50),
          renderDiagnostics: opts.renderDiagnostics.filter((entry) => entry.projectId === opts.project.id).slice(-30),
        }
      : undefined,
  };

  // Hard recursive secret scrub so zero API keys, PATs, or Bearer tokens can EVER exit
  const scrubbed = redactSecrets(rawPayload);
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
        z: anchor.z,
        delaySec: anchor.delaySec,
        dimension: anchor.rig!.dimension ?? '2d',
        poseId: anchor.rig!.poseId,
        clipId: anchor.rig!.clipId,
        jointAngles: anchor.rig!.jointAngles ?? {},
      });
      const idx = layers.findIndex((l) => l.id === anchor.id);
      layers = [...layers.slice(0, idx), ...stamped, ...layers.slice(idx + 1)];
      changed = true;
    }
    return layers === beat.layers ? beat : { ...beat, layers };
  });
  return changed ? { ...doc, beats } : doc;
}

export function importProjectJson(jsonText: string): ProjectRecord {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  const strict = m2mProjectExportSchema.safeParse(parsed);
  const now = Date.now();
  const newId = `proj_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  if (strict.success) {
    const data = strict.data;
    const normalizedDoc = expandRigAnchors(normalizeMotionDoc(data.doc));
    return redactSecrets({
      id: newId,
      createdAt: now,
      updatedAt: now,
      doc: normalizedDoc,
      blueprint: data.blueprint,
      rail: [
        ...data.rail,
        {
          id: `rail_imp_${now}`,
          at: now,
          role: 'system',
          text: `Imported "${data.name}" from project.json (${data.appMilestone}).`,
        },
      ],
      opLog: [
        ...data.opLog,
        {
          id: `op_imp_${now}`,
          at: now,
          source: 'user',
          action: 'import_project_json',
          summary: `Imported project.json (${data.projectId})`,
          qaScoreAfter: 100,
        },
      ],
      aiFlightLog: data.diagnostics?.aiFlightLog ?? [],
      intentLedger: data.intentLedger ?? createEmptyIntentLedger(),
      creativeBrief: data.creativeBrief,
      implementationPlan: data.implementationPlan,
      buildMode: data.buildMode,
      createdWith: data.createdWith ?? { appVersion: 'unknown (source export predates creation versioning)' },
    });
  }

  // Fallback recovery if someone imports a raw MotionDoc JSON
  const docCandidate = parsed.doc ?? parsed;
  const doc = expandRigAnchors(normalizeMotionDoc(motionDocSchema.parse(docCandidate)));
  return redactSecrets({
    id: newId,
    createdAt: now,
    updatedAt: now,
    doc,
    rail: [
      {
        id: `rail_imp_${now}`,
        at: now,
        role: 'system',
        text: `Recovered MotionDoc "${doc.title}" from imported JSON.`,
      },
    ],
    opLog: [
      {
        id: `op_imp_${now}`,
        at: now,
        source: 'user',
        action: 'import_raw_doc',
        summary: `Recovered raw MotionDoc "${doc.title}"`,
        qaScoreAfter: 100,
      },
    ],
    aiFlightLog: [],
    intentLedger: createEmptyIntentLedger(),
  });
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
