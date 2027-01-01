import type { ProjectAssetLibrary } from '../assets/projectAssetLibrary';
import { create } from 'zustand';
import { playhead, resetPlayhead } from '../stage/playheadClock';
import type { StudioMode } from '../shell/StudioModeSwitch';
import { assertDocumentLocks, describeDocChange, type AgentChangeReceipt } from '../ai/changeReceipt';
import { advancePlanAfterCommit, reconcilePlanWithDoc } from '../ai/implementationPlan';
import type { BuildMode } from '../ai/spendEstimate';

/** One compiled Beat-1 visual study (proposal 2.1). */
export interface LookDevStudy {
  id: string;
  title: string;
  direction: string;
  sceneTree: unknown;
  thumbDataUrl?: string;
}
export interface LookDevState {
  status: 'idle' | 'generating' | 'ready';
  studies: LookDevStudy[];
}
/** Role-Based Multi-Model Routing (proposal 3.1): model ids within the active provider; unset = Primary model. */
export interface ModelRoles {
  planner?: string;
  builder?: string;
  visionCritic?: string;
}

import { clearProviderVisionRejections, MODEL_CATALOG_VERSION, normalizeVisionPreference, restoreDiscoveredModelCatalog } from '../ai/modelCapabilityCatalog';
import { isRetiredAsset, validateNewAuthoring } from '../ops/creationPolicy';
import type { VectorCommand } from '../vector/vectorCommands';
import { synchronizeVectorSymbols } from '../vector/vectorSymbolSync';
import { replaceAssetRefs } from '../persist/assetRefs';
import {
  computeEffectivePlaybackDurationSec,
} from '../audio/eventsBus';
import { plannedTimingBeatIds, syncMeasuredVoiceoverTiming } from '../audio/voiceoverState';
import { createBlankProjectRecord } from '../data/blankProject';
import { applyThemeVariables, type ThemeMode } from '../design/m2mTokens';
import { computeBeatReadTimeFloorSec, lintMotionDoc, registerSkillQaCheckers, type QAReport } from '../ops/lintMotionDoc';
import { transformDocAspectRatio } from '../ops/aspectTransform';
import {
  deleteProject,
  appendProjectFlight,
  duplicateProject,
  emptyTrashedProjects,
  getProjectManifest,
  listProjects,
  readAssetBlobsForRefs,
  listTrashedProjects,
  moveProjectToTrash,
  purgeExpiredTrashProjects,
  restoreProjectFromTrash,
  saveProject,
} from '../persist/db';
import { redactSecrets } from '../persist/redactSecrets';
import { layerStartSec, resolveLayerTimeWindow } from '../stage/layerTiming';
import { splitStyledTextLines } from '../text/styledTextMarkup';
import { getDefaultWidgetData } from '../stage/widgets/widgetDefaults';
import {
  AI_PROVIDER_PRESETS,
  autoLayoutShrinkReport,
  ensureIntentLedger,
  motionDocSchema,
  normalizeImplementationPlanBeatNumbers,
  normalizeMotionDoc,
  migrateLoadedProjectRecord,
  resolvePixelDimensions,
  stageLayerSchema,
  type AIFlightEntry,
  type AspectRatio,
  type BeatNode,
  type DiscoveredModel,
  type MotionDoc,
  type ProjectRecord,
  type IntentLedger,
  type BeatProgressStatus,
  type CreativeBrief,
  type ImplementationPlan,
  type PendingPlanConcern,
  type PlanConcernCategory,
  type RenderDiagnosticEntry,
  type StageLayer,
  type UIInteractionEvent,
} from '../types/motionDoc';

const MAX_UNDO_STEPS = 50;

/**
 * v0.14.0 (Gate G3): Beat N+1 lookahead — how far before a cut the transport
 * asks the stage to pre-build the next beat's groups + preload its GLBs.
 */
const PREWARM_LEAD_SEC = 0.25;
let prewarmTargetId: string | null = null;
/** G4: HUD/timecode/active-beat subscribers re-render at ~12 Hz, never at 60 Hz. */
const HUD_SYNC_INTERVAL_MS = 83;
let lastHudSyncMs = 0;

/**
 * v0.14.0 (Gate G2): undo/redo history entries are PATCH records — a reference
 * to the snapshot document plus the ids of the beats that edit changed — never
 * full-document deep clones. Applying a step is an O(1) reference swap of the
 * (structurally shared) documents, so a 2,500-beat project never pays a
 * 2.4 MB JSON round-trip to undo or redo.
 */
export interface HistoryEntry {
  doc: MotionDoc;
  /** Beat ids whose object identity differs from the previous step (patch diff). */
  changedBeatIds?: string[];
}

/** Ref-level beat diff between two structurally shared documents (O(beats), no clone). */
function changedBeatIdsBetween(prevDoc: MotionDoc, nextDoc: MotionDoc): string[] {
  if (prevDoc === nextDoc) return [];
  const changed: string[] = [];
  const prevById = new Map(prevDoc.beats.map((b) => [b.id, b] as const));
  for (const beat of nextDoc.beats) {
    if (prevById.get(beat.id) !== beat) changed.push(beat.id);
  }
  for (const beat of prevDoc.beats) {
    if (!nextDoc.beats.some((b) => b.id === beat.id)) changed.push(beat.id);
  }
  return changed;
}
let navigationRequest = 0;

/**
 * v0.14.0 (G1): late-bound vector command runtime. `src/vector/vectorCommands`
 * (paper/svgpath/boolean geometry) registers here from the studio shell, so the
 * dashboard entry graph stays vector-toolkit-free. Unbound = command unavailable
 * (the dashboard has no vector UI).
 */
type VectorCommandApply = (doc: import('../types/motionDoc').MotionDoc, cmd: VectorCommand) => import('../types/motionDoc').MotionDoc;
let boundApplyVectorCommand: VectorCommandApply | null = null;
export function bindApplyVectorCommand(fn: VectorCommandApply): void {
  boundApplyVectorCommand = fn;
}

/**
 * v0.14.0 (G1): late-bound taste-skill registry (data + apply logic, 169 KB).
 * The studio shell binds it at boot so the /projects entry graph ships zero
 * taste-skill data. Unbound on the dashboard: no skill-aware add-beat there.
 */
type SkillByIdFn = (id: string) => import('../marketplace/tasteSkillTypes').TasteSkillSpec | undefined;
type ApplySkillBeatDefaultsFn = typeof import('../marketplace/tasteSkillsRegistry').applySkillBeatDefaults;
let boundGetSkillById: SkillByIdFn | null = null;
let boundApplySkillBeatDefaults: ApplySkillBeatDefaultsFn | null = null;
export function bindTasteSkillRegistry(fns: { getSkillById: SkillByIdFn; applySkillBeatDefaults: ApplySkillBeatDefaultsFn }): void {
  boundGetSkillById = fns.getSkillById;
  boundApplySkillBeatDefaults = fns.applySkillBeatDefaults;
}

/**
 * v0.14.0 (G1): late-bound creative brief drafting (creativeBrief →
 * designDealers/copyLint prompt data). The studio binds it; unbound means no
 * NEW brief is drafted on this action (the dashboard never drafts briefs).
 */
type DraftCreativeBriefFn = typeof import('../ai/creativeBrief').draftCreativeBrief;
let boundDraftCreativeBrief: DraftCreativeBriefFn | null = null;
export function bindCreativeBriefDraft(fn: DraftCreativeBriefFn): void {
  boundDraftCreativeBrief = fn;
}

/**
 * v0.14.0 (G1): late-bound QA repair (autoRepair → layoutGuard/highlightFit,
 * ~40 KB). The studio binds it; unbound means the Fix-QA button is a no-op
 * (the dashboard never runs repair).
 */
type RepairMotionDocFn = typeof import('../ops/autoRepair').repairMotionDoc;
let boundRepairMotionDoc: RepairMotionDocFn | null = null;
export function bindRepairMotionDoc(fn: RepairMotionDocFn): void {
  boundRepairMotionDoc = fn;
}

export interface AgentStageTransaction {
  id: string;
  projectId: string;
  baseSignature: string;
  baseDoc: MotionDoc;
  pending?: { action: string; summary: string; doc: MotionDoc; planBeatN?: number };
}

/**
 * Phase 1 foundation: transient agent activity readout (never persisted to
 * the project record; Phase 2.5/3 will drive it from the rail/build loop).
 */
export type AgentActivityKind = 'idle' | 'responding' | 'building' | 'paused' | 'needs-decision' | 'complete';
export interface ProviderRetryIntent { projectId: string; providerId: string; model: string; prompt?: string; beatN?: number; phase?: 'storyboard' | 'build' | 'patch' | 'conversation' }

export interface AgentActivity {
  kind: AgentActivityKind;
  beatN?: number;
  beatM?: number;
  label?: string;
  detail?: string;
  phase?: 'planning' | 'provider' | 'writing' | 'checking' | 'applying' | 'judging' | 'revising' | 'retrying';
  startedAt?: number;
  updatedAt?: number;
}

/**
 * Phase 3 Editor lock (pure): the Editor is locked while a plan build is
 * actively running (plan 'building' + building/responding activity). Paused,
 * needs-decision, idle and complete states leave the Editor open, and Plan
 * switching is never blocked.
 */
export function canEnterEditor(
  plan: ImplementationPlan | null | undefined,
  activity: AgentActivity | null | undefined
): boolean {
  if (plan?.status !== 'building') return true;
  return activity?.kind !== 'building' && activity?.kind !== 'responding';
}
const BYOK_META_KEY = 'm2m_byok_config_v1';
const BYOK_SECRET_KEY = 'm2m_byok_secret_v1';
const BYOK_PROFILES_META_V2 = 'm2m_byok_profiles_meta_v2';
const BYOK_PROFILES_LOCAL_SECRETS_V2 = 'm2m_byok_profiles_local_secrets_v2';
const BYOK_PROFILES_SESSION_SECRETS_V2 = 'm2m_byok_profiles_session_secrets_v2';
const BYOK_ACTIVE_PROVIDER_V2 = 'm2m_byok_active_provider_v2';
const THEME_STORAGE_KEY = 'm2m_theme_mode_v1';
const GLOBAL_BRAND_KEY = 'm2m_global_brand_v1';

export interface GlobalBrandProfile {
  name: string;
  accent: string;
  secondary: string;
  customLogoDataUrl: string;
  isConfigured: boolean;
}

export const DEFAULT_M2_BRAND: GlobalBrandProfile = {
  name: 'M2 Studio',
  accent: '#7C5CFF',
  secondary: '#23B5D3',
  customLogoDataUrl: '',
  isConfigured: false,
};

export interface ProjectCreationOptions {
  title?: string;
  aspectRatio?: AspectRatio;
  brandChoice?: 'templateOriginal' | 'defaultM2' | 'inheritGlobal' | 'customProject';
  customBrand?: {
    name?: string;
    accent: string;
    secondary: string;
    customLogoDataUrl?: string;
  };
}

function loadGlobalBrand(): GlobalBrandProfile {
  if (typeof window === 'undefined') return { ...DEFAULT_M2_BRAND };
  try {
    const raw = window.localStorage.getItem(GLOBAL_BRAND_KEY);
    if (!raw) return { ...DEFAULT_M2_BRAND };
    const parsed = JSON.parse(raw) as Partial<GlobalBrandProfile>;
    return {
      name: parsed.name || DEFAULT_M2_BRAND.name,
      accent: parsed.accent || DEFAULT_M2_BRAND.accent,
      secondary: parsed.secondary || DEFAULT_M2_BRAND.secondary,
      customLogoDataUrl: parsed.customLogoDataUrl || '',
      isConfigured: Boolean(parsed.isConfigured),
    };
  } catch {
    return { ...DEFAULT_M2_BRAND };
  }
}

export interface ByokConfig {
  visionPreference?: 'auto' | 'enabled' | 'disabled';
  reasoningEffort?: 'low' | 'medium' | 'high';
  providerId: string;
  baseUrl: string;
  model: string;
  rememberKeyLocally: boolean;
  apiKey: string;
}

export interface ByokProviderProfile extends ByokConfig {
  discoveredModels: DiscoveredModel[];
  modelCatalogVersion?: number;
}

export function createEmptyProviderProfile(providerId: string): ByokProviderProfile {
  const preset = AI_PROVIDER_PRESETS.find((p) => p.id === providerId);
  return {
    providerId,
    baseUrl: preset?.baseUrl ?? 'https://api.openai.com/v1',
    model: '',
    rememberKeyLocally: false,
    apiKey: '',
    discoveredModels: [],
  };
}

function buildDefaultByokProfiles(): Record<string, ByokProviderProfile> {
  const map: Record<string, ByokProviderProfile> = {};
  for (const preset of AI_PROVIDER_PRESETS) {
    map[preset.id] = createEmptyProviderProfile(preset.id);
  }
  return map;
}

function persistByokProfiles(
  activeProviderId: string,
  profiles: Record<string, ByokProviderProfile>
): void {
  if (typeof window === 'undefined') return;
  try {
    const metaOut: Record<
      string,
      {
        baseUrl: string;
        model: string;
        rememberKeyLocally: boolean;
        visionPreference?: ByokConfig['visionPreference'];
        discoveredModels: DiscoveredModel[];
        modelCatalogVersion?: number;
      }
    > = {};
    const localSecrets: Record<string, string> = {};
    const sessionSecrets: Record<string, string> = {};

    for (const [pid, prof] of Object.entries(profiles)) {
      metaOut[pid] = {
        baseUrl: prof.baseUrl,
        model: prof.model,
        rememberKeyLocally: prof.rememberKeyLocally,
        visionPreference: prof.visionPreference,
        discoveredModels: prof.discoveredModels.slice(0, 300),
        modelCatalogVersion: prof.modelCatalogVersion,
      };
      if (prof.apiKey) {
        if (prof.rememberKeyLocally) {
          localSecrets[pid] = prof.apiKey;
        } else {
          sessionSecrets[pid] = prof.apiKey;
        }
      }
    }

    window.localStorage.setItem(BYOK_ACTIVE_PROVIDER_V2, activeProviderId);
    window.localStorage.setItem(BYOK_PROFILES_META_V2, JSON.stringify(metaOut));
    window.localStorage.setItem(BYOK_PROFILES_LOCAL_SECRETS_V2, JSON.stringify(localSecrets));
    window.sessionStorage.setItem(BYOK_PROFILES_SESSION_SECRETS_V2, JSON.stringify(sessionSecrets));
  } catch {
    // Storage quota or private-mode guard
  }
}

function loadInitialByokState(): {
  byok: ByokConfig;
  byokProfiles: Record<string, ByokProviderProfile>;
} {
  const profiles = buildDefaultByokProfiles();
  const fallbackId = AI_PROVIDER_PRESETS[0].id;

  if (typeof window === 'undefined') {
    const p = profiles[fallbackId];
    return {
      byok: {
        providerId: p.providerId,
        baseUrl: p.baseUrl,
        model: p.model,
        rememberKeyLocally: p.rememberKeyLocally,
        apiKey: p.apiKey,
      },
      byokProfiles: profiles,
    };
  }

  try {
    const rawV2Meta = window.localStorage.getItem(BYOK_PROFILES_META_V2);
    if (rawV2Meta) {
      const parsedMeta = JSON.parse(rawV2Meta) as Record<
        string,
        Partial<{
          baseUrl: string;
          model: string;
          rememberKeyLocally: boolean;
          visionPreference: ByokConfig['visionPreference'];
          discoveredModels: DiscoveredModel[];
          modelCatalogVersion?: number;
        }>
      >;
      const localSecrets = JSON.parse(
        window.localStorage.getItem(BYOK_PROFILES_LOCAL_SECRETS_V2) || '{}'
      ) as Record<string, string>;
      const sessionSecrets = JSON.parse(
        window.sessionStorage.getItem(BYOK_PROFILES_SESSION_SECRETS_V2) || '{}'
      ) as Record<string, string>;

      for (const [pid, m] of Object.entries(parsedMeta)) {
        const base = profiles[pid] ?? createEmptyProviderProfile(pid);
        const remember = Boolean(m.rememberKeyLocally);
        const isolatedKey = (remember ? localSecrets[pid] : sessionSecrets[pid]) ?? '';
        profiles[pid] = {
          providerId: pid,
          baseUrl: m.baseUrl || base.baseUrl,
          model: m.model ?? '',
          visionPreference: normalizeVisionPreference(m.visionPreference),
          rememberKeyLocally: remember,
          apiKey: isolatedKey,
          discoveredModels: restoreDiscoveredModelCatalog(m.discoveredModels, m.modelCatalogVersion),
          modelCatalogVersion: m.modelCatalogVersion,
        };
      }

      const activeId = window.localStorage.getItem(BYOK_ACTIVE_PROVIDER_V2) || fallbackId;
      const activeProf = profiles[activeId] ?? profiles[fallbackId];
      return {
        byok: {
          providerId: activeProf.providerId,
          baseUrl: activeProf.baseUrl,
          model: activeProf.model,
          rememberKeyLocally: activeProf.rememberKeyLocally,
          apiKey: activeProf.apiKey,
          visionPreference: activeProf.visionPreference,
        },
        byokProfiles: profiles,
      };
    }

    // One-time migration from legacy v1 single-slot storage ONLY into its matching providerId
    const rawLegacyMeta = window.localStorage.getItem(BYOK_META_KEY);
    if (rawLegacyMeta) {
      const legacy = JSON.parse(rawLegacyMeta) as Partial<ByokConfig>;
      const pid = legacy.providerId && profiles[legacy.providerId] ? legacy.providerId : fallbackId;
      const remember = Boolean(legacy.rememberKeyLocally);
      const legacyKey =
        (remember
          ? window.localStorage.getItem(BYOK_SECRET_KEY)
          : window.sessionStorage.getItem(BYOK_SECRET_KEY)) ?? '';
      profiles[pid] = {
        ...profiles[pid],
        baseUrl: legacy.baseUrl || profiles[pid].baseUrl,
        model: legacy.model ?? '',
        visionPreference: normalizeVisionPreference(legacy.visionPreference),
        rememberKeyLocally: remember,
        apiKey: legacyKey,
      };
      window.localStorage.removeItem(BYOK_META_KEY);
      window.localStorage.removeItem(BYOK_SECRET_KEY);
      window.sessionStorage.removeItem(BYOK_SECRET_KEY);
      persistByokProfiles(pid, profiles);
      const activeProf = profiles[pid];
      return {
        byok: {
          providerId: activeProf.providerId,
          baseUrl: activeProf.baseUrl,
          model: activeProf.model,
          rememberKeyLocally: activeProf.rememberKeyLocally,
          apiKey: activeProf.apiKey,
          visionPreference: activeProf.visionPreference,
        },
        byokProfiles: profiles,
      };
    }
  } catch {
    // Ignore corrupt local storage
  }

  const p = profiles[fallbackId];
  return {
    byok: {
      providerId: p.providerId,
      baseUrl: p.baseUrl,
      model: p.model,
      rememberKeyLocally: p.rememberKeyLocally,
      apiKey: p.apiKey,
    },
    byokProfiles: profiles,
  };
}

/**
 * Estimates a layer's visual bounding height as a percentage (0..100%) of the canvas height
 * for any aspect ratio (`9:16`, `16:9`, `1:1`, `4:5`, `5:4`, `4:3`), matching StageViewport's `mu` layout math.
 */
export function estimateLayerVisualHeightPct(layer: StageLayer, aspectRatio: AspectRatio): number {
  const dims = resolvePixelDimensions(aspectRatio, '1080p');
  const minDim = Math.min(dims.width, dims.height);
  // 1 mu = min(w, h) / 100 px -> as % of stage height = (min(w, h) / height)%
  const muPctOfHeight = minDim / dims.height;
  const hScale = Math.max(0.1, Math.min(2.8, layer.heightScale ?? 1));
  const scale = Math.max(0.3, Math.min(3.2, layer.scale ?? 1));

  let heightMu = 12;

  if (layer.kind === 'text') {
    const rawText = (layer.text || 'Text').replace(/[*~]/g, '');
    const explicitLines = splitStyledTextLines(rawText);
    const boxWidthInMu = (layer.widthPct / 100) * (dims.width / (minDim / 100));
    const charsPerLine = Math.max(7, Math.floor(boxWidthInMu / Math.max(1.2, layer.fontSizeMu * 0.56)));
    let totalLines = 0;
    for (const seg of explicitLines) {
      totalLines += Math.max(1, Math.ceil(seg.trim().length / charsPerLine));
    }
    heightMu = totalLines * layer.fontSizeMu * 1.24 * hScale + 1.6;
  } else if (layer.kind === 'metric') {
    heightMu = (layer.fontSizeMu * 1.06 + (layer.metricLabel ? 4.8 : 1.4)) * hScale;
  } else if (layer.kind === 'model3d') {
    heightMu = 22.5 * hScale;
  } else if (layer.kind === 'widget') {
    heightMu = 24.5 * hScale;
  } else if (layer.kind === 'logo') {
    heightMu = 14 * hScale + (layer.logoCaption ? 4.2 : 0);
  } else if (layer.kind === 'shape') {
    const sk = layer.shapeKind ?? 'pillLine';
    if (sk === 'pillLine') heightMu = 2.4 * hScale;
    else if (sk === 'arrowRight') heightMu = 6.5 * hScale;
    else if (sk === 'crosshair') heightMu = 8.5 * hScale;
    else if (sk === 'circleOrb') heightMu = 18.5 * hScale;
    else heightMu = 14.5 * hScale;
  }

  return Math.max(3.2, heightMu * muPctOfHeight * scale);
}

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  return saved === 'light' ? 'light' : 'dark';
}

export interface MotionPreviewWindow {
  startSec: number;
  endSec: number;
  returnSec: number;
  nonce: number;
}

export interface StudioState {
  theme: ThemeMode;
  projects: ProjectRecord[];
  trashedProjects: ProjectRecord[];
  activeProject: ProjectRecord | null;
  selectedBeatId: string | null;
  selectedLayerId: string | null;
  selectedLayerIds: string[];
  isMultiSelectMode: boolean;
  editingLayerId: string | null;
  dragStartDocSnapshot: MotionDoc | null;
  vectorMode: boolean;
  vectorTool: 'select' | 'node' | 'pen' | 'pencil' | 'gradient';
  vectorSelectedNodes: number[];
  vectorContinueLayerId: string | null;
  vectorPaintTarget: 'fill' | 'stroke';
  vectorSnap: boolean;
  vectorError: string;

  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  qaReport: QAReport | null;
  agentStageTransaction: AgentStageTransaction | null;
  agentPreviewDoc: MotionDoc | null;
  agentLastReceipt: AgentChangeReceipt | null;
  /** Transient agent activity readout (never persisted; Phase 2.5/3 drives it). */
  agentActivity: AgentActivity;
  /** Phase 2: transient pause request for the build loop (never persisted; Phase 3 consumes it). */
  buildPauseRequested: boolean;
  /** Phase 2: transient retry target beat for the build loop (never persisted; Phase 3 consumes it). */
  buildRetryRequestedBeatN: number | null;
  /** Proposal 0.5.2 Quota-Saver build mode: 'batch' (default, 2–3 beats/request) | 'single' (1 beat/request). Distinct from the retired Manual/Auto schema field. */
  quotaBuildMode: BuildMode;
  /** v0.14.05: opt-in 5-beat turbo batch (default is the 2–3 beat Quota-Saver batch). */
  quotaBatchTurbo: boolean;
  /** Proposal 0.5.2/0.5.4: end-of-film Single-Shot Vision Storyboard Critic (Fast/Quota-Saver skips it). */
  visionCriticEnabled: boolean;
  /** Proposal 2.1: Look-Dev Beat 1 First toggle (+1 call, shown pre-flight). */
  lookDevFirst: boolean;
  /** Proposal 2.1: generated Beat-1 studies awaiting the owner's choice. */
  lookDev: LookDevState;
  /** Proposal 3.1: optional per-role model overrides within the active provider (unset = Primary model). */
  modelRoles: ModelRoles;
  /** Proposal 3.1: explicit opt-in secondary provider offered on a daily-429 halt (never auto-switched). */
  secondaryProviderId: string | null;
  providerRetryIntent: ProviderRetryIntent | null;
  setProviderRetryIntent: (intent: ProviderRetryIntent | null) => void;

  // Transport & stage HUD
  isPlaying: boolean;
  currentTimeSec: number;
  /** The editor keeps its representative pose until the user explicitly seeks or plays. */
  stageTimeExplicit: boolean;
  motionPreview: MotionPreviewWindow | null;
  safeZoneOverlay: 'none' | 'grid';
  isOrbitMode: boolean;

  // Desktop rails + Mobile pocket studio sheet state
  desktopLeftTab: 'add' | 'placeholders' | 'assets' | 'properties' | 'look' | 'camera' | 'format' | 'director' | 'characters';
  inspectorTab: 'properties' | 'look' | 'camera' | 'format';
  mobileActiveTab: 'add' | 'placeholders' | 'assets' | 'properties' | 'beats' | 'director' | 'characters' | 'look' | 'camera' | 'format';
  mobileSheetSnap: 'peek' | 'half' | 'full';

  // Modals & Global Brand Profile
  isProviderModalOpen: boolean;
  isExportModalOpen: boolean;
  globalBrand: GlobalBrandProfile;

  // Isolated Per-Provider BYOK Vault
  byok: ByokConfig;
  byokProfiles: Record<string, ByokProviderProfile>;

  // Flight-Recorder Ring Buffers
  uiInteractionLog: UIInteractionEvent[];
  renderDiagnostics: RenderDiagnosticEntry[];

  // Actions
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  setOrbitMode: (enabled: boolean) => void;
  setMultiSelectMode: (enabled: boolean) => void;
  updateGlobalBrand: (patch: Partial<GlobalBrandProfile>) => void;
  resetGlobalBrandToM2: () => void;

  hydrateProjects: () => Promise<void>;
  openProject: (id: string) => Promise<boolean>;
  /** Gate G2: swap any `asset://` refs in the LIVE activeProject for blob data
   *  before an export/download reads it (idempotent; no-op when already clean). */
  ensureActiveProjectHydrated: () => Promise<ProjectRecord | null>;
  createBlankProject: (opts?: ProjectCreationOptions) => Promise<ProjectRecord>;
  createNewProject: (templateId?: string, opts?: ProjectCreationOptions) => Promise<ProjectRecord>;
  claimOrOpenTemplate: (templateId: string, opts?: ProjectCreationOptions) => Promise<ProjectRecord>;
  duplicateProjectById: (id: string) => Promise<ProjectRecord | null>;
  trashProjectById: (id: string, trashedAtMs?: number) => Promise<ProjectRecord | null>;
  restoreProjectById: (id: string) => Promise<ProjectRecord | null>;
  permanentlyDeleteProjectById: (id: string) => Promise<void>;
  emptyTrash: () => Promise<number>;
  purgeExpiredTrash: (nowMs?: number) => Promise<number>;
  deleteProjectById: (id: string) => Promise<void>;
  importProjectRecord: (record: ProjectRecord) => Promise<ProjectRecord>;

  selectBeat: (beatId: string) => void;
  selectLayer: (layerId: string | null, opts?: { additive?: boolean; preserveTab?: boolean }) => void;
  selectAllSceneLayers: () => void;
  centralizeSelectedLayers: () => void;
  groupSelectedLayers: () => void;
  ungroupSelectedLayers: () => void;
  setEditingLayerId: (layerId: string | null) => void;
  setVectorMode: (enabled: boolean) => void;
  setVectorTool: (tool: StudioState['vectorTool'], continueLayerId?: string) => void;
  setVectorSelectedNodes: (nodes: number[]) => void;
  executeVectorCommand: (operation: VectorCommand['operation'], options?: VectorCommand['options'], layerIds?: string[]) => boolean;
  cancelLayerDrag: () => void;

  mutateDoc: (
    actionName: string,
    summary: string,
    updater: (draft: MotionDoc) => MotionDoc,
    source?: 'user' | 'agent' | 'system'
  ) => void;

  // Freeform Layer CRUD & Direct Stage Dragging
  addLayerToSelectedBeat: (layerInit: Partial<StageLayer> & { kind: StageLayer['kind'] }) => StageLayer | null;
  updateSelectedLayer: (summary: string, patch: Partial<StageLayer>) => void;
  patchLayerById: (beatId: string | null, layerId: string, summary: string, patch: Partial<StageLayer>) => void;
  beginLayerDrag: () => void;
  updateLayerLive: (beatId: string, layerId: string, patch: Partial<StageLayer>) => void;
  updateLayersLive: (beatId: string, patchesById: Record<string, Partial<StageLayer>>) => void;
  commitLayerDrag: (summary: string) => void;
  duplicateSelectedLayer: () => void;
  deleteSelectedLayer: () => void;
  reorderSelectedLayer: (dir: 'forward' | 'backward') => void;
  reorderLayerToIndex: (layerId: string, targetIndex: number) => void;

  // Beat CRUD
  addBeatAfterSelected: () => void;
  duplicateSelectedBeat: () => void;
  deleteSelectedBeat: () => void;
  moveSelectedBeat: (direction: -1 | 1) => void;
  autoFixReadTimeFloors: () => void;
  /** Weak-model guide section 3: runs the auto-repair pipeline as one undoable edit ("Fix N issues"). */
  fixQaIssues: () => void;
  undo: () => void;
  redo: () => void;

  // Transport
  setPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  seekTo: (timeSec: number) => void;
  stepPlayback: (deltaSec: number) => void;
  /** G4: RAF-driven clock advance — throttled store sync (no 60 Hz setState). */
  advancePlayhead: (deltaSec: number) => void;
  triggerMotionPreview: (
    mode: 'layerEntrance' | 'layerExit' | 'beatEntrance' | 'beatTransition',
    targetLayerId?: string
  ) => void;
  clearMotionPreview: () => void;
  applyBeatChoreographyStagger: (
    mode: 'simultaneous' | 'staggerCascade' | 'sequentialHold',
    stepSec?: number
  ) => void;
  setSafeZoneOverlay: (mode: 'none' | 'grid') => void;
  liveWaveformPeaks: number[];
  setLiveWaveformPeaks: (peaks: number[]) => void;

  // Tabs & Modals
  setDesktopLeftTab: (tab: StudioState['desktopLeftTab']) => void;
  setInspectorTab: (tab: StudioState['inspectorTab']) => void;
  setMobileTab: (tab: StudioState['mobileActiveTab']) => void;
  setMobileSheetSnap: (snap: StudioState['mobileSheetSnap']) => void;
  setProviderModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;

  // Per-Provider Isolated BYOK Vault
  selectByokProvider: (providerId: string) => void;
  updateByok: (patch: Partial<ByokConfig>) => void;
  setDiscoveredModelsForProvider: (providerId: string, models: DiscoveredModel[]) => void;
  clearByokKey: (providerId?: string) => void;

  // Co-Director Rail, OpenUI Cards, Progressive Stage Streaming & Flight Recorder
  beginAgentStageStream: () => string | null;
  isAgentStageStreamCurrent: (transactionId: string) => boolean;
  updateAgentStageStreamLive: (nextDoc: MotionDoc, transactionId: string) => boolean;
  commitAgentStageStream: (actionName: string, summary: string, finalDoc: MotionDoc, transactionId: string, confirmed?: boolean, requireConfirmation?: boolean, planBeatN?: number) => AgentChangeReceipt;
  cancelAgentStageStream: (transactionId?: string) => void;
  confirmAgentStageStream: (transactionId: string) => AgentChangeReceipt | null;
  appendRailMessage: (role: 'user' | 'agent' | 'system', text: string) => void;
  appendRailCard: (card: {
    role?: 'user' | 'agent' | 'system' | 'card';
    text: string;
    openUiCode?: string;
    cardKind?: 'storyboard' | 'direction' | 'clarify' | 'qa_report' | 'info' | 'context_packet';
    cardState?: 'pending' | 'approved' | 'notes_requested' | 'completed';
    contextPayload?: string;
  }) => string;
  updateRailCard: (
    entryId: string,
    patch: Partial<{
      text: string;
      openUiCode: string;
      cardKind: 'storyboard' | 'direction' | 'clarify' | 'qa_report' | 'info' | 'context_packet';
      cardState: 'pending' | 'approved' | 'notes_requested' | 'completed';
      contextPayload: string;
    }>
  ) => void;
  setProjectBlueprint: (blueprint: { shotsSummary: string; approved: boolean }) => void;
  updateIntentLedger: (patch: Partial<IntentLedger>) => void;
  setBeatProgress: (beatId: string, status: BeatProgressStatus, note?: string) => void;
  recordIntentDecision: (summary: string, rejected?: string) => void;
  syncIntentAfterCommit: (changedBeatIds: string[], note: string) => void;
  setProjectStudioMode: (mode: 'plan' | 'build' | 'editor', opts?: { requestUi?: boolean }) => void;
  /** Plan-finalized orientation: reflow via the aspect transform. Pre-handover this is free setup; the caller flags re-handover when a handed-over plan exists (lock-at-handover). */
  setProjectAspectRatio: (aspect: AspectRatio) => boolean;
  setCreativeBrief: (brief: CreativeBrief) => void;
  /** Implementation Plan (app-held): set/clear the plan, optionally recording an op-log event. */
  setImplementationPlan: (plan: ImplementationPlan | undefined, event?: { summary: string; source?: 'user' | 'agent' | 'system' }) => void;
  /** Transient agent activity readout (never persisted; Phase 2.5/3 drives it). */
  setAgentActivity: (activity: AgentActivity | null) => void;
  /** Phase 2: request the build loop to pause at the beat end (Phase 3 consumes; never fakes agentActivity). */
  setBuildPauseRequested: (requested: boolean) => void;
  /** Phase 2: flag a beat for retry (Phase 3 consumes). */
  setBuildRetryRequestedBeatN: (beatN: number | null) => void;
  setQuotaBuildMode: (mode: BuildMode) => void;
  setQuotaBatchTurbo: (enabled: boolean) => void;
  setVisionCriticEnabled: (enabled: boolean) => void;
  setLookDevFirst: (enabled: boolean) => void;
  setLookDev: (patch: Partial<LookDevState>) => void;
  setModelRoles: (roles: ModelRoles) => void;
  setSecondaryProviderId: (providerId: string | null) => void;
  /**
   * Resume/stop requests from Build (which has no rail mounted): transient
   * timestamps only. The rail consumes them on mount — resume starts the
   * driver there, stop aborts a live generation or parks the plan when no
   * generation is live. No callback registry: callbacks registered by an
   * unmounted rail go stale, flags cannot.
   */
  resumeRequestedAt: number | null;
  stopRequestedAt: number | null;
  /** Transient UI-mode request consumed by the StudioEditor shell (drives the real mode switch; also persists per project). */
  studioModeRequest: StudioMode | null;
  /** Agreements drawer (Plan finalization surface): transient, never persisted. */
  agreementsOpen: boolean;
  setAgreementsOpen: (open: boolean) => void;
  /** Slim brand-colour editor modal (from Agreements): transient, never persisted. */
  brandEditorOpen: boolean;
  setBrandEditorOpen: (open: boolean) => void;
  setResumeRequestedAt: (at: number | null) => void;
  setStopRequestedAt: (at: number | null) => void;
  setStudioModeRequest: (mode: StudioMode | null) => void;
  /** Queue an owner concern while a build is stopped; persists via the project save path. */
  queuePlanConcern: (concern: { text: string; category: PlanConcernCategory; beatN?: number | null }) => void;
  /** Clear queued concerns after they have been consumed. */
  clearPlanConcerns: () => void;
  /** Phase 3: clear only the drained concerns by id; un-drained (cat4) items stay queued. */
  clearPlanConcernsByIds: (ids: string[]) => void;
  /** Record why the last build stopped. */
  setLastStopReason: (reason: string) => void;
  /** Clear the recorded stop reason. */
  clearLastStopReason: () => void;
  recordUIEvent: (event: string, detail?: Record<string, unknown>) => void;
  recordAIFlight: (entry: AIFlightEntry, projectId?: string) => void;
  /** Blueprint R7: replace the active project's asset library and persist it. Does not touch the motion doc. */
  setProjectAssetLibrary: (library: ProjectAssetLibrary) => void;
  recordRenderDiagnostic: (entry: RenderDiagnosticEntry) => void;
}

const initialByokState = loadInitialByokState();

/**
 * v0.16.04 (W6): release pooled 2.5D GPU resources whenever the active
 * project is replaced (open / create / import). Dynamic imports keep the
 * Stage-side modules out of the boot bundle; every failure is swallowed —
 * teardown must never break project switching. The pool re-acquires
 * lazily on next use, so disposing while another surface is mounted is
 * safe (renderers rebuild programs/textures from their content hashes).
 */
function teardownCompositor25d(): void {
  try {
    void import('../stage/rig2d/Rig2dWebGLRenderer')
      .then((m) => m.disposeSharedRig2dWebGLRenderer())
      .catch(() => undefined);
    void import('../stage/compositor25d/Compositor25dPool')
      .then((m) => m.destroyCompositor25dPool())
      .catch(() => undefined);
    void import('../export/compositor25dTelemetry')
      .then((m) => m.resetStage25dTelemetry())
      .catch(() => undefined);
  } catch {
    /* best-effort teardown */
  }
}

export const useStudioStore = create<StudioState>((set, get) => ({
  theme: loadInitialTheme(),
  projects: [],
  trashedProjects: [],
  activeProject: null,
  selectedBeatId: null,
  selectedLayerId: null,
  selectedLayerIds: [],
  isMultiSelectMode: false,
  editingLayerId: null,
  dragStartDocSnapshot: null,
  vectorMode: false,
  vectorTool: 'select',
  vectorSelectedNodes: [],
  vectorContinueLayerId: null,
  vectorPaintTarget: 'fill',
  vectorSnap: true,
  vectorError: '',

  undoStack: [],
  redoStack: [],
  qaReport: null,
  agentStageTransaction: null,
  agentPreviewDoc: null,
  agentLastReceipt: null,
  agentActivity: { kind: 'idle' },
  buildPauseRequested: false,
  buildRetryRequestedBeatN: null,
  quotaBuildMode: 'batch',
  quotaBatchTurbo: false,
  visionCriticEnabled: true,
  lookDevFirst: false,
  lookDev: { status: 'idle', studies: [] },
  modelRoles: {},
  secondaryProviderId: null,
  providerRetryIntent: null,
  setProviderRetryIntent: (intent) => set({ providerRetryIntent: intent }),
  resumeRequestedAt: null,
  stopRequestedAt: null,
  studioModeRequest: null,
  agreementsOpen: false,
  brandEditorOpen: false,

  isPlaying: false,
  currentTimeSec: 0,
  stageTimeExplicit: false,
  safeZoneOverlay: 'none',
  isOrbitMode: false,

  desktopLeftTab: 'add',
  inspectorTab: 'properties',
  mobileActiveTab: 'beats',
  // Overlay-drawer first impression is the FILM (owner rule: the canvas never
  // shrinks and starts uncovered). Tabs glide the drawer to midway on tap, so
  // starting minimised costs one tap and keeps the stage fully interactive.
  mobileSheetSnap: 'peek',

  isProviderModalOpen: false,
  isExportModalOpen: false,
  globalBrand: loadGlobalBrand(),
  motionPreview: null,

  byok: initialByokState.byok,
  byokProfiles: initialByokState.byokProfiles,
  uiInteractionLog: [],
  renderDiagnostics: [],
  liveWaveformPeaks: [],
  setLiveWaveformPeaks: (peaks) => set({ liveWaveformPeaks: peaks }),

  setTheme: (mode) => {
    applyThemeVariables(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    }
    set({ theme: mode });
    get().recordUIEvent('theme_change', { mode });
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  setOrbitMode: (enabled) => {
    set({ isOrbitMode: enabled, editingLayerId: null });
    get().recordUIEvent('toggle_orbit_mode', { enabled });
  },

  setMultiSelectMode: (enabled) => {
    set({ isMultiSelectMode: enabled, editingLayerId: null });
    get().recordUIEvent('toggle_multi_select_mode', { enabled });
  },

  updateGlobalBrand: (patch) => {
    const next: GlobalBrandProfile = {
      ...get().globalBrand,
      ...patch,
      isConfigured: true,
    };
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(GLOBAL_BRAND_KEY, JSON.stringify(next));
    }
    set({ globalBrand: next });
    get().recordUIEvent('update_global_brand', { name: next.name, accent: next.accent });
  },

  resetGlobalBrandToM2: () => {
    const reset = { ...DEFAULT_M2_BRAND };
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(GLOBAL_BRAND_KEY);
    }
    set({ globalBrand: reset });
    get().recordUIEvent('reset_global_brand_m2');
  },

  // NOTE: orientation is finalized in Plan and locks at Handover.
  // setProjectAspectRatio (below) is the only store switch path: it reflows
  // via transformDocAspectRatio for Plan setup; post-handover callers flag
  // the plan for re-handover. The agent compiler still never switches it.

  hydrateProjects: async () => {
    const [list, trashed] = await Promise.all([listProjects(), listTrashedProjects()]);
    // Preserve saved project audio (whether enabled via Inspector OR AI Co-Director!)
    set({ projects: list, trashedProjects: trashed });
  },

  openProject: async (id) => {
    const request = ++navigationRequest;
    // Phase 3 project-switch block: while a build is actively running, refuse
    // to switch away (same predicate as the Editor lock). Initial-load opens
    // (no active project) are unaffected. Returns false like a missing project.
    const current = get().activeProject;
    if (current && current.id !== id && !canEnterEditor(current.implementationPlan, get().agentActivity)) return false;
    get().cancelAgentStageStream();
    // Gate G2 (spec §1.2): mount from the lightweight manifest — asset://
    // refs stream in below, after the record is live, so open never waits
    // on blob reads.
    let proj = await getProjectManifest(id);
    if (!proj) {
      const list = await listProjects();
      proj = list.find((p) => p.id === id) ?? null;
    }
    if (!proj || request !== navigationRequest) return false;

    const rawNormalizedDoc = normalizeMotionDoc(proj.doc);
    const normalizedDoc = rawNormalizedDoc;
    let normalized: ProjectRecord = { ...proj, doc: normalizedDoc };
    // Phase 1 foundation migration (idempotent safety net — DB rows already
    // arrive migrated via recoverProjectRecord; persists here if still stale).
    const migrated = migrateLoadedProjectRecord(normalized);
    if (migrated !== normalized) {
      normalized = migrated;
      void saveProject(normalized);
    }
    // Phase 5.5 backfill: projects built before the ledger existed open with an empty
    // ledger; reconstruct honest progress from the committed record (beats exist and
    // were committed by the agent) so resume/guard work from the first reopen.
    const ledgerNow = ensureIntentLedger(normalized.intentLedger);
    if (!ledgerNow.beats.length && normalized.doc.beats.length && normalized.opLog.some((entry) => entry.source === 'agent')) {
      normalized = { ...normalized, intentLedger: { ...ledgerNow, beats: normalized.doc.beats.map((beat) => ({ beatId: beat.id, status: 'done' as const, note: 'Backfilled on open — built before the intent ledger existed.' })), updatedAt: Date.now() } };
      void saveProject(normalized);
    }
    if (normalizedDoc !== rawNormalizedDoc) {
      void saveProject(normalized);
    }
    const firstBeat = normalized.doc.beats[0];
    const qa = lintMotionDoc(normalized.doc);
    // v0.14.0 (G1/G2): Asset3D lints (three) and skill-lock QA (taste-skill
    // registry, 169 KB) live behind modules the dashboard entry graph must
    // never load. Register both right after mount and refresh the report so
    // studio QA matches the pre-split behaviour exactly.
    void Promise.all([import('../ops/assetLints'), import('../marketplace/tasteSkillsRegistry')]).then(([assetLints, skillRegistry]) => {
      registerSkillQaCheckers(skillRegistry);
      void assetLints;
      const current = get().activeProject;
      if (current?.id === normalized.id) set({ qaReport: lintMotionDoc(current.doc) });
    });
    set({
      activeProject: normalized,
      selectedBeatId: firstBeat?.id ?? null,
      selectedLayerId: null,
      selectedLayerIds: [],
      isMultiSelectMode: false,
      editingLayerId: null,
      motionPreview: null,
      undoStack: [],
      redoStack: [],
      qaReport: qa,
      currentTimeSec: 0,
      stageTimeExplicit: false,
      isPlaying: false,
    });
    get().recordUIEvent('open_project', { projectId: normalized.id, title: normalized.doc.title });
    teardownCompositor25d();
    // Gate G2: stream asset blobs into the mounted record in the background.
    // The replace runs against the LIVE activeProject (not the mount-time
    // snapshot), so edits made during the window survive hydration.
    void (async () => {
      const start = get().activeProject;
      if (!start || start.id !== normalized.id) return;
      const dataByHash = await readAssetBlobsForRefs(start);
      if (dataByHash.size === 0) return;
      const live = get().activeProject;
      if (!live || live.id !== normalized.id) return;
      const hydrated = replaceAssetRefs(live, dataByHash);
      if (hydrated !== live) set({ activeProject: hydrated });
    })();
    return true;
  },

  ensureActiveProjectHydrated: async () => {
    const live = get().activeProject;
    if (!live) return null;
    const dataByHash = await readAssetBlobsForRefs(live);
    if (dataByHash.size === 0) return live;
    const hydrated = replaceAssetRefs(live, dataByHash);
    if (hydrated !== live && get().activeProject === live) set({ activeProject: hydrated });
    return get().activeProject;
  },

  createBlankProject: async (opts) => {
    const request = ++navigationRequest;
    get().cancelAgentStageStream();
    const record = createBlankProjectRecord();
    const gb = get().globalBrand;
    const choice = opts?.brandChoice ?? (gb.isConfigured ? 'inheritGlobal' : 'defaultM2');
    const chosenBrand =
      choice === 'customProject' && opts?.customBrand
        ? {
            name: opts.customBrand.name || 'Custom Brand',
            accent: opts.customBrand.accent,
            secondary: opts.customBrand.secondary,
            customLogoDataUrl: opts.customBrand.customLogoDataUrl ?? '',
          }
        : choice === 'inheritGlobal'
        ? {
            name: gb.name,
            accent: gb.accent,
            secondary: gb.secondary,
            customLogoDataUrl: gb.customLogoDataUrl,
          }
        : {
            name: DEFAULT_M2_BRAND.name,
            accent: DEFAULT_M2_BRAND.accent,
            secondary: DEFAULT_M2_BRAND.secondary,
            customLogoDataUrl: '',
          };

    record.studioMode = 'plan';
    record.doc = {
      ...record.doc,
      title: opts?.title?.trim() || record.doc.title,
      format: {
        ...record.doc.format,
        aspectRatio: opts?.aspectRatio ?? record.doc.format.aspectRatio,
      },
      brandKit: {
        ...record.doc.brandKit,
        origin: choice === 'defaultM2' || choice === 'inheritGlobal' && !gb.isConfigured ? 'applicationDefault' : 'user',
        name: chosenBrand.name,
        accent: chosenBrand.accent,
        secondary: chosenBrand.secondary,
        customLogoDataUrl: chosenBrand.customLogoDataUrl,
      },
    };

    const saved = await saveProject(record);
    const prevList = get().projects;
    const list =
      prevList.length > 0
        ? [saved, ...prevList.filter((p) => p.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt)
        : await listProjects();
    const qa = lintMotionDoc(saved.doc);
    if (request !== navigationRequest) return saved;
    set({
      projects: list,
      activeProject: saved,
      selectedBeatId: saved.doc.beats[0]?.id ?? null,
      selectedLayerId: null,
      selectedLayerIds: [],
      isMultiSelectMode: false,
      editingLayerId: null,
      isOrbitMode: false,
      desktopLeftTab: 'add',
      mobileActiveTab: 'add',
      undoStack: [],
      redoStack: [],
      qaReport: qa,
      currentTimeSec: 0,
      stageTimeExplicit: false,
      isPlaying: false,
    });
    get().recordUIEvent('create_blank_project', {
      projectId: saved.id,
      aspectRatio: saved.doc.format.aspectRatio,
      brandChoice: choice,
    });
    teardownCompositor25d();
    return saved;
  },

  createNewProject: async (templateId, opts) => {
    if (!templateId || templateId === 'blank') {
      return get().createBlankProject(opts);
    }
    // v0.14.0 (G1): the template registry (starter/lab film JSON) never sits in
    // the entry graph — load it only when a template project is actually created.
    const { createStarterProjectRecord } = await import('../data/starterProjects');
    const record = createStarterProjectRecord(templateId);
    if (record.doc.beats.some((beat) => beat.layers.some((layer) => isRetiredAsset(layer, record.doc.thingDefinitions)))) throw new Error('This archived template uses retired built-in 3D objects. Existing projects remain playable; choose a vector template or upload your own GLB.');
    const request = ++navigationRequest;
    get().cancelAgentStageStream();
    const gb = get().globalBrand;
    // Default to 'templateOriginal' so templates display their authentic curated colours out of the box!
    const choice = opts?.brandChoice ?? 'templateOriginal';

    const chosenBrand =
      choice === 'templateOriginal'
        ? {
            name: record.doc.brandKit.name,
            accent: record.doc.brandKit.accent,
            secondary: record.doc.brandKit.secondary,
            customLogoDataUrl: record.doc.brandKit.customLogoDataUrl,
          }
        : choice === 'customProject' && opts?.customBrand
        ? {
            name: opts.customBrand.name || record.doc.brandKit.name,
            accent: opts.customBrand.accent,
            secondary: opts.customBrand.secondary,
            customLogoDataUrl: opts.customBrand.customLogoDataUrl ?? '',
          }
        : choice === 'inheritGlobal'
        ? {
            name: gb.name,
            accent: gb.accent,
            secondary: gb.secondary,
            customLogoDataUrl: gb.customLogoDataUrl,
          }
        : {
            name: DEFAULT_M2_BRAND.name,
            accent: DEFAULT_M2_BRAND.accent,
            secondary: DEFAULT_M2_BRAND.secondary,
            customLogoDataUrl: '',
          };

    record.studioMode = 'plan';
    const targetAspect = opts?.aspectRatio ?? record.doc.format.aspectRatio;
    const baseDocWithBrand: MotionDoc = {
      ...record.doc,
      title: opts?.title?.trim() || record.doc.title,
      brandKit: {
        ...record.doc.brandKit,
        origin: choice === 'templateOriginal' ? 'template' : choice === 'defaultM2' ? 'applicationDefault' : 'user',
        name: chosenBrand.name,
        accent: chosenBrand.accent,
        secondary: chosenBrand.secondary,
        customLogoDataUrl: chosenBrand.customLogoDataUrl,
      },
    };

    // Phase D: safe-zone fit retired - same-aspect creation no longer shrinks/clamps layers.
    record.doc =
      targetAspect !== record.doc.format.aspectRatio
        ? transformDocAspectRatio(baseDocWithBrand, targetAspect)
        : baseDocWithBrand;

    const saved = await saveProject(record);
    const prevList = get().projects;
    const list =
      prevList.length > 0
        ? [saved, ...prevList.filter((p) => p.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt)
        : await listProjects();
    const firstBeat = saved.doc.beats[0];
    const qa = lintMotionDoc(saved.doc);
    if (request !== navigationRequest) return saved;
    set({
      projects: list,
      activeProject: saved,
      selectedBeatId: firstBeat?.id ?? null,
      selectedLayerId: null,
      selectedLayerIds: [],
      isMultiSelectMode: false,
      editingLayerId: null,
      isOrbitMode: false,
      undoStack: [],
      redoStack: [],
      qaReport: qa,
      currentTimeSec: 0,
      stageTimeExplicit: false,
      isPlaying: false,
    });
    get().recordUIEvent('create_template_project', { projectId: saved.id, templateId, brandChoice: choice });
    teardownCompositor25d();
    return saved;
  },

  claimOrOpenTemplate: async (templateId, opts) => {
    const list = await listProjects();
    const existing = list.find(
      (p) => p.sourceTemplateId === templateId || p.doc.templateId === templateId
    );
    if (existing && !opts) {
      await get().openProject(existing.id);
      return existing;
    }
    return get().createNewProject(templateId, opts);
  },

  duplicateProjectById: async (id) => {
    const copy = await duplicateProject(id);
    const list = await listProjects();
    set({ projects: list });
    if (copy) {
      get().recordUIEvent('duplicate_project', { sourceId: id, newId: copy.id });
    }
    return copy;
  },

  trashProjectById: async (id, trashedAtMs = Date.now()) => {
    const trashedRec = await moveProjectToTrash(id, trashedAtMs);
    const [list, trashed] = await Promise.all([listProjects(trashedAtMs), listTrashedProjects(trashedAtMs)]);
    const current = get().activeProject;
    set({
      projects: list,
      trashedProjects: trashed,
      activeProject: current?.id === id ? list[0] ?? null : current,
    });
    if (trashedRec) {
      get().recordUIEvent('trash_project', { projectId: id, title: trashedRec.doc.title });
    }
    return trashedRec;
  },

  restoreProjectById: async (id) => {
    const restored = await restoreProjectFromTrash(id);
    const [list, trashed] = await Promise.all([listProjects(), listTrashedProjects()]);
    set({
      projects: list,
      trashedProjects: trashed,
    });
    if (restored) {
      get().recordUIEvent('restore_project', { projectId: id, title: restored.doc.title });
    }
    return restored;
  },

  permanentlyDeleteProjectById: async (id) => {
    await deleteProject(id);
    const [list, trashed] = await Promise.all([listProjects(), listTrashedProjects()]);
    const current = get().activeProject;
    set({
      projects: list,
      trashedProjects: trashed,
      activeProject: current?.id === id ? list[0] ?? null : current,
    });
    get().recordUIEvent('permanently_delete_project', { projectId: id });
  },

  emptyTrash: async () => {
    const count = await emptyTrashedProjects();
    const [list, trashed] = await Promise.all([listProjects(), listTrashedProjects()]);
    set({ projects: list, trashedProjects: trashed });
    get().recordUIEvent('empty_trash', { count });
    return count;
  },

  purgeExpiredTrash: async (nowMs = Date.now()) => {
    const purged = await purgeExpiredTrashProjects(nowMs);
    const [list, trashed] = await Promise.all([listProjects(nowMs), listTrashedProjects(nowMs)]);
    set({ projects: list, trashedProjects: trashed });
    if (purged > 0) {
      get().recordUIEvent('auto_purge_trash', { purged });
    }
    return purged;
  },

  deleteProjectById: async (id) => {
    await deleteProject(id);
    const [list, trashed] = await Promise.all([listProjects(), listTrashedProjects()]);
    const current = get().activeProject;
    set({
      projects: list,
      trashedProjects: trashed,
      activeProject: current?.id === id ? list[0] ?? null : current,
    });
    get().recordUIEvent('delete_project', { projectId: id });
  },

  importProjectRecord: async (record) => {
    const request = ++navigationRequest;
    get().cancelAgentStageStream();
    const sanitizedRecord: ProjectRecord = {
      ...record,
      projectOrigin: 'imported',
      // v0.14.0 (G1): rig expansion pulls the rig-library data (53 KB) —
      // load it only when an imported project actually arrives (async action).
      doc: normalizeMotionDoc((await import('../export/projectJson')).expandRigAnchors(normalizeMotionDoc(motionDocSchema.parse(record.doc)))),
    };
    const saved = await saveProject(sanitizedRecord);
    const prevList = get().projects;
    const list =
      prevList.length > 0
        ? [saved, ...prevList.filter((p) => p.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt)
        : await listProjects();
    const firstBeat = saved.doc.beats[0];
    const qa = lintMotionDoc(saved.doc);
    if (request !== navigationRequest) return saved;
    set({
      projects: list,
      activeProject: saved,
      selectedBeatId: firstBeat?.id ?? null,
      selectedLayerId: null,
      selectedLayerIds: [],
      isMultiSelectMode: false,
      editingLayerId: null,
      undoStack: [],
      redoStack: [],
      qaReport: qa,
      currentTimeSec: 0,
      stageTimeExplicit: false,
      isPlaying: false,
    });
    get().recordUIEvent('import_project_json', { projectId: saved.id, title: saved.doc.title });
    teardownCompositor25d();
    return saved;
  },

  selectBeat: (beatId) => {
    const proj = get().activeProject;
    if (!proj) return;
    let offset = 0;
    for (const b of proj.doc.beats) {
      if (b.id === beatId) {
        break;
      }
      offset += b.durationSec;
    }
    set({
      selectedBeatId: beatId,
      selectedLayerId: null,
      selectedLayerIds: [],
      editingLayerId: null,
      inspectorTab: 'properties',
      motionPreview: null,
      currentTimeSec: Number(offset.toFixed(2)),
      stageTimeExplicit: false,
    });
    get().recordUIEvent('select_beat', { beatId, atSec: get().isPlaying ? playhead.timeSec : get().currentTimeSec });
  },

  selectLayer: (layerId, opts) => {
    if (layerId === null) {
      set({
        selectedLayerId: null,
        selectedLayerIds: [],
        editingLayerId: null,
      });
      return;
    }

    const additive = Boolean(opts?.additive || get().isMultiSelectMode);
    const preserveTab = Boolean(opts?.preserveTab);
    set((state) => {
      if (additive) {
        const exists = state.selectedLayerIds.includes(layerId);
        const nextIds = exists
          ? state.selectedLayerIds.filter((id) => id !== layerId)
          : [...state.selectedLayerIds, layerId];
        const nextPrimary = exists
          ? nextIds[nextIds.length - 1] ?? null
          : layerId;
        return {
          selectedLayerId: nextPrimary,
          selectedLayerIds: nextIds,
          editingLayerId: null,
          inspectorTab: !preserveTab && nextPrimary ? 'properties' : state.inspectorTab,
          mobileActiveTab: !preserveTab && nextPrimary ? 'properties' : state.mobileActiveTab,
        };
      }

      return {
        selectedLayerId: layerId,
        selectedLayerIds: [layerId],
        editingLayerId: state.selectedLayerId === layerId ? state.editingLayerId : null,
        inspectorTab: preserveTab ? state.inspectorTab : 'properties',
        mobileActiveTab: preserveTab ? state.mobileActiveTab : 'properties',
      };
    });
    get().recordUIEvent('select_layer', { layerId, additive });
  },

  selectAllSceneLayers: () => {
    const proj = get().activeProject;
    if (!proj) return;
    const beat =
      proj.doc.beats.find((b) => b.id === get().selectedBeatId) ?? proj.doc.beats[0];
    if (!beat || beat.layers.length === 0) return;
    const allIds = beat.layers.map((l) => l.id);
    set({
      selectedLayerIds: allIds,
      selectedLayerId: allIds[0] ?? null,
      editingLayerId: null,
    });
    get().recordUIEvent('select_all_layers', { count: allIds.length });
  },

  centralizeSelectedLayers: () => {
    const proj = get().activeProject;
    const beatId = get().selectedBeatId ?? proj?.doc.beats[0]?.id;
    if (!proj || !beatId) return;

    const beat = proj.doc.beats.find((b) => b.id === beatId);
    if (!beat || beat.layers.length === 0) return;

    const rawIds =
      get().selectedLayerIds.length > 0
        ? get().selectedLayerIds
        : get().selectedLayerId
        ? [get().selectedLayerId as string]
        : [];
    const targetIdsSet = new Set(rawIds);
    const candidates = beat.layers.filter((l) => targetIdsSet.has(l.id) && !l.locked);
    if (candidates.length === 0) return;

    const aspect = proj.doc.format.aspectRatio;

    if (candidates.length === 1) {
      const onlyId = candidates[0].id;
      get().mutateDoc('centralize_layers', 'Centralised layer on canvas', (draft) => ({
        ...draft,
        beats: draft.beats.map((b) =>
          b.id !== beatId
            ? b
            : {
                ...b,
                layers: b.layers.map((l) =>
                  l.id !== onlyId
                    ? l
                    : stageLayerSchema.parse({
                        ...l,
                        x: 50,
                        y: 50,
                        ...(l.kind === 'text' || l.kind === 'metric' ? { align: 'center' } : {}),
                      })
                ),
              }
        ),
      }));
      return;
    }

    // Sort selected layers top-to-bottom by their current Y position (preserving reading order!)
    const indexed = candidates.map((layer) => ({
      layer,
      sceneOrder: beat.layers.findIndex((x) => x.id === layer.id),
      rawHeightPct: estimateLayerVisualHeightPct(layer, aspect),
    }));
    indexed.sort((a, b) =>
      Math.abs(a.layer.y - b.layer.y) > 0.5 ? a.layer.y - b.layer.y : a.sceneOrder - b.sceneOrder
    );

    const n = indexed.length;
    const sumRawH = indexed.reduce((acc, item) => acc + item.rawHeightPct, 0);
    const maxCanvasSpan = 84; // Leave clean 8% top & 8% bottom breathing room
    const minGap = 2.4;
    const idealGap = 4.2;

    // If oversized elements exceed safe vertical height, gently scale them proportionally so 0% overlap is mathematically guaranteed!
    const availableForItems = Math.max(24, maxCanvasSpan - minGap * (n - 1));
    const scaleFit = sumRawH > availableForItems ? Math.max(0.45, availableForItems / sumRawH) : 1;

    const fittedHeights = indexed.map((item) => item.rawHeightPct * scaleFit);
    const sumFittedH = fittedHeights.reduce((a, b) => a + b, 0);
    const gapPct = Math.min(
      idealGap,
      Math.max(minGap, (maxCanvasSpan - sumFittedH) / Math.max(1, n - 1))
    );
    const totalSpan = sumFittedH + gapPct * (n - 1);

    let cursorTop = 50 - totalSpan / 2;
    const placements = new Map<string, { y: number; scale: number }>();

    indexed.forEach((item, idx) => {
      const h = fittedHeights[idx];
      const centerY = cursorTop + h / 2;
      const nextScale = Number(
        Math.max(0.3, Math.min(3.2, (item.layer.scale ?? 1) * scaleFit)).toFixed(2)
      );
      placements.set(item.layer.id, {
        y: Number(Math.max(6, Math.min(94, centerY)).toFixed(2)),
        scale: nextScale,
      });
      cursorTop += h + gapPct;
    });

    get().mutateDoc(
      'centralize_layers',
      `Centralised ${n} layers cleanly without overlap`,
      (draft) => ({
        ...draft,
        beats: draft.beats.map((b) =>
          b.id !== beatId
            ? b
            : {
                ...b,
                layers: b.layers.map((l) => {
                  const p = placements.get(l.id);
                  if (!p) return l;
                  return stageLayerSchema.parse({
                    ...l,
                    x: 50,
                    y: p.y,
                    scale: p.scale,
                    ...(l.kind === 'text' || l.kind === 'metric' ? { align: 'center' } : {}),
                  });
                }),
              }
        ),
      })
    );
  },

  groupSelectedLayers: () => {
    const beatId = get().selectedBeatId; const ids = get().selectedLayerIds;
    if (!beatId || ids.length < 2) return;
    const groupId = `grp_${Date.now().toString(36)}`; const targets = new Set(ids);
    get().mutateDoc('group_layers', `Grouped ${ids.length} layers`, (d) => ({ ...d, beats: d.beats.map((b) => b.id === beatId ? { ...b, layers: b.layers.map((l) => targets.has(l.id) ? { ...l, groupId } : l) } : b) }));
  },

  ungroupSelectedLayers: () => {
    const proj = get().activeProject; const beatId = get().selectedBeatId; const ids = get().selectedLayerIds;
    if (!proj || !beatId || ids.length === 0) return;
    const beat = proj.doc.beats.find((b) => b.id === beatId); const selected = new Set(ids);
    const groups = new Set((beat?.layers ?? []).filter((l) => selected.has(l.id) && l.groupId).map((l) => l.groupId));
    get().mutateDoc('ungroup_layers', 'Ungrouped selected layers', (d) => ({ ...d, beats: d.beats.map((b) => b.id === beatId ? { ...b, layers: b.layers.map((l) => l.groupId && groups.has(l.groupId) ? { ...l, groupId: undefined } : l) } : b) }));
  },

  setEditingLayerId: (layerId) => {
    set({
      editingLayerId: layerId,
      selectedLayerId: layerId ?? get().selectedLayerId,
      selectedLayerIds: layerId ? [layerId] : get().selectedLayerIds,
      isPlaying: false,
    });
  },

  setVectorMode: (enabled) => set({ vectorMode: enabled, vectorTool: 'select', vectorSelectedNodes: [], vectorContinueLayerId: null, vectorError: '', isPlaying: false, editingLayerId: null }),
  setVectorTool: (tool, continueLayerId) => set({ vectorMode: true, vectorTool: tool, vectorContinueLayerId: continueLayerId ?? null, vectorSelectedNodes: [], vectorError: '', isPlaying: false, editingLayerId: null, isOrbitMode: false }),
  setVectorSelectedNodes: (nodes) => set({ vectorSelectedNodes: [...new Set(nodes)].filter((n) => n >= 0 && n < 2048) }),
  executeVectorCommand: (operation, options = {}, layerIds) => {
    // v0.14.0 (G1): applyVectorCommand pulls pathEditing (paper/svgpath) into
    // the graph — the studio binds it at boot so the /projects entry chunk
    // never ships the vector workbench runtime.
    if (!boundApplyVectorCommand) return false;
    const state = get(); const doc = state.activeProject?.doc;
    if (!doc) return false;
    const ids = layerIds ?? (state.selectedLayerIds.length ? state.selectedLayerIds : state.selectedLayerId ? [state.selectedLayerId] : []);
    try {
      const next = boundApplyVectorCommand(doc, { operation, layerIds: ids, options });
      get().mutateDoc(`vector_${operation}`, `Vector ${operation}`, () => next);
      set({ vectorError: '', vectorSelectedNodes: ['set', 'nodeType', 'moveNode', 'moveHandle', 'alignNodes'].includes(operation) ? state.vectorSelectedNodes : [] });
      return true;
    } catch (error) { set({ vectorError: error instanceof Error ? error.message : 'Vector operation failed. No changes were applied.' }); return false; }
  },
  cancelLayerDrag: () => {
    const { activeProject, dragStartDocSnapshot } = get();
    if (activeProject && dragStartDocSnapshot) set({ activeProject: { ...activeProject, doc: dragStartDocSnapshot }, dragStartDocSnapshot: null });
  },

  mutateDoc: (actionName, summary, updater, source = 'user') => {
    const proj = get().activeProject;
    if (!proj) return;
    get().cancelAgentStageStream();

    // Perf: one deep clone per edit instead of two. prevSnapshot reuses the
    // v0.14.0 (G2): no draft clone. Every updater in the codebase returns
    // fresh objects, so proj.doc stays intact as the undo snapshot and the
    // updater result shares untouched beat/layer references with it — which is
    // exactly what the patch-diff history (changedBeatIdsBetween) needs. The
    // 90-project machines also felt the old double JSON stringify here.
    const prevSnapshot: MotionDoc = proj.doc;
    const rawNext: MotionDoc = updater(proj.doc);
    const changedBeatIds = changedBeatIdsBetween(prevSnapshot, rawNext);
    const parsedDraft = motionDocSchema.parse(rawNext);
    const shrinkWarnings = autoLayoutShrinkReport(parsedDraft);
    // Imports still open unlocked via normalizeMotionDoc. Once an owner sets a
    // lock in-editor, preserve it across subsequent edits/synthesis; only an
    // explicit user unlock clears it. Agent/system normalization may not erase it.
    const withIntentionalLocks = (next: MotionDoc): MotionDoc => {
      const prevByBeat = new Map(proj.doc.beats.map((b) => [b.id, b] as const));
      const beats = next.beats.map((beat) => {
        const prev = prevByBeat.get(beat.id);
        const prevLayers = new Map((prev?.layers ?? []).map((l) => [l.id, l] as const));
        const layersIntentional = beat.layers.map((layer) => {
          const draftLayer = parsedDraft.beats.find((b) => b.id === beat.id)?.layers.find((l) => l.id === layer.id);
          const locked = draftLayer?.locked === true || source !== 'user' && prevLayers.get(layer.id)?.locked === true;
          return locked ? { ...layer, locked: true } : layer;
        });
        const prevBeat = prev;
        const draftBeat = parsedDraft.beats.find((b) => b.id === beat.id);
        const beatIntentional = draftBeat?.locked === true || source !== 'user' && prevBeat?.locked === true;
        const cameraIntentional = draftBeat?.camera.locked === true || source !== 'user' && prevBeat?.camera.locked === true;
        const visualLocked = draftBeat?.visualDurationLocked === true || source !== 'user' && prevBeat?.visualDurationLocked === true;
        const priorVisual = source !== 'user' && prevBeat?.visualDurationLocked === true ? prevBeat : undefined;
        return {
          ...beat,
          locked: beatIntentional,
          ...(priorVisual ? { durationSec: priorVisual.durationSec, ...(priorVisual.visualDurationSec !== undefined ? { visualDurationSec: priorVisual.visualDurationSec } : {}) } : {}),
          ...(visualLocked ? { visualDurationLocked: true } : {}),
          camera: { ...beat.camera, locked: cameraIntentional },
          layers: layersIntentional,
        };
      });
      const locks: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(parsedDraft.locks ?? {})) {
        if (value === true || source !== 'user' && proj.doc.locks[key] === true) locks[key] = true;
      }
      if (source !== 'user') for (const [key, value] of Object.entries(proj.doc.locks ?? {})) if (value === true) locks[key] = true;
      return { ...next, beats, locks };
    };
    const nextDoc = withIntentionalLocks(synchronizeVectorSymbols(normalizeMotionDoc(parsedDraft), proj.doc));
    if (shrinkWarnings.length > 0) {
      get().recordUIEvent('autolayout_shrink', { count: shrinkWarnings.length, containers: shrinkWarnings.map((s: { containerName: string }) => s.containerName) });
    }
    validateNewAuthoring(nextDoc, proj.doc, source === 'user');
    if (source === 'user' && ['accent', 'secondary', 'name', 'customLogoDataUrl', 'customFontDataUrl'].some((key) => nextDoc.brandKit[key as keyof typeof nextDoc.brandKit] !== proj.doc.brandKit[key as keyof typeof proj.doc.brandKit])) nextDoc.brandKit.origin = 'user';
    if (source === 'user' && JSON.stringify(nextDoc.audio) !== JSON.stringify(proj.doc.audio)) {
      nextDoc.audio.selectionSource = 'user';
      if (nextDoc.audio.musicBed !== proj.doc.audio.musicBed || nextDoc.audio.openverseMusicUrl !== proj.doc.audio.openverseMusicUrl) nextDoc.audio.usageHistory = [...(nextDoc.audio.usageHistory ?? []), { ...(nextDoc.audio.openverseMusicUrl ? { url: nextDoc.audio.openverseMusicUrl } : { preset: nextDoc.audio.musicBed }), rejected: false }].slice(-80);
    }
    const qa = lintMotionDoc(nextDoc);

    const nextUndo: HistoryEntry[] = [...get().undoStack, { doc: prevSnapshot, changedBeatIds }].slice(-MAX_UNDO_STEPS);
    const now = Date.now();
    const updatedProject: ProjectRecord = {
      ...proj,
      updatedAt: now,
      doc: nextDoc,
      opLog: [
        ...proj.opLog.slice(-99),
        {
          id: `op_${now}_${Math.random().toString(36).slice(2, 5)}`,
          at: now,
          source,
          action: actionName,
          summary,
          qaScoreAfter: qa.score,
        },
      ],
    };

    const nextBeat =
      nextDoc.beats.find((b) => b.id === get().selectedBeatId) ?? nextDoc.beats[0] ?? null;
    const validIds = new Set((nextBeat?.layers ?? []).map((l) => l.id));
    const filteredSelectedIds = get().selectedLayerIds.filter((id) => validIds.has(id));
    const currentSelectedLayerId = get().selectedLayerId;
    const layerStillExists =
      currentSelectedLayerId !== null && validIds.has(currentSelectedLayerId);
    const fallbackPrimary =
      currentSelectedLayerId === null
        ? null
        : layerStillExists
        ? currentSelectedLayerId
        : filteredSelectedIds[0] ?? nextBeat?.layers[0]?.id ?? null;

    set({
      activeProject: updatedProject,
      selectedBeatId: nextBeat?.id ?? null,
      selectedLayerId: fallbackPrimary,
      selectedLayerIds:
        filteredSelectedIds.length > 0
          ? filteredSelectedIds
          : fallbackPrimary
          ? [fallbackPrimary]
          : [],
      undoStack: nextUndo,
      redoStack: [],
      qaReport: qa,
    });

    void saveProject(updatedProject).then((saved) => {
      set((state) => ({
        projects: [saved, ...state.projects.filter((p) => p.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt),
      }));
    });
    get().recordUIEvent(`doc_${actionName}`, { summary, qaScore: qa.score });
  },

  addLayerToSelectedBeat: (layerInit) => {
    const proj = get().activeProject;
    if (!proj) return null;
    if (isRetiredAsset(layerInit, proj.doc.thingDefinitions)) { set({ vectorError: 'Unsupported 3D assembly. Add a procedural primitive, voxel swarm, supported rig, or upload your own GLB.' }); return null; }
    const beatId = get().selectedBeatId ?? proj.doc.beats[0]?.id;
    const beat = proj.doc.beats.find((b) => b.id === beatId);
    if (!beat) return null;

    // Smart non-overlapping placement offset if existing layers sit near (50, 50)
    const count = beat.layers.length;
    const defaultX = layerInit.x ?? Math.min(82, Math.max(18, 50 + ((count % 3) - 1) * 6));
    const defaultY = layerInit.y ?? Math.min(82, Math.max(20, count === 0 ? 46 : 30 + (count % 4) * 16));

    const defaultWidgetData =
      layerInit.kind === 'widget' && layerInit.widgetKind
        ? getDefaultWidgetData(layerInit.widgetKind)
        : undefined;

    const model3dDefaults =
      layerInit.kind === 'model3d'
        ? {
            assembly3d: 'CustomGlb' as const,
            material3d: 'pixarSoftClay' as const,
            colorTone: 'accent' as const,
            widthPct: 58,
            x: layerInit.x ?? 50,
            y: layerInit.y ?? 52,
          }
        : {};

    const newLayer = stageLayerSchema.parse({
      id: `lyr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      x: defaultX,
      y: defaultY,
      z: 12 + count * 6,
      ...(defaultWidgetData ? { widgetData: defaultWidgetData } : {}),
      ...model3dDefaults,
      ...layerInit,
    });

    get().mutateDoc('add_layer', `Added ${newLayer.name} (${newLayer.kind})`, (draft) => ({
      ...draft,
      renderMode:
        newLayer.kind === 'model3d' &&
        (draft.renderMode === '2dMinimal' || draft.renderMode === '2.5dSpatial')
          ? 'hybridCinema'
          : draft.renderMode,
      beats: draft.beats.map((b) => (b.id === beat.id ? { ...b, layers: [...b.layers, newLayer] } : b)),
    }));

    set({
      selectedLayerId: newLayer.id,
      selectedLayerIds: [newLayer.id],
      inspectorTab: 'properties',
    });
    return newLayer;
  },

  updateSelectedLayer: (summary, patch) => {
    const proj = get().activeProject;
    const beatId = get().selectedBeatId;
    const layerId = get().selectedLayerId;
    if (!proj || !beatId || !layerId) return;
    const original = proj.doc.beats.find((beat) => beat.id === beatId)?.layers.find((layer) => layer.id === layerId);
    if (original && isRetiredAsset({ ...original, ...patch }, proj.doc.thingDefinitions) && (patch.assembly3d !== undefined && patch.assembly3d !== original.assembly3d || patch.widgetKind !== undefined && patch.widgetKind !== original.widgetKind)) { set({ vectorError: 'Unsupported 3D assemblies cannot be selected for new artwork. Use a procedural primitive/swarm or an uploaded model.' }); return; }

    const multiIds = get().selectedLayerIds;
    const applyToMulti =
      multiIds.length > 1 &&
      patch.text === undefined &&
      patch.name === undefined &&
      patch.id === undefined;
    const geometryOnly = patch.vectorPathData !== undefined || patch.vectorViewBox !== undefined || patch.vectorClipPathData !== undefined || patch.vectorNodeTypes !== undefined;
    const targetSet = new Set(applyToMulti && !geometryOnly ? multiIds : [layerId]);

    get().mutateDoc('update_layer', summary, (draft) => ({
      ...draft,
      beats: draft.beats.map((b) =>
        b.id === beatId
          ? {
              ...b,
              layers: b.layers.map((l) =>
                targetSet.has(l.id) ? stageLayerSchema.parse({ ...l, ...patch }) : l
              ),
            }
          : b
      ),
    }));

    // Real-time live motion audition whenever the user edits entrance, easing, loop, or exit props!
    if (
      patch.exitAnimation !== undefined ||
      patch.exitDurationSec !== undefined ||
      'outSec' in patch
    ) {
      get().triggerMotionPreview('layerExit', layerId);
    } else if (
      patch.entrance !== undefined ||
      patch.easing !== undefined ||
      patch.entranceDurationSec !== undefined ||
      patch.inSec !== undefined ||
      patch.delaySec !== undefined ||
      patch.loopMotion !== undefined ||
      patch.loopSpeed !== undefined
    ) {
      get().triggerMotionPreview('layerEntrance', layerId);
    }
  },

  patchLayerById: (beatId, layerId, summary, patch) => {
    const proj = get().activeProject;
    if (!proj || !layerId) return;
    get().mutateDoc('update_layer', summary, (draft) => ({
      ...draft,
      beats:
        beatId === null
          ? draft.beats
          : draft.beats.map((b) =>
              b.id === beatId
                ? {
                    ...b,
                    layers: b.layers.map((l) =>
                      l.id === layerId ? stageLayerSchema.parse({ ...l, ...patch }) : l
                    ),
                  }
                : b
            ),
      globalLayers:
        beatId === null && draft.globalLayers
          ? draft.globalLayers.map((l) =>
              l.id === layerId
                ? { ...stageLayerSchema.parse({ ...l, ...patch }), placement: l.placement, beatRange: l.beatRange }
                : l
            )
          : draft.globalLayers,
    }));
  },

  beginLayerDrag: () => {
    const proj = get().activeProject;
    if (!proj) return;
    set({ dragStartDocSnapshot: JSON.parse(JSON.stringify(proj.doc)), isPlaying: false });
  },

  updateLayerLive: (beatId, layerId, patch) => {
    const proj = get().activeProject;
    if (!proj) return;
    get().cancelAgentStageStream();
    const nextBeats = proj.doc.beats.map((b) =>
      b.id === beatId
        ? {
            ...b,
            layers: b.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
          }
        : b
    );
    set({
      activeProject: {
        ...proj,
        doc: synchronizeVectorSymbols({ ...proj.doc, beats: nextBeats }, proj.doc),
      },
    });
  },

  updateLayersLive: (beatId, patchesById) => {
    const proj = get().activeProject;
    if (!proj) return;
    get().cancelAgentStageStream();
    const nextBeats = proj.doc.beats.map((b) =>
      b.id === beatId
        ? {
            ...b,
            layers: b.layers.map((l) =>
              patchesById[l.id] ? { ...l, ...patchesById[l.id] } : l
            ),
          }
        : b
    );
    set({
      activeProject: {
        ...proj,
        doc: synchronizeVectorSymbols({ ...proj.doc, beats: nextBeats }, proj.doc),
      },
    });
  },

  commitLayerDrag: (summary) => {
    const { dragStartDocSnapshot, activeProject } = get();
    if (!dragStartDocSnapshot || !activeProject) {
      set({ dragStartDocSnapshot: null });
      return;
    }
    if (JSON.stringify(dragStartDocSnapshot) === JSON.stringify(activeProject.doc)) { set({ dragStartDocSnapshot: null }); return; }
    const validated = motionDocSchema.safeParse(activeProject.doc);
    if (!validated.success) { get().cancelLayerDrag(); set({ vectorError: 'Invalid geometry. The drag was rolled back.' }); return; }
    const normalizedDoc = synchronizeVectorSymbols(normalizeMotionDoc(validated.data), dragStartDocSnapshot);
    const qa = lintMotionDoc(normalizedDoc);
    const nextUndo: HistoryEntry[] = [...get().undoStack, { doc: dragStartDocSnapshot, changedBeatIds: changedBeatIdsBetween(dragStartDocSnapshot, normalizedDoc) }].slice(-MAX_UNDO_STEPS);
    const now = Date.now();
    const updated: ProjectRecord = {
      ...activeProject,
      updatedAt: now,
      doc: normalizedDoc,
      opLog: [
        ...activeProject.opLog.slice(-99),
        {
          id: `op_${now}_drag`,
          at: now,
          source: 'user',
          action: 'drag_layer',
          summary,
          qaScoreAfter: qa.score,
        },
      ],
    };
    set({
      activeProject: updated,
      dragStartDocSnapshot: null,
      undoStack: nextUndo,
      redoStack: [],
      qaReport: qa,
    });
    void saveProject(updated).then((saved) => {
      set((state) => ({
        projects: [saved, ...state.projects.filter((p) => p.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt),
      }));
    });
    get().recordUIEvent('drag_layer_commit', { summary });
  },

  duplicateSelectedLayer: () => {
    const proj = get().activeProject;
    const beatId = get().selectedBeatId;
    if (!proj || !beatId) return;
    const beat = proj.doc.beats.find((b) => b.id === beatId);
    if (!beat) return;

    const idsToCopy =
      get().selectedLayerIds.length > 0
        ? get().selectedLayerIds
        : get().selectedLayerId
        ? [get().selectedLayerId as string]
        : [];
    const sources = beat.layers.filter((l) => idsToCopy.includes(l.id));
    if (sources.some((layer) => isRetiredAsset(layer, proj.doc.thingDefinitions))) { set({ vectorError: 'Retired built-in objects remain playable but cannot be duplicated into new artwork. User-uploaded models are still supported.' }); return; }
    if (sources.length === 0) return;

    const nowTag = Date.now().toString(36);
    const copies = sources.map((src, i) =>
      stageLayerSchema.parse({
        ...JSON.parse(JSON.stringify(src)),
        id: `lyr_${nowTag}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        name: `${src.name} (Duplicate)`,
        ...(src.kind === 'vector' && src.vectorSymbolId ? { vectorSymbolId: undefined, vectorSymbolSourceId: src.vectorSymbolId } : {}),
        x: Math.min(90, src.x + 4),
        y: Math.min(90, src.y + 5),
      })
    );

    get().mutateDoc(
      'duplicate_layer',
      copies.length > 1
        ? `Duplicated ${copies.length} selected layers`
        : `Duplicated layer "${sources[0].name}"`,
      (draft) => ({
        ...draft,
        beats: draft.beats.map((b) => (b.id === beatId ? { ...b, layers: [...b.layers, ...copies] } : b)),
      })
    );
    const newIds = copies.map((c) => c.id);
    set({ selectedLayerId: newIds[0] ?? null, selectedLayerIds: newIds });
  },

  deleteSelectedLayer: () => {
    const proj = get().activeProject;
    const beatId = get().selectedBeatId;
    if (!proj || !beatId) return;
    const idsToDelete = new Set(
      get().selectedLayerIds.length > 0
        ? get().selectedLayerIds
        : get().selectedLayerId
        ? [get().selectedLayerId as string]
        : []
    );
    if (idsToDelete.size === 0) return;

    get().mutateDoc(
      'delete_layer',
      idsToDelete.size > 1
        ? `Deleted ${idsToDelete.size} selected canvas layers`
        : 'Deleted selected canvas layer',
      (draft) => ({
        ...draft,
        beats: draft.beats.map((b) =>
          b.id === beatId ? { ...b, layers: b.layers.filter((l) => !idsToDelete.has(l.id)) } : b
        ),
      })
    );
    set({ editingLayerId: null, selectedLayerIds: [] });
  },

  reorderLayerToIndex: (layerId, targetIndex) => {
    const beatId = get().selectedBeatId; const proj = get().activeProject;
    const beat = proj?.doc.beats.find((b) => b.id === beatId); if (!beat || !beatId) return;
    const from = beat.layers.findIndex((l) => l.id === layerId); const to = Math.max(0, Math.min(beat.layers.length - 1, targetIndex));
    if (from < 0 || from === to) return;
    get().mutateDoc('drag_reorder_layer', `Reordered layer "${beat.layers[from].name}"`, (d) => ({ ...d, beats: d.beats.map((b) => { if (b.id !== beatId) return b; const layers = [...b.layers]; const [moved] = layers.splice(from, 1); layers.splice(to, 0, moved); return { ...b, layers }; }) }));
  },

  reorderSelectedLayer: (dir) => {
    const proj = get().activeProject;
    const beatId = get().selectedBeatId;
    const layerId = get().selectedLayerId;
    if (!proj || !beatId || !layerId) return;
    const beat = proj.doc.beats.find((b) => b.id === beatId);
    if (!beat) return;
    const idx = beat.layers.findIndex((l) => l.id === layerId);
    const target = dir === 'forward' ? idx + 1 : idx - 1;
    if (idx < 0 || target < 0 || target >= beat.layers.length) return;

    get().mutateDoc('reorder_layer', `Moved layer ${dir}`, (draft) => ({
      ...draft,
      beats: draft.beats.map((b) => {
        if (b.id !== beatId) return b;
        const layers = [...b.layers];
        const [moved] = layers.splice(idx, 1);
        layers.splice(target, 0, moved);
        return { ...b, layers };
      }),
    }));
  },

  addBeatAfterSelected: () => {
    const proj = get().activeProject;
    if (!proj) return;
    const selId = get().selectedBeatId;
    const idx = Math.max(
      0,
      proj.doc.beats.findIndex((b) => b.id === selId)
    );
    const skill = proj.doc.tasteSkillId && boundGetSkillById ? boundGetSkillById(proj.doc.tasteSkillId) : undefined;
    const newBeat: BeatNode = (boundApplySkillBeatDefaults ?? ((b: BeatNode) => b))<BeatNode>({
      id: `beat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      role: 'mechanism',
      durationSec: 3.0,
      layers: [],
      displayName: '',
      headline: '',
      voiceoverLine: '',
      layout: 'autoReflow',
      cardWidget: 'none',
      isHero: false,
      transitionOut: 'blurCrossfade',
      transitionOverlapSec: 0,
      camera: {
        preset: 'gentleDrift',
        pitchX: 4,
        yawY: -6,
        rollZ: 0,
        zoom: 1.0,
        dof: 0.14,
        shutterBlur: true,
        locked: false,
        focalLengthMm: 35,
        move: 'static',
        moveAmount: 0.5,
        moveEasing: 'easeInOut',
        focusDistance: 0.5,
        aperture: 8,
      },
      locked: false,
    }, skill);
    get().mutateDoc('add_beat', `Added clean beat #${idx + 2}`, (doc) => {
      const beats = [...doc.beats];
      beats.splice(idx + 1, 0, newBeat);
      return { ...doc, beats };
    });
    set({ selectedBeatId: newBeat.id, selectedLayerId: null, editingLayerId: null });
  },

  duplicateSelectedBeat: () => {
    const proj = get().activeProject;
    const selId = get().selectedBeatId;
    if (!proj || !selId) return;
    const idx = proj.doc.beats.findIndex((b) => b.id === selId);
    if (idx < 0) return;
    const sourceBeat = proj.doc.beats[idx];
    const nowTag = Date.now().toString(36);
    const copyBeat: BeatNode = {
      ...JSON.parse(JSON.stringify(sourceBeat)),
      id: `beat_${nowTag}_${Math.random().toString(36).slice(2, 5)}`,
      layers: sourceBeat.layers.map((l, li) => ({
        ...JSON.parse(JSON.stringify(l)),
        id: `lyr_${nowTag}_${li}`,
      })),
    };
    get().mutateDoc('duplicate_beat', `Duplicated beat #${idx + 1}`, (doc) => {
      const beats = [...doc.beats];
      beats.splice(idx + 1, 0, copyBeat);
      return { ...doc, beats };
    });
    set({ selectedBeatId: copyBeat.id, selectedLayerId: copyBeat.layers[0]?.id ?? null });
  },

  deleteSelectedBeat: () => {
    const proj = get().activeProject;
    const selId = get().selectedBeatId;
    if (!proj || !selId || proj.doc.beats.length <= 1) return;
    const idx = proj.doc.beats.findIndex((b) => b.id === selId);
    if (idx < 0) return;
    get().mutateDoc('delete_beat', `Removed beat #${idx + 1}`, (doc) => ({
      ...doc,
      beats: doc.beats.filter((b) => b.id !== selId),
    }));
  },

  moveSelectedBeat: (direction) => {
    const proj = get().activeProject;
    const selId = get().selectedBeatId;
    if (!proj || !selId) return;
    const idx = proj.doc.beats.findIndex((b) => b.id === selId);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= proj.doc.beats.length) return;
    get().mutateDoc('reorder_beat', `Moved beat #${idx + 1} to #${target + 1}`, (doc) => {
      const beats = [...doc.beats];
      const [moved] = beats.splice(idx, 1);
      beats.splice(target, 0, moved);
      return { ...doc, beats };
    });
  },

  autoFixReadTimeFloors: () => {
    const doc = get().activeProject?.doc;
    if (!doc) return;
    const next = { ...doc, beats: doc.beats.map((beat) => beat.locked ? beat : { ...beat, durationSec: Math.max(beat.durationSec, computeBeatReadTimeFloorSec(beat)) }) };
    if (doc.constraints?.durationSec && Math.abs(next.beats.reduce((sum, beat) => sum + beat.durationSec, 0) - doc.constraints.durationSec) > doc.constraints.toleranceSec) {
      set({ vectorError: 'Reading-time repair conflicts with the fixed film duration. Revise the timing plan explicitly; no changes were applied.' });
      return;
    }
    if (JSON.stringify(next) !== JSON.stringify(doc)) get().mutateDoc('reading_time_floors', 'Adjusted estimated reading-time floors only', () => next);
  },

  fixQaIssues: () => {
    const doc = get().activeProject?.doc;
    if (!doc) return;
    if (!boundRepairMotionDoc) return;
    const { doc: next, notes } = boundRepairMotionDoc(doc);
    if (!notes.length) return;
    get().mutateDoc('fix_qa_issues', `Fixed ${notes.length} issue${notes.length === 1 ? '' : 's'} from the QA report`, () => next);
  },

  undo: () => {
    get().cancelAgentStageStream();
    const { undoStack, redoStack, activeProject } = get();
    if (!activeProject || undoStack.length === 0) return;
    const previousEntry = undoStack[undoStack.length - 1];
    const previousDoc = previousEntry.doc;
    const nextUndo = undoStack.slice(0, -1);
    // G2: push the live doc reference (structurally shared, immutable) — zero
    // full-doc deep-clones on the undo path.
    const nextRedo: HistoryEntry[] = [...redoStack, { doc: activeProject.doc, changedBeatIds: previousEntry.changedBeatIds }].slice(-MAX_UNDO_STEPS);
    const qa = lintMotionDoc(previousDoc);

    const updated: ProjectRecord = {
      ...activeProject,
      updatedAt: Date.now(),
      doc: previousDoc,
      opLog: [
        ...activeProject.opLog.slice(-99),
        {
          id: `op_undo_${Date.now()}`,
          at: Date.now(),
          source: 'user',
          action: 'undo',
          summary: 'Undid previous edit',
          qaScoreAfter: qa.score,
        },
      ],
    };
    const restoredBeat = previousDoc.beats.find((b) => b.id === get().selectedBeatId) ?? previousDoc.beats[0] ?? null;
    const validLayerIds = new Set((restoredBeat?.layers ?? []).map((l) => l.id));
    const nextLayerIds = get().selectedLayerIds.filter((id) => validLayerIds.has(id));
    const nextLayerId = get().selectedLayerId && validLayerIds.has(get().selectedLayerId!) ? get().selectedLayerId : (nextLayerIds[0] ?? null);
    set({
      activeProject: updated,
      undoStack: nextUndo,
      redoStack: nextRedo,
      qaReport: qa,
      editingLayerId: null,
      selectedBeatId: restoredBeat?.id ?? null,
      selectedLayerId: nextLayerId,
      selectedLayerIds: nextLayerIds,
    });
    void saveProject(updated);
    get().recordUIEvent('undo', { remainingUndo: nextUndo.length });
  },

  redo: () => {
    get().cancelAgentStageStream();
    const { undoStack, redoStack, activeProject } = get();
    if (!activeProject || redoStack.length === 0) return;
    const restoredEntry = redoStack[redoStack.length - 1];
    const restoredDoc = restoredEntry.doc;
    const nextRedo = redoStack.slice(0, -1);
    // G2: same reference-swap contract as undo — no deep clone.
    const nextUndo: HistoryEntry[] = [...undoStack, { doc: activeProject.doc, changedBeatIds: restoredEntry.changedBeatIds }].slice(-MAX_UNDO_STEPS);
    const qa = lintMotionDoc(restoredDoc);

    const updated: ProjectRecord = {
      ...activeProject,
      updatedAt: Date.now(),
      doc: restoredDoc,
      opLog: [
        ...activeProject.opLog.slice(-99),
        {
          id: `op_redo_${Date.now()}`,
          at: Date.now(),
          source: 'user',
          action: 'redo',
          summary: 'Redid edit',
          qaScoreAfter: qa.score,
        },
      ],
    };
    const restoredBeat = restoredDoc.beats.find((b) => b.id === get().selectedBeatId) ?? restoredDoc.beats[0] ?? null;
    const validLayerIds = new Set((restoredBeat?.layers ?? []).map((l) => l.id));
    const nextLayerIds = get().selectedLayerIds.filter((id) => validLayerIds.has(id));
    const nextLayerId = get().selectedLayerId && validLayerIds.has(get().selectedLayerId!) ? get().selectedLayerId : (nextLayerIds[0] ?? null);
    set({
      activeProject: updated,
      undoStack: nextUndo,
      redoStack: nextRedo,
      qaReport: qa,
      editingLayerId: null,
      selectedBeatId: restoredBeat?.id ?? null,
      selectedLayerId: nextLayerId,
      selectedLayerIds: nextLayerIds,
    });
    void saveProject(updated);
    get().recordUIEvent('redo', { remainingRedo: nextRedo.length });
  },

  setPlaying: (playing) => {
    if (!playing) prewarmTargetId = null; // G3: replaying re-triggers the lookahead
    if (playing) {
      // G4: RAF playback starts from the store time; reset the HUD throttle.
      resetPlayhead(get().currentTimeSec);
      lastHudSyncMs = 0;
    }
    set({
      isPlaying: playing,
      // G4: pausing flushes the external clock into the store for the HUD.
      currentTimeSec: playing ? get().currentTimeSec : playhead.timeSec,
      stageTimeExplicit: playing ? true : get().stageTimeExplicit,
      motionPreview: playing ? null : get().motionPreview,
      editingLayerId: playing ? null : get().editingLayerId,
    });
    get().recordUIEvent(playing ? 'transport_play' : 'transport_pause', { atSec: get().currentTimeSec });
  },

  togglePlaying: () => {
    get().setPlaying(!get().isPlaying);
  },

  triggerMotionPreview: (mode, targetLayerId) => {
    const proj = get().activeProject;
    if (!proj || get().isPlaying) return;
    const beats = proj.doc.beats;
    const selBeatId = get().selectedBeatId ?? beats[0]?.id;
    let beatStart = 0;
    let beatIdx = 0;
    for (let i = 0; i < beats.length; i++) {
      if (beats[i].id === selBeatId) {
        beatIdx = i;
        break;
      }
      beatStart += beats[i].durationSec;
    }
    const beat = beats[beatIdx] ?? beats[0];
    if (!beat) return;

    const totalDocSec = beats.reduce((s, b) => s + b.durationSec, 0);
    const beatEnd = beatStart + beat.durationSec;
    const layerId = targetLayerId ?? get().selectedLayerId;
    const layer = layerId ? beat.layers.find((l) => l.id === layerId) : null;
    const hasExplicitLayerLifetime = Boolean(layer && (layer.inSec !== undefined || layer.outSec !== undefined));

    let startSec = beatStart;
    let endSec = Math.min(beatEnd, beatStart + Math.min(beat.durationSec, 1.4));
    let returnSec = Math.min(beatEnd - 0.05, beatStart + Math.min(beat.durationSec * 0.55, 1.25));

    if (mode === 'layerEntrance') {
      const delay = Math.max(0, layer ? layerStartSec(layer) : 0);
      const inDur = Math.max(0.25, layer?.entranceDurationSec ?? 0.55);
      const isLoopPreview = layer?.loopMotion && layer.loopMotion !== 'none';
      startSec = Math.max(beatStart, beatStart + Math.max(0, delay - 0.06));
      endSec = Math.min(beatEnd, beatStart + delay + inDur + (isLoopPreview ? 1.15 : 0.35));
      returnSec = Math.min(beatEnd - 0.06, beatStart + delay + inDur + 0.15);
    } else if (mode === 'layerExit') {
      const timeWindow = layer ? resolveLayerTimeWindow(layer, beat.durationSec) : null;
      const outDur = hasExplicitLayerLifetime
        ? Math.max(0.05, timeWindow?.exitDurationSec ?? 0.05)
        : Math.max(0.25, layer?.exitDurationSec ?? 0.42);
      const exitEndSec = beatStart + (layer?.outSec ?? beat.durationSec);
      const layerStartSecAbs = hasExplicitLayerLifetime && layer ? beatStart + timeWindow!.startSec : beatStart;
      startSec = Math.max(layerStartSecAbs, exitEndSec - outDur - 0.28);
      endSec = Math.min(beatEnd, exitEndSec);
      // Settle just before the chosen end so the layer remains visible after audition.
      returnSec = Math.max(layerStartSecAbs, exitEndSec - outDur - 0.25);
    } else if (mode === 'beatEntrance') {
      const maxDelay = beat.layers.reduce((m, l) => Math.max(m, layerStartSec(l)), 0);
      const maxIn = beat.layers.reduce((m, l) => Math.max(m, l.entranceDurationSec ?? 0.55), 0.55);
      startSec = beatStart;
      endSec = Math.min(beatEnd, beatStart + maxDelay + maxIn + 0.35);
      returnSec = Math.min(beatEnd - 0.06, beatStart + maxDelay + maxIn + 0.15);
    } else if (mode === 'beatTransition') {
      const hasNextBeat = beatIdx < beats.length - 1;
      startSec = Math.max(beatStart, beatEnd - 0.55);
      endSec = hasNextBeat ? Math.min(totalDocSec, beatEnd + 0.55) : beatEnd;
      returnSec = Math.max(beatStart, beatEnd - 0.65);
    }

    if (endSec <= startSec + 0.05) {
      const previewEndLimit = mode === 'layerExit' && hasExplicitLayerLifetime && layer
        ? Math.min(totalDocSec, beatStart + (layer.outSec ?? beat.durationSec))
        : totalDocSec;
      endSec = Math.min(previewEndLimit, startSec + 0.8);
    }

    set({
      currentTimeSec: Number(startSec.toFixed(3)),
      stageTimeExplicit: true,
      motionPreview: {
        startSec,
        endSec,
        returnSec: Number(Math.max(0, returnSec).toFixed(3)),
        nonce: Date.now() + Math.random(),
      },
    });
  },

  clearMotionPreview: () => {
    const mp = get().motionPreview;
    if (!mp) return;
    set({
      motionPreview: null,
      currentTimeSec: mp.returnSec,
      stageTimeExplicit: true,
    });
  },

  applyBeatChoreographyStagger: (mode, stepSec) => {
    const proj = get().activeProject;
    const selBeatId = get().selectedBeatId ?? proj?.doc.beats[0]?.id;
    if (!proj || !selBeatId) return;

    const multiIds = get().selectedLayerIds;
    const filterToMulti = multiIds.length > 1 ? new Set(multiIds) : null;

    get().mutateDoc(
      'choreograph_beat_stagger',
      mode === 'simultaneous'
        ? 'Set elements to enter All at Once (0s delay)'
        : mode === 'staggerCascade'
        ? 'Set elements to enter One at a Time (staggered cascade)'
        : 'Set elements to enter Strictly One-After-Another',
      (draft) => ({
        ...draft,
        beats: draft.beats.map((b) => {
          if (b.id !== selBeatId) return b;
          const step = Number(
            Math.max(0.08, Math.min(1.6, stepSec ?? b.staggerStepSec ?? 0.28)).toFixed(2)
          );

          // Order eligible layers top-to-bottom, breaking ties left-to-right!
          const eligible = b.layers
            .map((l, idx) => ({ l, idx }))
            .filter(({ l }) => !l.locked && (!filterToMulti || filterToMulti.has(l.id)))
            .sort((a, c) =>
              Math.abs(a.l.y - c.l.y) > 4 ? a.l.y - c.l.y : a.l.x - c.l.x || a.idx - c.idx
            );

          const nextDelayById = new Map<string, number>();
          let runningCursor = 0;
          eligible.forEach(({ l }, k) => {
            if (mode === 'simultaneous') {
              nextDelayById.set(l.id, 0);
            } else if (mode === 'staggerCascade') {
              nextDelayById.set(l.id, Number((k * step).toFixed(2)));
            } else {
              nextDelayById.set(l.id, Number(runningCursor.toFixed(2)));
              runningCursor += Math.max(0.28, l.entranceDurationSec ?? 0.55) + 0.1;
            }
          });

          const updatedLayers = b.layers.map((l) => {
            const d = nextDelayById.get(l.id);
            if (d === undefined) return l;
            return {
              ...l,
              inSec: d,
              delaySec: d,
              // Ensure staggered layers have a visible entrance if previously set to 'none'
              entrance:
                mode !== 'simultaneous' && l.entrance === 'none'
                  ? l.kind === 'text'
                    ? 'wordBlurRise'
                    : 'popSpring'
                  : l.entrance,
            };
          });

          const maxFinish = updatedLayers.reduce(
            (mx, l) => Math.max(mx, layerStartSec(l) + (l.entranceDurationSec ?? 0.55)),
            0.6
          );
          const safeDuration = Math.min(
            15,
            Math.max(b.durationSec, Number((maxFinish + 1.15).toFixed(2)))
          );

          return {
            ...b,
            staggerMode: mode,
            staggerStepSec: step,
            durationSec: safeDuration,
            layers: updatedLayers,
          };
        }),
      })
    );

    get().triggerMotionPreview('beatEntrance');
  },

  seekTo: (timeSec) => {
    prewarmTargetId = null; // G3: a scrub re-enters the lookahead window fresh
    const proj = get().activeProject;
    if (!proj) return;
    const timed = syncMeasuredVoiceoverTiming(proj.doc);
    const total = computeEffectivePlaybackDurationSec(timed, plannedTimingBeatIds(proj.implementationPlan, timed));
    const clamped = Math.max(0, Math.min(total, timeSec));
    resetPlayhead(clamped); // G4: the external clock follows every scrub

    let acc = 0;
    let activeBeat = timed.beats[0]?.id ?? null;
    for (const b of timed.beats) {
      if (clamped >= acc && clamped <= acc + b.durationSec + 0.001) {
        activeBeat = b.id;
        break;
      }
      acc += b.durationSec;
    }
    set({ currentTimeSec: Number(clamped.toFixed(3)), selectedBeatId: activeBeat, stageTimeExplicit: true });
  },

  stepPlayback: (deltaSec) => {
    const proj = get().activeProject;
    if (!proj || !get().isPlaying) return;
    const timed = syncMeasuredVoiceoverTiming(proj.doc);
    const total = computeEffectivePlaybackDurationSec(timed, plannedTimingBeatIds(proj.implementationPlan, timed));
    if (total <= 0) return;

    let next = get().currentTimeSec + deltaSec;
    if (next >= total) {
      if (proj.doc.format.seamlessLoop) {
        next = next % total;
      } else {
        set({ currentTimeSec: 0, stageTimeExplicit: true, isPlaying: false, selectedBeatId: proj.doc.beats[0]?.id ?? null });
        return;
      }
    }

    let acc = 0;
    let activeBeat = timed.beats[timed.beats.length - 1]?.id ?? null;
    for (let i = 0; i < timed.beats.length; i += 1) {
      const b = timed.beats[i];
      if (next >= acc && next < acc + b.durationSec) {
        activeBeat = b.id;
        // G3: Beat N+1 lookahead — 250 ms before the cut, prewarm the stage.
        const remaining = acc + b.durationSec - next;
        if (remaining <= PREWARM_LEAD_SEC) {
          const nextBeat = timed.beats[i + 1] ?? (proj.doc.format.seamlessLoop ? timed.beats[0] : undefined);
          if (nextBeat && nextBeat.id !== b.id && prewarmTargetId !== nextBeat.id) {
            prewarmTargetId = nextBeat.id;
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('m2m:prewarm-beat', { detail: { beatId: nextBeat.id } }));
            }
          }
        }
        break;
      }
      acc += b.durationSec;
    }
    playhead.timeSec = next; // keep the external clock coherent with legacy callers
    set({ currentTimeSec: next, selectedBeatId: activeBeat });
  },

  advancePlayhead: (deltaSec) => {
    const proj = get().activeProject;
    if (!proj || !get().isPlaying) return;
    const timed = syncMeasuredVoiceoverTiming(proj.doc);
    const total = computeEffectivePlaybackDurationSec(timed, plannedTimingBeatIds(proj.implementationPlan, timed));
    if (total <= 0) return;

    let next = playhead.timeSec + deltaSec;
    if (next >= total) {
      if (proj.doc.format.seamlessLoop) {
        next = next % total;
      } else {
        // v0.16.04 (W2.4): log the stop at the true end position before the
        // playhead reset (a later manual pause then truthfully reads 0 on
        // the rewound clock instead of masquerading as the stop point).
        get().recordUIEvent('transport_pause', { atSec: total });
        resetPlayhead(0);
        lastHudSyncMs = 0;
        set({ currentTimeSec: 0, stageTimeExplicit: true, isPlaying: false, selectedBeatId: proj.doc.beats[0]?.id ?? null });
        return;
      }
    }
    playhead.timeSec = next;

    let acc = 0;
    let activeBeat = timed.beats[timed.beats.length - 1]?.id ?? null;
    for (let i = 0; i < timed.beats.length; i += 1) {
      const b = timed.beats[i];
      if (next >= acc && next < acc + b.durationSec) {
        activeBeat = b.id;
        // G3: Beat N+1 lookahead — 250 ms before the cut, prewarm the stage.
        const remaining = acc + b.durationSec - next;
        if (remaining <= PREWARM_LEAD_SEC) {
          const nextBeat = timed.beats[i + 1] ?? (proj.doc.format.seamlessLoop ? timed.beats[0] : undefined);
          if (nextBeat && nextBeat.id !== b.id && prewarmTargetId !== nextBeat.id) {
            prewarmTargetId = nextBeat.id;
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('m2m:prewarm-beat', { detail: { beatId: nextBeat.id } }));
            }
          }
        }
        break;
      }
      acc += b.durationSec;
    }

    // G4: store writes only on beat-index change or at the ~12 Hz HUD rate.
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const beatChanged = activeBeat !== get().selectedBeatId;
    if (beatChanged || now - lastHudSyncMs >= HUD_SYNC_INTERVAL_MS) {
      lastHudSyncMs = now;
      set({ currentTimeSec: next, selectedBeatId: activeBeat });
    }
  },

  setSafeZoneOverlay: (mode) => {
    set({ safeZoneOverlay: mode });
    get().recordUIEvent('safe_zone_toggle', { mode });
  },

  setDesktopLeftTab: (tab) => {
    if (tab === 'properties' || tab === 'look' || tab === 'camera' || tab === 'format') {
      set({ desktopLeftTab: tab, inspectorTab: tab });
    } else {
      set({ desktopLeftTab: tab });
    }
    get().recordUIEvent('desktop_left_tab', { tab });
  },

  setInspectorTab: (tab) => {
    set({ inspectorTab: tab });
    get().recordUIEvent('inspector_tab', { tab });
  },

  setMobileTab: (tab) => {
    set({ mobileActiveTab: tab });
    get().recordUIEvent('mobile_tab_switch', { tab });
  },

  setMobileSheetSnap: (snap) => {
    set({ mobileSheetSnap: snap });
    get().recordUIEvent('mobile_sheet_snap', { snap });
  },

  setProviderModalOpen: (open) => {
    set({ isProviderModalOpen: open });
    get().recordUIEvent('provider_modal', { open });
  },

  setExportModalOpen: (open) => {
    set({ isExportModalOpen: open });
    // v0.16.04 (W2.4): record the LIVE playhead (external clock while
    // playing) — previously export_modal carried no position at all.
    get().recordUIEvent('export_modal', { open, atSec: get().isPlaying ? playhead.timeSec : get().currentTimeSec });
  },

  selectByokProvider: (providerId) => {
    const profiles = { ...get().byokProfiles };
    const existing = profiles[providerId] ?? createEmptyProviderProfile(providerId);
    profiles[providerId] = existing;

    const isolatedByok: ByokConfig = {
      providerId: existing.providerId,
      baseUrl: existing.baseUrl,
      model: existing.model,
      rememberKeyLocally: existing.rememberKeyLocally,
      apiKey: existing.apiKey,
      visionPreference: existing.visionPreference,
    };

    set({ byok: isolatedByok, byokProfiles: profiles });
    persistByokProfiles(providerId, profiles);
    get().recordUIEvent('byok_provider_switched', {
      providerId,
      hasConfiguredKey: isolatedByok.apiKey.trim().length > 0,
      model: isolatedByok.model,
    });
  },

  updateByok: (patch) => {
    const current = get().byok;
    const profiles = { ...get().byokProfiles };

    // If switching providerId via updateByok, load that target provider's OWN isolated profile first!
    const targetProviderId = patch.providerId ?? current.providerId;
    const baseProfile =
      targetProviderId !== current.providerId
        ? profiles[targetProviderId] ?? createEmptyProviderProfile(targetProviderId)
        : profiles[current.providerId] ?? { ...current, discoveredModels: [] };

    const updatedProfile: ByokProviderProfile = {
      ...baseProfile,
      ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.visionPreference !== undefined ? { visionPreference: normalizeVisionPreference(patch.visionPreference) } : {}),
      ...(patch.rememberKeyLocally !== undefined
        ? { rememberKeyLocally: patch.rememberKeyLocally }
        : {}),
      ...(patch.apiKey !== undefined ? { apiKey: patch.apiKey } : {}),
      providerId: targetProviderId,
    };
    const keyChanged = patch.apiKey !== undefined && patch.apiKey !== baseProfile.apiKey;
    const endpointChanged = patch.baseUrl !== undefined && patch.baseUrl !== baseProfile.baseUrl;
    if (keyChanged || endpointChanged) {
      if (!AI_PROVIDER_PRESETS.find((preset) => preset.id === targetProviderId)?.publicModelCatalog || endpointChanged) {
        updatedProfile.discoveredModels = [];
        updatedProfile.modelCatalogVersion = undefined;
      }
      clearProviderVisionRejections(targetProviderId);
    }

    profiles[targetProviderId] = updatedProfile;

    const nextByok: ByokConfig = {
      providerId: updatedProfile.providerId,
      baseUrl: updatedProfile.baseUrl,
      model: updatedProfile.model,
      rememberKeyLocally: updatedProfile.rememberKeyLocally,
      apiKey: updatedProfile.apiKey,
      visionPreference: updatedProfile.visionPreference,
    };

    set({ byok: nextByok, byokProfiles: profiles });
    persistByokProfiles(targetProviderId, profiles);

    get().recordUIEvent('byok_config_updated', {
      providerId: nextByok.providerId,
      model: nextByok.model,
      hasKey: nextByok.apiKey.trim().length > 0,
      rememberLocally: nextByok.rememberKeyLocally,
    });
  },

  setDiscoveredModelsForProvider: (providerId, models) => {
    const profiles = { ...get().byokProfiles };
    const existing = profiles[providerId] ?? createEmptyProviderProfile(providerId);
    const discoveredModels = models.map((model) => typeof model.supportsVision === 'boolean' && !model.visionSource ? { ...model, visionSource: 'provider' as const } : model);
    profiles[providerId] = {
      ...existing,
      discoveredModels,
      modelCatalogVersion: MODEL_CATALOG_VERSION,
    };
    clearProviderVisionRejections(providerId);
    set({ byokProfiles: profiles });
    persistByokProfiles(get().byok.providerId, profiles);
    get().recordUIEvent('byok_models_discovered', {
      providerId,
      count: models.length,
    });
  },

  clearByokKey: (providerId) => {
    const targetId = providerId ?? get().byok.providerId;
    const profiles = { ...get().byokProfiles };
    const existing = profiles[targetId] ?? createEmptyProviderProfile(targetId);
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === targetId);
    profiles[targetId] = {
      ...existing,
      apiKey: '',
      discoveredModels: preset?.publicModelCatalog ? existing.discoveredModels : [],
      ...(preset?.publicModelCatalog ? {} : { modelCatalogVersion: undefined }),
    };
    clearProviderVisionRejections(targetId);
    const isActive = targetId === get().byok.providerId;
    set({
      byokProfiles: profiles,
      ...(isActive ? { byok: { ...get().byok, apiKey: '' } } : {}),
    });
    persistByokProfiles(get().byok.providerId, profiles);
    get().recordUIEvent('byok_key_cleared', { providerId: targetId });
  },

  beginAgentStageStream: () => {
    const proj = get().activeProject;
    if (!proj) return null;
    const id = `agent-${crypto.randomUUID()}`;
    const baseDoc = JSON.parse(JSON.stringify(proj.doc)) as MotionDoc;
    set({ agentStageTransaction: { id, projectId: proj.id, baseDoc, baseSignature: JSON.stringify(baseDoc) }, agentPreviewDoc: null, agentLastReceipt: null, isPlaying: false });
    return id;
  },

  isAgentStageStreamCurrent: (transactionId) => {
    const { activeProject, agentStageTransaction: tx } = get();
    return Boolean(tx && tx.id === transactionId && activeProject?.id === tx.projectId && JSON.stringify(activeProject.doc) === tx.baseSignature);
  },

  cancelAgentStageStream: (transactionId) => {
    if (transactionId && get().agentStageTransaction?.id !== transactionId) return;
    set({ agentStageTransaction: null, agentPreviewDoc: null });
  },

  updateAgentStageStreamLive: (nextDoc, transactionId) => {
    if (!get().isAgentStageStreamCurrent(transactionId)) return false;
    const parsed = motionDocSchema.safeParse(nextDoc);
    if (!parsed.success) return false;
    try { assertDocumentLocks(get().agentStageTransaction!.baseDoc, parsed.data); validateNewAuthoring(parsed.data, get().agentStageTransaction!.baseDoc); } catch { return false; }
    set({ agentPreviewDoc: normalizeMotionDoc(parsed.data) });
    return true;
  },

  confirmAgentStageStream: (transactionId) => {
    const pending = get().agentStageTransaction?.pending;
    if (!pending || !get().isAgentStageStreamCurrent(transactionId)) { get().cancelAgentStageStream(transactionId); return null; }
    return get().commitAgentStageStream(pending.action, pending.summary, pending.doc, transactionId, true, false, pending.planBeatN);
  },

  commitAgentStageStream: (actionName, summary, finalDoc, transactionId, confirmed = false, requireConfirmation = false, planBeatN) => {
    const proj = get().activeProject;
    const tx = get().agentStageTransaction;
    const rejected = (message: string): AgentChangeReceipt => {
      const receipt: AgentChangeReceipt = { status: 'rejected', message, changedLayerIds: [], removedLayerIds: [], removedBeatIds: [], changedFields: [] };
      if (tx?.id === transactionId) {
        get().cancelAgentStageStream(transactionId);
        if (proj?.id === tx.projectId) set({ agentLastReceipt: receipt });
      }
      return receipt;
    };
    if (!proj || !tx || !get().isAgentStageStreamCurrent(transactionId)) return rejected('The project changed or generation was cancelled. The late result was not applied.');
    let normalized: MotionDoc;
    try {
      normalized = normalizeMotionDoc(motionDocSchema.parse(finalDoc));
      // Orientation lock (owner directive 2026-12-02): the aspect ratio is
      // chosen once at project creation and can never be switched by an
      // agent commit — mid-project switches scatter the composed layout.
      if (normalized.format.aspectRatio !== tx.baseDoc.format.aspectRatio) normalized = { ...normalized, format: { ...normalized.format, aspectRatio: tx.baseDoc.format.aspectRatio } };
      if (['accent', 'secondary', 'name'].some((key) => normalized.brandKit[key as keyof typeof normalized.brandKit] !== tx.baseDoc.brandKit[key as keyof typeof tx.baseDoc.brandKit]) && (!normalized.brandKit.origin || normalized.brandKit.origin === 'applicationDefault')) normalized.brandKit.origin = 'agent';
      assertDocumentLocks(tx.baseDoc, normalized);
      validateNewAuthoring(normalized, tx.baseDoc);
    } catch (error) { return rejected(error instanceof Error ? error.message : 'Invalid document; no changes were applied.'); }
    const receipt = describeDocChange(tx.baseDoc, normalized);
    const plan = proj.implementationPlan;
    const row = planBeatN != null ? plan?.beats.find((beat) => beat.n === planBeatN) : undefined;
    const target = row ? (row.beatId ? normalized.beats.find((beat) => beat.id === row.beatId) : undefined) ?? normalized.beats.find((beat) => beat.id === `beat-${row.n}`) ?? normalized.beats[row.n - 1] : undefined;
    const alreadyLinked = Boolean(row && target && row.status === 'done' && row.beatId === target.id);
    const bind = Boolean(row && target?.layers.length && !alreadyLinked);
    if (receipt.status === 'no-op' && !bind) { get().cancelAgentStageStream(transactionId); set({ agentLastReceipt: receipt }); return receipt; }
    if (bind && receipt.status === 'no-op') { receipt.status = 'committed'; receipt.message = `Beat ${row!.n} is already on the canvas; its plan link was repaired.`; }
    if ((receipt.status === 'pending-confirmation' || requireConfirmation) && !confirmed) {
      receipt.status = 'pending-confirmation';
      if (requireConfirmation) receipt.message = 'Preview ready — not applied yet. Confirm before applying it.';
      set({ agentStageTransaction: { ...tx, pending: { action: actionName, summary, doc: normalized, ...(planBeatN !== undefined ? { planBeatN } : {}) } }, agentPreviewDoc: normalized, agentLastReceipt: receipt });
      return receipt;
    }
    const qa = lintMotionDoc(normalized);
    const now = Date.now();
    const reconciled = !bind && plan ? reconcilePlanWithDoc(plan, normalized, new Set(receipt.changedLayerIds)) : undefined;
    const implementationPlan = bind && plan && row && target ? advancePlanAfterCommit(plan, row.n, target.id).plan : reconciled?.changed ? reconciled.plan : plan;
    const updatedProject: ProjectRecord = {
      ...proj,
      updatedAt: now,
      doc: normalized,
      ...(implementationPlan ? { implementationPlan } : {}),
      opLog: [
        ...proj.opLog.slice(-99),
        {
          id: `op_${now}_${Math.random().toString(36).slice(2, 5)}`,
          at: now,
          source: 'agent',
          action: actionName,
          summary,
          qaScoreAfter: qa.score,
        },
      ],
    };
    const nextBeat =
      normalized.beats.find((b) => b.id === get().selectedBeatId) ?? normalized.beats[0] ?? null;
    set({
      activeProject: updatedProject,
      agentStageTransaction: null,
      agentPreviewDoc: null,
      agentLastReceipt: { ...receipt, status: 'committed', message: bind && !receipt.changedLayerIds.length ? receipt.message : `Applied ${receipt.changedLayerIds.length} layer change(s). Updated ${receipt.changedFields.join(', ')}.` },
      undoStack: [...get().undoStack, { doc: tx.baseDoc, changedBeatIds: changedBeatIdsBetween(tx.baseDoc, updatedProject.doc) }].slice(-MAX_UNDO_STEPS),
      redoStack: [],
      selectedBeatId: nextBeat?.id ?? null,
      selectedLayerId: null,
      selectedLayerIds: [],
      qaReport: qa,
    });
    void saveProject(updatedProject).then(() =>
      listProjects().then((list) => set({ projects: list }))
    );
    get().recordUIEvent(`doc_${actionName}`, { summary, qaScore: qa.score });
    // Phase 5.5: committed work advances the ledger (owner-approved beats keep their status).
    const changedBeatIds = normalized.beats.filter((beat) => JSON.stringify(beat) !== JSON.stringify(tx.baseDoc.beats.find((item) => item.id === beat.id))).map((beat) => beat.id);
    if (changedBeatIds.length) get().syncIntentAfterCommit(changedBeatIds, summary);
    return get().agentLastReceipt!;
  },

  appendRailMessage: (role, text) => {
    const proj = get().activeProject;
    if (!proj) return;
    const cleanText = redactSecrets(text);
    const updated: ProjectRecord = {
      ...proj,
      updatedAt: Date.now(),
      rail: [
        ...proj.rail.slice(-99),
        {
          id: `rail_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          at: Date.now(),
          role,
          text: cleanText,
        },
      ],
    };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  appendRailCard: (card) => {
    const proj = get().activeProject;
    const entryId = `rail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (!proj) return entryId;
    const updated: ProjectRecord = {
      ...proj,
      updatedAt: Date.now(),
      rail: [
        ...proj.rail.slice(-99),
        {
          id: entryId,
          at: Date.now(),
          role: card.role ?? 'agent',
          text: redactSecrets(card.text),
          openUiCode: card.openUiCode ? redactSecrets(card.openUiCode) : undefined,
          cardKind: card.cardKind,
          cardState: card.cardState,
          contextPayload: card.contextPayload ? redactSecrets(card.contextPayload) : undefined,
        },
      ],
    };
    set({ activeProject: updated });
    void saveProject(updated);
    return entryId;
  },

  updateRailCard: (entryId, patch) => {
    const proj = get().activeProject;
    if (!proj || !proj.rail.some((entry) => entry.id === entryId)) return;
    const updated: ProjectRecord = {
      ...proj,
      updatedAt: Date.now(),
      rail: proj.rail.map((entry) =>
        entry.id !== entryId
          ? entry
          : {
              ...entry,
              ...(patch.text !== undefined ? { text: redactSecrets(patch.text) } : {}),
              ...(patch.openUiCode !== undefined
                ? { openUiCode: redactSecrets(patch.openUiCode) }
                : {}),
              ...(patch.cardKind !== undefined ? { cardKind: patch.cardKind } : {}),
              ...(patch.cardState !== undefined ? { cardState: patch.cardState } : {}),
            }
      ),
    };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  setProjectBlueprint: (blueprint) => {
    const proj = get().activeProject;
    if (!proj) return;
    // Phase 5.5: an approved plan becomes durable intent — goal + decision in the ledger.
    let intentLedger = ensureIntentLedger(proj.intentLedger);
    if (blueprint.approved) {
      const summary = redactSecrets(blueprint.shotsSummary);
      intentLedger = {
        ...intentLedger,
        goal: intentLedger.goal || summary.slice(0, 500),
        decisions: [...intentLedger.decisions, { id: `dec_${Date.now().toString(36)}`, summary: `Plan approved: ${summary.slice(0, 200)}`, at: Date.now() }].slice(-50),
        updatedAt: Date.now(),
      };
    }
    const updated: ProjectRecord = {
      ...proj,
      updatedAt: Date.now(),
      intentLedger,
      creativeBrief: blueprint.approved && !proj.creativeBrief && boundDraftCreativeBrief ? boundDraftCreativeBrief(proj.doc, blueprint.shotsSummary, proj.id) : proj.creativeBrief,
      blueprint: {
        shotsSummary: redactSecrets(blueprint.shotsSummary),
        approved: blueprint.approved,
        updatedAt: Date.now(),
      },
    };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  updateIntentLedger: (patch) => {
    const proj = get().activeProject;
    if (!proj) return;
    const ledger = ensureIntentLedger(proj.intentLedger);
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), intentLedger: { ...ledger, ...patch, updatedAt: Date.now() } };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  setProjectAspectRatio: (aspect) => {
    const proj = get().activeProject;
    if (!proj || proj.doc.format.aspectRatio === aspect) return false;
    get().mutateDoc('set_project_aspect_ratio', 'Orientation set to ' + aspect + ' in Plan', (doc) => transformDocAspectRatio(doc, aspect));
    return true;
  },

  setProjectStudioMode: (mode, opts) => {
    const proj = get().activeProject;
    if (!proj) return;
    const updated: ProjectRecord = { ...proj, studioMode: mode, updatedAt: Date.now() };
    // Persist-only by default: external callers saving the per-project mode
    // must not yank the owner's screen. Only explicit UI initiators
    // (rail/bottom-bar/shell) pass requestUi to raise the transient request
    // the StudioEditor shell consumes for the real mode switch.
    set(opts?.requestUi ? { activeProject: updated, studioModeRequest: mode } : { activeProject: updated });
    void saveProject(updated);
  },

  setBeatProgress: (beatId, status, note) => {
    const proj = get().activeProject;
    if (!proj) return;
    const ledger = ensureIntentLedger(proj.intentLedger);
    const existing = ledger.beats.find((entry) => entry.beatId === beatId);
    const beats = existing
      ? ledger.beats.map((entry) => (entry.beatId === beatId ? { ...entry, status, note: note ?? entry.note } : entry))
      : [...ledger.beats, { beatId, status, note: note ?? '' }];
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), intentLedger: { ...ledger, beats, updatedAt: Date.now() } };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  recordIntentDecision: (summary, rejected) => {
    const proj = get().activeProject;
    if (!proj) return;
    const ledger = ensureIntentLedger(proj.intentLedger);
    const decisions = [...ledger.decisions, { id: `dec_${Date.now().toString(36)}`, summary: summary.slice(0, 400), ...(rejected ? { rejected: rejected.slice(0, 400) } : {}), at: Date.now() }].slice(-50);
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), intentLedger: { ...ledger, decisions, updatedAt: Date.now() } };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  syncIntentAfterCommit: (changedBeatIds, note) => {
    const proj = get().activeProject;
    if (!proj || !changedBeatIds.length) return;
    const ledger = ensureIntentLedger(proj.intentLedger);
    const beats = [...ledger.beats];
    for (const beatId of changedBeatIds) {
      // H10: attribute per beat — a shared commit summary ("Plan beat 5: …")
      // stamped on every changed beat made beats 3/4/5 all read "Plan beat 5".
      const docBeat = proj.doc.beats.find((b) => b.id === beatId);
      const plan = proj.implementationPlan;
      const summaryN = changedBeatIds.length === 1 ? /\bPlan beat (\d+)\b/i.exec(note)?.[1] : undefined;
      const planBeat = plan?.beats.find((entry) => entry.beatId === beatId) ?? (summaryN ? plan?.beats.find((entry) => entry.n === Number(summaryN)) : undefined) ?? (changedBeatIds.length === 1 ? plan?.beats.find((entry) => entry.status === 'building') : undefined) ?? (docBeat ? plan?.beats[proj.doc.beats.findIndex((entry) => entry.id === beatId)] : undefined);
      const noteForBeat = note.replace(/\bPlan beat (\d+)\s*:\s*/i, (match, value: string) => changedBeatIds.length === 1 && (!planBeat || planBeat.n === Number(value)) ? match : '');
      const beatNote = docBeat ? `${planBeat ? `Plan beat ${planBeat.n} · ` : ''}${docBeat.displayName || docBeat.role}: ${docBeat.layers.length} layer(s) committed (${noteForBeat.slice(0, 160)})` : noteForBeat;
      const idx = beats.findIndex((entry) => entry.beatId === beatId);
      if (idx >= 0) {
        if (beats[idx].status !== 'owner-approved') beats[idx] = { ...beats[idx], status: 'done', note: beatNote.slice(0, 300) };
      } else beats.push({ beatId, status: 'done', note: beatNote.slice(0, 300) });
    }
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), intentLedger: { ...ledger, beats, updatedAt: Date.now() } };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  setCreativeBrief: (brief) => {
    const proj = get().activeProject;
    if (!proj) return;
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), creativeBrief: { ...brief, updatedAt: Date.now() } };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  setImplementationPlan: (plan, event) => {
    const proj = get().activeProject;
    if (!proj) return;
    const now = Date.now();
    const updated: ProjectRecord = {
      ...proj,
      updatedAt: now,
      ...(plan?.threeDMode && plan.threeDMode !== proj.doc.threeDMode ? { doc: { ...proj.doc, threeDMode: plan.threeDMode } } : {}),
      implementationPlan: plan ? { ...normalizeImplementationPlanBeatNumbers(plan), ...(proj.doc.threeDMode && !plan.threeDMode ? { threeDMode: proj.doc.threeDMode } : {}), updatedAt: now } : undefined,
      ...(event
        ? {
            opLog: [
              ...proj.opLog.slice(-99),
              { id: `op_${now}_${Math.random().toString(36).slice(2, 5)}`, at: now, source: event.source ?? 'agent', action: 'implementation_plan', summary: event.summary.slice(0, 300), qaScoreAfter: lintMotionDoc(proj.doc).score },
            ],
          }
        : {}),
    };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  // Transient activity readout: never persisted, never fakes a build.
  setAgentActivity: (activity) => {
    if (!activity) { set({ agentActivity: { kind: 'idle' } }); return; }
    const previous = get().agentActivity;
    const sameBeat = previous.kind === activity.kind && previous.beatN === activity.beatN && previous.beatM === activity.beatM;
    const startedAt = activity.startedAt ?? (sameBeat ? previous.startedAt : undefined) ?? Date.now();
    if (sameBeat && previous.phase === activity.phase && previous.label === activity.label && previous.detail === activity.detail) return;
    set({ agentActivity: { ...activity, startedAt, updatedAt: Date.now() } });
  },

  // Phase 2 build-loop requests: transient flags only. Nothing here drives or
  // fakes agentActivity — the Phase 3 driver consumes these and reports back.
  setBuildPauseRequested: (requested) => {
    set({ buildPauseRequested: requested });
  },

  setBuildRetryRequestedBeatN: (beatN) => {
    set({ buildRetryRequestedBeatN: beatN });
  },

  setQuotaBuildMode: (mode) => {
    set({ quotaBuildMode: mode });
  },

  setQuotaBatchTurbo: (enabled) => {
    set({ quotaBatchTurbo: enabled });
  },

  setVisionCriticEnabled: (enabled) => {
    set({ visionCriticEnabled: enabled });
  },

  setLookDevFirst: (enabled) => {
    set({ lookDevFirst: enabled });
  },

  setLookDev: (patch) => {
    set({ lookDev: { ...get().lookDev, ...patch } });
  },

  setModelRoles: (roles) => {
    set({ modelRoles: roles });
  },

  setSecondaryProviderId: (providerId) => {
    set({ secondaryProviderId: providerId });
  },

  // Resume/stop/mode requests: transient only, never in the project record.
  setAgreementsOpen: (open) => {
    set({ agreementsOpen: open });
  },

  setBrandEditorOpen: (open) => {
    set({ brandEditorOpen: open });
  },

  setResumeRequestedAt: (at) => {
    set({ resumeRequestedAt: at });
  },

  setStopRequestedAt: (at) => {
    set({ stopRequestedAt: at });
  },

  setStudioModeRequest: (mode) => {
    set({ studioModeRequest: mode });
  },

  queuePlanConcern: (concern) => {
    const proj = get().activeProject;
    if (!proj) return;
    const entry: PendingPlanConcern = {
      id: `concern_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      text: concern.text.slice(0, 500),
      category: concern.category,
      ...(concern.beatN != null ? { beatN: concern.beatN } : {}),
      at: Date.now(),
    };
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), pendingPlanConcerns: [...(proj.pendingPlanConcerns ?? []), entry].slice(-64) };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  clearPlanConcerns: () => {
    const proj = get().activeProject;
    if (!proj || !(proj.pendingPlanConcerns?.length)) return;
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), pendingPlanConcerns: [] };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  // Phase 3: clear ONLY the drained (consumed) concerns; cat4 holds stay queued.
  clearPlanConcernsByIds: (ids) => {
    const proj = get().activeProject;
    if (!proj || !(proj.pendingPlanConcerns?.length)) return;
    const remaining = proj.pendingPlanConcerns.filter((concern) => !concern.id || !ids.includes(concern.id));
    if (remaining.length === proj.pendingPlanConcerns.length) return;
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), pendingPlanConcerns: remaining };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  setLastStopReason: (reason) => {
    const proj = get().activeProject;
    if (!proj) return;
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), lastStopReason: reason.slice(0, 500) };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  clearLastStopReason: () => {
    const proj = get().activeProject;
    if (!proj || proj.lastStopReason == null) return;
    const updated: ProjectRecord = { ...proj, updatedAt: Date.now(), lastStopReason: null };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  // No-switch law (owner directive 2026-12-02): there is deliberately no
  // provider failover action. The app never changes the owner's provider or
  // model on its own; a failed turn stops and the owner decides what happens
  // next (retry the same model, or pick another provider themselves).

  recordUIEvent: (event, detail) => {
    const route = typeof window !== 'undefined' ? window.location.pathname : '/';
    const entry: UIInteractionEvent = redactSecrets({
      at: Date.now(),
      projectId: typeof detail?.projectId === 'string' ? detail.projectId : get().activeProject?.id,
      route,
      event,
      detail,
    });
    set((state) => ({
      uiInteractionLog: [...state.uiInteractionLog.slice(-199), entry],
    }));
  },

  setProjectAssetLibrary: (library) => {
    const proj = get().activeProject;
    if (!proj) return;
    const updated = { ...proj, assetLibrary: library };
    set({ activeProject: updated });
    void saveProject(updated).then((saved) => {
      set((state) => ({
        projects: [saved, ...state.projects.filter((p) => p.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt),
      }));
    });
  },

  recordAIFlight: (entry, projectId) => {
    const proj = get().activeProject;
    const cleanEntry = redactSecrets(entry);
    if (projectId && proj?.id !== projectId) { void appendProjectFlight(projectId, cleanEntry).catch(() => undefined); return; }
    if (!proj) return;
    const updated: ProjectRecord = {
      ...proj,
      updatedAt: Date.now(),
      aiFlightLog: [...proj.aiFlightLog.slice(-49), cleanEntry],
    };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  recordRenderDiagnostic: (entry) => {
    const cleanEntry = redactSecrets({ ...entry, projectId: entry.projectId ?? get().activeProject?.id });
    set((state) => ({
      renderDiagnostics: [...state.renderDiagnostics.slice(-29), cleanEntry],
    }));
  },
}));

/**
 * Release-benchmark hook (e2e/benchmarks.spec.ts): with `?bench=1` the store is
 * exposed on window so benchmarks can measure open/playback on a *production*
 * build, where the dev-only module URL trick cannot resolve the store module.
 * Inert without the query param.
 */
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('bench')) {
  (window as unknown as { __m2mBenchStore: typeof useStudioStore }).__m2mBenchStore = useStudioStore;
}
