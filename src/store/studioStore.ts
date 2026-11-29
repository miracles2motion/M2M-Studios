import { create } from 'zustand';
import { createStarterProjectRecord } from '../data/starterProjects';
import { applyThemeVariables, type ThemeMode } from '../design/m2mTokens';
import { computeBeatReadTimeFloorSec, lintMotionDoc, type QAReport } from '../ops/lintMotionDoc';
import { deleteProject, duplicateProject, getProject, listProjects, saveProject } from '../persist/db';
import { redactSecrets } from '../persist/redactSecrets';
import {
  AI_PROVIDER_PRESETS,
  motionDocSchema,
  type AIFlightEntry,
  type BeatNode,
  type MotionDoc,
  type ProjectRecord,
  type RenderDiagnosticEntry,
  type UIInteractionEvent,
} from '../types/motionDoc';

const MAX_UNDO_STEPS = 50;
const BYOK_META_KEY = 'm2m_byok_config_v1';
const BYOK_SECRET_KEY = 'm2m_byok_secret_v1';
const THEME_STORAGE_KEY = 'm2m_theme_mode_v1';

export interface ByokConfig {
  providerId: string;
  baseUrl: string;
  model: string;
  rememberKeyLocally: boolean;
  apiKey: string;
}

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  return saved === 'light' ? 'light' : 'dark';
}

function loadInitialByok(): ByokConfig {
  const fallbackPreset = AI_PROVIDER_PRESETS[0]; // Meta AI first-class preset
  if (typeof window === 'undefined') {
    return {
      providerId: fallbackPreset.id,
      baseUrl: fallbackPreset.baseUrl,
      model: fallbackPreset.defaultModels[0],
      rememberKeyLocally: false,
      apiKey: '',
    };
  }
  try {
    const rawMeta = window.localStorage.getItem(BYOK_META_KEY);
    const meta = rawMeta ? (JSON.parse(rawMeta) as Partial<ByokConfig>) : {};
    const remember = Boolean(meta.rememberKeyLocally);
    const key =
      (remember ? window.localStorage.getItem(BYOK_SECRET_KEY) : window.sessionStorage.getItem(BYOK_SECRET_KEY)) ?? '';
    return {
      providerId: meta.providerId ?? fallbackPreset.id,
      baseUrl: meta.baseUrl ?? fallbackPreset.baseUrl,
      model: meta.model ?? fallbackPreset.defaultModels[0],
      rememberKeyLocally: remember,
      apiKey: key,
    };
  } catch {
    return {
      providerId: fallbackPreset.id,
      baseUrl: fallbackPreset.baseUrl,
      model: fallbackPreset.defaultModels[0],
      rememberKeyLocally: false,
      apiKey: '',
    };
  }
}

export interface StudioState {
  theme: ThemeMode;
  projects: ProjectRecord[];
  activeProject: ProjectRecord | null;
  selectedBeatId: string | null;
  undoStack: MotionDoc[];
  redoStack: MotionDoc[];
  qaReport: QAReport | null;

  // Transport & stage HUD
  isPlaying: boolean;
  currentTimeSec: number;
  safeZoneOverlay: 'none' | 'reels' | 'grid';

  // Mobile pocket studio sheet state
  mobileActiveTab: 'beats' | 'director' | 'look' | 'camera' | 'export';
  mobileSheetSnap: 'peek' | 'half' | 'full';

  // Modals
  isProviderModalOpen: boolean;
  isExportModalOpen: boolean;

  // Uncapped Multi-Provider BYOK config
  byok: ByokConfig;

  // Flight-Recorder Ring Buffers
  uiInteractionLog: UIInteractionEvent[];
  renderDiagnostics: RenderDiagnosticEntry[];

  // Actions
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  hydrateProjects: () => Promise<void>;
  openProject: (id: string) => Promise<boolean>;
  createNewProject: (templateId?: string) => Promise<ProjectRecord>;
  duplicateProjectById: (id: string) => Promise<ProjectRecord | null>;
  deleteProjectById: (id: string) => Promise<void>;
  importProjectRecord: (record: ProjectRecord) => Promise<ProjectRecord>;

  selectBeat: (beatId: string) => void;
  mutateDoc: (
    actionName: string,
    summary: string,
    updater: (draft: MotionDoc) => MotionDoc,
    source?: 'user' | 'agent' | 'system'
  ) => void;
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
  setSafeZoneOverlay: (mode: 'none' | 'reels' | 'grid') => void;

  // Mobile & Modals
  setMobileTab: (tab: StudioState['mobileActiveTab']) => void;
  setMobileSheetSnap: (snap: StudioState['mobileSheetSnap']) => void;
  setProviderModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;

  // BYOK Vault
  updateByok: (patch: Partial<ByokConfig>) => void;
  clearByokKey: () => void;

  // Co-Director Rail & Flight Recorder
  appendRailMessage: (role: 'user' | 'agent' | 'system', text: string) => void;
  recordUIEvent: (event: string, detail?: Record<string, unknown>) => void;
  recordAIFlight: (entry: AIFlightEntry) => void;
  recordRenderDiagnostic: (entry: RenderDiagnosticEntry) => void;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  theme: loadInitialTheme(),
  projects: [],
  activeProject: null,
  selectedBeatId: null,
  undoStack: [],
  redoStack: [],
  qaReport: null,

  isPlaying: false,
  currentTimeSec: 0,
  safeZoneOverlay: 'none',

  mobileActiveTab: 'beats',
  mobileSheetSnap: 'half',

  isProviderModalOpen: false,
  isExportModalOpen: false,

  byok: loadInitialByok(),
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

  hydrateProjects: async () => {
    const list = await listProjects();
    set({ projects: list });
  },

  openProject: async (id) => {
    let proj = await getProject(id);
    if (!proj) {
      const list = await listProjects();
      proj = list.find((p) => p.id === id) ?? null;
    }
    if (!proj) return false;

    const qa = lintMotionDoc(proj.doc);
    set({
      activeProject: proj,
      selectedBeatId: proj.doc.beats[0]?.id ?? null,
      undoStack: [],
      redoStack: [],
      qaReport: qa,
      currentTimeSec: 0,
      isPlaying: false,
    });
    get().recordUIEvent('open_project', { projectId: proj.id, title: proj.doc.title });
    return true;
  },

  createNewProject: async (templateId) => {
    const record = createStarterProjectRecord(templateId);
    const saved = await saveProject(record);
    const list = await listProjects();
    const qa = lintMotionDoc(saved.doc);
    set({
      projects: list,
      activeProject: saved,
      selectedBeatId: saved.doc.beats[0]?.id ?? null,
      undoStack: [],
      redoStack: [],
      qaReport: qa,
      currentTimeSec: 0,
      isPlaying: false,
    });
    get().recordUIEvent('create_project', { projectId: saved.id, templateId: templateId ?? 'default' });
    return saved;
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
    const saved = await saveProject(record);
    const list = await listProjects();
    const qa = lintMotionDoc(saved.doc);
    set({
      projects: list,
      activeProject: saved,
      selectedBeatId: saved.doc.beats[0]?.id ?? null,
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
      if (b.id === beatId) break;
      offset += b.durationSec;
    }
    set({ selectedBeatId: beatId, currentTimeSec: Number(offset.toFixed(2)) });
    get().recordUIEvent('select_beat', { beatId });
  },

  mutateDoc: (actionName, summary, updater, source = 'user') => {
    const proj = get().activeProject;
    if (!proj) return;

    const prevSnapshot: MotionDoc = JSON.parse(JSON.stringify(proj.doc));
    const draftClone: MotionDoc = JSON.parse(JSON.stringify(proj.doc));
    const nextDoc = motionDocSchema.parse(updater(draftClone));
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

    const selectedStillExists = nextDoc.beats.some((b) => b.id === get().selectedBeatId);
    set({
      activeProject: updatedProject,
      selectedBeatId: selectedStillExists ? get().selectedBeatId : nextDoc.beats[0]?.id ?? null,
      undoStack: nextUndo,
      redoStack: [],
      qaReport: qa,
    });

    void saveProject(updatedProject).then(() => listProjects().then((list) => set({ projects: list })));
    get().recordUIEvent(`doc_${actionName}`, { summary, qaScore: qa.score });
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
      headline: 'New *story beat* ready to direct.',
      voiceoverLine: '',
      calloutPill: `0${proj.doc.beats.length + 1} · NEW BEAT`,
      layout: 'autoReflow',
      cardWidget: 'StaggerBars',
      isHero: false,
      transitionOut: 'floodShapeMorph',
      camera: {
        preset: 'gentleDrift',
        pitchX: 6,
        yawY: -8,
        rollZ: 0,
        zoom: 1.02,
        dof: 0.18,
        shutterBlur: true,
        locked: false,
      },
      locked: false,
    };
    get().mutateDoc('add_beat', `Added beat after #${idx + 1}`, (doc) => {
      const beats = [...doc.beats];
      beats.splice(idx + 1, 0, newBeat);
      return { ...doc, beats };
    });
    set({ selectedBeatId: newBeat.id });
  },

  duplicateSelectedBeat: () => {
    const proj = get().activeProject;
    const selId = get().selectedBeatId;
    if (!proj || !selId) return;
    const idx = proj.doc.beats.findIndex((b) => b.id === selId);
    if (idx < 0) return;
    const sourceBeat = proj.doc.beats[idx];
    const copyBeat: BeatNode = {
      ...JSON.parse(JSON.stringify(sourceBeat)),
      id: `beat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    };
    get().mutateDoc('duplicate_beat', `Duplicated beat #${idx + 1}`, (doc) => {
      const beats = [...doc.beats];
      beats.splice(idx + 1, 0, copyBeat);
      return { ...doc, beats };
    });
    set({ selectedBeatId: copyBeat.id });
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
    get().mutateDoc('auto_heal_qa', 'Auto-healed beat read-time floors & camera clamps', (doc) => ({
      ...doc,
      beats: doc.beats.map((b, idx) => {
        const floor = computeBeatReadTimeFloorSec(b);
        const isLastCta = idx === doc.beats.length - 1 && b.role === 'cta';
        return {
          ...b,
          durationSec: Math.max(b.durationSec, floor),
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
    set({ activeProject: updated, undoStack: nextUndo, redoStack: nextRedo, qaReport: qa });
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
    set({ activeProject: updated, undoStack: nextUndo, redoStack: nextRedo, qaReport: qa });
    void saveProject(updated);
    get().recordUIEvent('redo', { remainingRedo: nextRedo.length });
  },

  setPlaying: (playing) => {
    set({ isPlaying: playing });
    get().recordUIEvent(playing ? 'transport_play' : 'transport_pause', { atSec: get().currentTimeSec });
  },

  togglePlaying: () => {
    get().setPlaying(!get().isPlaying);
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

  updateByok: (patch) => {
    const next: ByokConfig = { ...get().byok, ...patch };
    set({ byok: next });
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        BYOK_META_KEY,
        JSON.stringify({
          providerId: next.providerId,
          baseUrl: next.baseUrl,
          model: next.model,
          rememberKeyLocally: next.rememberKeyLocally,
        })
      );
      if (next.rememberKeyLocally) {
        window.localStorage.setItem(BYOK_SECRET_KEY, next.apiKey);
        window.sessionStorage.removeItem(BYOK_SECRET_KEY);
      } else {
        window.sessionStorage.setItem(BYOK_SECRET_KEY, next.apiKey);
        window.localStorage.removeItem(BYOK_SECRET_KEY);
      }
    }
    get().recordUIEvent('byok_config_updated', {
      providerId: next.providerId,
      model: next.model,
      hasKey: next.apiKey.trim().length > 0,
      rememberLocally: next.rememberKeyLocally,
    });
  },

  clearByokKey: () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(BYOK_SECRET_KEY);
      window.sessionStorage.removeItem(BYOK_SECRET_KEY);
    }
    set({ byok: { ...get().byok, apiKey: '' } });
    get().recordUIEvent('byok_key_cleared');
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
