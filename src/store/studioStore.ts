import { create } from 'zustand';
import { createBlankProjectRecord, createStarterProjectRecord } from '../data/starterProjects';
import { applyThemeVariables, type ThemeMode } from '../design/m2mTokens';
import { computeBeatReadTimeFloorSec, lintMotionDoc, type QAReport } from '../ops/lintMotionDoc';
import { deleteProject, duplicateProject, getProject, listProjects, saveProject } from '../persist/db';
import { redactSecrets } from '../persist/redactSecrets';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';
import {
  AI_PROVIDER_PRESETS,
  motionDocSchema,
  normalizeMotionDoc,
  resolvePixelDimensions,
  stageLayerSchema,
  type AIFlightEntry,
  type AspectRatio,
  type BeatNode,
  type DiscoveredModel,
  type MotionDoc,
  type ProjectRecord,
  type RenderDiagnosticEntry,
  type StageLayer,
  type UIInteractionEvent,
} from '../types/motionDoc';

const MAX_UNDO_STEPS = 50;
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
  brandChoice?: 'defaultM2' | 'inheritGlobal' | 'customProject';
  customBrand?: {
    name?: string;
    accent: string;
    secondary: string;
    customLogoDataUrl?: string;
  };
}

export type BrandModalState =
  | null
  | { mode: 'globalSettings' }
  | { mode: 'newBlank' }
  | { mode: 'claimTemplate'; templateId: string };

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
  providerId: string;
  baseUrl: string;
  model: string;
  rememberKeyLocally: boolean;
  apiKey: string;
}

export interface ByokProviderProfile extends ByokConfig {
  discoveredModels: DiscoveredModel[];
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
        discoveredModels: DiscoveredModel[];
      }
    > = {};
    const localSecrets: Record<string, string> = {};
    const sessionSecrets: Record<string, string> = {};

    for (const [pid, prof] of Object.entries(profiles)) {
      metaOut[pid] = {
        baseUrl: prof.baseUrl,
        model: prof.model,
        rememberKeyLocally: prof.rememberKeyLocally,
        discoveredModels: prof.discoveredModels.slice(0, 300),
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
          discoveredModels: DiscoveredModel[];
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
          rememberKeyLocally: remember,
          apiKey: isolatedKey,
          discoveredModels: Array.isArray(m.discoveredModels) ? m.discoveredModels : [],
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
  const hScale = Math.max(0.45, Math.min(2.8, layer.heightScale ?? 1));
  const scale = Math.max(0.3, Math.min(3.2, layer.scale ?? 1));

  let heightMu = 12;

  if (layer.kind === 'text') {
    const rawText = (layer.text || 'Text').replace(/[*~]/g, '');
    const explicitLines = rawText.split('/');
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
  activeProject: ProjectRecord | null;
  selectedBeatId: string | null;
  selectedLayerId: string | null;
  selectedLayerIds: string[];
  isMultiSelectMode: boolean;
  editingLayerId: string | null;
  dragStartDocSnapshot: MotionDoc | null;

  undoStack: MotionDoc[];
  redoStack: MotionDoc[];
  qaReport: QAReport | null;

  // Transport & stage HUD
  isPlaying: boolean;
  currentTimeSec: number;
  motionPreview: MotionPreviewWindow | null;
  safeZoneOverlay: 'none' | 'reels' | 'grid';
  isOrbitMode: boolean;

  // Desktop rails + Mobile pocket studio sheet state
  desktopLeftTab: 'add' | 'director';
  inspectorTab: 'properties' | 'look' | 'camera' | 'format';
  mobileActiveTab: 'add' | 'properties' | 'beats' | 'director' | 'look' | 'camera' | 'format';
  mobileSheetSnap: 'peek' | 'half' | 'full';

  // Modals & Global Brand Profile
  isProviderModalOpen: boolean;
  isExportModalOpen: boolean;
  brandModalState: BrandModalState;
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
  setBrandModalState: (state: BrandModalState) => void;
  updateGlobalBrand: (patch: Partial<GlobalBrandProfile>) => void;
  resetGlobalBrandToM2: () => void;
  setProjectAspectRatio: (aspect: AspectRatio, source?: 'user' | 'agent') => void;

  hydrateProjects: () => Promise<void>;
  openProject: (id: string) => Promise<boolean>;
  createBlankProject: (opts?: ProjectCreationOptions) => Promise<ProjectRecord>;
  createNewProject: (templateId?: string, opts?: ProjectCreationOptions) => Promise<ProjectRecord>;
  claimOrOpenTemplate: (templateId: string, opts?: ProjectCreationOptions) => Promise<ProjectRecord>;
  duplicateProjectById: (id: string) => Promise<ProjectRecord | null>;
  deleteProjectById: (id: string) => Promise<void>;
  importProjectRecord: (record: ProjectRecord) => Promise<ProjectRecord>;

  selectBeat: (beatId: string) => void;
  selectLayer: (layerId: string | null, opts?: { additive?: boolean }) => void;
  selectAllSceneLayers: () => void;
  centralizeSelectedLayers: () => void;
  setEditingLayerId: (layerId: string | null) => void;

  mutateDoc: (
    actionName: string,
    summary: string,
    updater: (draft: MotionDoc) => MotionDoc,
    source?: 'user' | 'agent' | 'system'
  ) => void;

  // Freeform Layer CRUD & Direct Stage Dragging
  addLayerToSelectedBeat: (layerInit: Partial<StageLayer> & { kind: StageLayer['kind'] }) => StageLayer | null;
  updateSelectedLayer: (summary: string, patch: Partial<StageLayer>) => void;
  beginLayerDrag: () => void;
  updateLayerLive: (beatId: string, layerId: string, patch: Partial<StageLayer>) => void;
  updateLayersLive: (beatId: string, patchesById: Record<string, Partial<StageLayer>>) => void;
  commitLayerDrag: (summary: string) => void;
  duplicateSelectedLayer: () => void;
  deleteSelectedLayer: () => void;
  reorderSelectedLayer: (dir: 'forward' | 'backward') => void;

  // Beat CRUD
  addBeatAfterSelected: () => void;
  duplicateSelectedBeat: () => void;
  deleteSelectedBeat: () => void;
  moveSelectedBeat: (direction: -1 | 1) => void;
  autoFixReadTimeFloors: () => void;
  undo: () => void;
  redo: () => void;

  // Transport
  setPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  seekTo: (timeSec: number) => void;
  stepPlayback: (deltaSec: number) => void;
  triggerMotionPreview: (
    mode: 'layerEntrance' | 'layerExit' | 'beatEntrance' | 'beatTransition',
    targetLayerId?: string
  ) => void;
  clearMotionPreview: () => void;
  applyBeatChoreographyStagger: (
    mode: 'simultaneous' | 'staggerCascade' | 'sequentialHold',
    stepSec?: number
  ) => void;
  setSafeZoneOverlay: (mode: 'none' | 'reels' | 'grid') => void;

  // Tabs & Modals
  setDesktopLeftTab: (tab: 'add' | 'director') => void;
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
  beginAgentStageStream: () => void;
  updateAgentStageStreamLive: (nextDoc: MotionDoc) => void;
  commitAgentStageStream: (actionName: string, summary: string, finalDoc: MotionDoc) => void;
  appendRailMessage: (role: 'user' | 'agent' | 'system', text: string) => void;
  appendRailCard: (card: {
    role?: 'user' | 'agent' | 'system';
    text: string;
    openUiCode?: string;
    cardKind?: 'storyboard' | 'direction' | 'clarify' | 'qa_report' | 'info';
    cardState?: 'pending' | 'approved' | 'notes_requested' | 'completed';
  }) => string;
  updateRailCard: (
    entryId: string,
    patch: Partial<{
      text: string;
      openUiCode: string;
      cardKind: 'storyboard' | 'direction' | 'clarify' | 'qa_report' | 'info';
      cardState: 'pending' | 'approved' | 'notes_requested' | 'completed';
    }>
  ) => void;
  setProjectBlueprint: (blueprint: { shotsSummary: string; approved: boolean }) => void;
  recordUIEvent: (event: string, detail?: Record<string, unknown>) => void;
  recordAIFlight: (entry: AIFlightEntry) => void;
  recordRenderDiagnostic: (entry: RenderDiagnosticEntry) => void;
}

const initialByokState = loadInitialByokState();

export const useStudioStore = create<StudioState>((set, get) => ({
  theme: loadInitialTheme(),
  projects: [],
  activeProject: null,
  selectedBeatId: null,
  selectedLayerId: null,
  selectedLayerIds: [],
  isMultiSelectMode: false,
  editingLayerId: null,
  dragStartDocSnapshot: null,

  undoStack: [],
  redoStack: [],
  qaReport: null,

  isPlaying: false,
  currentTimeSec: 0,
  safeZoneOverlay: 'none',
  isOrbitMode: false,

  desktopLeftTab: 'add',
  inspectorTab: 'properties',
  mobileActiveTab: 'beats',
  mobileSheetSnap: 'half',

  isProviderModalOpen: false,
  isExportModalOpen: false,
  brandModalState: null,
  globalBrand: loadGlobalBrand(),
  motionPreview: null,

  byok: initialByokState.byok,
  byokProfiles: initialByokState.byokProfiles,
  uiInteractionLog: [],
  renderDiagnostics: [],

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

  setBrandModalState: (state) => {
    set({ brandModalState: state });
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

  setProjectAspectRatio: (aspect, source = 'user') => {
    const proj = get().activeProject;
    if (!proj) return;
    get().mutateDoc(
      'switch_aspect_ratio',
      `Switched canvas aspect ratio to ${aspect}`,
      (draft) => {
        const isWideTarget =
          aspect === '16:9' || aspect === '4:3' || aspect === '5:4';
        const isPortraitTarget = aspect === '9:16' || aspect === '4:5';
        const isSquareTarget = aspect === '1:1';

        return {
          ...draft,
          format: { ...draft.format, aspectRatio: aspect },
          beats: draft.beats.map((b, beatIdx) => {
            const isFinalCta = beatIdx === draft.beats.length - 1 && b.role === 'cta';
            if (isFinalCta || b.layers.length <= 1) {
              return {
                ...b,
                layers: b.layers.map((l) => ({
                  ...l,
                  x: Math.max(18, Math.min(82, l.x)),
                  y: Math.max(16, Math.min(84, l.y)),
                  widthPct: isPortraitTarget
                    ? Math.min(86, Math.max(l.widthPct, l.kind === 'text' ? 76 : l.widthPct))
                    : Math.min(78, l.widthPct),
                })),
              };
            }

            const indexed = b.layers.map((l, idx) => ({ l, idx }));
            const textItems = indexed
              .filter(({ l }) => l.kind === 'text')
              .sort((a, c) => a.l.y - c.l.y || a.idx - c.idx);
            const visualItems = indexed
              .filter(({ l }) => l.kind !== 'text' && l.kind !== 'shape')
              .sort((a, c) => a.l.y - c.l.y || a.l.x - c.l.x || a.idx - c.idx);
            const shapeItems = indexed.filter(({ l }) => l.kind === 'shape');

            // ─── TARGET A: WIDESCREEN (16:9, 4:3, 5:4) ────────────────────────
            if (isWideTarget) {
              const patchedById = new Map<string, StageLayer>();

              // 1) 1-2 Text Layers + 1 Visual/Widget/3D/Metric -> 2-Column Editorial Split!
              if (textItems.length >= 1 && textItems.length <= 2 && visualItems.length === 1) {
                if (textItems.length === 1) {
                  const t0 = textItems[0].l;
                  patchedById.set(t0.id, {
                    ...t0,
                    x: 30,
                    y: 48,
                    widthPct: 40,
                    align: 'left',
                    fontSizeMu: Math.min(t0.fontSizeMu, 6.2),
                  });
                } else {
                  const head = textItems[0].l;
                  const sub = textItems[1].l;
                  patchedById.set(head.id, {
                    ...head,
                    x: 28,
                    y: 35,
                    widthPct: 40,
                    align: 'left',
                    fontSizeMu: Math.min(head.fontSizeMu, 5.8),
                  });
                  patchedById.set(sub.id, {
                    ...sub,
                    x: 28,
                    y: 63,
                    widthPct: 40,
                    align: 'left',
                    fontSizeMu: Math.min(sub.fontSizeMu, 2.45),
                  });
                }

                const vis = visualItems[0].l;
                patchedById.set(vis.id, {
                  ...vis,
                  x: 74,
                  y: 50,
                  widthPct: vis.kind === 'model3d' ? 38 : 41,
                  heightScale: vis.kind === 'widget' ? Math.min(vis.heightScale || 1, 0.94) : vis.heightScale,
                });

                shapeItems.forEach(({ l }) =>
                  patchedById.set(l.id, { ...l, x: 28, y: 78, widthPct: Math.min(34, l.widthPct) })
                );

                return {
                  ...b,
                  layers: b.layers.map((l) => patchedById.get(l.id) ?? l),
                };
              }

              // 2) 0-2 Text Layers + 2 Visuals/Widgets (e.g. Beat 5: Headline + Subtitle + LockSecurity + SparklineTrend!)
              //    -> Clean Top Copy Header + Side-by-Side 2-Up Card Row!
              if (textItems.length <= 2 && visualItems.length === 2) {
                if (textItems.length === 1) {
                  const t0 = textItems[0].l;
                  patchedById.set(t0.id, {
                    ...t0,
                    x: 50,
                    y: 20,
                    widthPct: 82,
                    align: 'center',
                    fontSizeMu: Math.min(t0.fontSizeMu, 5.4),
                  });
                } else if (textItems.length === 2) {
                  const head = textItems[0].l;
                  const sub = textItems[1].l;
                  patchedById.set(head.id, {
                    ...head,
                    x: 50,
                    y: 17,
                    widthPct: 82,
                    align: 'center',
                    fontSizeMu: Math.min(head.fontSizeMu, 5.1),
                  });
                  patchedById.set(sub.id, {
                    ...sub,
                    x: 50,
                    y: 32,
                    widthPct: 76,
                    align: 'center',
                    fontSizeMu: Math.min(sub.fontSizeMu, 2.25),
                  });
                }

                const cardY = textItems.length === 0 ? 50 : textItems.length === 1 ? 61 : 67;
                const v0 = visualItems[0].l;
                const v1 = visualItems[1].l;
                patchedById.set(v0.id, {
                  ...v0,
                  x: 27,
                  y: cardY,
                  widthPct: 40,
                  heightScale: v0.kind === 'widget' ? Math.min(v0.heightScale || 1, 0.88) : v0.heightScale,
                });
                patchedById.set(v1.id, {
                  ...v1,
                  x: 73,
                  y: cardY,
                  widthPct: 40,
                  heightScale: v1.kind === 'widget' ? Math.min(v1.heightScale || 1, 0.88) : v1.heightScale,
                });

                return {
                  ...b,
                  layers: b.layers.map((l) => patchedById.get(l.id) ?? l),
                };
              }

              // 3) 3 or 4+ Visuals/Widgets -> Widescreen 3-Column Row or 2x2 Bento Card Grid!
              if (visualItems.length >= 3) {
                const hasText = textItems.length > 0;
                if (hasText) {
                  const head = textItems[0].l;
                  patchedById.set(head.id, {
                    ...head,
                    x: 50,
                    y: 14,
                    widthPct: 84,
                    align: 'center',
                    fontSizeMu: Math.min(head.fontSizeMu, 4.6),
                  });
                  textItems.slice(1).forEach(({ l }, ti) => {
                    patchedById.set(l.id, {
                      ...l,
                      x: 50,
                      y: 25 + ti * 8,
                      widthPct: 76,
                      align: 'center',
                      fontSizeMu: Math.min(l.fontSizeMu, 2.15),
                    });
                  });
                }

                if (visualItems.length === 3) {
                  const rowY = hasText ? 63 : 50;
                  const xs = [19, 50, 81];
                  visualItems.forEach(({ l }, vi) => {
                    patchedById.set(l.id, {
                      ...l,
                      x: xs[vi],
                      y: rowY,
                      widthPct: 27,
                      heightScale: l.kind === 'widget' ? Math.min(l.heightScale || 1, 0.86) : l.heightScale,
                    });
                  });
                } else {
                  const topRowY = hasText ? 46 : 31;
                  const botRowY = hasText ? 79 : 71;
                  visualItems.forEach(({ l }, vi) => {
                    const col = vi % 2;
                    const row = Math.floor(vi / 2);
                    patchedById.set(l.id, {
                      ...l,
                      x: col === 0 ? 28 : 72,
                      y: row === 0 ? topRowY : botRowY,
                      widthPct: 39,
                      heightScale: l.kind === 'widget' ? Math.min(l.heightScale || 1, 0.8) : l.heightScale,
                    });
                  });
                }

                return {
                  ...b,
                  layers: b.layers.map((l) => patchedById.get(l.id) ?? l),
                };
              }
            }

            // ─── TARGET B: SQUARE (1:1) WITH 2 CARDS ──────────────────────────
            if (isSquareTarget && visualItems.length === 2 && textItems.length <= 2) {
              const patchedById = new Map<string, StageLayer>();
              if (textItems[0]) {
                patchedById.set(textItems[0].l.id, {
                  ...textItems[0].l,
                  x: 50,
                  y: 19,
                  widthPct: 84,
                  align: 'center',
                  fontSizeMu: Math.min(textItems[0].l.fontSizeMu, 5.6),
                });
              }
              if (textItems[1]) {
                patchedById.set(textItems[1].l.id, {
                  ...textItems[1].l,
                  x: 50,
                  y: 35,
                  widthPct: 80,
                  align: 'center',
                  fontSizeMu: Math.min(textItems[1].l.fontSizeMu, 2.35),
                });
              }
              const rowY = textItems.length >= 2 ? 67 : 58;
              patchedById.set(visualItems[0].l.id, {
                ...visualItems[0].l,
                x: 27,
                y: rowY,
                widthPct: 41,
              });
              patchedById.set(visualItems[1].l.id, {
                ...visualItems[1].l,
                x: 73,
                y: rowY,
                widthPct: 41,
              });
              return {
                ...b,
                layers: b.layers.map((l) => patchedById.get(l.id) ?? l),
              };
            }

            // ─── TARGET C: PORTRAIT (9:16, 4:5) OR GENERAL STACK REFLOW ───────
            if (isPortraitTarget) {
              const ordered = [...textItems, ...visualItems, ...shapeItems].map(({ l }) => ({
                ...l,
                x: 50,
                widthPct:
                  l.kind === 'model3d'
                    ? 58
                    : l.kind === 'shape'
                    ? Math.min(44, l.widthPct)
                    : 82,
                ...(l.kind === 'text' || l.kind === 'metric' ? { align: 'center' as const } : {}),
              }));

              const rawHs = ordered.map((l) => estimateLayerVisualHeightPct(l, aspect));
              const n = ordered.length;
              const sumRawH = rawHs.reduce((a, c) => a + c, 0);
              const maxSpan = 80;
              const minGap = 3.2;
              const avail = Math.max(28, maxSpan - minGap * Math.max(0, n - 1));
              const fit = sumRawH > avail ? Math.max(0.68, avail / sumRawH) : 1;
              const fittedHs = rawHs.map((h) => h * fit);
              const sumFit = fittedHs.reduce((a, c) => a + c, 0);
              const gap = Math.min(5.2, Math.max(minGap, (maxSpan - sumFit) / Math.max(1, n - 1)));
              const totalSpan = sumFit + gap * Math.max(0, n - 1);
              let cursorTop = Math.max(10, 50 - totalSpan / 2);

              const byId = new Map<string, StageLayer>();
              ordered.forEach((l, k) => {
                const h = fittedHs[k];
                const cy = Number(Math.max(11, Math.min(89, cursorTop + h / 2)).toFixed(1));
                cursorTop += h + gap;
                byId.set(l.id, {
                  ...l,
                  y: cy,
                  ...(fit < 0.98 && l.kind === 'widget'
                    ? { heightScale: Number((Math.max(0.76, (l.heightScale || 1) * fit)).toFixed(2)) }
                    : {}),
                });
              });

              return {
                ...b,
                layers: b.layers.map((l) => byId.get(l.id) ?? l),
              };
            }

            return {
              ...b,
              layers: b.layers.map((l) => {
                const safeX = Math.max(18, Math.min(82, l.x));
                const safeY = Math.max(16, Math.min(84, l.y));
                const safeW = Math.min(78, l.widthPct);
                return { ...l, x: safeX, y: safeY, widthPct: safeW };
              }),
            };
          }),
        };
      },
      source
    );
  },

  hydrateProjects: async () => {
    const list = await listProjects();
    // Preserve saved project audio (whether enabled via Inspector OR AI Co-Director!)
    set({ projects: list });
  },

  openProject: async (id) => {
    let proj = await getProject(id);
    if (!proj) {
      const list = await listProjects();
      proj = list.find((p) => p.id === id) ?? null;
    }
    if (!proj) return false;

    const normalizedDoc = normalizeMotionDoc(proj.doc);
    const normalized: ProjectRecord = { ...proj, doc: normalizedDoc };
    const firstBeat = normalized.doc.beats[0];
    const qa = lintMotionDoc(normalized.doc);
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
      isPlaying: false,
    });
    get().recordUIEvent('open_project', { projectId: normalized.id, title: normalized.doc.title });
    return true;
  },

  createBlankProject: async (opts) => {
    const record = createBlankProjectRecord();
    const gb = get().globalBrand;
    const choice = opts?.brandChoice ?? 'defaultM2';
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

    record.doc = {
      ...record.doc,
      title: opts?.title?.trim() || record.doc.title,
      format: {
        ...record.doc.format,
        aspectRatio: opts?.aspectRatio ?? record.doc.format.aspectRatio,
      },
      brandKit: {
        ...record.doc.brandKit,
        name: chosenBrand.name,
        accent: chosenBrand.accent,
        secondary: chosenBrand.secondary,
        customLogoDataUrl: chosenBrand.customLogoDataUrl,
      },
    };

    const saved = await saveProject(record);
    const list = await listProjects();
    const qa = lintMotionDoc(saved.doc);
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
      isPlaying: false,
    });
    get().recordUIEvent('create_blank_project', {
      projectId: saved.id,
      aspectRatio: saved.doc.format.aspectRatio,
      brandChoice: choice,
    });
    return saved;
  },

  createNewProject: async (templateId, opts) => {
    if (!templateId || templateId === 'blank') {
      return get().createBlankProject(opts);
    }
    const record = createStarterProjectRecord(templateId);
    const gb = get().globalBrand;
    const choice = opts?.brandChoice ?? 'defaultM2';

    const chosenBrand =
      choice === 'customProject' && opts?.customBrand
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

    record.doc = {
      ...record.doc,
      title: opts?.title?.trim() || record.doc.title,
      format: {
        ...record.doc.format,
        aspectRatio: opts?.aspectRatio ?? record.doc.format.aspectRatio,
      },
      brandKit: {
        ...record.doc.brandKit,
        name: chosenBrand.name,
        accent: chosenBrand.accent,
        secondary: chosenBrand.secondary,
        customLogoDataUrl: chosenBrand.customLogoDataUrl,
      },
    };

    const saved = await saveProject(record);
    const list = await listProjects();
    const firstBeat = saved.doc.beats[0];
    const qa = lintMotionDoc(saved.doc);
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
      isPlaying: false,
    });
    get().recordUIEvent('create_template_project', { projectId: saved.id, templateId, brandChoice: choice });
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

  deleteProjectById: async (id) => {
    await deleteProject(id);
    const list = await listProjects();
    const current = get().activeProject;
    set({
      projects: list,
      activeProject: current?.id === id ? list[0] ?? null : current,
    });
    get().recordUIEvent('delete_project', { projectId: id });
  },

  importProjectRecord: async (record) => {
    const sanitizedRecord: ProjectRecord = {
      ...record,
      doc: normalizeMotionDoc(motionDocSchema.parse(record.doc)),
    };
    const saved = await saveProject(sanitizedRecord);
    const list = await listProjects();
    const firstBeat = saved.doc.beats[0];
    const qa = lintMotionDoc(saved.doc);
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
      isPlaying: false,
    });
    get().recordUIEvent('import_project_json', { projectId: saved.id, title: saved.doc.title });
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
    });
    get().recordUIEvent('select_beat', { beatId });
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
          inspectorTab: nextPrimary ? 'properties' : state.inspectorTab,
          mobileActiveTab: nextPrimary ? 'properties' : state.mobileActiveTab,
        };
      }

      return {
        selectedLayerId: layerId,
        selectedLayerIds: [layerId],
        editingLayerId: state.selectedLayerId === layerId ? state.editingLayerId : null,
        inspectorTab: 'properties',
        mobileActiveTab: 'properties',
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

  setEditingLayerId: (layerId) => {
    set({
      editingLayerId: layerId,
      selectedLayerId: layerId ?? get().selectedLayerId,
      selectedLayerIds: layerId ? [layerId] : get().selectedLayerIds,
      isPlaying: false,
    });
  },

  mutateDoc: (actionName, summary, updater, source = 'user') => {
    const proj = get().activeProject;
    if (!proj) return;

    const prevSnapshot: MotionDoc = JSON.parse(JSON.stringify(proj.doc));
    const draftClone: MotionDoc = JSON.parse(JSON.stringify(proj.doc));
    const nextDoc = normalizeMotionDoc(motionDocSchema.parse(updater(draftClone)));
    const qa = lintMotionDoc(nextDoc);

    const nextUndo = [...get().undoStack, prevSnapshot].slice(-MAX_UNDO_STEPS);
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

    void saveProject(updatedProject).then(() => listProjects().then((list) => set({ projects: list })));
    get().recordUIEvent(`doc_${actionName}`, { summary, qaScore: qa.score });
  },

  addLayerToSelectedBeat: (layerInit) => {
    const proj = get().activeProject;
    if (!proj) return null;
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
            assembly3d: 'FocusCoreDome' as const,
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

    const multiIds = get().selectedLayerIds;
    const applyToMulti =
      multiIds.length > 1 &&
      patch.text === undefined &&
      patch.name === undefined &&
      patch.id === undefined;
    const targetSet = new Set(applyToMulti ? multiIds : [layerId]);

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
      patch.exitDurationSec !== undefined
    ) {
      get().triggerMotionPreview('layerExit', layerId);
    } else if (
      patch.entrance !== undefined ||
      patch.easing !== undefined ||
      patch.entranceDurationSec !== undefined ||
      patch.delaySec !== undefined ||
      patch.loopMotion !== undefined ||
      patch.loopSpeed !== undefined
    ) {
      get().triggerMotionPreview('layerEntrance', layerId);
    }
  },

  beginLayerDrag: () => {
    const proj = get().activeProject;
    if (!proj) return;
    set({ dragStartDocSnapshot: JSON.parse(JSON.stringify(proj.doc)), isPlaying: false });
  },

  updateLayerLive: (beatId, layerId, patch) => {
    const proj = get().activeProject;
    if (!proj) return;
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
        doc: { ...proj.doc, beats: nextBeats },
      },
    });
  },

  updateLayersLive: (beatId, patchesById) => {
    const proj = get().activeProject;
    if (!proj) return;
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
        doc: { ...proj.doc, beats: nextBeats },
      },
    });
  },

  commitLayerDrag: (summary) => {
    const { dragStartDocSnapshot, activeProject } = get();
    if (!dragStartDocSnapshot || !activeProject) {
      set({ dragStartDocSnapshot: null });
      return;
    }
    const qa = lintMotionDoc(activeProject.doc);
    const nextUndo = [...get().undoStack, dragStartDocSnapshot].slice(-MAX_UNDO_STEPS);
    const now = Date.now();
    const updated: ProjectRecord = {
      ...activeProject,
      updatedAt: now,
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
    void saveProject(updated).then(() => listProjects().then((list) => set({ projects: list })));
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
    if (sources.length === 0) return;

    const nowTag = Date.now().toString(36);
    const copies = sources.map((src, i) =>
      stageLayerSchema.parse({
        ...JSON.parse(JSON.stringify(src)),
        id: `lyr_${nowTag}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        name: `${src.name} Copy`,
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
    const newBeat: BeatNode = {
      id: `beat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      role: 'mechanism',
      durationSec: 3.0,
      layers: [],
      headline: '',
      voiceoverLine: '',
      layout: 'autoReflow',
      cardWidget: 'none',
      isHero: false,
      transitionOut: 'blurCrossfade',
      camera: {
        preset: 'gentleDrift',
        pitchX: 4,
        yawY: -6,
        rollZ: 0,
        zoom: 1.0,
        dof: 0.14,
        shutterBlur: true,
        locked: false,
      },
      locked: false,
    };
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
    get().mutateDoc('auto_heal_qa', 'Auto-healed beat read-time floors, spatial bounds & camera clamps', (doc) => ({
      ...doc,
      beats: doc.beats.map((b, idx) => {
        const floor = computeBeatReadTimeFloorSec(b);
        const isLastCta = idx === doc.beats.length - 1 && b.role === 'cta';
        return {
          ...b,
          durationSec: Math.max(b.durationSec, floor),
          layers: b.layers.map((l) => ({
            ...l,
            x: Math.max(8, Math.min(92, l.x)),
            y: Math.max(8, Math.min(92, l.y)),
          })),
          camera: {
            ...b.camera,
            preset: isLastCta ? 'frontClean' : b.camera.preset,
            pitchX: isLastCta ? 0 : Math.max(-28, Math.min(28, b.camera.pitchX)),
            yawY: isLastCta ? 0 : Math.max(-28, Math.min(28, b.camera.yawY)),
            rollZ: isLastCta ? 0 : Math.max(-5, Math.min(5, b.camera.rollZ)),
          },
        };
      }),
    }));
  },

  undo: () => {
    const { undoStack, redoStack, activeProject } = get();
    if (!activeProject || undoStack.length === 0) return;
    const previousDoc = undoStack[undoStack.length - 1];
    const nextUndo = undoStack.slice(0, -1);
    const currentSnapshot: MotionDoc = JSON.parse(JSON.stringify(activeProject.doc));
    const nextRedo = [...redoStack, currentSnapshot].slice(-MAX_UNDO_STEPS);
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
    set({ activeProject: updated, undoStack: nextUndo, redoStack: nextRedo, qaReport: qa, editingLayerId: null });
    void saveProject(updated);
    get().recordUIEvent('undo', { remainingUndo: nextUndo.length });
  },

  redo: () => {
    const { undoStack, redoStack, activeProject } = get();
    if (!activeProject || redoStack.length === 0) return;
    const restoredDoc = redoStack[redoStack.length - 1];
    const nextRedo = redoStack.slice(0, -1);
    const currentSnapshot: MotionDoc = JSON.parse(JSON.stringify(activeProject.doc));
    const nextUndo = [...undoStack, currentSnapshot].slice(-MAX_UNDO_STEPS);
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
    set({ activeProject: updated, undoStack: nextUndo, redoStack: nextRedo, qaReport: qa, editingLayerId: null });
    void saveProject(updated);
    get().recordUIEvent('redo', { remainingRedo: nextRedo.length });
  },

  setPlaying: (playing) => {
    set({
      isPlaying: playing,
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

    let startSec = beatStart;
    let endSec = Math.min(beatEnd, beatStart + Math.min(beat.durationSec, 1.4));
    let returnSec = Math.min(beatEnd - 0.05, beatStart + Math.min(beat.durationSec * 0.55, 1.25));

    if (mode === 'layerEntrance') {
      const delay = Math.max(0, layer?.delaySec ?? 0);
      const inDur = Math.max(0.25, layer?.entranceDurationSec ?? 0.55);
      const isLoopPreview = layer?.loopMotion && layer.loopMotion !== 'none';
      startSec = Math.max(beatStart, beatStart + Math.max(0, delay - 0.06));
      endSec = Math.min(beatEnd, beatStart + delay + inDur + (isLoopPreview ? 1.15 : 0.35));
      returnSec = Math.min(beatEnd - 0.06, beatStart + delay + inDur + 0.15);
    } else if (mode === 'layerExit') {
      const outDur = Math.max(0.25, layer?.exitDurationSec ?? 0.42);
      startSec = Math.max(beatStart, beatEnd - outDur - 0.28);
      endSec = beatEnd;
      // Settle back mid-beat after auditioning exit so the element stays clearly visible on canvas!
      returnSec = Math.max(beatStart, beatEnd - outDur - 0.25);
    } else if (mode === 'beatEntrance') {
      const maxDelay = beat.layers.reduce((m, l) => Math.max(m, l.delaySec ?? 0), 0);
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
      endSec = Math.min(totalDocSec, startSec + 0.8);
    }

    set({
      currentTimeSec: Number(startSec.toFixed(3)),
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
            (mx, l) => Math.max(mx, (l.delaySec ?? 0) + (l.entranceDurationSec ?? 0.55)),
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
    const proj = get().activeProject;
    if (!proj) return;
    const total = proj.doc.beats.reduce((acc, b) => acc + b.durationSec, 0);
    const clamped = Math.max(0, Math.min(total, timeSec));

    let acc = 0;
    let activeBeat = proj.doc.beats[0]?.id ?? null;
    for (const b of proj.doc.beats) {
      if (clamped >= acc && clamped <= acc + b.durationSec + 0.001) {
        activeBeat = b.id;
        break;
      }
      acc += b.durationSec;
    }
    set({ currentTimeSec: Number(clamped.toFixed(3)), selectedBeatId: activeBeat });
  },

  stepPlayback: (deltaSec) => {
    const proj = get().activeProject;
    if (!proj || !get().isPlaying) return;
    const total = proj.doc.beats.reduce((acc, b) => acc + b.durationSec, 0);
    if (total <= 0) return;

    let next = get().currentTimeSec + deltaSec;
    if (next >= total) {
      if (proj.doc.format.seamlessLoop) {
        next = next % total;
      } else {
        set({ currentTimeSec: 0, isPlaying: false, selectedBeatId: proj.doc.beats[0]?.id ?? null });
        return;
      }
    }

    let acc = 0;
    let activeBeat = proj.doc.beats[0]?.id ?? null;
    for (const b of proj.doc.beats) {
      if (next >= acc && next < acc + b.durationSec) {
        activeBeat = b.id;
        break;
      }
      acc += b.durationSec;
    }
    set({ currentTimeSec: next, selectedBeatId: activeBeat });
  },

  setSafeZoneOverlay: (mode) => {
    set({ safeZoneOverlay: mode });
    get().recordUIEvent('safe_zone_toggle', { mode });
  },

  setDesktopLeftTab: (tab) => {
    set({ desktopLeftTab: tab });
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
    get().recordUIEvent('export_modal', { open });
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
      ...(patch.rememberKeyLocally !== undefined
        ? { rememberKeyLocally: patch.rememberKeyLocally }
        : {}),
      ...(patch.apiKey !== undefined ? { apiKey: patch.apiKey } : {}),
      providerId: targetProviderId,
    };

    profiles[targetProviderId] = updatedProfile;

    const nextByok: ByokConfig = {
      providerId: updatedProfile.providerId,
      baseUrl: updatedProfile.baseUrl,
      model: updatedProfile.model,
      rememberKeyLocally: updatedProfile.rememberKeyLocally,
      apiKey: updatedProfile.apiKey,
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
    profiles[providerId] = {
      ...existing,
      discoveredModels: models,
    };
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
    };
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
    if (!proj) return;
    const prevSnapshot: MotionDoc = JSON.parse(JSON.stringify(proj.doc));
    const nextUndo = [...get().undoStack, prevSnapshot].slice(-MAX_UNDO_STEPS);
    set({
      undoStack: nextUndo,
      redoStack: [],
      isPlaying: false,
    });
  },

  updateAgentStageStreamLive: (nextDoc) => {
    const proj = get().activeProject;
    if (!proj) return;
    const normalized = normalizeMotionDoc(motionDocSchema.parse(nextDoc));
    const qa = lintMotionDoc(normalized);
    const nextBeat =
      normalized.beats.find((b) => b.id === get().selectedBeatId) ?? normalized.beats[0] ?? null;
    set({
      activeProject: {
        ...proj,
        updatedAt: Date.now(),
        doc: normalized,
      },
      selectedBeatId: nextBeat?.id ?? null,
      selectedLayerId: null,
      selectedLayerIds: [],
      qaReport: qa,
    });
  },

  commitAgentStageStream: (actionName, summary, finalDoc) => {
    const proj = get().activeProject;
    if (!proj) return;
    const normalized = normalizeMotionDoc(motionDocSchema.parse(finalDoc));
    const qa = lintMotionDoc(normalized);
    const now = Date.now();
    const updatedProject: ProjectRecord = {
      ...proj,
      updatedAt: now,
      doc: normalized,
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
      selectedBeatId: nextBeat?.id ?? null,
      selectedLayerId: null,
      selectedLayerIds: [],
      qaReport: qa,
    });
    void saveProject(updatedProject).then(() =>
      listProjects().then((list) => set({ projects: list }))
    );
    get().recordUIEvent(`doc_${actionName}`, { summary, qaScore: qa.score });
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
        },
      ],
    };
    set({ activeProject: updated });
    void saveProject(updated);
    return entryId;
  },

  updateRailCard: (entryId, patch) => {
    const proj = get().activeProject;
    if (!proj) return;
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
    const updated: ProjectRecord = {
      ...proj,
      updatedAt: Date.now(),
      blueprint: {
        shotsSummary: redactSecrets(blueprint.shotsSummary),
        approved: blueprint.approved,
        updatedAt: Date.now(),
      },
    };
    set({ activeProject: updated });
    void saveProject(updated);
  },

  recordUIEvent: (event, detail) => {
    const route = typeof window !== 'undefined' ? window.location.pathname : '/';
    const entry: UIInteractionEvent = redactSecrets({
      at: Date.now(),
      route,
      event,
      detail,
    });
    set((state) => ({
      uiInteractionLog: [...state.uiInteractionLog.slice(-199), entry],
    }));
  },

  recordAIFlight: (entry) => {
    const proj = get().activeProject;
    const cleanEntry = redactSecrets(entry);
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
    const cleanEntry = redactSecrets(entry);
    set((state) => ({
      renderDiagnostics: [...state.renderDiagnostics.slice(-29), cleanEntry],
    }));
  },
}));
